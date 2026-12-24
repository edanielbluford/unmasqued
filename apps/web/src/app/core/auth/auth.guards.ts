import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { rememberReturnUrl } from './return-url';

/** Sends signed-out visitors to the sign-in page, and back here afterwards. */
export const requireSignIn: CanActivateFn = async (_route, state) => {
  const router = inject(Router);
  const me = await inject(AuthService)
    .ensureLoaded()
    .catch(() => null);
  if (me !== null) return true;
  rememberReturnUrl(state.url);
  return router.createUrlTree(['/sign-in']);
};

/** Signed-in users have no use for the sign-in page. */
export const redirectSignedIn: CanActivateFn = async () => {
  const router = inject(Router);
  const me = await inject(AuthService)
    .ensureLoaded()
    .catch(() => null);
  return me === null ? true : router.createUrlTree(['/']);
};
