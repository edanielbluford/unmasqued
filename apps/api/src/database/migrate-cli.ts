// Applies pending migrations to DATABASE_URL: `npm run db:migrate` from the
// repository root.
import { ConfigError, loadConfig } from '../config/app-config.js';
import { MigrationError, migrate } from './migrations.js';

try {
  const { databaseUrl } = loadConfig();
  const { applied } = await migrate(databaseUrl, { log: (message) => console.log(message) });
  console.log(
    applied.length === 0
      ? 'The database is up to date.'
      : `Applied ${applied.length} migration${applied.length === 1 ? '' : 's'}.`,
  );
} catch (error) {
  if (error instanceof ConfigError || error instanceof MigrationError) {
    console.error(error.message);
  } else {
    // Connection errors from the driver name the host and port, not the password.
    console.error(`Could not migrate the database: ${error instanceof Error ? error.message : error}`);
  }
  process.exitCode = 1;
}
