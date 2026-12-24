/**
 * Builds a binary exchange file for every Grapevine character type from the
 * field order of each VB6 class's `OutputToBinary` routine (copied below
 * from GV301Source/Code), then checks the reader consumes it exactly and puts
 * every value in the right place. Each value written is unique, so a reader
 * that is out of step with the writer fails loudly.
 */
import { describe, expect, it } from 'vitest';
import { readGrapevineFile, type Character } from '../src/index.ts';
import { emptyTail, exchangeHeader, type Vb6BinaryWriter } from './vb6-binary-writer.ts';

/** `s:` String, `n:` number, `*List` trait list, as written by OutputToBinary. */
const WRITERS: Record<string, { code: number; ops: string }> = {
  vampire: {
    code: 2,
    ops: 's:Name s:Nature s:Demeanor s:Clan s:Sect s:Coterie s:Sire n:Generation s:Title n:Blood n:TempBlood n:Willpower n:TempWillpower n:Conscience n:TempConscience n:SelfControl n:TempSelfControl n:Courage n:TempCourage s:Path n:PathTraits n:TempPathTraits s:Aura s:AuraBonus n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList StatusList AbilityList InfluenceList BackgroundList HealthList BondList MiscellaneousList DerangementList DisciplineList RitualList MeritList FlawList EquipmentList HangoutList Boons s:Biography s:Notes',
  },
  werewolf: {
    code: 3,
    ops: 's:Name s:Nature s:Demeanor s:Tribe s:Breed s:Auspice s:Rank s:Pack s:Totem s:Camp s:Position n:Notoriety n:Rage n:TempRage n:Gnosis n:TempGnosis n:Willpower n:TempWillpower n:Honor n:Glory n:Wisdom n:TempHonor n:TempGlory n:TempWisdom n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList FeatureList GiftList RiteList HonorList GloryList WisdomList MeritList FlawList EquipmentList HangoutList s:Biography s:Notes',
  },
  mortal: {
    code: 4,
    ops: 's:Name s:Nature s:Demeanor s:Motivation s:Association s:Regnant s:Title n:Willpower n:TempWillpower n:Humanity n:TempHumanity n:Conscience n:TempConscience n:SelfControl n:TempSelfControl n:Courage n:TempCourage n:Blood n:TempBlood n:TrueFaith n:TempTrueFaith n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList HumanityList DerangementList NuminaList MeritList FlawList EquipmentList HangoutList s:Other s:Biography s:Notes',
  },
  changeling: {
    code: 5,
    ops: 's:Name s:SeelieLegacy s:UnseelieLegacy s:Court s:Kith s:Seeming s:House s:Threshold s:Title n:Glamour n:TempGlamour n:Banality n:TempBanality n:Willpower n:TempWillpower n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList StatusList ArtList RealmList MeritList FlawList EquipmentList HangoutList s:Oaths s:Biography s:Notes',
  },
  wraith: {
    code: 6,
    ops: 's:Name n:Ethnos s:Nature s:Demeanor s:Guild s:Faction s:Legion s:Rank n:Pathos n:TempPathos n:Corpus n:TempCorpus n:Willpower n:TempWillpower s:ShadowArchetype s:ShadowPlayer n:Angst n:TempAngst n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList BackgroundList StatusList InfluenceList s:Passions s:Fetters s:Life s:Death s:Haunt s:Regret ArcanoiList MeritList FlawList EquipmentList HangoutList s:DarkPassions ThornList s:Notes',
  },
  mage: {
    code: 7,
    ops: 's:Name s:Nature s:Demeanor s:Essence s:Tradition s:Faction s:Cabal s:Rank n:Willpower n:TempWillpower n:Arete n:TempArete n:Quintessence n:TempQuintessence n:Paradox n:TempParadox n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList ResonanceList ReputationList SphereList RoteList MeritList FlawList EquipmentList HangoutList s:Foci s:Biography s:Notes',
  },
  fera: {
    code: 8,
    ops: 's:Name s:Nature s:Demeanor s:Fera s:Breed s:Auspice s:Rank s:Pack s:Totem s:Position n:Notoriety n:Rage n:TempRage n:Gnosis n:TempGnosis n:Willpower n:TempWillpower n:Honor n:Glory n:Wisdom n:TempHonor n:TempGlory n:TempWisdom n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList FeatureList GiftList RiteList HonorList GloryList WisdomList MeritList FlawList EquipmentList HangoutList s:Biography s:Notes',
  },
  various: {
    code: 9,
    ops: 's:Name s:Nature s:Demeanor s:Class s:Subclass s:Affinity s:Plane s:Brood n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience TemperList PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList PowerList EquipmentList HangoutList s:Other s:Biography s:Notes',
  },
  mummy: {
    code: 10,
    ops: 's:Name s:Amenti s:Nature s:Demeanor n:Willpower n:TempWillpower n:Sekhem n:TempSekhem n:Balance n:TempBalance n:Memory n:TempMemory n:Integrity n:TempIntegrity n:Joy n:TempJoy n:Ba n:TempBa n:Ka n:TempKa n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList HumanityList StatusList BackgroundList HealthList HekauList SpellList RitualList MeritList FlawList EquipmentList HangoutList s:Inheritance s:Biography s:Notes',
  },
  kueiJin: {
    code: 11,
    ops: 's:Name s:Nature s:Demeanor s:Dharma s:Balance s:Direction s:Station s:PoArchetype n:Hun n:TempHun n:Po n:TempPo n:YinChi n:TempYinChi n:YangChi n:TempYangChi n:DemonChi n:TempDemonChi n:DharmaTraits n:TempDharmaTraits n:Willpower n:TempWillpower n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList StatusList AbilityList InfluenceList BackgroundList HealthList GuanxiList DisciplineList RiteList MeritList FlawList EquipmentList HangoutList s:Biography s:Notes',
  },
  hunter: {
    code: 12,
    ops: 's:Name s:Creed s:Nature s:Demeanor s:Camp s:Handle n:Conviction n:TempConviction n:Willpower n:TempWillpower n:Mercy n:TempMercy n:Vision n:TempVision n:Zeal n:TempZeal n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList DerangementList EdgeList MeritList FlawList EquipmentList HangoutList s:Biography s:Notes',
  },
  demon: {
    code: 13,
    ops: 's:Name s:House s:Faction s:Nature s:Demeanor n:Torment n:TempTorment n:Faith n:TempFaith n:Willpower n:TempWillpower n:Conscience n:TempConscience n:Conviction n:TempConviction n:Courage n:TempCourage n:PhysicalMax n:SocialMax n:MentalMax s:Player s:Status s:ID n:StartDate s:Narrator n:IsNPC n:LastModified Experience PhysicalList SocialList MentalList PhysicalNegList SocialNegList MentalNegList AbilityList InfluenceList BackgroundList HealthList LoreList VisageList MeritList FlawList EquipmentList HangoutList s:Biography s:Notes',
  },
};

