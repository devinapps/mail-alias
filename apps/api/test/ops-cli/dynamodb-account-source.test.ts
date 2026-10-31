import * as bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { DynamoAccountSource, type LegacyItemScanner } from '../../src/ops-cli/legacy/dynamodb-account-source';
import { createHashFormatReportCommand, hashFormatReport } from '../../src/ops-cli/legacy/hash-format-report';
import type { LegacyAccount } from '../../src/ops-cli/legacy/legacy-account-source';
import type { CliIo } from '../../src/ops-cli/main';

// Hình dạng bản ghi đọc từ mã app cũ: lambda/storage.js (writeAlias, readAliases) và lambda/index.js (is_admin === true).
const bcryptHash = bcrypt.hashSync('Old1234!', 10);
const items = [
  { alias_email: 'An@Example.test', display_name: 'Nguyen An', password_hash: bcryptHash, hub_account: 'hub-old@hub.example.test', calendar_id: 'cal-1', doc_account: 'x@y' },
  { alias_email: 'qt@example.test', display_name: 'Quan Tri', password_hash: bcryptHash, is_admin: true },
  { alias_email: 'no-name@example.test', password_hash: '$2b$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234', hub_account: 'hub-old@hub.example.test' },
];

const scanner = (rows: Record<string, unknown>[]): LegacyItemScanner & { tables: string[] } => {
  const tables: string[] = [];
  return { tables, scan: async (table) => (tables.push(table), rows) };
};

describe('bộ đọc DynamoDB của app cũ (DSN-1/RZ-20, DSN-1/DEC-17)', () => {
  it('SPEC-1/ASM-01 ánh xạ bản ghi aliases sang LegacyAccount: địa chỉ, tên, vai trò, hub theo địa chỉ, băm nguyên văn', async () => {
    const source = new DynamoAccountSource(scanner(items), 'alias-mail-aliases');

    const accounts = await source.list();

    expect(accounts).toEqual([
      { address: 'An@Example.test', displayName: 'Nguyen An', role: 'alias', state: 'enabled', passwordHash: bcryptHash, mustChangePassword: false, hubAddress: 'hub-old@hub.example.test' },
      { address: 'qt@example.test', displayName: 'Quan Tri', role: 'admin', state: 'enabled', passwordHash: bcryptHash, mustChangePassword: false, hubAddress: null },
      { address: 'no-name@example.test', displayName: '', role: 'alias', state: 'enabled', passwordHash: items[2]?.password_hash, mustChangePassword: false, hubAddress: 'hub-old@hub.example.test' },
    ]);
  });

  it('DSN-1/DEC-17 chỉ đọc: chỉ gọi scan đúng bảng aliases, bộ đọc không có thao tác ghi nào', async () => {
    const client = scanner(items);
    const source = new DynamoAccountSource(client, 'alias-mail-aliases');

    await source.list();

    expect(client.tables).toEqual(['alias-mail-aliases']);
    expect(Object.keys(client).sort()).toEqual(['scan', 'tables']);
  });

  it('SPEC-1/ASM-01 chỉ is_admin đúng bằng true mới là admin; thiếu băm thành chuỗi rỗng để báo cáo thấy chứ không bị bỏ qua', async () => {
    const accounts = await new DynamoAccountSource(
      scanner([{ alias_email: 'a@example.test', display_name: 'A', is_admin: 'true', password_hash: bcryptHash }, { alias_email: 'b@example.test', display_name: 'B' }]),
      'alias-mail-aliases',
    ).list();

    expect(accounts.map((account) => [account.role, account.passwordHash === ''])).toEqual([['alias', false], ['alias', true]]);
  });

  it('SPEC-1/ASM-01 bản ghi thiếu địa chỉ làm lệnh dừng với lỗi, không đoán', async () => {
    const source = new DynamoAccountSource(scanner([{ display_name: 'Ma', password_hash: bcryptHash }]), 'alias-mail-aliases');

    await expect(source.list()).rejects.toThrow('alias_email');
  });
});

describe('báo cáo định dạng băm trước khi chuyển (SPEC-1/ASM-01)', () => {
  const account = (passwordHash: string): LegacyAccount => ({ address: 'x@example.test', displayName: 'X', role: 'alias', state: 'enabled', passwordHash, mustChangePassword: false, hubAddress: null });

  it('SPEC-1/ASM-01 đếm theo tiền tố và cost, tách băm lạ và băm rỗng; không in giá trị băm nào', async () => {
    const accounts = [
      account(bcryptHash),
      account(bcrypt.hashSync('x', 10)),
      account('$2y$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234'),
      account('$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA'),
      account('plain-text-password'),
      account(''),
    ];

    expect(hashFormatReport(accounts)).toEqual([
      { format: 'bcrypt $2b$ cost 10', count: 2 },
      { format: 'bcrypt $2y$ cost 12', count: 1 },
      { format: 'argon2id', count: 1 },
      { format: 'không nhận ra', count: 1 },
      { format: 'thiếu', count: 1 },
    ]);

    const out: string[] = [];
    const io: CliIo = { out: (line) => out.push(line), err: () => undefined };
    const code = await createHashFormatReportCommand({ source: { list: async () => accounts } }).run([], io);
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('bcrypt $2b$ cost 10: 2');
    expect(out.join('\n')).not.toContain('plain-text-password');
    expect(out.join('\n')).not.toContain(bcryptHash);
  });
});
