import type { NestExpressApplication } from '@nestjs/platform-express';
import type { GameDetail, GameSummary, ImportPreview } from '@unmasqued/api-contracts';
import { MAX_IMPORT_BYTES } from '@unmasqued/api-contracts';
import { readGrapevineFile } from '@unmasqued/legacy-import';
import { sql } from 'kysely';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUTH_LIMITS, DEFAULT_AUTH_LIMITS } from '../src/auth/auth.service.js';
import { DEFAULT_PARSER_SETTINGS, PARSER_SETTINGS } from '../src/games/import/grapevine-parser.js';
import { IMPORTS_PER_USER } from '../src/games/import/import-limit.guard.js';
import { createTestApp, testConfig } from './create-test-app.js';
import { createTestDatabase, type TestDatabase } from './database/test-database.js';
import { signIn } from './sign-in.js';

const FIXTURES = new URL('../../../tests/fixtures/grapevine/', import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));
const SYNTHETIC = 'Synthetic Game.gv3';

let database: TestDatabase;
let app: NestExpressApplication;

const relaxedAuth = (builder: Parameters<NonNullable<Parameters<typeof createTestApp>[1]>>[0]) =>
  builder
    .overrideProvider(AUTH_LIMITS)
    .useValue({ ...DEFAULT_AUTH_LIMITS, linkRequestsPerIp: 1_000, loginAttemptsPerIp: 1_000 });

beforeAll(async () => {
  database = await createTestDatabase();
  app = await createTestApp(testConfig(database.url), (builder) =>
    relaxedAuth(builder).overrideProvider(IMPORTS_PER_USER).useValue(1_000),
  );
});

afterAll(async () => {
  await app?.close();
  await database?.drop();
});

beforeEach(async () => {
  await database.db.deleteFrom('games').execute();
  await database.db.deleteFrom('users').execute();
  await database.db.deleteFrom('login_tokens').execute();
});

const http = () => request(app.getHttpServer());

function preview(cookie: string, bytes: Buffer, fileName = SYNTHETIC) {
  return http().post('/api/games/imports/preview').set('Cookie', cookie).attach('file', bytes, fileName);
}

function createGame(cookie: string, bytes: Buffer, title: string | undefined, fileName = SYNTHETIC) {
  const call = http().post('/api/games').set('Cookie', cookie);
  if (title !== undefined) call.field('title', title);
  return call.attach('file', bytes, fileName);
}

const count = async (table: 'games' | 'imports' | 'player_records' | 'characters' | 'experience_entries' | 'game_records' | 'memberships') =>
  Number((await database.db.selectFrom(table).select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow()).n);

describe('signed-out requests', () => {
  it.each([
    ['GET', '/api/games'],
    ['GET', '/api/games/00000000-0000-4000-8000-000000000000'],
    ['POST', '/api/games/imports/preview'],
    ['POST', '/api/games'],
  ])('%s %s answers 401', async (method, url) => {
    const call = method === 'GET' ? http().get(url) : http().post(url).attach('file', fixture(SYNTHETIC), SYNTHETIC);
    const response = await call.expect(401);
    expect(response.body).toMatchObject({ code: 'unauthenticated' });
  });
});

