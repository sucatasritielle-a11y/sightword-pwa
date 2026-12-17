import fs from 'node:fs';
import path from 'node:path';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getSenseCardView,
  pickFallbackCore,
  pickNewWordsBySense,
  type SenseCandidate,
} from '../sense';
import { buildDailyPlan, computeNextProgress, submitCardRating } from '../scheduler';
import { db } from '../../db/database';
import type { BuiltinWord, DailyStats, QueueItem } from '../../types';

describe('sense card view model', () => {
  it('picks the shortest English sense as the fallback core', () => {
    expect(
      pickFallbackCore([
        { pos: 'n.', en: 'A very long definition that goes on and on with many extra words.' },
        { pos: 'n.', en: 'A short core.' },
        { pos: 'v.', en: 'Another longer one here.' },
      ])
    ).toBe('A short core.');
    expect(pickFallbackCore([])).toBe('');
  });

  it('passes through curated cards and falls back gracefully for others', () => {
    const curated = getSenseCardView({
      senses: [{ pos: 'v.', en: 'fallback definition' }],
      examples: ['fallback example'],
      senseCard: {
        core: 'to pull something into yourself',
        visual: 'a stick figure pulling a skill into its chest',
        example: 'She acquired a taste for coffee.',
        root: 'ac- + quaerere',
        family: ['acquisition (n.)'],
        collocations: ['acquire a skill'],
        contrast: [{ word: 'get', note: 'get is instant' }],
      },
    });
    expect(curated.isCurated).toBe(true);
    expect(curated.core).toBe('to pull something into yourself');
    expect(curated.visual).toContain('stick figure');
    expect(curated.example).toBe('She acquired a taste for coffee.');
    expect(curated.family).toEqual(['acquisition (n.)']);
    expect(curated.collocations).toEqual(['acquire a skill']);
    expect(curated.contrast).toEqual([{ word: 'get', note: 'get is instant' }]);

    const fallback = getSenseCardView({
      senses: [{ pos: 'n.', en: 'A long sense that keeps going.' }, { pos: 'n.', en: 'Short sense.' }],
      examples: ['An example sentence.'],
    });
    expect(fallback.isCurated).toBe(false);
    expect(fallback.core).toBe('Short sense.');
    expect(fallback.example).toBe('An example sentence.');
    expect(fallback.visual).toBe('');
    expect(fallback.collocations).toEqual([]);
  });
});

describe('sense mode new-word ordering', () => {
  const pool: SenseCandidate[] = [
    { id: 'basic', freqRank: 20, freqBand: 'high', cefr: 'A1', hasSenseCard: false },
    { id: 'plain', freqRank: 50, freqBand: 'high', cefr: 'B1', hasSenseCard: false },
    { id: 'cardMid', freqRank: 3000, freqBand: 'mid', cefr: 'B2', hasSenseCard: true },
    { id: 'cardHighB', freqRank: 400, freqBand: 'high', cefr: 'B2', hasSenseCard: true },
    { id: 'cardHighA', freqRank: 200, freqBand: 'high', cefr: 'B2', hasSenseCard: true },
  ];

  it('takes curated sense-card words first (frequency order), then the rest', () => {
    expect(pickNewWordsBySense(pool, 4)).toEqual(['cardHighA', 'cardHighB', 'cardMid', 'basic']);
    expect(pickNewWordsBySense(pool, 5)).toEqual([
      'cardHighA',
      'cardHighB',
      'cardMid',
      'basic',
      'plain',
    ]);
  });

  it('applies skipBasicA1 only to the fallback pool and honours quota', () => {
    expect(pickNewWordsBySense(pool, 4, { skipBasicA1: true })).toEqual([
      'cardHighA',
      'cardHighB',
      'cardMid',
      'plain',
    ]);
    expect(pickNewWordsBySense(pool, 0)).toEqual([]);
  });
});

function makeWord(id: string, overrides: Partial<BuiltinWord> = {}): BuiltinWord {
  return {
    id,
    word: id,
    books: ['CET4'],
    us: '/x/',
    uk: '/x/',
    cefr: 'B2',
    topic: 'test',
    senses: [{ pos: 'v.', en: `definition of ${id}` }],
    examples: [`example of ${id}`],
    source: 'word-atlas',
    freqRank: 500,
    freqBand: 'high',
    ...overrides,
  };
}

