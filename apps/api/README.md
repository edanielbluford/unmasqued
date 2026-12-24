# Unmasqued API

The HTTP API for Unmasqued, built with NestJS. It will be the authoritative
source of game data and permissions; the web app only displays what it is
allowed to see. The plan for what it will do is in
[plan 001](../../docs/plans/001-api-games-and-membership.md).

So far it serves these routes. Request and response types are in
[`@unmasqued/api-contracts`](../../libs/api-contracts/README.md).

| Route | Response |
| --- | --- |
| `GET /api/health` | `200 {"status":"ok","database":"ok"}`, or `503 {"status":"error","database":"unavailable"}` when Postgres can't be reached; the reason is logged, not returned |
| `POST /api/auth/login-link` `{ email }` | `204`, and emails a sign-in link to `WEB_ORIGIN/sign-in/complete#token=…`. The same for every address, with or without an account. `429` when rate limited, `503` if the mail server refuses |
| `POST /api/auth/login` `{ token }` | `200` with the user and their games, and sets the session cookie; creates the account on first sign-in. `400 invalid_login_token` for a used, expired or unknown link |
| `POST /api/auth/logout` | `204`; ends the session and clears the cookie |
| `GET /api/me` | `200` with the user and their games, or `401` without a valid session |
| `POST /api/games/imports/preview` (multipart, field `file`) | `200` with the file's kind, suggested title, counts, and any games of yours made from the same file. Stores nothing |
| `POST /api/games` (multipart, fields `file` and `title`) | `201` with the new game. Creates the game with everything in the file, and makes you its storyteller |
| `GET /api/games` | `200` with the games you belong to and your role in each |
| `GET /api/games/:gameId` | `200` with the game, or `404` if it doesn't exist **or you aren't a member**, so its existence isn't revealed |

Every route except health and sign-in needs a session, and answers `401`
without one.

Errors have the body `{ statusCode, code?, message, issues? }`.

### Sign-in and sessions

- **Links:** a sign-in link carries a 256-bit random token. It works once and
  expires after 15 minutes, and using it cancels the address's other unused
  links. The database stores only a SHA-256 hash of each token.
- **Sessions:** the session cookie `unmasqued_session` is `HttpOnly`,
  `Secure`, `SameSite=Lax` and limited to `/api`. Sessions last 30 days from
  the last use, and are also stored only as hashes.
- **Rate limits:** each address can be sent 5 links per 15 minutes, counted
  in the database. Each IP address can make 20 link requests and 30 sign-in
  attempts per 15 minutes. The per-IP counts are kept in memory, so they are
  per process. Behind a proxy, Express's `trust proxy` setting will need
  configuring so the real client address is used.
- **CSRF:** besides `SameSite=Lax`, every `POST`, `PUT`, `PATCH` and `DELETE`
  must come from `WEB_ORIGIN`. A request whose `Origin` names another site gets
  `403 forbidden_origin`.
- **Logs:** sign-in failures are logged without email addresses or tokens.

### Importing Grapevine files

- **Limits:** files up to 50 MB (`413 file_too_large` above that), and 20
  previews or imports per user per 15 minutes, checked before the upload is
  read.
- **Parsing** runs `@unmasqued/legacy-import` in a worker thread with a
  20-second limit and a 1 GB heap. At most 2 files are parsed at once; more
  get `503 import_busy` rather than waiting. A file that isn't Grapevine, is
  damaged or is too slow gets `422 unreadable_file` or `422 import_timed_out`
  with an explanation.
- **Creating** a game writes everything in one transaction, so a failure
  leaves nothing behind: the game, an `imports` row (file name, SHA-256, size
  and format, but not the file itself), player records, characters linked to
  their player records by name, experience history, and every other record in
  `game_records`.
- **Your own player record:** if a player record has your email address, your
  storyteller membership is linked to it. Email addresses in the file are
  never contacted.

## Run

Install dependencies from the repository root (`npm ci`), then, from the root:

```powershell
npm run infra:up     # local Postgres and Mailpit, in Docker
npm run db:migrate   # create or update the tables
npm run dev:api
```

`dev:api` builds and restarts the API on every change, and serves it at
`http://127.0.0.1:3000/api`. To run a production build:

```powershell
npm run build --workspace @unmasqued/api
npm start --workspace @unmasqued/api
```

## Configuration

Settings come from environment variables, validated at startup. In
development, `npm run dev:api` and `npm run db:migrate` also read `.env` at
the repository root if it exists; copy [`.env.example`](../../.env.example) to
start one.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test` or `production` |
| `API_HOST` | `127.0.0.1` | Address to listen on; use `0.0.0.0` in a container |
| `API_PORT` | `3000` | Port to listen on |
| `DATABASE_URL` | the Docker Compose database; **required** in production | `postgres://user:password@host:port/database` |
| `WEB_ORIGIN` | `http://localhost:4200`; **required** in production, where it must be `https` | Where the web app is served. Sign-in links point here, and changes from other origins are refused |
| `SMTP_URL` | Mailpit, `smtp://127.0.0.1:1025`; **required** in production | Mail server for sign-in emails, such as `smtps://user:password@smtp.example:465` |
| `MAIL_FROM` | `Unmasqued <no-reply@unmasqued.localhost>` | The From header of emails |

An invalid value stops the API with a message naming the variable. Values are
never printed, because `DATABASE_URL` and `SMTP_URL` hold passwords.

## Database

The schema is plain SQL in [`db/migrations`](../../db/migrations/README.md),
which also explains the rules for adding a migration. Queries use
[Kysely](https://kysely.dev): `src/database/schema.ts` describes every table
for TypeScript, and the `DATABASE` injection token provides a shared
connection pool.

## Code layout

```text
src/
  main.ts            starts the server
  configure-app.ts   /api prefix and headers, shared with the tests
  app.module.ts      the root module; receives the validated settings
  auth/              sign-in links, sessions, the session guard and GET /api/me
  config/            environment variable validation
  database/          connection pool, table types, migration runner and its CLI
  games/             game routes; import/ holds the parser worker and the file-to-rows mapping
  health/            GET /api/health
  http/              the Origin check, request validation, error bodies, rate limiter
  mail/              the Mailer interface and its SMTP implementation
test/
  create-test-app.ts boots the whole app in memory for tests, capturing email
  auth.spec.ts       sign-in, sessions, rate limits and the Origin check
  games.spec.ts      previews, imports of every fixture, listing and the 404 rule
  sign-in.ts         signs a test user in through the real email-link flow
  database/          test database setup, and schema and migration tests
```

## Tests

The tests need Postgres: run `npm run infra:up` first. To use another server,
set `TEST_DATABASE_URL` to a connection URL for a user that can create
databases (the default is the Docker Compose server's `postgres` database).

```powershell
npm test --workspace @unmasqued/api
npm run typecheck --workspace @unmasqued/api
```

Before the tests run, a setup step builds a template database with every
migration applied. Each test file then works in its own copy, which is dropped
afterwards, so tests never share data and never touch the development
database. Databases left behind by an interrupted run all start with
`unmasqued_test_` and are removed at the start of the next run.

Tests use Vitest and Supertest against the full application, configured the
same way as `main.ts`. Email goes to an in-memory `CapturingMailer` instead
of SMTP, so the tests don't need Mailpit; get it with `app.get(MAILER)`. `test/dependency-injection.spec.ts` checks that the test
runner emits the decorator metadata Nest needs for constructor injection; if
it fails after a tooling upgrade, other tests will fail in confusing ways.
