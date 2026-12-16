import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { MergedWord } from '../types';
import { getImageCandidates, noteMediaFailure, noteMediaSuccess } from '../engine/media';

interface Props {
  word: MergedWord;
  mediaBaseUrl?: string;
  className?: string;
  onAllFailed?: () => void;
}

// If a CDN node hangs (e.g. DNS-polluted on mobile networks), move on instead of waiting forever.
const IMAGE_TIMEOUT_MS = 5000;

export function WordImage({ word, mediaBaseUrl, className = '', onAllFailed }: Props) {
  const candidates = useMemo(
    () => getImageCandidates(word, mediaBaseUrl),
    [word, mediaBaseUrl]
  );
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setIdx(0);
    setLoaded(false);
  }, [word.id, word.customImageDataUrl, word.imageUrl, mediaBaseUrl]);

  const currentUrl = candidates[idx];

  // Guard against images that finished loading before React attached onLoad
  // (iOS Safari / instant Service Worker cache hits).
  useEffect(() => {
    const img = imgRef.current;
    if (!img || !currentUrl) return;
    if (img.complete && img.naturalWidth > 0) {
      setLoaded(true);
      noteMediaSuccess(currentUrl);
    }
  }, [currentUrl]);

  // Per-candidate timeout: skip a dead CDN node and fall through to the next one.
  useEffect(() => {
    if (!currentUrl) return;
    const timer = window.setTimeout(() => {
      const img = imgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        setLoaded(true);
        noteMediaSuccess(currentUrl);
        return;
      }
      noteMediaFailure(currentUrl);
      setLoaded(false);
      setIdx((prev) => prev + 1);
    }, IMAGE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [currentUrl]);

  useEffect(() => {
    if (!currentUrl) {
      onAllFailed?.();
    }
  }, [currentUrl, onAllFailed]);

  const handleLoad = useCallback(() => {
    setLoaded(true);
    if (currentUrl) noteMediaSuccess(currentUrl);
  }, [currentUrl]);

  const handleError = useCallback(() => {
    if (currentUrl) noteMediaFailure(currentUrl);
    setLoaded(false);
    setIdx((prev) => prev + 1);
  }, [currentUrl]);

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
        key={currentUrl}
        ref={imgRef}
        src={currentUrl}
        alt={word.topic || 'visual cue'}
        loading="eager"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={handleLoad}
        onError={handleError}
        className={`w-full h-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
