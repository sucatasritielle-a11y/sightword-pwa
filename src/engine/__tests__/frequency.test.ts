import { describe, expect, it } from 'vitest';
import {
  bandOfRank,
  pickNewWordsByFrequency,
  sortByFrequency,
  type FrequencyCandidate,
} from '../frequency';

describe('frequency bands (COCA/BNC rank)', () => {
  it('maps rank thresholds to high / mid / low and treats 0/undefined as low', () => {
    expect(bandOfRank(1)).toBe('high');
    expect(bandOfRank(2000)).toBe('high');
    expect(bandOfRank(2001)).toBe('mid');
    expect(bandOfRank(5000)).toBe('mid');
    expect(bandOfRank(5001)).toBe('low');
    expect(bandOfRank(0)).toBe('low');
    expect(bandOfRank(undefined)).toBe('low');
  });
});

describe('frequency ordering', () => {
  const pool: FrequencyCandidate[] = [
    { id: 'zeta', freqRank: 300, freqBand: 'high', cefr: 'B2' },
    { id: 'beta', freqRank: 300, freqBand: 'high', cefr: 'B2' },
    { id: 'alpha', freqRank: 50, freqBand: 'high', cefr: 'A1' },
    { id: 'mid2', freqRank: 4500, freqBand: 'mid', cefr: 'B1' },
    { id: 'mid1', freqRank: 2500, freqBand: 'mid', cefr: 'B1' },
    { id: 'low2', freqRank: 9000, freqBand: 'low', cefr: 'C1' },
    { id: 'unranked', freqRank: 0, freqBand: 'low', cefr: 'C1' },
    { id: 'low1', freqRank: 6000, freqBand: 'low', cefr: 'B2' },
  ];

  it('orders high -> mid -> low, rank ascending, unranked last, id tie-break', () => {
    expect(sortByFrequency(pool).map((c) => c.id)).toEqual([
      'alpha',
      'beta',
      'zeta',
      'mid1',
      'mid2',
      'low1',
      'low2',
      'unranked',
    ]);
  });

  it('respects quota and keeps A1 words by default', () => {
    expect(pickNewWordsByFrequency(pool, 3)).toEqual(['alpha', 'beta', 'zeta']);
  });

  it('skips CEFR A1 words only when skipBasicA1 is enabled', () => {
    expect(pickNewWordsByFrequency(pool, 3, { skipBasicA1: true })).toEqual([
      'beta',
      'zeta',
      'mid1',
    ]);
  });

  it('derives band from rank when freqBand is missing and handles empty quota', () => {
    const raw: FrequencyCandidate[] = [
      { id: 'a', freqRank: 2100 },
      { id: 'b', freqRank: 100 },
    ];
    expect(pickNewWordsByFrequency(raw, 1)).toEqual(['b']);
    expect(pickNewWordsByFrequency(raw, 0)).toEqual([]);
  });
});
