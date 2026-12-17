import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { ConfigError, loadConfig } from './config/app-config.js';
import { API_PREFIX, configureApp } from './configure-app.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = configureApp(
    await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config)),
  );
  await app.listen(config.port, config.host);
  new Logger('Bootstrap').log(
    `Listening on http://${config.host}:${config.port}/${API_PREFIX} (${config.nodeEnv})`,
  );
}

try {
  await bootstrap();
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
