import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  HardDrive,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { updateSettings } from '../db/database';
import {
  exportSanitizedBundle,
  importAndMergeBundle,
  initOrFindGist,
  syncWithGist,
} from '../sync/githubSync';
import type { AppSettings, SyncMode } from '../types';
import { AttributionFooter } from '../components/AttributionFooter';

interface Props {
  settings: AppSettings;
  onSettingsChange: (next: AppSettings) => void;
}

export function SettingsPage({ settings, onSettingsChange }: Props) {
  const [token, setToken] = useState(settings.githubToken);
  const [gistId, setGistId] = useState(settings.gistId);
  const [mediaBaseUrl, setMediaBaseUrl] = useState(settings.mediaBaseUrl);
  const [syncStatus, setSyncStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);
  const [pairInput, setPairInput] = useState('');
  const [storageInfo, setStorageInfo] = useState('');

  useEffect(() => {
    setToken(settings.githubToken);
    setGistId(settings.gistId);
    setMediaBaseUrl(settings.mediaBaseUrl);
  }, [settings.githubToken, settings.gistId, settings.mediaBaseUrl]);

  useEffect(() => {
    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then((est) => {
        const usedMb = ((est.usage || 0) / (1024 * 1024)).toFixed(1);
        const quotaMb = ((est.quota || 0) / (1024 * 1024)).toFixed(0);
        setStorageInfo(`已用 ${usedMb} MB / 可用配额约 ${quotaMb} MB`);
      });
    }
  }, []);

  const handleInitGist = async () => {
    setBusy(true);
    setSyncStatus('');
    try {
      const res = await initOrFindGist(token, settings.syncMode);
      const updated = await updateSettings({
        githubToken: token.trim(),
        gistId: res.gistId,
      });
      onSettingsChange(updated);
      setGistId(res.gistId);
      setSyncStatus(
        res.created
          ? `已自动创建私有 Gist（ID: ${res.gistId.slice(0, 8)}…），现在可以点击同步。`
          : `已自动关联已有私有 Gist（ID: ${res.gistId.slice(0, 8)}…）。`
      );
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : '初始化失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    setSyncStatus('');
    try {
      const updated = await updateSettings({
        githubToken: token.trim(),
        gistId: gistId.trim(),
      });
      onSettingsChange(updated);
      const report = await syncWithGist(updated);
      const refreshed = await updateSettings({ lastSyncAt: report.syncedAt });
      onSettingsChange(refreshed);
      setSyncStatus(
        `双向同步完成：进度 ${report.progressCount} 词、自定义 ${report.overridesCount} 条、本地图 ${report.customImagesCount} 张${
          report.pushed ? '（已推送更新）' : '（已是最新）'
        }`
      );
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : '同步失败');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyPairString = async () => {
    const payload = btoa(
      JSON.stringify({
        t: token.trim(),
        g: gistId.trim(),
        m: settings.syncMode,
        r: mediaBaseUrl.trim(),
      })
    );
    await navigator.clipboard.writeText(`SIGHTWORD_PAIR:${payload}`);
    setCopiedPair(true);
    setTimeout(() => setCopiedPair(false), 2000);
  };

  const handleApplyPairString = async () => {
    try {
      const raw = pairInput.trim().replace(/^SIGHTWORD_PAIR:/, '');
      const parsed = JSON.parse(atob(raw));
      const updated = await updateSettings({
        githubToken: parsed.t || '',
        gistId: parsed.g || '',
        syncMode: parsed.m === 'proxy' ? 'proxy' : 'direct',
        mediaBaseUrl: parsed.r || '',
      });
      onSettingsChange(updated);
      setPairInput('');
      setSyncStatus('已导入配对配置，请点击「立即双向同步」拉取词库与进度。');
    } catch {
      setSyncStatus('配对配置串格式不正确，请重新从电脑端复制。');
    }
  };

  const handleExportJson = async () => {
    const bundle = await exportSanitizedBundle();
    const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sightword-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSyncStatus('已导出脱敏备份 JSON（已自动剥离 GitHub Token 与 Gist ID）。');
  };

  const handleImportJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await importAndMergeBundle(parsed);
      setSyncStatus(
        `离线合并导入成功：自定义词 ${res.overrides} 条、进度 ${res.progress} 词、学习日 ${res.days} 天。`
      );
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : '导入失败，请确认文件格式');
    }
  };

  const handleClearMediaCache = async () => {
    if ('caches' in window) {
      await caches.delete('sightword-media-v1');
      setSyncStatus('已清空离线图片/音频缓存，下次联网学习会自动重新按需缓存。');
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 pt-5 pb-24 space-y-5">
      <h1 className="text-xl font-bold text-slate-900">设置与同步</h1>

      {/* Learning Preferences */}
      <section className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-4">
        <h2 className="text-sm font-bold text-slate-800">学习偏好</h2>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-600">每日总词量上限（复习 + 新学）</span>
            <span className="font-bold text-emerald-700">{settings.dailyTarget} 词 / 天</span>
          </div>
          <input
            type="range"
            min={10}
            max={500}
            step={5}
            value={settings.dailyTarget}
            onChange={async (e) => {
              const updated = await updateSettings({ dailyTarget: Number(e.target.value) });
              onSettingsChange(updated);
            }}
            className="w-full accent-emerald-600"
          />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {[30, 50, 100, 200, 300].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={async () => {
                  const updated = await updateSettings({ dailyTarget: preset });
                  onSettingsChange(updated);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  settings.dailyTarget === preset
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {preset} 词
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600">刷词方式</span>
          <div className="flex gap-1.5">
            {(
              [
                ['fsrs', '智能复习'],
                ['frequency', '词频顺序'],
                ['sense', '母语者词感'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={async () => {
                  const updated = await updateSettings({ drillOrder: mode });
                  onSettingsChange(updated);
                }}
                className={`px-3 py-1.5 rounded-xl font-semibold ${
                  settings.drillOrder === mode
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {(settings.drillOrder === 'frequency' || settings.drillOrder === 'sense') && (
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span className="text-slate-600">
              {settings.drillOrder === 'sense'
                ? '跳过 CEFR A1 基础词（仅词感学完后的回退阶段生效）'
                : '词频模式跳过 CEFR A1 基础词'}
            </span>
            <input
              type="checkbox"
              checked={settings.skipBasicA1}
              onChange={async (e) => {
                const updated = await updateSettings({ skipBasicA1: e.target.checked });
                onSettingsChange(updated);
              }}
              className="w-4 h-4 accent-emerald-600"
            />
          </label>
        )}

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600">默认发音与音标</span>
          <div className="flex gap-1.5">
            {(['us', 'uk'] as const).map((acc) => (
              <button
                key={acc}
                type="button"
                onClick={async () => {
                  const updated = await updateSettings({ accent: acc });
                  onSettingsChange(updated);
                }}
                className={`px-3 py-1.5 rounded-xl font-semibold ${
                  settings.accent === acc
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {acc === 'us' ? '美音 US' : '英音 UK'}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* GitHub Private Gist Two-Way Sync */}
      <section className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
            <Cloud className="w-4 h-4 text-emerald-600" />
            <span>GitHub Private Gist 双向同步</span>
          </h2>
          {settings.lastSyncAt > 0 && (
            <span className="text-[11px] text-slate-400">
              上次：{new Date(settings.lastSyncAt).toLocaleString()}
            </span>
          )}
        </div>

        <p className="text-xs text-slate-500 leading-relaxed">
          在 GitHub → Settings → Developer settings → Fine-grained tokens 生成令牌，仅需勾选{' '}
          <strong className="text-slate-700">User permissions → Gists: Read and write</strong>
          （建议选 1 年有效期）。
        </p>

        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="粘贴 GitHub Fine-grained PAT (github_pat_...)"
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F7F4] border border-slate-200 text-xs font-mono"
        />

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600">同步网络通道</span>
          <div className="flex gap-1.5">
            {(
              [
                ['direct', '直连 GitHub'],
                ['proxy', '同源代理 (CF Pages)'],
              ] as [SyncMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={async () => {
                  const updated = await updateSettings({ syncMode: m });
                  onSettingsChange(updated);
                }}
                className={`px-2.5 py-1 rounded-lg font-medium ${
                  settings.syncMode === m
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleInitGist}
            disabled={busy || !token.trim()}
            className="py-2.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold disabled:opacity-50"
          >
            测试并初始化 Gist
          </button>
          <button
            type="button"
            onClick={handleSyncNow}
            disabled={busy || !token.trim()}
            className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span>立即双向同步</span>
          </button>
        </div>

        {/* One-Click PC <-> Mobile Pairing String */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">电脑 ↔ 手机免手抄配对（仅限私下发送）</span>
            <button
              type="button"
              onClick={handleCopyPairString}
              disabled={!token.trim()}
              className="inline-flex items-center gap-1 text-emerald-700 font-medium disabled:opacity-40"
            >
              {copiedPair ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPair ? '已复制' : '复制配对串'}</span>
            </button>
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={pairInput}
              onChange={(e) => setPairInput(e.target.value)}
              placeholder="手机端粘贴 SIGHTWORD_PAIR:..."
              className="flex-1 px-3 py-1.5 rounded-xl bg-[#F8F7F4] border border-slate-200 text-xs font-mono"
            />
            <button
              type="button"
              onClick={handleApplyPairString}
              disabled={!pairInput.trim()}
              className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-40"
            >
              导入配对
            </button>
          </div>
        </div>

        {syncStatus && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700 leading-relaxed">
            {syncStatus}
          </div>
        )}
      </section>

      {/* First-Class Offline JSON Merge Backup */}
      <section className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-3">
        <h2 className="text-sm font-bold text-slate-800">离线 JSON 双向合并（无代理兜底）</h2>
        <p className="text-xs text-slate-500">
          电脑导出脱敏 JSON 经微信/QQ 发到手机导入，自动按词级合并，绝不覆盖双方最新进度。
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出脱敏备份</span>
          </button>
          <label className="py-2.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>导入并合并</span>
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => handleImportJson(e.target.files?.[0])}
            />
          </label>
        </div>
      </section>

      {/* Media CDN & Storage */}
      <section className="rounded-3xl bg-white p-5 border border-slate-200/70 space-y-3">
        <h2 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
          <HardDrive className="w-4 h-4 text-slate-500" />
          <span>媒体源加速与本机存储</span>
        </h2>
        <div className="flex gap-1.5">
          <input
            type="url"
            value={mediaBaseUrl}
            onChange={(e) => setMediaBaseUrl(e.target.value)}
            placeholder="选填自有 Cloudflare R2 媒体基址（默认自动多源容灾）"
            className="flex-1 px-3 py-2 rounded-xl bg-[#F8F7F4] border border-slate-200 text-xs"
          />
          <button
            type="button"
            onClick={async () => {
              const updated = await updateSettings({ mediaBaseUrl: mediaBaseUrl.trim() });
              onSettingsChange(updated);
              setSyncStatus('已保存自定义媒体源地址。');
            }}
            className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
          >
            保存
          </button>
        </div>
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>{storageInfo || '本地 IndexedDB + CacheStorage'}</span>
          <button
            type="button"
            onClick={handleClearMediaCache}
            className="inline-flex items-center gap-1 text-rose-600 font-medium"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>清媒体缓存</span>
          </button>
        </div>
      </section>

      <AttributionFooter />
    </div>
  );
}
