import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from './auth/auth.module.js';
import { GamesModule } from './games/games.module.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';
import { DatabaseModule } from './database/database.js';
import { HealthController } from './health/health.controller.js';
import { OriginGuard } from './http/origin.guard.js';

@Module({})
export class AppModule {
  /** Builds the application with already-validated settings. */
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [DatabaseModule, AuthModule, GamesModule],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        // Runs before every route's own guards.
        { provide: APP_GUARD, useClass: OriginGuard },
      ],
      exports: [APP_CONFIG],
    };
  }
}
