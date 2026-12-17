import Dexie, { type Table } from 'dexie';
import type {
  ActiveBook,
  AppSettings,
  BuiltinWord,
  DailyStats,
  FreqBand,
  MergedWord,
  ProgressRecord,
  WordOverride,
} from '../types';
import { getStudyDate } from '../engine/studyDate';
import { bandOfRank, FREQ_BANDS, isBasicA1 } from '../engine/frequency';

export const CURRENT_SEED_VERSION = 3;

export const DEFAULT_SETTINGS: AppSettings = {
  dailyTarget: 30,
  accent: 'us',
  autoPlay: true,
  activeBook: 'CET4',
  drillOrder: 'fsrs',
  skipBasicA1: false,
  mediaBaseUrl: '',
  syncMode: 'direct',
  githubToken: '',
  gistId: '',
  lastSyncAt: 0,
  lastBackupAt: 0,
  seedVersion: 0,
  seedCompleted: false,
};

interface SettingRow {
  key: string;
  value: unknown;
}

class SightWordDB extends Dexie {
  words!: Table<BuiltinWord, string>;
  wordOverrides!: Table<WordOverride, string>;
  progress!: Table<ProgressRecord, string>;
  dailyStats!: Table<DailyStats, string>;
  settings!: Table<SettingRow, string>;

  constructor() {
    super('SightWordDB');
    this.version(1).stores({
      words: 'id, *books, cefr',
      wordOverrides: 'wordId, updatedAt, needsBetterImage, deleted, isCustom',
      progress: 'wordId, dueTs, state, updatedAt',
      dailyStats: 'date',
      settings: 'key',
    });
  }
}

export const db = new SightWordDB();

export async function safeDbWrite<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (err instanceof Error && err.name === 'QuotaExceededError') {
      throw new Error('手机浏览器存储空间不足，请前往「设置」清理离线媒体缓存或导出备份。');
    }
    throw err;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore unsupported environments
  }
  return false;
}

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.settings.toArray();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const result: AppSettings = { ...DEFAULT_SETTINGS };
  (Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]).forEach((k) => {
    if (map.has(k)) {
      (result as unknown as Record<string, unknown>)[k] = map.get(k);
    }
  });
  return result;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const entries = Object.entries(patch).map(([key, value]) => ({ key, value }));
  await safeDbWrite(() => db.settings.bulkPut(entries));
  return getSettings();
}

export async function ensureSeeded(onProgress?: (pct: number) => void): Promise<number> {
  const settings = await getSettings();
  if (settings.seedCompleted && settings.seedVersion >= CURRENT_SEED_VERSION) {
    const count = await db.words.count();
    if (count > 0) return count;
  }

  // Existing users already have a working local bank: if the upgraded bank
  // cannot be fetched (offline launch after an update), keep using the old
  // local data and retry on the next launch instead of blocking the whole app.
  const keepExistingOnFailure = async (): Promise<number | null> => {
    if (!settings.seedCompleted) return null;
    const existing = await db.words.count();
    return existing > 0 ? existing : null;
  };

  let res: Response;
  try {
    res = await fetch(
      `${import.meta.env.BASE_URL}data/cet46_zero_zh.json?v=${CURRENT_SEED_VERSION}`
    );
  } catch (err) {
    const kept = await keepExistingOnFailure();
    if (kept !== null) return kept;
    throw err;
  }
  if (!res.ok) {
    const kept = await keepExistingOnFailure();
    if (kept !== null) return kept;
    throw new Error(`内置词库加载失败 (HTTP ${res.status})`);
  }
  let rawList: BuiltinWord[];
  try {
    rawList = await res.json();
  } catch (err) {
    const kept = await keepExistingOnFailure();
    if (kept !== null) return kept;
    throw err;
  }
  const normalized = rawList.map((item) => ({
    ...item,
    id: item.word.trim().toLowerCase(),
  }));

  const CHUNK_SIZE = 500;
  for (let i = 0; i < normalized.length; i += CHUNK_SIZE) {
    const chunk = normalized.slice(i, i + CHUNK_SIZE);
    await safeDbWrite(() => db.words.bulkPut(chunk));
    onProgress?.(Math.min(99, Math.round(((i + chunk.length) / normalized.length) * 100)));
  }

  await updateSettings({
    seedVersion: CURRENT_SEED_VERSION,
    seedCompleted: true,
  });
  onProgress?.(100);
  return normalized.length;
}

export function mergeWord(
  builtin: BuiltinWord | undefined,
  override: WordOverride | undefined
): MergedWord | null {
  if (override?.deleted) return null;
  if (!builtin && !override) return null;

  if (!builtin && override) {
    return {
      id: override.wordId,
      word: override.word || override.wordId,
      books: override.books && override.books.length > 0 ? override.books : ['CUSTOM'],
      us: override.us || '',
      uk: override.uk || '',
      cefr: override.cefr || '',
      topic: override.topic || 'custom',
      senses: override.senses || [],
      examples: override.examples || [],
      source: 'custom',
      imageUrl: override.imageUrl,
      customImageDataUrl: override.customImageDataUrl,
      audioUsUrl: override.audioUsUrl,
      audioUkUrl: override.audioUkUrl,
      needsBetterImage: override.needsBetterImage,
      updatedAt: override.updatedAt,
    };
  }

  const base = builtin!;
  return {
    id: base.id,
    word: override?.word ?? base.word,
    books: override?.books ?? base.books,
    us: override?.us ?? base.us,
    uk: override?.uk ?? base.uk,
    cefr: override?.cefr ?? base.cefr,
    topic: override?.topic ?? base.topic,
    senses: override?.senses && override.senses.length > 0 ? override.senses : base.senses,
    examples: override?.examples && override.examples.length > 0 ? override.examples : base.examples,
    source: base.source,
    freqRank: base.freqRank,
    freqBand: base.freqBand,
    senseCard: base.senseCard,
    imageUrl: override?.imageUrl,
    customImageDataUrl: override?.customImageDataUrl,
    audioUsUrl: override?.audioUsUrl,
    audioUkUrl: override?.audioUkUrl,
    needsBetterImage: override?.needsBetterImage,
    updatedAt: override?.updatedAt,
  };
}

