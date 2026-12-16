import type { Accent, MergedWord } from '../types';

const DEFAULT_CDN_BASES = [
  'https://fastly.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
  'https://gcore.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
  'https://cdn.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas',
];

function getBases(customMediaBaseUrl?: string): string[] {
  const trimmed = (customMediaBaseUrl || '').trim().replace(/\/+$/, '');
  return trimmed ? [trimmed, ...DEFAULT_CDN_BASES] : DEFAULT_CDN_BASES;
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

/**
 * Silently pre-cache today's queue images + audio into Service Worker CacheStorage.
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
        const imgUrl = getImageCandidates(current, customMediaBaseUrl)[0];
        if (imgUrl && imgUrl.startsWith('http')) {
          await fetch(imgUrl, { mode: 'cors' }).catch(() => {});
        }
        const audioUrl = getAudioCandidates(current, accent, customMediaBaseUrl)[0];
        if (audioUrl && audioUrl.startsWith('http')) {
          await fetch(audioUrl, { mode: 'cors' }).catch(() => {});
        }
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
