/**
 * Reader for Grapevine 3 binary game (`.gv3`) and exchange (`.gex`) files.
 *
 * Each `read*` function below is a port of the matching VB6
 * `InputFromBinary` routine in the Grapevine 3.01 source (GV301Source/Code),
 * and reads fields in exactly the same order. The binary format has no
 * length prefixes or section markers, so a reader that skips or misreads one
 * field corrupts everything after it; keep these functions in lockstep with
 * the VB6 code, including the `version` conditions.
 */

import { BinaryReader, GrapevineFormatError } from './binary-reader.ts';
import {
  CAUSE_EFFECT_KINDS,
  ETHNOS,
  EXPERIENCE_CHANGES,
  LIST_DISPLAYS,
  RACE_CODES,
  RUMOR_CATEGORIES,
  MAX_KNOWN_VERSION,
  atLeast,
  inferTraitMaxes,
} from './shared.ts';
import { parseVbDate } from './vb-values.ts';
import type {
  Action,
  AprSettings,
  Boon,
  Calendar,
  CauseEffect,
  ChangelingCharacter,
  Character,
  CharacterBase,
  ChronicleSettings,
  DemonCharacter,
  Experience,
  ExperienceAward,
  FeraCharacter,
  GrapevineFile,
  HunterCharacter,
  Item,
  KueiJinCharacter,
  Location,
  MageCharacter,
  MortalCharacter,
  MummyCharacter,
  Player,
  Plot,
  Query,
  Rote,
  Rumor,
  Temper,
  Template,
  TraitList,
  TraitListKey,
  VampireCharacter,
  VariousCharacter,
  WerewolfCharacter,
  WraithCharacter,
} from './model.ts';

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

/** Read `count` entries, where the count is an Integer before them. */
function readMany<T>(r: BinaryReader, what: string, readOne: () => T): T[] {
  const count = r.count(what);
  const result: T[] = [];
  for (let i = 0; i < count; i++) {
    result.push(readOne());
  }
  return result;
}

/** LinkedTraitList.InputFromBinary */
function readTraitList(r: BinaryReader): TraitList {
  const name = r.string();
  const alphabetized = r.bool();
  const atomic = r.bool();
  const negative = r.bool();
  const display = LIST_DISPLAYS[r.int32()] ?? 'unknown';
  const traits = readMany(r, 'trait', () => ({
    name: r.string(),
    value: r.string(),
    note: r.string(),
  }));
  return { name, alphabetized, atomic, negative, display, traits };
}

/** ExperienceClass.InputFromBinary (with ExperienceHistoryNode). */
function readExperience(r: BinaryReader): Experience {
  const unspent = r.single();
  const earned = r.single();
  const history = readMany(r, 'experience history', () => ({
    date: r.date(),
    change: r.single(),
    changeType: EXPERIENCE_CHANGES[r.int32()] ?? 'unknown',
    reason: r.string(),
    earned: r.single(),
    unspent: r.single(),
  }));
  return { unspent, earned, history };
}

/** CauseEffectList.InputFromBinary */
function readCauseEffects(r: BinaryReader): CauseEffect[] {
  return readMany(r, 'cause/effect', () => ({
    kind: CAUSE_EFFECT_KINDS[r.int32()] ?? 'unknown',
    date: r.date(),
    item: r.string(),
    subitem: r.string(),
  }));
}

/**
 * Read a permanent/temporary pair. Since 2.397 both are stored; earlier files
 * stored only the permanent value and Grapevine copied it to the temporary.
 */
function readTemper(r: BinaryReader, version: number): Temper {
  const permanent = r.int16();
  const temporary = atLeast(version, 2.397) ? r.int16() : permanent;
  return { permanent, temporary };
}

/** Read several tempers that are stored interleaved (2.397+) or flat (older). */
function readTempers<K extends string>(
  r: BinaryReader,
  version: number,
  keys: readonly K[],
): Record<K, Temper> {
  const result = {} as Record<K, Temper>;
  if (atLeast(version, 2.397)) {
    for (const key of keys) {
      result[key] = { permanent: r.int16(), temporary: r.int16() };
    }
  } else {
    for (const key of keys) {
      const value = r.int16();
      result[key] = { permanent: value, temporary: value };
    }
  }
  return result;
}

