// Máy trạng thái "Bản phát hành", chiều đi tới (SPEC-4 mục 4; DSN-1/API-97, DSN-1/DM-45).
// Thuần: `decideForward` chỉ nhận trạng thái và sự kiện, trả trạng thái mới hoặc mã từ chối. Kho bản ghi (release
// repository) tiêm vào qua giao diện; module này không biết DB. Chiều rollback thuộc task khác, nên sự kiện `rollback`
// chưa có ở đây và bị từ chối như sự kiện lạ.

// DM-45: bảy giá trị của release_state, theo thứ tự trong enum.
export const RELEASE_STATES = [
  'built',
  'passed_staging',
  'live',
  'live_check_failed',
  'failed',
  'rolled_back',
  'replaced',
] as const;
export type ReleaseState = (typeof RELEASE_STATES)[number];

// Các sự kiện chiều đi tới, theo cột của lưới SPEC-4 mục 4.
export const FORWARD_EVENTS = ['run_staging', 'deploy_production', 'rerun_live_check', 'newer_release_live'] as const;
export type ForwardEventName = (typeof FORWARD_EVENTS)[number];

// Guard là boolean nhận từ pipeline: staging_ok, deploy_ok, live_check_ok (SPEC-4 mục 4).
export type ForwardEvent =
  | { event: 'run_staging'; staging_ok: boolean }
  | { event: 'deploy_production'; deploy_ok: false; live_check_ok?: boolean }
  | { event: 'deploy_production'; deploy_ok: true; live_check_ok: boolean }
  | { event: 'rerun_live_check'; live_check_ok: boolean }
  | { event: 'newer_release_live' };

// Mã từ chối ổn định; thông báo là câu cố định, không bao giờ chép id, tên sự kiện, trạng thái hay lỗi của kho.
export type ReleaseTransitionCode =
  | 'invalid_input'
  | 'unknown_event'
  | 'unknown_state'
  | 'release_not_found'
  | 'transition_forbidden'
  | 'previous_release_invalid'
  | 'concurrent_change'
  | 'repository_failed';

const MESSAGES: Record<ReleaseTransitionCode, string> = {
  invalid_input: 'release-state: đầu vào không hợp lệ',
  unknown_event: 'release-state: sự kiện không được hỗ trợ',
  unknown_state: 'release-state: trạng thái bản phát hành không hợp lệ',
  release_not_found: 'release-state: không tìm thấy bản phát hành',
  transition_forbidden: 'release-state: lưới trạng thái từ chối sự kiện này ở trạng thái hiện tại',
  previous_release_invalid: 'release-state: bản trước của bản phát hành không hợp lệ',
  concurrent_change: 'release-state: bản phát hành vừa bị đổi bởi một lần ghi khác',
  repository_failed: 'release-state: kho bản ghi lỗi',
};

export class ReleaseTransitionError extends Error {
  constructor(readonly code: ReleaseTransitionCode) {
    super(MESSAGES[code]);
    this.name = 'ReleaseTransitionError';
  }
}

export type ForwardDecision = { ok: true; to: ReleaseState } | { ok: false; code: ReleaseTransitionCode };

const forbidden: ForwardDecision = { ok: false, code: 'transition_forbidden' };

function isReleaseState(value: unknown): value is ReleaseState {
  return typeof value === 'string' && (RELEASE_STATES as readonly string[]).includes(value);
}

function target(to: ReleaseState): ForwardDecision {
  return { ok: true, to };
}

// Guard là boolean thật (kiểu chặt): thiếu hoặc sai kiểu thì không hợp lệ. live_check_ok của deploy_production chỉ có
// nghĩa khi deploy_ok là true; khi có mặt thì vẫn phải là boolean.
function hasValidGuards(name: ForwardEventName, fields: Record<string, unknown>): boolean {
  const isBoolean = (key: string) => typeof fields[key] === 'boolean';
  switch (name) {
    case 'run_staging':
      return isBoolean('staging_ok');
    case 'deploy_production':
      if (!isBoolean('deploy_ok')) return false;
      return fields.deploy_ok === true ? isBoolean('live_check_ok') : !('live_check_ok' in fields) || isBoolean('live_check_ok');
    case 'rerun_live_check':
      return isBoolean('live_check_ok');
    case 'newer_release_live':
      return true;
  }
}

