import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CloudUpload,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  db,
  getFrequencyBandStats,
  getMergedWord,
  getMergedWords,
  getSenseCardStats,
  safeDbWrite,
  updateSettings,
  type FrequencyBandStat,
  type SenseCardStat,
} from '../db/database';
import { playWordAudio, stopAudio, unlockAudioGesture } from '../engine/audio';
import { FREQ_BAND_LABEL } from '../engine/frequency';
import { prefetchMediaForWords } from '../engine/media';
import { buildSenseQuiz, loadQuizPool, type SenseQuizOption } from '../engine/quiz';
import {
  advanceIntroCard,
  buildDailyPlan,
  restoreUndoSnapshot,
  submitCardRating,
  type DailyPlanResult,
} from '../engine/scheduler';
import { syncWithGist } from '../sync/githubSync';
import type {
  ActiveBook,
  AppSettings,
  DailyStats,
  DrillOrder,
  MergedWord,
  QueueItem,
  RatingChoice,
  UndoSnapshot,
} from '../types';
import { FlashCard } from '../components/FlashCard';
import { LookupSheet } from '../components/LookupSheet';
import { AttributionFooter } from '../components/AttributionFooter';

interface Props {
  settings: AppSettings;
  onSettingsChange: (next: AppSettings) => void;
  onSessionActiveChange: (active: boolean) => void;
}

const BOOK_OPTIONS: { value: ActiveBook; label: string }[] = [
  { value: 'CET4', label: 'CET-4 四级' },
  { value: 'CET6', label: 'CET-6 六级' },
  { value: 'ALL', label: '四六级全集' },
  { value: 'CUSTOM', label: '自录生词' },
];

