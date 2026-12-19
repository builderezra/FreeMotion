#!/bin/bash
# ═══ THE PORT'S OWN TEST: NOT RUN HERE, and the review's fixes to the gates and the driver ═════════════════════════════
#
#   tools/test-port.sh        # seconds; temp directories only; no browser, no network
#
# WHY (6 Oct, the move to the Windows laptop — #1071, the PM's tools/design/pm/port-wsl-review.json). The port made the tools
# run on Linux/WSL, and the review found the places where a machine difference could still read as a verdict: a NOT RUN
# test read as PASS by the judges, a gate that matched the wrong line, a reaper that silently matched nothing. Every one is
# silent when it goes wrong, so each is run here against a fixture that separates right from wrong. Where a case needs the
# OTHER machine, `uname` is shimmed on PATH (the tools ask uname, so the shim is the machine they see).
set -uo pipefail
cd "$(dirname "$0")/.."
REPO="$PWD"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/fm-port-test-XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
FAILED=0
ok()  { printf '  ✅ %s\n' "$1"; }
bad() { printf '  ❌ %s\n' "$1"; FAILED=1; }
# a `uname` that answers $1 for -s (and passes everything else to the real one)
shim_os() {
  mkdir -p "$TMP/shim-$1"
  printf '#!/bin/sh\nif [ "${1:-}" = "-s" ]; then echo %s; else exec /usr/bin/uname "$@"; fi\n' "$1" > "$TMP/shim-$1/uname"
  chmod +x "$TMP/shim-$1/uname"
  echo "$TMP/shim-$1"
}

echo "── NOT RUN HERE: the judges read a not-run test as did-not-run, never PASS or FAIL ──"
T1="$TMP/titles"; printf 'aac test\nplain test\n' > "$T1"
# count-only path (prove.sh): the not-run test is absent from the failures, which used to read PASS
cat > "$TMP/r1.json" <<'J'
{"ok": true, "summary": "Regression 1/2 ✓ · NOT RUN HERE 1", "failures": [], "notRun": [{"name": "aac test", "item": "215", "reason": "needs an AAC audio encoder"}]}
J
v="$(python3 tools/_spotjudge.py "$TMP/r1.json" "$T1")"
printf '%s\n' "$v" | grep -q $'^NORUN\taac test\tNOT RUN HERE: needs an AAC' && ok "_spotjudge (count path): a NOT RUN test is NORUN with its reason, never PASS" || bad "_spotjudge count path: $v"
printf '%s\n' "$v" | grep -q $'^PASS\tplain test' && ok "…and the test that ran is still PASS" || bad "_spotjudge count path, control: $v"
# names path (mutate.sh --only): ok is false for it, which used to read FAIL — i.e. CAUGHT
cat > "$TMP/r2.json" <<'J'
{"ok": true, "summary": "Regression 1/2 ✓", "failures": [], "notRun": [{"name": "aac test", "item": "215", "reason": "needs an AAC audio encoder"}],
 "ran": [{"name": "aac test", "ok": false, "pending": false, "notRun": "needs an AAC audio encoder"}, {"name": "plain test", "ok": true, "pending": false}]}
J
v="$(python3 tools/_spotjudge.py "$TMP/r2.json" "$T1")"
printf '%s\n' "$v" | grep -q $'^NORUN\taac test' && ! printf '%s\n' "$v" | grep -q $'^FAIL' && ok "_spotjudge (names path): NORUN, never FAIL (a FAIL here would read as CAUGHT)" || bad "_spotjudge names path: $v"

echo "── NOT RUN HERE: ship.sh lists them by name after a pass, and the Mac refuses on one ──"
. tools/_platform.sh; . tools/_testfloor.sh
l="$(notrun_list "$(cat "$TMP/r1.json")")"
[ "$l" = "$(printf 'aac test\tneeds an AAC audio encoder')" ] && ok "notrun_list: name<TAB>reason" || bad "notrun_list: $l"
l="$(notrun_list '{"ok": true, "summary": "Regression 2/2 ✓", "failures": [], "notRun": []}')"
[ -z "$l" ] && ok "notrun_list: an empty list prints nothing" || bad "notrun_list empty: $l"
l="$(notrun_list '{"ok": true, "summary": "Regression 2/2 ✓", "failures": []}')"
case "$l" in "?"*) ok "notrun_list: a result with no notRun list is a '?' line — unknown, never 'none'";; *) bad "notrun_list missing: $l";; esac
out="$(PATH="$(shim_os Darwin):$PATH" bash -c '. tools/_testfloor.sh; notrun_report "$1" desktop' _ "$(cat "$TMP/r1.json")")"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$out" | grep -q 'aac test' && printf '%s' "$out" | grep -q 'THE MAC RUNS EVERY TEST' && ok "notrun_report on the Mac: lists it and refuses (1)" || bad "notrun_report Darwin: rc=$rc $out"
out="$(PATH="$(shim_os Linux):$PATH" bash -c '. tools/_testfloor.sh; notrun_report "$1" desktop' _ "$(cat "$TMP/r1.json")")"; rc=$?
[ "$rc" = 0 ] && printf '%s' "$out" | grep -q 'aac test — needs an AAC' && ok "notrun_report elsewhere: lists it by name and reason, carries on (0)" || bad "notrun_report Linux: rc=$rc $out"
out="$(PATH="$(shim_os Darwin):$PATH" bash -c '. tools/_testfloor.sh; notrun_report "$1" desktop' _ '{"ok": true, "summary": "Regression 2/2 ✓", "failures": [], "notRun": []}')"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "control: none NOT RUN on the Mac → silent, 0" || bad "notrun_report none: rc=$rc $out"

echo "── the docs-only fast path (8 Oct, RULES-AUDIT B7): his record and the queue scripts ship in minutes, nothing else does ──"
v="$(python3 tools/_docsonly.py selftest 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok "tools/_docsonly.py selftest: $(printf '%s' "$v" | sed 's/^✅ _docsonly self-test: //')" || bad "_docsonly selftest: rc=$rc $v"
awk '/_docsonly.py paths/{d=NR} /^ship_phase prove/{p=NR} END{exit !(d && p && d < p)}' tools/ship.sh \
  && ok "ship.sh takes the fast path after every instant gate and before the proof and the suite" || bad "ship.sh does not branch to the docs-only path before 'ship_phase prove'"
grep -q 'git add -A -- "${_DP\[@\]}"' tools/ship.sh && grep -q '_EXTRA=' tools/ship.sh \
  && ok "…stages exactly the changed docs (an explicit pathspec) and refuses if anything else is staged" || bad "the fast path does not stage by explicit pathspec / check for extra staged files"
grep -qE '^\s*if \[ "\$\{BATCH:-1\}" = "1" \]' tools/ship.sh && bad "the 12-minute BATCH gate is still in ship.sh (B7 replaces it)" || ok "the 12-minute BATCH gate is gone (the fast path replaces it)"
echo "── every function ship.sh calls at top level is DEFINED ABOVE that call (8 Oct: v17.29's first ship called ship_tree_hash first) ──"
python3 - tools/ship.sh <<'PY' && ok "no top-level call in ship.sh comes before its function's definition (bash would say 'command not found' and carry on)" || bad "ship.sh calls a function above its definition (see above)"
import re, sys
L = open(sys.argv[1], encoding='utf-8').read().split('\n')
defs, body = {}, set()
i = 0
while i < len(L):
    m = re.match(r'^\s*([A-Za-z_][A-Za-z0-9_]*)\(\)\s*\{', L[i])
    if m:
        defs.setdefault(m.group(1), i)
        if re.search(r'\}\s*(#.*)?$', L[i]) and L[i].count('{') <= L[i].count('}'):
            body.add(i); i += 1; continue          # a one-line function
        j = i
        while j < len(L) and L[j] != '}':
            body.add(j); j += 1
        body.add(j); i = j + 1; continue
    i += 1
bad = []
for name, d in defs.items():
    pat = re.compile(r'(^|[\s;|&(`$!])' + re.escape(name) + r'(\s|$|;|\)|`)')
    for k, l in enumerate(L):
        if k in body or l.lstrip().startswith('#'): continue
        code = l.split(' #')[0]
        if pat.search(code):
            if k < d: bad.append('%s called at line %d, defined at line %d' % (name, k + 1, d + 1))
            break
if bad: print('   ' + '; '.join(bad)); sys.exit(1)
PY
echo "── ship.sh's guards (8 Oct, RULES-AUDIT B6): the tree that ships is the one tested; a stall ends the pass; reds say if they pass alone ──"
v="$(python3 tools/_redtitles.py selftest 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok "tools/_redtitles.py selftest (a failure row → the LONGEST real title it starts with)" || bad "_redtitles selftest: rc=$rc $v"
awk '/^_PROVE_HASH="\$\(ship_tree_hash\)"/{h=NR} /^ship_phase prove/{p=NR} /ship_tree_hash\)" != "\$_PROVE_HASH"/{c=NR} /^git add -A$/{a=NR} END{exit !(h && p && c && a && h < p && p < c && c < a)}' tools/ship.sh \
  && ok "the app/tests hash is taken before the proof and re-checked after the passes, just before git add -A" || bad "ship.sh's tree hash is not taken before prove and checked before git add -A"
awk '/^ship_phase push/{p=NR} /\.mutation-in-progress \] && \{ echo "❌ a mutation is in progress/{m=NR} /^git add -A$/{a=NR} END{exit !(p && m && a && p < m && m < a)}' tools/ship.sh \
  && ok "…and a mutation in progress refuses the commit" || bad "no .mutation-in-progress re-check between push and git add -A"
grep -q "grep -q '^✅ prove:' .claude/ship/prove.out && _PROVEN=1" tools/ship.sh && grep -q 'PROVEN-at-ship' tools/ship.sh && grep -q 'PROVEN-at-ship' tools/tick.sh \
  && ok "PROVEN-at-ship is logged only on prove's printed pass, and tick.sh's PROOF DEBT reads it by version" || bad "PROVEN-at-ship wiring missing (ship.sh / tick.sh)"
[ "$(grep -c '^ *alone_diag \.claude/ship/suite-' tools/ship.sh)" = 2 ] && ok "a red desktop or phone pass prints PASSES ALONE / FAILS ALONE for its reds" || bad "alone_diag is not called after both red passes"
[ "$(grep -c '"error": "STALLED' tools/ship.sh)" = 2 ] && grep -q 'STALL_TEST_S' tests/_cdp.py && grep -q '"STALLED: "' tests/_cdp.py \
  && ok "tests/_cdp.py ends a stuck run as STALLED, and ship.sh says so at both passes" || bad "the STALLED verdict is not wired in _cdp.py and both passes"
awk '/^  ship_phase phone/{p=NR} /while \[ "\$_lw" -lt 1200 \]/{w=NR} /running the suite again at PHONE/{r=NR} END{exit !(p && w && r && p < w && w < r)}' tools/ship.sh \
  && ok "the phone pass waits up to 20 min for the load to settle, then runs regardless" || bad "no load wait before the phone pass"
echo "── a release that drops tests is told to lower the floor at the GATE, not after the pass (7 Oct, v17.26's 4th ship) ──"
FR="$TMP/floor-repo"; mkdir -p "$FR/tests" "$FR/tools"; cp tools/_testfloor.sh "$FR/tools/"
printf "  test('a', 1)\n  test('b', 1)\n  test('c', 1)\n" > "$FR/tests/tests.js"; echo 3 > "$FR/tools/.test-floor"
( cd "$FR" && git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm base ) >/dev/null 2>&1
fac() { (cd "$FR" && bash -c '. tools/_testfloor.sh; floor_ahead_check'); }
printf "  test('a', 1)\n  test('c', 1)\n" > "$FR/tests/tests.js"
out="$(fac)"; rc=$?
[ "$rc" = 1 ] && grep -q 'echo 2 > tools/.test-floor' <<<"$out" && ok "one test dropped, floor still HEAD's → refuses at once, naming the number to write (2)" || bad "floor ahead: rc=$rc — $out"
echo 2 > "$FR/tools/.test-floor"; out="$(fac)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "…the floor lowered → passes silently" || bad "floor lowered: rc=$rc — $out"
echo 3 > "$FR/tools/.test-floor"; printf "  test('a', 1)\n  test('b', 1)\n  test('c', 1)\n  test('d', 1)\n" > "$FR/tests/tests.js"; out="$(fac)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "control: a test ADDED with the floor unchanged → passes (the floor rises by itself)" || bad "floor added: rc=$rc — $out"
awk '/DROPS TEST: <why>/{d=NR} /^floor_ahead_check/{f=NR} /running the suite/{s=NR} END{exit !(d && f && s && d < f && f < s)}' tools/ship.sh \
  && ok "ship.sh asks for it right after the DROPS TEST gate, before the suite runs" || bad "ship.sh does not call floor_ahead_check between the DROPS TEST gate and the suite"

echo "── ship.sh's double-quote title gate matches a test DECLARATION, not a .test('…\"…') call (review minor) ──"
# ship.sh's own _DQ line, evaluated in a fixture — so this tests what ship.sh does, whatever it does
DQLINE="$(grep -m1 '^_DQ=' tools/ship.sh)"
dq_in() { ( cd "$1" && . "$REPO/tools/_shipgates.sh" 2>/dev/null; eval "$DQLINE"; printf '%s' "$_DQ" ); }
mkdir -p "$TMP/dq1/tests" "$TMP/dq2/tests"
printf "  test('a plain title', function () {\n    if (!/x/.test('<b class=\"x\">')) throw new Error('no');\n    var v = latest('a \"b\" c');\n  });\n" > "$TMP/dq1/tests/tests.js"
printf "  test('a \"quoted\" title', function () {});\n" > "$TMP/dq2/tests/tests.js"
[ -n "$DQLINE" ] || bad "ship.sh has no _DQ= line any more — this check cannot see the gate"
v="$(dq_in "$TMP/dq1")"
[ -z "$v" ] && ok "a regex .test('<b class=\"x\">') and a latest('a \"b\" c') call are not test titles — no refusal" || bad "the DQ gate refuses on a line that declares no test: $v"
v="$(dq_in "$TMP/dq2")"
[ -n "$v" ] && ok "control: a title with a double quote in it is still refused" || bad "the DQ gate no longer catches a real double-quoted title"
[ -z "$(dq_in "$REPO")" ] && ok "today's tests/tests.js: no double-quoted title" || bad "today's tests.js has a double-quoted title: $(dq_in "$REPO")"

echo "── ship.sh refuses off main in a second (it commits on the checked-out branch and pushes main) — review minor ──"
B="$TMP/branch"; mkdir -p "$B"
( cd "$B" && git init -q . && git config user.email t@t && git config user.name t && git checkout -q -b main 2>/dev/null
  echo '<span>v1.2</span>' > index.html && git add -A && git commit -q -m base && git checkout -q -b work )
printf 'a release\n' > "$TMP/msg.txt"
out="$(cd "$B" && FM_SHIP_ALLOW_NON_MAC=1 bash "$REPO/tools/ship.sh" -F "$TMP/msg.txt" 2>&1)"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$out" | grep -q 'NOT main' && grep -q '^REFUSED rc=1 not on main' "$B/.last-ship" && ok "on a work branch: refused at once (exit 1), .last-ship says why" || bad "off main: rc=$rc — $(printf '%s' "$out" | tail -3) — .last-ship: $(cat "$B/.last-ship" 2>/dev/null)"
[ ! -f "$B/.ship-in-progress" ] && ok "…and its lock is gone" || bad "off main: the ship lock was left behind"
( cd "$B" && git checkout -q main )
out="$(cd "$B" && FM_SHIP_ALLOW_NON_MAC=1 bash "$REPO/tools/ship.sh" -F "$TMP/msg.txt" 2>&1)"; rc=$?
! printf '%s' "$out" | grep -q 'NOT main' && printf '%s' "$out" | grep -q 'GITHUB CANNOT BE REACHED' && ok "control: on main it passes this gate and stops at the next (no 'ssh' remote here — GitHub unreachable)" || bad "on main: rc=$rc — $(printf '%s' "$out" | tail -3)"

echo "── a git that cannot answer is a refusal in ship.sh's gates, never 'nothing changed' (review minor) ──"
mkdir -p "$TMP/badgit"
printf '#!/bin/sh\necho "fatal: detected dubious ownership in repository" >&2\nexit 128\n' > "$TMP/badgit/git"; chmod +x "$TMP/badgit/git"
G="$TMP/gitfix"; mkdir -p "$G/js" "$G/tools"
( cd "$G" && git init -q . && git config user.email t@t && git config user.name t && echo 'var a=1;' > js/a.js && echo '<script src="js/a.js?v=1"></script>' > index.html && git add -A && git commit -q -m base && echo 'var a=2;' > js/a.js )
cp tools/_shipgates.py "$G/tools/" 2>/dev/null
# 1. the parse gate's file list: ship.sh's own _JSFILES line, under a git that fails
JSLINE="$(grep -m1 '^_JSFILES=' tools/ship.sh)"
out="$(cd "$G" && PATH="$TMP/badgit:$PATH" bash -c '. "$1/tools/_shipgates.sh" 2>/dev/null; _WHY=""; eval "$2"; echo "LISTED[$_JSFILES]"' _ "$REPO" "$JSLINE" 2>&1)"; rc=$?
[ "$rc" != 0 ] && ! printf '%s' "$out" | grep -q 'LISTED\[' && ok "the parse gate's file list: a failing git REFUSES (exit $rc), never an empty list" || bad "the parse gate read a failing git as 'no script changed': rc=$rc $out"
out="$(cd "$G" && bash -c '. "$1/tools/_shipgates.sh" 2>/dev/null; eval "$2"; echo "LISTED[$_JSFILES]"' _ "$REPO" "$JSLINE" 2>&1)"
[ "$out" = "LISTED[js/a.js]" ] && ok "control: with a working git it lists the changed js/a.js" || bad "parse-gate list, control: $out"
# 2. the cache-buster gate: ship.sh's own BUSTER_MISS heredoc, under a git that fails
awk '/^BUSTER_MISS="\$\(python3 - <<.PYEOF.$/{f=1; next} f && /^PYEOF$/{exit} f{print}' tools/ship.sh > "$TMP/buster.py"
[ -s "$TMP/buster.py" ] || bad "could not find the BUSTER_MISS python in ship.sh — this check cannot see the gate"
out="$(cd "$G" && PATH="$TMP/badgit:$PATH" python3 "$TMP/buster.py" 2>&1)"; rc=$?
[ "$rc" != 0 ] && ok "the cache-buster gate: a failing git ends it non-zero (ship.sh refuses), never 'no stale buster'" || bad "the cache-buster gate read a failing git as 'nothing changed' (exit 0): $out"
out="$(cd "$G" && python3 "$TMP/buster.py" 2>&1)"; rc=$?
[ "$rc" = 0 ] && printf '%s' "$out" | grep -q 'Bumped js/a.js in index.html to ?v=2' && grep -qF 'js/a.js?v=2' "$G/index.html" && ok "control: with a working git it bumps js/a.js's stale buster" || bad "buster control: rc=$rc $out"

echo "── cache-busters cover every versioned src and href in index.html (#1064) ──"
C="$TMP/busters"; mkdir -p "$C/tools" "$C/vendor"
cp tools/_shipgates.py "$C/tools/"
awk '/^BUSTER_MISS=/{f=1} f && /^# ---- THE SUMMARY/{exit} f{print}' tools/ship.sh > "$TMP/buster-gate.sh"
( cd "$C" && git init -q . && git config user.email t@t && git config user.name t
  printf '<link href="manifest.json?v=3">\n<script src="vendor/x.js?v=2"></script>\n<link href="asset.dat?v=4">\n<img src="icon.png?v=3"><img src="apple-touch-icon.png?v=3"><img src="icon.png?v=31">\n<link href="./odd.dat?v=1">\n' > index.html
  echo base > manifest.json; echo base > vendor/x.js; echo base > asset.dat
  echo base > icon.png; echo base > apple-touch-icon.png; echo base > odd.dat
  git add -A && git commit -qm base )
buster_gate() { ( cd "$C" && bash "$TMP/buster-gate.sh" ); }
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "control: unchanged versioned files pass" || bad "unchanged busters: rc=$rc $out"
for asset in manifest.json vendor/x.js asset.dat; do
  echo changed >> "$C/$asset"
  out="$(buster_gate 2>&1)"; rc=$?
  [ "$rc" = 0 ] && printf '%s' "$out" | grep -qF "Bumped $asset in index.html to ?v=" && ok "$asset stale gets bumped, then passes" || bad "$asset stale: rc=$rc $out"
done
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "control: bumping all three changed references passes" || bad "bumped busters: rc=$rc $out"
echo changed >> "$C/icon.png"
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -qF 'src="icon.png?v=4"' "$C/index.html" && grep -qF 'src="icon.png?v=32"' "$C/index.html" \
  && grep -qF 'src="apple-touch-icon.png?v=3"' "$C/index.html" && ok "auto-bump anchors the path and version digits; control: the unchanged longer name stays at 3" || bad "anchored bump: rc=$rc $out"
echo new > "$C/new.bin"; echo '<img src="new.bin?v=1">' >> "$C/index.html"
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "a new versioned file passes (no previous buster)" || bad "new buster: rc=$rc $out"
echo changed >> "$C/odd.dat"
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$out" | grep -qF 'odd.dat (still ?v=1)' && ok "an unbumpable relative spelling refuses; control: the same reference passed unchanged" || bad "unbumpable buster: rc=$rc $out"

echo "── inner cache-busters settle before index.html (#1064) ──"
C="$TMP/inner-busters"; mkdir -p "$C/tools" "$C/js" "$C/fx-art"
cp tools/_shipgates.py "$C/tools/"
( cd "$C" && git init -q . && git config user.email t@t && git config user.name t
  printf '<link href="styles.css?v=5"><link href="theme-glass.css?v=5"><link href="manifest.json?v=5"><script src="js/fx-thumbs.js?v=5"></script><script src="js/art.js?v=5"></script>\n' > index.html
  printf 'a { background: url(brand-wordmark-m.png?v=1); }\n' > styles.css
  printf 'b { background: url("brand-wordmark-m.png?v=1"); }\n' > theme-glass.css
  printf '{"icons":[{"src":"icon-192.png?v=3"},{"src":"icon-512.png?v=3"}]}\n' > manifest.json
  printf "var art = 'fx-art/' + key + '.jpg?v=1';\n" > js/fx-thumbs.js
  printf "var art = 'brand-wordmark-m.png?v=1';\n" > js/art.js
  for asset in brand-wordmark-m.png icon-192.png icon-512.png fx-art/tile.jpg; do echo base > "$asset"; done
  git add -A && git commit -qm base )
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "control: unchanged CSS, manifest, JS and shared fx-art references pass" || bad "inner control: rc=$rc $out"
for asset in brand-wordmark-m.png icon-192.png icon-512.png fx-art/tile.jpg; do echo changed >> "$C/$asset"; done
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -qF 'brand-wordmark-m.png?v=2' "$C/styles.css" && grep -qF 'brand-wordmark-m.png?v=2' "$C/theme-glass.css" \
  && grep -qF 'brand-wordmark-m.png?v=2' "$C/js/art.js" && grep -qF 'icon-192.png?v=4' "$C/manifest.json" \
  && grep -qF 'icon-512.png?v=4' "$C/manifest.json" && grep -qF '.jpg?v=2' "$C/js/fx-thumbs.js" \
  && ok "wordmark, both manifest icons and fx-art/tile.jpg repair their inner busters" || bad "inner repairs: rc=$rc $out"
for asset in styles.css theme-glass.css manifest.json js/fx-thumbs.js js/art.js; do
  grep -qF "$asset?v=6" "$C/index.html" && ok "$asset repaired inside also bumps its index reference" || bad "$asset parent buster was left stale"
done
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "control: settled inner and outer repairs pass without another bump" || bad "inner re-check: rc=$rc $out"
( cd "$C" && git add -A && git commit -qm settled )
echo new > "$C/fx-art/new.jpg"
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && grep -qF '.jpg?v=2' "$C/js/fx-thumbs.js" && ok "a NEW fx-art tile leaves the shared .jpg buster alone (new files are exempt)" || bad "new fx-art tile: rc=$rc $out"
echo changed >> "$C/fx-art/tile.jpg"
out="$(buster_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && grep -qF '.jpg?v=3' "$C/js/fx-thumbs.js" && ok "control: a changed tracked tile beside the new one still bumps the shared .jpg buster" || bad "fx-art control: rc=$rc $out"

echo "── live must be an ancestor before a suite can run (#1066) ──"
L="$TMP/live"; mkdir -p "$L/tools"
cp tools/_shiplock.sh tools/_platform.sh tools/_testfloor.sh tools/_shipgates.sh "$L/tools/"
# Run the real ship prefix through its fetch gate; the suite is a marker-writing stub.
awk '/^# ⚠️ A RE-RECORDED BASELINE/{exit} {print}' tools/ship.sh > "$L/tools/ship.sh"
printf '\nbash suite-stub\n' >> "$L/tools/ship.sh"
printf '#!/bin/bash\necho ran > suite-marker\n' > "$L/suite-stub"
awk '/^if git fetch -q ssh/{f=NR} /^ship_phase prove/{p=NR} END{exit !(f && p && f < p)}' tools/ship.sh \
  && ok "the fetch gate precedes the proof suite" || bad "fetch gate is after the proof suite"
( cd "$L" && git init -q . && git config user.email t@t && git config user.name t && git checkout -qb main
  echo '<span>v1.2</span>' > index.html
  git add -A && git commit -qm base
  git init -q --bare "$TMP/live.git" && git remote add ssh "$TMP/live.git" && git push -q ssh main )
live_gate() { ( cd "$L" && FM_SHIP_ALLOW_NON_MAC=1 bash tools/ship.sh release ); }
out="$(live_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$L/suite-marker" ] && ok "control: equal remote reaches the suite stub" || bad "equal remote: rc=$rc $out"
rm -f "$L/suite-marker"
( cd "$L" && git commit -q --allow-empty -m local )
out="$(live_gate 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$L/suite-marker" ] && ok "control: remote behind HEAD reaches the suite stub" || bad "remote behind: rc=$rc $out"
rm -f "$L/suite-marker"
( cd "$L" && git push -q ssh main )
git clone -q --branch main "$TMP/live.git" "$TMP/other-live"
( cd "$TMP/other-live" && git config user.email t@t && git config user.name t && git commit -q --allow-empty -m remote && git push -q origin main )
out="$(live_gate 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ ! -f "$L/suite-marker" ] && printf '%s' "$out" | grep -q '^❌ LIVE HAS MOVED ON' \
  && printf '%s' "$out" | grep -qi 'no stash' && grep -q 'no stash' "$L/.last-ship" && ok "live ahead refuses (1), says no stash, and never runs the suite" || bad "live ahead: rc=$rc $out"

