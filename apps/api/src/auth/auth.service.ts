import { isIP } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository, normalizeAddress } from '../accounts/account.repository';
import { loadHubUsability } from '../accounts/hub-usability';
import { AuditService } from '../audit/audit.service';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { genericLoginFailure } from './auth.messages';
import { PasswordHasher } from './password-hasher';
import { SessionService } from './session.service';

// Tên loại sự kiện và kết quả audit của đăng nhập (SPEC-1/R-19): do người làm đặt, audit.service.ts cho phép mọi chuỗi.
export const LOGIN_AUDIT = { action: 'login', success: 'success', failure: 'failure' } as const;

// audit.service.ts giới hạn actor và target 512 ký tự; địa chỉ nhập tùy ý không được làm hỏng bản ghi (và biến thất bại thành 500).
const MAX_AUDIT_TEXT = 512;
const EMPTY_ADDRESS = '(rỗng)';
// PostgreSQL không nhận ký tự NUL trong text: địa chỉ chứa nó không thể là tài khoản nào và không ghi được vào audit.
const INVALID_ADDRESS = '(không hợp lệ)';
// security_history.source_ip NOT NULL: ClientIpResolver (TK-07) luôn trả IP hợp lệ; trước đó request không có địa chỉ nguồn thì ghi 0.0.0.0.
const UNKNOWN_SOURCE = '0.0.0.0';

export interface LoginResult {
  role: 'alias' | 'admin';
  displayName: string;
  mustChangePassword: boolean;
  // Thông báo đặt lại 30 ngày gần nhất: TK-13 (ResetNoticesService) điền; tới đó luôn rỗng.
  resetNotices: never[];
  cookie: string;
}

// IPv4 viết dạng IPv6 (::ffff:1.2.3.4) về IPv4; bỏ zone id; không phải IP hợp lệ thì null.
function cleanIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ip = raw.split('%')[0]!.replace(/^::ffff:/i, '');
  return isIP(ip) === 0 ? null : ip;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  // DSN-1/RZ-01: thứ tự kiểm của bảng quyết định SPEC-1/R-01 (khóa tạm là việc của TK-06): rỗng → tồn tại → mật khẩu → enabled →
  // hub dùng được → mở phiên. Mọi nhánh thất bại cùng một lỗi (SPEC-1/R-02) và mỗi nhánh gọi đúng một lần verify (DSN-1/RZ-02): băm
  // thật, hoặc băm giả khi không có tài khoản. Verify chỉ chạy Argon2id khi băm đúng định dạng: băm bcrypt cũ tốn theo cost cũ, băm hỏng
  // trả false ngay (Notes TK-02, TK-05).
  async login(input: { address?: string; password?: string }, sourceIp: string | null): Promise<LoginResult> {
    const address = normalizeAddress(input.address ?? '');
    const password = input.password ?? '';
    const source = cleanIp(sourceIp);

    const credentials =
      address === '' || password === '' || address.includes('\0') ? null : await this.accounts.findCredentialsByAddress(address);
    // SPEC-1/R-03: verify chạy ngoài giao dịch (tốn thời gian, không giữ khóa); địa chỉ không tồn tại cũng verify trên băm giả.
    const verified = credentials ? await this.hasher.verify(credentials.passwordHash, password) : await this.hasher.verifyUnknownAccount(password);
    if (!credentials || !verified) return this.fail(address, source);

    const { account } = credentials;
    if (account.state !== 'enabled') return this.fail(address, source);
    // SPEC-1/R-08: tới TK-09, alias không có hub dùng được chỉ bị từ chối chung (không phiên); TK-09 thêm thông báo và cảnh báo riêng.
    if ((await loadHubUsability(this.pool, account)) !== 'usable') return this.fail(address, source);

    // DSN-1/RZ-20: băm không đạt tham số hiện tại được băm lại ở lần đúng này, tính trước khi giữ khóa.
    const rehashed = this.hasher.needsRehash(credentials.passwordHash) ? await this.hasher.hash(password) : null;

    // SPEC-1/R-21, DSN-1/RZ-21: chỉ mở phiên khi mật khẩu vừa xác minh vẫn là mật khẩu hiện tại lúc giữ khóa dòng.
    const opened = await withTransaction(this.pool, async (tx) => {
      const locked = await this.accounts.lockForLogin(tx, account.id);
      if (!locked || locked.passwordVersion !== account.passwordVersion || locked.state !== 'enabled') return null;
      if (rehashed !== null) await this.accounts.rehash(tx, account.id, rehashed);
      const session = await this.sessions.create(account.id, tx);
      // SPEC-1/R-19: đúng một bản ghi audit cho lần đăng nhập, cùng giao dịch với phiên; SPEC-1/R-15: một dòng lịch sử bảo mật.
      await this.audit.append({ actor: account.address, target: account.address, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.success }, tx);
      await tx.query("INSERT INTO security_history (account_id, kind, actor, source_ip) VALUES ($1, 'login', $2, $3)", [
        account.id,
        account.address,
        source ?? UNKNOWN_SOURCE,
      ]);
      return session;
    });
    if (opened === null) return this.fail(address, source);

    return {
      role: account.role,
      displayName: account.displayName,
      mustChangePassword: account.mustChangePassword,
      resetNotices: [],
      cookie: opened.cookie,
    };
  }

  private async fail(address: string, source: string | null): Promise<never> {
    const shown = address === '' ? EMPTY_ADDRESS : address.includes('\0') ? INVALID_ADDRESS : address.slice(0, MAX_AUDIT_TEXT);
    await this.audit.append({ actor: shown, target: shown, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.failure });
    throw genericLoginFailure();
  }
}
