// Máy trạng thái "Bản phát hành", chiều đi tới và chiều rollback (SPEC-4 mục 4; DSN-1/API-97, DSN-1/DM-45).
// Thuần: `decideForward` và `decideRollback` chỉ nhận trạng thái cùng sự kiện (hoặc guard), trả trạng thái mới hoặc mã
// từ chối. Kho bản ghi (release repository) tiêm vào qua giao diện; module này không biết DB.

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

// Sự kiện rollback (SPEC-4/X-05, X-06, X-10). `apply(releaseId, ...)` nhận id của bản đang phục vụ production (bản ở
// "live, kiểm lỗi" nếu có, nếu không thì bản live). `target_release_id` là bản đích do Operator nêu; bỏ trống thì đích
// là bản trước của bản đó. Chỉ bản trước (SPEC-4/T-11) là đích hợp lệ (SPEC-4/R-03). Ba guard has_previous, is_previous,
// restored do máy tự tính từ kho, không nhận từ ngoài.
export interface RollbackEvent {
  event: 'rollback';
  target_release_id?: string;
}

export interface RollbackGuards {
  has_previous: boolean;
  is_previous: boolean;
  restored: boolean;
}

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
export type RollbackDecision = ForwardDecision;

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

// Một ô của cột rollback. Guard là boolean thật; kiểu sai thì từ chối chứ không đọc như true hay false.
// `is_previous` nghĩa là bản này đóng vai đích (bản trước của bản đang bị rollback); không thì nó là bản bị rollback.
export function decideRollback(state: ReleaseState, guards: RollbackGuards): RollbackDecision {
  if (!isReleaseState(state)) return { ok: false, code: 'unknown_state' };
  if (
    typeof guards !== 'object' ||
    guards === null ||
    typeof guards.has_previous !== 'boolean' ||
    typeof guards.is_previous !== 'boolean' ||
    typeof guards.restored !== 'boolean'
  ) {
    return { ok: false, code: 'invalid_input' };
  }
  if (guards.is_previous) {
    // X-06 (replaced trở lại live); bản S-03 là đích của một bản S-08 bị rollback: giữ S-03, không đổi.
    return state === 'live' || state === 'replaced' ? target('live') : forbidden;
  }
  switch (state) {
    case 'live':
      // X-05 (SPEC-4/R-03): chỉ khi có bản trước và chưa restored; bản đầu tiên, hoặc sau một lần rollback: từ chối.
      return guards.has_previous && !guards.restored ? target('rolled_back') : forbidden;
    case 'live_check_failed':
      // X-10: cố ý không có `not restored`; bản "live, kiểm lỗi" luôn rollback được nếu có bản trước.
      return guards.has_previous ? target('rolled_back') : forbidden;
    default:
      // built, passed_staging, failed, rolled_back: từ chối; replaced không là đích (bản khác): từ chối (SPEC-4/R-03).
      return forbidden;
  }
}