/**
 * Werewolf and Fera renown. Since 2.395, permanent renown is an Integer and
 * temporary renown a Single. Earlier files packed both into one Single as
 * `permanent + temporary / 10`.
 */
function readRenown(r: BinaryReader, version: number): Record<'honor' | 'glory' | 'wisdom', Temper> {
  if (atLeast(version, 2.395)) {
    const honor = r.int16();
    const glory = r.int16();
    const wisdom = r.int16();
    return {
      honor: { permanent: honor, temporary: r.single() },
      glory: { permanent: glory, temporary: r.single() },
      wisdom: { permanent: wisdom, temporary: r.single() },
    };
  }
  const unpack = (packed: number): Temper => {
    const permanent = Math.floor(packed);
    return { permanent, temporary: Math.round((packed - permanent) * 100) / 10 };
  };
  return { honor: unpack(r.single()), glory: unpack(r.single()), wisdom: unpack(r.single()) };
}

/** Physical/Social/Mental maximums; stored from 2.397 on. */
function readTraitMaxes(r: BinaryReader): CharacterBase['traitMaxes'] {
  return { physical: r.int16(), social: r.int16(), mental: r.int16() };
}

/**
 * The block every character type stores between its type-specific header and
 * its trait lists: Player, Status, ID, StartDate, Narrator, IsNPC,
 * LastModified, then Experience.
 */
function readRecordFields(r: BinaryReader, version: number) {
  const player = r.string();
  const status = r.string();
  const id = r.string();
  let startDate: string | null;
  if (atLeast(version, 2.397)) {
    startDate = r.date();
  } else {
    // Before 2.397 the start date was free text.
    startDate = parseVbDate(r.string());
  }
  const narrator = r.string();
  const isNpc = r.bool();
  const lastModified = r.date();
  const experience = readExperience(r);
  return { player, status, id, startDate, narrator, isNpc, lastModified, experience };
}

/** The six attribute lists, which every type stores in the same order. */
function readAttributeLists(r: BinaryReader) {
  return {
    physical: readTraitList(r),
    social: readTraitList(r),
    mental: readTraitList(r),
    physicalNegative: readTraitList(r),
    socialNegative: readTraitList(r),
    mentalNegative: readTraitList(r),
  };
}

/** Read trait lists in file order, keyed by their role on the sheet. */
function readNamedLists(r: BinaryReader, keys: readonly TraitListKey[]) {
  const lists: Partial<Record<TraitListKey, TraitList>> = {};
  for (const key of keys) {
    lists[key] = readTraitList(r);
  }
  return lists;
}

/** Biography (2.397+) and Notes, which close every character record. */
function readClosingText(r: BinaryReader, version: number) {
  const biography = atLeast(version, 2.397) ? r.string() : '';
  const notes = r.string();
  return { biography, notes };
}

type Header<T extends Character> = Omit<
  T,
  keyof CharacterBase | 'race'
>;

/**
 * Assemble a character from its parts. `traitMaxes` is null when the file
 * predates stored maximums, in which case they are inferred like Grapevine did.
 */
function buildCharacter<T extends Character>(
  race: T['race'],
  name: string,
  header: Header<T>,
  traitMaxes: CharacterBase['traitMaxes'] | null,
  record: ReturnType<typeof readRecordFields>,
  attributes: ReturnType<typeof readAttributeLists>,
  lists: CharacterBase['lists'],
  closing: { biography: string; notes: string },
): T {
  return {
    race,
    name,
    ...header,
    ...record,
    traitMaxes: traitMaxes ?? inferTraitMaxes(attributes),
    ...attributes,
    lists,
    ...closing,
  } as T;
}

/** Hangouts were added to most character types in 2.395. */
const hangoutsIf = (version: number): TraitListKey[] =>
  atLeast(version, 2.395) ? ['hangouts'] : [];

// ---------------------------------------------------------------------------
// Character types
// ---------------------------------------------------------------------------

