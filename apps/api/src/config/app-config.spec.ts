import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  DEFAULT_MAIL_FROM,
  LOCAL_DATABASE_URL,
  LOCAL_SMTP_URL,
  LOCAL_WEB_ORIGIN,
  loadConfig,
} from './app-config.js';

const PRODUCTION = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:pw@db.internal:5432/unmasqued',
  WEB_ORIGIN: 'https://unmasqued.example',
  SMTP_URL: 'smtps://mailer:pw@smtp.example:465',
};

describe('loadConfig', () => {
  it('uses development defaults when nothing is set', () => {
    expect(loadConfig({})).toEqual({
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
      databaseUrl: LOCAL_DATABASE_URL,
      webOrigin: LOCAL_WEB_ORIGIN,
      smtpUrl: LOCAL_SMTP_URL,
      mailFrom: DEFAULT_MAIL_FROM,
    });
  });

  it('reads and converts the environment variables', () => {
    expect(
      loadConfig({
        ...PRODUCTION,
        API_HOST: '0.0.0.0',
        API_PORT: '8080',
        MAIL_FROM: 'Sable Harbor <st@unmasqued.example>',
      }),
    ).toEqual({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
      databaseUrl: 'postgresql://app:pw@db.internal:5432/unmasqued',
      webOrigin: 'https://unmasqued.example',
      smtpUrl: 'smtps://mailer:pw@smtp.example:465',
      mailFrom: 'Sable Harbor <st@unmasqued.example>',
    });
  });

  it('treats blank values as unset', () => {
    expect(loadConfig({ API_HOST: '  ', API_PORT: '', DATABASE_URL: ' ' })).toMatchObject({
      host: '127.0.0.1',
      port: 3000,
      databaseUrl: LOCAL_DATABASE_URL,
    });
  });

  it('requires the database, web origin and mail server in production instead of using local defaults', () => {
    try {
      loadConfig({ NODE_ENV: 'production' });
      expect.unreachable();
    } catch (error) {
      expect((error as ConfigError).problems).toEqual([
        'DATABASE_URL: is required in production',
        'WEB_ORIGIN: is required in production',
        'SMTP_URL: is required in production',
      ]);
    }
  });

  it('requires an https web origin in production', () => {
    expect(() => loadConfig({ ...PRODUCTION, WEB_ORIGIN: 'http://unmasqued.example' })).toThrow(
      /WEB_ORIGIN: must use https in production/,
    );
  });

  it.each([
    ['API_PORT', { API_PORT: 'eighty' }],
    ['API_PORT', { API_PORT: '70000' }],
    ['API_PORT', { API_PORT: '30.5' }],
    ['NODE_ENV', { NODE_ENV: 'staging' }],
    ['DATABASE_URL', { DATABASE_URL: 'mysql://app:pw@db/unmasqued' }],
    ['WEB_ORIGIN', { WEB_ORIGIN: 'https://unmasqued.example/app' }],
    ['WEB_ORIGIN', { WEB_ORIGIN: 'https://unmasqued.example/' }],
    ['WEB_ORIGIN', { WEB_ORIGIN: 'ftp://unmasqued.example' }],
    ['SMTP_URL', { SMTP_URL: 'http://smtp.example' }],
  ])('rejects an invalid %s', (name, env) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(new RegExp(`${name}:`));
  });

  it('lists every problem at once without repeating the values', () => {
    try {
      loadConfig({
        NODE_ENV: 'staging',
        API_PORT: 'secret-looking-value',
        DATABASE_URL: 'mysql://app:hunter2@db/unmasqued',
        SMTP_URL: 'mailto://relay:hunter3@smtp.example',
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.problems).toHaveLength(4);
      expect(configError.message).not.toContain('secret-looking-value');
      expect(configError.message).not.toContain('hunter2');
      expect(configError.message).not.toContain('hunter3');
    }
  });
});
