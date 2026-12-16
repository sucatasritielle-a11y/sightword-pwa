import type { DailyStats, ProgressRecord, WordOverride } from '../types';

export interface SyncBundle {
  version: number;
  exportedAt: number;
  wordOverrides: WordOverride[];
  progress: ProgressRecord[];
  dailyStats: DailyStats[];
}

export function mergeWordOverrides(
  local: WordOverride[],
  remote: WordOverride[]
): WordOverride[] {
  const map = new Map<string, WordOverride>();
  for (const item of local) {
    map.set(item.wordId, item);
  }
  for (const item of remote) {
    const prev = map.get(item.wordId);
    if (!prev || (item.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
      map.set(item.wordId, item);
    }
  }
  return Array.from(map.values());
}

export function normalizeProgressRecord(p: ProgressRecord): ProgressRecord {
  const dueIso =
    typeof p.card.due === 'string' ? p.card.due : new Date(p.card.due).toISOString();
  const dueTs = Number.isFinite(p.dueTs) ? p.dueTs : new Date(dueIso).getTime();
  return {
    ...p,
    dueTs,
    card: {
      ...p.card,
      due: dueIso,
      last_review: p.card.last_review
        ? typeof p.card.last_review === 'string'
          ? p.card.last_review
          : new Date(p.card.last_review).toISOString()
        : undefined,
    },
  };
}

export function mergeProgressRecords(
  local: ProgressRecord[],
  remote: ProgressRecord[]
): ProgressRecord[] {
  const map = new Map<string, ProgressRecord>();
  for (const item of local) {
    map.set(item.wordId, normalizeProgressRecord(item));
  }
  for (const item of remote) {
    const norm = normalizeProgressRecord(item);
    const prev = map.get(norm.wordId);
    if (!prev || (norm.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
      map.set(norm.wordId, norm);
    }
  }
  return Array.from(map.values());
}

/**
 * Merge dailyStats by date using Set Union for completed sets,
 * and subtract completed words from pendingAgainIds so consolidated words never resurrect.
 */
export function mergeDailyStatsList(
  local: DailyStats[],
  remote: DailyStats[]
): DailyStats[] {
  const map = new Map<string, DailyStats>();
  for (const item of local) {
    map.set(item.date, item);
  }
  for (const r of remote) {
    const l = map.get(r.date);
    if (!l) {
      const done = new Set([...(r.reviewedIds || []), ...(r.newLearnedIds || [])]);
      map.set(r.date, {
        date: r.date,
        reviewedIds: Array.from(new Set(r.reviewedIds || [])),
        newLearnedIds: Array.from(new Set(r.newLearnedIds || [])),
        pendingAgainIds: Array.from(new Set(r.pendingAgainIds || [])).filter(
          (id) => !done.has(id)
        ),
        targetSnapshot: r.targetSnapshot || 30,
      });
    } else {
      const mergedReviewed = Array.from(
        new Set([...(l.reviewedIds || []), ...(r.reviewedIds || [])])
      );
      const mergedNew = Array.from(
        new Set([...(l.newLearnedIds || []), ...(r.newLearnedIds || [])])
      );
      const mergedDone = new Set([...mergedReviewed, ...mergedNew]);
      const mergedPending = Array.from(
        new Set([...(l.pendingAgainIds || []), ...(r.pendingAgainIds || [])])
      ).filter((id) => !mergedDone.has(id));

      map.set(r.date, {
        date: l.date,
        reviewedIds: mergedReviewed,
        newLearnedIds: mergedNew,
        pendingAgainIds: mergedPending,
        targetSnapshot: Math.max(l.targetSnapshot || 0, r.targetSnapshot || 0) || 30,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}
