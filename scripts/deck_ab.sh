#!/usr/bin/env bash
# shellcheck disable=SC2012,SC2045  # slugs and launch files are [A-Za-z0-9._-] only, so ls output is safe here
# deck_ab.sh: compare cold starts of ONE streamed game on a Steam Deck (A = 4 chunk streams, B = 1, C = 1 + racing).
# Runs ON the Deck. From another computer, without copying it there first:
#   ab() { ssh deck@<deck-host> 'bash -s' -- "$@" < scripts/deck_ab.sh; }
# Full usage and limits: docs/AB_COLD_START.md
#
#   ab list                        streamed games on the Deck, with profile and cache state
#   ab prep SLUG A|B|C             make SLUG cold and set this run's flags
#   ab title SLUG                  press Enter the moment the title / main menu is on screen
#   ab report SLUG A|B|C [SECS]    numbers for the run; SECS = Play -> title by stopwatch if you did not use `title`
#   ab restore SLUG                put the game's own cache, profile, shaders, prefix, saves and stream.env back
#
# It MOVES, never deletes. It refuses while a game, mount, fill or unfinished session is around.
set -u

D="$HOME/.local/share/deckstream"
CONF="$HOME/.config/deckstream"
OUT="$D/ab-test"
ASIDE="$D/ab-aside"
MEDIA="${DECKSTREAM_MEDIA_ROOT:-/run/media}"
NET="${DECKSTREAM_AB_NET_DIR:-/sys/class/net}"
CMD="${1:-}"; SLUG="${2:-}"; RUN="${3:-}"; SECS="${4:-}"

die() { echo "[!] $*" >&2; exit 2; }
usage() {
    echo "usage: deck_ab.sh list | prep SLUG A|B|C | title SLUG | report SLUG A|B|C [SECS] | restore SLUG" >&2
    echo "       see docs/AB_COLD_START.md" >&2; exit 64
}

case "$CMD" in list|prep|title|report|restore) ;; *) usage ;; esac
case "$SLUG" in *[!A-Za-z0-9_-]*) die "SLUG may only contain letters, digits, _ and -" ;; esac
case "$RUN" in ''|A|B|C) ;; *) die "run must be A, B or C" ;; esac
case "$SECS" in *[!0-9]*) die "SECS must be whole seconds" ;; esac
need_slug() { [ -n "$SLUG" ] || usage; [ -f "$D/launchers/stream_$SLUG.sh" ] || die "$SLUG is not a streamed game on this Deck (no launchers/stream_$SLUG.sh). Run: ab list"; }
need_run() { [ -n "$RUN" ] || usage; }

mkdir -p "$OUT" "$ASIDE"
STATE="$OUT/$SLUG.state"
get() { [ -f "$STATE" ] && sed -n "s/^$1=//p" "$STATE" | tail -n 1; }
put() { printf '%s=%s\n' "$1" "$2" >> "$STATE"; }

rx_bytes() {    # every interface but lo, summed (Wi-Fi or a USB dock)
    local t=0 f n
    for f in "$NET"/*/statistics/rx_bytes; do
        [ -f "$f" ] || continue
        case "$f" in */lo/*) continue ;; esac
        n="$(cat "$f" 2>/dev/null)"; t=$(( t + ${n:-0} ))
    done
    echo "$t"
}

card_bases() {  # stream-runner.sh puts the cache on an ext4 card when there is one: <card>/.deckstream/stream-cache
    local c recorded
    recorded="$(cat "$CONF/stream_cache_base" 2>/dev/null)"
    for c in "$MEDIA"/*/.deckstream "$MEDIA"/*/*/.deckstream "${recorded%/stream-cache}"; do
        case "$c" in */.deckstream) [ -d "$c/stream-cache" ] && readlink -f "$c" ;; esac
    done | sort -u   # /run/media/X is often a symlink to /run/media/deck/X
}

