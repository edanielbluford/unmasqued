import { describe, expect, it } from 'vitest';
import {
  GrapevineFormatError,
  detectGrapevineFormat,
  oleDateToIso,
  readGrapevineFile,
  type VampireCharacter,
  type WerewolfCharacter,
} from '../src/index.ts';
import { Vb6BinaryWriter, emptyTail, exchangeHeader } from './vb6-binary-writer.ts';

const empty = (w: Vb6BinaryWriter, name: string) => w.traitList(name);

/** The trait lists a pre-2.397 vampire stores, in order. */
function oldVampireLists(w: Vb6BinaryWriter) {
  w.traitList('Physical', [['Quick', '13', '']]);
  for (const name of ['Social', 'Mental', 'Negative Physical', 'Negative Social', 'Negative Mental']) {
    empty(w, name);
  }
  for (const name of [
    'Status', 'Abilities', 'Influences', 'Backgrounds', 'Health Levels', 'Bonds',
    'Miscellaneous', 'Derangements', 'Disciplines', 'Rituals', 'Merits', 'Flaws', 'Equipment',
  ]) {
    empty(w, name);
  }
}

describe('older binary data versions', () => {
  it('reads a 2.396 vampire: flat tempers, text start date, inferred trait maximums', () => {
    const w = exchangeHeader(2.396).int16(0).int16(1).int16(2);
    w.string('Old Blood').string('Survivor').string('Bravo').string('Brujah').string('Camarilla');
    w.string('The Pack'); // coterie (2.395+); no sire before 2.399
    w.int16(12).string('Whelp'); // generation, title
    w.int16(10).int16(5).int16(3).int16(4).int16(2); // blood, willpower, conscience, self-control, courage
    w.string('Humanity').int16(6); // path, path traits
    w.string('Sam').string('Active').string('V-1');
    w.string('3/14/1999'); // start date as free text before 2.397
    w.string('Ana').bool(false).date(2000, 1, 2);
    w.experience(1, 5);
    oldVampireLists(w);
    empty(w, 'Locations'); // hangouts (2.395+)
    w.string('Old notes'); // no boons (2.399+) or biography (2.397+)
    emptyTail(w);

    const file = readGrapevineFile(w.bytes());
    const vampire = file.characters[0] as VampireCharacter;
    expect(file.version).toBe(2.396);
    expect(vampire).toMatchObject({
      name: 'Old Blood',
      coterie: 'The Pack',
      sire: '',
      generation: 12,
      blood: { permanent: 10, temporary: 10 },
      courage: { permanent: 2, temporary: 2 },
      pathTraits: { permanent: 6, temporary: 6 },
      aura: '',
      boons: [],
      startDate: '1999-03-14T00:00:00.000Z',
      biography: '',
      notes: 'Old notes',
    });
    // No stored maximums: Grapevine raised them to the largest attribute count.
    expect(vampire.traitMaxes).toEqual({ physical: 13, social: 13, mental: 13 });
  });

  it('reads a 2.39 werewolf with packed renown and no calendar section', () => {
    const w = new Vb6BinaryWriter().string('GVBE').double(2.39); // no settings before 2.395
    w.int16(0).int16(1).int16(3);
    for (const value of ['Grey', 'Judge', 'Rebel', 'Silver Fangs', 'Homid', 'Philodox', 'Adren', 'Moon Pack', 'Falcon', 'Camp', 'Warder']) {
      w.string(value);
    }
    w.int16(1); // notoriety
    w.int16(5).int16(3).int16(6); // rage, gnosis, willpower
    w.single(3.2).single(1).single(4.5); // honor, glory, wisdom as permanent + temporary/10
    w.string('Kim').string('Active').string('').string('').string('').bool(false).date(1999, 9, 9);
    w.experience(0, 0);
    for (const name of [
      'Physical', 'Social', 'Mental', 'Negative Physical', 'Negative Social', 'Negative Mental',
      'Abilities', 'Influences', 'Backgrounds', 'Health Levels', 'Features', 'Gifts', 'Rites',
      'Honor', 'Glory', 'Wisdom', 'Merits', 'Flaws', 'Equipment',
    ]) {
      empty(w, name); // no hangouts before 2.395
    }
    w.string('');
    emptyTail(w);

    const werewolf = readGrapevineFile(w.bytes()).characters[0] as WerewolfCharacter;
    expect(werewolf).toMatchObject({
      tribe: 'Silver Fangs',
      position: 'Warder',
      honor: { permanent: 3, temporary: 2 },
      glory: { permanent: 1, temporary: 0 },
      wisdom: { permanent: 4, temporary: 5 },
      startDate: null,
      traitMaxes: { physical: 11, social: 11, mental: 11 },
    });
    expect(werewolf.lists.hangouts).toBeUndefined();
  });
});

