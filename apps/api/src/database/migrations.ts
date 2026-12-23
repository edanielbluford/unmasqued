import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

/** db/migrations at the repository root; the same path from src/ and dist/. */
export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../../db/migrations/', import.meta.url),
);

const MIGRATION_FILE = /^(\d{4})_[a-z0-9_]+\.sql$/;

/** Any constant works; it only has to be the same for every runner. */
const ADVISORY_LOCK_KEY = 0x756e6d61; // "unma"

export interface MigrationFile {
  readonly name: string;
  readonly sql: string;
  readonly checksum: string;
}

export interface MigrationResult {
  /** Names of the migrations this run applied, in order. */
  readonly applied: readonly string[];
}

export class MigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

/**
 * Reads the migration files, in order. Names are `NNNN_description.sql`.
 * Line endings are normalised before hashing, so a checkout with CRLF line
 * endings has the same checksums as one with LF.
 */
export async function readMigrations(dir: string = DEFAULT_MIGRATIONS_DIR): Promise<MigrationFile[]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  const seenNumbers = new Map<string, string>();
  const files: MigrationFile[] = [];
  for (const name of names) {
    const match = MIGRATION_FILE.exec(name);
    if (!match) {
      throw new MigrationError(
        `Migration file ${name} is not named like 0001_description.sql (lowercase letters, digits and underscores).`,
      );
    }
    const number = match[1]!;
    const other = seenNumbers.get(number);
    if (other) {
      throw new MigrationError(`Migrations ${other} and ${name} share the number ${number}.`);
    }
    seenNumbers.set(number, name);
    const sql = (await readFile(`${dir}/${name}`, 'utf8')).replace(/\r\n/g, '\n');
    files.push({ name, sql, checksum: createHash('sha256').update(sql).digest('hex') });
  }
  return files;
}

/**
 * Applies the migrations that have not run yet, each in its own transaction.
 * Migrations only go forward: to change the schema, add a new file.
 *
 * Refuses to run if an applied migration was edited or deleted, or if a new
 * migration sorts before one already applied. Runs from several processes at
 * once are serialised with an advisory lock.
 */
export async function migrate(
  connectionString: string,
  options: { dir?: string; log?: (message: string) => void } = {},
): Promise<MigrationResult> {
  const files = await readMigrations(options.dir);
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
    try {
      await client.query(`
        create table if not exists schema_migrations (
          name       text primary key,
          checksum   text not null,
          applied_at timestamptz not null default now()
        )`);
      const { rows } = await client.query<{ name: string; checksum: string }>(
        'select name, checksum from schema_migrations order by name',
      );
      const pending = planMigrations(files, rows);
      const applied: string[] = [];
      for (const file of pending) {
        await applyMigration(client, file);
        applied.push(file.name);
        options.log?.(`Applied ${file.name}`);
      }
      return { applied };
    } finally {
      await client.query('select pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
    }
  } finally {
    await client.end();
  }
}

function planMigrations(
  files: readonly MigrationFile[],
  applied: readonly { name: string; checksum: string }[],
): MigrationFile[] {
  const byName = new Map(files.map((file) => [file.name, file]));
  for (const row of applied) {
    const file = byName.get(row.name);
    if (!file) {
      throw new MigrationError(
        `Migration ${row.name} has been applied to this database but its file is missing.`,
      );
    }
    if (file.checksum !== row.checksum) {
      throw new MigrationError(
        `Migration ${row.name} was changed after it was applied. Restore it and add a new migration instead.`,
      );
    }
  }
  const appliedNames = new Set(applied.map((row) => row.name));
  const pending = files.filter((file) => !appliedNames.has(file.name));
  const lastApplied = applied.at(-1)?.name;
  const early = lastApplied ? pending.find((file) => file.name < lastApplied) : undefined;
  if (early) {
    throw new MigrationError(
      `Migration ${early.name} sorts before ${lastApplied}, which is already applied. Renumber it to come last.`,
    );
  }
  return pending;
}

async function applyMigration(client: pg.Client, file: MigrationFile): Promise<void> {
  await client.query('begin');
  try {
    await client.query(file.sql);
    await client.query('insert into schema_migrations (name, checksum) values ($1, $2)', [
      file.name,
      file.checksum,
    ]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    const detail = error instanceof Error ? error.message : String(error);
    throw new MigrationError(`Migration ${file.name} failed and was rolled back: ${detail}`, {
      cause: error,
    });
  }
}