echo "── _srcfiles: a release that only bumps the version label, the fm-build stamp and ?v= busters has nothing to prove (24 Oct, v17.99) ──"
# v17.98 added <meta name="fm-build" content="vX.YY"> beside the label, bumped by every release. _srcfiles.py's own mask did not
# know it, so v17.99 (instrument only) read as app source and prove.sh refused it NO TEST. A throwaway repo pins both sides.
SF="$TMP/srcf"; mkdir -p "$SF/tools"; cp tools/_srcfiles.py "$SF/tools/"
( cd "$SF" && git init -q . && git config user.email t@t && git config user.name t \
  && printf '<meta name="fm-build" content="v1.00">\n<span class="ver">v1.00</span>\n<script src="js/a.js?v=1"></script>\n<p>body</p>\n' > index.html \
  && git add -A && git commit -qm base && sed -i 's/v1\.00/v1.01/g; s/js\/a\.js?v=1/js\/a.js?v=2/' index.html )
out="$(cd "$SF" && python3 tools/_srcfiles.py --worktree 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -z "$out" ] && ok "a label + fm-build stamp + buster bump is not app source (nothing to prove)" || bad "_srcfiles read a version-only index.html as app source: rc=$rc out=[$out]"
( cd "$SF" && sed -i 's/<p>body</<p>BODY</' index.html )
out="$(cd "$SF" && python3 tools/_srcfiles.py --worktree 2>&1)"
[ "$out" = "index.html" ] && ok "control: a real index.html change beside the bumps is app source" || bad "_srcfiles control: out=[$out]"
# #1262 (28 Nov, the test audit, his yes): the new look's stylesheets are app source, and a look stamp that begins with a letter is a
# bump, not a change (v18.59 changed only the look and was proved by nothing)
( cd "$SF" && git checkout -q -- index.html && printf '<link rel="stylesheet" href="theme-cutline.css?v=0a1b2c3d4e">\n' >> index.html \
  && printf 'a { color: red; }\n' > theme-cutline.css && git add -A && git commit -qm look \
  && sed -i 's/theme-cutline\.css?v=0a1b2c3d4e/theme-cutline.css?v=fba671c1ce/' index.html )
out="$(cd "$SF" && python3 tools/_srcfiles.py --worktree 2>&1)"
[ -z "$out" ] && ok "a look stamp bump beginning with a letter is not app source" || bad "_srcfiles read a hex look stamp as app source: out=[$out]"
( cd "$SF" && printf 'a { color: blue; }\n' > theme-cutline.css )
out="$(cd "$SF" && python3 tools/_srcfiles.py --worktree 2>&1)"
[ "$out" = "theme-cutline.css" ] && ok "the new look's stylesheet changed is app source (prove proves its tests)" || bad "_srcfiles missed theme-cutline.css: out=[$out]"

echo "── spotcheck: a control that TIMED OUT on a healthy machine is the release's NO-CONTROL, not 'the machine' (review minor) ──"
SC="$TMP/spot"; mkdir -p "$SC/tools" "$SC/tests" "$SC/js"
cp tools/spotcheck.sh tools/_platform.sh tools/_srcfiles.py tools/_spottests.py tools/serve.sh "$SC/tools/"
printf '#!/bin/sh\nexit 0\n' > "$TMP/fakechrome"; chmod +x "$TMP/fakechrome"
cat > "$SC/tests/_cdp.py" <<'STUB'
#!/usr/bin/env python3
# STUB driver: every run is _cdp.py's own timeout (no summary, exit 2) — what a changed test that HANGS looks like
import json, sys
print(json.dumps({"ok": False, "error": "suite did not finish within 300s", "lastTest": "t-hangs"})); sys.exit(2)
STUB
( cd "$SC" && git init -q . && git config user.email t@t && git config user.name t
  echo '<html></html>' > index.html; echo 'var a = 1;' > js/a.js; printf '.spotcheck-in-progress\n' > .gitignore
  printf "var qs; qs.get('only');\n  test('t-other', function () {});\n" > tests/tests.js
  git add -A && git commit -q -m base
  echo 'var a = 2;' > js/a.js; printf "  test('t-hangs on the fix', function () {});\n" >> tests/tests.js
  git add -A && git commit -q -m 'a fix with a test' )
out="$(cd "$SC" && FM_CHROME="$TMP/fakechrome" tools/spotcheck.sh HEAD 2>&1)"; rc=$?
logged="$(cat "$SC/tools/.spotcheck.log" 2>/dev/null)"
[ "$rc" = 1 ] && printf '%s' "$logged" | grep -q 'NOT-PROVEN NO-CONTROL' && ok "a hanging control with Chrome and the server healthy → NOT-PROVEN NO-CONTROL, logged" || bad "a hanging control on a healthy machine: rc=$rc log=[$logged] — $(printf '%s' "$out" | tail -2)"
rm -f "$SC/tools/.spotcheck.log"
out="$(cd "$SC" && FM_CHROME="$TMP/no-such-chrome" tools/spotcheck.sh HEAD 2>&1)"; rc=$?
[ "$rc" = 2 ] && [ ! -s "$SC/tools/.spotcheck.log" ] && ok "control: with no Chrome it is the machine — exit 2, nothing logged" || bad "no Chrome: rc=$rc log=[$(cat "$SC/tools/.spotcheck.log" 2>/dev/null)]"

echo "── the reaper: the pattern follows FM_CHROME, and 'a run is alive' means a python running _cdp.py (review minor) ──"
py_reap() { python3 -c 'import sys; sys.path.insert(0, "tests"); import _platform as P
if sys.argv[1] == "linux": P.sys.platform = "linux"; P.IS_LINUX = True
else: P.sys.platform = "darwin"; P.IS_LINUX = False
print(P.reap_pattern())' "$1"; }
sh_reap() { PATH="$(shim_os "$1"):$PATH" bash -c '. tools/_platform.sh; fm_chrome_reap_pattern'; }
for os_ in Darwin Linux; do
  pos="$( [ "$os_" = Linux ] && echo linux || echo darwin )"
  for fc in "" "/opt/x/chrome-headless-shell" "/Applications/Chromium.app/Contents/MacOS/Chromium" "/usr/bin/chromium"; do
    a="$(FM_CHROME="$fc" py_reap "$pos")"; b="$(FM_CHROME="$fc" sh_reap "$os_")"
    [ "$a" = "$b" ] || bad "the twins disagree on $os_ with FM_CHROME='$fc': python '$a' vs shell '$b'"
  done
done
ok "tests/_platform.py and tools/_platform.sh give the same reap pattern (Mac and Linux, with and without FM_CHROME)"
p="$(FM_CHROME=/opt/x/chrome-headless-shell sh_reap Linux)"
printf '%s\n' "/opt/x/chrome-headless-shell --headless=new --user-data-dir=/tmp/fm-cdp-abc about:blank" | grep -qE "$p" \
  && ok "Linux, FM_CHROME=chrome-headless-shell: its processes are matched (they were not, so never reaped)" || bad "chrome-headless-shell is not matched by '$p'"
printf '%s\n' "/opt/google/chrome/chrome --type=renderer --user-data-dir=/tmp/fm-cdp-abc" | grep -qE "$p" && ok "…and the stock Chrome still is" || bad "stock chrome not matched by '$p'"
printf '%s\n' "bash -c echo /opt/x/chrome-headless-shell --user-data-dir=/tmp/fm-cdp-x" | grep -qE "$p" && bad "a decoy SHELL carrying the binary's path is matched by '$p' (it would be SIGKILLed)" || ok "…and a decoy shell carrying its path is not (what is matched is SIGKILLed)"
p="$(FM_CHROME="/Applications/Chromium.app/Contents/MacOS/Chromium" sh_reap Darwin)"
printf '%s\n' "/Applications/Chromium.app/Contents/MacOS/Chromium --headless=new --user-data-dir=/var/x/fm-cdp-abc" | grep -qE "$p" && ok "Mac, FM_CHROME=Chromium.app: matched" || bad "Chromium.app is not matched by '$p'"
# the liveness pattern, against REAL processes on this machine: a python running a _cdp.py, and a shell that only names one
mkdir -p "$TMP/drv/tests"; printf 'import time\ntime.sleep(8)\n' > "$TMP/drv/tests/_cdp.py"
python3 "$TMP/drv/tests/_cdp.py" --port 1 & PYPID=$!
bash -c 'sleep 8; : waiting on tests/_cdp.py' & SHPID=$!
sleep 1
dp="$(. tools/_platform.sh; fm_driver_pattern 2>/dev/null)"
if [ -z "$dp" ]; then bad "no fm_driver_pattern — the liveness check still matches any command line naming _cdp.py"
else
  hits="$(pgrep -f "$dp" | tr '\n' ' ')"
  case " $hits " in *" $PYPID "*) ok "a python running …/tests/_cdp.py is a live run (pid $PYPID)";; *) bad "a running driver is not seen as alive by '$dp' (pgrep: $hits)";; esac
  case " $hits " in *" $SHPID "*) bad "a shell that merely names tests/_cdp.py is read as a live run (pid $SHPID) — the reaper would stand down for it";; *) ok "a shell that only names tests/_cdp.py is not a live run";; esac
  [ "$(python3 -c 'import sys; sys.path.insert(0, "tests"); import _platform; print(_platform.driver_pattern())')" = "$dp" ] && ok "the twins agree on the liveness pattern" || bad "tests/_platform.py driver_pattern differs from fm_driver_pattern"
fi
kill "$PYPID" "$SHPID" 2>/dev/null; wait "$PYPID" "$SHPID" 2>/dev/null
grep -q 'fm_driver_pattern' tools/ship.sh && grep -q 'driver_pattern()' tests/_cdp.py && ok "ship.sh and tests/_cdp.py both ask the shared liveness pattern" || bad "ship.sh or tests/_cdp.py still has its own liveness pattern"

echo "── the driver: no websocket-client is DID NOT RUN (exit 2) with the cure, never a traceback that reads as red (review minor) ──"
mkdir -p "$TMP/nows/websocket"
printf 'raise ImportError("No module named websocket (simulated: a fresh Ubuntu)")\n' > "$TMP/nows/websocket/__init__.py"
out="$(PYTHONPATH="$TMP/nows" python3 tests/_cdp.py --port 1 2>&1)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | python3 -c 'import json,sys; d=json.loads(sys.stdin.read()); sys.exit(0 if (d["ok"] is False and "websocket-client" in d["error"] and "apt install" in d["error"]) else 1)' 2>/dev/null \
  && ok "websocket-client missing → exit 2 and a JSON error naming it and the install line" || bad "websocket-client missing: rc=$rc — $(printf '%s' "$out" | tail -2)"
grep -q "python3 -c 'import websocket'" tools/ship.sh && ok "ship.sh asks for it up front, beside Chrome" || bad "ship.sh does not check for websocket-client before the suite"

echo "── which browser: Chromium on PATH is never used silently, and every driver result names the browser (review minor) ──"
mkdir -p "$TMP/onlychromium" "$TMP/withchrome"
printf '#!/bin/sh\nexit 0\n' > "$TMP/onlychromium/chromium"; chmod +x "$TMP/onlychromium/chromium"
cp "$TMP/onlychromium/chromium" "$TMP/withchrome/chromium"; cp "$TMP/onlychromium/chromium" "$TMP/withchrome/google-chrome"
BASEPATH="/usr/bin:/bin:/usr/sbin:/sbin"
# …but on a Linux with Chrome installed, /usr/bin HAS google-chrome, and "only chromium on PATH" was never what the case
# ran (7 Oct, the first laptop ship: both cases read "USE /usr/bin/google-chrome"). So there the base is the same
# commands minus every Chrome and Chromium; on a Mac (Chrome lives in the .app) nothing is removed and nothing changes.
if [ -n "$(ls /usr/bin /bin /usr/sbin /sbin 2>/dev/null | grep -E '^(google-chrome|chromium)')" ]; then   # not grep -q: under pipefail its early exit SIGPIPEs ls, and the test reads false
  mkdir -p "$TMP/basebin"
  for _b in /usr/bin/* /bin/* /usr/sbin/* /sbin/*; do
    case "${_b##*/}" in google-chrome*|chromium*) ;; *) [ -e "$TMP/basebin/${_b##*/}" ] || ln -s "$_b" "$TMP/basebin/${_b##*/}";; esac
  done
  BASEPATH="$TMP/basebin"
fi
pyc() { _FM_MAC_APP=/nonexistent PATH="$1:$BASEPATH" FM_CHROME="${2:-}" python3 -c 'import sys; sys.path.insert(0, "tests"); import _platform as P
try: print("USE " + P.chrome_path())
except P.ChromeNotFound as e: print("REFUSED " + str(e))'; }
shc() { _FM_MAC_APP=/nonexistent PATH="$1:$BASEPATH" FM_CHROME="${2:-}" bash -c '. tools/_platform.sh; if p="$(fm_chrome 2>"$0")"; then echo "USE $p"; else echo "REFUSED $(cat "$0")"; fi' "$TMP/err.txt"; }
for f in pyc shc; do
  v="$($f "$TMP/onlychromium")"
  case "$v" in REFUSED*"is NOT used unless FM_CHROME"*) ok "$f: only chromium on PATH → refused, and the refusal names it and FM_CHROME";; *) bad "$f: only chromium on PATH: $v";; esac
  v="$($f "$TMP/withchrome")"
  [ "$v" = "USE $TMP/withchrome/google-chrome" ] && ok "$f: google-chrome on PATH is used (over chromium)" || bad "$f: with google-chrome: $v"
  v="$($f "$TMP/onlychromium" "$TMP/onlychromium/chromium")"
  [ "$v" = "USE $TMP/onlychromium/chromium" ] && ok "$f: FM_CHROME naming chromium is a decision — used" || bad "$f: FM_CHROME=chromium: $v"
done
grep -q '"browser": _browser()' tests/_cdp.py && [ "$(grep -c '_browser()' tests/_cdp.py)" -ge 4 ] && ok "tests/_cdp.py puts the browser in the result, the timeout and every did-not-run" || bad "tests/_cdp.py does not name the browser in every result"

echo "── tests/_shot.sh launches Chrome with the flags that give Linux the Mac's mouse (review minor) ──"
for os_ in Darwin Linux; do
  pos="$( [ "$os_" = Linux ] && echo linux || echo darwin )"
  a="$(python3 -c 'import sys; sys.path.insert(0, "tests"); import _platform as P
if sys.argv[1] == "linux": P.IS_LINUX = True
else: P.IS_LINUX = False
print("\n".join(P.chrome_extra_flags()))' "$pos")"
  b="$(PATH="$(shim_os "$os_"):$PATH" bash -c '. tools/_platform.sh; fm_chrome_extra_flags' 2>/dev/null)"
  [ "$a" = "$b" ] && ok "$os_: fm_chrome_extra_flags is the twin of chrome_extra_flags() ($(printf '%s' "$a" | wc -l | tr -d ' ') line breaks)" || bad "$os_: the extra flags differ — python [$a] vs shell [$b]"
done
cat > "$TMP/argvchrome" <<'FAKE'
#!/bin/sh
# a fake Chrome: records its arguments one a line, then writes the screenshot it was asked for
for a in "$@"; do echo "$a"; done > "$ARGV_OUT"
for a in "$@"; do case "$a" in --screenshot=*) printf 'png' > "${a#--screenshot=}" ;; esac; done
FAKE
chmod +x "$TMP/argvchrome"
out="$(PATH="$(shim_os Linux):$PATH" ARGV_OUT="$TMP/argv.txt" FM_CHROME="$TMP/argvchrome" bash tests/_shot.sh "$TMP/shot.png" /index.html 1280 800 2>&1)"; rc=$?
if [ "$rc" = 0 ] && [ -f "$TMP/argv.txt" ]; then
  grep -q '^--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2$' "$TMP/argv.txt" && ok "Linux: _shot.sh passes the mouse (blink settings), so a PC-width picture is the PC layout" || bad "Linux: _shot.sh launches Chrome WITHOUT the mouse flags — PC pictures are the finger layout: $(tr '\n' ' ' < "$TMP/argv.txt")"
  grep -q '^--user-data-dir=' "$TMP/argv.txt" && ok "…on its own profile (removed after)" || bad "_shot.sh has no profile of its own"
