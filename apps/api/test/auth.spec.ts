import type { NestExpressApplication } from '@nestjs/platform-express';
import type { MeResponse } from '@unmasqued/api-contracts';
import { sql } from 'kysely';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUTH_LIMITS, DEFAULT_AUTH_LIMITS } from '../src/auth/auth.service.js';
import { SESSION_COOKIE } from '../src/auth/session-cookie.js';
import { hashToken } from '../src/auth/tokens.js';
import { MAILER } from '../src/mail/mailer.js';
import { CapturingMailer, TEST_WEB_ORIGIN, createTestApp, testConfig } from './create-test-app.js';
import { createTestDatabase, type TestDatabase } from './database/test-database.js';

let database: TestDatabase;
let app: NestExpressApplication;
let mailer: CapturingMailer;

beforeAll(async () => {
  database = await createTestDatabase();
  // Every request comes from 127.0.0.1, so the per-IP limits are raised here
  // and tested with their own app at the end.
  app = await createTestApp(testConfig(database.url), (builder) =>
    builder
      .overrideProvider(AUTH_LIMITS)
      .useValue({ ...DEFAULT_AUTH_LIMITS, linkRequestsPerIp: 1_000, loginAttemptsPerIp: 1_000 }),
  );
  mailer = app.get<CapturingMailer>(MAILER);
});

afterAll(async () => {
  await app?.close();
  await database?.drop();
});

beforeEach(async () => {
  mailer.sent.length = 0;
  mailer.failWith = undefined;
  // Each test starts with no accounts, links or sessions.
  await database.db.deleteFrom('games').execute();
  await database.db.deleteFrom('users').execute();
  await database.db.deleteFrom('login_tokens').execute();
});

const http = () => request(app.getHttpServer());

function requestLink(email: string) {
  return http().post('/api/auth/login-link').send({ email });
}

