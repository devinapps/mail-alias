import { Client } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './postgres';

const STARTUP_TIMEOUT_MS = 120_000;

async function withClient<T>(database: TestDatabase, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: database.connectionUri });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

describe('bộ hỗ trợ Testcontainers PostgreSQL', () => {
  const created: TestDatabase[] = [];

  async function newDatabase(): Promise<TestDatabase> {
    const database = await createTestDatabase();
    created.push(database);
    return database;
  }

  afterAll(async () => {
    await Promise.all(created.map((database) => database.drop()));
  }, STARTUP_TIMEOUT_MS);

  it('kết nối được và SELECT 1 trả về 1', async () => {
    const database = await newDatabase();
    const result = await withClient(database, (client) => client.query<{ one: number }>('SELECT 1 AS one'));
    expect(result.rows[0]?.one).toBe(1);
  }, STARTUP_TIMEOUT_MS);

  it('mỗi lần gọi cho một cơ sở dữ liệu sạch: bảng tạo ở cơ sở này không có ở cơ sở kia', async () => {
    const first = await newDatabase();
    const second = await newDatabase();
    await withClient(first, (client) => client.query('CREATE TABLE marker (id integer)'));
    const result = await withClient(second, (client) =>
      client.query<{ found: string | null }>("SELECT to_regclass('public.marker') AS found"),
    );
    expect(result.rows[0]?.found).toBeNull();
  }, STARTUP_TIMEOUT_MS);

  it('các cơ sở dữ liệu cùng dùng một container trong một lượt chạy', async () => {
    const first = await newDatabase();
    const second = await newDatabase();
    const hostAndPort = (uri: string): string => new URL(uri).host;
    expect(hostAndPort(second.connectionUri)).toBe(hostAndPort(first.connectionUri));
  }, STARTUP_TIMEOUT_MS);
});
