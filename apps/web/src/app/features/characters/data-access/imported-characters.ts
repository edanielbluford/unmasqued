import { Injectable, computed, signal } from '@angular/core';
import { GrapevineFormatError, readGrapevineFile } from '@unmasqued/legacy-import';
import type { CharacterSheet } from '../models/character-sheet';
import { toCharacterSheet } from './grapevine-sheet.mapper';

export interface ImportSummary {
  fileName: string;
  characterCount: number;
  /** Other records in the file that this screen does not show yet. */
  otherRecords: { label: string; count: number }[];
}

export type ImportResult =
  | { ok: true; summary: ImportSummary }
  | { ok: false; fileName: string; message: string };

/** Large enough for any real Grapevine game; guards against picking the wrong file. */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

function slug(text: string): string {
  return (
    text
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'character'
  );
}

/**
 * Characters imported from a Grapevine file in this browser tab.
 *
 * Files are read and converted entirely in the browser. Nothing is uploaded
 * or saved: the characters are kept in memory and are gone when the tab is
 * closed or reloaded. Importing another file replaces the previous one.
 */
@Injectable({ providedIn: 'root' })
export class ImportedCharacters {
  private readonly state = signal<{ summary: ImportSummary; characters: CharacterSheet[] } | null>(
    null,
  );

  readonly characters = computed(() => this.state()?.characters ?? []);
  readonly summary = computed(() => this.state()?.summary ?? null);

  getCharacter(id: string): CharacterSheet | undefined {
    return this.characters().find((character) => character.id === id);
  }

  clear(): void {
    this.state.set(null);
  }

  async importFile(file: File): Promise<ImportResult> {
    if (file.size > MAX_IMPORT_BYTES) {
      return {
        ok: false,
        fileName: file.name,
        message: 'This file is too large to be a Grapevine game or exchange file.',
      };
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return { ok: true, summary: this.importBytes(file.name, bytes) };
    } catch (error) {
      return {
        ok: false,
        fileName: file.name,
        message:
          error instanceof GrapevineFormatError
            ? error.message
            : 'The file could not be read. It may be damaged or not a Grapevine file.',
      };
    }
  }

  /** @throws GrapevineFormatError if the bytes are not a readable Grapevine file. */
  importBytes(fileName: string, bytes: Uint8Array): ImportSummary {
    const file = readGrapevineFile(bytes);
    const usedIds = new Set<string>();
    const printedOn = new Date();
    const characters = file.characters.map((character) => {
      const base = `imported-${slug(character.name)}`;
      let id = base;
      for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
      usedIds.add(id);
      return toCharacterSheet(character, id, printedOn);
    });

    const summary: ImportSummary = {
      fileName,
      characterCount: characters.length,
      otherRecords: [
        { label: 'players', count: file.players.length },
        { label: 'items', count: file.items.length },
        { label: 'rotes', count: file.rotes.length },
        { label: 'locations', count: file.locations.length },
        { label: 'plots', count: file.plots.length },
        { label: 'rumors', count: file.rumors.length },
        { label: 'actions', count: file.actions.length },
      ].filter((entry) => entry.count > 0),
    };
    this.state.set({ summary, characters });
    return summary;
  }
}
