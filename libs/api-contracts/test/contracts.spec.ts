import { describe, expect, it } from 'vitest';
import { createGameFieldsSchema, loginLinkRequestSchema, loginRequestSchema } from '../src/index.js';

describe('loginLinkRequestSchema', () => {
  it('trims and lowercases the address', () => {
    expect(loginLinkRequestSchema.parse({ email: '  Mara.Vale@Example.COM ' })).toEqual({
      email: 'mara.vale@example.com',
    });
  });

  it.each(['', 'not-an-email', 'a@', '@example.com', `${'a'.repeat(310)}@example.com`])(
    'rejects %j',
    (email) => {
      expect(loginLinkRequestSchema.safeParse({ email }).success).toBe(false);
    },
  );

  it('rejects a missing or non-string address', () => {
    expect(loginLinkRequestSchema.safeParse({}).success).toBe(false);
    expect(loginLinkRequestSchema.safeParse({ email: 42 }).success).toBe(false);
  });
});

describe('loginRequestSchema', () => {
  it('accepts a 43-character base64url token', () => {
    const token = 'A'.repeat(40) + '-_9';
    expect(loginRequestSchema.parse({ token })).toEqual({ token });
  });

  it.each(['', 'short', 'A'.repeat(44), `${'A'.repeat(42)}=`, `${'A'.repeat(42)}+`])(
    'rejects %j',
    (token) => {
      expect(loginRequestSchema.safeParse({ token }).success).toBe(false);
    },
  );
});

describe('createGameFieldsSchema', () => {
  it('trims the title', () => {
    expect(createGameFieldsSchema.parse({ title: '  Sable Harbor ' })).toEqual({ title: 'Sable Harbor' });
  });

  it.each([undefined, '', '   ', 'x'.repeat(201)])('rejects %j', (title) => {
    expect(createGameFieldsSchema.safeParse({ title }).success).toBe(false);
  });
});
