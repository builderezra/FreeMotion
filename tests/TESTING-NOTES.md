# Testing notes

Lessons for anyone writing or debugging tests in this repo, each learned from a real failure: the rule, then the incident.
Commands and release gates are in [CLAUDE.md](../CLAUDE.md); shared fixtures in [FIXTURES.md](FIXTURES.md).

## Controls and proof

- **Re-run the probe that found the bug, unchanged, on the fixed tree before writing the test.** If its numbers do not move,
  the fix is wrong however well it reads (#707: a fix aimed at the wrong mechanism left identical numbers; the real fault was
  the zone's size, 46 px of a 380 px screen). Add a seam (e.g. `FM._lastTrim`) that exposes the computed terms.
- **A test that asserts something did NOT happen needs a positive control in the same test.** Queue 822: four of five attempts
  passed against the bug (a width guard skipped it, a selector drove another test's clip, `Math.abs(x - y) > 1e-6` is false
  for NaN, an assertion after `pointerup`). Write the control first; if it cannot fire, withdraw the test.
- **Never early-return when a seam is missing — throw, naming what cannot be observed.** A seam the fix adds vanishes when the
  fix is reverted, so the test skips and reads as passed. The suite enforces it (`suite: no test skips itself when a seam is
  missing`; `// SKIP-OK: <why>` only for a deliberately reverted feature).
- **Stubbing the app's own helper turns a reverted fix into a skip.** Fake the browser's measurement instead
  (`Object.defineProperty(window, 'visualViewport', { configurable: true, value: {...} })`), and prefer what the user sees
  (a box's position, a stored value, a count of undo steps): it exists in both versions.
- **A source-scanning test needs a control that it read the file it meant.** The suite runs inside the app frame, so
  `fetch('./tests.js')` resolved against the app root and matched nothing in a 404 page. Scan for `FM._seam` and `FM.x._seam`.
- **Write the precondition assertion first.** A sub-case that cannot reach its scenario must say so ("rebuild() did not replace
  the grip, so this is not testing a rebuilt grip"), not pass; that assertion is what exposed a fix for a state that never occurs.
- **A mutation that survives the full suite but is caught alone points at the test's starting state, not the guard** (#505: an
  earlier test left a half-discarded workspace and a different refusal fired first). Make the case set and assert its own
  preconditions, then re-prove in the full suite; never weaken the guard or call the proof flaky.
- **Prove with `tools/mutate.sh`, never with a destructive `git checkout` in a shell trap** (one trap discarded an hour of
  uncommitted edits). Every test written for a fix, by anyone, gets a mutation with the fix taken out (v18.53: a new test
  passed with its fix removed).
- **A mutation must make a test FAIL, not make the page run away.** Removing a re-arm guard (`if (picMakeRaf !== id) return;`)
  multiplied frame requests until one renderer held 6.6 GB. `tests/_cdp.py` now ends a run as DID NOT RUN when available memory
  stays under 300 MB; a slice runner's MEMORY RUNAWAY is not a verdict.
- **Feed an accusing tool something already proven correct.** The effect sweep (`tools/fx-sweep.js`) flagged 15 dead sliders
  and 12 were the instrument (a 112 px frame saturated every spatial control). Build the control into the tool: a frame big
  enough, gated params unlocked (`overriddenBy`/`liveWhen`), samples at UNEVEN fractions (even ones alias), several frames.
- **Measure an instrument's own baseline before "fixing" it** (the drift with no effect applied): transparent test pixels
  diluted a mean difference, since every kernel skips alpha 0, and invented four new dead sliders. A tool nobody runs is no
  safeguard: the sweep's real deliverable was a suite test, "no effect slider is completely inert".
- **Write down the assumption behind a safeguard and check the environment guarantees it.** The reaper in `tests/_cdp.py`
  assumed "two suite runs never overlap", but ship.sh runs in the background, so a second run killed a live ship's browser.
  It now reaps nothing while another `_cdp.py` is alive.

## Measuring and tolerances

- **Exact equality on float output tests the engine, not the code.** Report max |Δ| and the count first, measure the jitter
  (fault removed) and the fault, set the tolerance in the gap nearer the jitter, and write both numbers into the test (#709:
  jitter up to 1.19e-7, fault up to 1.42e-1, tolerance 1e-5). Integer canvas hashes can stay exact.
- **A clock value is not a frame** (#1257: steps-per-frame counted by `document.timeline.currentTime` failed once in 130 passes
  and could not say why). Route the app's frame callback through a test-owned `requestAnimationFrame`, log the call each step ran
  inside, fail on a step outside any call, keep the clock as a report-only `perfNote`.
- **A speed test red only in a full pass** (1253: one 66.6 ms frame in a pass, 11–18 ms alone): write down the ruled-out
  theories (heat, other load, memory), judge the middle of several samples with a hard ceiling for a real fault (150 ms), and
  make the report name the slow step. Never re-run blind.
- **Near a paint-rate floor, read state, not paint** (989 wanted 10 painted frames per step; a busy machine painted 7): record
  at the instant of insertion (MutationObserver), sample on a timer, let each step wait for its frames; mutate after insertion too.
- **Start the clock where the code starts its timer and wait for the real condition** (981: `t0` read after `click()` measured
  289 of a real 300 ms; 921 S4 waits for `!seeking && readyState >= 2`, not a fixed settle; 921 S6 allows the documented grace).
- **A check that abandons slow work and returns `null` means "unknown"**: ask again while null (477, `NOOP_BUDGET_MS` 45).
- **Space synthetic moves like a finger:** eight `pointermove`s in one task share a timestamp and the release velocity is a
  coin toss (699: 9.952 vs 3.545). `await sleep(8)` between moves.
- **`getComputedStyle(el).getPropertyValue('--x')` returns the unresolved tokens** (`"clamp(232px, 30vh, 300px)"`), so
  `parseInt` is NaN and a `|| fallback` takes over, on a fresh profile only (queue 808). Read `el.style.getPropertyValue('--x')`
  for "was it set on purpose" and measure the box (`getBoundingClientRect()`) for the real number.
- **`outline: 2px solid var(--accent)` leaves `outlineStyle`/`outlineWidth` empty in the CSSOM:** read
  `style.getPropertyValue('outline')`. A script's `focus()` is not `:focus-visible` in a suite run: read the ring from its CSS rule.
- **A per-test timeout needs per-test durations.** A 45 s budget cut a legitimate 92 s test, its `finally` never ran, and three
  later tests failed on its leftovers. The runner prints the eight slowest tests; a long test declares `budgetMs` with headroom.

## Fixtures and stubs

- **Ask what single property separates pass from fail, and whether the fixture has it.** The usual absences: the product's real
  input (tests built their own bounding box while the renderer's `fxBounds` skipped alternate rows — test through `FM._fxBounds`);
  dirty state (a zero pad survived until the plate carried RGB under zero alpha); isolation of the term under test (a
  correctly scaling subject diluted a 2× error to 9 %); the user's real dimensions (filters previewed at 300 px, projects 1080).
- **A periodic fixture cannot see a shift that is a multiple of its period** (2 px stripes, an 8 px shift read as no change;
  test 798): test offsets and displacements with seeded per-pixel noise.
- **Synthetic `PointerEvent`s cannot be pointer-captured** (`setPointerCapture` throws `NotFoundError` for a made-up pointerId),
  so capture-dependent touch behaviour is invisible to them. Emulate capture in a sub-case (boundary leave, events routed to the
  capturer) or use real touch (`tests/_realtouch.py`, `tests/_rt2.py`, CDP `Input.dispatchTouchEvent`).
- **An element held across a rebuild is an orphan** that keeps its listeners, so its assertions pass while the screen does not:
  re-acquire after anything that rebuilds. `attached(el, what)` throws on a detached node.
- **Restore a stubbed window property by its descriptor:** capture `Object.getOwnPropertyDescriptor(window, k)`, put it back with
  `defineProperty(window, k, d0)` (or `delete`), assert it took. A `{value: realH}` "restore" pinned `innerHeight` at 760 for
  every later test. A value stale only late in a run → grep the suite for `defineProperty(window,` before blaming the browser.
- **An `AudioBufferSourceNode.prototype.start` stub must skip offline sources** (`this.context instanceof OfflineAudioContext`)
  or it catches a render's inner source and passes for the wrong reason.
- **The 380 px pass is a narrow desktop window, not a phone** (fine pointer, `deviceMemory` 8): budgets act like a PC's
  (`FM.frameCacheLimits` 384 MB / maxDim 960, `FM.previewFrameTotal` 4T, GIF 160 MB). A phone-only rule's test stubs the device
  answer (`kit.phone()`, restored in `put()`) and is proven by mutation; test 1's `pcFull` control keeps reading the real device.
- **Test 560's fixture sets every numeric param of Drop Shadow and Box Blur to 75 % of its range,** so a new slider on either
  moves its pinned hash: add the key to `ADDED_AFTER_560` and slice `560: a project with no mask markers`.
- **A synthetic fixture can pass an effect that is invisible on real photographs** (a bright block kept one effect looking
  alive): judge effects on the photographs too; a changed default gets a `legacy:` value so saved work renders as before.
- **Field lists drift silently.** When something "saves and forgets", diff the explicit field list between the two halves
  against its source of truth (`FM.jsonReplacer` drops every `_` key; a settings `load()` list missed `homeLight`). Make the
  list checkable by a test with its own control; a sanitiser refuses bad shapes and keeps every plain field, never a known-fields list.

## Flakes and reds

- **Pair a red from a partial run with its predecessor on the tree and on HEAD.** Get the order from `window.__fmResults`; same
  on both = slice artefact, tree only = the change, only after your new test = your cleanup. `?after=<title>&upto=<title>`
  slices in suite order; `?only=` matches test titles, never item tags.
- **"Artefact" is a claim:** prove it with the SAME test alone on the previous release's tree, by its exact failure text.
- **Intermittent is not "load" until the state at the failure says so.** Dump state on the timeout path (quote-free: ship.sh cuts
  a failure message at its first `"`), loop the test alone until it fails, read the dump. Twice the flake was a real bug (#921:
  a send on a still-connecting channel silently dropped), and #1187's unbounded `await FM.storage.settled()` froze project switches.
- **A 1-in-10 race needs a test that repeats the risky step** (the #921 fix pairs 40 times); one pass cannot catch it.
- **Check whether a red returns on a quiet run before blaming load** (768 H7 demanded exactly 2 renders; a late idle render made 4).
- **Orphaned `fm-cdp-` browsers poison isolated runs** on a tree whose full suite is green; the symptom is app-state nonsense.
  Check `ps -eo command | grep -c '[f]m-cdp'` and `pgrep -f _cdp.py`; orphans and no live `_cdp.py` → `pkill -9 -f 'fm-cdp-'`,
  remove `$TMPDIR/fm-cdp-*`, re-run. Do not touch the code.
- **Green alone, red in a full pass is usually inherited state** (`FM.time` clamped by an earlier project, a stale `#tl-inner`;
  since #1346 the PC transport row is built and taken down a frame after a resize crosses 701 px): set or refresh what the test
  measures, and prove it by planting the bad state (`FM.time = 999`). An early press is a setup miss like a late one (947).
- **A guard on a door every test walks through changes what every later test pays** (#1187's ask-on-switch hung 921 S2/S3 on
  an earlier test's unstorable fake clip): slice `921 S0/S2/S3/S6` and a wide neighbourhood in suite order before shipping one.
- **Clean up what a test drags:** a test that drags `#am-resizer`/`#tl-resizer` bounds the drag and restores the inline `--tl-h`
  and `localStorage.fm_tl_h` in `finally`. A test that opens the real effects browser leaks into later tile tests (LOOP.md rule 17).
- **Timing tests go red when other programs eat CPU on the Windows side,** which WSL's load average cannot see: look there first.
- **On a busy machine the preview's quality ladder may take a step in mid-test:** wait until `FM._perfState().inMotion` is false before
  a canvas size is compared; `FM._resetPlayQuality()` there makes the step certain (14 Dec, two passes at once, a trial of #1262).
- **A real finger's speed in a finger test is the browser's round trip, not the script's `ms`:** each move waits for the page, 30 to 55 ms
  here, by what it paints (an empty canvas has one of three clapper drawings, picked at random, and one costs 10 ms more a move). A step of
  20 px is 0.4 to 0.5 px a ms, the app's own limit for a flick: end a flick with a step of 40 px or more (14 Dec: one load in three was red).
- **Never append `// comment` to a line you have not read to its end:** a continued statement is swallowed (it broke the suite's
  syntax once and ate a `.filter(...)[0]` once). A branch built without runs gets a parse check first (`node -e "new Function(src)"`).

## The runner and probes

- **`tests/run.html` holds the app frame at a fixed 900×760, off screen at `left:-10000px`,** whatever width Chrome has: the
  "desktop" pass is a narrow PC. Wide-only checks use `atWideWidth(fn, 1280)` (refuses under 701), phone-only `atPhoneWidth(fn,
  380)` (refuses over 700); `if (window.innerWidth > 700) return;` skips the test at both passes.
- **1366 px is the other desktop layout** (cog near the top): a short PC reading uses 1226 px or less. `atSize921` re-clamps an
  inline `--tl-h` on resize; remove the inline value after the resize when a test needs the full band.
- **A headless run starts on an empty profile, so the app opens on Home:** close it first (`if (FM.home.isOpen()) FM.home.close()`,
  reopen in `finally`; test 515 hit-tested Home's scroller for weeks). The only channel out is the error text: widen it briefly.
- **About 115 tests need a real finger** and answer NOT RUN HERE in an ordinary Linux slice, which reads as green. Run them alone
  with `FM_TOUCH_PAGE=1`: `python3 tests/_touch_pass.py --port P --width W --from <a full pass's driver output> --out x.json`, or
  one: `FM_TOUCH_PAGE=1 python3 tests/_cdp.py --port P --width 380 --url '…/tests/run.html?only=<title>'`.
- **Before a release that touches js/, styles.css or index.html, run that finger pass on the release tree at 1280 and 380** as
  part of its proof, and prove every new finger test by mutation.
- **Finger tests aim by geometry and find by text,** so resizing a card or replacing words with a drawing breaks their setup.
  Wrap one in `onScreen924(() => atPhoneWidth(fn, 380))`; a mutation aimed at one needs `FM_TOUCH_PAGE=1` or says BASELINE EMPTY.
- **Slices miss tests that find what a release changes:** grep tests.js for the class of every element a release adds a child
  to or rewords, and slice them (659 read a tile's label as `span:last-child` and went red only in a full pass).
- **A probe's browser profile must not be named `fm-cdp-…`:** the reapers kill by that name (one probe died 8 s in). Keep probe
  copies out of `/tmp`, which can be a small RAM disk.
- **Browser-pane artefacts look like app bugs:** emulated sizes reset between turns; the service worker serves stale `?v=` files
  (unregister it, clear caches); a pop animation can stick (finish `document.getAnimations()`); screenshots of a large viewport
  are cropped (read the rects); a hidden pane has no rAF and SMIL time 0, so anything animated shows its still path.
- **`tools/shot.py` takes the picture in its own headless Chrome, clock running** (`--port --width --height --js-file --wait
  --out`; the JS file uses `return`). Boot frames share the tab's `fm.splashed`: clear it to see the splash replay for real.

## Collaboration tests

- **Prove link liveness with two real headless Chromes**, paired by the connection code, each process paused with SIGSTOP
  (guest 25 s, owner 10 s) and then killed; CDP `Page.setWebLifecycleState` queues messages and hides the bug (#967). The model:
  silence → show Offline but keep the link; 'failed' → a 120 s grace; close only on 'closed' or after it.
- **`tests/_cdp.py` launches Chrome with `--disable-features=WebRtcHideLocalIpsWithMdns --allow-loopback-in-peer-connection`:**
  in-page pairs stalled at "ice new/new" resolving `.local` names (967 7c, 967 B4 4, 971). If it returns, check those flags first;
  real devices still use mDNS. Check a contention story against the process list before writing it down.
- **Any change to an effect's params, a sanitiser in js/storage.js, or the op grammar moves `SCHEMA_FP`:** bump `C.SCHEMA_REV`
  in js/collab-core.js, run `921 S1 the schema fingerprint gate` (and `S7 LOCK`), paste the printed number into `C.SCHEMA_FP`,
  bump collab-core.js's `?v=`, and say in the release line that older builds will not join a live session.

## Before hunting a new cause

- **The app often computes the answer and shows it nowhere a person can reach:** warnings painted behind an overlay (#215), a
  capability check with no callers (#661), a diagnostic gated off on the device where the bug happens (#129), export values no
  one reads (#662). Grep for what the app already knows; `localStorage` plus a Copy button in Settings is the pattern that works.
- **A warning can outlive its bug:** when you fix a capability, grep for whatever still reports on it; a wrong reassurance and a
  wrong warning are the same bug.
