import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { apiError } from './api-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence alongside the SameSite=Lax session cookie: a request that
 * changes something must come from the web app's own origin.
 *
 * Browsers send Origin on every cross-origin POST, PUT, PATCH and DELETE, so
 * a missing Origin means the request is not from another site's page (curl,
 * for example). Sec-Fetch-Site covers older browsers that omit Origin on
 * same-origin requests.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;

    const origin = request.get('origin');
    const fetchSite = request.get('sec-fetch-site');
    const allowed =
      origin !== undefined
        ? origin === this.config.webOrigin
        : fetchSite === undefined || fetchSite === 'same-origin' || fetchSite === 'none';
    if (!allowed) {
      throw apiError(403, 'forbidden_origin', 'This request must come from the Unmasqued web app.');
    }
    return true;
  }
}
