import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.js';
import { GamesController } from './games.controller.js';
import { GamesService } from './games.service.js';
import { GameImportService } from './import/game-import.service.js';
import { DEFAULT_PARSER_SETTINGS, GrapevineParser, PARSER_SETTINGS } from './import/grapevine-parser.js';
import { DEFAULT_IMPORTS_PER_USER, IMPORTS_PER_USER, ImportLimitGuard } from './import/import-limit.guard.js';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [GamesController],
  providers: [
    GamesService,
    GameImportService,
    GrapevineParser,
    ImportLimitGuard,
    { provide: PARSER_SETTINGS, useValue: DEFAULT_PARSER_SETTINGS },
    { provide: IMPORTS_PER_USER, useValue: DEFAULT_IMPORTS_PER_USER },
  ],
  exports: [GamesService],
})
export class GamesModule {}
