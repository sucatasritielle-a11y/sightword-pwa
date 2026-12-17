/**
 * Attach curated native-speaker sense cards (母语者词感卡) to the built-in word bank.
 *
 * Source of truth: scripts/sense-cards/part-*.json (one JSON array per batch)
 * Output: public/data/cet46_zero_zh.json  (each matched word gets a `senseCard` field)
 *
 * Usage:
 *   node scripts/apply-sense-cards.mjs [bankPath]
 *
 * Rules enforced here (fail fast):
 *   - every card word must exist in the word bank, no duplicate words
 *   - strictly English-only: zero CJK characters in any field (keeps the zero-Chinese constraint)
 *   - every card must carry core + visual + example + collocations + contrast
 *   - idempotent: previous senseCard fields are stripped before re-applying
 */
import fs from 'node:fs';
import path from 'node:path';

const bankPath = process.argv[2] || path.resolve('public/data/cet46_zero_zh.json');
const cardsDir = path.resolve('scripts/sense-cards');

const CJK_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;

function fail(msg) {
  console.error(`[apply-sense-cards] ERROR: ${msg}`);
  process.exit(1);
}

const partFiles = fs
  .readdirSync(cardsDir)
  .filter((f) => /^part-\d+\.json$/.test(f))
  .sort();
if (partFiles.length === 0) fail(`no part-*.json found in ${cardsDir}`);

const cards = [];
for (const file of partFiles) {
  const list = JSON.parse(fs.readFileSync(path.join(cardsDir, file), 'utf8'));
  if (!Array.isArray(list)) fail(`${file} is not a JSON array`);
  for (const card of list) cards.push({ ...card, _file: file });
}

const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
if (!Array.isArray(bank) || bank.length === 0) fail(`unexpected word bank format: ${bankPath}`);
const bankIds = new Set(bank.map((w) => String(w.word).trim().toLowerCase()));

const seen = new Set();
const errors = [];
const normalized = new Map();

for (const card of cards) {
  const id = String(card.word || '').trim().toLowerCase();
  const where = `${card._file}:${card.word}`;
  if (!id) {
    errors.push(`${where} missing word`);
    continue;
  }
  if (seen.has(id)) {
    errors.push(`${where} duplicate word`);
    continue;
  }
  seen.add(id);
  if (!bankIds.has(id)) {
    errors.push(`${where} not found in word bank`);
    continue;
  }
  if (!card.core || !String(card.core).trim()) errors.push(`${where} missing core`);
  if (!card.visual || !String(card.visual).trim()) errors.push(`${where} missing visual`);
  if (!card.example || !String(card.example).trim()) errors.push(`${where} missing example`);
  if (!Array.isArray(card.collocations) || card.collocations.length === 0)
    errors.push(`${where} missing collocations`);
  if (!Array.isArray(card.contrast) || card.contrast.length === 0)
    errors.push(`${where} missing contrast`);

  const payload = {
    core: String(card.core || '').trim(),
    visual: String(card.visual || '').trim(),
    example: String(card.example || '').trim(),
  };
  if (card.root && String(card.root).trim()) payload.root = String(card.root).trim();
  if (Array.isArray(card.family) && card.family.length > 0) {
    payload.family = card.family.map((s) => String(s).trim()).filter(Boolean);
  }
  payload.collocations = (card.collocations || []).map((s) => String(s).trim()).filter(Boolean);
  payload.contrast = (card.contrast || [])
    .filter((c) => c && c.word && c.note)
    .map((c) => ({ word: String(c.word).trim(), note: String(c.note).trim() }));

  const serialized = JSON.stringify(payload);
  if (CJK_RE.test(serialized)) {
    errors.push(`${where} contains CJK characters (zero-Chinese constraint violated)`);
    continue;
  }
  normalized.set(id, payload);
}

if (errors.length > 0) {
  fail(`${errors.length} validation error(s):\n  - ${errors.join('\n  - ')}`);
}

let attached = 0;
const updated = bank.map((item) => {
  const id = String(item.word).trim().toLowerCase();
  const { senseCard: _drop, ...rest } = item;
  const card = normalized.get(id);
  if (!card) return rest;
  attached++;
  return { ...rest, senseCard: card };
});

fs.writeFileSync(bankPath, JSON.stringify(updated), 'utf8');

const cjkCount = (fs.readFileSync(bankPath, 'utf8').match(/[\u4e00-\u9fff]/g) || []).length;
console.log(
  JSON.stringify(
    {
      bank: bankPath,
      parts: partFiles,
      cards: cards.length,
      attached,
      bankWords: updated.length,
      cjkCharsInBank: cjkCount,
      bankBytes: fs.statSync(bankPath).size,
    },
    null,
    2
  )
);
