#!/bin/bash
# ═══ THE FAILSAFE'S OWN TEST ═══════════════════════════════════════════════════════════════════════
#
#   tools/test-rollback.sh        # ~30 seconds, touches nothing outside a temp clone
#
# WHY THIS EXISTS. `tools/rollback.sh` is the answer to his question "whats the fail safe if an ai
# fucks up all the code?" — and on the day it was written it broke TWICE, in opposite directions:
#   · it was UNTRACKED, so `git clean -fd` (the usual reflex while clearing up an AI's mess) deleted
#     it, and its own `git stash push -u` would have swept it into a stash on first real use;
#   · then the fix that made the restore exact removed it from the other side — every release predates
#     the commit that added it, so "delete files added since the target" deleted the tool you are
#     standing in. `./tools/rollback.sh` afterwards said "no such file or directory".
# Both were found by ad-hoc probing, not by anything in the repo. By this project's own doctrine
# (CLAUDE.md: "when something important goes wrong, do not write a reminder — remove the possibility")
# the disaster-recovery tool being the one script with no test was the real defect.
#
# ⚠️ IT CANNOT TOUCH THE LIVE SITE. Everything happens in a throwaway clone whose `ssh` and `origin`
# remotes are re-pointed at a local bare repo, so the push inside rollback.sh is real — which is the
# point, it is the step that has to be exercised — and goes nowhere near GitHub.
set -uo pipefail
cd "$(dirname "$0")/.."
REPO="$PWD"
# The XXXXXX template form, as prove.sh and spotcheck.sh use: BSD `mktemp -d -t name` appends its own suffix, but GNU and
# uutils refuse a -t template with no X's (6 Oct, measured) — TMP came back empty and every path below became /fake.git, /work.
# Beside the repo, not in /tmp (15 Dec): on the laptop /tmp is a 3.9 GB RAM disk and the history is bigger, so the clone below
# failed with no space left and this test refused every release that changed rollback.sh. On the repo's own disk git clones
# with hard links. TMPDIR, when set, still decides.
TMP="$(mktemp -d "${TMPDIR:-$(dirname "$REPO")}/fm-rollback-test-XXXXXX")"
{ [ -n "$TMP" ] && [ -d "$TMP" ]; } || { echo "❌ could not make a temp dir — nothing was tested"; exit 1; }
trap 'rm -rf "$TMP"' EXIT
FAILED=0
ok()   { printf '  ✅ %s\n' "$1"; }
bad()  { printf '  ❌ %s\n' "$1"; FAILED=1; }

echo "── setting up a throwaway clone (the live site cannot be reached from it) ──"
git init -q --bare "$TMP/fake.git"
git clone -q "$REPO" "$TMP/work" 2>/dev/null || { echo "❌ could not clone"; exit 1; }
cd "$TMP/work"
# rollback.sh publishes `main`, and a clone's only branch is whatever the source checkout is on — main on the Mac, a work
# or port branch anywhere else. Name it main here so the test exercises the publish, not a missing branch (no-op on main).
git checkout -q -B main
# the script under test is the WORKING COPY's, not HEAD's — this must catch a fault before it ships (and so is the effects
# reader it calls, #1338)
cp "$REPO/tools/rollback.sh" tools/rollback.sh
[ -f "$REPO/tools/fx-ids.py" ] && cp "$REPO/tools/fx-ids.py" tools/fx-ids.py && git add tools/fx-ids.py
git add tools/rollback.sh && git commit -q -m "fixture: the rollback.sh under test"
git remote remove ssh 2>/dev/null; git remote remove origin 2>/dev/null
git remote add ssh "$TMP/fake.git"; git push -q ssh HEAD:main; git fetch -q ssh
# #1233: once today's build has the spare copy, a target without it is published only when typed back (section 12). The sections
# before that are about everything else a rollback does, with -y, so they start from a build without it: every script that names
# the copy's database, renamed, as rollback.sh reads all of js/. Whether today's build names it there is section 12's CONTROL, and
# today's build is the WORKING COPY's, as the rollback.sh under test is (23 Dec): read from HEAD, the release that brings the copy
# could never ship (HEAD is the one before it), and one that takes the name away would have.
sp_strip() { local f; for f in $(git grep -l freemotion-spare -- js/); do sed -i.bak 's/freemotion-spare/freemotion-nospare/g' "$f" && rm -f "$f.bak"; done; }
SP_REAL=0; git -C "$REPO" grep -q freemotion-spare -- js/ && SP_REAL=1
if git grep -q freemotion-spare HEAD -- js/; then
  sp_strip
  git commit -qam "fixture: a build from before the spare copy"
