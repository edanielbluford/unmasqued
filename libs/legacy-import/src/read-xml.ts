/**
 * Reader for Grapevine XML game and exchange files.
 *
 * Ports the VB6 `InputFromFile(XML)` routines from the Grapevine 3.01
 * source. Grapevine writes scalar fields as attributes of each entity's
 * element and leaves out attributes that hold their default value, so every
 * accessor below carries the default the VB6 loader used. Trait lists are
 * `<traitlist name="...">` children matched by their display name, and long
 * text fields are child elements holding CDATA.
 */

import { GrapevineFormatError } from './binary-reader.ts';
import { checkVersion } from './read-binary.ts';
import {
  DEFAULT_TRAIT_MAX,
  EXPERIENCE_CHANGES,
  LIST_DISPLAYS,
  RUMOR_CATEGORIES,
  atLeast,
  emptyTraitList,
  inferTraitMaxes,
} from './shared.ts';
import type {
  Action,
  AprSettings,
  Boon,
  Calendar,
  CauseEffect,
  Character,
  CharacterBase,
  ChronicleSettings,
  Experience,
  ExperienceAward,
  GrapevineFile,
  Item,
  Location,
  Player,
  Plot,
  Query,
  Race,
  Rote,
  Rumor,
  Temper,
  Template,
  TraitList,
  TraitListKey,
  WraithEthnos,
} from './model.ts';
import { parseVbDate, parseVbNumber } from './vb-values.ts';
import { childElements, elementText, parseXml, type XmlElement } from './xml-parser.ts';

/** Typed access to an element's attributes, mirroring XMLReaderClass.Get*. */
class Attributes {
  private readonly element: XmlElement;

  constructor(element: XmlElement) {
    this.element = element;
  }

  has(name: string): boolean {
    return this.element.attributes.has(name);
  }

  string(name: string, fallback = ''): string {
    return this.element.attributes.get(name) ?? fallback;
  }

  /** CInt rounds; unparseable values fall back to the default, as in VB6. */
  int(name: string, fallback = 0): number {
    const value = parseVbNumber(this.string(name));
    return value === undefined ? fallback : Math.round(value);
  }

  number(name: string, fallback = 0): number {
    return parseVbNumber(this.string(name)) ?? fallback;
  }

  bool(name: string, fallback = false): boolean {
    if (!this.has(name)) return fallback;
    return ['yes', 'y', 'true', 't'].includes(this.string(name).toLowerCase());
  }

  date(name: string): string | null {
    return parseVbDate(this.string(name));
  }

  temper(name: string): Temper {
    const permanent = this.int(name);
    return { permanent, temporary: this.int(`temp${name}`, permanent) };
  }
}

const attrs = (element: XmlElement) => new Attributes(element);

/** Text of the first child element with this tag, or "" if there is none. */
function childText(element: XmlElement, tag: string): string {
  const child = childElements(element, tag)[0];
  return child ? elementText(child) : '';
}

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

/** LinkedTraitList.InputFromFile */
function readTraitList(element: XmlElement): TraitList {
  const a = attrs(element);
  return {
    name: a.string('name'),
    alphabetized: a.bool('alphabetized', true) && a.bool('abc', true),
    atomic: a.bool('atomic'),
    negative: a.bool('negative'),
    display: LIST_DISPLAYS[a.int('display', 1)] ?? 'unknown',
    traits: childElements(element, 'trait')
      .map((trait) => {
        const t = attrs(trait);
        return { name: t.string('name'), value: t.string('val', '1'), note: t.string('note') };
      })
      .filter((trait) => trait.name !== ''),
  };
}

/** Find a trait list child by its display name. */
function traitListNamed(element: XmlElement, ...names: string[]): TraitList | null {
  const found = childElements(element, 'traitlist').find((list) =>
    names.includes(attrs(list).string('name')),
  );
  return found ? readTraitList(found) : null;
}

