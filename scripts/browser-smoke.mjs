// Optional developer check. Uses an externally installed Playwright via PLAYWRIGHT_MODULE.
// Not part of runtime dependencies or APK.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

if (!process.env.PLAYWRIGHT_MODULE) throw new Error('Set PLAYWRIGHT_MODULE to the installed playwright/index.mjs');
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
const errors = [];
const requests = [];
page.on('pageerror', error => errors.push(error.message));
page.on('request', request => requests.push(request.url()));
try {
  await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:4173', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /\+50 монет/ }).click({ clickCount: 1 });
  await page.getByRole('button', { name: /\+50 монет/ }).click();
  await page.getByRole('button', { name: /\+1 подсказка/ }).click();
  const saved = await page.evaluate(() => Object.entries(localStorage));
  assert(saved.length > 0, 'No saved game');
  const findSave = entries => entries.map(([, raw]) => { try { return JSON.parse(raw); } catch { return null; } }).find(value => value?.saveVersion === 1);
  const state = findSave(saved)?.state;
  assert.equal(state.resources.coins, '100');
  assert.equal(state.resources.hints, '4');
  await page.reload({ waitUntil: 'networkidle' });
  const restored = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
  assert.deepEqual(restored, state);
  // Real keyboard path and core answer validation, not a state injection.
  for (const word of state.level.words) {
    await page.locator('.wheel').focus();
    // Playwright cannot map Cyrillic hardware keys; send real DOM key events.
    for (const letter of word.text) await page.locator('.wheel').dispatchEvent('keydown', { key: letter, bubbles: true });
    await page.keyboard.press('Enter');
  }
  const completed = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
  assert.equal(completed.status, 'completed');
  await page.getByRole('button', { name: 'Следующий уровень' }).click();
  const next = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
  assert.equal(next.levelNumber, '2');
  await page.getByRole('button', { name: /Применить подсказку/ }).click();
  const hinted = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
  assert.equal(hinted.revealedCells.length, 1);
  assert.equal(BigInt(hinted.resources.hints), BigInt(next.resources.hints) - 1n);
  await page.locator('.wheel').focus();
  await page.locator('.wheel').dispatchEvent('keydown', { key: hinted.level.tiles[0].letter, bubbles: true });
  assert.equal(await page.locator('.wheel-letter[aria-pressed="true"]').count(), 1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.wheel-letter[aria-pressed="true"]').count(), 0);
  await page.locator('.wheel').dispatchEvent('keydown', { key: hinted.level.tiles[0].letter, bubbles: true });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await page.locator('.wheel-letter[aria-pressed="true"]').count(), 0);
  // Mouse drag through distinct tile indices submits one target word.
  const targetWord = hinted.level.words[0].text;
  const chosen = [];
  for (const letter of targetWord) chosen.push(hinted.level.tiles.find(tile => tile.letter === letter && !chosen.includes(tile.index)).index);
  const buttons = page.locator('.wheel-letter');
  await page.locator('.wheel').scrollIntoViewIfNeeded();
  const points = await buttons.evaluateAll(nodes => nodes.map(node => {
    const r = node.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }));
  await page.mouse.move(points[chosen[0]].x, points[chosen[0]].y);
  await page.mouse.down();
  for (const index of chosen.slice(1)) await page.mouse.move(points[index].x, points[index].y, { steps: 1 });
  await page.mouse.up();
  const dragged = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
  assert.equal(dragged.foundWords[targetWord], 'entered', 'Mouse drag did not submit target word');
  const wheel = page.locator('.wheel');
  await wheel.dispatchEvent('pointerdown', { pointerId: 77, pointerType: 'touch', clientX: points[0].x, clientY: points[0].y, bubbles: true });
  await wheel.dispatchEvent('pointercancel', { pointerId: 77, pointerType: 'touch', bubbles: true });
  assert.equal(await page.locator('.wheel-letter[aria-pressed="true"]').count(), 0);
  await page.context().setOffline(true);
  await page.getByRole('button', { name: /\+50 монет/ }).click();
  const offline = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
  assert.equal(BigInt(offline.resources.coins), BigInt(dragged.resources.coins) + 50n);
  // Reach generated levels in the already-loaded, offline page.
  for (let n = 0; n < 3; n++) {
    const active = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
    for (const word of active.level.words) {
      await page.locator('.wheel').focus();
      for (const letter of word.text) await page.locator('.wheel').dispatchEvent('keydown', { key: letter, bubbles: true });
      await page.keyboard.press('Enter');
    }
    await page.getByRole('button', { name: 'Следующий уровень' }).click();
  }
  const generated = findSave(await page.evaluate(() => Object.entries(localStorage)))?.state;
  assert.equal(generated.levelNumber, '5');
  assert.equal(generated.level.provenance.source, 'generated', 'Offline continuation must exercise generator, not only fallback');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Horizontal overflow at 360px');
  await page.setViewportSize({ width: 320, height: 740 });
  // ResizeObserver-driven wheel/grid geometry settles on the next frames.
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Horizontal overflow at 320px');
  assert.deepEqual(errors, [], 'Browser runtime errors');
  const injected = requests.filter(url => new URL(url).hostname === 'me.kis.v2.scr.kaspersky-labs.com');
  const appRequests = requests.filter(url => !injected.includes(url));
  assert(appRequests.every(url => new URL(url).origin === 'http://127.0.0.1:4173' || url.startsWith('data:')), `Unexplained external request: ${appRequests.join(', ')}`);
  if (injected.length) console.warn(`ENVIRONMENT WARNING: ${injected.length} Kaspersky-injected requests observed. Not a clean network audit; host protection was not modified.`);
  if (process.env.SCREENSHOT_PATH) await page.screenshot({ path: process.env.SCREENSHOT_PATH, fullPage: true });
  // Corrupt-save recovery and denied writes exercise actual browser startup paths.
  await page.context().setOffline(false);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('wg-corruption-injected')) return;
    sessionStorage.setItem('wg-corruption-injected', 'yes');
    for (const [key, raw] of Object.entries(localStorage)) {
      try { if (JSON.parse(raw)?.saveVersion === 1) localStorage.setItem(key, '{broken'); } catch { /* not a game save */ }
    }
  });
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(findSave(await page.evaluate(() => Object.entries(localStorage)))?.state.levelNumber, '1');
  assert((await page.locator('.notice').textContent()).includes('Сохранение не удалось прочитать'));
  await page.addInitScript(() => {
    Storage.prototype.setItem = function () { throw new DOMException('Simulated quota', 'QuotaExceededError'); };
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /\+50 монет/ }).click();
  assert((await page.locator('.notice').textContent()).includes('Не удалось сохранить прогресс'));
  assert.deepEqual(errors, [], 'Browser runtime errors after save recovery');
  assert(requests.every(url => new URL(url).origin === 'http://127.0.0.1:4173' || new URL(url).hostname === 'me.kis.v2.scr.kaspersky-labs.com' || url.startsWith('data:')), 'Unexpected request during recovery');
  console.log('PASS: narrow layout, independent resources, reload persistence, keyboard completion/advance, hint, mouse drag, offline grant, no unexplained app requests or runtime errors.');
  console.log(JSON.stringify({ appRequests, injectedRequestCount: injected.length, errors }, null, 2));
} finally {
  await browser.close();
}
