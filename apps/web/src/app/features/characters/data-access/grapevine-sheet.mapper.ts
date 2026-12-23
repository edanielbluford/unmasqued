import type {
  Boon,
  Character,
  ExperienceEntry as GrapevineExperienceEntry,
  Temper,
  TraitList,
  TraitListKey,
} from '@unmasqued/legacy-import';
import type {
  CharacterSheet,
  CharacterTrack,
  Discipline,
  LabeledValue,
  RatedItem,
  SheetLabels,
  TraitGroups,
} from '../models/character-sheet';
import { VAMPIRE_LABELS } from '../models/character-sheet';

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC', // Grapevine dates carry no time zone; they are stored as UTC wall time.
});

export function formatDate(iso: string | null): string {
  return iso ? DATE_FORMAT.format(new Date(iso)) : '—';
}

const ordinal = (n: number) => {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
  return `${n}${suffix}`;
};

const field = (label: string, value: string | number): LabeledValue => ({
  label,
  value: String(value ?? ''),
});

const track = (label: string, temper: Temper): CharacterTrack => ({
  label,
  current: temper.temporary,
  maximum: temper.permanent,
});

/** Morality paths are rated out of 10; the scale grows if a file has a higher rating. */
const PATH_SCALE = 10;

/** A morality path's current (temporary) rating on its 10-point scale. */
const pathRating = (temper: Temper) => ({
  current: temper.temporary,
  maximum: Math.max(PATH_SCALE, temper.permanent, temper.temporary),
  permanent: temper.permanent,
});

/** A trait's count, which Grapevine stores as text. Non-numeric counts read as 1. */
function rating(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 1;
}

/** The trait name with its note, as Grapevine prints it: "Animal Ken (Spec: Beasts)". */
const nameWithNote = (name: string, note: string) => (note ? `${name} (${note})` : name);

function rated(list: TraitList | undefined): RatedItem[] {
  return (list?.traits ?? []).map((trait) => ({
    name: nameWithNote(trait.name, trait.note),
    rating: rating(trait.value),
  }));
}

/** Plain text entries; counts above one are shown as "×N". */
function texts(list: TraitList | undefined): string[] {
  return (list?.traits ?? []).map((trait) => {
    const count = rating(trait.value);
    const withNote = nameWithNote(trait.name, trait.note);
    return list?.atomic || count === 1 ? withNote : `${withNote} ×${count}`;
  });
}

/**
 * Group powers the way Grapevine names them, "Group: Power" (for example
 * "Animalism: Feral Whispers"), keeping the file order. The note usually holds
 * the level ("basic", "int."); without one, the count is shown.
 */
function powerGroups(list: TraitList | undefined, fallbackGroup: string): Discipline[] {
  const groups = new Map<string, Discipline>();
  for (const trait of list?.traits ?? []) {
    const separator = trait.name.indexOf(':');
    const [group, power] =
      separator > 0
        ? [trait.name.slice(0, separator).trim(), trait.name.slice(separator + 1).trim()]
        : [fallbackGroup, trait.name];
    let discipline = groups.get(group);
    if (!discipline) {
      discipline = { name: group, powers: [] };
      groups.set(group, discipline);
    }
    discipline.powers.push({ name: power, level: trait.note || `×${rating(trait.value)}` });
  }
  return [...groups.values()];
}

function traitGroups(c: Character, negative: boolean): TraitGroups {
  return negative
    ? { physical: rated(c.physicalNegative), social: rated(c.socialNegative), mental: rated(c.mentalNegative) }
    : { physical: rated(c.physical), social: rated(c.social), mental: rated(c.mental) };
}

const SIGNS: Record<GrapevineExperienceEntry['changeType'], (change: number) => string> = {
  earned: (n) => `+${n}`,
  unspent: (n) => `+${n}`,
  deducted: (n) => `−${n}`,
  spent: (n) => `−${n}`,
  setEarned: (n) => `= ${n} earned`,
  setUnspent: (n) => `= ${n} unspent`,
  comment: () => '—',
  unknown: (n) => String(n),
};

function boonText(boon: Boon): string {
  const kind = boon.boonType ? `${boon.boonType} boon` : 'Boon';
  const direction = boon.isOwed ? `owed to ${boon.characterName}` : `owed by ${boon.characterName}`;
  return boon.description ? `${kind} ${direction}: ${boon.description}` : `${kind} ${direction}`;
}

