/**
 * Headless Edge smoke test for the native-speaker sense mode (母语者词感).
 *
 * Usage:
 *   npx vite preview --port 4173 --strictPort   (in another terminal, after npm run build)
 *   node scripts/smoke-sense.mjs [baseUrl]
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:4173/';
const EDGE_CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const executablePath = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('No Edge/Chrome executable found');
  process.exit(1);
}

const outDir = process.env.SMOKE_OUT || path.resolve('smoke-output');
fs.mkdirSync(outDir, { recursive: true });

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
}

const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({
  viewport: { width: 420, height: 900 },
  deviceScaleFactor: 2,
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));

try {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  // Wait for seeding + home dashboard
  await page.getByText('今日总量封顶').first().waitFor({ timeout: 30000 });
  check('home dashboard loaded', true);

  // 1. Switch to sense mode
  await page.getByRole('button', { name: /母语者词感/ }).click();
  await page.getByText('单词 → 核心词感（意象）→ 本能反应').waitFor({ timeout: 5000 });
  check('sense panel visible', true);
  await page.getByText('精编 0/197').waitFor({ timeout: 8000 });
  const panelText = await page.locator('section', { hasText: '单词 → 核心词感' }).innerText();
  check('sense panel shows 0/197 coverage in CET-4', panelText.includes('精编 0/197'), panelText.match(/精编 \d+\/\d+/)?.[0]);
  for (const tag of ['核心词感', '视觉图示', '灵魂例句', '词根词族', '高频搭配', '近义辨析']) {
    check(`sense panel tag: ${tag}`, panelText.includes(tag));
  }
  check('quota label switched', (await page.locator('body').innerText()).includes('今日总量封顶（母语者词感）'));
  await page.screenshot({ path: path.join(outDir, '01-home-sense-mode.png'), fullPage: true });

  // 2. Start session -> first card should be a curated sense card
  await page.getByRole('button', { name: /开始今日学习/ }).click();
  await page.getByText('先别想中文').waitFor({ timeout: 8000 });
  const frontText = await page.locator('body').innerText();
  check('sense front prompt visible', frontText.includes('先别想中文'));
  check('sense front badge visible', frontText.includes('母语者词感 · 核心词感卡'));
  check('front hides core feel (anti-spoiler)', !frontText.includes('CORE FEEL'));
  const firstWord = (frontText.match(/母语者词感 · 核心词感卡[\s\S]{0,200}?\n([a-zA-Z-]+)\n/) || [])[1];
  check('first new word is curated high-freq word (system)', firstWord === 'system', String(firstWord));
  await page.screenshot({ path: path.join(outDir, '02-sense-front.png'), fullPage: true });

  // 3. Reveal -> six elements on the back
  await page.getByRole('button', { name: '翻面看核心词感' }).click();
  await page.getByText('核心词感 · CORE FEEL').waitFor({ timeout: 5000 });
  const backText = await page.locator('body').innerText();
  for (const label of [
    '核心词感 · CORE FEEL',
    '精编',
    '脑中画面',
    '灵魂例句 · SOUL EXAMPLE',
    '词根 · 词族 · ROOT & FAMILY',
    '高频搭配 · CHUNKS',
    '近义辨析 · CONTRAST',
  ]) {
    check(`sense back shows: ${label}`, backText.includes(label));
  }
  check('curated back hides dictionary fallback block', !backText.includes('提示：点击释义或例句中的任意英文词'));
  await page.screenshot({ path: path.join(outDir, '03-sense-back.png'), fullPage: true });

  // 4. Rate "认识" -> next card stays sense mode
  await page.getByRole('button', { name: /认识/ }).click();
  await page.getByText('先别想中文').waitFor({ timeout: 5000 });
  check('second card also sense mode', (await page.locator('body').innerText()).includes('母语者词感 · 核心词感卡'));

  // 5. Rate "忘记" on the second card -> retry card should stay sense mode later
  await page.getByRole('button', { name: '翻面看核心词感' }).click();
  await page.getByText('核心词感 · CORE FEEL').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: /忘记/ }).click();
  await page.getByText('先别想中文').waitFor({ timeout: 5000 });

  // 6. Exit -> home coverage updated to 2/197 (both cards got a progress record)
  await page.getByRole('button', { name: /退出/ }).click();
  await page.getByText('今日总量封顶（母语者词感）').waitFor({ timeout: 5000 });
  await page.getByText('精编 2/197').waitFor({ timeout: 8000 });
  const homeText = await page.locator('body').innerText();
  check('home coverage updated to 2/197', homeText.includes('精编 2/197'), homeText.match(/精编 \d+\/\d+/)?.[0]);

  // 7. Switch back to smart review -> regression: non-sense card still works
  await page.getByRole('button', { name: /智能复习/ }).click();
  await page.getByText('今日总量封顶（复习优先）').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: /开始今日学习/ }).click();
  await page.getByText('看词想图 · 脑中浮现画面').waitFor({ timeout: 8000 });
  const reviewText = await page.locator('body').innerText();
  check('smart review regression: non-sense card still works', reviewText.includes('看词想图 · 脑中浮现画面'));
  check('smart review does not use sense card', !reviewText.includes('母语者词感 · 核心词感卡'));
  await page.getByRole('button', { name: /退出/ }).click();
  await page.getByText('今日总量封顶（复习优先）').waitFor({ timeout: 5000 });

  check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
} catch (err) {
  check('smoke run completed', false, err instanceof Error ? err.message : String(err));
  await page.screenshot({ path: path.join(outDir, '99-failure.png'), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
