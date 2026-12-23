export interface RatedItem {
  name: string;
  rating: number;
}

export interface TraitGroups {
  physical: RatedItem[];
  social: RatedItem[];
  mental: RatedItem[];
}

export interface LabeledValue {
  label: string;
  value: string;
}

/** A rating with a current and a maximum value, such as Blood or Rage. */
export interface CharacterTrack {
  label: string;
  current: number;
  maximum: number;
}

export interface Discipline {
  name: string;
  powers: {
    name: string;
    level: string;
  }[];
}

export interface ExperienceEntry {
  date: string;
  change: string;
  reason: string;
}

/**
 * Section headings that differ between character types, for example
 * Disciplines for vampires and Gifts for werewolves. A null heading hides
 * the section for types that do not have it.
 */
export interface SheetLabels {
  powers: string;
  rituals: string | null;
  bonds: string | null;
  boons: string | null;
}

export interface CharacterSheet {
  id: string;
  name: string;
  playerName: string;
  characterType: string;
  concept: string;
  status: string;
  characterId: string;
  narrator: string;
  dates: {
    starting: string;
    lastModified: string;
    printed: string;
  };
  experience: {
    unspent: number;
    earned: number;
    history: ExperienceEntry[];
  };
  /** Type-specific identity fields, in display order (Clan, Tribe, Tradition...). */
  identity: LabeledValue[];
  /** Type-specific ratings shown as tracks (Blood, Willpower, Rage...). */
  tracks: CharacterTrack[];
  /** Morality path, its rating, and virtues, for the types that have them. */
  morality: {
    path: string;
    /**
     * The path's rating on its 10-point scale (Humanity 6 of 10, for example);
     * null when the type has none. `permanent` is shown when it differs from
     * the current rating.
     */
    rating: { current: number; maximum: number; permanent: number } | null;
    aura: string;
    virtues: LabeledValue[];
  } | null;
  labels: SheetLabels;
  traits: {
    positive: TraitGroups;
    negative: TraitGroups;
  };
  abilities: RatedItem[];
  disciplines: Discipline[];
  specialTraits: string[];
  statusTraits: RatedItem[];
  rituals: string[];
  backgrounds: RatedItem[];
  influences: RatedItem[];
  miscellaneousTraits: string[];
  derangements: string[];
  bloodBonds: string[];
  boons: string[];
  merits: RatedItem[];
  flaws: RatedItem[];
  equipment: string[];
  healthLevels: RatedItem[];
  notes: string;
}

/** Section headings for vampire sheets. */
export const VAMPIRE_LABELS: SheetLabels = {
  powers: 'Disciplines',
  rituals: 'Rituals',
  bonds: 'Blood bonds / Vinculum',
  boons: 'Boons',
};
