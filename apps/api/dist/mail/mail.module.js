"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var MailModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.MailModule = exports.SSM_CLIENT = void 0;
exports.createSsmClient = createSsmClient;
exports.loadMailSigningKey = loadMailSigningKey;
exports.mailSigningKeyProviders = mailSigningKeyProviders;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const client_sesv2_1 = require("@aws-sdk/client-sesv2");
const accounts_module_1 = require("../accounts/accounts.module");
const config_module_1 = require("../common/config/config.module");
const secrets_1 = require("../common/config/secrets");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const federated_token_1 = require("../google/federated-token");
const files_controller_1 = require("../temp-files/files.controller");
const attachment_list_1 = require("./attachment-list");
const attachments_controller_1 = require("./attachments.controller");
const compose_controller_1 = require("./compose.controller");
const compose_prefill_1 = require("./compose-prefill");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
const read_state_controller_1 = require("./read-state.controller");
const read_state_service_1 = require("./read-state.service");
const search_controller_1 = require("./search.controller");
const search_service_1 = require("./search.service");
const send_controller_1 = require("./send.controller");
const send_service_1 = require("./send.service");
const thread_actions_controller_1 = require("./thread-actions.controller");
const thread_actions_service_1 = require("./thread-actions.service");
const thread_detail_controller_1 = require("./thread-detail.controller");
const thread_detail_service_1 = require("./thread-detail.service");
const thread_list_controller_1 = require("./thread-list.controller");
const thread_list_service_1 = require("./thread-list.service");
// Chỉ test ghi đè (như GOOGLE_RUNTIME_OVERRIDES): client SSM thay cho SSM thật khi đọc mail.signing_key_param.
exports.SSM_CLIENT = Symbol('SSM_CLIENT');
const SIGNING_KEY_REF = 'mail.signing_key_param';
const SSM_TIMEOUT_MS = 8_000;
// SSM GetParameter ký SigV4 bằng chuỗi nhà cung cấp mặc định của AWS SDK có sẵn trong repo (role IAM của EC2), cùng cách với federated-token.ts, không thêm
// dependency AWS. Lỗi chỉ mang loại lỗi, không mang thân phản hồi (loadSecrets chỉ giữ error.name).
function createSsmClient(region) {
    const provider = new client_sesv2_1.SESv2Client({ region }).config.credentials;
    // PLAN-4/TK-62: biến chuẩn AWS_ENDPOINT_URL_SSM đổi điểm cuối (chạy local với SSM giả); không đặt thì là SSM thật của khu vực. SigV4 ký theo host của điểm cuối.
    const endpoint = new URL(process.env.AWS_ENDPOINT_URL_SSM ?? `https://ssm.${region}.amazonaws.com/`);
    const host = endpoint.host;
    return {
        async getParameter(input) {
            const { accessKeyId, secretAccessKey, sessionToken } = await provider();
            const payload = JSON.stringify(input);
            const headers = { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AmazonSSM.GetParameter' };
            if (sessionToken !== undefined && sessionToken !== '')
                headers['x-amz-security-token'] = sessionToken;
            const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
            const { authorization } = (0, federated_token_1.signAwsRequestV4)({ method: 'POST', host, path: '/', query: '', headers, payload, region, service: 'ssm', credentials: { accessKeyId, secretAccessKey }, amzDate });
            const response = await fetch(endpoint.href, {
                method: 'POST',
                headers: { ...headers, host, 'x-amz-date': amzDate, authorization },
                body: payload,
                redirect: 'error',
                signal: AbortSignal.timeout(SSM_TIMEOUT_MS),
            });
            if (!response.ok)
                throw Object.assign(new Error('SSM refused'), { name: `SsmHttp${response.status}` });
            return (await response.json());
        },
    };
}
// DSN-1/IC-07, RZ-64: khóa ký HMAC dùng chung (Undo và link tải) là giá trị của tham số SSM mail.signing_key_param; đọc lúc khởi động, thiếu hay rỗng thì
// thoát mã 1 và nêu tên khóa cùng tên tham số (loadSecretsOrExit). Không có đường lùi về khóa ngẫu nhiên: test cấp SSM_CLIENT giả (FakeSsmModule của harness).
async function loadMailSigningKey(config, ssm, exit) {
    const client = ssm ?? createSsmClient(config.google.aws_region);
    const values = await (0, secrets_1.loadSecretsOrExit)({ [SIGNING_KEY_REF]: config.mail.signing_key_param }, client, [SIGNING_KEY_REF], exit);
    return values[SIGNING_KEY_REF];
}
const MAIL_SIGNING_KEY = Symbol('MAIL_SIGNING_KEY');
// PLAN-4/TK-61: một khóa cho UNDO_SIGNING_KEY và LINK_SIGNING_KEY (nhiều instance cùng khóa nên link ký ở instance này đọc được ở instance kia).
// Truyền vào MailModule.register({ providers }) để ghi đè khóa ngẫu nhiên mặc định.
function mailSigningKeyProviders() {
    return [
        { provide: MAIL_SIGNING_KEY, inject: [config_module_1.CONFIG, { token: exports.SSM_CLIENT, optional: true }], useFactory: (config, ssm) => loadMailSigningKey(config, ssm) },
        { provide: thread_actions_service_1.UNDO_SIGNING_KEY, useExisting: MAIL_SIGNING_KEY },
        { provide: attachment_list_1.LINK_SIGNING_KEY, useExisting: MAIL_SIGNING_KEY },
    ];
}
// DSN-1/CMP-06. Controller mail đều mang @Roles('alias') (SPEC-3/R-29).
let MailModule = MailModule_1 = class MailModule {
    static register({ imports = [], providers = [] } = {}) {
        return {
            module: MailModule_1,
            // Global để AliasIsolationGuard (APP_GUARD của GuardsModule) nhận được cổng tra sở hữu mail mà không phải sửa AppModule (DSN-1/RZ-48).
            global: true,
            imports: [accounts_module_1.AccountsModule, ...imports],
            controllers: [thread_list_controller_1.ThreadListController, thread_detail_controller_1.ThreadDetailController, read_state_controller_1.ReadStateController, thread_actions_controller_1.ThreadActionsController, compose_controller_1.ComposeController, send_controller_1.SendController, attachments_controller_1.AttachmentsController, files_controller_1.FilesController, search_controller_1.SearchController],
            providers: [thread_list_service_1.ThreadListService, thread_detail_service_1.ThreadDetailService, read_state_service_1.ReadStateService, thread_actions_service_1.ThreadActionsService, search_service_1.SearchService, send_service_1.SendService, attachment_list_1.AttachmentLinkService,
                // Mặc định là khóa ngẫu nhiên của tiến trình (an toàn, Undo chỉ sống 10 giây); AppModule tiêm khóa SSM thật qua `providers` (ghi đè, đứng sau).
                { provide: thread_actions_service_1.UNDO_SIGNING_KEY, useFactory: () => (0, node_crypto_1.randomBytes)(32).toString('hex') },
                // Khóa link tải đính kèm (DSN-1/RZ-64): cùng cách và cùng chỗ tiêm khóa thật với UNDO_SIGNING_KEY; link chỉ sống 5 phút.
                { provide: attachment_list_1.LINK_SIGNING_KEY, useFactory: () => (0, node_crypto_1.randomBytes)(32).toString('hex') },
                compose_prefill_1.ComposePrefillService, mail_ownership_lookup_1.MailOwnershipLookup, { provide: alias_isolation_guard_1.ALIAS_OBJECT_LOOKUP, useExisting: mail_ownership_lookup_1.MailOwnershipLookup }, ...providers],
            exports: [alias_isolation_guard_1.ALIAS_OBJECT_LOOKUP],
        };
    }
};
exports.MailModule = MailModule;
exports.MailModule = MailModule = MailModule_1 = __decorate([
    (0, common_1.Module)({})
], MailModule);