/** ExperienceClass.InputFromFile */
function readExperience(element: XmlElement | undefined): Experience {
  if (!element) return { unspent: 0, earned: 0, history: [] };
  const a = attrs(element);
  return {
    unspent: a.number('unspent'),
    earned: a.number('earned'),
    history: childElements(element, 'entry').map((entry) => {
      const e = attrs(entry);
      return {
        date: e.date('date'),
        change: e.number('change'),
        changeType: EXPERIENCE_CHANGES[e.int('type')] ?? 'unknown',
        reason: e.string('reason'),
        earned: e.number('earned'),
        unspent: e.number('unspent'),
      };
    }),
  };
}

/** CauseEffectList.InputFromFile */
function readCauseEffects(element: XmlElement | undefined): CauseEffect[] {
  if (!element) return [];
  return element.children.flatMap((child) => {
    if (!('name' in child)) return [];
    const kind = ({ action: 'action', plot: 'plot', rumor: 'rumor' } as const)[
      child.name as 'action' | 'plot' | 'rumor'
    ];
    if (!kind) return [];
    const a = attrs(child);
    return [{ kind, date: a.date('date'), item: a.string('name'), subitem: a.string('item') }];
  });
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

/** Trait list display names (as in the XML) for the six attribute lists. */
const ATTRIBUTE_LISTS = {
  physical: 'Physical',
  social: 'Social',
  mental: 'Mental',
  physicalNegative: 'Negative Physical',
  socialNegative: 'Negative Social',
  mentalNegative: 'Negative Mental',
} as const;

/** Trait list display names used across most character types. */
const COMMON_LISTS: Partial<Record<TraitListKey, readonly string[]>> = {
  abilities: ['Abilities'],
  influences: ['Influences'],
  backgrounds: ['Backgrounds'],
  health: ['Health Levels'],
  merits: ['Merits'],
  flaws: ['Flaws'],
  equipment: ['Equipment'],
  hangouts: ['Locations'],
};

interface RaceSpec {
  race: Race;
  /** Trait lists for this type: model key to accepted display names. */
  lists: Partial<Record<TraitListKey, readonly string[]>>;
  /** Read the type-specific fields. */
  fields: (a: Attributes, element: XmlElement, version: number) => Record<string, unknown>;
}

const pick = (
  base: Partial<Record<TraitListKey, readonly string[]>>,
  keys: readonly TraitListKey[],
  extra: Partial<Record<TraitListKey, readonly string[]>> = {},
) => {
  const result: Partial<Record<TraitListKey, readonly string[]>> = {};
  for (const key of keys) result[key] = base[key];
  return { ...result, ...extra };
};

const strings = (a: Attributes, names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, a.string(name.toLowerCase())]));

const tempers = (a: Attributes, names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, a.temper(name.toLowerCase())]));

/** Werewolf and Fera renown; before 2.395 permanent and temporary were packed. */
function renown(a: Attributes, version: number) {
  if (atLeast(version, 2.395)) {
    return {
      honor: { permanent: a.int('honor'), temporary: a.number('temphonor') },
      glory: { permanent: a.int('glory'), temporary: a.number('tempglory') },
      wisdom: { permanent: a.int('wisdom'), temporary: a.number('tempwisdom') },
    };
  }
  const unpack = (name: string): Temper => {
    const packed = a.number(name);
    const permanent = Math.floor(packed);
    return { permanent, temporary: Math.round((packed - permanent) * 100) / 10 };
  };
  return { honor: unpack('honor'), glory: unpack('glory'), wisdom: unpack('wisdom') };
}

const SHIFTER_LISTS = pick(
  COMMON_LISTS,
  ['abilities', 'influences', 'backgrounds', 'health', 'merits', 'flaws', 'equipment', 'hangouts'],
  {
    features: ['Features'],
    gifts: ['Gifts'],
    rites: ['Rites'],
    honor: ['Honor'],
    glory: ['Glory'],
    wisdom: ['Wisdom'],
  },
);

const ALL_COMMON = Object.keys(COMMON_LISTS) as TraitListKey[];

