import { describe, expect, it } from 'vitest';
import { endOfStudyDay, getStudyDate } from '../studyDate';
import { computeNextProgress } from '../scheduler';
import {
  mergeDailyStatsList,
  mergeProgressRecords,
  mergeWordOverrides,
} from '../../sync/merge';

describe('studyDate (04:00 local rollover)', () => {
  it('treats 03:59 AM as previous study day and 04:00 AM as current study day', () => {
    const before = new Date(2026, 11, 16, 3, 59, 0);
    const at = new Date(2026, 11, 16, 4, 0, 0);
    expect(getStudyDate(before)).toBe('2026-12-15');
    expect(getStudyDate(at)).toBe('2026-12-16');
    expect(endOfStudyDay('2026-12-16')).toBe(new Date(2026, 11, 17, 4, 0, 0, 0).getTime() - 1);
  });
});

describe('FSRS scheduler (enable_short_term: false)', () => {
  it('schedules Hard and Good at least 1 day ahead with numeric dueTs', () => {
    const now = new Date('2026-12-16T08:00:00.000Z');
    const hardRec = computeNextProgress('library', undefined, 'hard', 'img2word', now);
    const goodRec = computeNextProgress('library', undefined, 'good', 'word2img', now);

    expect(Number.isFinite(hardRec.dueTs)).toBe(true);
    expect(hardRec.dueTs - now.getTime()).toBeGreaterThanOrEqual(23 * 60 * 60 * 1000);
    expect(goodRec.dueTs - now.getTime()).toBeGreaterThanOrEqual(23 * 60 * 60 * 1000);
    expect(typeof goodRec.card.due).toBe('string');
  });
});

describe('Sync merge invariants', () => {
  it('prevents consolidated pendingAgainIds from resurrecting after Set Union merge', () => {
    const local = [
      {
        date: '2026-12-16',
        reviewedIds: ['apple', 'library'],
        newLearnedIds: ['compromise'],
        pendingAgainIds: [],
        targetSnapshot: 30,
      },
    ];
    const remote = [
      {
        date: '2026-12-16',
        reviewedIds: ['apple', 'banana'],
        newLearnedIds: [],
        pendingAgainIds: ['library', 'inevitable'],
        targetSnapshot: 30,
      },
    ];
    const merged = mergeDailyStatsList(local, remote);
    expect(merged).toHaveLength(1);
    expect(merged[0].reviewedIds.sort()).toEqual(['apple', 'banana', 'library']);
    expect(merged[0].newLearnedIds).toEqual(['compromise']);
    // 'library' was completed locally, so it must NOT resurrect in pendingAgainIds; 'inevitable' stays
    expect(merged[0].pendingAgainIds).toEqual(['inevitable']);
  });

  it('preserves soft-delete tombstones in wordOverrides LWW merge', () => {
    const merged = mergeWordOverrides(
      [{ wordId: 'foo', word: 'foo', deleted: true, updatedAt: 200 }],
      [{ wordId: 'foo', word: 'foo', deleted: false, updatedAt: 100 }]
    );
    expect(merged[0].deleted).toBe(true);
  });

  it('rehydrates numeric dueTs from synced ISO strings', () => {
    const now = new Date('2026-12-16T08:00:00.000Z');
    const rec = computeNextProgress('test', undefined, 'good', 'word2img', now);
    const corrupted = { ...rec, dueTs: Number.NaN };
    const merged = mergeProgressRecords([], [corrupted]);
    expect(merged[0].dueTs).toBe(new Date(rec.card.due).getTime());
  });
});
