import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { sessionOf } from '../../auth/session.guard.js';
import { apiError } from '../../http/api-error.js';
import { RateLimiter } from '../../http/rate-limiter.js';

/** Injection token for the number of files one user may upload in 15 minutes; tests replace it. */
export const IMPORTS_PER_USER = Symbol('IMPORTS_PER_USER');
export const DEFAULT_IMPORTS_PER_USER = 20;

/**
 * Limits previews and imports per user. As a guard it runs before the upload
 * is read, so a refused request costs almost nothing. Must follow SessionGuard.
 */
@Injectable()
export class ImportLimitGuard implements CanActivate {
  private readonly limiter: RateLimiter;

  constructor(@Inject(IMPORTS_PER_USER) limit: number) {
    this.limiter = new RateLimiter(limit, 15 * 60 * 1000);
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const wait = this.limiter.hit(sessionOf(http.getRequest<Request>()).userId);
    if (wait === 0) return true;
    http.getResponse<Response>().setHeader('Retry-After', String(wait));
    throw apiError(429, 'rate_limited', 'Too many files uploaded. Please wait a few minutes and try again.');
  }
}
