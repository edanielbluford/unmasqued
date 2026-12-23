import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module.js';
import type { AppConfig } from '../src/config/app-config.js';
import { configureApp } from '../src/configure-app.js';

/** Settings for tests; pass the URL of a database from createTestDatabase(). */
export function testConfig(databaseUrl: string): AppConfig {
  return { nodeEnv: 'test', host: '127.0.0.1', port: 0, databaseUrl };
}

/** Boots the full application in memory, configured exactly as main.ts does. */
export async function createTestApp(config: AppConfig): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  const app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }));
  await app.init();
  return app;
}
