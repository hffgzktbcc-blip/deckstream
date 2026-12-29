#!/usr/bin/env node
// Staying signed in: an encrypted HttpOnly cookie holds the keys, and the API accepts it in place of the password.
const assert = require('node:assert/strict');

process.env.DECKSTREAM_SECRET = 'test-secret';
process.env.STORAGE_API_URL = 'http://storage.test/v1/api';
delete process.env.STEAMGRIDDB_API_KEY;
delete process.env.GEMINI_API_KEY;

const session = require('../api/session');
const handlers = Object.fromEntries(['storage', 'search', 'plan', 'steamgrid', 'queue'].map((n) => [n, require(`../api/${n}`)]));
const ai = require('../api/_ai');

async function call(handler, { method = 'GET', query = {}, headers = {}, body } = {}) {
  const out = { code: 200, headers: {}, body: undefined };
  const res = {
    setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; },
    getHeader: (k) => out.headers[k.toLowerCase()],
    status: (c) => { out.code = c; return res; },
    json: (d) => { out.body = d; return res; },
    send: (d) => { out.body = d; return res; },
    end: () => res,
  };
  await handler({ method, query, headers: { host: 'deck.test', ...headers }, body }, res);
  return out;
}

const password = { 'x-deckstream-secret': 'test-secret' };
const origin = { origin: 'https://deck.test' };
const keys = { storageKey: 'storage-key-123', steamGridKey: 'art-key-123', geminiKey: 'x'.repeat(16) };
const cookieOf = (r) => String(r.headers['set-cookie']).split(';')[0];

(async () => {
  // Signing in needs the password.
  let r = await call(session, { method: 'POST', body: keys, headers: origin });
  assert.equal(r.code, 401);
  assert.equal(r.headers['set-cookie'], undefined);

  r = await call(session, { method: 'POST', body: keys, headers: { ...password, ...origin } });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { signedIn: true, storage: true, art: true, ai: true });
  const set = r.headers['set-cookie'];
  assert.match(set, /^__Host-deckstream=[A-Za-z0-9_.-]+; /);
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=2592000']) assert.ok(set.includes(flag), flag);
  assert.doesNotMatch(set, /storage-key|art-key|xxxx|test-secret/);
  const cookie = cookieOf(r);

  // Who am I: yes or no for each key, never the value.
  r = await call(session, { headers: { cookie } });
  assert.deepEqual(r.body, { signedIn: true, storage: true, art: true, ai: true });
  assert.equal(r.headers['cache-control'], 'no-store');
  for (const bad of [undefined, 'junk', '__Host-deckstream=', '__Host-deckstream=a.b.c', `${cookie}x`, `other=1; ${cookie.slice(0, -4)}AAAA`]) {
    r = await call(session, { headers: { cookie: bad } });
    assert.deepEqual(r.body, { signedIn: false, storage: false, art: false, ai: false }, String(bad));
  }

  // Near misses at the password are refused.
  for (const guess of ['test-secre', 'test-secrett', 'test-secret\0', 'x'.repeat(5000)]) {
    r = await call(session, { method: 'POST', body: keys, headers: { 'x-deckstream-secret': guess, ...origin } });
    assert.equal(r.code, 401);
  }

  // The cookie stands in for the password, and its keys for the key headers.
  const seen = [];
  global.fetch = async (url, options = {}) => {
    seen.push({ url: String(url), auth: options.headers?.authorization });
    if (String(url).includes('generativelanguage')) {
      return Response.json({ candidates: [{ content: { parts: [{ text: 'hello' }] } }] });
    }
    return Response.json({ success: true, data: [] });
  };
  const signed = { cookie: `theme=dark; ${cookie}` };
  r = await call(handlers.storage, { query: { p: 'games/mylist' }, headers: signed });
  assert.equal(r.code, 200);
  assert.equal(seen.at(-1).auth, 'Bearer storage-key-123');
  await call(handlers.storage, { query: { p: 'games/mylist' }, headers: { ...signed, authorization: 'Bearer typed-key' } });
  assert.equal(seen.at(-1).auth, 'Bearer typed-key', 'a key sent by the app wins');
  await call(handlers.steamgrid, { query: { p: 'search/autocomplete/x' }, headers: signed });
  assert.equal(seen.at(-1).auth, 'Bearer art-key-123');
  seen.length = 0;
  await call(handlers.search, { query: { q: 'tiny' }, headers: signed });
  assert.ok(seen.some((s) => s.auth === 'Bearer storage-key-123'), 'search reads the library');
  r = await call(handlers.plan, { query: { game_id: '1' }, headers: signed });
  assert.notEqual(r.code, 400, 'plan has storage credentials');
  r = await call(ai, { method: 'POST', body: { message: 'hi' }, headers: { ...signed, ...origin } });
  assert.equal(r.body.source, 'gemini');
  assert.match(seen.at(-1).url, /key=x{16}/);

  // A wrong password is refused even with a good cookie.
  r = await call(handlers.storage, { query: { p: 'games/mylist' }, headers: { ...signed, 'x-deckstream-secret': 'wrong' } });
  assert.equal(r.code, 401);

  // Another site cannot use the cookie to change anything.
  for (const o of [{}, { origin: 'https://evil.test' }, { origin: 'null' }]) {
    r = await call(handlers.queue, { method: 'POST', query: { device: 'd' }, body: { action: 'cancel' }, headers: { ...signed, ...o } });
    assert.equal(r.code, 403, JSON.stringify(o));
    r = await call(session, { method: 'DELETE', headers: { ...signed, ...o } });
    assert.equal(r.code, 403, JSON.stringify(o));
  }

  // Changing one key keeps the others and does not extend the 30 days.
  const realNow = Date.now;
  Date.now = () => realNow() + 24 * 3600 * 1000;
  r = await call(session, { method: 'POST', body: { storageKey: 'new-storage-key' }, headers: { ...signed, ...origin } });
  assert.equal(r.code, 200);
  assert.match(r.headers['set-cookie'], /Max-Age=2505600;/);
  const updated = { cookie: cookieOf(r) };
  await call(handlers.storage, { query: { p: 'games/mylist' }, headers: updated });
  assert.equal(seen.at(-1).auth, 'Bearer new-storage-key');
  await call(handlers.steamgrid, { query: { p: 'search/autocomplete/x' }, headers: updated });
  assert.equal(seen.at(-1).auth, 'Bearer art-key-123');
  Date.now = realNow;

  // Over-long and non-text keys are refused.
  for (const storageKey of ['k'.repeat(513), { a: 1 }]) {
    r = await call(session, { method: 'POST', body: { storageKey }, headers: { ...password, ...origin } });
    assert.equal(r.code, 400);
  }

  // Expired, or the password changed: signed out.
  Date.now = () => realNow() + 31 * 24 * 3600 * 1000;
  r = await call(session, { headers: { cookie } });
  assert.equal(r.body.signedIn, false);
  Date.now = realNow;
  process.env.DECKSTREAM_SECRET = 'changed';
  r = await call(handlers.storage, { query: { p: 'games/mylist' }, headers: { cookie } });
  assert.equal(r.code, 401);
  process.env.DECKSTREAM_SECRET = 'test-secret';

  // Sign out clears the cookie.
  r = await call(session, { method: 'DELETE', headers: { ...signed, ...origin } });
  assert.match(r.headers['set-cookie'], /^__Host-deckstream=; .*Max-Age=0/);
  console.log('Session tests passed');
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
