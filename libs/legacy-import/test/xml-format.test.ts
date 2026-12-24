import { describe, expect, it } from 'vitest';
import {
  GrapevineFormatError,
  parseVbDate,
  readGrapevineFile,
  type ChangelingCharacter,
  type MummyCharacter,
  type VampireCharacter,
  type WraithCharacter,
} from '../src/index.ts';

const xml = (body: string) => new TextEncoder().encode(`<?xml version="1.0"?>\r\n${body}`);

/** A game file shaped like Grapevine's SaveGameXML output. */
const GAME = `<grapevine version="3" chronicle="Sable &amp; Harbor" usualtime="Saturdays" extendedhealth="no" menupath="Grapevine Menus.gvm" size="4">
  <usualplace><![CDATA[Harbor Hall]]></usualplace>
  <description><![CDATA[Line one\r\nLine two]]></description>
  <!-- A comment Grapevine would skip -->
  <calendar lastmodified="1/2/2024">
    <game date="2/3/2024" time="7:00 PM"><place><![CDATA[Harbor Hall]]></place></game>
  </calendar>
  <award use="PP" name="Costume" change="1" reason="Great costume"/>
  <player name="Mara Vale" id="P-1" status="Active" lastmodified="1/5/2024 9:30:00 PM">
    <experience unspent="2" earned="10"/>
    <notes><![CDATA[Prefers email]]></notes>
  </player>
  <vampire name="Evelyn Thorne" clan="Greybrook" generation="11" blood="15" tempblood="8" willpower="10"
           path="Humanity" pathtraits="6" player="Mara Vale" status="Active" startdate="7/12/2023" npc="no"
           physicalmax="12">
    <experience unspent="3" earned="18">
      <entry date="8/9/2023" change="5" type="0" reason="Story attendance" earned="5" unspent="5"/>
    </experience>
    <traitlist name="Physical" abc="yes" display="1">
      <trait name="Quick" val="2"/>
      <trait name="Hardy"/>
      <trait name=""/>
    </traitlist>
    <traitlist name="Beast Traits" abc="yes"><trait name="Feral"/></traitlist>
    <traitlist name="Disciplines" abc="no" display="5">
      <trait name="Veil: Fade from Sight" val="3" note="basic"/>
    </traitlist>
    <boon type="Minor" partner="The Harbormaster" owed="yes" date="10/1/2023">
      <description><![CDATA[Ferry passage]]></description>
    </boon>
    <notes><![CDATA[Keeps a second kit.]]></notes>
  </vampire>
  <wraith name="Grey Lady" ethnos="Spectre" angst="4" tempangst="2" pathos="5"/>
  <mummy name="Neferet" type="Sefekhi" sekhem="3"/>
  <changeling name="Bramble" seelie="Paladin" unseelie="Rogue" glamour="4">
    <oaths><![CDATA[Oath of the Clasped Hands]]></oaths>
  </changeling>
  <unknownthing name="Ignored"/>
</grapevine>`;

