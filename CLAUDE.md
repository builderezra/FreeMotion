# FreeMotion — rules for Claude

Short on purpose: every chat and every agent loads this file. One line per rule; the story behind each one, word for word as
it stood on 8 Dec 2026, is in [tools/RULES-HISTORY.md](tools/RULES-HISTORY.md). When a script refuses, its own message says
why and what to do. The loop's working rules are in [LOOP.md](LOOP.md).

## Starting a chat — do this before replying, unless his first message is plainly a one-off question

1. **`./tools/tick.sh`** — it computes where everything stands (INBOX, queue, proof debt, what is in flight).
2. **Arm the loop, `CronList` FIRST** — a restarted app can leave one armed (24 Sep: two ran side by side and every tick came
   twice). Create one only if none is listed: `CronCreate` with `17 * * * *`, `recurring: true`, and this prompt:
   *"Continue the FreeMotion loop — run ./tools/tick.sh, follow the rules at the top of LOOP.md, then work the oldest actionable item."*
   Hourly since 19 Nov: every tick re-reads the whole chat, and idle minute ticks cost points of his week. He was told; the
   cadence is his to change. To re-arm: CronCreate the new one, CronDelete the old one, then CronList shows exactly one.
3. **Read tick.sh's `UNSHIPPED RELEASE:` line.** YES → ship it first (when it names commits live does not have, push them:
   re-shipping stops at "nothing to commit"). IN FLIGHT → a ship is running it: watch `.claude/ship/ship.log`, do not re-ship.
   A dirty tree alone is normal: INBOX.md, tools/design/pm/ and tools/design/plans/ belong to the logger chat, and uncommitted
   code with no version bump is the batch in progress — continue it.

Then tell him in ONE line what you found and what you are working on. Do not narrate the steps (he has asked twice).

**The LOGGER chat is the exception.** If his first message says this chat is for logging his requests, do none of the three
steps: no loop cron, no ship, no edits to REQUESTS.md (two chats editing one huge file clobber each other). Its jobs: append
his words VERBATIM to INBOX.md in the format its header gives, each with a ready-to-build plan — options drawn and shown to
him, measurements, research (*"your job in this chat is to actually plan these things, not just log them"*); pace his weekly
allowance; check every UI lane against his boards; review lanes; and be the one place his questions and answers go through.

## The app