fi

TARGET="$(git log --format='%s' -600 | grep -oE '^v[0-9]+\.[0-9]+' | sed -n '6p')"
[ -n "$TARGET" ] || { echo "❌ could not find a release to roll back to"; exit 1; }
BEFORE="$(grep -o '>v[0-9][0-9.]*<' index.html | head -1 | tr -d '><')"
# today's index.html and the target's, kept for check 5b (the cache numbers)
git show HEAD:index.html > "$TMP/idx-before.html"
T_HASH="$(git log --format='%H %s' | grep -m1 -E "^[0-9a-f]+ $TARGET( |—|$)" | cut -d' ' -f1)"
git show "$T_HASH:index.html" > "$TMP/idx-target.html" 2>/dev/null
echo "── rolling $BEFORE back to $TARGET ──"
./tools/rollback.sh "$TARGET" -y > "$TMP/out.txt" 2>&1 || bad "rollback.sh exited non-zero: $(tail -2 "$TMP/out.txt")"

# 1. the app really is that release
NOW="$(grep -o '>v[0-9][0-9.]*<' index.html | head -1 | tr -d '><')"
[ "$NOW" = "$TARGET" ] && ok "the app is back to $TARGET" || bad "the app says $NOW, expected $TARGET"

# 2. THE FAILSAFE SURVIVED ITS OWN USE — the bug that shipped on 12 Sep
[ -x tools/rollback.sh ] && ok "tools/rollback.sh still exists and is executable" \
                         || bad "tools/rollback.sh DELETED ITSELF — the failsafe does not survive one use"
./tools/rollback.sh >/dev/null 2>&1 && ok "it can be run again immediately" \
                                    || bad "it cannot be run a second time"
[ -f README.md ] && ok "README.md survived" || bad "README.md was deleted by the rollback"

# 3. …AND SO DID ITS INSTRUCTIONS. CLAUDE.md exists in every old release, so a plain restore
#    OVERWRITES it and strips the paragraph that tells the next session the tool exists.
if grep -q 'rollback.sh' CLAUDE.md; then ok "CLAUDE.md kept its rollback section"
else bad "CLAUDE.md was rewound — the docs telling the next AI the failsafe exists are gone"; fi

# 4. his record did not travel backwards
if [ "$(git show "$(git rev-parse HEAD~1)":REQUESTS.md 2>/dev/null | wc -l)" -le "$(wc -l < REQUESTS.md)" ]; then
  ok "REQUESTS.md did not shrink"
else bad "REQUESTS.md travelled backwards — logged requests were lost"; fi

# 5. ship.sh is not jammed afterwards — the version label, the newest log line and the stamp agree
LOG="$(grep -o '^- v[0-9]\+\.[0-9]\+' POLISH-LOG.md | tail -1 | sed 's/^- //')"
REQ="$(grep -o 'at v[0-9][0-9.]*' REQUESTS.md | head -1 | sed 's/^at //')"
[ "$LOG" = "$TARGET" ] && ok "POLISH-LOG's newest line is $TARGET (ship.sh's gate passes)" \
                       || bad "POLISH-LOG's newest line is $LOG but the app is $TARGET — ship.sh will refuse to release"
[ "$REQ" = "$TARGET" ] && ok "REQUESTS.md's stamp is $TARGET (ship.sh's gate passes)" \
                       || bad "REQUESTS.md is stamped $REQ but the app is $TARGET — ship.sh will refuse to release"

