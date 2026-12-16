import { useEffect, useState } from 'react';
import { BookOpen, Library, Settings } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  ensureSeeded,
  getSettings,
  requestPersistentStorage,
} from './db/database';
import type { AppSettings } from './types';
import { StudyPage } from './pages/StudyPage';
import { LibraryPage } from './pages/LibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { IosInstallBanner } from './components/IosInstallBanner';

type NavTab = 'study' | 'library' | 'settings';

export function App() {
  const [ready, setReady] = useState(false);
  const [seedPct, setSeedPct] = useState(0);
  const [initError, setInitError] = useState('');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [nav, setNav] = useState<NavTab>('study');
  const [sessionActive, setSessionActive] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        requestPersistentStorage();
        await ensureSeeded((pct) => {
          if (mounted) setSeedPct(pct);
        });
        const loaded = await getSettings();
        if (mounted) {
          setSettings(loaded);
          setReady(true);
        }
      } catch (err) {
        if (mounted) {
          setInitError(err instanceof Error ? err.message : '初始化失败');
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  if (initError) {
    return (
      <div className="min-h-full flex flex-col items-center justify-center p-6 text-center gap-3">
        <p className="text-base font-bold text-rose-600">词库初始化失败</p>
        <p className="text-xs text-slate-600 max-w-sm">{initError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          重试
        </button>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="min-h-full flex flex-col items-center justify-center p-6 text-center gap-3">
        <div className="text-2xl font-bold tracking-tight text-slate-900">SightWord</div>
        <p className="text-xs text-slate-500">
          正在将 5,036 个无中文四六级词条写入本机离线库… {seedPct}%
        </p>
        <div className="w-56 h-2 rounded-full bg-slate-200 overflow-hidden">
          <div
            className="h-full bg-emerald-600 transition-all duration-150"
            style={{ width: `${seedPct}%` }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full flex flex-col">
      {!sessionActive && <IosInstallBanner />}

      <main className="flex-1">
        {nav === 'study' && (
          <StudyPage
            settings={settings}
            onSettingsChange={setSettings}
            onSessionActiveChange={setSessionActive}
          />
        )}
        {nav === 'library' && <LibraryPage settings={settings} />}
        {nav === 'settings' && (
          <SettingsPage settings={settings} onSettingsChange={setSettings} />
        )}
      </main>

      {/* Auto-hide bottom nav during active study session to protect thumb zone */}
      {!sessionActive && (
        <nav className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200/80 safe-pb">
          <div className="max-w-lg mx-auto grid grid-cols-3">
            {(
              [
                ['study', '今日学习', BookOpen],
                ['library', '词库管理', Library],
                ['settings', '设置与同步', Settings],
              ] as const
            ).map(([key, label, Icon]) => {
              const active = nav === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setNav(key)}
                  className={`flex flex-col items-center justify-center py-2.5 gap-0.5 text-[11px] font-medium ${
                    active ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
export default App;
