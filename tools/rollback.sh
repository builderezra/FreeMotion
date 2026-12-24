#!/bin/bash
# ═══ PUT FREEMOTION BACK TO AN EARLIER RELEASE — the answer to "what if an AI wrecks the code?" ═══
#
# His question, 12 Sep: "whats the fail safe if an ai fucks up all the code? how do i undo what they did"
#
# THE SHORT ANSWER: every release is a commit, every commit is pushed to GitHub, and nothing is ever
# deleted. So any release can be put back. This script is that, as one command, because the real answer
# has to be usable at the moment it is needed — which is the moment he is annoyed and does not want a
# git tutorial.
#
#   tools/rollback.sh                 list the last releases, newest first
#   tools/rollback.sh v16.12          put the app back to exactly how it was at v16.12, and push it live
#   tools/rollback.sh 35c1fe7         …or by commit id, if a version is not what you have
#
# ⚠️ WHAT IT DOES NOT TOUCH: HIS PROJECTS. They live in localStorage and IndexedDB on the device, not in
# this repo — a rollback changes the app's code, never his work.
# ⚠️ …BUT AN OLD ENOUGH BUILD CANNOT READ ALL OF HIS WORK (queue 915 clause 5). A clip added more than once
# from Add → Media is stored ONCE, as a shared copy every reuse points at. v16.80 was the first release that
# can read one; anything older shows those clips BLANK, leaves them out of backups, drops them from any
# template or element updated there, and — at its FIRST LAUNCH, with nothing done by him — its boot sweep
# deletes for good every shared copy whose Media tile is already gone: removed, cleared, or simply pushed
# off the end of the 300-tile list by newer imports (a build before v3.72 deletes every one, tile or not). So
# "leave the tiles alone" is NOT a safe way to stay there. This script says so, plainly, BEFORE it asks to
# publish, and for such a release a "y" is not enough: he types the version back, and -y cannot say it.
# `tools/rollback.sh <version> --check` prints only the verdicts and touches nothing.
# ⚠️ AND AN OLDER BUILD DROPS EVERY EFFECT IT DOES NOT HAVE (#1338): opening a project there removes it, and the project is
# saved without it. Which effects those are is read from both releases' own js/ (tools/fx-ids.py), and said BEFORE it asks.
# A build with #1357 in it keeps them instead (they wait in the project until a build that has them opens it), and then that is said.
# ⚠️ AND A BUILD WITHOUT THE SPARE COPY CANNOT OPEN WHAT ONLY THE COPY HAS (#1233). When storage is full, a save is kept whole in a
# second database, and that copy is what opens. A build without it opens such a project as it was when storage filled, and its
# first start can delete for good the clips added since. Said before the question and in --check, and published only when typed back.
#
# ⚠️ IT NEVER REWRITES HISTORY. It makes a NEW commit that restores the old files, so the record of what
# happened stays intact and there is no force-push. Roll back the rollback the same way if need be.
# ⚠️ AND NO CACHE NUMBER GOES BACKWARDS (bughunt6 #4). index.html's ?v= numbers that a later release already used are moved
# above every number that file has had, in the same commit, and it says which: see the block before the commit.
set -uo pipefail
cd "$(dirname "$0")/.."

if [ $# -eq 0 ]; then
  echo "The last releases, newest first. Roll back with:  tools/rollback.sh <version>"
  echo
  # BSD sed on macOS has no `t` branch the way GNU does — awk is the portable answer, and this script
  # has to work on HIS machine at the moment he needs it, not on a Linux box.
  # ⚠️ WITH DATES. He is not going to say "put it back to v16.12" — he is going to say "it was fine on
  # Tuesday", and a list of version numbers cannot answer that. `tools/rollback.sh 60` widens the window.
  git log --format='%h|%ad|%s' --date=format:'%a %d %b %H:%M' -"${2:-25}" | awk -F'|' '{
      split($3, w, " "); v = (w[1] ~ /^v[0-9]+\.[0-9]+$/) ? w[1] : "·";
      printf("  %-8s  %-17s (%s)  %.52s\n", v, $2, $1, $3); }'
  echo
  echo "The version the app is on right now: $(grep -o '>v[0-9][0-9.]*<' index.html | head -1 | tr -d '><')"
  exit 0
fi

