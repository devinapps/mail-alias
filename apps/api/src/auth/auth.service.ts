import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository, normalizeAddress } from '../accounts/account.repository';
import { type HubUsability, loadHubUsability } from '../accounts/hub-usability';
import { AlertIncidentService } from '../alerts/alert-incident.service';
import { AuditService } from '../audit/audit.service';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { accountNotSetUp, genericLoginFailure, mailboxUnavailable, tooManyAttempts } from './auth.messages';
import { normalizeIp, sourceKeyOf, UNKNOWN_SOURCE_KEY } from './client-ip';
import type { ThrottleScope } from './login-throttle.repository';
import { LoginThrottleService } from './login-throttle.service';
import { PasswordHasher } from './password-hasher';
import { type ResetNotice, ResetNoticesService } from './reset-notices.service';
import { SessionService } from './session.service';

// Tên loại sự kiện và kết quả audit của đăng nhập (SPEC-1/R-19): do người làm đặt, audit.service.ts cho phép mọi chuỗi.
// `login`: success, failure, hoặc locked_out (lần thử bị 429 vì đang khóa); `login_locked`: chính lần thất bại tạo khóa.
export const LOGIN_AUDIT = {
  action: 'login',
  lockAction: 'login_locked',
  logoutAction: 'logout',
  success: 'success',
  failure: 'failure',
  lockedOut: 'locked_out',
  locked: 'locked',
} as const;

// audit.service.ts giới hạn actor và target 512 ký tự; địa chỉ nhập tùy ý không được làm hỏng bản ghi (và biến thất bại thành 500).
// Cùng giới hạn cho khóa đếm theo địa chỉ: địa chỉ dài hơn chỉ đếm theo 512 ký tự đầu (không địa chỉ thật nào dài vậy).
const MAX_ADDRESS_KEY = 512;
const EMPTY_ADDRESS = '(rỗng)';
// PostgreSQL không nhận ký tự NUL trong text: địa chỉ chứa nó không thể là tài khoản nào và không ghi được vào audit.
const INVALID_ADDRESS = '(không hợp lệ)';

export interface LoginResult {
  role: 'alias' | 'admin';
  displayName: string;
  mustChangePassword: boolean;
  // SPEC-1/R-15: mọi lần admin đặt lại mật khẩu trong 30 ngày gần nhất, ở mọi lần đăng nhập.
  resetNotices: ResetNotice[];
  cookie: string;
}

type Outcome =
  | { kind: 'locked'; lockedMinutes: number }
  | { kind: 'failed'; locksCreated: ThrottleScope[] }
  | { kind: 'hub'; hub: Exclude<HubUsability, 'usable'> }
  | { kind: 'opened'; cookie: string; resetNotices: ResetNotice[] };

