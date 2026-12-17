import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs';
import {
  db,
  getBookWordIds,
  getMergedWords,
  getOrCreateDailyStats,
  safeDbWrite,
} from '../db/database';
import type {
  ActiveBook,
  DailyStats,
  DrillOrder,
  ProgressRecord,
  QueueItem,
  RatingChoice,
  ReviewMode,
  SerializedFsrsCard,
  UndoSnapshot,
} from '../types';
import { endOfStudyDay, getStudyDate } from './studyDate';
import { pickNewWordsByFrequency, type FrequencyCandidate } from './frequency';
import { pickNewWordsBySense } from './sense';

// Explicitly disable short-term minute steps so Hard/Good always schedule >= 1 day
// and never fight with our in-session consolidation queue.
const scheduler = fsrs({ enable_short_term: false });

export function serializeCard(card: Card): SerializedFsrsCard {
  return {
    due: card.due instanceof Date ? card.due.toISOString() : new Date(card.due).toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review
      ? card.last_review instanceof Date
        ? card.last_review.toISOString()
        : new Date(card.last_review).toISOString()
      : undefined,
  };
}

export function deserializeCard(raw: SerializedFsrsCard): Card {
  return {
    due: new Date(raw.due),
    stability: raw.stability,
    difficulty: raw.difficulty,
    elapsed_days: raw.elapsed_days,
    scheduled_days: raw.scheduled_days,
    learning_steps: raw.learning_steps ?? 0,
    reps: raw.reps,
    lapses: raw.lapses,
    state: raw.state,
    last_review: raw.last_review ? new Date(raw.last_review) : undefined,
  };
}

export function nextReviewMode(lastMode?: ReviewMode): ReviewMode {
  // 3-mode rotation: word2img -> img2word -> word2sense -> word2img
  // ('sense' belongs to the sense drill mode; switching back restarts at word2img)
  if (lastMode === 'word2img') return 'img2word';
  if (lastMode === 'img2word') return 'word2sense';
  return 'word2img';
}

export interface DailyPlanResult {
  date: string;
  stats: DailyStats;
  queue: QueueItem[];
  dueTotal: number;
  newCountInQueue: number;
  reviewCountInQueue: number;
  doneCount: number;
  targetTotal: number;
}

export interface DailyPlanOptions {
  drillOrder?: DrillOrder;
  skipBasicA1?: boolean;
}

/**
 * Build today's study queue with strict daily total cap:
 *   U = reviewedIds ∪ newLearnedIds ∪ pendingAgainIds
 *   R = max(0, T - |U|)
 *   1. Always keep pendingAgainIds (never truncated if T is lowered)
 *   2. Fill due review words up to R
 *   3. Fill remaining quota with unseen new words
 *      - drillOrder 'fsrs': existing key order (review-first smart mode)
 *      - drillOrder 'frequency': strict high -> mid -> low band, COCA/BNC rank ascending
 *      - drillOrder 'sense': curated sense-card words first, then frequency order
 *      - in 'sense' mode every card (new + review + retry) is presented as a sense card
 */
