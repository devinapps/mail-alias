import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import * as bcrypt from 'bcryptjs';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DynamoAccountSource } from '../../src/ops-cli/legacy/dynamodb-account-source';
import { createDynamoScanner } from '../../src/ops-cli/legacy/dynamodb-scanner';
import { defaultCommands } from '../../src/ops-cli/main';
import { hashFormatReport } from '../../src/ops-cli/legacy/hash-format-report';

vi.setConfig({ testTimeout: 120_000 });

// Bảng và khóa theo mã app cũ (lambda/storage.js): `alias-mail-aliases`, khóa băm `alias_email`.
const TABLE = 'alias-mail-aliases';
const credentials = { accessKeyId: 'local', secretAccessKey: 'local' };
const bcryptHash = bcrypt.hashSync('Old1234!', 10);

describe('bộ đọc DynamoDB trên DynamoDB Local (DSN-1/DEC-17)', () => {
  let container: StartedTestContainer;
  let endpoint: string;

  beforeAll(async () => {
    container = await new GenericContainer('amazon/dynamodb-local:latest').withExposedPorts(8000).withCommand(['-jar', 'DynamoDBLocal.jar', '-inMemory']).start();
    endpoint = `http://${container.getHost()}:${container.getMappedPort(8000)}`;
    const raw = new DynamoDBClient({ region: 'ap-southeast-1', endpoint, credentials });
    await raw.send(new CreateTableCommand({ TableName: TABLE, KeySchema: [{ AttributeName: 'alias_email', KeyType: 'HASH' }], AttributeDefinitions: [{ AttributeName: 'alias_email', AttributeType: 'S' }], BillingMode: 'PAY_PER_REQUEST' }));
    const doc = DynamoDBDocumentClient.from(raw);
    for (let i = 1; i <= 7; i += 1) {
      await doc.send(new PutCommand({ TableName: TABLE, Item: { alias_email: `u${i}@example.test`, display_name: `Nguoi ${i}`, password_hash: bcryptHash, hub_account: 'hub-old@hub.example.test' } }));
    }
    await doc.send(new PutCommand({ TableName: TABLE, Item: { alias_email: 'qt@example.test', display_name: 'Quan Tri', password_hash: bcryptHash, is_admin: true } }));
  }, 240_000);
  afterAll(async () => container?.stop());

  it('SPEC-1/ASM-01 đọc đủ mọi bản ghi khi dữ liệu nằm trên nhiều trang (3 bản ghi mỗi trang, 8 bản ghi)', async () => {
    const source = new DynamoAccountSource(createDynamoScanner({ region: 'ap-southeast-1', endpoint, credentials, pageSize: 3 }), TABLE);

    const accounts = await source.list();

    expect(accounts.map((account) => account.address).sort()).toEqual(['qt@example.test', ...[1, 2, 3, 4, 5, 6, 7].map((i) => `u${i}@example.test`)]);
    expect(accounts.find((account) => account.address === 'qt@example.test')).toMatchObject({ role: 'admin', hubAddress: null });
    expect(accounts.find((account) => account.address === 'u1@example.test')).toMatchObject({ role: 'alias', hubAddress: 'hub-old@hub.example.test', displayName: 'Nguoi 1', passwordHash: bcryptHash });
  });

  it('SPEC-1/ASM-01 băm đọc về từ DynamoDB vẫn đăng nhập được bằng mật khẩu cũ và báo cáo định dạng đếm đủ 8 băm bcrypt cost 10', async () => {
    const accounts = await new DynamoAccountSource(createDynamoScanner({ region: 'ap-southeast-1', endpoint, credentials }), TABLE).list();

    expect(bcrypt.compareSync('Old1234!', accounts[0]?.passwordHash ?? '')).toBe(true);
    expect(hashFormatReport(accounts)).toEqual([{ format: 'bcrypt $2b$ cost 10', count: 8 }]);
  });

  it('DSN-1/DEC-17 bảng không có thì lệnh lỗi, không trả danh sách rỗng như thể app cũ không có tài khoản', async () => {
    const source = new DynamoAccountSource(createDynamoScanner({ region: 'ap-southeast-1', endpoint, credentials }), 'bang-khong-co');

    await expect(source.list()).rejects.toThrow();
  });

  it('SPEC-1/ASM-01 lệnh hash-format-report của ops-cli đọc DynamoDB theo biến môi trường và in thống kê, không in băm', async () => {
    const command = defaultCommands({ LEGACY_AWS_REGION: 'ap-southeast-1', LEGACY_DYNAMODB_ENDPOINT: endpoint, AWS_ACCESS_KEY_ID: 'local', AWS_SECRET_ACCESS_KEY: 'local' }).find((candidate) => candidate.name === 'hash-format-report');
    const out: string[] = [];

    const code = await command?.run([], { out: (line) => out.push(line), err: () => undefined });

    expect(code).toBe(0);
    expect(out).toEqual(['bcrypt $2b$ cost 10: 8']);
  });

  it('DSN-1/DEC-17 thiếu LEGACY_AWS_REGION thì cả báo cáo lẫn migrate-accounts không chạy (fail-closed)', async () => {
    const commands = defaultCommands({});
    const find = (name: string) => commands.find((candidate) => candidate.name === name);
    const io = { out: () => undefined, err: () => undefined };

    await expect(find('hash-format-report')?.run([], io)).rejects.toThrow('LEGACY_AWS_REGION');
    // migrate-accounts bắt lỗi nguồn, ghi log và thoát 1; không chép gì.
    expect(await find('migrate-accounts')?.run(['--prepare'], io)).toBe(1);
  });
});