/** One entry per character element, from each class's InputFromFile. */
const RACE_SPECS: Record<string, RaceSpec> = {
  vampire: {
    race: 'vampire',
    lists: pick(COMMON_LISTS, ALL_COMMON, {
      status: ['Status'],
      bloodBonds: ['Bonds'],
      miscellaneous: ['Miscellaneous', 'Beast Traits'],
      derangements: ['Derangements'],
      disciplines: ['Disciplines'],
      rituals: ['Rituals'],
    }),
    fields: (a, element) => ({
      ...strings(a, ['nature', 'demeanor', 'clan', 'sect', 'coterie', 'sire', 'title', 'path', 'aura']),
      generation: a.int('generation'),
      auraBonus: a.string('aurabonus', '+0'),
      ...tempers(a, ['blood', 'willpower', 'conscience', 'selfControl', 'courage', 'pathTraits']),
      boons: childElements(element, 'boon').map((boon): Boon => {
        const b = attrs(boon);
        return {
          boonType: b.string('type'),
          characterName: b.string('partner'),
          isOwed: b.bool('owed'),
          date: b.date('date'),
          description: childText(boon, 'description'),
        };
      }),
    }),
  },
  werewolf: {
    race: 'werewolf',
    lists: SHIFTER_LISTS,
    fields: (a, _element, version) => ({
      ...strings(a, ['nature', 'demeanor', 'tribe', 'breed', 'auspice', 'rank', 'pack', 'totem', 'camp', 'position']),
      notoriety: a.int('notoriety'),
      ...tempers(a, ['rage', 'gnosis', 'willpower']),
      ...renown(a, version),
    }),
  },
  fera: {
    race: 'fera',
    lists: SHIFTER_LISTS,
    fields: (a, _element, version) => ({
      ...strings(a, ['nature', 'demeanor', 'fera', 'breed', 'auspice', 'rank', 'pack', 'totem', 'position']),
      notoriety: a.int('notoriety'),
      ...tempers(a, ['rage', 'gnosis', 'willpower']),
      ...renown(a, version),
    }),
  },
  mage: {
    race: 'mage',
    lists: pick(COMMON_LISTS, ALL_COMMON, {
      resonance: ['Resonance'],
      reputation: ['Reputation'],
      spheres: ['Spheres'],
      rotes: ['Rotes'],
    }),
    fields: (a, element) => ({
      ...strings(a, ['nature', 'demeanor', 'essence', 'tradition', 'faction', 'cabal', 'rank']),
      ...tempers(a, ['willpower', 'arete', 'quintessence', 'paradox']),
      foci: childText(element, 'foci'),
    }),
  },
  changeling: {
    race: 'changeling',
    lists: pick(COMMON_LISTS, ALL_COMMON, { status: ['Status'], arts: ['Arts'], realms: ['Realms'] }),
    fields: (a, element) => ({
      seelieLegacy: a.string('seelie'),
      unseelieLegacy: a.string('unseelie'),
      ...strings(a, ['court', 'kith', 'seeming', 'house', 'threshold', 'title']),
      ...tempers(a, ['glamour', 'banality', 'willpower']),
      oaths: childText(element, 'oaths'),
    }),
  },
  wraith: {
    race: 'wraith',
    lists: pick(
      COMMON_LISTS,
      ['abilities', 'influences', 'backgrounds', 'merits', 'flaws', 'equipment', 'hangouts'],
      { status: ['Status'], arcanoi: ['Arcanoi'], thorns: ['Thorns'] },
    ),
    fields: (a, element) => ({
      ethnos: (
        { Wraith: 'wraith', Risen: 'risen', Spectre: 'spectre' } as Record<string, WraithEthnos>
      )[a.string('ethnos', 'Wraith')] ?? 'wraith',
      ...strings(a, ['nature', 'demeanor', 'guild', 'faction', 'legion', 'rank', 'shadowArchetype', 'shadowPlayer']),
      ...tempers(a, ['pathos', 'corpus', 'willpower', 'angst']),
      passions: childText(element, 'passions'),
      fetters: childText(element, 'fetters'),
      life: childText(element, 'life'),
      death: childText(element, 'death'),
      haunt: childText(element, 'haunt'),
      regret: childText(element, 'regret'),
      darkPassions: childText(element, 'darkpassions'),
    }),
  },
  mortal: {
    race: 'mortal',
    lists: pick(COMMON_LISTS, ALL_COMMON, {
      humanity: ['Humanity'],
      derangements: ['Derangements'],
      numina: ['Numina'],
    }),
    fields: (a, element) => ({
      ...strings(a, ['nature', 'demeanor', 'motivation', 'association', 'regnant', 'title']),
      ...tempers(a, ['willpower', 'humanity', 'conscience', 'selfControl', 'courage', 'blood', 'trueFaith']),
      other: childText(element, 'other'),
    }),
  },
  mummy: {
    race: 'mummy',
    lists: pick(COMMON_LISTS, ALL_COMMON, {
      humanity: ['Humanity'],
      status: ['Status'],
      hekau: ['Hekau'],
      spells: ['Spells'],
      rituals: ['Rituals'],
    }),
    fields: (a, element) => ({
      amenti: a.string('amenti', a.string('type')),
      ...strings(a, ['nature', 'demeanor']),
      ...tempers(a, ['willpower', 'sekhem', 'balance', 'memory', 'integrity', 'joy', 'ba', 'ka']),
      inheritance: childText(element, 'inheritance'),
    }),
  },
  kueijin: {
    race: 'kueiJin',
    lists: pick(COMMON_LISTS, ALL_COMMON, {
      status: ['Status'],
      guanxi: ['Guanxi'],
      disciplines: ['Disciplines'],
      rites: ['Rites'],
    }),
    fields: (a) => ({
      ...strings(a, ['nature', 'demeanor', 'dharma', 'balance', 'direction', 'station', 'poArchetype']),
      ...tempers(a, ['hun', 'po', 'yinChi', 'yangChi', 'demonChi', 'dharmaTraits', 'willpower']),
    }),
  },
  various: {
    race: 'various',
    lists: pick(
      COMMON_LISTS,
      ['abilities', 'influences', 'backgrounds', 'health', 'equipment', 'hangouts'],
      { tempers: ['Tempers'], powers: ['Powers'] },
    ),
    fields: (a, element) => ({
      ...strings(a, ['nature', 'demeanor', 'class', 'subclass', 'affinity', 'plane', 'brood']),
      other: childText(element, 'other'),
    }),
  },
  hunter: {
    race: 'hunter',
    lists: pick(COMMON_LISTS, ALL_COMMON, { derangements: ['Derangements'], edges: ['Edges'] }),
    fields: (a) => ({
      ...strings(a, ['creed', 'nature', 'demeanor', 'camp', 'handle']),
      ...tempers(a, ['conviction', 'willpower', 'mercy', 'vision', 'zeal']),
    }),
  },
  demon: {
    race: 'demon',
    lists: pick(COMMON_LISTS, ALL_COMMON, { lore: ['Lores'], visage: ['Apocalyptic Form'] }),
    fields: (a) => ({
      ...strings(a, ['house', 'faction', 'nature', 'demeanor']),
      ...tempers(a, ['torment', 'faith', 'willpower', 'conscience', 'conviction', 'courage']),
    }),
  },
};