describe('XML game files', () => {
  const file = readGrapevineFile(xml(GAME));

  it('recognises a game file and reads chronicle settings with defaults', () => {
    expect(file.kind).toBe('game');
    expect(file.version).toBe(3);
    expect(file.chronicle).toMatchObject({
      title: 'Sable & Harbor',
      usualTime: 'Saturdays',
      usualPlace: 'Harbor Hall',
      description: 'Line one\nLine two',
      extendedHealth: false,
      enforceHistory: true, // omitted, Grapevine's default
      stCommentStart: '[ST]',
      menuFile: 'Grapevine Menus.gvm',
    });
  });

  it('reads calendar, awards and players', () => {
    expect(file.calendar).toEqual({
      lastModified: '2024-01-02T00:00:00.000Z',
      entries: [{ date: '2024-02-03T00:00:00.000Z', time: '7:00 PM', place: 'Harbor Hall', notes: '' }],
    });
    expect(file.experienceAwards[0]).toMatchObject({ isExperience: false, name: 'Costume', changeType: 'earned' });
    expect(file.players[0]).toMatchObject({
      name: 'Mara Vale',
      position: 'Player', // omitted, Grapevine's default
      lastModified: '2024-01-05T21:30:00.000Z',
      notes: 'Prefers email',
    });
  });

  it('reads a vampire, applying Grapevine defaults for omitted attributes', () => {
    const vampire = file.characters.find((c) => c.race === 'vampire') as VampireCharacter;
    expect(vampire).toMatchObject({
      name: 'Evelyn Thorne',
      clan: 'Greybrook',
      generation: 11,
      blood: { permanent: 15, temporary: 8 },
      willpower: { permanent: 10, temporary: 10 }, // no tempwillpower: same as permanent
      courage: { permanent: 0, temporary: 0 },
      auraBonus: '+0',
      startDate: '2023-07-12T00:00:00.000Z',
      isNpc: false,
      traitMaxes: { physical: 12, social: 12, mental: 12 },
      notes: 'Keeps a second kit.',
    });
    // Traits without a value count as 1; traits without a name are dropped.
    expect(vampire.physical.traits).toEqual([
      { name: 'Quick', value: '2', note: '' },
      { name: 'Hardy', value: '1', note: '' },
    ]);
    // Older files call the miscellaneous list "Beast Traits".
    expect(vampire.lists.miscellaneous?.traits[0]?.name).toBe('Feral');
    expect(vampire.lists.disciplines).toMatchObject({ alphabetized: false, display: 'noteOnly' });
    // Lists absent from the file are present and empty.
    expect(vampire.lists.rituals?.traits).toEqual([]);
    expect(vampire.mental.traits).toEqual([]);
    expect(vampire.boons).toEqual([
      {
        boonType: 'Minor',
        characterName: 'The Harbormaster',
        isOwed: true,
        date: '2023-10-01T00:00:00.000Z',
        description: 'Ferry passage',
      },
    ]);
    expect(vampire.experience.history[0]).toMatchObject({ changeType: 'earned', change: 5 });
  });

  it('reads other character types', () => {
    const wraith = file.characters.find((c) => c.race === 'wraith') as WraithCharacter;
    expect(wraith.ethnos).toBe('spectre');
    expect(wraith.angst).toEqual({ permanent: 4, temporary: 2 });
    expect(wraith.lists.health).toBeUndefined(); // wraiths have no health list

    const mummy = file.characters.find((c) => c.race === 'mummy') as MummyCharacter;
    expect(mummy.amenti).toBe('Sefekhi'); // older files call it "type"

    const changeling = file.characters.find((c) => c.race === 'changeling') as ChangelingCharacter;
    expect(changeling).toMatchObject({
      seelieLegacy: 'Paladin',
      unseelieLegacy: 'Rogue',
      oaths: 'Oath of the Clasped Hands',
    });
  });

  it('ignores elements Grapevine does not know', () => {
    expect(file.characters).toHaveLength(4);
  });
});

describe('XML exchange files and versions', () => {
  it('treats a file without chronicle settings as an exchange file', () => {
    const file = readGrapevineFile(xml('<grapevine version="2.397"><item name="Lantern"/></grapevine>'));
    expect(file.kind).toBe('exchange');
    expect(file.chronicle).toBeNull();
    expect(file.items[0]).toMatchObject({ name: 'Lantern', level: 0 });
  });

  it('lets the caller say which kind of file it is', () => {
    const file = readGrapevineFile(xml('<grapevine version="3"/>'), { xmlKind: 'game' });
    expect(file.kind).toBe('game');
  });

  it('infers trait maximums for files older than 2.397', () => {
    const file = readGrapevineFile(
      xml(`<grapevine version="2.396"><mortal name="Old">
        <traitlist name="Social"><trait name="Charming" val="14"/></traitlist>
      </mortal></grapevine>`),
    );
    expect(file.characters[0]?.traitMaxes).toEqual({ physical: 14, social: 14, mental: 14 });
  });

  it('reads numbers written with a decimal comma', () => {
    const file = readGrapevineFile(
      xml('<grapevine version="2,397"><werewolf name="Kaz" honor="3" temphonor="1,5"/></grapevine>'),
    );
    expect(file.version).toBe(2.397);
    expect(file.characters[0]).toMatchObject({ honor: { permanent: 3, temporary: 1.5 } });
  });

  it('unpacks renown from files older than 2.395', () => {
    const file = readGrapevineFile(
      xml('<grapevine version="2.39"><fera name="Ruh" honor="3.2" glory="1"/></grapevine>'),
    );
    expect(file.characters[0]).toMatchObject({
      honor: { permanent: 3, temporary: 2 },
      glory: { permanent: 1, temporary: 0 },
    });
  });

  it('reads plots, rumors and queries', () => {
    const file = readGrapevineFile(
      xml(`<grapevine version="3">
        <plot name="Plague" start="1/1/2024" narrator="Iris">
          <outline><![CDATA[A sickness spreads.]]></outline>
          <traitlist name="Key Characters"><trait name="Evelyn Thorne"/></traitlist>
          <development date="2/3/2024">
            <linklist><action date="2/3/2024" name="Evelyn Thorne" item="Medical"/></linklist>
            <event><![CDATA[First cases appear.]]></event>
          </development>
        </plot>
        <rumor title="Strange coughs" category="1" done="no">
          <query name="Everyone" table="characters" match="all">
            <clause field="race" comp="!==" find="Mortal"/>
          </query>
          <subrumor level="2"><body><![CDATA[People are coughing.]]></body></subrumor>
        </rumor>
      </grapevine>`),
    );
    expect(file.plots[0]).toMatchObject({ name: 'Plague', endDate: null, outline: 'A sickness spreads.' });
    expect(file.plots[0]?.cast?.traits[0]?.name).toBe('Evelyn Thorne');
    expect(file.plots[0]?.developments[0]).toEqual({
      date: '2024-02-03T00:00:00.000Z',
      effects: [{ kind: 'action', date: '2024-02-03T00:00:00.000Z', item: 'Evelyn Thorne', subitem: 'Medical' }],
      development: 'First cases appear.',
    });
    expect(file.rumors[0]).toMatchObject({ title: 'Strange coughs', category: 'influence' });
    expect(file.rumors[0]?.query).toMatchObject({ inventory: 1, matchAll: true });
    expect(file.rumors[0]?.query?.clauses[0]).toMatchObject({ key: 'race', comparison: 1, not: true });
    expect(file.rumors[0]?.levels).toEqual([{ level: 2, rumor: 'People are coughing.' }]);
  });
});