WANT="$1"
# a version like v16.12 → the commit whose message starts with it; otherwise treat it as a commit id
if printf '%s' "$WANT" | grep -qE '^v?[0-9]+\.[0-9]+$'; then
  V="$(printf '%s' "$WANT" | sed 's/^v//')"
  HASH="$(git log --format='%H %s' | grep -m1 -E "^[0-9a-f]+ v$V( |—|$)" | cut -d' ' -f1)"
  [ -n "$HASH" ] || { echo "❌ no release called v$V in the history. Run tools/rollback.sh with no arguments to see the list."; exit 1; }
else
  HASH="$(git rev-parse --verify "$WANT^{commit}" 2>/dev/null)" || { echo "❌ '$WANT' is not a version or a commit id."; exit 1; }
fi

SUBJ="$(git log -1 --format='%s' "$HASH" | cut -c1-90)"
echo "→ putting the app back to:  $SUBJ"
echo "   (commit $HASH)"

# ── A BUILD OLDER THAN v16.80 CANNOT READ A REUSED CLIP (queue 915 clause 5) ─────────────────────
# Said BEFORE the question below, because after the publish a warning is only a post-mortem. The version
# comes from the target's OWN index.html label — a rollback commit carries the old label, so this is right
# even when the target is itself an earlier rollback — and ancestry is the fallback for a commit with no label.
READER_V=16.80
target_label="$(git show "$HASH:index.html" 2>/dev/null | grep -o '>v[0-9][0-9]*\.[0-9][0-9]*<' | head -1 | tr -d '><v')"
PREDATES=0
if [ -n "$target_label" ]; then
  PREDATES="$(awk -v a="$target_label" -v b="$READER_V" 'BEGIN { split(a, x, "."); split(b, y, "."); print ((x[1]+0 < y[1]+0) || (x[1]+0 == y[1]+0 && x[2]+0 < y[2]+0)) ? 1 : 0 }')"
else
  READER_HASH="$(git log --format='%H %s' | grep -m1 -E "^[0-9a-f]+ v${READER_V}( |—|\$)" | cut -d' ' -f1)"
  if [ -z "$READER_HASH" ] || ! git merge-base --is-ancestor "$READER_HASH" "$HASH" 2>/dev/null; then PREDATES=1; fi
fi
WHO="${target_label:+v$target_label}"; [ -n "$WHO" ] || WHO="THAT RELEASE"   # a commit with no version label still gets a readable sentence
if [ "$PREDATES" = 1 ]; then
  echo
  echo "⚠️  WARNING — $WHO IS OLDER THAN v$READER_V, AND CANNOT READ CLIPS YOU REUSED FROM ADD → MEDIA."
  echo "   Since then a clip added more than once from the Media tiles is stored once and shared. On this older build:"
  echo "   · every one of those clips shows BLANK;"
  echo "   · the FIRST TIME IT OPENS — before you touch anything — it deletes FOR GOOD every shared copy whose Media"
  echo "     tile is already gone (removed, cleared, or just pushed off the end of the list by newer imports), and"
  echo "     later any whose tile goes while you are on it. Those clips then stay blank even after you roll forward;"
  echo "   · backups made there leave those clips out, and updating a template or element there drops them from it for good."
  echo "   Leaving the tiles alone does NOT make it safe. Your original imports are safe."
  echo "   Unless you are sure you never reused a clip from Add → Media, pick v$READER_V or later."
  echo
elif [ "${2:-}" = "--check" ]; then
  echo "✅ $WHO can read clips reused from Add → Media (v$READER_V or later)."
fi
# ── A BUILD WITHOUT THE SPARE COPY CANNOT OPEN WHAT ONLY THE COPY HAS (#1233) ─────────────────────────
# When the small store is full, a save it refuses is kept whole in a second database (freemotion-spare), and that copy is what
# opens. A build without it reads only the small store: such a project opens there as it was when storage filled, everything
# since missing, and at its first start its sweep deletes for good the clips only the copy names (the library's own list was
# refused by the same full store). Back on a build with copies, the copy opens again with those clips blank. Decided by CONTENT,
# like #1338 below: the target's own scripts, all of js/ (a refactor may move the database's name out of storage.js), and only
# when today's have the copy (a rollback from a build without one changes nothing there). Said before the question, and such a
# target is published only when typed back, like the one above.
NOSPARE=0
if git grep -q freemotion-spare HEAD -- js/ 2>/dev/null && ! git grep -q freemotion-spare "$HASH" -- js/ 2>/dev/null; then NOSPARE=1; fi
if [ "$NOSPARE" = 1 ]; then
  echo
  echo "⚠️  WARNING — $WHO KEEPS NO SPARE COPIES (#1233), SO WORK KEPT ONLY IN ONE IS NOT THERE."
  echo "   When storage is full, today's build keeps each save in a spare copy, and that copy is what opens. On $WHO:"
  echo "   · a project whose newest work is only in its spare copy opens as it was when storage filled: everything since is missing;"
  echo "   · the first time it opens, it can delete FOR GOOD the clips added since then, and they stay blank after you roll forward;"
  echo "   · backups and project files made there have only that older version."
  echo "   Unless storage was never full on any of your devices, pick a build that has the spare copy."
  echo