function readCharacter(element: XmlElement, spec: RaceSpec, version: number): Character {
  const a = attrs(element);

  const attributeLists = Object.fromEntries(
    Object.entries(ATTRIBUTE_LISTS).map(([key, name]) => [
      key,
      traitListNamed(element, name) ?? emptyTraitList(name, key.endsWith('Negative')),
    ]),
  ) as Pick<CharacterBase, keyof typeof ATTRIBUTE_LISTS>;

  const lists: CharacterBase['lists'] = {};
  for (const [key, names] of Object.entries(spec.lists) as [TraitListKey, readonly string[]][]) {
    lists[key] = traitListNamed(element, ...names) ?? emptyTraitList(names[0]!);
  }

  const physicalMax = a.int('physicalmax', DEFAULT_TRAIT_MAX);
  const traitMaxes = atLeast(version, 2.397)
    ? {
        physical: physicalMax,
        social: a.int('socialmax', physicalMax),
        mental: a.int('mentalmax', physicalMax),
      }
    : inferTraitMaxes(attributeLists, physicalMax);

  const base: CharacterBase = {
    race: spec.race,
    name: a.string('name'),
    player: a.string('player'),
    status: a.string('status'),
    id: a.string('id'),
    narrator: a.string('narrator'),
    startDate: a.date('startdate'),
    isNpc: a.bool('npc'),
    lastModified: a.date('lastmodified'),
    experience: readExperience(childElements(element, 'experience')[0]),
    traitMaxes,
    ...attributeLists,
    lists,
    biography: childText(element, 'biography'),
    notes: childText(element, 'notes'),
  };

  return { ...spec.fields(a, element, version), ...base } as Character;
}

