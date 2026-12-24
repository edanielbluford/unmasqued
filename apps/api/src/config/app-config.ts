import { z } from 'zod';

/** Injection token for the validated {@link AppConfig}. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/** Matches infra/docker-compose.yml. Used outside production only. */
export const LOCAL_DATABASE_URL = 'postgres://unmasqued:unmasqued@127.0.0.1:5432/unmasqued';
/** Mailpit from infra/docker-compose.yml. Used outside production only. */
export const LOCAL_SMTP_URL = 'smtp://127.0.0.1:1025';
/** The Angular dev server. Used outside production only. */
export const LOCAL_WEB_ORIGIN = 'http://localhost:4200';
export const DEFAULT_MAIL_FROM = 'Unmasqued <no-reply@unmasqued.localhost>';

export interface AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  /**
   * Where the web app is served, such as `https://unmasqued.example`. Sign-in
   * links point here, and mutating requests must come from this origin.
   */
  readonly webOrigin: string;
  /** SMTP server for sign-in emails, such as `smtps://user:pass@host:465`. */
  readonly smtpUrl: string;
  /** The From header of emails the API sends. */
  readonly mailFrom: string;
}

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_HOST: z.string().trim().min(1).default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: z
      .string()
      .trim()
      .refine((value) => /^postgres(ql)?:\/\/./.test(value), {
        message: 'must be a postgres:// connection URL',
      })
      .optional(),
    WEB_ORIGIN: z
      .string()
      .trim()
      .refine(isOrigin, { message: 'must be an origin such as https://unmasqued.example, with no path' })
      .optional(),
    SMTP_URL: z
      .string()
      .trim()
      .refine((value) => /^smtps?:\/\/./.test(value), {
        message: 'must be an smtp:// or smtps:// URL',
      })
      .optional(),
    MAIL_FROM: z.string().trim().min(3).max(200).default(DEFAULT_MAIL_FROM),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') return;
    for (const key of ['DATABASE_URL', 'WEB_ORIGIN', 'SMTP_URL'] as const) {
      if (env[key] === undefined) {
        context.addIssue({ code: 'custom', path: [key], message: 'is required in production' });
      }
    }
    if (env.WEB_ORIGIN?.startsWith('http://')) {
      context.addIssue({
        code: 'custom',
        path: ['WEB_ORIGIN'],
        message: 'must use https in production, because the session cookie is Secure',
      });
    }
  });

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid API configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Reads and validates the API's settings from environment variables.
 * Error messages name the variable but never repeat its value, because
 * DATABASE_URL and SMTP_URL hold passwords.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = environmentSchema.safeParse({
    NODE_ENV: blankToUndefined(env['NODE_ENV']),
    API_HOST: blankToUndefined(env['API_HOST']),
    API_PORT: blankToUndefined(env['API_PORT']),
    DATABASE_URL: blankToUndefined(env['DATABASE_URL']),
    WEB_ORIGIN: blankToUndefined(env['WEB_ORIGIN']),
    SMTP_URL: blankToUndefined(env['SMTP_URL']),
    MAIL_FROM: blankToUndefined(env['MAIL_FROM']),
  });
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  return {
    nodeEnv: parsed.data.NODE_ENV,
    host: parsed.data.API_HOST,
    port: parsed.data.API_PORT,
    databaseUrl: parsed.data.DATABASE_URL ?? LOCAL_DATABASE_URL,
    webOrigin: parsed.data.WEB_ORIGIN ?? LOCAL_WEB_ORIGIN,
    smtpUrl: parsed.data.SMTP_URL ?? LOCAL_SMTP_URL,
    mailFrom: parsed.data.MAIL_FROM,
  };
}

function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
}

function blankToUndefined(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === '' ? undefined : value;
}
