import { z } from 'zod';

// Sign-in ---------------------------------------------------------------------

/** Longest address allowed by the users table (RFC 5321 allows 320 characters). */
export const MAX_EMAIL_LENGTH = 320;

/** Sign-in tokens are 32 random bytes, sent as unpadded base64url (43 characters). */
const tokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, { message: 'is not a valid token' });

/** `POST /api/auth/login-link`: email a sign-in link. */
export const loginLinkRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .max(MAX_EMAIL_LENGTH)
    .pipe(z.email({ message: 'is not a valid email address' }))
    .transform((email) => email.toLowerCase()),
});
export type LoginLinkRequest = z.input<typeof loginLinkRequestSchema>;

/** `POST /api/auth/login`: exchange the token from a sign-in link for a session. */
export const loginRequestSchema = z.object({ token: tokenSchema });
export type LoginRequest = z.input<typeof loginRequestSchema>;

// The signed-in user ------------------------------------------------------------

export type Role = 'storyteller' | 'player';

export interface UserSummary {
  readonly id: string;
  readonly email: string;
  /** Null until the user chooses one. */
  readonly displayName: string | null;
}

export interface MembershipSummary {
  readonly gameId: string;
  readonly gameTitle: string;
  readonly role: Role;
}

/** `GET /api/me`, and the body of a successful `POST /api/auth/login`. */
export interface MeResponse {
  readonly user: UserSummary;
  /** Ordered by game title. */
  readonly memberships: readonly MembershipSummary[];
}

// Errors -------------------------------------------------------------------------

/** Machine-readable reasons the web app shows its own message for. */
export type ApiErrorCode =
  | 'validation_failed'
  | 'invalid_login_token'
  | 'rate_limited'
  | 'email_unavailable'
  | 'unauthenticated'
  | 'forbidden_origin';

/** The body of every error response. */
export interface ApiError {
  readonly statusCode: number;
  readonly code?: ApiErrorCode;
  readonly message: string;
  /** For `validation_failed`: one entry per invalid field. */
  readonly issues?: readonly { readonly path: string; readonly message: string }[];
}