// ---------------------------------------------------------------------------
// Other game entities
// ---------------------------------------------------------------------------

/** PlayerClass.InputFromFile */
function readPlayer(element: XmlElement): Player {
  const a = attrs(element);
  const active = !a.bool('inactive'); // pre-2.397 files
  return {
    name: a.string('name'),
    id: a.string('id'),
    email: a.string('email'),
    phone: a.string('phone'),
    position: a.string('position', 'Player'),
    status: a.string('status', active ? 'Active' : 'Inactive'),
    lastModified: a.date('lastmodified'),
    playerPoints: readExperience(childElements(element, 'experience')[0]),
    address: childText(element, 'address') || childText(element, 'location'),
    notes: childText(element, 'notes'),
  };
}

/** CalendarClass.InputFromFile */
function readCalendar(element: XmlElement): Calendar {
  return {
    lastModified: attrs(element).date('lastmodified'),
    entries: childElements(element, 'game').map((game) => {
      const g = attrs(game);
      return {
        date: g.date('date'),
        time: g.string('time'),
        place: childText(game, 'place'),
        notes: childText(game, 'notes'),
      };
    }),
  };
}

/** ExperienceAwardClass.InputFromFile */
function readExperienceAward(element: XmlElement): ExperienceAward {
  const a = attrs(element);
  return {
    isExperience: a.string('use', 'XP') === 'XP',
    name: a.string('name'),
    changeType: EXPERIENCE_CHANGES[a.int('type', 0)] ?? 'unknown',
    change: a.number('change'),
    reason: a.string('reason'),
  };
}

/** TemplateClass.InputFromFile */
function readTemplate(element: XmlElement): Template {
  const a = attrs(element);
  return {
    name: a.string('name'),
    isCharacterSheet: a.bool('sheet'),
    textFile: a.string('text'),
    rtfFile: a.string('rtf'),
    htmlFile: a.string('html'),
  };
}

/** APREngineClass.InputFromFile */
function readAprSettings(element: XmlElement): AprSettings {
  const a = attrs(element);
  return {
    personalActions: a.int('personalactions'),
    addCommon: a.bool('addcommon'),
    carryUnused: a.bool('carryunused'),
    publicRumors: a.bool('publicrumors'),
    personalRumors: a.bool('personalrumors'),
    raceRumors: a.bool('racerumors'),
    groupRumors: a.bool('grouprumors'),
    subgroupRumors: a.bool('subgrouprumors'),
    influenceRumors: a.bool('influencerumors'),
    previousRumors: a.bool('previousrumors'),
    copyPrevious: a.bool('copyprevious'),
    backgroundActions: traitListNamed(element, 'Backgrounds') ?? emptyTraitList('Backgrounds'),
    actionsPerLevel: traitListNamed(element, 'Actions') ?? emptyTraitList('Actions'),
  };
}

const QUERY_INVENTORIES: Record<string, number> = {
  cha: 1,
  pla: 2,
  ite: 4,
  loc: 8,
  act: 16,
  plo: 32,
  rum: 64,
  rot: 128,
};

/** Comparison operators as written in XML (QueryClauseClass.InputFromFile). */
const QUERY_COMPARISONS: Record<string, number> = {
  '==': 1,
  '+=': 2,
  '+': 3,
  '-': 4,
  '-=': 5,
  '[==': 6,
  '[+=': 7,
  '[+': 8,
  '[-': 9,
  '[-=': 10,
  '#=': 11,
  '#+=': 12,
  '#+': 13,
  '#-': 15,
  '#-=': 14,
  '[N': 16,
  '=T': 17,
  '=F': 18,
};

