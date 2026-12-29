#!/usr/bin/env node
// Settings save must keep keys and the queue password in memory only:
// they are real credentials, so saveSettings must never write them to browser
// storage (localStorage) in clear text, and must remove any copy an older
// version of the app saved there. Non-secret settings still persist.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
const start = html.indexOf('function saveSettings(opts = {})');
const end = html.indexOf('async function testSteamGridConnection()', start);
assert.ok(start >= 0 && end > start, 'saveSettings slice found in index.html');

const fieldValues = {
  cfgDeviceId: 'deck-unit-test',
  cfgStorageKey: 'unit-test-storage-key',
  cfgNotifyTopic: 'deckstream-0123456789abcdef',
  cfgQueueSecret: 'unit-test-queue-password',
  cfgSteamGridKey: 'unit-test-art-key',
  cfgAppPin: '',
  cfgGeminiKey: 'unit-test-ai-key',
};
const fields = Object.fromEntries(Object.entries(fieldValues).map(([id, value]) => [id, { value }]));
const store = new Map([
  // Copies an older app version left behind in clear text; saving must remove them.
  ['storage_api_key', 'old-saved-storage-key'],
  ['deck_queue_secret', 'old-saved-queue-password'],
  ['steamgriddb_key', 'old-saved-art-key'],
  ['deck_gemini_key', 'old-saved-ai-key'],
]);
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const state = { deviceId: 'deck-main', storageKey: '', queueSecret: '', saved: {} };
const calls = [];
const context = vm.createContext({
  document: { getElementById: (id) => fields[id] || { value: '' } },
  localStorage,
  state,
  crypto: { getRandomValues: (arr) => arr.fill(7) },
  initSettings: () => calls.push('initSettings'),
  updateSetupBanner: () => calls.push('updateSetupBanner'),
  showToast: () => calls.push('showToast'),
  loadLibrary: () => calls.push('loadLibrary'),
  pollDeckStatus: () => calls.push('pollDeckStatus'),
  loadSteamTopSellers: () => calls.push('loadSteamTopSellers'),
  showSaved: () => calls.push('showSaved'),
  signIn: () => calls.push('signIn'),
  hasStorage: () => !!state.storageKey,
});
vm.runInContext(html.slice(start, end), context);

// Opening the app removes old clear-text copies too, without waiting for a save.
const loadStart = html.indexOf('    const state = {');
const loadEnd = html.indexOf('// Attach the queue password', loadStart);
assert.ok(loadStart >= 0 && loadEnd > loadStart, 'state slice found in index.html');
const oldCopies = new Map(store);
const loaded = vm.createContext({
  location: { hostname: 'deck.example' },
  localStorage: { getItem: (k) => oldCopies.get(k) ?? null, removeItem: (k) => oldCopies.delete(k) },
});
vm.runInContext(html.slice(loadStart, loadEnd) + '\n;globalThis.loaded = state;', loaded);
for (const k of ['storage_api_key', 'deck_queue_secret', 'steamgriddb_key', 'deck_gemini_key']) {
  assert.equal(oldCopies.has(k), false, `${k} must be removed on load`);
}
assert.equal(loaded.loaded.steamGridKey, '');
assert.equal(loaded.loaded.geminiKey, '');

context.saveSettings({ quiet: true });

// The values live in memory for this page session so the app can use them.
assert.equal(state.storageKey, 'unit-test-storage-key');
assert.equal(state.queueSecret, 'unit-test-queue-password');
// Neither credential is written to browser storage, and old saved copies are gone.
assert.equal(localStorage.getItem('storage_api_key'), null, 'storage key must not sit in localStorage');
assert.equal(localStorage.getItem('deck_queue_secret'), null, 'queue password must not sit in localStorage');
assert.equal(state.steamGridKey, 'unit-test-art-key');
assert.equal(state.geminiKey, 'unit-test-ai-key');
assert.equal(localStorage.getItem('steamgriddb_key'), null, 'SteamGridDB key must not sit in localStorage');
assert.equal(localStorage.getItem('deck_gemini_key'), null, 'Gemini key must not sit in localStorage');
// A key in a web address ends up in server logs: send it as a header.
assert.doesNotMatch(html, /api\/steamgrid[^`']*[?&]key=/);
// Non-secret settings keep their existing saved behaviour.
assert.equal(localStorage.getItem('deck_device_id'), 'deck-unit-test');
assert.equal(localStorage.getItem('deck_notify_topic'), 'deckstream-0123456789abcdef');

console.log('Settings secrets storage tests passed');
