import type { WordSense } from '../types';
import { normalizeProtocol } from './media';

export interface DictAutoFillResult {
  word: string;
  us: string;
  uk: string;
  audioUsUrl?: string;
  audioUkUrl?: string;
  senses: WordSense[];
  examples: string[];
}

interface FreeDictEntry {
  word?: string;
  phonetic?: string;
  phonetics?: { text?: string; audio?: string }[];
  meanings?: {
    partOfSpeech?: string;
    definitions?: { definition?: string; example?: string }[];
  }[];
}

const CJK_RE = /[\u4e00-\u9fff]/;

/**
 * On-demand lookup for user-added custom words via Free Dictionary API (zero Chinese).
 */
export async function fetchFreeDictionary(word: string): Promise<DictAutoFillResult> {
  const clean = word.trim().toLowerCase();
  if (!clean) throw new Error('请输入英文单词');

  const res = await fetch(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`
  );
  if (!res.ok) {
    throw new Error(`词典接口未找到 "${clean}"（HTTP ${res.status}），可手动填写音标与英英释义。`);
  }

  const data: FreeDictEntry[] = await res.json();
  const first = data[0];
  if (!first) throw new Error('词典返回空数据');

  let us = '';
  let uk = '';
  let audioUsUrl: string | undefined;
  let audioUkUrl: string | undefined;

  for (const ph of first.phonetics || []) {
    const audio = ph.audio ? normalizeProtocol(ph.audio) : '';
    const text = ph.text || '';
    if (audio.includes('-us.') || audio.includes('/us/')) {
      if (!audioUsUrl) audioUsUrl = audio;
      if (text && !us) us = text;
    } else if (audio.includes('-uk.') || audio.includes('/uk/')) {
      if (!audioUkUrl) audioUkUrl = audio;
      if (text && !uk) uk = text;
    } else {
      if (audio && !audioUsUrl) audioUsUrl = audio;
      if (text && !us) us = text;
    }
  }
  if (!us && first.phonetic) us = first.phonetic;
  if (!uk) uk = us;

  const senses: WordSense[] = [];
  const examples: string[] = [];

  for (const m of first.meanings || []) {
    const pos = m.partOfSpeech ? `${m.partOfSpeech}.` : '';
    for (const d of m.definitions || []) {
      if (d.definition && !CJK_RE.test(d.definition) && senses.length < 3) {
        senses.push({ pos, en: d.definition.trim() });
      }
      if (d.example && !CJK_RE.test(d.example) && examples.length < 2) {
        examples.push(d.example.trim());
      }
    }
  }

  return {
    word: first.word || clean,
    us,
    uk,
    audioUsUrl,
    audioUkUrl,
    senses,
    examples,
  };
}