/** QueryClass.InputFromFile */
function readQuery(element: XmlElement): Query {
  const a = attrs(element);
  return {
    name: a.string('name'),
    inventory: QUERY_INVENTORIES[a.string('table').slice(0, 3)] ?? 0,
    matchAll: a.string('match') === 'all',
    sortKey: a.string('sort'),
    sortDescending: a.bool('descend'),
    lastModified: a.date('lastmodified'),
    clauses: childElements(element, 'clause').map((clause) => {
      const c = attrs(clause);
      let comparison = c.string('comp');
      const not = comparison.startsWith('!');
      if (not) comparison = comparison.slice(1);
      return {
        key: c.string('field'),
        comparison: QUERY_COMPARISONS[comparison] ?? 0,
        not,
        find: c.string('find'),
        number: c.number('val'),
      };
    }),
  };
}

/** ItemClass.InputFromFile */
function readItem(element: XmlElement): Item {
  const a = attrs(element);
  return {
    name: a.string('name'),
    itemType: a.string('type'),
    itemSubtype: a.string('subtype'),
    level: a.int('level'),
    bonus: a.int('bonus'),
    damageType: a.string('damage'),
    damageAmount: a.int('amount'),
    concealability: a.string('conceal'),
    tempers: traitListNamed(element, 'Tempers') ?? emptyTraitList('Tempers'),
    abilities: traitListNamed(element, 'Abilities') ?? emptyTraitList('Abilities'),
    negativeTraits: traitListNamed(element, 'Negatives') ?? emptyTraitList('Negatives', true),
    availability: traitListNamed(element, 'Availability') ?? emptyTraitList('Availability'),
    powers: childText(element, 'powers'),
    appearance: childText(element, 'appearance'),
    notes: childText(element, 'notes'),
    lastModified: a.date('lastmodified'),
  };
}

/** RoteClass.InputFromFile */
function readRote(element: XmlElement): Rote {
  const a = attrs(element);
  return {
    name: a.string('name'),
    level: a.int('level'),
    duration: a.string('duration'),
    spheres: traitListNamed(element, 'Spheres') ?? emptyTraitList('Spheres'),
    description: childText(element, 'description'),
    grades: childText(element, 'grades'),
    lastModified: a.date('lastmodified'),
  };
}

/** LocationClass.InputFromFile */
function readLocation(element: XmlElement): Location {
  const a = attrs(element);
  return {
    name: a.string('name'),
    locationType: a.string('type'),
    level: a.int('level'),
    owner: a.string('owner'),
    access: a.string('access'),
    affinity: a.string('affinity'),
    totem: a.string('totem'),
    securityTraits: a.int('securitytraits', 7),
    securityRetests: a.int('securityretests'),
    gauntlet: a.int('gauntlet', 7),
    links: traitListNamed(element, 'Links'),
    where: childText(element, 'where'),
    appearance: childText(element, 'appearance'),
    security: childText(element, 'security'),
    umbra: childText(element, 'umbra'),
    notes: childText(element, 'notes'),
    lastModified: a.date('lastmodified'),
  };
}

/** ActionClass.InputFromFile (with ActionNode). */
function readAction(element: XmlElement): Action {
  const a = attrs(element);
  return {
    date: a.date('date'),
    characterName: a.string('character'),
    done: a.bool('done'),
    lastModified: a.date('lastmodified'),
    subActions: childElements(element, 'subaction').map((sub) => {
      const s = attrs(sub);
      return {
        name: s.string('name'),
        level: s.int('level'),
        unused: s.int('unused'),
        total: s.int('total'),
        growth: s.int('growth'),
        effects: readCauseEffects(childElements(sub, 'linklist')[0]),
        action: childText(sub, 'act'),
        result: childText(sub, 'results'),
      };
    }),
  };
}

/** PlotClass.InputFromFile (with PlotNode). */
function readPlot(element: XmlElement): Plot {
  const a = attrs(element);
  return {
    name: a.string('name'),
    startDate: a.date('start'),
    endDate: a.date('end'),
    narrator: a.string('narrator'),
    lastModified: a.date('lastmodified'),
    outline: childText(element, 'outline'),
    cast: traitListNamed(element, 'Key Characters'),
    developments: childElements(element, 'development').map((dev) => ({
      date: attrs(dev).date('date'),
      effects: readCauseEffects(childElements(dev, 'linklist')[0]),
      development: childText(dev, 'event'),
    })),
  };
}