else bad "_shot.sh did not run under the fake Chrome: rc=$rc $out"; fi

echo "── the load gate says when it passed blind: on WSL it sees the VM's load only (review minor) ──"
printf '5.15.153.1-microsoft-standard-WSL2\n' > "$TMP/osrelease-wsl"; printf '6.8.0-45-generic\n' > "$TMP/osrelease-linux"
printf 'MemTotal:       16000000 kB\nMemAvailable:    5242880 kB\n' > "$TMP/meminfo"
note() { PATH="$(shim_os "$1"):$PATH" _FM_OSRELEASE="$2" _FM_MEMINFO="$TMP/meminfo" bash -c '. tools/_platform.sh; fm_load_blind_note' 2>&1; }
v="$(note Linux "$TMP/osrelease-wsl")"
case "$v" in *"WSL VM's own load only"*"5120 MB available"*) ok "WSL: a pass says it saw the VM only, and what the VM has free";; *) bad "WSL pass note: [$v]";; esac
[ -z "$(note Linux "$TMP/osrelease-linux")" ] && ok "plain Linux: nothing to add" || bad "plain Linux printed a WSL note"
[ -z "$(note Darwin "$TMP/osrelease-wsl")" ] && ok "the Mac: nothing to add (its load is the whole machine's)" || bad "the Mac printed a WSL note"
awk '/FM_SHIP_IGNORE_LOAD:-/{f=1} f && /fm_load_blind_note/{found=1} f && /^fi$/{exit} END{exit !found}' tools/ship.sh && ok "ship.sh says it on the load gate's pass path" || bad "ship.sh's load gate does not call fm_load_blind_note"

echo "── the driver's mouse gate asks from its own isolated world, and confirms the mouse before answering a batch (review minor) ──"
v="$(python3 - <<'PY' 2>&1
import sys, json
sys.path.insert(0, 'tests'); sys.dont_write_bytecode = True
import _cdp
class Fake:
    """records what the driver asks; the page's own world would say False (a stub), the isolated world says True"""
    def __init__(self, answers): self.calls = []; self.answers = list(answers)
    def send(self, method, **p):
        self.calls.append((method, p))
        if method == 'Page.getFrameTree': return {'frameTree': {'frame': {'id': 'F1'}}}
        if method == 'Page.createIsolatedWorld': return {'executionContextId': 77}
        if method == 'Runtime.evaluate':
            if p.get('contextId') == 77: return {'result': {'value': self.answers.pop(0) if self.answers else True}}
            return {'result': {'value': False}}
        return {}
    def eval(self, expr, await_promise=False):
        self.calls.append(('eval', {'expr': expr})); return False
f = Fake([True])
got = _cdp._mouse_state(f)
iso = [c for c in f.calls if c[0] == 'Runtime.evaluate' and c[1].get('contextId') == 77]
print('ISOLATED' if (got is True and iso and not [c for c in f.calls if c[0] == 'eval']) else 'MAINWORLD got=%r calls=%r' % (got, [c[0] for c in f.calls]))
g = Fake([False, False, True])
print('CONFIRM' if getattr(_cdp, '_confirm_mouse', None) and _cdp._confirm_mouse(g, 2.0) is True else 'NOCONFIRM')
h = Fake([False] * 100)
print('GIVESUP' if getattr(_cdp, '_confirm_mouse', None) and _cdp._confirm_mouse(h, 0.3) is False else 'NOGIVEUP')
PY
)"
printf '%s' "$v" | grep -q '^ISOLATED' && ok "_mouse_state reads an isolated world — a page stub (False in the page's world) cannot answer for the browser" || bad "_mouse_state: $v"
printf '%s' "$v" | grep -q '^CONFIRM' && printf '%s' "$v" | grep -q '^GIVESUP' && ok "_confirm_mouse waits for the mouse to come back, and gives up (False) when it does not" || bad "_confirm_mouse: $v"
awk '/_confirm_mouse\(cdp\)/{c=NR} /w.__fmInputErr=%s;w.__fmInputDone=%s/{d=NR} END{exit !(c && d && c < d)}' tests/_cdp.py && ok "…and a real-input batch is answered only after it (the line order in tests/_cdp.py)" || bad "the batch is answered before the mouse is confirmed"

echo "── the driver says when the app's text was measured in another font than the Mac's (review minor) ──"
v="$(python3 - <<'PY' 2>&1
import sys, json
sys.path.insert(0, 'tests'); sys.dont_write_bytecode = True
import _cdp, _platform
if not hasattr(_cdp, '_font_parity'): print('NOFONT'); sys.exit()
class Fake:
    def __init__(self, ans): self.ans = ans
    def eval(self, expr, await_promise=False): return json.dumps(self.ans)
_platform.MAC_FONT = {"resolved": "-apple-system", "width": 400.0}
a = _cdp._font_parity(Fake({"stack": "x", "resolved": "-apple-system", "width": 400.2}))
b = _cdp._font_parity(Fake({"stack": "x", "resolved": "DejaVu Sans", "width": 452.1}))
c = _cdp._font_parity(Fake({"stack": "x", "resolved": "-apple-system", "width": 409.0}))
print('SAME' if a["same"] is True else 'A=%r' % a)
print('DIFF' if b["same"] is False and c["same"] is False else 'B=%r C=%r' % (b, c))
PY
)"
printf '%s' "$v" | grep -q '^SAME' && printf '%s' "$v" | grep -q '^DIFF' && ok "_font_parity: the Mac's font within 0.5 px is the same; another font, or 9 px wider, is not" || bad "_font_parity: $v"
l="$(. tools/_testfloor.sh; font_report '{"ok": true, "fontParity": {"resolved": "DejaVu Sans", "width": 452.1, "same": false, "mac": {"resolved": "-apple-system", "width": 400}}}' phone)"
case "$l" in *"FONT (phone pass)"*"DejaVu Sans"*"-apple-system"*) ok "ship.sh's font_report says it, naming both fonts";; *) bad "font_report: [$l]";; esac
l="$(. tools/_testfloor.sh; font_report '{"ok": true, "fontParity": {"resolved": "-apple-system", "width": 400, "same": true}}' phone)"
[ -z "$l" ] && ok "…and says nothing when the font is the Mac's" || bad "font_report on the same font: [$l]"
grep -q 'font_report "$OUT" desktop' tools/ship.sh && grep -q 'font_report "$POUT" phone' tools/ship.sh && ok "ship.sh reports it after both passes" || bad "ship.sh does not call font_report after both passes"
python3 -c 'import sys; sys.path.insert(0, "tests"); import _platform as P; sys.exit(0 if P.MAC_FONT.get("width") and P.MAC_FONT.get("resolved") else 1)' \
  && ok "the Mac's own measurement is recorded (tests/_platform.py MAC_FONT) — without it the check could never say 'different'" || bad "MAC_FONT has no width: the font check is inert"

echo "── tools/.suite-seconds is per machine: each keeps its own line, a new machine takes the largest known (#1071) ──"
SS="$TMP/ss"; mkdir -p "$SS/tools"
ss() { ( cd "$SS" && FM_MACHINE_ID="$1" bash -c '. "$0/tools/_platform.sh"; . "$0/tools/_testfloor.sh"; '"$2" "$REPO" ); }
printf 'mac-a 2697\npc-b 2905\n' > "$SS/tools/.suite-seconds"
[ "$(ss mac-a 'suite_seconds_for')" = 2697 ] && [ "$(ss pc-b 'suite_seconds_for')" = 2905 ] && ok "each machine reads its own pass (mac-a 2697, pc-b 2905)" || bad "per-machine read: mac-a=$(ss mac-a suite_seconds_for) pc-b=$(ss pc-b suite_seconds_for)"
[ "$(ss new-c 'suite_seconds_for')" = 2905 ] && ok "a machine with no line takes the largest known (2905)" || bad "missing key: $(ss new-c suite_seconds_for)"
[ "$(ss mac-a 'suite_timeout')" = 4315 ] && [ "$(ss new-c 'suite_timeout')" = 4648 ] && ok "the cap: 1.6 × its own (mac-a 4315 s), 1.6 × the largest for a new machine (4648 s)" || bad "caps: mac-a=$(ss mac-a suite_timeout) new-c=$(ss new-c suite_timeout)"
ss pc-b 'suite_seconds_record 3010' >/dev/null
[ "$(cat "$SS/tools/.suite-seconds")" = "$(printf 'mac-a 2697\npc-b 3010')" ] && ok "a green pass on pc-b rewrites pc-b's line only (mac-a's 2697 kept)" || bad "record: $(tr '\n' '|' < "$SS/tools/.suite-seconds")"
printf '2697\n' > "$SS/tools/.suite-seconds"
[ "$(ss pc-b 'suite_seconds_for')" = 2697 ] && ok "the old one-number file still reads (2697 for any machine)" || bad "legacy read: $(ss pc-b suite_seconds_for)"
ss mac-a 'suite_seconds_record 2700' >/dev/null
[ "$(cat "$SS/tools/.suite-seconds")" = "mac-a 2700" ] && ok "…and the first pass recorded turns it into a machine's line" || bad "legacy record: $(tr '\n' '|' < "$SS/tools/.suite-seconds")"
v="$(ss mac-a 'suite_seconds_record notanumber' 2>&1)"; [ "$(cat "$SS/tools/.suite-seconds")" = "mac-a 2700" ] && ok "a non-number is refused and the file is untouched" || bad "bad record: $v"
grep -q 'suite_seconds_record "$_suite_secs"' tools/ship.sh && grep -q '_last_suite="$(suite_seconds_for)"' tools/ship.sh && ok "ship.sh reads and writes it through these (mutate.sh takes suite_timeout)" || bad "ship.sh still reads or writes tools/.suite-seconds as one number"
[ "$(awk 'NF >= 2' tools/.suite-seconds | wc -l | tr -d ' ')" -ge 1 ] && ok "the repo's tools/.suite-seconds is in the per-machine format: $(tr '\n' ' ' < tools/.suite-seconds)" || bad "tools/.suite-seconds is still one bare number"

echo "── the feature gate: a release that changes what a NOT RUN test proves refuses unless it RAN here — AAC, QR, touch, baselines, any other (#1071) ──"
fg() { printf '%b' "$3" | python3 tools/_shipgates.py feature-gate --files "$1" --diff-file "$2" 2>&1; }
printf 'diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +1 @@\n-var a = 1;\n+var a = 2; // the Scan QR button\n' > "$TMP/qr.diff"
printf 'diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +1 @@\n-var a = 1;\n+var a = 2; // the presence dots\n' > "$TMP/noqr.diff"
: > "$TMP/empty.diff"
AAC='215 a test\tneeds an AAC audio encoder (AudioEncoder mp4a.40.2) — this browser has none\n'
BD='921 S8 a test\tneeds a working BarcodeDetector (qr_code) — this browser has no BarcodeDetector\n'
v="$(fg js/exporter.js "$TMP/empty.diff" "$AAC")"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'AAC export audio (js/exporter.js)' && ok "js/exporter.js changed + an AAC test NOT RUN → refused, naming both" || bad "exporter + AAC not run: rc=$rc $v"
v="$(fg js/audio-fx.js "$TMP/empty.diff" "$AAC")"; rc=$?; [ "$rc" = 1 ] && ok "js/audio-*.js counts too" || bad "audio-fx + AAC not run: rc=$rc $v"
v="$(fg js/exporter.js "$TMP/empty.diff" '')"; rc=$?; [ "$rc" = 0 ] && ok "control: js/exporter.js changed, every test ran → passes" || bad "exporter, all ran: rc=$rc $v"
v="$(fg js/timeline.js "$TMP/empty.diff" "$AAC")"; rc=$?; [ "$rc" = 0 ] && ok "control: an unrelated file + AAC NOT RUN → passes (listed, not refused)" || bad "unrelated + AAC: rc=$rc $v"
v="$(fg js/collab-ui.js "$TMP/qr.diff" "$BD")"; rc=$?; [ "$rc" = 1 ] && ok "js/collab-ui.js lines about QR + a QR test NOT RUN → refused" || bad "collab-ui qr: rc=$rc $v"
v="$(fg js/collab-ui.js "$TMP/noqr.diff" "$BD")"; rc=$?; [ "$rc" = 0 ] && ok "js/collab-ui.js lines about something else → passes" || bad "collab-ui other: rc=$rc $v"
v="$(fg js/collab-qr.js "$TMP/empty.diff" "$BD")"; rc=$?; [ "$rc" = 1 ] && ok "js/collab-qr.js (all of it) + a QR test NOT RUN → refused" || bad "collab-qr: rc=$rc $v"
# the words are WORDS (11 Oct): v17.38 was refused for "FM.collab.othersCanEdit" — "otherSCANedit" — and touches no QR at all
for line in 'its one reader is FM.collab.othersCanEdit' 'const canScroll = true; // a scrollbar' 'the IQR of the times'; do
  printf 'diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +1 @@\n-var a = 1;\n+%s\n' "$line" > "$TMP/fp.diff"
  v="$(fg js/collab-ui.js "$TMP/fp.diff" "$BD")"; rc=$?; [ "$rc" = 0 ] && ok "control: “$line” is not about QR → passes" || bad "false positive on “$line”: rc=$rc $v"
done
for line in 'showQR(link);' 'scanQR()' 'const d = new BarcodeDetector({ formats: [x] });' 'jsQR(img.data, w, h)' 'el.dataset.qr = 1' 'fm_qr_size' 'scanning = true'; do
  printf 'diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +1 @@\n-var a = 1;\n+%s\n' "$line" > "$TMP/tp.diff"
  v="$(fg js/collab-ui.js "$TMP/tp.diff" "$BD")"; rc=$?; [ "$rc" = 1 ] && ok "“$line” is about QR → refused" || bad "missed a QR line “$line”: rc=$rc $v"
done
# ONE EXACT LINE THAT IS NOT QR CODE (25 Nov, v18.53): the Friends block's hint sentence says "a QR", and taking it away refused the
# release. FEATURES lists it by its whole text ("not_code"); a word of it changed, or a real QR line beside it, still refuses.
HINT="    body.appendChild(el('div', 'cs-fr-hint', 'You’ll get a link, a QR and a short code to send. Nothing’s shared until you tap Start sharing.'));"
printf 'diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +0,0 @@\n-%s\n' "$HINT" > "$TMP/hint.diff"
v="$(fg js/collab-ui.js "$TMP/hint.diff" "$BD")"; rc=$?; [ "$rc" = 0 ] && ok "the Friends block's removed hint sentence (it says a QR) is listed as not QR code → passes" || bad "the listed hint line was counted as QR code: rc=$rc $v"
printf 'diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +1 @@\n-%s\n+showQR(link);\n' "$HINT" > "$TMP/hint2.diff"
v="$(fg js/collab-ui.js "$TMP/hint2.diff" "$BD")"; rc=$?; [ "$rc" = 1 ] && ok "…beside a real QR line it is still refused" || bad "the listed line hid a real QR change: rc=$rc $v"
printf 'diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +0,0 @@\n-%s\n' "${HINT/a QR and/a QR code and}" > "$TMP/hint3.diff"
v="$(fg js/collab-ui.js "$TMP/hint3.diff" "$BD")"; rc=$?; [ "$rc" = 1 ] && ok "…and with one word changed it is not the listed line → refused" || bad "a line that only resembles the listed one passed: rc=$rc $v"
# …AND EVERY OTHER LINE LISTED SO (16 Dec, #1382, with his yes of 15 Dec): Share live's QR box, which v18.83 held back, comes back
# with its drawing and its label, three comments, and three sentences about QR, old and new. Each line listed passes by its whole
# text, and is refused beside a real QR line or with more in it.
_fgmiss=""; _fgn=0
while IFS= read -r line; do
  [ -n "$line" ] || continue; _fgn=$((_fgn + 1)); H='diff --git a/js/collab-ui.js b/js/collab-ui.js\n--- a/js/collab-ui.js\n+++ b/js/collab-ui.js\n@@ -1 +1 @@\n'
  { printf "$H"; printf -- '-var a = 1;\n+  %s\n' "$line"; } > "$TMP/nc1.diff"
  { printf "$H"; printf -- '-  %s\n+showQR(link);\n' "$line"; } > "$TMP/nc2.diff"
  { printf "$H"; printf -- '-var a = 1;\n+  %s and more\n' "$line"; } > "$TMP/nc3.diff"
  fg js/collab-ui.js "$TMP/nc1.diff" "$BD" > /dev/null; [ $? = 0 ] || _fgmiss="$_fgmiss [counted as QR code: ${line:0:60}]"
  fg js/collab-ui.js "$TMP/nc2.diff" "$BD" > /dev/null; [ $? = 1 ] || _fgmiss="$_fgmiss [hid a real QR change: ${line:0:60}]"
  fg js/collab-ui.js "$TMP/nc3.diff" "$BD" > /dev/null; [ $? = 1 ] || _fgmiss="$_fgmiss [passed with more in it: ${line:0:60}]"
done < <(python3 -c 'import sys; sys.dont_write_bytecode = True; sys.path.insert(0, "tools"); import _shipgates as g; [print(l) for f in g.FEATURES for l in f.get("not_code", {}).get("js/collab-ui.js", [])]')
[ "$_fgn" -ge 12 ] && [ -z "$_fgmiss" ] && ok "all $_fgn whole lines listed as not QR code pass by themselves, and none passes beside a real QR line or with more in it" || bad "the lines listed as not QR code ($_fgn):$_fgmiss"
v="$(fg js/exporter.js "$TMP/empty.diff" '?\tthe driver result carries no NOT RUN list\n')"; rc=$?; [ "$rc" = 1 ] && ok "an unknown NOT RUN list ('?') counts against the release — unknown is not 'ran'" || bad "unknown list: rc=$rc $v"
# THE TWO REASONS THE GATE DID NOT KNOW (6 Oct, the port audit, MAJOR). Off the Mac ~80 real-finger tests say NOT RUN for want
# of touch emulation and 22 pinned tests for want of a baseline — and what they prove is the whole app, not one file. They
# were listed and the release went on, so a phone-touch or pinned-render regression shipped from WSL. Any of them, and any
# reason this gate has no narrower map for, now refuses a release that changes shipped source.
TOUCH='924 a real finger dragging a LAYER\tneeds real touch emulation (a finger with the phone media state: pointer coarse, hover none, 5 touch points) — Linux headless Chrome\n'
NOBASE='482 a picture\tno baseline recorded for linux (run tools/record-baselines.sh) — x holds pictures or samples recorded on the Mac\n'
PART='482 another picture\tthe linux baseline for y is incomplete (1 of 9 keys missing, e.g. k) — run tools/record-baselines.sh\n'
NOCASE='986 a blur\tthe linux baseline for z has no case c — run tools/record-baselines.sh\n'
v="$(fg js/timeline.js,styles.css,js/compositor.js "$TMP/empty.diff" "$TOUCH$NOBASE$PART")"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'touch' && printf '%s' "$v" | grep -q 'baseline' && ok "the audit's own case: js/timeline.js, styles.css, js/compositor.js + touch and baseline NOT RUN → refused, naming both" || bad "the audit's case passed the gate: rc=$rc [$v]"
_fgmiss=""
for f in js/timeline.js styles.css index.html theme-glass.css sw.js manifest.json vendor/mp4-muxer.js; do
  v="$(fg "$f" "$TMP/empty.diff" "$TOUCH")"; [ $? = 1 ] || _fgmiss="$_fgmiss $f"
