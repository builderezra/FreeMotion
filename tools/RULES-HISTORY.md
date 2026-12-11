# FreeMotion's rulebook before the 8 Dec 2026 tidy — history, not rules

On 8 Dec 2026 he asked for the rules to be tidied: *"see how many rules we've got whether they're even necessary whether
there's too Many and they might be from a very long time ago back when claude used to work differently so it needed rules
to actually function."* CLAUDE.md and LOOP.md were cut to one line per rule. Nothing was thrown away: both files are copied
below exactly as they stood, so the story behind every rule — the dates, his words, what went wrong — is still here.

**These are NOT the rules any more.** The live rules are [CLAUDE.md](../CLAUDE.md) and [LOOP.md](../LOOP.md); where they
disagree with anything below, they win. What changed in meaning, not only in length:
- the loop runs hourly at :17 (since 19 Nov), not every minute. It stops when he says pause (including "pause, I'm gaming"),
  at 97 % of a weekly window, or when the logger's pace says so. The "never pause, every minute" text below is history;
- design: the recommended option ships switched ON and he corrects it (21 Oct); what he sees at every launch (intro, logo,
  name) waits for his pick; a #1255 UI lane lands only with the logger's design-check `.ok` (2 Dec);
- the logger chat also paces his allowance, checks designs and reviews lanes — it no longer "appends and stops";
- the 22 Aug "MOBILE LAG is the work" steer gave way to the idle steer (#966) and "I want to feel and see progress";
- the Mac-only sections (the Xcode licence, Spotlight, "no setsid on this Mac") no longer apply: the laptop ships `main`;
- code-only agents may run beside a ship when `~/fm-builder/phase-eta.sh` says GO, never beside a finger pass (29 Nov).


---

# Part 1 — CLAUDE.md as it stood at commit 2f2cd575b, 29 Nov 2026 (504 lines), copied exactly

# FreeMotion — project notes for Claude

## 🚀 FIRST MESSAGE OF A NEW CHAT? DO THIS WITHOUT BEING ASKED.

**He should not have to type "start the loop" every time — he has asked for it in almost every session
and it is the same three steps each time.** Unless his first message is plainly a one-off question
("what does X do?", "explain Y"), do this before replying:

1. **`./tools/tick.sh`** — computes the facts a tick needs (INBOX, queue, proof debt, reminders). It
   is the one command that tells you where everything stands, so nothing has to be remembered.
2. **Arm the loop — but `CronList` FIRST**, because it dies with the chat that made it and a restarted app can leave
   one already armed: on 24 Sep two identical every-minute loops were found running side by side after a restart, and
   every tick arrived twice. Create one only if none is listed. `CronCreate` with `*/1 * * * *`,
   `recurring: true`, and this prompt:
   *"Continue the FreeMotion loop — run ./tools/tick.sh, follow the rules at the top of LOOP.md,
   then work the oldest actionable item."*
   (RULES-AUDIT B8, 8 Oct: tick.sh computes what LOOP.md's top rules need. Re-arm in this order — CronCreate the new
   one, CronDelete the old one, then CronList and confirm exactly one is armed.)
   The cadence is HIS, confirmed 20 Sep when asked directly whether to slow it down: *"That was on
   chatgpt, u dont do that. so its fine."* Do not re-litigate it and do not quietly run slower.
3. **Check for an unshipped release.** Read tick.sh's `UNSHIPPED RELEASE:` line. If it says yes, ship that first. A dirty tree on its own is normal: INBOX.md, tools/design/pm/ and tools/design/plans/ belong to the logging chat, and uncommitted code with no version bump is the previous batch in progress, so continue it.
   (`IN FLIGHT` means a ship is running it right now: watch `.claude/ship/ship.log`, do not re-ship. The line is YES
   when index.html's version label is newer than live's, when `.ship-in-progress` names a dead pid, or when main has
   commits live does not — committed, never pushed (GitHub dropped out twice on 6 Oct): it says to push them, because
   re-shipping stops at "nothing to commit".)

**EXCEPTION — the LOGGING chat.** If his first message says this chat is for logging his requests
(his arrangement: #843 on 10 Sep, restated 26 Sep: under each request goes a READY-TO-BUILD plan, options
drawn and shown to him, measurements taken, research done, not just a note: *"your job in this chat is to
actually plan these things, not just log them"*), you are
NOT the loop. Do none of the three steps above: no cron (a second loop in a second chat works the same
tree as the first), no ship, no REQUESTS.md edits. Append to INBOX.md in the format its header gives.
See "IF YOU ARE NOT THE LOOP SESSION" below.

Then tell him in ONE line what you found and what you are working on. He has asked twice for less
repetition, so do not narrate the three steps back to him — just the state and the next item.

⚠️ **"I want to feel and see progress" (20 Sep).** Prefer items he can SEE over internal ones. Findings
from your own hunts carry `(hunt HIGH/MEDIUM/LOW #n)` in their header and sort behind anything in his
own words — `tools/ship.sh` enforces it, so tag them or the gate will refuse the release.

---

Vanilla HTML/CSS/JS, no build step, no framework. Local-only (localStorage + IndexedDB).
Mobile-first — verify at ~380px. `index.html`'s version label is the source of truth; bump it
plus the `?v=` cache-busters and add a POLISH-LOG.md entry per release. Commit locally, then PUSH —
Ezra authorised this on 2026-08-13 (*"if you can do that then do it every time"*), replacing the old
GitHub-Desktop-by-hand arrangement. Use `git push ssh main`: the branch's upstream `origin` is the
HTTPS URL with no stored credentials and fails with "could not read Username", while the `ssh` remote
points at the same repo and authenticates with his on-disk key. ship.sh verifies its own push by comparing
`git rev-parse HEAD` against `git rev-parse ssh/main` — but a SESSION judges a ship by the rule in "SHIPS AND
SUITES" below (a log line starting `✅ pushed and verified: HEAD == ssh/main` plus `.last-ship`): HEAD == ssh/main
alone proves nothing.

**The app is live at <https://builderezra.github.io/FreeMotion/>** — GitHub Pages off `main`, which is
why pushing matters: that URL is what his phone loads and what the installed PWA updates from. Nothing in
the repo recorded it until 22 Aug, so every session had to guess or ask. To confirm a release actually
reached him (the push landing is not the same as the deploy landing):

```bash
curl -s https://builderezra.github.io/FreeMotion/index.html | grep -o '>v[0-9][0-9.]*<'
```

Pages takes a minute or so after a push, so a check straight after `ship.sh` can show the previous
version — that is normal, not a failure.

## ⚠️ IF `git` OR `python3` SAYS "YOU HAVE NOT AGREED TO THE XCODE LICENSE" — READ THIS FIRST

**Symptom (20 Sep 2026, queue #881): every `git` command AND every `python3` command fails with**

> You have not agreed to the Xcode license agreements. Please run 'sudo xcodebuild -license'…

**It is not a git problem and not a python problem.** `xcode-select -p` points at
`/Applications/Xcode.app/Contents/Developer`, and full Xcode refuses to run any of its command-line
shims until its licence is accepted — which needs `sudo`, which Claude cannot do. Because `tools/`
is shell + python, **this takes out `next.sh`, `ship.sh`, `inbox.sh`, the suite and the dev server
all at once.** It is silent in the worst way: it reads as "the repo is broken", and it is why nothing
was pushed between 12 and 20 Sep.

**The fix needs no sudo and no licence** — point at the Command Line Tools, same binaries, no gate:

```bash
export DEVELOPER_DIR=/Library/Developer/CommandLineTools
```

Already made permanent in `~/.zshenv` (read by EVERY zsh, interactive or not). If a command still
fails, it was spawned without a login shell and so never read it — that is exactly why the dev server
goes through **`tools/serve.sh`** (which exports it itself) and why `.claude/launch.json` points there
rather than at a bare `python3`. The desktop app's `preview_start` also caches the old launch config;
running `tools/serve.sh` from Bash and using `navigate` works around it.

Ezra can make it properly permanent in one line, and it is worth doing because it affects his whole
Mac and not just this repo: `sudo xcode-select -s /Library/Developer/CommandLineTools`.

## ⚠️ SAFEGUARDS MUST BE STRUCTURAL, NOT REMEMBERED

His words, after watching me write myself a note about a mistake I had just made twice:
*"every safe guard needs to be structural, in fact anything that is important even slightly that could
be forgotten needs to be structural."*

So: **when something important goes wrong, do not write a reminder — remove the possibility.** A note
in a file is a hope that the next session reads it. A script that refuses to do the wrong thing is a
guarantee. Two exist already and both encode a failure that had ALREADY happened:

```bash
tools/ship.sh "commit message"
```
Runs the suite and **refuses to commit or push if it is red** (a red suite got pushed once, by running
the tests and the commit in the same command and not reading the output). Also checks the version label
matches the newest POLISH-LOG entry, refuses while a mutation is in progress, and confirms the push
landed by comparing `HEAD` to `ssh/main` rather than trusting the push output.

Two more gates live in it now, both added on 22 Aug and both locks on doors that were only ever held shut
by remembering:
- **A changed `js/*.js` or `styles.css` must have its `?v=` bumped in `index.html`, or ship.sh refuses.**
  This file has warned about it for months — *"a missed buster reads as 'the fix does not work' — it
  has"* — and nothing enforced it. The failure is the worst kind of silent: the code is right, the suite
  is green, the push lands, and the phone serves the OLD file, so a perfectly good fix reads as broken.
  New files are exempt (no previous `?v=` to differ from).
- **The summary at the top of REQUESTS.md must carry the version being shipped, or ship.sh refuses.**
  That block is written for Ezra and is the first thing he opens. One sat there for four days quoting
  v9.94, "659 tests green", "70 items open" and a next-actionable item that had long since shipped, while
  the app was on v11.50 with 816 tests. Nothing noticed because prose has no test. The stamp is now
  checked against `index.html`'s version.
- **ship.sh REFUSES to close an item while a lower-numbered workable one is open.** Added 26 Aug, and it
  is a lock on the door this very file has been asking sessions to hold shut by hand for weeks. The
  section below quotes him — *"I want the oldest things in the list done first, not what I just told
  you, make sure you figure out a way to remember if you keep forgetting"* — and remembering was the
  entire mechanism. It failed twice in one day: v12.69 shipped #556/#557/#558 with six lower items
  workable, and v12.70 jumped #474 while I was writing the gate that catches it. **`tools/next.sh` was
  right both times**; nothing was broken except the obeying. Two reasons it keeps happening and neither
  goes away: an item parked on a decision FEELS blocked even when the tool says READY, and something he
  typed yesterday feels more urgent than something from three weeks ago. The escape hatch is a
  declaration, not a flag — write **`JUMPED: <reason>`** in the skipped entry and it stops holding the
  queue, which turns a silent reordering into a line he can read.
- **A `queue NNN` in the newest POLISH-LOG line must be an item THIS release closes, or ship.sh refuses.**
  Added 7 Sep, after it cost three ship cycles in one day. `prove.sh` counts every `queue NNN` in that line and
  demands one catching test for each — which is right — but a line that mentions an OLDER item while EXPLAINING
  the new one ("the reset queue 742 removed", "queue 754's claim") was counted too, and the release was refused
  for a proof it never claimed to owe. The convention was already there — `#NNN` refers, `queue NNN` claims — and
  nothing enforced it, so it was remembered, and remembering failed. The gate reads the item's own entry for the
  version being shipped, fires in one second instead of after the proof step, and says which form to use.
- **`python3 tools/_classify.py` self-tests the queue classifier, and ship.sh refuses if any rule fails.**
  Every rule in it cures a real bug — an answered item gone unreachable, a hold that would not lift, five
  real items hidden by a phrase in a note about them — and nothing else in the repo would notice if one
  stopped working. The symptom is silence, which is why it needs a test rather than a reader.
- **`tools/next.sh` shouts `!! STALE ASKS` when an entry records his answer and still carries an open
  `❓ASK:` line.** Added 2 Sep after #98 sat in "blocked on Ezra" for a day with his answer written in full
  two lines above the question it answered; on its first run it found #560 the same way, answered on 1 Sep.
  Striking the ask is a thing a session has to remember, so the tool names the contradiction instead. It
  does NOT reclassify — an unrelated answer must not promote an entry (#250) — and the classifier now also
  credits an uppercase **`HE ANSWERED`** as an answer, which is how both entries had recorded it. When the
  banner fires: strike the ask (`~~…~~` or a ✅ prefix) or say plainly the answer was to something else.

```bash
tools/mutate.sh --only '<test title>' <file> "<old>" "<new>" '<expected title or item>'   # a slice, foreground
tools/mutate.sh <file> "<old>" "<new>" ["expected failing test"]                          # full suite, launched detached
tools/mutate.sh --restore                                                                 # undo a KILLED mutation
```

⚠️ **AND DO NOT WRITE A `pgrep` WAIT-LOOP FOR IT.** `until ... ! pgrep -f "tools/mutate.sh" ...` matches
**its own command line** — the string is right there in the argv being evaluated — so the condition never
goes false. Six of these were found still spinning hours after their jobs had finished (1 Sep; Ezra
spotted them, not me). Nothing was corrupted, because every result had been read from the job's own
output file, but they burned CPU and buried what was genuinely in flight.
**Wait on the log, which cannot match itself:** full mode prints the line to use —
`until grep -q '^MUTATE EXIT' .claude/mutate/mutate.log; do sleep 30; done; tail -15 .claude/mutate/mutate.log`.
Restores the file **on a trap**, so the tree cannot be left mutated by a timeout or a Ctrl-C — and since 6 Oct
not by a KILL either (which runs no trap): the lock records the pid, the backup and the mutated file's hash, and the
next run, or `--restore`, puts the file back first (it refuses if the file was edited after the kill, rather than
guess). `tools/tick.sh` names a killed one. **Refuses if the old string was not found**, because a mutation that silently did not
apply produces a green run that looks like proof and is not. Holds `.mutation-in-progress` so nothing
takes a browser measurement against a mutated tree — that produced one confidently wrong reading.

```bash
tools/mutate.sh   # …now also REFUSES when the tree is already red
```
Third one, added 19 Aug after it cost three false proofs in a row on queue 366. **A mutation result is
meaningless unless the suite was green before it**: if the test is already failing for its own reason —
an anchored regex against text that carries a prefix, a container selector that matches nothing — the run
reports `✅ CAUGHT` and proves exactly nothing. It happened three times before anyone thought to check.
The gate proves the tree green BEFORE applying the mutation, and caches that by a hash of the tree AND the width
(`WIDTH=380` proves its own baseline), so it costs one extra suite run per EDIT rather than per mutation. "The tree" is every file git sees except the docs
(POLISH-LOG.md still counts), tools/design/ and tools/.<dotfile> bookkeeping — since 6 Oct; it was a list of five names,
and a cache that did not see sw.js change read a red that was sw.js's as `✅ CAUGHT`. A baseline the tree changed
under is not cached at all.

```bash
tools/mutate.sh   # …and now REFUSES when the mutation changed nothing at all
```
Fourth one, added 24 Aug. The three gates above are all about the SEARCH string — is it there, is it
unique, is the tree green. This is about the RESULT, and it closes the case they all miss: a mutation
that is found, is unique, applies cleanly **and changes nothing**, because `old` and `new` are the same
text. The suite then passes for the honest reason that the code is untouched, and mutate.sh announces
**"❌ SURVIVED — the assertion is DEAD"**, which is a false accusation against a perfectly good test —
the exact inverse of the failure the other gates prevent, and it costs you a rewrite of working code.
The cause is worth naming because nothing looks wrong at the call site: `js/compositor.js` builds a
cache key with **NUL separators**, the strings were passed as `"$(cat file)"`, and **command
substitution truncates at the first NUL byte**. Both arguments became the same harmless prefix. The gate
compares the file with its own backup, so it catches that and every other silent no-op. It runs before
the suite, so a mistake costs a second rather than a whole suite pass.

```bash
tools/mutate.sh --only 'queue 1013' js/x.js "<old>" "<new>" 'queue 1013'   # …and a run that did not finish is not a result
```
Fifth, 6 Oct (RULES-AUDIT B4) — the tool could not finish at all. Its cap was 1800 s while a full pass had grown to
the number in `tools/.suite-seconds`, and a timed-out run has no FAIL lines, so it read as **"SURVIVED — the assertion is
DEAD"** (or, on the baseline, as "no tests"). Nobody had used it since 8 Sep, and the next landing is told to run three.
Now: the cap is max(3600, 1.6 × `tools/.suite-seconds`); `did not finish within` is checked FIRST and reads
**`TIMED OUT - nothing proven either way`, exit 8** — only 0 (CAUGHT) and 1 (SURVIVED) are verdicts, and full mode reads
them from the driver's own `"ok"` and `"failures"`, never from a 'FAIL' anywhere in its JSON (a real title says "FAILED", and
in the `slowest` list it read CAUGHT); a result that does not add up is exit 8 too; it refuses
(exit 10) while `.ship-in-progress` or `.spotcheck-in-progress` exists here or in the main checkout; full mode launches
itself detached (exit 11, never 0); and every run serves the tree that holds the file on its own free port.
**`--only`** runs just the named tests through prove.sh's slice machinery (`tests/_cdp.py --names --timeout 600`,
judged per title by `tools/_spotjudge.py`): every named title must PASS on the unmutated tree first (red → exit 5),
CAUGHT only if a named title FAILS, SURVIVED only if they all RAN and passed, and a title that ran nothing refuses
(exit 9) — the count alone cannot tell "did not run" from "passed". Its green cache is keyed on the tree plus the
titles and width, never `tools/.mutate-green`; no test floor; the 4th argument is required and must be one of the
named tests. `tools/test-mutate.sh` proves the edge cases against a stub driver in seconds, and ship.sh runs it
whenever mutate.sh or its judge changes.

```bash
tools/rollback.sh                 # list the releases, newest first — changes NOTHING, safe to run
tools/rollback.sh v16.12          # put the whole app back to that release and push it live
```
**This is the answer to "an AI wrecked the code, how do I undo it" — his own words, 12 Sep.** It is listed
here because four independent agents were dropped into this repo and asked exactly that question, and all
four found the script **by luck** (`ls tools/`) rather than from anything written down: `grep -c rollback`
was 0 in this file, 0 in LOOP.md and 0 in tick.sh, and the only pointer was one line inside a 2.9 MB
REQUESTS.md. A safeguard nobody is told about is a hope, which is what the section above is about.
It stashes a dirty tree before touching anything, keeps REQUESTS.md / POLISH-LOG.md / INBOX.md at their
CURRENT state so his record never travels backwards, removes files added after the target so the tree is
really that release, asks before it publishes, and **never rewrites history or force-pushes** — the restore
is a NEW commit, so the rollback is itself reversible. His projects are untouched either way: they live in
localStorage / IndexedDB on the device, not in this repo.
⚠️ **It was untracked for its first day and that was a real hole**, found by the same probes: `git clean -fd`
— the usual reflex while cleaning up an AI's mess — deletes untracked files, and the script's own
`git stash push -u` would have swept the script into a stash on first use. The disaster tool did not survive
the disaster. It is committed now; keep it that way.

```bash
tools/prove.sh        # run by ship.sh: every changed test must FAIL against HEAD's source and PASS here
tools/spotcheck.sh <commit>   # the same proof for a past release; tick.sh lists the ones never checked
tools/tick.sh         # the first command of every loop tick — computes the facts instead of remembering them
```
Added 5 Sep, the day he came back and said *"dont assume fixes will work … i think there could be a lot of delusion
and lack of effort."* `mutate.sh` was voluntary and "mutation caught" in a log line was a claim nobody could re-check.
`ship.sh` now REFUSES a release whose changed tests do not fail with its source reverted (one CAUGHT test per queue
item named in the log line); the only way past is a visible **`UNPROVABLE: <why>`** in the POLISH-LOG line, which he
reads. Details in LOOP.md rule 18.

```bash
tools/record-baselines.sh --candidate   # RE-PINS: re-record the Mac-pinned pictures a release moves ON PURPOSE (14 Oct, #1152)
```
A change that moves a picture the Mac pinned (`482 … byte for byte as on v17.xx`) could not ship from the laptop: a recording
came only from a released commit and shipped alone, and the feature gate refuses a pinned test with no baseline (#1110 sat
behind it, #1151). The declared way through: put `RE-PINS: "<pinned test title>", … because <why>` in the newest POLISH-LOG
line, run `tools/record-baselines.sh --candidate` after the release's LAST edit, then ship. The baseline gate accepts that
recording only for the named tests, only on exactly that tree, and only if each named test moved. The Mac's literals in
tests.js are not touched: a Mac ship re-pins those by hand.

**Add to this pattern rather than adding notes.** If a mistake could recur, the fix is a script, a test,
or a gate — not a paragraph.

## ⚠️ SHIPS AND SUITES — launch the ship detached, judge it by its log (6 Oct; replaces "run the suite in the foreground")

> **Ships:** write the message to `.claude/ship/msg.txt`, run `tools/ship-bg.sh` (exit 3 means launched, NOT shipped), then Monitor `.claude/ship/ship.log` until a line starts with `SHIP EXIT` or `kill -0` on the pid in `.ship-in-progress` fails. **Shipped** = a log line starts with `✅ pushed and verified: HEAD == ssh/main` AND `.last-ship` is `PUSHED <hash>` with hash == `git rev-parse --short HEAD`. HEAD == ssh/main alone proves nothing, nor do those words elsewhere in the log. `RUNNING` with no live pid means a KILLED ship: re-ship it.
> **Suites:** a full suite may use `run_in_background` with timeout = 1.6 × `tools/.suite-seconds` × 1000 (at most 7200000). Only `?only=` slices run in the foreground (timeout ≤ 600000). Never write minutes into prose.

**Why it changed (RULES-AUDIT B1).** This section used to describe a ship as one foreground call with
`timeout: 600000`. A ship is now two full passes plus the proof (the real length of a pass is in
`tools/.suite-seconds`), far past any foreground limit — and on 5 Oct a ship launched the way the old text said was
KILLED by the harness at its 10-minute background limit, after a session followed four sets of written instructions
that all said the same stale thing. The method that worked lived only in a memory note. Now it is a script:
- `tools/ship-bg.sh` refuses while a ship's pid is alive or another ship-bg.sh is mid-launch (its own lock,
  `.claude/ship/launching`), refuses a missing message or one HEAD already shipped with,
  launches `tools/ship.sh -F .claude/ship/msg.txt` under `nohup` (no `setsid` on this Mac), waits until ship.sh has
  put its pid in the lock, prints the watch line with that pid, and **exits 3 — never 0**, because on 20 Sep a refusal
  read as "exit code 0" and the next session built on a release that never landed.
- `tools/ship.sh` refuses to start beside a live ship (the lock is TAKEN in one step — created with noclobber, so of
  ships started at the same moment exactly one gets it — BEFORE its trap, so the refusal cannot delete the running
  ship's lock), says **previous ship was KILLED** when the lock's pid is gone, keeps
  `pid=<n> phase=<gates|prove|desktop|phone|push> since=<epoch>` in `.ship-in-progress`, and writes
  `RUNNING <pid> <version> <epoch>` to `.last-ship` until its verdict replaces it. A kill runs no trap, so a ship that
  was killed is exactly the one still saying RUNNING with its pid gone — `tools/tick.sh` prints that as KILLED.
- "The commit is on GitHub" is not proof: HEAD == ssh/main is also true when a ship refused and moved nothing.
- `tools/test-ship-bg.sh` proves all of the above against a stub ship.sh in a temp directory, in seconds, and
  ship.sh runs it whenever the launcher, the lock or ship.sh itself changes.

**Never take a browser reading, or edit THIS tree, while `.mutation-in-progress` or `.ship-in-progress` exists.** The
browser loads whatever is on disk (a reading taken during a mutation describes the MUTATION — that has happened), and
ship.sh's phone pass and its `git add -A` both read the tree as it is at that moment. (Since 8 Oct ship.sh REFUSES at the
commit if the app or tests changed after its proof — RULES-AUDIT B6 — so a slip costs a re-ship, not a wrong release.)

**Load spikes during a ship:** on the Mac they are often Spotlight (mds/mdworker) — check
`ps -axo pcpu,command | grep -E '[m]ds|[m]dworker'` before blaming code. On the laptop it is usually HEAT after long suite
stretches: bench first (the 921 S8 test alone; over ~9.6 ms = hot) and do code-only work until it cools.

### Run ONE test, or a slice, instead of the whole suite (2 Sep)

```bash
python3 tests/_cdp.py --url 'http://localhost:8777/tests/run.html?only=<substring of the test name>'
```
`?after=<name>&upto=<name>` runs a slice in suite order — for bisecting a test that only misbehaves after
certain others have run. The summary is stamped FILTERED so no gate can mistake a partial run for green. Every
test has a 45s budget (a long-by-design one declares `budgetMs` in its options), a hung await fails BY NAME with
the test's last `window.__fmStep` marker, and every run reports its eight slowest tests — on 2 Sep a legitimate
92-second test looked like a hang for an hour because none of this existed. Dispatching a synthetic
pointer/mouse/touch/click event on an element that is not in the document fails the test that did it; re-acquire
the element (`attached(el, what)`) after anything that rebuilds.

### Running the live-collaboration tests (#921)

Every collaboration test is in `tests/tests.js`, named `921 S<stage> …` (S0–S8) with `{ item: '921' }` — so
`?only=921` runs all of them (about 240, roughly ten minutes) and `?only=921%20S8` one stage:

```bash
python3 tests/_cdp.py --port 8777 --timeout 1800 --url 'http://localhost:8777/tests/run.html?only=921'
```
Run them at `--width 380` too: several assert the phone layout and only mean something there.
- **No network, ever.** Relays are a fake socket network (`withFakeNet921`), WebRTC pairs connect inside the page
  with `iceServers: []`, and on a loopback page `relayGate()` refuses a real socket and `iceServers()` returns none.
  A local copy only reaches the real relays with `?fmrelay=1` in the address — never in a test.
- **Tier 3 boots extra app frames on `h.`/`a.`/`b.localhost`** with `?fmtest=collab` (the test agent, `tests/collab-agent.js`,
  loads only under both). That needs `tools/serve.sh` (it binds 127.0.0.1); `python3 -m http.server` drops scripts.
- **`921 S8 a 500-layer project under a 4× CPU throttle…` asks THIS DRIVER for the throttle** (`window.__fmWantCpu` →
  `Emulation.setCPUThrottlingRate`, answered in `__fmCpuRate`). Run it through `tests/_cdp.py` or it fails saying so,
  and never beside another heavy job — its numbers are the point. The request expires on its own, so a test that
  dies mid-measure cannot leave the rest of the suite four times slower.
- **`921 S8 adversarial peer fuzz…` takes just over a minute on purpose** (a minute of hostile traffic); its budget
  is 240 s. `921 S8 eight devices converge…` and the one-hour soak are seconds, on fake clocks.
- **On his devices the equivalent is Settings → Labs → Test connection** — relays, the STUN address lookup and a
  local WebRTC pair, one sentence each, with a report he can copy (`fm.lastConnReport`).

## ⚠️ THE LOOP LIVES IN [LOOP.md](LOOP.md) — he should not be pasting it

He said it himself on 20 Aug: *"the following loop thing doesnt seem to be working properly"*. It was
being re-pasted every turn, it told me never to report (which a turn cannot obey), and it kept firing
with nothing to do. The rules are in `LOOP.md` now, with two changes that matter: a blocker gets SAID as
well as recorded, and an empty queue ends the turn in one line instead of manufacturing work.

## ⚠️ WORK THE LIST OLDEST FIRST — not whatever he just said

**The next thing to work on is the LOWEST-NUMBERED open item in [REQUESTS.md](REQUESTS.md), always.**
New requests get written down at the bottom and then WAIT their turn. His words, after catching me
doing the opposite: *"Remember I want the oldest things in the list done first, not what I just told
you, make sure you figure out a way to remember if you keep forgetting."*

This is easy to get wrong, because a request he has just typed feels urgent and an item from three
weeks ago does not. It is still wrong. The whole point of the list is that nothing rots at the bottom
while newer, shinier things jump ahead of it — which is exactly what had been happening.

To find the next item, don't eyeball the file and **don't grep it either**:

```bash
./tools/next.sh
```

**And since 26 Aug you cannot get this wrong quietly: `ship.sh` refuses a release that closes an item
while a lower-numbered workable one is still open** (`next_up` in `tools/_classify.py`, self-tested).
Reading `next.sh` was never the failing step — obeying it was.

**The grep that used to live here was wrong, and wrong in the exact way this file warns about.** It
matched `^- \[ \] \*\*[0-9]`, and that `[0-9]` is a silent filter: **ten open items have no number**
(they predate the numbering) and so were invisible to every session that used it — not deprioritised,
unreachable. One is a measured phone bug where six effects' option rows run off screen and the last
options cannot be tapped. Nothing rots at the bottom was the whole point of the list, and the tool
meant to enforce it was the thing causing it.
`tools/next.sh` lists unnumbered items FIRST (they are the oldest), then numbered ones in order, and
prints a total so a shrinking list is visible. It also parses letter-suffixed numbers like `31b` —
the first version of the script mis-sorted that one to the bottom, which is the same bug again.

**Two more rules live in `tools/_classify.py` since 2 Sep, both self-tested, both born the same afternoon:**
- **His words before my findings.** An entry whose HEADER carries `(hunt HIGH #n)` / `(hunt MEDIUM #n)` is an
  audit finding of mine, and it sorts AFTER every request in his own words whatever its number. 42 audit items
  were numbered minutes before five of his messages arrived; by raw number they would have held the queue
  against him — the inverse of what oldest-first is for. `next.sh` lists them under their own divider; ship.sh's
  gate reads the same tier (`key_of`).
- **`BUILT OUT UNTIL HE …`** in an entry's tail means every half that does not need him is built, and the line
  says what it waits for (a paste, a letter). The classifier files it as `built out — waiting on him`: listed
  by `next.sh` under its own heading every tick, never handed out as work, never hidden. A later `ANSWERED BY
  EZRA` / `HE ANSWERED` / `UNBLOCKED` lifts it, exactly like a block. It exists because the three oldest items
  were 500-line entries whose only remaining line was "paste this", re-read on every tick — or skipped by feel,
  which is what he caught: *"you arent logging stuff and doing it in order like i asked"*. (Do NOT write
  "Nothing to build until he …" — that phrase matches the standing-note detector and hides the entry; the
  self-test caught it.)

The only things that jump the queue are what HE explicitly says to do now ("do this asap", "right now
you need to…"), and a genuine emergency like a broken build. If an old item is blocked on a decision
from him, say so and move to the next-oldest — do not treat blocked as done.

## ⚠️ QUOTE HIM VERBATIM, AND CHECK OFF EVERY CLAUSE BEFORE TICKING

His words, after finding two halves of one request missing from something I had marked DONE:
*"maybe start logging my requests by copying exactly what i said because how do you leave all this
out"*.

So, structurally:
1. **Paste his message into the entry verbatim, in full**, before paraphrasing anything. A summary is
   where clauses go to die — #241 said three things (a turn animation on the cog, the panel opening
   beside the button, the button not being blurred) and shipped one and a half.
2. **Split a multi-part request into a numbered checklist of HIS clauses**, and tick them one at a
   time. An entry cannot be marked DONE while any clause is unticked.
3. **Verify in the layout HE uses.** Both misses here passed their tests and passed my own check,
   because I verified in a layout where the cog is a different element. This is the v7.79 lesson
   repeating verbatim: *measure the layout you ship to, not the one you have open.* For a PC report
   that means a desktop width AND the Studio layout, not Classic.

## ⚠️ IF YOU ARE NOT THE LOOP SESSION, LOG TO INBOX.md — NEVER TO REQUESTS.md

His arrangement from 10 Sep (#843), in his words: *"im going to use this chat for you to keep running non stop, then
ill start another chat that logs requests and youll see them. but ill ansswer the questions in this chat"*.

So there are two sessions with the SAME working tree open: a long-running one that does the work, and a short one whose
whole job is to write down what he says. **The logging session appends his words to `INBOX.md` and stops there.** It
does not edit REQUESTS.md, does not renumber, does not tick anything — two sessions editing a 30,000-line file is how a
request gets clobbered by a stale write, and losing a request is the precise failure REQUESTS.md exists to prevent.
INBOX.md is append-only for those who write to it. Drain with `tools/inbox.sh` (it fetches and pulls), move each block
verbatim into REQUESTS.md, then run `tools/inbox.sh --done`. Never edit or clear INBOX.md by hand: the logging chat may be
appending at the same moment.

**Verbatim still applies to the inbox entry** — paste what he said, in full, before paraphrasing. The loop session moves
it into REQUESTS.md with a number on its next tick, which is every minute.

## ⚠️ DRAIN [INBOX.md](INBOX.md) BEFORE EVERY LOOP ITEM

He asked for a way to log requests himself while Claude keeps working: *"I feel like that 20 seconds of
not working adds up as I spam requests, I need a way for you to work and log at the same time."*
His own idea was moving the repo into iCloud Drive. **Do not do that** — iCloud syncs `.git` internals
non-atomically and leaves conflict-duplicate files inside them, which is a known way to corrupt a repo.
The repo is already on GitHub, which solves the same problem properly.

So: **he (and the logging chat) append to `INBOX.md`; the loop is the only thing that drains it.** Drain with
`tools/inbox.sh` (it fetches and pulls), move each block verbatim into REQUESTS.md with a number, then run
`tools/inbox.sh --done`, which removes only the lines it was shown. Never edit or clear INBOX.md by hand: the logging
chat may be appending at the same moment. Check it at the START of each loop item, not only when he speaks — the whole
point is that he can add things without interrupting.

## ⚠️ Every request Ezra makes goes in REQUESTS.md — immediately

**[REQUESTS.md](REQUESTS.md) is the running list of everything he has asked for.** Read it at the
start of a session and work it in order.

His words: *"honestly just add everything i say to a note in the file that you can go back on and
read and tick stuff off… no matter how small the request, note it and come back to it when it is its
turn, and i want to be able to see this note myself when i go into the file and see ur not missing
shit."*

So: write the request down BEFORE starting work on it, even mid-task, even if it is one sentence
about an arrow. Tick it off with its version when it ships, and never delete it — the history is
half the point. Anything deliberately not being done stays in Open with a **Held** note saying why;
quietly dropping a request is the exact failure this file exists to prevent.

It is written for HIM to read, not just for Claude — plain language, his own phrasing quoted where
it is short enough, and honest about what is outstanding.

## ⚠️ USE CLAUDE DESIGN FOR EVERY DESIGN REQUEST — his standing instruction

His words, 24 Aug: *"Can you use claude design for every future design request? and make sure this
request isnt forgotten?"*

The second half is the operative one, and by his own rule the answer is never a note — so it is written
in the three places that actually get read: here, `REQUESTS.md` #545, and the cross-session memory.

**What this means in practice, and the honest catch.** The `DesignSync` tool syncs a **component
library** to a design-system project on claude.ai. FreeMotion has no component library — vanilla
HTML/CSS/JS, no build step — so until a design-system project exists there is nothing to sync, and
invoking it would be ceremony rather than work. **The part he actually got value from on #543 is:
DRAW OPTIONS AND SHOW HIM A PICTURE BEFORE ANYTHING SHIPS.** Never ship an icon or a visual change
he has not seen.

So, for any design request:
1. **Draw real options and render them** — big AND at the size they ship at (24px for icons; a 24px
   icon that only reads at 64px is the trap #432 hit twice). Send him the picture.
2. **Let him pick.** He has said it plainly: *"I just want options. Yu can just say recommended next
   to the best option."*
3. **Push the result to the design-system project once one exists** — see #545, which holds the one
   decision needed to make that real.

## ⚠️ THE UNBLOCK LIST — keep it current (his ask, 5 Sep: *"Make sure they keep this unblock list for me as well"*)

**⚠️ THE LINK BELOW IS DEAD (21 Sep)** — the artifact was deleted or write access was lost, and the Artifact tool
now refuses it. Do NOT publish without a url to "fix" it: that makes a second page at a new link, and he may have
deleted it on purpose. The question is in #777; until he answers, keep the SOURCE current and do not publish.
~~<https://claude.ai/code/artifact/0ab35f83-9721-4e5e-b881-23c6e8b537a7>~~ was one page collecting every open item
that is *built out — waiting on him* (the bucket `tools/next.sh` lists), phrased for his phone, with a button that
hands back all his answers as one message. It exists because 35 asks scattered through REQUESTS.md were unanswerable
in practice. **Source: `tools/unblock/unblock.html`.** When that bucket changes — an item unblocked by his answer,
a new one parked — edit the source and republish with the Artifact tool, passing that URL as `url` (a publish
without `url` makes a second page and breaks the link he has). Tracked as REQUESTS.md #777.

## ⚠️ Standing reminder — raise this before ANY public release

**The UI was modelled on another editing app and must be made visually our own before publishing.**
See [BEFORE-PUBLISHING.md](BEFORE-PUBLISHING.md) for what was copied and what "done" means.

Trigger it whenever Ezra talks about publishing, launching, releasing, the App Store, a public
link, a demo video, or a tutorial series. Don't silently start the re-design — say the note
exists, what's outstanding, and let him decide when. It's deliberately not done yet: copying that app
was the fast way to build, and the app should be worth publishing before we spend time on identity.

Also: when adding a NEW screen or panel that's based on a screenshot of that app, add it to the
list in BEFORE-PUBLISHING.md as you go, so the list stays honest.

---

# Part 2 — LOOP.md as it stood at commit e0befa779, 17 Nov 2026 (267 lines), copied exactly

# LOOP.md — what the work loop does, and where things stand

The cron prompt is one line: *"Continue the FreeMotion loop — run ./tools/tick.sh, follow the rules at the top of LOOP.md, then work the oldest actionable item."* (RULES-AUDIT B8, 8 Oct).
Everything else lives here, because a prompt cannot be edited as the work moves and this file can. The LIVE state is
what `tools/tick.sh` computes every tick — nothing in this file has to be kept current by hand any more; the narrative
that used to sit under STATE (1,600 lines by 8 Oct) is in [LOOP-HISTORY.md](LOOP-HISTORY.md). tick.sh warns when this
file passes 400 lines.

## The rules

1. **FIRST, ALWAYS: `./tools/tick.sh`** (it runs next.sh and says whether INBOX.md has lines). Lines in `INBOX.md` are
   Ezra (or the logging chat) talking. Drain with `tools/inbox.sh` (it fetches and pulls), move each block VERBATIM into
   `REQUESTS.md` with a number, then run `tools/inbox.sh --done` — never edit or clear INBOX.md by hand: the logging chat
   may be appending at the same moment. Answer him, and do nothing else that tick.
2. **Take the LOWEST-NUMBERED open item** (unnumbered first — they are oldest). Oldest-first is his
   rule, not a preference. Do not pick what looks interesting.
3. **Read the file the entry names BEFORE building.** On 20 Aug three "open" entries turned out to be
   already done. An entry records what was ASKED, not what is still missing.
4. **Blocked on a decision from him?** Say so in the entry and move to the next-oldest. Blocked is not
   done. An entry carrying "ANSWERED BY EZRA" is no longer blocked — `next.sh` knows this now.
5. **Ship properly:** bump the version label in `index.html` AND the `?v=` cache-buster for EVERY file
   touched (a missed buster reads as "the fix does not work" — it has), add a plain-language
   `POLISH-LOG.md` entry, tick the `REQUESTS.md` entry with its version, then
   ship it with `tools/ship-bg.sh` (rule 6). Never commit around ship.sh.
6. **Ships and suites — the same two lines as CLAUDE.md ("SHIPS AND SUITES") and tools/tick.sh (6 Oct, RULES-AUDIT B1):**
   **Ships:** write the message to `.claude/ship/msg.txt`, run `tools/ship-bg.sh` (exit 3 means launched, NOT shipped), then Monitor `.claude/ship/ship.log` until a line starts with `SHIP EXIT` or `kill -0` on the pid in `.ship-in-progress` fails. **Shipped** = a log line starts with `✅ pushed and verified: HEAD == ssh/main` AND `.last-ship` is `PUSHED <hash>` with hash == `git rev-parse --short HEAD`. HEAD == ssh/main alone proves nothing, nor do those words elsewhere in the log. `RUNNING` with no live pid means a KILLED ship: re-ship it.
   **Suites:** a full suite may use `run_in_background` with timeout = 1.6 × `tools/.suite-seconds` × 1000 (at most 7200000). Only `?only=` slices run in the foreground (timeout ≤ 600000). Never write minutes into prose.
   (This rule used to say "foreground, `timeout: 600000`" — written for a ship a fraction of today's length. On 5 Oct a
   ship started that way was killed at the harness's 10-minute limit.)
   **No live waiter between ticks (11 Oct):** a background shell — a waiter on a ship log, a slice's `.done` — keeps the
   session from counting as idle, and the cron fires only when it is idle: 17 minutes of ticks were lost to a waiter whose
   `.done` never came. So the TICK watches a ship (ship.log and `.last-ship`, every minute). A waiter is only for what the tick
   cannot see, always with its own deadline AND its own stop condition, and it is stopped (TaskStop) the moment it is not needed.
6b. **⛔ A SHIP OR AN FU RUN IS NEVER A REASON TO STOP WORKING (10 Nov).** His words, twice in one evening: *"Why is the builder
   in a never-ending loop saying there's nothing to do? … I've given you a million things that you can work on"* and *"why does
   the builder keep running out of tasks"*. Ships and the Full-unchanged lock hold this tree for most of the day, and the
   builder spent them asleep on one waiter with the cron deleted (the PM's 17 Oct quota rule, now WITHDRAWN). So, during either:
   the cron stays armed (8b) and there is no waiter (6: the tick watches the run); the next actionable item is built CODE-ONLY
   in its own worktree — reading, writing code, writing tests — and named in `.claude/building` (`<worktree> · <item>`); its
   slices, mutations and browser checks are queued for the gap. `tools/tick.sh` prints the run, the declared item and an
   IDLE line once no worktree has changed for 15 minutes (`tools/_shipidle.sh`, self-tested by `tools/test-shipidle.sh`). A tick
   during a run ends on what is being built, never on "waiting".
7. **Mobile-first:** verify at ~380px before calling any UI change done.
8. **Surface every open question in the reply.** 28 questions once piled up unasked. Never block
   silently, and never re-ask something he has already answered.
8b. **⛔ NEVER PAUSE OR DELETE THE CRON. THE LOOP IS UNSTOPPABLE — this is his explicit priority.**
   On 22 Aug I stopped it after 16 ticks of "0 actionable", reasoning that firing every minute with an
   empty queue burned his quota for nothing. He overruled it immediately: *"why would you stop? you did
   not meet every task i believe, double check again and make sure ur unstoppable as a high priority."*
   **Two things were wrong with that call, and both matter more than the tokens:**
   · **"Nothing actionable" was MY CLASSIFIER'S opinion, not a fact.** It is a pile of regexes over prose
     that I wrote. Trusting it to conclude "there is no work left" is exactly the kind of confident
     wrongness this file exists to prevent. An empty queue is a hypothesis to be CHECKED, not a result.
   · **Stopping is never mine to choose.** He asked for a loop that does not stop. If a tick has nothing,
     the answer is one line — not switching off the thing he asked for.
   If a tick ever genuinely has nothing: say so in ONE LINE and let the next tick fire. Do not touch the
   cron. ⚠️ **But since 26 Sep (#966) "nothing" has a standing answer in his own words:** next.sh prints an
   IDLE STEER whenever nothing is ACTIONABLE — new effects, filters, sound effects, and more options on
   existing effects ("more choices always better … this is the complex version"). Work that before calling a tick empty. If the queue looks empty for several ticks running, that is a signal to AUDIT THE CLASSIFIER
   ⚠️ **AMENDED 20 Sep, by him, and this half is NEWER than everything above it (queue #877, #880).** He
   said, unprompted, at the end of the restart brief: *"you can stop the loop if you truely run out of
   productive things to do."* That REVERSES "stopping is never mine to choose". It does NOT reverse the
   rest of 8b, and the distinction is the whole point: **"truly out of productive things" is still not
   the classifier's opinion** — 24 items are parked on his answers and 8 are actionable as of today, so
   the queue is nowhere near empty and this clause does not apply yet. It applies when the ACTIONABLE
   list is genuinely dry and the only thing left is waiting on him. Then: say so, and stop — do not
   manufacture work, and do not keep firing an empty cron at his quota.
   ⚠️ **The one-minute cadence is CONFIRMED, 20 Sep.** Asked directly whether to slow it down given that
   he ran out of quota in an evening on 19 Sep, he said: *"That was on chatgpt, u dont do that. so its
   fine."* The blowout was Codex's. One minute stands; do not re-litigate it.
   (re-read the entries by hand), not a signal to stop.
9. **A green run proves nothing unless the probe exercised the code.** Every new assertion carries a
   control that fails if the thing being measured was not happening. Mutation-check both directions
   where a lazy fix would be wrong.
10. **Measure where the thing you are testing actually does something.** A correct metric pointed at
    the wrong moment is a dead assertion — a low-pass mutation survived a midpoint check twice because
    at that point the filter had not closed far enough to touch the test signal at all.
11. **CHECK `document.hidden` BEFORE BELIEVING ANY TIMING MEASUREMENT — and check it, do not assume
    the answer.** This rule used to state flatly that the preview pane reports `document.hidden: true`
    even when fronted. **Measured at v11.68: it reports FALSE.** So the rule as written would have sent
    a session either to distrust a perfectly good measurement, or — worse — to believe it had staged a
    backgrounded-tab test (queue 47 needs one) by measuring in the pane, which it had not.
    The original observation was real: a slam animation sampled at six points returned the same frozen
    transform every time and looked exactly like a bug. Throttling happens. It is just not a constant
    of the pane, so it has to be read at the moment of measuring.
    ⚠️ **AND ON 24 AUG IT REPORTED `true` AGAIN** — rAF fired 0 frames in 1.6s and a control animation
    never advanced, so queue 508 (a smoothness item) could not be worked at all that tick. So the pane's
    visibility VARIES between sessions: v11.68 measured false, 24 Aug measured true. Neither is the rule.
    **The rule is the control.** If it comes back hidden, the honest move is to skip the timing work and
    say so — not to pick an easing curve by eye and call it smoother.
    Check `document.hidden` before believing any timing measurement — and CHECK IT WITH A CONTROL:
    run a throwaway `element.animate()` and confirm it actually advances. Queue 250 was blocked on this
    for two separate sessions, both of which recorded "motion cannot be timed here"; at v11.71 the pane
    reported hidden:false AND a control animation ran 0 → 45.9 → 100, so the slam's motion was measured
    for the first time. **A blocker written in an entry is a claim with a date on it, not a fact.**
13. **⏱️ A WORKFLOW GETS A HARD STEP BUDGET AND A WAIT LIMIT — his instruction, from watching one
    freeze.** His words (queue 353): *"make sure you don't wait too long to wait for one of the work
    flow people to reply because sometimes they freeze and you just do nothing for hours, so make it so
    you only wait for a certain amount of time … make sure no workflow agents get stuck in a never
    ending loop like last time"*. So: bounded rounds, never `while (true)`, and **if an agent has not
    come back, carry on with the work rather than waiting on it** — an hour of nothing is worse than a
    thinner answer. This lived only in REQUESTS.md until 22 Aug, i.e. nowhere that would be read at the
    moment a workflow was actually being launched, which is the whole point of this file.

14. **A REDUCED RASTER MAKES ITS OWN DIFFERENCES — SO "DO ANY PIXELS DIFFER" IS NEVER THE QUESTION.**
    Enabling an effect routes a layer through an offscreen plate, and at any reduced raster the layer's
    boundary lands on a fraction of a pixel, so the plate path and the direct path disagree on the
    boundary rows. Measured on queue 477: **50 of 9,768 pixels, two rows, up to 10 levels** — and
    **exactly zero at full project resolution**, where the boundary falls on integers.
    So compare with a THRESHOLD, never with equality: boundary noise is ~0.5% of pixels, a real effect
    ~15%. **⚠️ AND I GOT THIS WRONG ONCE ALREADY** — I first blamed my own probe squashing 9:16 into a
    square, which WAS an artefact, and then claimed it explained the real fault too. It did not:
    `rasterFor` scales uniformly. **Proving your instrument was faulty does not prove it was the only
    fault.**

12. **A picture assertion cannot police a cost.** Sixteen identical renders average back to the same
    image — that mutation survived until the expensive path was counted. If a fix has a cost, measure
    the cost, not the output.

15. **⚡ BATCH THE WORK, SHIP ONCE — his instruction, 25 Aug, and the reason is arithmetic.**
    *"cant you have the test suite run while u move on to the next thing? … i want more progress faster
    but not at the quality cost … if u notice that the testers actually notice a lot of good stuff dont
    get rid of them."*
    **He is right about the bottleneck.** One item was costing up to FOUR suite passes — one to check, two
    inside ship.sh, one or two for a mutation (lengths: `tools/.suite-seconds`) — of idle waiting for a change
    that often takes two minutes to write. 33 releases in 36 hours, almost all of it watching a progress bar.
    **So: work 3–5 queue items, then ONE ship covering them all.** Same tests, same gates, a quarter of
    the waiting.
    ⚠️ **Build during ships (6 Oct, RULES-AUDIT B2).** While ship.sh runs, do not touch THIS tree: the phone pass reloads from disk, and `git add -A` commits whatever is here at the end. Instead, BEFORE starting the ship, create one worktree under `.claude/worktrees/` for the next-oldest item and write code there while the ship runs. Mid-ship, reuse an existing worktree (`git switch -c <branch> <base>`) instead of adding a new one. Code only: no suite, no browser, no Workflow or agents. Merge it into this tree as UNCOMMITTED changes (so prove.sh runs) only when `.ship-in-progress` is gone, no ship.sh is alive, and the ship SHIPPED by rule 6's two-part test: a log line starts with `✅ pushed and verified: HEAD == ssh/main` AND `.last-ship` is `PUSHED <hash>` with hash == `git rev-parse --short HEAD`. The words alone prove nothing: a ship that touched the launcher prints its self-tests into the same log before any suite. If the ship REFUSED, keep the worktree separate until the re-ship lands.
    Never put a worktree in a new top-level folder: `git add -A` would sweep it into a release. Worktrees live
    under `.claude/` (gitignored).
    ⚠️ **KEEP the mutation checks.** He singled them out — they have caught something real every single
    time, including two of my own dead tests and a cross-test leak. Batch them too: mutate once per
    batch on the riskiest assertion, not once per item.
    ⚠️ **And his sharpest line, which is fair: *"u constantly dont do stuff i ask or just fail at it and
    dont even realise"*.** The 25 Aug audit found #418 and #352 ticked DONE with unticked clauses inside
    — invisible to `next.sh`, which reads the top-level checkbox only. **Re-run that audit at the end of
    every batch**, not once: a DONE entry carrying an unticked clause is the shape that hides work.

16. **🌙 WHEN HE IS ASLEEP, DECIDE — do not park work on a question.** His words, 25 Aug:
    *"im off to bed now so dont ask me anything just do, based on all this info and ur own smarts"*.
    This **overrides #545's "show him options first" for the duration** — pick the option I would
    recommend, ship it, and show him the picture in the morning with the alternatives named so he can
    change it in one word. A visual he can see and reject beats a tick spent waiting.

17. **🧪 A TEST THAT OPENS THE REAL EFFECTS BROWSER LEAKS — it has now cost two items.**
    `FM.fxBrowser.open()` starts the thumbnail machinery, and the next test that compares an effect tile
    against its subject then reports SIX effects as *"indistinguishable from their subject"* — with
    nothing wrong in the effects at all. Queue 528 and queue 538 hit it with **byte-identical numbers**.
    **Drive `FM.fxSheet(root, true)` instead** when what you need is "the menu is on screen"; open the
    real browser only when the thing under test is the browser itself, and then restore before handing on.
    ⚠️ **And the meta-rule, which I broke twice in one night: when a NEW test turns an UNRELATED test red,
    neuter the new test's body FIRST.** One run gives you the answer. I theorised about a stale thumbnail
    cache, then about the adaptive-quality ladder, and was wrong both times — three runs spent to learn
    what one bisection would have told me. Identical failure numbers across attempts is the tell that your
    changes are not touching the cause.

18. **🔒 A FIX SHIPS WITH A TEST THAT FAILS WITHOUT IT — and ship.sh now measures that instead of reading it.**
    His words, 5 Sep, coming back after a fortnight away: *"dont assume fixes will work, do research … i think there
    could be a lot of delusion and lack of effort."* Every POLISH-LOG line said "mutation caught" and nothing could
    re-check it. Three tools now, all structural:
    · **`tools/prove.sh`** — run by `tools/ship.sh` before the suite. It serves HEAD's source with the working tree's
      tests and requires every test this release added or changed to FAIL there and PASS here — one Chrome run per
      side, all changed tests in one pass (`?only=` takes several titles separated by newlines). One CAUGHT test per
      queue item named in the log line, or it refuses. The escape hatch is a declaration he can read:
      **`UNPROVABLE: <why>`** in the newest POLISH-LOG line. "WEAK" in its output means the test fails on a missing
      seam rather than on behaviour — accepted, but a behavioural assertion is better.
    · **`tools/spotcheck.sh <commit>`** — the same proof, after the fact, for any past release, in a throwaway
      worktree on its own port. It logs to `tools/.spotcheck.log`; **`tools/tick.sh` lists the releases never checked
      (PROOF DEBT) and the ones whose proof FAILED.** An idle tick follows the #966 idle steer (rule 8b) instead of inventing work. (8 Oct, RULES-AUDIT B6: ship.sh now
      logs PROVEN-at-ship for every release it proved, so PROOF DEBT lists only merges, commits made outside ship.sh and
      declared UNPROVABLEs — paying it is no longer the idle default.)
      First run (5 Sep): 3 of the first 5 releases proven, 1 weak, **v15.53 NOT-PROVEN** — one of its two changed
      tests still passes with the fix reverted.
    · **`tools/tick.sh`** — the one command a tick runs first. It COMPUTES what a tick needs (mutation lock, live
      suites, INBOX, HEAD vs ssh/main, queue, stale asks, proof debt, the say-every-reply list) so no rule has to be
      remembered across a context reset. The cron prompt points at it.
    ⚠️ Editing a script that agents are RUNNING corrupts their run — bash reads a script as it executes. Write the
    new version to a temp file and `mv` it into place; the running copies keep their old inode.

## STATE — computed, not written

`tools/tick.sh` prints it every tick: what is in flight, the inbox, the remote, the queue, the proof debt, the SAY list.
The history that used to live here is in [LOOP-HISTORY.md](LOOP-HISTORY.md) (moved 8 Oct, RULES-AUDIT B8).
## 🎯 22 Aug — HIS STEER, AND IT CHANGES WHAT THIS LOOP SHOULD SPEND TICKS ON
*"make sure youre doing either work i ask for or good important work. i dont know what ur doing as i just
leave u on all day coz im busy and i just hope u make the project better for me, working on the lag being
fixed for mobile would also be good"*.
**Taken as a correction, because it is one.** The last several ticks were queue HYGIENE — closing entries
already done, turning open questions into pick-ones, showing him options that had only been described.
All of it real, all of it unblocking, **and none of it makes the app better from where he sits.** He
cannot see the difference between a good tick and a tidy one.
**So: MOBILE LAG is the work, and shipping improvements outranks tidying the list.** Hygiene is fine when
it falls out of doing the work; it is not a tick of its own unless it is blocking something.
**Workflows are authorised** (his words), bounded by rule 13.


## WHAT THE WORK TAUGHT — the durable rules, distilled from 33 ticks
*(Each line cost something. The full account of any of them is in LOOP-HISTORY.md.)*

**On measuring**
1. **Check the instrument before the code.** Four readings-through-a-broken-lens in one week — a
   truncated grep, a too-narrow regex, a guessed selector, a mis-split parser — each of which looked
   exactly like a real finding. None reached him, because each was checked first.
2. **When a guard blocks a change, check the guard before the change.** One was watching 52 of 170
   kernels and going green. A structural guard needs a sanity check calibrated to the REAL population.
3. **Single-shot timings decide nothing.** A 2% "win" reversed under seven runs. Rank with a sample;
   quote from a full run; keep or reject on a median.
4. **Growth measured entirely inside a cap is indistinguishable from a leak.** Find the cap first.
5. **A no-op result on a synthetic subject proves nothing about the code.** A flat opaque fill made four
   working effects look dead. Test on something the code can act on, THEN on his subject, and say both.
6. **Any fast-path-vs-reference test needs a control that the effect DID something** — empty params make
   most effects no-ops, and two untouched images compare equal.

**On testing**
7. **Testing the repair is not testing the wiring.** A seam exposed as `FM._x = x` does NOT intercept
   internal callers of `x`. Drive the outermost real entry point you can reach. (Bit three times.)
8. **A diagnostic's absence is silent, so its CALL SITE needs the test more than its logic does.**
9. **An old test that goes red on a deliberate reversal is usually a previous complaint of his wearing a
   test's clothes.** Read what it protects, then update it WITH the reversal recorded — never delete it.

**On the queue**
10. **Audit by "is this waiting on HIM or on ME?"** — not by the status field. That question found a 🚨
    entry whose next step had been mine for two days.
11. **A ticked entry is not evidence.** When he repeats a report, reproduce it before reading the
    history. Two entries claimed #480 was fixed; he was right and they were wrong.
12. **When two entries "fixed" the same thing and he still complains, suspect their SHARED premise**,
    not a regression in either.
13. **A parked "separate, real question" inside an entry is queue work, not a footnote.**
14. **A "next thing to do" written in entry A does not get updated when entry B does the work.** Verify
    against the code before believing any pointer.
15. **When he adds a clue after a failed investigation, RE-RUN it** — the clue is usually the state
    nobody tried.

**On what to build**
16. **The recurring bug is the app knowing something and not saying it where he can read it** — a
    console.warn, a fix in a text file, a feature named but not linked. When the app tells him what to
    do, ask whether it can just DO it.
17. **Ask how EARLY a failure could speak.** A message that arrives after the cost is paid is a receipt,
    not a warning.
18. **When his report is a comparison ("X is fine but Y is bad"), the instrument must compare.** A
    pooled median is the one number that cannot see an asymmetry.
19. **For a slow per-pixel kernel, ask how much of the expensive expression actually varies per pixel.**
    Separable axes, a 0-255 input domain, six fixed rays — none of those vary. Eight wins came from that
    question. **But hoisting only pays for EXPENSIVE work** (a trig call, a pow, an allocation); the JIT
    already hoists cheap arithmetic, and a typed-array load is not cheaper than a multiply.
20. **Verify the LIVE deploy BOOTS after any release that changes the file list.** `curl | grep version`
    proves the HTML deployed, not that the app runs.


### ⚠️ SAY THESE IN EVERY REPLY UNTIL HE ANSWERS — he asked for it explicitly
Not a courtesy: a standing instruction that has been dropped for days, which is why it is a LIST here
rather than something to remember. Delete a line the moment he answers it.

(none open — #406 was answered and closed on 1 Sep; add a line here the moment he asks to be reminded of something)


**▶️ LOOP RUNNING — every minute, and it stays that way (rule 8b: the cron stays armed and is never paused or deleted; the one-minute cadence is his, confirmed 20 Sep).**

**📌 STANDING AUDIT POINTERS (the findings, not the narrative — full accounts in LOOP-HISTORY.md).**
Two hand audits on 22 Aug, run because he said *"you did not meet every task i believe"* and was right:
· **`tools/.buildable-audit.json`** — the open entries that had real buildable work when the classifier
  said zero. **`tools/_classify.py` IS A HINT, NEVER A PROOF: when it says 0, audit by hand.**
· **`tools/.dropped-clause-audit.json`** — clauses ticked DONE without being built.
⚠️ **Both lists are now PARTLY STALE and must be re-checked against the code before being worked** —
e.g. they name #141's custom export frame-rate as "never built", and it shipped at v11.55 as #141b
(verified in `index.html`). Treat every line in them as a lead, not a fact.

# Part 3 — rules added after the tidy, with his words as he gave them

## 11 Dec 2026 — Picking a model for subtasks

His request: *"add a short rule to this project's CLAUDE.md so you use usage more efficiently. Please look it over, adjust
the wording if needed, then add it"*. CLAUDE.md carries it reworded to one line per rule, with three things made explicit:
reviews and refuter passes stay on the main model, the logger's pace still decides whether any agent starts, and what a
cheaper agent hands back is checked. His text, word for word:

> ## Picking a model for subtasks
> - Keep doing anything hard yourself on the main model: debugging, design decisions, anything touching several files' logic, or anything you're unsure about.
> - Hand a job to a cheaper, faster subagent model only when it is obviously simple AND big enough to be worth it: bulk mechanical edits, renames across many files, searching or summarising lots of files, boilerplate.
> - Don't delegate tiny one-step edits. Starting a subagent has its own overhead (it has to read context again), so for a quick edit, just do it.
> - Don't spend time deliberating over this. If it isn't obvious within a moment that a job is simple, keep it on the main model.
> - If a delegated job comes back wrong, redo it on the main model rather than retrying cheaply.