/** The token from the most recent sign-in email. */
function tokenFromLastEmail(): string {
  const message = mailer.sent.at(-1);
  const token = message?.text.match(/\/sign-in\/complete#token=([A-Za-z0-9_-]{43})$/m)?.[1];
  if (token === undefined) throw new Error('No sign-in link was emailed');
  return token;
}

function sessionCookie(response: Response): string {
  const header = response.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
  if (cookie === undefined) throw new Error('No session cookie was set');
  return cookie;
}

/** Requests a link for the address and signs in with it; returns the Cookie header to send. */
async function signIn(email: string): Promise<{ cookie: string; me: MeResponse }> {
  await requestLink(email).expect(204);
  const response = await http().post('/api/auth/login').send({ token: tokenFromLastEmail() }).expect(200);
  return { cookie: sessionCookie(response).split(';')[0]!, me: response.body as MeResponse };
}

describe('POST /api/auth/login-link', () => {
  it('emails a one-time link to the web app and stores only a hash of its token', async () => {
    const response = await requestLink('  Mara.Vale@Example.com ').expect(204);

    expect(response.text).toBe('');
    expect(mailer.sent).toHaveLength(1);
    const message = mailer.sent[0]!;
    expect(message.to).toBe('mara.vale@example.com');
    expect(message.subject).toBe('Your Unmasqued sign-in link');
    expect(message.text).toContain(`${TEST_WEB_ORIGIN}/sign-in/complete#token=`);
    expect(message.text).toContain('expires in 15 minutes');
    const token = tokenFromLastEmail();
    expect(message.html).toContain(`href="${TEST_WEB_ORIGIN}/sign-in/complete#token=${token}"`);

    const rows = await database.db.selectFrom('login_tokens').selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.email).toBe('mara.vale@example.com');
    expect(rows[0]!.token_hash.equals(hashToken(token))).toBe(true);
    expect(rows[0]!.token_hash.toString('utf8')).not.toContain(token);
    const lifetime = rows[0]!.expires_at.getTime() - rows[0]!.created_at.getTime();
    expect(lifetime).toBeGreaterThan(14 * 60_000);
    expect(lifetime).toBeLessThanOrEqual(15 * 60_000 + 1_000);
  });

  it('answers the same way whether or not the address has an account', async () => {
    await signIn('existing@example.com');
    mailer.sent.length = 0;

    const existing = await requestLink('existing@example.com').expect(204);
    const unknown = await requestLink('nobody@example.com').expect(204);

    expect(existing.text).toBe(unknown.text);
    expect(mailer.sent.map((message) => message.to)).toEqual(['existing@example.com', 'nobody@example.com']);
    // No account is created until someone uses the link.
    const users = await database.db.selectFrom('users').select('email').execute();
    expect(users.map((user) => user.email)).toEqual(['existing@example.com']);
  });

  it('rejects an invalid address without repeating it', async () => {
    const response = await requestLink('not-an-email-address').expect(400);

    expect(response.body).toMatchObject({
      statusCode: 400,
      code: 'validation_failed',
      issues: [{ path: 'email', message: 'is not a valid email address' }],
    });
    expect(JSON.stringify(response.body)).not.toContain('not-an-email-address');
    expect(mailer.sent).toHaveLength(0);
  });

  it('rejects a missing body', async () => {
    const response = await http().post('/api/auth/login-link').expect(400);

    expect(response.body).toMatchObject({ code: 'validation_failed', issues: [{ path: 'email' }] });
  });

  it('limits how many links one address is sent', async () => {
    for (let i = 0; i < DEFAULT_AUTH_LIMITS.linksPerAddress; i++) {
      await requestLink('mara@example.com').expect(204);
    }

    const response = await requestLink('MARA@example.com').expect(429);

    expect(response.body).toMatchObject({ statusCode: 429, code: 'rate_limited' });
    const retryAfter = Number(response.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(14 * 60);
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);
    expect(mailer.sent).toHaveLength(DEFAULT_AUTH_LIMITS.linksPerAddress);
    // Other addresses are unaffected.
    await requestLink('rowan@example.com').expect(204);
  });

  it('answers 503 when the mail server refuses, without using up the limit', async () => {
    mailer.failWith = Object.assign(new Error('550 mara@example.com: mailbox unavailable'), {
      code: 'EENVELOPE',
    });

    const response = await requestLink('mara@example.com').expect(503);

    expect(response.body).toMatchObject({ code: 'email_unavailable' });
    expect(JSON.stringify(response.body)).not.toContain('mara@example.com');
    expect(await database.db.selectFrom('login_tokens').selectAll().execute()).toHaveLength(0);
  });
});

