/**
 * Typed representation of the data in a Grapevine 3 binary game (`.gv3`)
 * or exchange (`.gex`) file. Field names follow the Grapevine VB6 classes in
 * camelCase so the original source remains a usable reference.
 *
 * Dates are ISO-8601 strings, or null where Grapevine stored "no date".
 */

export type GrapevineFileKind = 'game' | 'exchange';

/** Trait list display styles (VB6 ListDisplayType). */
export type ListDisplay =
  | 'default'
  | 'simple'
  | 'multiplier'
  | 'multiplierDot'
  | 'dot'
  | 'cost'
  | 'noteOnly'
  | 'costOnly'
  | 'dotSeparate'
  | 'simpleDots'
  | 'simpleNumber'
  | 'simpleNote'
  | 'unknown';

export interface Trait {
  name: string;
  /** Count or cost, stored by Grapevine as text (usually a whole number). */
  value: string;
  note: string;
}

export interface TraitList {
  name: string;
  alphabetized: boolean;
  /** Atomic traits are added and removed whole rather than counted. */
  atomic: boolean;
  negative: boolean;
  display: ListDisplay;
  traits: Trait[];
}

/** A rating with its permanent and current (temporary) values. */
export interface Temper {
  permanent: number;
  temporary: number;
}

export type ExperienceChangeType =
  | 'earned'
  | 'deducted'
  | 'setEarned'
  | 'spent'
  | 'unspent'
  | 'setUnspent'
  | 'comment'
  | 'unknown';

export interface ExperienceEntry {
  date: string | null;
  change: number;
  changeType: ExperienceChangeType;
  reason: string;
  /** Running totals after this entry. */
  earned: number;
  unspent: number;
}

export interface Experience {
  unspent: number;
  earned: number;
  history: ExperienceEntry[];
}

export interface Player {
  name: string;
  id: string;
  email: string;
  phone: string;
  position: string;
  status: string;
  lastModified: string | null;
  /** Player points (PP), tracked like character experience. */
  playerPoints: Experience;
  address: string;
  notes: string;
}

export type Race =
  | 'vampire'
  | 'werewolf'
  | 'mortal'
  | 'changeling'
  | 'wraith'
  | 'mage'
  | 'fera'
  | 'various'
  | 'mummy'
  | 'kueiJin'
  | 'hunter'
  | 'demon';

/** Fields every Grapevine character type stores. */
export interface CharacterBase {
  race: Race;
  name: string;
  player: string;
  status: string;
  id: string;
  narrator: string;
  startDate: string | null;
  isNpc: boolean;
  lastModified: string | null;
  experience: Experience;
  traitMaxes: { physical: number; social: number; mental: number };
  physical: TraitList;
  social: TraitList;
  mental: TraitList;
  physicalNegative: TraitList;
  socialNegative: TraitList;
  mentalNegative: TraitList;
  /**
   * Every other trait list on the sheet, keyed by its role (for example
   * `abilities`, `disciplines`, `merits`). Lists a type does not have are absent.
   */
  lists: Partial<Record<TraitListKey, TraitList>>;
  biography: string;
  notes: string;
}

export type TraitListKey =
  | 'abilities'
  | 'influences'
  | 'backgrounds'
  | 'health'
  | 'status'
  | 'merits'
  | 'flaws'
  | 'equipment'
  | 'hangouts'
  | 'derangements'
  // Vampire
  | 'bloodBonds'
  | 'miscellaneous'
  | 'disciplines'
  | 'rituals'
  // Werewolf / Fera
  | 'features'
  | 'gifts'
  | 'rites'
  | 'honor'
  | 'glory'
  | 'wisdom'
  // Mage
  | 'resonance'
  | 'reputation'
  | 'spheres'
  | 'rotes'
  // Changeling
  | 'arts'
  | 'realms'
  // Wraith
  | 'arcanoi'
  | 'thorns'
  // Mortal
  | 'humanity'
  | 'numina'
  // Mummy
  | 'hekau'
  | 'spells'
  // Kuei-jin
  | 'guanxi'
  // Hunter
  | 'edges'
  // Demon
  | 'lore'
  | 'visage'
  // Various
  | 'tempers'
  | 'powers';

export interface Boon {
  boonType: string;
  characterName: string;
  /** True if this character owes the boon; false if it is owed to them. */
  isOwed: boolean;
  date: string | null;
  description: string;
}

export interface VampireCharacter extends CharacterBase {
  race: 'vampire';
  nature: string;
  demeanor: string;
  clan: string;
  sect: string;
  coterie: string;
  sire: string;
  generation: number;
  title: string;
  blood: Temper;
  willpower: Temper;
  conscience: Temper;
  selfControl: Temper;
  courage: Temper;
  path: string;
  pathTraits: Temper;
  aura: string;
  auraBonus: string;
  boons: Boon[];
}