# Every place that would make the next run warm. "KIND<TAB>PATH<TAB>ASIDE_ROOT" (aside root on the same disk as the path,
# so each move is a rename; never inside stream-cache, whose folders the daemon evicts).
items() {
    local c p cid
    for c in $(card_bases); do
        [ -e "$c/stream-cache/$SLUG" ] && printf 'cache\t%s\t%s\n' "$c/stream-cache/$SLUG" "$c/ab-aside"
    done
    [ -e "$D/stream/cache/$SLUG" ] && printf 'cache\t%s\t%s\n' "$D/stream/cache/$SLUG" "$ASIDE"
    for p in "$D/profiles/$SLUG".*; do [ -e "$p" ] && printf 'profile\t%s\t%s\n' "$p" "$ASIDE"; done
    [ -e "$D/shadercache/$SLUG" ] && printf 'shader\t%s\t%s\n' "$D/shadercache/$SLUG" "$ASIDE"
    [ -e "$D/stream/writes/$SLUG" ] && printf 'writes\t%s\t%s\n' "$D/stream/writes/$SLUG" "$ASIDE"
    [ -e "$D/stream/work/$SLUG" ] && printf 'work\t%s\t%s\n' "$D/stream/work/$SLUG" "$ASIDE"
    # saves.py keeps only a few registry and write-layer snapshots per game: keep test runs from pushing real ones out
    [ -e "$D/saves-backup/_extras/$SLUG" ] && printf 'savehistory\t%s\t%s\n' "$D/saves-backup/_extras/$SLUG" "$ASIDE"
    # an idle, charging Deck fills the whole game when this marker exists, which would warm the next run
    [ -e "$D/prestage/$SLUG.newgame.json" ] && printf 'fillmarker\t%s\t%s\n' "$D/prestage/$SLUG.newgame.json" "$ASIDE"
    # the exact prefix stream-runner.sh uses (a wildcard would also match a game whose slug starts with this one)
    cid="$(printf '%s' "$SLUG" | cksum | cut -d' ' -f1)"
    p="$HOME/.local/share/Steam/steamapps/compatdata/deckstream_${SLUG}_${cid}"
    [ -e "$p" ] && printf 'prefix\t%s\t%s\n' "$p" "$ASIDE"
}

move_aside() {  # move_aside BUCKET: every item into <aside root>/SLUG/BUCKET/KIND/, logged so restore can undo it
    local bucket="$1" kind src root dest n=0
    while IFS="$(printf '\t')" read -r kind src root; do
        [ -n "$src" ] || continue
        dest="$root/$SLUG/$bucket/$kind/$(basename "$src")"
        mkdir -p "$(dirname "$dest")" || die "cannot create $(dirname "$dest")"
        [ -e "$dest" ] && die "$dest already exists; not overwriting"
        # logged before the move: an interrupted prep can then still be undone
        printf '%s\t%s\t%s\n' "$bucket" "$src" "$dest" >> "$ASIDE/$SLUG.moves.tsv"
        mv "$src" "$dest" || die "move failed: $src"
        echo "    moved $kind -> $dest"; n=$((n + 1))
    done < <(items)
    [ "$n" = 0 ] && echo "    nothing to move (already cold)"
}

