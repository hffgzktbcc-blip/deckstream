# Stay signed in: implementation plan

**Goal:** the phone app opens ready to use, with keys held in an encrypted cookie that scripts cannot read.

**Architecture:** `api/_session.js` seals and reads the cookie; `api/session.js` signs in, reports and signs out;
`requireSecret` accepts the cookie and sets `req.session`. The app asks `/api/session` what is saved.

**Spec:** `docs/superpowers/specs/2026-12-29-stay-signed-in-design.md`

## Constraints

- Cookie `__Host-deckstream`; `HttpOnly; Secure; SameSite=Strict; Path=/`; 30 days, never extended.
- AES-256-GCM, key derived from `DECKSTREAM_SECRET` with scrypt. The queue password is not stored.
- A header that is sent must be right: a wrong password is refused even with a valid cookie.
- A cookie-signed request other than GET/HEAD must have an `Origin` matching `Host`.
- The Deck daemon is unchanged.

## Review focus

- A broken or foreign `Cookie` header is treated as signed out, not an error.
- An over-long key is refused, so the cookie is never silently dropped by the browser.
- An empty Settings box keeps the saved value.
- The app works when `/api/session` cannot be reached.
- A changed password sends the app back to "add your password".

## Tasks

- [x] 1. Server: `scripts/test_session.js` (red), then `api/_session.js` with `seal(keys, exp)`, `read(req)`,
      `cookie(value, maxAge)`, `sameOrigin(req)`; `api/session.js` (GET, POST, DELETE); `requireSecret`.
- [x] 2. Routes use `req.session` keys: storage, plan, search, queue (storage); steamgrid (art); ai, storefront (ai).
- [x] 3. App: `scripts/test_stay_signed_in.js`, a real browser over a server that injects no credentials (red),
      then `state.session`, `queueAuth()`, `storageReady()`, sign in on save, Sign out.
- [x] 4. README, changelog, run the whole suite, push.
