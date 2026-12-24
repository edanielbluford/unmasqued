import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.js';
import { MailModule } from '../mail/mailer.js';
import { AuthController } from './auth.controller.js';
import { AUTH_LIMITS, AuthService, DEFAULT_AUTH_LIMITS } from './auth.service.js';
import { SessionGuard } from './session.guard.js';

@Module({
  imports: [DatabaseModule, MailModule],
  controllers: [AuthController],
  providers: [AuthService, SessionGuard, { provide: AUTH_LIMITS, useValue: DEFAULT_AUTH_LIMITS }],
  exports: [AuthService, SessionGuard],
})
export class AuthModule {}