function isForwardEventName(value: unknown): value is ForwardEventName {
  return typeof value === 'string' && (FORWARD_EVENTS as readonly string[]).includes(value);
}

// Sự kiện lạ hoặc guard sai kiểu: từ chối, không đoán.
function eventProblem(event: unknown): 'unknown_event' | 'invalid_input' | null {
  if (typeof event !== 'object' || event === null) return 'invalid_input';
  const fields = event as Record<string, unknown>;
  if (!isForwardEventName(fields.event)) return 'unknown_event';
  return hasValidGuards(fields.event, fields) ? null : 'invalid_input';
}

// Một ô của lưới: ô cấm trả `transition_forbidden`, ô "không đổi" trả chính trạng thái hiện tại.
export function decideForward(state: ReleaseState, event: ForwardEvent): ForwardDecision {
  if (!isReleaseState(state)) return { ok: false, code: 'unknown_state' };
  const problem = eventProblem(event);
  if (problem !== null) return { ok: false, code: problem };
  switch (event.event) {
    case 'run_staging':
      // X-01 (staging_ok), X-02 (not staging_ok); mọi trạng thái khác từ chối.
      if (state !== 'built') return forbidden;
      return target(event.staging_ok === true ? 'passed_staging' : 'failed');
    case 'deploy_production':
      // Bản chưa qua staging (built), failed hay rolled_back không được đưa lên production.
      // SPEC-4/R-01 SPEC-4/R-02
      if (state !== 'passed_staging') return forbidden;
      // X-09 (not deploy_ok), X-03 (deploy_ok and live_check_ok), X-04 (deploy_ok and not live_check_ok).
      if (event.deploy_ok !== true) return target('failed');
      return target(event.live_check_ok === true ? 'live' : 'live_check_failed');
    case 'rerun_live_check':
      // X-12 (live_check_ok), X-13 (not live_check_ok); chỉ bản ở "live, kiểm lỗi" (SPEC-4/R-02).
      if (state !== 'live_check_failed') return forbidden;
      return target(event.live_check_ok === true ? 'live' : 'live_check_failed');
    case 'newer_release_live':
      // Sự kiện nội bộ của máy (X-07: do chính máy phát ra khi bản mới qua kiểm live, xem `apply`) cho tới khi TK-33
      // quyết định có lộ nó ra lệnh `release-state` hay không.
      // X-07: bản live thành replaced khi bản mới qua kiểm live; failed, rolled_back, replaced: không đổi.
      if (state === 'live') return target('replaced');
      if (state === 'failed' || state === 'rolled_back' || state === 'replaced') return target(state);
      // built, passed_staging, live_check_failed: "không xảy ra" vì chỉ một lần phát hành chạy (SPEC-4/R-02).
      return forbidden;
    default:
      return { ok: false, code: 'unknown_event' };
  }
}

const GUARDS_BY_EVENT: Record<ForwardEventName, readonly string[]> = {
  run_staging: ['staging_ok'],
  deploy_production: ['deploy_ok', 'live_check_ok'],
  rerun_live_check: ['live_check_ok'],
  newer_release_live: [],
};

// Đầu vào từ ngoài: kiểm kiểu chặt, đúng bộ trường, không trường thừa. Thiếu hoặc sai kiểu thì từ chối (fail-closed).
export function parseForwardEvent(input: unknown): ForwardEvent {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ReleaseTransitionError('invalid_input');
  const fields = input as Record<string, unknown>;
  if (!isForwardEventName(fields.event)) throw new ReleaseTransitionError('unknown_event');
  const allowed = GUARDS_BY_EVENT[fields.event];
  if (Object.keys(fields).some((key) => key !== 'event' && !allowed.includes(key))) {
    throw new ReleaseTransitionError('invalid_input');
  }
  const problem = eventProblem(fields);
  if (problem !== null) throw new ReleaseTransitionError(problem);
  return fields as unknown as ForwardEvent;
}

// Bản ghi tối thiểu mà máy cần từ bảng `release` (DM-45): id, state, previous_release_id (SPEC-4/T-11).
export interface ReleaseRecord {
  id: string;
  state: ReleaseState;
  previousReleaseId: string | null;
}

// Một thay đổi so-sánh-rồi-ghi: chỉ áp khi bản ghi đang ở `from`. `previousReleaseId` chỉ ghi khi có mặt.
export interface ReleaseChange {
  id: string;
  from: ReleaseState;
  to: ReleaseState;
  previousReleaseId?: string | null;
}

