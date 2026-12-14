# Timing a launch

Use the same milestones every time, so that games and runs can be compared. All times are **Deck-clock** times
(`date +%T` on the Deck). Run one monitor at a time, and stop it when the run ends: a second one adds load to what you
are measuring.

## Before pressing Play

- **State:** `cold` (cache wiped), `prestaged` (queued N minutes before Play) or `warm`. Say if and when you wiped it.
- **Mode:** Gaming Mode or Desktop Mode.
- **Start-up profile:** yes, starter (built at queue time, never played) or none.
- **Cache size:** `du -sm` of the game's stream cache folder.
- **Network counter:** `cat /sys/class/net/wlan0/statistics/rx_bytes` (use your interface's name on a dock).
- The DeckStream revision, the Deck model (and any hardware change), and where the storage server is (LAN or remote).

## Milestones

| Milestone | Where it comes from |
| :--- | :--- |
| Play pressed | `play=` in `~/.local/share/deckstream/launches/<game>.*.txt`, or your own note |
| Fill start and end, GB and MB/s | `fill_start=` / `fill_end=` in the same file; `logs/stream_fill_<game>.log`. No fill runs on a cold game without a profile |
| Mount up | `mounted=` in the launch file; "Cloud stream mounted" in `logs/stream_<game>.log` |
| Game process started | `pgrep -af` for the game's executable (`launched=` is only when it was handed to Proton) |
| First frame on screen | your eyes, or a screenshot |
| Main menu | your eyes |
| In control (gameplay) | your eyes. This is the number that matters |

Log paths are under `~/.local/share/deckstream/`.

## After the run

- Bytes downloaded from Play to in control (the difference of the network counter), and after that if it kept reading.
- Cache size again.
- Anything odd: stutter, black screen, wrong language, controller trouble, fan or temperature, how the game ended.

Write down only what you saw. If you did not reach a milestone, or did not note its time, say so instead of estimating.

## Sharing it

Use the [device test report](community/DEVICE_TEST_REPORT.md). `scripts/deck_smoke.sh` collects the machine side of a
run over SSH; [A/B cold starts](AB_COLD_START.md) compares settings on one game. Neither can see a menu.
[LIMITS.md](LIMITS.md) says what a single run does and does not show.
