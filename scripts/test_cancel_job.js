// Run the companion's actual cancel handler with a local queue stub.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const handler = html.match(/    async function cancelJob\(jobId\) \{[\s\S]*?\n    \}/);
assert.ok(handler, 'Could not find cancelJob in index.html');

async function check(response, expected, polls) {
  const messages = [];
  const requests = [];
  let refreshes = 0;
  const page = vm.createContext({
    state: { deviceId: 'deck-main' },
    queueHeaders: () => ({ 'Content-Type': 'application/json' }),
    fetch: async (url, options) => {
      requests.push([url, options.method, JSON.parse(options.body)]);
      if (response instanceof Error) throw response;
      return response;
    },
    showToast: message => messages.push(message),
    pollDeckStatus: async () => { refreshes++; }
  });
  vm.runInContext(handler[0], page);
  await page.cancelJob('job-123');
  assert.deepEqual(requests, [
    ['/api/queue?device=deck-main', 'POST', { action: 'cancel', jobId: 'job-123' }]
  ]);
  assert.deepEqual(messages, [expected]);
  assert.equal(refreshes, polls);
}

(async () => {
  await check(Response.json({ error: 'Unauthorized' }, { status: 401 }),
    'Cannot cancel. The queue password is missing or wrong. Check Settings.', 0);
  await check(Response.json({ error: 'Queue offline', message: 'Job cancelled' }, { status: 503 }),
    'Cannot cancel. Queue offline', 0);
  await check(new Response('Unavailable', { status: 503 }), 'Cannot cancel. Server error (HTTP 503).', 0);
  await check(new Error('offline'), 'Failed to cancel job', 0);
  await check(Response.json({ success: true }), 'Job cancelled', 1);
  await check(Response.json({ message: 'Removed from queue' }), 'Removed from queue', 1);
  console.log('Cancel job tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
