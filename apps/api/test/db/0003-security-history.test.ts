import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
// restrict_violation: mã trigger phải dùng để từ chối sửa và xóa lịch sử bảo mật.
const RESTRICT_VIOLATION = '23001';

// Dựng địa chỉ lúc chạy, không viết literal địa chỉ (cùng thói quen với test 0001, SPEC-4/AC-95).
const address = (local: string): string => `${local}@example.invalid`;

interface PgFailure {
  code?: string;
  constraint?: string;
  message?: string;
}

interface ColumnRow {
  column_name: string;
  udt_name: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
}

// Chỉ áp 0001 (cho bảng account của khóa ngoại) và 0003 vào thư mục riêng, không phụ thuộc migration khác.
describe('migration 0003 password_reset_notice và security_history (DSN-1/DM-13, DSN-1/DM-14)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  const failureOf = async (run: Promise<unknown>): Promise<PgFailure> => {
    try {
      await run;
    } catch (error) {
      return error as PgFailure;
    }
    throw new Error('câu lệnh lẽ ra phải bị DB từ chối nhưng đã thành công');
  };

  const columns = async (table: string): Promise<ColumnRow[]> =>
    (
      await pool.query<ColumnRow>(
        `SELECT column_name, udt_name, is_nullable, column_default
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      )
    ).rows;

  const insertAccount = async (role: 'alias' | 'admin' = 'alias'): Promise<string> => {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO account (address, display_name, role, state, password_hash, password_version)
       VALUES ($1, 'Ten Hien Thi', $2, 'enabled', '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', 1) RETURNING id`,
      [address(`a${Math.random().toString(36).slice(2)}`), role],
    );
    return result.rows[0]?.id ?? '';
  };

  const insertHistory = async (
    accountId: string,
    fields: { kind?: string; actor?: string; sourceIp?: string } = {},
  ): Promise<string> => {
    const result = await pool.query<{ id: string }>(
      'INSERT INTO security_history (account_id, kind, actor, source_ip) VALUES ($1, $2, $3, $4) RETURNING id',
      [accountId, fields.kind ?? 'login', fields.actor ?? address('actor'), fields.sourceIp ?? '203.0.113.7'],
    );
    return result.rows[0]?.id ?? '';
  };

  const insertNotice = async (accountId: string, adminId: string, adminAddress = address('admin')): Promise<string> => {
    const result = await pool.query<{ id: string }>(
      'INSERT INTO password_reset_notice (account_id, admin_id, admin_address) VALUES ($1, $2, $3) RETURNING id',
      [accountId, adminId, adminAddress],
    );
    return result.rows[0]?.id ?? '';
  };

  const count = async (table: string, accountId: string): Promise<number> =>
    (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE account_id = $1`, [accountId])).rows[0]
      ?.n ?? -1;

  const foreignKeys = async (table: string) =>
    (
      await pool.query(
        `SELECT a.attname AS column, c.confrelid::regclass::text AS target, c.confdeltype AS on_delete
           FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'f' AND c.conrelid = $1::regclass ORDER BY 1`,
        [table],
      )
    ).rows;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0003-'));
    for (const file of ['0001_hub_account.sql', '0003_security_history.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool.end();
    await database.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  // Schema dựng một lần ở beforeAll. Không TRUNCATE được (security_history chặn TRUNCATE): xóa account, cascade dọn
  // security_history và password_reset_notice.
  beforeEach(async () => {
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
  });

  it('DM-13: áp dụng tệp 0003_security_history và tạo hai bảng password_reset_notice, security_history', async () => {
    const applied = await pool.query("SELECT version, name FROM schema_migration WHERE version = '0003'");
    expect(applied.rows).toEqual([{ version: '0003', name: 'security_history' }]);
    const tables = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('password_reset_notice', 'security_history') ORDER BY 1",
    );
    expect(tables.rows).toEqual([{ table_name: 'password_reset_notice' }, { table_name: 'security_history' }]);
  });

  describe('bảng password_reset_notice (DM-13)', () => {
    it('DM-13: đúng các cột của DM, không cột nào ngoài DM', async () => {
      expect((await columns('password_reset_notice')).map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['id', 'uuid', 'NO'],
        ['account_id', 'uuid', 'NO'],
        ['admin_id', 'uuid', 'NO'],
        ['admin_address', 'text', 'NO'],
        ['at', 'timestamptz', 'NO'],
      ]);
    });

    it('DM-13: id có mặc định gen_random_uuid(), at mặc định là lúc ghi (so với now() của DB), dòng đọc lại đúng admin_id và admin_address', async () => {
      const accountId = await insertAccount();
      const adminId = await insertAccount('admin');
      const id = await insertNotice(accountId, adminId, address('admin.mot'));
      const row = (await pool.query('SELECT * FROM password_reset_notice WHERE id = $1', [id])).rows[0];
      expect((await columns('password_reset_notice')).find((c) => c.column_name === 'id')?.column_default).toBe('gen_random_uuid()');
      expect(row).toMatchObject({ id, account_id: accountId, admin_id: adminId, admin_address: address('admin.mot') });
      const recent = await pool.query(
        "SELECT at <= now() AND at > now() - interval '1 minute' AS ok FROM password_reset_notice WHERE id = $1",
        [id],
      );
      expect(recent.rows).toEqual([{ ok: true }]);
    });

    it('DM-13: id là khóa chính, một dòng cho mỗi lần đặt lại nên cùng admin đặt lại hai lần cho cùng tài khoản được hai dòng', async () => {
      const pk = await pool.query(
        `SELECT a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'p' AND c.conrelid = 'password_reset_notice'::regclass`,
      );
      expect(pk.rows).toEqual([{ attname: 'id' }]);
      const accountId = await insertAccount();
      const adminId = await insertAccount('admin');
      await insertNotice(accountId, adminId);
      await insertNotice(accountId, adminId);
      expect(await count('password_reset_notice', accountId)).toBe(2);
    });

    it.each([['account_id'], ['admin_id'], ['admin_address'], ['at']])('DM-13: %s bắt buộc, NULL bị từ chối (23502)', async (name) => {
      const accountId = await insertAccount();
      const values: Record<string, unknown> = {
        account_id: accountId,
        admin_id: '00000000-0000-4000-8000-000000000001',
        admin_address: address('admin'),
        at: new Date().toISOString(),
        [name]: null,
      };
      const failure = await failureOf(
        pool.query(
          'INSERT INTO password_reset_notice (account_id, admin_id, admin_address, at) VALUES ($1, $2, $3, $4)',
          [values.account_id, values.admin_id, values.admin_address, values.at],
        ),
      );
      expect(failure.code).toBe('23502');
    });

    it('DM-13: account_id là khóa ngoại tới account.id với ON DELETE CASCADE, và admin_id không có khóa ngoại', async () => {
      expect(await foreignKeys('password_reset_notice')).toEqual([{ column: 'account_id', target: 'account', on_delete: 'c' }]);
    });

    it('DM-13: account_id phải là một account có thật (23503)', async () => {
      const failure = await failureOf(insertNotice('00000000-0000-4000-8000-000000000000', '00000000-0000-4000-8000-000000000001'));
      expect(failure.code).toBe('23503');
    });

    it('DM-13: admin_id không có khóa ngoại, admin_id không tồn tại hoặc admin bị xóa thì dòng giữ nguyên với admin_address', async () => {
      const accountId = await insertAccount();
      const adminId = await insertAccount('admin');
      const withLiveAdmin = await insertNotice(accountId, adminId, address('admin.da.xoa'));
      const withUnknownAdmin = await insertNotice(accountId, '00000000-0000-4000-8000-000000000002');
      await pool.query('DELETE FROM account WHERE id = $1', [adminId]);
      const rows = (
        await pool.query('SELECT id, admin_id, admin_address FROM password_reset_notice WHERE account_id = $1 ORDER BY admin_address', [accountId])
      ).rows;
      expect(rows.map((row) => row.id).sort()).toEqual([withLiveAdmin, withUnknownAdmin].sort());
      expect(rows.find((row) => row.id === withLiveAdmin)).toMatchObject({ admin_id: adminId, admin_address: address('admin.da.xoa') });
    });

    it('DM-13: xóa account xóa theo mọi dòng thông báo của account đó, không đụng account khác', async () => {
      const gone = await insertAccount();
      const kept = await insertAccount();
      const adminId = await insertAccount('admin');
      await insertNotice(gone, adminId);
      await insertNotice(gone, adminId);
      await insertNotice(kept, adminId);
      await pool.query('DELETE FROM account WHERE id = $1', [gone]);
      expect(await count('password_reset_notice', gone)).toBe(0);
      expect(await count('password_reset_notice', kept)).toBe(1);
    });
  });

  describe('bảng security_history (DM-14)', () => {
    it('DM-14: đúng các cột của DM, không cột nào ngoài DM', async () => {
      expect((await columns('security_history')).map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['id', 'uuid', 'NO'],
        ['account_id', 'uuid', 'NO'],
        ['kind', 'security_history_kind', 'NO'],
        ['actor', 'text', 'NO'],
        ['at', 'timestamptz', 'NO'],
        ['source_ip', 'inet', 'NO'],
      ]);
    });

    it('DM-14: id có mặc định gen_random_uuid(), at mặc định là lúc ghi (so với now() của DB), dòng đọc lại đúng kind, actor, source_ip', async () => {
      const accountId = await insertAccount();
      const id = await insertHistory(accountId, { kind: 'password_reset', actor: address('admin.mot'), sourceIp: '198.51.100.9' });
      const row = (await pool.query('SELECT * FROM security_history WHERE id = $1', [id])).rows[0];
      expect((await columns('security_history')).find((c) => c.column_name === 'id')?.column_default).toBe('gen_random_uuid()');
      expect(row).toMatchObject({
        id,
        account_id: accountId,
        kind: 'password_reset',
        actor: address('admin.mot'),
        source_ip: '198.51.100.9',
      });
      const recent = await pool.query(
        "SELECT at <= now() AND at > now() - interval '1 minute' AS ok FROM security_history WHERE id = $1",
        [id],
      );
      expect(recent.rows).toEqual([{ ok: true }]);
    });

    it('DM-14: id là khóa chính', async () => {
      const pk = await pool.query(
        `SELECT a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'p' AND c.conrelid = 'security_history'::regclass`,
      );
      expect(pk.rows).toEqual([{ attname: 'id' }]);
    });

    it.each([['password_reset'], ['login']])('DM-14: kind nhận giá trị %s', async (kind) => {
      const accountId = await insertAccount();
      await insertHistory(accountId, { kind });
      expect(await count('security_history', accountId)).toBe(1);
    });

    // kind là enum (không phải CHECK) để thêm giá trị sau bằng ADD VALUE: bộ dò migration cấm DROP CONSTRAINT.
    it('DM-14: kind là enum security_history_kind đúng hai giá trị password_reset, login', async () => {
      const labels = await pool.query<{ enumlabel: string }>(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = 'security_history_kind' ORDER BY e.enumsortorder`,
      );
      expect(labels.rows.map((row) => row.enumlabel)).toEqual(['password_reset', 'login']);
    });

    it.each([['logout'], ['Login'], ['password-reset'], ['']])(
      'DM-14: kind "%s" ngoài enum bị từ chối (22P02)',
      async (kind) => {
        const accountId = await insertAccount();
        const failure = await failureOf(insertHistory(accountId, { kind }));
        expect(failure.code).toBe('22P02');
      },
    );

    // source_ip là inet cho nhất quán với audit_entry; ClientIpResolver (PLAN-2/TK-07) phải luôn trả IP hợp lệ.
    it.each([['203.0.113.7'], ['2001:db8::1'], ['::1']])('DM-14: source_ip %s là IP hợp lệ, đọc lại đúng', async (ip) => {
      const accountId = await insertAccount();
      const id = await insertHistory(accountId, { sourceIp: ip });
      const row = (await pool.query('SELECT source_ip FROM security_history WHERE id = $1', [id])).rows[0];
      expect(row).toEqual({ source_ip: ip });
    });

    it.each([['not-an-ip'], ['unknown'], ['203.0.113.256'], ['203.0.113.7:443'], ['']])(
      'DM-14: source_ip "%s" không phải IP bị từ chối (22P02)',
      async (ip) => {
        const accountId = await insertAccount();
        const failure = await failureOf(insertHistory(accountId, { sourceIp: ip }));
        expect(failure.code).toBe('22P02');
      },
    );

    it.each([['account_id'], ['kind'], ['actor'], ['at'], ['source_ip']])('DM-14: %s bắt buộc, NULL bị từ chối (23502)', async (name) => {
      const accountId = await insertAccount();
      const values: Record<string, unknown> = {
        account_id: accountId,
        kind: 'login',
        actor: address('actor'),
        at: new Date().toISOString(),
        source_ip: '203.0.113.7',
        [name]: null,
      };
      const failure = await failureOf(
        pool.query('INSERT INTO security_history (account_id, kind, actor, at, source_ip) VALUES ($1, $2, $3, $4, $5)', [
          values.account_id,
          values.kind,
          values.actor,
          values.at,
          values.source_ip,
        ]),
      );
      expect(failure.code).toBe('23502');
    });

    it('DM-14: account_id là khóa ngoại tới account.id với ON DELETE CASCADE', async () => {
      expect(await foreignKeys('security_history')).toEqual([{ column: 'account_id', target: 'account', on_delete: 'c' }]);
    });

    it('DM-14: account_id phải là một account có thật (23503)', async () => {
      const failure = await failureOf(insertHistory('00000000-0000-4000-8000-000000000000'));
      expect(failure.code).toBe('23503');
    });
  });

  describe('bất biến của security_history (DM-14, SPEC-1/R-15)', () => {
    const rowCount = async (id: string): Promise<number> =>
      (await pool.query('SELECT 1 FROM security_history WHERE id = $1', [id])).rowCount ?? -1;

    it.each([
      ['kind', "kind = 'password_reset'"],
      ['actor', "actor = 'someone-else'"],
      ['at', "at = now() - interval '40 days'"],
      ['source_ip', "source_ip = '192.0.2.1'"],
      ['account_id', 'account_id = (SELECT id FROM account WHERE id <> security_history.account_id LIMIT 1)'],
    ])('DM-14: UPDATE cột %s bị từ chối (23001) và dòng giữ nguyên', async (_column, assignment) => {
      const owner = await insertAccount();
      await insertAccount();
      const id = await insertHistory(owner, { kind: 'login', actor: address('actor'), sourceIp: '203.0.113.7' });
      const before = (await pool.query('SELECT * FROM security_history WHERE id = $1', [id])).rows[0];
      const failure = await failureOf(pool.query(`UPDATE security_history SET ${assignment} WHERE id = $1`, [id]));
      expect(failure.code).toBe(RESTRICT_VIOLATION);
      expect((await pool.query('SELECT * FROM security_history WHERE id = $1', [id])).rows[0]).toEqual(before);
    });

    it('DM-14: UPDATE không đổi giá trị nào (đặt lại đúng giá trị cũ) và UPDATE nhiều dòng cũng bị từ chối, không dòng nào đổi', async () => {
      const accountId = await insertAccount();
      const first = await insertHistory(accountId, { actor: address('mot') });
      await insertHistory(accountId, { actor: address('hai') });
      const same = await failureOf(pool.query('UPDATE security_history SET kind = kind WHERE id = $1', [first]));
      expect(same.code).toBe(RESTRICT_VIOLATION);
      const all = await failureOf(pool.query("UPDATE security_history SET actor = 'x'"));
      expect(all.code).toBe(RESTRICT_VIOLATION);
      const actors = (await pool.query('SELECT actor FROM security_history ORDER BY actor')).rows;
      expect(actors).toEqual([{ actor: address('hai') }, { actor: address('mot') }]);
    });

    it('DM-14: DELETE trực tiếp một dòng bị từ chối (23001) và dòng còn nguyên', async () => {
      const accountId = await insertAccount();
      const id = await insertHistory(accountId);
      const failure = await failureOf(pool.query('DELETE FROM security_history WHERE id = $1', [id]));
      expect(failure.code).toBe(RESTRICT_VIOLATION);
      expect(await rowCount(id)).toBe(1);
    });

    it('DM-14: DELETE trực tiếp theo account_id hay không điều kiện cũng bị từ chối, không dòng nào mất', async () => {
      const accountId = await insertAccount();
      await insertHistory(accountId);
      await insertHistory(accountId, { kind: 'password_reset' });
      const byAccount = await failureOf(pool.query('DELETE FROM security_history WHERE account_id = $1', [accountId]));
      expect(byAccount.code).toBe(RESTRICT_VIOLATION);
      const all = await failureOf(pool.query('DELETE FROM security_history'));
      expect(all.code).toBe(RESTRICT_VIOLATION);
      expect(await count('security_history', accountId)).toBe(2);
    });

    it('DM-14: thông báo từ chối không chứa giá trị của dòng (actor, source_ip)', async () => {
      const accountId = await insertAccount();
      const id = await insertHistory(accountId, { actor: address('bi.mat'), sourceIp: '203.0.113.99' });
      const update = await failureOf(pool.query("UPDATE security_history SET kind = 'login' WHERE id = $1", [id]));
      const remove = await failureOf(pool.query('DELETE FROM security_history WHERE id = $1', [id]));
      for (const failure of [update, remove]) {
        expect(failure.message).toContain('security_history');
        expect(failure.message).not.toContain(address('bi.mat'));
        expect(failure.message).not.toContain('203.0.113.99');
      }
    });

    it('DM-14: xóa account xóa theo mọi dòng security_history của account đó (cascade được phép)', async () => {
      const accountId = await insertAccount();
      await insertHistory(accountId, { kind: 'login' });
      await insertHistory(accountId, { kind: 'password_reset' });
      expect(await count('security_history', accountId)).toBe(2);
      await pool.query('DELETE FROM account WHERE id = $1', [accountId]);
      expect(await count('security_history', accountId)).toBe(0);
    });

    it('DM-14: xóa account không đụng dòng security_history của account khác', async () => {
      const gone = await insertAccount();
      const kept = await insertAccount();
      await insertHistory(gone);
      const keptId = await insertHistory(kept);
      await pool.query('DELETE FROM account WHERE id = $1', [gone]);
      expect(await count('security_history', gone)).toBe(0);
      expect(await rowCount(keptId)).toBe(1);
    });

    it('DM-14: trong cùng giao dịch xóa account, DELETE trực tiếp dòng của account khác vẫn bị từ chối và giao dịch rollback giữ nguyên mọi dòng', async () => {
      const gone = await insertAccount();
      const kept = await insertAccount();
      await insertHistory(gone);
      const keptId = await insertHistory(kept);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM account WHERE id = $1', [gone]);
        const failure = await failureOf(client.query('DELETE FROM security_history WHERE id = $1', [keptId]));
        expect(failure.code).toBe(RESTRICT_VIOLATION);
        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
      expect(await count('security_history', gone)).toBe(1);
      expect(await rowCount(keptId)).toBe(1);
    });

    it('DM-14: pg_trigger_depth() là 1 khi DELETE trực tiếp (bị từ chối) và 2 khi DELETE do cascade từ xóa account (được phép)', async () => {
      // Trigger dò đặt tên aaa_ để chạy trước trigger của migration (cùng BEFORE DELETE, xếp theo tên), chỉ ghi độ sâu qua NOTICE.
      await pool.query(`
        CREATE FUNCTION aaa_probe_depth() RETURNS trigger LANGUAGE plpgsql AS $fn$
        BEGIN
          RAISE NOTICE 'depth=%', pg_trigger_depth();
          RETURN OLD;
        END
        $fn$`);
      await pool.query(
        'CREATE TRIGGER aaa_probe_depth BEFORE DELETE ON security_history FOR EACH ROW EXECUTE FUNCTION aaa_probe_depth()',
      );
      const client = await pool.connect();
      const notices: string[] = [];
      client.on('notice', (notice) => notices.push(notice.message));
      try {
        const accountId = await insertAccount();
        const id = await insertHistory(accountId);

        const direct = await failureOf(client.query('DELETE FROM security_history WHERE id = $1', [id]));
        expect(direct.code).toBe(RESTRICT_VIOLATION);
        expect(notices).toEqual(['depth=1']);

        notices.length = 0;
        await client.query('DELETE FROM account WHERE id = $1', [accountId]);
        expect(notices).toEqual(['depth=2']);
        expect(await count('security_history', accountId)).toBe(0);
      } finally {
        client.removeAllListeners('notice');
        client.release();
        await pool.query('DROP TRIGGER aaa_probe_depth ON security_history');
        await pool.query('DROP FUNCTION aaa_probe_depth()');
      }
    });
  });

  describe('trigger chạy cả khi session_replication_role = replica, và chặn TRUNCATE (DM-14, SPEC-1/R-15)', () => {
    const asReplica = async (run: (client: PoolClient) => Promise<void>): Promise<void> => {
      const client = await pool.connect();
      try {
        const superuser = await client.query<{ rolsuper: boolean }>('SELECT rolsuper FROM pg_roles WHERE rolname = current_user');
        expect(superuser.rows).toEqual([{ rolsuper: true }]);
        await client.query('SET session_replication_role = replica');
        await run(client);
      } finally {
        await client.query('RESET session_replication_role');
        client.release();
      }
    };

    it('DM-14: TRUNCATE security_history bị từ chối (23001) kể cả superuser, mọi dòng còn nguyên', async () => {
      const accountId = await insertAccount();
      await insertHistory(accountId);
      const failure = await failureOf(pool.query('TRUNCATE security_history'));
      expect(failure.code).toBe(RESTRICT_VIOLATION);
      expect(failure.message).toContain('security_history');
      expect(await count('security_history', accountId)).toBe(1);
    });

    it('DM-14: TRUNCATE account CASCADE bị từ chối (23001) vì chạm security_history, account và lịch sử còn nguyên', async () => {
      const accountId = await insertAccount();
      await insertHistory(accountId);
      const failure = await failureOf(pool.query('TRUNCATE account CASCADE'));
      expect(failure.code).toBe(RESTRICT_VIOLATION);
      expect(await count('security_history', accountId)).toBe(1);
      expect((await pool.query('SELECT 1 FROM account WHERE id = $1', [accountId])).rowCount).toBe(1);
    });

    it('DM-14: TRUNCATE password_reset_notice (không chạm security_history) không bị từ chối', async () => {
      const accountId = await insertAccount();
      await insertNotice(accountId, '00000000-0000-4000-8000-000000000001');
      await insertHistory(accountId);
      await pool.query('TRUNCATE password_reset_notice');
      expect(await count('password_reset_notice', accountId)).toBe(0);
      expect(await count('security_history', accountId)).toBe(1);
    });

    it('DM-14: session_replication_role = replica không vượt được trigger UPDATE', async () => {
      const accountId = await insertAccount();
      const id = await insertHistory(accountId, { actor: address('goc') });
      await asReplica(async (client) => {
        const failure = await failureOf(client.query("UPDATE security_history SET actor = 'x' WHERE id = $1", [id]));
        expect(failure.code).toBe(RESTRICT_VIOLATION);
      });
      expect((await pool.query('SELECT actor FROM security_history WHERE id = $1', [id])).rows).toEqual([{ actor: address('goc') }]);
    });

    it('DM-14: session_replication_role = replica không vượt được trigger DELETE', async () => {
      const accountId = await insertAccount();
      const id = await insertHistory(accountId);
      await asReplica(async (client) => {
        const failure = await failureOf(client.query('DELETE FROM security_history WHERE id = $1', [id]));
        expect(failure.code).toBe(RESTRICT_VIOLATION);
      });
      expect(await count('security_history', accountId)).toBe(1);
    });

    it('DM-14: session_replication_role = replica không vượt được trigger TRUNCATE', async () => {
      const accountId = await insertAccount();
      await insertHistory(accountId);
      await asReplica(async (client) => {
        const failure = await failureOf(client.query('TRUNCATE security_history'));
        expect(failure.code).toBe(RESTRICT_VIOLATION);
      });
      expect(await count('security_history', accountId)).toBe(1);
    });
  });

  describe('DELETE trong trigger khác chỉ qua khi account không còn (DM-14)', () => {
    afterEach(async () => {
      await pool.query('DROP TABLE IF EXISTS probe_source');
      await pool.query('DROP FUNCTION IF EXISTS probe_delete_history()');
    });

    it('DM-14: trigger của bảng khác (độ sâu 2) xóa dòng lịch sử của account CÒN SỐNG bị từ chối (23001), dòng còn nguyên', async () => {
      await pool.query('CREATE TABLE probe_source (account_id uuid)');
      await pool.query(`
        CREATE FUNCTION probe_delete_history() RETURNS trigger LANGUAGE plpgsql AS $fn$
        BEGIN
          DELETE FROM security_history WHERE account_id = NEW.account_id;
          RETURN NEW;
        END
        $fn$`);
      await pool.query(
        'CREATE TRIGGER probe_delete_history AFTER INSERT ON probe_source FOR EACH ROW EXECUTE FUNCTION probe_delete_history()',
      );
      const accountId = await insertAccount();
      await insertHistory(accountId);
      const failure = await failureOf(pool.query('INSERT INTO probe_source (account_id) VALUES ($1)', [accountId]));
      expect(failure.code).toBe(RESTRICT_VIOLATION);
      expect(await count('security_history', accountId)).toBe(1);
    });

    it('DM-14: xóa account (cascade, account đã không còn thấy trong trigger) vẫn xóa được dòng lịch sử', async () => {
      const accountId = await insertAccount();
      await insertHistory(accountId);
      await insertHistory(accountId, { kind: 'password_reset' });
      await pool.query('DELETE FROM account WHERE id = $1', [accountId]);
      expect(await count('security_history', accountId)).toBe(0);
    });
  });

  describe('chỉ mục theo account (DM-13, DM-14)', () => {
    const indexes = async (table: string) =>
      (
        await pool.query(
          `SELECT i.indexname AS name, i.indexdef AS def, x.indisunique AS "unique"
             FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname JOIN pg_index x ON x.indexrelid = c.oid
            WHERE i.schemaname = 'public' AND i.tablename = $1 AND NOT x.indisprimary ORDER BY 1`,
          [table],
        )
      ).rows;

    it('DM-14: index security_history_account_id_at_idx trên (account_id, at DESC), không unique', async () => {
      expect(await indexes('security_history')).toEqual([
        {
          name: 'security_history_account_id_at_idx',
          def: 'CREATE INDEX security_history_account_id_at_idx ON public.security_history USING btree (account_id, at DESC)',
          unique: false,
        },
      ]);
    });

    it('DM-13: index password_reset_notice_account_id_at_idx trên (account_id, at), không unique', async () => {
      expect(await indexes('password_reset_notice')).toEqual([
        {
          name: 'password_reset_notice_account_id_at_idx',
          def: 'CREATE INDEX password_reset_notice_account_id_at_idx ON public.password_reset_notice USING btree (account_id, at)',
          unique: false,
        },
      ]);
    });
  });

  // DM-13 không nêu trigger: PLAN-5/TK-13 (khôi phục từ sao lưu) cần thay nội dung bảng này, nên UPDATE và DELETE trực
  // tiếp phải còn dùng được. Test ghim hành vi đó để không ai vô tình áp bất biến của security_history sang đây.
  describe('password_reset_notice không bị chặn sửa và xóa (DM-13)', () => {
    it('DM-13: UPDATE trực tiếp một dòng password_reset_notice thành công', async () => {
      const accountId = await insertAccount();
      const id = await insertNotice(accountId, '00000000-0000-4000-8000-000000000001', address('cu'));
      await pool.query('UPDATE password_reset_notice SET admin_address = $2 WHERE id = $1', [id, address('moi')]);
      const row = (await pool.query('SELECT admin_address FROM password_reset_notice WHERE id = $1', [id])).rows[0];
      expect(row).toEqual({ admin_address: address('moi') });
    });

    it('DM-13: DELETE trực tiếp một dòng password_reset_notice thành công', async () => {
      const accountId = await insertAccount();
      const id = await insertNotice(accountId, '00000000-0000-4000-8000-000000000001');
      await pool.query('DELETE FROM password_reset_notice WHERE id = $1', [id]);
      expect(await count('password_reset_notice', accountId)).toBe(0);
    });
  });
});
