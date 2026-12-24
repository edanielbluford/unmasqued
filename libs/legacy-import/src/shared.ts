/**
 * Enum tables and rules shared by the binary and XML readers. Values come
 * from PublicTypes.bas and the VB6 class modules in the Grapevine 3.01 source.
 */

import type {
  CauseEffectKind,
  CharacterBase,
  ExperienceChangeType,
  ListDisplay,
  Race,
  RumorCategory,
  TraitList,
  WraithEthnos,
} from './model.ts';

/** Newest data version known; Grapevine 3.0x writes 3. */
export const MAX_KNOWN_VERSION = 3;

/** Grapevine compares versions as Doubles, so allow for float rounding. */
export const atLeast = (version: number, required: number) => version >= required - 1e-9;

export const RACE_CODES: Record<number, Race> = {
  2: 'vampire',
  3: 'werewolf',
  4: 'mortal',
  5: 'changeling',
  6: 'wraith',
  7: 'mage',
  8: 'fera',
  9: 'various',
  10: 'mummy',
  11: 'kueiJin',
  12: 'hunter',
  13: 'demon',
};

export const LIST_DISPLAYS: Record<number, ListDisplay> = {
  [-1]: 'default',
  0: 'simple',
  1: 'multiplier',
  2: 'multiplierDot',
  3: 'dot',
  4: 'cost',
  5: 'noteOnly',
  6: 'costOnly',
  7: 'dotSeparate',
  8: 'simpleDots',
  9: 'simpleNumber',
  10: 'simpleNote',
};

export const EXPERIENCE_CHANGES: Record<number, ExperienceChangeType> = {
  0: 'earned',
  1: 'deducted',
  2: 'setEarned',
  3: 'spent',
  4: 'unspent',
  5: 'setUnspent',
  6: 'comment',
};

export const CAUSE_EFFECT_KINDS: Record<number, CauseEffectKind> = {
  0: 'none',
  1: 'action',
  2: 'plot',
  4: 'rumor',
};

export const RUMOR_CATEGORIES: Record<number, RumorCategory> = {
  0: 'general',
  1: 'influence',
  2: 'race',
  3: 'group',
  4: 'subgroup',
  5: 'personal',
};

export const ETHNOS: Record<number, WraithEthnos> = { 0: 'wraith', 1: 'risen', 2: 'spectre' };

/** Grapevine's default trait maximum for each attribute category. */
export const DEFAULT_TRAIT_MAX = 11;

/** Value of `list.Count` in VB6: entries for atomic lists, summed values otherwise. */
export function traitCount(list: TraitList): number {
  if (list.atomic) {
    return list.traits.length;
  }
  return list.traits.reduce((sum, trait) => sum + (Number.parseFloat(trait.value) || 0), 0);
}

/**
 * Files older than 2.397 have no stored trait maximums. Grapevine raised all
 * three to the largest of the stored maximum and the attribute counts.
 */
export function inferTraitMaxes(
  c: Pick<CharacterBase, 'physical' | 'social' | 'mental'>,
  physicalMax = DEFAULT_TRAIT_MAX,
): CharacterBase['traitMaxes'] {
  const max = Math.max(physicalMax, traitCount(c.physical), traitCount(c.social), traitCount(c.mental));
  return { physical: max, social: max, mental: max };
}

/** An empty trait list with Grapevine's defaults, for lists absent from a file. */
export function emptyTraitList(name: string, negative = false): TraitList {
  return { name, alphabetized: true, atomic: false, negative, display: 'multiplier', traits: [] };
}