describe('POST /api/games/imports/preview', () => {
  it('describes the file without storing anything', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');

    const response = await preview(cookie, fixture(SYNTHETIC)).expect(200);

    expect(response.body).toEqual({
      fileName: SYNTHETIC,
      byteSize: fixture(SYNTHETIC).byteLength,
      kind: 'game',
      encoding: 'xml',
      grapevineVersion: 3,
      suggestedTitle: 'Sable Harbor',
      counts: {
        players: 3,
        characters: 4,
        npcs: 1,
        items: 2,
        rotes: 0,
        locations: 0,
        actions: 0,
        plots: 1,
        rumors: 1,
        queries: 0,
        experienceAwards: 1,
        templates: 0,
        calendarEntries: 2,
      },
      alreadyImported: [],
    } satisfies ImportPreview);
    expect(await count('games')).toBe(0);
    expect(await count('imports')).toBe(0);
  });

  it("warns about the user's own earlier imports of the same file, and only theirs", async () => {
    const mara = await signIn(app, 'mara@example.com');
    const rowan = await signIn(app, 'rowan@example.com');
    const created = (await createGame(mara.cookie, fixture(SYNTHETIC), 'Sable Harbor').expect(201)).body as GameDetail;

    const own = (await preview(mara.cookie, fixture(SYNTHETIC)).expect(200)).body as ImportPreview;
    const other = (await preview(rowan.cookie, fixture(SYNTHETIC)).expect(200)).body as ImportPreview;

    expect(own.alreadyImported).toEqual([
      { gameId: created.id, gameTitle: 'Sable Harbor', importedAt: expect.any(String) },
    ]);
    expect(other.alreadyImported).toEqual([]);
  });

  it('reads binary exchange files', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');

    const body = (await preview(cookie, fixture('Luther.gex'), 'Luther.gex').expect(200)).body as ImportPreview;

    expect(body).toMatchObject({ kind: 'exchange', encoding: 'binary', suggestedTitle: '' });
    expect(body.counts.characters).toBeGreaterThan(0);
  });

  it('explains why a file is not a Grapevine file', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');

    const response = await preview(cookie, Buffer.from('just some notes'), 'notes.txt').expect(422);

    expect(response.body).toEqual({
      statusCode: 422,
      code: 'unreadable_file',
      message: 'This is not a Grapevine game or exchange file.',
    });
  });

  it('asks for a file when none is sent', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');

    const response = await http().post('/api/games/imports/preview').set('Cookie', cookie).expect(400);

    expect(response.body).toMatchObject({ code: 'file_required' });
  });

  it('refuses files over the size limit', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');

    const response = await preview(cookie, Buffer.alloc(MAX_IMPORT_BYTES + 1, 0x20)).expect(413);

    expect(response.body).toEqual({ statusCode: 413, code: 'file_too_large', message: 'The file is larger than 50 MB.' });
  });
});

