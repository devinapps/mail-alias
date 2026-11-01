import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { AUDIT_ACTIONS, AUDIT_DB_ROLES, AuditAppendError, AuditService } from '../../src/audit/audit.service';
import { AuditModule } from '../../src/audit/audit.module';
import { PG_POOL } from '../../src/db/db.module';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createPool } from '../../src/db/pool';
import { withTransaction } from '../../src/db/transaction';
import { startPrivateCluster, type PrivateCluster, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const MIGRATION_FILE = '0004_audit.sql';
const API_ROLE = 'mailalias_api';
const CLEANUP_ROLE = 'mailalias_audit_cleanup';
const STRANGER_ROLE = `stranger_${randomUUID().replaceAll('-', '')}`;
const GRANTED_UPDATE_ROLE = `granted_update_${randomUUID().replaceAll('-', '')}`;
const OWNER_ROLE = `owner_${randomUUID().replaceAll('-', '')}`;

const INSERT_AUDIT = 'INSERT INTO audit_entry (actor, target, source_ip, action, result) VALUES ($1, $2, $3, $4, $5)';
const SQLSTATE_INSUFFICIENT_PRIVILEGE = '42501';
const SQLSTATE_RESTRICT_VIOLATION = '23001';

interface ColumnRow {
  column_name: string;
  udt_name: string;
  is_nullable: 'YES' | 'NO';
}

interface PgFailure {
  code: string;
  constraint?: string;
}

// Chỉ áp dụng đúng tệp 0004_audit.sql (chép sang thư mục riêng). Role DB là của cả cụm Postgres, không phải của một
// database: runbook TK-47 tạo hai role (NOLOGIN) trước lần migrate đầu và cấp LOGIN sau, test làm đúng như vậy trong
// phần chuẩn bị và dọn ở afterAll. Mỗi tệp test có container Postgres riêng nên hai tên role cố định không đụng test
// khác (hai tên này là hằng AUDIT_DB_ROLES và đã nằm trong SQL tĩnh nên không thể thêm hậu tố ngẫu nhiên); các role
// phụ của test có tên duy nhất mỗi lần chạy.
describe('migration 0004 audit_entry chỉ thêm (DSN-1/DM-12, DSN-1/DM-47, DSN-1/CMP-11, DSN-1/RZ-19)', () => {
  let database: TestDatabase;
  let cluster: PrivateCluster | undefined;
  let withoutRolesDatabase: TestDatabase;
  const extraDatabases: TestDatabase[] = [];
  let pool: Pool;
  let dir: string;
  let migrateWithoutRolesError: unknown;
  const passwords = new Map<string, string>();
  const clients: Client[] = [];

  const query = (sql: string, params: unknown[] = []) => pool.query(sql, params);

  // Kết nối riêng đăng nhập thật bằng role (mật khẩu chỉ có trong test), không dùng SET ROLE của superuser.
  const connectAs = async (role: string): Promise<Client> => {
    const uri = new URL(database.connectionUri);
    uri.username = role;
    uri.password = passwords.get(role) ?? '';
    const client = new Client({ connectionString: uri.toString() });
    await client.connect();
    clients.push(client);
    return client;
  };

  const failureOf = async (run: Promise<unknown>): Promise<PgFailure> => {
    try {
      await run;
    } catch (error) {
      return error as PgFailure;
    }
    throw new Error('câu lệnh lẽ ra phải bị DB từ chối nhưng đã thành công');
  };

  // Tên role chỉ là hằng hay tên sinh trong test và mật khẩu là uuid, nên ghép chuỗi vào DDL là an toàn (DDL không nhận tham số).
  const setLogin = async (role: string): Promise<void> => {
    const password = randomUUID();
    passwords.set(role, password);
    await query(`ALTER ROLE "${role}" LOGIN PASSWORD '${password}'`);
  };

  const columns = async (): Promise<ColumnRow[]> =>
    (
      await query(
        `SELECT column_name, udt_name, is_nullable
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_entry'
          ORDER BY ordinal_position`,
      )
    ).rows as ColumnRow[];

  // INSERT bằng owner (thời điểm `at` đặt tay khi cần); trả về id.
  const insertAudit = async (overrides: { actor?: string; action?: string; at?: string } = {}): Promise<string> => {
    const result = await query(
      `INSERT INTO audit_entry (actor, target, source_ip, action, result, at)
       VALUES ($1, 'a-target', '203.0.113.7', $2, 'success', COALESCE($3::timestamptz, now())) RETURNING id`,
      [overrides.actor ?? 'a-actor', overrides.action ?? 'login', overrides.at ?? null],
    );
    return (result.rows[0] as { id: string }).id;
  };

  const rowCount = async (): Promise<number> =>
    Number(((await query('SELECT count(*) AS n FROM audit_entry')).rows[0] as { n: string }).n);

  const actors = async (): Promise<string[]> =>
    ((await query('SELECT actor FROM audit_entry ORDER BY actor')).rows as { actor: string }[]).map((row) => row.actor);

  beforeAll(async () => {
    cluster = await startPrivateCluster();
    database = await cluster.createDatabase();
    withoutRolesDatabase = await cluster.createDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0004-'));
    copyFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), join(dir, MIGRATION_FILE));

    // Chưa có role: GRANT phải làm migration hỏng (fail-closed) thay vì bỏ qua quyền.
    const orphanPool = new Pool({ connectionString: withoutRolesDatabase.connectionUri });
    try {
      await runMigrations(orphanPool, { dir });
    } catch (error) {
      migrateWithoutRolesError = error;
    } finally {
      await orphanPool.end();
    }

    await query(`CREATE ROLE "${API_ROLE}" NOLOGIN`);
    await query(`CREATE ROLE "${CLEANUP_ROLE}" NOLOGIN`);
    await runMigrations(pool, { dir });
    await setLogin(API_ROLE);
    await setLogin(CLEANUP_ROLE);
    await query(`CREATE ROLE "${STRANGER_ROLE}" LOGIN PASSWORD 'placeholder'`);
    await setLogin(STRANGER_ROLE);
    await query(`CREATE ROLE "${GRANTED_UPDATE_ROLE}" NOLOGIN`);
    await query(`GRANT UPDATE, SELECT ON audit_entry TO "${GRANTED_UPDATE_ROLE}"`);
    await setLogin(GRANTED_UPDATE_ROLE);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    // Từng bước dọn độc lập (try/finally lồng nhau): một bước lỗi không làm bỏ sót bước sau.
    try {
      await Promise.all(clients.map((client) => client.end().catch(() => undefined)));
    } finally {
      try {
        await pool?.end();
      } finally {
        try {
          for (const extra of [database, withoutRolesDatabase, ...extraDatabases]) await extra?.drop();
        } finally {
          try {
            await dropRoles();
          } finally {
            if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
            await cluster?.stop();
          }
        }
      }
    }
  }, STARTUP_TIMEOUT_MS);

  // Chủ động xóa role của cả cụm sau khi mọi database đã bỏ (quyền trên bảng đã mất theo database). URI quản trị lấy từ
  // bất kỳ database test nào còn biến, parse bằng URL; không có database nào được tạo thì không có role nào để xóa.
  const dropRoles = async (): Promise<void> => {
    const known = [database, withoutRolesDatabase, ...extraDatabases].find((candidate) => candidate !== undefined);
    if (known === undefined) return;
    const uri = new URL(known.connectionUri);
    uri.pathname = '/postgres';
    const admin = new Client({ connectionString: uri.toString() });
    await admin.connect();
    try {
      for (const role of [API_ROLE, CLEANUP_ROLE, STRANGER_ROLE, GRANTED_UPDATE_ROLE, OWNER_ROLE]) {
        await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      }
    } finally {
      await admin.end();
    }
  };

  // Mỗi test bắt đầu từ bảng rỗng. Dùng DELETE (superuser): TRUNCATE cũng bị trigger của migration từ chối.
  beforeEach(async () => {
    await query('DELETE FROM audit_entry');
  });

  describe('bảng audit_entry (DM-12)', () => {
    it('DM-12: áp dụng tệp 0004_audit và tạo bảng audit_entry', async () => {
      const applied = await query('SELECT version, name FROM schema_migration');
      expect(applied.rows).toEqual([{ version: '0004', name: 'audit' }]);
    });

    it('DM-12: đúng các cột của DM (id, actor, target, at timestamptz, source_ip, action, result), không cột nào ngoài DM', async () => {
      const rows = await columns();
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['id', 'uuid', 'NO'],
        ['actor', 'text', 'NO'],
        ['target', 'text', 'NO'],
        ['at', 'timestamptz', 'NO'],
        ['source_ip', 'inet', 'YES'],
        ['action', 'text', 'NO'],
        ['result', 'text', 'NO'],
      ]);
    });

    it('DM-12: id tự sinh uuid, at tự ghi giờ của DB, dòng đọc lại đúng', async () => {
      const id = await insertAudit({ actor: 'alias-1' });
      const row = (await query('SELECT * FROM audit_entry WHERE id = $1', [id])).rows[0] as Record<string, unknown>;
      // So với now() của chính DB, không dùng đồng hồ máy chạy test.
      const recent = await query(
        "SELECT at <= now() AND at > now() - interval '1 minute' AS ok FROM audit_entry WHERE id = $1",
        [id],
      );
      expect(recent.rows).toEqual([{ ok: true }]);
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(row).toMatchObject({
        actor: 'alias-1',
        target: 'a-target',
        source_ip: '203.0.113.7',
        action: 'login',
        result: 'success',
      });
    });

    it.each(['actor', 'target', 'action', 'result'])('DM-12: cột %s bắt buộc (NOT NULL, SQLSTATE 23502)', async (name) => {
      const values: Record<string, string | null> = {
        actor: 'a',
        target: 't',
        source_ip: null,
        action: 'login',
        result: 'success',
        [name]: null,
      };
      const failure = await failureOf(
        query(INSERT_AUDIT, [values.actor, values.target, values.source_ip, values.action, values.result]),
      );
      expect(failure.code).toBe('23502');
      expect(await rowCount()).toBe(0);
    });

    it('DM-12: source_ip có thể vắng (sự kiện của job hay lệnh ops không có request) nhưng không nhận chuỗi không phải địa chỉ IP (22P02)', async () => {
      await query(INSERT_AUDIT, ['a', 't', null, 'feature_switch_changed', 'success']);
      expect(await rowCount()).toBe(1);
      const failure = await failureOf(query(INSERT_AUDIT, ['a', 't', 'khong-phai-ip', 'login', 'success']));
      expect(failure.code).toBe('22P02');
      expect(await rowCount()).toBe(1);
    });

    it('DM-12: actor và target là chuỗi thường, không có khóa ngoại nào (bản ghi còn nguyên khi tài khoản bị xóa cứng)', async () => {
      const foreignKeys = await query(
        "SELECT conname FROM pg_constraint WHERE conrelid = 'public.audit_entry'::regclass AND contype = 'f'",
      );
      expect(foreignKeys.rows).toEqual([]);
      await query(INSERT_AUDIT, ['khong-co-tai-khoan-nay', 'cung-khong-co', null, 'login', 'failure']);
      expect(await rowCount()).toBe(1);
    });

    it.each(['feature_switch_changed', 'invite_proof_switch_changed', 'backup_restored'])(
      'DM-47: action nhận loại sự kiện %s của SPEC-4',
      async (action) => {
        await query(INSERT_AUDIT, ['operator', 'switch', null, action, 'success']);
        const rows = await query('SELECT action FROM audit_entry');
        expect(rows.rows).toEqual([{ action }]);
      },
    );
  });

  describe('migration thiếu role (RZ-19)', () => {
    it('RZ-19: role chưa tạo thì migration hỏng (42704) và không để lại bảng nào, không bỏ qua quyền', async () => {
      expect((migrateWithoutRolesError as { code?: string } | undefined)?.code).toBe('42704');
      const orphan = new Pool({ connectionString: withoutRolesDatabase.connectionUri });
      try {
        const table = await orphan.query("SELECT to_regclass('public.audit_entry') AS name");
        expect(table.rows).toEqual([{ name: null }]);
      } finally {
        await orphan.end();
      }
    });
  });

  // Tầng bảo vệ cuối của migration: api có UPDATE/DELETE/TRUNCATE (vì là owner, superuser hay thành viên role owner)
  // thì migration hủy, không để lại bảng. Migration chạy bằng role đó trong một database mới.
  describe('migration hủy khi role api có quyền sửa hay xóa (RZ-19)', () => {
    const runAs = async (runner: string, databaseOwner?: string): Promise<{ error: unknown; table: unknown }> => {
      const fresh = await cluster!.createDatabase();
      extraDatabases.push(fresh);
      if (databaseOwner !== undefined) {
        await query(`ALTER DATABASE "${decodeURIComponent(new URL(fresh.connectionUri).pathname.slice(1))}" OWNER TO "${databaseOwner}"`);
      }
      const uri = new URL(fresh.connectionUri);
      uri.username = runner;
      uri.password = passwords.get(runner) ?? '';
      const migrating = new Pool({ connectionString: uri.toString() });
      let error: unknown;
      try {
        await runMigrations(migrating, { dir });
      } catch (caught) {
        error = caught;
      } finally {
        await migrating.end();
      }
      const inspecting = new Pool({ connectionString: fresh.connectionUri });
      try {
        const result = await inspecting.query("SELECT to_regclass('public.audit_entry') AS name");
        return { error, table: (result.rows[0] as { name: unknown }).name };
      } finally {
        await inspecting.end();
      }
    };

    it('RZ-19: api là chủ database và bảng (migration chạy bằng role api): migration hủy (22012), không còn bảng audit_entry', async () => {
      const { error, table } = await runAs(API_ROLE, API_ROLE);
      expect((error as { code?: string } | undefined)?.code).toBe('22012');
      expect(table).toBeNull();
    });

    it('RZ-19: api là superuser: migration hủy (22012), không còn bảng audit_entry', async () => {
      await query(`ALTER ROLE "${API_ROLE}" SUPERUSER`);
      try {
        const { error, table } = await runAs(API_ROLE);
        expect((error as { code?: string } | undefined)?.code).toBe('22012');
        expect(table).toBeNull();
      } finally {
        await query(`ALTER ROLE "${API_ROLE}" NOSUPERUSER`);
      }
    });

    it('RZ-19: api là thành viên role chủ bảng: migration hủy (22012), không còn bảng audit_entry', async () => {
      await query(`CREATE ROLE "${OWNER_ROLE}" NOLOGIN`);
      await setLogin(OWNER_ROLE);
      await query(`GRANT "${OWNER_ROLE}" TO "${API_ROLE}"`);
      try {
        const { error, table } = await runAs(OWNER_ROLE, OWNER_ROLE);
        expect((error as { code?: string } | undefined)?.code).toBe('22012');
        expect(table).toBeNull();
      } finally {
        await query(`REVOKE "${OWNER_ROLE}" FROM "${API_ROLE}"`);
      }
    });
  });

  describe('role api (RZ-19, DM-12)', () => {
    it('RZ-19: role api INSERT và SELECT được', async () => {
      const api = await connectAs(API_ROLE);
      await api.query(INSERT_AUDIT, ['alias-1', 'alias-1', '203.0.113.7', 'login', 'success']);
      const rows = await api.query('SELECT actor FROM audit_entry');
      expect(rows.rows).toEqual([{ actor: 'alias-1' }]);
    });

    it.each([
      ['at', "INSERT INTO audit_entry (actor, target, action, result, at) VALUES ('a', 't', 'login', 'success', '2000-01-01')"],
      ['id', "INSERT INTO audit_entry (actor, target, action, result, id) VALUES ('a', 't', 'login', 'success', gen_random_uuid())"],
    ])('RZ-19: role api INSERT có đặt cột %s bị từ chối (42501), id và at do DB đặt', async (_column, sql) => {
      const api = await connectAs(API_ROLE);
      const failure = await failureOf(api.query(sql));
      expect(failure.code).toBe(SQLSTATE_INSUFFICIENT_PRIVILEGE);
      expect(await rowCount()).toBe(0);
    });

    it('RZ-19: role api UPDATE bị từ chối vì thiếu quyền (42501) và dòng không đổi', async () => {
      await insertAudit({ actor: 'goc' });
      const api = await connectAs(API_ROLE);
      const failure = await failureOf(api.query("UPDATE audit_entry SET actor = 'sua'"));
      expect(failure.code).toBe(SQLSTATE_INSUFFICIENT_PRIVILEGE);
      expect(await actors()).toEqual(['goc']);
    });

    it('RZ-19: role api DELETE bị từ chối vì thiếu quyền (42501) và dòng còn nguyên', async () => {
      await insertAudit();
      const api = await connectAs(API_ROLE);
      const failure = await failureOf(api.query('DELETE FROM audit_entry'));
      expect(failure.code).toBe(SQLSTATE_INSUFFICIENT_PRIVILEGE);
      expect(await rowCount()).toBe(1);
    });

    it('RZ-19: role api TRUNCATE bị từ chối vì thiếu quyền (42501)', async () => {
      await insertAudit();
      const api = await connectAs(API_ROLE);
      const failure = await failureOf(api.query('TRUNCATE audit_entry'));
      expect(failure.code).toBe(SQLSTATE_INSUFFICIENT_PRIVILEGE);
      expect(await rowCount()).toBe(1);
    });
  });

  describe('role dọn audit (RZ-19, DM-12)', () => {
    it('RZ-19: role dọn audit DELETE được theo điều kiện trên cột at, dòng còn trong hạn không bị xóa', async () => {
      await insertAudit({ actor: 'cu', at: '2020-01-01T00:00:00Z' });
      await insertAudit({ actor: 'moi' });
      const cleanup = await connectAs(CLEANUP_ROLE);
      const result = await cleanup.query("DELETE FROM audit_entry WHERE at < now() - interval '1 year'");
      expect(result.rowCount).toBe(1);
      expect(await actors()).toEqual(['moi']);
    });

    it('RZ-19: role dọn audit không INSERT được (42501)', async () => {
      const cleanup = await connectAs(CLEANUP_ROLE);
      const failure = await failureOf(cleanup.query(INSERT_AUDIT, ['a', 't', null, 'login', 'success']));
      expect(failure.code).toBe(SQLSTATE_INSUFFICIENT_PRIVILEGE);
      expect(await rowCount()).toBe(0);
    });

    it('RZ-19: role dọn audit không UPDATE được (42501)', async () => {
      await insertAudit({ actor: 'goc' });
      const cleanup = await connectAs(CLEANUP_ROLE);
      const failure = await failureOf(cleanup.query("UPDATE audit_entry SET actor = 'sua'"));
      expect(failure.code).toBe(SQLSTATE_INSUFFICIENT_PRIVILEGE);
      expect(await actors()).toEqual(['goc']);
    });
  });

  describe('bảng quyền (DM-12)', () => {
    const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
    const privilegesOf = async (role: string): Promise<string[]> => {
      const held: string[] = [];
      for (const privilege of PRIVILEGES) {
        // Quyền theo cột (GRANT UPDATE (col)) chỉ có với bốn loại này; has_any_column_privilege từ chối các loại còn lại.
        // INSERT chỉ đếm khi cấp cho CẢ bảng: role api có INSERT theo cột (id và at do DB đặt), kiểm ở test riêng.
        const hasColumnPrivilege = ['SELECT', 'UPDATE', 'REFERENCES'].includes(privilege);
        const result = await query(
          hasColumnPrivilege
            ? 'SELECT has_table_privilege($1, $2, $3) OR has_any_column_privilege($1, $2, $3) AS held'
            : 'SELECT has_table_privilege($1, $2, $3) AS held',
          [role, 'public.audit_entry', privilege],
        );
        if ((result.rows[0] as { held: boolean }).held === true) held.push(privilege);
      }
      return held;
    };

    it('DM-12: role api chỉ có SELECT cả bảng (INSERT chỉ theo cột), không UPDATE, DELETE hay quyền nào khác', async () => {
      expect(await privilegesOf(API_ROLE)).toEqual(['SELECT']);
    });

    it('DM-12: role api chỉ INSERT được năm cột actor, target, source_ip, action, result; id và at do DB đặt', async () => {
      const insertable = await query(
        `SELECT attname FROM pg_attribute
          WHERE attrelid = 'public.audit_entry'::regclass AND attnum > 0 AND NOT attisdropped
            AND has_column_privilege($1, attrelid, attnum, 'INSERT')
          ORDER BY attnum`,
        [API_ROLE],
      );
      expect(insertable.rows).toEqual(['actor', 'target', 'source_ip', 'action', 'result'].map((attname) => ({ attname })));
    });

    it('DM-12: chỉ role dọn audit có DELETE; ngoài DELETE nó chỉ có SELECT (để đọc điều kiện at)', async () => {
      expect(await privilegesOf(CLEANUP_ROLE)).toEqual(['SELECT', 'DELETE']);
    });

    it('DM-12: role không được cấp gì không có quyền nào trên bảng', async () => {
      expect(await privilegesOf(STRANGER_ROLE)).toEqual([]);
      await insertAudit();
      const stranger = await connectAs(STRANGER_ROLE);
      for (const sql of ['SELECT * FROM audit_entry', "UPDATE audit_entry SET actor = 'x'", 'DELETE FROM audit_entry']) {
        expect((await failureOf(stranger.query(sql))).code).toBe(SQLSTATE_INSUFFICIENT_PRIVILEGE);
      }
      expect((await failureOf(stranger.query(INSERT_AUDIT, ['a', 't', null, 'login', 'success']))).code).toBe(
        SQLSTATE_INSUFFICIENT_PRIVILEGE,
      );
    });
  });

  describe('trigger BEFORE UPDATE và BEFORE TRUNCATE (RZ-19, CMP-11)', () => {
    it('RZ-19: UPDATE của owner (superuser) bị trigger từ chối (23001), dòng không đổi', async () => {
      await insertAudit({ actor: 'goc' });
      const failure = await failureOf(query("UPDATE audit_entry SET actor = 'sua'"));
      expect(failure.code).toBe(SQLSTATE_RESTRICT_VIOLATION);
      expect(await actors()).toEqual(['goc']);
    });

    it('RZ-19: UPDATE của role đã được cấp quyền UPDATE vẫn bị trigger từ chối (23001)', async () => {
      await insertAudit({ actor: 'goc' });
      const granted = await connectAs(GRANTED_UPDATE_ROLE);
      const failure = await failureOf(granted.query("UPDATE audit_entry SET actor = 'sua'"));
      expect(failure.code).toBe(SQLSTATE_RESTRICT_VIOLATION);
      expect(await actors()).toEqual(['goc']);
    });

    it('RZ-19: UPDATE không khớp dòng nào cũng bị từ chối (trigger theo câu lệnh, không theo dòng)', async () => {
      const failure = await failureOf(query("UPDATE audit_entry SET actor = 'sua' WHERE false"));
      expect(failure.code).toBe(SQLSTATE_RESTRICT_VIOLATION);
    });

    it('RZ-19: INSERT ... ON CONFLICT DO UPDATE không sửa được dòng có sẵn (23001)', async () => {
      const id = await insertAudit({ actor: 'goc' });
      const failure = await failureOf(
        query(
          `INSERT INTO audit_entry (id, actor, target, action, result) VALUES ($1, 'sua', 't', 'login', 'success')
           ON CONFLICT (id) DO UPDATE SET actor = EXCLUDED.actor`,
          [id],
        ),
      );
      expect(failure.code).toBe(SQLSTATE_RESTRICT_VIOLATION);
      expect(await actors()).toEqual(['goc']);
    });

    it('RZ-19: TRUNCATE của owner (superuser) bị trigger từ chối (23001), dòng còn nguyên', async () => {
      await insertAudit({ actor: 'goc' });
      const failure = await failureOf(query('TRUNCATE audit_entry'));
      expect(failure.code).toBe(SQLSTATE_RESTRICT_VIOLATION);
      expect(await actors()).toEqual(['goc']);
    });

    // Trigger bật ALWAYS: không bị tắt bởi session_replication_role = replica (chỉ superuser đặt được). Giới hạn còn lại
    // (chấp nhận, ghi ở migration): owner vẫn DISABLE TRIGGER hay DROP TRIGGER được.
    it.each([
      ['UPDATE', "UPDATE audit_entry SET actor = 'sua'"],
      ['TRUNCATE', 'TRUNCATE audit_entry'],
    ])('RZ-19: session_replication_role = replica không vượt được trigger %s (ENABLE ALWAYS)', async (_op, sql) => {
      await insertAudit({ actor: 'goc' });
      const client = await pool.connect();
      try {
        await client.query('SET session_replication_role = replica');
        const failure = await failureOf(client.query(sql));
        expect(failure.code).toBe(SQLSTATE_RESTRICT_VIOLATION);
      } finally {
        // hủy kết nối thay vì trả về pool để chế độ replica không rò sang test khác
        client.release(true);
      }
      expect(await actors()).toEqual(['goc']);
    });

    it('RZ-19: INSERT thường không bị trigger chặn', async () => {
      await insertAudit();
      await insertAudit();
      expect(await rowCount()).toBe(2);
    });
  });

  describe('AuditService.append (RZ-19, CMP-11)', () => {
    const SECRET = 'mat-khau-bi-mat-123';
    const entry = (overrides: Record<string, unknown> = {}) => ({
      actor: 'alias-1',
      target: 'alias-1',
      sourceIp: '203.0.113.7',
      action: 'login',
      result: 'success',
      ...overrides,
    });
    let apiPool: Pool;

    beforeAll(() => {
      const uri = new URL(database.connectionUri);
      uri.username = API_ROLE;
      uri.password = passwords.get(API_ROLE) ?? '';
      // Pool đăng nhập bằng role api thật: nếu append làm gì ngoài INSERT/SELECT thì DB từ chối.
      apiPool = createPool(uri.toString());
    });

    afterAll(async () => {
      await apiPool.end();
    });

    const fakePool = (run: () => Promise<unknown> = async () => ({ rows: [], rowCount: 1 })) => {
      const calls: { sql: string; values: unknown[] | undefined }[] = [];
      const pool = {
        query: async (sql: string, values?: unknown[]) => {
          calls.push({ sql, values });
          return run();
        },
      };
      return { pool: pool as unknown as Pool, calls };
    };

    it('CMP-11: append ghi đúng một dòng với actor, target, source_ip, action, result; at là giờ của DB', async () => {
      await new AuditService(apiPool).append(entry());
      const rows = (
        await query(
          "SELECT actor, target, source_ip, action, result, at <= now() AND at > now() - interval '1 minute' AS recent FROM audit_entry",
        )
      ).rows;
      expect(rows).toEqual([
        { actor: 'alias-1', target: 'alias-1', source_ip: '203.0.113.7', action: 'login', result: 'success', recent: true },
      ]);
    });

    it('CMP-11: sourceIp vắng hoặc null ghi source_ip NULL (sự kiện của job và lệnh ops)', async () => {
      const service = new AuditService(apiPool);
      await service.append(entry({ sourceIp: undefined, action: AUDIT_ACTIONS.featureSwitchChanged }));
      await service.append(entry({ sourceIp: null, action: AUDIT_ACTIONS.backupRestored }));
      expect((await query('SELECT source_ip FROM audit_entry')).rows).toEqual([{ source_ip: null }, { source_ip: null }]);
    });

    it('DM-47: AUDIT_ACTIONS có ba loại sự kiện mới của SPEC-4', () => {
      expect(Object.values(AUDIT_ACTIONS).sort()).toEqual([
        'backup_restored',
        'feature_switch_changed',
        'invite_proof_switch_changed',
      ]);
    });

    it('RZ-19: append chỉ gửi đúng một câu INSERT tham số hóa, giá trị không nằm trong chuỗi SQL', async () => {
      const { pool, calls } = fakePool();
      await new AuditService(pool).append(entry({ actor: 'nguoi-dung-1' }));
      expect(calls).toHaveLength(1);
      expect(calls[0]?.sql).toMatch(/^\s*INSERT\s+INTO\s+audit_entry\b/i);
      expect(calls[0]?.sql).not.toMatch(/\b(?:UPDATE|DELETE|TRUNCATE|SELECT|ON\s+CONFLICT)\b/i);
      expect(calls[0]?.sql).not.toContain('nguoi-dung-1');
      expect(calls[0]?.values).toContain('nguoi-dung-1');
    });

    it("RZ-19: giá trị chứa SQL ('; DROP TABLE ...) được ghi nguyên văn như dữ liệu, bảng còn nguyên", async () => {
      const hostile = "x'); DROP TABLE audit_entry; --";
      await new AuditService(apiPool).append(entry({ actor: hostile, target: hostile }));
      expect(await actors()).toEqual([hostile]);
    });

    it('RZ-19: append dùng tx của withTransaction khi được truyền: rollback thì không có dòng, commit thì có', async () => {
      const service = new AuditService(apiPool);
      await expect(
        withTransaction(apiPool, async (tx) => {
          await service.append(entry({ actor: 'hoan-tac' }), tx);
          throw new Error('hủy giao dịch');
        }),
      ).rejects.toThrow('hủy giao dịch');
      expect(await rowCount()).toBe(0);
      await withTransaction(apiPool, (tx) => service.append(entry({ actor: 'giu-lai' }), tx));
      expect(await actors()).toEqual(['giu-lai']);
    });

    it('RZ-19: trường ngoài danh sách (ví dụ password) bị từ chối trước khi chạm DB và giá trị không vào thông báo lỗi', async () => {
      const { pool, calls } = fakePool();
      const failure = await new AuditService(pool).append(entry({ password: SECRET })).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(AuditAppendError);
      expect(String((failure as Error).message)).not.toContain(SECRET);
      expect(calls).toEqual([]);
    });

    it.each([
      ['actor không phải chuỗi', { actor: 42 }],
      ['actor rỗng', { actor: '' }],
      ['actor chỉ có dấu cách', { actor: '   ' }],
      ['target thiếu', { target: undefined }],
      ['target quá dài', { target: 'x'.repeat(513) }],
      ['action rỗng', { action: '' }],
      ['action quá dài', { action: 'a'.repeat(65) }],
      ['result không phải chuỗi', { result: true }],
      ['sourceIp không phải địa chỉ IP', { sourceIp: 'khong-phai-ip' }],
      ['sourceIp không phải chuỗi', { sourceIp: 12345 }],
      ['sourceIp có zone id (%)', { sourceIp: 'fe80::1%eth0' }],
    ])('RZ-19: %s thì từ chối và không ghi gì', async (_label, overrides) => {
      const { pool, calls } = fakePool();
      await expect(new AuditService(pool).append(entry(overrides))).rejects.toBeInstanceOf(AuditAppendError);
      expect(calls).toEqual([]);
    });

    it('RZ-19: DB lỗi thì ném AuditAppendError chỉ có SQLSTATE, không mang chi tiết lỗi, chuỗi kết nối hay giá trị bản ghi', async () => {
      const dbError = Object.assign(
        new Error(`connection postgres://u:${SECRET}@db/x failed: Failing row contains (alias-1, ${SECRET})`),
        { code: '57P01', detail: `Failing row contains (${SECRET})` },
      );
      const { pool } = fakePool(async () => {
        throw dbError;
      });
      const failure = await new AuditService(pool).append(entry()).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(AuditAppendError);
      expect((failure as AuditAppendError).code).toBe('57P01');
      expect(JSON.stringify(failure, Object.getOwnPropertyNames(failure))).not.toContain(SECRET);
      expect((failure as Error).cause).toBeUndefined();
    });

    it('RZ-19: role DB trong hằng AUDIT_DB_ROLES khớp tên role trong tệp migration 0004', () => {
      const sql = readFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), 'utf8');
      expect(AUDIT_DB_ROLES).toEqual({ api: API_ROLE, cleanup: CLEANUP_ROLE });
      expect(sql).toContain(`TO ${AUDIT_DB_ROLES.api};`);
      expect(sql).toContain(`TO ${AUDIT_DB_ROLES.cleanup};`);
    });
  });

  describe('AuditModule (CMP-11)', () => {
    it('CMP-11: AuditModule cấp AuditService dùng pool PG_POOL và chưa được nối vào AppModule', async () => {
      const calls: string[] = [];
      // DbModule thật là @Global và cấp PG_POOL; bản giả cùng hình dạng để không cần DATABASE_URL.
      @Global()
      @Module({
        providers: [{ provide: PG_POOL, useValue: { query: async (sql: string) => void calls.push(sql) } }],
        exports: [PG_POOL],
      })
      class FakeDbModule {}
      @Module({ imports: [FakeDbModule, AuditModule] })
      class RootModule {}
      const app = await NestFactory.createApplicationContext(RootModule, { logger: false });
      try {
        await app.get(AuditService).append({ actor: 'a', target: 't', action: 'login', result: 'success' });
      } finally {
        await app.close();
      }
      expect(calls).toHaveLength(1);
      expect((Reflect.getMetadata('imports', AppModule) as unknown[] | undefined) ?? []).not.toContain(AuditModule);
    });
  });
});
