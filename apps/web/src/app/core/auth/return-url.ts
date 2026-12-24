const STORAGE_KEY = 'unmasqued.returnUrl';

/**
 * Where to go after signing in. The sign-in link opens in a new tab from the
 * email, so the address is kept in localStorage rather than in the URL.
 */
export function rememberReturnUrl(url: string, storage: Storage = localStorage): void {
  if (isSafeReturnUrl(url)) storage.setItem(STORAGE_KEY, url);
}

/** The remembered address, once, or `/`. */
export function takeReturnUrl(storage: Storage = localStorage): string {
  const url = storage.getItem(STORAGE_KEY);
  storage.removeItem(STORAGE_KEY);
  return url !== null && isSafeReturnUrl(url) ? url : '/';
}

/**
 * Only paths in this app: `//host` and `/\host` would leave it, and going
 * back to a sign-in page would loop.
 */
export function isSafeReturnUrl(url: string): boolean {
  return /^\/(?![/\\])/.test(url) && !/^\/sign-in(?:[/?#]|$)/.test(url);
}
