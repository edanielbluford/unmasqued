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

// Games ---------------------------------------------------------------------------

/** Largest Grapevine file the API accepts, matching the browser import. */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
export const MAX_GAME_TITLE_LENGTH = 200;

/**
 * The text fields sent with the file to `POST /api/games` (multipart form
 * data, file field `file`).
 */
export const createGameFieldsSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, { message: 'is required' })
    .max(MAX_GAME_TITLE_LENGTH, { message: `must be at most ${MAX_GAME_TITLE_LENGTH} characters` }),
});
export type CreateGameFields = z.input<typeof createGameFieldsSchema>;

export interface ImportCounts {
  readonly players: number;
  readonly characters: number;
  /** Of `characters`, how many are NPCs. */
  readonly npcs: number;
  readonly items: number;
  readonly rotes: number;
  readonly locations: number;
  readonly actions: number;
  readonly plots: number;
  readonly rumors: number;
  readonly queries: number;
  readonly experienceAwards: number;
  readonly templates: number;
  readonly calendarEntries: number;
}

/** `POST /api/games/imports/preview` (multipart, file field `file`). Nothing is stored. */
export interface ImportPreview {
  readonly fileName: string;
  readonly byteSize: number;
  /** `game` for a .gv3 file, `exchange` for a .gex file. */
  readonly kind: 'game' | 'exchange';
  readonly encoding: 'binary' | 'xml';
  readonly grapevineVersion: number;
  /** The chronicle's title from a game file; empty for exchange files. */
  readonly suggestedTitle: string;
  readonly counts: ImportCounts;
  /** Games of yours that were created from this same file. */
  readonly alreadyImported: readonly { readonly gameId: string; readonly gameTitle: string; readonly importedAt: string }[];
}

export interface GameSummary {
  readonly id: string;
  readonly title: string;
  /** Your role in this game. */
  readonly role: Role;
  readonly characterCount: number;
  readonly createdAt: string;
}

/** `GET /api/games/:gameId`, and the body of a successful `POST /api/games`. */
export interface GameDetail extends GameSummary {
  readonly website: string;
  readonly usualTime: string;
  readonly usualPlace: string;
  readonly description: string;
  readonly playerCount: number;
  /**
   * The Grapevine player record linked to your membership: on import, the one
   * whose email matches yours. Null if none matched.
   */
  readonly linkedPlayerName: string | null;
}

// Errors -------------------------------------------------------------------------

/** Machine-readable reasons the web app shows its own message for. */
export type ApiErrorCode =
  | 'validation_failed'
  | 'invalid_login_token'
  | 'rate_limited'
  | 'email_unavailable'
  | 'unauthenticated'
  | 'forbidden_origin'
  | 'not_found'
  | 'file_required'
  | 'file_too_large'
  | 'unreadable_file'
  | 'import_timed_out'
  | 'import_busy';

/** The body of every error response. */
export interface ApiError {
  readonly statusCode: number;
  readonly code?: ApiErrorCode;
  readonly message: string;
  /** For `validation_failed`: one entry per invalid field. */
  readonly issues?: readonly { readonly path: string; readonly message: string }[];
}