// Đầu vào rollback từ ngoài: đúng bộ trường, kiểu chặt.
export function parseRollbackEvent(input: unknown): RollbackEvent {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ReleaseTransitionError('invalid_input');
  const fields = input as Record<string, unknown>;
  if (fields.event !== 'rollback') throw new ReleaseTransitionError('unknown_event');
  if (Object.keys(fields).some((key) => key !== 'event' && key !== 'target_release_id')) {
    throw new ReleaseTransitionError('invalid_input');
  }
  if ('target_release_id' in fields && (typeof fields.target_release_id !== 'string' || fields.target_release_id === '')) {
    throw new ReleaseTransitionError('invalid_input');
  }
  return fields as unknown as RollbackEvent;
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

// Bản ghi tối thiểu mà máy cần từ bảng `release` (DM-45): id, state, previous_release_id (SPEC-4/T-11) và
// rolled_back_once (DSN-1/RZ-79: đặt trên bản live được khôi phục bởi rollback từ live, tức guard `restored`). Kho phải
// trả boolean thật; sai kiểu lúc chạy là kho sai hợp đồng, máy từ chối `repository_failed` (không đoán `restored`).
export interface ReleaseRecord {
  id: string;
  state: ReleaseState;
  previousReleaseId: string | null;
  rolledBackOnce: boolean;
}

// Một thay đổi so-sánh-rồi-ghi: chỉ áp khi bản ghi đang ở `from`. `previousReleaseId` chỉ ghi khi có mặt.
export interface ReleaseChange {
  id: string;
  from: ReleaseState;
  to: ReleaseState;
  previousReleaseId?: string | null;
  // Chỉ ghi khi có mặt (rollback từ live đặt true trên bản được khôi phục).
  rolledBackOnce?: boolean;
}

// Khi bản đích đã ở `live` (rollback từ bản live_check_failed) thì không có ReleaseChange nào cho nó, nên so-sánh-rồi-ghi
// của `apply` không phát hiện nếu nó bị đổi đồng thời; `release_lock` (TK-34) bảo đảm không có lần ghi khác chen vào.
// Tính loại trừ giữa `findLive` và `apply` (chỉ một lần phát hành chạy, SPEC-4/R-02) do `release_lock` (TK-34) bảo đảm,
// không do máy này. Kho thật (TK-33) vẫn phải so-sánh-rồi-ghi trong một giao dịch, để bản ghi bị đổi bởi nơi khác thì
// `apply` trả `false` thay vì ghi đè.
export interface ReleaseRepository {
  find(id: string): Promise<ReleaseRecord | null>;
  // Bản đang ở trạng thái live (S-03) của môi trường, nếu có.
  findLive(): Promise<ReleaseRecord | null>;
  // Bản đang ở live_check_failed (S-08) của môi trường, nếu có. Máy dùng nó để ép SPEC-4 mục 4: rollback áp dụng cho
  // bản đang phục vụ production (S-08 nếu có, nếu không mới là S-03). TK-33 hiện thực bằng một truy vấn theo `state`.
  findLiveCheckFailed(): Promise<ReleaseRecord | null>;
  // Áp mọi thay đổi trong một giao dịch, hoặc không thay đổi gì. Trả đúng `true` khi áp xong; `false` khi một bản
  // ghi không còn ở `from` (bị đổi bởi lần ghi khác).
  apply(changes: readonly ReleaseChange[]): Promise<boolean>;
}

export interface ReleaseTransitionResult {
  releaseId: string;
  from: ReleaseState;
  to: ReleaseState;
  // Chỉ có ở rollback: bản được khôi phục (version live trở về nó).
  restoredReleaseId?: string;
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
    const isRollback = typeof input === 'object' && input !== null && (input as { event?: unknown }).event === 'rollback';
    const event = isRollback ? parseRollbackEvent(input) : parseForwardEvent(input);
    const record = await viaRepository(() => this.repository.find(releaseId));
    if (record === null) throw new ReleaseTransitionError('release_not_found');
    if (event.event === 'rollback') return this.rollback(record, event);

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

  // X-05, X-10 trên bản đang phục vụ production và X-06 (hoặc "giữ S-03") trên bản đích, trong một lần ghi.
  private async rollback(record: ReleaseRecord, event: RollbackEvent): Promise<ReleaseTransitionResult> {
    // Kho sai hợp đồng (rolled_back_once không phải boolean): từ chối, không đoán restored.
    if (typeof record.rolledBackOnce !== 'boolean') throw new ReleaseTransitionError('repository_failed');
    const previousId = record.previousReleaseId;
    // has_previous: một id không rỗng; undefined hay chuỗi rỗng nghĩa là không có bản trước.
    const hasPrevious = typeof previousId === 'string' && previousId !== '';
    const serving = decideRollback(record.state, {
      has_previous: hasPrevious,
      is_previous: false,
      restored: record.rolledBackOnce,
    });
    if (!serving.ok) throw new ReleaseTransitionError(serving.code);
    if (record.state === 'live') {
      // SPEC-4 mục 4: có bản live_check_failed thì chính nó mới là bản đang phục vụ production, không phải bản live.
      const failedCheck = await viaRepository(() => this.repository.findLiveCheckFailed());
      if (failedCheck !== null) throw new ReleaseTransitionError('transition_forbidden');
    }
    // Chỉ bản trước (SPEC-4/T-11) là đích; tới đây previousId là chuỗi không rỗng vì has_previous là true.
    const targetId = event.target_release_id ?? (previousId as string);
    if (targetId !== previousId) throw new ReleaseTransitionError('transition_forbidden');

    const previous = await viaRepository(() => this.repository.find(targetId));
    if (previous === null) throw new ReleaseTransitionError('previous_release_invalid');
    const landing = decideRollback(previous.state, { has_previous: false, is_previous: true, restored: false });
    // Bản S-03 chỉ là đích hợp lệ khi bản bị rollback ở S-08; hai bản cùng live là dữ liệu bất nhất.
    if (!landing.ok || (previous.state === 'live' && record.state === 'live')) {
      throw new ReleaseTransitionError('previous_release_invalid');
    }

    // Đọc trước khi ghi: kho có thể trả cùng một đối tượng với thứ nó sẽ sửa.
    const { id, state } = record;
    const changes: ReleaseChange[] = [{ id, from: state, to: serving.to }];
    if (previous.state === 'replaced') {
      const change: ReleaseChange = { id: previous.id, from: previous.state, to: landing.to };
      // X-05 đặt rolled_back_once trên bản được khôi phục; X-10 không đặt (không tính là restored).
      if (state === 'live') change.rolledBackOnce = true;
      changes.push(change);
    }
    const applied = await viaRepository(() => this.repository.apply(changes));
    if (applied !== true) throw new ReleaseTransitionError('concurrent_change');
    return { releaseId: id, from: state, to: serving.to, restoredReleaseId: previous.id };
  }

  // X-07 áp lên bản trước; ô bị cấm (built, passed_staging, live_check_failed) nghĩa là dữ liệu bất nhất: từ chối.
  private replacement(previous: ReleaseRecord): ReleaseChange {
    const decision = decideForward(previous.state, { event: 'newer_release_live' });
    if (!decision.ok) throw new ReleaseTransitionError('previous_release_invalid');
    return { id: previous.id, from: previous.state, to: decision.to };
  }
}
