import { isSafeReturnUrl, rememberReturnUrl, takeReturnUrl } from './return-url';

describe('return URL after sign-in', () => {
  beforeEach(() => localStorage.clear());

  it('remembers a path once', () => {
    rememberReturnUrl('/games/abc/characters?tab=npcs');

    expect(takeReturnUrl()).toBe('/games/abc/characters?tab=npcs');
    expect(takeReturnUrl()).toBe('/');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '', '/sign-in', '/sign-in/complete', '/sign-in?x=1'])(
    'refuses %j',
    (url) => {
      expect(isSafeReturnUrl(url)).toBe(false);
      rememberReturnUrl(url);
      expect(takeReturnUrl()).toBe('/');
    },
  );

  it('ignores an unsafe value written by something else', () => {
    localStorage.setItem('unmasqued.returnUrl', '//evil.example');

    expect(takeReturnUrl()).toBe('/');
  });

  it('accepts paths that merely start like sign-in', () => {
    expect(isSafeReturnUrl('/sign-ins-report')).toBe(true);
  });
});
