import { useEffect, useMemo, useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { MergedWord } from '../types';
import { getImageCandidates } from '../engine/media';

interface Props {
  word: MergedWord;
  mediaBaseUrl?: string;
  className?: string;
  onAllFailed?: () => void;
}

export function WordImage({ word, mediaBaseUrl, className = '', onAllFailed }: Props) {
  const candidates = useMemo(
    () => getImageCandidates(word, mediaBaseUrl),
    [word, mediaBaseUrl]
  );
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setIdx(0);
    setLoaded(false);
  }, [word.id, word.customImageDataUrl, word.imageUrl, mediaBaseUrl]);

  const currentUrl = candidates[idx];

  useEffect(() => {
    if (!currentUrl) {
      onAllFailed?.();
    }
  }, [currentUrl, onAllFailed]);

  if (!currentUrl) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-2xl bg-slate-100 text-slate-400 border border-slate-200/80 ${className}`}
      >
        <ImageOff className="w-8 h-8 mb-1.5 opacity-60" />
        <span className="text-xs">暂无离线图片（已展示英英释义）</span>
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-slate-100 border border-slate-200/70 ${className}`}
    >
      {!loaded && (
        <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-slate-100 via-slate-200/60 to-slate-100" />
      )}
      <img
        src={currentUrl}
        alt={word.topic || 'visual cue'}
        loading="eager"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          setIdx((prev) => prev + 1);
        }}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