/** BoonClass.InputFromBinary */
function readBoon(r: BinaryReader): Boon {
  return {
    boonType: r.string(),
    characterName: r.string(),
    isOwed: r.bool(),
    date: r.date(),
    description: r.string(),
  };
}

/** VampireClass.InputFromBinary */
function readVampire(r: BinaryReader, v: number): VampireCharacter {
  const name = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const clan = r.string();
  const sect = r.string();
  const coterie = atLeast(v, 2.395) ? r.string() : '';
  const sire = atLeast(v, 2.399) ? r.string() : '';
  const generation = r.int16();
  const title = r.string();

  const { blood, willpower, conscience, selfControl, courage } = readTempers(r, v, [
    'blood',
    'willpower',
    'conscience',
    'selfControl',
    'courage',
  ]);
  const path = r.string();
  const pathTraits = readTemper(r, v);
  let aura = '';
  let auraBonus = '';
  let traitMaxes: CharacterBase['traitMaxes'] | null = null;
  if (atLeast(v, 2.397)) {
    if (atLeast(v, 2.399)) {
      aura = r.string();
      auraBonus = r.string();
    }
    traitMaxes = readTraitMaxes(r);
  }

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'status',
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'bloodBonds',
    'miscellaneous',
    'derangements',
    'disciplines',
    'rituals',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const boons = atLeast(v, 2.399) ? readBoons(r) : [];
  const closing = readClosingText(r, v);

  return buildCharacter<VampireCharacter>(
    'vampire',
    name,
    {
      nature,
      demeanor,
      clan,
      sect,
      coterie,
      sire,
      generation,
      title,
      blood,
      willpower,
      conscience,
      selfControl,
      courage,
      path,
      pathTraits,
      aura,
      auraBonus,
      boons,
    },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** Vampire boons loop `Do Until I <= 0`, so a negative count means none. */
function readBoons(r: BinaryReader): Boon[] {
  const count = r.int16();
  const boons: Boon[] = [];
  for (let i = 0; i < count; i++) {
    boons.push(readBoon(r));
  }
  return boons;
}

/** WerewolfClass.InputFromBinary and FeraClass.InputFromBinary */
function readShifter(r: BinaryReader, v: number, race: 'werewolf' | 'fera'): WerewolfCharacter | FeraCharacter {
  const name = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const kind = r.string(); // Tribe for werewolves, Fera for other changing breeds
  const breed = r.string();
  const auspice = r.string();
  const rank = r.string();
  const pack = r.string();
  const totem = r.string();
  const camp = race === 'werewolf' ? r.string() : '';
  const position = r.string();
  const notoriety = r.int16();
  const { rage, gnosis, willpower } = readTempers(r, v, ['rage', 'gnosis', 'willpower']);
  const renown = readRenown(r, v);
  const traitMaxes = atLeast(v, 2.397) ? readTraitMaxes(r) : null;

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'features',
    'gifts',
    'rites',
    'honor',
    'glory',
    'wisdom',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const closing = readClosingText(r, v);

  const shared = { nature, demeanor, breed, auspice, rank, pack, totem, position, notoriety, rage, gnosis, willpower, ...renown };
  if (race === 'werewolf') {
    return buildCharacter<WerewolfCharacter>(
      'werewolf',
      name,
      { ...shared, tribe: kind, camp },
      traitMaxes,
      record,
      attributes,
      lists,
      closing,
    );
  }
  return buildCharacter<FeraCharacter>(
    'fera',
    name,
    { ...shared, fera: kind },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** MageClass.InputFromBinary */
function readMage(r: BinaryReader, v: number): MageCharacter {
  const name = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const essence = r.string();
  const tradition = r.string();
  const faction = r.string();
  const cabal = r.string();
  const rank = r.string();
  const tempers = readTempers(r, v, ['willpower', 'arete', 'quintessence', 'paradox']);
  const traitMaxes = atLeast(v, 2.397) ? readTraitMaxes(r) : null;

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'resonance',
    'reputation',
    'spheres',
    'rotes',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const foci = r.string();
  const closing = readClosingText(r, v);

  return buildCharacter<MageCharacter>(
    'mage',
    name,
    { nature, demeanor, essence, tradition, faction, cabal, rank, ...tempers, foci },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** ChangelingClass.InputFromBinary */
function readChangeling(r: BinaryReader, v: number): ChangelingCharacter {
  const name = r.string();
  const seelieLegacy = r.string();
  const unseelieLegacy = r.string();
  const court = r.string();
  const kith = r.string();
  const seeming = r.string();
  const house = r.string();
  const threshold = r.string();
  const title = r.string();
  const tempers = readTempers(r, v, ['glamour', 'banality', 'willpower']);
  const traitMaxes = atLeast(v, 2.397) ? readTraitMaxes(r) : null;

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'status',
    'arts',
    'realms',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const oaths = r.string();
  const closing = readClosingText(r, v);

  return buildCharacter<ChangelingCharacter>(
    'changeling',
    name,
    { seelieLegacy, unseelieLegacy, court, kith, seeming, house, threshold, title, ...tempers, oaths },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** WraithClass.InputFromBinary */
function readWraith(r: BinaryReader, v: number): WraithCharacter {
  const name = r.string();
  const ethnos = ETHNOS[r.int32()] ?? 'unknown';
  const nature = r.string();
  const demeanor = r.string();
  const guild = r.string();
  const faction = r.string();
  const legion = r.string();
  const rank = r.string();
  const tempers = readTempers(r, v, ['pathos', 'corpus', 'willpower']);
  const shadowArchetype = r.string();
  const shadowPlayer = r.string();
  const angstPermanent = r.int16();
  let angst: Temper = { permanent: angstPermanent, temporary: angstPermanent };
  let traitMaxes: CharacterBase['traitMaxes'] | null = null;
  if (atLeast(v, 2.397)) {
    angst = { permanent: angstPermanent, temporary: r.int16() };
    traitMaxes = readTraitMaxes(r);
  }

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const earlyLists = readNamedLists(r, ['abilities', 'backgrounds', 'status', 'influences']);
  const passions = r.string();
  const fetters = r.string();
  const life = r.string();
  const death = r.string();
  const haunt = r.string();
  const regret = r.string();
  const lateLists = readNamedLists(r, [
    'arcanoi',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const darkPassions = r.string();
  const thorns = readNamedLists(r, ['thorns']);
  // Wraiths have no biography field.
  const notes = r.string();

  return buildCharacter<WraithCharacter>(
    'wraith',
    name,
    {
      ethnos,
      nature,
      demeanor,
      guild,
      faction,
      legion,
      rank,
      ...tempers,
      shadowArchetype,
      shadowPlayer,
      angst,
      passions,
      fetters,
      life,
      death,
      haunt,
      regret,
      darkPassions,
    },
    traitMaxes,
    record,
    attributes,
    { ...earlyLists, ...lateLists, ...thorns },
    { biography: '', notes },
  );
}

/** MortalClass.InputFromBinary */
function readMortal(r: BinaryReader, v: number): MortalCharacter {
  const name = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const motivation = r.string();
  const association = r.string();
  const regnant = atLeast(v, 2.399) ? r.string() : '';
  const title = r.string();
  const tempers = readTempers(r, v, [
    'willpower',
    'humanity',
    'conscience',
    'selfControl',
    'courage',
    'blood',
    'trueFaith',
  ]);
  const traitMaxes = atLeast(v, 2.397) ? readTraitMaxes(r) : null;

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'humanity',
    'derangements',
    'numina',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const other = r.string();
  const closing = readClosingText(r, v);

  return buildCharacter<MortalCharacter>(
    'mortal',
    name,
    { nature, demeanor, motivation, association, regnant, title, ...tempers, other },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** MummyClass.InputFromBinary */
function readMummy(r: BinaryReader, v: number): MummyCharacter {
  const name = r.string();
  const amenti = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const tempers = readTempers(r, v, [
    'willpower',
    'sekhem',
    'balance',
    'memory',
    'integrity',
    'joy',
    'ba',
    'ka',
  ]);
  const traitMaxes = atLeast(v, 2.397) ? readTraitMaxes(r) : null;

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'humanity',
    'status',
    'backgrounds',
    'health',
    'hekau',
    'spells',
    'rituals',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const inheritance = r.string();
  const closing = readClosingText(r, v);

  return buildCharacter<MummyCharacter>(
    'mummy',
    name,
    { amenti, nature, demeanor, ...tempers, inheritance },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** KueiJinClass.InputFromBinary */
function readKueiJin(r: BinaryReader, v: number): KueiJinCharacter {
  const name = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const dharma = r.string();
  const balance = r.string();
  const direction = r.string();
  const station = r.string();
  const poArchetype = r.string();
  const tempers = readTempers(r, v, [
    'hun',
    'po',
    'yinChi',
    'yangChi',
    'demonChi',
    'dharmaTraits',
    'willpower',
  ]);
  const traitMaxes = atLeast(v, 2.397) ? readTraitMaxes(r) : null;

  const record = readRecordFields(r, v);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'status',
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'guanxi',
    'disciplines',
    'rites',
    'merits',
    'flaws',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const closing = readClosingText(r, v);

  return buildCharacter<KueiJinCharacter>(
    'kueiJin',
    name,
    { nature, demeanor, dharma, balance, direction, station, poArchetype, ...tempers },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** VariousClass.InputFromBinary */
function readVarious(r: BinaryReader, v: number): VariousCharacter {
  const name = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const characterClass = r.string();
  const subclass = r.string();
  const affinity = r.string();
  const plane = r.string();
  let brood = '';
  let traitMaxes: CharacterBase['traitMaxes'] | null = null;
  if (atLeast(v, 2.397)) {
    brood = r.string();
    traitMaxes = readTraitMaxes(r);
  }

  const record = readRecordFields(r, v);
  // "Various" characters store their tempers as a trait list before attributes.
  const tempers = readNamedLists(r, ['tempers']);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'powers',
    'equipment',
    ...hangoutsIf(v),
  ]);
  const other = r.string();
  const closing = readClosingText(r, v);

  return buildCharacter<VariousCharacter>(
    'various',
    name,
    { nature, demeanor, class: characterClass, subclass, affinity, plane, brood, other },
    traitMaxes,
    record,
    attributes,
    { ...tempers, ...lists },
    closing,
  );
}

/** HunterClass.InputFromBinary (Hunter was added after 2.397; no version branches). */
function readHunter(r: BinaryReader, v: number): HunterCharacter {
  const name = r.string();
  const creed = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const camp = r.string();
  const handle = r.string();
  const tempers = readTempers(r, 2.397, ['conviction', 'willpower', 'mercy', 'vision', 'zeal']);
  const traitMaxes = readTraitMaxes(r);

  const record = readRecordFields(r, 2.397);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'derangements',
    'edges',
    'merits',
    'flaws',
    'equipment',
    'hangouts',
  ]);
  const closing = readClosingText(r, v);

  return buildCharacter<HunterCharacter>(
    'hunter',
    name,
    { creed, nature, demeanor, camp, handle, ...tempers },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** DemonClass.InputFromBinary (Demon was added after 2.397; no version branches). */
function readDemon(r: BinaryReader, v: number): DemonCharacter {
  const name = r.string();
  const house = r.string();
  const faction = r.string();
  const nature = r.string();
  const demeanor = r.string();
  const tempers = readTempers(r, 2.397, [
    'torment',
    'faith',
    'willpower',
    'conscience',
    'conviction',
    'courage',
  ]);
  const traitMaxes = readTraitMaxes(r);

  const record = readRecordFields(r, 2.397);
  const attributes = readAttributeLists(r);
  const lists = readNamedLists(r, [
    'abilities',
    'influences',
    'backgrounds',
    'health',
    'lore',
    'visage',
    'merits',
    'flaws',
    'equipment',
    'hangouts',
  ]);
  const closing = readClosingText(r, v);

  return buildCharacter<DemonCharacter>(
    'demon',
    name,
    { house, faction, nature, demeanor, ...tempers },
    traitMaxes,
    record,
    attributes,
    lists,
    closing,
  );
}

/** The race-code switch in GameClass.OpenGameBinary / LoadExchangeBinary. */
function readCharacter(r: BinaryReader, version: number): Character {
  const start = r.offset;
  const code = r.int16();
  const race = RACE_CODES[code];
  switch (race) {
    case 'vampire':
      return readVampire(r, version);
    case 'werewolf':
    case 'fera':
      return readShifter(r, version, race);
    case 'mage':
      return readMage(r, version);
    case 'changeling':
      return readChangeling(r, version);
    case 'wraith':
      return readWraith(r, version);
    case 'mortal':
      return readMortal(r, version);
    case 'mummy':
      return readMummy(r, version);
    case 'kueiJin':
      return readKueiJin(r, version);
    case 'various':
      return readVarious(r, version);
    case 'hunter':
      return readHunter(r, version);
    case 'demon':
      return readDemon(r, version);
    default:
      throw new GrapevineFormatError(`Unknown character type code ${code}`, start);
  }
}

// ---------------------------------------------------------------------------
// Other game entities
// ---------------------------------------------------------------------------

/** PlayerClass.InputFromBinary */
function readPlayer(r: BinaryReader, v: number): Player {
  const name = r.string();
  const id = r.string();
  const email = r.string();
  const phone = r.string();
  const position = r.string();
  const status = atLeast(v, 2.397) ? r.string() : r.bool() ? 'Active' : 'Inactive';
  const lastModified = r.date();
  const playerPoints = readExperience(r);
  const address = r.string();
  const notes = r.string();
  return { name, id, email, phone, position, status, lastModified, playerPoints, address, notes };
}

/** CalendarClass.InputFromBinary */
function readCalendar(r: BinaryReader, v: number): Calendar {
  const lastModified = atLeast(v, 2.395) ? r.date() : null;
  const entries = readMany(r, 'calendar entry', () => ({
    date: r.date(),
    time: r.string(),
    place: r.string(),
    notes: r.string(),
  }));
  return { lastModified, entries };
}

/** ExperienceAwardClass.InputFromBinary */
function readExperienceAward(r: BinaryReader): ExperienceAward {
  return {
    isExperience: r.bool(),
    name: r.string(),
    changeType: EXPERIENCE_CHANGES[r.int32()] ?? 'unknown',
    change: r.single(),
    reason: r.string(),
  };
}

/** TemplateClass.InputFromBinary */
function readTemplate(r: BinaryReader): Template {
  return {
    name: r.string(),
    isCharacterSheet: r.bool(),
    textFile: r.string(),
    rtfFile: r.string(),
    htmlFile: r.string(),
  };
}

/** APREngineClass.InputFromBinary */
function readAprSettings(r: BinaryReader, v: number): AprSettings {
  const personalActions = r.int16();
  const addCommon = r.bool();
  const carryUnused = atLeast(v, 2.397) ? r.bool() : false;
  return {
    personalActions,
    addCommon,
    carryUnused,
    publicRumors: r.bool(),
    personalRumors: r.bool(),
    raceRumors: r.bool(),
    groupRumors: r.bool(),
    subgroupRumors: r.bool(),
    influenceRumors: r.bool(),
    previousRumors: r.bool(),
    copyPrevious: r.bool(),
    backgroundActions: readTraitList(r),
    actionsPerLevel: readTraitList(r),
  };
}

/** QueryClass.InputFromBinary (with QueryClauseClass). */
function readQuery(r: BinaryReader, v: number): Query {
  const name = r.string();
  const inventory = r.int32();
  const matchAll = r.bool();
  const sortKey = r.string();
  const sortDescending = r.bool();
  const lastModified = atLeast(v, 2.395) ? r.date() : null;
  const clauses = readMany(r, 'query clause', () => ({
    key: r.string(),
    comparison: r.int32(),
    not: r.bool(),
    find: r.string(),
    number: r.double(),
  }));
  return { name, inventory, matchAll, sortKey, sortDescending, lastModified, clauses };
}

/** ItemClass.InputFromBinary */
function readItem(r: BinaryReader): Item {
  return {
    name: r.string(),
    itemType: r.string(),
    itemSubtype: r.string(),
    level: r.int16(),
    bonus: r.int16(),
    damageType: r.string(),
    damageAmount: r.int16(),
    concealability: r.string(),
    tempers: readTraitList(r),
    abilities: readTraitList(r),
    negativeTraits: readTraitList(r),
    availability: readTraitList(r),
    powers: r.string(),
    appearance: r.string(),
    notes: r.string(),
    lastModified: r.date(),
  };
}

/** RoteClass.InputFromBinary */
function readRote(r: BinaryReader): Rote {
  return {
    name: r.string(),
    level: r.int16(),
    duration: r.string(),
    spheres: readTraitList(r),
    description: r.string(),
    grades: r.string(),
    lastModified: r.date(),
  };
}

/** LocationClass.InputFromBinary */
function readLocation(r: BinaryReader, v: number): Location {
  const name = r.string();
  const locationType = r.string();
  const level = r.int16();
  const owner = r.string();
  const access = atLeast(v, 2.399) ? r.string() : '';
  const affinity = r.string();
  const totem = r.string();
  let securityTraits = 0;
  let securityRetests = 0;
  let gauntlet = 0;
  let links: TraitList | null = null;
  if (atLeast(v, 2.396)) {
    securityTraits = r.int16();
    securityRetests = r.int16();
    gauntlet = r.int16();
    if (atLeast(v, 2.399)) {
      links = readTraitList(r);
    }
  }
  const where = r.string();
  const appearance = r.string();
  const security = r.string();
  const umbra = atLeast(v, 2.396) ? r.string() : '';
  const notes = r.string();
  const lastModified = r.date();
  return {
    name,
    locationType,
    level,
    owner,
    access,
    affinity,
    totem,
    securityTraits,
    securityRetests,
    gauntlet,
    links,
    where,
    appearance,
    security,
    umbra,
    notes,
    lastModified,
  };
}

/** ActionClass.InputFromBinary (with ActionNode). */
function readAction(r: BinaryReader): Action {
  const date = r.date();
  const characterName = r.string();
  const done = r.bool();
  const lastModified = r.date();
  const subActions = readMany(r, 'sub-action', () => ({
    name: r.string(),
    level: r.int16(),
    unused: r.int16(),
    total: r.int16(),
    growth: r.int16(),
    effects: readCauseEffects(r),
    action: r.string(),
    result: r.string(),
  }));
  return { date, characterName, done, lastModified, subActions };
}

/** PlotClass.InputFromBinary (with PlotNode). */
function readPlot(r: BinaryReader, v: number): Plot {
  const name = r.string();
  const startDate = r.date();
  const endDate = r.date();
  const narrator = atLeast(v, 2.399) ? r.string() : '';
  const lastModified = r.date();
  const outline = r.string();
  const cast = atLeast(v, 2.399) ? readTraitList(r) : null;
  const developments = readMany(r, 'plot development', () => ({
    date: r.date(),
    effects: readCauseEffects(r),
    development: r.string(),
  }));
  return { name, startDate, endDate, narrator, lastModified, outline, cast, developments };
}

/** RumorClass.InputFromBinary (with RumorNode). */
function readRumor(r: BinaryReader, v: number): Rumor {
  const title = r.string();
  const date = r.date();
  const category = RUMOR_CATEGORIES[r.int32()] ?? 'unknown';
  const multiKey = r.string();
  const multiMatch = r.string();
  const done = r.bool();
  const lastModified = r.date();
  const query = multiKey === '' ? readQuery(r, v) : null;
  const levels = readMany(r, 'rumor level', () => ({ level: r.int16(), rumor: r.string() }));
  return { title, date, category, multiKey, multiMatch, done, lastModified, query, levels };
}

/** The entity lists both file kinds end with, from players to rumors. */
function readEntityLists(r: BinaryReader, v: number) {
  return {
    players: readMany(r, 'player', () => readPlayer(r, v)),
    characters: readMany(r, 'character', () => readCharacter(r, v)),
    queries: readMany(r, 'query', () => readQuery(r, v)),
    items: readMany(r, 'item', () => readItem(r)),
    rotes: readMany(r, 'rote', () => readRote(r)),
    locations: readMany(r, 'location', () => readLocation(r, v)),
    actions: readMany(r, 'action', () => readAction(r)),
    plots: readMany(r, 'plot', () => readPlot(r, v)),
    rumors: readMany(r, 'rumor', () => readRumor(r, v)),
  };
}

// ---------------------------------------------------------------------------
// File-level readers
// ---------------------------------------------------------------------------

/** GameClass.OpenGameBinary, after the header and version. */
function readGameBody(r: BinaryReader, version: number): GrapevineFile {
  r.int16(); // entity count, used only for the VB6 progress bar
  const chronicle: ChronicleSettings = {
    title: r.string(),
    website: r.string(),
    email: r.string(),
    phone: r.string(),
    usualTime: r.string(),
    usualPlace: r.string(),
    description: r.string(),
    extendedHealth: r.bool(),
    enforceHistory: r.bool(),
    stCommentStart: '',
    stCommentEnd: '',
    linkTraitMaxes: false,
    randomTraits: '',
    menuFile: '',
  };
  if (Math.abs(version - 2.396) < 1e-9) {
    r.bool(); // a setting that only existed in 2.396
  }
  if (atLeast(version, 2.397)) {
    chronicle.stCommentStart = r.string();
    chronicle.stCommentEnd = r.string();
    chronicle.linkTraitMaxes = r.bool();
    if (atLeast(version, 2.399)) {
      chronicle.randomTraits = r.string();
    }
  }
  chronicle.menuFile = r.string();

  const calendar = readCalendar(r, version);
  let experienceAwards: ExperienceAward[] = [];
  let templates: Template[] = [];
  if (atLeast(version, 2.397)) {
    experienceAwards = readMany(r, 'experience award', () => readExperienceAward(r));
    templates = readMany(r, 'template', () => readTemplate(r));
  }
  const aprSettings = atLeast(version, 2.396) ? readAprSettings(r, version) : null;

  return {
    kind: 'game',
    version,
    chronicle,
    calendar,
    aprSettings,
    experienceAwards,
    templates,
    ...readEntityLists(r, version),
  };
}

/** GameClass.LoadExchangeBinary, after the header and version. */
function readExchangeBody(r: BinaryReader, version: number): GrapevineFile {
  let calendar: Calendar | null = null;
  let aprSettings: AprSettings | null = null;
  let experienceAwards: ExperienceAward[] = [];
  let templates: Template[] = [];

  if (atLeast(version, 2.395)) {
    if (r.int16() > 0) {
      calendar = readCalendar(r, version);
    }
    if (atLeast(version, 2.397)) {
      if (r.int16() > 0) {
        aprSettings = readAprSettings(r, version);
      }
      experienceAwards = readMany(r, 'experience award', () => readExperienceAward(r));
      templates = readMany(r, 'template', () => readTemplate(r));
    }
  }

  return {
    kind: 'exchange',
    version,
    chronicle: null,
    calendar,
    aprSettings,
    experienceAwards,
    templates,
    ...readEntityLists(r, version),
  };
}

/**
 * Read a binary game or exchange file whose header has already been
 * identified. Returns the file and how many bytes were left unread.
 */
export function readBinaryFile(
  bytes: Uint8Array,
  kind: 'game' | 'exchange',
): { file: GrapevineFile; reader: BinaryReader } {
  const r = new BinaryReader(bytes);
  r.string(); // header, already checked by the caller
  const version = r.double();
  checkVersion(version);
  const file = kind === 'game' ? readGameBody(r, version) : readExchangeBody(r, version);
  return { file, reader: r };
}

/**
 * Grapevine's loaders have no lower version bound (older data is handled by
 * the `version` branches), so only reject values that cannot be a version.
 */
export function checkVersion(version: number): void {
  if (!Number.isFinite(version) || version <= 0) {
    throw new GrapevineFormatError(`The file's Grapevine data version (${version}) is not valid.`);
  }
  if (version > MAX_KNOWN_VERSION + 1e-9) {
    throw new GrapevineFormatError(
      `This file was saved by a newer Grapevine (data version ${version}) than this importer understands (${MAX_KNOWN_VERSION}).`,
    );
  }
}
