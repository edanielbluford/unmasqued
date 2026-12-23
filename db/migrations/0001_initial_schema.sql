-- Plan 001: users and sign-in, games and membership, and imported Grapevine data.
--
-- Every table that holds game data carries game_id. References between such
-- tables include game_id in the foreign key, so a row can only ever point at a
-- row in the same game. Deleting a game deletes everything in it.

create extension if not exists citext;

create function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- People and sign-in ---------------------------------------------------------

create table users (
  id           uuid primary key default gen_random_uuid(),
  email        citext not null unique check (length(email) between 3 and 320),
  display_name text check (length(display_name) <= 100),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- One-time sign-in links. Only a SHA-256 hash of each token is stored.
create table login_tokens (
  id         uuid primary key default gen_random_uuid(),
  email      citext not null,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index login_tokens_email_idx on login_tokens (email, created_at);

create table sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users on delete cascade,
  token_hash   bytea not null unique check (octet_length(token_hash) = 32),
  expires_at   timestamptz not null,
  last_seen_at timestamptz not null default now(),
  user_agent   text check (length(user_agent) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index sessions_user_id_idx on sessions (user_id);

-- Games ----------------------------------------------------------------------

create table games (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 1 and 200),
  website     text not null default '',
  usual_time  text not null default '',
  usual_place text not null default '',
  description text not null default '',
  -- Grapevine chronicle settings that have no column of their own.
  settings    jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Who imported what. The original file is not stored: sha256 only detects a
-- repeated import of the same file.
create table imports (
  id                uuid primary key default gen_random_uuid(),
  game_id           uuid not null references games on delete cascade,
  file_name         text not null check (length(file_name) between 1 and 255),
  sha256            bytea not null check (octet_length(sha256) = 32),
  byte_size         integer not null check (byte_size >= 0),
  format            text not null,
  grapevine_version double precision not null,
  summary           jsonb not null default '{}' check (jsonb_typeof(summary) = 'object'),
  created_by        uuid references users on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (game_id, id)
);
create index imports_sha256_idx on imports (sha256);

-- Grapevine's player entries. They exist before anyone has an account; an
-- accepted invitation links one to a membership.
create table player_records (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references games on delete cascade,
  name          text not null,
  grapevine_id  text not null default '',
  email         text not null default '',
  phone         text not null default '',
  position      text not null default '',
  status        text not null default '',
  player_points jsonb not null default '{}' check (jsonb_typeof(player_points) = 'object'),
  address       text not null default '',
  notes         text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (game_id, id)
);

create table memberships (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references games on delete cascade,
  user_id          uuid not null references users on delete cascade,
  role             text not null check (role in ('storyteller', 'player')),
  player_record_id uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (game_id, user_id),
  foreign key (game_id, player_record_id)
    references player_records (game_id, id) on delete set null (player_record_id)
);
create index memberships_user_id_idx on memberships (user_id);
-- A player record belongs to at most one account.
create unique index memberships_player_record_idx
  on memberships (game_id, player_record_id) where player_record_id is not null;

create table invitations (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references games on delete cascade,
  -- Null for an invitation shared as a link rather than sent by email.
  email            citext check (length(email) between 3 and 320),
  role             text not null check (role in ('storyteller', 'player')),
  player_record_id uuid,
  token_hash       bytea not null unique check (octet_length(token_hash) = 32),
  expires_at       timestamptz not null,
  accepted_at      timestamptz,
  accepted_by      uuid references users on delete set null,
  created_by       uuid references users on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (game_id, player_record_id)
    references player_records (game_id, id) on delete set null (player_record_id)
);
create index invitations_game_id_idx on invitations (game_id);

-- Characters -----------------------------------------------------------------

create table characters (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references games on delete cascade,
  player_record_id uuid,
  race             text not null check (race in (
                     'vampire', 'werewolf', 'mortal', 'changeling', 'wraith', 'mage',
                     'fera', 'various', 'mummy', 'kueiJin', 'hunter', 'demon')),
  name             text not null,
  status           text not null default '',
  is_npc           boolean not null default false,
  -- A Character from libs/legacy-import, without its experience history.
  sheet            jsonb not null check (jsonb_typeof(sheet) = 'object'),
  source_import_id uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (game_id, id),
  foreign key (game_id, player_record_id)
    references player_records (game_id, id) on delete set null (player_record_id),
  foreign key (game_id, source_import_id)
    references imports (game_id, id) on delete set null (source_import_id)
);
create index characters_player_record_idx on characters (game_id, player_record_id);

-- One row per line of a character's experience history, in Grapevine's order.
create table experience_entries (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references games on delete cascade,
  character_id  uuid not null,
  position      integer not null check (position >= 0),
  date          timestamptz,
  change        double precision not null default 0,
  change_type   text not null check (change_type in (
                  'earned', 'deducted', 'setEarned', 'spent', 'unspent', 'setUnspent',
                  'comment', 'unknown')),
  reason        text not null default '',
  earned_after  double precision not null default 0,
  unspent_after double precision not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (character_id, position),
  foreign key (game_id, character_id) references characters (game_id, id) on delete cascade
);

-- Other Grapevine records (items, rotes, plots and so on), kept so nothing in
-- an imported file is lost. They have no screens yet.
create table game_records (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references games on delete cascade,
  kind             text not null check (kind in (
                     'item', 'rote', 'location', 'action', 'plot', 'rumor', 'query',
                     'calendar', 'experience_award', 'template', 'apr_settings')),
  name             text not null default '',
  data             jsonb not null,
  source_import_id uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (game_id, source_import_id)
    references imports (game_id, id) on delete set null (source_import_id)
);
create index game_records_kind_idx on game_records (game_id, kind);

-- Keep updated_at current on every table.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'users', 'login_tokens', 'sessions', 'games', 'imports', 'player_records',
    'memberships', 'invitations', 'characters', 'experience_entries', 'game_records'
  ] loop
    execute format(
      'create trigger set_updated_at before update on %I
         for each row execute function set_updated_at()',
      table_name);
  end loop;
end;
$$;