/** Long text fields a type has besides notes, shown in the notes section. */
function joinNotes(sections: [string, string][]): string {
  return sections
    .filter(([, text]) => text.trim())
    .map(([heading, text]) => (heading ? `${heading}\n${text.trim()}` : text.trim()))
    .join('\n\n');
}

/** Renown trait lists and similar, listed as "Honor: Loyal". */
function prefixed(c: Character, entries: [TraitListKey, string][]): string[] {
  return entries.flatMap(([key, prefix]) => texts(c.lists[key]).map((text) => `${prefix}: ${text}`));
}

interface TypeView {
  characterType: string;
  concept: string[];
  identity: LabeledValue[];
  tracks: CharacterTrack[];
  morality: CharacterSheet['morality'];
  labels: SheetLabels;
  powers: TraitListKey;
  specialTraits: string[];
  rituals: TraitListKey | null;
  miscellaneous: string[];
  bonds: string[];
  boons: string[];
  extraNotes: [string, string][];
}

const NO_POWERS_LABELS = { rituals: null, bonds: null, boons: null };

/** The parts of the sheet that differ between Grapevine character types. */
function typeView(c: Character): TypeView {
  const base = {
    morality: null,
    specialTraits: [],
    rituals: null,
    miscellaneous: [],
    bonds: [],
    boons: [],
    extraNotes: [],
  };
  switch (c.race) {
    case 'vampire':
      return {
        ...base,
        characterType: 'Vampire',
        concept: [c.clan, c.sect],
        identity: [
          field('Clan', c.clan),
          field('Generation', c.generation ? ordinal(c.generation) : ''),
          field('Sect', c.sect),
          field('Title', c.title),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
          field('Coterie', c.coterie),
          field('Sire', c.sire),
        ],
        tracks: [track('Blood', c.blood), track('Willpower', c.willpower)],
        morality: {
          path: c.path || 'Morality',
          rating: pathRating(c.pathTraits),
          aura: [c.aura, c.auraBonus].filter(Boolean).join(' '),
          virtues: [
            field('Conscience / Conviction', c.conscience.permanent),
            field('Self-control / Instinct', c.selfControl.permanent),
            field('Courage', c.courage.permanent),
          ],
        },
        labels: VAMPIRE_LABELS,
        powers: 'disciplines',
        rituals: 'rituals',
        miscellaneous: texts(c.lists.miscellaneous),
        bonds: texts(c.lists.bloodBonds),
        boons: c.boons.map(boonText),
      };
    case 'werewolf':
    case 'fera': {
      const isWerewolf = c.race === 'werewolf';
      return {
        ...base,
        characterType: isWerewolf ? 'Werewolf' : 'Fera',
        concept: [isWerewolf ? c.tribe : c.fera, c.auspice],
        identity: [
          isWerewolf ? field('Tribe', c.tribe) : field('Fera', c.fera),
          field('Breed', c.breed),
          field('Auspice', c.auspice),
          field('Rank', c.rank),
          field('Pack', c.pack),
          field('Totem', c.totem),
          ...(isWerewolf ? [field('Camp', c.camp)] : []),
          field('Position', c.position),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
          field('Notoriety', c.notoriety),
        ],
        tracks: [
          track('Rage', c.rage),
          track('Gnosis', c.gnosis),
          track('Willpower', c.willpower),
          track('Honor', c.honor),
          track('Glory', c.glory),
          track('Wisdom', c.wisdom),
        ],
        labels: { powers: 'Gifts', rituals: 'Rites', bonds: null, boons: null },
        powers: 'gifts',
        rituals: 'rites',
        specialTraits: texts(c.lists.features),
        miscellaneous: prefixed(c, [
          ['honor', 'Honor'],
          ['glory', 'Glory'],
          ['wisdom', 'Wisdom'],
        ]),
      };
    }
    case 'mage':
      return {
        ...base,
        characterType: 'Mage',
        concept: [c.tradition, c.essence],
        identity: [
          field('Tradition', c.tradition),
          field('Essence', c.essence),
          field('Faction', c.faction),
          field('Cabal', c.cabal),
          field('Rank', c.rank),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
        ],
        tracks: [
          track('Willpower', c.willpower),
          track('Arete', c.arete),
          track('Quintessence', c.quintessence),
          track('Paradox', c.paradox),
        ],
        labels: { powers: 'Spheres', rituals: 'Rotes', bonds: null, boons: null },
        powers: 'spheres',
        rituals: 'rotes',
        specialTraits: texts(c.lists.resonance),
        miscellaneous: prefixed(c, [['reputation', 'Reputation']]),
        extraNotes: [['Foci', c.foci]],
      };
    case 'changeling':
      return {
        ...base,
        characterType: 'Changeling',
        concept: [c.kith, c.court],
        identity: [
          field('Kith', c.kith),
          field('Seeming', c.seeming),
          field('Court', c.court),
          field('House', c.house),
          field('Seelie legacy', c.seelieLegacy),
          field('Unseelie legacy', c.unseelieLegacy),
          field('Threshold', c.threshold),
          field('Title', c.title),
        ],
        tracks: [track('Glamour', c.glamour), track('Banality', c.banality), track('Willpower', c.willpower)],
        labels: { powers: 'Arts', ...NO_POWERS_LABELS },
        powers: 'arts',
        specialTraits: prefixed(c, [['realms', 'Realm']]),
        extraNotes: [['Oaths', c.oaths]],
      };
    case 'wraith':
      return {
        ...base,
        characterType: 'Wraith',
        concept: [c.guild, c.legion],
        identity: [
          field('Ethnos', c.ethnos === 'unknown' ? '' : c.ethnos[0]!.toUpperCase() + c.ethnos.slice(1)),
          field('Guild', c.guild),
          field('Legion', c.legion),
          field('Faction', c.faction),
          field('Rank', c.rank),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
          field('Shadow archetype', c.shadowArchetype),
          field('Shadow player', c.shadowPlayer),
        ],
        tracks: [
          track('Pathos', c.pathos),
          track('Corpus', c.corpus),
          track('Willpower', c.willpower),
          track('Angst', c.angst),
        ],
        labels: { powers: 'Arcanoi', ...NO_POWERS_LABELS },
        powers: 'arcanoi',
        specialTraits: prefixed(c, [['thorns', 'Thorn']]),
        extraNotes: [
          ['Passions', c.passions],
          ['Fetters', c.fetters],
          ['Life', c.life],
          ['Death', c.death],
          ['Haunt', c.haunt],
          ['Regret', c.regret],
          ['Dark passions', c.darkPassions],
        ],
      };
    case 'mortal':
      return {
        ...base,
        characterType: 'Mortal',
        concept: [c.association, c.motivation],
        identity: [
          field('Association', c.association),
          field('Motivation', c.motivation),
          field('Regnant', c.regnant),
          field('Title', c.title),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
        ],
        tracks: [
          track('Willpower', c.willpower),
          track('Blood', c.blood),
          track('True Faith', c.trueFaith),
        ],
        morality: {
          path: 'Humanity',
          rating: pathRating(c.humanity),
          aura: '',
          virtues: [
            field('Conscience', c.conscience.permanent),
            field('Self-control', c.selfControl.permanent),
            field('Courage', c.courage.permanent),
          ],
        },
        labels: { powers: 'Numina', ...NO_POWERS_LABELS },
        powers: 'numina',
        miscellaneous: prefixed(c, [['humanity', 'Humanity']]),
        extraNotes: [['Other', c.other]],
      };
    case 'mummy':
      return {
        ...base,
        characterType: 'Mummy',
        concept: [c.amenti],
        identity: [field('Amenti', c.amenti), field('Nature', c.nature), field('Demeanor', c.demeanor)],
        tracks: [
          track('Willpower', c.willpower),
          track('Sekhem', c.sekhem),
          track('Balance', c.balance),
          track('Memory', c.memory),
          track('Integrity', c.integrity),
          track('Joy', c.joy),
          track('Ba', c.ba),
          track('Ka', c.ka),
        ],
        labels: { powers: 'Hekau', rituals: 'Rituals', bonds: null, boons: null },
        powers: 'hekau',
        rituals: 'rituals',
        specialTraits: prefixed(c, [['spells', 'Spell']]),
        miscellaneous: prefixed(c, [['humanity', 'Humanity']]),
        extraNotes: [['Inheritance', c.inheritance]],
      };
    case 'kueiJin':
      return {
        ...base,
        characterType: 'Kuei-jin',
        concept: [c.direction, c.dharma],
        identity: [
          field('Dharma', c.dharma),
          field('Direction', c.direction),
          field('Station', c.station),
          field('Balance', c.balance),
          field('P’o archetype', c.poArchetype),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
        ],
        tracks: [
          track('Hun', c.hun),
          track('P’o', c.po),
          track('Yin Chi', c.yinChi),
          track('Yang Chi', c.yangChi),
          track('Demon Chi', c.demonChi),
          track('Dharma', c.dharmaTraits),
          track('Willpower', c.willpower),
        ],
        labels: { powers: 'Disciplines', rituals: 'Rites', bonds: null, boons: null },
        powers: 'disciplines',
        rituals: 'rites',
        miscellaneous: prefixed(c, [['guanxi', 'Guanxi']]),
      };
    case 'hunter':
      return {
        ...base,
        characterType: 'Hunter',
        concept: [c.creed, c.camp],
        identity: [
          field('Creed', c.creed),
          field('Camp', c.camp),
          field('Handle', c.handle),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
        ],
        tracks: [
          track('Conviction', c.conviction),
          track('Willpower', c.willpower),
          track('Mercy', c.mercy),
          track('Vision', c.vision),
          track('Zeal', c.zeal),
        ],
        labels: { powers: 'Edges', ...NO_POWERS_LABELS },
        powers: 'edges',
      };
    case 'demon':
      return {
        ...base,
        characterType: 'Demon',
        concept: [c.house, c.faction],
        identity: [
          field('House', c.house),
          field('Faction', c.faction),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
        ],
        tracks: [track('Torment', c.torment), track('Faith', c.faith), track('Willpower', c.willpower)],
        morality: {
          path: '',
          rating: null,
          aura: '',
          virtues: [
            field('Conscience', c.conscience.permanent),
            field('Conviction', c.conviction.permanent),
            field('Courage', c.courage.permanent),
          ],
        },
        labels: { powers: 'Lore', ...NO_POWERS_LABELS },
        powers: 'lore',
        specialTraits: prefixed(c, [['visage', 'Apocalyptic form']]),
      };
    case 'various':
      return {
        ...base,
        characterType: c.class || 'Other',
        concept: [c.subclass, c.affinity],
        identity: [
          field('Class', c.class),
          field('Subclass', c.subclass),
          field('Affinity', c.affinity),
          field('Plane', c.plane),
          field('Brood', c.brood),
          field('Nature', c.nature),
          field('Demeanor', c.demeanor),
        ],
        // "Various" characters keep their tempers in a trait list.
        tracks: (c.lists.tempers?.traits ?? []).map((t) => ({
          label: t.name,
          current: rating(t.value),
          maximum: rating(t.value),
        })),
        labels: { powers: 'Powers', ...NO_POWERS_LABELS },
        powers: 'powers',
        extraNotes: [['Other', c.other]],
      };
  }
}