@Injectable()
export class AuthService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly throttle: LoginThrottleService,
    private readonly alerts: AlertIncidentService,
    private readonly notices: ResetNoticesService,
  ) {}

  // DSN-1/RZ-01: thứ tự kiểm của bảng quyết định SPEC-1/R-01: khóa → rỗng → tồn tại → mật khẩu → enabled → hub dùng được → mở phiên.
  // Mọi nhánh thất bại cùng một lỗi (SPEC-1/R-02) và mỗi nhánh gọi đúng một lần verify (DSN-1/RZ-02): băm thật, hoặc băm giả khi không có
  // tài khoản. Verify chỉ chạy Argon2id khi băm đúng định dạng: băm bcrypt cũ tốn theo cost cũ, băm hỏng trả false ngay (Notes TK-02, TK-05).
  async login(input: { address?: string; password?: string }, sourceIp: string | null): Promise<LoginResult> {
    const address = normalizeAddress(input.address ?? '');
    const password = input.password ?? '';
    // `source` là IP chuẩn hóa (ghi audit và lịch sử bảo mật); `sourceKey` là khóa đếm: IPv4 nguyên văn hoặc /64 của IPv6 (SPEC-1/R-12).
    const source = normalizeIp(sourceIp);
    const sourceKey = source === null ? UNKNOWN_SOURCE_KEY : sourceKeyOf(source);
    // SPEC-1/R-12: `lockKey` là địa chỉ tra cứu được (khóa tạm chặn mọi lần thử tới nó, kể cả mật khẩu rỗng); `countKey` còn đòi mật khẩu không
    // rỗng, vì địa chỉ hoặc mật khẩu rỗng chỉ được đếm theo nguồn (TK-07), không theo tài khoản.
    const lookupable = address !== '' && !address.includes('\0');
    const lockKey = lookupable ? address.slice(0, MAX_ADDRESS_KEY) : null;
    const countKey = lockKey !== null && password !== '' ? lockKey : null;
    const shown = address === '' ? EMPTY_ADDRESS : address.includes('\0') ? INVALID_ADDRESS : address.slice(0, MAX_ADDRESS_KEY);

    const credentials = lookupable && password !== '' ? await this.accounts.findCredentialsByAddress(address) : null;
    // SPEC-1/R-03: verify chạy ngoài giao dịch (tốn thời gian, không giữ khóa); địa chỉ không tồn tại cũng verify trên băm giả. Khóa tạm được đọc
    // sau đó trong giao dịch (DSN-1/RZ-12), nên request đang bị khóa vẫn tốn thời gian như mọi request.
    const verified = credentials ? await this.hasher.verify(credentials.passwordHash, password) : await this.hasher.verifyUnknownAccount(password);

    // Tài khoản đang khóa thì bỏ qua mọi việc tốn thêm của đường mật khẩu đúng (truy vấn hub, băm lại): request đúng mật khẩu và request sai
    // tốn như nhau, nên 429 không để lộ mật khẩu đúng qua thời gian. Giao dịch bên dưới vẫn đọc lại khóa dưới khóa tư vấn để quyết định cuối.
    const alreadyLocked = await this.throttle.isLocked(lockKey, sourceKey);
    // Đủ điều kiện nếu không bị khóa: mật khẩu đúng và enabled. Alias còn phải có hub dùng được (SPEC-1/R-08): khi mật khẩu đã đúng mà hub không dùng
    // được thì từ chối riêng (403 hay 503 + cảnh báo), không đếm vào khóa tạm (không nằm trong các lần thất bại của SPEC-1/R-12).
    const account = !alreadyLocked && credentials && verified && credentials.account.state === 'enabled' ? credentials.account : null;
    const hub: HubUsability = account ? await loadHubUsability(this.pool, account) : 'usable';
    // DSN-1/RZ-20: băm không đạt tham số hiện tại được băm lại ở lần đúng này, tính trước khi giữ khóa.
    const rehashed = account && hub === 'usable' && this.hasher.needsRehash(credentials!.passwordHash) ? await this.hasher.hash(password) : null;

    const outcome = await withTransaction<Outcome>(this.pool, async (tx) => {
      const turn = await this.throttle.enter(tx, lockKey, sourceKey);
      if (turn.lockedMinutes !== null) {
        // Lần thử bị 429: không đếm, không gia hạn khóa, một bản ghi audit.
        await this.audit.append({ actor: shown, target: shown, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.lockedOut }, tx);
        return { kind: 'locked', lockedMinutes: turn.lockedMinutes };
      }

      // SPEC-1/R-21, DSN-1/RZ-21: chỉ mở phiên khi mật khẩu vừa xác minh vẫn là mật khẩu hiện tại lúc giữ khóa dòng, và tài khoản còn
      // enabled. Nếu không thì lần này là thất bại như sai mật khẩu.
      const locked = account ? await this.accounts.lockForLogin(tx, account.id) : null;
      if (!account || !locked || locked.passwordVersion !== account.passwordVersion || locked.state !== 'enabled') {
        const locksCreated = await this.throttle.recordFailure(tx, countKey, sourceKey, turn.now);
        await this.audit.append({ actor: shown, target: shown, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.failure }, tx);
        // SPEC-1/R-19: lần thất bại tạo khóa ghi thêm một bản ghi cho mỗi khóa tạo ra (khóa tài khoản: target là địa chỉ; khóa nguồn: target là
        // khóa nguồn), vẫn trả thất bại chung.
        for (const scope of locksCreated) {
          const target = scope === 'account' ? shown : sourceKey;
          await this.audit.append({ actor: shown, target, sourceIp: source, action: LOGIN_AUDIT.lockAction, result: LOGIN_AUDIT.locked }, tx);
        }
        return { kind: 'failed', locksCreated };
      }

      if (hub !== 'usable') {
        await this.audit.append({ actor: account.address, target: account.address, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.failure }, tx);
        return { kind: 'hub', hub };
      }
      await this.throttle.recordSuccess(tx, countKey!, turn.now);
      if (rehashed !== null) await this.accounts.rehash(tx, account.id, rehashed);
      const session = await this.sessions.create(account.id, tx);
      // SPEC-1/R-15, DSN-1/RZ-15: chỉ đăng nhập bằng mật khẩu alias tự đặt mới đánh dấu thông báo là đã báo; đọc sau UPDATE, cùng giao dịch.
      if (!account.mustChangePassword) await this.notices.acknowledge(tx, account.id, session.createdAt);
      const resetNotices = await this.notices.forSession(account.id, session.createdAt, tx);
      // SPEC-1/R-19: đúng một bản ghi audit cho lần đăng nhập, cùng giao dịch với phiên; SPEC-1/R-15: một dòng lịch sử bảo mật.
      await this.audit.append({ actor: account.address, target: account.address, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.success }, tx);
      // `at` theo đồng hồ app (cùng mốc `$t` của lượt), như thông báo và lịch sử của TK-12.
      await tx.query("INSERT INTO security_history (account_id, kind, actor, at, source_ip) VALUES ($1, 'login', $2, $3, $4)", [
        account.id,
        account.address,
        turn.now,
        // security_history.source_ip NOT NULL: request không có IP hợp lệ (không xảy ra sau Caddy) thì ghi cùng khóa nguồn chung.
        source ?? UNKNOWN_SOURCE_KEY,
      ]);
      return { kind: 'opened', cookie: session.cookie, resetNotices };
    });

    // Lỗi chỉ ném sau khi giao dịch đã commit: ném trong giao dịch sẽ rollback dòng thất bại và audit.
    if (outcome.kind === 'locked') throw tooManyAttempts(outcome.lockedMinutes);
    if (outcome.kind === 'hub') {
      // Gửi cảnh báo sau khi trả phản hồi (setImmediate trong service), lỗi chỉ ghi log: người dùng luôn nhận cùng thông báo.
      if (outcome.hub === 'no_hub') this.alerts.notifyNoHub({ id: account!.id, address: account!.address });
      else this.alerts.notifyHubUnreachable(account!.hubId!);
      throw outcome.hub === 'no_hub' ? accountNotSetUp() : mailboxUnavailable();
    }
    if (outcome.kind === 'failed') {
      for (const scope of outcome.locksCreated) this.throttle.logLocked(scope);
      throw genericLoginFailure();
    }
    return {
      role: account!.role,
      displayName: account!.displayName,
      mustChangePassword: account!.mustChangePassword,
      resetNotices: outcome.resetNotices,
      cookie: outcome.cookie,
    };
  }

  // SPEC-1/R-09, DSN-1/RZ-09, API-02: thu hồi phiên của token rồi mới trả (người gọi trả 204 sau khi hàm này commit). Token thiếu, hết hạn,
  // đã thu hồi hay sai định dạng không phải lỗi. SPEC-1/R-19: đúng một bản ghi audit khi có phiên bị thu hồi, cùng giao dịch với việc xóa.
  async logout(token: string | undefined, sourceIp: string | null): Promise<void> {
    if (token === undefined) return;
    const source = normalizeIp(sourceIp);
    await withTransaction(this.pool, async (tx) => {
      const address = await this.sessions.revoke(token, tx);
      if (address !== null) {
        await this.audit.append({ actor: address, target: address, sourceIp: source, action: LOGIN_AUDIT.logoutAction, result: LOGIN_AUDIT.success }, tx);
      }
    });
  }
}
