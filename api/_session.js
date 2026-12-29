// Staying signed in: the phone's keys live in an encrypted, HttpOnly cookie that page scripts cannot read.
// The site stores nothing. Changing DECKSTREAM_SECRET makes every cookie unreadable.
const crypto = require('crypto');

const COOKIE = '__Host-deckstream';
const MAX_AGE = 30 * 24 * 3600; // seconds

// scrypt makes each guess at the password costly for anyone holding a cookie. Derived once per instance.
let derived = {};
function keyFor(secret) {
  if (derived.secret !== secret) derived = { secret, key: crypto.scryptSync(secret, 'deckstream-session-v1', 32) };
  return derived.key;
}

// { storageKey, steamGridKey, geminiKey, exp } -> "iv.tag.data"
function seal(data) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(process.env.DECKSTREAM_SECRET), iv);
  const body = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
}

// The signed-in data, or null for no cookie, a damaged or foreign one, an expired one, or an old password.
function read(req) {
  const secret = process.env.DECKSTREAM_SECRET;
  const found = String(req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(COOKIE + '='));
  if (!secret || !found) return null;
  try {
    const [iv, tag, body] = found.slice(COOKIE.length + 1).split('.').map((part) => {
      const bytes = Buffer.from(part, 'base64url');
      if (bytes.toString('base64url') !== part) throw new Error('not base64url');
      return bytes;
    });
    const d = crypto.createDecipheriv('aes-256-gcm', keyFor(secret), iv, { authTagLength: 16 });
    d.setAuthTag(tag);
    const data = JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8'));
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

const cookie = (value, maxAge) => `${COOKIE}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Strict`;

// A browser names the page's own site in Origin on anything but GET and HEAD.
function sameOrigin(req) {
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

module.exports = { MAX_AGE, seal, read, cookie, sameOrigin };