export function StudyPage({ settings, onSettingsChange, onSessionActiveChange }: Props) {
  const [plan, setPlan] = useState<DailyPlanResult | null>(null);
  const [planLoading, setPlanLoading] = useState(true);
  const [planError, setPlanError] = useState('');
  const planReqRef = useRef(0);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [stats, setStats] = useState<DailyStats | null>(null);
  const [wordMap, setWordMap] = useState<Map<string, MergedWord>>(new Map());
  const [inSession, setInSession] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [usedHint, setUsedHint] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [lookupWord, setLookupWord] = useState<MergedWord | null>(null);
  const [prefetchProgress, setPrefetchProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [syncMsg, setSyncMsg] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  const [bandStats, setBandStats] = useState<FrequencyBandStat[] | null>(null);
  const [senseStats, setSenseStats] = useState<SenseCardStat | null>(null);
  const [senseQuiz, setSenseQuiz] = useState<SenseQuizOption[] | undefined>(undefined);
  const [senseQuizWordId, setSenseQuizWordId] = useState<string | null>(null);
  const [senseSelectedIdx, setSenseSelectedIdx] = useState<number | null>(null);

  const loadPlan = useCallback(async () => {
    // Monotonic request id: fast mode/book switches must not let an older,
    // slower response overwrite the latest queue or clear its loading flag.
    const reqId = ++planReqRef.current;
    setPlanLoading(true);
    setPlanError('');
    try {
      const res = await buildDailyPlan(settings.activeBook, settings.dailyTarget, new Date(), {
        drillOrder: settings.drillOrder,
        skipBasicA1: settings.skipBasicA1,
      });
      const nextBandStats =
        settings.drillOrder === 'frequency'
          ? await getFrequencyBandStats(settings.activeBook, settings.skipBasicA1)
          : null;
      const nextSenseStats =
        settings.drillOrder === 'sense'
          ? await getSenseCardStats(settings.activeBook)
          : null;

      const uniqueIds = Array.from(new Set(res.queue.map((q) => q.wordId)));
      const merged = await getMergedWords(uniqueIds);
      if (planReqRef.current !== reqId) return;

      setPlan(res);
      setQueue(res.queue);
      setStats(res.stats);
      setBandStats(nextBandStats);
      setSenseStats(nextSenseStats);
      setWordMap(new Map(merged.map((w) => [w.id, w])));

      // Warm the quiz distractor pool in the background so word->sense cards open instantly
      loadQuizPool().catch(() => {});

      // Silent background pre-caching of today's queue (<= ~1.1MB for 30 words)
      if (merged.length > 0) {
        setPrefetchProgress({ done: 0, total: merged.length });
        prefetchMediaForWords(merged, settings.accent, settings.mediaBaseUrl, (done, total) => {
          if (planReqRef.current === reqId) setPrefetchProgress({ done, total });
        }).catch(() => {});
      } else {
        setPrefetchProgress({ done: 0, total: 0 });
      }
    } catch (err) {
      if (planReqRef.current !== reqId) return;
      setPlan(null);
      setPlanError(err instanceof Error ? err.message : '今日队列加载失败');
    } finally {
      if (planReqRef.current === reqId) setPlanLoading(false);
    }
  }, [
    settings.activeBook,
    settings.dailyTarget,
    settings.drillOrder,
    settings.skipBasicA1,
    settings.accent,
    settings.mediaBaseUrl,
  ]);

  useEffect(() => {
    if (!inSession) {
      loadPlan();
    }
  }, [inSession, loadPlan]);

  useEffect(() => {
    onSessionActiveChange(inSession);
    return () => {
      stopAudio();
      onSessionActiveChange(false);
    };
  }, [inSession, onSessionActiveChange]);

  const currentItem = queue[0];
  const currentWord = currentItem ? wordMap.get(currentItem.wordId) : undefined;

  // Build 4-option word -> English definition quiz whenever a word2sense card is on top
  useEffect(() => {
    setSenseSelectedIdx(null);
    if (currentItem?.mode !== 'word2sense' || !currentWord) {
      setSenseQuiz(undefined);
      setSenseQuizWordId(null);
      return;
    }
    let cancelled = false;
    setSenseQuiz(undefined);
    setSenseQuizWordId(currentWord.id);
    loadQuizPool()
      .then((pool) => {
        if (cancelled) return;
        setSenseQuiz(buildSenseQuiz(currentWord, pool));
      })
      .catch(() => {
        if (!cancelled) setSenseQuiz([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.wordId, currentItem?.mode, currentItem?.isConsolidation, currentWord?.id]);

  const maybePlayForItem = useCallback(
    (item: QueueItem | undefined, shouldAutoPlay: boolean) => {
      if (!item || !shouldAutoPlay) return;
      // Anti-spoiler: NEVER auto-play on img2word front!
      if (item.mode === 'img2word') return;
      const w = wordMap.get(item.wordId);
      if (w) {
        playWordAudio(w, settings.accent, settings.mediaBaseUrl);
      }
    },
    [wordMap, settings.accent, settings.mediaBaseUrl]
  );

  const handleStartSession = () => {
    unlockAudioGesture();
    setInSession(true);
    setRevealed(false);
    setUsedHint(false);
    setSenseSelectedIdx(null);
    setUndoStack([]);
    setSyncMsg('');
    if (queue[0]) {
      maybePlayForItem(queue[0], settings.autoPlay);
    }
  };

  const handleToggleMute = async () => {
    const nextAutoPlay = !settings.autoPlay;
    if (!nextAutoPlay) stopAudio();
    const updated = await updateSettings({ autoPlay: nextAutoPlay });
    onSettingsChange(updated);
  };

  const handleToggleAccent = async () => {
    const nextAccent = settings.accent === 'us' ? 'uk' : 'us';
    const updated = await updateSettings({ accent: nextAccent });
    onSettingsChange(updated);
    if (currentWord && settings.autoPlay) {
      playWordAudio(currentWord, nextAccent, settings.mediaBaseUrl);
    }
  };

  const handleReveal = () => {
    setRevealed(true);
    // In img2word, revealing back now plays pronunciation to bind visual -> sound -> spelling
    if (currentItem?.mode === 'img2word' && currentWord && settings.autoPlay) {
      playWordAudio(currentWord, settings.accent, settings.mediaBaseUrl);
    }
  };

  const handleIntroNext = () => {
    if (!stats || queue.length === 0) return;
    stopAudio();
    const { nextQueue, undoSnapshot } = advanceIntroCard(queue, stats);
    setUndoStack((prev) => [...prev.slice(-2), undoSnapshot]);
    setQueue(nextQueue);
    setRevealed(false);
    setUsedHint(false);
    setSenseSelectedIdx(null);
    maybePlayForItem(nextQueue[0], settings.autoPlay);
  };

  const handleSelectSense = (idx: number) => {
    setSenseSelectedIdx((prev) => (prev === null ? idx : prev));
  };

  const handleRate = async (rating: RatingChoice) => {
    if (!stats || queue.length === 0) return;
    stopAudio();
    const { nextQueue, nextStats, undoSnapshot } = await submitCardRating(queue, stats, rating);
    setUndoStack((prev) => [...prev.slice(-2), undoSnapshot]);
    setQueue(nextQueue);
    setStats(nextStats);
    setRevealed(false);
    setUsedHint(false);
    setSenseSelectedIdx(null);
    maybePlayForItem(nextQueue[0], settings.autoPlay);
  };

  const handleUndo = async () => {
    if (undoStack.length === 0) return;
    stopAudio();
    const last = undoStack[undoStack.length - 1];
    await restoreUndoSnapshot(last);
    setUndoStack((prev) => prev.slice(0, -1));
    setQueue(last.prevQueue);
    setStats(last.prevDailyStats);
    setRevealed(false);
    setUsedHint(false);
    setSenseSelectedIdx(null);
  };

  const handleWordLookup = async (token: string) => {
    const clean = token.trim().toLowerCase().replace(/^['-]+|['-]+$/g, '');
    if (!clean) return;
    let found = await getMergedWord(clean);
    if (!found && clean.endsWith('s')) found = await getMergedWord(clean.slice(0, -1));
    if (!found && clean.endsWith('ed')) found = await getMergedWord(clean.slice(0, -2));
    if (!found && clean.endsWith('ing')) found = await getMergedWord(clean.slice(0, -3));
    if (found) {
      setLookupWord(found);
    }
  };

  const handleToggleNeedsImage = async () => {
    if (!currentWord) return;
    const existing = await db.wordOverrides.get(currentWord.id);
    const nextFlag = !currentWord.needsBetterImage;
    await safeDbWrite(() =>
      db.wordOverrides.put({
        ...(existing || { wordId: currentWord.id }),
        needsBetterImage: nextFlag,
        updatedAt: Date.now(),
      })
    );
    const updatedWord = { ...currentWord, needsBetterImage: nextFlag };
    setWordMap((prev) => {
      const next = new Map(prev);
      next.set(currentWord.id, updatedWord);
      return next;
    });
  };

  const handleAddBonusWords = async (delta = 20) => {
    const nextTarget = Math.min(500, settings.dailyTarget + delta);
    const updated = await updateSettings({ dailyTarget: nextTarget });
    onSettingsChange(updated);
    if (inSession) {
      setInSession(false);
    }
  };

  const handleQuickSync = async () => {
    setSyncing(true);
    setSyncMsg('');
    try {
      const report = await syncWithGist(settings);
      setSyncMsg(
        `同步成功（进度 ${report.progressCount} 词，自定义 ${report.overridesCount} 条）`
      );
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : '同步失败');
    } finally {
      setSyncing(false);
    }
  };

  // === ACTIVE STUDY SESSION VIEW (Bottom nav hidden for thumb safety) ===
  if (inSession) {
    const doneToday = stats
      ? new Set([...stats.reviewedIds, ...stats.newLearnedIds]).size
      : 0;
    const progressPct = Math.min(100, Math.round((doneToday / Math.max(1, settings.dailyTarget)) * 100));

    return (
      <div className="min-h-full flex flex-col max-w-lg mx-auto px-4 safe-pt safe-pb">
        {/* Minimal Top Control Bar */}
        <div className="flex items-center justify-between py-2.5">
          <button
            type="button"
            onClick={() => {
              stopAudio();
              setInSession(false);
            }}
            className="flex items-center gap-1 text-slate-600 text-sm font-medium px-2 py-1.5 -ml-2 rounded-xl active:bg-slate-200/60"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>退出</span>
          </button>

          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
            <span>
              {doneToday}/{settings.dailyTarget}
            </span>
            <span className="text-slate-300">·</span>
            <span>余 {queue.length}</span>
            {prefetchProgress.total > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px]">
                <WifiOff className="w-3 h-3" />
                {prefetchProgress.done}/{prefetchProgress.total}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="p-2 rounded-xl text-slate-600 disabled:opacity-30 active:bg-slate-200/60"
              title="撤销上一词"
              aria-label="撤销上一词"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToggleMute}
              className={`p-2 rounded-xl active:scale-95 ${
                settings.autoPlay
                  ? 'text-emerald-700 bg-emerald-50'
                  : 'text-slate-500 bg-slate-200/70'
              }`}
              title={settings.autoPlay ? '一键静音' : '开启自动播音'}
              aria-label="切换静音"
            >
              {settings.autoPlay ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Thin Progress Bar */}
        <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden mb-3">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Card or Completion */}
        {!currentItem || !currentWord ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-10 gap-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900">今日学习已达标</h2>
              <p className="text-sm text-slate-500 mt-1">
                今日已完成 {doneToday} 词（新学 {stats?.newLearnedIds.length ?? 0} + 复习{' '}
                {stats?.reviewedIds.length ?? 0}）
              </p>
            </div>

            <div className="w-full max-w-xs space-y-2.5 pt-2">
              {settings.dailyTarget < 500 && (
                <button
                  type="button"
                  onClick={() => handleAddBonusWords(20)}
                  className="w-full py-3 rounded-2xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold text-sm active:scale-[0.98]"
                >
                  再加练 +20 词（调至 {Math.min(500, settings.dailyTarget + 20)} 词）
                </button>
              )}
              {settings.githubToken && (
                <button
                  type="button"
                  onClick={handleQuickSync}
                  disabled={syncing}
                  className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-60"
                >
                  <CloudUpload className="w-4 h-4" />
                  <span>{syncing ? '正在同步到 Gist…' : '立即同步今日进度到 Gist'}</span>
                </button>
              )}
              {syncMsg && <p className="text-xs text-slate-600">{syncMsg}</p>}
              <button
                type="button"
                onClick={() => setInSession(false)}
                className="w-full py-3 rounded-2xl bg-slate-900 text-white font-semibold text-sm active:scale-[0.98]"
              >
                返回首页
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 flex flex-col justify-start overflow-y-auto pb-4">
              <FlashCard
                word={currentWord}
                mode={currentItem.mode}
                revealed={revealed}
                accent={settings.accent}
                mediaBaseUrl={settings.mediaBaseUrl}
                senseQuiz={
                  currentItem.mode === 'word2sense' && senseQuizWordId === currentWord.id
                    ? senseQuiz
                    : undefined
                }
                senseSelectedIdx={senseSelectedIdx}
                onSelectSense={handleSelectSense}
                onReveal={handleReveal}
                onToggleAccent={handleToggleAccent}
                onWordLookup={handleWordLookup}
                onToggleNeedsImage={handleToggleNeedsImage}
                onHintUsed={() => setUsedHint(true)}
              />
            </div>

            {/* Bottom 1/3 Ergonomic Thumb Zone */}
            <div className="pt-2 pb-1">
              {currentItem.mode === 'word2sense' && senseQuiz && senseQuiz.length > 0 ? (
                senseSelectedIdx === null ? (
                  <div className="w-full py-4 rounded-2xl bg-slate-100 text-slate-500 font-medium text-sm text-center">
                    点选上方英文释义作答
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p
                      className={`text-center text-xs font-medium ${
                        senseQuiz[senseSelectedIdx]?.isCorrect
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                      }`}
                    >
                      {senseQuiz[senseSelectedIdx]?.isCorrect
                        ? '对应正确'
                        : '答错了，已加入本轮重测'}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        handleRate(senseQuiz[senseSelectedIdx]?.isCorrect ? 'good' : 'again')
                      }
                      className="w-full py-4 rounded-2xl bg-slate-900 text-white font-semibold text-base shadow-sm active:scale-[0.98]"
                    >
                      继续
                    </button>
                  </div>
                )
              ) : currentItem.mode === 'word2sense' && senseQuiz === undefined ? (
                <div className="w-full py-4 rounded-2xl bg-slate-100 text-slate-400 font-medium text-sm text-center">
                  正在准备选项…
                </div>
              ) : currentItem.mode === 'intro' ? (
                <button
                  type="button"
                  onClick={handleIntroNext}
                  className="w-full py-4 rounded-2xl bg-emerald-600 text-white font-semibold text-base shadow-sm active:scale-[0.98]"
                >
                  已建立画面联结，稍后测验
                </button>
              ) : !revealed ? (
                <button
                  type="button"
                  onClick={handleReveal}
                  className="w-full py-4 rounded-2xl bg-slate-900 text-white font-semibold text-base shadow-sm active:scale-[0.98]"
                >
                  {currentItem.mode === 'sense' ? '翻面看核心词感' : '翻面核对'}
                </button>
              ) : (
                <div className="space-y-1.5">
                  {usedHint && (
                    <p className="text-center text-[11px] text-amber-700">
                      本词使用了提示，建议诚实评为「忘记」或「模糊」以保证记忆曲线准确
                    </p>
                  )}
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleRate('again')}
                      className={`py-4 rounded-2xl bg-rose-50 text-rose-700 border font-semibold text-base active:scale-[0.97] ${
                        usedHint ? 'border-rose-400 ring-2 ring-rose-200' : 'border-rose-200'
                      }`}
                    >
                      <div>忘记</div>
                      <div className="text-[11px] font-normal opacity-75 mt-0.5">本轮重测</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRate('hard')}
                      className={`py-4 rounded-2xl bg-amber-50 text-amber-800 border font-semibold text-base active:scale-[0.97] ${
                        usedHint ? 'border-amber-400 ring-2 ring-amber-200' : 'border-amber-200'
                      }`}
                    >
                      <div>模糊</div>
                      <div className="text-[11px] font-normal opacity-75 mt-0.5">缩短间隔</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRate('good')}
                      className="py-4 rounded-2xl bg-emerald-600 text-white font-semibold text-base shadow-sm active:scale-[0.97]"
                    >
                      <div>认识</div>
                      <div className="text-[11px] font-normal opacity-80 mt-0.5">拉长间隔</div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        <LookupSheet
          word={lookupWord}
          accent={settings.accent}
          mediaBaseUrl={settings.mediaBaseUrl}
          onClose={() => setLookupWord(null)}
        />
      </div>
    );
  }

  // === HOME DASHBOARD VIEW ===
  const backupStaleDays =
    settings.lastBackupAt > 0
      ? Math.floor((Date.now() - settings.lastBackupAt) / (24 * 60 * 60 * 1000))
      : -1;
  const isFrequencyMode = settings.drillOrder === 'frequency';
  const isSenseDrill = settings.drillOrder === 'sense';
  const currentBand = bandStats?.find((b) => b.learned < b.total)?.band ?? null;

  return (
    <div className="max-w-lg mx-auto px-4 pt-5 pb-24 space-y-5">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">SightWord</h1>
          <p className="text-xs text-slate-500 mt-0.5">无中文 · 图文音标直连记忆</p>
        </div>
        <button
          type="button"
          onClick={handleToggleMute}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border ${
            settings.autoPlay
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-slate-100 text-slate-600 border-slate-200'
          }`}
        >
          {settings.autoPlay ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          <span>{settings.autoPlay ? '自动播音' : '静音模式'}</span>
        </button>
      </header>

      {/* Book Switcher */}
      <div className="grid grid-cols-4 gap-1.5 bg-slate-200/60 p-1 rounded-2xl">
        {BOOK_OPTIONS.map((opt) => {
          const active = settings.activeBook === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={async () => {
                const updated = await updateSettings({ activeBook: opt.value });
                onSettingsChange(updated);
              }}
              className={`py-2 rounded-xl text-xs font-semibold transition-all ${
                active
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Drill Order Switcher: smart FSRS vs frequency-ordered vs native-speaker sense */}
      <div className="grid grid-cols-3 gap-1.5 bg-slate-200/60 p-1 rounded-2xl">
        {(
          [
            ['fsrs', '智能复习', 'FSRS 到期优先'],
            ['frequency', '词频顺序', '高频 → 中频 → 低频'],
            ['sense', '母语者词感', '核心词感六要素'],
          ] as [DrillOrder, string, string][]
        ).map(([value, label, sub]) => {
          const active = settings.drillOrder === value;
          return (
            <button
              key={value}
              type="button"
              onClick={async () => {
                if (settings.drillOrder === value) return;
                const updated = await updateSettings({ drillOrder: value });
                onSettingsChange(updated);
              }}
              className={`py-2 px-1 rounded-xl text-center transition-all ${
                active
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <div className="text-xs font-semibold">{label}</div>
              <div className="text-[10px] opacity-70 mt-0.5">{sub}</div>
            </button>
          );
        })}
      </div>

      {/* Frequency Mode Panel: band progress + skip A1 toggle */}
      {isFrequencyMode && (
        <section className="rounded-3xl bg-white p-4 border border-slate-200/70 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-400">词频顺序刷词</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">
                {currentBand
                  ? `当前档位：${FREQ_BAND_LABEL[currentBand]}`
                  : '三档词已全部学过'}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const updated = await updateSettings({ skipBasicA1: !settings.skipBasicA1 });
                onSettingsChange(updated);
              }}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-full text-[11px] font-semibold border shrink-0 transition-colors ${
                settings.skipBasicA1
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}
              aria-pressed={settings.skipBasicA1}
            >
              <span
                className={`w-6 h-3.5 rounded-full relative transition-colors ${
                  settings.skipBasicA1 ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-white transition-all ${
                    settings.skipBasicA1 ? 'left-3' : 'left-0.5'
                  }`}
                />
              </span>
              <span>跳过 A1 基础词</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(bandStats ?? []).map((b) => {
              const active = currentBand === b.band;
              const pct = b.total > 0 ? Math.round((b.learned / b.total) * 100) : 0;
              return (
                <div
                  key={b.band}
                  className={`rounded-2xl p-2.5 border ${
                    active
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-[#F8F7F4] border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold ${
                        active ? 'text-emerald-800' : 'text-slate-600'
                      }`}
                    >
                      {FREQ_BAND_LABEL[b.band]}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {b.learned}/{b.total}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200/80 mt-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        active ? 'bg-emerald-500' : 'bg-slate-400/70'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            {settings.skipBasicA1
              ? '已跳过 CEFR A1 基础词（and / in / it 等）；关掉开关即恢复。'
              : '新词严格按 COCA/BNC 词频从高到低取：先刷完高频，再中频，最后低频；到期复习仍优先。'}
          </p>
        </section>
      )}

      {/* Native-speaker Sense Mode Panel: six elements + curated coverage */}
      {isSenseDrill && (
        <section className="rounded-3xl bg-white p-4 border border-slate-200/70 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-400">母语者词感模式</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">
                单词 → 核心词感（意象）→ 本能反应
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold border border-emerald-200 shrink-0">
              精编 {senseStats?.learned ?? 0}/{senseStats?.total ?? 0}
            </span>
          </div>

          <div className="h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{
                width: `${
                  senseStats && senseStats.total > 0
                    ? Math.round((senseStats.learned / senseStats.total) * 100)
                    : 0
                }%`,
              }}
            />
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-slate-500">精编词感卡六要素</div>
            <div className="flex flex-wrap gap-1.5">
              {['核心词感', '视觉图示', '灵魂例句', '词根词族', '高频搭配', '近义辨析'].map((tag) => (
                <span
                  key={tag}
                  className="px-2 py-0.5 rounded-full bg-[#F8F7F4] text-slate-600 text-[11px] font-medium"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            本词书共 {senseStats?.total ?? 0} 个精编词感词，其余词为英英释义卡（只显示释义与例句）；
            {senseStats && senseStats.total > 0 && senseStats.learned >= senseStats.total
              ? '精编词感卡已全部学过，新词按词频顺序接续全库；到期复习仍用词感卡。'
              : '新词先取精编词感词（按词频），学完按词频顺序接续全库；到期复习同样用词感卡，FSRS 照常记录。'}
            全英文零中文，随时可切回其他方式，进度互通。
          </p>
        </section>
      )}

      {/* Main Daily Quota Card */}
      <section className="rounded-3xl bg-white p-6 shadow-[0_8px_30px_rgb(15,23,42,0.05)] border border-slate-200/70 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-slate-400">
              {isSenseDrill
                ? '今日总量封顶（母语者词感）'
                : isFrequencyMode
                  ? '今日总量封顶（词频顺序）'
                  : '今日总量封顶（复习优先）'}
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-4xl font-bold text-slate-900">{plan?.doneCount ?? 0}</span>
              <span className="text-sm text-slate-400">/ {settings.dailyTarget} 词</span>
            </div>
          </div>
          {prefetchProgress.total > 0 && (
            <div className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium">
              离线就绪 {prefetchProgress.done}/{prefetchProgress.total}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-[#F8F7F4] p-3.5">
            <div className="text-xs text-slate-500">待复习（今日配额）</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">
              {plan?.reviewCountInQueue ?? 0}
            </div>
          </div>
          <div className="rounded-2xl bg-[#F8F7F4] p-3.5">
            <div className="text-xs text-slate-500">
              {isSenseDrill
                ? '待新学（词感精编优先）'
                : isFrequencyMode
                  ? '待新学（按词频顺序）'
                  : '待新学（剩余配额）'}
            </div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">
              {plan?.newCountInQueue ?? 0}
            </div>
          </div>
        </div>

        {planError && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-3 text-xs text-rose-700 space-y-2">
            <p>今日队列加载失败：{planError}</p>
            <button
              type="button"
              onClick={() => {
                void loadPlan();
              }}
              className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-semibold"
            >
              重新加载
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={
            plan && plan.queue.length > 0
              ? handleStartSession
              : () => handleAddBonusWords(20)
          }
          disabled={planLoading || !plan || (plan.queue.length === 0 && settings.dailyTarget >= 500)}
          className="w-full py-4 rounded-2xl bg-slate-900 text-white font-semibold text-base flex items-center justify-center gap-2 shadow-md active:scale-[0.98] disabled:bg-emerald-600/80"
        >
          {planLoading ? (
            <>
              <Sparkles className="w-5 h-5" />
              <span>正在准备今日队列…</span>
            </>
          ) : plan && plan.queue.length > 0 ? (
            <>
              <Play className="w-5 h-5 fill-current" />
              <span>开始今日学习（余 {plan.queue.length} 词）</span>
            </>
          ) : settings.dailyTarget < 500 ? (
            <>
              <Sparkles className="w-5 h-5" />
              <span>今日已达标 · 再加练 +20 词</span>
            </>
          ) : (
            <>
              <Sparkles className="w-5 h-5" />
              <span>今日 500 词上限已全部完成</span>
            </>
          )}
        </button>

        <p className="text-[11px] text-center text-slate-400">
          凌晨 04:00 自动换日 · 复习 + 新学总和严格不超过每日上限，杜绝积压
        </p>
      </section>

      {backupStaleDays >= 7 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200/80 px-4 py-3 text-xs text-amber-900">
          已超过 {backupStaleDays} 天未同步或导出备份，建议前往「设置与同步」保存一份最新进度。
        </div>
      )}

      <AttributionFooter />
    </div>
  );
}