/**
 * Unified book word ID accessor (includes custom words & filters soft-deleted records).
 */
export async function getBookWordIds(activeBook: ActiveBook): Promise<string[]> {
  const allOverrides = await db.wordOverrides.toArray();
  const deletedSet = new Set(allOverrides.filter((o) => o.deleted).map((o) => o.wordId));

  if (activeBook === 'CUSTOM') {
    return allOverrides
      .filter((o) => !o.deleted && (o.isCustom || o.books?.includes('CUSTOM')))
      .map((o) => o.wordId);
  }

  let builtinIds: string[];
  if (activeBook === 'ALL') {
    builtinIds = (await db.words.toCollection().primaryKeys()) as string[];
  } else {
    builtinIds = (await db.words.where('books').equals(activeBook).primaryKeys()) as string[];
  }

  const idSet = new Set<string>();
  for (const id of builtinIds) {
    if (!deletedSet.has(id)) idSet.add(id);
  }
  for (const ov of allOverrides) {
    if (ov.deleted) continue;
    if (activeBook === 'ALL' || ov.books?.includes(activeBook)) {
      idSet.add(ov.wordId);
    }
  }
  return Array.from(idSet);
}

/**
 * Batch fetch and merge words from `words` + `wordOverrides`, dropping soft-deleted entries.
 */
export async function getMergedWords(ids: string[]): Promise<MergedWord[]> {
  if (ids.length === 0) return [];
  const [builtins, overrides] = await Promise.all([
    db.words.bulkGet(ids),
    db.wordOverrides.bulkGet(ids),
  ]);
  const out: MergedWord[] = [];
  for (let i = 0; i < ids.length; i++) {
    const merged = mergeWord(builtins[i], overrides[i]);
    if (merged) out.push(merged);
  }
  return out;
}

export async function getMergedWord(wordId: string): Promise<MergedWord | null> {
  const [builtin, override] = await Promise.all([
    db.words.get(wordId),
    db.wordOverrides.get(wordId),
  ]);
  return mergeWord(builtin, override);
}

export interface FrequencyBandStat {
  band: FreqBand;
  total: number;
  learned: number;
}

/**
 * Per-band progress for the frequency drill mode inside the active book.
 * `learned` = word already has an FSRS progress record (introduced at least once).
 * When `skipBasicA1` is true, CEFR A1 words are excluded from both total and learned.
 */
export async function getFrequencyBandStats(
  activeBook: ActiveBook,
  skipBasicA1 = false
): Promise<FrequencyBandStat[]> {
  const ids = await getBookWordIds(activeBook);
  const [builtins, overrides, progressKeys] = await Promise.all([
    db.words.bulkGet(ids),
    db.wordOverrides.bulkGet(ids),
    db.progress.toCollection().primaryKeys(),
  ]);
  const learnedSet = new Set(progressKeys as string[]);
  const stats: Record<FreqBand, FrequencyBandStat> = {
    high: { band: 'high', total: 0, learned: 0 },
    mid: { band: 'mid', total: 0, learned: 0 },
    low: { band: 'low', total: 0, learned: 0 },
  };

  for (let i = 0; i < ids.length; i++) {
    const builtin = builtins[i];
    const override = overrides[i];
    const cefr = override?.cefr ?? builtin?.cefr ?? '';
    if (skipBasicA1 && isBasicA1({ cefr })) continue;
    const band = builtin?.freqBand ?? bandOfRank(builtin?.freqRank ?? 0);
    const bucket = stats[band];
    bucket.total++;
    if (learnedSet.has(ids[i])) bucket.learned++;
  }

  return FREQ_BANDS.map((band) => stats[band]);
}

export interface SenseCardStat {
  total: number;
  learned: number;
}

/**
 * Coverage of curated sense cards inside the active book:
 * `total` = words carrying a curated sense card, `learned` = those already studied.
 */
export async function getSenseCardStats(activeBook: ActiveBook): Promise<SenseCardStat> {
  const ids = await getBookWordIds(activeBook);
  const [builtins, progressKeys] = await Promise.all([
    db.words.bulkGet(ids),
    db.progress.toCollection().primaryKeys(),
  ]);
  const learnedSet = new Set(progressKeys as string[]);
  let total = 0;
  let learned = 0;
  for (let i = 0; i < ids.length; i++) {
    if (!builtins[i]?.senseCard?.core) continue;
    total++;
    if (learnedSet.has(ids[i])) learned++;
  }
  return { total, learned };
}

export async function getOrCreateDailyStats(
  dateStr: string = getStudyDate(),
  targetSnapshot: number = 30
): Promise<DailyStats> {
  const existing = await db.dailyStats.get(dateStr);
  if (existing) return existing;
  const fresh: DailyStats = {
    date: dateStr,
    reviewedIds: [],
    newLearnedIds: [],
    pendingAgainIds: [],
    targetSnapshot,
  };
  await safeDbWrite(() => db.dailyStats.put(fresh));
  return fresh;
}
