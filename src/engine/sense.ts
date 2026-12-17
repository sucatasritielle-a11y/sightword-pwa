import type { MergedWord, SenseCard } from '../types';
import { isBasicA1, sortByFrequency, type FrequencyCandidate } from './frequency';

export interface SenseCandidate extends FrequencyCandidate {
  hasSenseCard?: boolean;
}

export interface SenseCardView {
  isCurated: boolean;
  core: string;
  visual: string;
  example: string;
  root: string;
  family: string[];
  collocations: string[];
  contrast: { word: string; note: string }[];
}

/**
 * Fallback core for words without a curated sense card:
 * use the primary (first) English sense so the core always matches the word's
 * main meaning and the shown example, never a random shorter side-sense.
 */
export function pickFallbackCore(senses: readonly { pos: string; en: string }[]): string {
  for (const s of senses) {
    const text = (s.en || '').trim();
    if (text) return text;
  }
  return '';
}

/**
 * Normalize a word into the six-element sense-card view model.
 * Curated words carry all six elements; other words gracefully fall back to
 * their existing English definition / example (zero-Chinese preserved).
 */
export function getSenseCardView(
  word: Pick<MergedWord, 'senses' | 'examples' | 'senseCard'>
): SenseCardView {
  const sc: SenseCard | undefined = word.senseCard;
  if (sc && sc.core && sc.core.trim()) {
    return {
      isCurated: true,
      core: sc.core.trim(),
      visual: (sc.visual || '').trim(),
      example: (sc.example || word.examples[0] || '').trim(),
      root: (sc.root || '').trim(),
      family: Array.isArray(sc.family) ? sc.family.filter(Boolean) : [],
      collocations: Array.isArray(sc.collocations) ? sc.collocations.filter(Boolean) : [],
      contrast: Array.isArray(sc.contrast) ? sc.contrast.filter((c) => c && c.word && c.note) : [],
    };
  }
  return {
    isCurated: false,
    core: pickFallbackCore(word.senses),
    visual: '',
    example: (word.examples[0] || '').trim(),
    root: '',
    family: [],
    collocations: [],
    contrast: [],
  };
}

/**
 * New-word order for the sense mode:
 *   1. Curated sense-card words first (high -> mid -> low, rank ascending)
 *   2. Remaining words of the book in frequency order
 *      (fallback pool honours the skipBasicA1 switch)
 * Curated words are all non-A1, so the switch never hides them.
 */
export function pickNewWordsBySense<T extends SenseCandidate>(
  candidates: readonly T[],
  quota: number,
  options: { skipBasicA1?: boolean } = {}
): string[] {
  if (quota <= 0) return [];
  const curated = sortByFrequency(candidates.filter((c) => Boolean(c.hasSenseCard)));
  const fallback = sortByFrequency(
    candidates.filter((c) => !c.hasSenseCard && !(options.skipBasicA1 && isBasicA1(c)))
  );
  return [...curated, ...fallback].slice(0, quota).map((c) => c.id);
}
