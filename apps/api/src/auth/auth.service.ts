import { Inject, Injectable, Logger } from '@nestjs/common';
import type { MeResponse } from '@unmasqued/api-contracts';
import { sql } from 'kysely';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { DATABASE, type Db } from '../database/database.js';
import { RateLimiter } from '../http/rate-limiter.js';
import { MAILER, type Mailer } from '../mail/mailer.js';
import { SESSION_LIFETIME_MS } from './session-cookie.js';
import { hashToken, issueToken } from './tokens.js';

export const LOGIN_LINK_LIFETIME_MINUTES = 15;

/** Injection token for {@link AuthLimits}; tests replace it. */
export const AUTH_LIMITS = Symbol('AUTH_LIMITS');

export interface AuthLimits {
  /** Sign-in links one address can be sent in {@link LOGIN_LINK_LIFETIME_MINUTES}. */
  readonly linksPerAddress: number;
  /** Sign-in link requests from one IP address in 15 minutes. */
  readonly linkRequestsPerIp: number;
  /** Sign-in attempts from one IP address in 15 minutes. */
  readonly loginAttemptsPerIp: number;
}

export const DEFAULT_AUTH_LIMITS: AuthLimits = {
  linksPerAddress: 5,
  linkRequestsPerIp: 20,
  loginAttemptsPerIp: 30,
};

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
/** Sessions record activity at most this often, which also extends them. */
const SESSION_TOUCH_INTERVAL = '1 hour';

export type RateLimited = { readonly retryAfterSeconds: number };

