# LOOP.md — the work loop's rules

The cron prompt is one line: *"Continue the FreeMotion loop — run ./tools/tick.sh, follow the rules at the top of LOOP.md, then work the oldest actionable item."*
The live state is what `tools/tick.sh` prints every tick; nothing here is kept current by hand. One or two lines per rule: the
story behind each, word for word as it stood on 8 Dec 2026, is in [tools/RULES-HISTORY.md](tools/RULES-HISTORY.md), and the
older narrative in [LOOP-HISTORY.md](LOOP-HISTORY.md). tick.sh warns when this file passes 400 lines. Rule numbers are stable:
scripts and tests cite them.

## The rules

1. **First, always: `./tools/tick.sh`.** Lines in INBOX.md are him (or the logger) talking: drain them (`tools/inbox.sh`, each
   block VERBATIM into REQUESTS.md with a number, then `tools/inbox.sh --done`; never edit or clear INBOX.md by hand), answer
   him, and do nothing else that tick.
2. **Take the lowest-numbered open item** from `tools/next.sh` (unnumbered first: they are the oldest). Oldest-first is his rule.
3. **Read the code the entry names before building** — an entry records what was ASKED, not what is still missing.
4. **Blocked on his decision?** Say so in the entry and take the next-oldest. Blocked is not done; "ANSWERED BY EZRA" unblocks it.
5. **Ship properly:** bump `index.html`'s version label AND the `?v=` of every file touched, add a plain-language POLISH-LOG.md
   entry, tick the REQUESTS.md entry with its version, then ship by rule 6. Never commit around ship.sh.
6. **Ships and suites — the same two lines as CLAUDE.md and tools/tick.sh:**
   **Ships:** write the message to `.claude/ship/msg.txt`, run `tools/ship-bg.sh` (exit 3 means launched, NOT shipped), then Monitor `.claude/ship/ship.log` until a line starts with `SHIP EXIT` or `kill -0` on the pid in `.ship-in-progress` fails. **Shipped** = a log line starts with `✅ pushed and verified: HEAD == ssh/main` AND `.last-ship` is `PUSHED <hash>` with hash == `git rev-parse --short HEAD`. HEAD == ssh/main alone proves nothing, nor do those words elsewhere in the log. `RUNNING` with no live pid means a KILLED ship: re-ship it.
   **Suites:** a full suite may use `run_in_background` with timeout = 1.6 × `tools/.suite-seconds` × 1000 (at most 7200000). Only `?only=` slices run in the foreground (timeout ≤ 600000). Never write minutes into prose.
   **No live waiter between ticks:** a background waiter keeps the session busy, and the cron fires only when it is idle. The
   tick watches a ship (ship.log, `.last-ship`); a waiter is only for what the tick cannot see, with its own deadline AND its own
   stop condition, and is stopped (TaskStop) the moment it is not needed.
6b. **A ship or a Full-unchanged run is never a reason to stop working** (*"why does the builder keep running out of tasks"*,
   10 Nov). The cron stays armed and there is no waiter. Build the next actionable item CODE-ONLY in its own worktree, named in
   `.claude/building` (`<worktree> · <item>`), and queue its slices, mutations and browser checks for the gap. tick.sh prints
   IDLE once no worktree has changed for 15 minutes. A tick during a run ends on what is being built, never on "waiting".
7. **Mobile-first:** verify at ~380px before calling any UI change done.
8. **Surface every open question** — never block silently, never re-ask what he has answered. Questions for him go to the
   logger chat; rule 16 says what to do meanwhile.
