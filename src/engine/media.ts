import type { Accent, MergedWord } from '../types';

const DEFAULT_CDN_BASES = [
  'https://fastly.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
  'https://gcore.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
  'https://cdn.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
  'https://quantil.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
  'https://testingcf.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
  'https://raw.githubusercontent.com/designfuchen/word-atlas/main/public/atlas',
];

// Session-level CDN health: remember which base actually worked / failed so
// later cards and prefetches skip dead nodes instead of timing out on each one.
let preferredBase: string | null = null;
const failedBases = new Set<string>();

function matchDefaultBase(url: string): string | null {
  return DEFAULT_CDN_BASES.find((b) => url.startsWith(b)) ?? null;
}

export function noteMediaSuccess(url: string): void {
  const base = matchDefaultBase(url);
  if (!base) return;
  failedBases.delete(base);
  preferredBase = base;
}

export function noteMediaFailure(url: string): void {
  const base = matchDefaultBase(url);
  if (!base) return;
  failedBases.add(base);
  if (preferredBase === base) preferredBase = null;
}

function orderedDefaultBases(): string[] {
  const healthy: string[] = [];
  const broken: string[] = [];
  for (const base of DEFAULT_CDN_BASES) {
    if (failedBases.has(base)) broken.push(base);
    else healthy.push(base);
  }
  if (preferredBase && healthy.includes(preferredBase)) {
    return [preferredBase, ...healthy.filter((b) => b !== preferredBase), ...broken];
  }
  return [...healthy, ...broken];
}

function getBases(customMediaBaseUrl?: string): string[] {
  const trimmed = (customMediaBaseUrl || '').trim().replace(/\/+$/, '');
  const defaults = orderedDefaultBases();
  return trimmed ? [trimmed, ...defaults] : defaults;
}

export function getImageCandidates(word: MergedWord, customMediaBaseUrl?: string): string[] {
  const list: string[] = [];
  if (word.customImageDataUrl) list.push(word.customImageDataUrl);
  if (word.imageUrl) list.push(word.imageUrl);
  if (word.source === 'word-atlas') {
    const encoded = encodeURIComponent(word.id);
    for (const base of getBases(customMediaBaseUrl)) {
      list.push(`${base}/img/${encoded}.webp`);
    }
  }
  return list;
}

export function getAudioCandidates(
  word: MergedWord,
  accent: Accent,
  customMediaBaseUrl?: string
): string[] {
  const list: string[] = [];
  const customUrl = accent === 'us' ? word.audioUsUrl : word.audioUkUrl;
  const fallbackCustomUrl = accent === 'us' ? word.audioUkUrl : word.audioUsUrl;
  if (customUrl) list.push(normalizeProtocol(customUrl));
  if (fallbackCustomUrl) list.push(normalizeProtocol(fallbackCustomUrl));

  if (word.source === 'word-atlas') {
    const encoded = encodeURIComponent(word.id);
    for (const base of getBases(customMediaBaseUrl)) {
      list.push(`${base}/audio/${accent}/${encoded}.mp3`);
    }
  }
  return list;
}

export function normalizeProtocol(url: string): string {
  return url.startsWith('//') ? `https:${url}` : url;
}

const PREFETCH_TIMEOUT_MS = 5000;

/**
 * Try candidate URLs in order with a hard timeout so one blocked CDN node
 * never stalls the prefetch worker; remembers the first working base.
 */
async function prefetchFirstOk(urls: string[]): Promise<boolean> {
  if (urls.length === 0) return false;
  if (!urls[0].startsWith('http')) return true; // data: URL already local
  for (const url of urls) {
    if (!url.startsWith('http')) continue;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PREFETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { mode: 'cors', signal: controller.signal });
      if (res.ok) {
        noteMediaSuccess(url);
        return true;
      }
      noteMediaFailure(url);
    } catch {
      noteMediaFailure(url);
    } finally {
      clearTimeout(timer);
    }
  }
  return false;
}

/**
 * Silently pre-cache today's queue images + audio into Service Worker CacheStorage.
 * Falls through CDN candidates on failure so the working mirror lands in cache.
 */
export async function prefetchMediaForWords(
  words: MergedWord[],
  accent: Accent,
  customMediaBaseUrl: string,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  if (words.length === 0) return;
  const total = words.length;
  let done = 0;

  const CONCURRENCY = 4;
  let idx = 0;

  const worker = async () => {
    while (idx < words.length) {
      const current = words[idx++];
      try {
        await prefetchFirstOk(getImageCandidates(current, customMediaBaseUrl));
        await prefetchFirstOk(getAudioCandidates(current, accent, customMediaBaseUrl));
      } catch {
        // best-effort silent prefetch
      } finally {
        done++;
        onProgress?.(done, total);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, words.length) }, () => worker()));
}

/**
 * Compress a user-selected local image to WebP (max width 480px, target <= 40 KB)
 * so it stays tiny for IndexedDB and GitHub Gist independent file sync.
 */
export async function compressImageToWebP(file: File, maxBytes = 40 * 1024): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxWidth = 480;
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 不可用');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const qualities = [0.78, 0.65, 0.52, 0.4, 0.3];
  let best = '';
  for (const q of qualities) {
    const dataUrl = canvas.toDataURL('image/webp', q);
    best = dataUrl;
    const approxBytes = Math.ceil((dataUrl.length * 3) / 4);
    if (approxBytes <= maxBytes) {
      return dataUrl;
    }
  }
  return best;
}