done
[ -z "$_fgmiss" ] && ok "a touch NOT RUN refuses a change to ANY shipped file (js/, styles.css, theme-glass.css, index.html, sw.js, manifest.json, vendor/)" || bad "a touch NOT RUN let these through:$_fgmiss"
_fgmiss=""
for r in "$NOBASE" "$PART" "$NOCASE"; do v="$(fg js/effects.js "$TMP/empty.diff" "$r")"; [ $? = 1 ] || _fgmiss="$_fgmiss [$(printf '%b' "$r" | cut -f2 | cut -c1-40)]"; done
[ -z "$_fgmiss" ] && ok "every baseline reason (none recorded, incomplete, a missing case) refuses a js/ change" || bad "a baseline NOT RUN let js/effects.js through:$_fgmiss"
v="$(fg js/app.js "$TMP/empty.diff" '999 a test\tneeds a gamepad — this browser has none\n')"; rc=$?
[ "$rc" = 1 ] && ok "a reason the gate has no map for refuses any shipped change (fail-safe: a renamed reason cannot slip past)" || bad "an unmapped NOT RUN reason passed the gate: rc=$rc $v"
# THE PHONE-SPEED BUDGETS (8 Oct, v17.26's eleventh ship — green everywhere, then refused for a CSS edit because 921 S8's
# "too slow to stand in for the phone" had no map): it times collab code only, so collab/history changes refuse and others do not
SLOW='921 S8 a 500-layer project under a 4× CPU throttle\tthis machine is too slow to stand in for the phone these budgets mean: its speed benchmark took 9.90 ms against 3.6\n'
_fgmiss=""
for f in js/collab-session.js js/collab-diff.js js/collab-core.js js/collab-bridge.js js/history.js; do v="$(fg "$f" "$TMP/empty.diff" "$SLOW")"; [ $? = 1 ] || _fgmiss="$_fgmiss $f"; done
[ -z "$_fgmiss" ] && ok "the S8 speed test NOT RUN refuses a change to the code it times (js/collab-*.js, js/history.js)" || bad "an S8 NOT RUN let these through:$_fgmiss"
v="$(fg styles.css,js/timeline.js "$TMP/empty.diff" "$SLOW")"; rc=$?
[ "$rc" = 0 ] && ok "…and does not refuse a change it cannot see (styles.css, js/timeline.js): listed, not refused" || bad "an S8 NOT RUN refused a CSS/timeline change: rc=$rc $v"
v="$(fg styles.css,js/collab-core.js "$TMP/empty.diff" "$SLOW")"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'collab-core' && ok "…but a collab file beside an unrelated one still refuses, naming it" || bad "collab beside CSS passed: rc=$rc $v"
# A RELEASE'S OWN VERSION LABEL IS NOT CODE (7 Oct): every release bumps index.html's label and ?v= busters, so read literally
# the touch and baseline NOT RUN lines — permanent on Linux — would refuse EVERY release from the laptop, v17.24 included.
printf 'diff --git a/index.html b/index.html\n--- a/index.html\n+++ b/index.html\n@@ -1,2 +1,2 @@\n-<span class="ver" title="t">v17.23</span>\n+<span class="ver" title="t">v17.24</span>\n-<script src="js/app.js?v=468"></script>\n+<script src="js/app.js?v=469"></script>\n' > "$TMP/label.diff"
printf 'diff --git a/index.html b/index.html\n--- a/index.html\n+++ b/index.html\n@@ -1,2 +1,2 @@\n-<span class="ver" title="t">v17.23</span>\n+<span class="ver" title="t">v17.24</span>\n-<p>Projects</p>\n+<p>Your projects</p>\n' > "$TMP/realhtml.diff"
v="$(fg index.html,tools/ship.sh "$TMP/label.diff" "$TOUCH$NOBASE")"; rc=$?
[ "$rc" = 0 ] && ok "index.html changed only in its version label and a ?v= buster, with touch and baseline NOT RUN → passes (a label is not code)" || bad "a label-only index.html was refused as app code: rc=$rc $v"
v="$(fg index.html,tools/ship.sh "$TMP/realhtml.diff" "$TOUCH$NOBASE")"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'index.html' && ok "control: the label PLUS a real index.html change, with touch NOT RUN → refused, naming index.html" || bad "a real index.html change passed with touch NOT RUN: rc=$rc $v"
v="$(fg index.html,js/app.js "$TMP/label.diff" "$TOUCH")"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'js/app.js' && ok "control: a label-only index.html does not excuse a js/app.js change beside it" || bad "js/app.js passed beside a label-only index.html: rc=$rc $v"
v="$(fg tests/tests.js,tools/ship.sh,REQUESTS.md,tests/baselines.json "$TMP/empty.diff" "$TOUCH$NOBASE")"; rc=$?
[ "$rc" = 0 ] && ok "control: touch and baseline NOT RUN with only tests, tools and notes changed → passes (listed, not refused)" || bad "a tests/tools-only release was refused for a touch NOT RUN: rc=$rc $v"
python3 - "$REPO" <<'PY' && ok "the gate's named reasons are the ones tests/tests.js and tests/_cdp.py actually write" || bad "a NOT RUN reason in tests.js or _cdp.py no longer starts the way tools/_shipgates.py expects (it would fall to the catch-all)"
import sys, re
sys.path.insert(0, sys.argv[1] + '/tools'); import _shipgates as G
src = open(sys.argv[1] + '/tests/tests.js', encoding='utf-8').read(); drv = open(sys.argv[1] + '/tests/_cdp.py', encoding='utf-8').read()
want = {"needs real touch emulation (a finger": "touch", "needs an AAC audio encoder (AudioEncoder": "AAC", "needs a working BarcodeDetector (qr_code)": "QR",
        "no baseline recorded for linux (run": "baseline", "the linux baseline for \"x\" is incomplete": "baseline", "the linux baseline for \"x\" has no case": "baseline",
        "this machine is too slow to stand in for the phone these budgets mean": "speed"}
lits = ["notRunHere('needs real touch emulation (a finger", "'needs an AAC audio encoder (AudioEncoder", "'needs a working BarcodeDetector (qr_code)",
        "notRunHere('no baseline recorded for ' + FM_OS", "notRunHere('the ' + FM_OS + ' baseline for \"' + name + '\" is incomplete", "notRunHere('the ' + FM_OS + ' baseline for \"' + name + '\" has no case",
        "notRunHere('this machine is too slow to stand in for the phone these budgets mean"]
missing = [l for l in lits if l not in src] + ([] if '"NOTRUN: needs real touch emulation' in drv else ['_cdp.py NOTRUN: needs real touch emulation'])
wrong = [(r, k, G.claimed_by(r)) for r, k in want.items() if k not in (G.claimed_by(r) or '')]
if missing or wrong: print("   missing literals:", missing, "| claimed wrongly:", wrong); sys.exit(1)
PY
awk '/_shipgates.py feature-gate/{f=NR} /^ship_phase push/{p=NR} END{exit !(f && p && f < p)}' tools/ship.sh && ok "ship.sh asks it after the suite passes, before the commit" || bad "ship.sh does not run the feature gate before the push"
# …and ASKED EARLY for the two features no pass here can ever run (11 Oct): AAC and QR only — never a finger test's NOT RUN
TOUCHNR='690 a test\tneeds real touch emulation (a finger with the phone media state)\n'
fge() { printf '%b' "$3" | python3 tools/_shipgates.py feature-gate --early --files "$1" --diff-file "$2" 2>&1; }
v="$(fge js/exporter.js "$TMP/empty.diff" "$AAC")"; rc=$?; [ "$rc" = 1 ] && ok "early: js/exporter.js + an AAC test this machine never runs → refused before any suite" || bad "early AAC: rc=$rc $v"
v="$(fge js/collab-qr.js "$TMP/empty.diff" "$BD")"; rc=$?; [ "$rc" = 1 ] && ok "early: js/collab-qr.js + a QR test → refused before any suite" || bad "early QR: rc=$rc $v"
v="$(fge js/app.js "$TMP/empty.diff" "$TOUCHNR")"; rc=$?; [ "$rc" = 0 ] && ok "early: a finger test's NOT RUN never refuses early (the finger pass clears it later)" || bad "early touch refused: rc=$rc $v"
v="$(fge js/timeline.js "$TMP/empty.diff" "$AAC$BD")"; rc=$?; [ "$rc" = 0 ] && ok "early: control — a release touching neither feature passes" || bad "early unrelated: rc=$rc $v"
awk '/feature-gate --early/{e=NR} /^ship_phase prove/{p=NR} END{exit !(e && p && e < p)}' tools/ship.sh && ok "ship.sh asks the early gate before the proof and the suites" || bad "ship.sh does not ask the early feature gate before the suites"

echo "── tools/record-baselines.sh refuses where a recording would be wrong (#1071) ──"
out="$(PATH="$(shim_os Darwin):$PATH" tools/record-baselines.sh 2>&1)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | grep -q "this is the Mac" && ok "on the Mac: refused (its baselines ARE the literals in tests.js)" || bad "record on the Mac: rc=$rc $out"
out="$(tools/record-baselines.sh --fake-os linux 2>&1)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | grep -q 'never into the tracked tests/baselines.json' && ok "a fake OS may never write the tracked file" || bad "fake into tracked: rc=$rc $out"
out="$(tools/record-baselines.sh --fake-os linux --file ../x.json 2>&1)"; rc=$?
[ "$rc" = 2 ] && ok "--file must be a plain name under tests/" || bad "--file path: rc=$rc $out"
python3 -c 'import json,sys; d=json.load(open("tests/baselines.json")); sys.exit(0 if isinstance(d, dict) and "_about" in d and "macos" not in d else 1)' && ok "tests/baselines.json is tracked, valid, and holds no 'macos' section (the Mac's are the literals)" || bad "tests/baselines.json is missing, not JSON, or holds a macos section"

echo "── a baseline is recorded from a RELEASED commit as committed, never the working tree — and ships alone (6 Oct, the port audit, MAJOR) ──"
# A recording blesses whatever the served tree draws: pinSame() stores it and says yes, pinTol() says Infinity. It served the
# WORKING TREE, stamped it with HEAD's hash, and nothing checked HEAD was released — so a render regression in the tree could
# be written as this OS's baseline and then "proven" against itself. A fixture repo with a local 'ssh' remote; the stub
# driver reads js/probe.js from the server it was pointed at and records THAT as the pinned value, so the recording says
# which tree was served. (A stub Chrome: nothing here launches a browser.)
BR="$TMP/brec"; mkdir -p "$BR/tools" "$BR/tests" "$BR/js"
cp tools/record-baselines.sh tools/_platform.sh tools/serve.sh "$BR/tools/"
cat > "$BR/tests/_cdp.py" <<'STUB'
#!/usr/bin/env python3
# STUB driver: records what the served js/probe.js says; a proof run passes only if the served tree carries the recording
import json, sys, urllib.request, urllib.parse
a = sys.argv[1:]
url = a[a.index('--url') + 1]; u = urllib.parse.urlparse(url); q = urllib.parse.parse_qs(u.query)
base = '%s://%s' % (u.scheme, u.netloc)
get = lambda p: urllib.request.urlopen(base + p).read().decode()
ok = {"ok": True, "summary": "Regression 1/1 ✓ FILTERED", "failures": [], "notRun": [], "browser": "stub"}
if '--record-baselines' in a:
    open(a[a.index('--record-baselines') + 1], 'w').write(json.dumps({"os": "linux", "tables": {"t / probe": {"v": get('/js/probe.js').strip()}}, "tols": {}, "incomplete": [], "tests": ["t"]}))
    print(json.dumps(ok)); sys.exit(0)
f = (q.get('fmbaselines') or ['baselines.json'])[0]
try: rec = json.loads(get('/tests/' + f)).get('linux', {}).get('tables', {}).get('t / probe', {}).get('v')
except Exception as e: rec = None
want = get('/js/probe.js').strip()
if rec != want: print(json.dumps({"ok": False, "summary": "Regression 0/1", "failures": ["FAIL stub: served probe %r, served recording %r" % (want, rec)], "notRun": []})); sys.exit(1)
print(json.dumps(ok))
STUB
( cd "$BR" && git init -q . && git config user.email t@t && git config user.name t && git checkout -q -b main 2>/dev/null
  echo 'RELEASED' > js/probe.js; printf '{"_about": "fixture"}\n' > tests/baselines.json; printf '<html></html>\n' > index.html
  mkdir -p tests && printf '<html></html>\n' > tests/run.html
  git add -A && git commit -q -m released && git init -q --bare "$TMP/brec-remote.git" && git remote add ssh "$TMP/brec-remote.git" && git push -q ssh main 2>/dev/null && git fetch -q ssh )
printf '#!/bin/sh\nexit 0\n' > "$TMP/brec-chrome"; chmod +x "$TMP/brec-chrome"
brec() { ( cd "$BR" && PATH="$(shim_os Linux):$PATH" FM_CHROME="$TMP/brec-chrome" tools/record-baselines.sh "$@" 2>&1 ); }
echo 'WORKING-TREE EDIT' > "$BR/js/probe.js"   # uncommitted: a recording must not see it
out="$(brec)"; rc=$?
got="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("linux", {}).get("tables", {}).get("t / probe", {}).get("v"))' "$BR/tests/baselines.json" 2>/dev/null)"
[ "$rc" = 0 ] && [ "$got" = RELEASED ] && ok "a dirty working tree: the recording is HEAD's committed js/probe.js ('RELEASED'), not the edit" || bad "the recording read the working tree (or did not run): rc=$rc recorded=[$got] — $(printf '%s' "$out" | tail -3 | tr '\n' ' ')"
stamp="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("linux", {}).get("commit"))' "$BR/tests/baselines.json" 2>/dev/null)"
[ -n "$stamp" ] && [ "$stamp" = "$(cd "$BR" && git rev-parse --short HEAD)" ] && ok "…stamped with HEAD's hash, which now describes exactly what was recorded" || bad "the recording's commit stamp is [$stamp]"
( cd "$BR" && git checkout -q -- tests/baselines.json && echo 'UNRELEASED' > js/probe.js && git commit -q -am 'not pushed' )
out="$(brec)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | grep -q 'not a released commit' && ( cd "$BR" && git diff --quiet HEAD -- tests/baselines.json ) && ok "HEAD not in ssh/main: refused (exit 2), tests/baselines.json untouched" || bad "an unreleased HEAD was recorded into the tracked file: rc=$rc — $(printf '%s' "$out" | tail -2 | tr '\n' ' ')"
out="$(brec --fake-os linux --file proof.json)"; rc=$?
[ "$rc" = 0 ] && ok "control: a PROOF file (never the tracked one) may be recorded from an unreleased HEAD — and still from HEAD as committed" || bad "a proof recording on an unreleased HEAD failed: rc=$rc — $(printf '%s' "$out" | tail -2 | tr '\n' ' ')"

echo "── ship.sh refuses tests/baselines.json beside shipped source, or recorded on an unreleased commit (6 Oct, the port audit, MAJOR) ──"
bg() { ( cd "$BR" && python3 "$REPO/tools/_shipgates.py" baseline-gate 2>&1 ); }
( cd "$BR" && git reset -q --hard ssh/main )
REL="$(cd "$BR" && git rev-parse --short HEAD)"
setsec() { python3 - "$BR/tests/baselines.json" "$1" <<'PY'
import json, sys
d = json.load(open(sys.argv[1])); d["linux"] = {"commit": sys.argv[2], "tables": {"t / probe": {"v": "x"}}, "tols": {}, "tests": ["t"]}
json.dump(d, open(sys.argv[1], "w"))
PY
}
setsec "$REL"; v="$(bg)"; rc=$?
[ "$rc" = 0 ] && ok "control: baselines.json alone, recorded on a released commit → passes" || bad "a lone, released recording was refused: rc=$rc $v"
echo 'var x = 1;' > "$BR/js/app.js"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'js/app.js' && ok "baselines.json + js/app.js in one release → refused, naming the source file" || bad "baselines.json beside shipped source passed: rc=$rc $v"
rm -f "$BR/js/app.js"; echo 'body{}' > "$BR/styles.css"; ( cd "$BR" && git add styles.css ); v="$(bg)"; rc=$?
[ "$rc" = 1 ] && ok "…and beside styles.css (staged) too" || bad "baselines.json beside styles.css passed: rc=$rc $v"
( cd "$BR" && git rm -q --cached styles.css && rm -f styles.css )
UNREL="$(cd "$BR" && git commit -q --allow-empty -m 'local only' && git rev-parse --short HEAD)"; ( cd "$BR" && git reset -q --soft HEAD~1 )
setsec "$UNREL"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'not a released commit' && ok "a changed section recorded on a commit that is not in ssh/main → refused" || bad "an unreleased recording passed: rc=$rc $v"
setsec ""; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && ok "…and one that names no commit at all" || bad "a section with no commit passed: rc=$rc $v"
( cd "$BR" && git checkout -q -- tests/baselines.json ); echo 'var x = 2;' > "$BR/js/app.js"; v="$(bg)"; rc=$?
[ "$rc" = 0 ] && ok "control: shipped source with baselines.json unchanged → this gate has nothing to say" || bad "a source-only release was refused by the baseline gate: rc=$rc $v"
rm -f "$BR/js/app.js"
# THE FILE ARRIVING, OR ONLY ITS NOTE CHANGING, IS NOT A RECORDING (7 Oct, v17.24 refused): v17.24 created tests/baselines.json
# holding only "_about" — no OS section, nothing recorded — and the gate refused it for sitting beside index.html. "Ships alone"
# is about a RECORDING; a file with no section changed blesses nothing.
python3 - "$BR/tests/baselines.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1])); d["_about"] = "the note, reworded"; json.dump(d, open(sys.argv[1], "w"))
PY
echo 'var x = 3;' > "$BR/js/app.js"; v="$(bg)"; rc=$?
[ "$rc" = 0 ] && ok "only the file's note changed, beside js/app.js → passes (no OS section changed: nothing was recorded)" || bad "a note-only change was refused as a recording: rc=$rc $v"
rm -f "$BR/js/app.js"; ( cd "$BR" && git checkout -q -- tests/baselines.json )
# A VERSION LABEL OR A ?v= BUSTER IS NOT CODE THAT DRAWS: every release bumps index.html's label, so "ships alone" read
# literally could never ship a recording at all. A label- or buster-only index.html counts as no shipped source here.
( cd "$BR" && printf '<span class="ver">v1.0</span>\n<script src="js/a.js?v=3"></script>\n<p>hello</p>\n' > index.html && git add index.html && git commit -q -m 'index' )
setsec "$REL"; printf '<span class="ver">v1.1</span>\n<script src="js/a.js?v=4"></script>\n<p>hello</p>\n' > "$BR/index.html"; v="$(bg)"; rc=$?
[ "$rc" = 0 ] && ok "a released recording beside an index.html that changes only its label and a ?v= → passes" || bad "a label-only index.html blocked a recording: rc=$rc $v"
printf '<span class="ver">v1.1</span>\n<script src="js/a.js?v=4"></script>\n<p>hello, changed</p>\n' > "$BR/index.html"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$v" | grep -q 'index.html' && ok "control: the same recording beside a REAL index.html change → refused, naming index.html" || bad "a real index.html change beside a recording passed: rc=$rc $v"
( cd "$BR" && git reset -q --hard ssh/main )
echo "── RE-PINS: a recording rides beside the code that moves it only when the POLISH line names its tests, on exactly this tree (14 Oct, #1151/#1152) ──"
# #1110 moved a picture the Mac pinned, and off the Mac nothing could ship it: a recording came only from a released commit and
# shipped alone, while the feature gate refused the release whose pinned test had no baseline. The declared way through:
# RE-PINS: "<title>" because <why> in the POLISH line, tools/record-baselines.sh --candidate on the tree being shipped, and
# the baseline gate accepting exactly that — the named tests, this tree's hash, and nothing named that did not move.
cp tools/_shipgates.py "$BR/tools/"
plog() { printf '# log\n- v1 — %s\n' "$1" > "$BR/POLISH-LOG.md"; }
chash() { ( cd "$BR" && python3 "$REPO/tools/_shipgates.py" candidate-hash ); }
candsec() { python3 - "$BR/tests/baselines.json" "$@" <<'PY'
import json, sys
f, cand = sys.argv[1:3]; keys = sys.argv[3:]
d = json.load(open(f))
d["linux"] = {"commit": "abc1234", "candidate": cand, "tables": dict((k, {"v": "MOVED"}) for k in keys), "tols": {}, "tests": ["t"]}
json.dump(d, open(f, "w"))
PY
}
echo 'var moved = 1;' > "$BR/js/app.js"
plog 'RE-PINS: "t" because the probe draws a new picture on purpose'
candsec "$(chash)" "t / probe"; v="$(bg)"; rc=$?
[ "$rc" = 0 ] && ok "RE-PINS names \"t\", only its table moved, recorded on THIS tree, beside js/app.js → passes" || bad "a declared candidate re-pin was refused: rc=$rc $v"
candsec "0123456789abcdef01234567" "t / probe"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && grep -q 'not the tree being shipped' <<<"$v" && ok "…recorded on some OTHER tree (its hash is not this one's) → refused" || bad "a candidate from another tree passed: rc=$rc $v"
candsec "$(chash)" "t / probe" "u / other"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && grep -q 'moved too' <<<"$v" && grep -q 'u / other' <<<"$v" && ok "…a table of a test the line does NOT name moved too → refused, naming it" || bad "an undeclared moved table passed: rc=$rc $v"
plog 'RE-PINS: "t", "zzz" because the probe draws a new picture on purpose'
candsec "$(chash)" "t / probe"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && grep -q 'moves nothing' <<<"$v" && grep -q 'zzz' <<<"$v" && ok "…a named test whose tables did not move → refused (a re-pin that moves nothing is not one)" || bad "an idle RE-PINS name passed: rc=$rc $v"
plog 'no declaration here'
candsec "$(chash)" "t / probe"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && grep -q 'no RE-PINS' <<<"$v" && ok "a candidate recording with NO RE-PINS: line → refused" || bad "an undeclared candidate recording passed: rc=$rc $v"
plog 'RE-PINS: "t"'
v="$(bg)"; rc=$?
[ "$rc" = 1 ] && grep -q 'not why' <<<"$v" && ok "RE-PINS: with no \"because <why>\" → refused" || bad "a RE-PINS line without a reason passed: rc=$rc $v"
( cd "$BR" && git checkout -q -- tests/baselines.json ); rm -f "$BR/js/app.js"
echo 'CANDIDATE PROBE' > "$BR/js/probe.js"
plog 'RE-PINS: "t" because the probe draws a new picture on purpose'
out="$(brec --candidate)"; rc=$?
got="$(python3 -c 'import json,sys; s=json.load(open(sys.argv[1])).get("linux", {}); print(s.get("tables", {}).get("t / probe", {}).get("v"), s.get("candidate"))' "$BR/tests/baselines.json" 2>/dev/null)"
[ "$rc" = 0 ] && [ "$got" = "CANDIDATE PROBE $(chash)" ] && ok "--candidate records the WORKING TREE ('CANDIDATE PROBE', not HEAD's) and stamps this tree's hash" || bad "--candidate: rc=$rc recorded=[$got] want [CANDIDATE PROBE $(chash)] — $(printf '%s' "$out" | tail -3 | tr '\n' ' ')"
v="$(bg)"; rc=$?
[ "$rc" = 0 ] && ok "…and the baseline gate accepts exactly that recording beside the change that moved it" || bad "the gate refused --candidate's own recording: rc=$rc $v"
echo 'EDITED AFTER' > "$BR/js/probe.js"; v="$(bg)"; rc=$?
[ "$rc" = 1 ] && grep -q 'not the tree being shipped' <<<"$v" && ok "…an edit after the recording → refused (record again on a still tree)" || bad "an edit after --candidate passed the gate: rc=$rc $v"
plog 'no declaration here'; ( cd "$BR" && git checkout -q -- tests/baselines.json )
out="$(brec --candidate)"; rc=$?
[ "$rc" = 2 ] && grep -q 'no RE-PINS' <<<"$out" && ( cd "$BR" && git diff --quiet HEAD -- tests/baselines.json ) && ok "--candidate with no RE-PINS: line → refused (exit 2), nothing written" || bad "--candidate without a declaration: rc=$rc $(printf '%s' "$out" | tail -2 | tr '\n' ' ')"
out="$(brec --candidate --only t)"; rc=$?
[ "$rc" = 2 ] && ok "--candidate takes its tests from the line only (no --only)" || bad "--candidate --only ran: rc=$rc"
rm -f "$BR/POLISH-LOG.md"; ( cd "$BR" && git reset -q --hard ssh/main )
awk '/_shipgates.py baseline-gate/{f=NR} /^ship_phase prove/{p=NR} END{exit !(f && p && f < p)}' tools/ship.sh && ok "ship.sh asks it in the one-second gates, before the proof and the suites" || bad "ship.sh does not run the baseline gate before the proof step"

