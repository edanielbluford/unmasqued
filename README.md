# Unmasqued

Unmasqued is a web-first application for managing live-action role-playing
(LARP) games. It is intended to give administrators and players a shared place
to manage game information and access character sheets, without requiring
players to install an application.

The project aims to modernize LARP administration workflows represented in the
legacy Grapevine source. The current repository is an early scaffold, not yet a
usable game-management product.

## Purpose and direction

Unmasqued is being designed to:

- Give administrators tools for managing games, participants, and shared game
  information.
- Let players access their characters and sheets in a browser.
- Keep each game's information private to its authorized members.
- Work well on desktop and mobile browsers, with optional installable app
  experiences considered later.
- Add offline editing and synchronization only after permissions and
  conflicting-edit behavior are well defined.
- Explore import and export support for legacy Grapevine data as the domain
  model develops.

The intended architecture is a web client backed by a shared API and
database. The server will be the authoritative source of shared data. Browser
access is a core requirement; installing the application should remain
optional.

## Current status

The project currently contains:

- An Angular web app with a demo character list and read-only character
  sheets, with the sheet component documented in Storybook. The demo
  characters are synthetic.
- A Grapevine importer (`libs/legacy-import`) that reads Grapevine 3 game
  (`.gv3`) and exchange (`.gex`) files, binary or XML, including all 12
  character types and the other game records.
- An "Import from Grapevine" action in the web app. It reads a file in the
  browser and shows its characters on the same sheet, adapted to each
  character type. Imported data is kept only in the open tab: nothing is
  uploaded or saved.

- An API (`apps/api`, NestJS) with sign-in by emailed link, server-side
  sessions, a health route, the Postgres schema for users, games, memberships
  and imported Grapevine data, and Docker Compose services for Postgres and a
  local mail catcher.
- Server-side import (API only so far): a storyteller can preview a Grapevine
  file and create a game from it, with every player, character and record
  saved in Postgres.
- Sign-in pages in the web app. The home page lists the games you belong to;
  the demo and in-browser import are at `/demo` and need no account.

The web flow for creating games, character pages loaded from the API, invitations, per-game permissions, Grapevine
export, and offline synchronization have not been implemented. The
next steps are described in
[plan 001](./docs/plans/001-api-games-and-membership.md).

## Repository layout

The repository is a set of npm workspaces: `libs/*`, `apps/api` and `apps/web`.

- `apps/web/` - Angular browser application and Storybook configuration.
- `apps/api/` - NestJS API; see its [README](./apps/api/README.md).
- `libs/legacy-import/` - Grapevine file reader; see its [README](./libs/legacy-import/README.md).
- `libs/api-contracts/` - request schemas and response types shared by the API and web app; see its [README](./libs/api-contracts/README.md).
- `libs/domain/` - planned server-side game rules and domain model.
- `db/migrations/` - the database schema as SQL migrations; see its [README](./db/migrations/README.md).
- `docs/plans/` - design plans for upcoming work.
- `tests/fixtures/` - test data; `grapevine/` holds real Grapevine files used by the importer and API tests, and `Synthetic Game.gv3`, a made-up game file with players and characters.
- `infra/` - Docker Compose for local Postgres and Mailpit.

## Run locally

Use the Node.js version in [`.nvmrc`](./.nvmrc). From the repository root,
install every package's dependencies once:

```powershell
npm ci
```

Start the web app:

```powershell
npm run dev:web
```

It is served at `http://localhost:4200`.

The API needs Postgres, which runs in Docker along with Mailpit, a local mail
catcher. Start them and create the tables, then start the API in a second
terminal; the web app's dev server proxies `/api` to it:

```powershell
npm run infra:up     # Postgres on 127.0.0.1:5432, Mailpit at http://localhost:8025
npm run db:migrate
npm run dev:api
```

The API is served at `http://127.0.0.1:3000/api`. To override its settings,
copy `.env.example` to `.env`.

To sign in locally, open `http://localhost:4200`, enter any email address, and
open the link from the message in Mailpit at `http://localhost:8025`. No real
email is sent. Without the API running, the demo still works at
`http://localhost:4200/demo`. Stop the services with `npm run infra:down`;
the database is kept in a Docker volume.

## Check changes

These run for every package, and CI runs the same commands on each pull
request. The API tests need the local Postgres (`npm run infra:up`); they
create and drop their own databases and never touch the development one.

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Storybook and other web app commands are documented in
[`apps/web/README.md`](./apps/web/README.md).
