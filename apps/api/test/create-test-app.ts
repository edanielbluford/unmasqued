import 'reflect-metadata';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module.js';
import type { AppConfig } from '../src/config/app-config.js';
import { configureApp } from '../src/configure-app.js';
import { MAILER, type MailMessage, type Mailer } from '../src/mail/mailer.js';

export const TEST_WEB_ORIGIN = 'https://unmasqued.test';

/** Settings for tests; pass the URL of a database from createTestDatabase(). */
export function testConfig(databaseUrl: string): AppConfig {
  return {
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 0,
    databaseUrl,
    webOrigin: TEST_WEB_ORIGIN,
    // Never used: createTestApp replaces the mailer.
    smtpUrl: 'smtp://127.0.0.1:1',
    mailFrom: 'Unmasqued <no-reply@unmasqued.test>',
  };
}

/** Keeps sent messages in memory. Every test app uses one; get it with `app.get(MAILER)`. */
export class CapturingMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  /** Set to make the next sends fail, as an unreachable mail server would. */
  failWith: Error | undefined;

  async send(message: MailMessage): Promise<void> {
    if (this.failWith !== undefined) throw this.failWith;
    this.sent.push(message);
  }
}

/**
 * Boots the full application in memory, configured exactly as main.ts does,
 * except that email goes to a {@link CapturingMailer}. `customize` can
 * override further providers.
 */
export async function createTestApp(
  config: AppConfig,
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder,
): Promise<NestExpressApplication> {
  const builder = Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
    .overrideProvider(MAILER)
    .useValue(new CapturingMailer());
  const moduleRef = await customize(builder).compile();
  const app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: false }));
  await app.init();
  return app;
}