elif [ "${2:-}" = "--check" ]; then
  echo "✅ $WHO keeps spare copies (#1233), or there are none to lose."
fi
# ── AN OLDER BUILD DROPS THE EFFECTS IT DOES NOT HAVE (#1338) ───────────────────────────────────────
# Opening a project, a build removes every effect whose type its registry does not know (js/storage.js sanitizeEffects), and
# the project is then saved without it, so rolling forward again does not bring it back. Which effects those are is read from
# the two commits' OWN files (tools/fx-ids.py reads FM.EFFECTS from each with git show), never from a list kept by hand, and
# said BEFORE the question like the warnings around it (--check says it too). A list it cannot read is said, not guessed.
# Since #1357 a build keeps what it does not know: a target whose js/storage.js has `fxLater` loses nothing, and the line says that.
if [ -f tools/fx-ids.py ]; then
  _FX="$(python3 tools/fx-ids.py --missing "$HASH" HEAD 2>&1)"; _FXRC=$?
else
  _FX="tools/fx-ids.py is missing"; _FXRC=2
fi
if [ "$_FXRC" = 0 ] && [ -n "$_FX" ]; then
  _FXN="$(printf '%s\n' "$_FX" | wc -l | tr -d ' ')"
  _FXS="$(printf '%s\n' "$_FX" | awk -F'\t' '{ printf("%s%s", NR > 1 ? ", " : "", $2) }')"
  echo
  if git grep -q fxLater "$HASH" -- js/storage.js 2>/dev/null; then   # never `git show | grep -q`: grep stops at the word, git show dies of it, and pipefail says no
    echo "ℹ️  $WHO DOES NOT HAVE $_FXN OF TODAY'S EFFECTS: projects using $_FXS show without them there."
    echo "   Nothing is lost: it keeps them in the project, and they are back when you roll forward."
  else
    echo "⚠️  $WHO DOES NOT HAVE $_FXN OF TODAY'S EFFECTS: projects using $_FXS lose them when opened in $WHO."
    echo "   It drops an effect it does not know as it opens a project, and the project is saved without it, so rolling forward"
    echo "   again does not bring it back."
  fi
  echo
elif [ "$_FXRC" != 0 ]; then
  echo "⚠️  could not compare the effects of $WHO with today's: $(printf '%s\n' "$_FX" | tail -1 | cut -c1-140)"
fi
[ "${2:-}" = "--check" ] && exit 0

# ── IT PUBLISHES main, SO IT RUNS ON main (6 Oct) ─────────────────────────────────────────────────
# Everything below commits on the CURRENT branch and then pushes the local branch called main. On any other branch (a Mac
# work branch, the WSL laptop's port branch) that restored the files on the wrong branch and pushed a stale or unrelated
# main — "the push did not land" at best. Refuse before touching anything. Kept inside this file on purpose:
# test-rollback.sh exercises this one file in a throwaway clone, so it must not depend on any other tool.
_BRANCH="$(git symbolic-ref --short HEAD 2>/dev/null || true)"
if [ "$_BRANCH" != main ]; then
  echo "❌ a rollback publishes main, but this checkout is on ${_BRANCH:-a detached HEAD}. Nothing was changed."
  echo "   Switch to main first (git switch main), then run this again."
  exit 1
fi