export async function buildDailyPlan(
  activeBook: ActiveBook,
  dailyTarget: number,
  now: Date = new Date(),
  options: DailyPlanOptions = {}
): Promise<DailyPlanResult> {
  const drillOrder: DrillOrder = options.drillOrder ?? 'fsrs';
  const skipBasicA1 = options.skipBasicA1 ?? false;
  const senseMode = drillOrder === 'sense';
  const today = getStudyDate(now);
  const cutoffTs = endOfStudyDay(today);
  const stats = await getOrCreateDailyStats(today, dailyTarget);

  const doneSet = new Set([...stats.reviewedIds, ...stats.newLearnedIds]);
  const pendingAgainClean = stats.pendingAgainIds.filter((id) => !doneSet.has(id));
  const occupiedSet = new Set([...doneSet, ...pendingAgainClean]);

  const remainingQuota = Math.max(0, dailyTarget - occupiedSet.size);

  // 1. Restore pendingAgainIds (filter deleted via getMergedWords)
  const pendingMerged = await getMergedWords(pendingAgainClean);
  const pendingProgress = await db.progress.bulkGet(pendingMerged.map((w) => w.id));
  const pendingQueue: QueueItem[] = pendingMerged.map((w, idx) => ({
    wordId: w.id,
    mode: senseMode ? 'sense' : nextReviewMode(pendingProgress[idx]?.lastMode),
    isNew: (pendingProgress[idx]?.card.reps ?? 0) <= 1,
    isConsolidation: true,
  }));

  // 2. Query due reviews via numeric dueTs index
  const dueProgress = await db.progress.where('dueTs').belowOrEqual(cutoffTs).toArray();
  const bookWordIdSet = new Set(await getBookWordIds(activeBook));

  const eligibleDue = dueProgress
    .filter((p) => bookWordIdSet.has(p.wordId) && !occupiedSet.has(p.wordId))
    .sort((a, b) => a.dueTs - b.dueTs);

  const selectedDue = eligibleDue.slice(0, remainingQuota);
  const reviewQueue: QueueItem[] = selectedDue.map((p) => ({
    wordId: p.wordId,
    mode: senseMode ? 'sense' : nextReviewMode(p.lastMode),
    isNew: false,
    isConsolidation: false,
  }));

  // 3. Remaining quota goes to new words (primaryKeys diff, no full-table deserialize)
  const newQuota = Math.max(0, remainingQuota - reviewQueue.length);
  const newQueue: QueueItem[] = [];
  if (newQuota > 0) {
    const learnedKeys = new Set(
      (await db.progress.toCollection().primaryKeys()) as string[]
    );
    let candidateNewIds: string[] = [];
    if (drillOrder === 'frequency' || senseMode) {
      const unlearnedIds: string[] = [];
      for (const id of bookWordIdSet) {
        if (!learnedKeys.has(id) && !occupiedSet.has(id)) unlearnedIds.push(id);
      }
      const [builtins, overrides] = await Promise.all([
        db.words.bulkGet(unlearnedIds),
        db.wordOverrides.bulkGet(unlearnedIds),
      ]);
      const candidates: FrequencyCandidate[] = unlearnedIds.map((id, idx) => {
        const builtin = builtins[idx];
        const override = overrides[idx];
        return {
          id,
          freqRank: builtin?.freqRank,
          freqBand: builtin?.freqBand,
          cefr: override?.cefr ?? builtin?.cefr ?? '',
        };
      });
      if (senseMode) {
        const senseCandidates = candidates.map((c, idx) => ({
          ...c,
          hasSenseCard: Boolean(builtins[idx]?.senseCard?.core),
        }));
        candidateNewIds = pickNewWordsBySense(senseCandidates, newQuota, { skipBasicA1 });
      } else {
        candidateNewIds = pickNewWordsByFrequency(candidates, newQuota, { skipBasicA1 });
      }
    } else {
      for (const id of bookWordIdSet) {
        if (!learnedKeys.has(id) && !occupiedSet.has(id)) {
          candidateNewIds.push(id);
          if (candidateNewIds.length >= newQuota) break;
        }
      }
    }
    for (const id of candidateNewIds) {
      newQueue.push({
        wordId: id,
        mode: senseMode ? 'sense' : 'intro',
        isNew: true,
        isConsolidation: false,
      });
    }
  }

  // Interleave reviews and new words gently (pendingAgain first, then reviews, then new)
  const queue: QueueItem[] = [...pendingQueue, ...reviewQueue, ...newQueue];

  return {
    date: today,
    stats,
    queue,
    dueTotal: eligibleDue.length + pendingQueue.length,
    newCountInQueue: newQueue.length,
    reviewCountInQueue: reviewQueue.length + pendingQueue.length,
    doneCount: doneSet.size,
    targetTotal: dailyTarget,
  };
}

/**
 * Pure FSRS rating calculation for unit-testing & submission.
 */
export function computeNextProgress(
  wordId: string,
  prev: ProgressRecord | undefined,
  rating: RatingChoice,
  currentMode: ReviewMode,
  now: Date = new Date()
): ProgressRecord {
  const baseCard: Card = prev ? deserializeCard(prev.card) : createEmptyCard(now);
  const fsrsRating =
    rating === 'again' ? Rating.Again : rating === 'hard' ? Rating.Hard : Rating.Good;
  const scheduled = scheduler.repeat(baseCard, now)[fsrsRating].card;
  const serialized = serializeCard(scheduled);
  const dueTs = new Date(serialized.due).getTime();

  return {
    wordId,
    dueTs,
    state: serialized.state,
    card: serialized,
    lastMode: currentMode,
    updatedAt: now.getTime(),
  };
}

export interface SubmitResult {
  nextQueue: QueueItem[];
  nextStats: DailyStats;
  undoSnapshot: UndoSnapshot;
}

/**
 * Advance queue for intro card (no FSRS write; insert test 4-6 cards ahead).
 */
