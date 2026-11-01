import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { inject } from 'vitest';

export interface TestDatabase {
  readonly connectionUri: string;
  drop(): Promise<void>;
}

// Container do globalSetup (global-postgres.ts) dựng một lần cho cả lượt chạy.
async function withAdminClient<T>(adminUri: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: adminUri });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function createDatabaseIn(adminUri: string): Promise<TestDatabase> {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await withAdminClient(adminUri, (client) => client.query(`CREATE DATABASE "${name}"`));

  const uri = new URL(adminUri);
  uri.pathname = `/${name}`;

  return {
    connectionUri: uri.toString(),
    drop: () =>
      withAdminClient(adminUri, (client) => client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)).then(
        () => undefined,
      ),
  };
}

export function createTestDatabase(): Promise<TestDatabase> {
  return createDatabaseIn(inject('postgresAdminUri'));
}

export interface PrivateCluster {
  createDatabase(): Promise<TestDatabase>;
  stop(): Promise<void>;
}

// Cho test cần role hoặc cài đặt mức cụm (CREATE ROLE, DROP ROLE): một cụm riêng cho cả tệp để không đụng test khác.
export async function startPrivateCluster(): Promise<PrivateCluster> {
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const adminUri = container.getConnectionUri();
  return {
    createDatabase: () => createDatabaseIn(adminUri),
    stop: () => container.stop().then(() => undefined),
  };
}