export interface SessionIdentity {
  readonly sessionId: string;
  readonly userId: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly linkRequestsByIp: RateLimiter;
  private readonly loginAttemptsByIp: RateLimiter;

  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AUTH_LIMITS) private readonly limits: AuthLimits,
  ) {
    this.linkRequestsByIp = new RateLimiter(limits.linkRequestsPerIp, FIFTEEN_MINUTES_MS);
    this.loginAttemptsByIp = new RateLimiter(limits.loginAttemptsPerIp, FIFTEEN_MINUTES_MS);
  }

  /**
   * Emails a one-time sign-in link to any address, whether or not it has an
   * account yet (the account is created on first sign-in), so the response
   * never reveals who has signed up.
   *
   * Returns `'sent'`, a rate limit, or `'unavailable'` when the mail server
   * refused the message.
   */
  async sendLoginLink(email: string, ip: string): Promise<'sent' | 'unavailable' | RateLimited> {
    const ipWait = this.linkRequestsByIp.hit(ip);
    if (ipWait > 0) return { retryAfterSeconds: ipWait };

    const addressWait = await this.addressWaitSeconds(email);
    if (addressWait > 0) return { retryAfterSeconds: addressWait };

    await this.deleteExpired();
    const { token, hash } = issueToken();
    const row = await this.db
      .insertInto('login_tokens')
      .values({
        email,
        token_hash: hash,
        expires_at: sql<Date>`now() + make_interval(mins => ${LOGIN_LINK_LIFETIME_MINUTES})`,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    try {
      await this.mailer.send(this.loginLinkEmail(email, token));
      return 'sent';
    } catch (error) {
      // The mail server's message can include the address, so log only its kind.
      const reason = (error as { code?: unknown }).code ?? (error as Error).name;
      this.logger.error(`Sign-in email could not be sent (${String(reason)})`);
      // A link nobody received shouldn't count towards the address's limit.
      await this.db.deleteFrom('login_tokens').where('id', '=', row.id).execute();
      return 'unavailable';
    }
  }

  /**
   * Exchanges the token from a sign-in link for a new session. Each link works
   * once; using one also cancels the address's other unused links. Returns null
   * for an unknown, used or expired token.
   */
  async login(
    token: string,
    ip: string,
    userAgent: string | undefined,
  ): Promise<{ sessionToken: string; me: MeResponse } | null | RateLimited> {
    const wait = this.loginAttemptsByIp.hit(ip);
    if (wait > 0) return { retryAfterSeconds: wait };

    const session = issueToken();
    const userId = await this.db.transaction().execute(async (trx) => {
      const used = await trx
        .updateTable('login_tokens')
        .set({ used_at: sql<Date>`now()` })
        .where('token_hash', '=', hashToken(token))
        .where('used_at', 'is', null)
        .where('expires_at', '>', sql<Date>`now()`)
        .returning('email')
        .executeTakeFirst();
      if (used === undefined) return null;

      await trx
        .updateTable('login_tokens')
        .set({ used_at: sql<Date>`now()` })
        .where('email', '=', used.email)
        .where('used_at', 'is', null)
        .execute();

      const user = await trx
        .insertInto('users')
        .values({ email: used.email })
        // A no-op update, so `returning` also gives the id of an existing user.
        .onConflict((conflict) => conflict.column('email').doUpdateSet({ email: (eb) => eb.ref('users.email') }))
        .returning('id')
        .executeTakeFirstOrThrow();

      await trx
        .insertInto('sessions')
        .values({
          user_id: user.id,
          token_hash: session.hash,
          expires_at: new Date(Date.now() + SESSION_LIFETIME_MS),
          user_agent: userAgent?.slice(0, 500) || null,
        })
        .execute();
      return user.id;
    });

    if (userId === null) return null;
    return { sessionToken: session.token, me: await this.me(userId) };
  }

  /**
   * The session for a cookie's token, or null if it is unknown or expired.
   * Active sessions are extended, so people who keep using Unmasqued stay
   * signed in.
   */
  async authenticate(sessionToken: string): Promise<SessionIdentity | null> {
    const session = await this.db
      .selectFrom('sessions')
      .select(['id', 'user_id', 'last_seen_at'])
      .where('token_hash', '=', hashToken(sessionToken))
      .where('expires_at', '>', sql<Date>`now()`)
      .executeTakeFirst();
    if (session === undefined) return null;

    await this.db
      .updateTable('sessions')
      .set({
        last_seen_at: sql<Date>`now()`,
        expires_at: new Date(Date.now() + SESSION_LIFETIME_MS),
      })
      .where('id', '=', session.id)
      .where('last_seen_at', '<', sql<Date>`now() - ${SESSION_TOUCH_INTERVAL}::interval`)
      .execute();
    return { sessionId: session.id, userId: session.user_id };
  }

  /** Ends the session for a cookie's token. Unknown tokens are ignored. */
  async logout(sessionToken: string): Promise<void> {
    await this.db.deleteFrom('sessions').where('token_hash', '=', hashToken(sessionToken)).execute();
  }

  /** The user and the games they belong to. */
  async me(userId: string): Promise<MeResponse> {
    const user = await this.db
      .selectFrom('users')
      .select(['id', 'email', 'display_name'])
      .where('id', '=', userId)
      .executeTakeFirstOrThrow();
    const memberships = await this.db
      .selectFrom('memberships')
      .innerJoin('games', 'games.id', 'memberships.game_id')
      .select(['games.id as gameId', 'games.title as gameTitle', 'memberships.role'])
      .where('memberships.user_id', '=', userId)
      .orderBy('games.title')
      .orderBy('games.id')
      .execute();
    return {
      user: { id: user.id, email: user.email, displayName: user.display_name },
      memberships,
    };
  }

  private async addressWaitSeconds(email: string): Promise<number> {
    const recent = await this.db
      .selectFrom('login_tokens')
      .select((eb) => [
        eb.fn.countAll<string>().as('count'),
        sql<number>`ceil(extract(epoch from min(created_at) + make_interval(mins => ${LOGIN_LINK_LIFETIME_MINUTES}) - now()))`.as(
          'wait',
        ),
      ])
      .where('email', '=', email)
      .where('created_at', '>', sql<Date>`now() - make_interval(mins => ${LOGIN_LINK_LIFETIME_MINUTES})`)
      .executeTakeFirstOrThrow();
    return Number(recent.count) >= this.limits.linksPerAddress ? Math.max(1, Number(recent.wait)) : 0;
  }

  private async deleteExpired(): Promise<void> {
    await this.db
      .deleteFrom('login_tokens')
      .where('expires_at', '<', sql<Date>`now() - interval '1 day'`)
      .execute();
    await this.db.deleteFrom('sessions').where('expires_at', '<', sql<Date>`now()`).execute();
  }

  private loginLinkEmail(email: string, token: string) {
    // The token goes in the fragment, which browsers never send to a server,
    // so it stays out of access logs and Referer headers.
    const link = `${this.config.webOrigin}/sign-in/complete#token=${token}`;
    return {
      to: email,
      subject: 'Your Unmasqued sign-in link',
      text: [
        'Use this link to sign in to Unmasqued:',
        '',
        link,
        '',
        `It works once and expires in ${LOGIN_LINK_LIFETIME_MINUTES} minutes.`,
        "If you didn't ask to sign in, you can ignore this email. Nobody can sign in without the link.",
      ].join('\n'),
      html: `<p>Use this link to sign in to Unmasqued:</p>
<p><a href="${escapeHtml(link)}">Sign in to Unmasqued</a></p>
<p>It works once and expires in ${LOGIN_LINK_LIFETIME_MINUTES} minutes.</p>
<p>If you didn't ask to sign in, you can ignore this email. Nobody can sign in without the link.</p>`,
    };
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}
