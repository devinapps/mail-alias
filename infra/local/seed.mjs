// Dữ liệu mẫu cho môi trường local. Chạy sau `pnpm local:up` và `pnpm --filter ./apps/api build`:
//   DATABASE_URL=... node infra/local/seed.mjs
// Làm hai việc, chạy lại nhiều lần không lỗi: (1) hub và ba tài khoản thử trong PostgreSQL, băm bằng PasswordHasher của api;
// (2) bảng `alias-mail-aliases` của app cũ trong DynamoDB Local, để thử `ops-cli hash-format-report` và `migrate-accounts`.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve(import.meta.dirname, '../../apps/api/package.json'));
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { DynamoDBClient, CreateTableCommand, ResourceInUseException } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');
const { AccountRepository } = require('../../apps/api/dist/accounts/account.repository');
const { PasswordHasher } = require('../../apps/api/dist/auth/password-hasher');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Thiếu DATABASE_URL');
const dynamoEndpoint = process.env.LEGACY_DYNAMODB_ENDPOINT ?? 'http://127.0.0.1:8000';

const HUB = 'hub-local@hub.example.test';
const ACCOUNTS = [
  { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', password: 'Cu#12345', hub: true },
  { address: 'qt@example.test', displayName: 'Quan Tri', role: 'admin', password: 'Admin#12345', hub: false },
  { address: 'tam@example.test', displayName: 'Tran Tam', role: 'alias', password: 'Tam#12345', hub: true, mustChangePassword: true },
];

async function seedPostgres() {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const hub = await pool.query(
      "INSERT INTO hub (address, state) VALUES ($1, 'enabled') ON CONFLICT (address) DO UPDATE SET address = EXCLUDED.address RETURNING id",
      [HUB],
    );
    const hubId = hub.rows[0].id;
    const repository = new AccountRepository(pool);
    const hasher = new PasswordHasher();
    for (const account of ACCOUNTS) {
      const exists = await pool.query('SELECT 1 FROM account WHERE address = $1', [account.address]);
      if (exists.rowCount > 0) continue;
      await repository.insert({
        address: account.address,
        displayName: account.displayName,
        role: account.role,
        state: 'enabled',
        passwordHash: await hasher.hash(account.password),
        mustChangePassword: account.mustChangePassword ?? false,
        hubId: account.hub ? hubId : null,
      });
    }
    console.log(`PostgreSQL: hub ${HUB} và ${ACCOUNTS.length} tài khoản thử`);
  } finally {
    await pool.end();
  }
}

async function seedLegacyDynamo() {
  const raw = new DynamoDBClient({ region: 'ap-southeast-1', endpoint: dynamoEndpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
  try {
    await raw.send(new CreateTableCommand({ TableName: 'alias-mail-aliases', KeySchema: [{ AttributeName: 'alias_email', KeyType: 'HASH' }], AttributeDefinitions: [{ AttributeName: 'alias_email', AttributeType: 'S' }], BillingMode: 'PAY_PER_REQUEST' }));
  } catch (error) {
    if (!(error instanceof ResourceInUseException)) throw error;
  }
  const doc = DynamoDBDocumentClient.from(raw);
  const hash = bcrypt.hashSync('Old1234!', 10);
  const legacy = [
    { alias_email: 'cu1@example.test', display_name: 'Nguoi Cu Mot', password_hash: hash, hub_account: HUB },
    { alias_email: 'cu2@example.test', display_name: 'Nguoi Cu Hai', password_hash: hash, hub_account: HUB },
    { alias_email: 'qtcu@example.test', display_name: 'Quan Tri Cu', password_hash: hash, is_admin: true },
  ];
  for (const item of legacy) await doc.send(new PutCommand({ TableName: 'alias-mail-aliases', Item: item }));
  console.log(`DynamoDB Local: bảng alias-mail-aliases với ${legacy.length} bản ghi theo hình dạng app cũ`);
}

await seedPostgres();
await seedLegacyDynamo();
