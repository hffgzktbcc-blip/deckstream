# Design: stay signed in on the phone

Date: 29 December 2026. Status: approved by the owner on 29 December 2026.

## Why

The phone app keeps keys and the queue password in memory only. Every time it is reopened it shows
"0 of 3 done" and an empty library until they are typed again. It should open ready to use, without
putting a key where page scripts can read it.

## Goals

- Enter the queue password and keys once; reopening the app shows the library.
- No key or password in `localStorage`, `sessionStorage`, IndexedDB or a URL.
- A **Sign out** button.

## Not goals

- Accounts, several users, or a server-side database of sessions.
- Changing how the Deck signs in. The daemon keeps sending the `x-deckstream-secret` header.
- Locking the app. The app passcode still only hides the screen.
- Visual redesign.

## Approaches considered

1. **Sealed cookie (chosen).** The site encrypts the keys into an `HttpOnly` cookie. Scripts cannot
   read it, and the site stores nothing. It is the most work.
2. **Storage key in Vercel, password manager for the queue password.** Small, but still a sign-in on
   every visit.
3. **Save keys in browser storage.** Smallest, but any script on the page could read them.

## Design

**Signing in.** Saving Settings with the queue password sends it, with any keys typed, to a new route,
`api/session.js`. If the password is right, the site sets one cookie:

- `__Host-deckstream`, with `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, lasting 30 days.
- Contents: the storage, SteamGridDB and Gemini keys and an expiry time, encrypted with AES-256-GCM
  under a key derived from `DECKSTREAM_SECRET` (scrypt). The queue password itself is not stored.

The same route answers "am I signed in, and which keys do you hold?" (yes or no for each, never the
value), and clears the cookie on sign out.

**Using it.** The routes that accept the queue password header also accept a valid cookie. Routes that
need a storage, SteamGridDB or Gemini key take the one the request sends, else the one in the cookie,
else (SteamGridDB and Gemini) the one set in Vercel.

**Cross-site requests.** `SameSite=Strict`, and a request signed in by cookie that changes anything
must also come from the site's own address. Other sites listed in `ALLOWED_ORIGINS` keep using the
header.

**What you see.** Settings shows "Signed in on this phone" and **Sign out**. The key and password boxes
are empty, marked "saved"; typing in one replaces that value. The setup checklist counts saved values
as done. When the cookie has expired or the password changed, the app asks for it again.

## Limits

- Anyone holding your unlocked phone is signed in until you sign out or 30 days pass.
- Signing out clears this phone only. To cut off a lost phone, change `DECKSTREAM_SECRET` in Vercel,
  redeploy, and update the Deck. That signs out every phone.
- Whoever has the Vercel environment settings can decrypt a cookie they have obtained.

## Docs and tests

README (setup and security), `docs/LIMITS.md` if it mentions sign-in, and the `Unreleased` changelog.
Tests: the cookie's flags; a tampered, expired or old-password cookie is refused; cross-site requests
are refused; keys never appear in browser storage; the app opens signed in after a reload; sign out.

## Left to the builder

The cookie's byte layout, function names, and the exact wording on screen.
