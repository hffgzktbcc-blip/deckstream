<p align="center">
  <img src="docs/readme/hero.svg" alt="DeckStream: your own PC game library, playable on a Steam Deck. Pick a game on your phone or web app; the Deck streams it on demand." width="100%">
</p>

<p align="center">
  <a href="https://github.com/hffgzktbcc-blip/deckstream/actions/workflows/tests.yml"><img alt="tests" src="https://github.com/hffgzktbcc-blip/deckstream/actions/workflows/tests.yml/badge.svg"></a>
  <img alt="Steam Deck" src="https://img.shields.io/badge/Steam%20Deck-SteamOS%203.5+-5ab0ff?labelColor=1c2027">
  <img alt="Storage" src="https://img.shields.io/badge/Storage-WebDAV-3fd6a4?labelColor=1c2027">
  <img alt="License" src="https://img.shields.io/badge/License-MIT-blue?labelColor=1c2027">
  <a href="https://github.com/hffgzktbcc-blip/deckstream/releases"><img alt="downloads" src="https://img.shields.io/github/downloads/hffgzktbcc-blip/deckstream/total"></a>
</p>

**DeckStream aims to let Steam Deck owners launch PC games they already own from their NAS or WebDAV storage without copying the whole game first.** The local launch path has automated checks, but a clean independent Steam Deck launch still needs to be reported.

**[Try one small test this week—Steam Deck optional →](docs/community/TRY_THIS_WEEK.md)**