describe('binary game files', () => {
  it('reads chronicle settings and every game section', () => {
    const w = new Vb6BinaryWriter().string('GVBG').double(3).int16(6);
    w.string('Sable Harbor').string('https://example.test').string('st@example.test').string('555-0100');
    w.string('Saturdays 7pm').string('Harbor Hall').string('A port city chronicle.');
    w.bool(true).bool(false); // extended health, enforce history
    w.string('[ST]').string('[/ST]').bool(true).string('Random'); // 2.397+, 2.399+
    w.string('Grapevine Menus.gvm');
    // Calendar
    w.date(2024, 1, 1).int16(1).date(2024, 2, 3).string('7:00 PM').string('Harbor Hall').string('Opening night');
    // XP awards and templates (2.397+)
    w.int16(1).bool(true).string('Attendance').int32(0).single(5).string('Attended a game');
    w.int16(1).string('Sheet').bool(true).string('sheet.txt').string('sheet.rtf').string('sheet.html');
    // Action/plot/rumor settings (2.396+)
    w.int16(3).bool(true).bool(true);
    for (let i = 0; i < 8; i++) w.bool(i % 2 === 0);
    w.traitList('Backgrounds', [['Allies', '1', '']]).traitList('Actions', [['Influence', '2', '']]);
    // Players
    w.int16(1).string('Mara Vale').string('P-1').string('mara@example.test').string('555-0101');
    w.string('Player').string('Active').date(2024, 1, 5).experience(2, 10).string('1 Dock St').string('Prefers email');
    // Characters
    w.int16(0);
    // Queries
    w.int16(1).string('Vampires').int32(1).bool(true).string('Name').bool(false).date(2024, 1, 1);
    w.int16(1).string('Race').int32(1).bool(false).string('Vampire').double(0);
    // Items, rotes
    w.int16(0).int16(0);
    // Locations
    w.int16(1).string('Elysium').string('Haven').int16(3).string('Prince').string('Invite only');
    w.string('Toreador').string('Raven').int16(8).int16(2).int16(5);
    w.traitList('Links', [['Docks', '1', '']]);
    w.string('Uptown').string('Marble halls').string('Guards').string('Calm').string('Neutral ground').date(2024, 1, 6);
    // Actions
    w.int16(1).date(2024, 2, 3).string('Evelyn Thorne').bool(false).date(2024, 2, 4);
    w.int16(1).string('Medical').int16(2).int16(1).int16(3).int16(0);
    w.int16(1).int32(2).date(2024, 2, 3).string('Plague').string('');
    w.string('Investigate the clinic').string('Found records');
    // Plots
    w.int16(1).string('Plague').date(2024, 1, 1).double(0).string('Iris'); // end date 0: none
    w.date(2024, 2, 1).string('A sickness spreads.').traitList('Key Characters');
    w.int16(1).date(2024, 2, 3).int16(0).string('First cases appear.');
    // Rumors (no MultiKey, so a query follows)
    w.int16(1).string('Strange coughs').date(2024, 2, 3).int32(1).string('').string('').bool(false).date(2024, 2, 3);
    w.string('Everyone').int32(1).bool(true).string('').bool(false).date(2024, 2, 3).int16(0);
    w.int16(1).int16(1).string('People are coughing.');

    const file = readGrapevineFile(w.bytes());
    expect(file.kind).toBe('game');
    expect(file.chronicle).toMatchObject({
      title: 'Sable Harbor',
      usualPlace: 'Harbor Hall',
      extendedHealth: true,
      enforceHistory: false,
      linkTraitMaxes: true,
      randomTraits: 'Random',
      menuFile: 'Grapevine Menus.gvm',
    });
    expect(file.calendar?.entries).toEqual([
      { date: '2024-02-03T00:00:00.000Z', time: '7:00 PM', place: 'Harbor Hall', notes: 'Opening night' },
    ]);
    expect(file.experienceAwards[0]).toEqual({
      isExperience: true,
      name: 'Attendance',
      changeType: 'earned',
      change: 5,
      reason: 'Attended a game',
    });
    expect(file.templates[0]?.htmlFile).toBe('sheet.html');
    expect(file.aprSettings).toMatchObject({ personalActions: 3, carryUnused: true, publicRumors: true });
    expect(file.aprSettings?.actionsPerLevel.traits[0]?.name).toBe('Influence');
    expect(file.players[0]).toMatchObject({ name: 'Mara Vale', notes: 'Prefers email' });
    expect(file.players[0]?.playerPoints.earned).toBe(10);
    expect(file.queries[0]?.clauses[0]).toEqual({
      key: 'Race',
      comparison: 1,
      not: false,
      find: 'Vampire',
      number: 0,
    });
    expect(file.locations[0]).toMatchObject({ name: 'Elysium', access: 'Invite only', gauntlet: 5, umbra: 'Calm' });
    expect(file.actions[0]?.subActions[0]).toMatchObject({ name: 'Medical', total: 3, result: 'Found records' });
    expect(file.actions[0]?.subActions[0]?.effects[0]).toMatchObject({ kind: 'plot', item: 'Plague' });
    expect(file.plots[0]).toMatchObject({ name: 'Plague', endDate: null, narrator: 'Iris' });
    expect(file.plots[0]?.developments[0]?.development).toBe('First cases appear.');
    expect(file.rumors[0]).toMatchObject({ title: 'Strange coughs', category: 'influence' });
    expect(file.rumors[0]?.query?.name).toBe('Everyone');
    expect(file.rumors[0]?.levels).toEqual([{ level: 1, rumor: 'People are coughing.' }]);
  });
});