export function advanceIntroCard(
  currentQueue: QueueItem[],
  stats: DailyStats
): { nextQueue: QueueItem[]; undoSnapshot: UndoSnapshot } {
  const [head, ...rest] = currentQueue;
  const insertAt = Math.min(rest.length, Math.max(3, Math.min(5, rest.length)));
  const testItem: QueueItem = {
    wordId: head.wordId,
    mode: 'img2word', // first test after intro checks image -> word recall!
    isNew: true,
    isConsolidation: false,
  };
  const nextQueue = [...rest.slice(0, insertAt), testItem, ...rest.slice(insertAt)];
  return {
    nextQueue,
    undoSnapshot: {
      wordId: head.wordId,
      prevProgress: undefined,
      prevDailyStats: structuredClone(stats),
      prevQueue: structuredClone(currentQueue),
    },
  };
}

/**
 * Submit a rating (again / hard / good) for the head test card.
 * - First test today writes FSRS once.
 * - Again adds to pendingAgainIds and re-inserts 3-5 cards ahead.
 * - Consolidation re-tests do NOT re-call fsrs.repeat(); passing Good moves out of pendingAgainIds.
 */
export async function submitCardRating(
  currentQueue: QueueItem[],
  stats: DailyStats,
  rating: RatingChoice,
  now: Date = new Date()
): Promise<SubmitResult> {
  const [head, ...rest] = currentQueue;
  const prevProgress = await db.progress.get(head.wordId);
  const undoSnapshot: UndoSnapshot = {
    wordId: head.wordId,
    prevProgress: prevProgress ? structuredClone(prevProgress) : undefined,
    prevDailyStats: structuredClone(stats),
    prevQueue: structuredClone(currentQueue),
  };

  const modeForRecord: ReviewMode = head.mode === 'intro' ? 'img2word' : head.mode;
  let latestProgress = prevProgress;

  // Only invoke FSRS on first test (not consolidation re-tests)
  if (!head.isConsolidation) {
    latestProgress = computeNextProgress(head.wordId, prevProgress, rating, modeForRecord, now);
    await safeDbWrite(() => db.progress.put(latestProgress!));
  } else if (prevProgress) {
    // Update lastMode on consolidation pass without altering FSRS parameters
    const updatedProgress: ProgressRecord = {
      ...prevProgress,
      lastMode: modeForRecord,
      updatedAt: now.getTime(),
    };
    latestProgress = updatedProgress;
    await safeDbWrite(() => db.progress.put(updatedProgress));
  }

  const nextStats: DailyStats = {
    ...stats,
    reviewedIds: [...stats.reviewedIds],
    newLearnedIds: [...stats.newLearnedIds],
    pendingAgainIds: [...stats.pendingAgainIds],
  };

  let nextQueue: QueueItem[];

  if (rating === 'again') {
    if (!nextStats.pendingAgainIds.includes(head.wordId)) {
      nextStats.pendingAgainIds.push(head.wordId);
    }
    const insertAt = Math.min(rest.length, Math.max(3, Math.min(4, rest.length)));
    const retryItem: QueueItem = {
      wordId: head.wordId,
      // A missed sense quiz is re-tested with the same quiz type so word->meaning sticks.
      // A missed sense card stays a sense card for the same reason.
      mode:
        head.mode === 'sense'
          ? 'sense'
          : modeForRecord === 'word2sense'
            ? 'word2sense'
            : nextReviewMode(modeForRecord),
      isNew: head.isNew,
      isConsolidation: true,
    };
    nextQueue = [...rest.slice(0, insertAt), retryItem, ...rest.slice(insertAt)];
  } else {
    // Hard or Good: remove from pendingAgainIds and record done
    nextStats.pendingAgainIds = nextStats.pendingAgainIds.filter((id) => id !== head.wordId);
    const isActuallyNew = head.isNew || (latestProgress?.card.reps ?? 0) <= 1;
    if (isActuallyNew) {
      if (!nextStats.newLearnedIds.includes(head.wordId)) {
        nextStats.newLearnedIds.push(head.wordId);
      }
    } else {
      if (!nextStats.reviewedIds.includes(head.wordId)) {
        nextStats.reviewedIds.push(head.wordId);
      }
    }
    nextQueue = rest;
  }

  await safeDbWrite(() => db.dailyStats.put(nextStats));

  return { nextQueue, nextStats, undoSnapshot };
}

export async function restoreUndoSnapshot(snapshot: UndoSnapshot): Promise<void> {
  if (snapshot.prevProgress) {
    await safeDbWrite(() => db.progress.put(snapshot.prevProgress!));
  } else {
    await safeDbWrite(() => db.progress.delete(snapshot.wordId));
  }
  await safeDbWrite(() => db.dailyStats.put(snapshot.prevDailyStats));
}