# ── AN OLDER RELEASE MAY STILL NAME ANOTHER EDITING APP (#1264 review, 25 Nov) ────────────────────────────────────
# His words, 24 Nov: "absolutely zero trace anywhere in any of our files". ship.sh's names gate refuses a release that names
# one, but a rollback publishes an OLD release's files, and every release before the sweep has them. So it is said here,
# BEFORE the question, with the places. A warning and not a refusal: a failsafe that refuses at the moment he needs it is
# worse, and the next release takes them out again. The files kept at today below are not read (they do not go back), and
# the commit does not copy the old release's subject (some named one).
if [ -f tools/names-gate.py ]; then
  _NAMES="$(python3 tools/names-gate.py rev "$HASH" REQUESTS.md POLISH-LOG.md INBOX.md tools CLAUDE.md README.md 2>&1)"; _NRC=$?
  if [ "$_NRC" = 1 ]; then
    echo
    echo "⚠️  $WHO STILL NAMES ANOTHER EDITING APP in its files. Publishing it puts those lines back on GitHub and on the"
    echo "   live site, until the next release takes them out again:"
    printf '%s\n' "$_NAMES" | grep -v '^names-gate self-test' | sed 's/^/   /' | head -15
    echo
  elif [ "$_NRC" != 0 ]; then
    echo "⚠️  could not check whether $WHO names another editing app: $(printf '%s\n' "$_NAMES" | tail -1 | cut -c1-140)"
  fi
fi

# ── ASK BEFORE PUBLISHING, BECAUSE THE NEXT STEP IS PUBLIC ───────────────────────────────────────
# One argument and this commits AND pushes to the URL his installed app updates from. A mistyped version
# silently republishes the wrong build. One keystroke is not a tutorial, and it is the difference between
# a tool you can run while annoyed and a tool you can run while annoyed AND wrong. `-y` skips it for a
# script; a non-interactive shell skips it too rather than hanging forever.
# ⚠️ AND IT REFUSES RATHER THAN SKIPPING WHEN THERE IS NO ONE TO ASK. The first version was gated on
# `[ -t 0 ]`, so a non-interactive shell simply skipped the question — which meant an AGENT could
# publish to his live site with no human in the loop. For a tool whose entire purpose is "what if an AI
# wrecks the code", being the one script an AI can fire unprompted is backwards. `-y` is the deliberate,
# visible way to say yes from a script; an absent tty and no `-y` is now a stop, not a shrug.
# ── …AND A RELEASE THAT CAN LOSE HIS CLIPS NEEDS MORE THAN A "y" (queue 915, review round 1) ───────
# A "y" is what every SAFE rollback takes too, so the same keystroke must not say yes to both — typed by
# reflex, it would be the one that costs him clips for good. Typing the version back is one line, and
# nothing types it by reflex. -y cannot say it either: this is never published from a script, only by him.
# (#1233: a build without the spare copy, too.)
CONFIRMED=0
if [ "$PREDATES" = 1 ] || [ "$NOSPARE" = 1 ]; then
  _WHY=""; [ "$PREDATES" = 1 ] && _WHY="is older than v$READER_V"
  [ "$NOSPARE" = 1 ] && _WHY="${_WHY:+$_WHY and }keeps no spare copies"
  _LOSS=""; [ "$PREDATES" = 1 ] && _LOSS="reused clips"
  [ "$NOSPARE" = 1 ] && _LOSS="${_LOSS:+$_LOSS and }clips added since storage filled"
  if [ ! -t 0 ]; then
    echo "❌ $WHO $_WHY, and that is never published from a script — not even with -y."
    echo "   If you really mean it, run it yourself in a terminal: it will ask you to type the version back."
    exit 1
  fi
  printf '   this will PUBLISH %s to https://builderezra.github.io/FreeMotion/ — %s can be LOST FOR GOOD there.\n' "$WHO" "$_LOSS"
  printf '   to go ahead anyway, type %s and press enter (anything else stops): ' "$WANT"
  read -r ANS
  if [ "$ANS" = "$WANT" ] || { [ -n "$target_label" ] && { [ "$ANS" = "v$target_label" ] || [ "$ANS" = "$target_label" ]; }; }; then
    CONFIRMED=1
  else
    echo "→ stopped. Nothing was changed."; exit 0
  fi
fi
if [ "$CONFIRMED" = 0 ] && [ "${3:-}" != "-y" ] && [ "${2:-}" != "-y" ] && [ ! -t 0 ]; then
  echo "❌ nothing here can answer a yes/no, and this would PUBLISH to the live site."
  echo "   If you really mean it, say so out loud:  tools/rollback.sh $WANT -y"
  exit 1
