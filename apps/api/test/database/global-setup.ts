import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { migrate } from '../../src/database/migrations.js';
import {
  TEMPLATE_DATABASE,
  TEST_DATABASE_PREFIX,
  adminDatabaseUrl,
  databaseUrlFor,
  quoteIdentifier,
} from './database-names.js';

/**
 * Runs once per `vitest run`: removes databases left by an earlier run that
 * crashed, then builds a template database with every migration applied.
 * Each test file copies the template, which is much faster than migrating.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const adminUrl = adminDatabaseUrl();
  const admin = new pg.Client({ connectionString: adminUrl });
  try {
    await admin.connect();
  } catch (error) {
    throw new Error(
      `The API tests need Postgres at ${redact(adminUrl)}. Start it with \`npm run infra:up\` ` +
        `from the repository root, or set TEST_DATABASE_URL. (${(error as Error).message})`,
    );
  }
  try {
    const { rows } = await admin.query<{ datname: string }>(
      `select datname from pg_database where datname like $1`,
      [`${TEST_DATABASE_PREFIX}%`],
    );
    for (const { datname } of rows) {
      await admin.query(`drop database ${quoteIdentifier(datname)} with (force)`);
    }
    await admin.query(`create database ${quoteIdentifier(TEMPLATE_DATABASE)}`);
    await migrate(databaseUrlFor(TEMPLATE_DATABASE));
  } finally {
    await admin.end();
  }

  project.provide('testDatabaseAdminUrl', adminUrl);

  return async () => {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    try {
      await cleanup.query(`drop database if exists ${quoteIdentifier(TEMPLATE_DATABASE)} with (force)`);
    } finally {
      await cleanup.end();
    }
  };
}

function redact(url: string): string {
  const parsed = new URL(url);
  if (parsed.password) parsed.password = '***';
  return parsed.toString();
}

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseAdminUrl: string;
  }
}