8b. **The loop keeps running** — hourly at :17 since 19 Nov (his to change). "Nothing actionable" is the classifier's opinion,
   not a fact: audit the entries by hand, then work next.sh's **IDLE STEER** (#966, his words: new effects, new filters, new
   sound effects, more options on existing effects — "this is the complex version"). Stop only when the actionable list is
   truly dry (*"you can stop the loop if you truely run out of productive things to do"*, 20 Sep); when he says pause ("pause,
   I'm gaming" too — then a running ship is stopped the clean way, its own pids only, and re-shipped after he resumes); or when
   the logger says the weekly pace needs it (97 % on either weekly window is a hard stop). Resume on his word; a stop at a
   week's end is not a pause and resumes at the reset.
9. **A green run proves nothing unless the probe exercised the code.** Every new assertion carries a control that fails when
   the measured thing is not happening; mutation-check both directions where a lazy fix would be wrong.
10. **Measure where the code actually does something** — a correct metric at the wrong moment is a dead assertion.
11. **Before believing any timing measurement, check `document.hidden` AND run a control** (`element.animate()` must advance):
    the pane's visibility varies between sessions. If it is hidden, skip the timing work and say so.
12. **A picture assertion cannot police a cost** — sixteen identical renders average to the same image. Measure the cost.
13. **A workflow gets a hard step budget and a wait limit** (*"make sure you don't wait too long … sometimes they freeze"*):
    bounded rounds, never `while (true)`; if an agent has not come back, carry on without it. Workflows are authorised.
14. **A reduced raster makes its own differences:** compare pictures with a THRESHOLD (boundary noise ~0.5 % of pixels, a real
    effect ~15 %), never with equality. Proving your instrument was faulty does not prove it was the only fault.
15. **Batch 3–5 items, then ONE ship** (*"i want more progress faster but not at the quality cost"*). Keep the mutation checks —
    one per batch, on the riskiest assertion — and at each batch's end re-check DONE entries for unticked clauses.
    ⚠️ **Build during ships (6 Oct, RULES-AUDIT B2).** While ship.sh runs, do not touch THIS tree (the phone pass reloads from disk, and `git add -A` commits whatever is here at the end): write code in a worktree outside it (the builder's live in `~/fm-claude-wt/`) or under `.claude/` (gitignored), never in a new top-level folder; mid-ship, reuse an existing worktree (`git switch -c <branch> <base>`) rather than adding one. Code only: no suite, no browser; a code-only agent only when `bash ~/fm-builder/phase-eta.sh` says GO, never beside a finger pass. Merge it into this tree as UNCOMMITTED changes (so prove.sh runs) only when `.ship-in-progress` is gone, no ship.sh is alive, and the ship SHIPPED by rule 6's two-part test: a log line starts with `✅ pushed and verified: HEAD == ssh/main` AND `.last-ship` is `PUSHED <hash>` with hash == `git rev-parse --short HEAD`. If the ship REFUSED, keep the worktree separate until the re-ship lands.
16. **Never park work on a question — decide.** Pick the recommended option, ship it ON, and show him the picture with the
    alternatives named so he can change it in one word (*"im off to bed now so dont ask me anything just do"*). Test what can be
    tested here; an iPhone-only check is one line he can do later. Launch-visible picks (intro, logo, app name) still wait for him.
17. **A test that opens the real effects browser leaks** into later effect-tile tests: drive `FM.fxSheet(root, true)` unless the
    browser itself is under test. When a new test turns an unrelated one red, neuter the new test first — one run answers it.
18. **A fix ships with a test that fails without it.** `tools/prove.sh` (run by ship.sh) measures it; `UNPROVABLE: <why>` is the
    only way past. `tools/spotcheck.sh <commit>` proves a past release; tick.sh lists PROOF DEBT and WEAK proofs. Editing a
    script that is running corrupts the run: write a temp file and `mv` it into place.

## What the work taught

- Check the instrument before the code; when a guard blocks a change, check the guard first.
- Single-shot timings decide nothing: rank with a sample, keep or reject on a median.
- Growth measured entirely inside a cap looks like a leak: find the cap first.
- Test on a subject the code can act on, then on his, and say both; a fast-path-vs-reference test needs a control that the
  effect DID something (empty params make most effects no-ops).
- Testing the repair is not testing the wiring: `FM._x = x` does not intercept internal callers — drive the outermost entry point.
- A diagnostic's absence is silent, so test its call site.
- An old test that goes red on a deliberate reversal is a past complaint of his: update it with the reversal recorded, never
  delete it.
- Audit by "is this waiting on HIM or on ME?", not by the status field. A ticked entry is not evidence: when he repeats a report,
  reproduce it before reading the history. When two fixes of one thing both failed, suspect their shared premise.
- A "next thing to do" in one entry goes stale when another entry does the work; a "separate question" parked inside an entry
  is queue work. When he adds a clue after a failed investigation, re-run it.
- The recurring bug is the app knowing something and not saying it where he can read it — and when it tells him what to do,
  ask whether it can just do it. Ask how early a failure could speak.
- When his report is a comparison ("X is fine but Y is bad"), the instrument must compare: a pooled median cannot see it.
- For a slow per-pixel kernel, ask what actually varies per pixel; hoisting pays only for expensive work.
- After a release that changes the file list, check that the LIVE deploy BOOTS, not just its version.
- `tools/_classify.py` is a hint, never a proof: when it says 0, audit by hand. `tools/.buildable-audit.json` and
  `tools/.dropped-clause-audit.json` are leads, partly stale.

### ⚠️ SAY THESE IN EVERY REPLY UNTIL HE ANSWERS — he asked for it explicitly
A standing instruction that was once dropped for days, so it is a list here. One line per item, starting `- **#NNN` (tick.sh
reads those lines); delete a line the moment he answers it.

(none open — add a line here the moment he asks to be reminded of something)
