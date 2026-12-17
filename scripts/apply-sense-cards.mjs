/**
 * Attach curated native-speaker sense cards (母语者词感卡) to the built-in word bank.
 *
 * Source of truth: scripts/sense-cards/part-*.json (one JSON array per batch)
 * Output: public/data/cet46_zero_zh.json  (each matched word gets a `senseCard` field)
 *
 * Usage:
 *   node scripts/apply-sense-cards.mjs [bankPath]
 *
 * Rules enforced here (fail fast, validated on the NORMALIZED payload):
 *   - every card word must exist in the word bank, no duplicate words
 *   - strictly English-only: zero CJK characters / fullwidth punctuation in any field
 *   - six elements required on every card: core, visual, example, root, family, collocations, contrast
 *   - example must actually use the headword (regular inflections + a few irregulars)
 *   - contrast entries must not name the headword itself
 *   - idempotent: previous senseCard fields are stripped before re-applying
 */
import fs from 'node:fs';
import path from 'node:path';

const bankPath = process.argv[2] || path.resolve('public/data/cet46_zero_zh.json');
const cardsDir = path.resolve('scripts/sense-cards');

const CJK_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const IRREGULAR_FORMS = { lay: ['laid'], strike: ['struck'] };

function fail(msg) {
  console.error(`[apply-sense-cards] ERROR: ${msg}`);
  process.exit(1);
}

function wordForms(word) {
  const w = word.toLowerCase();
  const forms = new Set([
    w,
    `${w}s`,
    `${w}es`,
    `${w}ed`,
    `${w}d`,
    `${w}ing`,
    `${w}er`,
    `${w}est`,
    `${w}ly`,
  ]);
  if (w.endsWith('e')) {
    const stem = w.slice(0, -1);
    forms.add(`${stem}ing`);
    forms.add(`${stem}ed`);
    forms.add(`${stem}es`);
  }
  if (w.endsWith('y')) {
    const stem = w.slice(0, -1);
    forms.add(`${stem}ies`);
    forms.add(`${stem}ied`);
  }
  const last = w[w.length - 1];
  const prev = w[w.length - 2] || '';
  if (/[bdgmnprt]/.test(last) && /[aeiou]/.test(prev)) {
    forms.add(`${w}${last}ed`);
    forms.add(`${w}${last}ing`);
  }
  for (const extra of IRREGULAR_FORMS[w] || []) forms.add(extra);
  return forms;
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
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

  // Build the normalized payload first, then validate what will actually be shipped
  const payload = {
    core: typeof card.core === 'string' ? card.core.trim() : '',
    visual: typeof card.visual === 'string' ? card.visual.trim() : '',
    example: typeof card.example === 'string' ? card.example.trim() : '',
    root: typeof card.root === 'string' ? card.root.trim() : '',
    family: Array.isArray(card.family)
      ? card.family.filter(isNonEmptyString).map((s) => s.trim())
      : [],
    collocations: Array.isArray(card.collocations)
      ? card.collocations.filter(isNonEmptyString).map((s) => s.trim())
      : [],
    contrast: Array.isArray(card.contrast)
      ? card.contrast
          .filter((c) => c && isNonEmptyString(c.word) && isNonEmptyString(c.note))
          .map((c) => ({ word: c.word.trim(), note: c.note.trim() }))
      : [],
  };

  if (!payload.core) errors.push(`${where} missing core`);
  if (!payload.visual) errors.push(`${where} missing visual`);
  if (!payload.example) errors.push(`${where} missing example`);
  if (!payload.root) errors.push(`${where} missing root`);
  if (payload.family.length === 0) errors.push(`${where} missing family`);
  if (payload.collocations.length === 0) errors.push(`${where} missing collocations`);
  if (payload.contrast.length === 0) errors.push(`${where} missing contrast`);

  // Example must actually use the word (regular inflections + known irregulars)
  if (payload.example) {
    const tokens = payload.example.toLowerCase().match(/[a-z]+/g) || [];
    const forms = wordForms(id);
    if (!tokens.some((t) => forms.has(t))) {
      errors.push(`${where} example does not contain the headword: "${payload.example}"`);
    }
  }

  // Contrast entries must compare against OTHER words, not the headword itself
  for (const c of payload.contrast) {
    if (c.word.toLowerCase() === id) errors.push(`${where} contrast compares the word with itself`);
  }

  const serialized = JSON.stringify(payload);
  if (CJK_RE.test(serialized)) {
    errors.push(`${where} contains CJK / fullwidth characters (zero-Chinese constraint violated)`);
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
