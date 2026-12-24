import {
  type ArgumentsHost,
  Body,
  Catch,
  Controller,
  type ExceptionFilter,
  Get,
  HttpCode,
  Inject,
  Param,
  PayloadTooLargeException,
  Post,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  createGameFieldsSchema,
  MAX_IMPORT_BYTES,
  type ApiError,
  type GameDetail,
  type GameSummary,
  type ImportPreview,
} from '@unmasqued/api-contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import type { SessionIdentity } from '../auth/auth.service.js';
import { CurrentSession, SessionGuard } from '../auth/session.guard.js';
import { apiError } from '../http/api-error.js';
import { ZodBodyPipe } from '../http/zod-body.pipe.js';
import { GamesService } from './games.service.js';
import { GameImportService, type Upload } from './import/game-import.service.js';
import type { ParseFailure } from './import/grapevine-parser.js';
import { ImportLimitGuard } from './import/import-limit.guard.js';

/** Turns multer's "file too large" into an ApiError the web app can recognise. */
@Catch(PayloadTooLargeException)
class FileTooLargeFilter implements ExceptionFilter {
  catch(_exception: PayloadTooLargeException, host: ArgumentsHost): void {
    const body: ApiError = {
      statusCode: 413,
      code: 'file_too_large',
      message: `The file is larger than ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`,
    };
    host.switchToHttp().getResponse<Response>().status(413).json(body);
  }
}

/** Reads one file field, `file`, into memory; refuses anything larger than the limit. */
const fileUpload = () =>
  FileInterceptor('file', {
    limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 5, fieldSize: 4 * 1024 },
    // Keep non-ASCII file names intact (multer reads them as Latin-1 otherwise).
    defParamCharset: 'utf8',
  } as Parameters<typeof FileInterceptor>[1]);

@Controller('games')
@UseGuards(SessionGuard)
export class GamesController {
  constructor(
    @Inject(GamesService) private readonly games: GamesService,
    @Inject(GameImportService) private readonly imports: GameImportService,
  ) {}

  @Get()
  list(@CurrentSession() session: SessionIdentity): Promise<GameSummary[]> {
    return this.games.list(session.userId);
  }

  /** 404 for a game the user doesn't belong to, so its existence isn't revealed. */
  @Get(':gameId')
  async detail(@CurrentSession() session: SessionIdentity, @Param('gameId') gameId: string): Promise<GameDetail> {
    const game = await this.games.detail(session.userId, gameId);
    if (game === null) throw notFound();
    return game;
  }

  @Post('imports/preview')
  @HttpCode(200)
  @UseGuards(ImportLimitGuard)
  @UseInterceptors(fileUpload())
  @UseFilters(FileTooLargeFilter)
  async preview(
    @CurrentSession() session: SessionIdentity,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<ImportPreview> {
    const result = await this.imports.preview(session.userId, toUpload(file));
    if ('failure' in result) throw parseError(result);
    return result;
  }

  @Post()
  @HttpCode(201)
  @UseGuards(ImportLimitGuard)
  @UseInterceptors(fileUpload())
  @UseFilters(FileTooLargeFilter)
  async create(
    @CurrentSession() session: SessionIdentity,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodBodyPipe(createGameFieldsSchema)) fields: z.output<typeof createGameFieldsSchema>,
  ): Promise<GameDetail> {
    const result = await this.imports.create(session.userId, toUpload(file), fields.title);
    if (typeof result !== 'string') throw parseError(result);
    const game = await this.games.detail(session.userId, result);
    if (game === null) throw new Error('A newly created game was not found');
    return game;
  }
}

function toUpload(file: Express.Multer.File | undefined): Upload {
  if (file === undefined || file.size === 0) {
    throw apiError(400, 'file_required', 'Choose a Grapevine game (.gv3) or exchange (.gex) file to upload.');
  }
  return { fileName: file.originalname, bytes: file.buffer };
}

function notFound() {
  return apiError(404, 'not_found', 'That game was not found.');
}

function parseError(failure: ParseFailure) {
  switch (failure.failure) {
    case 'unreadable':
      return apiError(422, 'unreadable_file', failure.message);
    case 'timedOut':
      return apiError(422, 'import_timed_out', 'The file took too long to read. It may be damaged.');
    case 'busy':
      return apiError(503, 'import_busy', 'Other files are being imported. Please try again in a minute.');
  }
}
