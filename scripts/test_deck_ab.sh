#!/usr/bin/env bash
# Tests scripts/deck_ab.sh against a FAKE Deck home (temporary HOME, SD card and runtime folders, fake pgrep). Nothing
# outside the temporary folder is read or moved, and no Deck is involved. File contents are placeholders, not results.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
S="$ROOT/scripts/deck_ab.sh"
T="$(mktemp -d)"
T="$(cd "$T" && pwd -P)"
trap 'rm -rf "$T"' EXIT
fail=0
ok()  { echo "[ok] $1"; }
bad() { echo "[x] $1"; fail=1; }

export HOME="$T/home" XDG_RUNTIME_DIR="$T/run" DECKSTREAM_MEDIA_ROOT="$T/media" DECKSTREAM_AB_NET_DIR="$T/net"
mkdir -p "$T/bin"
# fake pgrep: "finds" a process only when the pattern it is asked for matches $FAKE_PROC
cat > "$T/bin/pgrep" <<'EOF'
#!/usr/bin/env bash
[ -n "${FAKE_PROC:-}" ] && printf '%s\n' "$FAKE_PROC" | grep -qE -- "${!#}"
EOF
chmod +x "$T/bin/pgrep"
export PATH="$T/bin:$PATH" FAKE_PROC=""

D="$HOME/.local/share/deckstream"
CONF="$HOME/.config/deckstream"
CARD="$T/media/deck/card/.deckstream"
SLUG=game_x
CID="$(printf '%s' "$SLUG" | cksum | cut -d' ' -f1)"
COMPAT="$HOME/.local/share/Steam/steamapps/compatdata"
PREFIX="$COMPAT/deckstream_${SLUG}_${CID}"
OTHER="$COMPAT/deckstream_${SLUG}_two_123"     # another game whose slug starts with this one

# what a played game leaves behind: "path" pairs, each holding the word "own"
OWN_FILES="$CARD/stream-cache/$SLUG/blob
$D/stream/cache/$SLUG/blob
$D/profiles/$SLUG.json
$D/profiles/$SLUG.log
$D/shadercache/$SLUG/blob
$D/stream/writes/$SLUG/save.dat
$D/stream/work/$SLUG/blob
$PREFIX/user.reg
$D/saves-backup/_extras/$SLUG/writes.old
$D/prestage/$SLUG.newgame.json"

fresh() {
    rm -rf "${T:?}/home" "${T:?}/run" "${T:?}/media" "${T:?}/net"
    mkdir -p "$D/launchers" "$D/launches" "$CONF" "$T/run" "$T/net/wlan0/statistics" "$OTHER"
    echo 1000000000 > "$T/net/wlan0/statistics/rx_bytes"
    : > "$D/launchers/stream_$SLUG.sh"
    : > "$D/launchers/stream_game_y.sh"
    : > "$CONF/hedge_proxy.py"
    echo other > "$OTHER/user.reg"
    printf 'DECKSTREAM_FPS_CAP=40\n' > "$CONF/stream.env"
    while read -r f; do mkdir -p "$(dirname "$f")"; echo own > "$f"; done <<< "$OWN_FILES"
}
all_own() {   # every original file is in place with its original content
    local f
    while read -r f; do [ "$(cat "$f" 2>/dev/null)" = own ] || { echo "missing: $f"; return 1; }; done <<< "$OWN_FILES"
}
none_left() { local f; while read -r f; do [ -e "$f" ] && return 1; done <<< "$OWN_FILES"; return 0; }
ab() { bash "$S" "$@" 2>&1; }

bash -n "$S" && ok "deck_ab.sh parses" || bad "syntax error"

# 1) arguments
fresh
ab >/dev/null; [ $? -eq 64 ] && ok "no command exits 64" || bad "no-command exit code"
out="$(ab prep '../x' A)"; [ $? -eq 2 ] && ok "a slug with path characters is rejected" || bad "slug check: $out"
out="$(ab prep $SLUG D)"; [ $? -eq 2 ] && ok "an unknown run letter is rejected" || bad "run check: $out"
out="$(ab prep nope A)"; [ $? -eq 2 ] && echo "$out" | grep -q "not a streamed game" && ok "an unknown game is rejected" || bad "unknown slug: $out"

