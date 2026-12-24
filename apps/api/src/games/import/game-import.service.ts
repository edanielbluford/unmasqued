import { Inject, Injectable } from '@nestjs/common';
import type { ImportPreview } from '@unmasqued/api-contracts';
import type { GrapevineFile } from '@unmasqued/legacy-import';
import { createHash, randomUUID } from 'node:crypto';
import { DATABASE, type Db } from '../../database/database.js';
import { GrapevineParser, type ParseFailure, type ParsedFile } from './grapevine-parser.js';
import {
  characterSheet,
  cleanFileName,
  countsFor,
  gameRecords,
  gameSettings,
  inBatches,
  playerIndexes,
  withoutNul,
} from './import-rows.js';

export interface Upload {
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

/** Rows per insert; the widest table has 12 columns, well under Postgres's 65,535 parameters. */
const BATCH_SIZE = 1_000;

@Injectable()
export class GameImportService {
  constructor(
    @Inject(DATABASE) private readonly db: Db,
    @Inject(GrapevineParser) private readonly parser: GrapevineParser,
  ) {}

  /** Reads the file and describes what importing it would create. Stores nothing. */
  async preview(userId: string, upload: Upload): Promise<ImportPreview | ParseFailure> {
    const parsed = await this.parser.parse(upload.bytes);
    if ('failure' in parsed) return parsed;
    const { file, encoding } = parsed;

    // Only the user's own games: a match elsewhere would reveal another game exists.
    const previous = await this.db
      .selectFrom('imports')
      .innerJoin('games', 'games.id', 'imports.game_id')
      .innerJoin('memberships', 'memberships.game_id', 'games.id')
      .select(['games.id as gameId', 'games.title as gameTitle', 'imports.created_at as importedAt'])
      .where('memberships.user_id', '=', userId)
      .where('imports.sha256', '=', sha256(upload.bytes))
      .orderBy('imports.created_at', 'desc')
      .execute();

    return {
      fileName: cleanFileName(upload.fileName),
      byteSize: upload.bytes.byteLength,
      kind: file.kind,
      encoding,
      grapevineVersion: file.version,
      suggestedTitle: withoutNul(file.chronicle?.title.trim() ?? ''),
      counts: countsFor(file),
      alreadyImported: previous.map((row) => ({ ...row, importedAt: row.importedAt.toISOString() })),
    };
  }

  /**
   * Creates a game from the file, with the user as its storyteller, in one
   * transaction: the game, the import record, player records, characters and
   * their experience history, and every other record in the file. Returns the
   * new game's id.
   */
  async create(userId: string, upload: Upload, title: string): Promise<string | ParseFailure> {
    const parsed = await this.parser.parse(upload.bytes);
    if ('failure' in parsed) return parsed;
    return this.db.transaction().execute((trx) => this.insertGame(trx, userId, upload, title, parsed));
  }

  private async insertGame(trx: Db, userId: string, upload: Upload, title: string, parsed: ParsedFile) {
    const file: GrapevineFile = withoutNul(parsed.file);
    const chronicle = file.chronicle;
    const gameId = randomUUID();
    const importId = randomUUID();

    await trx
      .insertInto('games')
      .values({
        id: gameId,
        title,
        website: chronicle?.website ?? '',
        usual_time: chronicle?.usualTime ?? '',
        usual_place: chronicle?.usualPlace ?? '',
        description: chronicle?.description ?? '',
        settings: gameSettings(file),
      })
      .execute();

    await trx
      .insertInto('imports')
      .values({
        id: importId,
        game_id: gameId,
        file_name: cleanFileName(upload.fileName),
        sha256: sha256(upload.bytes),
        byte_size: upload.bytes.byteLength,
        format: `${file.kind}/${parsed.encoding}`,
        grapevine_version: file.version,
        summary: { ...countsFor(file) },
        created_by: userId,
      })
      .execute();

    const playerIds = file.players.map(() => randomUUID());
    for (const batch of inBatches(file.players.map((player, index) => ({ player, id: playerIds[index]! })), BATCH_SIZE)) {
      await trx
        .insertInto('player_records')
        .values(
          batch.map(({ player, id }) => ({
            id,
            game_id: gameId,
            name: player.name,
            grapevine_id: player.id,
            email: player.email,
            phone: player.phone,
            position: player.position,
            status: player.status,
            player_points: { ...player.playerPoints },
            address: player.address,
            notes: player.notes,
          })),
        )
        .execute();
    }

    const owners = playerIndexes(file);
    const characters = file.characters.map((character, index) => ({
      character,
      id: randomUUID(),
      playerRecordId: owners[index] === null ? null : playerIds[owners[index]!]!,
    }));
    for (const batch of inBatches(characters, BATCH_SIZE)) {
      await trx
        .insertInto('characters')
        .values(
          batch.map(({ character, id, playerRecordId }) => ({
            id,
            game_id: gameId,
            player_record_id: playerRecordId,
            race: character.race,
            name: character.name,
            status: character.status,
            is_npc: character.isNpc,
            sheet: characterSheet(character),
            source_import_id: importId,
          })),
        )
        .execute();
    }

    const entries = characters.flatMap(({ character, id }) =>
      character.experience.history.map((entry, position) => ({
        game_id: gameId,
        character_id: id,
        position,
        date: entry.date,
        change: entry.change,
        change_type: entry.changeType,
        reason: entry.reason,
        earned_after: entry.earned,
        unspent_after: entry.unspent,
      })),
    );
    for (const batch of inBatches(entries, BATCH_SIZE)) {
      await trx.insertInto('experience_entries').values(batch).execute();
    }

    for (const batch of inBatches(gameRecords(file), BATCH_SIZE)) {
      await trx
        .insertInto('game_records')
        .values(batch.map((record) => ({ ...record, game_id: gameId, source_import_id: importId })))
        .execute();
    }

    // Link the storyteller to their own player record, if the file has one
    // with their email address. Other addresses are never contacted.
    const user = await trx.selectFrom('users').select('email').where('id', '=', userId).executeTakeFirstOrThrow();
    const ownIndex = file.players.findIndex(
      (player) => player.email.trim().toLowerCase() === user.email.toLowerCase(),
    );
    await trx
      .insertInto('memberships')
      .values({
        game_id: gameId,
        user_id: userId,
        role: 'storyteller',
        player_record_id: ownIndex === -1 ? null : playerIds[ownIndex]!,
      })
      .execute();

    return gameId;
  }
}

function sha256(bytes: Uint8Array): Buffer {
  return createHash('sha256').update(bytes).digest();
}