# 5b. NO CACHE NUMBER WENT BACKWARDS (bughunt6 #4). The restore put index.html's ?v= numbers back to the target's, lower
#     than today's for every file changed since. sw.js answers a ?v= address cache-first, and ship.sh bumps a changed file
#     by one, so the first fix after a rollback to compositor.js?v=238 shipped as ?v=239: an address a release between the
#     target and today had already published with other code, which a device that last opened the app back then still
#     holds and is served from its cache, beside the new index.html. rollback.sh now moves every restored number a later
#     release went past to one above the highest that file has had in any index.html (so above today's).
#     FAILS BEFORE THE FIX: every file changed between $TARGET and today comes back at $TARGET's lower number (STILL below),
#     and the output says nothing about cache numbers.
#     CONTROLS, which hold before and after: with the numbers taken out, index.html is exactly $TARGET's (only numbers
#     moved), and rolling back to $TARGET a second time is still "already identical", with no new commit.
vmap() { grep -oE '[A-Za-z0-9_./-]+[?]v=[0-9A-Za-z.]+' "$1" | awk '{ q = index($0, "?v="); p = substr($0, 1, q - 1); vs = substr($0, q + 3); if (vs !~ /^[0-9]+([.][0-9]+)?$/ || length(vs) >= 10) next; if (!(p in s)) { s[p] = 1; print p, vs + 0 } }'; }   # a stamp of a file's bytes is no number: section 8
vmap "$TMP/idx-before.html" > "$TMP/v-before"; vmap "$TMP/idx-target.html" > "$TMP/v-target"; vmap index.html > "$TMP/v-now"
VCHK="$(awk -v tgt="$TARGET" 'FILENAME == ARGV[1] { b[$1] = $2; next } FILENAME == ARGV[2] { t[$1] = $2; next }
  ($1 in t) && ($1 in b) && t[$1] + 0 < b[$1] + 0 { went++; if ($2 + 0 <= b[$1] + 0) print "STILL " $1 " is ?v=" $2 " (today ?v=" b[$1] ", " tgt " ?v=" t[$1] ")" }
  END { print "WENT " went + 0 }' "$TMP/v-before" "$TMP/v-target" "$TMP/v-now")"
WENT="$(printf '%s\n' "$VCHK" | sed -n 's/^WENT //p')"
if [ ! -s "$TMP/v-target" ] || [ "${WENT:-0}" -eq 0 ]; then
  bad "no cache number went backwards between $BEFORE and $TARGET (or $TARGET's index.html could not be read), so 5b proves nothing"
elif printf '%s\n' "$VCHK" | grep -q '^STILL '; then
  bad "the rollback put back cache numbers a later release had already used, so the next ship's +1 lands on an address a device may hold with other code: $(printf '%s\n' "$VCHK" | grep '^STILL ' | head -3 | sed 's/^STILL //' | tr '\n' ';')"
else ok "all $WENT cache numbers that went backwards were moved above today's"; fi
grep -q 'cache numbers' "$TMP/out.txt" && ok "it says what it did to the cache numbers" \
                                       || bad "the rollback's output says nothing about the cache numbers it restored"
if [ "$(sed -E 's/[?]v=[0-9]+([.][0-9]+)?/?v=/g' index.html)" = "$(sed -E 's/[?]v=[0-9]+([.][0-9]+)?/?v=/g' "$TMP/idx-target.html")" ]; then ok "CONTROL: apart from its cache numbers, index.html is exactly $TARGET's"
else bad "CONTROL: index.html differs from $TARGET's in more than its cache numbers"; fi
H5="$(git rev-parse HEAD)"
./tools/rollback.sh "$TARGET" -y > "$TMP/again.txt" 2>&1
if [ "$(git rev-parse HEAD)" = "$H5" ] && [ -z "$(git status --porcelain)" ] && grep -q 'already identical' "$TMP/again.txt"; then
  ok "CONTROL: rolling back to $TARGET a second time is a no-op (already identical, no commit)"
else bad "CONTROL: rolling back to $TARGET a second time was not a no-op: $(tail -2 "$TMP/again.txt" | tr '\n' ' ')"; fi

# 6. orphan removal still works on an APP file
echo "// added after the target" > js/rollback-test-orphan.js
git add js/rollback-test-orphan.js && git commit -q -m "v99.99 — fixture that must be removed"
./tools/rollback.sh "$TARGET" -y >/dev/null 2>&1
[ -f js/rollback-test-orphan.js ] && bad "a file added after the target survived the rollback" \
                                  || ok "a file added after the target was removed"

# 7. history intact, and the rollback is reversible
git cat-file -e "$(git rev-list --all | tail -1)" 2>/dev/null && ok "history is intact — nothing was destroyed"
./tools/rollback.sh "$BEFORE" -y >/dev/null 2>&1
BACK="$(grep -o '>v[0-9][0-9.]*<' index.html | head -1 | tr -d '><')"
[ "$BACK" = "$BEFORE" ] && ok "rolling forward again restores $BEFORE — the rollback is reversible" \
                        || bad "could not roll forward again (got $BACK)"

