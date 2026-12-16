import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, Eye, Flag, HelpCircle, Volume2, X } from 'lucide-react';
import type { Accent, MergedWord, StudyMode } from '../types';
import { playWordAudio } from '../engine/audio';
import { FREQ_BAND_LABEL } from '../engine/frequency';
import type { SenseQuizOption } from '../engine/quiz';
import { WordImage } from './WordImage';

interface Props {
  word: MergedWord;
  mode: StudyMode;
  revealed: boolean;
  accent: Accent;
  mediaBaseUrl: string;
  senseQuiz?: SenseQuizOption[];
  senseSelectedIdx?: number | null;
  onSelectSense?: (idx: number) => void;
  onReveal: () => void;
  onToggleAccent: () => void;
  onWordLookup: (token: string) => void;
  onToggleNeedsImage: () => void;
  onHintUsed: () => void;
}

function makeClozeSentence(example: string, targetWord: string): string {
  if (!example || !targetWord) return '';
  const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}[a-z]*\\b`, 'gi');
  return example.replace(re, '_____');
}

function makeFirstLetterMask(word: string): string {
  if (word.length <= 2) return `${word[0]} _`;
  return `${word[0]} ${'_ '.repeat(Math.min(word.length - 2, 7))}${word[word.length - 1]}`;
}

function ClickableEnglishText({
  text,
  onWordClick,
}: {
  text: string;
  onWordClick: (token: string) => void;
}) {
  const parts = text.split(/([A-Za-z][A-Za-z'-]*)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (/^[A-Za-z][A-Za-z'-]*$/.test(part) && part.length >= 3) {
          return (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onWordClick(part);
              }}
              className="inline underline decoration-slate-300 decoration-dotted underline-offset-4 hover:decoration-emerald-500 hover:text-emerald-800 active:bg-emerald-100/80 rounded px-0.5 transition-colors"
            >
              {part}
            </button>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

export function FlashCard({
  word,
  mode,
  revealed,
  accent,
  mediaBaseUrl,
  senseQuiz,
  senseSelectedIdx = null,
  onSelectSense,
  onReveal,
  onToggleAccent,
  onWordLookup,
  onToggleNeedsImage,
  onHintUsed,
}: Props) {
  const [showLetterHint, setShowLetterHint] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setShowLetterHint(false);
    setImageFailed(false);
  }, [word.id, mode]);

  const handleImageFail = useCallback(() => {
    setImageFailed(true);
  }, []);

  const ipa = accent === 'uk' ? word.uk || word.us : word.us || word.uk;
  const isIntro = mode === 'intro';
  const isSenseMode = mode === 'word2sense';
  const isSenseQuiz = isSenseMode && Boolean(senseQuiz && senseQuiz.length > 0);
  const isSenseLoading = isSenseMode && senseQuiz === undefined;
  const answered = isSenseQuiz && senseSelectedIdx !== null;
  const isSenseFallback = isSenseMode && senseQuiz !== undefined && senseQuiz.length === 0;
  const showFull = isIntro || revealed || answered || isSenseFallback;
  const primaryPos = word.senses[0]?.pos || '';
  const cloze = word.examples[0] ? makeClozeSentence(word.examples[0], word.word) : '';

  return (
    <div
      onClick={() => {
        if (!showFull && mode !== 'word2sense') onReveal();
      }}
      className={`w-full rounded-3xl bg-white shadow-[0_8px_30px_rgb(15,23,42,0.06)] border border-slate-200/70 p-5 flex flex-col gap-4 transition-all ${
        !showFull && mode !== 'word2sense' ? 'cursor-pointer active:scale-[0.995]' : ''
      }`}
    >
      {/* Mode Badge + CEFR */}
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
          {mode === 'intro'
            ? '新词建联 · 声形图直连'
            : mode === 'img2word'
              ? '纯图盲测 · 想出单词'
              : mode === 'word2sense'
                ? '看词选义 · 选出英文释义'
                : '看词想图 · 脑中浮现画面'}
        </span>
        <div className="flex items-center gap-1.5">
          {word.books.slice(0, 2).map((b) => (
            <span
              key={b}
              className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold text-[11px]"
            >
              {b}
            </span>
          ))}
          {word.cefr && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-mono text-[11px]">
              {word.cefr}
            </span>
          )}
          {word.freqBand && (
            <span
              className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-semibold text-[11px]"
              title={
                word.freqRank
                  ? `COCA/BNC 词频排名 #${word.freqRank}`
                  : '未收录 COCA/BNC 词频排名'
              }
            >
              {FREQ_BAND_LABEL[word.freqBand]}
            </span>
          )}
        </div>
      </div>

      {/* FRONT / FULL IMAGE AREA (shown in intro, img2word front, or revealed back) */}
      {(isIntro || mode === 'img2word' || (mode === 'word2sense' ? showFull : revealed)) && (
        <WordImage
          word={word}
          mediaBaseUrl={mediaBaseUrl}
          className="w-full aspect-[16/10]"
          onAllFailed={handleImageFail}
        />
      )}

      {/* IMG2WORD FRONT (Anti-spoiler: NO spelling, NO IPA, NO auto-audio) */}
      {mode === 'img2word' && !revealed && (
        <div className="flex flex-col items-center text-center gap-3 py-1">
          {(primaryPos || cloze) && (
            <div className="w-full rounded-2xl bg-[#F8F7F4] px-3.5 py-2.5 text-sm text-slate-600">
              {primaryPos && (
                <span className="inline-block mr-1.5 px-1.5 py-0.5 text-xs font-semibold rounded bg-slate-200/80 text-slate-700">
                  {primaryPos}
                </span>
              )}
              <span>{cloze || 'Recall the English word from this visual cue'}</span>
            </div>
          )}

          {imageFailed && word.senses[0] && (
            <p className="text-sm text-slate-600 italic">{word.senses[0].en}</p>
          )}

          {showLetterHint && (
            <div className="font-mono text-lg tracking-widest text-amber-700 bg-amber-50 px-3 py-1 rounded-lg">
              {makeFirstLetterMask(word.word)}
            </div>
          )}

          {/* Optional on-demand hints (never auto-triggered) */}
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowLetterHint(true);
                onHintUsed();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 hover:bg-slate-200 active:scale-95"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              首字母提示
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playWordAudio(word, accent, mediaBaseUrl);
                onHintUsed();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 hover:bg-slate-200 active:scale-95"
            >
              <Volume2 className="w-3.5 h-3.5" />
              听音提示
            </button>
          </div>

          <div className="flex items-center gap-1 text-xs text-slate-400 pt-1">
            <Eye className="w-3.5 h-3.5" />
            <span>想好后点击卡片翻面核对</span>
          </div>
        </div>
      )}

      {/* WORD + IPA + AUDIO HEADER (shown in intro, word2img front, word2sense, or revealed back) */}
      {(isIntro || mode === 'word2img' || mode === 'word2sense' || revealed) && (
        <div
          className={`flex flex-col items-center text-center ${
            mode === 'word2img' && !revealed ? 'py-10' : 'pt-1'
          }`}
        >
          <h1 className="text-4xl font-bold tracking-tight text-slate-900">{word.word}</h1>

          <div className="flex items-center gap-2 mt-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleAccent();
              }}
              className="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 hover:bg-slate-200 active:scale-95"
              title="切换美音/英音"
            >
              {accent.toUpperCase()}
            </button>
            {ipa && <span className="font-mono text-base text-slate-500">{ipa}</span>}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playWordAudio(word, accent, mediaBaseUrl);
              }}
              className="p-2 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 active:scale-95"
              aria-label="Play audio"
            >
              <Volume2 className="w-5 h-5" />
            </button>
          </div>

          {mode === 'word2img' && !revealed && (
            <div className="flex items-center gap-1 text-xs text-slate-400 mt-8">
              <Eye className="w-3.5 h-3.5" />
              <span>在脑中浮现画面后，点击卡片翻面核对</span>
            </div>
          )}
        </div>
      )}

      {/* WORD2SENSE QUIZ: pick the matching English definition (zero Chinese) */}
      {isSenseLoading && (
        <div className="w-full rounded-2xl bg-[#F8F7F4] px-3.5 py-6 text-center text-xs text-slate-400">
          正在生成英文释义选项…
        </div>
      )}
      {isSenseQuiz && (
        <div className="space-y-2">
          {!answered && (
            <p className="text-center text-xs text-slate-400">选出这个词对应的英文释义</p>
          )}
          {senseQuiz!.map((opt, i) => {
            const picked = senseSelectedIdx === i;
            let cls = 'bg-[#F8F7F4] border-slate-200/80 text-slate-700 hover:border-slate-300';
            if (answered && opt.isCorrect) {
              cls = 'bg-emerald-50 border-emerald-400 text-emerald-900';
            } else if (answered && picked && !opt.isCorrect) {
              cls = 'bg-rose-50 border-rose-300 text-rose-800';
            } else if (answered) {
              cls = 'bg-[#F8F7F4] border-slate-200/60 text-slate-400 opacity-70';
            }
            return (
              <button
                key={i}
                type="button"
                disabled={answered}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectSense?.(i);
                }}
                className={`w-full text-left rounded-2xl border px-3.5 py-3 text-sm leading-relaxed flex gap-2 items-start transition-colors active:scale-[0.995] ${cls}`}
              >
                <span className="shrink-0 mt-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-white/80 text-slate-500">
                  {opt.pos || '—'}
                </span>
                <span className="flex-1">{opt.text}</span>
                {answered && opt.isCorrect && (
                  <Check className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                )}
                {answered && picked && !opt.isCorrect && (
                  <X className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* BACK DETAILS: Strictly Zero-Chinese English-English definitions & examples (Tap-to-Lookup) */}
      {showFull && (
        <div className="border-t border-slate-100 pt-3.5 space-y-3">
          {word.senses.length > 0 && (
            <div className="space-y-1.5">
              {word.senses.map((s, i) => (
                <p key={i} className="text-[15px] leading-relaxed text-slate-700">
                  {s.pos && (
                    <span className="inline-block mr-1.5 px-1.5 py-0.5 text-xs font-semibold rounded bg-slate-100 text-slate-600">
                      {s.pos}
                    </span>
                  )}
                  <ClickableEnglishText text={s.en} onWordClick={onWordLookup} />
                </p>
              ))}
            </div>
          )}

          {word.examples.length > 0 && (
            <div className="rounded-2xl bg-[#F8F7F4] p-3 space-y-1.5">
              {word.examples.map((ex, i) => (
                <p key={i} className="text-sm leading-relaxed text-slate-600">
                  <ClickableEnglishText text={ex} onWordClick={onWordLookup} />
                </p>
              ))}
              <p className="text-[11px] text-slate-400 pt-0.5">
                提示：点击释义或例句中的任意英文词，可直接弹出本地图文快查
              </p>
            </div>
          )}

          {/* Escape hatch: Flag bad image for PC replacement + subtle Cambridge dictionary link */}
          <div className="flex items-center justify-between pt-1 text-xs">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleNeedsImage();
              }}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-full transition-colors ${
                word.needsBetterImage
                  ? 'bg-amber-100 text-amber-800 font-medium'
                  : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>{word.needsBetterImage ? '已标记：回电脑换图' : '图看不懂？标记换图'}</span>
            </button>

            <a
              href={`https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(word.word)}`}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 text-slate-400 hover:text-slate-600 px-2 py-1"
            >
              <span>Still stuck?</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