// Tính loại trừ giữa `findLive` và `apply` (chỉ một lần phát hành chạy, SPEC-4/R-02) do `release_lock` (TK-34) bảo đảm,
// không do máy này. Kho thật (TK-33) vẫn phải so-sánh-rồi-ghi trong một giao dịch, để bản ghi bị đổi bởi nơi khác thì
// `apply` trả `false` thay vì ghi đè.
export interface ReleaseRepository {
  find(id: string): Promise<ReleaseRecord | null>;
  // Bản đang ở trạng thái live (S-03) của môi trường, nếu có.
  findLive(): Promise<ReleaseRecord | null>;
  // Áp mọi thay đổi trong một giao dịch, hoặc không thay đổi gì. Trả đúng `true` khi áp xong; `false` khi một bản
  // ghi không còn ở `from` (bị đổi bởi lần ghi khác).
  apply(changes: readonly ReleaseChange[]): Promise<boolean>;
}

export interface ReleaseTransitionResult {
  releaseId: string;
  from: ReleaseState;
  to: ReleaseState;
}

async function viaRepository<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    // Lỗi của kho (chuỗi kết nối, SQL, địa chỉ máy) không đi lên: chỉ mã cố định. Máy cố ý bỏ nguyên nhân gốc (không
    // log, không `cause`), nên kho (TK-33) phải tự ghi log nguyên nhân gốc, đã che bí mật, trước khi ném.
    throw new ReleaseTransitionError('repository_failed');
  }
}

export class ReleaseStateMachine {
  constructor(private readonly repository: ReleaseRepository) {}

  async apply(releaseId: string, input: unknown): Promise<ReleaseTransitionResult> {
    if (typeof releaseId !== 'string' || releaseId === '') throw new ReleaseTransitionError('invalid_input');
    const event = parseForwardEvent(input);
    const record = await viaRepository(() => this.repository.find(releaseId));
    if (record === null) throw new ReleaseTransitionError('release_not_found');

    const decision = decideForward(record.state, event);
    if (!decision.ok) throw new ReleaseTransitionError(decision.code);
    const result = { releaseId, from: record.state, to: decision.to };
    // "Không đổi" và X-13: không ghi gì, không rollback tự động.
    if (decision.to === record.state) return result;

    const changes: ReleaseChange[] = [{ id: releaseId, from: record.state, to: decision.to }];
    if (event.event === 'deploy_production' && decision.to !== 'failed') {
      // SPEC-4/T-11, SPEC-4/AC-108: bản trước là bản đang live lúc này; ghi ngay khi lên production (kể cả
      // "live, kiểm lỗi") để nó là đích rollback; nó chỉ thành replaced khi bản mới qua kiểm live (X-07).
      // `findLive` rồi `apply` không nguyên tử: release_lock (TK-34) bảo đảm không có lần phát hành khác chen vào,
      // còn so-sánh-rồi-ghi của `apply` là lớp chặn cuối nếu khóa bị bỏ lỡ.
      const live = await viaRepository(() => this.repository.findLive());
      changes[0].previousReleaseId = live === null ? null : live.id;
      if (decision.to === 'live' && live !== null) changes.push(this.replacement(live));
    } else if (event.event === 'rerun_live_check' && decision.to === 'live' && record.previousReleaseId !== null) {
      // X-12 rồi X-07: bản trước thành replaced.
      const previous = await viaRepository(() => this.repository.find(record.previousReleaseId as string));
      if (previous === null) throw new ReleaseTransitionError('previous_release_invalid');
      const change = this.replacement(previous);
      if (change.from !== change.to) changes.push(change);
    }

    const applied = await viaRepository(() => this.repository.apply(changes));
    if (applied !== true) throw new ReleaseTransitionError('concurrent_change');
    return result;
  }

  // X-07 áp lên bản trước; ô bị cấm (built, passed_staging, live_check_failed) nghĩa là dữ liệu bất nhất: từ chối.
  private replacement(previous: ReleaseRecord): ReleaseChange {
    const decision = decideForward(previous.state, { event: 'newer_release_live' });
    if (!decision.ok) throw new ReleaseTransitionError('previous_release_invalid');
    return { id: previous.id, from: previous.state, to: decision.to };
  }
}
