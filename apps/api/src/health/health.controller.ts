import { Controller, Get, Header } from '@nestjs/common';

export interface HealthResponse {
  readonly status: 'ok';
}

/**
 * Liveness check for load balancers and local scripts. It reports only that
 * the process is serving requests; a database check joins it in plan step 2.
 */
@Controller('health')
export class HealthController {
  @Get()
  @Header('Cache-Control', 'no-store')
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