# 8. it refuses to publish when nothing can answer a yes/no
if ./tools/rollback.sh "$TARGET" < /dev/null >"$TMP/noty.txt" 2>&1; then
  bad "it published with no tty and no -y — an agent can pull the failsafe silently"
else ok "it refuses to publish when there is no one to ask (and no -y)"; fi

# 9. THE VERDICT ON A BUILD OLDER THAN v16.80 IS RUN HERE, NOT JUST FOUND IN THE TEXT (queue 915 clause 5,
#    review round 1). An older build cannot read a clip reused from Add → Media, and its first launch can delete
#    the shared copy for good — the warning is the only thing between him and that. The browser suite can only
#    read this script's text, so a flipped version comparison, or a warning that could never fire, passed it.
#    v15.99 is here on purpose: its minor number is ABOVE 80, so a comparison that forgot the major fails on it.
label_now() { grep -o '>v[0-9][0-9.]*<' index.html | head -1 | tr -d '><'; }
H0="$(git rev-parse HEAD)"; L0="$(label_now)"
unchanged() { [ "$(git rev-parse HEAD)" = "$H0" ] && [ "$(label_now)" = "$L0" ] && [ -z "$(git status --porcelain)" ]; }
verdict() {   # $1 = target, $2 = warn | ok
  local out rc; out="$(./tools/rollback.sh "$1" --check 2>&1)"; rc=$?
  if [ "$2" = warn ]; then
    if [ $rc = 0 ] && printf '%s' "$out" | grep -q 'OLDER THAN v16.80' && printf '%s' "$out" | grep -q 'FIRST TIME IT OPENS'; then ok "$1 --check warns that it cannot read reused clips and can delete shared copies at its first launch"
    else bad "$1 --check did NOT warn (exit $rc) — a rollback there would blank every reused clip with no warning"; fi
  else
    if [ $rc = 0 ] && printf '%s' "$out" | grep -q '✅' && ! printf '%s' "$out" | grep -q 'OLDER THAN'; then ok "$1 --check says it can read reused clips"
    else bad "$1 --check warned (exit $rc) although it can read reused clips"; fi
  fi
}
verdict v16.79 warn
verdict v15.99 warn
verdict "$(git rev-list --max-parents=0 HEAD | tail -1)" warn   # no version label at all: decided by ancestry
verdict v16.80 ok
verdict "$L0" ok
unchanged && ok "--check touched nothing" || bad "--check changed the tree or made a commit"

# 10. …and publishing one takes the version TYPED BACK. A "y" is what every safe rollback takes, and -y is a
#     script saying yes — neither may be the keystroke that costs him clips for good.
if ./tools/rollback.sh v16.79 -y < /dev/null >"$TMP/y79.txt" 2>&1; then bad "-y published a release older than v16.80 from a script"
elif unchanged; then ok "-y does not publish a release older than v16.80 (nothing changed)"
else bad "-y was refused but the tree or history changed anyway"; fi
if command -v expect >/dev/null 2>&1; then
  expect -c 'set timeout 60; spawn ./tools/rollback.sh v16.79; expect "type v16.79 and press enter"; send "y\r"; expect eof' >"$TMP/t79y.txt" 2>&1
  if unchanged && grep -q 'stopped. Nothing was changed' "$TMP/t79y.txt"; then ok "at a terminal, a y does not publish a release older than v16.80"
  else bad "at a terminal, a y published (or started to publish) a release older than v16.80"; fi
  expect -c 'set timeout 180; spawn ./tools/rollback.sh v16.79; expect "type v16.79 and press enter"; send "v16.79\r"; expect eof' >"$TMP/t79v.txt" 2>&1
  [ "$(label_now)" = "v16.79" ] && ok "typing the version back does publish it" \
                                 || bad "typing v16.79 back did not roll back to it (the app says $(label_now)): $(tail -2 "$TMP/t79v.txt")"
  ./tools/rollback.sh "$L0" -y >/dev/null 2>&1
  [ "$(label_now)" = "$L0" ] && ok "and rolling forward to $L0 again works" || bad "could not roll forward to $L0 again (the app says $(label_now))"
else
  bad "expect is not installed, so the typed-back question cannot be exercised"
fi