fi
if [ "$CONFIRMED" = 0 ] && [ "${3:-}" != "-y" ] && [ "${2:-}" != "-y" ] && [ -t 0 ]; then
  printf '   this will PUBLISH that version to https://builderezra.github.io/FreeMotion/\n'
  printf '   type y and press enter to go ahead (anything else stops): '
  read -r ANS
  case "$ANS" in y|Y|yes|YES) ;; *) echo "→ stopped. Nothing was changed."; exit 0;; esac
fi

if [ -n "$(git status --porcelain)" ]; then
  STASH="rollback-safety-$(date +%s)"
  echo "→ there are uncommitted changes; parking them first as a stash called $STASH (nothing is lost)"
  git stash push -u -m "$STASH" >/dev/null || { echo "❌ could not park the current changes. Nothing has been rolled back."; exit 1; }
  echo "   get them back later with:  git stash list   then   git stash pop"
fi

git checkout "$HASH" -- . || { echo "❌ could not restore those files. Nothing is committed."; exit 1; }

# ── HIS RECORD DOES NOT TRAVEL BACKWARDS ─────────────────────────────────────────────────────────
# `git checkout <hash> -- .` restores EVERY tracked file, which includes REQUESTS.md — his running list
# of everything he has asked for. Rolling the code back to v16.12 would also rewind that list to what it
# said at v16.12, silently dropping every request logged since. Losing a logged request is the precise
# failure REQUESTS.md exists to prevent, so the record files are put straight back to their current
# committed state. The CODE goes back; the notes keep going forward.
for keep in REQUESTS.md POLISH-LOG.md INBOX.md; do
  [ -f "$keep" ] && git checkout HEAD -- "$keep" 2>/dev/null
done
# ── AND THE WORKSHOP STAYS AT TODAY, WHICH IS NOT A PREFERENCE — IT IS THE FAILSAFE SURVIVING ────
# 🚨 CAUGHT BY RUNNING THIS SCRIPT FOR REAL, IN A THROWAWAY CLONE, ON 12 SEP. Rolling back to v16.12
# DELETED tools/rollback.sh. Every release in the history predates the commit that added this script,
# so "restore the files that existed then, remove the ones added since" removes the very tool you are
# standing in — the next `./tools/rollback.sh` after a rollback said "no such file or directory".
# That is the SAME fault the discoverability probes found hours earlier (the script was untracked, so
# `git clean -fd` and its own `git stash -u` would eat it) arriving from the opposite direction, which
# is worth stating plainly: the failsafe must be the one thing a rollback cannot take away.
# tools/ is the workshop, not the product. What he is putting back is the app his phone loads; the
# scripts that do the putting-back have no business travelling with it.
# ⚠️ CLAUDE.md AND README.md BELONG HERE TOO, AND LEAVING THEM OUT WAS A HALF-FIX I SHIPPED.
# The exemption in the removal loop below only stops a file being DELETED. CLAUDE.md exists in every
# old release, so `git checkout "$HASH" -- .` two lines up OVERWRITES it — measured: at v16.12 it
# contains the string "rollback.sh" exactly 0 times. So the first rollback silently stripped the
# paragraph telling the next AI that this script exists, out of the one file auto-loaded into every
# session. The tool survived and its instructions did not, which is the same failure wearing a hat.
git checkout HEAD -- tools CLAUDE.md README.md 2>/dev/null || true

