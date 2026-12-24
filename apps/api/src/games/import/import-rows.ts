import type { ImportCounts } from '@unmasqued/api-contracts';
import type { Character, GrapevineFile } from '@unmasqued/legacy-import';
import type { GameRecordKind, JsonObject } from '../../database/schema.js';

export function countsFor(file: GrapevineFile): ImportCounts {
  return {
    players: file.players.length,
    characters: file.characters.length,
    npcs: file.characters.filter((character) => character.isNpc).length,
    items: file.items.length,
    rotes: file.rotes.length,
    locations: file.locations.length,
    actions: file.actions.length,
    plots: file.plots.length,
    rumors: file.rumors.length,
    queries: file.queries.length,
    experienceAwards: file.experienceAwards.length,
    templates: file.templates.length,
    calendarEntries: file.calendar?.entries.length ?? 0,
  };
}

/** Chronicle settings that have no column of their own, for `games.settings`. */
export function gameSettings(file: GrapevineFile): JsonObject {
  if (file.chronicle === null) return {};
  const { title: _title, website: _website, usualTime: _time, usualPlace: _place, description: _description, ...rest } =
    file.chronicle;
  return rest;
}

/** The sheet stored for a character: everything except its experience history. */
export function characterSheet(character: Character): JsonObject {
  const { history: _history, ...totals } = character.experience;
  return { ...character, experience: totals };
}

/** Everything in the file that isn't a player or character, as `game_records` rows. */
export function gameRecords(file: GrapevineFile): { kind: GameRecordKind; name: string; data: JsonObject }[] {
  const records: { kind: GameRecordKind; name: string; data: JsonObject }[] = [];
  const add = (kind: GameRecordKind, name: string, data: object) =>
    records.push({ kind, name, data: data as JsonObject });

  for (const item of file.items) add('item', item.name, item);
  for (const rote of file.rotes) add('rote', rote.name, rote);
  for (const location of file.locations) add('location', location.name, location);
  for (const action of file.actions) add('action', action.characterName, action);
  for (const plot of file.plots) add('plot', plot.name, plot);
  for (const rumor of file.rumors) add('rumor', rumor.title, rumor);
  for (const query of file.queries) add('query', query.name, query);
  for (const award of file.experienceAwards) add('experience_award', award.name, award);
  for (const template of file.templates) add('template', template.name, template);
  if (file.calendar !== null) add('calendar', '', file.calendar);
  if (file.aprSettings !== null) add('apr_settings', '', file.aprSettings);
  return records;
}

/**
 * Matches characters to player records by name, as Grapevine does. Exact
 * matches win; otherwise case and surrounding spaces are ignored. Returns
 * the index of the player for each character, or null.
 */
export function playerIndexes(file: GrapevineFile): (number | null)[] {
  const exact = new Map<string, number>();
  const loose = new Map<string, number>();
  file.players.forEach((player, index) => {
    if (!exact.has(player.name)) exact.set(player.name, index);
    const key = player.name.trim().toLowerCase();
    if (key !== '' && !loose.has(key)) loose.set(key, index);
  });
  return file.characters.map(
    (character) => exact.get(character.player) ?? loose.get(character.player.trim().toLowerCase()) ?? null,
  );
}

/**
 * Postgres text and jsonb can't hold the NUL character, which old binary
 * files occasionally contain. Removes it from every string, in place of
 * failing the whole import.
 */
export function withoutNul<T>(value: T): T {
  if (typeof value === 'string') return value.replaceAll('\u0000', '') as T;
  if (Array.isArray(value)) return value.map(withoutNul) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withoutNul(entry)])) as T;
  }
  return value;
}

/** A file name safe to store and show: no folders or control characters, at most 255 characters. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).at(-1) ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255);
  return cleaned === '' ? 'grapevine-file' : cleaned;
}

/** Splits rows into batches, keeping each insert under Postgres's parameter limit. */
export function inBatches<T>(rows: readonly T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let start = 0; start < rows.length; start += size) batches.push(rows.slice(start, start + size));
  return batches;
}
