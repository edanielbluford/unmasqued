import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MIGRATIONS_DIR,
  MigrationError,
  migrate,
  readMigrations,
} from '../../src/database/migrations.js';
import { createTestDatabase, type TestDatabase } from './test-database.js';

describe('the migration runner', () => {
  let database: TestDatabase;
  let dir: string;

  beforeEach(async () => {
    database = await createTestDatabase('empty');
    dir = await mkdtemp(join(tmpdir(), 'unmasqued-migrations-'));
  });

  afterEach(async () => {
    await database.drop();
    await rm(dir, { recursive: true, force: true });
  });

  const write = (name: string, contents: string) => writeFile(join(dir, name), contents);
  const tables = async () =>
    (
      await sql<{ table_name: string }>`
        select table_name from information_schema.tables
        where table_schema = 'public' order by table_name`.execute(database.db)
    ).rows.map((row) => row.table_name);

  it('applies migrations in order and records them', async () => {
    await write('0002_b.sql', 'create table b (a_id integer references a);');
    await write('0001_a.sql', 'create table a (id integer primary key);');

    const result = await migrate(database.url, { dir });

    expect(result.applied).toEqual(['0001_a.sql', '0002_b.sql']);
    expect(await tables()).toEqual(['a', 'b', 'schema_migrations']);
  });

  it('does nothing when every migration has been applied', async () => {
    await write('0001_a.sql', 'create table a (id integer);');
    await migrate(database.url, { dir });

    expect((await migrate(database.url, { dir })).applied).toEqual([]);
  });

  it('applies only the new migrations on a later run', async () => {
    await write('0001_a.sql', 'create table a (id integer);');
    await migrate(database.url, { dir });
    await write('0002_b.sql', 'create table b (id integer);');

    expect((await migrate(database.url, { dir })).applied).toEqual(['0002_b.sql']);
  });

  it('rolls back a failed migration and leaves earlier ones in place', async () => {
    await write('0001_a.sql', 'create table a (id integer);');
    await write('0002_bad.sql', 'create table b (id integer); select no_such_function();');

    await expect(migrate(database.url, { dir })).rejects.toThrow(
      /Migration 0002_bad\.sql failed and was rolled back: function no_such_function\(\) does not exist/,
    );
    expect(await tables()).toEqual(['a', 'schema_migrations']);

    await write('0002_bad.sql', 'create table b (id integer);');
    expect((await migrate(database.url, { dir })).applied).toEqual(['0002_bad.sql']);
  });

  it('refuses to run when an applied migration was edited', async () => {
    await write('0001_a.sql', 'create table a (id integer);');
    await migrate(database.url, { dir });
    await write('0001_a.sql', 'create table a (id bigint);');

    await expect(migrate(database.url, { dir })).rejects.toThrow(
      'Migration 0001_a.sql was changed after it was applied.',
    );
  });

  it('treats CRLF and LF line endings as the same file', async () => {
    await write('0001_a.sql', 'create table a (\n  id integer\n);\n');
    await migrate(database.url, { dir });
    await write('0001_a.sql', 'create table a (\r\n  id integer\r\n);\r\n');

    expect((await migrate(database.url, { dir })).applied).toEqual([]);
  });

  it('refuses to run when an applied migration is missing', async () => {
    await write('0001_a.sql', 'create table a (id integer);');
    await migrate(database.url, { dir });
    await rm(join(dir, '0001_a.sql'));

    await expect(migrate(database.url, { dir })).rejects.toThrow(
      'Migration 0001_a.sql has been applied to this database but its file is missing.',
    );
  });

  it('refuses a new migration numbered before one already applied', async () => {
    await write('0002_b.sql', 'create table b (id integer);');
    await migrate(database.url, { dir });
    await write('0001_a.sql', 'create table a (id integer);');

    await expect(migrate(database.url, { dir })).rejects.toThrow(
      'Migration 0001_a.sql sorts before 0002_b.sql, which is already applied.',
    );
  });

  it.each([
    ['a name without a number', 'initial.sql'],
    ['uppercase letters', '0001_Initial.sql'],
    ['a three-digit number', '001_initial.sql'],
  ])('rejects a file with %s', async (_, name) => {
    await write(name, 'select 1;');

    await expect(readMigrations(dir)).rejects.toThrow(MigrationError);
  });

  it('rejects two migrations with the same number', async () => {
    await write('0001_a.sql', 'select 1;');
    await write('0001_b.sql', 'select 1;');

    await expect(readMigrations(dir)).rejects.toThrow('Migrations 0001_a.sql and 0001_b.sql share the number 0001.');
  });

  it('applies each migration once when several runners start together', async () => {
    await write('0001_a.sql', 'create table a (id integer); select pg_sleep(0.2);');

    const results = await Promise.all([
      migrate(database.url, { dir }),
      migrate(database.url, { dir }),
      migrate(database.url, { dir }),
    ]);

    expect(results.flatMap((result) => result.applied)).toEqual(['0001_a.sql']);
  });
});

describe('the project migrations', () => {
  it('are all named and numbered correctly', async () => {
    const files = await readMigrations();

    expect(files.length).toBeGreaterThan(0);
    expect(files[0]!.name).toBe('0001_initial_schema.sql');
  });

  it('are read from db/migrations at the repository root', async () => {
    const contents = await readFile(join(DEFAULT_MIGRATIONS_DIR, '0001_initial_schema.sql'), 'utf8');

    expect(contents).toContain('create table users');
  });
});
