import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';

const POSTGRES_IMAGE = 'postgres:16-alpine';

declare module 'vitest' {
  export interface ProvidedContext {
    postgresAdminUri: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

// Một container PostgreSQL cho cả lượt chạy; mỗi tệp test tạo database riêng trong đó (postgres.ts).
export async function setup(project: TestProject): Promise<void> {
  container = await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  // Role mức cụm do test đăng nhập dùng chung: tạo một lần ở đây để các tệp song song không đua nhau CREATE ROLE.
  const admin = new Client({ connectionString: container.getConnectionUri() });
  await admin.connect();
  try {
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) await admin.query(`CREATE ROLE ${role} NOLOGIN`);
  } finally {
    await admin.end();
  }
  project.provide('postgresAdminUri', container.getConnectionUri());
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