echo "── a suite's answer is searched with grep <<<, never printf | grep -q under pipefail (7 Oct, the first laptop ship) ──"
# The laptop's first two ships of v17.24 ran the whole desktop pass and were misread: the driver's answer was 58 KB (122 NOT RUN
# entries), `printf '%s' "$OUT" | grep -q 'FAIL'` found its match in the first block and exited, printf's next write took
# SIGPIPE, and under pipefail the line read FALSE — 5 of 5 times. The two reds read as "no verdict"; a GREEN pass would have
# read as not green too ('"ok": true' is at the top). Measured here, and then the form is refused in the four scripts that
# search a driver's answer.
# shaped like the driver's answer — indented JSON, "ok" on its own line at the top — because one 300 KB LINE does not show it:
# grep must read a whole line before it can match, so it never stops early (measured: exit 0)
BIG="$(python3 -c 'print("{\n \"ok\": true,\n \"summary\": \"Regression 1/1\",\n" + " \"notRun\": \"padding\",\n" * 15000 + " \"end\": 1\n}")')"
( set -o pipefail; printf '%s' "$BIG" | grep -q '"ok": true' ); rc=$?
[ "$rc" != 0 ] && ok "control: under pipefail, printf | grep -q on a 300 KB answer that HAS '\"ok\": true' reads false (exit $rc) — the hazard is real here" || bad "control: printf | grep -q did not fail on 300 KB (exit $rc), so this section cannot show the hazard"
( set -o pipefail; grep -q '"ok": true' <<<"$BIG" ); rc=$?
[ "$rc" = 0 ] && ok "grep -q … <<< reads the same 300 KB answer right (exit 0)" || bad "grep -q <<< on 300 KB: exit $rc"
hits="$(python3 - <<'PY'
import re
pat = re.compile(r"""(?:printf '%s(?:\\n)?'|echo) "\$\{?[A-Za-z_0-9]+\}?" *\| *grep -[A-Za-z]*q""")
for f in ("tools/ship.sh", "tools/prove.sh", "tools/mutate.sh", "tools/spotcheck.sh"):
    for n, line in enumerate(open(f, encoding="utf-8"), 1):
        if pat.search(line) and not line.lstrip().startswith("#"):
            print("%s:%d" % (f, n))
PY
)"
[ -z "$hits" ] && ok "tools/ship.sh, tools/prove.sh, tools/mutate.sh and tools/spotcheck.sh search text with grep <<<, never printf | grep -q" || bad "a printf/echo | grep -q is back (pipefail reads a big answer as false): $hits"

echo "── #1097: the finger tests a Linux pass could not run, each in a browser of its own (tests/_touch_pass.py) ──"
# a STUB driver answers by the ?only= name and logs FM_TOUCH_PAGE, so every judgement the runner makes is seen without a browser
TPD="$TMP/tp"; mkdir -p "$TPD/tests"; cp tests/_touch_pass.py "$TPD/tests/"
cat > "$TPD/tests/_cdp.py" <<'STUB'
import json, os, sys, urllib.parse
url = sys.argv[sys.argv.index("--url") + 1]; name = urllib.parse.unquote(url.split("only=", 1)[1])
open(os.environ["TP_LOG"], "a").write(os.environ.get("FM_TOUCH_PAGE", "-") + "\t" + name + "\n")
r = lambda ok, ran, fails=(), nr=(): print(json.dumps({"ok": ok, "summary": "x", "failures": list(fails), "notRun": list(nr), "ran": ran}))
if name == "finger red": r(False, [{"name": name, "ok": False}], ["FAILfinger red — the switch froze"])
elif name == "finger aac": r(True, [{"name": name, "ok": False, "notRun": "needs an AAC audio encoder"}], nr=[{"name": name, "reason": "needs an AAC audio encoder"}])
elif name == "finger prefix": r(True, [{"name": name + " and a longer one", "ok": True}])
elif name == "finger crash": print("Traceback (most recent call last): boom")
else: r(True, [{"name": "a neighbour the substring also caught", "ok": True}, {"name": name, "ok": True}])
STUB
TR="needs real touch emulation (a finger with the phone's media state) — Linux headless Chrome"
python3 - "$TPD/full.json" "$TR" <<'PY'
import json, sys
nr = [{"name": n, "reason": sys.argv[2]} for n in ("finger ok", "finger red", "finger aac", "finger prefix", "finger crash")]
nr.append({"name": "an aac test", "reason": "needs an AAC audio encoder (AudioEncoder mp4a.40.2)"})
open(sys.argv[1], "w").write(json.dumps({"ok": True, "summary": "Regression 1/7 ✓", "failures": [], "notRun": nr}, indent=1))
PY
out="$(cd "$TPD" && TP_LOG="$TPD/log" python3 tests/_touch_pass.py --from full.json --out o.json --remaining r.tsv 2>&1)"; rc=$?
[ "$rc" = 1 ] && ok "a red finger test → exit 1 (ship.sh refuses)" || bad "touch pass with a red: rc=$rc — $(printf '%s' "$out" | tail -2)"
v="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(" ".join(x["name"].replace(" ","_") for x in d["pass"]), "|", " ".join(sorted(x["name"].replace(" ","_") for x in d["red"])), "|", " ".join(x["name"].replace(" ","_") for x in d["notRun"]))' "$TPD/o.json")"
[ "$v" = "finger_ok | finger_crash finger_prefix finger_red | finger_aac" ] && ok "verdicts: only the exact test's own green passes; no verdict, a name that matched only a longer test, and a failure are all RED; another NOT RUN stays NOT RUN" || bad "verdicts: $v"
grep -q '^finger ok	' "$TPD/r.tsv" && bad "a finger test that passed is still in the remaining NOT RUN list" || ok "a finger test that passed leaves the NOT RUN list (it RAN, in its own browser)"
grep -q '^finger aac	needs an AAC audio encoder$' "$TPD/r.tsv" && ok "…one NOT RUN for another reason stays, with THAT reason (the feature gate reads it)" || bad "the AAC-in-its-page reason is not in the remaining list: $(cat "$TPD/r.tsv")"
grep -q '^an aac test	needs an AAC audio encoder (AudioEncoder mp4a.40.2)$' "$TPD/r.tsv" && [ "$(wc -l < "$TPD/r.tsv" | tr -d ' ')" = 5 ] && ok "…and a non-finger NOT RUN is kept unchanged, never run here (5 lines remain)" || bad "remaining list: $(cat "$TPD/r.tsv")"
[ "$(cut -f1 "$TPD/log" | sort -u)" = 1 ] && ! grep -q 'an aac test' "$TPD/log" && [ "$(wc -l < "$TPD/log" | tr -d ' ')" = 5 ] && ok "each finger test ran once, with FM_TOUCH_PAGE=1; the AAC-only test was not run" || bad "driver calls: $(cat "$TPD/log")"
python3 - "$TPD/green.json" "$TR" <<'PY'
import json, sys
open(sys.argv[1], "w").write(json.dumps({"ok": True, "summary": "x", "failures": [], "notRun": [{"name": "finger ok", "reason": sys.argv[2]}]}))
PY
(cd "$TPD" && TP_LOG="$TPD/log2" python3 tests/_touch_pass.py --from green.json --remaining g.tsv >/dev/null 2>&1); rc=$?
[ "$rc" = 0 ] && [ ! -s "$TPD/g.tsv" ] && ok "control: every finger test green → exit 0 and nothing left NOT RUN" || bad "all green: rc=$rc remaining=[$(cat "$TPD/g.tsv")]"
echo '{"ok": true, "summary": "x", "failures": []}' > "$TPD/nolist.json"
(cd "$TPD" && TP_LOG="$TPD/log3" python3 tests/_touch_pass.py --from nolist.json >/dev/null 2>&1); rc=$?
[ "$rc" = 2 ] && ok "a result with no NOT RUN list → exit 2 (nothing judged), never 'all passed'" || bad "no list: rc=$rc"
grep -q 'touch_pass 1280 .claude/ship/suite-desktop.out' tools/ship.sh && grep -q 'touch_pass 380 .claude/ship/suite-phone.out' tools/ship.sh \
  && ok "ship.sh runs it after the 1280 and the 380 pass" || bad "ship.sh does not run tests/_touch_pass.py after both passes"
awk '/^touch_pass 1280/{t=NR} /_shipgates.py feature-gate/{f=NR} END{exit !(t && f && t < f)}' tools/ship.sh && ok "…before the feature gate reads the NOT RUN list" || bad "the touch pass runs after the feature gate — it cannot clear a finger test's NOT RUN"