busy_check() {
    local rt="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}" f pid
    pgrep -f "rclone mount" >/dev/null 2>&1 && die "an rclone mount is running (a game is streaming). Quit it first."
    pgrep -f "stream-runner\.sh" >/dev/null 2>&1 && die "a streamed game is running. Quit it first."
    for f in "$rt"/deckstream_locks/runner_*.lock/pid; do
        pid="$(cat "$f" 2>/dev/null)"
        [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && die "a streamed game is running (launch lock $f). Quit it first."
    done
    ls "$D/sessions/"*.json >/dev/null 2>&1 && die "a session is still being finished by the daemon (profile/save backup). Wait a minute and retry."
    pgrep -f "startup_profile\.py (fill-cache|prefetch|synth-profile)" >/dev/null 2>&1 && die "a cache fill, prestage or warm-up is running. Wait for it and retry."
    for f in "$D/prestage/"*.pid; do
        pid="$(cat "$f" 2>/dev/null)"
        [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && die "a prestage is running ($f). Wait for it and retry."
    done
    [ -e "$D/prestage/$SLUG.pending.json" ] && die "a prestage is queued for $SLUG ($D/prestage). Let it finish, then retry."
    return 0
}

write_env() {   # stream.env = the user's own copy + this run's block (backup taken once, put back by `restore`)
    local streams="$1" hedge="$2" env="$CONF/stream.env"
    mkdir -p "$CONF"
    if [ ! -e "$env.ab_bak" ] && [ ! -e "$env.ab_none" ]; then
        if [ -f "$env" ]; then cp -p "$env" "$env.ab_bak" || die "cannot back up $env"; else : > "$env.ab_none"; fi
    fi
    { if [ -f "$env.ab_bak" ]; then cat "$env.ab_bak"; echo; fi
      echo "# >>> ab-test (deck_ab.sh run $RUN; undo with: deck_ab.sh restore $SLUG)"
      echo "DECKSTREAM_CHUNK_STREAMS=$streams"
      echo "DECKSTREAM_HEDGE=$hedge"
      echo "DECKSTREAM_DEMAND_LOG=1"
      echo "# <<< ab-test"; } > "$env.ab_tmp" && mv "$env.ab_tmp" "$env"
}

cmd_list() {
    local f s prof cache c last
    printf '%-44s %-8s %-8s %s\n' SLUG PROFILE CACHE LAST_PLAYED
    for f in "$D/launchers"/stream_*.sh; do
        [ -f "$f" ] || continue
        s="$(basename "$f" .sh)"; s="${s#stream_}"
        prof=no; [ -f "$D/profiles/$s.json" ] && prof=yes
        cache=0
        for c in "$D/stream/cache/$s" $(for b in $(card_bases); do echo "$b/stream-cache/$s"; done); do
            [ -d "$c" ] && cache="$(du -sh "$c" 2>/dev/null | cut -f1)"
        done
        last="$(ls -t "$D/launches/$s".[0-9]*.txt 2>/dev/null | head -n 1)"
        [ -n "$last" ] && last="$(sed -n 's/^play=//p' "$last" | tail -n 1)"
        if [ -n "$last" ]; then
            last="$(python3 -c 'import sys,time; print(time.strftime("%d %b %H:%M", time.localtime(int(sys.argv[1]))))' "$last")"
        else
            last=never
        fi
        printf '%-44s %-8s %-8s %s\n' "$s" "$prof" "$cache" "$last"
    done
    echo
    echo "Pick one you can sit through to its title screen at least twice. Free space:"
    { echo "$HOME"; card_bases; } | tr '\n' '\0' | xargs -0 df -h 2>/dev/null | sed 's/^/  /'
}

cmd_prep() {
    need_slug; need_run; busy_check
    local streams=1 hedge=0 bucket other
    case "$RUN" in A) streams=4 ;; C) hedge=1 ;; esac
    [ "$RUN" = C ] && [ ! -f "$CONF/hedge_proxy.py" ] && die "run C needs $CONF/hedge_proxy.py (part of the daemon install). Not there."
    for other in "$ASIDE"/*.orig.done "$ASIDE"/*.moves.tsv; do
        [ -e "$other" ] || continue
        other="$(basename "$other")"; other="${other%.orig.done}"; other="${other%.moves.tsv}"
        [ "$other" = "$SLUG" ] || die "$other is still set up for a test. First run: deck_ab.sh restore $other"
    done
    if [ -f "$ASIDE/$SLUG.orig.done" ]; then bucket="after-$(get run)-$(date +%H%M%S)"; else bucket=orig; fi
    echo "[*] Making $SLUG cold (bucket $bucket):"
    move_aside "$bucket"
    touch "$ASIDE/$SLUG.orig.done"
    write_env "$streams" "$hedge"
    put run "$RUN"; put prep_ts "$(date +%s)"; put rx0 "$(rx_bytes)"; put title ""
    echo "[ok] Run $RUN ready: $streams chunk stream(s), racing $( [ "$hedge" = 1 ] && echo ON || echo off ), demand log on."
    echo "     Now press Play for $SLUG on the Deck. Do not send the game from the phone again (that warms it)."
    echo "     Run 'title $SLUG' the moment the title/main menu shows, or use a stopwatch. Quit the game, then: report $SLUG $RUN"
}

cmd_title() {
    need_slug; put title "$(date +%s)"; echo "[ok] title screen marked at $(date +%H:%M:%S)"
}

cmd_report() {
    need_slug; need_run
    [ "$(get run)" = "$RUN" ] || die "the last prep for $SLUG was run '$(get run)', not $RUN"
    local prep_ts lf="" f p rx1 rx0 warmed=0 runner
    local hedge_json="$D/logs/hedge_$SLUG.json" results="$OUT/results.jsonl"
    prep_ts="$(get prep_ts)"; rx0="$(get rx0)"; rx1="$(rx_bytes)"
    for f in $(ls -t "$D/launches/$SLUG".[0-9]*.txt 2>/dev/null); do
        p="$(sed -n 's/^play=//p' "$f" | tail -n 1)"
        [ -n "$p" ] && [ "$p" -ge "${prep_ts:-0}" ] && { lf="$f"; break; }
    done
    [ -n "$lf" ] || die "no launch of $SLUG since prep. Did Play start it? (log: $D/logs/stream_$SLUG.log)"
    pgrep -f "rclone mount" >/dev/null 2>&1 && echo "[!] the game/mount is still running: network numbers are partial. Quit it and report again."
    # a prestage log written after prep means something filled the cache before this run
    [ -n "$(find "$D/logs/prestage_$SLUG.log" -newer "$ASIDE/$SLUG.orig.done" 2>/dev/null)" ] && warmed=1
    runner="$(cksum "$CONF/stream-runner.sh" 2>/dev/null | cut -d' ' -f1)"
    RUN="$RUN" SLUG="$SLUG" LF="$lf" RX0="$rx0" RX1="$rx1" TITLE="$(get title)" SECS="$SECS" WARMED="$warmed" RUNNER="$runner" \
    HEDGE_JSON="$hedge_json" OUTF="$results" python3 - <<'PY'
import json, os, time
e = os.environ
v = {}
with open(e["LF"], errors="replace") as fh:
    for line in fh:
        k, s, x = line.strip().partition("=")
        if s: v[k] = x
def n(k):
    return int(float(v[k])) if v.get(k, "").replace(".", "", 1).isdigit() else None
play = n("play")
title = int(e["TITLE"]) - play if e.get("TITLE") and play else (int(e["SECS"]) if e.get("SECS") else None)
dl = v.get("demand_log", "")
limited = reads = 0
if dl and os.path.isfile(dl):
    with open(dl, errors="replace") as fh:
        for line in fh:
            if "Too Many Requests" in line or " 429 " in line: limited += 1
            if "): _readAt: size=" in line: reads += 1
hedge = None
if e["RUN"] == "C":
    if "hedge_failed" in v: hedge = "failed to start"
    elif os.path.isfile(e["HEDGE_JSON"]):
        try:
            with open(e["HEDGE_JSON"]) as fh: hedge = json.load(fh)
        except ValueError: hedge = "unreadable"
# cold = nothing filled the cache first, and (run C) racing really ran
cold = e["WARMED"] != "1" and "fill_start" not in v
r = {"time": time.strftime("%Y-%m-%d %H:%M"), "slug": e["SLUG"], "run": e["RUN"],
     "runner_cksum": e.get("RUNNER") or None, "streams": 4 if e["RUN"] == "A" else 1, "racing": e["RUN"] == "C",
     "cold": cold, "play_to_exe_s": (n("launched") - play) if n("launched") and play else None,
     "play_to_title_s": title, "net_gb_since_prep": round((int(e["RX1"]) - int(e["RX0"] or 0)) / 1e9, 2),
     "cache_mb_last": n("cache_mb_last"), "exit_reason": v.get("exit_reason"), "http_429": limited,
     "game_reads_logged": reads, "launch_file": e["LF"], "demand_log": dl, "hedge": hedge}
with open(e["OUTF"], "a") as fh: fh.write(json.dumps(r) + "\n")
print(json.dumps(r, indent=1))
rows = {}
with open(e["OUTF"]) as fh:
    for line in fh:
        try: x = json.loads(line)
        except ValueError: continue
        if x.get("slug") == e["SLUG"]: rows[x["run"]] = x
def cmp(a, b):
    ra, rb = rows[a], rows[b]
    if not (ra.get("cold") and rb.get("cold")) or (b == "C" and rb.get("hedge") == "failed to start"):
        return print(f"{a} vs {b}: not comparable (a run was warmed before Play, or racing did not start). Repeat it.")
    if ra.get("runner_cksum") != rb.get("runner_cksum"):
        return print(f"{a} vs {b}: not comparable (the stream runner changed between the runs). Repeat both.")
    ta, tb = ra.get("play_to_title_s"), rb.get("play_to_title_s")
    if not ta or not tb: return print(f"{a} vs {b}: need Play -> title for both")
    pct = round(100 * (ta - tb) / ta)
    print(f"{a} {ta} s vs {b} {tb} s to title: {b} is {abs(pct)}% {'faster' if pct > 0 else 'slower'}; "
          f"net {ra['net_gb_since_prep']} vs {rb['net_gb_since_prep']} GB")
    print("  -> difference of 15% or more: " + ("YES" if abs(pct) >= 15 else "NO (treat as the same)") + " (one run each)")
if "A" in rows and "B" in rows: cmp("A", "B")
if "B" in rows and "C" in rows: cmp("B", "C")
PY
    echo "[*] Raw logs stay on the Deck: $lf and its demand log. Results: $OUT/results.jsonl"
}

cmd_restore() {
    need_slug
    [ -f "$ASIDE/$SLUG.orig.done" ] || [ -f "$ASIDE/$SLUG.moves.tsv" ] || die "nothing to restore: $SLUG has no prep in progress"
    busy_check
    local env="$CONF/stream.env" b src dest kept=0
    # only after a complete prep is what sits in place now test state; after an interrupted one it may be the game's own
    if [ -f "$ASIDE/$SLUG.orig.done" ]; then
        echo "[*] Moving the test run's state aside:"
        move_aside "after-$(get run)-final-$(date +%H%M%S)"
        # from here on, running restore again must only put originals back, never move them aside
        rm -f "$ASIDE/$SLUG.orig.done"
    fi
    if [ -f "$ASIDE/$SLUG.moves.tsv" ]; then
        echo "[*] Putting $SLUG's own state back:"
        while IFS="$(printf '\t')" read -r b src dest; do
            [ "$b" = orig ] && [ -e "$dest" ] || continue
            if [ -e "$src" ]; then echo "    [!] $src exists, left $dest where it is"; kept=1; continue; fi
            if mkdir -p "$(dirname "$src")" && mv "$dest" "$src"; then echo "    back: $src"; else kept=1; fi
        done < "$ASIDE/$SLUG.moves.tsv"
    fi
    if [ "$kept" = 1 ]; then die "not everything went back (see above). Nothing was deleted; sort those out and run restore again."; fi
    [ -f "$ASIDE/$SLUG.moves.tsv" ] && mv "$ASIDE/$SLUG.moves.tsv" "$ASIDE/$SLUG.moves.$(date +%s).done.tsv"
    if [ -f "$env.ab_bak" ]; then mv "$env.ab_bak" "$env"; echo "[ok] stream.env restored"
    elif [ -f "$env.ab_none" ]; then rm -f "$env" "$env.ab_none"; echo "[ok] stream.env removed (there was none before)"; fi
    echo "[*] Test leftovers (delete them yourself when you no longer need them):"
    for b in "$ASIDE/$SLUG" $(for c in $(card_bases); do echo "$c/ab-aside/$SLUG"; done); do
        [ -d "$b" ] && echo "    $(du -sh "$b" 2>/dev/null | cut -f1)  $b"
    done
    echo "    results kept in $OUT/results.jsonl"
}

case "$CMD" in
    list) cmd_list ;;
    prep) cmd_prep ;;
    title) cmd_title ;;
    report) cmd_report ;;
    restore) cmd_restore ;;
esac
