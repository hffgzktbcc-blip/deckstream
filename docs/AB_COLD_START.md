# A/B cold starts

`scripts/deck_ab.sh` starts one streamed game cold several times with different settings, so the starts can be compared.
It is ported from the predecessor runtime and **has been tested only against a fake Deck home, not on a Steam Deck**.

| Run | Sets | Meaning |
| :--- | :--- | :--- |
| A | `DECKSTREAM_CHUNK_STREAMS=4` | 4 chunk streams per file |
| B | `DECKSTREAM_CHUNK_STREAMS=1` | 1 stream, today's default |
| C | B plus `DECKSTREAM_HEDGE=1` | 1 stream with racing (the hedge proxy, not yet measured on a Deck) |

All three turn on `DECKSTREAM_DEMAND_LOG=1`. The stream count only applies if the Deck's rclone supports
`--vfs-read-chunk-streams`.

## Use

On the computer you SSH from, inside this repository (nothing is copied to the Deck first):

```bash
ab() { ssh deck@YOUR-DECK 'bash -s' -- "$@" < scripts/deck_ab.sh; }
ab list                 # streamed games with profile and cache state
ab prep SLUG A          # make the game cold, set run A
                        # press Play on the Deck
ab title SLUG           # the moment the title or main menu shows (or give seconds to report)
                        # quit the game, wait a minute
ab report SLUG A
ab prep SLUG B          # then Play, title, quit, report B; same again for C if you want it
ab restore SLUG         # the game's own state back; always do this
```

`report` prints Play-to-process and Play-to-title seconds, bytes received since `prep` (all traffic on the Deck, so
keep it otherwise idle), and `http_429` and read counts from the demand log. Results are appended to
`~/.local/share/deckstream/ab-test/results.jsonl`.

## What "cold" covers, and what it keeps

`prep` **moves** the game's stream cache, start-up profile, shader cache, Proton prefix, write layer (saves), save
snapshots and overnight-fill marker into `ab-aside` folders. It deletes nothing. `restore` moves the originals back and
prints where the test leftovers are. Only one game can be set up at a time. It refuses while a game, mount, fill or
unfinished session is around.

## Limits

- The game starts with **no saves** during the test. Cloud saves from Steam or a launcher are outside this script.
- DeckStream's save backup still runs after test runs. Its Ludusavi history keeps a limited number of full backups per
  game, so several runs that write saves can push older ones out. Copy `~/.local/share/deckstream/saves-backup` first if
  you care about that history.
- Do not send the game from the phone between `prep` and Play: that can fetch a saved profile and prefill the cache. A
  run marked `"cold": false` is not compared.
- Steam's own shader pre-cache, the storage server's caches and your network's changes are not controlled.
- One run per setting cannot separate small differences from noise. Treat a result as a lead, repeat it, and record
  the conditions as in [Timing a launch](TIMING_A_LAUNCH.md). See [LIMITS.md](LIMITS.md).
