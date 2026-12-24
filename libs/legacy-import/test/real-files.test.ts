/**
 * Files written by Grapevine itself: the sample exchange files that ship with
 * Grapevine 3.01, and a character exported from Grapevine 3 (Luther.gex,
 * from the iGrapevine project's test suite).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readGrapevineFile, type VampireCharacter } from '../src/index.ts';

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../../tests/fixtures/grapevine/${name}`, import.meta.url)));

describe('Luther.gex (binary exchange, Grapevine 3)', () => {
  const file = readGrapevineFile(fixture('Luther.gex'));
  const luther = file.characters[0] as VampireCharacter;

  it('reads the file header and sections', () => {
    expect(file.kind).toBe('exchange');
    expect(file.version).toBe(3);
    expect(file.chronicle).toBeNull();
    expect(file.calendar).toBeNull();
    expect(file.players).toEqual([]);
    expect(file.characters).toHaveLength(1);
  });

  it('reads the vampire header fields', () => {
    expect(luther).toMatchObject({
      race: 'vampire',
      name: 'Luther',
      nature: 'Pedagogue',
      demeanor: 'Loner',
      clan: 'Ravnos',
      sect: 'Anarch',
      coterie: '',
      sire: 'Gideon (Chad Whitley)',
      generation: 10,
      path: 'Humanity',
      auraBonus: '+0',
      player: 'Bill',
      status: 'Active',
      isNpc: false,
      traitMaxes: { physical: 12, social: 12, mental: 12 },
    });
    expect(luther.blood).toEqual({ permanent: 13, temporary: 13 });
    expect(luther.willpower).toEqual({ permanent: 4, temporary: 4 });
    expect(luther.pathTraits).toEqual({ permanent: 3, temporary: 3 });
    expect(luther.startDate).toBe('2008-02-25T00:46:36.000Z');
    expect(luther.lastModified).toBe('2009-09-27T16:40:32.000Z');
  });

  it('reads experience and its full history', () => {
    expect(luther.experience.unspent).toBe(2);
    expect(luther.experience.earned).toBe(49);
    expect(luther.experience.history).toHaveLength(32);
    expect(luther.experience.history[0]).toEqual({
      date: '2008-02-28T00:00:00.000Z',
      change: 0,
      changeType: 'setEarned',
      reason: 'Created character with 0 XP.  Removed humanity.',
      earned: 0,
      unspent: 0,
    });
    expect(luther.experience.history.at(-1)).toMatchObject({
      changeType: 'spent',
      reason: 'Purchased Animal Ken, Specialization.',
      earned: 49,
      unspent: 2,
    });
  });

  it('reads attribute and named trait lists', () => {
    expect(luther.physical.traits.map((t) => [t.name, t.value])).toEqual([
      ['Quick', '4'],
      ['Resilient', '4'],
      ['Wiry', '4'],
    ]);
    expect(luther.socialNegative.negative).toBe(true);
    expect(luther.socialNegative.traits).toEqual([{ name: 'Untrustworthy', value: '2', note: '' }]);
    expect(luther.lists.abilities?.traits[0]).toEqual({
      name: 'Animal Ken',
      value: '3',
      note: 'Spec: Manipulating the Beast',
    });
    expect(luther.lists.disciplines?.traits).toHaveLength(14);
    expect(luther.lists.disciplines?.traits.at(-1)).toEqual({
      name: 'Presence: Awe',
      value: '3',
      note: 'basic',
    });
    expect(luther.lists.flaws?.traits.map((t) => t.name)).toEqual([
      'Cast No Reflection',
      'Disease Carrier',
      'Prey Exclusion',
    ]);
    expect(luther.notes).toMatch(/^"Signature" Crime: Psychotropic drug use\./);
  });
});

describe('sample exchange files shipped with Grapevine 3.01', () => {
  it.each([
    ['New Game Items.gex', 'binary', 2.396, 46, 1],
    ['Fetishes and Talens.gex', 'binary', 2.397, 43, 0],
    ['Dark Ages Arsenal.gex', 'binary', 2.399, 33, 0],
    ['Artifacts and Devices.gex', 'XML', 2.396, 34, 0],
    ['Rotes.gex', 'XML', 2.396, 0, 201],
  ])('reads %s (%s, version %s)', (name, _format, version, items, rotes) => {
    const file = readGrapevineFile(fixture(name));
    expect(file.kind).toBe('exchange');
    expect(file.version).toBe(version);
    expect(file.items).toHaveLength(items);
    expect(file.rotes).toHaveLength(rotes);
    expect(file.characters).toHaveLength(0);
  });

  it('reads binary item cards', () => {
    const { items } = readGrapevineFile(fixture('Dark Ages Arsenal.gex'));
    expect(items.find((item) => item.name === 'Broadsword')).toMatchObject({
      itemType: 'Equipment',
      damageType: 'Lethal',
      damageAmount: 2,
    });
    const arrows = items.find((item) => item.name === 'Arrows, One Dozen');
    expect(arrows?.tempers.traits).toEqual([{ name: 'Uses', value: '12', note: '' }]);
  });

  it('reads XML item cards, including defaults for omitted attributes', () => {
    const { items } = readGrapevineFile(fixture('Artifacts and Devices.gex'));
    const claws = items.find((item) => item.name === 'Claws');
    expect(claws).toMatchObject({
      itemType: 'Device',
      itemSubtype: 'Enhancement',
      level: 2,
      bonus: 1,
      damageType: 'Lethal',
      damageAmount: 1,
      concealability: '',
      powers: 'Laws of Ascension Companion p. 136',
      lastModified: '2002-11-19T23:54:34.000Z',
    });
    // <trait name="Technocracy"/> has no val attribute; Grapevine defaults it to 1.
    expect(claws?.availability.traits).toEqual([{ name: 'Technocracy', value: '1', note: '' }]);
    expect(claws?.negativeTraits.negative).toBe(true);
  });

  it('reads XML rote cards', () => {
    const { rotes } = readGrapevineFile(fixture('Rotes.gex'));
    expect(rotes[0]).toMatchObject({
      name: 'Access This',
      level: 2,
      duration: 'One Scene or Hour',
      description: 'Laws of Ascension Companion p. 137',
    });
    expect(rotes[0]?.spheres.traits).toEqual([
      { name: 'Correspondence: Initiate', value: '3', note: 'basic' },
      { name: 'Forces: Initiate', value: '3', note: 'basic' },
    ]);
  });

  it('normalises Windows line endings in long text', () => {
    const { rotes } = readGrapevineFile(fixture('New Game Items.gex'));
    expect(rotes[0]?.description).toContain('Follow these instructions');
    expect(rotes[0]?.description).not.toContain('\r');
  });
});