# ── AND FILES ADDED SINCE THAT RELEASE ARE REMOVED ───────────────────────────────────────────────
# `checkout <hash> -- .` restores what existed THEN; it does not delete what was added SINCE. Without
# this the tree is a mixture — the old index.html plus newer orphaned modules — which is not "exactly
# how it was", and a leftover file is exactly the sort of thing that reads as "the rollback did not work".
git ls-tree -r --name-only HEAD | while IFS= read -r f; do
  case "$f" in REQUESTS.md|POLISH-LOG.md|INBOX.md|tools/*|README.md|CLAUDE.md) continue;; esac
  git cat-file -e "$HASH:$f" 2>/dev/null || rm -f "$f"
done

# A restore that differs from HEAD only in index.html's cache numbers is the same app: it happens when the target is the
# release HEAD already rolled back to, whose numbers the block below moved up. The same files, nothing to publish.
_PORC="$(git status --porcelain)"
if [ -n "$_PORC" ] && [ "$(printf '%s\n' "$_PORC" | cut -c4-)" = "index.html" ] \
   && [ "$(sed -E 's/[?]v=[0-9]+([.][0-9]+)?/?v=/g' index.html)" = "$(git show HEAD:index.html 2>/dev/null | sed -E 's/[?]v=[0-9]+([.][0-9]+)?/?v=/g')" ]; then
  git checkout HEAD -- index.html
  _PORC=""
fi
if [ -z "$_PORC" ]; then echo "✅ already identical to that release — nothing to do."; exit 0; fi

# ── AND NO CACHE NUMBER GOES BACKWARDS (bughunt6 #4) ─────────────────────────────────────────────
# The restore above puts index.html's `?v=` numbers back to the target's, which are LOWER than today's for every file
# changed since. sw.js answers a `?v=` address CACHE-FIRST, keyed on the whole address, because the number is a promise
# that the address's bytes never change. Going backwards breaks that promise one release later: ship.sh bumps a changed
# file's number by one, so the first fix after a rollback to compositor.js?v=238 ships as ?v=239, an address a release
# between the target and today already published with OTHER code. A device that still holds that older ?v=239 (one that
# last opened the app back then: an iPad, the PC's installed app, a phone left on Home) is served the old file from its
# cache, beside the new index.html: a mixed build, with every symptom of a fix that "did not work". And a file index.html
# stopped naming is never pruned from the cache at all, so its old copies wait there indefinitely.
# So every restored number that some release already went past is moved to one above the highest that file has ever had,
# in today's index.html, the restored one or any earlier version of index.html. Numbers no later release passed are left
# alone: the same address, the same bytes. A failure here commits nothing, because publishing the old numbers is the bug.
# The history matters, not only today's index.html: main's numbers have gone DOWN before (compositor.js 296 -> 8.97 at v8.97,
# when the busters were release numbers for a while, and back up through the 200s since), so "one above today's" can
# still be an address an older release used. Decimal numbers like that are read whole, and replaced by a whole number.
# A stamp of a file's own bytes is no number (the look's two sheets: ten letters and digits, tools/look/build.py; the effect pictures' list: thirteen): the
# target's stamp is right for the target's bytes whatever came later, so it is left as it is. Ten characters or more, or a letter in it, is such a stamp.
_VTOK='[A-Za-z0-9_./-]+[?]v=[0-9]+([.][0-9]+)?'
_VTOP="$( { cat index.html; git show HEAD:index.html; git log --format= -p HEAD -- index.html; } 2>/dev/null \
  | grep -oE '[A-Za-z0-9_./-]+[?]v=[0-9A-Za-z.]+' \
  | awk '{ q = index($0, "?v="); p = substr($0, 1, q - 1); vs = substr($0, q + 3); if (vs !~ /^[0-9]+([.][0-9]+)?$/ || length(vs) >= 10) next; v = vs + 0; if (!(p in m) || v > m[p]) m[p] = v } END { for (p in m) print p " " m[p] }')"
_REBUMPED=""
if [ -f index.html ] && [ -n "$_VTOP" ]; then
  _REBUMPED="$(FM_VTOP="$_VTOP" FM_VTOK="$_VTOK" awk '
    BEGIN { n = split(ENVIRON["FM_VTOP"], L, "\n"); for (i = 1; i <= n; i++) if (split(L[i], kv, " ") == 2) top[kv[1]] = kv[2] + 0; re = ENVIRON["FM_VTOK"] }
    {
      line = $0; out = ""
      while (match(line, re)) {
        tok = substr(line, RSTART, RLENGTH); q = index(tok, "?v="); p = substr(tok, 1, q - 1); vs = substr(tok, q + 3); v = vs + 0
        nx = substr(line, RSTART + RLENGTH, 1)
        if ((p in top) && top[p] > v && nx !~ /[0-9A-Za-z]/ && length(vs) < 10) {
          nv = int(top[p]) + 1; tok = p "?v=" nv
          if (!(p in said)) { said[p] = 1; printf("%s ?v=%s -> ?v=%d\n", p, vs, nv) > "/dev/stderr" }
        }
        out = out substr(line, 1, RSTART - 1) tok; line = substr(line, RSTART + RLENGTH)
      }
      print out line
    }' index.html 2>&1 >index.html.rb)" && mv index.html.rb index.html \
    || { rm -f index.html.rb; echo "❌ could not move index.html's cache numbers above today's. Nothing is committed."; exit 1; }
fi
if [ -n "$_REBUMPED" ]; then
  echo "→ cache numbers: $(printf '%s\n' "$_REBUMPED" | wc -l | tr -d ' ') file(s) in index.html moved ABOVE every number they have had, so no phone can"
  echo "   be handed a cached copy of another version of a file under the same address (and the next release's +1 is a fresh one):"
  printf '%s\n' "$_REBUMPED" | sed 's/^/   · /'
else
  echo "→ cache numbers: no later release went past any of the restored ones, so none needed moving."
fi

# ── AND THE SHIP DOOR STAYS UNLOCKED ─────────────────────────────────────────────────────────────
# ⚠️ A ROLLBACK USED TO BRICK ship.sh, silently. Three of its gates compare index.html's version with
# the newest POLISH-LOG line and with REQUESTS.md's "at vNN.NN" stamp. Rolling the code back moves the
# first and deliberately not the other two, so every one of those gates fired afterwards with a message
# about writing a log entry that gave no hint the rollback had caused it. He could undo, and then he was
# stuck and could not ship the fix. Re-stamping both here keeps the invariant true by construction.
# A differently-worded line for the same version is legitimate (ship.sh's duplicate check compares whole
# LINES — thirteen versions already have two), so this appends rather than rewriting his record.
VERLABEL="$(grep -o '>v[0-9][0-9.]*<' index.html | head -1 | tr -d '><')"
if [ -n "$VERLABEL" ]; then
  printf -- '- %s — ROLLBACK on %s: the app was put back to this release with tools/rollback.sh. Nothing was deleted from the history; this is a new commit restoring old content, so it can be undone the same way. REQUESTS.md, POLISH-LOG.md and INBOX.md were deliberately NOT rewound. UNPROVABLE: a rollback ships no new behaviour to test — it restores behaviour that shipped, and was proved, under its own release line above.\n' \
    "$VERLABEL" "$(date '+%d %b %Y %H:%M')" >> POLISH-LOG.md
  awk -v v="$VERLABEL" 'BEGIN{d=0} !d && /at v[0-9]/ { sub(/at v[0-9][0-9.]*/, "at " v); d=1 } {print}' \
    REQUESTS.md > REQUESTS.md.rb && mv REQUESTS.md.rb REQUESTS.md
