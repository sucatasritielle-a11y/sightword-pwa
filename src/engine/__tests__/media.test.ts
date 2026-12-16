import { describe, expect, it } from 'vitest';
import type { MergedWord } from '../../types';
import {
  getAudioCandidates,
  getImageCandidates,
  noteMediaFailure,
  noteMediaSuccess,
} from '../media';

const word = { id: 'national', word: 'national', source: 'word-atlas' } as MergedWord;

describe('media CDN fallback order', () => {
  it('expands to six fallbacks and demotes a failed base to the end', () => {
    const initial = getImageCandidates(word);
    expect(initial).toHaveLength(6);
    expect(initial[0]).toContain('fastly.jsdelivr.net');
    expect(initial.some((u) => u.includes('raw.githubusercontent.com'))).toBe(true);

    noteMediaFailure(initial[0]);
    const afterFail = getImageCandidates(word);
    expect(afterFail[0]).toContain('gcore.jsdelivr.net');
    expect(afterFail[afterFail.length - 1]).toContain('fastly.jsdelivr.net');
  });

  it('promotes a known-working base to the front for images and audio', () => {
    const quantilImg =
      'https://quantil.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas/img/national.webp';
    noteMediaSuccess(quantilImg);
    const img = getImageCandidates(word);
    expect(img[0]).toBe(quantilImg);
    const audio = getAudioCandidates(word, 'us');
    expect(audio[0]).toContain('quantil.jsdelivr.net');
    expect(audio[0]).toContain('/audio/us/national.mp3');
  });

  it('keeps custom media base first and ignores non-default URLs', () => {
    noteMediaFailure('https://example.com/custom/img/national.webp');
    const withCustom = getImageCandidates(word, 'https://example.com/custom/');
    expect(withCustom[0]).toBe('https://example.com/custom/img/national.webp');
  });
});