# 2) restore without a prep must not move the game's own state anywhere
out="$(ab restore $SLUG)"; rc=$?
[ $rc -eq 2 ] && all_own && ok "restore without a prep is refused and touches nothing" || bad "restore without prep (rc=$rc): $out"

# 3) refusals while something is running: nothing may move
refuses() {   # refuses "label" "expected phrase"
    local out rc
    out="$(ab prep $SLUG B)"; rc=$?
    if [ $rc -eq 2 ] && echo "$out" | grep -q "$2" && all_own; then ok "refuses: $1"; else bad "$1 (rc=$rc): $out"; fi
}
fresh; FAKE_PROC="rclone mount tbstream: /x"; refuses "an rclone mount" "rclone mount"
fresh; FAKE_PROC="bash /h/.config/deckstream/stream-runner.sh other Game"; refuses "a stream runner" "game is running"
fresh; FAKE_PROC="python3 startup_profile.py fill-cache --cache-dir /x"; refuses "a cache fill" "fill"
FAKE_PROC=""
fresh; mkdir -p "$T/run/deckstream_locks/runner_other.lock"; echo $$ > "$T/run/deckstream_locks/runner_other.lock/pid"; refuses "a live launch lock" "game is running"
fresh; mkdir -p "$D/sessions"; : > "$D/sessions/other.1.2.json"; refuses "an unfinished session" "session"
fresh; mkdir -p "$D/prestage"; echo $$ > "$D/prestage/other.pid"; refuses "a running prestage pid" "prestage"
fresh; : > "$D/prestage/$SLUG.pending.json"; refuses "a queued prestage" "prestage"

# 4) prep makes the game cold without deleting anything
fresh
out="$(ab prep $SLUG A)"; rc=$?
[ $rc -eq 0 ] && none_left && ok "prep moves cache, profile, shaders, prefix, saves and fill marker aside" || bad "prep (rc=$rc): $out"
[ "$(cat "$OTHER/user.reg" 2>/dev/null)" = other ] && ok "a game with a longer, similar slug keeps its prefix" || bad "prefix of another game moved"
n="$(cat "$D/ab-aside/$SLUG/orig"/*/* "$D/ab-aside/$SLUG/orig"/*/*/* "$CARD/ab-aside/$SLUG/orig"/*/*/* 2>/dev/null | grep -c own)"
[ "$n" = 10 ] && ok "all 10 files still exist in the aside folders" || bad "aside holds $n of 10"
grep -q '^DECKSTREAM_FPS_CAP=40$' "$CONF/stream.env" && grep -q '^DECKSTREAM_CHUNK_STREAMS=4$' "$CONF/stream.env" \
    && grep -q '^DECKSTREAM_HEDGE=0$' "$CONF/stream.env" && grep -q '^DECKSTREAM_DEMAND_LOG=1$' "$CONF/stream.env" \
    && ok "run A: user's settings kept, 4 streams, no racing, demand log" || bad "stream.env A: $(cat "$CONF/stream.env")"
out="$(ab prep game_y A)"; rc=$?
[ $rc -eq 2 ] && echo "$out" | grep -q "restore $SLUG" && ok "a second game is refused until the first is restored" || bad "second game (rc=$rc): $out"

# 5) report
out="$(ab report $SLUG A)"; [ $? -eq 2 ] && echo "$out" | grep -q "no launch" && ok "report without a launch is refused" || bad "empty report: $out"
launch() {   # launch SECS_TO_EXE: a launch record as stream-runner.sh writes it (placeholder numbers)
    local now; now="$(date +%s)"
    mkdir -p "$D/launches"
    printf 'slug=%s\nplay=%s\nlaunched=%s\ncache_mb_last=7\n' "$SLUG" "$now" "$((now + $1))" > "$D/launches/$SLUG.$now.$2.txt"
}
launch 30 1
echo 3500000000 > "$T/net/wlan0/statistics/rx_bytes"
out="$(ab report $SLUG A 200)"; rc=$?
[ $rc -eq 0 ] && echo "$out" | grep -q '"play_to_exe_s": 30' && echo "$out" | grep -q '"play_to_title_s": 200' \
    && echo "$out" | grep -q '"net_gb_since_prep": 2.5' && echo "$out" | grep -q '"cold": true' \
    && ok "report gives times, bytes and the cold flag" || bad "report A (rc=$rc): $out"