describe('scheduler in sense drill mode', () => {
  const now = new Date(2026, 11, 17, 10, 0, 0);

  beforeEach(async () => {
    await Promise.all([
      db.words.clear(),
      db.wordOverrides.clear(),
      db.progress.clear(),
      db.dailyStats.clear(),
      db.settings.clear(),
    ]);
  });

  it('presents every card as a sense card and puts curated words first', async () => {
    await db.words.bulkPut([
      makeWord('aaaplain', { freqRank: 10 }),
      makeWord('zzzcard', {
        freqRank: 900,
        senseCard: { core: 'core feel', visual: 'v', example: 'e', collocations: ['c'], contrast: [] },
      }),
    ]);

    const plan = await buildDailyPlan('ALL', 5, now, { drillOrder: 'sense' });
    expect(plan.queue.length).toBe(2);
    expect(plan.queue.every((q) => q.mode === 'sense')).toBe(true);
    expect(plan.queue.map((q) => q.wordId)).toEqual(['zzzcard', 'aaaplain']);
  });

  it('keeps due reviews as sense cards ahead of new words', async () => {
    await db.words.bulkPut([
      makeWord('dueword', { freqRank: 50 }),
      makeWord('newword', { freqRank: 60 }),
    ]);
    const prev = computeNextProgress('dueword', undefined, 'good', 'word2img', new Date(2026, 11, 1));
    await db.progress.put(prev);

    const plan = await buildDailyPlan('ALL', 5, now, { drillOrder: 'sense' });
    expect(plan.queue[0].wordId).toBe('dueword');
    expect(plan.queue[0].mode).toBe('sense');
    expect(plan.queue[0].isNew).toBe(false);
    expect(plan.queue[1].mode).toBe('sense');
  });

  it('re-queues a missed sense card as the same sense mode and records lastMode', async () => {
    await db.words.bulkPut([makeWord('focusword')]);
    const queue: QueueItem[] = [
      { wordId: 'focusword', mode: 'sense', isNew: true, isConsolidation: false },
      { wordId: 'x1', mode: 'sense', isNew: true, isConsolidation: false },
      { wordId: 'x2', mode: 'sense', isNew: true, isConsolidation: false },
      { wordId: 'x3', mode: 'sense', isNew: true, isConsolidation: false },
      { wordId: 'x4', mode: 'sense', isNew: true, isConsolidation: false },
    ];
    const stats: DailyStats = {
      date: '2026-12-17',
      reviewedIds: [],
      newLearnedIds: [],
      pendingAgainIds: [],
      targetSnapshot: 30,
    };

    const missed = await submitCardRating(queue, stats, 'again', now);
    expect(missed.nextStats.pendingAgainIds).toContain('focusword');
    const retry = missed.nextQueue.find((q) => q.wordId === 'focusword');
    expect(retry?.mode).toBe('sense');
    expect(retry?.isConsolidation).toBe(true);
    const saved = await db.progress.get('focusword');
    expect(saved?.lastMode).toBe('sense');

    // Move the re-queued retry card to the head, then pass it
    const retryQueue: QueueItem[] = [
      retry!,
      ...missed.nextQueue.filter((q) => q.wordId !== 'focusword'),
    ];
    const passed = await submitCardRating(retryQueue, missed.nextStats, 'good', now);
    expect(passed.nextStats.newLearnedIds).toContain('focusword');
    expect(passed.nextStats.pendingAgainIds).not.toContain('focusword');
  });
});

describe('curated sense card dataset', () => {
  const bankPath = path.resolve(process.cwd(), 'public/data/cet46_zero_zh.json');
  const bank: BuiltinWord[] = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
  const curated = bank.filter((w) => w.senseCard && w.senseCard.core);

  it('ships 200 unique curated cards, all English-only', () => {
    expect(curated.length).toBe(200);
    const cjk = /[\u4e00-\u9fff]/;
    for (const w of curated) {
      const sc = w.senseCard!;
      expect(sc.core.trim().length, w.id).toBeGreaterThan(8);
      expect(sc.visual && sc.visual.trim().length, w.id).toBeGreaterThan(5);
      expect(sc.example && sc.example.trim().length, w.id).toBeGreaterThan(8);
      expect((sc.collocations || []).length, w.id).toBeGreaterThan(0);
      expect((sc.contrast || []).length, w.id).toBeGreaterThan(0);
      expect(cjk.test(JSON.stringify(sc)), w.id).toBe(false);
    }
  });

  it('keeps the whole word bank zero-Chinese', () => {
    const raw = fs.readFileSync(bankPath, 'utf8');
    expect((raw.match(/[\u4e00-\u9fff]/g) || []).length).toBe(0);
  });
});