fi

git add -A
# the subject names the version and the commit, never the old release's own subject: some of those named another app (#1264)
git commit -q -m "ROLLBACK to ${target_label:+v$target_label, }commit ${HASH:0:9}

Put the app's files back to $HASH. Nothing was deleted from the history — this is a new
commit that restores the old content, so the rollback itself can be rolled back.
His projects are untouched: they live in localStorage / IndexedDB on the device, not here.
Cache numbers (?v=) a later release had already gone past were moved above every number those files have had.
(A build older than v16.80 cannot read clips reused from Add → Media — rollback.sh warns before publishing,
and publishes one only when the version is typed back.)" || { echo "❌ commit failed."; exit 1; }

# ⚠️ A FRESH CLONE HAS NO `ssh` REMOTE — it is a hand-added remote on his Mac, and remotes are not
# committed. On a new machine this script used to restore the files, commit, then die with "'ssh' does
# not appear to be a git repository", and tell him to run the command that had just failed. That is the
# exact machine a failsafe is FOR. So: use `ssh` where it exists (his Mac, where `origin` is an HTTPS
# URL with no stored credentials), and fall back to `origin` where it does not.
REMOTE=ssh
git remote get-url ssh >/dev/null 2>&1 || REMOTE=origin
git push "$REMOTE" main -q || { echo "⚠️  rolled back locally but the PUSH FAILED — the live site is unchanged."; echo "   Try:  git push $REMOTE main"; echo "   (if that asks for a username, the remote needs an SSH URL — that is the one thing only you can set up)"; exit 1; }
git fetch -q "$REMOTE" 2>/dev/null || true
if [ "$(git rev-parse HEAD)" = "$(git rev-parse "$REMOTE"/main 2>/dev/null)" ]; then
  echo "✅ rolled back and pushed. The live site updates in about a minute:"
  echo "   https://builderezra.github.io/FreeMotion/"
  echo "   the app now says: $(grep -o '>v[0-9][0-9.]*<' index.html | head -1 | tr -d '><')"
else
  echo "⚠️  the push did not land — HEAD and ssh/main differ. The live site is unchanged."
fi