describe('POST /api/auth/login', () => {
  it('creates the account and a session, and returns the user', async () => {
    await requestLink('mara@example.com').expect(204);
    const token = tokenFromLastEmail();

    const response = await http().post('/api/auth/login').send({ token }).expect(200);

    const me = response.body as MeResponse;
    expect(me).toEqual({
      user: { id: expect.any(String), email: 'mara@example.com', displayName: null },
      memberships: [],
    });
    expect(response.headers['cache-control']).toBe('no-store');

    const cookie = sessionCookie(response);
    const attributes = cookie.split(';').map((part) => part.trim());
    expect(attributes).toEqual(
      expect.arrayContaining(['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api', `Max-Age=${30 * 24 * 60 * 60}`]),
    );
    const sessionToken = attributes[0]!.slice(SESSION_COOKIE.length + 1);
    expect(sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessionToken).not.toBe(token);

    const sessions = await database.db.selectFrom('sessions').selectAll().execute();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.user_id).toBe(me.user.id);
    expect(sessions[0]!.token_hash.equals(hashToken(sessionToken))).toBe(true);
  });

  it('accepts each link only once', async () => {
    await requestLink('mara@example.com').expect(204);
    const token = tokenFromLastEmail();
    await http().post('/api/auth/login').send({ token }).expect(200);

    const response = await http().post('/api/auth/login').send({ token }).expect(400);

    expect(response.body).toMatchObject({ code: 'invalid_login_token' });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('rejects an expired link', async () => {
    await requestLink('mara@example.com').expect(204);
    await database.db
      .updateTable('login_tokens')
      .set({ expires_at: sql<Date>`now() - interval '1 second'` })
      .execute();

    const response = await http().post('/api/auth/login').send({ token: tokenFromLastEmail() }).expect(400);

    expect(response.body).toMatchObject({ code: 'invalid_login_token' });
    expect(await database.db.selectFrom('users').selectAll().execute()).toHaveLength(0);
  });

  it('rejects a well-formed token nobody was sent', async () => {
    const response = await http()
      .post('/api/auth/login')
      .send({ token: 'A'.repeat(43) })
      .expect(400);

    expect(response.body).toMatchObject({ code: 'invalid_login_token' });
  });

  it('rejects a malformed token before looking it up', async () => {
    const response = await http().post('/api/auth/login').send({ token: 'abc' }).expect(400);

    expect(response.body).toMatchObject({ code: 'validation_failed', issues: [{ path: 'token' }] });
  });

  it("cancels the address's other links once one is used", async () => {
    await requestLink('mara@example.com').expect(204);
    const older = tokenFromLastEmail();
    await requestLink('mara@example.com').expect(204);
    const newer = tokenFromLastEmail();

    await http().post('/api/auth/login').send({ token: newer }).expect(200);

    await http().post('/api/auth/login').send({ token: older }).expect(400);
  });

  it('signs an existing user in to the same account, whatever the case of the address', async () => {
    const first = await signIn('mara@example.com');
    const second = await signIn('Mara@EXAMPLE.com');

    expect(second.me.user.id).toBe(first.me.user.id);
    expect(second.cookie).not.toBe(first.cookie);
    expect(await database.db.selectFrom('users').selectAll().execute()).toHaveLength(1);
    expect(await database.db.selectFrom('sessions').selectAll().execute()).toHaveLength(2);
  });
});

describe('GET /api/me', () => {
  it('answers 401 without a valid session', async () => {
    const unknownToken = `${SESSION_COOKIE}=${'B'.repeat(43)}`;
    for (const cookie of [undefined, `${SESSION_COOKIE}=garbage`, unknownToken, `other=${'B'.repeat(43)}`]) {
      const call = http().get('/api/me');
      const response = await (cookie === undefined ? call : call.set('Cookie', cookie)).expect(401);
      expect(response.body).toMatchObject({ statusCode: 401, code: 'unauthenticated' });
    }
  });

  it("returns the user's games, by title, with their role in each", async () => {
    const { cookie, me } = await signIn('mara@example.com');
    const games = await database.db
      .insertInto('games')
      .values([{ title: 'Sable Harbor' }, { title: 'Ashen Court' }, { title: 'Not Mine' }])
      .returning(['id', 'title'])
      .execute();
    const id = (title: string) => games.find((game) => game.title === title)!.id;
    await database.db
      .insertInto('memberships')
      .values([
        { game_id: id('Sable Harbor'), user_id: me.user.id, role: 'player' },
        { game_id: id('Ashen Court'), user_id: me.user.id, role: 'storyteller' },
      ])
      .execute();

    const response = await http().get('/api/me').set('Cookie', cookie).expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      user: { id: me.user.id, email: 'mara@example.com', displayName: null },
      memberships: [
        { gameId: id('Ashen Court'), gameTitle: 'Ashen Court', role: 'storyteller' },
        { gameId: id('Sable Harbor'), gameTitle: 'Sable Harbor', role: 'player' },
      ],
    });
  });

  it('answers 401 once the session has expired', async () => {
    const { cookie } = await signIn('mara@example.com');
    await database.db.updateTable('sessions').set({ expires_at: sql<Date>`now() - interval '1 second'` }).execute();

    await http().get('/api/me').set('Cookie', cookie).expect(401);
  });

  it('extends a session that is in use', async () => {
    const { cookie } = await signIn('mara@example.com');
    await database.db
      .updateTable('sessions')
      .set({ last_seen_at: sql<Date>`now() - interval '2 hours'`, expires_at: sql<Date>`now() + interval '1 day'` })
      .execute();

    await http().get('/api/me').set('Cookie', cookie).expect(200);

    const session = await database.db.selectFrom('sessions').selectAll().executeTakeFirstOrThrow();
    expect(session.expires_at.getTime() - Date.now()).toBeGreaterThan(29 * 24 * 60 * 60 * 1000);
    expect(Date.now() - session.last_seen_at.getTime()).toBeLessThan(60_000);
  });
});

