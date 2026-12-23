import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import { createDatabase, type Db } from '../../src/database/database.js';
import {
  TEMPLATE_DATABASE,
  TEST_DATABASE_PREFIX,
  databaseUrlFor,
  quoteIdentifier,
} from './database-names.js';

export interface TestDatabase {
  readonly name: string;
  readonly url: string;
  /** A Kysely instance for the database; closed by {@link TestDatabase.drop}. */
  readonly db: Db;
  /** Closes connections and deletes the database. */
  drop(): Promise<void>;
}

/**
 * Creates a private database for one test file.
 *
 * - `migrated` (default): a copy of the template with every migration applied.
 * - `empty`: no tables at all, for testing the migration runner itself.
 */
export async function createTestDatabase(
  kind: 'migrated' | 'empty' = 'migrated',
): Promise<TestDatabase> {
  const adminUrl = inject('testDatabaseAdminUrl');
  const name = `${TEST_DATABASE_PREFIX}${randomBytes(6).toString('hex')}`;
  const template = kind === 'migrated' ? ` template ${quoteIdentifier(TEMPLATE_DATABASE)}` : '';
  await withAdmin(adminUrl, (admin) => admin.query(`create database ${quoteIdentifier(name)}${template}`));

  const url = databaseUrlFor(name, adminUrl);
  const db = createDatabase(url, { max: 4 });
  return {
    name,
    url,
    db,
    async drop() {
      await db.destroy();
      await withAdmin(adminUrl, (admin) =>
        admin.query(`drop database if exists ${quoteIdentifier(name)} with (force)`),
      );
    },
  };
}

async function withAdmin<T>(adminUrl: string, run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}
