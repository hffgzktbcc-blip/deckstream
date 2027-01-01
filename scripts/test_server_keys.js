#!/usr/bin/env node
// Optional API keys can live in the site's environment (Vercel), so the phone does not have to hold them.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.DECKSTREAM_SECRET = 'test-secret';
process.env.GEMINI_API_KEY = 'server-gemini-key-000';

const res = () => {
  const out = { code: 200, body: undefined };
  out.setHeader = () => {};
  out.getHeader = () => undefined;
  out.status = (c) => { out.code = c; return out; };
  out.json = (d) => { out.body = d; return out; };
  out.end = () => out;
  return out;
};

(async () => {
  // Deck AI uses the server's Gemini key when the phone sends none.
  const used = [];
  global.fetch = async (url) => {
    used.push(new URL(url).searchParams.get('key'));
    return Response.json({ candidates: [{ content: { parts: [{ text: 'hello' }] } }] });
  };
  const ai = require('../api/_ai');
  const ask = async (body) => {
    const r = res();
    await ai({ method: 'POST', query: {}, headers: { 'x-deckstream-secret': 'test-secret' }, body }, r);
    return r.body;
  };
  assert.equal((await ask({ message: 'hi' })).source, 'gemini');
  assert.equal((await ask({ message: 'hi', apiKey: 'phone-gemini-key-000' })).source, 'gemini');
  assert.deepEqual(used, ['server-gemini-key-000', 'phone-gemini-key-000']);

  // The app asks for cover art without a key of its own, so the server's key can answer.
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const source = html.match(/    async function fetchArtworkForModal\([^\n]*\) \{[\s\S]*?\n    \}/)[0];
  const grid = { innerHTML: '' };
  const calls = [];
  let status = 200;
  const page = vm.createContext({
    state: { steamGridKey: '' },
    document: { getElementById: () => grid },
    escapeHtml: (s) => s,
    jsArg: (s) => s,
    fetch: async (url, options = {}) => {
      calls.push([url, options.headers || {}]);
      if (status === 401) return Response.json({ error: 'SteamGridDB API key required.' }, { status });
      return Response.json({ success: true, data: [] });
    },
  });
  vm.runInContext(source, page);
  await page.fetchArtworkForModal('Tiny Game');
  assert.equal(calls.length, 1);
  assert.deepEqual({ ...calls[0][1] }, {});
  assert.match(grid.innerHTML, /No artwork found/);

  // A key typed on the phone goes in a header, not in the address.
  page.state.steamGridKey = 'phone-art-key';
  await page.fetchArtworkForModal('Tiny Game');
  assert.doesNotMatch(calls[1][0], /phone-art-key/);
  assert.equal(calls[1][1].authorization, 'phone-art-key');

  // The query parser and the artwork service each decode once.
  await page.fetchArtworkForModal('100% Fun');
  const artPath = new URL(calls.at(-1)[0], 'https://deck.test').searchParams.get('p');
  assert.equal(decodeURIComponent(artPath), 'search/autocomplete/100% Fun');

  // No key anywhere: keep the hint.
  status = 401;
  page.state.steamGridKey = '';
  await page.fetchArtworkForModal('Tiny Game');
  assert.match(grid.innerHTML, /Add a free SteamGridDB API key/);
  console.log('Server key tests passed');
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
