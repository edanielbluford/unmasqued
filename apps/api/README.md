# Unmasqued API

The HTTP API for Unmasqued, built with NestJS. It will be the authoritative
source of game data and permissions; the web app only displays what it is
allowed to see. The plan for what it will do is in
[plan 001](../../docs/plans/001-api-games-and-membership.md).

So far it serves one route:

| Route | Response |
| --- | --- |
| `GET /api/health` | `200 {"status":"ok"}` while the process is serving requests |

## Run

Install dependencies from the repository root (`npm ci`), then, from the root:

```powershell
npm run dev:api
```

This builds and restarts the API on every change, and serves it at
`http://127.0.0.1:3000/api`. To run a production build:

```powershell
npm run build --workspace @unmasqued/api
npm start --workspace @unmasqued/api
```

## Configuration

Settings come from environment variables, validated at startup. In
development, `npm run dev:api` also reads `.env` at the repository root if it
exists; copy [`.env.example`](../../.env.example) to start one.

| Variable | Default | Meaning |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `test` or `production` |
| `API_HOST` | `127.0.0.1` | Address to listen on; use `0.0.0.0` in a container |
| `API_PORT` | `3000` | Port to listen on |

An invalid value stops the API with a message naming the variable. Values are
never printed, because later settings will hold secrets.

## Code layout

```text
src/
  main.ts            starts the server
  configure-app.ts   /api prefix and headers, shared with the tests
  app.module.ts      the root module; receives the validated settings
  config/            environment variable validation
  health/            GET /api/health
test/
  create-test-app.ts boots the whole app in memory for tests
```

## Tests

```powershell
npm test --workspace @unmasqued/api
npm run typecheck --workspace @unmasqued/api
```

Tests use Vitest and Supertest against the full application, configured the
same way as `main.ts`. `test/dependency-injection.spec.ts` checks that the test
runner emits the decorator metadata Nest needs for constructor injection; if
it fails after a tooling upgrade, other tests will fail in confusing ways.
