import type { CookieOptions, Request, Response } from 'express';

export const SESSION_COOKIE = 'unmasqued_session';
export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * HttpOnly keeps the token away from page scripts, Secure keeps it off plain
 * http (browsers treat http://localhost as secure, so development works), and
 * SameSite=Lax stops other sites' forms from sending it. The path limits it to
 * API requests.
 */
const COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/api',
};

export function setSessionCookie(response: Response, token: string): void {
  response.cookie(SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: SESSION_LIFETIME_MS });
}

export function clearSessionCookie(response: Response): void {
  response.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS);
}

/** The session token from the request's Cookie header, if it has one. */
export function readSessionCookie(request: Request): string | undefined {
  const header = request.get('cookie');
  if (header === undefined) return undefined;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator === -1) continue;
    if (pair.slice(0, separator).trim() !== SESSION_COOKIE) continue;
    const value = pair.slice(separator + 1).trim();
    // Tokens are base64url, so a well-formed one never needs decoding.
    return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
  }
  return undefined;
}