describe('POST /api/games', () => {
  it('creates the game, everything in the file, and a storyteller membership', async () => {
    const { cookie, me } = await signIn(app, 'Mara@Example.com');

    const response = await createGame(cookie, fixture(SYNTHETIC), '  Sable Harbor (2024)  ').expect(201);

    const game = response.body as GameDetail;
    expect(game).toEqual({
      id: expect.any(String),
      title: 'Sable Harbor (2024)',
      role: 'storyteller',
      characterCount: 4,
      playerCount: 3,
      createdAt: expect.any(String),
      website: 'https://sable-harbor.example',
      usualTime: 'Second Saturday, 7 PM',
      usualPlace: 'Harbor Hall',
      description: 'A synthetic chronicle for tests. Every name and address in it is made up.',
      linkedPlayerName: 'Mara Vale',
    } satisfies GameDetail);

    const db = database.db;
    const gameRow = await db.selectFrom('games').selectAll().executeTakeFirstOrThrow();
    expect(gameRow.settings).toMatchObject({ email: 'st@example.com', extendedHealth: true });

    const importRow = await db.selectFrom('imports').selectAll().executeTakeFirstOrThrow();
    expect(importRow).toMatchObject({
      game_id: game.id,
      file_name: SYNTHETIC,
      byte_size: fixture(SYNTHETIC).byteLength,
      format: 'game/xml',
      grapevine_version: 3,
      created_by: me.user.id,
    });
    expect(importRow.sha256.equals(createHash('sha256').update(fixture(SYNTHETIC)).digest())).toBe(true);
    expect(importRow.summary).toMatchObject({ players: 3, characters: 4 });

    const players = await db.selectFrom('player_records').selectAll().orderBy('grapevine_id').execute();
    expect(players.map((p) => [p.name, p.grapevine_id, p.email])).toEqual([
      ['Mara Vale', 'P-1', 'mara@example.com'],
      ['Rowan Pike', 'P-2', 'rowan@example.com'],
      ['Ash Morrow', 'P-3', ''],
    ]);
    expect(players[0]!.player_points).toMatchObject({ earned: 10, unspent: 2 });
    const playerId = (name: string) => players.find((p) => p.name === name)!.id;

    const characters = await db.selectFrom('characters').selectAll().orderBy('name').execute();
    expect(characters.map((c) => [c.name, c.race, c.is_npc, c.player_record_id, c.source_import_id])).toEqual([
      ['Dana Reyes', 'mortal', false, playerId('Rowan Pike'), importRow.id],
      ['Evelyn Thorne', 'vampire', false, playerId('Mara Vale'), importRow.id],
      ['Grey Fang', 'werewolf', false, null, importRow.id],
      ['The Harbormaster', 'vampire', true, null, importRow.id],
    ]);
    const evelyn = characters.find((c) => c.name === 'Evelyn Thorne')!;
    expect(evelyn.sheet).toMatchObject({ clan: 'Greybrook', experience: { earned: 18, unspent: 3 } });
    expect(JSON.stringify(evelyn.sheet)).not.toContain('history');

    const entries = await db.selectFrom('experience_entries').selectAll().orderBy('position').execute();
    expect(entries.map((e) => [e.character_id, e.position, e.change, e.change_type, e.reason, e.unspent_after])).toEqual([
      [evelyn.id, 0, 5, 'earned', 'Story attendance', 5],
      [evelyn.id, 1, 2, 'spent', 'Bought Quick', 3],
    ]);
    expect(entries[0]!.date?.toISOString()).toMatch(/^2023-08-09/);

    const records = await db
      .selectFrom('game_records')
      .select(['kind', 'name'])
      .orderBy('kind')
      .orderBy('name')
      .execute();
    expect(records.map((r) => `${r.kind}:${r.name}`)).toEqual([
      'calendar:',
      'experience_award:Attendance',
      'item:Lantern',
      'item:Silver Knife',
      'plot:The Drowned Bell',
      'rumor:Strange coughs',
    ]);

    const membership = await db.selectFrom('memberships').selectAll().executeTakeFirstOrThrow();
    expect(membership).toMatchObject({ user_id: me.user.id, role: 'storyteller', player_record_id: playerId('Mara Vale') });
  });

  it('leaves the membership unlinked when no player has the storyteller’s email', async () => {
    const { cookie } = await signIn(app, 'storyteller@example.com');

    const game = (await createGame(cookie, fixture(SYNTHETIC), 'Sable Harbor').expect(201)).body as GameDetail;

    expect(game.linkedPlayerName).toBeNull();
  });

  it('requires a title, and stores nothing without one', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');

    for (const title of [undefined, '   ', 'x'.repeat(201)]) {
      const response = await createGame(cookie, fixture(SYNTHETIC), title).expect(400);
      expect(response.body).toMatchObject({ code: 'validation_failed', issues: [{ path: 'title' }] });
    }
    expect(await count('games')).toBe(0);
  });

  it('stores nothing when the file cannot be read', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');

    await createGame(cookie, Buffer.from('<?xml version="1.0"?><grapevine version="3"><vampire name='), 'Broken').expect(422);

    expect(await count('games')).toBe(0);
  });

  it('rolls everything back if any row fails', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');
    await sql`create function fail_import() returns trigger language plpgsql as $$
      begin raise exception 'simulated failure'; end; $$`.execute(database.db);
    await sql`create trigger fail_import before insert on game_records
      for each row execute function fail_import()`.execute(database.db);
    try {
      await createGame(cookie, fixture(SYNTHETIC), 'Sable Harbor').expect(500);
    } finally {
      await sql`drop trigger fail_import on game_records`.execute(database.db);
      await sql`drop function fail_import()`.execute(database.db);
    }

    for (const table of ['games', 'imports', 'player_records', 'characters', 'experience_entries', 'memberships'] as const) {
      expect(await count(table)).toBe(0);
    }
  });

  it.each(readdirSync(FIXTURES).filter((name) => /\.(gv3|gex)$/.test(name)))('imports %s completely', async (name) => {
    const { cookie } = await signIn(app, 'mara@example.com');
    const parsed = readGrapevineFile(fixture(name));

    const game = (await createGame(cookie, fixture(name), name, name).expect(201)).body as GameDetail;

    expect(game.characterCount).toBe(parsed.characters.length);
    expect(game.playerCount).toBe(parsed.players.length);
    expect(await count('experience_entries')).toBe(
      parsed.characters.reduce((sum, character) => sum + character.experience.history.length, 0),
    );
    const otherRecords =
      parsed.items.length + parsed.rotes.length + parsed.locations.length + parsed.actions.length + parsed.plots.length +
      parsed.rumors.length + parsed.queries.length + parsed.experienceAwards.length + parsed.templates.length +
      (parsed.calendar === null ? 0 : 1) + (parsed.aprSettings === null ? 0 : 1);
    expect(await count('game_records')).toBe(otherRecords);
  });
});

