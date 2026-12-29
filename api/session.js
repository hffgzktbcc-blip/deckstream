// Sign in (POST), ask what is saved (GET) and sign out (DELETE). Values of saved keys are never sent back.
const { applyCors, requireSecret } = require('./_lib');
const { MAX_AGE, seal, read, cookie, sameOrigin } = require('./_session');

const KEYS = ['storageKey', 'steamGridKey', 'geminiKey'];
const summary = (d) => ({ signedIn: !!d, storage: !!d?.storageKey, art: !!d?.steamGridKey, ai: !!d?.geminiKey });

module.exports = async (req, res) => {
  if (applyCors(req, res, 'GET, POST, DELETE, OPTIONS')) return;
  res.setHeader('cache-control', 'no-store');

  if (req.method === 'GET') return res.status(200).json(summary(read(req)));

  if (req.method === 'DELETE') {
    if (!sameOrigin(req)) return res.status(403).json({ error: 'Sign out from the app itself' });
    res.setHeader('set-cookie', cookie('', 0));
    return res.status(200).json(summary(null));
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const withPassword = !!req.headers['x-deckstream-secret'];
  if (!requireSecret(req, res)) return;

  const old = req.session || {};
  // Typing the password starts a fresh 30 days; changing a key while signed in does not extend them.
  const data = { exp: !withPassword && old.exp ? old.exp : Date.now() + MAX_AGE * 1000 };
  for (const name of KEYS) {
    const value = (req.body || {})[name] ?? '';
    if (typeof value !== 'string' || value.length > 512) return res.status(400).json({ error: `${name} is not a valid key` });
    const kept = value.trim() || old[name];
    if (kept) data[name] = kept;
  }
  res.setHeader('set-cookie', cookie(seal(data), Math.round((data.exp - Date.now()) / 1000)));
  return res.status(200).json(summary(data));
};
