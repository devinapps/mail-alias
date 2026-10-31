import { Inject, Injectable } from '@nestjs/common';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { AppError, type JsonValue } from '../common/errors/error-codes';
import { normalizeAddress } from './account.repository';
import { PASSWORD_POLICY_PORT, type PasswordPolicyPort } from './ports';

// SPEC-2/R-02, DSN-1/RZ-23: kiểm đầu vào tạo tài khoản (DSN-1/API-31 alias, DSN-1/API-32 login admin) theo bảng quyết định của R-02.
// Thuần: không INSERT, không gọi Google; chạy trước cả hai. Mọi lỗi được gom, không dừng ở lỗi đầu tiên (một phản hồi 400 nêu tất cả).

export const INVALID_ACCOUNT_INPUT_CODE = 'INVALID_ACCOUNT_INPUT';
export const MAX_DISPLAY_NAME_LENGTH = 100;

// Mã lỗi ổn định để client (CMP-03, CMP-14) dựng câu chữ; spec không đặt tên nên task này đặt ở đây.
export type AddressError = 'invalid_format' | 'domain_not_allowed';
export type DisplayNameError = 'empty' | 'too_long';
// hub_id: 'required' khi thiếu hay không phải chuỗi, 'not_found' khi không phải id. Hub không có thật, bị tắt hay đầy do giữ chỗ RZ-25 (PLAN-3/TK-09) kiểm.
export type HubError = 'required' | 'not_found';

export interface CreateAccountErrors {
  address?: AddressError[];
  display_name?: DisplayNameError[];
  hub_id?: HubError[];
  // Mã luật của cổng chính sách mật khẩu (SPEC-1/R-04), theo thứ tự cổng trả.
  password?: string[];
}

export type AccountKind = 'alias' | 'admin';

export interface ValidatedAccountInput {
  address: string;
  displayName: string;
  password: string;
  // Chỉ có ở alias; login admin không có hub (SPEC-2/R-02).
  hubId?: string;
}

export type CreateAccountValidation = { ok: true; value: ValidatedAccountInput } | { ok: false; errors: CreateAccountErrors };

// Một 400 duy nhất cho mọi lỗi. details.errors đi nguyên vào thân phản hồi (AppError.details).
export const invalidAccountInput = (errors: CreateAccountErrors): AppError => new AppError(INVALID_ACCOUNT_INPUT_CODE, 400, { errors: errors as JsonValue });

// Local-part dạng dot-atom của RFC 5322 (atext, không dấu chấm đầu, cuối hay liên tiếp), tối đa 64 ký tự (RFC 5321). Domain là phần còn lại sau @ duy nhất.
const LOCAL_PART = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const MAX_LOCAL_PART = 64;
// Cùng dạng hostname mà schema cấu hình đòi cho domain được phép (config.schema.ts); domain sai dạng là lỗi định dạng, không phải lỗi "ngoài domain".
const DOMAIN_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const field = (body: unknown, name: string): unknown => (typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[name] : undefined);

@Injectable()
export class CreateAccountValidator {
  private readonly allowedDomains: ReadonlySet<string>;

  constructor(
    @Inject(CONFIG) config: AppConfig,
    @Inject(PASSWORD_POLICY_PORT) private readonly passwordPolicy: PasswordPolicyPort,
  ) {
    this.allowedDomains = new Set(config.company.allowed_domains);
  }

  validate(kind: AccountKind, body: unknown): CreateAccountValidation {
    const errors: CreateAccountErrors = {};

    // Bỏ trắng hai đầu rồi lowercase (cùng normalizeAddress với lúc đăng nhập), sau đó mới kiểm định dạng và domain.
    const rawAddress = field(body, 'address');
    const address = typeof rawAddress === 'string' ? normalizeAddress(rawAddress) : '';
    const addressError = this.checkAddress(address);
    if (addressError !== undefined) errors.address = [addressError];

    // Bỏ trắng hai đầu, chuẩn hóa NFC, rồi đếm điểm mã (không đếm đơn vị UTF-16): giá trị lưu là dạng NFC đã đếm.
    const rawName = field(body, 'display_name');
    const displayName = typeof rawName === 'string' ? rawName.trim().normalize('NFC') : '';
    if (displayName === '') errors.display_name = ['empty'];
    else if ([...displayName].length > MAX_DISPLAY_NAME_LENGTH) errors.display_name = ['too_long'];

    let hubId: string | undefined;
    if (kind === 'alias') {
      const rawHub = field(body, 'hub_id');
      const candidate = typeof rawHub === 'string' ? rawHub.trim() : '';
      if (candidate === '') errors.hub_id = ['required'];
      else if (!UUID.test(candidate)) errors.hub_id = ['not_found'];
      else hubId = candidate.toLowerCase();
    }

    // Mật khẩu không bị bỏ trắng hay chuẩn hóa: cổng chính sách nhận nguyên văn (SPEC-1/R-04). Không phải chuỗi thì coi như rỗng để cổng nêu các luật thiếu.
    const rawPassword = field(body, 'password');
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    const violations = this.passwordPolicy.validate(password);
    if (violations.length > 0) errors.password = [...violations];

    if (Object.keys(errors).length > 0) return { ok: false, errors };
    return { ok: true, value: { address, displayName, password, ...(hubId === undefined ? {} : { hubId }) } };
  }

  private checkAddress(address: string): AddressError | undefined {
    const at = address.indexOf('@');
    if (at === -1 || at !== address.lastIndexOf('@')) return 'invalid_format';
    const local = address.slice(0, at);
    if (local.length > MAX_LOCAL_PART || !LOCAL_PART.test(local)) return 'invalid_format';
    const domain = address.slice(at + 1);
    if (!DOMAIN_NAME.test(domain)) return 'invalid_format';
    return this.allowedDomains.has(domain) ? undefined : 'domain_not_allowed';
  }
}
