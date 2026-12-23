import { Controller, Get, Inject, Logger, Res } from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'kysely';
import { DATABASE, type Db } from '../database/database.js';

export interface HealthResponse {
  readonly status: 'ok' | 'error';
  readonly database: 'ok' | 'unavailable';
}

const DATABASE_CHECK_TIMEOUT_MS = 2_000;

/**
 * Health check for load balancers and local scripts: 200 when the API can
 * reach its database, 503 when it can't. The reason is logged, not returned,
 * so the response never reveals connection details.
 */
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(DATABASE) private readonly db: Db) {}

  @Get()
  async check(@Res({ passthrough: true }) response: Response): Promise<HealthResponse> {
    response.setHeader('Cache-Control', 'no-store');
    if (await this.databaseIsReachable()) {
      return { status: 'ok', database: 'ok' };
    }
    response.status(503);
    return { status: 'error', database: 'unavailable' };
  }

  private async databaseIsReachable(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        this.logger.warn(`Database check timed out after ${DATABASE_CHECK_TIMEOUT_MS} ms`);
        resolve(false);
      }, DATABASE_CHECK_TIMEOUT_MS);
    });
    const query = sql`select 1`.execute(this.db).then(
      () => true,
      (error: unknown) => {
        this.logger.warn(`Database check failed: ${error instanceof Error ? error.message : error}`);
        return false;
      },
    );
    try {
      return await Promise.race([query, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
