import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/database/database.js';
import type { Database } from '../../src/database/schema.js';
import { createTestDatabase, type TestDatabase } from './test-database.js';

/**
 * Every column of every table, as declared in src/database/schema.ts. The
 * `satisfies` clause makes this fail to compile when a column is added to or
 * removed from the TypeScript types without updating this list, and the first
 * test fails when the list and the database disagree.
 */
const COLUMNS = {
  users: { id: 1, email: 1, display_name: 1, created_at: 1, updated_at: 1 },
  login_tokens: { id: 1, email: 1, token_hash: 1, expires_at: 1, used_at: 1, created_at: 1, updated_at: 1 },
  sessions: {
    id: 1, user_id: 1, token_hash: 1, expires_at: 1, last_seen_at: 1, user_agent: 1,
    created_at: 1, updated_at: 1,
  },
  games: {
    id: 1, title: 1, website: 1, usual_time: 1, usual_place: 1, description: 1, settings: 1,
    created_at: 1, updated_at: 1,
  },
  imports: {
    id: 1, game_id: 1, file_name: 1, sha256: 1, byte_size: 1, format: 1, grapevine_version: 1,
    summary: 1, created_by: 1, created_at: 1, updated_at: 1,
  },
  player_records: {
    id: 1, game_id: 1, name: 1, grapevine_id: 1, email: 1, phone: 1, position: 1, status: 1,
    player_points: 1, address: 1, notes: 1, created_at: 1, updated_at: 1,
  },
  memberships: { id: 1, game_id: 1, user_id: 1, role: 1, player_record_id: 1, created_at: 1, updated_at: 1 },
  invitations: {
    id: 1, game_id: 1, email: 1, role: 1, player_record_id: 1, token_hash: 1, expires_at: 1,
    accepted_at: 1, accepted_by: 1, created_by: 1, created_at: 1, updated_at: 1,
  },
  characters: {
    id: 1, game_id: 1, player_record_id: 1, race: 1, name: 1, status: 1, is_npc: 1, sheet: 1,
    source_import_id: 1, created_at: 1, updated_at: 1,
  },
  experience_entries: {
    id: 1, game_id: 1, character_id: 1, position: 1, date: 1, change: 1, change_type: 1, reason: 1,
    earned_after: 1, unspent_after: 1, created_at: 1, updated_at: 1,
  },
  game_records: {
    id: 1, game_id: 1, kind: 1, name: 1, data: 1, source_import_id: 1, created_at: 1, updated_at: 1,
  },
} satisfies { [Table in keyof Database]: Record<keyof Database[Table], 1> };

const hash = () => randomBytes(32);
const inOneHour = () => new Date(Date.now() + 3_600_000);

