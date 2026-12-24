import { readGrapevineFile } from '@unmasqued/legacy-import';
import { describe, expect, it } from 'vitest';
import { characterSheet, cleanFileName, gameRecords, gameSettings, inBatches, playerIndexes, withoutNul } from './import-rows.js';

const file = readGrapevineFile(
  new TextEncoder().encode(`<?xml version="1.0"?>
  <grapevine version="3" chronicle="Test" website="https://x.example" extendedhealth="yes">
    <player name="Mara Vale"/>
    <player name="Rowan Pike"/>
    <player name="mara vale"/>
    <vampire name="A" player="Mara Vale"><experience earned="5" unspent="1">
      <entry change="5" type="0" reason="Game" earned="5" unspent="5"/></experience></vampire>
    <vampire name="B" player=" ROWAN pike"/>
    <vampire name="C" player="mara vale"/>
    <vampire name="D" player="Someone Else"/>
    <vampire name="E" player=""/>
    <item name="Lantern"/>
    <rumor title="Whispers"/>
  </grapevine>`),
);

describe('import rows', () => {
  it('matches characters to players by name, preferring exact matches', () => {
    expect(playerIndexes(file)).toEqual([0, 1, 2, null, null]);
  });

  it('keeps the experience totals on the sheet but not the history', () => {
    const sheet = characterSheet(file.characters[0]!);
    expect(sheet['experience']).toEqual({ earned: 5, unspent: 1 });
    expect(sheet['name']).toBe('A');
  });

  it('keeps chronicle settings that have no column', () => {
    const settings = gameSettings(file);
    expect(settings).toMatchObject({ extendedHealth: true });
    expect(settings).not.toHaveProperty('title');
    expect(settings).not.toHaveProperty('website');
  });

  it('names records from the field each kind uses', () => {
    expect(gameRecords(file).map(({ kind, name }) => [kind, name])).toEqual([
      ['item', 'Lantern'],
      ['rumor', 'Whispers'],
    ]);
  });

  it('removes NUL characters everywhere', () => {
    expect(withoutNul({ a: 'x\u0000y', b: ['\u0000'], c: { d: 1, e: null } })).toEqual({
      a: 'xy',
      b: [''],
      c: { d: 1, e: null },
    });
  });

  it.each([
    ['C:\\Games\\Sable.gv3', 'Sable.gv3'],
    ['../../etc/passwd', 'passwd'],
    ['bad\u0000\u0007name.gex', 'badname.gex'],
    ['', 'grapevine-file'],
    ['   ', 'grapevine-file'],
  ])('cleans the file name %j', (name, cleaned) => {
    expect(cleanFileName(name)).toBe(cleaned);
  });

  it('batches rows', () => {
    expect(inBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(inBatches([], 2)).toEqual([]);
  });
});