describe('GET /api/games', () => {
  it("lists only the user's games, by title, with their role", async () => {
    const mara = await signIn(app, 'mara@example.com');
    const rowan = await signIn(app, 'rowan@example.com');
    await createGame(mara.cookie, fixture(SYNTHETIC), 'Sable Harbor').expect(201);
    await createGame(mara.cookie, fixture('Rotes.gex'), 'Ashen Court', 'Rotes.gex').expect(201);
    await createGame(rowan.cookie, fixture(SYNTHETIC), "Rowan's Game").expect(201);

    const response = await http().get('/api/games').set('Cookie', mara.cookie).expect(200);

    const games = response.body as GameSummary[];
    expect(games.map((g) => [g.title, g.role, g.characterCount])).toEqual([
      ['Ashen Court', 'storyteller', 0],
      ['Sable Harbor', 'storyteller', 4],
    ]);
  });

  it('is empty for a new user', async () => {
    const { cookie } = await signIn(app, 'new@example.com');

    expect((await http().get('/api/games').set('Cookie', cookie).expect(200)).body).toEqual([]);
  });

  it('shows new games in /api/me', async () => {
    const { cookie } = await signIn(app, 'mara@example.com');
    const game = (await createGame(cookie, fixture(SYNTHETIC), 'Sable Harbor').expect(201)).body as GameDetail;

    const me = await http().get('/api/me').set('Cookie', cookie).expect(200);

    expect(me.body.memberships).toEqual([{ gameId: game.id, gameTitle: 'Sable Harbor', role: 'storyteller' }]);
  });
});

describe('GET /api/games/:gameId', () => {
  it('answers 404 alike for games of others, missing games and malformed ids', async () => {
    const mara = await signIn(app, 'mara@example.com');
    const rowan = await signIn(app, 'rowan@example.com');
    const game = (await createGame(mara.cookie, fixture(SYNTHETIC), 'Sable Harbor').expect(201)).body as GameDetail;

    await http().get(`/api/games/${game.id}`).set('Cookie', mara.cookie).expect(200);
    const bodies = [];
    for (const id of [game.id, '00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
      bodies.push((await http().get(`/api/games/${id}`).set('Cookie', rowan.cookie).expect(404)).body);
    }

    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    expect(bodies[0]).toEqual({ statusCode: 404, code: 'not_found', message: 'That game was not found.' });
  });
});

describe('import limits', () => {
  it('limits uploads per user', async () => {
    const limited = await createTestApp(testConfig(database.url), (builder) =>
      relaxedAuth(builder).overrideProvider(IMPORTS_PER_USER).useValue(1),
    );
    try {
      const mara = await signIn(limited, 'mara@example.com');
      const rowan = await signIn(limited, 'rowan@example.com');
      const upload = (cookie: string) =>
        request(limited.getHttpServer())
          .post('/api/games/imports/preview')
          .set('Cookie', cookie)
          .attach('file', fixture(SYNTHETIC), SYNTHETIC);

      await upload(mara.cookie).expect(200);
      const refused = await upload(mara.cookie).expect(429);
      await upload(rowan.cookie).expect(200);

      expect(refused.body).toMatchObject({ code: 'rate_limited' });
      expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      await limited.close();
    }
  });

  it.each([
    [{ ...DEFAULT_PARSER_SETTINGS, timeoutMs: 1 }, 422, 'import_timed_out'],
    [{ ...DEFAULT_PARSER_SETTINGS, maxConcurrent: 0 }, 503, 'import_busy'],
  ])('refuses a file the parser cannot take on (%#)', async (settings, status, code) => {
    const limited = await createTestApp(testConfig(database.url), (builder) =>
      relaxedAuth(builder).overrideProvider(PARSER_SETTINGS).useValue(settings),
    );
    try {
      const { cookie } = await signIn(limited, 'mara@example.com');

      const response = await request(limited.getHttpServer())
        .post('/api/games')
        .set('Cookie', cookie)
        .field('title', 'Sable Harbor')
        .attach('file', fixture(SYNTHETIC), SYNTHETIC)
        .expect(status);

      expect(response.body).toMatchObject({ code });
      expect(await count('games')).toBe(0);
    } finally {
      await limited.close();
    }
  });
});