echo "── #1262 Q4: the 380 finger round leans on the 1280 one — only width-free tests it passed alone, green, on this same tree ──"
python3 tools/_fingerwidth.py self-test && ok "tools/_fingerwidth.py proves its classifier and its rule (self-test above)" || bad "tools/_fingerwidth.py self-test failed"
# END TO END: the runner, a stub driver (it passes any name, and fails the names in $CBRED), a real loopback server on a temp git tree
CB="$TMP/cover"; mkdir -p "$CB/tests" "$CB/tools" "$CB/js"
cp tests/_touch_pass.py "$CB/tests/"; cp tools/_fingerwidth.py "$CB/tools/"
cat > "$CB/tests/_cdp.py" <<'STUB'
import json, os, sys, urllib.parse
url = sys.argv[sys.argv.index("--url") + 1]; name = urllib.parse.unquote(url.split("only=", 1)[1])
open(os.environ["TP_LOG"], "a").write(os.environ.get("FM_TOUCH_PAGE", "-") + "\t" + name + "\n")
red = name in [x for x in os.environ.get("TP_RED", "").split("|") if x]
print(json.dumps({"ok": not red, "summary": "x", "failures": (["FAIL" + name + " — red on purpose"] if red else []), "notRun": [], "ran": [{"name": name, "ok": not red}]}))
STUB
echo '<!doctype html><title>t</title>' > "$CB/index.html"; echo 'var a = 1;' > "$CB/js/a.js"; echo '{}' > "$CB/manifest.json"; echo '// sw' > "$CB/sw.js"
cat > "$CB/tests/tests.js" <<'JS'
(function () {
  'use strict';
  function test(name, opts, fn) {}
  async function atPhoneWidth(fn, w) { var fe = window.frameElement; fe.style.width = (w || 390) + 'px'; return await fn(); }
  async function atWideWidth(fn, w) { var fe = window.frameElement; fe.style.width = (w || 1100) + 'px'; return await fn(); }
  async function realInput(steps) { window.__fmWantInput = { seq: 1, steps: steps }; while (window.__fmInputDone !== 1) await new Promise(r => setTimeout(r, 40)); }
  test('cover free', async function () {
    await atPhoneWidth(async function () { await realInput([{ t: 'touchStart', x: 1, y: 1 }]); });
  });
  test('cover wide', async function () {
    await atWideWidth(async function () { await realInput([{ t: 'touchStart', x: 1, y: 1 }]); });
  });
})();
JS
printf '__pycache__/\n' > "$CB/.gitignore"   # as the repo's own: the runner's import of tools/_fingerwidth.py writes one
( cd "$CB" && git init -q . )
CBO="$TMP/cover-out"; mkdir -p "$CBO"   # every verdict, list and log OUTSIDE the stamped tree: a file the run writes would move it
python3 - "$CBO/full.json" "$TR" <<'PY'
import json, sys
nr = [{"name": n, "reason": sys.argv[2]} for n in ("cover free", "cover wide")] + [{"name": "an aac test", "reason": "needs an AAC audio encoder"}]
open(sys.argv[1], "w").write(json.dumps({"ok": True, "summary": "x", "failures": [], "notRun": nr}))
PY
freep() { python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])'; }
serve_dir() { ( cd "$1" && exec python3 -m http.server "$2" --bind 127.0.0.1 ) >/dev/null 2>&1 & echo $!; }
upwait() { for _ in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$1/index.html" && break; sleep 0.25; done; }
CBP="$(freep)"; CBSRV="$(serve_dir "$CB" "$CBP")"; upwait "$CBP"
CBRED=""; CBTP="$CB/tests/_touch_pass.py"
cbrun() { local log="$CBO/log-$1"; shift; rm -f "$log"; (cd "$CB" && TP_LOG="$log" TP_RED="$CBRED" python3 "$CBTP" --port "$CBP" --from "$CBO/full.json" "$@" >"$log.out" 2>&1); echo $?; }
jget() { python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$@" 2>/dev/null; }
rc="$(cbrun a --width 1280 --out "$CBO/t1280.json" --remaining "$CBO/r1280.tsv")"
T1="$(jget "$CBO/t1280.json" 'd["tree"] or ""')"
[ "$rc" = 0 ] && [ -n "$T1" ] && [ "$T1" = "$(python3 tools/_fingerwidth.py stamp "$CB")" ] && ok "the 1280 round stamps its verdicts with the tree it tested ($T1)" || bad "1280 round: rc=$rc tree='$T1' — $(tail -2 "$CBO/log-a.out")"
rc="$(cbrun b --width 380 --out "$CBO/t380.json" --remaining "$CBO/r380.tsv" --covered-by "$CBO/t1280.json")"
ran="$(cut -f2 "$CBO/log-b" 2>/dev/null | tr '\n' '|')"
[ "$rc" = 0 ] && [ "$ran" = "cover wide|" ] && [ "$(jget "$CBO/t380.json" '[x["name"] for x in d["covered"]]')" = "['cover free']" ] \
  && ok "380 with the green 1280 round on the same tree: the width-free test is covered, NOT run again; the width one runs" || bad "380 covered run: rc=$rc ran=[$ran] covered=$(jget "$CBO/t380.json" 'd["covered"]') — $(tail -3 "$CBO/log-b.out")"
[ "$(cut -f1 "$CBO/r380.tsv" | tr '\n' '|')" = "an aac test|" ] && ok "…both finger tests leave the 380 NOT RUN list (one ran, one covered); the AAC line stays for the feature gate" || bad "380 remaining: $(cat "$CBO/r380.tsv")"
grep -q 'covered by the 1280 round (1 ' "$CBO/log-b.out" && grep -q '1 covered by the 1280 round, of 2' "$CBO/log-b.out" && ok "…and the log says so, by count, in the line ship.sh and prove.sh read" || bad "the covered run's log does not say what was covered: $(tail -2 "$CBO/log-b.out")"
# THE AUDIT ROUND (item 8): everything runs; a red the cover would have skipped is a CLASSIFIER MISS, named, exit 1
both() { [ "$(cut -f2 "$CBO/log-$1" 2>/dev/null | sort | tr '\n' '|')" = "cover free|cover wide|" ]; }
rc="$(cbrun k --width 380 --out "$CBO/tk.json" --covered-by "$CBO/t1280.json" --audit)"
[ "$rc" = 0 ] && both k && [ "$(jget "$CBO/tk.json" 'd.get("wouldCover")')" = "['cover free']" ] && [ "$(jget "$CBO/tk.json" 'd.get("misses")')" = "[]" ] && grep -q 'AUDIT ROUND' "$CBO/log-k.out" \
  && ok "an audit round runs every finger test (the one it would have covered too) and says so; green → no miss, exit 0" || bad "audit round: rc=$rc ran=[$(cut -f2 "$CBO/log-k" | tr '\n' '|')] — $(tail -2 "$CBO/log-k.out")"
CBRED="cover free"; rc="$(cbrun j --width 380 --out "$CBO/tj.json" --covered-by "$CBO/t1280.json" --audit)"; CBRED=""
[ "$rc" = 1 ] && [ "$(jget "$CBO/tj.json" 'd.get("misses")')" = "['cover free']" ] && grep -q "CLASSIFIER MISS: 'cover free'" "$CBO/log-j.out" \
  && ok "…and a red one it would have covered is a CLASSIFIER MISS, named, exit 1 (ship.sh refuses)" || bad "audit miss: rc=$rc misses=$(jget "$CBO/tj.json" 'd.get("misses")') — $(tail -2 "$CBO/log-j.out")"
CBRED="cover wide"; rc="$(cbrun j2 --width 380 --out "$CBO/tj2.json" --covered-by "$CBO/t1280.json" --audit)"; CBRED=""
[ "$rc" = 1 ] && [ "$(jget "$CBO/tj2.json" 'd.get("misses")')" = "[]" ] && ! grep -q 'CLASSIFIER MISS' "$CBO/log-j2.out" \
  && ok "control: a red the cover would NOT have skipped is an ordinary red, not called a classifier miss" || bad "audit, a width test red: rc=$rc misses=$(jget "$CBO/tj2.json" 'd.get("misses")')"
# CONTROLS — each must make the 380 round run BOTH finger tests, exactly as before Q4
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); d["red"]=[{"name":"another finger","why":"x"}]; d["total"]+=1; json.dump(d,open(sys.argv[2],"w"))' "$CBO/t1280.json" "$CBO/t1280red.json"
rc="$(cbrun c --width 380 --out "$CBO/tc.json" --covered-by "$CBO/t1280red.json")"; both c && ok "control: a RED 1280 round covers nothing — both run at 380" || bad "a red 1280 round covered something: ran=[$(cut -f2 "$CBO/log-c" | tr '\n' '|')]"
rc="$(cbrun d --width 380 --out "$CBO/td.json" --covered-by "$CBO/no-such.json")"; both d && ok "control: a missing 1280 round covers nothing" || bad "a missing 1280 round covered something"
echo 'var a = 2;' > "$CB/js/a.js"
rc="$(cbrun e --width 380 --out "$CBO/te.json" --covered-by "$CBO/t1280.json")"; both e && grep -q 'another tree' "$CBO/log-e.out" && ok "control: a 1280 round on another tree (an app file changed since) covers nothing, and says why" || bad "a 1280 round on another tree covered something: $(tail -2 "$CBO/log-e.out")"
echo 'var a = 1;' > "$CB/js/a.js"
rc="$(cbrun f --width 380 --out "$CBO/tf.json" --covered-by "$CBO/t1280.json")"; [ "$(cut -f2 "$CBO/log-f" | tr '\n' '|')" = "cover wide|" ] && ok "…and the same file put back is the same tree again: covered once more" || bad "the restored tree was not recognised: ran=[$(cut -f2 "$CBO/log-f" | tr '\n' '|')]"
rc="$(cbrun g --width 380 --covered-by "$CBO/t1280.json" --in-order)"; [ "$rc" = 2 ] && ok "control: --covered-by with --in-order refuses (exit 2) — a slice would run the covered test anyway" || bad "--covered-by --in-order: rc=$rc"
# a classifier that RAISES: both rounds on that same (broken) tree, so the stamps agree and the 380 round really asks it
cp tools/_fingerwidth.py "$CB/tools/_fingerwidth.py"; printf '\n\ndef classify(text, titles):\n    raise RuntimeError("boom")\n' >> "$CB/tools/_fingerwidth.py"
rc="$(cbrun i1 --width 1280 --out "$CBO/t1280i.json")"
rc="$(cbrun i --width 380 --out "$CBO/ti.json" --covered-by "$CBO/t1280i.json")"
[ "$rc" = 0 ] && both i && grep -q 'the width classifier failed (RuntimeError: boom)' "$CBO/log-i.out" \
  && ok "control: a classifier that raises covers nothing and the whole round runs (exit 0) — never a crash ship.sh would read as red" || bad "a raising classifier: rc=$rc ran=[$(cut -f2 "$CBO/log-i" 2>/dev/null | tr '\n' '|')] — $(tail -2 "$CBO/log-i.out")"
cp tools/_fingerwidth.py "$CB/tools/_fingerwidth.py"
kill "$CBSRV" 2>/dev/null; wait "$CBSRV" 2>/dev/null
rc="$(cbrun h --width 380 --out "$CBO/th.json" --covered-by "$CBO/t1280.json")"; both h && [ "$(jget "$CBO/th.json" 'd["tree"]')" = None ] && ok "control: nothing serving --root (the server's files cannot be compared) → no stamp, nothing covered" || bad "an unverified server still covered: ran=[$(cut -f2 "$CBO/log-h" | tr '\n' '|')] tree=$(jget "$CBO/th.json" 'd["tree"]')"
# LEG (ii) (the review's item 7): a LIVE server serving ANOTHER tree (its tests.js differs) covers nothing — and a serves() that
# answers without comparing must turn this check red (the mutant, run from outside $CB with --root $CB, so $CB's stamp holds)
CB2="$TMP/cover-other"; cp -r "$CB" "$CB2"; rm -rf "$CB2/.git"; echo '// another tree' >> "$CB2/tests/tests.js"
CBP="$(freep)"; CBSRV="$(serve_dir "$CB2" "$CBP")"; upwait "$CBP"
rc="$(cbrun o --width 380 --out "$CBO/to.json" --covered-by "$CBO/t1280.json")"; both o && [ "$(jget "$CBO/to.json" 'd["tree"]')" = None ] \
  && ok "a live server serving another tree (its tests.js differs from --root's) → no stamp, nothing covered" || bad "a server on another tree still covered: ran=[$(cut -f2 "$CBO/log-o" | tr '\n' '|')]"
MS="$CBO/mut-serves"; mkdir -p "$MS/tests" "$MS/tools"; cp "$CB/tests/_cdp.py" "$MS/tests/"; cp tools/_fingerwidth.py "$MS/tools/"
python3 - tests/_touch_pass.py "$MS/tests/_touch_pass.py" <<'PY'
import sys
s = open(sys.argv[1], encoding='utf-8').read()
old = "                if got != hashlib.sha256(f.read()).hexdigest():\n                    return False"
assert s.count(old) == 1, "the comparison in serves() is not where this mutant expects it"
open(sys.argv[2], 'w', encoding='utf-8').write(s.replace(old, "                if False:\n                    return False"))
PY
CBTP="$MS/tests/_touch_pass.py"; rc="$(cbrun om --width 380 --out "$CBO/tom.json" --covered-by "$CBO/t1280.json" --root "$CB")"; CBTP="$CB/tests/_touch_pass.py"
[ "$(cut -f2 "$CBO/log-om" 2>/dev/null | tr '\n' '|')" = "cover wide|" ] && ok "…control: with a serves() that stops comparing, that same run COVERS (so the check above sees the comparison)" || bad "the non-comparing serves() mutant did not cover — the other-tree check proves nothing: ran=[$(cut -f2 "$CBO/log-om" | tr '\n' '|')] — $(tail -2 "$CBO/log-om.out")"
kill "$CBSRV" 2>/dev/null; wait "$CBSRV" 2>/dev/null
# LEG (i) (the review's item 7): the tree moving DURING a round. serves() and run_one() stubbed, a file edited while one test
# "runs": a 1280 round so edited carries tree null; a covered 380 round so edited puts its covered test back in --remaining with
# the cover-void reason, exit 0. Control: a runner with the end-of-round re-stamp deleted must turn both checks red.
cat > "$CBO/void.py" <<'PY'
import importlib.util, json, os, sys
tp_path, root, out = sys.argv[1], sys.argv[2], sys.argv[3]
def load():
    spec = importlib.util.spec_from_file_location('tp_void', tp_path)
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    m.serves = lambda port, r: True
    return m
def run(argv, edit_on=None):
    tp, calls = load(), []
    def stub(name, a, after=None):
        calls.append(name)
        if edit_on and name == edit_on:
            open(os.path.join(root, 'js', 'a.js'), 'w').write('var a = %d;' % (100 + len(calls)))
        return 'pass', ''
    tp.run_one = stub
    sys.argv = ['_touch_pass.py'] + argv + ['--root', root]
    return tp.main(), calls
full = os.path.join(out, 'full.json')
rc, calls = run(['--width', '1280', '--from', full, '--out', os.path.join(out, 'v1280m.json')], edit_on='cover free')
moved = json.load(open(os.path.join(out, 'v1280m.json')))
open(os.path.join(root, 'js', 'a.js'), 'w').write('var a = 1;')
rc2, _ = run(['--width', '1280', '--from', full, '--out', os.path.join(out, 'v1280.json')])
rc3, calls3 = run(['--width', '380', '--from', full, '--out', os.path.join(out, 'v380.json'), '--remaining', os.path.join(out, 'v380.tsv'),
                   '--covered-by', os.path.join(out, 'v1280.json')], edit_on='cover wide')
open(os.path.join(root, 'js', 'a.js'), 'w').write('var a = 1;')
rem = open(os.path.join(out, 'v380.tsv'), encoding='utf-8').read()
print('MOVED1280 %s' % ('null' if moved.get('tree') is None and moved.get('treeMoved') else 'stamped'))
print('VOID380 rc=%s %s' % (rc3, 'back' if ('cover free\t' in rem and 'the tree moved during this round' in rem) else 'missing'))
PY
v="$(python3 "$CBO/void.py" tests/_touch_pass.py "$CB" "$CBO" 2>&1 | grep -E '^(MOVED1280|VOID380) ')"
[ "$(sed -n 1p <<<"$v")" = "MOVED1280 null" ] && ok "a 1280 round whose tree moved mid-round carries tree null (treeMoved)" || bad "the 1280 round edited mid-round: $v"
[ "$(sed -n 2p <<<"$v")" = "VOID380 rc=0 back" ] && ok "…and a covered 380 round whose tree moved mid-round puts the covered test back in --remaining, with the cover-void reason, exit 0" || bad "the covered 380 round edited mid-round: $v"
MV="$CBO/mut-void"; mkdir -p "$MV/tests" "$MV/tools"; cp tools/_fingerwidth.py "$MV/tools/"
python3 - tests/_touch_pass.py "$MV/tests/_touch_pass.py" <<'PY'
import sys
s = open(sys.argv[1], encoding='utf-8').read()
old = "    tree1 = stamp_of(fw, a.port, a.root) if touch else None"
assert s.count(old) == 1, "the end-of-round re-stamp is not where this mutant expects it"
open(sys.argv[2], 'w', encoding='utf-8').write(s.replace(old, "    tree1 = tree0"))
PY
v="$(python3 "$CBO/void.py" "$MV/tests/_touch_pass.py" "$CB" "$CBO" 2>&1 | grep -E '^(MOVED1280|VOID380) ')"
[ "$v" = "$(printf 'MOVED1280 stamped\nVOID380 rc=0 missing')" ] && ok "…control: with the end-of-round re-stamp deleted, both checks turn red (so they see the re-stamp)" || bad "the re-stamp mutant did not turn the checks red — they prove nothing: $v"
grep -q 'touch_pass 380 .claude/ship/suite-phone.out phone .claude/ship/touch-desktop.json ||' tools/ship.sh && grep -qE '^touch_pass 1280 \.claude/ship/suite-desktop\.out desktop \|\|' tools/ship.sh \
  && ok "ship.sh hands the 380 round the 1280 round's verdicts, and the 1280 round leans on nothing" || bad "ship.sh's touch_pass calls do not wire the 1280 verdicts into the 380 round (or wire something into the 1280 one)"
grep -q 'round-kind .claude/ship/finger-rounds.count' tools/ship.sh && grep -q -- '--covered-by $4 --audit' tools/ship.sh && grep -q 'an AUDIT round' tools/ship.sh \
  && ok "…every 4th such round is an audit (tools/_fingerwidth.py round-kind, kept in .claude/ship/), and the log says which kind ran" || bad "ship.sh does not run the 380 audit round from the counter, or does not say which round it ran"

echo "── 11 Oct: a speed test the pass called this machine too slow for runs again alone (tests/_slow_pass.py) ──"
# v17.38 was refused after two green hours: 921 S8 read the hot laptop as too slow at 1280 and said NOT RUN. A STUB driver
# answers by the ?only= name and logs each call, so every judgement is seen without a browser.
SPD="$TMP/sp"; mkdir -p "$SPD/tests"; cp tests/_slow_pass.py "$SPD/tests/"
cat > "$SPD/tests/_cdp.py" <<'STUB'
import json, os, sys, urllib.parse
url = sys.argv[sys.argv.index("--url") + 1]; name = urllib.parse.unquote(url.split("only=", 1)[1])
log = os.environ["SP_LOG"]; open(log, "a").write(name + "\n")
tries = sum(1 for l in open(log) if l.rstrip("\n") == name)
SLOW = "this machine is too slow to stand in for the phone these budgets mean: its speed benchmark took 11.10 ms"
r = lambda ran, fails=(): print(json.dumps({"ok": not fails, "summary": "x", "failures": list(fails), "notRun": [], "ran": ran}))
if name == "speed cools": r([{"name": name, "ok": True, "notRun": SLOW}] if tries < 2 else [{"name": name, "ok": True}])
elif name == "speed hot": r([{"name": name, "ok": True, "notRun": SLOW + " (try %d)" % tries}])
elif name == "speed red": r([{"name": name, "ok": False}], ["FAILspeed red — the hot tick p90 was 12 ms"])
else: r([{"name": "a neighbour", "ok": True}])
STUB
SR="this machine is too slow to stand in for the phone these budgets mean: its speed benchmark took 11.10 ms"
printf 'speed cools\t%s\nspeed hot\t%s\nan aac test\tneeds an AAC audio encoder\nfinger x\tneeds real touch emulation\n' "$SR" "$SR" > "$SPD/r.tsv"
out="$(cd "$SPD" && SP_LOG="$SPD/log" python3 tests/_slow_pass.py --remaining r.tsv --pause 0 --tries 3 --out o.json 2>&1)"; rc=$?
[ "$rc" = 0 ] && ok "no red → exit 0" || bad "slow pass with no red: rc=$rc — $(printf '%s' "$out" | tail -2)"
grep -q '^speed cools	' "$SPD/r.tsv" && bad "a speed test that ran green on its second try is still NOT RUN" || ok "a speed test that ran green alone (second try) leaves the NOT RUN list"
grep -q '^speed hot	.*(try 3)$' "$SPD/r.tsv" && ok "…one still too slow after three tries stays, with its NEWEST reason" || bad "the still-slow test: $(grep '^speed hot' "$SPD/r.tsv")"
grep -q '^an aac test	needs an AAC audio encoder$' "$SPD/r.tsv" && grep -q '^finger x	needs real touch emulation$' "$SPD/r.tsv" && [ "$(wc -l < "$SPD/r.tsv" | tr -d ' ')" = 3 ] \
  && ok "…and every other NOT RUN line is kept unchanged (3 lines remain)" || bad "remaining list: $(cat "$SPD/r.tsv")"
[ "$(grep -c '^speed cools$' "$SPD/log")" = 2 ] && [ "$(grep -c '^speed hot$' "$SPD/log")" = 3 ] && ! grep -qE '^(an aac test|finger x)$' "$SPD/log" \
  && ok "it tries until green (2) or three times (3), and never runs a NOT RUN for another reason" || bad "driver calls: $(tr '\n' '|' < "$SPD/log")"
printf 'speed red\t%s\n' "$SR" > "$SPD/red.tsv"
(cd "$SPD" && SP_LOG="$SPD/log2" python3 tests/_slow_pass.py --remaining red.tsv --pause 0 >/dev/null 2>&1); rc=$?
[ "$rc" = 1 ] && grep -q '^speed red	' "$SPD/red.tsv" && ok "a speed test that RAN and failed → exit 1 (ship.sh refuses), and it is not cleared" || bad "red: rc=$rc list=[$(cat "$SPD/red.tsv")]"
(cd "$SPD" && SP_LOG="$SPD/log3" python3 tests/_slow_pass.py --remaining nothere.tsv >/dev/null 2>&1); rc=$?
[ "$rc" = 2 ] && ok "no NOT RUN list → exit 2 (nothing judged), never 'all passed'" || bad "no list: rc=$rc"
grep -q '^slow_pass 1280 desktop' tools/ship.sh && grep -q '^  slow_pass 380 phone' tools/ship.sh && ok "ship.sh runs it after the 1280 and the 380 pass" || bad "ship.sh does not run tests/_slow_pass.py after both passes"
awk '/^slow_pass 1280/{t=NR} /_shipgates.py feature-gate/{f=NR} END{exit !(t && f && t < f)}' tools/ship.sh && ok "…before the feature gate reads the NOT RUN list" || bad "the slow pass runs after the feature gate — it cannot clear S8's NOT RUN"
grep -q 'too slow to stand in for the phone' tests/tests.js && ok "…and the reason it looks for is the one 921 S8 writes" || bad "tests/tests.js no longer says 'too slow to stand in for the phone' — the slow pass would never fire"

echo "── 11 Oct: the AAC tests run in Windows Chrome on the same laptop (tests/_win_pass.py, #604) ──"
# A STUB 'chrome' (FM_WIN_CHROME) reads the wrapper URL it is handed and POSTs a crafted verdict back, so every judgement
# the runner makes is seen without a browser; it logs each name it was asked for.
WPD="$TMP/wp"; mkdir -p "$WPD/tests"; cp tests/_win_pass.py "$WPD/tests/"
cat > "$WPD/stubchrome" <<'STUB'
#!/usr/bin/env python3
import json, os, sys, urllib.parse, urllib.request
u = urllib.parse.urlparse(sys.argv[-1]); q = urllib.parse.parse_qs(u.query); name = q['only'][0]
open(os.environ['WP_LOG'], 'a').write(name + '\n')
tries = open(os.environ['WP_LOG']).read().split('\n').count(name)
post = lambda o: urllib.request.urlopen(urllib.request.Request('http://%s/__win/result?id=%s' % (u.netloc, q['id'][0]), data=json.dumps(o).encode(), method='POST'))
ua = 'Mozilla/5.0 (Windows NT 10.0) HeadlessChrome/154 stub'
# a real browser asks for the wrapper page first (18 Oct); 'aac nolaunch' never does, nor 'aac latelaunch' on its first launch
if name == 'aac nolaunch' or (name == 'aac latelaunch' and tries == 1):
    sys.stderr.write('stub: could not start the browser process\n')
else:
    urllib.request.urlopen(sys.argv[-1]).read()
if name == 'aac latelaunch' and tries > 1: post({'sum': 'Regression 1/1 ✓', 'fails': [], 'ran': [{'name': name, 'ok': True}], 'notRun': [], 'ua': ua})
if name == 'aac silent': sys.stderr.write('stub: GPU process exited unexpectedly\n')
if name == 'aac ok': post({'sum': 'Regression 2/2 ✓', 'fails': [], 'ran': [{'name': 'a neighbour', 'ok': True}, {'name': name, 'ok': True}], 'notRun': [], 'ua': ua})
elif name == 'aac red': post({'sum': 'Regression 0/1', 'fails': ['FAILaac red — the track is silent'], 'ran': [{'name': name, 'ok': False}], 'notRun': [], 'ua': ua})
elif name == 'aac still': post({'sum': 'Regression 0/0 ✓', 'fails': [], 'ran': [{'name': name, 'ok': True, 'notRun': 'needs an AAC audio encoder (still)'}], 'notRun': [], 'ua': ua})
elif name == 'aac prefix': post({'sum': 'Regression 1/1 ✓', 'fails': [], 'ran': [{'name': name + ' and a longer one', 'ok': True}], 'notRun': [], 'ua': ua})
# 'aac silent': never posts — a browser that loaded nothing
STUB
chmod +x "$WPD/stubchrome"
AR="needs an AAC audio encoder (AudioEncoder mp4a.40.2) — this browser has none"
printf 'aac ok\t%s\naac still\t%s\naac prefix\t%s\naac silent\t%s\na qr test\tneeds a working BarcodeDetector\n' "$AR" "$AR" "$AR" "$AR" > "$WPD/r.tsv"
out="$(cd "$WPD" && WP_LOG="$WPD/log" FM_WIN_CHROME="$WPD/stubchrome" python3 tests/_win_pass.py --remaining r.tsv --timeout 1 --out o.json 2>&1)"; rc=$?
[ "$rc" = 1 ] && ok "a run with no exact green (a prefix match, a silent browser) is RED → exit 1 (ship.sh refuses)" || bad "win pass: rc=$rc — $(printf '%s' "$out" | tail -3)"
v="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(" ".join(x["name"].replace(" ","_") for x in d["pass"]), "|", " ".join(sorted(x["name"].replace(" ","_") for x in d["red"])), "|", " ".join(x["name"].replace(" ","_") for x in d["notRun"]))' "$WPD/o.json")"
[ "$v" = "aac_ok | aac_prefix aac_silent | aac_still" ] && ok "verdicts: only the exact test's own green passes; a longer name and no verdict are RED; NOT RUN there stays NOT RUN" || bad "verdicts: $v"
grep -q '^aac ok	' "$WPD/r.tsv" && bad "an AAC test that passed in Windows Chrome is still NOT RUN" || ok "an AAC test that passed in Windows Chrome leaves the NOT RUN list"
grep -q '^aac still	needs an AAC audio encoder (still)$' "$WPD/r.tsv" && grep -q '^a qr test	needs a working BarcodeDetector$' "$WPD/r.tsv" && [ "$(wc -l < "$WPD/r.tsv" | tr -d ' ')" = 4 ] \
  && ok "…a still-NOT-RUN one keeps its newest reason, and every other line is kept (4 remain)" || bad "remaining list: $(cat "$WPD/r.tsv")"
! grep -q '^a qr test$' "$WPD/log" && [ "$(wc -l < "$WPD/log" | tr -d ' ')" = 4 ] && ok "only the AAC tests were run, once each" || bad "stub calls: $(tr '\n' '|' < "$WPD/log")"
# 18 Oct: v17.66's first ship was refused with all four AAC tests "no verdict within 330s" and an empty user agent, then the
# same test passed alone in 8 s. The runner now records what the browser asked for, Chrome's stderr and which Chrome it was,
# and relaunches ONCE only a Chrome that never asked for the page (the test never ran). A page that loaded is never re-run.
[ "$(grep -c '^aac silent$' "$WPD/log")" = 1 ] && ok "a page that loaded and then said nothing is RED and NOT relaunched (his 5 Oct rule: never blind-retry a test)" || bad "aac silent was launched $(grep -c '^aac silent$' "$WPD/log") times"
python3 - "$WPD/o.json" <<'PY' && ok "…its red says the page loaded and what Chrome printed, and the run names the Chrome it launched" || bad "diagnostics: $(head -c 600 "$WPD/o.json")"
import json, sys
d = json.load(open(sys.argv[1])); r = [x for x in d['red'] if x['name'] == 'aac silent'][0]
assert 'the page loaded' in r['why'] and 'GPU process' in r['why'], r['why']
assert r['diag']['wrapperFetched'] is True and r['diag']['posted'] is False, r['diag']
assert d['chrome']['exe'].endswith('stubchrome') and d['relaunched'] == [], d
PY
printf 'aac nolaunch\t%s\naac latelaunch\t%s\n' "$AR" "$AR" > "$WPD/l.tsv"
out="$(cd "$WPD" && WP_LOG="$WPD/log4" FM_WIN_CHROME="$WPD/stubchrome" python3 tests/_win_pass.py --remaining l.tsv --timeout 1 --out l.json 2>&1)"; rc=$?
[ "$rc" = 1 ] && [ "$(grep -c '^aac nolaunch$' "$WPD/log4")" = 2 ] && [ "$(grep -c '^aac latelaunch$' "$WPD/log4")" = 2 ] \
  && ok "a Chrome that never asked for the page is launched ONCE more — never a third time" || bad "relaunch: rc=$rc log=[$(tr '\n' '|' < "$WPD/log4")]"
python3 - "$WPD/l.json" <<'PY' && ok "…the second launch's verdict counts (latelaunch passes), a second silence is RED saying so, and both relaunches are on the record" || bad "relaunch verdicts: $(head -c 600 "$WPD/l.json")"
import json, sys
d = json.load(open(sys.argv[1]))
assert [x['name'] for x in d['pass']] == ['aac latelaunch'], d['pass']
r = [x for x in d['red'] if x['name'] == 'aac nolaunch'][0]
assert 'never asked for the page' in r['why'] and 'first launch too' in r['why'] and 'could not start' in r['why'], r['why']
assert sorted(x['name'] for x in d['relaunched']) == ['aac latelaunch', 'aac nolaunch'], d['relaunched']
PY
printf '%s' "$out" | grep -q 'relaunch aac nolaunch' && ok "…and each relaunch is printed in the ship log, never done quietly" || bad "no relaunch line: $(printf '%s' "$out" | head -5)"
printf 'aac ok\t%s\n' "$AR" > "$WPD/g.tsv"
(cd "$WPD" && WP_LOG="$WPD/log2" FM_WIN_CHROME="$WPD/stubchrome" python3 tests/_win_pass.py --remaining g.tsv --timeout 1 >/dev/null 2>&1); rc=$?
[ "$rc" = 0 ] && [ ! -s "$WPD/g.tsv" ] && ok "control: every AAC test green → exit 0 and nothing left NOT RUN" || bad "all green: rc=$rc remaining=[$(cat "$WPD/g.tsv")]"
printf 'aac ok\t%s\n' "$AR" > "$WPD/n.tsv"
(cd "$WPD" && WP_LOG="$WPD/log3" FM_WIN_CHROME=none python3 tests/_win_pass.py --remaining n.tsv --timeout 1 >/dev/null 2>&1); rc=$?
[ "$rc" = 0 ] && grep -q '^aac ok	' "$WPD/n.tsv" && [ ! -s "$WPD/log3" ] && ok "no Windows Chrome → the AAC tests stay NOT RUN (the gate decides), nothing launched" || bad "no chrome: rc=$rc list=[$(cat "$WPD/n.tsv")]"
(cd "$WPD" && FM_WIN_CHROME=none python3 tests/_win_pass.py --available >/dev/null 2>&1); rc1=$?
(cd "$WPD" && FM_WIN_CHROME="$WPD/stubchrome" python3 tests/_win_pass.py --available >/dev/null 2>&1); rc2=$?
[ "$rc1" = 1 ] && [ "$rc2" = 0 ] && ok "--available says 1 with no Windows Chrome and 0 with one" || bad "--available: none=$rc1 stub=$rc2"
# 23 Oct: v17.96's first ship was refused at its last step, all four AAC tests "Chrome never asked for the page" (each launched
# twice), while Windows could not open a TCP connection to the server at all: WSL's localhost forwarding had stopped. That is the
# laptop, not a test. FM_WIN_FORWARD stands in for the Windows-side check (one value per check, the last repeating).
printf 'aac ok\t%s\n' "$AR" > "$WPD/f.tsv"
(cd "$WPD" && WP_LOG="$WPD/log5" FM_WIN_CHROME="$WPD/stubchrome" FM_WIN_FORWARD=down FM_WIN_FORWARD_WAIT=0 python3 tests/_win_pass.py --remaining f.tsv --timeout 1 --out f.json > "$WPD/f.out" 2>&1); rc=$?
[ "$rc" = 3 ] && grep -q '^aac ok	' "$WPD/f.tsv" && [ ! -s "$WPD/log5" ] && grep -q "forwarding" "$WPD/f.out" \
  && ok "forwarding down from the start → exit 3, no Chrome launched, the AAC test stays NOT RUN, and the log says why" || bad "forwarding down: rc=$rc log=[$(tr '\n' '|' < "$WPD/log5" 2>/dev/null)] out=[$(tail -2 "$WPD/f.out" | tr '\n' '|')]"
printf 'aac nolaunch\t%s\naac ok\t%s\n' "$AR" "$AR" > "$WPD/m.tsv"
(cd "$WPD" && WP_LOG="$WPD/log6" FM_WIN_CHROME="$WPD/stubchrome" FM_WIN_FORWARD=up,down FM_WIN_FORWARD_WAIT=0 python3 tests/_win_pass.py --remaining m.tsv --timeout 1 --out m.json > "$WPD/m.out" 2>&1); rc=$?
[ "$rc" = 3 ] && [ "$(grep -c '^aac nolaunch$' "$WPD/log6")" = 1 ] && ! grep -q '^aac ok$' "$WPD/log6" && grep -q '^aac nolaunch	' "$WPD/m.tsv" && grep -q '^aac ok	' "$WPD/m.tsv" \
  && ok "forwarding gone mid-run → the page that was never asked for is NOT relaunched or called RED, the rest are not launched, all stay NOT RUN, exit 3" || bad "forwarding mid-run: rc=$rc log=[$(tr '\n' '|' < "$WPD/log6")] list=[$(cut -f1 "$WPD/m.tsv" | tr '\n' '|')] out=[$(tail -2 "$WPD/m.out" | tr '\n' '|')]"
python3 - "$WPD/m.json" <<'PY' && ok "…and --out keeps which tests forwarding kept from running, with no red among them" || bad "forwarding record: $(head -c 400 "$WPD/m.json")"
import json, sys
d = json.load(open(sys.argv[1]))
assert d['forwardingDown'] == ['aac nolaunch', 'aac ok'] and d['red'] == [] and d['relaunched'] == [], d
PY
printf 'aac ok\t%s\n' "$AR" > "$WPD/u.tsv"
(cd "$WPD" && WP_LOG="$WPD/log7" FM_WIN_CHROME="$WPD/stubchrome" FM_WIN_FORWARD=up python3 tests/_win_pass.py --remaining u.tsv --timeout 1 >/dev/null 2>&1); rc=$?
[ "$rc" = 0 ] && [ ! -s "$WPD/u.tsv" ] && ok "control: forwarding up → the test runs and passes as before (exit 0, nothing left NOT RUN)" || bad "forwarding up: rc=$rc remaining=[$(cat "$WPD/u.tsv")]"
grep -q '_win_pass.py --width "$1".*_wrc=\$?' tools/ship.sh && grep -q 'if \[ "$_wrc" = 3 \]' tools/ship.sh && grep -q 'elif \[ "$_wrc" != 0 \]' tools/ship.sh \
  && ok "ship.sh: exit 3 leaves the AAC tests NOT RUN and carries on; any other non-zero still refuses" || bad "ship.sh's win_pass does not tell forwarding-down (3) from a red"
grep -q '^win_pass 1280 desktop' tools/ship.sh && grep -q '^  win_pass 380 phone' tools/ship.sh && ok "ship.sh runs it after the 1280 and the 380 pass" || bad "ship.sh does not run tests/_win_pass.py after both passes"
awk '/^win_pass 1280/{t=NR} /_shipgates.py feature-gate/{f=NR} END{exit !(t && f && t < f)}' tools/ship.sh && ok "…before the feature gate reads the NOT RUN list" || bad "the win pass runs after the feature gate — it cannot clear an AAC test's NOT RUN"
grep -q '_win_pass.py --available' tools/ship.sh && awk '/_win_pass.py --available/ && !a {a=NR} /feature-gate --early/{e=NR} END{exit !(a && e && a < e)}' tools/ship.sh \
  && ok "…and the early gate leaves the AAC tests to it when Windows Chrome is reachable" || bad "the early gate would refuse an export change before the win pass could run its tests"
grep -q 'needs an AAC audio encoder' tests/tests.js && ok "…and the reason it looks for is the one the AAC tests write" || bad "tests/tests.js no longer says 'needs an AAC audio encoder' — the win pass would never fire"
# prove.sh's finger NORUNs (7 Oct, v17.26 was refused for two finger tests that had passed with a real finger): the same pass
# runs on both sides and tools/_spotjudge.py --merge-touch puts its verdicts in place of the NORUN lines
printf 'NORUN\tfinger ok\tNOT RUN HERE: %s\nNORUN\tfinger red\tNOT RUN HERE: %s\nNORUN\tfinger aac\tNOT RUN HERE: %s\nNORUN\tan aac test\tNOT RUN HERE: needs an AAC audio encoder\nPASS\ta plain test\n' "$TR" "$TR" "$TR" > "$TPD/v"
cp "$TPD/v" "$TPD/v0"
python3 tools/_spotjudge.py --merge-touch "$TPD/v" "$TPD/o.json"
v="$(cut -f1,2 "$TPD/v" | tr '\t\n' ':|')"
[ "$v" = "PASS:finger ok|FAIL:finger red|NORUN:finger aac|NORUN:an aac test|PASS:a plain test|" ] \
  && ok "prove.sh: a finger test's own-page verdict replaces its NORUN (pass → PASS, red → FAIL, NOT RUN there → NORUN); other lines untouched" \
  || bad "merge-touch: $v"
grep -q '^NORUN	finger aac	NOT RUN HERE: needs an AAC audio encoder$' "$TPD/v" && ok "…a finger test NOT RUN in its own page keeps THAT page's reason" || bad "merge-touch reason: $(grep 'finger aac' "$TPD/v")"
cp "$TPD/v0" "$TPD/v1"; python3 tools/_spotjudge.py --merge-touch "$TPD/v1" "$TPD/no-such.json"
cmp -s "$TPD/v0" "$TPD/v1" && ok "…and with no finger-pass result every line stays as it was (still NORUN, still refused)" || bad "merge-touch with no JSON changed the verdicts"
[ "$(grep -c '^ *fingers "\$P1"' tools/prove.sh)" -ge 2 ] && [ "$(grep -c '^ *fingers "\$P2"' tools/prove.sh)" -ge 2 ] && grep -q -- '--merge-touch' tools/prove.sh \
  && ok "prove.sh runs the finger pass on the tree AND the reverted side, at its width and in the 380 re-check" || bad "prove.sh does not hand its finger NORUNs to tests/_touch_pass.py on both sides"
echo
echo "── 23 Oct: the suite in Windows Chrome, and what goes red ONLY there (tests/_win_suite.py, #1098 clause 3) ──"
# His words, 7 Oct: "and also find issues with windows". A STUB 'chrome' (FM_WIN_CHROME) fetches the wrapper page it is handed
# (logging the run.html address the wrapper frames), then POSTs a crafted verdict chosen by the run's ?only=, so every
# judgement is seen without a browser. The wrapper's own script (it answers the driver requests no page can) runs in node.
WSD="$TMP/ws"; mkdir -p "$WSD/tests"; cp tests/_win_pass.py tests/_win_suite.py tests/_platform.py "$WSD/tests/"
cat > "$WSD/stubchrome" <<'STUB'
#!/usr/bin/env python3
import html, json, os, re, sys, urllib.parse, urllib.request
# one script, two browsers: as 'stublinux' it is the Linux control (FM_CHROME), as 'stubchrome' Windows Chrome (FM_WIN_CHROME)
side = 'linux' if os.path.basename(sys.argv[0]) == 'stublinux' else 'windows'
log = os.environ['WS_LOG'] + ('.lin' if side == 'linux' else '')
url = sys.argv[-1]; u = urllib.parse.urlparse(url); q = urllib.parse.parse_qs(u.query)
only = (q.get('only') or [''])[0]
open(log + '.argv', 'a').write(' '.join(sys.argv[1:-1]) + '\n')
body = urllib.request.urlopen(url).read().decode()
src = html.unescape(re.search(r'src="([^"]*)"', body).group(1))
open(log, 'a').write('%s|%s|%s\n' % (only, src, 'only=' in u.query))
post = lambda o: urllib.request.urlopen(urllib.request.Request('http://%s/__win/result?id=%s' % (u.netloc, q['id'][0]), data=json.dumps(o).encode(), method='POST'))
ua = 'Mozilla/5.0 (Windows NT 10.0) HeadlessChrome/154 stub'
R = lambda name, ok=False, error='', notRun='', pending=False: {'name': name, 'ok': ok, 'error': error, 'notRun': notRun, 'pending': pending}
if side == 'linux':
    if only == 'mix':
        post({'sum': 'Regression 4/7 ✗ FILTERED', 'ua': 'X11 Linux stub', 'notRun': [], 'asked': {'asks input': ['input'], 'asks gc': ['gc']},
              'ran': [R('win only', ok=True), R('both red', error='same on both'), R('lin notrun', notRun='needs an AAC audio encoder'),
                      R('asks input', notRun='needs real input from tests/_cdp.py'), R('asks gc', error='the driver could not collect garbage'),
                      R('cdp words', error='run it through tests/_cdp.py or it fails'), R('plain pass', ok=True),
                      R('aac only here', notRun='needs an AAC audio encoder'), R('pend', pending=True, error='not built yet')]})
    elif only != 'lsilent':
        post({'sum': 'Regression 1/1 ✓', 'ua': 'X11 Linux stub', 'notRun': [], 'asked': {}, 'ran': [R('plain pass', ok=True)]})
elif only == 'mix':
    post({'sum': 'Regression 3/9 ✗ FILTERED', 'ua': ua, 'notRun': [], 'asked': {'asks input': ['input'], 'asks gc': ['gc']},
          'ran': [R('win only', error='the label is cut off at 1280'), R('both red', error='same on both'),
                  R('lin notrun', error='the track is silent'), R('asks input', notRun='needs real input from tests/_cdp.py'),
                  R('asks gc', error='the driver could not collect garbage'), R('cdp words', error='run it through tests/_cdp.py or it fails'),
                  R('plain pass', ok=True), R('aac only here', ok=True), R('pend', pending=True, error='not built yet')]})
elif only == 'green':
    post({'sum': 'Regression 1/1 ✓ FILTERED', 'ua': ua, 'notRun': [], 'asked': {}, 'ran': [R('plain pass', ok=True)]})
elif only == 'none':
    post({'sum': 'Regression 0/0 ✓ FILTERED', 'ua': ua, 'notRun': [], 'asked': {}, 'ran': []})
elif only == 'silent':
    sys.stderr.write('stub: GPU process exited unexpectedly\n')
else:
    post({'sum': 'Regression 2/2 ✓', 'ua': ua, 'notRun': [], 'asked': {}, 'ran': [R('plain pass', ok=True), R('another', ok=True)]})
STUB
chmod +x "$WSD/stubchrome"; cp "$WSD/stubchrome" "$WSD/stublinux"; chmod +x "$WSD/stublinux"
# the Linux side, as ship.sh keeps it: a stderr line, then tests/_cdp.py's JSON. 'win only and longer' is red there — a
# LONGER name that starts with 'win only', which must not make 'win only' red on Linux.
{ echo 'some stderr line'; cat <<'J'
{"ok": false, "summary": "Regression 6/8 ✗", "failures": ["FAILboth red — same on both", "FAILwin only and longer — x"],
 "notRun": [{"name": "lin notrun", "item": "", "reason": "needs an AAC audio encoder"}, {"name": "aac only here", "item": "", "reason": "needs an AAC audio encoder"}]}
J
} > "$WSD/lin.out"
ws() { (cd "$WSD" && WS_LOG="$WSD/log" FM_WIN_TMP='C:\Windows\Temp' FM_WIN_CHROME="${WS_CHROME:-$WSD/stubchrome}" FM_CHROME="$WSD/stublinux" \
  python3 tests/_win_suite.py --timeout 1 "$@" 2>&1); }
out="$(ws --only mix --against lin.out --out mix.json)"; rc=$?
[ "$rc" = 1 ] && printf '%s' "$out" | grep -q '^   WINDOWS ONLY: win only — the label is cut off' \
  && ok "a test red in Windows Chrome and green in Linux Chrome is named WINDOWS ONLY with its error → exit 1" || bad "mix: rc=$rc — $(printf '%s' "$out" | tail -4)"
python3 - "$WSD/mix.json" <<'PY' && ok "…red on both, Linux NOT RUN, needs the driver (asked, or its error names tests/_cdp.py), NOT RUN here, runs only here and pending each go to their own list" || bad "mix verdicts: $(head -c 700 "$WSD/mix.json")"
import json, sys
d = json.load(open(sys.argv[1]))
n = lambda k: sorted(x['name'] for x in d[k])
assert n('windowsOnly') == ['win only'], d['windowsOnly']
assert n('redBoth') == ['both red'] and n('linuxNotRun') == ['lin notrun'] and n('linuxUnknown') == [], d
assert n('needsDriver') == ['asks gc', 'cdp words'], d['needsDriver']
assert [x['asked'] for x in d['needsDriver'] if x['name'] == 'asks gc'] == [['gc']], d['needsDriver']
assert n('notRunHere') == ['asks input'] and d['notRunHere'][0]['asked'] == ['input'], d['notRunHere']
assert n('onlyWindowsRan') == ['aac only here'] and d['pass'] == 2 and d['pending'] == 1 and d['red'] == [], d
PY
grep -qx 'mix|/tests/run.html?only=mix|True' "$WSD/log" && ok "…the wrapper frames tests/run.html with the same ?only= the top page carries" || bad "mix src: $(cat "$WSD/log")"
sed -n '2,$p' "$WSD/lin.out" | python3 -c 'import json,sys; d=json.load(sys.stdin); d["summary"]="Regression 6/8 ✗ FILTERED(only=mix, 8 of 3100)"; print(json.dumps(d))' > "$WSD/linf.out"
out="$(ws --only mix --against linf.out --out mixf.json)"; rc=$?
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert [x["name"] for x in d["linuxUnknown"]]==["win only"] and d["windowsOnly"]==[], d' "$WSD/mixf.json" 2>/dev/null && [ "$rc" = 0 ] \
  && ok "…against a FILTERED Linux run with no per-test list, a test it does not name is Linux unknown, never WINDOWS ONLY (exit 0)" || bad "filtered Linux side: rc=$rc $(head -c 400 "$WSD/mixf.json" 2>/dev/null)"
sed -n '2,$p' "$WSD/lin.out" | python3 -c 'import json,sys; d=json.load(sys.stdin); d["summary"]+=" FILTERED"; d["ran"]=[{"name":"win only","ok":False,"pending":False,"notRun":""}]; print(json.dumps(d))' > "$WSD/linr.out"
out="$(ws --only mix --against linr.out --out mixr.json)"; rc=$?
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert [x["name"] for x in d["redBoth"]]==["win only"] and [x["name"] for x in d["linuxUnknown"]]==["both red"], d' "$WSD/mixr.json" 2>/dev/null \
  && ok "…with the Linux run's own per-test list (ran) that list decides: red there is red on both, absent is unknown" || bad "ran-list Linux side: rc=$rc $(head -c 400 "$WSD/mixr.json" 2>/dev/null)"
out="$(ws --only mix --out mixn.json)"; rc=$?
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert sorted(x["name"] for x in d["red"])==["both red","lin notrun","win only"] and d["windowsOnly"]==[], d' "$WSD/mixn.json" 2>/dev/null && [ "$rc" = 1 ] \
  && printf '%s' "$out" | grep -q '^   RED HERE: win only' && ok "without --against every red that did not need the driver is RED HERE, to compare by hand (exit 1)" || bad "no Linux side: rc=$rc — $(printf '%s' "$out" | tail -3)"
out="$(ws --only green --against lin.out)"; rc=$?
[ "$rc" = 0 ] && printf '%s' "$out" | grep -q '1 pass, 0 WINDOWS ONLY' && ok "control: all green in Windows Chrome → exit 0, 0 WINDOWS ONLY" || bad "green: rc=$rc — $(printf '%s' "$out" | tail -2)"
out="$(ws --only none --against lin.out)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | grep -q 'no test matched only=none' && ok "a run that matched no test → exit 2 (nothing judged), never 'nothing WINDOWS ONLY'" || bad "none: rc=$rc — $out"
out="$(ws --only silent --out silent.json)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | grep -q 'the page loaded' && printf '%s' "$out" | grep -q 'GPU process' && [ "$(grep -c '^silent|' "$WSD/log")" = 1 ] \
  && ok "a page that loaded and said nothing → exit 2 saying so and what Chrome printed, launched once (never a blind retry)" || bad "silent: rc=$rc launches=$(grep -c '^silent|' "$WSD/log") — $out"
out="$(ws --after first --upto last --against lin.out)"; rc=$?
grep -qx '|/tests/run.html?after=first&upto=last|False' "$WSD/log" && [ "$rc" = 0 ] && ok "a slice (--after / --upto) reaches run.html as its own ?after=&upto=, escaped in the frame's address" || bad "slice src: rc=$rc $(tail -2 "$WSD/log")"
out="$(ws --against lin.out)"; rc=$?
grep -qx '|/tests/run.html|False' "$WSD/log" && [ "$rc" = 0 ] && ok "no filter → the whole suite: run.html with no query, and no only= on the top page either" || bad "whole suite src: rc=$rc $(tail -1 "$WSD/log")"
out="$(ws --only green --against no-such.out)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | grep -q 'no Linux driver result' && ok "an --against file with no driver result → exit 2, nothing judged" || bad "bad --against: rc=$rc — $out"
L0="$(wc -l < "$WSD/log")"; out="$(WS_CHROME=none ws --only green)"; rc=$?
[ "$rc" = 2 ] && [ "$(wc -l < "$WSD/log")" = "$L0" ] && ok "no Windows Chrome → exit 2, nothing launched" || bad "no chrome: rc=$rc — $out"
(cd "$WSD" && FM_WIN_CHROME=none python3 tests/_win_suite.py --available >/dev/null 2>&1); rc1=$?
(cd "$WSD" && FM_WIN_CHROME="$WSD/stubchrome" python3 tests/_win_suite.py --available >/dev/null 2>&1); rc2=$?
[ "$rc1" = 1 ] && [ "$rc2" = 0 ] && ok "--available says 1 with no Windows Chrome and 0 with one" || bad "--available: none=$rc1 stub=$rc2"
# THE CONTROL: the same wrapper and tests in this machine's Linux Chrome first, so a red that comes from running without the
# driver, or from the wrapper, is red on BOTH sides and never reads as a Windows issue
out="$(ws --only mix --linux-control --out ctl.json)"; rc=$?
[ "$rc" = 1 ] && grep -qx 'mix|/tests/run.html?only=mix|True' "$WSD/log.lin" && printf '%s' "$out" | grep -q '^   WINDOWS ONLY: win only' \
  && ok "--linux-control runs the same wrapper in Linux Chrome, and a test green there and red in Windows Chrome is WINDOWS ONLY" || bad "control: rc=$rc — $(printf '%s' "$out" | tail -4)"
python3 - "$WSD/ctl.json" <<'PY' && ok "…against the control's own per-test list: red on both, Linux NOT RUN, needs the driver and runs only here as before" || bad "control verdicts: $(head -c 700 "$WSD/ctl.json")"
import json, sys
d = json.load(open(sys.argv[1]))
n = lambda k: sorted(x['name'] for x in d[k])
assert n('windowsOnly') == ['win only'] and n('redBoth') == ['both red'] and n('linuxNotRun') == ['lin notrun'], d
assert n('needsDriver') == ['asks gc', 'cdp words'] and n('linuxUnknown') == [] and n('onlyWindowsRan') == ['aac only here'], d
assert d['control'] == 'linux' and 'Regression 4/7' in d['controlSummary'], d
PY
w="$(tail -1 "$WSD/log.argv")"; l="$(tail -1 "$WSD/log.lin.argv")"
case "$w" in *primaryHoverType=2*) wm=1 ;; *) wm=0 ;; esac
case "$w" in *--hide-scrollbars*) wh=1 ;; *) wh=0 ;; esac
case "$l" in *--hide-scrollbars*primaryHoverType=2*|*primaryHoverType=2*--hide-scrollbars*) lf=1 ;; *) lf=0 ;; esac
case "$w$l" in *--mute-audio*--mute-audio*) mu=1 ;; *) mu=0 ;; esac
[ "$wm$wh$lf$mu" = 1011 ] && ok "…both sides get a mouse and no sound; Linux gets its _platform flags, Windows keeps its own scrollbars" || bad "launch flags (mouse/scrollbars/linux/mute = $wm$wh$lf$mu): windows=[$w] linux=[$l]"
L0="$(wc -l < "$WSD/log")"; out="$(ws --only lsilent --linux-control)"; rc=$?
[ "$rc" = 2 ] && printf '%s' "$out" | grep -q 'the Linux control: no verdict' && [ "$(wc -l < "$WSD/log")" = "$L0" ] \
  && ok "a Linux control with no verdict → exit 2, nothing judged, and Windows Chrome is never launched" || bad "silent control: rc=$rc — $out"
