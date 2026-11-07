import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { SSM_CLIENT } from '../../src/mail/mail.module';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { discoverRoutes } from '../support/routes';
import { FORBIDDEN_OPS_ACTIONS, NOT_OPS_ROUTES, type OpsProbe } from './forbidden-ops-actions';

// PLAN-5/TK-19: mặt cắt "app không có chức năng vận hành" (SPEC-4/R-23, quyền P-03 tới P-08: alias và admin đều N).
// Danh sách việc cấm ở forbidden-ops-actions.ts; route Nest mới khớp một việc ở đó tự làm test này đỏ.

describe('app không có chức năng vận hành (PLAN-5/TK-19)', () => {
  let harness: Harness;
  const cookies: Record<'alias' | 'admin', string> = { alias: '', admin: '' };
  let v2Id: string;

  const login = async (address: string, password: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, password }),
    });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };

  const send = async (cookie: string, probe: OpsProbe): Promise<number> => {
    const response = await fetch(`${harness.baseUrl}${probe.path}`, {
      method: probe.method,
      headers: { cookie, 'content-type': 'application/json' },
      ...(probe.body === undefined ? {} : { body: JSON.stringify(probe.body) }),
    });
    await response.text();
    return response.status;
  };

  const snapshot = async () => ({
    audit: (await harness.pool.query('SELECT * FROM audit_entry ORDER BY id')).rows,
    release: (await harness.pool.query('SELECT id, state, rolled_back_once FROM release ORDER BY created_at, id')).rows,
    releaseLock: (await harness.pool.query('SELECT * FROM release_lock')).rows,
    inviteProofVersions: (await harness.pool.query('SELECT * FROM invite_proof_switch_version')).rows,
  });

  // Thử mọi probe của các việc chọn, bằng cả phiên alias và phiên admin: từng yêu cầu bị từ chối (4xx) và không gì đổi.
  const attempt = async (permissions: readonly string[]): Promise<void> => {
    const before = await snapshot();
    const actions = FORBIDDEN_OPS_ACTIONS.filter((action) => permissions.includes(action.permission));
    expect(actions).toHaveLength(permissions.length);
    for (const role of ['alias', 'admin'] as const) {
      for (const action of actions) {
        for (const probe of action.probes) {
          const status = await send(cookies[role], probe);
          expect({ role, action: action.label, probe: `${probe.method} ${probe.path}`, refused: status >= 400 && status < 500 }).toMatchObject({ refused: true });
        }
      }
    }
    expect(await snapshot()).toEqual(before);
  };

  beforeAll(async () => {
    harness = await startHarness();
    // Bảng bản phát hành (0008) và phiên bản công tắc (0051) không nằm trong bộ migration của harness: thêm để kiểm trạng thái không đổi.
    for (const file of ['0008_release.sql', '0051_invite_proof_switch_version.sql']) {
      await harness.pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    }
    // SPEC-4/AC-112: v1 là bản trước, v2 ở "live, kiểm lỗi".
    const v1 = await harness.pool.query<{ id: string }>(
      "INSERT INTO release (version_id, digest, state, run_id) VALUES ('v1', 'sha256:v1', 'live', 'run-1') RETURNING id",
    );
    const v2 = await harness.pool.query<{ id: string }>(
      "INSERT INTO release (version_id, digest, state, run_id, previous_release_id) VALUES ('v2', 'sha256:v2', 'live_check_failed', 'run-2', $1) RETURNING id",
      [v1.rows[0]!.id],
    );
    v2Id = v2.rows[0]!.id;
    const alias = await seedAccount(harness.pool, { role: 'alias', hubId: await seedHub(harness.pool) });
    const admin = await seedAccount(harness.pool, { role: 'admin', hubId: null });
    cookies.alias = await login(alias.account.address, alias.password);
    cookies.admin = await login(admin.account.address, admin.password);
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('SPEC-4/AC-38 không route Nest nào làm việc vận hành; alias và admin thử gửi cảnh báo thử, rollback, khôi phục sao lưu, đổi cài đặt hay feature switch: bị từ chối, không gì đổi', async () => {
    const routes = discoverRoutes(harness.app);
    expect(routes.length).toBeGreaterThan(0);
    const offending = routes
      .map((route) => `${route.method} ${route.path}`)
      .filter((route) => !(route in NOT_OPS_ROUTES))
      .filter((route) => FORBIDDEN_OPS_ACTIONS.some((action) => action.pattern.test(route.split(' ')[1]!)));
    // SPEC-4/R-23: app không có vai trò Operator và không có chức năng vận hành.
    expect(offending).toEqual([]);
    expect(routes.flatMap((route) => route.roles ?? [])).not.toContain('operator');
    await attempt(FORBIDDEN_OPS_ACTIONS.map((action) => action.permission));
  });

  it('SPEC-4/AC-127 alias và admin thử tắt hoặc bật công tắc bằng chứng mời mail: bị từ chối, công tắc không đổi, không bản ghi audit nào được tạo', async () => {
    // Client SSM của app chỉ đọc tham số: app không có cách ghi công tắc (SPEC-4/R-23, DSN-1/RZ-99).
    expect(Object.keys(harness.app.get(SSM_CLIENT) as object)).toEqual(['getParameter']);
    const auditBefore = await harness.pool.query("SELECT count(*)::int AS n FROM audit_entry WHERE action = 'invite_proof_switch_changed'");
    await attempt(['SPEC-4/P-08']);
    const auditAfter = await harness.pool.query("SELECT count(*)::int AS n FROM audit_entry WHERE action = 'invite_proof_switch_changed'");
    expect(auditAfter.rows[0].n).toBe(auditBefore.rows[0].n);
    expect((await harness.pool.query('SELECT count(*)::int AS n FROM invite_proof_switch_version')).rows[0].n).toBe(0);
  });

  it('SPEC-4/AC-112 v2 ở "live, kiểm lỗi": alias và admin thử chạy lại kiểm live bị từ chối, v2 vẫn ở live_check_failed', async () => {
    await attempt(['SPEC-4/P-07']);
    const v2 = await harness.pool.query('SELECT state FROM release WHERE id = $1', [v2Id]);
    expect(v2.rows[0].state).toBe('live_check_failed');
  });
});
