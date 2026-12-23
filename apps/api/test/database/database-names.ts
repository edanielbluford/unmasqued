/** Every database the tests create starts with this, so leftovers are easy to find. */
export const TEST_DATABASE_PREFIX = 'unmasqued_test_';
export const TEMPLATE_DATABASE = `${TEST_DATABASE_PREFIX}template`;

/**
 * A connection URL for a database the tests may use to create and drop other
 * databases. Defaults to the `postgres` maintenance database of the Docker
 * Compose service.
 */
export function adminDatabaseUrl(): string {
  return (
    process.env['TEST_DATABASE_URL']?.trim() ||
    'postgres://unmasqued:unmasqued@127.0.0.1:5432/postgres'
  );
}

export function databaseUrlFor(database: string, adminUrl: string = adminDatabaseUrl()): string {
  const url = new URL(adminUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

export function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}
