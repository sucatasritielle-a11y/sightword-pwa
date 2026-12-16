import { db } from '../db/database';
import type { MergedWord } from '../types';

export interface QuizPoolEntry {
  id: string;
  pos: string;
  en: string;
}

export interface SenseQuizOption {
  wordId: string;
  pos: string;
  text: string;
  isCorrect: boolean;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: readonly T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function normalizeDef(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function capitalizeFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Build a 4-option "word -> English definition" quiz for a target word.
 * - Correct option = target's primary English sense (senses[0]).
 * - 3 distractors come from other words in the pool, same POS preferred.
 * - Deterministic per word id, so re-tests of the same word show the same options.
 * - Strictly English-only (keeps the zero-Chinese constraint).
 */
export function buildSenseQuiz(target: MergedWord, pool: readonly QuizPoolEntry[]): SenseQuizOption[] {
  const correctSense = target.senses[0];
  const correctText = (correctSense?.en || '').trim();
  const correctPos = (correctSense?.pos || '').trim();
  if (!correctText) return [];

  const correctKey = normalizeDef(correctText);
  const targetWordRe = target.id ? new RegExp(`\\b${escapeRegExp(target.id)}\\b`, 'i') : null;

  const samePos: QuizPoolEntry[] = [];
  const otherPos: QuizPoolEntry[] = [];
  for (const entry of pool) {
    if (entry.id === target.id) continue;
    const key = normalizeDef(entry.en);
    if (!key || key === correctKey) continue;
    // Avoid distractors whose definition mentions the target word (ambiguous).
    if (targetWordRe && targetWordRe.test(entry.en)) continue;
    if (entry.pos === correctPos) samePos.push(entry);
    else otherPos.push(entry);
  }

  const rand = mulberry32(hashString(target.id));
  const picked: QuizPoolEntry[] = [];
  const pickedKeys = new Set<string>();
  const tryPick = (list: QuizPoolEntry[]) => {
    for (const entry of shuffle(list, rand)) {
      if (picked.length >= 3) return;
      const key = normalizeDef(entry.en);
      if (pickedKeys.has(key)) continue;
      pickedKeys.add(key);
      picked.push(entry);
    }
  };
  tryPick(samePos);
  if (picked.length < 3) tryPick(otherPos);

  const options: SenseQuizOption[] = [
    { wordId: target.id, pos: correctPos, text: capitalizeFirst(correctText), isCorrect: true },
    ...picked.map((entry) => ({
      wordId: entry.id,
      pos: entry.pos,
      text: capitalizeFirst(entry.en),
      isCorrect: false,
    })),
  ];
  return shuffle(options, rand);
}

let poolPromise: Promise<QuizPoolEntry[]> | null = null;

/**
 * Load the distractor pool once per session (primary English sense of every built-in word).
 */
export function loadQuizPool(): Promise<QuizPoolEntry[]> {
  if (!poolPromise) {
    poolPromise = db.words
      .toArray()
      .then((words) =>
        words
          .map((w) => ({
            id: w.id,
            pos: (w.senses[0]?.pos || '').trim(),
            en: (w.senses[0]?.en || '').trim(),
          }))
          .filter((e) => e.en.length > 0)
      )
      .catch((err) => {
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}