# THE WRAPPER'S OWN SCRIPT, in node with a fake runner page: it must answer real input with the driver's NOTRUN reply and a
# garbage collection with an error (both at once, not after a 30 s wait), never grant a CPU throttle, name each test that
# asked, and post the verdict with that list. A test that asked nothing is not named (the control).
(cd "$WSD" && python3 -c 'import sys; sys.path.insert(0, "tests"); import _win_suite as S; print(S.WRAP % {"w": 1280, "id": "abc", "ms": 600000, "s": 600, "src": "/tests/run.html"})') > "$WSD/wrap.html"
cat > "$WSD/wrap.js" <<'NODE'
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync(process.argv[2], 'utf8');
const js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const app = { __fmLastTest: 'asks input', __fmWantInput: { seq: 3, steps: [] } };
const sum = { textContent: 'Loading app' };
const runWin = { __fmResults: null, __fmNotRun: [] };
const runDoc = { getElementById: (id) => id === 'app' ? { contentWindow: app } : id === 'sum' ? sum : null };
let posted = null, tick = null;
/* the page's globals are handed in as parameters, so node's own fetch / navigator are never touched */
new Function('document', 'navigator', 'fetch', 'setInterval', js)(
  { getElementById: () => ({ contentDocument: runDoc, contentWindow: runWin }) },
  { userAgent: 'node' },
  (u, o) => { posted = { u: u, body: JSON.parse(o.body) }; return Promise.resolve(); },
  (fn) => { tick = fn; return 1; });
