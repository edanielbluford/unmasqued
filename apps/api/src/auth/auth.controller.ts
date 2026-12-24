import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  loginLinkRequestSchema,
  loginRequestSchema,
  type MeResponse,
} from '@unmasqued/api-contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { apiError } from '../http/api-error.js';
import { ZodBodyPipe } from '../http/zod-body.pipe.js';
import { AuthService, type RateLimited, type SessionIdentity } from './auth.service.js';
import { clearSessionCookie, readSessionCookie, setSessionCookie } from './session-cookie.js';
import { CurrentSession, SessionGuard } from './session.guard.js';

@Controller()
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  /** Always 204 when accepted, whether or not the address has an account. */
  @Post('auth/login-link')
  @HttpCode(204)
  async requestLoginLink(
    @Body(new ZodBodyPipe(loginLinkRequestSchema)) body: z.output<typeof loginLinkRequestSchema>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const result = await this.auth.sendLoginLink(body.email, clientIp(request));
    if (result === 'unavailable') {
      throw apiError(503, 'email_unavailable', "We couldn't send the email. Please try again in a few minutes.");
    }
    if (result !== 'sent') throw tooManyRequests(response, result);
  }

  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body(new ZodBodyPipe(loginRequestSchema)) body: z.output<typeof loginRequestSchema>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MeResponse> {
    response.setHeader('Cache-Control', 'no-store');
    const result = await this.auth.login(body.token, clientIp(request), request.get('user-agent'));
    if (result === null) {
      throw apiError(400, 'invalid_login_token', 'This sign-in link has expired or has already been used.');
    }
    if ('retryAfterSeconds' in result) throw tooManyRequests(response, result);
    setSessionCookie(response, result.sessionToken);
    return result.me;
  }

  /** Ends the current session, if there is one. Always 204. */
  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    const token = readSessionCookie(request);
    if (token !== undefined) await this.auth.logout(token);
    clearSessionCookie(response);
  }

  @Get('me')
  @UseGuards(SessionGuard)
  async me(
    @CurrentSession() session: SessionIdentity,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MeResponse> {
    response.setHeader('Cache-Control', 'no-store');
    return this.auth.me(session.userId);
  }
}

function clientIp(request: Request): string {
  return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}

function tooManyRequests(response: Response, limit: RateLimited) {
  response.setHeader('Retry-After', String(limit.retryAfterSeconds));
  return apiError(429, 'rate_limited', 'Too many attempts. Please wait a few minutes and try again.');
}