**Looking for the first independent tester?** [Join the Steam Deck + NAS/WebDAV test call (#9)](https://github.com/hffgzktbcc-blip/deckstream/issues/9) — clean-device successes *and failures* welcome.

**New here?** [Project homepage](https://hffgzktbcc-blip.github.io/deckstream/) · [Latest published release](https://github.com/hffgzktbcc-blip/deckstream/releases/latest) · [Try the companion locally](#development) · [Self-hosting setup](#setup) · [Report a real Steam Deck test](https://github.com/hffgzktbcc-blip/deckstream/issues/new?template=launch-report.yml) · [Beginner-friendly issues](https://github.com/hffgzktbcc-blip/deckstream/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22)

> **Current status (November 2026):** The own-storage app and launch path are implemented and have automated checks with mock storage. A clean Steam Deck launch of this revision, LAN NAS performance and an independent reproduction are **not yet established**. [v1.0.0](https://github.com/hffgzktbcc-blip/deckstream/releases/tag/v1.0.0) predates the own-storage changes; it is not a verified release of the current flow. See [evidence and limits](docs/LIMITS.md).

[Wiki](https://github.com/hffgzktbcc-blip/deckstream/wiki) · [Delivery plan](PLAN.md) · [Vision](docs/VISION.md) · [Roadmap](docs/ROADMAP.md) · [Start here](docs/community/START_HERE.md) · [Contributing](CONTRIBUTING.md) · [Device test report](docs/community/DEVICE_TEST_REPORT.md)

You pick a game on your phone. The Deck mounts the game folder over WebDAV, fetches the parts the game reads at
start-up, starts it through **Proton**, and reads the rest while you play.

<p align="center">
  <img src="docs/readme/screens.png" alt="The companion app: Home, the library from your storage server, Search, and the Deck's queue" width="100%">
</p>

---

## The Growing Family

<p align="center">
  <img src="docs/assets/family-banner.jpg" alt="The Ounce Project Family: Ounce-Core, Ounce-HB, Ounce-Runtime, and DeckStream" width="100%">
</p>

> *Built by curiosity. Tested by evidence. Powered by community.*

DeckStream is one of four independent, open-source projects sharing an evidence-first philosophy and a community:

**Four independent projects. Choose the job you need done:**

- **[Ounce-Core](https://github.com/hffgzktbcc-blip/ounce-core)** checks supported ARM64 programs against recorded hardware references.
- **[Ounce-HB](https://github.com/hffgzktbcc-blip/ounce-hb)** runs your own open-source homebrew through an engine and explains why it stopped.
- **[Ounce-Runtime](https://github.com/hffgzktbcc-blip/ounce-runtime)** experiments with faster ARM64 execution, graphics and controller input.
- **[DeckStream](https://github.com/hffgzktbcc-blip/deckstream)** aims to launch PC games from your NAS/WebDAV storage on Steam Deck; an independent device run is still outstanding.

**[Choose the right Ounce project in one minute](https://github.com/hffgzktbcc-blip/ounce-core/blob/main/docs/FAMILY.md)** for the first task, limitations, licences and current-release links. These projects have separate evidence and release decisions. DeckStream is not an ARM64 engine, and GPL code is not copied into MIT siblings.

---

## How it works

<p align="center">
  <img src="docs/readme/how-it-works.svg" alt="Storage, Queue, Deck, Fill, Play" width="100%">
</p>

| Part | What it is |
| :--- | :--- |
| **Storage server** | Yours. Serves the library over a small HTTP API ([docs/STORAGE_API.md](docs/STORAGE_API.md)) and the files over WebDAV. `scripts/storage_server.js` is a reference server for a folder of games. |
| **Site** | `index.html` (the phone app) and `api/*.js` on Vercel: library, search (your library plus Steam store titles), launch planner, and the Deck's job queue behind your password. |
| **Deck daemon** | `daemon/`: a user systemd service that polls the queue, mounts games with **rclone**, adds a Steam shortcut, launches with **umu-launcher** + Proton, and backs up saves with **Ludusavi**. |
| **Decky plugin** | `decky/`: the phone's status, queue, library and search in Gaming Mode's quick-access menu. |

In the phone app, open **Search** and choose **Clear** at the end of the **Recent** row to
remove recent searches from this browser. The **Try** suggestions return immediately.

On the Deck:
1. **rclone mount** of the game folder, read-only, with a local VFS cache.
2. **fuse-overlayfs** write layer when it is installed, so game writes land on local storage and the server copy stays untouched. Without it the game runs from the read-only mount.
3. **Start-up profile** (`startup_profile.py`): the first launch records the byte ranges the game reads; later cold launches fetch those ranges first, in parallel, before the game starts.
4. **After sleep**, the daemon runs `suspend-resume-hook.sh`: it waits for the network, probes the rclone mounts and lazily unmounts a hung one so it can be remounted.

Not on by default:
- **Hedge proxy** (`hedge_proxy.py`, `DECKSTREAM_HEDGE=1`): sends each range request twice and uses the first answer. It helped in a replay rig; it has **not been measured on a Deck**.
- **Self-update**: off until you set up a signing key (see `scripts/make_manifest.py`). Without it, re-run the install command to update.

## Measured

On one Steam Deck over home Wi-Fi (about 23 MB/s) from a cloud WebDAV store, October 2026, with the code this
project grew out of:

| Game | Start | Result |
| :--- | :--- | :--- |
| Cyberpunk 2077 | cold, empty cache | 12.88 GB fetched in 9 min 31 s; title menu at 17 min 42 s |
| Cyberpunk 2077 | warm | 9 s from Play until Proton starts |
| Sifu | cold, profiled | 5.35 GB in about 4 min; in control at about 7 min |
| Baldur's Gate 3 | first launch, no profile | about 25 min: 76,000 small reads, limited by server latency, not bandwidth |

The first launch of a game with no profile is slow when the server is far away. A NAS on your own network has far lower
latency; that setup has not been benchmarked yet.

### Predecessor numbers

The table above and the two runs below come from the **predecessor runtime** (the code this project grew out of), on a
cloud WebDAV store, on one upgraded Steam Deck, in October 2026. They are **not evidence for DeckStream's current
build**: they do not count for [#9](https://github.com/hffgzktbcc-blip/deckstream/issues/9), for step 1 of
[PLAN.md](PLAN.md) or for the 1.1.0 release gate. They are kept here as a reference point for the next measurements.

| Date (2026) | Run | What was recorded |
| :--- | :--- | :--- |
| 13 Oct | Baldur's Gate 3, warm, started over SSH by the predecessor's `deck_smoke.sh` | fill 1 s, mounted at 11 s, launched at 13 s; loading screen at 95% at about 90 s; 2.6 MB/s network, average iowait 6%; clean stop |
| 18 Oct | Cyberpunk 2077, Gaming Mode, started by the predecessor's `deck_smoke.sh` | Play 12:56:26; 12.88 GB fill 12:56:35–13:06:20 (9 min 45 s, 0 failed); launched 13:06:26; intro movie on screen 13:10; title screen 13:12 |

The 18 October run fetched 12.88 GB although an earlier warm-up had already put 8.57 GB into the same cache. The
predecessor's notes left that open.

To record a run on the current build, follow [Timing a launch](docs/TIMING_A_LAUNCH.md).

---

## Setup

### 1. Storage server

```bash
STORAGE_KEY=change-me node scripts/storage_server.js --dir /srv/games --port 8780
rclone serve webdav /srv/games --addr :8781 --user deckstream --pass change-me
```

One folder per game inside `/srv/games`. Details and the API for your own server: [docs/STORAGE_API.md](docs/STORAGE_API.md).

### 2. Site (Vercel)

Import this repo into Vercel (no build step) and set:

| Variable | |
| :--- | :--- |
| `DECKSTREAM_SECRET` | the queue password the phone and the Deck use |
| `STORAGE_API_URL` | your storage server's API, e.g. `https://games.example.com/v1/api` (must be reachable from Vercel) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | the queue's storage. Required on Vercel: without it each function instance has its own memory and jobs get lost |
| `ALLOWED_DOWNLOAD_HOSTS` | optional extra https hosts for file links |
| `STEAMGRIDDB_API_KEY`, `GEMINI_API_KEY` | optional: cover art, and Gemini answers in Deck AI. Set here, the phone needs neither key |
| `VAPID_*` | optional: push notifications |

Open the site on your phone, and in **Settings** enter the storage key and the queue password. Once the password is
accepted, the site keeps you signed in on that phone for 30 days: your keys go into an encrypted cookie that the page's
scripts cannot read, and the queue password itself is not saved. Neither is written to browser storage.

Anyone who can open that phone's browser can use the app until you tap **Sign out**. Signing out clears only the phone
you are holding. To cut off a lost phone, change `DECKSTREAM_SECRET`, redeploy, and re-run the Deck installer with the
new password; that signs out every phone.
A SteamGridDB or Gemini key typed in **Settings** is kept the same way. To avoid retyping those two, set them in Vercel.
If **Cancel** reports a missing or incorrect queue password, re-enter it in **Settings** and try again.
The job may still be running.

### 3. Steam Deck

In Desktop Mode, open Konsole and paste the command from the app's Settings tab:

```bash
curl -sSL https://YOUR-SITE/daemon/install.sh | bash -s -- https://YOUR-SITE deck-main
```

It asks for the WebDAV address and the storage key, and installs the `deckstream` user service.

For the Gaming Mode panel, install [Decky Loader](https://decky.xyz), then in its settings use **Install plugin from URL**
with `https://YOUR-SITE/decky/DeckStream.zip`.

| Action | Command |
| :--- | :--- |
| Status | `systemctl --user status deckstream` |
| Logs | `journalctl --user -u deckstream -f` |
| Check the setup | `python3 ~/.config/deckstream/doctor.py` (`--help` lists options without running checks, `--bundle` writes a report with keys redacted). What each result means: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) |

---

## Development

```bash
npm start                    # the app + real api/*.js + a mock storage library, at http://127.0.0.1:8765
npm test                     # the whole suite (Python, API, Decky panel, browser smoke test)
bash scripts/build_decky.sh  # rebuild decky/DeckStream.zip after changing decky/
python3 scripts/make_manifest.py   # after changing a shipped daemon file
```

The browser test needs Playwright (`npm i --no-save playwright && npx playwright install chromium`); it is skipped
without it, except in CI.

With rclone on `PATH`, the suite also runs real localhost WebDAV → shaped proxy → rclone HTTP VFS
replays and a storage-server integration check (library discovery, signed ranges, VFS reads, and cache prefill).
CI installs rclone; these integration checks print a skip reason when it is missing locally.

```bash
python3 scripts/replay_rig.py --synthetic scattered --reads 20 --file-mb 64 --compare default streams4 small
python3 scripts/early_launch_calc.py --profile PROFILE.json --rclone-log WARM.log --line-mbps 20
DECK_HOST=deck@YOUR-DECK DECK_KEY=~/.ssh/YOUR-KEY bash scripts/deck_smoke.sh --slug example_game --appid auto --exe Game.exe --dry-run
```

Record warm read logs with `DECKSTREAM_DEMAND_LOG=1`. The early-launch calculator models required head start;
it does not enable early launch. Replay timings describe this machine and the supplied workload/network settings,
not Steam Deck launch times. The headless smoke harness is tested with mock SSH, including missing telemetry,
missing processes, and cleanup; a real run requires your explicit host/key and an idle Deck.
To compare cold starts of one game on the Deck (4 chunk streams, 1, or 1 with racing), see
[A/B cold starts](docs/AB_COLD_START.md); its script has only been tested against a fake Deck home.
Set `DECKSTREAM_SMOKE_STORAGE` to the Deck's storage path to check its free space (default `/home/deck`).
It cannot validate menus, controller input, or playability. Clean-device verification remains in #9/#39;
see [the evidence limits](docs/LIMITS.md).

## Security

- The Deck side runs as the normal `deck` user. No root.
- The Deck keeps its keys in `~/.config/deckstream/` (mode 600). The phone app does not save keys or the queue password in browser storage; signing in keeps the keys in an encrypted `HttpOnly` cookie, which whoever controls `DECKSTREAM_SECRET` can decrypt.
- The site relays only the four storage endpoints, behind the queue password; file links are only fetched from your storage host.
- The installer checks every file against `daemon/manifest.json` (SHA-256).

## Legal

DeckStream manages games you own on storage you control.

- **No content**: it does not provide, host, index, search for or distribute games or other copyrighted material.
- **No circumvention**: it contains nothing that circumvents DRM or other technical protection measures.
- **Your responsibility**: you must have the right to the files on your storage server.

## License

[MIT](LICENSE).