- Vanilla HTML/CSS/JS, no build step, no framework, local-only (localStorage + IndexedDB). Mobile-first: verify at ~380px.
- Live at <https://builderezra.github.io/FreeMotion/> — GitHub Pages off `main`; his phone and the installed PWA update from
  it. A release has reached him when `curl -s https://builderezra.github.io/FreeMotion/index.html | grep -o '>v[0-9][0-9.]*<'`
  shows it (a minute's lag after the push is normal).
- `index.html`'s version label is the source of truth. A release bumps it, bumps the `?v=` of every changed js/css file, and
  adds a POLISH-LOG.md entry. ship.sh commits and pushes with `git push ssh main` (his yes, 13 Aug: *"if you can do that then
  do it every time"*; `origin` is HTTPS without credentials and fails).
- The repo lives in WSL (`~/FreeMotion`) and this laptop ships `main`. Run its tools inside WSL from a script file, never with
  Windows git or python.

## Safeguards are scripts, not notes

His words: *"every safe guard needs to be structural, in fact anything that is important even slightly that could be forgotten
needs to be structural."* When something important goes wrong, do not write a reminder — make a script refuse the mistake.
Add to the gates below rather than adding paragraphs here.

- **`tools/ship.sh` is the only way to release.** It refuses: a red suite; a changed js/css whose `?v=` was not bumped; a
  version label that differs from the newest POLISH-LOG entry or from the stamp in REQUESTS.md's summary; closing an item while
  a lower-numbered workable one is open; a `queue NNN` in the newest POLISH-LOG line that this release does not close (`#NNN`
  refers, `queue NNN` claims); a changed test that does not fail against HEAD's source (`tools/prove.sh`); a failing
  `tools/_classify.py` self-test; a top-level file that is neither the app nor in `_config.yml`'s exclude (`tools/_public.py`);
  an editing-app name anywhere in the repo (`tools/names-gate.py`). It verifies its own push.
- **The declared ways through**, each a line he can read: `UNPROVABLE: <why>` in the newest POLISH-LOG line; `JUMPED: <reason>`
  in a skipped entry; `RE-PINS: "<pinned test title>", … because <why>` (then `tools/record-baselines.sh --candidate` after the
  release's last edit); `DROPS TEST:`; `SHIPPED IN`. **Any other loosening of a gate needs his yes: when a gate refuses, stop
  and ask — never patch the gate to get a release through.**
- **`tools/mutate.sh --only '<test>' <file> "<old>" "<new>" '<test>'`** proves one assertion catches its bug (without `--only`
  it runs the full suite, detached). Only exit 0 (CAUGHT) and 1 (SURVIVED) are verdicts. It refuses a red tree, an old string
  that is missing or not unique, a mutation that changes nothing, and a run beside a ship; `--restore` puts back a killed one.
  **Never wait on it with a `pgrep` loop** (it matches its own command line): wait for `^MUTATE EXIT` in `.claude/mutate/mutate.log`.
- **`tools/spotcheck.sh <commit>`** — the same proof for a past release; tick.sh lists the PROOF DEBT.
- **`tools/next.sh`** — the queue, oldest first. `!! STALE ASKS` means an entry records his answer and still has an open
  `❓ASK:` line: strike the ask (`~~…~~` or ✅) or say plainly the answer was to something else.
- **`tools/rollback.sh`** — his "an AI wrecked the code, how do I undo it" (12 Sep). With no arguments it lists the releases and
  changes nothing; `tools/rollback.sh v16.12` puts the whole app back as a NEW commit and pushes it after asking. It keeps
  REQUESTS.md, POLISH-LOG.md and INBOX.md current and never force-pushes. Keep it committed (`git clean -fd` deletes untracked files).

## Ships and test runs

> **Ships:** write the message to `.claude/ship/msg.txt`, run `tools/ship-bg.sh` (exit 3 means launched, NOT shipped), then Monitor `.claude/ship/ship.log` until a line starts with `SHIP EXIT` or `kill -0` on the pid in `.ship-in-progress` fails. **Shipped** = a log line starts with `✅ pushed and verified: HEAD == ssh/main` AND `.last-ship` is `PUSHED <hash>` with hash == `git rev-parse --short HEAD`. HEAD == ssh/main alone proves nothing, nor do those words elsewhere in the log. `RUNNING` with no live pid means a KILLED ship: re-ship it.
> **Suites:** a full suite may use `run_in_background` with timeout = 1.6 × `tools/.suite-seconds` × 1000 (at most 7200000). Only `?only=` slices run in the foreground (timeout ≤ 600000). Never write minutes into prose.

- One test or a slice: `python3 tests/_cdp.py --url 'http://localhost:8777/tests/run.html?only=<substring of the title>'`
  (`?after=<title>&upto=<title>` runs a slice in suite order; a FILTERED run never counts as green). Serve with `tools/serve.sh`.
- **No browser reading and no edit in this tree while `.mutation-in-progress` or `.ship-in-progress` exists** — the browser and
  ship.sh read whatever is on disk. During a ship, build in a worktree (LOOP.md rule 15).
- A timing red or a load spike during a run: check Windows first (his game, the desktop app's animated panes — WSL cannot see
  Windows load), then heat (bench the 921 S8 test alone; over ~9.6 ms = hot).
- The collaboration tests (#921) are titled `921 S<stage> …`: `?only=921` runs about 240 of them; run them at `--width 380` too.
  No network, ever: fake relays and `iceServers: []` (a real relay only with `?fmrelay=1`, never in a test). Tier 3 needs
  `tools/serve.sh`. The S8 CPU-throttle test asks `tests/_cdp.py` for the throttle and must run with nothing heavy beside it.
  On his devices the same check is Settings → Labs → Test connection.
- Writing tests: [tests/TESTING-NOTES.md](tests/TESTING-NOTES.md) and [tests/FIXTURES.md](tests/FIXTURES.md).

## His queue — REQUESTS.md, written for him to read

- **Every request goes in REQUESTS.md before work starts, his message pasted VERBATIM** — *"no matter how small the request, note
  it and come back to it when it is its turn, and i want to be able to see this note myself"*. Never delete an entry; one that
  is deliberately not being built stays open with a **Held** note saying why.
- **Split a multi-part request into a numbered checklist of HIS clauses and tick each one before the entry is DONE** — *"maybe
  start logging my requests by copying exactly what i said because how do you leave all this out"*. Verify in the layout he
  uses (a PC report: a desktop width AND the Studio layout).
- **Oldest first, from `./tools/next.sh` — never grep or eyeball the file.** *"I want the oldest things in the list done first,
  not what I just told you."* Only his explicit "do this now" or a broken build jumps the queue. Blocked on him: say so in the
  entry and take the next-oldest — blocked is not done.
- Our own audit findings carry `(hunt HIGH/MEDIUM/LOW #n)` in the header and sort after everything in his words.
- `BUILT OUT UNTIL HE …` ends an entry whose every half that does not need him is built; next.sh lists it as waiting on him.
  `ANSWERED BY EZRA`, `HE ANSWERED` or `UNBLOCKED` lifts it. (Never write "Nothing to build until he …": it hides the entry.)
- **INBOX.md** lets him and the logger add requests while the loop works. Only the loop drains it: `tools/inbox.sh`, each block
  verbatim into REQUESTS.md with a number, then `tools/inbox.sh --done`. Never edit or clear INBOX.md by hand. (Never move the
  repo into iCloud: it syncs `.git` non-atomically and corrupts it.)
- *"I want to feel and see progress"* (20 Sep): prefer work he can SEE.

## Design

- **Draw real options before a visual ships** — rendered big AND at the size they ship at (24px for icons), one marked
  *Recommended* (*"I just want options. Yu can just say recommended next to the best option."*). His 24 Aug ask, "use claude
  design for every future design request", means this picture step (#545).
- **Then ship the recommended one switched ON and let him correct it** (21 Oct: *"im pretty fine with ur choices then correcting
  later if i think its bad"*) — except what he sees at every launch (the intro, the logo, the app's name), which waits until he
  has seen the options and picked. Once he has picked with conditions, checking them is ours: no OK step.
- **A #1255 UI lane lands only with `~/fm-builder/design-check/<lane>.ok` naming its head**, written by the logger after it
  compares the lane's pictures (390×844, 440×956 and PC; Dark and Light) with his picked boards. His 2 Dec rule: build it like
  the boards, and where a board element is no longer needed, rethink the layout — never a blank slot or a duplicate.
- **No editing-app names in any repo file** — the repo is public. The UI was modelled on another editing app: whenever he talks
  about publishing, launching, the App Store, a public link, a demo or tutorials, point him at
  [BEFORE-PUBLISHING.md](BEFORE-PUBLISHING.md) and let him decide; add every new screen based on that app to its list.
- The unblock list (#777): its artifact link is dead, so keep `tools/unblock/unblock.html` current and do not publish a new page.

## Working with him

- Questions for him go to the logger chat, all in one message, each with a recommendation in plain words. Never block on a
  question: build the half that does not need him. Decide fixes yourself; ask him only taste picks and hands-on checks.
- The logger paces his weekly allowance. When he says pause ("pause, I'm gaming" too), when either weekly window reaches 97 %,
  or when the logger says the pace needs it: delete the loop cron and start nothing new (LOOP.md rule 8b). Resume on his
  word; a stop at a week's end resumes at the reset.

## Picking a model for subtasks

- **Hard work stays on the main model** (his ask, 11 Dec): debugging, design decisions, logic that spans files, reviews and
  refuter passes, anything you are unsure of. Never hand it to a cheaper model.
- **A cheaper, faster model** (the agent's `model`: sonnet or haiku) **only for a job that is obviously simple AND big**: bulk
  mechanical edits, renames across many files, searching or summarising many files, boilerplate. The logger's pace still
  decides whether any agent starts at all.
- **Never delegate a tiny one-step edit**: a new agent must load its context first, so just do it. Don't deliberate: a job
  that is not obviously simple at a glance stays on the main model. Check what comes back; if it is wrong, redo it on the
  main model, never a cheaper retry.
