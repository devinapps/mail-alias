import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findForbiddenStatements, findForbiddenViolations, MIGRATIONS_DIR } from '../../src/db/migrate';

// Thư mục chỉ có từ migration đầu tiên (PLAN-1/TK-15). Cho tới lúc đó test thư mục thật được BỎ QUA có chủ đích và hiện
// là "skipped" trong báo cáo, thay vì pass rỗng. Khi thư mục đã có mà không có tệp .sql thì test phải FAIL.
const migrationsDirExists = existsSync(MIGRATIONS_DIR);
const realDirectoryIt = migrationsDirExists ? it : it.skip;

// DSN-1/RZ-79: migration chỉ theo kiểu expand-contract để bản trước đọc được dữ liệu; mọi lệnh DROP bị cấm.
describe('migration chỉ mở rộng, không DROP (DSN-1/RZ-79)', () => {
  realDirectoryIt(
    migrationsDirExists
      ? 'mọi tệp trong apps/api/src/db/migrations không có lệnh DROP'
      : 'mọi tệp trong apps/api/src/db/migrations không có lệnh DROP (BỎ QUA: thư mục chưa có, chờ PLAN-1/TK-15)',
    async () => {
      const files = readdirSync(MIGRATIONS_DIR)
        .filter((name) => name.endsWith('.sql'))
        .sort();
      expect(files.length, `${MIGRATIONS_DIR} có mặt nhưng không có tệp .sql nào: test sẽ pass rỗng`).toBeGreaterThan(0);
      const violations: string[] = [];
      for (const file of files) {
        const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
        for (const violation of findForbiddenViolations(sql)) {
          violations.push(`${file}: ${violation.message}: ${violation.statement}`);
        }
      }
      expect(violations).toEqual([]);
    },
  );

  describe('bộ dò lệnh DROP', () => {
    it.each([
      ['DROP TABLE hub;', ['DROP TABLE hub']],
      ['drop table if exists hub cascade;', ['drop table if exists hub cascade']],
      ['ALTER TABLE account DROP COLUMN note;', ['ALTER TABLE account DROP COLUMN note']],
      [
        'ALTER TABLE account\n  DROP CONSTRAINT account_pkey;',
        ['ALTER TABLE account\n  DROP CONSTRAINT account_pkey'],
      ],
      ['CREATE TABLE a (id int);\nDROP INDEX a_idx;\nDROP TYPE t;', ['DROP INDEX a_idx', 'DROP TYPE t']],
      ['DROP\tTRIGGER x ON y', ['DROP\tTRIGGER x ON y']],
      // chữ hoa thường lẫn lộn, xuống dòng và khoảng trắng giữa các từ
      ['dRoP\n TABLE hub;', ['dRoP\n TABLE hub']],
      ['SELECT 1;\r\n  DrOp\r\n\tTABLE hub', ['DrOp\r\n\tTABLE hub']],
      // chuỗi E'...' có \' : dấu nháy sau dấu gạch chéo không đóng chuỗi
      ["SELECT E'it\\'s'; DROP TABLE hub; SELECT 'x';", ['DROP TABLE hub']],
      ["INSERT INTO t VALUES (E'a\\'b'); DROP TABLE hub; SELECT 'x';", ['DROP TABLE hub']],
      ["SELECT E'a\\\\'; DROP TABLE hub;", ['DROP TABLE hub']],
      // chuỗi chuẩn: gạch chéo ngược là ký tự thường nên \' đóng chuỗi
      ["SELECT 'a\\'; DROP TABLE hub; --';", ['DROP TABLE hub']],
      // chuỗi chuẩn với '' bên trong
      ["SELECT 'it''s'; DROP TABLE hub;", ['DROP TABLE hub']],
      // $$...$$ có dấu nháy bên trong không làm lệch bộ dò
      ["SELECT $$it's$$; DROP TABLE hub; SELECT 'x';", ['DROP TABLE hub']],
      ["SELECT $q$ don't $q$; DROP TABLE hub; SELECT 'x';", ['DROP TABLE hub']],
      // -- trong chuỗi hay trong $$ không phải chú thích
      ["SELECT '--'; DROP TABLE hub;", ['DROP TABLE hub']],
      ['SELECT $$ -- $$; DROP TABLE hub;', ['DROP TABLE hub']],
      ['SELECT "a--b"; DROP TABLE hub;', ['DROP TABLE hub']],
      ["SELECT 'x' /* ' */; DROP TABLE hub;", ['DROP TABLE hub']],
      // chú thích lồng nhau: phần sau */ đầu tiên vẫn là chú thích, chỉ lộ ra sau */ ngoài cùng
      ['/* a /* b */ c */ DROP TABLE hub;', ['DROP TABLE hub']],
      ['-- it\'s a comment\nDROP TABLE hub;', ['DROP TABLE hub']],
      // chính sách bảo thủ: từ DROP trong chuỗi hay thân $$ cũng bị chặn
      ["INSERT INTO log VALUES ('DROP TABLE hub');", ["INSERT INTO log VALUES ('DROP TABLE hub')"]],
      ['SELECT $$DROP TABLE hub$$;', ['SELECT $$DROP TABLE hub$$']],
    ])('bắt %j', (sql, expected) => {
      expect(findForbiddenStatements(sql)).toEqual(expected);
    });

    it.each([
      ['CREATE TABLE hub (id int);'],
      ['ALTER TABLE hub ADD COLUMN note text;'],
      ['CREATE INDEX hub_idx ON hub (id);'],
      ['-- DROP TABLE hub;\nCREATE TABLE a (id int);'],
      ['/* DROP TABLE hub; */ CREATE TABLE a (id int);'],
      ['CREATE TABLE drop_log (dropped int, backdrop int);'],
      // chú thích lồng nhau che DROP: không phải mã
      ['/* a /* b */ DROP TABLE hub; */ SELECT 1;'],
      ['/* /* */ DROP /* */ */ SELECT 1;'],
      ["-- it's fine\nCREATE TABLE a (id int);"],
      ['SELECT 1; -- DROP TABLE hub'],
      // ON CONFLICT DO và trigger EXECUTE FUNCTION là SQL tĩnh hợp lệ
      ["INSERT INTO a VALUES (1) ON CONFLICT DO NOTHING; INSERT INTO a VALUES ('to do') ON CONFLICT (id) DO UPDATE SET id = 2;"],
      ['CREATE TRIGGER t BEFORE UPDATE ON a FOR EACH ROW EXECUTE FUNCTION set_updated_at();'],
      ['CREATE TRIGGER t BEFORE UPDATE ON a FOR EACH ROW EXECUTE PROCEDURE app.set_updated_at();'],
      ['-- EXECUTE format(\'DROP TABLE %I\', t)\n/* DO $$ BEGIN END $$; */ SELECT 1;'],
    ])('không bắt %j', (sql) => {
      expect(findForbiddenViolations(sql)).toEqual([]);
      expect(findForbiddenStatements(sql)).toEqual([]);
    });
  });

  describe('SQL động và khối DO', () => {
    const rulesOf = (sql: string): string[] => findForbiddenViolations(sql).map((violation) => violation.rule).sort();

    it('EXECUTE chuỗi DROP trong DO $$...$$ bị bắt, một câu lệnh, cả ba luật DROP, EXECUTE, DO', () => {
      const sql = "DO $$ BEGIN EXECUTE 'DROP TABLE hub'; END $$;";

      expect(findForbiddenStatements(sql)).toEqual(["DO $$ BEGIN EXECUTE 'DROP TABLE hub'; END $$"]);
      expect(rulesOf(sql)).toEqual(['DO', 'DROP', 'EXECUTE']);
    });

    it("EXECUTE format('DROP TABLE %I', ...) bị bắt", () => {
      const sql = "DO $$ BEGIN EXECUTE format('DROP TABLE %I', 'hub'); END $$;";

      expect(rulesOf(sql)).toEqual(['DO', 'DROP', 'EXECUTE']);
    });

    it('SQL động ghép chuỗi che từ DROP vẫn bị bắt vì EXECUTE', () => {
      const sql = "DO $x$ BEGIN EXECUTE 'DR' || 'OP TABLE hub'; END $x$;";

      expect(rulesOf(sql)).toEqual(['DO', 'EXECUTE']);
    });

    it('EXECUTE trong thân hàm plpgsql ($body$...$body$) bị bắt, EXECUTE trần cũng vậy', () => {
      expect(
        rulesOf("CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $body$ BEGIN EXECUTE 'SELECT 1'; END $body$;"),
      ).toEqual(['EXECUTE']);
      expect(rulesOf("PREPARE p AS SELECT 1; EXECUTE p;")).toEqual(['EXECUTE']);
      expect(rulesOf('execute\n  p;')).toEqual(['EXECUTE']);
    });

    it('khối DO bị bắt dù không có DROP, mọi dạng viết', () => {
      expect(rulesOf('DO $$ BEGIN PERFORM 1; END $$;')).toEqual(['DO']);
      expect(rulesOf("do 'BEGIN PERFORM 1; END';")).toEqual(['DO']);
      expect(rulesOf('SELECT 1;\n  Do LANGUAGE plpgsql $$ BEGIN END $$;')).toEqual(['DO']);
      expect(rulesOf('/* c */ DO\n$$ BEGIN END $$;')).toEqual(['DO']);
    });

    it('thông báo của mỗi luật nêu luật và RZ-79', () => {
      const messages = Object.fromEntries(
        findForbiddenViolations("DO $$ BEGIN EXECUTE 'DROP TABLE hub'; END $$;").map((v) => [v.rule, v.message]),
      );

      expect(messages.DROP).toBe(
        'DROP bị cấm ở mọi nơi ngoài chú thích, kể cả trong chuỗi và thân $$...$$ (DSN-1/RZ-79)',
      );
      expect(messages.EXECUTE).toBe(
        'EXECUTE SQL động bị cấm (DSN-1/RZ-79); chỉ CREATE TRIGGER ... EXECUTE FUNCTION|PROCEDURE ten() được phép',
      );
      expect(messages.DO).toBe('Khối DO bị cấm (DSN-1/RZ-79)');
    });

    it('đổi standard_conforming_strings hay set_config bị bắt (làm lệch bộ dò chuỗi \\)', () => {
      expect(rulesOf('SET standard_conforming_strings = off;')).toEqual(['STRING_MODE']);
      expect(rulesOf("SELECT set_config('standard_' || 'conforming_strings', 'off', false);")).toEqual(['STRING_MODE']);
    });

    it('chú thích khối không đóng bị bắt thay vì giấu phần còn lại', () => {
      expect(rulesOf('SELECT 1; /* DROP TABLE hub;')).toEqual(['COMMENT']);
      expect(rulesOf('/* a /* b */ DROP TABLE hub;')).toEqual(['COMMENT']);
    });
  });
});
