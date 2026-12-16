import { describe, expect, it } from 'vitest';
import type { MergedWord } from '../../types';
import { buildSenseQuiz, normalizeDef, type QuizPoolEntry } from '../quiz';
import { nextReviewMode } from '../scheduler';

function makeWord(id: string, pos: string, en: string): MergedWord {
  return {
    id,
    word: id,
    books: ['CET4'],
    us: '',
    uk: '',
    cefr: 'B1',
    topic: 'test',
    senses: [{ pos, en }],
    examples: [],
    source: 'word-atlas',
  };
}

const pool: QuizPoolEntry[] = [
  { id: 'national', pos: 'adj.', en: 'relating to a whole country or its people' },
  { id: 'local', pos: 'adj.', en: 'relating to a small area or neighbourhood' },
  { id: 'global', pos: 'adj.', en: 'covering or affecting the whole world' },
  { id: 'rural', pos: 'adj.', en: 'connected with the countryside' },
  { id: 'patriotic', pos: 'adj.', en: 'showing strong love for your national country' },
  { id: 'invest', pos: 'v.', en: 'to put money into something to make a profit' },
  { id: 'library', pos: 'n.', en: 'a place where people read or borrow books' },
];

describe('word -> English definition quiz', () => {
  const target = makeWord('national', 'adj.', 'relating to a whole country or its people');

  it('builds 4 options with exactly one correct and same-POS distractors', () => {
    const quiz = buildSenseQuiz(target, pool);
    expect(quiz).toHaveLength(4);
    expect(quiz.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(quiz.find((o) => o.isCorrect)?.text).toBe(
      'Relating to a whole country or its people'
    );
    expect(quiz.filter((o) => !o.isCorrect).every((o) => o.pos === 'adj.')).toBe(true);
    // Ambiguity guard: definitions mentioning the target word are never used as distractors
    expect(quiz.some((o) => o.text.includes('patriotic'))).toBe(false);
    expect(quiz.some((o) => /national/i.test(o.text) && !o.isCorrect)).toBe(false);
  });

  it('is deterministic per word and never repeats a definition', () => {
    const a = buildSenseQuiz(target, pool);
    const b = buildSenseQuiz(target, pool);
    expect(a.map((o) => o.text)).toEqual(b.map((o) => o.text));
    expect(new Set(a.map((o) => normalizeDef(o.text))).size).toBe(a.length);
  });

  it('fills from other POS when same-POS pool is too small', () => {
    const smallPool: QuizPoolEntry[] = [
      { id: 'national', pos: 'adj.', en: 'relating to a whole country or its people' },
      { id: 'local', pos: 'adj.', en: 'relating to a small area or neighbourhood' },
      { id: 'invest', pos: 'v.', en: 'to put money into something to make a profit' },
      { id: 'library', pos: 'n.', en: 'a place where people read or borrow books' },
    ];
    const quiz = buildSenseQuiz(target, smallPool);
    expect(quiz).toHaveLength(4);
    expect(quiz.filter((o) => o.isCorrect)).toHaveLength(1);
  });

  it('returns empty array when the word has no English sense', () => {
    const empty = makeWord('empty', 'n.', '');
    expect(buildSenseQuiz(empty, pool)).toEqual([]);
  });
});

describe('review mode rotation', () => {
  it('cycles word2img -> img2word -> word2sense -> word2img', () => {
    expect(nextReviewMode(undefined)).toBe('word2img');
    expect(nextReviewMode('word2img')).toBe('img2word');
    expect(nextReviewMode('img2word')).toBe('word2sense');
    expect(nextReviewMode('word2sense')).toBe('word2img');
  });
});
