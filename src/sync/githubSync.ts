import { db, safeDbWrite, updateSettings } from '../db/database';
import type { AppSettings, DailyStats, ProgressRecord, SyncMode, WordOverride } from '../types';
import {
  mergeDailyStatsList,
  mergeProgressRecords,
  mergeWordOverrides,
  type SyncBundle,
} from './merge';

const GIST_DESCRIPTION = 'SightWord PWA Sync Vault (Auto-managed)';
const FILE_OVERRIDES = 'sightword_custom_words.json';
const FILE_PROGRESS = 'sightword_progress.json';
const IMG_PREFIX = 'img_';
const IMG_SUFFIX = '.b64';
export const MAX_CUSTOM_IMAGES = 200;
const TIMEOUT_MS = 8000;

interface GistFileEntry {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GistResponse {
  id: string;
  description?: string;
  updated_at?: string;
  files: Record<string, GistFileEntry>;
}

function buildFetchUrl(target: string, syncMode: SyncMode): string {
  if (syncMode === 'proxy') {
    return `/api/gist-proxy?target=${encodeURIComponent(target)}`;
  }
  return target;
}

async function fetchWithTimeout(
  target: string,
  syncMode: SyncMode,
  token: string,
  init: RequestInit = {}
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const headers = new Headers(init.headers);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/vnd.github+json');
    }
    return await fetch(buildFetchUrl(target, syncMode), {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        '连接 GitHub 超时（8 秒熔断）。建议切换为「同源代理」模式，或先用下方「导出本地 JSON」经微信/QQ 手动同步。'
      );
    }
    throw new Error(
      '网络异常，无法连接同步服务。请检查网络、切换「同源代理」或使用本地 JSON 导入导出。'
    );
  } finally {
    clearTimeout(timer);
  }
}

function diagnoseHttpError(res: Response): Error {
  if (res.status === 401) {
    return new Error('Token 无效或已过期（401）。请重新生成 GitHub Fine-grained PAT。');
  }
  if (res.status === 403) {
    const retryAfter = res.headers.get('retry-after');
    if (retryAfter) {
      return new Error(`触发 GitHub 接口限流（403），请 ${retryAfter} 秒后再试。`);
    }
    return new Error(
      'Token 权限不足（403）。请确认勾选了 User permissions → Gists: Read and write。'
    );
  }
  if (res.status === 404) {
    return new Error('未找到对应的私有 Gist（404，可能已被删除）。请点击「测试并初始化」重建。');
  }
  if (res.status === 429) {
    return new Error('请求过于频繁（429），请稍后再试。');
  }
  return new Error(`GitHub 同步接口返回异常（HTTP ${res.status}）。`);
}

async function readGistFileContent(
  file: GistFileEntry | undefined,
  syncMode: SyncMode,
  token: string
): Promise<string | null> {
  if (!file) return null;
  if (file.truncated && file.raw_url) {
    const rawRes = await fetchWithTimeout(file.raw_url, syncMode, token, {
      headers: { Accept: 'text/plain' },
    });
    if (!rawRes.ok) throw diagnoseHttpError(rawRes);
    return await rawRes.text();
  }
  return file.content ?? null;
}

function imgFilename(wordId: string): string {
  const safe = wordId.replace(/[^a-z0-9_-]/gi, '_');
  return `${IMG_PREFIX}${safe}${IMG_SUFFIX}`;
}

/**
 * Find existing SightWord private Gist or create one automatically.
 */
export async function initOrFindGist(
  token: string,
  syncMode: SyncMode
): Promise<{ gistId: string; created: boolean }> {
  const cleanToken = token.trim();
  if (!cleanToken) throw new Error('请先填写 GitHub Fine-grained PAT。');

  const listRes = await fetchWithTimeout(
    'https://api.github.com/gists?per_page=30',
    syncMode,
    cleanToken
  );
  if (!listRes.ok) throw diagnoseHttpError(listRes);
  const gists: GistResponse[] = await listRes.json();

  const existing = gists.find(
    (g) => g.description === GIST_DESCRIPTION || Boolean(g.files?.[FILE_PROGRESS])
  );
  if (existing) {
    await updateSettings({ githubToken: cleanToken, gistId: existing.id, syncMode });
    return { gistId: existing.id, created: false };
  }

  const createRes = await fetchWithTimeout('https://api.github.com/gists', syncMode, cleanToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      description: GIST_DESCRIPTION,
      public: false,
      files: {
        [FILE_OVERRIDES]: { content: JSON.stringify({ version: 1, wordOverrides: [] }) },
        [FILE_PROGRESS]: {
          content: JSON.stringify({ version: 1, progress: [], dailyStats: [] }),
        },
      },
    }),
  });
  if (!createRes.ok) throw diagnoseHttpError(createRes);
  const createdGist: GistResponse = await createRes.json();
  await updateSettings({ githubToken: cleanToken, gistId: createdGist.id, syncMode });
  return { gistId: createdGist.id, created: true };
}

