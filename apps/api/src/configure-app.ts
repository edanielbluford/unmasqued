import type { NestExpressApplication } from '@nestjs/platform-express';

/** Every route is served under /api, which the web app's dev server proxies. */
export const API_PREFIX = 'api';

/**
 * Settings shared by the real server and the tests, so tests exercise the
 * same routes and headers as production.
 */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  app.setGlobalPrefix(API_PREFIX);
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  return app;
}
