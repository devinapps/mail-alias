import { randomBytes } from 'node:crypto';
import { type DynamicModule, Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { AccountsModule } from '../accounts/accounts.module';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import type { ExitOptions } from '../common/config/config.loader';
import { loadSecretsOrExit, type SsmClient } from '../common/config/secrets';
import { ALIAS_OBJECT_LOOKUP } from '../common/guards/alias-isolation.guard';
import { signAwsRequestV4 } from '../google/federated-token';
import { FilesController } from '../temp-files/files.controller';
import { AttachmentLinkService, LINK_SIGNING_KEY } from './attachment-list';
import { AttachmentsController } from './attachments.controller';
import { ComposeController } from './compose.controller';
import { ComposePrefillService } from './compose-prefill';
import { MailOwnershipLookup } from './mail-ownership.lookup';
import { ReadStateController } from './read-state.controller';
import { ReadStateService } from './read-state.service';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';
import { SendController } from './send.controller';
import { SendService } from './send.service';
import { SignatureModule } from './signature/signature.module';
import { ThreadActionsController } from './thread-actions.controller';
import { ThreadActionsService, UNDO_SIGNING_KEY } from './thread-actions.service';
import { ThreadDetailController } from './thread-detail.controller';
import { ThreadDetailService } from './thread-detail.service';
import { ThreadListController } from './thread-list.controller';
import { ThreadListService } from './thread-list.service';

// Chỉ test ghi đè (như GOOGLE_RUNTIME_OVERRIDES): client SSM thay cho SSM thật khi đọc mail.signing_key_param.
export const SSM_CLIENT = Symbol('SSM_CLIENT');

const SIGNING_KEY_REF = 'mail.signing_key_param';
const SSM_TIMEOUT_MS = 8_000;

// SSM GetParameter ký SigV4 bằng chuỗi nhà cung cấp mặc định của AWS SDK có sẵn trong repo (role IAM của EC2), cùng cách với federated-token.ts, không thêm
// dependency AWS. Lỗi chỉ mang loại lỗi, không mang thân phản hồi (loadSecrets chỉ giữ error.name).
export function createSsmClient(region: string): SsmClient {
  const provider = new SESv2Client({ region }).config.credentials;
  // PLAN-4/TK-62: biến chuẩn AWS_ENDPOINT_URL_SSM đổi điểm cuối (chạy local với SSM giả); không đặt thì là SSM thật của khu vực. SigV4 ký theo host của điểm cuối.
  const endpoint = new URL(process.env.AWS_ENDPOINT_URL_SSM ?? `https://ssm.${region}.amazonaws.com/`);
  const host = endpoint.host;
  return {
    async getParameter(input) {
      const { accessKeyId, secretAccessKey, sessionToken } = await provider();
      const payload = JSON.stringify(input);
      const headers: Record<string, string> = { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AmazonSSM.GetParameter' };
      if (sessionToken !== undefined && sessionToken !== '') headers['x-amz-security-token'] = sessionToken;
      const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
      const { authorization } = signAwsRequestV4({ method: 'POST', host, path: '/', query: '', headers, payload, region, service: 'ssm', credentials: { accessKeyId, secretAccessKey }, amzDate });
      const response = await fetch(endpoint.href, {
        method: 'POST',
        headers: { ...headers, host, 'x-amz-date': amzDate, authorization },
        body: payload,
        redirect: 'error',
        signal: AbortSignal.timeout(SSM_TIMEOUT_MS),
      });
      if (!response.ok) throw Object.assign(new Error('SSM refused'), { name: `SsmHttp${response.status}` });
      return (await response.json()) as { Parameter?: { Value?: string } };
    },
  };
}

// DSN-1/IC-07, RZ-64: khóa ký HMAC dùng chung (Undo và link tải) là giá trị của tham số SSM mail.signing_key_param; đọc lúc khởi động, thiếu hay rỗng thì
// thoát mã 1 và nêu tên khóa cùng tên tham số (loadSecretsOrExit). Không có đường lùi về khóa ngẫu nhiên: test cấp SSM_CLIENT giả (FakeSsmModule của harness).
export async function loadMailSigningKey(config: AppConfig, ssm?: SsmClient, exit?: ExitOptions): Promise<string> {
  const client = ssm ?? createSsmClient(config.google.aws_region);
  const values = await loadSecretsOrExit({ [SIGNING_KEY_REF]: config.mail.signing_key_param }, client, [SIGNING_KEY_REF], exit);
  return values[SIGNING_KEY_REF]!;
}

const MAIL_SIGNING_KEY = Symbol('MAIL_SIGNING_KEY');

// PLAN-4/TK-61: một khóa cho UNDO_SIGNING_KEY và LINK_SIGNING_KEY (nhiều instance cùng khóa nên link ký ở instance này đọc được ở instance kia).
// Truyền vào MailModule.register({ providers }) để ghi đè khóa ngẫu nhiên mặc định.
export function mailSigningKeyProviders(): Provider[] {
  return [
    { provide: MAIL_SIGNING_KEY, inject: [CONFIG, { token: SSM_CLIENT, optional: true }], useFactory: (config: AppConfig, ssm?: SsmClient) => loadMailSigningKey(config, ssm) },
    { provide: UNDO_SIGNING_KEY, useExisting: MAIL_SIGNING_KEY },
    { provide: LINK_SIGNING_KEY, useExisting: MAIL_SIGNING_KEY },
  ];
}

export interface MailModuleOptions {
  // Module và provider ngoài (nguồn danh sách THREAD_LIST_SOURCE của TK-10 và TK-11, client Gmail) mà dịch vụ mail cần.
  imports?: ModuleMetadata['imports'];
  providers?: Provider[];
}

// DSN-1/CMP-06. Controller mail đều mang @Roles('alias') (SPEC-3/R-29).
@Module({})
export class MailModule {
  static register({ imports = [], providers = [] }: MailModuleOptions = {}): DynamicModule {
    return {
      module: MailModule,
      // Global để AliasIsolationGuard (APP_GUARD của GuardsModule) nhận được cổng tra sở hữu mail mà không phải sửa AppModule (DSN-1/RZ-48).
      global: true,
      imports: [AccountsModule, SignatureModule, ...imports],
      controllers: [ThreadListController, ThreadDetailController, ReadStateController, ThreadActionsController, ComposeController, SendController, AttachmentsController, FilesController, SearchController],
      providers: [ThreadListService, ThreadDetailService, ReadStateService, ThreadActionsService, SearchService, SendService, AttachmentLinkService,
        // Mặc định là khóa ngẫu nhiên của tiến trình (an toàn, Undo chỉ sống 10 giây); AppModule tiêm khóa SSM thật qua `providers` (ghi đè, đứng sau).
        { provide: UNDO_SIGNING_KEY, useFactory: () => randomBytes(32).toString('hex') },
        // Khóa link tải đính kèm (DSN-1/RZ-64): cùng cách và cùng chỗ tiêm khóa thật với UNDO_SIGNING_KEY; link chỉ sống 5 phút.
        { provide: LINK_SIGNING_KEY, useFactory: () => randomBytes(32).toString('hex') },
        ComposePrefillService, MailOwnershipLookup, { provide: ALIAS_OBJECT_LOOKUP, useExisting: MailOwnershipLookup }, ...providers],
      exports: [ALIAS_OBJECT_LOOKUP],
    };
  }
}
