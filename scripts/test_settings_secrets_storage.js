#!/usr/bin/env node
// Settings save must keep the storage key and queue password in memory only:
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
  cfgSteamGridKey: '',
  cfgAppPin: '',
  cfgGeminiKey: '',
};
const fields = Object.fromEntries(Object.entries(fieldValues).map(([id, value]) => [id, { value }]));
const store = new Map([
  // Copies an older app version left behind in clear text; saving must remove them.
  ['storage_api_key', 'old-saved-storage-key'],
  ['deck_queue_secret', 'old-saved-queue-password'],
]);
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const state = { deviceId: 'deck-main', storageKey: '', queueSecret: '' };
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
});
vm.runInContext(html.slice(start, end), context);

context.saveSettings({ quiet: true });

// The values live in memory for this page session so the app can use them.
assert.equal(state.storageKey, 'unit-test-storage-key');
assert.equal(state.queueSecret, 'unit-test-queue-password');
// Neither credential is written to browser storage, and old saved copies are gone.
assert.equal(localStorage.getItem('storage_api_key'), null, 'storage key must not sit in localStorage');
assert.equal(localStorage.getItem('deck_queue_secret'), null, 'queue password must not sit in localStorage');
// Non-secret settings keep their existing saved behaviour.
assert.equal(localStorage.getItem('deck_device_id'), 'deck-unit-test');
assert.equal(localStorage.getItem('deck_notify_topic'), 'deckstream-0123456789abcdef');

console.log('Settings secrets storage tests passed');