/** RumorClass.InputFromFile (with RumorNode). */
function readRumor(element: XmlElement): Rumor {
  const a = attrs(element);
  const query = childElements(element, 'query')[0];
  return {
    title: a.string('title'),
    date: a.date('date'),
    category: RUMOR_CATEGORIES[a.int('category')] ?? 'unknown',
    multiKey: a.string('list'),
    multiMatch: a.string('trait'),
    done: a.bool('done'),
    lastModified: a.date('lastmodified'),
    query: query ? readQuery(query) : null,
    levels: childElements(element, 'subrumor').map((sub) => ({
      level: attrs(sub).int('level'),
      rumor: childText(sub, 'body'),
    })),
  };
}

// ---------------------------------------------------------------------------
// File-level reader (GameClass.OpenGameXML / LoadExchangeXML)
// ---------------------------------------------------------------------------

/**
 * Game and exchange files share the `<grapevine>` root. Only game files carry
 * the chronicle settings: `size` and `menupath` attributes and the
 * `<usualplace>` and `<description>` elements are always written for games.
 */
function looksLikeGame(root: XmlElement): boolean {
  const a = attrs(root);
  return (
    a.has('size') ||
    a.has('menupath') ||
    a.has('chronicle') ||
    childElements(root, 'usualplace').length > 0 ||
    childElements(root, 'description').length > 0
  );
}

export function readXmlFile(text: string, kindHint?: 'game' | 'exchange'): GrapevineFile {
  const root = parseXml(text);
  if (root.name !== 'grapevine') {
    throw new GrapevineFormatError(
      root.name === 'menus' || root.name === 'menu'
        ? 'This is a Grapevine menu file (.gvm), not a game or exchange file.'
        : 'This XML file is not a Grapevine game or exchange file.',
    );
  }
  const a = attrs(root);
  const version = a.number('version');
  checkVersion(version);

  const kind = kindHint ?? (looksLikeGame(root) ? 'game' : 'exchange');
  const chronicle: ChronicleSettings | null =
    kind === 'game'
      ? {
          title: a.string('chronicle'),
          website: a.string('website'),
          email: a.string('email'),
          phone: a.string('phone'),
          usualTime: a.string('usualtime'),
          usualPlace: childText(root, 'usualplace'),
          description: childText(root, 'description'),
          extendedHealth: a.bool('extendedhealth', true),
          enforceHistory: a.bool('enforcehistory', true),
          stCommentStart: a.string('stcommentstart', '[ST]'),
          stCommentEnd: a.string('stcommentend', '[/ST]'),
          linkTraitMaxes: a.bool('linktraitmax', true),
          randomTraits: a.string('randomtraits'),
          menuFile: a.string('menupath'),
        }
      : null;

  const file: GrapevineFile = {
    kind,
    version,
    chronicle,
    calendar: null,
    aprSettings: null,
    experienceAwards: [],
    templates: [],
    players: [],
    characters: [],
    queries: [],
    items: [],
    rotes: [],
    locations: [],
    actions: [],
    plots: [],
    rumors: [],
  };

  // Entities may appear in any order; unknown elements are ignored, as in VB6.
  for (const child of childElements(root)) {
    const spec = RACE_SPECS[child.name];
    if (spec) {
      file.characters.push(readCharacter(child, spec, version));
      continue;
    }
    switch (child.name) {
      case 'player':
        file.players.push(readPlayer(child));
        break;
      case 'calendar':
        file.calendar = readCalendar(child);
        break;
      case 'aprsettings':
        file.aprSettings = readAprSettings(child);
        break;
      case 'award':
        file.experienceAwards.push(readExperienceAward(child));
        break;
      case 'template':
        file.templates.push(readTemplate(child));
        break;
      case 'query':
        file.queries.push(readQuery(child));
        break;
      case 'item':
        file.items.push(readItem(child));
        break;
      case 'rote':
        file.rotes.push(readRote(child));
        break;
      case 'location':
        file.locations.push(readLocation(child));
        break;
      case 'action':
        file.actions.push(readAction(child));
        break;
      case 'plot':
        file.plots.push(readPlot(child));
        break;
      case 'rumor':
        file.rumors.push(readRumor(child));
        break;
    }
  }

  return file;
}