describe('XML text encodings', () => {
  const name = (bytes: Uint8Array) => readGrapevineFile(bytes).characters[0]?.name;
  const prefix = '<?xml version="1.0"?><grapevine version="3"><vampire name="';
  const suffix = '"/></grapevine>';

  it('reads Windows-1252, as Grapevine wrote it', () => {
    const ansi = Uint8Array.from([...prefix].map((c) => c.charCodeAt(0)).concat([0x52, 0x65, 0x6e, 0xe9, 0x92, 0x73], [...suffix].map((c) => c.charCodeAt(0))));
    expect(name(ansi)).toBe('René’s');
  });

  it('reads UTF-8 with and without a byte-order mark', () => {
    const utf8 = new TextEncoder().encode(`${prefix}Anna Kovač${suffix}`);
    expect(name(utf8)).toBe('Anna Kovač');
    expect(name(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8]))).toBe('Anna Kovač');
  });
});

describe('XML errors', () => {
  it.each([
    ['a non-Grapevine root', '<html></html>', /not a Grapevine game or exchange file/],
    ['an XML menu file', '<menus version="3"></menus>', /menu file/],
    ['an unterminated CDATA section', '<grapevine version="3"><notes><![CDATA[oops</grapevine>', /line 2: unterminated CDATA/],
    ['an unquoted attribute', '<grapevine version=3></grapevine>', /not quoted/],
    ['a newer version', '<grapevine version="4"></grapevine>', /newer Grapevine/],
  ])('rejects %s', (_label, body, message) => {
    expect(() => readGrapevineFile(xml(body))).toThrow(GrapevineFormatError);
    expect(() => readGrapevineFile(xml(body))).toThrow(message);
  });
});

describe('parseVbDate', () => {
  it.each([
    ['11/19/2002 10:17:11 PM', '2002-11-19T22:17:11.000Z'],
    ['11/19/2002', '2002-11-19T00:00:00.000Z'],
    ['12/1/2002 12:05:00 AM', '2002-12-01T00:05:00.000Z'],
    ['19/11/2002 22:17:11', '2002-11-19T22:17:11.000Z'], // day-first locale
    ['19.11.2002', '2002-11-19T00:00:00.000Z'],
    ['03.04.2005', '2005-04-03T00:00:00.000Z'], // dots mean day-first
    ['03/04/2005', '2005-03-04T00:00:00.000Z'], // ambiguous slashes read month-first
    ['2002-11-19', '2002-11-19T00:00:00.000Z'],
    ['1/2/99', '1999-01-02T00:00:00.000Z'],
    ['1/2/29', '2029-01-02T00:00:00.000Z'],
    ['March 14, 1999', '1999-03-14T00:00:00.000Z'],
    ['6:00:00 AM', '1899-12-30T06:00:00.000Z'], // time only: the OLE zero date
  ])('parses %s', (text, iso) => {
    expect(parseVbDate(text)).toBe(iso);
  });

  it.each(['', '   ', 'not a date', '2/30/2004', '13/13/2004', '12:00:00 AM'])(
    'returns null for %j',
    (text) => {
      expect(parseVbDate(text)).toBeNull();
    },
  );
});