# 11. THE EFFECTS A TARGET DOES NOT HAVE ARE NAMED BEFORE THE QUESTION (#1338). Opening a project, an older build drops every
#     effect its registry does not know, and the project is saved without it. A fixture commit adds two rows to FM.EFFECTS, so
#     the commit before it is a target missing both: the warning names both, with the version, before the question. A later
#     commit that registers nothing makes a target with the same effects: no warning, and no "could not compare".
#     FAILS BEFORE THE FIX: rollback.sh said nothing about effects (CONTROL, 11 Dec: this section run on the rollback.sh of
#     85d475671 printed no warning, and its two checks of the warning failed).
#     Two targets miss them: one from before #1357 (its js/storage.js has no fxLater), which loses them, and one that keeps
#     them. Each gets its own sentence, and the one that keeps them is never called a loss.
L_FX0="$(label_now)"
sed -i.bak 's/fxLater/fxGone/g' js/storage.js && rm -f js/storage.js.bak
git commit -qam "fixture: a build that drops what it does not know" 2>/dev/null
H_FX0="$(git rev-parse HEAD)"
# on its FIRST line, in the app's real file: a reader that stops at the word (grep -q) ends git show in the middle, and under pipefail that read as 'not
# there' for every release that has it (13 Dec: 20 of 20)
{ printf '%s\n' "// fxLater"; cat js/storage.js; } > js/storage.js.new && mv js/storage.js.new js/storage.js
[ "$(wc -c < js/storage.js)" -gt 65536 ] && ok "the fixture's storage.js is as long as the app's" || bad "the fixture's storage.js is too short to catch a reader that stops early"
git commit -qam "fixture: a build that keeps it"
H_FXK="$(git rev-parse HEAD)"
printf '%s\n' "FM.EFFECTS.push({ type: 'rbfixone', label: 'Fixture One' });" "FM.EFFECTS.push({ type: 'rbfixtwo', label: 'Fixture Two' });" >> js/compositor.js
git commit -qam "fixture: two effects the commit before does not have"
H_FX1="$(git rev-parse HEAD)"
FX_NEW="$(python3 tools/fx-ids.py --missing "$H_FX0" 2>&1 | cut -f1 | tr '\n' ' ')"
[ "$FX_NEW" = "rbfixone rbfixtwo " ] && ok "CONTROL: the fixture's two effects are read from its own compositor.js, and only they are new" \
                                     || bad "CONTROL: tools/fx-ids.py does not read exactly the fixture's two effects as new (got: $FX_NEW)"
FX_LINE="$(./tools/rollback.sh "$H_FX0" --check 2>&1 | grep 'lose them when opened in')"
if printf '%s' "$FX_LINE" | grep -qF 'Fixture One' && printf '%s' "$FX_LINE" | grep -qF 'Fixture Two' && printf '%s' "$FX_LINE" | grep -qF "opened in $L_FX0."; then
  ok "a target missing two effects: the warning names both (Fixture One, Fixture Two) and $L_FX0"
else bad "a target missing two effects did not get a warning naming both (got: ${FX_LINE:-nothing})"; fi
FX_KEPT="$(./tools/rollback.sh "$H_FXK" --check 2>&1)"
if printf '%s' "$FX_KEPT" | grep -qF 'Fixture One' && printf '%s' "$FX_KEPT" | grep -qF 'Nothing is lost' && ! printf '%s' "$FX_KEPT" | grep -qF 'lose them'; then
  ok "a target that keeps what it does not know: both are named, and nothing is called lost"
else bad "a target that keeps what it does not know got the wrong sentence: $(printf '%s\n' "$FX_KEPT" | grep -E 'EFFECTS|lost' | head -2 | tr '\n' ' ')"; fi
./tools/rollback.sh "$H_FX0" < /dev/null > "$TMP/fx-noty.txt" 2>&1
FX_AT="$(grep -n 'lose them when opened in' "$TMP/fx-noty.txt" | head -1 | cut -d: -f1)"; ASK_AT="$(grep -n 'nothing here can answer' "$TMP/fx-noty.txt" | head -1 | cut -d: -f1)"
if [ -n "$FX_AT" ] && [ -n "$ASK_AT" ] && [ "$FX_AT" -lt "$ASK_AT" ] && [ "$(git rev-parse HEAD)" = "$H_FX1" ] && [ -z "$(git status --porcelain)" ]; then
  ok "the effects warning comes before the question (and nothing changed)"
