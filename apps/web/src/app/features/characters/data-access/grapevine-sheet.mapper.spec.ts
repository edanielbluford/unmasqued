import { readGrapevineFile, type Character } from '@unmasqued/legacy-import';
import { formatDate, toCharacterSheet } from './grapevine-sheet.mapper';

function characterFromXml(body: string): Character {
  const file = readGrapevineFile(
    new TextEncoder().encode(`<?xml version="1.0"?><grapevine version="3">${body}</grapevine>`),
  );
  return file.characters[0]!;
}

const PRINTED = new Date('2026-12-16T12:00:00Z');

describe('toCharacterSheet', () => {
  it('maps a vampire onto the sheet sections', () => {
    const vampire = characterFromXml(`
      <vampire name="Luther" nature="Pedagogue" demeanor="Loner" clan="Ravnos" sect="Anarch"
               sire="Gideon" generation="10" blood="13" tempblood="9" willpower="4" conscience="2"
               selfcontrol="5" courage="3" path="Humanity" pathtraits="3" temppathtraits="2" player="Bill"
               status="Active" startdate="2/25/2008" lastmodified="9/27/2009 4:40:32 PM">
        <experience unspent="2" earned="49">
          <entry date="2/28/2008" change="4" type="4" reason="Purchased Disease Carrier." earned="0" unspent="4"/>
          <entry date="3/1/2008" change="3" type="3" reason="Bought Stealth." earned="0" unspent="1"/>
        </experience>
        <traitlist name="Physical"><trait name="Quick" val="4"/></traitlist>
        <traitlist name="Negative Social" negative="yes"><trait name="Untrustworthy" val="2"/></traitlist>
        <traitlist name="Abilities"><trait name="Animal Ken" val="3" note="Spec: Beasts"/></traitlist>
        <traitlist name="Disciplines" display="5">
          <trait name="Animalism: Feral Whispers" val="3" note="basic"/>
          <trait name="Animalism: Beckoning" val="3" note="basic"/>
          <trait name="Fortitude: Aegis" val="9" note="adv."/>
        </traitlist>
        <traitlist name="Equipment" atomic="yes"><trait name="Lockpicks"/></traitlist>
        <traitlist name="Derangements"><trait name="Paranoia" val="2"/></traitlist>
        <boon type="Minor" partner="The Prince" owed="yes"><description><![CDATA[Safe passage]]></description></boon>
        <biography><![CDATA[Born in Bucharest.]]></biography>
        <notes><![CDATA[Spikes the punch.]]></notes>
      </vampire>`);

    const sheet = toCharacterSheet(vampire, 'imported-luther', PRINTED);

    expect(sheet).toMatchObject({
      id: 'imported-luther',
      name: 'Luther',
      playerName: 'Bill',
      characterType: 'Vampire',
      concept: 'Ravnos · Anarch',
      status: 'Active',
      dates: { starting: 'February 25, 2008', lastModified: 'September 27, 2009', printed: 'December 16, 2026' },
      labels: { powers: 'Disciplines', rituals: 'Rituals', bonds: 'Blood bonds / Vinculum', boons: 'Boons' },
    });
    expect(sheet.identity).toContainEqual({ label: 'Generation', value: '10th' });
    expect(sheet.identity).toContainEqual({ label: 'Sire', value: 'Gideon' });
    expect(sheet.tracks).toEqual([
      { label: 'Blood', current: 9, maximum: 13 },
      { label: 'Willpower', current: 4, maximum: 4 },
    ]);
    expect(sheet.morality?.path).toBe('Humanity');
    expect(sheet.morality?.rating).toEqual({ current: 2, maximum: 10, permanent: 3 });
    expect(sheet.morality?.virtues).toContainEqual({ label: 'Self-control / Instinct', value: '5' });
    expect(sheet.traits.positive.physical).toEqual([{ name: 'Quick', rating: 4 }]);
    expect(sheet.traits.negative.social).toEqual([{ name: 'Untrustworthy', rating: 2 }]);
    expect(sheet.abilities).toEqual([{ name: 'Animal Ken (Spec: Beasts)', rating: 3 }]);
    expect(sheet.disciplines).toEqual([
      {
        name: 'Animalism',
        powers: [
          { name: 'Feral Whispers', level: 'basic' },
          { name: 'Beckoning', level: 'basic' },
        ],
      },
      { name: 'Fortitude', powers: [{ name: 'Aegis', level: 'adv.' }] },
    ]);
    expect(sheet.equipment).toEqual(['Lockpicks']);
    expect(sheet.derangements).toEqual(['Paranoia ×2']);
    expect(sheet.boons).toEqual(['Minor boon owed to The Prince: Safe passage']);
    expect(sheet.experience).toEqual({
      unspent: 2,
      earned: 49,
      history: [
        { date: 'February 28, 2008', change: '+4', reason: 'Purchased Disease Carrier.' },
        { date: 'March 1, 2008', change: '−3', reason: 'Bought Stealth.' },
      ],
    });
    expect(sheet.notes).toBe('Spikes the punch.\n\nBiography\nBorn in Bucharest.');
  });

  it('uses werewolf terms and hides vampire-only sections', () => {
    const werewolf = characterFromXml(`
      <werewolf name="Grey Fang" tribe="Silver Fangs" auspice="Philodox" rage="5" temprage="2"
                gnosis="3" willpower="6" honor="3" temphonor="1.5" npc="yes">
        <traitlist name="Gifts"><trait name="Truth of Gaia" note="basic"/><trait name="Persuasion"/></traitlist>
        <traitlist name="Rites"><trait name="Rite of Cleansing"/></traitlist>
        <traitlist name="Honor"><trait name="Loyal" val="2"/></traitlist>
      </werewolf>`);

    const sheet = toCharacterSheet(werewolf, 'imported-grey-fang', PRINTED);

    expect(sheet.characterType).toBe('Werewolf');
    expect(sheet.concept).toBe('Silver Fangs · Philodox');
    expect(sheet.playerName).toBe('Non-player character');
    expect(sheet.status).toBe('NPC');
    expect(sheet.labels).toEqual({ powers: 'Gifts', rituals: 'Rites', bonds: null, boons: null });
    expect(sheet.identity[0]).toEqual({ label: 'Tribe', value: 'Silver Fangs' });
    expect(sheet.tracks).toContainEqual({ label: 'Rage', current: 2, maximum: 5 });
    expect(sheet.tracks).toContainEqual({ label: 'Honor', current: 1.5, maximum: 3 });
    expect(sheet.morality).toBeNull();
    // Gifts without a "Group: Power" name are grouped under the section name.
    expect(sheet.disciplines).toEqual([
      {
        name: 'Gifts',
        powers: [
          { name: 'Truth of Gaia', level: 'basic' },
          { name: 'Persuasion', level: '×1' },
        ],
      },
    ]);
    expect(sheet.rituals).toEqual(['Rite of Cleansing']);
    expect(sheet.miscellaneousTraits).toEqual(['Honor: Loyal ×2']);
    expect(sheet.dates.starting).toBe('—');
  });

  it('shows a mortal’s Humanity as the morality rating', () => {
    const mortal = characterFromXml(`<mortal name="Robin" humanity="7" temphumanity="6" conscience="3"/>`);

    const sheet = toCharacterSheet(mortal, 'imported-robin', PRINTED);

    expect(sheet.morality).toMatchObject({ path: 'Humanity', rating: { current: 6, maximum: 10, permanent: 7 } });
    expect(sheet.tracks.map((t) => t.label)).not.toContain('Humanity');
  });

  it('names a vampire’s path “Morality” when the file leaves it blank', () => {
    const vampire = characterFromXml(`<vampire name="Nameless" pathtraits="4"/>`);

    expect(toCharacterSheet(vampire, 'imported-nameless', PRINTED).morality).toMatchObject({
      path: 'Morality',
      rating: { current: 4, maximum: 10, permanent: 4 },
    });
  });

  it('widens the morality scale for a rating above 10 rather than overflowing it', () => {
    const vampire = characterFromXml(`<vampire name="Saint" path="Humanity" pathtraits="12"/>`);

    expect(toCharacterSheet(vampire, 'imported-saint', PRINTED).morality?.rating).toEqual({
      current: 12,
      maximum: 12,
      permanent: 12,
    });
  });

  it('maps every Grapevine character type without errors', () => {
    const tags = ['vampire', 'werewolf', 'fera', 'mage', 'changeling', 'wraith', 'mortal', 'mummy', 'kueijin', 'hunter', 'demon', 'various'];
    for (const tag of tags) {
      const character = characterFromXml(`<${tag} name="Test ${tag}" willpower="3"/>`);
      const sheet = toCharacterSheet(character, `imported-${tag}`, PRINTED);
      expect(sheet.name).toBe(`Test ${tag}`);
      expect(sheet.characterType).not.toBe('');
      expect(sheet.labels.powers).not.toBe('');
    }
  });

  it('formats missing dates as a dash', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('2008-02-25T23:30:00.000Z')).toBe('February 25, 2008');
  });
});