describe('format detection and errors', () => {
  it('detects formats from the first bytes', () => {
    const header = (tag: string) => new Vb6BinaryWriter().string(tag).double(3).bytes();
    expect(detectGrapevineFormat(header('GVBG'))).toEqual({ kind: 'game', encoding: 'binary' });
    expect(detectGrapevineFormat(header('GVBE'))).toEqual({ kind: 'exchange', encoding: 'binary' });
    expect(detectGrapevineFormat(header('GVBM'))).toEqual({ kind: 'menu', encoding: 'binary' });
    const text = (s: string) => new TextEncoder().encode(s);
    expect(detectGrapevineFormat(text('<?xml version="1.0"?>')).encoding).toBe('xml');
    expect(detectGrapevineFormat(text('<-Grapevine 2.0 Game File / Format 1->')).kind).toBe('legacyText');
    expect(detectGrapevineFormat(text('hello')).kind).toBe('unknown');
  });

  it.each([
    ['a menu file', new Vb6BinaryWriter().string('GVBM').double(3).bytes(), /menu file/],
    ['a Grapevine 2.3 text file', new TextEncoder().encode('<-Exchange File / Grapevine 2.3 / Format 1 ->'), /2\.3 or earlier/],
    ['an unrelated file', new TextEncoder().encode('PK\u0003\u0004'), /not a Grapevine/],
    ['a newer data version', new Vb6BinaryWriter().string('GVBE').double(3.5).bytes(), /newer Grapevine/],
    ['a truncated file', exchangeHeader(3).int16(0).int16(1).int16(2).string('Cut off').bytes(), /Unexpected end of file/],
    ['an unknown character type', exchangeHeader(3).int16(0).int16(1).int16(42).bytes(), /Unknown character type code 42/],
  ])('rejects %s with a clear message', (_label, bytes, message) => {
    expect(() => readGrapevineFile(bytes)).toThrow(GrapevineFormatError);
    expect(() => readGrapevineFile(bytes)).toThrow(message);
  });

  it('rejects trailing bytes unless allowed', () => {
    const bytes = emptyTail(exchangeHeader(3).int16(0).int16(0)).int16(99).bytes();
    expect(() => readGrapevineFile(bytes)).toThrow(/2 unexpected bytes/);
    expect(readGrapevineFile(bytes, { allowTrailingData: true }).characters).toEqual([]);
  });

  it('accepts an ArrayBuffer as well as a Uint8Array', () => {
    const bytes = emptyTail(exchangeHeader(3).int16(0).int16(0)).bytes();
    expect(readGrapevineFile(bytes.buffer as ArrayBuffer).kind).toBe('exchange');
  });

  it('decodes Windows-1252 text', () => {
    const w = exchangeHeader(3).int16(1).string('Ren’ée €').string('').string('').string('');
    w.string('Player').string('Active').date(2020, 1, 1).experience(0, 0).string('').string('');
    const file = readGrapevineFile(emptyTail(w.int16(0)).bytes());
    expect(file.players[0]?.name).toBe('Ren’ée €');
  });
});

describe('oleDateToIso', () => {
  it('converts OLE Automation dates, treating 0 as no date', () => {
    expect(oleDateToIso(0)).toBeNull();
    expect(oleDateToIso(2)).toBe('1900-01-01T00:00:00.000Z');
    expect(oleDateToIso(39506.5)).toBe('2008-02-28T12:00:00.000Z');
    // Negative dates count days backwards but the time of day forwards.
    expect(oleDateToIso(-1.25)).toBe('1899-12-29T06:00:00.000Z');
  });
});
