import type { ColumnType, Generated, Insertable, JSONColumnType, Selectable, Updateable } from 'kysely';

/**
 * TypeScript view of db/migrations, for Kysely. Keep it in step with the SQL:
 * test/database/schema.spec.ts compares these column lists with the database.
 *
 * Column names stay snake_case, as in SQL; callers map rows to API types.
 */
export interface Database {
  users: UsersTable;
  login_tokens: LoginTokensTable;
  sessions: SessionsTable;
  games: GamesTable;
  imports: ImportsTable;
  player_records: PlayerRecordsTable;
  memberships: MembershipsTable;
  invitations: InvitationsTable;
  characters: CharactersTable;
  experience_entries: ExperienceEntriesTable;
  game_records: GameRecordsTable;
}

export type Role = 'storyteller' | 'player';

export type Race =
  | 'vampire'
  | 'werewolf'
  | 'mortal'
  | 'changeling'
  | 'wraith'
  | 'mage'
  | 'fera'
  | 'various'
  | 'mummy'
  | 'kueiJin'
  | 'hunter'
  | 'demon';

export type ExperienceChangeType =
  | 'earned'
  | 'deducted'
  | 'setEarned'
  | 'spent'
  | 'unspent'
  | 'setUnspent'
  | 'comment'
  | 'unknown';

export type GameRecordKind =
  | 'item'
  | 'rote'
  | 'location'
  | 'action'
  | 'plot'
  | 'rumor'
  | 'query'
  | 'calendar'
  | 'experience_award'
  | 'template'
  | 'apr_settings';

export type JsonObject = { [key: string]: unknown };

type Id = Generated<string>;
/** Read as a Date; written as a Date or an ISO string. */
type Timestamp = ColumnType<Date, Date | string, Date | string>;
type CreatedAt = ColumnType<Date, Date | string | undefined, never>;
type UpdatedAt = ColumnType<Date, Date | string | undefined, Date | string>;
type Json<T extends JsonObject = JsonObject> = JSONColumnType<T, T, T>;
type JsonWithDefault<T extends JsonObject = JsonObject> = ColumnType<T, T | undefined, T>;
type WithDefault<T> = ColumnType<T, T | undefined, T>;

interface Timestamps {
  created_at: CreatedAt;
  updated_at: UpdatedAt;
}

export interface UsersTable extends Timestamps {
  id: Id;
  email: string;
  display_name: string | null;
}

export interface LoginTokensTable extends Timestamps {
  id: Id;
  email: string;
  token_hash: Buffer;
  expires_at: Timestamp;
  used_at: Timestamp | null;
}

export interface SessionsTable extends Timestamps {
  id: Id;
  user_id: string;
  token_hash: Buffer;
  expires_at: Timestamp;
  last_seen_at: ColumnType<Date, Date | string | undefined, Date | string>;
  user_agent: string | null;
}

export interface GamesTable extends Timestamps {
  id: Id;
  title: string;
  website: WithDefault<string>;
  usual_time: WithDefault<string>;
  usual_place: WithDefault<string>;
  description: WithDefault<string>;
  settings: JsonWithDefault;
}

export interface ImportsTable extends Timestamps {
  id: Id;
  game_id: string;
  file_name: string;
  sha256: Buffer;
  byte_size: number;
  format: string;
  grapevine_version: number;
  summary: JsonWithDefault;
  created_by: string | null;
}

export interface PlayerRecordsTable extends Timestamps {
  id: Id;
  game_id: string;
  name: string;
  grapevine_id: WithDefault<string>;
  email: WithDefault<string>;
  phone: WithDefault<string>;
  position: WithDefault<string>;
  status: WithDefault<string>;
  player_points: JsonWithDefault;
  address: WithDefault<string>;
  notes: WithDefault<string>;
}

export interface MembershipsTable extends Timestamps {
  id: Id;
  game_id: string;
  user_id: string;
  role: Role;
  player_record_id: string | null;
}

export interface InvitationsTable extends Timestamps {
  id: Id;
  game_id: string;
  email: string | null;
  role: Role;
  player_record_id: string | null;
  token_hash: Buffer;
  expires_at: Timestamp;
  accepted_at: Timestamp | null;
  accepted_by: string | null;
  created_by: string | null;
}

export interface CharactersTable extends Timestamps {
  id: Id;
  game_id: string;
  player_record_id: string | null;
  race: Race;
  name: string;
  status: WithDefault<string>;
  is_npc: WithDefault<boolean>;
  sheet: Json;
  source_import_id: string | null;
}

export interface ExperienceEntriesTable extends Timestamps {
  id: Id;
  game_id: string;
  character_id: string;
  position: number;
  date: Timestamp | null;
  change: WithDefault<number>;
  change_type: ExperienceChangeType;
  reason: WithDefault<string>;
  earned_after: WithDefault<number>;
  unspent_after: WithDefault<number>;
}

export interface GameRecordsTable extends Timestamps {
  id: Id;
  game_id: string;
  kind: GameRecordKind;
  name: WithDefault<string>;
  data: Json;
  source_import_id: string | null;
}

export type User = Selectable<UsersTable>;
export type NewUser = Insertable<UsersTable>;
export type UserUpdate = Updateable<UsersTable>;
export type Game = Selectable<GamesTable>;
export type NewGame = Insertable<GamesTable>;
export type Membership = Selectable<MembershipsTable>;
export type PlayerRecord = Selectable<PlayerRecordsTable>;
export type CharacterRow = Selectable<CharactersTable>;
export type ExperienceEntryRow = Selectable<ExperienceEntriesTable>;
