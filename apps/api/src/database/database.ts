import { Inject, Injectable, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { Database } from './schema.js';

/** Injection token for the shared {@link Db} instance. */
export const DATABASE = Symbol('DATABASE');

export type Db = Kysely<Database>;

export function createDatabase(connectionString: string, options: { max?: number } = {}): Db {
  const pool = new pg.Pool({
    connectionString,
    max: options.max ?? 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
  // An idle connection can fail (for example when Postgres restarts). Without a
  // listener the error would crash the process; the pool replaces the client.
  pool.on('error', (error) => {
    new Logger('Database').warn(`Idle database connection failed: ${error.message}`);
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

@Injectable()
class DatabaseLifecycle implements OnModuleDestroy {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.destroy();
  }
}

@Module({
  providers: [
    {
      provide: DATABASE,
      useFactory: (config: AppConfig) => createDatabase(config.databaseUrl),
      inject: [APP_CONFIG],
    },
    DatabaseLifecycle,
  ],
  exports: [DATABASE],
})
export class DatabaseModule {}
