# Unmasqued API

The HTTP API for Unmasqued, built with NestJS. It will be the authoritative
source of game data and permissions; the web app only displays what it is
allowed to see. The plan for what it will do is in
[plan 001](../../docs/plans/001-api-games-and-membership.md).

So far it serves one route:

| Route | Response |
| --- | --- |
| `GET /api/health` | `200 {"status":"ok","database":"ok"}`, or `503 {"status":"error","database":"unavailable"}` when Postgres can't be reached; the reason is logged, not returned |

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

An invalid value stops the API with a message naming the variable. Values are
never printed, because `DATABASE_URL` holds a password.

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
  config/            environment variable validation
  database/          connection pool, table types, migration runner and its CLI
  health/            GET /api/health
test/
  create-test-app.ts boots the whole app in memory for tests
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
same way as `main.ts`. `test/dependency-injection.spec.ts` checks that the test
runner emits the decorator metadata Nest needs for constructor injection; if
it fails after a tooling upgrade, other tests will fail in confusing ways.
