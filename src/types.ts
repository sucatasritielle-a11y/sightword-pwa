export type BookTag = 'CET4' | 'CET6' | 'CUSTOM';
export type ActiveBook = 'CET4' | 'CET6' | 'ALL' | 'CUSTOM';
export type Accent = 'us' | 'uk';
export type StudyMode = 'intro' | 'word2img' | 'img2word' | 'word2sense' | 'sense';
export type ReviewMode = 'word2img' | 'img2word' | 'word2sense' | 'sense';
export type SyncMode = 'direct' | 'proxy';
export type RatingChoice = 'again' | 'hard' | 'good';
export type FreqBand = 'high' | 'mid' | 'low';
export type DrillOrder = 'fsrs' | 'frequency' | 'sense';

export interface WordSense {
  pos: string;
  en: string;
}

/**
 * Curated "native-speaker sense card" (母语者词感卡).
 * All fields are strictly English-only to keep the zero-Chinese constraint.
 */
export interface SenseContrast {
  word: string;
  note: string;
}

export interface SenseCard {
  core: string; // one-line core feel: what a native speaker pictures in mind
  visual?: string; // short stick-figure scene description
  example?: string; // soul example grown from the picture
  root?: string; // etymology / affix note
  family?: string[]; // word family / derivatives
  collocations?: string[]; // high-frequency chunks
  contrast?: SenseContrast[]; // synonym discrimination
}

export interface BuiltinWord {
  id: string; // normalized lowercase headword
  word: string;
  books: string[];
  us: string;
  uk: string;
  cefr: string;
  topic: string;
  senses: WordSense[];
  examples: string[];
  source: 'word-atlas';
  freqRank?: number; // COCA rank, falling back to BNC; 0 = unranked
  freqBand?: FreqBand;
  senseCard?: SenseCard; // curated sense card (only present for the 200 curated words)
}

export interface WordOverride {
  wordId: string; // normalized lowercase headword
  word?: string;
  books?: string[];
  us?: string;
  uk?: string;
  cefr?: string;
  topic?: string;
  senses?: WordSense[];
  examples?: string[];
  imageUrl?: string;
  customImageDataUrl?: string; // <= 40KB WebP data URL
  audioUsUrl?: string;
  audioUkUrl?: string;
  needsBetterImage?: boolean;
  deleted?: boolean;
  isCustom?: boolean;
  updatedAt: number;
}

export interface MergedWord {
  id: string;
  word: string;
  books: string[];
  us: string;
  uk: string;
  cefr: string;
  topic: string;
  senses: WordSense[];
  examples: string[];
  source: 'word-atlas' | 'custom';
  freqRank?: number;
  freqBand?: FreqBand;
  senseCard?: SenseCard;
  imageUrl?: string;
  customImageDataUrl?: string;
  audioUsUrl?: string;
  audioUkUrl?: string;
  needsBetterImage?: boolean;
  updatedAt?: number;
}

export interface SerializedFsrsCard {
  due: string; // ISO string
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps?: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string; // ISO string
}

export interface ProgressRecord {
  wordId: string;
  dueTs: number; // Unix ms numeric index
  state: number;
  card: SerializedFsrsCard;
  lastMode: ReviewMode;
  updatedAt: number;
}

export interface DailyStats {
  date: string; // YYYY-MM-DD (local 04:00 rollover)
  reviewedIds: string[];
  newLearnedIds: string[];
  pendingAgainIds: string[];
  targetSnapshot: number;
}

export interface AppSettings {
  dailyTarget: number;
  accent: Accent;
  autoPlay: boolean;
  activeBook: ActiveBook;
  drillOrder: DrillOrder; // 'fsrs' = review-first smart order, 'frequency' = new words high -> mid -> low
  skipBasicA1: boolean; // frequency mode only: skip CEFR A1 words
  mediaBaseUrl: string; // optional custom R2 URL
  syncMode: SyncMode;
  githubToken: string;
  gistId: string;
  lastSyncAt: number;
  lastBackupAt: number;
  seedVersion: number;
  seedCompleted: boolean;
}

export interface QueueItem {
  wordId: string;
  mode: StudyMode;
  isNew: boolean;
  isConsolidation: boolean; // true when re-queued after Again or intro
}

export interface UndoSnapshot {
  wordId: string;
  prevProgress: ProgressRecord | undefined;
  prevDailyStats: DailyStats;
  prevQueue: QueueItem[];
}
