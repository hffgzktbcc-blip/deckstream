# Changelog

Notable changes to DeckStream.

## Unreleased

- The phone app stays signed in for 30 days: enter the queue password and keys once, and reopening the app shows your library. Keys are held in an encrypted `HttpOnly` cookie, not in browser storage, and Settings has a **Sign out** button.

- The phone app no longer saves SteamGridDB or Gemini keys in browser storage, and removes copies saved before. Set `STEAMGRIDDB_API_KEY` or `GEMINI_API_KEY` in Vercel to avoid retyping them.

- The phone app can clear recent searches on this browser and bring back the Try suggestions.

- Use `doctor.py --help` to list options without running checks. Unknown options now show usage and exit with code 2.

- The reference storage server no longer exits on a malformed `/files/` URL or a failed file read (#74).

- The reference storage server no longer exits on an unparsable request target or when an empty file is downloaded (#333).

### Added
- `scripts/deck_ab.sh`, to compare cold starts of one game with different settings ([docs/AB_COLD_START.md](docs/AB_COLD_START.md)), and a launch-timing method ([docs/TIMING_A_LAUNCH.md](docs/TIMING_A_LAUNCH.md)). Ported from the predecessor runtime; the script is tested against a fake Deck home only, not on a Deck.

### Security
- The storage key and queue password are no longer saved in browser storage in clear text. The app keeps them only in memory for the current page session (enter them again after reopening the app) and removes clear-text copies saved by older versions on load and on save.

### Fixed
- The SteamGridDB artwork relay rejects dot segments, encoded separators and malformed percent encoding. The companion app preserves literal percent signs in game titles (#75).
- The ProtonDB relay rejects malformed Steam app IDs and repeated title parameters with a clear input error (#72).
- Deck status updates ignore malformed game rows instead of losing the entire heartbeat (#73).
- The launch-times popup reports request errors instead of empty history, and library search and filters distinguish no matches from a truly empty library without hiding loading errors or the Try again button (#137, #134).
- The phone app now explains why a cancellation was refused instead of saying the job was cancelled (#136).
- A missing or invalid `poll_interval_sec` now logs a warning and the daemon keeps polling with a 10-second base interval (#142).
- Malformed Ludusavi API results no longer crash save backup or restore preview; unreadable entries are skipped (#143).

## 1.1.0

### Added
- Homebrew `.nro`/`.NRO` dispatch in `daemon/game-launcher.sh` before Proton/umu checks (external `ounce-runtime run "$EXE" --present=gpu` by default, or `ounce-hb run --json "$EXE"` when `DECKSTREAM_NRO_RUNNER=hb`, with per-game `--sdmc` mapping), `ounce-hb doctor --json` probing in `daemon/doctor.py`, `ounce.run.v1` (`stop_kind`, `exit_code`, fault details) surfacing in `daemon/launch_report.py`, and stub-binary tests (`scripts/test_nro_launch.py`).
- Clean-Linux launch rig (`scripts/test_launch_rig.sh`, run in CI, scenarios `basic`, `conditions`, `gfx` and `proton`): the real runner and launcher end to end against a local WebDAV server, FUSE mount and probe exes built from this repo's source, under Wine and Xvfb, with an emulated SD card, slow link, controller entry a Direct3D 11 read-back, and a real GE-Proton10-34 run with DXVK on software Vulkan. `scripts/rig_real_game.sh` runs the same path for a game you own on your own machine and writes a report.
- `decky-zip` workflow: rebuilds and pushes `decky/DeckStream.zip` on Dependabot PRs that touch `decky/`, so those bumps no longer fail CI on a stale zip (#56).
- Project foundations: vision, limits, roadmap and milestones (`docs/`), agent working rules (`AGENTS.md`, `CLAUDE.md`,
  `GEMINI.md`, Copilot instructions) with a git-based handoff tool (`scripts/handoff.sh`), code of conduct, CODEOWNERS,
  issue forms, Dependabot and a first-PR welcome.
- CodeQL scanning, a fuller `SECURITY.md`, line coverage reporting in CI (`scripts/coverage.sh`), push notification
  tests (`scripts/test_push.js`), a version check (`scripts/check_version.py`) and a release workflow that builds the
  Decky zip and daemon bundle with checksums as a draft release (`docs/RELEASING.md`).

### Fixed
- A dangling `.exe` symlink in a game folder no longer aborts executable discovery; the link is skipped and valid candidates are still ranked (#305).
- Settings Copy command displays the installation command when clipboard access fails or is unavailable (#135).
- Main search now shows accessible, plain-language failure messages and a Retry button (#131).
- Malformed numeric HTML entities in Steam text no longer make a storefront shelf or game page fail (#111).
- `scripts/build_decky.sh` stamps files with `touch -t`, so the Decky zip can be rebuilt on macOS as well as Linux
  (#55, #57; patch first posted by @awais-ur-rehman, PR by @bfs2021).
- The Decky zip's `package.json` declares `repository`, so DeckyHub can match an installed copy to this repo and
  offer updates for it (#70).

### Security
- Push subscriptions must use an https endpoint on a public address; the server refuses to store or send to
  localhost, cloud metadata or home-network hosts.

## 1.0.0
First release; predates the own-storage changes. See the [release page](https://github.com/hffgzktbcc-blip/deckstream/releases/tag/v1.0.0).