/**
 * Convert a character read from a Grapevine file into a character sheet.
 *
 * @param id A unique, URL-safe id for the sheet.
 * @param printedOn The date to show as "Date printed".
 */
export function toCharacterSheet(c: Character, id: string, printedOn = new Date()): CharacterSheet {
  const view = typeView(c);
  return {
    id,
    name: c.name || 'Unnamed character',
    playerName: c.player || (c.isNpc ? 'Non-player character' : '—'),
    characterType: view.characterType,
    concept: view.concept.filter(Boolean).join(' · '),
    status: c.status || (c.isNpc ? 'NPC' : '—'),
    characterId: c.id,
    narrator: c.narrator,
    dates: {
      starting: formatDate(c.startDate),
      lastModified: formatDate(c.lastModified),
      printed: formatDate(printedOn.toISOString()),
    },
    experience: {
      unspent: c.experience.unspent,
      earned: c.experience.earned,
      history: c.experience.history.map((entry) => ({
        date: formatDate(entry.date),
        change: SIGNS[entry.changeType](entry.change),
        reason: entry.reason,
      })),
    },
    identity: view.identity,
    tracks: view.tracks,
    morality: view.morality,
    labels: view.labels,
    traits: { positive: traitGroups(c, false), negative: traitGroups(c, true) },
    abilities: rated(c.lists.abilities),
    disciplines: powerGroups(c.lists[view.powers], view.labels.powers),
    specialTraits: view.specialTraits,
    statusTraits: rated(c.lists.status),
    rituals: view.rituals ? texts(c.lists[view.rituals]) : [],
    backgrounds: rated(c.lists.backgrounds),
    influences: rated(c.lists.influences),
    miscellaneousTraits: view.miscellaneous,
    derangements: texts(c.lists.derangements),
    bloodBonds: view.bonds,
    boons: view.boons,
    merits: rated(c.lists.merits),
    flaws: rated(c.lists.flaws),
    equipment: texts(c.lists.equipment),
    healthLevels: rated(c.lists.health),
    notes: joinNotes([['', c.notes], ['Biography', c.biography], ...view.extraNotes]),
  };
}
