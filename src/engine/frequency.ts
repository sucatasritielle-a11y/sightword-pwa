import type { FreqBand } from '../types';

export const FREQ_BAND_ORDER: Record<FreqBand, number> = {
  high: 0,
  mid: 1,
  low: 2,
};

export const FREQ_BAND_LABEL: Record<FreqBand, string> = {
  high: '高频',
  mid: '中频',
  low: '低频',
};

export const FREQ_BANDS: FreqBand[] = ['high', 'mid', 'low'];

// COCA rank thresholds: <=2000 high, 2001-5000 mid, >5000 / unranked low
export const FREQ_HIGH_MAX_RANK = 2000;
export const FREQ_MID_MAX_RANK = 5000;

export function bandOfRank(rank: number | undefined | null): FreqBand {
  const r = rank ?? 0;
  if (r > 0 && r <= FREQ_HIGH_MAX_RANK) return 'high';
  if (r > FREQ_HIGH_MAX_RANK && r <= FREQ_MID_MAX_RANK) return 'mid';
  return 'low';
}

export interface FrequencyCandidate {
  id: string;
  freqRank?: number;
  freqBand?: FreqBand;
  cefr?: string;
}

export function isBasicA1(candidate: { cefr?: string }): boolean {
  return (candidate.cefr || '').trim().toUpperCase() === 'A1';
}

function bandOf(c: FrequencyCandidate): FreqBand {
  return c.freqBand ?? bandOfRank(c.freqRank);
}

/**
 * High -> Mid -> Low; within a band by COCA/BNC rank ascending;
 * unranked (rank <= 0) always sorts last; id ascending as deterministic tie-break.
 */
export function sortByFrequency<T extends FrequencyCandidate>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => {
    const bandDiff = FREQ_BAND_ORDER[bandOf(a)] - FREQ_BAND_ORDER[bandOf(b)];
    if (bandDiff !== 0) return bandDiff;
    const rankA = a.freqRank && a.freqRank > 0 ? a.freqRank : Number.MAX_SAFE_INTEGER;
    const rankB = b.freqRank && b.freqRank > 0 ? b.freqRank : Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return a.id.localeCompare(b.id);
  });
}

export function pickNewWordsByFrequency<T extends FrequencyCandidate>(
  candidates: readonly T[],
  quota: number,
  options: { skipBasicA1?: boolean } = {}
): string[] {
  if (quota <= 0) return [];
  const pool = options.skipBasicA1
    ? candidates.filter((c) => !isBasicA1(c))
    : candidates;
  return sortByFrequency(pool)
    .slice(0, quota)
    .map((c) => c.id);
}
