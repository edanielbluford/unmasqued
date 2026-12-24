# Plan 001: API, games and membership

Status: in progress (steps 1 to 3 of 7 done; step 4's API done, its web flow next) · Depends on: `feature/grapevine-import`

## Goal

Replace the in-browser demo with real, private game data. At the end of this
plan:

- A storyteller can sign in, create a game from a Grapevine `.gv3` file, and
  invite players.
- A player can sign in, join the game from an invitation, and see only their
  own characters' sheets.
- Everything survives a reload, and every read is checked on the server.

This is the foundation for later plans: editing with Grapevine menus (002),
experience spend approvals (003) and downtime actions (004).

## Non-goals

- Editing characters. Sheets stay read-only; the import is the only way data
  gets in.
- Exporting back to Grapevine.
- Offline use, installable apps and email notifications beyond sign-in and
  invitation emails.
- Using imported items, rotes, locations, plots, rumors and actions. They are
  stored so nothing in the file is lost, but have no screens yet.

## Decisions

These are recommended defaults. Each can be changed before work starts, but
changing one later costs more.

| Decision | Default | Why |
| --- | --- | --- |
| Backend | Node 26 + TypeScript, **NestJS** | Same language as the web app and `libs/legacy-import`; its modules, dependency injection and guards will feel familiar from Angular. |
| Database | **PostgreSQL 17** | Relational data with JSON columns for the per-type sheet fields. |
| Query layer | **Kysely** + plain SQL migrations | Typed queries without an ORM model of twelve character types; migrations stay readable in `db/migrations/`. |
| Sign-in | **Email magic links** | No passwords to store or reset. Discord sign-in can be added later as a second method on the same account. |
| Sessions | Server-side sessions in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie | Simple to revoke; no tokens in browser storage. |
| Contact details | Players' email and phone are visible to the storytellers of their game only, never to other players. | Grapevine stored these per game; Unmasqued should not widen who sees them. |
| Monorepo | **npm workspaces** at the repository root | Lets the web app and API depend on `libs/*` packages without path aliases. |
| Local setup | Docker Compose for Postgres and a local mail catcher (Mailpit) in `infra/` | One command to get a working environment. |

## Concepts

- **User**: a person who can sign in. Identified by an email address.
- **Game**: one chronicle. All data belongs to exactly one game, and no query
  may cross games.
- **Membership**: a user's role in a game, `storyteller` or `player`. A user
  can be a player in one game and a storyteller in another. A game always has
  at least one storyteller.
- **Player record**: Grapevine's player entry (name, ID, player points). It
  exists before anyone has an account. A membership is **linked** to a player
  record when that person accepts an invitation, which connects the account
  to the characters Grapevine already assigned to that player.
- **Character**: belongs to a game and optionally to a player record. NPCs
  have no player record.

## Database schema

All tables have `created_at` and `updated_at`. IDs are UUIDs. Every row that
holds game data carries `game_id`, and every query filters on it.

```text
users                (id, email UNIQUE citext, display_name)
login_tokens         (id, email, token_hash, expires_at, used_at)
sessions             (id, user_id, token_hash, expires_at, last_seen_at, user_agent)

games                (id, title, website, usual_time, usual_place, description,
                      settings jsonb)               -- Grapevine chronicle settings
memberships          (id, game_id, user_id, role, player_record_id NULL,
                      UNIQUE (game_id, user_id))
invitations          (id, game_id, email, role, player_record_id NULL,
                      token_hash, expires_at, accepted_at, created_by)

player_records       (id, game_id, name, grapevine_id, email, phone, position,
                      status, player_points jsonb, address, notes)
characters           (id, game_id, player_record_id NULL, race, name, status,
                      is_npc, sheet jsonb, source_import_id)
experience_entries   (id, character_id, position, date, change, change_type,
                      reason, earned_after, unspent_after)

imports              (id, game_id, file_name, sha256, byte_size, format,
                      grapevine_version, summary jsonb, created_by)
game_records         (id, game_id, kind, name, data jsonb, source_import_id)
                      -- items, rotes, locations, actions, plots, rumors,
                      -- queries, calendar, awards, templates
```

Notes:

- `characters.sheet` holds a `Character` from `libs/legacy-import` without
  its experience history, which goes in `experience_entries`. Plan 003 needs
  history rows it can append to and approve one by one.
- The original file is **not** stored. It may contain contact details for
  people who never join, and the parsed data is enough. `sha256` detects a
  repeated import.
- `login_tokens`, `sessions` and `invitations` store only a hash of each
  token, so a database leak doesn't expose working links.

## Permissions

The API enforces this on every request. The web app hides controls to match,
but that hiding is not security.

| Action | Storyteller | Player | Signed-in non-member |
| --- | --- | --- | --- |
| See the game's title and description | ✓ | ✓ | ✗ |
| List all characters, including NPCs | ✓ | ✗ | ✗ |
| List and view own characters | ✓ | ✓ | ✗ |
| View another player's character | ✓ | ✗ | ✗ |
| See player records' contact details | ✓ | own record only | ✗ |
| Import a Grapevine file into a new game | any signed-in user (becomes storyteller) | | |
| Invite people, change roles, remove members | ✓ | ✗ | ✗ |
| Leave a game | ✓ (unless they're the last storyteller) | ✓ | — |

A game the user is not a member of returns **404**, not 403, so its existence
isn't revealed.

## API

All routes are under `/api`, use JSON, and are typed in `libs/api-contracts`
(request and response types plus Zod schemas the API validates against).

```text
POST   /auth/login-link            { email }                  always 204, never reveals if the account exists
POST   /auth/login                 { token }                  sets the session cookie
POST   /auth/logout
GET    /me                                                    user + memberships

POST   /games/imports/preview      multipart file             parses, returns summary; stores nothing
POST   /games                      multipart file + { title } creates game, import and storyteller membership
GET    /games                                                 games the user belongs to
GET    /games/:gameId

GET    /games/:gameId/characters                              filtered by role
GET    /games/:gameId/characters/:characterId                 sheet + experience history

GET    /games/:gameId/players                                 storytellers only
POST   /games/:gameId/invitations  { email, role, playerRecordId? }
GET    /invitations/:token                                    game title + role, for the accept screen
POST   /invitations/:token/accept                             creates membership, links player record

GET    /games/:gameId/members                                 storytellers only
PATCH  /games/:gameId/members/:membershipId  { role }
DELETE /games/:gameId/members/:membershipId
```

The API returns the `Character` model from `libs/legacy-import`, and the
existing `toCharacterSheet` mapper runs in the browser. It moves to a shared
library if the API ever needs to produce sheets itself.

### Import on the server

1. Accept files up to 50 MB, matching the browser import limit.
2. Parse with `readGrapevineFile` in a worker thread, with a time limit, so a
   hostile file can't block the server.
3. Preview: return the chronicle title and the counts of characters, players
   and other records, plus a warning if the same `sha256` has been imported before.
4. Create, in one transaction: game, import, player records, characters with
   their experience entries, and other game records.
5. Match player records to the storyteller's own email, if one matches, and
   offer to invite the rest. Email addresses found in the file are **never**
   contacted automatically.

## Web app changes

- Sign-in page (email field, "check your email" state) and a page that
  completes sign-in from the link.
- A route guard that sends signed-out users to sign-in. The API still checks
  every request.
- `/games`: the user's games, and "Create a game from a Grapevine file" with
  the preview step.
- `/games/:gameId/characters` and `/characters/:characterId`: the existing
  pages, now loaded from the API. Players see "Your characters";
  storytellers get a full list with a player filter and NPCs.
- `/games/:gameId/admin/players`: player records, invitation status and
  invite buttons (storytellers only).
- `/invitations/:token`: accept an invitation.
- The header shows the signed-in user and the current game instead of demo
  values.
- Demo data and the in-browser import stay available behind a `demo` route
  for Storybook and for trying Unmasqued without an account.

## Security and privacy checklist

- [ ] Every game-scoped query takes `gameId` from a membership check, never
      from the request body.
- [ ] Rate limits on `/auth/login-link` (per email and per IP) and on imports.
      Sign-in (step 3) and imports (step 4, per user) are done.
- [ ] Login links expire after 15 minutes and work once; invitations expire after 14 days.
      Login links are done (step 3); invitations remain.
- [x] CSRF: `SameSite=Lax` cookies plus an `Origin` check on mutating requests.
- [ ] No contact details or sheet contents in logs.
- [ ] Deleting a game deletes all of its rows, which the schema enforces
      with `ON DELETE CASCADE` from `games`.

## Testing

- **API integration tests** run against a real Postgres in Docker. At least
  one test per row of the permissions table, including the 404-for-non-members rule.
- **Import tests** run the fixtures in `tests/fixtures/grapevine/`, plus a
  synthetic `.gv3` game file with players and characters, and check row counts
  and the player record links.
- **Web tests** stub the API through `HttpTestingController`.
- **End-to-end tests** with Playwright: a storyteller imports a game and invites
  a player, the player accepts and sees only their characters. Mailpit captures
  the emails.

## Delivery

Each step is one pull request that leaves `main` working.

1. **Workspace and infrastructure:** root npm workspaces, Docker Compose
   (Postgres, Mailpit), the NestJS skeleton with a `/api/health` route, and CI
   running lint, tests and builds for every package.
2. **Schema and migrations:** the tables above, a migration runner, and test
   database helpers.
3. **Sign-in:** magic links, sessions, `/me`, and the web sign-in pages and guard.
4. **Games and server-side import:** preview, create, list, plus the web
   "create a game" flow.
5. **Characters from the API**, with role-based listing; the web pages switch
   from demo data to the API.
6. **Players and invitations:** invite, accept, link player records, manage
   members.
7. **End-to-end tests and documentation:** the full storyteller and player
   flow, and updated READMEs.

## Open questions

- **Players without email.** Some Grapevine player records have no email
  address. Should storytellers be able to share an invitation link directly
  as well as by email? Recommended: yes.
- **Re-importing a newer file.** A storyteller may keep using Grapevine during
  the transition and want to bring in updates. Merging is complex, so this plan
  only supports importing into a new game. Should merging be part of plan 002?
- **Hosting.** Where the first real game runs affects email delivery and
  backups. Defer until step 7, but choose a host with managed Postgres and
  point-in-time recovery.
