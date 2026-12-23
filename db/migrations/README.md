# Database migrations

Plain SQL files, applied in order by the API's migration runner
(`apps/api/src/database/migrations.ts`):

```powershell
npm run db:migrate    # from the repository root; uses DATABASE_URL
```

## Rules

- **Name** each file `NNNN_description.sql`: a four-digit number, then
  lowercase letters, digits and underscores. Give a new file the next number.
- **Never edit a migration that has been merged.** The runner stores a
  checksum of every file it applies and refuses to run if one changes. To
  change the schema, add a new migration.
- **Migrations only go forward.** There are no "down" files. To undo a
  change, write a migration that reverses it.
- Each file runs in its own transaction, so a failed migration leaves no
  partial changes. Don't use statements that can't run in a transaction,
  such as `create index concurrently`.
- When you change a table, update `apps/api/src/database/schema.ts` to match.
  `apps/api/test/database/schema.spec.ts` fails until the two agree.

## Conventions

- Every table that holds game data has `game_id`. Foreign keys between such
  tables include `game_id`, so a row can never point at another game's data.
- Deleting a game deletes all of its rows (`on delete cascade` from `games`).
- Tokens are stored only as 32-byte SHA-256 hashes.
- Every table has `created_at` and `updated_at`; a trigger keeps `updated_at`
  current.