else bad "the effects warning does not come before the question: $(head -c 300 "$TMP/fx-noty.txt" | tr '\n' ' ')"; fi
printf '%s\n' "// a change that registers nothing" >> js/compositor.js
git commit -qam "fixture: a change that leaves the effects alone"
FX_SAME="$(./tools/rollback.sh "$H_FX1" --check 2>&1)"
if printf '%s' "$FX_SAME" | grep -qE 'lose them when opened in|could not compare the effects'; then
  bad "a target with the same effects got an effects warning: $(printf '%s\n' "$FX_SAME" | grep 'effects' | head -2 | tr '\n' ' ')"
else ok "a target with the same effects: no effects warning"; fi

# 8. THE LOOK'S OWN STAMPS STAY AS THEY WERE. theme-cutline.css?v=<ten letters and digits> is a stamp of the file's bytes, not a number: the step that moves
#    cache numbers up read its leading digits as one and wrote ?v=1781416818b0775ba89, which tools/look/build.py then refused to check or repair (13 Dec).
#    CONTROL: a plain number beside it does go up.
sed -i.bak -E 's/theme-light[.]css[?]v=[0-9A-Za-z]+/theme-light.css?v=300/g' index.html && rm -f index.html.bak; git commit -qam "fixture: the light sheet had a plain number once"
sed -i.bak -E 's/theme-(cutline|light)[.]css[?]v=[0-9A-Za-z]+/theme-\1.css?v=5e1aaaaaaa/g' index.html && rm -f index.html.bak
git commit -qam "fixture: a look stamp that starts with a digit"; H_LK="$(git rev-parse HEAD)"
sed -i.bak -E 's/theme-(cutline|light)[.]css[?]v=[0-9A-Za-z]+/theme-\1.css?v=9f2bbbbbbb/g; s/js\/storage[.]js[?]v=[0-9]+/js\/storage.js?v=99001/' index.html && rm -f index.html.bak
printf '%s\n' "// fixture" >> theme-cutline.css; git commit -qam "fixture: a later look stamp, and a later number"
git push -q ssh HEAD:main; git fetch -q ssh
./tools/rollback.sh "$H_LK" -y > "$TMP/look.txt" 2>&1
LK="$(grep -oE 'theme-(cutline|light)[.]css[?]v=[0-9A-Za-z]+' index.html | sort -u | tr '\n' ' ')"; LN="$(grep -oE 'js/storage[.]js[?]v=[0-9]+' index.html | head -1)"
[ "$LN" = "js/storage.js?v=99002" ] && ok "CONTROL: a plain number is moved above the highest there was ($LN)" || bad "CONTROL: the plain number beside the look's stamp is $LN, not js/storage.js?v=99002: $(tail -2 "$TMP/look.txt" | tr '\n' ' ')"
[ "$LK" = "theme-cutline.css?v=5e1aaaaaaa theme-light.css?v=5e1aaaaaaa " ] && ok "the look's own stamps are the target's (the light sheet had plain numbers once)" || bad "the look's stamps after the step back are $LK, not ?v=5e1aaaaaaa on both sheets"

