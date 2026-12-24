import { Inject, Injectable } from '@nestjs/common';
import type { GameDetail, GameSummary, Role } from '@unmasqued/api-contracts';
import { DATABASE, type Db } from '../database/database.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads games for a user. Every method takes the user's id and returns only
 * games they belong to, so callers can't forget the membership check.
 */
@Injectable()
export class GamesService {
  constructor(@Inject(DATABASE) private readonly db: Db) {}

  /** The user's role in a game, or null if they aren't a member (or the id isn't a game id). */
  async roleIn(userId: string, gameId: string): Promise<Role | null> {
    if (!UUID.test(gameId)) return null;
    const membership = await this.db
      .selectFrom('memberships')
      .select('role')
      .where('user_id', '=', userId)
      .where('game_id', '=', gameId)
      .executeTakeFirst();
    return membership?.role ?? null;
  }

  async list(userId: string): Promise<GameSummary[]> {
    const rows = await this.summaryQuery(userId).orderBy('games.title').orderBy('games.id').execute();
    return rows.map(toSummary);
  }

  /** The game, or null when it doesn't exist or the user isn't a member: callers answer 404 for both. */
  async detail(userId: string, gameId: string): Promise<GameDetail | null> {
    if (!UUID.test(gameId)) return null;
    const row = await this.summaryQuery(userId)
      .leftJoin('player_records as linked', (join) =>
        join.onRef('linked.id', '=', 'memberships.player_record_id').onRef('linked.game_id', '=', 'games.id'),
      )
      .select((eb) => [
        'games.website',
        'games.usual_time',
        'games.usual_place',
        'games.description',
        'linked.name as linked_player_name',
        eb
          .selectFrom('player_records')
          .select(eb.fn.countAll<string>().as('count'))
          .whereRef('player_records.game_id', '=', 'games.id')
          .as('player_count'),
      ])
      .where('games.id', '=', gameId)
      .executeTakeFirst();
    if (row === undefined) return null;
    return {
      ...toSummary(row),
      website: row.website,
      usualTime: row.usual_time,
      usualPlace: row.usual_place,
      description: row.description,
      playerCount: Number(row.player_count ?? 0),
      linkedPlayerName: row.linked_player_name,
    };
  }

  private summaryQuery(userId: string) {
    return this.db
      .selectFrom('memberships')
      .innerJoin('games', 'games.id', 'memberships.game_id')
      .select((eb) => [
        'games.id',
        'games.title',
        'games.created_at',
        'memberships.role',
        eb
          .selectFrom('characters')
          .select(eb.fn.countAll<string>().as('count'))
          .whereRef('characters.game_id', '=', 'games.id')
          .as('character_count'),
      ])
      .where('memberships.user_id', '=', userId);
  }
}

function toSummary(row: {
  id: string;
  title: string;
  created_at: Date;
  role: Role;
  character_count: string | null;
}): GameSummary {
  return {
    id: row.id,
    title: row.title,
    role: row.role,
    characterCount: Number(row.character_count ?? 0),
    createdAt: row.created_at.toISOString(),
  };
}