describe('POST /api/auth/logout', () => {
  it('ends the session and clears the cookie', async () => {
    const { cookie } = await signIn('mara@example.com');

    const response = await http().post('/api/auth/logout').set('Cookie', cookie).expect(204);

    expect(sessionCookie(response)).toMatch(/^unmasqued_session=;.*Expires=Thu, 01 Jan 1970/);
    expect(await database.db.selectFrom('sessions').selectAll().execute()).toHaveLength(0);
    await http().get('/api/me').set('Cookie', cookie).expect(401);
  });

  it('succeeds without a session', async () => {
    await http().post('/api/auth/logout').expect(204);
  });

  it('ends only its own session', async () => {
    const phone = await signIn('mara@example.com');
    const laptop = await signIn('mara@example.com');

    await http().post('/api/auth/logout').set('Cookie', phone.cookie).expect(204);

    await http().get('/api/me').set('Cookie', laptop.cookie).expect(200);
  });
});

describe('requests from other sites', () => {
  it('refuses changes from another origin', async () => {
    const response = await http()
      .post('/api/auth/login-link')
      .set('Origin', 'https://evil.example')
      .send({ email: 'mara@example.com' })
      .expect(403);

    expect(response.body).toMatchObject({ statusCode: 403, code: 'forbidden_origin' });
    expect(mailer.sent).toHaveLength(0);
  });

  it('refuses a cross-site request that omits Origin', async () => {
    const { cookie } = await signIn('mara@example.com');

    await http().post('/api/auth/logout').set('Cookie', cookie).set('Sec-Fetch-Site', 'cross-site').expect(403);

    await http().get('/api/me').set('Cookie', cookie).expect(200);
  });

  it('accepts changes from the web app', async () => {
    await http()
      .post('/api/auth/login-link')
      .set('Origin', TEST_WEB_ORIGIN)
      .set('Sec-Fetch-Site', 'same-origin')
      .send({ email: 'mara@example.com' })
      .expect(204);
  });

  it('allows reads from anywhere, which cookies protect', async () => {
    await http().get('/api/health').set('Origin', 'https://evil.example').expect(200);
  });
});

describe('limits per IP address', () => {
  let limitedApp: NestExpressApplication;

  beforeAll(async () => {
    limitedApp = await createTestApp(testConfig(database.url), (builder) =>
      builder
        .overrideProvider(AUTH_LIMITS)
        .useValue({ linksPerAddress: 100, linkRequestsPerIp: 2, loginAttemptsPerIp: 2 }),
    );
  });

  afterAll(async () => {
    await limitedApp?.close();
  });

  it('limits link requests from one address, whichever emails they name', async () => {
    const send = (email: string) => request(limitedApp.getHttpServer()).post('/api/auth/login-link').send({ email });
    await send('a@example.com').expect(204);
    await send('b@example.com').expect(204);

    const response = await send('c@example.com').expect(429);

    expect(response.body).toMatchObject({ code: 'rate_limited' });
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('limits sign-in attempts from one address', async () => {
    const attempt = () =>
      request(limitedApp.getHttpServer()).post('/api/auth/login').send({ token: 'C'.repeat(43) });
    await attempt().expect(400);
    await attempt().expect(400);

    await attempt().expect(429);
  });
});