# 12. A BUILD WITHOUT THE SPARE COPY IS NAMED BEFORE THE QUESTION, AND PUBLISHED ONLY WHEN TYPED BACK (#1233). When storage is full,
#     a save is kept whole in a second database (freemotion-spare). A build without it opens such a project as it was when storage
#     filled, and its first start can delete the clips added since for good. Three fixture commits: one without the copy, one with
#     it, and a later one with it, which is today. FAILS BEFORE THE FIX: rollback.sh said nothing of it, and -y published it.
#     And today's build with the database named in a script of its own is still one with the copy (second review of #1233, 7):
#     read from js/storage.js alone, it looked like a build without one, and nothing was said.
[ "$SP_REAL" = 1 ] && ok "CONTROL: today's build names the spare copy's database under js/, where rollback.sh looks for it" || bad "CONTROL: today's build names no freemotion-spare under js/, so rollback.sh never warns of a build without the spare copy"
sp_strip
git commit -qam "fixture: a build without the spare copy" >/dev/null 2>&1; H_SP0="$(git rev-parse HEAD)"   # nothing to commit when the build before it had none
git grep -q freemotion-spare "$H_SP0" -- js/ && bad "CONTROL: the fixture without the spare copy still has it"
printf '%s\n' "// freemotion-spare" >> js/storage.js; git commit -qam "fixture: a build with the spare copy"; H_SP1="$(git rev-parse HEAD)"
printf '%s\n' "// a later build" >> js/storage.js; git commit -qam "fixture: a later build with the spare copy"; H_SP2="$(git rev-parse HEAD)"
sp_same() { [ "$(git rev-parse HEAD)" = "$H_SP2" ] && [ -z "$(git status --porcelain)" ]; }
SP_OUT="$(./tools/rollback.sh "$H_SP0" --check 2>&1)"; SP_RC=$?
if [ $SP_RC = 0 ] && printf '%s' "$SP_OUT" | grep -q 'KEEPS NO SPARE COPIES' && printf '%s' "$SP_OUT" | grep -q 'opens as it was when storage filled'; then ok "--check on a build without the spare copy says what is not there"
else bad "--check on a build without the spare copy said nothing of it (exit $SP_RC)"; fi
SP_KEEP="$(./tools/rollback.sh "$H_SP1" --check 2>&1)"
if printf '%s' "$SP_KEEP" | grep -q 'keeps spare copies' && ! printf '%s' "$SP_KEEP" | grep -q 'KEEPS NO SPARE COPIES'; then ok "CONTROL: a build with the spare copy gets no such warning"
else bad "CONTROL: a build with the spare copy got the wrong verdict: $(printf '%s\n' "$SP_KEEP" | grep -iE 'spare' | head -2 | tr '\n' ' ')"; fi
sp_same && ok "--check touched nothing" || bad "--check changed the tree or made a commit"
git checkout -q --detach
sed -i.bak '/freemotion-spare/d' js/storage.js && rm -f js/storage.js.bak
printf '%s\n' "// freemotion-spare" > js/spare-db.js; git add js/spare-db.js; git commit -qam "fixture: today's build, its spare database named in a script of its own"
SP_MV="$(./tools/rollback.sh "$H_SP0" --check 2>&1)"
if printf '%s' "$SP_MV" | grep -q 'KEEPS NO SPARE COPIES'; then ok "with the database named in another script, today's build still counts as one with the spare copy, and the warning comes"
else bad "with the database named in js/spare-db.js, today's build looks like one without the spare copy: no warning"; fi
git checkout -q main
sp_same && ok "CONTROL: back on today's build after that" || bad "CONTROL: the fixture with the database in its own script did not go away"
./tools/rollback.sh "$H_SP0" -y < /dev/null > "$TMP/sp-y.txt" 2>&1; SP_RC=$?
SP_AT="$(grep -n 'KEEPS NO SPARE COPIES' "$TMP/sp-y.txt" | head -1 | cut -d: -f1)"; SP_NO="$(grep -n 'never published from a script' "$TMP/sp-y.txt" | head -1 | cut -d: -f1)"
if [ $SP_RC != 0 ] && [ -n "$SP_AT" ] && [ -n "$SP_NO" ] && [ "$SP_AT" -lt "$SP_NO" ] && sp_same; then ok "-y does not publish a build without the spare copy, and the warning comes first (nothing changed)"
else bad "-y and a build without the spare copy: exit $SP_RC, $(head -c 300 "$TMP/sp-y.txt" | tr '\n' ' ')"; fi
if command -v expect >/dev/null 2>&1; then
  expect -c "set timeout 60; spawn ./tools/rollback.sh $H_SP0; expect \"type $H_SP0 and press enter\"; send \"y\\r\"; expect eof" >"$TMP/sp-ty.txt" 2>&1
  if sp_same && grep -q 'stopped. Nothing was changed' "$TMP/sp-ty.txt"; then ok "at a terminal, a y does not publish a build without the spare copy"
  else bad "at a terminal, a y published (or started to publish) a build without the spare copy"; fi
  expect -c "set timeout 180; spawn ./tools/rollback.sh $H_SP0; expect \"type $H_SP0 and press enter\"; send \"$H_SP0\\r\"; expect eof" >"$TMP/sp-tv.txt" 2>&1
  if [ "$(git rev-parse HEAD)" != "$H_SP2" ] && ! git grep -q freemotion-spare HEAD -- js/; then ok "typing it back does publish it"
  else bad "typing $H_SP0 back did not roll back to it: $(tail -2 "$TMP/sp-tv.txt" | tr '\n' ' ')"; fi
else
  bad "expect is not installed, so the typed-back question for a build without the spare copy cannot be exercised"
fi

echo
[ "$FAILED" = 0 ] && echo "✅ rollback.sh holds up." || echo "❌ rollback.sh is BROKEN — do not rely on it until this passes."
exit $FAILED
