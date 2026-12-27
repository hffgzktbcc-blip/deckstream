// Run the actual companion handlers in a Node VM with offline DOM/fetch stubs.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
function source(name) {
  const match = html.match(new RegExp('    (?:async )?function ' + name + '\\([^\\n]*\\) \\{[\\s\\S]*?\\n    \\}'));
  assert.ok(match, 'Missing ' + name);
  return match[0];
}
const elements = Object.fromEntries([
  'launchTimesModal', 'launchHistoryList', 'launchStatAvgTime', 'launchStatCount',
  'libraryListEmpty', 'libraryListContainer', 'libCountBadge', 'libSummary',
  'libSearchInput', 'filterSummaryBar', 'filter-all', 'filter-cached', 'filter-downloading',
].map(id => [id, { style: {}, classList: { add() {} }, innerHTML: '', textContent: '', value: '' }]));
const state = {deviceId: 'deck-main', storageKey: 'mock-key', libraryItems: [], libraryFilter: 'all', gamesOnlyFilter: false};
const page = vm.createContext({
  document: {getElementById: id => elements[id]}, state,
  renderStreamableShelf() {}, syncLibraryControls() {}, librarySummaryText: () => '',
  isItemCached: t => t.cached, isGameItem: t => t.game !== false,
  libraryViewMode: 'covers', libraryGroupsHtml: list => list.map(t => t.name).join(', '),
  libraryCoverHtml() {}, timeAgo: () => 'today', displayGameName: s => s, exitLine: () => '',
});
for (const name of ['escapeHtml', 'openLaunchTimesModal', 'loadLibrary', 'filterLibrary', 'setLibraryFilter', 'renderLibrary']) {
  vm.runInContext(source(name), page);
}
async function launch(response, pattern, {empty = false} = {}) {
  page.fetch = async () => {
    if (response instanceof Error) throw response;
    return response;
  };
  elements.launchStatAvgTime.textContent = 'stale average';
  elements.launchStatCount.textContent = 'stale count';
  await page.openLaunchTimesModal();
  assert.match(elements.launchHistoryList.innerHTML, pattern);
  if (!empty) {
    assert.doesNotMatch(elements.launchHistoryList.innerHTML, /No launches measured yet/);
    assert.equal(elements.launchStatCount.textContent, '–');
  }
  assert.equal(elements.launchStatAvgTime.textContent, '–');
}

test('launch history distinguishes errors from empty history', async () => {
  await launch(Response.json({error: 'Unauthorized'}, {status: 401}), /queue password is missing or wrong.*Settings/i);
  await launch(Response.json({error: '<unavailable>'}, {status: 503}), /&lt;unavailable&gt;/);
  await launch(new Response('unavailable', {status: 503}), /HTTP 503/);
  await launch(new Error('offline'), /Couldn't load launch times: offline/);
  await launch(Response.json({launches: []}), /No launches measured yet/, {empty: true});
  assert.equal(elements.launchStatCount.textContent, 0);
  page.fetch = async () => Response.json({launches: [{slug: 'test-game', fill_seconds: 20, play_to_launch_seconds: 5}]});
  await page.openLaunchTimesModal();
  assert.equal(elements.launchStatCount.textContent, 1);
  assert.equal(elements.launchStatAvgTime.textContent, '0m 25s');
  assert.match(elements.launchHistoryList.innerHTML, /test-game/);

});

test('library distinguishes filters from an empty or disconnected library', async () => {
  state.libraryItems = [{name: 'Test game', cached: true}];
  elements.libSearchInput.value = '<no-match>';
  page.filterLibrary();
  assert.match(elements.libraryListEmpty.textContent, /No games match.*search/i);
  assert.doesNotMatch(elements.libraryListEmpty.textContent, /library is empty/);
  elements.libSearchInput.value = '';
  page.setLibraryFilter('downloading');
  assert.match(elements.libraryListEmpty.textContent, /No games are still caching/i);
  page.setLibraryFilter('all');
  assert.equal(elements.libraryListEmpty.style.display, 'none');
  assert.match(elements.libraryListContainer.innerHTML, /Test game/);
  state.libraryItems = [{name: 'Pending', cached: false}];
  page.setLibraryFilter('cached');
  assert.match(elements.libraryListEmpty.textContent, /No games are ready/i);
  state.libraryItems = [];
  page.filterLibrary();
  assert.match(elements.libraryListEmpty.textContent, /Your remote storage library is empty/);
  state.libraryItems = [{name: 'Video', game: false}];
  state.gamesOnlyFilter = true;
  page.setLibraryFilter('all');
  assert.match(elements.libraryListEmpty.textContent, /games-only filter/i);
  state.storageKey = '';
  state.libraryItems = [];
  await page.loadLibrary();
  page.filterLibrary();
  assert.match(elements.libraryListEmpty.innerHTML, /Add your Remote Storage API key/);
});
