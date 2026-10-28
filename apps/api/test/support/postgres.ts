import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';

const POSTGRES_IMAGE = 'postgres:16-alpine';

export interface TestDatabase {
  readonly connectionUri: string;
  drop(): Promise<void>;
}

let sharedContainer: Promise<StartedPostgreSqlContainer> | undefined;

function startContainerOnce(): Promise<StartedPostgreSqlContainer> {
  sharedContainer ??= new PostgreSqlContainer(POSTGRES_IMAGE).start();
  return sharedContainer;
}

async function withAdminClient<T>(
  container: StartedPostgreSqlContainer,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString: container.getConnectionUri() });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const container = await startContainerOnce();
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await withAdminClient(container, (client) => client.query(`CREATE DATABASE "${name}"`));

  const uri = new URL(container.getConnectionUri());
  uri.pathname = `/${name}`;

  return {
    connectionUri: uri.toString(),
    drop: () =>
      withAdminClient(container, (client) => client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)).then(
        () => undefined,
      ),
  };
}
