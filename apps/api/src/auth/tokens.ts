import { createHash, randomBytes } from 'node:crypto';

export interface IssuedToken {
  /** Given to the user once: in a sign-in link or the session cookie. */
  readonly token: string;
  /** What the database stores, so a leaked table holds no working tokens. */
  readonly hash: Buffer;
}

/** A new 256-bit token, as 43 characters of unpadded base64url. */
export function issueToken(): IssuedToken {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

/**
 * SHA-256 of a token. A plain hash is enough: the tokens are random, so there
 * is nothing to guess, and lookups need the same hash every time.
 */
export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}
