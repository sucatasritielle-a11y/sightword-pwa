import { Volume2, X } from 'lucide-react';
import type { Accent, MergedWord } from '../types';
import { playWordAudio } from '../engine/audio';
import { WordImage } from './WordImage';

interface Props {
  word: MergedWord | null;
  accent: Accent;
  mediaBaseUrl: string;
  onClose: () => void;
}

export function LookupSheet({ word, accent, mediaBaseUrl, onClose }: Props) {
  if (!word) return null;
  const ipa = accent === 'uk' ? word.uk || word.us : word.us || word.uk;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl bg-[#F8F7F4] p-5 shadow-2xl safe-pb max-h-[78vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-baseline gap-2.5">
            <span className="text-2xl font-bold tracking-tight text-slate-900">
              {word.word}
            </span>
            {ipa && <span className="text-sm font-mono text-slate-500">{ipa}</span>}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => playWordAudio(word, accent, mediaBaseUrl)}
              className="p-2 rounded-full bg-emerald-50 text-emerald-700 active:scale-95"
              aria-label="Play pronunciation"
            >
              <Volume2 className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-slate-200/70 text-slate-600 active:scale-95"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <WordImage word={word} mediaBaseUrl={mediaBaseUrl} className="w-full aspect-[16/10] mb-3.5" />

        <div className="space-y-2">
          {word.senses.map((s, i) => (
            <p key={i} className="text-sm leading-relaxed text-slate-700">
              {s.pos && (
                <span className="inline-block mr-1.5 px-1.5 py-0.5 text-xs font-semibold rounded bg-slate-200/80 text-slate-700">
                  {s.pos}
                </span>
              )}
              {s.en}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