describe('the database schema', () => {
  let database: TestDatabase;
  let db: Db;

  beforeAll(async () => {
    database = await createTestDatabase();
    db = database.db;
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function newUser(email = `${randomBytes(4).toString('hex')}@example.test`) {
    return db.insertInto('users').values({ email }).returningAll().executeTakeFirstOrThrow();
  }

  async function newGame(title = 'Sable Harbor') {
    return db.insertInto('games').values({ title }).returningAll().executeTakeFirstOrThrow();
  }

  async function newPlayerRecord(gameId: string, name = 'A player') {
    return db
      .insertInto('player_records')
      .values({ game_id: gameId, name })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async function newCharacter(gameId: string, playerRecordId: string | null = null) {
    return db
      .insertInto('characters')
      .values({
        game_id: gameId,
        player_record_id: playerRecordId,
        race: 'vampire',
        name: 'Evelyn Thorne',
        sheet: { clan: 'Toreador' },
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** Runs a statement that must fail, and returns the Postgres error code. */
  async function failureCode(statement: () => Promise<unknown>): Promise<string> {
    try {
      await statement();
    } catch (error) {
      return (error as { code?: string }).code ?? String(error);
    }
    throw new Error('Expected the statement to fail');
  }

  const FOREIGN_KEY_VIOLATION = '23503';
  const UNIQUE_VIOLATION = '23505';
  const CHECK_VIOLATION = '23514';

  it('has exactly the tables and columns the TypeScript types declare', async () => {
    const { rows } = await sql<{ table_name: string; column_name: string }>`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public' and table_name <> 'schema_migrations'`.execute(db);
    const actual: Record<string, string[]> = {};
    for (const row of rows) (actual[row.table_name] ??= []).push(row.column_name);

    const expected = Object.fromEntries(
      Object.entries(COLUMNS).map(([table, columns]) => [table, Object.keys(columns).sort()]),
    );
    expect(Object.fromEntries(Object.entries(actual).map(([t, c]) => [t, c.sort()]))).toEqual(expected);
  });

  it('stores a whole imported game and reads it back with the right types', async () => {
    const storyteller = await newUser();
    const game = await newGame();
    const imported = await db
      .insertInto('imports')
      .values({
        game_id: game.id,
        file_name: 'Sable Harbor.gv3',
        sha256: hash(),
        byte_size: 12_345,
        format: 'binary-game',
        grapevine_version: 3,
        created_by: storyteller.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const record = await newPlayerRecord(game.id, 'Robin');
    await db
      .insertInto('memberships')
      .values({ game_id: game.id, user_id: storyteller.id, role: 'storyteller', player_record_id: record.id })
      .execute();
    const character = await newCharacter(game.id, record.id);
    await db
      .insertInto('experience_entries')
      .values([
        { game_id: game.id, character_id: character.id, position: 0, change: 5.5, change_type: 'earned', earned_after: 5.5, unspent_after: 5.5, date: '2008-02-25T00:46:36Z' },
        { game_id: game.id, character_id: character.id, position: 1, change: 3, change_type: 'spent', earned_after: 5.5, unspent_after: 2.5 },
      ])
      .execute();
    await db
      .insertInto('game_records')
      .values({ game_id: game.id, kind: 'item', name: 'Silver dagger', data: { level: 2 }, source_import_id: imported.id })
      .execute();

    const [entry] = await db
      .selectFrom('experience_entries')
      .selectAll()
      .where('character_id', '=', character.id)
      .orderBy('position')
      .execute();
    expect(entry).toMatchObject({ change: 5.5, earned_after: 5.5, change_type: 'earned' });
    expect(entry!.date).toEqual(new Date('2008-02-25T00:46:36Z'));
    expect(character.sheet).toEqual({ clan: 'Toreador' });
    expect(character.is_npc).toBe(false);
    expect(imported.sha256).toBeInstanceOf(Buffer);
    expect(imported.byte_size).toBe(12_345);
    expect(game.created_at).toBeInstanceOf(Date);
    expect(game.settings).toEqual({});
  });

  describe('users', () => {
    it('treats email addresses that differ only in case as the same', async () => {
      await newUser('Robin@Example.test');

      expect(await failureCode(() => newUser('robin@example.TEST'))).toBe(UNIQUE_VIOLATION);
      const found = await db.selectFrom('users').select('email').where('email', '=', 'ROBIN@EXAMPLE.TEST').executeTakeFirst();
      expect(found?.email).toBe('Robin@Example.test');
    });

    it('updates updated_at on every change', async () => {
      const user = await newUser();
      await sql`select pg_sleep(0.01)`.execute(db);

      const updated = await db
        .updateTable('users')
        .set({ display_name: 'Robin' })
        .where('id', '=', user.id)
        .returningAll()
        .executeTakeFirstOrThrow();

      expect(updated.updated_at.getTime()).toBeGreaterThan(user.updated_at.getTime());
      expect(updated.created_at).toEqual(user.created_at);
    });
  });

  describe('tokens', () => {
    it('stores only 32-byte hashes and never the same one twice', async () => {
      const user = await newUser();
      const tokenHash = hash();
      await db.insertInto('sessions').values({ user_id: user.id, token_hash: tokenHash, expires_at: inOneHour() }).execute();

      expect(
        await failureCode(() =>
          db.insertInto('sessions').values({ user_id: user.id, token_hash: tokenHash, expires_at: inOneHour() }).execute(),
        ),
      ).toBe(UNIQUE_VIOLATION);
      expect(
        await failureCode(() =>
          db.insertInto('login_tokens').values({ email: user.email, token_hash: Buffer.from('raw-token'), expires_at: inOneHour() }).execute(),
        ),
      ).toBe(CHECK_VIOLATION);
    });
  });

  describe('memberships', () => {
    it('allows one membership per person per game, with a known role', async () => {
      const user = await newUser();
      const game = await newGame();
      await db.insertInto('memberships').values({ game_id: game.id, user_id: user.id, role: 'player' }).execute();

      expect(
        await failureCode(() =>
          db.insertInto('memberships').values({ game_id: game.id, user_id: user.id, role: 'storyteller' }).execute(),
        ),
      ).toBe(UNIQUE_VIOLATION);
      const otherGame = await newGame();
      expect(
        await failureCode(() =>
          sql`insert into memberships (game_id, user_id, role) values (${otherGame.id}, ${user.id}, 'admin')`.execute(db),
        ),
      ).toBe(CHECK_VIOLATION);
    });

    it('links a player record to at most one account', async () => {
      const game = await newGame();
      const record = await newPlayerRecord(game.id);
      const link = async () =>
        db
          .insertInto('memberships')
          .values({ game_id: game.id, user_id: (await newUser()).id, role: 'player', player_record_id: record.id })
          .execute();
      await link();

      expect(await failureCode(link)).toBe(UNIQUE_VIOLATION);
    });
  });

  describe('game isolation', () => {
    it('refuses to link a membership, invitation or character to another game’s player record', async () => {
      const ours = await newGame('Ours');
      const theirs = await newGame('Theirs');
      const theirRecord = await newPlayerRecord(theirs.id);
      const user = await newUser();

      expect(
        await failureCode(() =>
          db.insertInto('memberships').values({ game_id: ours.id, user_id: user.id, role: 'player', player_record_id: theirRecord.id }).execute(),
        ),
      ).toBe(FOREIGN_KEY_VIOLATION);
      expect(
        await failureCode(() =>
          db.insertInto('invitations').values({ game_id: ours.id, role: 'player', player_record_id: theirRecord.id, token_hash: hash(), expires_at: inOneHour() }).execute(),
        ),
      ).toBe(FOREIGN_KEY_VIOLATION);
      expect(await failureCode(() => newCharacter(ours.id, theirRecord.id))).toBe(FOREIGN_KEY_VIOLATION);
    });

    it('refuses experience entries filed under another game', async () => {
      const ours = await newGame('Ours');
      const theirs = await newGame('Theirs');
      const theirCharacter = await newCharacter(theirs.id);

      expect(
        await failureCode(() =>
          db.insertInto('experience_entries').values({ game_id: ours.id, character_id: theirCharacter.id, position: 0, change_type: 'earned' }).execute(),
        ),
      ).toBe(FOREIGN_KEY_VIOLATION);
    });

    it('refuses game records that point at another game’s import', async () => {
      const ours = await newGame('Ours');
      const theirs = await newGame('Theirs');
      const theirImport = await db
        .insertInto('imports')
        .values({ game_id: theirs.id, file_name: 'x.gex', sha256: hash(), byte_size: 1, format: 'xml-exchange', grapevine_version: 3 })
        .returning('id')
        .executeTakeFirstOrThrow();

      expect(
        await failureCode(() =>
          db.insertInto('game_records').values({ game_id: ours.id, kind: 'rote', data: {}, source_import_id: theirImport.id }).execute(),
        ),
      ).toBe(FOREIGN_KEY_VIOLATION);
    });
  });

  describe('deleting', () => {
    it('deletes everything in a game when the game is deleted, and nothing in other games', async () => {
      const user = await newUser();
      const doomed = await newGame('Doomed');
      const kept = await newGame('Kept');
      for (const game of [doomed, kept]) {
        const imported = await db
          .insertInto('imports')
          .values({ game_id: game.id, file_name: 'g.gv3', sha256: hash(), byte_size: 1, format: 'binary-game', grapevine_version: 3, created_by: user.id })
          .returning('id')
          .executeTakeFirstOrThrow();
        const record = await newPlayerRecord(game.id);
        await db.insertInto('memberships').values({ game_id: game.id, user_id: user.id, role: 'storyteller', player_record_id: record.id }).execute();
        await db.insertInto('invitations').values({ game_id: game.id, email: 'p@example.test', role: 'player', player_record_id: record.id, token_hash: hash(), expires_at: inOneHour(), created_by: user.id }).execute();
        const character = await db
          .insertInto('characters')
          .values({ game_id: game.id, player_record_id: record.id, race: 'mage', name: 'M', sheet: {}, source_import_id: imported.id })
          .returning('id')
          .executeTakeFirstOrThrow();
        await db.insertInto('experience_entries').values({ game_id: game.id, character_id: character.id, position: 0, change_type: 'earned' }).execute();
        await db.insertInto('game_records').values({ game_id: game.id, kind: 'plot', data: {}, source_import_id: imported.id }).execute();
      }

      await db.deleteFrom('games').where('id', '=', doomed.id).execute();

      const gameTables = ['imports', 'player_records', 'memberships', 'invitations', 'characters', 'experience_entries', 'game_records'] as const;
      for (const table of gameTables) {
        const counts = await db
          .selectFrom(table)
          .select((eb) => [
            eb.fn.countAll<string>().filterWhere('game_id', '=', doomed.id).as('doomed'),
            eb.fn.countAll<string>().filterWhere('game_id', '=', kept.id).as('kept'),
          ])
          .executeTakeFirstOrThrow();
        expect({ table, ...counts }).toEqual({ table, doomed: '0', kept: '1' });
      }
      expect(await db.selectFrom('users').select('id').where('id', '=', user.id).executeTakeFirst()).toBeDefined();
    });

    it('unlinks, but keeps, characters and memberships when their player record is deleted', async () => {
      const game = await newGame();
      const record = await newPlayerRecord(game.id);
      const user = await newUser();
      const membership = await db
        .insertInto('memberships')
        .values({ game_id: game.id, user_id: user.id, role: 'player', player_record_id: record.id })
        .returning('id')
        .executeTakeFirstOrThrow();
      const character = await newCharacter(game.id, record.id);

      await db.deleteFrom('player_records').where('id', '=', record.id).execute();

      const after = await db.selectFrom('characters').select(['game_id', 'player_record_id']).where('id', '=', character.id).executeTakeFirstOrThrow();
      expect(after).toEqual({ game_id: game.id, player_record_id: null });
      const membershipAfter = await db.selectFrom('memberships').select('player_record_id').where('id', '=', membership.id).executeTakeFirstOrThrow();
      expect(membershipAfter.player_record_id).toBeNull();
    });

    it('removes a deleted user’s sessions and memberships but keeps the games they imported', async () => {
      const user = await newUser();
      const game = await newGame();
      await db.insertInto('sessions').values({ user_id: user.id, token_hash: hash(), expires_at: inOneHour() }).execute();
      await db.insertInto('memberships').values({ game_id: game.id, user_id: user.id, role: 'storyteller' }).execute();
      const imported = await db
        .insertInto('imports')
        .values({ game_id: game.id, file_name: 'g.gv3', sha256: hash(), byte_size: 1, format: 'binary-game', grapevine_version: 3, created_by: user.id })
        .returning('id')
        .executeTakeFirstOrThrow();

      await db.deleteFrom('users').where('id', '=', user.id).execute();

      expect(await db.selectFrom('sessions').select('id').where('user_id', '=', user.id).execute()).toEqual([]);
      expect(await db.selectFrom('memberships').select('id').where('user_id', '=', user.id).execute()).toEqual([]);
      const importAfter = await db.selectFrom('imports').select('created_by').where('id', '=', imported.id).executeTakeFirstOrThrow();
      expect(importAfter.created_by).toBeNull();
    });
  });

  describe('checks', () => {
    it.each([
      ['an unknown character type', (gameId: string) => sql`insert into characters (game_id, race, name, sheet) values (${gameId}, 'elf', 'x', '{}')`],
      ['a sheet that is not an object', (gameId: string) => sql`insert into characters (game_id, race, name, sheet) values (${gameId}, 'vampire', 'x', '[]')`],
      ['an unknown game record kind', (gameId: string) => sql`insert into game_records (game_id, kind, data) values (${gameId}, 'spaceship', '{}')`],
      ['an unknown experience change', (gameId: string) => sql`insert into experience_entries (game_id, character_id, position, change_type) select ${gameId}, id, 0, 'stolen' from characters where game_id = ${gameId}`],
      ['an empty game title', () => sql`insert into games (title) values ('')`],
    ])('rejects %s', async (_, statement) => {
      const game = await newGame();
      await newCharacter(game.id);

      expect(await failureCode(() => statement(game.id).execute(db))).toBe(CHECK_VIOLATION);
    });
  });
});