export interface WerewolfCharacter extends CharacterBase {
  race: 'werewolf';
  nature: string;
  demeanor: string;
  tribe: string;
  breed: string;
  auspice: string;
  rank: string;
  pack: string;
  totem: string;
  camp: string;
  position: string;
  notoriety: number;
  rage: Temper;
  gnosis: Temper;
  willpower: Temper;
  honor: Temper;
  glory: Temper;
  wisdom: Temper;
}

export interface FeraCharacter extends CharacterBase {
  race: 'fera';
  nature: string;
  demeanor: string;
  fera: string;
  breed: string;
  auspice: string;
  rank: string;
  pack: string;
  totem: string;
  position: string;
  notoriety: number;
  rage: Temper;
  gnosis: Temper;
  willpower: Temper;
  honor: Temper;
  glory: Temper;
  wisdom: Temper;
}

export interface MageCharacter extends CharacterBase {
  race: 'mage';
  nature: string;
  demeanor: string;
  essence: string;
  tradition: string;
  faction: string;
  cabal: string;
  rank: string;
  willpower: Temper;
  arete: Temper;
  quintessence: Temper;
  paradox: Temper;
  foci: string;
}

export interface ChangelingCharacter extends CharacterBase {
  race: 'changeling';
  seelieLegacy: string;
  unseelieLegacy: string;
  court: string;
  kith: string;
  seeming: string;
  house: string;
  threshold: string;
  title: string;
  glamour: Temper;
  banality: Temper;
  willpower: Temper;
  oaths: string;
}

export type WraithEthnos = 'wraith' | 'risen' | 'spectre' | 'unknown';

export interface WraithCharacter extends CharacterBase {
  race: 'wraith';
  ethnos: WraithEthnos;
  nature: string;
  demeanor: string;
  guild: string;
  faction: string;
  legion: string;
  rank: string;
  pathos: Temper;
  corpus: Temper;
  willpower: Temper;
  shadowArchetype: string;
  shadowPlayer: string;
  angst: Temper;
  passions: string;
  fetters: string;
  life: string;
  death: string;
  haunt: string;
  regret: string;
  darkPassions: string;
}

export interface MortalCharacter extends CharacterBase {
  race: 'mortal';
  nature: string;
  demeanor: string;
  motivation: string;
  association: string;
  regnant: string;
  title: string;
  willpower: Temper;
  humanity: Temper;
  conscience: Temper;
  selfControl: Temper;
  courage: Temper;
  blood: Temper;
  trueFaith: Temper;
  other: string;
}

export interface MummyCharacter extends CharacterBase {
  race: 'mummy';
  amenti: string;
  nature: string;
  demeanor: string;
  willpower: Temper;
  sekhem: Temper;
  balance: Temper;
  memory: Temper;
  integrity: Temper;
  joy: Temper;
  ba: Temper;
  ka: Temper;
  inheritance: string;
}

export interface KueiJinCharacter extends CharacterBase {
  race: 'kueiJin';
  nature: string;
  demeanor: string;
  dharma: string;
  balance: string;
  direction: string;
  station: string;
  poArchetype: string;
  hun: Temper;
  po: Temper;
  yinChi: Temper;
  yangChi: Temper;
  demonChi: Temper;
  dharmaTraits: Temper;
  willpower: Temper;
}

export interface VariousCharacter extends CharacterBase {
  race: 'various';
  nature: string;
  demeanor: string;
  class: string;
  subclass: string;
  affinity: string;
  plane: string;
  brood: string;
  other: string;
}

export interface HunterCharacter extends CharacterBase {
  race: 'hunter';
  creed: string;
  nature: string;
  demeanor: string;
  camp: string;
  handle: string;
  conviction: Temper;
  willpower: Temper;
  mercy: Temper;
  vision: Temper;
  zeal: Temper;
}

export interface DemonCharacter extends CharacterBase {
  race: 'demon';
  house: string;
  faction: string;
  nature: string;
  demeanor: string;
  torment: Temper;
  faith: Temper;
  willpower: Temper;
  conscience: Temper;
  conviction: Temper;
  courage: Temper;
}

export type Character =
  | VampireCharacter
  | WerewolfCharacter
  | FeraCharacter
  | MageCharacter
  | ChangelingCharacter
  | WraithCharacter
  | MortalCharacter
  | MummyCharacter
  | KueiJinCharacter
  | VariousCharacter
  | HunterCharacter
  | DemonCharacter;

export interface CalendarEntry {
  date: string | null;
  time: string;
  place: string;
  notes: string;
}

export interface Calendar {
  lastModified: string | null;
  entries: CalendarEntry[];
}