out="$(ab report $SLUG B)"; [ $? -eq 2 ] && ok "report for a run that was not prepared is refused" || bad "wrong-run report: $out"

# 6) run B starts as cold as run A did, and keeps A's leftovers
mkdir -p "$D/stream/cache/$SLUG" "$PREFIX"; echo test > "$D/stream/cache/$SLUG/blob"
out="$(ab prep $SLUG B)"; rc=$?
[ $rc -eq 0 ] && [ ! -e "$D/stream/cache/$SLUG" ] && [ ! -e "$PREFIX" ] && grep -q '^DECKSTREAM_CHUNK_STREAMS=1$' "$CONF/stream.env" \
    && [ "$(grep -c CHUNK_STREAMS "$CONF/stream.env")" = 1 ] && ok "run B: run A's leftovers moved aside, 1 stream" || bad "prep B (rc=$rc): $out"
launch 25 2; sleep 2; out="$(ab title $SLUG)" && out="$(ab report $SLUG B)"; rc=$?
[ $rc -eq 0 ] && echo "$out" | grep -q "A 200 s vs B" && ok "title marks the time and A is compared with B" || bad "report B (rc=$rc): $out"

# 7) a prestage that ran after prep means the run was not cold
out="$(ab prep $SLUG C)"; grep -q '^DECKSTREAM_HEDGE=1$' "$CONF/stream.env" && ok "run C turns racing on" || bad "prep C: $out"
mkdir -p "$D/logs"; sleep 1; echo x > "$D/logs/prestage_$SLUG.log"; launch 20 3
out="$(ab report $SLUG C 100)"
echo "$out" | grep -q '"cold": false' && echo "$out" | grep -q "not comparable" && ok "a run warmed after prep is flagged, not compared" || bad "warm C: $out"

# 8) restore puts the game's own state back, byte for byte, and keeps the test leftovers
mkdir -p "$D/stream/writes/$SLUG"; echo test > "$D/stream/writes/$SLUG/save.dat"
out="$(ab restore $SLUG)"; rc=$?
[ $rc -eq 0 ] && all_own && ok "restore puts every original back" || bad "restore (rc=$rc): $out $(all_own)"
[ "$(cat "$CONF/stream.env")" = "DECKSTREAM_FPS_CAP=40" ] && ok "restore puts stream.env back" || bad "stream.env after restore: $(cat "$CONF/stream.env")"
grep -rqs '^test$' "$D/ab-aside/$SLUG" && ok "test leftovers are kept, not deleted" || bad "test save was not kept"
out="$(ab restore $SLUG)"; rc=$?
[ $rc -eq 2 ] && all_own && ok "a second restore is refused and touches nothing" || bad "second restore (rc=$rc): $out"

# 9) a restore that fails part way can be run again without displacing what already went back
fresh
ab prep $SLUG B >/dev/null
cat > "$T/bin/mv" <<EOF
#!/usr/bin/env bash
case "\$*" in *"/orig/shader/"*) [ -e "$T/mvfail" ] && exit 1 ;; esac
exec $(command -v mv) "\$@"
EOF
chmod +x "$T/bin/mv"; : > "$T/mvfail"
out="$(ab restore $SLUG)"; rc=$?
rm -f "$T/mvfail"
out2="$(ab restore $SLUG)"; rc2=$?
[ $rc -eq 2 ] && [ $rc2 -eq 0 ] && all_own && ok "a failed restore can be re-run and loses nothing" || bad "re-run restore (rc=$rc/$rc2): $out2 $(all_own)"
rm -f "$T/bin/mv"

# 10) no stream.env before: none afterwards; list works
fresh; rm -f "$CONF/stream.env"
ab prep $SLUG B >/dev/null; ab restore $SLUG >/dev/null
[ ! -e "$CONF/stream.env" ] && all_own && ok "a stream.env that did not exist is removed again" || bad "stream.env left behind"
out="$(ab list)"; echo "$out" | grep -q "^$SLUG .*yes" && ok "list shows the game and its profile" || bad "list: $out"

[ "$fail" = 0 ] && echo "deck_ab: all checks passed"
exit "$fail"
