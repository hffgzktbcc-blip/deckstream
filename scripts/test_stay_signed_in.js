#!/usr/bin/env node
// Browser test: enter the password and storage key once, reopen the app, and the library is there.
const assert = require('assert');
const { start } = require('./dev_server');

let chromium;
try { ({ chromium } = require('playwright')); } catch (_) {
  if (process.env.CI) throw new Error('playwright is required in CI');
  console.log('[skip] playwright not installed');
  process.exit(0);
}

(async () => {
  process.env.DECKSTREAM_SECRET = 'test-secret-123';
  const srv = await start({ port: 0, signIn: false });
  // Not "localhost": there the app fills in test passwords by itself. *.localhost still counts as secure for cookies.
  const base = `http://deck.localhost:${srv.port}`;
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route('**/*', (route) => (new URL(route.request().url()).hostname === 'deck.localhost' ? route.continue() : route.abort()));
    await ctx.addInitScript(() => {
      localStorage.setItem('deck_welcome', 'off');
      localStorage.setItem('deck_intro', 'off');
    });
    const errors = [];
    let page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const open = async () => {
      await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
    };
    const look = () => page.evaluate(() => ({
      games: (state.libraryItems || []).length,
      badge: document.body.innerText.includes('Add queue password'),
      typed: state.queueSecret + state.storageKey,
      stored: JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }),
      cookieSeenByScripts: document.cookie,
      signedInRow: getComputedStyle(document.getElementById('signedInRow') || document.body).display !== 'none' && !!document.getElementById('signedInRow'),
    }));

    await open();
    await page.evaluate(() => switchTab('settings'));
    assert.strictEqual((await look()).signedInRow, false, 'not signed in yet');
    await page.fill('#cfgStorageKey', 'mock-storage-key');
    await page.locator('#cfgStorageKey').blur();
    await page.fill('#cfgQueueSecret', 'test-secret-123');
    await page.locator('#cfgQueueSecret').blur();
    await page.waitForFunction(() => state.saved && state.saved.signedIn && state.saved.storage, null, { timeout: 8000 });

    // Reopen.
    await page.close();
    page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await open();
    let now = await look();
    assert.strictEqual(now.typed, '', 'nothing typed this time');
    assert.ok(now.games >= 5, 'library loads after reopening, got ' + now.games);
    assert.strictEqual(now.badge, false, 'not asking for the password');
    assert.doesNotMatch(now.stored, /mock-storage-key|test-secret-123/);
    assert.strictEqual(now.cookieSeenByScripts, '');
    await page.evaluate(() => switchTab('settings'));
    assert.strictEqual((await look()).signedInRow, true);
    assert.match(await page.getAttribute('#cfgStorageKey', 'placeholder'), /Saved/);
    assert.match(await page.getAttribute('#cfgQueueSecret', 'placeholder'), /Saved/);

    // Changing an unrelated setting with empty boxes keeps the saved key.
    await page.fill('#cfgDeviceId', 'deck-two');
    await page.locator('#cfgDeviceId').blur();
    await page.waitForTimeout(800);
    await open();
    assert.ok((await look()).games >= 5, 'saved key survives a save with empty boxes');

    // A changed password sends the app back to asking.
    process.env.DECKSTREAM_SECRET = 'rotated';
    await open();
    now = await look();
    assert.strictEqual(now.badge, true, 'asks for the password again');
    assert.strictEqual(now.games, 0);
    process.env.DECKSTREAM_SECRET = 'test-secret-123';

    // Sign out.
    await open();
    await page.evaluate(() => switchTab('settings'));
    await Promise.all([page.waitForNavigation(), page.click('#signOutBtn')]);
    await page.waitForTimeout(1500);
    now = await look();
    assert.strictEqual(now.games, 0, 'signed out');
    assert.strictEqual(now.badge, true);

    // The app still works when the session check cannot be reached.
    await page.route('**/api/session', (route) => route.abort());
    await open();
    await page.evaluate(() => switchTab('settings'));
    await page.fill('#cfgQueueSecret', 'test-secret-123');
    await page.locator('#cfgQueueSecret').blur();
    await page.fill('#cfgStorageKey', 'mock-storage-key');
    await page.locator('#cfgStorageKey').blur();
    await page.waitForFunction(() => (state.libraryItems || []).length >= 5, null, { timeout: 8000 });

    assert.deepStrictEqual(errors, []);
    console.log('Stay-signed-in browser test passed');
  } finally {
    if (browser) await browser.close();
    srv.close();
  }
  process.exit(0);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