/** VB6 list variable to its key in the model. */
const LIST_KEYS: Record<string, string> = {
  PhysicalList: 'physical',
  SocialList: 'social',
  MentalList: 'mental',
  PhysicalNegList: 'physicalNegative',
  SocialNegList: 'socialNegative',
  MentalNegList: 'mentalNegative',
  StatusList: 'lists.status',
  AbilityList: 'lists.abilities',
  InfluenceList: 'lists.influences',
  BackgroundList: 'lists.backgrounds',
  HealthList: 'lists.health',
  BondList: 'lists.bloodBonds',
  MiscellaneousList: 'lists.miscellaneous',
  DerangementList: 'lists.derangements',
  DisciplineList: 'lists.disciplines',
  RitualList: 'lists.rituals',
  MeritList: 'lists.merits',
  FlawList: 'lists.flaws',
  EquipmentList: 'lists.equipment',
  HangoutList: 'lists.hangouts',
  FeatureList: 'lists.features',
  GiftList: 'lists.gifts',
  RiteList: 'lists.rites',
  HonorList: 'lists.honor',
  GloryList: 'lists.glory',
  WisdomList: 'lists.wisdom',
  ResonanceList: 'lists.resonance',
  ReputationList: 'lists.reputation',
  SphereList: 'lists.spheres',
  RoteList: 'lists.rotes',
  ArtList: 'lists.arts',
  RealmList: 'lists.realms',
  ArcanoiList: 'lists.arcanoi',
  ThornList: 'lists.thorns',
  HumanityList: 'lists.humanity',
  NuminaList: 'lists.numina',
  HekauList: 'lists.hekau',
  SpellList: 'lists.spells',
  GuanxiList: 'lists.guanxi',
  EdgeList: 'lists.edges',
  LoreList: 'lists.lore',
  VisageList: 'lists.visage',
  TemperList: 'lists.tempers',
  PowerList: 'lists.powers',
};

