import type { Accent, MergedWord } from '../types';
import { getAudioCandidates } from './media';

// Global singleton <audio> element for iOS Safari user-gesture unlock & zero overlap
let singletonAudio: HTMLAudioElement | null = null;
let playSessionId = 0;

function getAudioElement(): HTMLAudioElement {
  if (!singletonAudio) {
    singletonAudio = new Audio();
    singletonAudio.preload = 'auto';
  }
  return singletonAudio;
}

/**
 * Call synchronously inside user click handler (e.g. "Start Today" button) to unlock iOS Safari audio.
 */
export function unlockAudioGesture(): void {
  try {
    const audio = getAudioElement();
    audio.muted = true;
    // Tiny silent WAV data URI
    audio.src =
      'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
    const p = audio.play();
    if (p) {
      p.then(() => {
        audio.pause();
        audio.muted = false;
      }).catch(() => {
        audio.muted = false;
      });
    } else {
      audio.muted = false;
    }
  } catch {
    // ignore
  }
}

export function stopAudio(): void {
  playSessionId++;
  try {
    if (singletonAudio) {
      singletonAudio.pause();
      singletonAudio.currentTime = 0;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore
  }
}

function speakFallback(wordText: string, accent: Accent, session: number): void {
  if (session !== playSessionId) return;
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(wordText);
    utter.lang = accent === 'uk' ? 'en-GB' : 'en-US';
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  } catch {
    // silent fallback
  }
}

/**
 * Play pronunciation with multi-source fallback + playSessionId race cancellation.
 * Call directly inside click handlers whenever possible to preserve iOS gesture stack.
 */
export function playWordAudio(
  word: MergedWord,
  accent: Accent,
  customMediaBaseUrl?: string
): void {
  stopAudio();
  const currentSession = playSessionId;
  const candidates = getAudioCandidates(word, accent, customMediaBaseUrl);

  if (candidates.length === 0) {
    speakFallback(word.word, accent, currentSession);
    return;
  }

  const audio = getAudioElement();

  const tryIndex = (idx: number) => {
    if (currentSession !== playSessionId) return;
    if (idx >= candidates.length) {
      speakFallback(word.word, accent, currentSession);
      return;
    }
    audio.onended = null;
    audio.onerror = () => {
      if (currentSession !== playSessionId) return;
      tryIndex(idx + 1);
    };
    audio.src = candidates[idx];
    const playPromise = audio.play();
    if (playPromise) {
      playPromise.catch(() => {
        if (currentSession !== playSessionId) return;
        tryIndex(idx + 1);
      });
    }
  };

  tryIndex(0);
}
