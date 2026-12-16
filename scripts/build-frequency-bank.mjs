/**
 * Attach COCA/BNC frequency rank + band to the built-in CET-4/6 word bank.
 *
 * Usage:
 *   node scripts/build-frequency-bank.mjs <ecdict.csv> <cet46_zero_zh.json>
 *
 * Rank source: ECDICT (MIT, https://github.com/skywind3000/ECDICT)
 *   - frq: COCA frequency rank (0 = not ranked)
 *   - bnc: BNC frequency rank (0 = not ranked)
 * We take COCA rank first and fall back to BNC rank; 0 = unranked (sorted last).
 *
 * Bands:
 *   high: rank 1-2000
 *   mid:  rank 2001-5000
 *   low:  rank > 5000 or unranked
 */
import fs from 'node:fs';
import path from 'node:path';

const ecdictPath = process.argv[2] || 'D:/Downloads/vocab-datasets/ecdict.csv';
const bankPath = process.argv[3] || path.resolve('public/data/cet46_zero_zh.json');

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function bandOfRank(rank) {
  if (rank > 0 && rank <= 2000) return 'high';
  if (rank > 2000 && rank <= 5000) return 'mid';
  return 'low';
}

const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
if (!Array.isArray(bank) || bank.length === 0) {
  throw new Error(`Unexpected word bank format: ${bankPath}`);
}
const targetIds = new Set(bank.map((w) => w.word.trim().toLowerCase()));
const ranks = new Map();

const text = fs.readFileSync(ecdictPath, 'utf8');
const lines = text.split(/\r?\n/);
// Columns: word,phonetic,definition,translation,pos,collins,oxford,tag,bnc,frq,exchange,detail,audio
for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line) continue;
  const cols = parseCsvLine(line);
  const word = (cols[0] || '').trim().toLowerCase();
  if (!targetIds.has(word) || ranks.has(word)) continue;
  const bnc = Number(cols[8] || 0) || 0;
  const frq = Number(cols[9] || 0) || 0;
  ranks.set(word, { bnc, frq });
}

const stats = { high: 0, mid: 0, low: 0, ranked: 0, unranked: 0 };
const updated = bank.map((item) => {
  const key = item.word.trim().toLowerCase();
  const hit = ranks.get(key);
  const frq = hit?.frq || 0;
  const bnc = hit?.bnc || 0;
  const rank = frq > 0 ? frq : bnc;
  const band = bandOfRank(rank);
  stats[band]++;
  if (rank > 0) stats.ranked++;
  else stats.unranked++;
  return { ...item, freqRank: rank, freqBand: band };
});

fs.writeFileSync(bankPath, JSON.stringify(updated), 'utf8');
console.log(
  JSON.stringify(
    {
      bank: bankPath,
      words: updated.length,
      ...stats,
      bytes: fs.statSync(bankPath).size,
    },
    null,
    2
  )
);
