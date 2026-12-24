import type { NestExpressApplication } from '@nestjs/platform-express';
import type { MeResponse } from '@unmasqued/api-contracts';
import request from 'supertest';
import { SESSION_COOKIE } from '../src/auth/session-cookie.js';
import { MAILER } from '../src/mail/mailer.js';
import type { CapturingMailer } from './create-test-app.js';

/**
 * Signs in through the real email-link flow and returns the Cookie header to
 * send with later requests. Uses the per-IP sign-in limits, so apps that sign
 * in many users should raise them.
 */
export async function signIn(app: NestExpressApplication, email: string): Promise<{ cookie: string; me: MeResponse }> {
  const mailer = app.get<CapturingMailer>(MAILER);
  await request(app.getHttpServer()).post('/api/auth/login-link').send({ email }).expect(204);
  const token = mailer.sent.at(-1)?.text.match(/#token=([A-Za-z0-9_-]{43})$/m)?.[1];
  if (token === undefined) throw new Error('No sign-in link was emailed');
  const response = await request(app.getHttpServer()).post('/api/auth/login').send({ token }).expect(200);
  const setCookie = response.headers['set-cookie'] as unknown as string[];
  const cookie = setCookie.find((value) => value.startsWith(`${SESSION_COOKIE}=`))!.split(';')[0]!;
  return { cookie, me: response.body as MeResponse };
}