export interface SyncReport {
  pushed: boolean;
  overridesCount: number;
  progressCount: number;
  customImagesCount: number;
  syncedAt: number;
}

/**
 * Two-way Gist sync:
 * 1. GET remote first (never overwrite cloud if GET fails)
 * 2. Handle file.truncated -> raw_url
 * 3. Merge overrides (word LWW + tombstones), progress (word LWW), dailyStats (Set Union \ done)
 * 4. Keep custom WebP images in independent img_<id>.b64 files (<= 200 cap) and set removed ones to null
 * 5. Skip PATCH if no changes
 */
export async function syncWithGist(settings: AppSettings): Promise<SyncReport> {
  const token = settings.githubToken.trim();
  let gistId = settings.gistId.trim();
  if (!token) throw new Error('尚未配置 GitHub PAT。');

  if (!gistId) {
    const init = await initOrFindGist(token, settings.syncMode);
    gistId = init.gistId;
  }

  // Step 1: GET remote gist
  const getRes = await fetchWithTimeout(
    `https://api.github.com/gists/${gistId}`,
    settings.syncMode,
    token
  );
  if (!getRes.ok) throw diagnoseHttpError(getRes);
  const remoteGist: GistResponse = await getRes.json();

  // Read remote JSONs (supporting truncated -> raw_url)
  const remoteOverridesRaw = await readGistFileContent(
    remoteGist.files[FILE_OVERRIDES],
    settings.syncMode,
    token
  );
  const remoteProgressRaw = await readGistFileContent(
    remoteGist.files[FILE_PROGRESS],
    settings.syncMode,
    token
  );

  let remoteOverrides: WordOverride[] = [];
  if (remoteOverridesRaw) {
    const parsed = JSON.parse(remoteOverridesRaw);
    remoteOverrides = Array.isArray(parsed.wordOverrides) ? parsed.wordOverrides : [];
  }

  // Rehydrate independent img_<wordId>.b64 files onto remote overrides
  for (const ov of remoteOverrides) {
    if (!ov.deleted && !ov.customImageDataUrl) {
      const fname = imgFilename(ov.wordId);
      const imgFile = remoteGist.files[fname];
      if (imgFile) {
        const b64 = await readGistFileContent(imgFile, settings.syncMode, token);
        if (b64) ov.customImageDataUrl = b64;
      }
    }
  }

  let remoteProgress: ProgressRecord[] = [];
  let remoteDailyStats: DailyStats[] = [];
  if (remoteProgressRaw) {
    const parsed = JSON.parse(remoteProgressRaw);
    remoteProgress = Array.isArray(parsed.progress) ? parsed.progress : [];
    remoteDailyStats = Array.isArray(parsed.dailyStats) ? parsed.dailyStats : [];
  }

  // Step 2: Merge with local IndexedDB
  const [localOverrides, localProgress, localDailyStats] = await Promise.all([
    db.wordOverrides.toArray(),
    db.progress.toArray(),
    db.dailyStats.toArray(),
  ]);

  const mergedOverrides = mergeWordOverrides(localOverrides, remoteOverrides);
  const mergedProgress = mergeProgressRecords(localProgress, remoteProgress);
  const mergedDailyStats = mergeDailyStatsList(localDailyStats, remoteDailyStats);

  // Enforce 200 custom image cap
  const activeCustomImages = mergedOverrides.filter(
    (o) => !o.deleted && Boolean(o.customImageDataUrl)
  );
  if (activeCustomImages.length > MAX_CUSTOM_IMAGES) {
    throw new Error(
      `本地自定义图片数量（${activeCustomImages.length}）超过同步上限（${MAX_CUSTOM_IMAGES} 张），请改用图链 URL 或删减部分本地图。`
    );
  }

  // Persist merged state locally
  await safeDbWrite(async () => {
    if (mergedOverrides.length > 0) await db.wordOverrides.bulkPut(mergedOverrides);
    if (mergedProgress.length > 0) await db.progress.bulkPut(mergedProgress);
    if (mergedDailyStats.length > 0) await db.dailyStats.bulkPut(mergedDailyStats);
  });

  // Step 3: Build Gist payload (strip inline customImageDataUrl out of main JSON into img_<id>.b64)
  const strippedOverrides = mergedOverrides.map(({ customImageDataUrl: _img, ...rest }) => rest);
  const nextOverridesStr = JSON.stringify({ version: 1, wordOverrides: strippedOverrides });
  const nextProgressStr = JSON.stringify({
    version: 1,
    progress: mergedProgress,
    dailyStats: mergedDailyStats,
  });

  const filesPatch: Record<string, { content: string } | null> = {};
  if (nextOverridesStr !== remoteOverridesRaw) {
    filesPatch[FILE_OVERRIDES] = { content: nextOverridesStr };
  }
  if (nextProgressStr !== remoteProgressRaw) {
    filesPatch[FILE_PROGRESS] = { content: nextProgressStr };
  }

  const desiredImgFiles = new Map<string, string>();
  for (const ov of activeCustomImages) {
    desiredImgFiles.set(imgFilename(ov.wordId), ov.customImageDataUrl!);
  }

  // Add or update changed images
  for (const [fname, dataUrl] of desiredImgFiles.entries()) {
    const existingFile = remoteGist.files[fname];
    if (!existingFile || (!existingFile.truncated && existingFile.content !== dataUrl)) {
      filesPatch[fname] = { content: dataUrl };
    }
  }

  // Clean up deleted or URL-replaced image files in Gist by setting null
  for (const remoteFname of Object.keys(remoteGist.files)) {
    if (
      remoteFname.startsWith(IMG_PREFIX) &&
      remoteFname.endsWith(IMG_SUFFIX) &&
      !desiredImgFiles.has(remoteFname)
    ) {
      filesPatch[remoteFname] = null;
    }
  }

  const hasChanges = Object.keys(filesPatch).length > 0;
  if (hasChanges) {
    const patchRes = await fetchWithTimeout(
      `https://api.github.com/gists/${gistId}`,
      settings.syncMode,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: filesPatch }),
      }
    );
    if (!patchRes.ok) throw diagnoseHttpError(patchRes);
  }

  const syncedAt = Date.now();
  await updateSettings({ lastSyncAt: syncedAt, lastBackupAt: syncedAt });

  return {
    pushed: hasChanges,
    overridesCount: mergedOverrides.filter((o) => !o.deleted).length,
    progressCount: mergedProgress.length,
    customImagesCount: activeCustomImages.length,
    syncedAt,
  };
}

