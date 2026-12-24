import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { apiError } from '../http/api-error.js';
import { AuthService, type SessionIdentity } from './auth.service.js';
import { readSessionCookie } from './session-cookie.js';

const IDENTITY = Symbol('identity');
type RequestWithIdentity = Request & { [IDENTITY]?: SessionIdentity };

/** Lets a route through only with a valid session cookie; otherwise 401. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithIdentity>();
    const token = readSessionCookie(request);
    const identity = token === undefined ? null : await this.auth.authenticate(token);
    if (identity === null) {
      throw apiError(401, 'unauthenticated', 'Sign in to continue.');
    }
    request[IDENTITY] = identity;
    return true;
  }
}

/** The signed-in session, in a route behind {@link SessionGuard}. */
export const CurrentSession = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const identity = context.switchToHttp().getRequest<RequestWithIdentity>()[IDENTITY];
  if (identity === undefined) {
    throw new Error('CurrentSession used on a route without SessionGuard');
  }
  return identity;
});
