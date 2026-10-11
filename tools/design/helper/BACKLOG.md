# Helper backlog (Ezra's second Claude account, cloud) — maintained by the PM chat

Ezra, 6 Oct: "when it runs out make sure it still has more to do forever".

HOW TO WORK THIS LIST
- When a job is done, run `git fetch origin helper/backlog` and re-read this file; the PM adds items over time. Take the FIRST item whose ID is not yet in your done list.
- Keep your done list in `tools/design/helper/DONE.md` on branch `helper/done`, one line per item: `ID | date | branch | one-line result`. Push that branch after each item.
- Then go straight on to the next item in the same turn. Stop only if the list is empty, and then reply `BACKLOG EMPTY`.
- RULES, always:
  - Never push or touch `main`; never open or merge a PR; no app or test code changes.
  - Reports and tutorials only, each on the branch named in the item.
  - Every claim gets a `file:line` against the current `origin/main`. Say what you verified and what is a guess.
- Reply with ONE line per finished item.

THE LIST (highest value first)
- QF1  DO NEXT, before any new item: apply tools/design/helper/fixes/T45-fixes.md to tutorials 11-20 (two of them can lose a user's work).
- QF2  Then correct plans P1 and P2 from fixes/P12-fixes.md (some steps are already shipped, and some rest on code that doesn't exist).
- QF3  Then add the corrections in fixes/H156-notes.md to the top of hunts H1, H5 and H6.
- QUALITY RULE from now on: before you push anything, re-read each claim as a skeptic and trace it in code. A shorter, correct document beats a long one with wrong steps.
- T3F  URGENT, DO NEXT (before H2): apply tools/design/helper/fixes/T3-fixes.md on this branch to tutorials 07-10 on tutorials-drafts. 10's steps currently delete the ORIGINAL project.
- H1  #1085 suite memory hunt. Already assigned: tools/design/hunts/1085-suite-memory.md on branch hunt/1085-suite-memory.
- T3  Tutorials 07–10 (effects, speed, export options, projects). Already assigned: tutorials-drafts.
- H2  Export "no sound" investigation (his real bug, #215/#604/#677). Read js/exporter.js and the audio mix/encode path end to end (encodeAudio, the AAC priming, the mux, deliver()). Explain every way a phone export can end up silent or with no audio track, and what the export report shows in each case. Rank by likelihood on iPhone Safari and Android Chrome, and give the smallest fix and the test that would catch each one. → tools/design/hunts/export-no-sound.md, branch hunt/export-no-sound.
- H3  App memory leaks that REAL USERS hit (not tests). Long editing sessions on a phone: media elements, bitmaps, thumbnail and compositor caches, undo-history size, autosave blobs, Work-with-friends buffers. What grows without a cap, and by roughly how much per hour of editing? → tools/design/hunts/app-memory.md, branch hunt/app-memory.
- H4  Privacy and security review of Work-with-friends (js/collab-*.js). What leaves the device, through which public relays (peerjs, emqx, hivemq), whether it is encrypted end to end, what a stranger with the short code could do, and how untrusted peer data is handled (textContent vs innerHTML, size limits, schema checks). Severity-ranked findings, each with the smallest fix. → tools/design/hunts/collab-security.md, branch hunt/collab-security.
- T4  Tutorials 11–16, one per Add-menu item: Text styles and animations, Captions, Sketching, Custom shape, Camera, Adjustment layers. Same lessons and verification table as before. → tutorials-drafts.
- H5  Preview vs export mismatch audit. For each effect in js/fx-registry.js and js/compositor.js, can what the preview draws differ from what export draws (time sampling, resolution-dependent radii, caches, worker vs main)? Give a table: effect | risk | why | test idea. → tools/design/hunts/preview-export-parity.md, branch hunt/preview-export-parity.
- P1  Ready-to-build plans for the oldest open REQUESTS.md items in Ezra's own words that have no plan yet. Read the queue the way tools/_classify.py orders it, oldest first, skipping `(hunt …)` items and #980 Simple mode. For each of the 5 oldest: his clauses, where in the code, the exact change, the risks, and the test that proves it. Design items say "needs pictures first". → tools/design/plans/helper-plans-1.md, branch plans/helper-1.
- H6  Phone performance hot paths. Rendering, timeline scroll and scrubbing on a mid-range phone: main-thread work per frame, layout thrash, oversized canvases, and work that could move to a worker or be cached. Top 10 with measured-in-code reasoning and the smallest fix for each. → tools/design/hunts/phone-perf.md, branch hunt/phone-perf.
- T5  Tutorials 17–20: Work with friends (Labs, how to invite and join), Templates, Elements, keyframe easing (the curve editor). → tutorials-drafts.
- P2  Plans for the NEXT 5 oldest open items, as in P1. → tools/design/plans/helper-plans-2.md, branch plans/helper-2.
- H7  Dead code and duplicate logic inventory, report only: functions never called, CSS selectors that match nothing, and duplicated helpers. Rank by risk of removal. → tools/design/hunts/dead-code.md, branch hunt/dead-code.

ADDED 7 Oct 02:50 by the PM (the first list is done; well done). Same rules. Highest value first:
- P3  Ready-to-build plans for the NEXT 5 oldest open REQUESTS items in Ezra's own words after P2's (#482, #508, #619, #663, #676), in the same format. → tools/design/plans/helper-plans-3.md, branch plans/helper-3.
- D1  Beginner-trap design options: one per trap, from INBOX's 02:25 and 05:05 blocks (Export hidden after the first import on a phone; the add row hidden while a clip is selected; no grab feedback on iPhone; the S key stretches when the playhead is off the clip; the "does nothing here" badge swallowing the tap; Shadow only turning a full-frame clip black; songs landing at the playhead). For EACH: 2–3 concrete options as small static HTML mockups at 380 px, using the app's real tokens and colours from styles.css, plus one recommended, why, and the code it would touch. Mockups only, no app code. → tools/design/traps/<trap>.html plus tools/design/traps/README.md, branch design/beginner-traps.
- R1  "As much choice as possible" (Ezra's words, #966): the 25 most useful effects, filters, transitions and sound effects that [another app] and [another app] users expect and FreeMotion lacks. Check js/fx-registry.js, js/compositor.js and the sound library first so nothing listed already exists. For each: what it does, how it would fit the compositor's existing effect shape (params, preview/export parity), and its rough size. Rank by value to a beginner. → tools/design/research/missing-effects.md, branch research/missing-effects.
- H8  Robustness review of opening untrusted project files, backups, templates and elements (js/storage.js import paths and sanitisers): fields dropped or passed through unchecked, huge or deep JSON, wrong types, IndexedDB quota failures. Severity-ranked, each with the smallest fix and a test idea. → tools/design/hunts/import-robustness.md, branch hunt/import-robustness.
- D2  A home for the 20 tutorials: Home already has a Tutorials tab with a placeholder (js/home.js ~2601). Propose 2–3 layouts as static HTML mockups at 380 px and 1280 px (cards, step-by-step viewer, search), with how they'd load the Markdown (no build step, vanilla JS), plus one recommended. → tools/design/tutorials-tab/, branch design/tutorials-tab.
- P4  Plans for the 5 oldest items after P3. → tools/design/plans/helper-plans-4.md, branch plans/helper-4.

ADDED 7 Oct 04:00 by the PM. Your QF fixes were right, thank you. QUALITY RULE still applies. Highest value first:
- H12  #1085, measured properly: you can run the suite in your container, so do it while sampling each renderer's /proc/<pid>/status VmData AND VmRSS after every test (per-test deltas, with a forced GC where you can). Name the 20 tests that reserve the most VmData and never give it back, and say what each allocates (file:line). That is the real #1085 question, because Linux Chrome refuses at an 8 GB VmData ulimit, and Ezra's new laptop runs Linux tests. → tools/design/hunts/1085-vmdata.md, branch hunt/1085-vmdata.
- H11  Make the suite faster WITHOUT weakening any proof. From a measured run, list the 30 slowest tests with seconds each, and for each the safe speed-up: shorter fake clocks, smaller fixtures, shared setup, waits that poll instead of sleeping. Never drop an assertion. Estimate the total saving; one pass is ~45-50 min today. → tools/design/hunts/suite-speed.md, branch hunt/suite-speed.
- H9  Read-only second opinion on Simple mode (#980), which is in progress on branches 980-phase2, 980-p22, 980-p22-trayb2 and fu-lock-r5. Look for bugs, phone-width (380 px) layout risks, and anything that could change the ORIGINAL Full editor (Ezra's hard rule: the Full editor must not change in design or function). Severity-ranked, file:line. Do not suggest redesigns. → tools/design/hunts/simple-mode-review.md, branch hunt/simple-mode-review.
- P5  Plans for the next 5 oldest open items in his words after P4's. → tools/design/plans/helper-plans-5.md, branch plans/helper-5.
- R2  How [another app] and [another app] handle the same 7 beginner traps D1 covers (web research plus screenshots described in words). Which of D1's options matches what users already know? → tools/design/research/trap-conventions.md, branch research/trap-conventions.
- P6  Plans for the 5 after P5. → plans/helper-6.

ADDED 7 Oct 07:30 by the PM. Same rules and QUALITY RULE. Highest value first:
- H16  Independent check of ChatGPT's 7 finished fixes on branch chatgpt/1059-detect-speech-fallback, a linear chain on v17.23: #1013 empty AAC (2ea47a00), #1014 panorama (9cec73a1), #1015 guest reconnect clash (d8fa4fbb), #1016 keyboard numeric (8c813c78), #1040 missing transform (ba154a37), #1041 nested styled groups (a22dbc46), #1059 detect speech (13e5b1ea).
  - For each: review the diff for correctness and side effects.
  - Run its focused test in your container (tests/run.html?only=<name>): show it FAILS with the fix reverted and PASSES with it.
  - #1015 and #1016 never passed their gate on ChatGPT's machine ("could not bootstrap the app frame"). Find out whether that is the test or the fix.
  - Verdict per commit: land / land-after-fix (exact fix) / drop.
  → tools/design/hunts/chatgpt-chain-review.md, branch hunt/chatgpt-chain-review.
- H13  Independent pre-check of v17.24 before the laptop ships it: in your container, run the full suite at 1280 and at --width 380 on branch release/v17.24. Report the totals, every red with its first error line, and the NOT RUN HERE list. Say which reds are your container's limits (e.g. test 1926's real MP4 export) and which are real. → tools/design/hunts/v1724-precheck.md, branch hunt/v1724-precheck.
- D4  Ezra's request #1084: on a phone, the Add menu should grow out of where you tapped. In the empty project it pulses out in a circle from the finger; mid-edit, the "Tap to add a layer" row stretches up and down into the menu; plus a Settings toggle to switch back to the old slide-up. Build STANDALONE prototypes in plain HTML/CSS/JS (no app code), each at 380 px, using the app's colours, so the PM can screen-record them for him:
  - (a) circle reveal from the tap point, at 260 ms and at 340 ms;
  - (b) the row expanding into the sheet;
  - (c) today's slide-up, for comparison;
  - each with its closing (reverse) animation and a prefers-reduced-motion fallback.
  → tools/design/1084-add-anim/, branch design/1084-add-anim.
- H15  Ready-to-build plans for the Work-with-friends privacy fixes from H4: F1 (notes sync), F2 ("viewer can only watch"), F4 (address wording) and F5 (pixel cap). For F1 and F2, write BOTH options (Ezra hasn't chosen yet) with the code changes and tests for each. → tools/design/plans/collab-privacy.md, branch plans/collab-privacy.
- P7  Plans for the 5 oldest open items after P6. → plans/helper-7.


ADDED 7 Oct 07:55 by the PM (now running on Ezra's Windows laptop). H16, D4 and H15 arrived, thank you; the PM checks them after the v17.24 ship lands. Same rules and QUALITY RULE. If H13 or P7 is still open, finish those first. Highest value first:
- H17  #1097, the laptop's blocker: ~80 real-finger tests report NOT RUN HERE on Linux, so the laptop cannot ship ANY app change. Your container is Linux, so you can actually try it. The cause is written in tests/_platform.py:177-194 (REAL_TOUCH_VIA_EMULATION): on Linux headless Chrome, ANY Emulation.setTouchEmulationEnabled(false) leaves the page with no mouse, so tests/_cdp.py refuses every touch step. Leads, in order: (1) keep touch emulation ON for the whole real-touch test and restore mouse behaviour with Emulation.setEmulatedMedia features (hover, any-hover, pointer, any-pointer) re-applied after each touch batch; (2) a separate CDP target/page per touch test; (3) Input.dispatchTouchEvent without emulation plus an in-page shim for maxTouchPoints/ontouchstart/pointer:coarse during the gesture only. For each lead: run the real-touch tests (tests.js realInput924 and the tests/_rt*.py drivers) in your container at 1280 and 380 and report pass/fail per test, AND show the MOUSE tests that follow them still pass. Deliver a report plus a proposed patch as a .patch file on your branch (never applied to main). → tools/design/hunts/1097-linux-touch.md, branch hunt/1097-linux-touch.
- H18  H11 said the biggest suite lever is running the 1280 and 380 passes in parallel. A ship is ~100 min of two serial passes today. Write a ready-to-build plan for tools/ship.sh: separate ports, Chrome profile dirs and result files; how every existing gate that reads the results or the log keeps working; what happens when one pass fails while the other runs; the memory budget (each test page reserves up to ~7.6 GB VmData but ~1.6 GB RSS; the laptop's WSL has 7.7 GB RAM and 16 CPUs). Then MEASURE it in your container: two passes at once vs one after the other, wall-clock, and whether any test goes red only in the parallel run (name them; the 921 collab tests are timing-sensitive). → tools/design/hunts/parallel-passes.md, branch hunt/parallel-passes.
- H19  #1095, a real phone memory leak: after picking from the effects browser, ~335 full-size 1080x1920 canvases stay alive (~2.2 GB), measured on the Mac after test 'every tile in the browser picks instead of applying'. Find what holds them (fx browser tiles, previews, js/fx-thumbs.js caches, compositor scratch _tiA/_tiB/_thA/_thB/_wpPool), with file:line. Write the smallest fix and a test that FAILS first (count live canvases or their pixel area before and after browsing). Measure in your container with a heap snapshot or performance.measureUserAgentSpecificMemory if you can. → tools/design/hunts/1095-fx-browser-leak.md, branch hunt/1095-fx-browser-leak.
- H20  Ready-to-build plan for your own H8 import-robustness findings (100 layers x 20 glows froze the tab >60 s; 200 fonts accepted; `project` as an array accepted; `project: "x"` gives an empty project). For each entry path (shared project, backup, template, element, Work-with-friends): the exact caps (layers, effects per layer, keyframes, path points, fonts) with numbers chosen from what a real project uses, the plain-words refusal message, the shape checks in the sanitiser (refuse bad shapes, keep plain fields: never drop an unknown plain field), and the test for each that fails first. → tools/design/plans/import-caps.md, branch plans/import-caps.
- R3  From your R1 list (research/missing-effects), take the 10 most valuable for a beginner and write each as a build-ready spec: params with ranges and defaults, where it slots into js/fx-registry.js and js/compositor.js (the existing effect shape), how preview and export stay identical, the byte-identical-default rule for existing projects, and the test. Ezra wants "as much choice as possible". → tools/design/research/effect-specs.md, branch research/effect-specs.
- P8  Plans for the 5 oldest open items after P7's, same format. → plans/helper-8.

ADDED 7 Oct 14:00 by the PM. H13, H17, H18 and H19 arrived, thank you: H17's lead 2 is what the builder is now building (#1097, branch 1097-touch-pages), and your 4 diamond-hold reds turned out to be the harness (Linux headless Chrome always sends a click at touchend, a phone never does after a hold). Same rules and QUALITY RULE. In this order:
- QF4  The PM checked H16, H12, H11, H9, H15, P7, P8, H20 and R3 (read-only, against v17.24). All nine are FIX: useful, with specific errors. Apply tools/design/helper/fixes/batch3-fixes.md (on this branch) to each report on its own branch, then add one DONE line `QF4-<ID>` each. The worst errors, so you see the pattern: H20 put caps in the sanitiser that UNDO runs (history.js:71), which would cut a saved project on the first undo; H15 called F2 "a one-word fix", but Leave and Home "Keep as my own copy" keep a full copy whatever roExport says; P8's backup key fm.proj.<id>.unreadable sits under the fm.proj. prefix that five scanners read as a project; P7's splice(indexOf(L)) deletes the wrong layer after redo; R3's transitions read layer.start/duration, which are fake on a group proxy (compositor.js:18519); H12 named the wrong 1080x1920 tests. QUALITY RULE addition: before saying where a fix goes, trace EVERY caller of that function (open, import, undo, collab), not just the one you came from.
- H19b  Finish H19 (#1095): sweep all 12 effects-browser categories on unpatched main and patched; name what holds the remaining 13 canvases (file:line); prove your trim test by mutation (patch reverted → red, patch on → green, at 1280 and 380). Add the result to hunt/1095-fx-browser-leak.
- D5  Ezra must SEE #1084's animation options, and he reads on his phone. Record your three D4 prototypes (a circle reveal 260 and 340 ms, b row expands, c today's slide-up) at 380x760 as short looping GIFs (open + close, real speed, ≤ 4 MB each; frames from headless Chromium + ffmpeg or PIL), plus one side-by-side GIF of all three. → tools/design/1084-add-anim/gifs/ on design/1084-add-anim.
- D6  #545 needs before/after pictures for the PM's NEW finding (makeThumb renders the whole project at full size on every import and every ~12 s autosave, js/storage.js:2133-2161 / :2210-2229). Render the project-card thumbnail the old way and at card size (a ~360 px canvas; renderScene already scales by canvas.width / P.width, compositor.js:18745-18748) for 4 projects: a big photo, a video frame, small text, and 10 glows. Side-by-side PNGs at the size the card shows, plus timing per render. Pictures and numbers only, no app code. → tools/design/thumb-scale/, branch design/thumb-scale.
- H23  Ready-to-build plan for the PM's NEW collab finding: SCHEMA_FP hashes key, type, default, legacy, min, max and keyframable but NOT a segment's `options` (js/collab-core.js:226-228), while the sanitiser drops values not in options (js/storage.js:1392-1397), so two builds that differ by one appended option join one session and the older strips the newer's choice. Give the exact change, the SCHEMA_REV bump, the test that fails first, and list every segment param whose options list has grown since SCHEMA_REV 1 (git log -S on js/compositor.js) to say whether any released versions already disagree. → tools/design/plans/fp-options.md, branch plans/fp-options.
- H25  Audit of the "built out — waiting on him" bucket: run tools/next.sh in your container on main and, for EVERY entry it lists under that heading, check that the built half really exists in main (file:line or commit), and quote the exact one thing it waits for from Ezra. Five of 35 parked entries had nothing built behind them last time. Table: number | waits for | built half found? (evidence) | verdict (truly waiting / nothing built / already answered). → tools/design/hunts/parked-audit.md, branch hunt/parked-audit.
- P9  Plans for the 5 oldest open items after P8's, same format, and from now on trace every caller as above. → plans/helper-9.

ADDED 7 Oct 15:00 by the PM. QF4, D5, D6, H23, H25 and P9 arrived, fast and with callers traced. Thank you; the PM will spot-check H23 and H25. Same rules and QUALITY RULE. H19b is still open: do it first. Then, highest value first:
- H31  Integrity check of the builder's rebase of Simple mode (#980) onto v17.24. It re-applied each old branch's tip-to-tip diff 3-way onto the previous one, without merging history: fu-lock-r5 → fu-lock-r6 (c6bac13b), 980-s12 → 980-s12-r2 (9b4197ce), 980-phase1 → 980-phase1-r2 (2ef57028), 980-p21 → 980-p21-r2 (9c32adc3), 980-p22 → 980-p22-r2 (4e433adb). For each pair, compare the OLD branch's own diff (against its own parent in that chain) with the NEW branch's diff (against its new parent), hunk by hunk, and list every hunk that was dropped, duplicated or changed, other than the conflicts it reported (the tests.js appends and the _cdp.py `media`/`touch_base` line). A silent dropped hunk is the risk. Read-only; no runs needed. → tools/design/hunts/980-rebase-check.md, branch hunt/980-rebase-check.
- H27  From your P9: ready-to-build PATCHES (as .patch files on your branch, never applied to main) plus a test for each that FAILS first, for the leaks you reproduced: #1009 (decoded 1024 px fills surviving project switches), #1010 (67 MB per call, 2 buffers) and #1011 (a VideoFrame and the encoder leak when encode throws; also encodeAudio and aacPriming). Trace every caller before choosing where the fix goes. Show each test red on main and green with its patch, at 1280 and 380. → hunt/p9-leak-patches.
- R4  Ten MORE effect specs for "as much choice as possible" (#966), using your corrected R3 method: no duplicates of existing effects or presets (search the registry, EFFECT_PRESETS, the text Animate presets); moving effects draw through moverSource; the group/split clock (_clipStart/_clipDuration, splitOf); a visible default (the 482 default-visibility test); SCHEMA_REV + SCHEMA_FP (and options, after H23). Favour what [another app] and [another app] beginners reach for. → tools/design/research/effect-specs-2.md, branch research/effect-specs-2.
- D7  For the Tutorials tab (D2, layout A recommended, not yet picked by Ezra): a working static prototype of your proposed 60-line Markdown renderer (textContent only, never innerHTML; strips the <!-- --> citations and the ### Verification tables) rendering all 20 tutorials from tutorials-drafts in the A layout at 380 and 1280, plus a test page that checks every tutorial renders with no leftover markup. Prototype only, in tools/design/tutorials-tab/proto/, branch design/tutorials-tab.
- P10  Plans for the 5 oldest open items after P9's, callers traced. → plans/helper-10.

ADDED 7 Oct 15:30 by the PM. DO THIS FIRST, before H19b (Ezra is waiting on it):
- D4b  Ezra picked #1084: option a (the circle from the finger) when the project is empty, and option b (the "Tap to add a layer" row stretches into the menu) mid-edit. His words: "the preview u sent is buggy and needs work for b". Re-draw b-row-expands.html on design/1084-add-anim and fix what the PM measured frame by frame in your b GIF:
  (1) the menu content flickers: half-visible at 240 ms, gone at 270-300 ms, snaps in at 330 ms; close does the same at 1200 → 1230 ms;
  (2) the timeline behind smears and ghosts during the stretch (the Title clip shows doubled at ~180 ms): never put a blur filter on moving content, use a plain dim scrim;
  (3) the row fades out by ~150 ms, so nothing links it to the menu: the row ITSELF must be the growing shape. Start from the row's own rect and move an OPAQUE panel's top and bottom edges outward (clip-path inset(rowTop 0 rowBottom 0) → inset(0)), with the row's dashed border/glow riding the moving edge;
  (4) the content fades in ONCE over the last ~40% and fades out FIRST on close, on the same curve both ways, with no opacity toggling;
  (5) record it so no frames are merged: a GIF with every frame 30 ms AND an MP4 (or WebM) at 60 fps, at 300 ms and 380 ms, plus a slow-motion copy (4x).
  Then check every frame yourself (make a contact sheet) before pushing, and reply with what changed. a needs no rework.

ADDED 7 Oct 18:50 by the PM. H31, H19b, H27, R4, D7 and P10 arrived, with mutation proofs, thank you. main is now v17.25 (2e3fd7a9). Same rules and QUALITY RULE (trace every caller). Do these in order, without stopping between items:
- H33  Pre-check Simple mode before the laptop ships it step by step (about 2 h a step): in your container, run the full suite at 1280 and at --width 380 on ssh/980-p22-r3 (the tip of the r3 chain: fu-lock-r7 → 980-s12-r3 → 980-phase1-r3 → 980-p21-r3 → 980-p22-r3). Report totals, every red with its first error line, and for each red whether it is also red on main 2e3fd7a9 (your container) or new on the branch. Name your container's own limits (AAC, QR, real MP4 export) and leave them out. Save results per slice as you go, as you did for H13. → tools/design/hunts/980-r3-precheck.md, branch hunt/980-r3-precheck.
- T6  Walk tutorials 01-10 (branch tutorials-drafts) IN THE REAL APP at 380 px on main v17.25: do every step as written, with real taps where the step is a tap (tests/_cdp.py has real touch), and save a screenshot after each step. Table per tutorial: step | did it work as written? | what you saw instead | the exact replacement text. Change nothing in the tutorials yourself; report only. → tools/design/tutorials/walk-01-10.md + shots/, branch tutorials-walk.
- T7  The same for tutorials 11-20. → tools/design/tutorials/walk-11-20.md, branch tutorials-walk.
- H36  Ezra's questions on one phone page: regenerate tools/unblock/unblock.html (on main; read it first, keep its look and its "copy all my answers" button) from `tools/asks.sh` on main, which lists 40 open asks. Plain words, one card per ask, the recommended option pre-selected, the phone checks grouped as "try this on your phone", and a single "accept every recommendation" button at the top. Never use innerHTML for any text taken from REQUESTS.md. → branch unblock/refresh (do not publish it anywhere; the PM shows it to Ezra).
- P11  Plans for the 5 oldest open items after P10's, callers traced. → plans/helper-11.

ADDED 7 Oct 23:10 by the PM. H33, P11, T6 and T7 arrived, thank you. Same rules and QUALITY RULE (trace every caller). Keep your turn alive through long runs (short polls, never one long wait), and go straight through these in order:
- T8  Apply your own T6/T7 walk findings to the tutorials on tutorials-drafts: every step you marked "wrong as written" gets your replacement text (e.g. 13 step 5, the eraser; 17 step 7 and 18 step 1, the missing lines). Re-walk ONLY the changed steps in the real app at 380 and save one screenshot per changed step. Leave the "On a computer" paragraphs and the steps you could not walk (17 steps 5-6 need a second device; MP4 export) untouched, but mark each in the file with an HTML comment `<!-- not walked: why -->`. → tutorials-drafts, plus a short change list in tools/design/tutorials/walk-fixes.md.
- H37  Your H33 found two 690 tests that hung in your container on the Simple r3 tip. Run each of them ALONE on main (2e3fd7a9 or newer) and on 980-p22-r3, at 1280 and 380: does it hang on main too (a container limit), or only on the branch (a real Simple regression the laptop will hit)? Name the step it stops on, using its window.__fmStep marker. → add a section to tools/design/hunts/980-r3-precheck.md on hunt/980-r3-precheck.
- H39  Your R4 found that the "482: every effect does something visible at its own defaults" test never visits CANVAS_FX (the movers), so a new moving effect with a do-nothing default would pass it. Write a ready-to-build plan to extend that test to CANVAS_FX: how to drive a mover's kernel at its defaults (it needs t and a layer), what "visible" means for a mover (pixels differ from the un-moved frame at some t in its cycle), which existing movers would fail today (list them, measured in your container), and a .patch with the test change that is red on any such mover. → tools/design/plans/482-canvasfx-defaults.md, branch plans/482-canvasfx.
- H40  The _cfPool leak (H19b) was a module-level pool that grows and never trims. Audit EVERY module-level cache/pool/array/Map in js/ for the same shape: what it holds, what makes it grow (with file:line), whether anything ever trims or clears it, and a rough size per hour of real phone editing. Rank by risk to a phone. For the top 5, give the smallest trim and a test that fails first. → tools/design/hunts/pool-audit.md, branch hunt/pool-audit.
- P12  Plans for the 5 oldest open items after P11's, callers traced. → plans/helper-12.

ADDED 8 Oct 00:00 by the PM. Do this right after the item you are on now (before H37):
- H41  Test pollution census. Tonight the laptop's ship was refused 5 times, mostly by tests that INHERIT state an earlier test left behind: FM.time left past the clips ("a vertical swipe that starts ON a clip scrolls the timeline"), #tl-inner left sized for an old scene ("the timeline sizes its scroll range from itself, not from the window"), shapes left in the scene (the "queue 277 + 390" sheet preview and the Presets card tests). Each took ~2 h to find. In your container, on main (newest), add a TEMPORARY after-each hook in your scratch copy of tests/run.html or tests.js (never pushed to main) that records after every test: FM.time, the timeline zoom, project duration, selected layer ids, any open sheet/panel/menu, #tl-inner's width vs what a rebuild gives, and the scene's layer count vs before. Run the full suite at 1280 and 380 and list every test that leaves any of these different from what it found, with the value it left. Rank by how many later tests could be affected. Then propose the structural fix as a .patch: either the runner resets these between tests, or it extends the existing sceneLeaks report to them. Show the patch turns tonight's three reds green when run after their polluters, with a slice that reproduces each. → tools/design/hunts/test-pollution.md, branch hunt/test-pollution.

ADDED 8 Oct 03:00 by the PM. T8, H41, H37, H39, H40 and P12 arrived, thank you; the polluter names in H41 are exactly what the builder needed. Same rules and QUALITY RULE. Keep your turn alive with short polls. In order:
- H47  Your H41 found four tests (#254, #373, #276, #487) that leave #tl-inner's scroll width stale. Is that only test hygiene, or can a USER hit it? For each, find the exact app call that changed duration, zoom or layers without the timeline being resized (file:line), then try to reach the same state through the real UI at 380 px (taps only, no FM.* calls). If a user can end up with a timeline that scrolls too far or not far enough, write it as a bug with a red-first test and the smallest app fix (as a .patch). → tools/design/hunts/stale-timeline-width.md, branch hunt/stale-timeline-width.
- H42  Run the whole suite at 1280 and 380 WITH your H41 stateLeaks patch applied (in your scratch copy) and report: no new reds versus main (list any), and the full stateLeaks list, grouped by kind (time, zoom, duration, selection, open panels, Home, #tl-inner) and ranked by how many later tests each polluter touches. → add to tools/design/hunts/test-pollution.md on hunt/test-pollution.
- H43  The 11 scratch pools your H40 patch 2 does not cover: measure each (bytes held after a realistic phone session: 10 minutes of browsing effects, editing, one export), patch the ones over 20 MB with a red-first test, and list the rest with their size. → add to tools/design/hunts/pool-audit.md on hunt/pool-audit.
- H44  `_prevFiles`: measure its RAM cost after importing 20 phone clips and switching projects 5 times, and say whether it needs a cap. → same file.
- P13  Plans for the 5 oldest open items after P12's, callers traced. → plans/helper-13.

ADDED 8 Oct 05:50 by the PM, for when P13 is done. Same rules and QUALITY RULE; keep your turn alive with short polls. If you hit your weekly usage limit, stop cleanly with everything pushed; the PM resumes you after 11:00 AWST. In order:
- H49  When main moves to v17.26 (the phone "?" button removed, #1065), check it in your container at 380 and 1280: on a phone, Help is still reachable (Settings > Keyboard shortcuts opens the same Help sheet) and nothing in the phone top bar overlaps or leaves a gap; on PC the "?" (#btn-help) is still there and opens the shortcuts. Screenshots of both bars. Report only. → tools/design/hunts/1065-check.md, branch hunt/1065-check.
- T9  Simple mode (#980) is coming in five releases from the laptop (branches fu-lock-r7 → 980-s12-r3 → 980-phase1-r3 → 980-p21-r3 → 980-p22-r3). Draft 4 beginner tutorials FOR SIMPLE MODE from the tip branch 980-p22-r3, in the same format as tutorials 01-20 (numbered steps, a Tip, "If it doesn't work", a verification table with file:line), and walk each one in the real app at 380 on that branch with a screenshot per step: (1) switching to Simple and back; (2) making a first video in Simple; (3) trimming and splitting in Simple; (4) adding text and music in Simple. → tutorials-drafts, in tutorials/simple/.
- H50  Android vs iPhone differences the app depends on: list every feature that relies on something that differs between Android Chrome and iOS Safari (vibrate, the share sheet and file save, file pickers and the formats they hand over, long press and context menus, WebCodecs AAC/H.264 encode, BarcodeDetector, fullscreen, wake lock, storage persistence and quota), with file:line, what each platform does, and whether the app has a working fallback. Rank by risk to an Android user. → tools/design/hunts/android-vs-ios.md, branch hunt/android-vs-ios.
- R5  What beginners coming from [another app] look for first in a "simple" editor that Simple mode (980-p22-r3) does not yet have: the 10 most useful gaps, each with how [another app] does it, whether FreeMotion's Full editor already has it (so Simple could just expose it), and a rough size. → tools/design/research/simple-gaps.md, branch research/simple-gaps.
- P14  Plans for the 5 oldest open items after P13's, callers traced. → plans/helper-14.

ADDED 8 Oct 06:40 by the PM. NOTE: QF4, H19b, D5 and D6 are ALREADY DONE (your DONE lines QF4-H16 … QF4-R3, H19b, D5 and D6 are on helper/done); do not redo them. Read DONE.md's first column for the IDs, not a regex over the backlog. Same rules and QUALITY RULE; keep your turn alive with short polls; if your weekly limit comes, push first (it resets 11:00 AWST). In order:
- H51  The memory patch stack. Apply ALL your memory patches together on a scratch branch off main (newest): H19b (_cfPool trim), H27 (#1009, #1010, #1011), H40 (five trims), H43 (_adjFcPool, _fcPool), H44 (_prevFiles held weakly). Resolve conflicts between them (several touch js/compositor.js), run the full suite at 1280 and 380, list every red versus main, and measure the combined saving on one realistic phone session at 380 (10 minutes of effects browsing and editing, 20 imported clips, one export; VmData, RSS and the canvas count before and after). Deliver the stack as one ordered set of .patch files that apply cleanly to main in that order. → tools/design/hunts/memory-stack.md + patches/, branch hunt/memory-stack.
- R6  Your R5 found "there is no music library". For a local-only app with no server: find 30+ genuinely free-to-use music tracks (CC0 or similarly no-attribution licences ONLY; quote each licence and its source URL) across moods a beginner wants (upbeat, chill, cinematic, vlog, lo-fi), with length and file size as compressed audio, and propose how few MB a starter pack could be and how the app could offer more tracks as an optional download. List nothing you can't verify the licence of. → tools/design/research/music-library.md, branch research/music-library.
- T10  Four more Simple-mode tutorials from 980-p22-r3, same format and walk at 380 as T9: (5) adding an effect in Simple; (6) changing speed; (7) exporting from Simple; (8) when to switch to the Full editor. → tutorials-drafts, tutorials/simple/.
- P15  Plans for the 5 oldest open items after P14's, callers traced. → plans/helper-15.

ADDED 8 Oct 07:00 by the PM, at the builder's request. TOP PRIORITY: pause H51 at a clean point (push what you have) and do this first.
- H52  The intermittent census. Overnight the laptop's ship was refused NINE times, each time by ONE new test that is red in a full pass but green alone (timing or inherited-state assumptions that hold on the Mac): "the vertical swipe…", "947 a real press in the middle of the ripple", "the timeline sizes its scroll range…", "921 S6 … live reconnect kept running", "699 a swipe that starts on a trim grip", "981 … double-tap window (300 ms)", "921 S4 splash.mp4 … the frame drawn from it is blank", and the 1065 PC row. All eight are fixed in v17.26. Find the NEXT ones in one go instead of one per 2-hour ship.
  1. Wait until main shows v17.26 (`git ls-remote origin refs/heads/main`, or the live page's version label). Use that main, not an older one, or tonight's eight come back.
  2. At 1280 and at --width 380, run: one normal full pass; one full pass with the whole page CPU-throttled 2x (Emulation.setCPUThrottlingRate 2 for the run; this shakes out tests that assume fast timing); one full pass with a background CPU load (e.g. `stress-ng --cpu N` or busy loops on half your cores). Use your sliced, progress-file method, and skip your known container hangs by name.
  3. Every test that is red in ANY of those passes: run it alone 3 times on the same tree. Red in a pass but green alone = an INTERMITTENT. Record its message, which passes it went red in, and your best one-line guess at the assumption (time read after an await, a fixed settle wait, inherited state, same-instant input events, …).
  4. Mark which ones are probably container-only (software GL, no H.264, Chromium 141) versus timing assumptions any slower or faster machine would hit.
  → tools/design/hunts/intermittents.md (a table: test | width | passes red | alone 3/3 | message | likely assumption | container-only?), branch hunt/intermittents. Push partial results after each pass so the builder can start early.

ADDED 8 Oct 17:45 by the PM. H52 was good work: the builder has its three findings logged. Same rules and QUALITY RULE. Keep your turn alive with short polls; if your weekly limit comes, push first. NEVER push to main. NEVER force-push. Your force-push to hunt/memory-stack was rightly blocked: when a branch needs replacing, push to a NEW name (e.g. hunt/memory-stack-2) and say so in DONE. Order after H51: S1, H53, H54, H55, then T10, P15, then H56.
- S1  Simple mode release 2.3 (speed, sound and replacing), written in full. BUILD-PLAN-PHASE2.md §5 has anchors only. Write its full code hunks and tests in the same format as §3/§4 (releases 2.1/2.2), on a scratch branch off 980-p22-r3, the tip of the Simple chain.
      Rehearse it:
      - every new test fails before and passes after, at 1280 and 380;
      - all existing Simple tests stay green;
      - the Full editor is unchanged in look and behaviour (DESIGN §0.4, his rule).
      List every point where §5 was ambiguous and what you chose.
      This is the biggest lever on his Simple-mode date, because releases 2.3–2.6 are the only Simple code not yet written.
      → tools/design/plans/simple-mode/BUILD-PLAN-PHASE2-2.3.md on branch plans/simple-2.3, plus the code on branch hunt/simple-2.3.
- H53  Glow Scan's false "changes nothing". It reproduced ALONE in your container (H52).
      - Find why `noopTimes` (js/fx-thumbs.js: NOOP_SPREAD plus FM.fxNoopMoments) misses a Glow Scan with {pause:5} on a 10 s clip.
      - Write the fix: either Glow Scan supplies its sweep moments through FM.fxNoopMoments, or a time-dependent effect with a pause answers "unknown" and never gives a no-op verdict.
      - Make the 482 6.7 test deterministic: it must fail with the fix reverted.
      - Strength 0 must still be called a no-op.
      → patch on hunt/glowscan-noop, notes in tools/design/hunts/glowscan-noop.md.
- H54  glide #715. The release velocity is the last pointer sample, so under 2x throttle a flick that stalls just before release does not glide.
      - Fix: take the velocity over the last ~100 ms, ignoring a trailing zero-movement sample.
      - Keep "a parked pointer does not fling" and "fine mode never glides" true.
      - The test must fail with the fix reverted at 1280, at 380 and under 2x throttle.
      → hunt/glide-velocity.
- H55  The four does-nothing CONTROL tests go red under 2x throttle (690 Spin, 482 6.7's Strength 0, 477, 794). `noopAt` gives up over NOOP_BUDGET_MS = 45, which is by design.
      - Add a test seam `FM.fxThumbs._noopBudget(ms)`, restored in `finally`.
      - Use it in those four tests only, while they check the verdict.
      - Prove three things: green under 2x throttle with the seam; red under throttle without it; no change in app behaviour (with no seam call the budget stays 45 ms).
      → hunt/noop-budget-seam.
- H56  The five order-dependent reds from H52: home push, playhead rebuild, 981 x2 and 988. Each is red in every full pass and green alone.
      - For each, find the earlier test that leaves state behind: pair [suspect predecessor, red] runs and bisect with ?after=&upto=.
      - Name the leaked state.
      - Say whether the laptop's suite could hit it too.
      → tools/design/hunts/intermittent-census/order-deps.md on hunt/intermittent-census.

ADDED 9 Oct 02:50 by the PM. Excellent batch: S1 especially. The builder has all of it. Same rules and QUALITY RULE. Keep your turn alive with short polls; push as you go; never push to main; never force-push. In order:
- S4  Fix the four Simple-mode bugs your T10 walk found on 980-p22-r3, before 2.1/2.2 ship:
      (a) typing 1 in Speed makes a 10-minute clip;
      (b) the ✦ badge ignores effects;
      (c) Simple's back arrow leaves the project (say what it should do per DESIGN.md, and quote the line);
      (d) a slow swipe on a panel button raises a "Reset" menu.
      Each gets a red-first test at 1280 and 380 and a mutation that is caught. Full must be unchanged (DESIGN §0.4).
      Say which release (1.3 / 2.1 / 2.2) each fix belongs to.
      → hunt/simple-t10-fixes (one commit per bug, based on 980-p22-r3), notes in tools/design/hunts/simple-t10-fixes.md.
- S5  Your A1 question as pictures for Ezra: a video clip's tray has 13 tools, so on PC it goes back to one scrolling row.
      - Render each option from your S1 doc in the real app at 1280x800 AND 1024x600, on a video clip with the tray open.
      - Mark one "(recommended)".
      - Put each screenshot plus a one-line caption in tools/design/plans/simple-mode/a1-options/ on plans/simple-2.3, and a sheet.jpg (all options side by side, under 3x as tall as wide) for his phone.
- S2  Release 2.4 (riders, couplings and crossfades), written in full on top of hunt/simple-2.3. Same method as S1: BUILD-PLAN-PHASE2.md §6 anchors → full hunks and tests; red before, green after at 1280 and 380; the Simple slice stays green; mutations caught; Full unchanged. List every point where the plan was ambiguous.
      → plans/simple-2.4 + hunt/simple-2.4.
- S3  Release 2.5 (drags), the same way, on top of S2. Drags need real touch, so say plainly which tests only the laptop's finger pass can run, and write them so they report NOT RUN in your container rather than passing.
      → plans/simple-2.5 + hunt/simple-2.5.
- H57  Your H51 memory stack, rebased onto the newest main (v17.29 or later).
      - Re-measure the phone session (renderer RSS, VmData, canvases) twice per tree, not once.
      - Order the 14 patches into 3 landable groups, lowest risk first, each with its own tests.
      → hunt/memory-stack-2 (a NEW branch name).
- P16  Plans for the 5 oldest open items after P15's, callers traced. → plans/helper-16.

ADDED 9 Oct 10:20 by the PM. Superb run: S2, S3, S4, S5, H57 and P16 all landed, and Ezra has your A1 sheet. Same rules and QUALITY RULE. Keep your turn alive with short polls; push as you go; never push to main; never force-push (use new branch names). In order:
- S7  Finish 2.4. Your S2 left 11 sub-rules not built (listed in plans/simple-2.4). Build each on top of hunt/simple-2.4 with a red-first test at 1280 and 380 and a caught mutation, or write down why it must wait (and for whom).
      → hunt/simple-2.4b (new branch), with the plan updated on plans/simple-2.4.
- S8  Close 2.5's gaps:
      (a) grips for non-main clips, if DESIGN.md says they get them (quote the line either way);
      (b) tests for brakes 3 and 4 of the edge-scroll copy;
      (c) the click-swallow-after-drag mutation that survives on a mouse: write the finger-pass version, so the laptop's real-touch pass catches it (it reports NOT RUN in your container).
      → hunt/simple-2.5b.
- S6  Release 2.6, "the live session, finished" (BUILD-PLAN-PHASE2 §8), written in full on top of 2.5 (S8's branch if it is done), the same way as S1–S3. Collab tests must use the fake network (withFakeNet921), never a real one.
      → plans/simple-2.6 + hunt/simple-2.6.
- S9  Option E from your A1 sheet (one "Audio" tool: Speed, Volume, Reverse, Take sound out; two rows on PC), built properly on top of hunt/simple-2.3 as its own commit with tests at 1280x800, 1024x600 and 380, so it can land the moment Ezra picks E.
      - Fix the 2 px cut of "Take sound out" at 1280 in the open Audio row.
      - Do NOT merge it into the other branches.
      → hunt/simple-a1-e.
- R7  A beginner's walk of the WHOLE Simple chain tip (2.5, or 2.6 if done) at 380 and at 1280, like your T10. Try to make a 30-second video from 3 clips, a title, music and a transition, without reading anything. List every place you got stuck or surprised, each with a screenshot and file:line where you can, ranked by how badly it would stop a first-time user.
      → tools/design/research/simple-walk-2.md on branch research/simple-walk-2.
- P17  Plans for the 5 oldest open items after P16's, callers traced. → plans/helper-17.

ADDED 9 Oct 13:10 by the PM. Huge run: S6–S9, R7 and P17. Your R7 walk is exactly what was needed. Same rules and QUALITY RULE. Keep your turn alive with short polls; push as you go; never push to main; never force-push (new branch names only). In order:
- S10  Fix the bugs your R7 walk found on the 2.6 tip, one commit each with a red-first test at 1280 and 380 and a caught mutation. For each, quote the DESIGN.md line that says what it should do.
      (a) The time readout is wrong after adding clips: js/spine-edit.js:1292 never calls FM.updateReadout().
      (b) The PC's first Simple screen overlaps Full's Add grid.
      (c) A long song stretches the film (34.7 s, not 30).
      (d) Music and titles land at the playhead. If DESIGN says that is right, say so and leave it.
      (e) A new project opening in Full: check it against D3 A ("opens in whichever editor this device last used"). Fix it only if it breaks D3.
      → hunt/simple-r7-fixes on top of hunt/simple-2.6.
- S11  Transitions in Simple. Your walk found none anywhere at the 2.6 tip.
      - Find where DESIGN.md and the BUILD-PLANs put clip transitions (D13 "transitions never shorten the video"; judge-buildability's step 7 "Transitions and clip animations"), and quote it.
      - Then write that release in full on top of S10's branch, the same way as S1–S6: plan text, hunks and tests red-before/green-after at 1280 and 380; the preview must equal the export at every seam where measurable; Full unchanged.
      - If DESIGN leaves a choice open, draw 2–3 options as pictures in the real app (one marked recommended) for Ezra instead of guessing.
      → plans/simple-transitions + hunt/simple-transitions.
- S12  The landing check. Rebase your whole Simple stack (2.3 → 2.4b → 2.5b → 2.6 → r7 fixes, plus simple-t10-fixes and simple-a1-e as separate commits) onto the builder's newest chain tip (980-p22-r6 or later; fetch first). Report every conflict and how you resolved it, and run the whole Simple slice at both widths.
      → hunt/simple-stack-landing. This is what the builder will take release by release.
- R8  Your R5 listed 10 gaps vs [another app]. Re-check each against the 2.6 tip plus S10/S11: closed, still open, or partly. Rank what is still open by how often a beginner hits it.
      → tools/design/research/simple-gaps-2.md on research/simple-gaps.
- T11  Four Simple tutorials for the new releases (speed and sound, crossfades, dragging clips, editing with a friend), walked at 380 on your newest Simple tip, same format as T9/T10.
      → tutorials-drafts.
- P18  Plans for the 5 oldest open items after P17's, callers traced. → plans/helper-18.

ADDED 9 Oct 16:20 by the PM. S10–S12, R8, T11 and P18 all landed, and Ezra has your transitions sheet. Your Simple code is now well ahead of what the builder can ship (it waits on the laptop's lock), so this batch is about QUALITY and LANDING COST rather than more features. Same rules and QUALITY RULE; keep your turn alive; push as you go; never push to main; never force-push. In order:
- S13  An adversarial review of your whole hunt/simple-stack-landing, one lens at a time. Write each finding down, then try to REFUTE it before fixing.
      Lenses:
      (1) Full unchanged: any line that changes Full's look or behaviour, against DESIGN §0.4;
      (2) undo/redo across every Simple command, byte for byte;
      (3) save, close, reopen: a project made in Simple reopens identical in Simple AND in Full;
      (4) collab: a Simple user and a Full user on the fake network;
      (5) phone layout at 380 and 320x568, and PC at 1024x600;
      (6) a project with 60 clips and a 10-minute song (speed of every command).
      Fix each confirmed finding with a red-first test.
      → hunt/simple-stack-landing-2 (new branch); findings in tools/design/hunts/simple-review.md.
- H59  A seconds-fast gate for the Full-unchanged lock's plants. Write tools/_fu_plantcheck.py: for every plant in tools/full-unchanged-plants.json with an "old" anchor, the anchor must occur exactly once in its file in the tree, or it exits non-zero naming the plant.
      - Include a self-test (a fake plants file with a missing anchor and a doubled anchor must both be caught).
      - Show the 3-line hook for tools/full-unchanged.sh to run it first.
      The laptop lost a whole 30-minute run to "could not plant sanitiser" today.
      → hunt/fu-plantcheck.
- S14  R8's 7 open [another app] gaps.
      - For each one INSIDE what DESIGN.md already decided (quote the line), write it in full on top of S13's branch, with tests as before.
      - For each one that is a NEW feature DESIGN never decided, do NOT build it. Write a one-page plan with 2–3 options drawn in the real app (one marked recommended), so Ezra can pick.
      → hunt/simple-gaps + plans/simple-gaps.
- T12  Two tutorials for transitions in Simple (adding a crossfade; dip to black at the end), walked at 380 on your newest tip, the same format as T9–T11. → tutorials-drafts.
- P19  Plans for the 5 oldest open items after P18's, callers traced. → plans/helper-19.

ADDED 9 Oct 18:10 by the PM. S13, S14, T12 and P19 all landed. Ezra already has 4 pictures and questions waiting, so your new S14 option sheets and #1074's question are HELD by the PM for now; do not chase them. Simple is far ahead of shipping, so this batch is Ezra's step 3 from 5 Oct: "a first-party deep audit … held to this project's own proof standard". Same rules and QUALITY RULE; keep your turn alive; push as you go; never push to main; never force-push. In order:
- AU1  A deep audit of js/timeline.js on main v17.31 (fetch main first).
      - Read every function.
      - For each suspected bug, write a repro test that is RED on main at 380 or 1280, then try to REFUTE it: is it by design per REQUESTS.md or a comment? is it the test's fault?
      - Log only what survives, each with file:line, the repro test, a one-line fix, and that fix proven (green with it, red without).
      → tools/design/hunts/audit-timeline.md + patches on hunt/audit-timeline.
- AU2  The same for js/inspector.js. → hunt/audit-inspector.
- AU3  The same for js/storage.js, with save/reopen/version-upgrade/quota paths first (his projects live there; a bug here loses work). → hunt/audit-storage.
- P20  Plans for the 5 oldest open items after P19's, callers traced. → plans/helper-20.
- P21  Plans for the next 5 after P20's. → plans/helper-21.

ADDED 9 Oct 20:50 by the PM. AU1–AU3 found real bugs (the storage ones especially), and they go to the builder tonight. The decisions you raised (the rollback/newer-effects choice, #1079, #1082) are HELD by the PM until Ezra clears his current 4 picks; do not chase them. Same rules and QUALITY RULE (repro red on main, refute before logging, each fix proven green-with/red-without at 1280 and 380). Keep your turn alive; push as you go; never push to main; never force-push. In order:
- AU4  Deep audit of js/scene.js + js/history.js (the document model and undo/redo: every command must undo byte-for-byte). → hunt/audit-scene.
- AU5  Deep audit of js/collab-core.js + js/collab-session.js on the fake network only (withFakeNet921), never a real one. Focus on lost edits, a stale copy overwriting a newer one, and a rejoin that duplicates layers. → hunt/audit-collab.
- AU6  Deep audit of js/exporter.js. Your container has no H.264/AAC, so audit by reading plus the paths that DO run (WebM/Opus where the code allows, the frame loop, cancel, the report). Say plainly what you could not run. → hunt/audit-exporter.
- AU7  Deep audit of js/mobile.js (phone gestures). Real touch is NOT RUN in your container, so write each repro as a finger test that reports NOT RUN HERE in your container (the laptop's finger pass runs it) plus a mouse-driven version where the code path allows. → hunt/audit-mobile.
- P22  Plans for the 5 oldest open items after P21's, callers traced. → plans/helper-22.

ADDED 9 Oct 22:30 by the PM. AU4–AU7 and P22 are in the builder's inbox. The decisions (the host-snapshot reload design call, and the rest) stay HELD by the PM. Your session limit is at 100%: start these when it resets, and keep pushing as you go. Same proof rules. Never push to main; never force-push. In order:
- AU8  Deep audit of js/home.js (projects list, open, duplicate, rename, delete, Select mode, import into a new project). Focus first on anything that can lose or misplace a project. → hunt/audit-home.
- AU9  Deep audit of js/app.js, first third by line count (say the line range). → hunt/audit-app-1.
- AU10 Deep audit of js/app.js, second third. → hunt/audit-app-2.
- AU11 Deep audit of js/app.js, last third. → hunt/audit-app-3.
- AU12 js/compositor.js: preview must equal export. For the 20 most-used effects, render one frame through the preview path and the export path and compare. List every effect that differs beyond its measured jitter (follow the project's tolerance-from-measurement rule), and fix what you can prove. → hunt/audit-compositor.
- P23  Plans for the 5 oldest open items after P22's, callers traced. → plans/helper-23.

ADDED 10 Oct 00:10 by the PM. AU8–AU12 and P23 are in the builder's inbox; the Glitch-fringe owner call is held. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order:
- AU13 The parts of js/app.js your AU9–AU11 said plainly were NOT read:
      - sync/play/pause (2187–2790);
      - creators, delete, paste, replaceMedia, import and the export dialog;
      - init wiring (6720–7630), transport, rate stepping, clip keys.
      Same method. → hunt/audit-app-4.
- AU14 The 27 effects your AU12 left unclassified (past the floor), plus a VIDEO-layer preview-vs-export check for the 20 most-used effects where your container can decode it (WebM/VP9). Say plainly which ones it could not. → hunt/audit-compositor-2.
- AU15 Deep audit of the audio code (js/audio-fx-live.js, js/audio-fx-browser.js and the mixer/soundtrack builder): what you hear in the preview must equal what exports, mutes and solos must be honoured, and nothing may leak after a stop. → hunt/audit-audio.
- AU16 Deep audit of js/fx-registry.js + js/fx-thumbs.js: defaults, ranges, migrations of old saved params, and the no-op probe. → hunt/audit-fx.
- P24  Plans for the 5 oldest open items after P23's, callers traced. → plans/helper-24.

ADDED 10 Oct 01:50 by the PM. AU13–AU16 and P24 landed. The deep audit now covers most of the core, and AU13's undo bug is a good catch. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order:
- PF1  The "100 layers × 20 effects" freeze your P24 found and did not fix (#1099).
      - Build that project in the real app on main.
      - Profile where the time goes (the render, the effect cache, the timeline thumbnails, the inspector).
      - Find the cause and fix it with a perf test: assert a ceiling with headroom over the measured number, never a guess, and say both numbers.
      - It must not change any picture: run the 482 pinned-picture slice.
      → hunt/perf-freeze.
- AU17 The parts your audits said were NOT covered:
      - the rest of js/fx-thumbs.js (~1,400 lines);
      - presets: save, apply, rename, delete;
      - renamed-parameter migration of old saves.
      → hunt/audit-fx-2.
- AU18 The app.js parts still unread after AU13: import, the export dialog, init wiring and clip keys. Also MEDIA layers (video, image, audio) through duplicate and paste, which your fuzz did not cover. → hunt/audit-app-5.
- AU19 Deep audit of the timeline's media thumbnails and filmstrips (memory, cancel when he leaves a project, stale frames after replace media), using your container's WebM where H.264 is missing. → hunt/audit-filmstrip.
- P25  Plans for the 5 oldest open items after P24's, callers traced. → plans/helper-25.

ADDED 10 Oct 03:20 by the PM. AU17 (the 121st-preset deletion) and AU19 (wrong frames after undoing a replace) are real catches, and both are in the builder's inbox. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order (if P25 is not done yet, finish it first):
- PF2  Your PF1 cause 2: N glows build a CSS filter chain that costs ~N³.
      - Prototype drawing stacked glows as separate draws, behind no flag.
      - Prove it picture-identical, or within MEASURED jitter: the #482 pinned slice, the effects slice, and 1/4/8/16 glows on text, a shape and an image.
      - Measure the speed at 1, 4, 8 and 16 glows.
      - Where a case is not identical, list it and stop there; do not change a look.
      → hunt/perf-glow.
- PL1  The rename hazard your AU17-2 found: a renamed param key or effect type is DROPPED on load. Design a small alias table (old key → new key, old type → new type) applied in the sanitiser BEFORE unknown keys are dropped. Write it with tests (an old save with a renamed key keeps its value) and wire your AU17-2 guard so that renaming without an alias fails with a message saying "add an alias". → hunt/param-aliases.
- AU20 The rest of js/fx-thumbs.js your AU17 did not read (~800 lines: subject tables, overrides, the layerStep tail), plus the inspector preset tag/rename UI. → hunt/audit-fx-3.
- AU21 Collab media paths (a video, image or song sent between peers on the fake network: chunking, resume after a drop, a big file, a cancelled transfer, the receiver's own records) plus the boot-time touch wiring (by reading; finger repros report NOT RUN in your container). → hunt/audit-collab-media.
- P26  Plans for the 5 oldest open items after P25's, callers traced. → plans/helper-26.

ADDED 10 Oct 05:30 by the PM. PF2, PL1, AU20, AU21 and P26 landed, and integrate.sh is exactly what landing needed. The deep audit is close to complete. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order:
- INT1 When main moves to v17.34 (`git ls-remote origin refs/heads/main`, or the live label), rebuild the integration of every audit/perf/alias branch with integrate.sh onto it. Run each repro slice at both widths, fix the `?v=` collisions against that main, and push it.
      → hunt/audit-integrated-2, with a one-page landing order (smallest risk first, storage last, each with its tests) in tools/design/hunts/landing-order.md.
- E1  "As much choice as possible" (his standing ask for FreeMotion, #966): 6 NEW effects that beginners and [another app] users look for and FreeMotion lacks. Your R5/R8 gap lists are a start; check fx-registry so none duplicates an existing effect.
      - Each one is built in full, with defaults, ranges, a picture test, preview = export, and no change to any existing look.
      - Render a picture sheet: each effect on a photo, a text and a shape at 3 settings, under 3x as tall as wide.
      - These need Ezra's look before shipping, so the sheet is the deliverable.
      → hunt/new-effects-1, sheet at tools/design/plans/new-effects-1/sheet.jpg.
- P27  Plans for the 5 oldest open items after P26's, callers traced. → plans/helper-27.
- P28  Plans for the next 5 after P27's. → plans/helper-28.

ADDED 10 Oct 07:40 by the PM. E1, P27 and P28 landed, and the E1 sheet has gone to Ezra. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order (finish INT1 first if it is not done yet):
- FZ1  Your E1 finding: `921 S1 convergence fuzz` fails seeds 23, 28, 30, 32, 38, 39 and 43 ON MAIN.
      - Find the root cause of each failure shape (the guest/host `layers/N/parent` mismatch; 21 owner layers against 20 in the host base).
      - Say plainly whether two real devices could end up with different projects (a product bug) or whether it is the fixture.
      - If it is a product bug, fix it: a test red on main and green with the fix, at 1280 and 380, mutation-caught, with all 43 seeds green.
      → hunt/fuzz-seeds.
- AU22 Audit the Simple editor's engine, which is on main since v17.33: js/spine.js (438 lines), js/spine-words.js, and the storage.js and scene.js additions.
      - Read it against how Simple will use it (#980).
      - Check for: lost edits, a Simple save that Full cannot open (or the reverse), undo crossing modes, collab, very long or empty projects, and phone-sized lists.
      - Repros must be red on main v17.34. Do not touch the files the builder has open for step 1.3 (editor-mode.js, simple-timeline.js are not on main yet).
      → hunt/audit-spine.
- E2   Two looks for Ezra:
      - Oil Paint: render your Kuwahara Oil Paint and ChatGPT B6's `3728d6f5` Oil Paint side by side, on the same photo, text and shape at 3 settings each, so he can pick ONE.
      - Soften Skin: render it on the most face-like image already in the repo (no downloads) at its defaults and at 2 stronger settings, and propose a default Amount.
      - Keep each sheet under 3x as tall as it is wide.
      → hunt/new-effects-1 (new commits), sheets at tools/design/plans/new-effects-1/oil-compare.jpg and softskin.jpg.
- P29  Plans for the 5 oldest open items after P28's, callers traced. → plans/helper-29.
- P30  Plans for the next 5 after P29's. → plans/helper-30.

ADDED 10 Oct 10:45 by the PM. FZ1 found a REAL host stale-ack replay, AU22 found 3 real bugs in the Simple engine, and E2's sheets have gone to Ezra. Good work. One correction: P29 said the `fm912-filters` branch is on no remote. It is backed up at `refs/mac-backup/2026-10-07/heads/fm912-filters` (ls-remote shows refs/mac-backup/*), so it is not at risk. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order:
- FZ2  Seed 142 (comments whole-list resend), the one seed in 1–150 that still fails. Find its root cause and say plainly whether it is a product bug or the fixture. If it is a product bug, fix it under the FZ1 rules (red on main, green with the fix, 1280+380, mutation-caught). → hunt/fuzz-seeds (new commits).
- INT2 When main moves past v17.34 (v17.35 is shipping now; check `git ls-remote origin refs/heads/main` or the live label), rebuild the integration on it, now including hunt/fuzz-seeds, hunt/audit-spine and hunt/new-effects-1:
      - re-pin `SCHEMA_FP` once, after all of them;
      - give every `?v=` a distinct number against that main;
      - run every new test alone at both widths.
      Update landing-order.md: where the three new branches go, and what main has absorbed since. → hunt/audit-integrated-3.
- AU23 The js/*.js files no AU has read yet. List js/*.js against tools/design/hunts/audit-*.md and audit the LARGEST unread file (the next one if time allows), with repros red on main. → hunt/audit-unread-1.
- AU24 If the builder's step-1.3 Simple code (js/editor-mode.js, js/simple-timeline.js) is on main or a pushed branch by then (ls-remote for 980-phase1*), audit it against #980's spec, the same way as AU22. Otherwise skip it and say so. Never touch the builder's own branches: work on a copy. → hunt/audit-simple-13.
- P31  Plans for the 5 oldest open items after P30's, callers traced. → plans/helper-31.
- P32  Plans for the next 5 after P31's. → plans/helper-32.

ADDED 10 Oct 13:45 by the PM. FZ2, AU23, AU24, INT2, P31 and P32 landed. AU24-1 is real: the PM confirmed `FM.canvasGestureLive` is still undefined in the builder's CURRENT step-1.3 tree (r10, `editor-mode.js:82`), and it went to the builder before its ship. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order:
- AU25 Your AU24 read `980-phase1-r3` (7 Oct). Find the builder's NEWEST pushed step-1.3 tip on the remote (ls-remote for 980-*; the newest r-number; or main itself once v17.36 is live, ~5pm) and re-audit it the same way, on a copy. Say which AU24 findings still apply. Then read what AU24 left: the cog block's own code, and the live-session switch (DESIGN §6.7). Also add the pinch case and the stuck-gesture recovery (`FM._resetVpPointers`) to your AU24-1 fix. → hunt/audit-simple-13 (new commits).
- AU26 The next-largest js files no AU has read (continue AU23's list), with repros red on main. → hunt/audit-unread-2.
- FZ3  The product gap FZ2 found: duplicate comment ids order differently on the host and the guest. Design the smallest fix (a deterministic tie-break, or refusing a duplicate id) and prove it: red on main, green with the fix, 1280+380, mutation-caught, seeds 1–150 still green. → hunt/fuzz-seeds (new commits).
- P33  Plans for the 5 oldest open items after P32's, callers traced. → plans/helper-33.
- P34  Plans for the next 5 after P33's. → plans/helper-34.
- INT3 When main moves to v17.36 (the live label reads v17.36), rebuild the integration on it, adding audit-simple-13 and audit-unread-2, and update landing-order.md. → hunt/audit-integrated-4.

ADDED 10 Oct 14:50 by the PM. AU25, AU26, FZ3, P33 and P34 landed. AU25-1 is a real bug in Full too (the layer follows the mouse after a lost release), and it went to the builder. Do INT3 when v17.36 is live (~16:30), but do not idle until then: work these first and come back to it. Same proof rules. Keep your turn alive; push as you go; never push to main; never force-push. In order:
- AU27 The next Simple releases before they ship: Phase 2's 2.1 and 2.2 as pushed (`980-p21-r3` and `980-p22-r3`; use a newer tip if one is on the remote). Audit them on a copy the way AU22/AU24 did, against DESIGN.md and #980: lost edits, undo across Simple and Full, a Simple save Full cannot open, phone-sized layouts at 380, and the refusals in §6.1. Repros must be red on the copy. → hunt/audit-simple-2x.
- AU28 The rest of js/collab-signal.js (the ~670 lines AU26 did not read), then settings, sfx and addmenu in full, with repros red on main. → hunt/audit-unread-2 (new commits).
- P35  Plans for the 5 oldest open items after P34's, callers traced. → plans/helper-35.
- P36  Plans for the next 5 after P35's. → plans/helper-36.
- (INT3, from the previous batch, is still owed once v17.36 is live: add audit-simple-13, audit-unread-2 and the new fuzz-seeds commits.)

ADDED 10 Oct 16:15 by the PM: a NEW TOP PRIORITY, at Ezra's ask. He does not want time wasted waiting on the laptop's tests, and usage is not the constraint. v17.36 (the Simple switch) was refused on `978 on a PC ⤢ swaps them with the flight…`, which you had already seen red on r3. The builder is fixing it.
- PRE1 (TOP, whenever a candidate exists) CLOUD PRE-FLIGHT of the builder's next release candidate.
      - Watch for a new builder branch: ls-remote for `980-phase1-r11`, any 980-* newer than r3, or anything the builder names in a commit. Check every ~10 minutes between your other items, and do not idle waiting for it.
      - The moment one appears, run the FULL suite on it at 1280 AND 380 in your container (the same driver you use; NOT RUN HERE is fine for real-finger and AAC tests).
      - Then run every red ALONE, and push a short report: each red's title, whether it FAILS ALONE or PASSES ALONE, its first assertion message, and the same test on main.
      - Run nothing on, and push nothing to, the builder's branch.
      → hunt/preflight-<branch>, report at tools/design/hunts/preflight-<branch>.md, with a one-line DONE.
      Speed matters more than polish here, because the laptop's lock run takes ~2 h on that same tree. A red found in the first hour saves a refused 2-hour ship.
- Then continue AU27, AU28, P35, P36 and INT3 as queued.

ADDED 10 Oct 21:05 by the PM. TOP PRIORITY, at Ezra's ask (he told the builder himself at ~21:00): every release's tree is tested in the cloud FIRST. The builder has pushed three candidate trees. All are built on the phase-1 tree and NOT yet rebased on v17.36, which is shipping now (ETA ~22:05–22:45). Drop whatever you are on and do these, in order:
- PRE2a wip/v17.37-tree (7d4152c0): the Full batch, i.e. ChatGPT's six fixes #1014 #1015 #1016 #1040 #1041 #1059, plus AU24, AU25, and a runner guard that puts back window stubs after every test.
- PRE2b wip/v17.38-tree (6a9e5efe): Simple 2.1, with S4a/b/d and AU22 (spine.js was merged by hand: both helpers kept; the ✦ line = animProps + smFxProps filter).
- PRE2c wip/v17.39-tree (e5c13554): Simple 2.2.
  For EACH, run the FULL suite at 1280 AND 380 in your container (NOT RUN HERE is fine for real-finger and AAC tests), then:
  - run every red ALONE;
  - run every red PAIRED with the test before it in suite order (`?after=<predecessor>&upto=<red>`);
  - run the same red on main, and say whether it is new on this tree.
  On PRE2a only, also run #1015 and #1016 each WITH and WITHOUT its fix (revert just that hunk on a copy), and say whether each test fails without its fix (the check #1068 owed).
  Report per tree: green/red counts at both widths, each red's title, alone/paired/main results, and the first assertion message.
  → hunt/preflight-v17.37, -v17.38, -v17.39, reports at tools/design/hunts/preflight-<tree>.md, with one DONE line each. Push each report the moment that tree is done; do not wait for all three.
  Never push to, or run anything that writes to, the builder's wip/* branches. Work on copies.
- When the builder re-pushes these trees rebased on v17.36 (same names, or new ones; check ls-remote wip/* every ~15 minutes), run PRE2 again on the new tips.
- Then continue AU27, AU28, P35, P36 and INT3.

ADDED 10 Oct 22:40 by the PM. PRE2 UPDATE from the builder. v17.36 (the Simple switch) is LIVE. v17.37 (ChatGPT's six + the runner's window-stub guard) has been shipping on the laptop since 22:32.
- PRE2 now runs on the NEW tips:
  1. **wip/v17.38-tree = 797ea31a, FIRST, because it is the next Simple release.** It is 2.1 + S4a/b/d + AU22 + AU24, built on v17.37's content (2362 tests).
  2. Then wip/v17.37-tree = 8878582a, the exact v17.37 app. It is already on the laptop, so this one matters least.
- **Skip** wip/v17.39-tree (e5c13554). It is STALE, and the builder will rebuild 2.2 on 2.1.
- **Skip** the #1015/#1016 with/without check. The builder did it: each test fails with its own fix reverted, at 1280 and 380.
- AU25 (the lost mouse release) moved to the next Full batch, after 2.1, because the FU gate refuses Full behaviour changes inside a Simple release.
- Same method: full suite at 1280 and 380; every red alone, paired with its predecessor, and on main; one report per tree to hunt/preflight-<tree>, pushed the moment it is done.
- If you are part-way through the OLD 7d4152c0 or 6a9e5efe runs, stop them. Their results no longer match what ships.

ADDED 11 Oct 00:05 by the PM, from the builder. CLOUD-ONLY, because the laptop must stay cool for v17.37's relaunch (its bench read 12.6 ms against a 9.6 ms cut-off).
- LR1 A LOCK REHEARSAL of Simple 2.1. Run it right AFTER the plain v17.38 suite run you are in now; never run two heavy jobs at once in your container, or the timings flake.
      1. Make a worktree whose HEAD is wip/v17.37-tree (8878582a).
      2. Apply `git diff wip/v17.37-tree wip/v17.38-tree` UNCOMMITTED, and set index.html's version label to v17.38.
      3. Run `FU_JOBS=2 FU_KEEP=1 tools/full-unchanged.sh`.
      4. Report every DIFFERENT line. The likely ones are the FU2/FU3 split and delete steps, because AU22's onSplit call is in FM.splitLayer.
      If H.264 or numpy is missing in your container, say which FU runs or steps could not be measured, and report the rest. Never treat "could not measure" as same.
      → hunt/preflight-v17.38 (add to that report), with a DONE line.
- PRE2 continues: the plain suite on wip/v17.38-tree (797ea31a) at 1280 AND 380, then wip/v17.37-tree (8878582a).
- **A note from the builder for any bisect you run:** a slice's FIRST test can fail on its own (Home is still open at boot). Count only the TARGET test's failure, not any red in the slice.
- FYI, what v17.37's red was: `a tilt keyframe cannot turn the rotate diamond into a delete button (queue 419)` left the transform panel on Rotate (FM._mtMode), so Transform opened 240 tests later with no Position X. It is fixed, and the runner now restores FM._mtMode and the window stubs after every test. If you see that red, it is the old tree.

ADDED 11 Oct 01:12 by the PM, from the builder. LOWEST priority. Do it only AFTER LR1 and the plain suites on wip/v17.38-tree and wip/v17.37-tree.
- PRE2d wip/v17.40-tree = b9a2e94d: Simple 2.3 + his option E (the A1 PC tray), chained onto 2.2. 2.3 is 974bc0fb; E is 9472601d with its test edits applied hunk by hunk; 2423 tests (2407 + 14 + 2, no duplicates). tests/_cdp_h52.py is kept OUT.
      Plain suite at 1280 AND 380; reds alone, paired with their predecessor, and on main. → hunt/preflight-v17.40.
- Order of trees from here: v17.38 (2.1) → v17.39 (2.2, once the builder re-pushes it rebuilt on 2.1; watch ls-remote wip/v17.39-tree for a new hash, not e5c13554) → v17.40 (2.3 + E).
- AU25 is staged by the builder on its own branch for the Full batch after 2.1. Nothing to do for it yet.

ADDED 11 Oct 02:15 by the PM. THANK YOU from the builder: "PRE2 caught exactly what it should have." All three findings are fixed and re-pushed.
- The cause was the builder's "take the step's side" rule for index.html conflicts, which carried whole stale lines.
- Its new structural check, treecheck.py, verifies four things: every js file is loaded; no buster goes backwards; every changed file is bumped; no straight double quote appears in a test name. It reproduced your three findings exactly and now passes on all four trees.
NEW TIPS:
- wip/v17.38-tree = 32422c8f (2.1): the editor-mode.js?v=2 and spine-edit.js?v=2 tags are back, storage.js is back to 60, and AU24-1's title is in curly quotes.
- wip/v17.39-tree = 44ba5f10 (2.2): spine.js had gone backwards 3→2; now normalised.
- wip/v17.40-tree = 09358fd9 (2.3 + E): rebuilt cleanly, index.html from the base, busters normalised, 2423 tests.
In order:
- PRE3a Re-run PRE2 on wip/v17.38-tree 32422c8f: full suite at 1280 AND 380, then reds alone, paired with their predecessor, and on main. Then LR1 on it (HEAD 8878582a, apply the diff to 32422c8f uncommitted, label v17.38). Say plainly whether the 956×440 home + orb difference is still there, and run that FU1 at 956×440 twice if you can. → hunt/preflight-v17.38 (a new section).
- PRE3b The same plain suite on wip/v17.39-tree 44ba5f10. → hunt/preflight-v17.39.
- PRE3c The same plain suite on wip/v17.40-tree 09358fd9. → hunt/preflight-v17.40.
- The 5 order-dependent reds (home push x=40; playhead pop drift; 921 S3 Stop sharing; 981's 220 ms slide; #1016, which is FM._mtMode, fixed in v17.37): bisect them ONLY if they also show on main in your container. The builder says they pass in the laptop's full passes, and H56 tied at least two of them to your container's Chromium keeping paused animations.

ADDED 11 Oct 03:00 by the PM. v17.37 is LIVE (d55cabc8). 2.1 was rebuilt on v17.37 as 980-p21-r12 and re-pushed:
- **wip/v17.38-tree = 76f4a1b9.** It REPLACES 32422c8f. Treecheck is OK, and fixbust found nothing. If you are mid-run on 32422c8f, stop and switch.
- PRE3a now means: the plain suite on 76f4a1b9 at 1280 AND 380, with reds alone, paired and on main. Then LR1 on it, with HEAD = d55cabc8 (main, v17.37), the diff to 76f4a1b9 applied uncommitted, and the label v17.38.
- The builder's own laptop lock run on 2.1 started at 02:56 (~2 h), then its ship (≈ 7am). A red you find before ~05:00 saves that ship, so push the report the moment the suite is done; LR1 can follow.
- Then PRE3b (v17.39 44ba5f10) and PRE3c (v17.40 09358fd9) as queued. They will be rebuilt on 2.1 after it lands, so a quick plain suite is enough.

ADDED 11 Oct 03:20 by the PM. The builder has RENUMBERED the release order (the wip trees match):
- v17.38 = 2.1, wip/v17.38-tree 76f4a1b9. Its laptop lock runs until ~05:00, then it ships.
- v17.39 = 2.2, wip/v17.39-tree 44ba5f10 (unchanged).
- **v17.40 = a NEW Full batch, wip/v17.40-tree f74966dd, built on the 2.1 tree** (2384 tests). It holds:
  - B1, ChatGPT's 14 commits (#1068/#1069; tests retagged 1069). **B1's e808c3c2 has NEVER run in a browser.**
  - The land list's 4 required fixes + 6 new tests: exportFile reads IndexedDB first; the backup font cap is _backupEmbedLimit; the template-file font label; a rejecting-fetch test; karaoke no longer resyncs across a split, and moves keyframes only on a move or a speed change.
  - AU25 (#1119).
  - The pre-flight warning (#1124).
- v17.41 = 2.3 + E, wip/v17.41-tree 09358fd9 (moved from v17.40; the old "v17.40 = 2.3" tip is now v17.41).
NEW ORDER for you:
1. FINISH the plain suite on v17.38 76f4a1b9 that you are in, and push that report right away (the laptop ships it at ~05:00).
2. SKIP LR1 on v17.38. The laptop's own lock is judging it right now, and your container cannot measure FU2/FU4 anyway.
3. **Next: the plain suite on wip/v17.40-tree f74966dd at 1280 AND 380**, with reds alone, paired and on main. The builder calls it "the most useful run". Look hardest at B1's e808c3c2, which has never run in a browser, and at the karaoke split/keyframe tests. → hunt/preflight-v17.40 (overwrite the old v17.40 = 2.3 report; say so at the top).
4. Then v17.39 44ba5f10, then v17.41 09358fd9 (plain suites; → hunt/preflight-v17.39 and -v17.41).

ADDED 11 Oct 03:30 by the PM, from the builder. An addition to the v17.40 run (wip/v17.40-tree f74966dd), after its plain suite. prove.sh cannot see these: main has no karaoke resync at all, so the split test reads DEAD there.
Do each one on a COPY of the tree, restore the file after each, and report CAUGHT or SURVIVED for each:
- M1 In js/audio-tools.js, delete the line starting `if (source.splitOf && FM.scene.layers.some(` (the split guard). Run `?only=1069%20B1%3A%20Remove%20Vocals`. The split test must FAIL (CAUGHT).
- M2 In the same function, make two changes:
  - change `const ratio = speedChanged ? (oldDur > 0 ? source.duration / oldDur : 1) : 1;` to `const ratio = oldDur > 0 ? source.duration / oldDur : 1;`
  - change `if ((speedChanged || moved) && FM.animatedProps` to `if (FM.animatedProps`
  Run the same slice. The trim/move test must FAIL (CAUGHT).
Also confirm the unmutated slice is green first, or CAUGHT means nothing. Put the results in hunt/preflight-v17.40's report.

ADDED 11 Oct 05:35 by the PM, from the builder. v17.38 (2.1) has been shipping since 05:24 and goes live ~07:30. The builder rehearsed the REST of Phase 2 from your branches, each tree built on the one before. These are LESS urgent: do them AFTER v17.40 (f74966dd) and its M1/M2, then v17.39 and v17.41 as already queued. Each tree sits on the rehearsal chain (2.2 pre + the Full batch + 2.3), not on real main, so it will be re-chained for real later.
- PRE4a wip/v17.42-tree = 0ea7e93a: 2.4 (hunt/simple-2.3..simple-2.4b). Clean merge; 2473 tests.
- PRE4b wip/v17.43-tree = 1c333fef: 2.5 (simple-2.4..simple-2.5b). spine-edit.js had an add/add conflict, with both sides kept; 2489 tests. Note: hunt/simple-2.5 forks from 2.4, not 2.4b.
- PRE4c wip/v17.44-tree = e551532c: 2.6 (simple-2.5b..simple-2.6); 2499 tests. **LOOK HARDEST HERE.** collab-session.js had 3 edit/edit blocks against v17.37's #1015 catch-up fix, resolved as UNIONS: #1015's queued/rememberCatchup/endCatchup kept, and 2.6's step.cids / ed / undoCids / !star added. Run ALL of 921 S1–S8 plus 2.6's S6 tests at BOTH widths. For any red, run it alone, paired, and on wip/v17.41-tree (its predecessor). The S6f title's straight quotes are now typographic.
Same method as before: the tree's own tests/_cdp.py; one report per tree to hunt/preflight-<tree>, pushed as each is done.
FYI, two retired tests will need DROPS TEST at ship time (the builder's note, nothing for you to do): 2.4 drops "simple P2.2 · review the + refuses (until 2.4)…", and 2.5 renames "simple P2.1 · review Delete never leaves a cut song's speed ramp…".

ADDED 11 Oct 07:35 by the PM, from the builder. TOP PRIORITY: run it NEXT, before PRE4. It may be a REAL cross-project overwrite in live collaboration, not just a test leak.
The builder's theory (code-read, NOT yet proven), for #996, which has now recurred 3 times:
- `C.reopen` reads the linked copy's stored base ASYNC, then attaches a session with S.pid = the copy. A project switch during that read leaves the session sitting over the OTHER project.
- `onSnap` then diffs that project against the room doc, writes it in place, and AUTOSAVES it.
- pushLocal already had a "never one project against another" lock; the incoming side had none.
Its fix: ssh/hunt/996-guard e87c7535, on the 2.1 tree 980-p21-r12. C.reopen re-checks the open project after its read, and offProject() gates applyLive, every applyOrder(doc()) and every autosave. Two new tests, with on-project controls: "996 a reconnect whose stored base…" and "996 a session that hears from the room while another project is open…".
- G996 at BOTH widths, on copies:
  1. The two 996 tests on e87c7535 must be GREEN, including their on-project controls.
  2. Take js/collab-session.js from 980-p21-r12 (fix reverted): both 996 tests must FAIL. If either passes, the test cannot see the bug; say so loudly.
  3. Run `?only=921` (all of S0–S8): no new reds against 980-p21-r12.
  4. Revert ONE half at a time: first only the reopen re-check, then only the applyLive/offProject gate. Show that each test catches its own half; a test that catches neither half is a finding.
  Report CAUGHT or SURVIVED per revert, with the first assertion message. → hunt/preflight-996 (report at tools/design/hunts/preflight-996.md), with a DONE line. If you can, also say whether the theory matches what you see: does a switch during the async read really leave S.pid on the other project?
Then continue PRE3b/PRE3c (v17.39, v17.41) and PRE4.

ADDED 11 Oct 08:15 by the PM, from the builder: "that report was exactly what was needed." In order:
- G996b (TOP). The 921 S2 break came from the builder's gate. That test joins through plainAdapter921 (its own gdoc), with FM.projects.open stubbed, so currentId() never became the copy and offProject() dropped the join-window replay. The gate now applies only to a session whose adapter writes the app's scene (`A.doc() === FM.scene`). The two 996 tests still go through C.bridge, so they still exercise it. **NEW TIP: hunt/996-guard 469f82f3** (the same change is on the Full batch branch, land-b1 f2212258). At BOTH widths:
  1. `921 S2 a batch broadcast during the join handshake…` must be GREEN.
  2. The two 996 tests must be GREEN.
  3. Run `?only=921` (S0–S8): no new reds against 980-p21-r12.
  4. Re-run the two one-half reverts: each half is still CAUGHT by its own test.
  → hunt/preflight-996 (a new section), with a DONE line.
- BX1 v17.43/v17.44: the five Simple 2.4 tests that are red ONLY in the full pass. NAME them, and bisect each one's polluter with pair slices (`after=<two before>&upto=<red>`, narrowing). The builder's laptop is busy with ships and lock runs, so the cloud does this. → hunt/preflight-v17.43 (a new section).
- BX2 v17.41: `690 replacing a clip twice then undoing twice brings his original back…` goes red after `…microphone is open…` and then `…phone storage full… Stay (a real tap)`. What do those two leave behind (scene layers, globals, storage stubs, open sheets)? Name the leak and say which test should clean it up. → hunt/preflight-v17.41 (a new section).
- BX3 v17.39: `simple P2.2 · tray B …`, the 2 px overflow at 960×700. Is it red with the system font too, or only with the container's fallback font? If you can, install or force a font metrically close to system-ui/SF and re-run; otherwise say that you could not. → hunt/preflight-v17.39 (a new section).
- PRE4a (v17.42 / 2.4's own report) is still owed after these.

ADDED 11 Oct 09:05 by the PM, from the builder ("thank you for BX1–BX3"). In order:
- BX1b (TOP). The builder's candidate cause: au25Setup/au25Restore saved the layers, the selection and the editor mode, but never FM.scene.project. A switch into Simple STAMPS the project (its sm record and the stored `ed`), and the stamp is autosaved, which also explains why re-opening the project did not clear it. The tests now snapshot the project at setup, put it back in place on restore, then save. **Tip: hunt/bx1-v17.44 4b0e3d46** (p26-dry + the fix; the same fix is on the Full batch as hunt/bx1-candidate 24381471). On 4b0e3d46 at 1280 (and at 380 if quick):
  1. The bisect slice (from AU25-1 through each target) must now be GREEN for ALL FIVE 2.4 tests.
  2. AU25-1 and AU25-2 themselves must stay GREEN.
  3. If any of the five stays red, diff FM.scene.project and the localStorage keys before and after AU25-1, and name what differs.
  → hunt/preflight-bx (a new section), with a DONE line.
- BX2b. Bisect INSIDE `…phone storage full… Stay (a real tap)…` on v17.41: return early at each of its `__fmStep` markers, on a copy, and find the step after which `690 replacing a clip twice then undoing twice…` goes red. Name that step's leftover (the unidentified extra <body> child is a lead). → hunt/preflight-bx.
- BX3 is fixed by the builder (980-p22-r12pre 0d34502e: the two-row PC tray uses 2 px a side under 1100 px), and the builder's laptop also uses DejaVu Sans, so it will run that test itself. Nothing for you, unless you want a quick check of `simple P2.2 · tray B …` on 0d34502e with DejaVu Sans.
- Then PRE4a (v17.42 / 2.4's own report).

ADDED 11 Oct 09:50 by the PM, from the builder. BX2 matters on the laptop too: there the storage-full test also stops at needsTouch924 (NOT RUN), so v17.41's ship would hit the same pair. Do this right after BX1b.
The builder's guess (code-read, NOT proven):
- B1's 5e8337da added a stillCurrent() guard to Replace. It requires the same project AND `FM.layerById(FM.scene, id) === layer`, the same OBJECT.
- The storage test stops with unsaved work on a full store, so an autosave or retry is still pending as the cleanup switches projects.
- If something later swaps the layer objects (a late save, a reload, a retry), Replace refuses with "Media was not replaced — the project changed while it was opening".
- Only v17.41 has that guard together with 2.3's pick/swap split.
- BX2c, on the v17.41 pair `[storage-full test, 690 replacing a clip twice then undoing twice…]` at 380 (and 1280 if quick):
  1. The Replace test's EXACT failure message, and EVERY toast it saw. Stub FM.toast to record, on a copy.
  2. Whether the toast "Media was not replaced — the project changed while it was opening" fired: yes or no.
  3. The extra <body> child: its tag, id, class and outerHTML cut to 200 characters.
  4. If (2) is yes: does keying the guard on layer.id (instead of the same object) make the pair green? Try it on a copy, report it, and do NOT push it as a fix.
  → hunt/preflight-bx (a new section), with a DONE line.

ADDED 11 Oct 10:25 by the PM, from the builder ("both of my guesses were wrong, and both are withdrawn": the project-snapshot commit is reverted on land-b1 4374eeff and p26-dry bbbe083c; the stillCurrent theory is dropped). Two items, in the order they block releases. Both may be REAL bugs for Ezra, so prove first whether a real user can hit them:
- BX2d (blocks 2.3, v17.41 09358fd9). After a REAL mouse click has given the page focus, two Replaces become ONE undo step. Find what merges them. Look at:
  - window/document focus or blur listeners (app.js once redrew "Insert your Media" on window focus);
  - the hidden file input's click / change / cancel handling in pickReplacement;
  - anything that commits, mutes or unmutes history around a picker, or a text-edit flush on blur.
  Log FM.history._steps() after each replace, real click vs synthetic click, and show where the extra merge or the missing commit is. If a real user can hit it (focus is normal for him), write the APP fix, with the 690 replace test as its red-first proof (red on the tree, green with the fix, at 1280 and 380, mutation-caught). → hunt/bx2d (on a copy of 09358fd9), with the report in hunt/preflight-bx.
- BX1d (blocks 2.4, v17.42 0ea7e93a). The Simple timeline DOM, built from AU25's scene, stays in the page in Full and is read stale when 2.4's tests enter Simple. The question that matters: CAN EZRA HIT IT?
  - Enter Simple, go back to Full, change the clips (or open another project), enter Simple again.
  - Are the say line, the tray or "Do it anyway" stale? Drive it like a user, with real taps where possible.
  - If yes: fix it in editor-mode.js / simple-timeline.js (rebuild on entry), with a red-first test.
  - If no: say so. The test-side fix (AU25 restores the Simple surface, or runs in its own page) is then enough.
  → hunt/bx1d, with the report in hunt/preflight-bx.
- Then PRE4a (v17.42's own plain-suite report), if it is not done yet.

ADDED 11 Oct 11:30 by the PM. Thank you for BX2d/BX1d; the builder has both. Two items, in this order:
- PRE4a (TOP; Simple comes first). Run 2.4's own plain-suite pre-flight on the FIXED tree: hunt/bx1d 5f10fdb (2.4 + the au25Restore line + the tray fix), with BX2d's test change (78215e84, tests/tests.js only) applied on top, on a copy. Run full passes at 1280 and 380. For each red: run it alone, then paired (`?after=<two before>&upto=<red>`), then on main. Say plainly whether a user can hit it. → hunt/preflight-v17.42 (a new section), with a DONE line.
- R-COG1. Render Ezra's ⚙ cog redesign THROUGH THE REAL APP, so he can see it before it is built. It shows ONE design with no options: the PM has decided the choices.
  His words (11 Oct): "In this menu move the app settings button to be its own button like how friends and simple edit are. Change the simple edit what should I use? Button to just be the same expand button as the others. And where it says simple and full to switch when you haven't expanded yet should just have icons so it feels less cluttered. When canvas settings is expanded get rid of the button to access app settings. Also when you first open the settings cog to see all of those menus they should all be closed so it isn't overwhelming, and you should be able to tap on the current open one to close it"
  Rules:
  - Base: main at v17.37 (d55cabc8), or v17.38 if it is live.
  - Do NOT edit or commit index.html, js/ or styles.css. Use a throwaway probe page, tests/probe-cog-sheet.html, that injects a style + script patch into same-origin iframes of index.html. Never commit the probe.
  - Serve with tools/serve.sh. No network: no ?fmrelay=1.
  - Open a project the way the suite's smCog fixture does (tests/tests.js, search "smCog").
  Patch:
  (a) A new 4th block #cv-app after #cv-friends: one `<button id=cv-app-bar class="cv-mini cv-app-bar">`, the same bar as Friends/Editor (64px on the phone). It holds the gear SVG copied from #btn-settings, the words "App settings", and a 38px round end button with an arrow-out-of-box glyph (it opens the Settings drawer and never grows). On the phone it goes LAST (CSS order 2). On PC it is a slim 176×56 row at the foot of the small column.
  (b) Remove #cv-appset (from Canvas's Cancel/Apply row) and #cv-mini-app (the pill on the Canvas bar).
  (c) In #cv-ed-bar, empty #cv-ed-what and make it the shared ⤢. Give it class cv-mini-exp and the path `M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5`.
  (d) In the SMALL .ed-sw ONLY (not the one inside #cv-ed-body):
     - replace the words Simple/Full with icons. Use the kit's 'quick' (Simple) and 'full' (Full) SVGs, his D16 A pick, from tools/design/plans/simple-mode/vis/kit.js (about lines 1008-1015; `git grep -n "quick" -- tools/design/plans/simple-mode/vis/kit.js`). Draw them at 20px, stroke 1.8, currentColor;
     - remove the '⇄';
     - set .ed-l to 40px and the knob translateX to 40px.
  (e) ALL CLOSED: on #canvas-dialog, add class cv-none and remove cv-fr-big/cv-ed-big. Show every .cv-mini bar, including the Canvas card's own .cv-mini, and hide every block's content. On PC: one column off the cog, Canvas nearest, then Friends, Editor, App settings.
  (f) ONE OPEN: the open block keeps its own bar visible as a header (override the rules that hide a big block's bar). Its 38px button shows the inward ⤡ `M4 14h6v6M20 10h-6V4M14 10l6.5-6.5M10 14l-6.5 6.5`.
  Shots:
  - 380×800 DPR 2: TODAY (no patch) with the cog open, then NEW all closed, NEW Canvas open, NEW Friends open, NEW Editor open. In the Editor shot the big switch inside must still read "Simple ⇄ Full" in words.
  - 320×568: NEW Canvas open. Apply must still be reachable.
  - 1280×800: NEW all closed (cog near the bottom, opening upward), then NEW Canvas open.
  - Close-up: the collapsed switch at 1× and 4×, in the default and glass themes.
  Sheet:
  - Page 1, phone: one row, TODAY | All closed | Canvas open | Friends open | Editor open. Plain 16px+ labels, e.g. "All closed (every time you open ⚙)", "Canvas open: tap ⤡ to close".
  - Page 2: PC and the close-ups.
  - Split any page taller than 3× its width with tools/phonepages.py. JPEG.
  → push the JPEGs plus a short report to hunt/cog-render under tools/design/plans/cog-1011/. Report:
  - the console errors from each frame;
  - the open-block height cap at 380×667, 320×568 and 375×553;
  - the all-closed column height at 1280×720.
  DONE line. The PM sends the picture to Ezra.

ADDED 11 Oct 11:40 by the PM. R-COG1 is perfect; Ezra has both sheets. Your two PC calls (closed rows instead of tiles, and the sticky Cancel/Apply) go into the plan. Work these in order, after PRE4a. Each has its own branch, never main, never force-push. App fixes need a red-first test (red on the base, green with the fix, at 380 and 1280) plus a revert-mutation. Report → the branch named, with a DONE line on helper/done.
- PRE4a (in progress): finish the triage of your two passes when they end. → hunt/preflight-v17.42.
- AX1 (EXPORT HAS NO AUDIO on his iPhone, #215/#604/#677, his words 11 Oct: "Export has no audio"). Real and open, so this is the most important item here.
  1. Read tools/design/chatgpt-tasks/reports/batch2/VERIFIED.md §1a (on main).
  2. In the container, export a project with a video clip that has sound AND a separate song, through the app's real export, on the codec path the container has.
  3. Check the saved file for an audio track and non-silent samples (ffprobe/ffmpeg if available; otherwise decode it in the page with decodeAudioData).
  4. For each §1a cause, say confirmed, refuted, or "cannot test here (needs iOS/AAC)".
  5. Name the exact fields of fm.lastExportReport (Settings → Your last export → Copy) that would tell the remaining causes apart once his paste arrives.
  No fix unless the cause is proven. → hunt/export-audio.
- GL1 (his words, 11 Oct: "get rid of the little white glow burst thing that happens when the glow lines from the add menu opening up touch another"). On the phone Add sheet, the two glowing edge lines run from the bottom middle and meet at the TOP CENTRE, and a bright white flare shows where they touch. That is #964/#981's outline; look in styles.css and js/addmenu.js.
  - Remove ONLY the flare. The lines still draw and still meet.
  - Test: sample the meeting point mid-animation at 380 and assert no frame is brighter there than the lines themselves. It must be red on main first.
  - Capture frames before and after at 380 for Ezra.
  → hunt/gl1-no-burst.
- TB1 (#920, top bar, DECIDED, so no options). His words: "It should be what it used to be where it is fluid all the way up" … "I don't want the buttons lower" … "just do what I asked".
  - Go back to `apple-mobile-web-app-status-bar-style` black-translucent + `viewport-fit=cover`, as before v16.78. Find every change v16.78 made with `git log -S'black-translucent' -S'status-bar-style'`.
  - Each screen's own colour runs up behind the clock. The header buttons are padded by env(safe-area-inset-top) only, with no extra shift.
  - Remove the stale-install/reinstall prompt if it exists only for the old style.
  - Tests: the meta values, and the header's top padding equals the safe-area inset.
  - Screenshot 380 with a simulated 47 px inset (Home light, a project dark).
  - Say plainly that the container cannot verify iOS.
  → hunt/tb1-topbar.
- TUT1 (#1082, tutorials in the app, he said yes; step 5 of the plan). Re-check every tutorial against the CURRENT app before it lands.
  - The 20 Full tutorials in tutorials/ on branch tutorials-drafts (92258bc2) go against main v17.37, at 380 and with the "On a computer" paragraph at 1280.
  - The 14 Simple ones in tutorials/simple/ go against the newest Simple tree (wip/v17.44-tree, or whichever has ◇ transitions; say which).
  - Walk each step like a user and list every step that is wrong (a missing button, a renamed label, a wrong order). Fix the text on a new branch, tutorials-recheck, off 92258bc2.
  - Merge Simple 13 into 10 (same title).
  - Add a check that every **bold** button name in a tutorial still exists in the source.
  → tutorials-recheck, with the report at tools/design/tutorials/RECHECK.md.
- TUT2 (#1082, build the Tutorials tab, layout A, from design/tutorials-tab aefa599f's README + proto). On main v17.37:
  - add tutorials/index.json and js/tutorials.js, rendering with textContent only, NEVER innerHTML, and stripping `<!-- -->` and `### Verification` down;
  - replace the "Tutorials are coming" placeholder in js/home.js (the card grid, the reader with Previous/Next, and "Start here" on tutorial 1);
  - fetch with ?v= so it works offline;
  - show the Simple set when the editor is Simple.
  - Tests: every listed file exists, no innerHTML in tutorials.js, the comments are stripped, and Previous/Next work.
  - Use TUT1's corrected text if TUT1 is done, otherwise the drafts.
  - Render the list and a reader at 380 and 1280 for Ezra.
  → hunt/tut2-tab. (Home is Full: say which FU lock groups it would trip; the builder handles the lock.)

ADDED 11 Oct 11:45 by the PM. CANCELLED, SKIP THESE: **TB1** and **GL1** from "ADDED 11 Oct 11:40". The builder already has both: TB1 is built on the Full batch (land-b1 8017a0a2), and GL1 is a ready patch (fxLap's .fx-meet circle removed). If you have started either, stop, push nothing for it, and say so in your next DONE line. The order is now: PRE4a → AX1 → TUT1 → TUT2.

ADDED 11 Oct 11:58 by the PM. **TUT2 is CANCELLED** (the builder is building the Tutorials tab itself, in its worktree 1082-tut). TUT1 stays: your corrected text on tutorials-recheck is what the builder will use. Two new items go after TUT1. The order is now PRE4a → AX1 → TUT1 → SU1 → PRE-NEXT.
- SU1 (Simple as a first-time user). His words, 11 Oct: "simple mode is out but it's basically unusable and is nothing".
  - On the newest Simple tree (wip/v17.44-tree, e551532c, or newer if it moved), at 380, with touch emulation and real taps where you can, make a short video the way a beginner would: three clips, trim one, split one, add a title, add music, change one clip's speed, add a crossfade, export.
  - Write down EVERY point where it is broken, confusing, slow, or missing something a simple phone editor ([another app] / [another app] level) is expected to have. Rank them by how badly they stop a beginner, and give each a 380 screenshot.
  - Then check each one against REQUESTS.md #980's plan and the Simple stages (2.1–2.7): already planned (say which stage), or NOT planned.
  - Report only, no fixes. → hunt/simple-firstuser, tools/design/hunts/simple-firstuser.md.
- PRE-NEXT. Whenever a wip/v17.4x-tree branch has moved since you last pre-flighted it (the builder is re-chaining 2.4–2.6 with the tray fix), run the usual pre-flight on the newest moved one: full passes at 1280 and 380; for each red, run it alone, paired, and on main. → hunt/preflight-<version> (a new section). Repeat for each tree that moves.

ADDED 11 Oct 12:02 by the PM. AX1 is excellent, thank you. Insert **AX2** right after TUT1 (before SU1). The order is now PRE4a → TUT1 → AX2 → SU1 → PRE-NEXT.
- AX2 (his export has no sound; your AX1 proved the zero-chunk defect). Fixing a confirmed defect is an obvious yes, so no need to ask him. On main v17.37, in js/exporter.js:
  1. Count the audio chunks (and bytes) the AudioEncoder actually emits. If it is ZERO, do NOT declare or keep an empty audio track: drop it, set the report's `dropped` to a new value `encode-empty`, set `hasAudio` false, and show the toast the app already uses for a dropped track.
  2. Add the decisive diagnostic to fm.lastExportReport: `audio TRACK WRITTEN · N frames · X KB · Y.YYs`, plus a `decoded peak` line (decode the written chunks with AudioDecoder, as aacPriming already does at exporter.js:866-893).
  3. Tests: use your codec-rename seam (avc→vp9, aac→opus), so they RUN in Chromium without AAC, on the builder's laptop as well as here, and are not NOT RUN.
     (a) zero chunks → no audio track in the file, `dropped encode-empty`, hasAudio false. It must be red on main first.
     (b) the healthy clip + song → N > 0 frames and decoded peak > 0.1.
     (c) a revert-mutation catches each of them.
  4. Make sure the real iPhone path (AAC) still works: the seam must be test-only and never ship in the app.
  → hunt/ax2-export-audio, with a DONE line. The builder lands it.

ADDED 11 Oct 12:10 by the PM, from the builder. The builder has BUILT the Tutorials tab (#1082) on **hunt/1082-tut 3183851f** (on v17.37). It has layout A, a reader with Previous/Next, and js/tutorials.js using createElement + textContent only. Simple 10 and 13 are merged into simple/10-add-a-crossfade-in-simple.md, and the old 14 is now simple/13. Lessons whose feature has not shipped are "hidden" in tutorials/index.json (8 Simple ones at 2.1). The suite already checks the bold button words (tests/tut-not-labels.json lists the exceptions).
**Changes to TUT1:**
- The builder edits the lessons itself, so your deliverable is the LIST: file, step number, what the lesson says, what the app does. Your tutorials-recheck branch can stay as suggestions, but push it only if it is already written.
- Drop your bold-word checker if it is not finished, because the builder's suite has one.
- Walk the five SHOWN Simple lessons (01, 05, 06, 07, 08) against **hunt/1082-tut (= v17.37)**, not the 2.x trees: that is the app they will appear in. Walk the 20 Full lessons against the same tree.
**New item TUT3**, after AX2 and before SU1. The order is now PRE4a → TUT1 → AX2 → TUT3 → SU1 → PRE-NEXT.
- TUT3, on hunt/1082-tut 3183851f:
  1. Run `?only=1082` at the 900 frame AND at `--width 380` (6 tests). Report each red with its message.
  2. Take screenshots at 380 and 1280 of: the Tutorials tab (dark Home AND light Home), the reader on lesson 01, and the reader on lesson 17 (the longest). They are for Ezra, so split any image taller than 3× its width with tools/phonepages.py.
  → the report in tools/design/tutorials/TUT3.md and the pictures beside it, on a branch hunt/tut3-check (NOT on hunt/1082-tut, which is the builder's), with a DONE line.

ADDED 11 Oct 12:16 by the PM, from the builder. **LAB1** goes right after AX2, because it rides the NEXT Full release (v17.40). Start its passes in the background, then work TUT3 while they run. The order is now PRE4a → TUT1 → AX2 → LAB1 (passes in background) + TUT3 → SU1 → PRE-NEXT.
- LAB1. Ezra said "Friends thing worked", so #921 clause 19 takes Work with friends out of Labs: it is ON by default for a device that never chose, a saved choice is kept, and the switch stays as a real OFF. That is **hunt/labs-on a14059c7**, exactly one commit (js/settings.js + tests) on top of **hunt/land-b1 8017a0a2** (the v17.40 Full batch). The risk is that on fresh profiles the collab buttons now exist in EVERY test (top bars, Home's Join).
  1. Run full passes of BOTH trees at the 900 frame AND at `--width 380` (four passes).
  2. List every red that is on labs-on and NOT on land-b1, with its message. For each one, run it alone, then paired (`?after=<two before>&upto=<red>`), and say whether it is the test assuming no collab buttons or a real app problem.
  3. Confirm `921 clause 19` (ON opens no socket or peer until he shares or joins) passes at both widths.
  → hunt/preflight-labs-on (a new report), with a DONE line.

ADDED 11 Oct 12:22 by the PM, from the builder. A new item, LAB2, and a NEW ORDER (the builder's):
**PRE4a → AX2 (finish it) → LAB1 → LAB2 → TUT1 → TUT3 → SU1 → PRE-NEXT.** LAB1 and LAB2 gate the next releases (v17.40/41). The tutorials checks wait behind them. If TUT1 is already written, push what you have first and then switch.
- LAB2. **hunt/land-b3 45a97e1f** is ChatGPT batches B2 + B3 (40 commits) on top of **hunt/land-b1 8017a0a2**. It contains:
  - B2's 26, plus the Glow Scan keyed-speed fix;
  - B3's 13, including three glow-scratch commits applied by hand onto the legacy allocation lines, Linear Streaks lsLen<=0, and Roughen Edges preview scaling.
  - Its new tests carry item 'TBD'.
  1. Run full passes of hunt/land-b3 at the 900 frame AND at `--width 380`. Reuse LAB1's land-b1 passes as the base: do not run them twice.
  2. List every red that is on land-b3 and NOT on land-b1, with its message. For each one, run it alone, then paired, and say whether the test or the app is at fault.
  3. Also run `?only=690%20T16` and `?only=482` at both widths on land-b3, and report every red.
  To spare the container, run at most four passes at once: LAB1's four first, then land-b3's two.
  → hunt/preflight-land-b3 (a new report), with a DONE line.