export interface ExperienceAward {
  /** True for an experience (XP) award, false for a player point (PP) award. */
  isExperience: boolean;
  name: string;
  changeType: ExperienceChangeType;
  change: number;
  reason: string;
}

export interface Template {
  name: string;
  isCharacterSheet: boolean;
  textFile: string;
  rtfFile: string;
  htmlFile: string;
}

/** Action, plot and rumor generation settings (VB6 APREngineClass). */
export interface AprSettings {
  personalActions: number;
  addCommon: boolean;
  carryUnused: boolean;
  publicRumors: boolean;
  personalRumors: boolean;
  raceRumors: boolean;
  groupRumors: boolean;
  subgroupRumors: boolean;
  influenceRumors: boolean;
  previousRumors: boolean;
  copyPrevious: boolean;
  backgroundActions: TraitList;
  actionsPerLevel: TraitList;
}

export type CauseEffectKind = 'none' | 'action' | 'plot' | 'rumor' | 'unknown';

/** A link from an action, plot development or rumor to another one. */
export interface CauseEffect {
  kind: CauseEffectKind;
  date: string | null;
  item: string;
  subitem: string;
}

export interface QueryClause {
  key: string;
  comparison: number;
  not: boolean;
  find: string;
  number: number;
}

export interface Query {
  name: string;
  /** Bit flags of the inventories queried (VB6 QueryInventoryType). */
  inventory: number;
  matchAll: boolean;
  sortKey: string;
  sortDescending: boolean;
  lastModified: string | null;
  clauses: QueryClause[];
}

export interface Item {
  name: string;
  itemType: string;
  itemSubtype: string;
  level: number;
  bonus: number;
  damageType: string;
  damageAmount: number;
  concealability: string;
  tempers: TraitList;
  abilities: TraitList;
  negativeTraits: TraitList;
  availability: TraitList;
  powers: string;
  appearance: string;
  notes: string;
  lastModified: string | null;
}

export interface Rote {
  name: string;
  level: number;
  duration: string;
  spheres: TraitList;
  description: string;
  grades: string;
  lastModified: string | null;
}

export interface Location {
  name: string;
  locationType: string;
  level: number;
  owner: string;
  access: string;
  affinity: string;
  totem: string;
  securityTraits: number;
  securityRetests: number;
  gauntlet: number;
  links: TraitList | null;
  where: string;
  appearance: string;
  security: string;
  umbra: string;
  notes: string;
  lastModified: string | null;
}

export interface SubAction {
  name: string;
  level: number;
  unused: number;
  total: number;
  growth: number;
  effects: CauseEffect[];
  action: string;
  result: string;
}

export interface Action {
  date: string | null;
  characterName: string;
  done: boolean;
  lastModified: string | null;
  subActions: SubAction[];
}

export interface PlotDevelopment {
  date: string | null;
  effects: CauseEffect[];
  development: string;
}

export interface Plot {
  name: string;
  startDate: string | null;
  endDate: string | null;
  narrator: string;
  lastModified: string | null;
  outline: string;
  cast: TraitList | null;
  developments: PlotDevelopment[];
}

export type RumorCategory =
  | 'general'
  | 'influence'
  | 'race'
  | 'group'
  | 'subgroup'
  | 'personal'
  | 'unknown';

export interface RumorLevel {
  level: number;
  rumor: string;
}

export interface Rumor {
  title: string;
  date: string | null;
  category: RumorCategory;
  multiKey: string;
  multiMatch: string;
  done: boolean;
  lastModified: string | null;
  /** The audience query, stored only when the rumor has no MultiKey. */
  query: Query | null;
  levels: RumorLevel[];
}

/** Chronicle-level settings stored only in game (`.gv3`) files. */
export interface ChronicleSettings {
  title: string;
  website: string;
  email: string;
  phone: string;
  usualTime: string;
  usualPlace: string;
  description: string;
  extendedHealth: boolean;
  enforceHistory: boolean;
  stCommentStart: string;
  stCommentEnd: string;
  linkTraitMaxes: boolean;
  randomTraits: string;
  menuFile: string;
}

export interface GrapevineFile {
  kind: GrapevineFileKind;
  /** The Grapevine data version that wrote the file (3 for Grapevine 3.0x). */
  version: number;
  /** Present for game files only. */
  chronicle: ChronicleSettings | null;
  calendar: Calendar | null;
  aprSettings: AprSettings | null;
  experienceAwards: ExperienceAward[];
  templates: Template[];
  players: Player[];
  characters: Character[];
  queries: Query[];
  items: Item[];
  rotes: Rote[];
  locations: Location[];
  actions: Action[];
  plots: Plot[];
  rumors: Rumor[];
}