tick();
assert.strictEqual(app.__fmInputDone, 3, 'real input was not answered');
assert.ok(/^NOTRUN: /.test(app.__fmInputErr), 'the input reply is not the NOTRUN form tests.js reads: ' + app.__fmInputErr);
app.__fmLastTest = 'asks gc'; app.__fmWantGc = { seq: 7 }; tick();
assert.strictEqual(app.__fmGcDone, 7, 'the collection was not answered');
assert.ok(app.__fmGc && app.__fmGc.err && app.__fmGc.seq === 7, 'the collection reply carries no error');
app.__fmLastTest = 'asks cpu'; app.__fmWantCpu = { rate: 2.2, until: Date.now() + 30000 }; tick();
assert.strictEqual(app.__fmCpuRate, undefined, 'a CPU throttle was granted - no page can give one');
app.__fmWantCpu = null; app.__fmLastTest = 'asks nothing'; tick();
assert.strictEqual(posted, null, 'posted before the runner said anything');
sum.textContent = 'Regression 1/1 ✓'; runWin.__fmResults = [{ name: 'asks nothing', ok: true, error: '' }]; tick();
assert.ok(posted && posted.u === '/__win/result?id=abc', 'no verdict posted');
assert.deepStrictEqual(Object.keys(posted.body.asked).sort(), ['asks cpu', 'asks gc', 'asks input'], JSON.stringify(posted.body.asked));
assert.deepStrictEqual(posted.body.asked['asks input'], ['input']);
assert.deepStrictEqual(posted.body.ran, [{ name: 'asks nothing', ok: true, pending: false, error: '', notRun: '' }]);
console.log('wrapper ok');
NODE
if command -v node >/dev/null 2>&1; then
  o="$(node "$WSD/wrap.js" "$WSD/wrap.html" 2>&1)"
  [ "$o" = "wrapper ok" ] && ok "the wrapper answers input (NOTRUN) and a collection (an error) at once, grants no throttle, and names exactly the tests that asked" || bad "wrapper script: $(printf '%s' "$o" | head -4)"
else
  bad "node is not installed — the wrapper's script could not be checked"
fi
grep -q 'NOTRUN: ' tests/tests.js && grep -q '__fmInputErr' tests/tests.js && ok "…and tests.js still reads a NOTRUN: input reply as NOT RUN HERE" || bad "tests/tests.js no longer reads __fmInputErr's NOTRUN: form — the wrapper's input reply would turn into a red"
echo
echo "── BOTH WIDTHS AT ONCE: the two passes side by side, and nothing let through that was refused one after the other (14 Dec) ──"
# ship.sh's own lines, from the suite's time cap to the end of its phone section, in a fixture with a stub driver that writes down when
# each pass starts and ends. That log is the proof: two passes that overlap, and fingers and red tests alone only after both are over.
BW="$TMP/bothw"; mkdir -p "$BW/tests" "$BW/tools" "$BW/js" "$BW/bin" "$BW/.claude/ship"
awk '/^SUITE_TIMEOUT=2700$/{f=1} /^# ─── THE NAMES GATE AGAIN/{exit} f{print}' tools/ship.sh > "$BW/body"
BWKILL="$(awk '/^_verdict\(\) \{/{f=1} f && /^}/{exit} f && /kill "\$_PHONE_PID"/{print}' tools/ship.sh)"   # the EXIT handler's own line
[ -s "$BW/body" ] && [ -n "$BWKILL" ] || bad "ship.sh's passes or its EXIT handler's line could not be read: the checks below prove nothing"
cp tools/_platform.sh tools/_testfloor.sh tools/_redtitles.py tools/_spotjudge.py "$BW/tools/"; : > "$BW/tools"/perf_report.py
{ cat <<'PRE'
set -uo pipefail
. tools/_platform.sh; . tools/_testfloor.sh
ship_phase() { echo "phase $1" >> log; }
fm_ncpu() { echo "${CORES:-16}"; }
suite_seconds_for() { echo 60; }; suite_timeout() { echo 60; }; suite_seconds_record() { :; }
_fails() { grep -o 'FAIL[^"]*'; }
test_floor_check() { :; }; notrun_report() { :; }; font_report() { :; }; leaks_report() { :; }
PRE
  printf 'bye() {\n%s\n}\ntrap bye EXIT; trap "exit 143" TERM\n' "$BWKILL"
  cat "$BW/body"; echo 'echo REACHED THE COMMIT'; } > "$BW/passes.sh"
cat > "$BW/tests/_cdp.py" <<'STUB'
# STUB driver: writes down when it starts and ends, and ends the way the case asks ("green,1.5" = green after 1.5 s)
import json, os, sys, time
a = sys.argv[1:]; w = a[a.index('--width') + 1] if '--width' in a else '1280'
say = lambda s: open('log', 'a').write(s + '\n')
if '--url' in a: say('alone ' + w); print(json.dumps({"ok": True, "summary": "Regression 1/1", "failures": [], "notRun": []})); sys.exit(0)
how, secs = os.environ['DESK' if w == '1280' else 'PHONE'].split(',')
open('pid-' + w, 'w').write(str(os.getpid())); say('start ' + w); time.sleep(float(secs)); say('end ' + w)
if how == 'none': print(json.dumps({"ok": False, "error": "no browser answered"})); sys.exit(2)
print(json.dumps({"ok": how == 'green', "summary": "Regression %s at %s" % (how, w), "failures": [] if how == 'green' else ["FAILa red test — it broke at " + w],
                  "notRun": [{"name": "a finger test", "reason": "needs real touch emulation (a finger)"}]}, ensure_ascii=False))
STUB
printf "  test('a red test', () => {});\n" > "$BW/tests/tests.js"   # tools/_redtitles.py looks a red row's title up here
cat > "$BW/tests/_touch_pass.py" <<'STUB'
import json, sys
g = lambda k: sys.argv[sys.argv.index(k) + 1]
open('log', 'a').write('fingers ' + g('--width') + '\n'); open(g('--remaining'), 'w').close()
json.dump({"pass": ["a finger test"], "total": 1, "notRun": []}, open(g('--out'), 'w'))
STUB
printf '#!/bin/sh\nexec /bin/sleep 0.3\n' > "$BW/bin/sleep"; chmod +x "$BW/bin/sleep"   # ship.sh's own pauses, short
printf 'MemAvailable: 8000000 kB\n' > "$BW/much"; printf 'MemAvailable: 2000000 kB\n' > "$BW/little"
( cd "$BW" && echo a > js/app.js && echo a > tools/x.txt && git init -q . && git add js tools && git -c user.email=t@t -c user.name=t commit -q -m a && echo b > js/app.js )
bwrun() {   # $1 = the desktop pass, $2 = the phone pass, then VAR=value …; prints the exit status. What the release itself was launched with stays out of it.
  local d="$1" p="$2"; shift 2; rm -f "$BW/log" "$BW"/.claude/ship/*
  ( cd "$BW" && env -u FM_SHIP_ONE_BY_ONE -u CORES PATH="$BW/bin:$(shim_os Linux):$PATH" DESK="$d" PHONE="$p" _FM_MEMINFO="$BW/much" "$@" bash passes.sh > out 2>&1 ); echo $?
}
bwlog() { tr '\n' '|' < "$BW/log"; }
said() { grep -qF -- "$1" "$BW/out"; }
SIDE='phase desktop|start 1280|start 380|end 1280|end 380|'
TURNS='phase desktop|start 1280|end 1280|phase touch-desktop|fingers 1280|phase phone|start 380|end 380|phase touch-phone|fingers 380|'
rc="$(bwrun green,1.5 green,1.5)"; l="$(bwlog)"
[ "$rc" = 0 ] && said 'REACHED THE COMMIT' && [ "$l" = "${SIDE}phase touch-desktop|fingers 1280|phase phone|phase touch-phone|fingers 380|" ] \
  && ok "both green: the phone pass runs beside the desktop pass, once, and both finger rounds run after the two are over" || bad "both green: rc=$rc log=$l — $(tail -3 "$BW/out")"
rc="$(bwrun red,0.8 green,1.5)"; l="$(bwlog)"
[ "$rc" = 1 ] && said 'SUITE IS RED —' && said 'it broke at 1280' && said 'green at 380px' && said 'ran before it, or on the load of the pass that ran beside it (FM_SHIP_ONE_BY_ONE=1' && [ "$l" = "phase desktop|start 1280|start 380|end 1280|end 380|alone 1280|" ] \
  && ok "a red desktop pass refuses; its red is run alone after the phone pass is over, the phone's green is said, and so is the other pass's load" || bad "red desktop: rc=$rc log=$l — $(tail -3 "$BW/out")"
rc="$(bwrun green,1 red,1)"; l="$(bwlog)"
[ "$rc" = 1 ] && said 'SUITE IS RED AT PHONE WIDTH' && said 'It is GREEN at 1280px' && ! said 'REACHED' && [ "$l" = "${SIDE}alone 380|" ] \
  && ok "a red phone pass beside a green desktop pass refuses, before any finger round" || bad "red phone: rc=$rc log=$l — $(tail -3 "$BW/out")"
rc="$(bwrun red,1 red,1)"
[ "$rc" = 1 ] && said 'it broke at 1280' && said 'it broke at 380' && ! said 'It is GREEN at 1280px' && ok "both red: both lists are printed, and neither width is called green" || bad "both red: rc=$rc — $(tail -5 "$BW/out")"
rc="$(bwrun green,1 none,0.2)"; [ "$rc" = 1 ] && said 'THE PHONE PASS DID NOT RUN' && ! grep -q fingers "$BW/log" && ok "a phone pass that never ran is not a green one" || bad "dead phone pass: rc=$rc log=$(bwlog)"
t0=$SECONDS; rc="$(bwrun none,0.6 green,20)"; l="$(bwlog)"
[ "$rc" = 1 ] && said 'THE SUITE DID NOT RUN' && [ $(( SECONDS - t0 )) -lt 10 ] && [ "$l" = 'phase desktop|start 1280|start 380|end 1280|' ] \
  && ok "a desktop pass with no verdict refuses at once and ends the phone pass" || bad "dead desktop pass: rc=$rc after $(( SECONDS - t0 ))s log=$l — $(tail -3 "$BW/out")"
for w in "FM_SHIP_ONE_BY_ONE=1 FM_SHIP_ONE_BY_ONE=1" "_FM_MEMINFO=$BW/little 1953 MB of memory free" "CORES=6 6 cores"; do
  rc="$(bwrun green,0.4 green,0.4 "${w%% *}")"; l="$(bwlog)"
  [ "$rc" = 0 ] && said 'REACHED THE COMMIT' && said "not beside it: ${w#* }" && [ "$l" = "$TURNS" ] && ok "one after the other, as before: ${w#* }" || bad "one by one (${w#* }): rc=$rc log=$l — $(grep 'beside' "$BW/out")"
done
rc="$(export FM_SHIP_ONE_BY_ONE=1 CORES=6; bwrun green,0.4 green,0.4)"; l="$(bwlog)"   # 15 Dec: a release launched with the switch set was refused here, by these very cases
[ "$rc" = 0 ] && [ "${l#"$SIDE"}" != "$l" ] && ok "a switch the release itself was launched with does not reach these cases" || bad "the launch's own FM_SHIP_ONE_BY_ONE reached a case: rc=$rc log=$l"
rc="$(bwrun green,0.4 red,0.4 FM_SHIP_ONE_BY_ONE=1)"; [ "$rc" = 1 ] && said 'SUITE IS RED AT PHONE WIDTH' && said 'PASSES ALONE' && ! said 'the pass that ran beside it' && ! said REACHED && ok "…and there a red phone pass refuses as it always did, with no talk of a pass beside it" || bad "one by one, red phone: rc=$rc"
rm -f "$BW/log" "$BW"/pid-*   # here, not in the background: the loop below must not read the last case's log
( cd "$BW" && exec env -u FM_SHIP_ONE_BY_ONE -u CORES PATH="$BW/bin:$(shim_os Linux):$PATH" DESK=green,2 PHONE=green,30 _FM_MEMINFO="$BW/much" bash passes.sh > out 2>&1 ) & BWP=$!
for _ in $(seq 1 60); do grep -q '^start 380' "$BW/log" 2>/dev/null && break; sleep 0.1; done
kill -TERM "$BWP" 2>/dev/null; wait "$BWP" 2>/dev/null; rc=$?; sleep 0.5; PP="$(cat "$BW/pid-380" 2>/dev/null)"
[ "$rc" = 143 ] && [ -n "$PP" ] && ! kill -0 "$PP" 2>/dev/null && ok "a ship that is ended takes the phone pass with it" || { bad "the ship ended (rc $rc) and left the phone pass running (pid ${PP:-none})"; [ -n "$PP" ] && kill "$PP" 2>/dev/null; }
( cd "$BW" && git checkout -q -- js/app.js && echo b > tools/x.txt ); rc="$(bwrun green,0.3 green,0.3)"; l="$(bwlog)"
[ "$rc" = 0 ] && [ "$l" = 'phase desktop|start 1280|end 1280|' ] && ok "control: no shipped source changed, so there is no phone pass either way" || bad "a tools-only release: rc=$rc log=$l"

echo "── ship.sh runs THIS test whenever a file it proves changes (6 Oct, the port audit, minor) ──"
# A release that edited only tools/_shipgates.py (the feature gate, and the sh() that makes a failed git a refusal) shipped
# with no self-test at all: ship.sh runs this file only when a file in its trigger list changes, and the list was written by
# hand. So the list is checked against what this file actually exercises: every tools/ and tests/ script named above.
TRIG="$(grep -E '^if \[ -n "\$\(git status --porcelain -- .*tools/test-port\.sh' tools/ship.sh | head -1)"
if [ -z "$TRIG" ]; then bad "ship.sh has no 'git status --porcelain -- … tools/test-port.sh …' trigger line — this check cannot see when it runs"
else
  printf '%s\n' "$TRIG" | tr ' ' '\n' | grep -qxF 'tools/_platform.sh' \
    && ok "control: the test-port trigger reader finds its existing platform helper" || bad "the trigger reader missed the platform helper"
  printf '%s\n' "$TRIG" | tr ' ' '\n' | grep -qxF 'tools/_shiplock.sh' \
    && ok "test-port trigger includes the ship lock used by the live fixture" || bad "the live fixture ship lock is absent from the trigger"
  _untrig=""
  for f in $(grep -oE '(tools|tests)/[A-Za-z0-9_.-]+\.(sh|py)' "$REPO/tools/test-port.sh" | sort -u); do
    printf '%s\n' "$TRIG" | tr ' ' '\n' | grep -qxF "$f" || _untrig="$_untrig $f"
  done
  [ -z "$_untrig" ] && ok "every script this test exercises is in ship.sh's trigger for it ($(printf '%s\n' "$TRIG" | tr ' ' '\n' | grep -cE '^(tools|tests)/') files)" || bad "ship.sh would ship a change to these WITHOUT running this test:$_untrig"
fi

echo "── while a ship runs the tick says what to build, and IDLE after 15 min with no worktree edit (11 Oct, \"slacking again\") ──"
SI="$TMP/shipidle"; mkdir -p "$SI/tools" "$SI/.claude/worktrees/w1/js"
cp "$REPO/tools/_shipidle.sh" "$REPO/tools/_classify.py" "$SI/tools/"
printf '%s\n' '# Requests' '' '- [ ] **5 — Make the thing faster** (1 Oct)' '      **STATUS: 🟢 READY — nothing is stopping this**' '' > "$SI/REQUESTS.md"
echo 'x' > "$SI/.claude/worktrees/w1/js/a.js"; touch -d '30 minutes ago' "$SI/.claude/worktrees/w1/js/a.js"
# FM_WORKTREE_ROOTS set but empty: since #1133 the reader also reads ~/fm-helper-wt and ~/fm-codex-wt by default, and the
# builder's real edits there made this throwaway repo read as busy (v18.09's first ship, 27 Oct).
o="$(FM_WORKTREE_ROOTS= bash "$SI/tools/_shipidle.sh" "$SI" 15 2>&1)"
printf '%s' "$o" | grep -q '^⚠️ IDLE DURING SHIP: 3[0-9] min' && ok "a worktree untouched for 30 min → IDLE DURING SHIP, with the minutes" || bad "no IDLE line after 30 idle minutes: $o"
printf '%s' "$o" | grep -q 'next workable (oldest first): .*5' && ok "…and it names the next workable item (next_up)" || bad "the next item is not named: $o"
touch "$SI/.claude/worktrees/w1/js/a.js"
o="$(FM_WORKTREE_ROOTS= bash "$SI/tools/_shipidle.sh" "$SI" 15 2>&1)"
printf '%s' "$o" | grep -q 'IDLE DURING SHIP' && bad "control: a file edited just now still reads as idle: $o" || ok "control: a worktree edited just now is not idle"
grep -q 'tools/_shipidle.sh' "$REPO/tools/tick.sh" && awk '/A SHIP IS RUNNING/{s=NR} /_shipidle.sh/{i=NR} /^  exit 0$/{if(s&&!e)e=NR} END{exit !(s && i && i > s && i < e)}' "$REPO/tools/tick.sh" \
  && ok "tick.sh runs it inside the ship-running branch, before that branch exits" || bad "tick.sh does not run tools/_shipidle.sh while a ship runs"

echo "── #1070: every test Chrome is launched with --mute-audio (he heard test sounds through his speakers) ──"
# a launcher under tests/ that starts a headless Chrome and never says --mute-audio
unmuted() { for f in "$1"/*.py "$1"/*.sh; do [ -f "$f" ] || continue
  grep -q -e '--headless' "$f" && ! grep -q -e '--mute-audio' "$f" && echo "$f"; done; }
mkdir -p "$TMP/mute"
printf "Popen([exe, '--headless=new', '--mute-audio', url])\n" > "$TMP/mute/good.py"
printf "Popen([exe, '--headless=new', url])\n" > "$TMP/mute/loud.py"
u="$(unmuted "$TMP/mute")"
[ "$u" = "$TMP/mute/loud.py" ] && ok "control: a fixture launcher without the flag is named, the muted one is not" || bad "control: unmuted() named '$u'"
u="$(unmuted "$REPO/tests")"
[ -z "$u" ] && ok "every headless Chrome launcher in tests/ carries --mute-audio" || bad "launches Chrome without --mute-audio: $u"

echo
if [ "$FAILED" = 0 ]; then echo "✅ port: every check passed"; else echo "❌ port: a check FAILED (above)"; fi
exit "$FAILED"
