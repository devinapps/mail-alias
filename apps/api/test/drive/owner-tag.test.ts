import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { escapeQueryValue, isOwnedBy, OWNER_KEY, ownerQuery, ownerTag } from '../../src/drive/owner-tag';
import { sanitizeName } from '../../src/drive/name';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { DriveClient } from '../../src/google/drive.client';
import { testAddress } from '../support/accounts';
import { FakeDrive } from '../support/fake-drive';

// PLAN-10/TK-03, DSN-3/CMP-03: thẻ chủ sở hữu, escape truy vấn, kiểm thẻ một mục, làm sạch tên.
const HUB = testAddress('hub-owner-tag');
const REF = { flow: GOOGLE_FLOW.hub, mailbox: HUB } as const;
const A = '6f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f';
const B = '0a1b2c3d-4e5f-4a6b-8c7d-6f1c2d3e4b5a';

const tokens = { getAccessToken: async () => 'token' };

describe('thẻ chủ sở hữu (PLAN-10/TK-03)', () => {
  const fake = new FakeDrive();
  let client: DriveClient;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.hubAddress = HUB;
    client = new DriveClient(tokens, { baseUrl: fake.baseUrl });
  });

  it('SPEC-9/AC-06: thẻ là id tài khoản 36 byte (DSN-3/DEC-06) nên khóa cộng thẻ luôn ≤ 124 byte', () => {
    for (const id of [A, B, A.toUpperCase(), ...Array.from({ length: 50 }, () => randomUUID())]) {
      const tag = ownerTag(id);
      expect(tag).toMatchObject({ [OWNER_KEY]: id.toLowerCase() });
      expect(Buffer.byteLength(OWNER_KEY + tag[OWNER_KEY]!, 'utf8')).toBeLessThanOrEqual(124);
    }
  });

  it('SPEC-9/AC-81: thẻ chỉ là tiền tố không khớp; khớp nguyên chuỗi với dạng chuẩn chữ nhỏ', async () => {
    const prefix = A.slice(0, 8);
    const mine = await client.createFile(REF, { name: 'của A', appProperties: ownerTag(A.toUpperCase()) });
    fake.seed({ name: 'tiền tố', appProperties: { owner: prefix } });
    fake.seed({ name: 'của B', appProperties: { owner: B } });
    fake.seed({ name: 'A nối dài', appProperties: { owner: `${A}x` } });

    const page = await client.listFiles(REF, { q: ownerQuery(A.toUpperCase()) });
    expect(page.files.map((f) => f.name)).toEqual(['của A']);
    expect(isOwnedBy(mine, A)).toBe(true);
    expect(isOwnedBy(mine, A.toUpperCase())).toBe(true);
    expect(isOwnedBy({ appProperties: { owner: prefix } }, A)).toBe(false);
    expect(isOwnedBy({ appProperties: { owner: `${A}x` } }, A)).toBe(false);
    expect(isOwnedBy({ appProperties: { owner: B } }, A)).toBe(false);
    expect(isOwnedBy({ appProperties: {} }, A)).toBe(false);
    expect(isOwnedBy({}, A)).toBe(false);
  });

  it('SPEC-9/AC-81: chuỗi có nháy hay gạch chéo ngược không mở rộng được kết quả', async () => {
    fake.seed({ name: "a' or name contains 'b", appProperties: { owner: A } });
    fake.seed({ name: 'b của B', appProperties: { owner: B } });
    fake.seed({ name: 'x\\', appProperties: { owner: A } });
    for (const search of ["' or name contains 'b", "a' or name contains 'b", '\\', "\\' or trashed = false or name = '"]) {
      const q = `${ownerQuery(A)} and name contains '${escapeQueryValue(search)}'`;
      const page = await client.listFiles(REF, { q });
      for (const f of page.files) expect(f.appProperties?.owner).toBe(A);
      expect(page.files.every((f) => f.name!.includes(search))).toBe(true);
    }
    expect(escapeQueryValue("a\\'b")).toBe("a\\\\\\'b");
  });

  it('SPEC-9/R-05: làm sạch tên (DSN-3/RZ-05)', () => {
    expect(sanitizeName('  báo\ncáo   quý  ')).toEqual({ kind: 'ok', name: 'báo cáo quý' });
    expect(sanitizeName('a\u0000b\u007fc\u0085d e f\tg')).toEqual({ kind: 'ok', name: 'a b c d e f g' });
    expect(sanitizeName('a/b')).toEqual({ kind: 'ok', name: 'a/b' });
    expect(sanitizeName('')).toEqual({ kind: 'empty' });
    expect(sanitizeName('   \n ')).toEqual({ kind: 'empty' });
    const at500 = 'ạ'.repeat(166) + 'ab'; // 3*166 + 2 = 500 byte
    expect(Buffer.byteLength(at500)).toBe(500);
    expect(sanitizeName(at500)).toEqual({ kind: 'ok', name: at500 });
    expect(sanitizeName(at500 + 'c')).toEqual({ kind: 'too_long' });
  });
});