/** VB6 field names whose model name is not simply camelCase. */
const FIELD_PATHS: Record<string, string> = {
  ID: 'id',
  IsNPC: 'isNpc',
  Tribe: 'tribe',
  PhysicalMax: 'traitMaxes.physical',
  SocialMax: 'traitMaxes.social',
  MentalMax: 'traitMaxes.mental',
};

const camel = (name: string) => name[0]!.toLowerCase() + name.slice(1);

function get(object: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown>)?.[key], object);
}

interface Expectation {
  path: string;
  value: unknown;
}

/** Write one character from its op list, recording what each field should read as. */
function writeCharacter(writer: Vb6BinaryWriter, race: string, ops: string): Expectation[] {
  const expected: Expectation[] = [];
  const tokens = ops.split(' ');
  const hasTemp = (name: string) => tokens.includes(`n:Temp${name}`);
  let counter = 1;

  for (const token of tokens) {
    if (token.startsWith('s:')) {
      const name = token.slice(2);
      const value = `${race}:${name}`;
      writer.string(value);
      expected.push({ path: FIELD_PATHS[name] ?? camel(name), value });
    } else if (token.startsWith('n:')) {
      const name = token.slice(2);
      if (name === 'StartDate') {
        writer.date(2001, 2, 3);
        expected.push({ path: 'startDate', value: '2001-02-03T00:00:00.000Z' });
      } else if (name === 'LastModified') {
        writer.date(2004, 5, 6);
        expected.push({ path: 'lastModified', value: '2004-05-06T00:00:00.000Z' });
      } else if (name === 'IsNPC') {
        writer.bool(true);
        expected.push({ path: 'isNpc', value: true });
      } else if (name === 'Ethnos') {
        writer.int32(2);
        expected.push({ path: 'ethnos', value: 'spectre' });
      } else if (name.startsWith('Temp')) {
        const base = camel(name.slice(4));
        const value = counter++;
        if (['TempHonor', 'TempGlory', 'TempWisdom'].includes(name)) {
          writer.single(value + 0.5); // temporary renown is a Single
          expected.push({ path: `${base}.temporary`, value: value + 0.5 });
        } else {
          writer.int16(value);
          expected.push({ path: `${base}.temporary`, value });
        }
      } else {
        const value = counter++;
        writer.int16(value);
        const path = FIELD_PATHS[name] ?? camel(name);
        expected.push({ path: hasTemp(name) ? `${path}.permanent` : path, value });
      }
    } else if (token === 'Experience') {
      writer.experience(7.5, 30);
      expected.push({ path: 'experience.unspent', value: 7.5 }, { path: 'experience.earned', value: 30 });
    } else if (token === 'Boons') {
      writer.int16(1).string('Major').string('Prince Aurel').bool(true).date(2002, 1, 1).string('Saved a life');
      expected.push({ path: 'boons.0.characterName', value: 'Prince Aurel' }, { path: 'boons.0.isOwed', value: true });
    } else {
      const key = LIST_KEYS[token];
      if (!key) throw new Error(`No model key for ${token}`);
      writer.traitList(token, [[`${token} trait`, '2', 'note']]);
      expected.push({ path: `${key}.traits.0.name`, value: `${token} trait` });
    }
  }
  return expected;
}

describe('every character type, as written by Grapevine 3', () => {
  for (const [race, { code, ops }] of Object.entries(WRITERS)) {
    it(`reads a ${race} field by field`, () => {
      const writer = exchangeHeader(3).int16(0).int16(1).int16(code);
      const expected = writeCharacter(writer, race, ops);
      emptyTail(writer);

      const file = readGrapevineFile(writer.bytes());
      expect(file.characters).toHaveLength(1);
      const character = file.characters[0] as Character;
      expect(character.race).toBe(race);
      for (const { path, value } of expected) {
        expect(get(character, path), path).toEqual(value);
      }
    });
  }

  it('reads several characters of different types in one file', () => {
    const writer = exchangeHeader(3).int16(0).int16(3);
    for (const race of ['demon', 'vampire', 'wraith']) {
      writer.int16(WRITERS[race]!.code);
      writeCharacter(writer, race, WRITERS[race]!.ops);
    }
    emptyTail(writer);

    const file = readGrapevineFile(writer.bytes());
    expect(file.characters.map((c) => [c.race, c.name])).toEqual([
      ['demon', 'demon:Name'],
      ['vampire', 'vampire:Name'],
      ['wraith', 'wraith:Name'],
    ]);
  });
});