/**
 * First-class offline backup export (explicitly strips githubToken & gistId).
 */
export async function exportSanitizedBundle(): Promise<SyncBundle> {
  const [wordOverrides, progress, dailyStats] = await Promise.all([
    db.wordOverrides.toArray(),
    db.progress.toArray(),
    db.dailyStats.toArray(),
  ]);
  const now = Date.now();
  await updateSettings({ lastBackupAt: now });
  return {
    version: 1,
    exportedAt: now,
    wordOverrides,
    progress,
    dailyStats,
  };
}

/**
 * First-class offline JSON import using the exact same LWW + Set Union merge engine.
 */
export async function importAndMergeBundle(
  bundle: SyncBundle
): Promise<{ overrides: number; progress: number; days: number }> {
  const [localOverrides, localProgress, localDailyStats] = await Promise.all([
    db.wordOverrides.toArray(),
    db.progress.toArray(),
    db.dailyStats.toArray(),
  ]);

  const mergedOverrides = mergeWordOverrides(localOverrides, bundle.wordOverrides || []);
  const mergedProgress = mergeProgressRecords(localProgress, bundle.progress || []);
  const mergedDailyStats = mergeDailyStatsList(localDailyStats, bundle.dailyStats || []);

  await safeDbWrite(async () => {
    if (mergedOverrides.length > 0) await db.wordOverrides.bulkPut(mergedOverrides);
    if (mergedProgress.length > 0) await db.progress.bulkPut(mergedProgress);
    if (mergedDailyStats.length > 0) await db.dailyStats.bulkPut(mergedDailyStats);
  });

  await updateSettings({ lastBackupAt: Date.now() });
  return {
    overrides: mergedOverrides.filter((o) => !o.deleted).length,
    progress: mergedProgress.length,
    days: mergedDailyStats.length,
  };
}
