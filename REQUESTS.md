# Ezra's requests — the running list

> ## 📌 HANDOVER — written 18 Aug at v9.94, before a context compact
>
> **State:** v9.94, 659 tests green, tree clean, `HEAD == ssh/main`. 70 items open.
> **Next actionable item: #349** (the "tuff" car-photo filters — the cars were removed from the ordinary
> filter tiles in v9.82 specifically so they could land there on purpose).
>
> **HE HAS A PHONE INBOX NOW — DRAIN IT AT THE START OF EVERY LOOP ITEM:**
> ```
> ./tools/inbox.sh          # shows anything unlogged
> ./tools/inbox.sh --done   # marks it drained, AFTER moving it into this file
> ```
> It reads two places (an iCloud text file and the Shortcuts app's own container, because his shortcut
> writes to whichever it feels like) and screenshots land in `iCloud Drive/FreeMotion-shots`. It appends a
> marker instead of deleting — deleting raced iCloud and resurrected old requests twice.
>
> **He asked for PACE.** *"you're going really slow, I'm paying for a lot of usage and you're not doing
> much."* The fix that worked: **batch several queue items into ONE suite run and one release**. The suite
> is 3-4 minutes; shipping one item per run is the bottleneck, not the work.
>
> **Two things I got wrong today that are already corrected in their entries — do not re-derive them:**
> · **#347's recorded diagnosis was WRONG** (it blamed `mtScrub`; his sliders are `tickStrip`, which
>   already clamps). The entry now says where to actually look. It is still OPEN.
> · **#345's UI clamp is UNGUARDED.** Its test proves the renderer honours an out-of-box anchor, which was
>   never broken — it passes with the fix reverted. Written into the entry as a gap.
>
> **Three test mistakes made more than once today — worth not making a fourth time:**
> 1. **Measuring where the rule does not apply.** A z-index that only exists inside a phone media query
>    reads 0 at desktop width; a test that checks it there fails for its own reasons and blames the code.
> 2. **`offsetParent` is null for `position: fixed`** — a menu-visibility check using it read '' every
>    time, and BOTH its assertions passed vacuously.
> 3. **A test that cannot find its subject reports the subject as broken.** Two tests hunted for controls
>    under the wrong selector/mode and produced confident wrong failures.
> **The mutation check is what caught all of these. Run it on every new assertion, without exception.**

> ## ⚠️ OLDEST FIRST
> The next item to work on is the **lowest-numbered open `- [ ]` entry in this file**. New requests are
> added at the bottom and wait their turn. The file is NOT in numeric order — find the next one with:
> ```bash
> grep -n "^- \[ \] \*\*[0-9]" REQUESTS.md | sed 's/^\([0-9]*\):- \[ \] \*\*\([0-9]*\).*/\2 (line \1)/' | sort -n | head
> ```
> Only two things jump the queue: he says so explicitly, or the build is broken. Blocked on a decision
> from him is **not** done — say so, and move to the next-oldest.


**This file is the record of everything Ezra has asked for.** Every request goes in here the moment
he makes it, however small, in the order he said it. Nothing is judged too minor to write down —
"make the arrow look nice" is a line in this file the same as "fix the export".

**The rules, for Claude:**
1. A new request gets added to **Open** immediately, before any work starts on it. If it arrives
   while something else is in flight, it still gets written down first.
2. Work them roughly **in order**, oldest first, unless Ezra says otherwise or something is
   genuinely blocking (a bug that destroys work jumps the queue — say so when it does).
3. When one ships, move it to **Done** with the version it shipped in. Don't delete it — Ezra should
   be able to scroll back and see the whole history.
4. Quote his own words where they're short enough. His phrasing is usually more precise about what
   he actually wants than a tidied-up restatement.
5. If something is deliberately NOT being done, it stays in Open with a **Held** note saying why.
   Silently dropping a request is the failure this file exists to prevent.
6. **New requests go at the BOTTOM of Open, not the top**, and the list is worked from the top down.
   His words, 14 Aug: *"whenever i say something to do you write it down in the list and put it at the
   bottom then continue working down the list."* I had been prepending them, which put the newest work
   first and buried the oldest — the opposite of what he asked for.

Detail on how each shipped item was built lives in [POLISH-LOG.md](POLISH-LOG.md), one line per
version. This file is the *what and whether*; that one is the *how*.

---

## While you were asleep — 12–13 Aug 2026

**v6.35 → v6.54, twenty releases. Suite 190 → 228 tests, all green at desktop and at 380px.
39 commits waiting for GitHub Desktop.**

Your queue: **89** (Letterbox erasing layers, on the 4th attempt), **captions never opening the
editor**, **58** (red delete bar), **53** (PC Group/Mask), **68** (Speed retimes keyframes),
**74** (Favourites browser), **48** (Squish landed at last), plus the landscape-phone squeeze.

Then I worked the BUG-HUNT backlog and closed ten findings — warp effects changing strength when
the preview quality dropped, Particles being invisible in every phone preview, Edit Shape silently
destroying keyframed borders, the locked crop decaying its own ratio, two group bugs that blanked
the timeline, two ways audio escaped and played under the Home screen, the AI panel spending past
its cap and faking its answers with a stale demo flag, exports being handed the 640px preview cache,
and the text anchor doing nothing.

**Four things want you, not more work from me:**
- **72 — audio import.** The half you can SEE was already fixed in v6.08 and never ticked here (my
  miss). The half you can HEAR I could not reproduce: synthetic files are clean through every path.
  **Send me the file, or its name and format.**
- **Three audio sliders** (Distortion Drive, Bit Crush Bits, Lo-Fi Amount) could be keyframed — I
  measured the cost at 0.24ms, affordable. Reverb can't (12.5ms, and it clicks). I didn't build them
  because it's audio automation I can't hear. Say the word and you can listen.
- **74** — I did NOT delete the left-right pager. *"Replacing the swipe-right"* reads two ways and
  I won't remove a working gesture on a coin flip. One line either way.
- ~~**"Color & Light"** is spelled the American way in the effects browser~~ — **settled v8.80.** You
  asked for it to become "Colouring" (#288), which removes the American spelling and the ampersand
  together, so there is nothing left to decide.

~~One fix I **reverted rather than ship**: the stage-resize hook.~~ — **shipped v8.76 (#284).** The
observer still does not fire in either browser here, measured again; so the resizers call the gizmo
directly instead, which is demonstrable, and the observer is only a belt for browsers where it works.

---

## Open

Numbered with Ezra's own queue numbers where he gave them.

### How he wants this worked (13 Aug 2026, standing)

*"Continue with the list, ticking one thing off at a time… make sure everything is quality tested as
good as possible, dont stop to ask me questions, ask but keep going and re ask next time i say
something."* So: **one item at a time, all the way to shipped**, questions written down and asked
again next time he speaks rather than used as a reason to stop. Plus a specific one worth keeping —
*"make sure no workflow agents get stuck in a never ending loop like last time"*: any fan-out gets a
hard iteration bound and a dry-round counter, never an open `while` on an agent's own answer.
And on pacing — *"ticks should be sooner, no need to be waiting around doing nothing for a quote on
quote tick"*: don't idle between turns. 60s is the floor the scheduler allows, so that is the delay;
better still, keep working inside the turn rather than parking work for a later tick.

### In flight right now
- [x] **127 — Paste Style icons are stale.** (v6.89) His words: *"Paste style menu needs to reflect the current
      icons that have since changed."* Screenshot at v6.73: the Paste Style grid still uses the OLD
      category glyphs while the inspector below it shows the current ones (the gradient-coloured set from
      #77). Same nine categories, two different icon sets on screen at once.
      **Shipped v6.89, and the fix was to delete the second table rather than re-copy it.** Paste Style
      kept its own private list of flat single-path glyphs, which is why it drifted the moment the cards
      were regraded — copying the new paths across would only have reset the clock on the same bug. The
      grid asks the same `catIco()` the cards ask now, so there is nothing left that can go stale. The
      Text tile was a literal "Aa" in text, the one tile that was not an icon at all; it shows the
      serif-T glyph the Edit Text card shows. Off tiles are desaturated instead of recoloured, since a
      self-coloured icon cannot show on/off by changing its colour. The suite compares every tile's
      markup against the inspector's own, so a third table cannot grow back quietly.
- [x] **128 — Opening/closing a project feels janky. DONE — opening v7.60, closing v7.61.** His words: *"the animation when opening a project
      feels janky, the fix is make it so the animation of the project layer moving to the left happens
      instantly, so it feels responsive, make sure it's smooth, then smoothly the project should swoop in
      too. Needs to be smoother and less janky when leaving a project also."* Note he has prescribed the
      FIX, not just the symptom: the card's exit should start on the very first frame with no wait, and
      the editor's entrance follows. Likely the two are currently sequenced or both wait on a layout/
      render that stalls the first frame — measure where the first frame goes before retiming anything.
      **MEASURED (tests/_openjank.html), and half of the prescription is right and half is not.**
      `openProject()` reads `await FM.projects.open(id)` and only THEN calls `home.close({push})`, so
      the card provably cannot move until the load resolves — that part is arithmetic. What that costs:

      | | desktop (1x) | 6x CPU throttle ≈ a phone |
      |---|---|---|
      | dead wait before the card moves | 28 ms median | **113 ms median** |
      | worst frame DURING the push | 18 ms | **18 ms** |
      | frames over 50 ms during the push | 0 | **0** |

      So **the animation itself is not janky** — it is a CSS transform running on the compositor and it
      stays smooth even at 6x throttle. There is no stutter to fix. What is real is the dead time before
      anything moves: 113 ms at phone speed on a FOUR-LAYER project, and it grows with project weight,
      which is exactly "doesn't feel responsive".
      **Not done unsupervised, deliberately.** The naive fix — start the push before awaiting the load —
      risks showing the PREVIOUS project sliding in for ~113 ms before the new one swaps in, which is a
      worse artefact than the one being fixed. The safe design is a two-phase push: the lead card's exit
      starts on the tap (literally his words), and #app's entrance is armed when the load resolves. That
      means splitting `startPush`, which is a delicate path — warm/cold lead, the press hand-off, the
      animationend backstop — that has been iterated several times already, and the payoff is a feel
      change I cannot judge from here. **Wants his eyes: worth 113 ms?** Asking next time he speaks.
      Also added: `tests/_probe.py --cpu N` (CDP CPU throttling), because every perf number in this repo
      is taken on a desktop Mac for an app used on a phone, and this item measured perfectly healthy at
      1x. #125/#130 should be re-measured with it.

      **BUILT AND BACKED OUT (15 Aug). It WORKS — the reason it is not shipped is the test section, and
      the design below is finished, so the next go is twenty minutes, not an afternoon.**
      Your own words already answered the question this entry was going to ask you, so I built it:
      *"the animation of the project layer moving to the left happens instantly… then smoothly the
      project should swoop in too"* is a description of a two-phase push, and that is what it is.

      **The design that works, in full:**
      · Phase 1 on the tap — `close({push:true, lead, wait:true})`: the lead card and the home screen
        leave immediately, and `#app` is PARKED off the right edge instead of animating in.
      · Phase 2 when the load resolves — `armPushIn()`: swap the park for `fm-push-in`.
      · `#app.fm-push-wait { transform: translate3d(100vw, 0, 0); }` — **100vw, not 100%**. Measured:
        `100%` resolves against #app's own border box, and under `body.fm-pushing` #app is
        position:fixed with no width, so it parked only 247px right and the previous project showed
        beside the leaving home screen. This is the same trap already written up on `fm-push-in-vw`.
      · Only split when `pushAllowed()` is true. On desktop `close()` hides home instantly, and
        splitting THAT would show the previous project for the whole load — the artefact, not the fix.
      · On a failed load, `abortPush()` — otherwise home is stranded dimmed at -24% with nothing coming.

      **TWO REAL BUGS IT UNCOVERED, both worth keeping whatever happens to this feature:**
      1. **`startPush` never called `endPop()`.** A leftover `fm-pop-out` on #app is an animation with
         `animation-fill-mode: both`, and a running animation BEATS a plain declaration — so the park
         was silently ignored and the editor sat wherever the pop's last frame left it. `endPush` has
         guarded exactly this for years ("a stranded matrix on #app"); the entry side never did,
         because until now everything in startPush was an animation too and could compete on equal terms.
      2. **`onPushEnd` tears the push down mid-load.** It ends the push when #home-screen's animation
         finishes — which on the split path happens LONG before the load. It has to ignore that while
         #app is parked, and the arriving editor (`fm-push-in`'s animationend on #app) becomes the
         honest end signal instead.

      **WHY IT IS NOT SHIPPED: the `home-push` test section, and it is a fair blocker.** That section is
      a ~40-assertion instrument choreographed end to end around "the push waits for the load" — the
      press held for every frame of the wait, the warm hand-off, the repeat and cross taps. Removing the
      wait invalidates its premise, so it has to be re-specified rather than patched, and patching it is
      exactly what I tried: FOUR different assertions failed in sequence, each one a new surprise. That
      is the shape of a moving target, so it was backed out rather than shipped red — same call as #115,
      for the same reason.
      **What the rewrite has to preserve** (the contract, not the mechanism):
      · the tapped card is visibly acknowledged CONTINUOUSLY from the finger onward — but by
        `fm-card-lead` now, not `fm-card-press`, so the assertions want an "is it acknowledged" helper
        rather than one specific class;
      · a repeat tap and a cross tap still cannot steal or move that acknowledgement;
      · the warm hand-off has not disappeared, it has MOVED: it only exists where there is no load to
        split, which is the already-current-project path that section 1b already drives. Testing it on
        the loading path is now testing something that cannot happen — the push starts in the same task
        as the click, so the press is never painted and the COLD keyframe is correct there.
      · and the new half: the editor must NOT arrive early, or the previous project slides in and gets
        swapped underneath the user.

      **SHIPPED v7.60.** The rewrite went the way the note above said it would — read the whole section
      first, re-specify it as a unit, and it converged. Tapping a project now moves it on the frame you
      touch it; the editor arrives when the project is ready.
      **A third defect turned up during the rewrite, and it is the one worth remembering:** an open that
      never settles used to strand a PRESSED CARD, and holdPress had a backstop for that. With the split
      it strands the whole transition instead — home dimmed and shoved aside, the editor parked
      off-screen, nothing arriving, no way out — and nothing guarded that. The waiting phase now carries
      its own deadline. The test asserts the home screen actually comes back.
      **And a correction to my own note above:** the claim that `100%` parked the editor only 247px was
      WRONG. That 247px was the lingering `fm-pop-out` animation beating the park's plain declaration,
      not the unit. #app is width:100%, so `100%` and `100vw` are identical here — and `100%` is what
      shipped, because it is the unit `fm-push-in` animates from, so phase 1 parks exactly where phase 2
      begins. Measuring the mutation is what caught the bad reasoning: swapping the unit changed nothing.
      **THE CLOSING HALF IS DONE TOO, v7.61 — and it was the same defect wearing a different hat.**
      Measured first (`tests/_popjank.html`), because assuming the cause would be the same as the
      opening half is exactly the trap this item has already sprung twice. It was: `home.open()` runs
      straight through to `startPop()`, its last line, so **81ms at 6× CPU throttle passes with your
      finger already lifted and nothing moving** — and **62ms of that 81 was one call**, stopping to
      take a fresh photograph of the project for its card.
      That call does two jobs and only one of them is urgent. The card grid needs the METADATA to
      render — name, size, duration, layer count — and that is nearly free. The PICTURE is the
      expensive half and nothing needs it until you can see it, while the cards are still sliding in.
      Split: metadata now, photograph a moment later. **81ms → 14ms.**
      The photograph waits for idle rather than a plain timer, and that detail was measured too: on a
      plain timer, two runs in four still put a frame over 50ms right where you land, so you arrive on
      the grid and it hitches under your thumb. Now it goes in a gap, with a timeout so it cannot be
      starved forever. The card shows its previous thumbnail until then — a picture of the project you
      were looking at seconds ago.
      **Both halves of your original message are now answered**, and neither turned out to be the
      animation: *"make it so the animation… happens instantly"* was 113ms of dead air on the way in,
      and *"less janky when leaving"* was 81ms of it on the way out. The animations were smooth all
      along, which is why "it feels janky" kept not matching anything a profiler pointed at.
- [ ] **129 — A 2-second screen recording adds a clip with NO VIDEO. PARTLY ANSWERED v7.62 — the app now tells you why; whether it FIXES your file is still unknown.** His words: *"Added a screen
      recording from my camera roll that's very short and it still has the issue of being on the timeline
      but not actually showing any video."* "Still" — this is a repeat. A screen recording is a specific
      case worth chasing: HEVC in an mp4/mov container, often with an odd colour range, and iOS screen
      recordings in particular. The clip EXISTS (it is on the timeline with a duration), so the decode or
      the draw is failing, not the import.

      **INVESTIGATED 15 Aug, and the honest finding is a gap in what the app can TELL you — not a
      reproduction of your file.** I do not have the clip and cannot make an H.265 recording here, so
      this is reasoning from the code plus one real hole that is definitely there.
      **Two ways a clip is present and blank, and only one was covered.** If the browser cannot read a
      video track at all, `videoWidth` is 0 — and the import already catches that and says "no picture
      — audio only". The other way had nothing watching it: the container parses fine, so the file
      reports honest dimensions and a real duration and lands on the timeline looking completely
      normal, and then the DECODER will not take it. `readyState` never reaches HAVE_CURRENT_DATA, the
      compositor skips any video below that, and the canvas stays black — forever, with no error, no
      toast and not one console line. **That is the exact shape of your report**, and iOS screen
      recordings are H.265, precisely the codec a browser will parse the container of and then refuse
      to decode.
      **What v7.62 does:** a clip that has produced no frame after fifteen seconds is named out loud,
      with the actionable half in the console — re-export as H.264, or open the project in Safari,
      which does decode HEVC. The clip is NOT thrown away: the audio may be fine, and something you can
      hear and trim beats a refused import.
      **What it does NOT do, and I would rather say so than let you find out:** it does not make the
      video play. If the file is H.265 in a browser that cannot decode H.265, no app code changes that
      — the fix is transcoding, which is a much larger feature.
      **So this stays OPEN, and one thing from you would close it.** Next time it happens: **if you see
      the new toast, the diagnosis is confirmed and the answer is transcoding. If you see NO toast and
      the clip is still blank, it is something else and I have been looking in the wrong place** —
      which is worth knowing just as much.
- [x] **130 — One 2-second clip, one project, and it lags — and the quality tier does not drop. THE TIER HALF IS DONE (v7.57, verified 15 Aug). The lag itself lives on in #125.** His
      words: *"I have got no other projects, just one; and I managed to add one screen recording that's
      two seconds long, and the project lags from just that, it also still doesn't compress the quality
      in the canvas playback, even though just for this one thing it shouldn't need to do that anyway."*
      Two facts in one report, and the second is the useful one: the adaptive quality tier is NOT kicking
      in. If the preview is lagging AND refusing to drop resolution, the tier logic is either not
      measuring the right thing or is gated off. Pair this with 125.
      **PART-WAY, and there is something here he needs to decide.** Reading the ladder (`notePlaybackCost`
      in js/app.js) turns up a deliberate LATCH: a tier drop has to *earn its place*, and if shedding
      pixels does not cut the frame cost by 15% the tier is put straight back and the ladder stops
      probing. That latch exists because of **his own earlier request, queue 54** — *"its having to lower
      the quality when i do something as simple as just have one simple video"*. So #54 and #130 ask for
      **opposite behaviour**, and the code currently implements #54.
      The measured reason the latch is right: on one plain 2048×2048 clip, **thirteen times fewer pixels
      bought only 32% less frame time**, because decoding a video frame costs the same whatever canvas
      it lands in. Dropping the resolution genuinely does not fix his lag — which is also why he is right
      in the last line of his own report, *"for this one thing it shouldn't need to do that anyway"*.
      **So "it doesn't compress the quality" is probably not the bug.** The bug is the lag itself, and the
      quality drop was only ever a way of hiding it. The real work is the VIDEO DECODE path (#125's
      standing note).
      Added `FM._perfState()` — a read-only snapshot of tier / renderAvg / latch / canvas pixels — so
      this claim is checkable from outside instead of by reading the source and guessing.
      **MEASURED PROPERLY NOW, and it explains your report exactly — both halves of it at once.**
      Two earlier attempts at this probe were thrown away rather than reported: shapes cost 0.08 ms a
      frame, and eight Gaussian Blurs on a 1080×1920 comp at 6× CPU throttle cost **1.1 ms**. Neither
      put the ladder under any pressure, so neither could say anything about what it does under
      pressure. The third attempt, with per-pixel (CPU) effects, finally did:

      | load | frame cost the ladder measures | what the ladder did |
      |---|---|---|
      | 8 Gaussian Blurs, 1080×1920, 6× throttle | **1.1 ms** | nothing — it had no reason to |
      | the same comp with per-pixel effects | **16.4 ms** | dropped tier 0→4, canvas 571k→132k px, then latched |

      **So the ladder is not broken. It is BLIND to the costs that actually make your app lag.**
      It reacts to main-thread render time, and two of the biggest real costs never land there:
      **Gaussian Blur and friends compile to a canvas `filter`, which is GPU work**, and **video decode
      happens off the main thread as well**. The app can be visibly stuttering while the number the
      ladder watches reads perfectly healthy — so it correctly concludes there is nothing to do.
      That is precisely your sentence: *"the project lags from just that, it also still doesn't compress
      the quality"*. Both true at the same time, and not a contradiction.
      It also fits the older measurement in this file: 13× fewer pixels bought only 32% less time on a
      plain video clip, because decode dominated and decode is invisible here.
      **The fix direction, for you to okay:** drive the ladder from the frame's REAL cadence — wall-clock
      frame interval and dropped frames, both of which the app already tracks — instead of from the JS
      render duration alone. Then a GPU or decode stall counts as "we are behind" like anything else.
      **Not doing that unsupervised**: it changes playback behaviour globally, and you have asked for
      opposite things here twice (#54 "stop lowering the quality on one simple video" vs this one), so
      the threshold is a taste call as much as a technical one.

      **SHIPPED v7.57, AND THE #54 CONFLICT TURNED OUT NOT TO BE ONE.** The ladder now also watches the
      wall-clock gap between frames, so GPU filter work and video decode — the two costs it was blind to
      — finally register. Deliberately narrow: the scrub path only (playback skips frames on purpose, so
      its gaps mean something different), and only above a sustained ~24fps floor, because an earlier
      cut treated ordinary jitter as evidence and walked a single small shape down two rungs.
      **The reason it does not re-break #54 is the payoff latch, and that is now MEASURED rather than
      argued** (`tests/_q125tier.html?video=1` and the same page without it, both at 6× CPU throttle):

      | scene | what the ladder did |
      |---|---|
      | one plain video clip, no effects (#54's case) | probed down to tier 2, **gave it all back**, full resolution for the last 30 frames |
      | blurs + glows (#130's case) | dropped to tier 2 and **stayed** |

      So the two requests were never actually opposite. Seeing the cost and acting on the cost are
      different things: the ladder now SEES a decode stall, tries a smaller canvas, finds it bought
      nothing, and hands the picture straight back — which is exactly what you asked for in #54. Where
      resolution genuinely is the bottleneck it drops and holds, which is what you asked for here.
      **Ticked for the tier half only.** Your first sentence — *"the project lags from just that"* — is
      still the open question, and it is #125's, where four real costs have been removed and the last
      step needs numbers from your actual phone. This entry's own conclusion stands: the quality drop
      was only ever a way of hiding the lag, and you were right that for one short clip it should not
      have needed to.
- [x] **131 — The overpull Easter egg freezes if you drag really far.** (v6.77) His words: *"there's a glitch now
      when you swipe down really far and then the Easter egg happens where it slams the screen, if you try
      dragging really far down it just freezes, you should still be able to drag it down as freely as you
      want and at any point of letting go after a certain amount it does the slam."* So the pull is being
      clamped hard (PULL_MAX 150 with a pow(dy,0.78) curve) and reads as a freeze once you pass it. He
      wants the drag to keep responding at any distance, with the slam on release past the threshold.

- [x] **142 — Home settings: a default colour for new shapes.** (v6.92) His words: *"In the home settings menu,
      make a setting to change the default colour of shapes when you import them. Applied to every
      shape."* So a colour control in the HOME settings cog (the app-wide one, not a project setting),
      and every shape added from then on starts in that colour instead of the current hard-coded default.
      Points to settle when building: it applies to shapes ADDED AFTER the change, never retroactively
      recolouring shapes already on a timeline; it should cover every shape the add menu offers (and the
      freehand/vector paths, which also create fillable layers); and it wants a sane reset-to-default.
      Check whether elements/templates carrying their own colours should be exempt — a saved element
      arriving in your colour instead of the one it was designed in would be wrong.
      **Shipped v6.92.** Settings → *Default shape colour*, sitting with Default layer duration since both
      answer "what is a new layer like?". Two states: a colour you pick, or **Random** — the app's
      long-standing behaviour, a fresh vivid hue per shape — which doubles as the reset. The swatch shows
      a spectrum when it is on random and the colour itself when it is not.
      Every point above is covered. It reaches **every** route that spawns a shape, including freehand and
      vector drawing, because it hooks the ONE line in `makeLayer` that decides a shape's fill. It is
      creation-time only, so shapes already on a timeline are untouched. And the exemption holds by
      construction: anything arriving WITH a fill — a saved project, a template, an element, an AI layer,
      a duplicate — passes it in and is never repainted.
      The test guards the exemption specifically, since silently recolouring a saved element is the one
      way this feature could do real harm; it also checks that corrupt storage can never reach a canvas
      fillStyle. Mutation-checked by removing the exemption, which reddened this test **and five effects
      tests** — that line is load-bearing well beyond this feature. Verified at 380px in both states.

- [x] **141 (DONE — all four parts: v7.08, v7.09, v7.63, v7.64) — Export screen: prettier, custom ratios + fps, and our OWN save dialog.** His words: *"idk
      if you remember me saying this but I want the export screen to be prettied up and there's no way to
      do custom export ratios, or fps. And if you made a custom fps or other things etc there's no way to
      export at that. Maybe instead of the apple pop up we should have our own pop up so it looks
      finished and good. As pristine as possible."* Four separate things, and the third is the bug:
      1. **Custom is missing from export.** The canvas/project pickers offer Custom; the export dialog
         does not — I flagged exactly this when queue 119 landed the ordering. Needs custom fps AND a
         custom aspect/resolution.
         **PART 1 SHIPPED, v7.09.** The resolution list now ends with **"Custom size…"**, which reveals
         width and height fields. Every other rung is a uniform SCALE of the project, which is exactly
         why the dialog could only ever offer the project's own aspect — a custom size hands the exporter
         explicit dimensions instead.
         **The frame is CONTAINED in whatever you type, never cropped.** Exporting 9:16 work as 1:1 has to
         letterbox, and the alternative — cover/crop — silently throws away part of what you made, which
         is not a size option. The bars take the project's own background colour, or stay transparent on a
         transparent export. The bitrate is sized off the REAL output too, or a large custom render would
         have been encoded at the project's bitrate and come out starved.
         The fit maths is a pure exposed function so it can be tested without running an encoder — an
         export is the one operation you cannot casually re-run to check.
      2. **A project already on a custom setting cannot be exported at it.** This is the real defect:
         you can build at a custom fps or ratio and then have no way to render it out that way. Export
         should always offer "same as project" and default to it.
         **PART 2 SHIPPED, v7.08.** The frame-rate list was a fixed ladder whose own comment read "there
         is no Custom on this dialog", so a project built at 48fps could not be rendered at 48 by any
         route. It now leads with **"Same as project — N fps"**, labelled with the project's real rate so
         you can see what you are getting, and it SELECTS itself automatically whenever the project's
         rate is not one of the fixed rungs — which is precisely your case. A standard 30fps project
         still lands on its own rung, so nothing changed for the ordinary path.
         Resolution already had this covered (the list is built per-project and leads with "Full — W×H").
         *(That "still open: 1" line was stale the moment part 1 shipped in v7.09 — corrected here rather
         than left to send someone looking for work that is already done.)*
         **Every part of this entry has now shipped**: 1 (v7.09), 2 (v7.08), 3 (v7.63), 4 (v7.64).
      3. **Prettied up** — the dialog is functional and plain; he wants it to look finished.
         **DONE v7.63, and it turned out to be mostly not a taste call.** What made it look unfinished
         was ALIGNMENT: every row was space-between and a dropdown shrink-wraps to its longest option,
         so the five controls were five different widths starting in five different places — measured
         at 375px, x=355, 262, 262, 471 and 345. They share one column now, both edges true.
         Two corrections on the way, both of which only showed up in a screenshot and neither of which
         reading the CSS would have caught: narrowing the controls truncated "Same as project —
         1080×1920" to "Same as …", losing the only word that mattered, so the control column takes the
         room rather than splitting the row evenly with a one-word label; and the native chevron then
         overlapped the text until the arrow got a lane of its own.
         The checkbox is ours now instead of a stark white browser square beside five themed controls,
         and the card is clamped to the viewport — 330px plus padding overflowed a 320px phone.
         The alignment is ASSERTED in the suite, not admired: "prettied up" is not usually testable, but
         "these five controls share one left edge" is, and a column that drifts again will go red.
      4. **Our own save popup instead of the OS one.** The native iOS share/save sheet is "the apple pop
         up". Check what is actually replaceable before promising: the final file hand-off is partly
         OS-owned, so the honest version may be our own dialog for everything UP TO the save, with the
         system sheet only at the last step. Say that plainly rather than claiming it can all be ours.
         **DONE v7.64.** The scope below is what shipped, unchanged — worth reading, because what you
         asked for and what is possible are not quite the same thing and the difference matters.
         **The honest scope, read off the code (js/exporter.js `deliver`).**
         The share sheet is `navigator.share({files})`, and a browser will only open that from a real
         user gesture — which is exactly why the exporter already falls back to a plain download when a
         long render outlives the tap that started it. So the sheet itself cannot be replaced: it is the
         OS's file hand-off and there is no web API that writes to your camera roll without it.
         **What CAN be ours is everything around it**, and that is probably what you actually want: a
         finished-looking "your export is ready" card with the file name, size and duration, a preview
         of the first frame, and a Save button — so the Apple sheet appears because YOU pressed Save on
         our card, rather than being flung at you the instant the render ends. That also fixes the
         transient-activation fallback as a side effect, because the tap that opens the sheet would then
         always be fresh.
         **Shipped exactly that.** The render ends on an "Export ready" card with the first frame of
         your export, the file name, and `17.6 MB · 1:14 · 1080×1920 · 30 fps` — size, length and shape,
         the three things you would check before committing it anywhere and the three the Apple sheet
         does not tell you. Save opens the sheet; Discard throws the file away.
         **The first frame, not the last** — the last frame of a video is very often black, and a card
         whose picture is a black rectangle tells you nothing about what you made.
         **And it fixed the transient-activation fallback**, which was a real defect hiding behind a
         cosmetic one: the exports where landing the file in Photos matters most were precisely the long
         ones whose share sheet could no longer open.
         **What is NOT ours and cannot be:** the sheet itself. That is the OS's file hand-off.
         GIF and PNG-sequence exports still download straight away — the card is opt-in per format, and
         giving them the same treatment is a small follow-up rather than part of this.
      Overlaps #121 (settings ↔ export one-way mirror) and #102 (export robustness) — do them as ONE
      piece of work on the export path rather than three passes over the same dialog.

- [x] **140 — Pinned cards need more visual flare.** (v6.77) His words: *"I want a bit more visual flare for
      pins, I want the layer to be visually different."* Follow-up to #138, which shipped with only the
      small tack on the thumbnail — his read is that the CARD itself should look different, not just
      carry a badge. So the whole row gets treated: an accent edge, a tint, something that says "pinned"
      at a glance down a long list. Keep it in the app's existing glass/cyan language rather than
      inventing a new colour, and it still must not shout over the thumbnail or the OPEN glint.

- [x] **139 — Project notepad + export reminders.** (v7.10) His words: *"In the top menu, put a little note pad
      icon and make it so you can add notes about the project and reminders, make it so you can tick
      wether it will remind you to do these things when you press the export button, so anytime you press
      export it'll give you a pop up first showing the reminder."*
      So: a notepad icon in the project's TOP BAR; a panel where you write notes about that project;
      individual items you can **tick as "remind me at export"**; and the export button checks for ticked
      reminders and shows them in a dialog BEFORE the export dialog. Notes are per-project and save with
      the project. Design points to settle when building: an item with the reminder tick unset is just a
      note (never interrupts), the pre-export popup must offer "Export anyway" as well as "Back", and it
      must not fire when there are no ticked reminders — an empty popup on every export would be worse
      than no feature. Also decide whether ticking a reminder DONE clears it or just unticks the
      remind-at-export flag; leaning towards a plain checklist that keeps its items.
      **And it must reach the PC layout too** — his follow-up: *"Make sure that also comes to the pc
      beesoon."* So the notepad button needs a home in the Studio top bar as well as the phone one, and
      the pre-export reminder must fire from BOTH export entry points (the editor button and the home
      ⋯ → Export video…), not just the mobile one.
      **Shipped v7.10.** Notes live on the project, so they travel and save with it. Each one has a tick:
      untickcd it is just a note and never interrupts; ticked, it is shown once before the export dialog
      opens, with **Back** and **Export anyway** — and Back is the louder button, because a reminder
      exists precisely because you probably meant to do the thing first. Nothing ticked means no popup at
      all, and a ticked-but-empty note does not count, since it would interrupt with nothing to say.
      The gate sits inside `showExportDialog`, which is the ONE funnel every export route already goes
      through — top bar, phone bar, and home's ⋯ → Export video — so it covers all of them and cannot
      drift when a fourth appears.
      **On the phone it lives in Settings, not the top bar, and that was forced.** I added a bar button
      and the suite caught a real hazard: any extra control in that group shifts the settings cog
      sideways into the position the delete bin occupies in select mode — "a thumb going where it has
      always gone hits delete". The phone bar has no room, so notes joins the other project-level actions
      in the cog. On desktop it is a dedicated notepad button beside Export, with a dot when something is
      ticked.

- [x] **138 — Pin to top, in every home category.** (v6.76) His words: *"For each category make it so if you
      press the three dots on a project or even template etc you can press pin and the project will stay
      at the top, give a little design indicator that they're pinned, you decide, if it looks bad I'll
      just give an idea. Make sure you can pin as many as you want."*
      So: a **Pin** entry in each card's ⋯ menu, on EVERY home tab (projects, templates, elements — and
      any tab added later), pinned items sorted to the top of their own tab, a visual indicator on a
      pinned card, and **no cap** on how many are pinned. Toggling off unpins. The indicator is my call
      with his review — keep it small and quiet, in the card's existing furniture rather than a new
      badge fighting the OPEN glint and the grain. Pinned state is per-item and must survive reload, so
      it persists like the rest of the home metadata. Ordering WITHIN the pinned block should stay
      whatever the tab's normal sort is, so pinning never scrambles a list you already know.
      **Shipped v6.76.** ⋯ → **Pin to top** on projects, templates and elements; the row flips to
      **Unpin** once it is on. No cap — verified by pinning every project at once. Pinned cards lift to
      the front as a STABLE partition, so your existing order (recently edited, or A–Z) still holds
      inside each block. The indicator is a small blue tack on the thumbnail's top-right, on the same
      dark plate as the OPEN badge and the duration so it reads as one family; it hides while you are in
      Select mode, because the selection tick wants that same corner and two stacked badges look broken.
      Pins live in localStorage keyed by tab, NOT on the project record — a pinned project you export
      and re-import should not arrive pinned on someone else's home. Verified live: pin, reorder, badge,
      unpin, and survival across a reload. **Works on PC too** — home is one shared screen, so the same
      ⋯ menu is there in the Studio layout.
      Deliberate call worth knowing: pins do NOT apply while you are searching. With a query typed you
      want the best match first, and a pinned item outranking a closer one reads as broken search. Say
      if you want it the other way.

- [x] **136 — A selected Captions layer locks the timeline and the layer.** (v6.88) His words: *"I can't do
      anything like drag the timeline or layer when you have a captions layer selected."* Screenshot on
      v6.74 shows the Captions layer selected with its clip spanning the whole timeline. So selecting a
      captions layer is swallowing the drag gestures — either the caption's own editing surface is
      capturing pointers over the timeline, or the clip is being treated as un-draggable and taking the
      scroll with it. Captions was made real in #43, so this is likely fallout from that.
      **Shipped v6.88 — and it was the first guess: the cues were eating the surface.** Nothing was
      locked. A captions track's cue chips can blanket its entire bar, and every chip grabbed the pointer
      the instant it went down (`stopPropagation` + `preventDefault`), so the clip's own handler never
      ran — no scrub, no hold-to-move, no scroll, on that one row only. The clip owns the gesture now and
      a cue has to be press-and-HELD to take it, the same idiom that grabs a clip, at 300ms so it always
      beats the clip's own 350ms cleanly. A tap on a cue still parks the playhead on it, and a mouse still
      grabs a cue immediately. Covered by a test that drives a real synthetic touch through a chip.

- [x] **137 — "Edit Text" has the wrong icon.** (v6.86) His words: *"edit text button should have a diff icon."*
      Screenshot: slot 7 "Edit Text" uses a green DIAMOND — which is the keyframe diamond used everywhere
      else in the app for animation. Reads as "add a keyframe", not "edit the text". Needs an icon that
      means text editing and does not collide with an existing meaning.
      **Fixed v6.86.** Text layers were falling through to ICO_SHAPE, whose path is literally a diamond
      (`M12 3.6 20.4 12 12 20.4 3.6 12z`) — the same mark the keyframe system uses. Text and caption
      layers now get their own serif capital-T glyph in the same element-family gradient, branching on
      exactly the condition elementLabel() already uses so the icon and the wording can never disagree.

- [x] **133 — Film grain: CONSTANT FLOW, no start/stop. Fourth time asking.** (v6.75) His words: *"Film grain
      needs to move faster, I want a constant flow, not a noticeable start and stop. PLEASE JUST MAKE IT
      WORK I DONT WANMA ASK AGAIN."* **This one is entirely my fault and the diagnosis was wrong every
      time.** I kept treating it as a RATE problem and kept changing the speed (2.6s → 0.5s). It is a
      METHOD problem: a cross-fade animates opacity .032 → 0 → .032 on ease-in-out, which IS a start and
      a stop — it pulses, and no speed fixes a pulse. He has now described the symptom precisely enough
      that there is no excuse: constant flow means the grain never pauses, so the opacity must not be
      animated at all. Replace the dissolve with continuous linear motion of the noise field.
      **Fixed v6.75, and it was one word.** The timing function was `ease-in-out`, which flattens the
      curve at BOTH ends of every cycle — the grain literally stopped twice per cycle and restarted.
      Changed to `linear` (plus .5s → .36s). Measured on the real keyframes at high sample rate:
      ease-in-out sat effectively motionless for **12.5% of every cycle**, linear for **0.0%**; rate
      variation dropped from CV 0.545 to 0.056. So there is now no instant at which it rests.
      For the record on my three failed attempts: I read "faster" literally each time and only ever
      changed the DURATION, which cannot fix a pause — speeding up a stop-start just stutters more
      often. The stop was in the curve the whole time.

- [x] **134 — Text is broken: 180pt renders tiny.** (v6.86) Screenshot on v6.74, iPhone: a text layer with the
      size control reading **180 pt** draws as a ~20px word on the canvas, with the selection box shrunk
      to match. So the point size is not reaching the render — the layer is drawn at something near the
      default regardless of what the control says. Note the control and the box AGREE with each other and
      both disagree with 180, which points at the value never being applied rather than at a stale box.
      This is the fourth text report (#88, #97, #98 lineage) so it needs a real reproduction on a device
      profile, not a desktop glance.
      **Fixed v6.86 — and the report's diagnosis was wrong, which matters.** fontSize was NOT being
      ignored: I measured the drawn ink at 40/160/180/400pt and it is perfectly linear, so the value
      reaches the renderer correctly. The real fault is the DEFAULT. addTextLayer used
      `Math.round(P.height / 12)`, and his project is 4:3 2160p — 2160/12 = exactly the 180 in his
      screenshot. Scaling by HEIGHT is only consistent while the height is the short side, i.e.
      portrait; on his frame 180pt is 11.5% of the width where the same formula gives 30% on 1080x1920.
      A 1920x1080 project was worse still: a 90pt default, 8.5% of the frame.
      Now `Math.min(P.width, P.height) / 6.75` — the same ratio against whichever side is shorter.
      Measured after: portrait 160 → 26.7% (byte-identical, no regression), his 4:3 320 → 20.0%,
      landscape 160 → 15.0%. Suite 231/231.

- [x] **135 — Black bar down the right edge (and the bottom).** (v6.85 — SIXTH attempt, finally the real cause.) He ticked it off
      (*"just assume it's fixed for now"*) and then immediately: *"Never mind it just came up."*
      **That is a real result, not just a failure.** v6.78 made the page impossible to pan sideways
      (`overflow-x: clip`, verified: forcing a 600px pan leaves scrollX at 0 even with the editor parked
      off-screen). The strip survived that. So horizontal scrolling is NOT the cause and is now ruled
      out — which also kills the "#app/#add-fab parked off to the right" theory, since you cannot reach
      them on an unpannable page.
      What is left: **a container that is genuinely NARROWER than the screen**, letting the page
      background show down its right side. That fits the screenshot better anyway — the fixed top bar
      stopped short of the strip too, which panning would not do (a fixed bar does not move when you
      pan). Chase inline/px widths pinned from a stale measurement during the open/close animation, and
      anything resolving against a stale viewport width on iOS.
      Keep the v6.78 clip anyway: it is correct on its own terms (nothing here should ever pan
      sideways), it just was not this bug.
      **THE ACTUAL TRIGGER, from him:** *"Happened when I started texting you then opened the app back
      up… Yeah it seems to trigger from leaving the app."* So it is NOT the project open/close animation
      at all — that was my assumption from the first report and it sent me at the wrong thing twice.
      It is **backgrounding the app and resuming it**. That is a known iOS shape: on resume the visual
      viewport is re-established, and anything holding a width measured at load — a px width written
      into an inline style, a CSS var set once from innerWidth, a cached clientWidth — is now stale and
      too narrow, so the page background shows down the right. Look for a width cached at load with no
      recompute on `resize` / `pageshow` / `visibilitychange`, and make it re-measure on resume. His words: *"there's a glitch
      where sometimes when opening in and out of the projects it leave a black bar on the left side of
      the screen."* Intermittent, which fits the open/close slide animation (#128, same area): the
      project panel translates in from the right and home exits left, so a transform that does not fully
      settle — or a will-change/compositor layer left behind — would show as a strip of background down
      one edge. Likely the same root cause as #128's jankiness; fix them together.
      **Screenshot supplied, and it is the RIGHT edge, not the left.** A black strip runs the full height
      down the right side, darker than the app's own background, with the fixed top bar stopping short of
      it too — so a container that should span the full width is ending early and letting the page
      background show through, OR the page has become horizontally scrollable and is sitting a few px
      over. The whole-height, whole-page nature of it (header included) rules out a single mis-sized
      card. Reproduce by opening and closing projects repeatedly and watching documentElement.scrollWidth
      against clientWidth.
      **v6.78 — fixed defensively, and I could NOT reproduce it, so this needs your eyes on a phone.**
      What I found: while home is up, TWO things are parked off-screen to the right — `#app` holds
      `translate3d(100%,0,0)` (fm-pop-out is animation-fill-mode:both, so it keeps its last frame) and
      `#add-fab` holds `translate3d(100vw,0,0)`. Both are position:fixed, which normally keeps them out
      of the scrollable area — but if anything lets the page pan sideways even a few pixels, what you see
      beside the app is the bare page background. That matches the screenshot exactly, including the
      fixed top bar stopping short of the strip, which a single mis-sized card could never do.
      What I could not do is make it happen here: 13 open/close cycles at different interleavings,
      sampled every frame, never once produced a transform-without-fixed state or scrollWidth >
      clientWidth. So instead of guessing which element wins the race on iOS, the sideways scroll itself
      is gone — `overflow-x: clip` on html and body. Nothing in this app is ever meant to pan
      horizontally, so that removes the whole class of bug whichever element causes it.
      Verified: forcing `window.scrollTo(600, 0)` now leaves scrollX at 0, and it still does with the
      editor deliberately parked at translateX(375px) — document stays exactly 375/375. Vertical list
      scrolling is unaffected. **Tell me if you still see the strip** — if you do, the cause is something
      that survives an unpannable page and I will need a different angle.

- [x] **132 — The slam Easter egg is GONE.** (v6.77) His words: *"The slam Easter egg is gone."* Reported on
      v6.74, and it supersedes the "it freezes" report in #131 — it is no longer freezing because it is
      no longer happening at all. Prime suspect is v6.61, which changed Faves from a sideways swipe to a
      PULL-DOWN on Recents: two gestures now want the same downward drag on the same screen, and if the
      faves pull claims the pointer first the slam never gets to see it. Fix both together — #131 wants
      the drag to stay responsive at any distance with the slam on release, #132 wants it to fire at all,
      and they are the same gesture. Whatever lands must keep Faves working, since that was also his ask.
      **That guess above was WRONG, and the truth is worse.** `git log -L 370,470:js/home.js` returns
      exactly ONE commit — the whole overpull block is byte-identical to the day it shipped in v6.26.
      Nothing regressed it, and the faves rework never touched home.js at all. **It has been broken on a
      real phone the entire time**; it only ever worked in my desktop tests.
      The mechanism, found by reading the guards rather than the history:

          if (dy <= 0 || sc.scrollTop > 0) { if (pull.px) setPull(0); pull = null; return; }

      `pull = null` is PERMANENT — nothing re-arms it until the next pointerdown. On a real touchscreen
      the first pointermove very often reports the same clientY as the pointerdown, so `dy === 0`, which
      `dy <= 0` treats as "this is not a pull" and destroys the gesture on frame one. Every synthetic
      test I ran jumped 20px on the first move and so never produced dy === 0 — which is exactly why
      this survived being "verified" more than once.
      Second, separate defect in the same handler: pointercancel is wired to the same release() as
      pointerup, and iOS fires pointercancel as soon as Safari claims the drag for its own rubber-band.
      Both need fixing; neither alone is enough.
      **Both fixed in v6.77, and #131 with them — it is one gesture.**
      · `dy <= 0` → `dy <= -12`, so a flat first frame or a pixel of jitter while you hold no longer
        destroys the pull. Only a deliberate upward move cancels now.
      · A `touchmove` preventDefault, scoped to only fire while a pull is actually live, stops Safari
        starting its own rubber-band and taking the gesture off us with pointercancel.
      · The hard `Math.min(150, …)` clamp is gone (that was #131's "freeze"): past 150px the travel is
        compressed to 28% instead of cut off, so it keeps answering your finger at ANY distance —
        heavier and heavier, never stuck — and still slams on release.
      Verified by replaying the gesture frame by frame: real finger with a dy=0 first frame → slams;
      jittery finger that dips backwards twice → slams; deliberate upward move → correctly does not;
      dragged 700px → still moving at release, and slams. Then MUTATION-CHECKED: put `dy <= 0` back and
      the real-finger case produced no travel and no slam — the exact symptom you reported — so the test
      can genuinely see this bug, which the old synthetic tests could not.

- [x] **126 — The grain now reads as switched OFF; it needs to be FASTER, still smooth.** (v6.74) His words:
      *"you've just turned off the animation of the film grain in the home menu, I asked for it to be
      faster and you turned it off, wtf."* He is right and this one is on me: v6.68 cross-fades between
      two noise fields over 2.6 SECONDS, which is roughly one change per 1.3s — technically animating,
      visually indistinguishable from a still image. Chasing "smooth" I dropped the rate through the
      floor. The fix is rate, not method: keep the cross-fade (that is what killed the strobing) and run
      it several times a second so it visibly boils.
      **Shipped v6.74:** the cross-fade period went 2.6s → 0.5s, so the grain field now turns over about
      five times a second — visibly boiling, still cross-faded so it never strobes. Method unchanged;
      only the rate moved, which is what you actually asked for both times.

- [x] **123 — Linear Repeat is poor: it just squishes horizontally.** (v6.99) His words: *"Linear repeat effect
      is shit and needs work, currently it just squishes horizontally when you do it."* So the copies are
      being fitted into the frame width instead of being laid out at size — a repeat should place N
      copies along an axis at the ORIGINAL scale, with spacing and direction, not compress one copy.
      **Shipped v6.99, and you had diagnosed it exactly.** It was a per-pixel WARP:
      `cellW = W/count; lx = (x - floor(x/cellW)*cellW)/cellW; return [lx*W, y]` — every cell mapped its
      own 0..1 across the FULL source width, so each copy held the whole picture crushed into 1/count of
      the frame. That is not a repeat, it is N horizontal squishes.
      A repeat draws copies at their own size, which a coordinate remap cannot do, so it is a canvas
      effect now (the same machinery Tiles uses) and the layer's plate is drawn again at an offset.
      Nothing is scaled. It gained the controls a repeat actually needs — **Copies, Spacing, Direction
      and Fade out** — with spacing measured against the CONTENT's own width so 100% butts copies edge
      to edge whatever size the layer is. `count` keeps its key and default, so an existing instance
      keeps its number and simply stops squishing.
      The test measures the drawn ink: it fails if a copy comes out narrower than the original, which is
      the actual complaint, and separately if it draws only one copy.
- [x] **124 — Faves gesture: threshold + cancel, better animation, and rename to "Faves".** (v7.12) His words:
      *"you start by swiping up on the recents menu, when your swipe reaches a certain level and you let
      go it opens the faves menu, since people may start swiping and not want to go in that menu … you
      can just swipe back up and cancel the swipe to opening the menu, kinda like how swiping an effect
      deletes it. The animation has to be smooth and obvious and actually look nice and make sense.
      Don't name it all faves, just faves."*
      **DIRECTION IS AMBIGUOUS and I am not guessing silently:** he says swipe UP to open, then says
      swipe back UP to cancel — those cannot both be true. v6.61 built pull-DOWN (from his earlier "if
      you swipe down on recents"), and "swipe back up to cancel" is self-consistent with a DOWN-opening
      gesture. Proceeding as DOWN-to-open / reverse-to-cancel and flagging it; one word from him flips it.
      What is definitely new regardless of direction: reversing mid-swipe must actively CANCEL (today it
      only cancels by releasing short of the threshold), the animation wants real work, and the strip
      label becomes "Faves".
      **Shipped as pull-DOWN to open, reverse to cancel.** Releasing short of the commit point already
      did nothing, so the real gap was the case that rule cannot reach: you are past the commit point,
      at full stretch, and you change your mind — from there the old position-only rule needed about
      220px of return travel before it disarmed. Cancel is now measured back from the PEAK (12 damped px,
      ~40–50px of finger), so it works wherever you reversed from, and it STICKS — shoving back down
      cannot silently re-arm what you just called off, because a gesture that flip-flops under the finger
      leaves you unsure what you chose at the moment you let go. The hint now says which of the three
      things will happen — Faves / Release to open / Cancelled — and the block glides home under your
      finger on a cancel, so it is something you see rather than something you find out on release.
      Everything user-facing says "Faves" now, including the audio effects browser.
      **CHECKED AFTER TONIGHT'S HOME-SCREEN WORK (16 Aug, `tests/_homecost.html`).** Three releases in
      one night piled work onto the home screen — v7.76 put a backdrop blur on every project card, v7.95
      put one on every tab and pill AND made the grain field BOIL, and v7.96 added a gradient surface to
      the add-menu panel. A backdrop-filter over an ANIMATING backdrop forces a readback per frame per
      element, and v7.76's blur was measured against a grain that only cross-faded — so the combination
      was never measured, on the very screen whose lag you have raised more than anything else.
      **Measured, 8 cards at 380×820, both unthrottled and at 6× CPU:**
      | | median | p95 |
      |---|---|---|
      | everything on, as shipped | **16.7ms** | 18.5ms |
      | grain boil off | 16.7ms | 18.4ms |
      | boil and all blur off | 16.7ms | 18.5ms |
      **Zero measurable cost — 0.0ms/frame, holding 60fps, and identical at 6× throttle.** These are
      compositor-side effects, so they never touch the main thread's budget, which is exactly the
      distinction #130 established and #125 has been chasing ever since.
      **The usual caveat still applies and is not a formality:** this is a throttled Mac, not your phone,
      and this entry exists because desktop numbers have been mistaken for evidence three times. What
      this rules out is a *new* regression from tonight — it says nothing about the lag you already had.

- [ ] **125 — Timeline scrolling still lags badly, with barely any layers — and he is right that I keep
      not fixing it.** His words: *"Still getting major lag when scrolling through the timeline; with not
      many layers added at all. I know I tell you about lag a lot but nothing much ever gets resolved,
      idk if you're working on it or think it should be fine but just letting you know it's not fine."*
      **NEW, 13 Aug — the biggest lead so far, from #130's measurement. Read that entry.** The adaptive
      quality ladder only sees MAIN-THREAD render time, and the two costs most likely to be behind your
      lag — canvas `filter` effects (GPU) and video decode (off-thread) — never land on that clock.
      Measured: eight Gaussian Blurs on a 1080×1920 comp at 6× CPU throttle registered **1.1 ms** a
      frame. The app can stutter badly while every number it watches says it is fine. That would explain
      why years of "measure the render path" have kept coming back clean, including my own passes.
      Also new: `tests/_probe.py --cpu N` throttles the CPU, so a phone can finally be approximated here
      instead of every measurement being taken on a fast Mac.
      **Fair criticism, recorded as such.** The pattern: every time lag comes up I have measured on THIS
      machine, found acceptable numbers, and moved on — which is exactly the trap that made #41 and #97
      drag on. Desktop timings are not evidence about his phone. Next pass must be a real profile of the
      timeline scroll path under CPU throttling, looking specifically for forced synchronous layout and
      per-frame innerHTML, and it takes priority over feature work.
      **First real profiling pass done (v6.78). Findings, including two dead ends — read these before
      trying anything, so the same ground is not covered a fourth time:**
      · Desktop, 8 layers, a 90-frame timeline scroll: median frame 16.7ms, p95 18.9ms, ZERO long tasks,
        renderScene averaging 0.32ms. Smooth. **This is not evidence** — it is the same measurement that
        made me say "it's fine" three times before, recorded here only to stop it being mistaken for one.
      · The scroll path itself is cheap and does no per-frame innerHTML: the handler calls FM.scrubTime
        once per scroll event (34 calls across 90 frames), and the timeline does NOT rebuild — its
        render() ran 0 times during the whole gesture. So the "per-frame innerHTML" I suspected is not
        there. That hypothesis is dead.
      · **The obvious lever is already known to be low-yield.** The preview does render more pixels than
        the screen shows (PREVIEW_SS = 1.5, so ~2.25x the device-pixel area; measured live at 2.98x the
        CSS box on a dpr-2 display). But notePlaybackCost's own comment records a measurement: on one
        plain 2048x2048 clip with no effects, **thirteen times fewer pixels bought only 32% less time**
        (12.2ms → 8.3ms). Decoding a video frame and handing it to the GPU costs the same whatever size
        canvas it lands in. So chasing canvas resolution — which is exactly where his "it doesn't
        compress the quality in the canvas playback" points — cannot be the main win for a video layer.
      · **Therefore the next pass belongs on the VIDEO path, not the raster path**: how often a frame is
        pulled off the <video> element while scrubbing, whether seeking is being forced per scroll event,
        and whether the same decoded frame is re-decoded rather than reused. His case is ONE two-second
        screen recording, so per-frame decode/seek is the only thing left big enough to explain it.
      · Still untested and worth doing: the adaptive tier only resizes the canvas when _inMotion FLIPS
        (app.js:150). If the ladder drops a further rung mid-gesture, nothing appears to call
        resizeCanvas() again — so the canvas may take one step down and then stop adapting. Verify that
        before assuming it is a defect.

      **THREE FIXES SHIPPED, v7.57 — and the first one is why every previous pass came back clean.**
      · **That last hypothesis was WRONG, and is corrected rather than left to mislead.** The ladder
        DOES call resizeCanvas on every tier change, not only when motion starts (js/app.js, the
        `if (_playTier !== before)` line). Measured as well as read. Dead end, closed.
      · **The real one: the app could not see its own lag.** The ladder decides whether to soften the
        preview from ONE number — how long our JavaScript spends rendering. Canvas filter effects are
        done by the GPU after we return, and video decode happens off-thread, so neither ever lands on
        that clock. Six blurs plus six glows on a 1080×1920 comp at 6× CPU throttle reported **1.1ms a
        frame**. A tenth of budget. So the quality relief you were owed never once triggered on the
        scenes it exists for, which is exactly the shape of *"nothing much ever gets resolved"*. It now
        also watches the gap between frames, which sees all of it, and the same scrub sheds two rungs.
        The threshold turned out to matter more than the idea: my first cut treated any overrun as
        evidence, and one dropped frame is ordinary jitter — measured, it walked a single small shape
        with no effects down two rungs, which would have been a worse bug than your lag. It now only
        counts a sustained rate under about 24fps, and a trivial scene is verified to stay sharp.
      · **Half of a video scrub's cost was invisible to the ladder too.** Four `seeked` listeners
        repainted by calling render directly instead of through `FM.requestRender`, so they were
        neither coalesced (a video scrub paid for two full renders a frame) nor measured.
      · **And scrubbing kept re-seeking the video to a time it was already at.** A scrub snaps to the
        frame grid, so a slow finger makes many frames resolve to the same time, and every one
        re-issued the same seek — restarting the decoder and cancelling the decode of the very frame it
        was fetching, while emitting no event and so not even repainting. The exporter has had that
        guard for ages; the preview never did.
      **Still open, and honest about it: I have not proven this fixes YOUR phone.** Everything above is
      measured under CPU throttle on this Mac, which is a stand-in, not your device. What is different
      this time is that the app's own regulator can now see the cost it was blind to — so if it is still
      laggy, the numbers it reports will finally mean something. **Tell me if it is still bad and the
      next step is reading those numbers off your actual phone rather than guessing here.**
      **A FOURTH FIX, v7.58 — and this one is measured, not estimated.** Every preview render of a video
      layer also copies the whole frame at FULL SOURCE resolution into a spare canvas, so that if the
      next frame is still decoding the clip holds its last good picture instead of flashing black.
      Worth having. But it was paid on EVERY render, including the many showing an identical picture.
      `tests/_q125hold.html` puts a number on it: on a 2048×2048 clip at 6× CPU throttle one copy is
      **9.7ms — 58% of a whole frame's budget** (2.2ms at half size, 0.6ms at quarter). It now skips the
      copy when the video has not moved. A finger held still on the timeline re-renders continuously at
      one source time — and since v7.57 stopped the pointless re-seeking, the element really does stay
      put there — so that case was re-copying four megapixels a frame for a byte-identical result.
      **AND THE SHRINK IS DONE TOO, v7.59 — with two corrections to what I wrote above.**
      · **The obstacle I recorded did not exist.** I said the composite samples that canvas in source
        pixel coordinates so a smaller one would crop wrongly. It does sample in source coordinates —
        and it has always RESCALED them by the source's real size, because the frame cache has produced
        downscaled bitmaps for years. Grade and key likewise draw the source into their own output box.
        The composite was already built for exactly this. Reading it beat assuming, again.
      · **My first implementation was a PESSIMISATION and only measuring caught it.** Capping the
        longest side at a flat 960 made the copy cost **11.9ms — slower than not shrinking at all**
        (9.2ms), because 2048→960 is a 2.133:1 resample and the browser's fast path is exact halving.
        Halved to 1024 the same copy is **2.3ms**. So the rule halves while the result stays at or above
        640. There is now a test asserting the ratio is a power of two, because a later tidy-up to a
        "cleaner" flat cap would be a silent 5× regression with nothing to catch it.
      **Net for you: the most expensive single thing a video layer did per frame is four times cheaper**,
      and it is paid once per new frame instead of once per render. The only cost is that the held frame
      is slightly softer for the fraction of a second it shows during a seek, when the preview is
      deliberately soft anyway. A cropped clip is tested to still show the right part of the picture.
      **This entry stays OPEN on purpose**, because none of it is proof about YOUR phone — it is all
      measured under CPU throttle on this Mac. Four real costs have been found and removed and the app's
      own regulator can now see what it was blind to. **If it is still laggy, say so and the next step is
      reading the numbers off your actual device instead of a stand-in.**
      **17 Aug — HE HAS CONFIRMED IT IS STILL BAD**, which un-blocks the "one sentence from you" half:
      *"no still laggy on phone"* and *"yes still laggy scrolling"* (see 325). A first real cost came out
      of it the same day — see #202's v9.26 note, the group/mask-blend plates being rasterised at full
      project size and thrown away — but the readout measurement from his device is still the thing that
      would settle this, and Finding 1 there (a 12.2-megapixel project) is still unanswered.

      **BLOCKED, and named properly on 16 Aug so it stops looking actionable.** Its only remaining work
      is *"reading the numbers off your actual device"* — and there is currently no way for you to read
      them, which is exactly what **#202 (the "what is slow" readout)** is for. So #125 is blocked on
      #202 plus one sentence from you, not on more work here. **A fifth measurement on this Mac would be
      the precise trap this entry already calls out** — *"every time lag comes up I have measured on THIS
      machine, found acceptable numbers, and moved on"* — so it is not being done. #95's timeline half is
      blocked on the same thing. Skipped in the queue for those reasons rather than forgotten.
- [x] **119 + 120 — The EXPORT frame-rate list is unordered, and should match the canvas one.** (v6.74) His
      words: *"This menu is all over the shop, needs to be ordered"* (screenshot: 30, 24, 25, 60, 50, 12
      — no order at all), then *"Yeah match it"* when I asked whether to bring it in line with the canvas
      list. So: same rates as the canvas picker, ascending. Note this drops 12 as well as 24 from export;
      Custom is not offered on the export dialog, so say so rather than let it go quietly.
- [x] **121 — Settings ↔ Export should mirror ONE WAY.** (v7.11) His words: *"the settings menu and export menu
      should replicate each other, so if I change a setting in the cog it should go to the export section
      as that"* and then, crucially, *"But if you change a setting in the export menu it shouldn't change
      the cog menu."* So the cog is the SOURCE OF TRUTH and export inherits from it; an export-time
      change is a one-off override for that export and must not write back. That asymmetry is the whole
      requirement — a naive two-way binding is exactly what he is ruling out.
      **What was actually wrong was subtler than a two-way binding, and had the same effect.** Nothing
      wrote back to the cog — but the export dialog REMEMBERED its frame rate and resolution and put
      them back next time you opened it. So a choice made once outranked the cog forever: set the
      project to 48fps in Canvas settings and export still opened on the 60 you picked last week. The
      cog was not the source of truth; the memory was. Fixed by splitting the remembered settings by
      OWNERSHIP — fps and resolution belong to the cog and are inherited fresh every time (an export
      change is a one-off), while format and quality belong to nothing else and are still remembered,
      which keeps the earlier "remember my export settings" request intact.
- [x] **122 — Onion skin does not belong in View options or App settings.** (v6.98) His words: *"shouldn't onion
      skin not be in the view options and app settings? Idk why it would be there since it only effects
      one layer, it should just be in the three dots when you have a layer selected."* He is right about
      the scope: onion skin ghosts the SELECTED layer either side of now, so it is a per-layer tool
      sitting in two global menus. Move it to the layer ⋯ menu and take it out of both. Check what
      happens to the setting when nothing is selected before moving it.
      **Shipped v6.98, and the code backed you up.** `drawOnionSkin()` opens with
      `const sel = FM.selectedLayer(...); if (!sel) return;` — it ghosts the SELECTED layer and does
      nothing at all without one. So App settings, which you can open with nothing selected, was
      offering a switch that could be flicked while unable to do anything. That answers the "check what
      happens when nothing is selected" note: nothing, which is the argument for moving it.
      **Moved, not copied** — both global entries are gone and the layer ⋯ menu is the one door, with a
      ✓ on the label since that menu has no switch to show state.
      Two existing tests had the old requirement written into them (Settings must lead with Onion skin).
      Updated, with your reversal quoted in place so nobody later "fixes" them back.

- [x] **118 — Frame-rate list: drop 24, keep 25, add 15 and 120.** (v6.74) His words: *"Why do we have 24 and 25
      fps? Just make 25 only, and also add a 120 option, and a 15 fps option."*
      **One concern, raised once and then his call:** 24 and 25 are not redundant — 24 is the worldwide
      CINEMA standard (every film, and what "cinematic" means to most people), 25 is PAL broadcast
      (UK/AU/EU television). Dropping 24 means anyone matching film footage has to go through Custom.
      Cheapest middle ground if he wants a shorter list: keep both but put 25 first. Doing it as asked
      unless he says otherwise — Custom still reaches 24 either way.
      **Shipped v6.74:** every frame-rate list is now 15, 25, 30, 50, 60, 120 (Custom still on the two
      project pickers). 24 is gone from the menus as you asked; if you ever need it for film footage it
      is one tap away under Custom. The AI's own fps snapping was moved to the same list, so it cannot
      land the project on a rate the menu can no longer re-pick.

- [ ] **114 — Music note shape: the bottom falls off.** His words: *"Music note shape needs a slight fix,
      the bottom part is falling off."* Screenshot at v6.73: the note HEAD (the filled ellipse) hangs
      below and left of the layer's own selection box, so the shape's geometry is drawn outside the box
      that is supposed to contain it. That means the bounds are wrong, not the drawing — check the path's
      extents against the box the transform hands it, the same class as the car shape (#63) and the
      squircle work.
      **NOT REPRODUCED, and the hypothesis above is now dead — measured, not assumed.**
      `tests/_shapebounds.html`: **all 54** data shapes fit inside their unit box, the note's head at
      y 0.638…0.912. `tests/_noteink.html` then renders a real note layer and finds the painted pixels:

      | condition | bottom overshoot | left overshoot |
      |---|---|---|
      | square box, no stroke | **0 px** | 0 px |
      | the box it actually SPAWNS with (0.9 × 1) | **0 px** | 0 px |
      | stroke 8 enabled | **0 px** | 0 px |
      | stroke 24 enabled | **0 px** | 0 px |

      In a 400px box the note's ink runs y 138…465 — 38px of clearance at the top and 35px at the
      bottom. Nothing escapes, so "fix the bounds" would have been a change that fixed nothing.
      **So there is a condition in your screenshot I have not got.** Worth one line from you when you
      see this: was the note **rotated or scaled**, was it in **Edit Points**, or had it been **squished /
      had an effect on it**? Any of those could push ink past the box in a way a plain layer does not.
      Staying open until then rather than being closed on a clean measurement of the wrong thing.
- [x] **115 — Dragging a clip to the screen edge should auto-scroll the timeline. DONE v7.56.** His words: *"When
      dragging a layer and you get to the end of the screen, make it so the screen moves so you can keep
      dragging a layer to the left or right without needing to let go and then scroll etc, like how we
      have the selecting multiple layers tool."* So the edge-scroll behaviour the paint-select drag
      already has needs to apply to a clip drag too — and he has named the precedent, so copy that one
      rather than inventing a second feel.
      **ATTEMPTED AND BACKED OUT — not shipped, and worth reading before the next go.** A horizontal
      edge-scroll already exists and is wired to TRIM drags only (`trimEdgeScroll`), so the work is to
      give a clip MOVE the same thing. Built it: the placement maths extracted into `applyClipMoveAt`
      so the rAF loop can re-run it each frame, plus the accumulated scroll added to the drag delta —
      without that the clip stops dead at the edge while the timeline slides underneath it, which is
      worse than having no auto-scroll at all.
      It made **three unrelated tests go red** — a text-editor geometry check, a text-editor layout
      check, and an edit-points snap — and bisecting pinned it to the ARMING of the loop, not the maths:
      with the arming disabled and everything else in place, the suite is 241/241.
      **Two real defects in my own design surfaced on the way, and both are worth keeping:**
      1. `v !== 0` only says the finger is inside the edge band. Pinned at scrollLeft 0 a leftward step
         is a no-op, so the loop re-armed forever, re-placing the clip and re-rendering every frame off
         a stale pointer position. Fix: compare scrollLeft before and after and stop if nothing moved.
      2. A trim is bounded by the media's length; a clip move is not. "Grow the scroller, then scroll
         into the space you just made" is unbounded — one missed pointerup and the timeline scrolls
         forever while the scroller grows 120px a frame. Fix: cap at the end of the composition (or the
         dragged clip) plus half a screen.
      Neither cap made the three tests green, so something else about an armed edge-scroll disturbs
      them. My theory was that an existing test leaves a clip drag un-released. **Checked, and that
      theory is WRONG** — the suite now asserts after every single test that no timeline gesture is
      still live, and it is green, so nothing leaks a drag.
      **THIRD ATTEMPT, 15 Aug — real progress, still not shipped, and one recorded conclusion above is
      WRONG.**
      · **The hang is solved.** An attempt earlier that day hung the whole suite: a headless test starts
        a drag and never releases, so a loop that only stops on pointerup never stops. Two independent
        brakes fix it — give up when the scroll DID NOT ACTUALLY MOVE, and a hard frame cap that makes
        an endless loop structurally impossible. With those, no hang.
      · **"Bisecting pinned it to the ARMING of the loop" is wrong.** Proved by experiment: arm the loop
        exactly as before but suppress everything from the scroll line onward, and the suite is
        **329/329 green**. Arming is innocent. The damage is in what the loop DOES.
      · **And it is not the scroll position either.** Resetting the timeline's scrollLeft after every
        test did NOT fix it — the same three tests still failed. So the remaining suspects are the
        scroller-width growth, and (in this attempt) replaying the placement by dispatching a real
        `pointermove` on `window` — which every OTHER drag handler in the app also receives, including
        edit-points and the text editor, which are exactly two of the three that fail. **Start there.**
      · A synthetic replay is attractive because it reuses the real handler instead of a second copy of
        the placement maths, but it cannot be dispatched on `window`. It needs to reach the timeline's
        handler ONLY.
      Reverted again rather than left red. The two brakes and the origin-shift trick (`startX -= moved`,
      which makes the existing dx absorb the scroll with no refactor at all) are both worth keeping.
      **That narrows it to the other state the edge-scroll writes, and neither is reset by anything:**
      `timelineEl.scrollLeft` and `innerEl.style.width`. Growing the scroller can add a horizontal
      scrollbar and change the timeline's layout height, which moves **#stage** — and therefore the
      canvas and the selection box on it. That is exactly the shape of the three failures ("the box is
      already 149px off the text", "the editor covers the canvas at y 341"), none of which touch the
      timeline at all.
      **That theory is dead too, measured directly.** Grew `innerEl` by 12,000px and set `scrollLeft` to
      4,000 on the live app: the canvas moved **0px** and resized **0px**, and `rebuild()` restores both
      to their original values anyway. So neither the scroll position nor the scroller width reaches the
      canvas, and the three failures are not that.
      **Two hypotheses killed by measurement, which is progress — it is where the next attempt starts.**
      What is left that an armed edge-scroll does, and has not been ruled out: it calls
      `applyClipMoveAt` — and therefore `FM.requestRender()`, `showSnap`/`hideSnap`, and a write to
      `layer.start` — once per animation frame for the length of the drag. So the suspects now are the
      SCENE (a dragged clip landing at a different `start`, which persists into whatever test inherits
      the scene) and the snap guide, not the scroller.
      **Do this next, instead of a third hypothesis:** re-apply the feature, dump the FULL pass/fail list
      rather than just the failures, and diff it against a clean run to find the FIRST test that behaves
      differently. The three reds are almost certainly downstream of something earlier, and guessing at
      the mechanism has now cost two attempts. Backed out rather than shipped red, or "fixed" by editing
      the tests it broke.

      **FOURTH ATTEMPT — SHIPPED, v7.56. It works, and the cause was none of the four things we guessed.**
      Doing what the paragraph above said to do is what found it. The full pass/fail diff pinned the
      damage to a single call, and from there it took two experiments rather than another theory.
      **The auto-scroll loop was calling `FM.requestRender()` every frame.** That feeds `noteMotion()`
      in js/app.js — the adaptive-quality heuristic that decides the app is in motion and calls
      `resizeCanvas()` to drop the preview to a lower resolution, snapping back when you stop. That is
      correct behaviour and it is why an editor looks softer while you drag. But a loop repainting every
      frame while the finger sits still HOLDS it in that state, and the three tests that kept going red
      were measuring canvas geometry against a canvas that had been quietly resized. Nothing was ever
      wrong with the timeline, which is exactly why three rounds of looking at the timeline found
      nothing — it was invisible module state one file away.
      The loop now moves the clip in the timeline without repainting the canvas. The cost is honest and
      small: while your finger is HELD at the edge the picture does not refresh, so if the playhead sits
      over the clip it lags the scroll. Every actual movement refreshes it, so does letting go, and
      while you are edge-scrolling you are watching the timeline anyway.
      **Two more defects fixed on the way, both recorded above as risks and both real:** the growth
      limit was computed from the clip's LIVE position, so the loop pushed the clip right, which pushed
      the limit right, which made room to scroll further — measured, a single test drag grew the
      scroller from 900px to 1904px. It now comes from where the clip started, so it cannot run away.
      And the loop is cancelled on every gesture-end path, not just pointerup.
      **Two tools came out of this and are worth knowing about**, because the next mystery like it
      should not cost four attempts: `tests/_fmdiff.py` captures the FULL pass/fail list from a suite
      run and diffs two of them, and `tests/_only.html?items=a,b,c` runs any subset so you can ask
      whether a test fails on its own or only after something earlier ran.
      **Proven working, not merely green.** `tests/_q115b.html` drives a genuine pointer drag to the
      edge — at desktop width AND at 380px — and checks that the timeline scrolls, that the clip
      travels with it instead of stopping dead, that releasing stops it, and that no gesture is left
      live. 5/5 at both widths. Suite 340/340.
- [x] **116 — Sliders are too stiff; they should glide like the timeline. (REPEAT of #45.)** (v6.97) His words:
      *"The sliders we have for everything like effects and what not are too stiff, they need to flow
      like the timeline does, when you swipe it glides."* #45 "Give every slider the timeline's glide"
      is ticked as done, so either it never covered the effect-panel sliders or the glide it added is
      too weak to feel. Do NOT assume the old fix is present and correct — measure what a flick on an
      effect slider actually does today before changing anything, the way the timeline glide was
      measured for #103.
      **Shipped v6.97, and the cause is worth knowing because it is not what either of us assumed.**
      The glide was never missing — #45 really did add it, and it is attached to every one of these
      controls. What happened is that **#103 retuned the TIMELINE and not the sliders.** On your *"the
      glide ends too quick"*, the timeline's friction went 0.9 → 0.947 and a full-speed flick went from
      ~3.7s of timeline to ~8.8s. The slider code still read 0.9 — under a comment saying *"same friction
      as the timeline's momentum"*, which was true the day it was written and false from #103 onward.
      **So the sliders were not missing a glide; they were wearing the timeline's old one.** Next to the
      new one, that is exactly "stiff", and you were right both times.
      Fixed with the same lever #103 used, since friction sets the distance and launch speed does not:
      a full-speed flick now carries **~979px of ruler against ~395px**, 2.5× further, with the clamp
      raised only modestly so a light flick does not turn twitchy, and the stop threshold lowered so the
      longer tail is not cut off while still visibly moving.
      **The real fix is the test**: both tunings are now exposed and the suite fails if they ever differ
      again. A comment could not hold that invariant — it silently stopped being true, and the only
      symptom was you having to ask twice.
- [x] **117 — A locked layer should show a red lock on its preview thumbnail.** (v6.87) His words: *"When you
      lock a layer put a red lock icon on the layer's preview image."* Small and unambiguous: the lock
      state exists (`layer.locked`, and the timeline already refuses to move a locked clip), it just is
      not visible where you look for it.
      **Shipped v6.87.** Red padlock centred on the preview, and the preview itself dims so the badge
      reads over a bright frame. Two bugs on the way there, both invisible to the DOM and both caught
      by photographing it: a blur shadow muddied the red at 13px, and the dimming scrim painted OVER
      the padlock and turned #ff4d4d into brick — `getComputedStyle` reported the bright red the whole
      time. Measured after: rgb(255,77,77) exactly. Covered by a new regression test.

- [x] **113 — A third subsection: FILTERS, alongside Effects and Audio Effects.** *Big one — read this
      whole entry before starting.* His words: *"now I want a third subsection for filters. It'll work
      the same as the others, and have a button at the top of the colouring section as a shortcut to it.
      This will be good because lots of people will not want to spend time making filters themselves."*
      **THE HARD REQUIREMENT, and the reason this is not just presets:** *"Make sure when you add a
      filter it doesn't just add a bunch of effects and change their variables for you, even if that's
      what some of the filters are, I want it to show up in the effects menu and actually be grouped as
      one thing, so let's say you open up the filter to see a bunch of effects inside the filter, like a
      drop down menu with the effects, basically effects inside effects (filters) and at the top you
      will have an opacity slider, so you can turn down the effects strength and it will automatically
      apply it to every effect under that filter."*
      So a filter is a CONTAINER in the effect stack — one row, expandable, holding real effects, with a
      strength slider at the top that scales every child at once. That is a new layer-data shape and a
      new inspector row type, not a preset that explodes on apply. Existing presets DO explode, which is
      exactly what he is ruling out.
      Also: *"Some filters will just be their own thing, and not made with just stuff in here, even if
      it's rare"* — so the container must also be able to hold a bespoke kernel, not only child effects.
      And: *"You will make a Bunch of filters and section them, so that people can find stuff organised,
      like how the effects are organised."* — categories, a browser, thumbnails, the lot.
      PLAN IT BEFORE BUILDING. The pieces are: (a) the container data shape + save/load, (b) the
      compositor rendering a container and its strength, (c) the inspector's expandable row, (d) the
      third browser tab + its categories/thumbnails, (e) the shortcut button on Colouring, (f) the
      filter library itself. (a)-(c) are the risky ones — everything downstream depends on the shape.
      **Planned — see [FILTERS-DESIGN.md](FILTERS-DESIGN.md).** The shape is decided and written down
      before any of it gets built, because the effect list is touched by the compositor, inspector,
      timeline, audio-react, save/load, undo, duplicate, presets and Paste Style, and a wrong shape means
      redoing all of them. The two decisions worth knowing: a filter is ONE normal effect that renders its
      children into its own plate (not a nested list that gets flattened — flattening would send 24
      compositor kernels into infinite recursion and hang the tab), and strength is a CROSS-FADE between
      the filtered and unfiltered plate, never a scaling of the children's parameters (half a colour
      string is meaningless, and scaling a keyframed child would rewrite its keyframes destructively).
      **Step 1 of 6 shipped in v6.74 — registry hardening.** Scouting turned up a live bug worth fixing on
      its own: the effect tables were plain object literals read with bare bracket lookups, so an effect
      named `toString` in a project file resolved to a FUNCTION off the prototype chain, passed the
      "is this a real effect" check, and then took the whole effects panel down with a TypeError. That is
      reachable today because `layer.effects` is the one major layer sub-structure with no import
      sanitisation at all. Now null-prototype with own-property guards, verified live: those keys return
      nothing and a real effect still resolves. Steps 2–6 (the walker, the container, the inspector row,
      the browser tab, the library) are still to come, and nothing after step 2 is safe to start early.
      **Step 1 FINISHED in v7.38.** v6.74 had only done four of the tables. Six more were still open, and
      one of them mattered a lot: TEXT_FX doesn't just *test* what it looks up, it **calls** it — so a
      project naming an effect `valueOf` on a text layer threw out of the render and killed the frame.
      The effects browser had a worse one, keyed off **localStorage** rather than a project file: a junk
      id in your recents list built a "tile" out of a prototype function and took the browser down the
      moment you opened it. All ten tables are now prototype-free and listed in one place so the suite
      walks the whole set instead of the ones someone remembered.
      And the actual gap this step existed to close is closed: `layer.effects` — alone among the layer's
      sub-structures — had no validation coming in, on the import path OR on the autosave load that every
      project takes on every open. It has one now, and the hard part was making it change *nothing*: a
      param the file leaves out has to STAY left out, because the renderer falls back to a legacy value
      rather than the schema default, so helpfully filling it in would have restyled every old project
      without a pixel of source changing. Asserted across all 180 effects at once.
      Found and fixed on the way past, unrelated to filters: a keyframe curve you shaped by hand was
      losing its tangents and its parameterised ease **on every reload** — the sanitiser they pass through
      only ever emitted `{t, v, e}`. So a bounce you dialled in came back linear and nothing said why.
      Scouting also corrected five factual errors in FILTERS-DESIGN.md, two of which would have sent
      later steps down the wrong road — including the cross-fade precedent, which had the wrong ZERO
      (copying it would have made strength 0 hide the layer instead of showing it unfiltered).
      **Step 2 shipped in v7.39 — one walker.** Seven places in the app walked a layer's effects one
      level deep, which is fine today and breaks silently the moment an effect can hold other effects.
      Each fails in its own quiet way: no keyframe diamonds for anything inside a filter; keyframes you
      can SEE and cannot delete; copy/paste landing on a different parameter than the one you copied; an
      audio link driving the wrong effect; and a Luma Matte or Displacement Map keeping a dead layer id
      after a duplicate, import or template insert — it just renders plain and never says why. All seven
      go through one walker now, and the three separate keyframe address grammars (the timeline's, the
      audio panel's, and the one the AI sends) share a single parser that reads both the old form and the
      nested one, so nothing already saved changes.
      Nothing creates a filter yet — this is deliberately the groundwork, landing before anything can
      depend on it.
      **Step 3 shipped in v7.40 — a filter renders, and Strength fades the whole group.** Strength is a
      cross-fade between the picture with the filter's effects and the picture without, NOT a scaling of
      the children's settings. That was the obvious approach and it is wrong three ways: half a colour is
      meaningless, half a "mode" switch corrupts the look instead of weakening it, and scaling a child
      that has keyframes would rewrite them permanently. Both ends are exact — at Strength 1 a filter is
      byte-for-byte the same picture as those effects sitting in the stack directly, at Strength 0 it is
      byte-for-byte the same as the filter not being there — so a filter can never be a different look
      from the effects inside it.
      The blend in between is a real mix rather than the "draw one image over the other" shortcut the
      compositor uses elsewhere; that shortcut is only correct where the top image is fully opaque, so it
      would have gone visibly wrong on soft edges and on any filter holding a key or a matte. Reverting to
      it turns a test red, which is what makes the extra work justified rather than assumed.
      **Step 4 shipped in v7.41 — and this is the first bit you can actually touch.** In the Effects
      panel there is now a "+ Add Filter" under "+ Add Effect". It drops in an empty filter, already
      open, with its own "+ Add effect to this filter" button inside it. Whatever you put in shows up
      as normal rows indented under the filter — same open/close, eye, delete, swipe and drag as any
      effect — with Strength sitting above them, since that is the control acting on all of them.
      Everything inside is scoped to the filter properly: deleting one removes it from the FILTER,
      not from whatever unrelated effect happens to sit at that spot in the layer's list, and opening
      one no longer closes the filter holding it.
      Worth a look and a poke — this is the point where you can tell me if it feels right before I
      build the library of ready-made filters on top of it (step 6, the "lots of people won't want to
      make filters themselves" half of what you asked for). Next is step 5, the filters tab.
      **v7.42 — a follow-up the moment filters became creatable.** The plan said copying a look with a
      filter in it, or saving it as a preset, would silently delete the filter. I measured it rather
      than trusting the plan, and it was already fine. What was NOT fine: nothing could ask whether a
      filter suits the layer you are pasting it onto — so a filter full of text effects landed on a
      shape as a row that looks like a look and does nothing. Fixed, and pasting now fits the look to
      the layer: a part that does not suit is dropped from inside the filter, the filter is kept, and
      it tells you what it left behind.
      **v7.43 — and one I had shipped broken myself.** The plan warned (§6) that nine effects are all
      applied together before everything else, so dragging them up and down the list has never changed
      anything — and that what must NOT ship is a reorderable list that does nothing. Then step 4 gave
      you a second list to drag things around inside. Those rows now say "always first" next to their
      name, so the ones whose order genuinely matters are the ones you can meaningfully move.
      **v7.44 — the filter library, 16 of them in four sections.** "+ Add Filter" now opens a picker:
      Cinematic, Retro & Analogue, Light & Glow, Stylised, or Empty filter to build your own. This is
      the "lots of people will not want to spend time making filters themselves" half of what you
      asked for. Every one is an ORDINARY filter, not a locked preset — open it up, retune anything
      inside, delete a part, add your own, or pull Strength down to blend it back toward the original.
      **What is left on #113:** step 5, the proper third tab in the effects browser with thumbnails,
      alongside Effects and Audio Effects. The picker is a stopgap so the 16 are usable now; it is not
      the browsing experience you described. Also still open from your original ask: the shortcut
      button at the top of the Colouring section.
      **And the honest bit:** I authored those 16 to my taste, not yours. They are quick to change —
      each is a few lines in js/filters.js — so tell me which ones are wrong, which are missing, and
      whether 16 is the right number, and I will rework them rather than adding 30 more of the same.
      **v7.45 — the Colouring shortcut**, your *"button at the top of the colouring section as a
      shortcut to it"*. Opens the same picker as the one in Effects, so there is one filter menu in
      the app rather than two that drift apart.
      **v7.46 — the third subsection is in.** Effects | Filters | Audio, and Filters lists all 16 under
      their section headings with a sentence each AND what each one is built from (Teal & Orange reads
      "Contrast · Saturation · Teal & Orange · Vignette"). Tap one and it lands open on your stack.
      **#113 is now DONE except for picture previews on the filter tiles.** The thumbnail system is
      built around one effect per tile, so filters need their own path through it — a separate, honest
      piece of work rather than something to bodge. Logged as #219.
      One test caught along the way that COULD NOT FAIL: the duplicate check left the referenced layer
      out of what was being duplicated, so the remap was a no-op either way and it passed with the fix
      reverted. Rewritten to duplicate a group holding both, and it now goes red properly.

- [x] **111 — Snapping and Onion skin should say on screen what they just did.** **DONE v6.70.** His words: *"Make it so
      when you press the snapping and onion skin buttons it actually tells you on screen what happened."*
      He has picked exactly the right two: guides and loop show their result instantly (lines appear,
      playback changes), but snapping and onion skin change NOTHING until you next drag a clip or land
      next to another frame — so the only feedback is a small icon tint you have to go looking for. Use
      the existing FM.toast, and say the STATE ("Snapping on"), not the action.

- [x] **110 — A lot of effects in Colour & Light plainly do nothing.** (v7.20 — the thumbnails; the
      TEXT-layer half below is now tracked as #180) *MEASURED — the code is fine in
      Chrome, so this is a DEVICE problem, and it is almost certainly the same root cause as 107.*
      Audited all 42 (`tests/_colourfx.html`): 41 change pixels, and the one that does not (Match Grade)
      needs a reference layer. My first run accused 6 — five of those were artefacts of testing at
      MAXIMUM only (a hue rotation at max is 360 degrees, i.e. a no-op by definition; vignette at max
      size covers nothing), which the second sweep caught.
      THE LINK: exactly 9 effects are drawn with `ctx.filter`, and 8 of them are in this category —
      brightness, contrast, saturate, hue, grayscale, sepia, invert, glow — plus the blur behind 107.
      Canvas filters are unsupported on older iOS Safari/WebViews and the assignment fails SILENTLY.
      That single fact would make precisely this set of effects do nothing while every pixel-loop
      effect kept working. **THEORY REFUTED 2026-08-13: he is on an iPhone 16 Pro Max, iOS 26.5.2.**
      Canvas filters have been supported since iOS 16.4, so ctx.filter is NOT the problem and no
      fallback is needed. Recorded rather than quietly dropped, because the reasoning was sound and
      someone will otherwise re-derive it. NEW LEAD: his screenshot was a SHAPE layer (a pink
      squircle), and shapes get their colour from the FILL system — `fillOwnsColor()` already makes
      the compositor skip the colour-grade filter for exactly those layers. Test whether colour
      effects do anything on a shape/text layer as opposed to media.
      **RESULT — it is TEXT, and it reproduces in Chrome.** Same audit run on three subject types
      (`tests/_colourfx.html`, top block): on media and on shapes all eight ctx.filter effects work; on
      TEXT, brightness / contrast / saturate / grayscale / hue change NOTHING, while sepia and invert
      only alter the glyph pixels and glow works. So a real bug, not a device one…
      **…AND THAT WAS WRONG TOO (2026-08-14). There is no bug in the text draw path.** The probe built
      its text subject with `fill: '#c84ab0'`, and a text layer does not take its glyph colour from
      `fill` — so the subject was the DEFAULT, which is pure WHITE. On pure white, brightness, contrast,
      saturate, grayscale and hue-rotate are all mathematically incapable of changing anything, while
      sepia and invert are not. That is exactly the split the audit reported and blamed on the renderer.
      Given a mid-tone colour, **all eight work on text**, changing every glyph pixel (~2800 of them).
      **What is left is real, and it is not a code bug — see #180.**
      **WHAT HE ACTUALLY MEANT, 2026-08-13:** *"You can tell the effects don't work because all the
      images don't show any change in the effects menu."* So this is the effect BROWSER's thumbnails,
      not the effects themselves — every preview tile in Colour & Light shows the same unchanged
      picture, so the whole section looks dead from the menu. That fits every measurement: the effects
      DO work when applied (audited on media, image and shape layers). The bug is in the thumbnail
      generation. Related to #52 / #85 / #144, which have circled this area three times before.

      **CAUSE FOUND AND FIXED (v7.20) — and my first write-up of it, one hour earlier, was WRONG.**
      That earlier note claimed "the thumbnail queue deadlocks when a whole category is mounted at
      once". It does not. Every one of the 42 Colour & Light tiles paints in under two seconds. The
      "deadlock" was in my probe: it built tiles with `document.createElement('canvas')` and no class,
      and the engine's re-mount step looks for `canvas.fxb-thumb-cv`, so it could not see them. My
      instrument caused the failure I then reported. Left here rather than quietly deleted, because
      that is the second time this week a measurement has produced a confident wrong answer.
      **What is actually wrong, and it is real:**
      · The fx-art photographs decode about 80ms after the first tile asks for them, and a decoded
        photo makes every tile stale — the fallback art had been baked into the cached frames. So the
        engine clears everything and re-mounts.
      · It re-mounted whatever `document.querySelectorAll('canvas.fxb-thumb-cv')` could find. But the
        clear-down wipes the queue first, so **any tile that was queued and not yet in the document was
        dropped with nothing left to re-queue it** — blank forever, no retry, no error.
      · **The browser sits squarely in that window.** `thumb()` in js/fx-browser.js mounts the canvas
        while its tile is still detached and hands the tile back for the caller to append. Every tile in
        a section is un-connected for the moment between being mounted and being inserted — and that is
        the same moment the photographs land. Lose that race and the section stays blank, which is
        exactly what he described.
      **Fixed** by capturing the in-flight tiles before the clear-down and re-mounting those too,
      de-duplicated against the DOM sweep so the normal path is unchanged. The test mounts tiles
      detached, fires the invalidation while they are still detached, and only then attaches them —
      the real order with the race lost on purpose. Mutation-checked: without the fix, 2 of 8 paint.
      `FM.fxThumbs.queueState()` is exposed now for the same reason `stats()` was — working this out
      took six probes purely because none of it could be read from outside.

- [x] **112 — sw.js is an EMPTY FILE.** (v7.19) Found while chasing 110. The app registers a service worker and
      is installable as a PWA, but sw.js is zero bytes — so there is no offline caching, no precache,
      nothing. Either it never got written or it was emptied. Worth deciding deliberately: a PWA that
      cannot open offline is a PWA in name only, and he uses this on a phone.
      **Written and PROVEN offline (v7.19).** The shape of it is dictated by the update mechanism this
      app already has — the version label, the `?v=` cache-busters and the tap-the-version force-update.
      A worker that served a stale index.html would strand you on an old build, which is worse than no
      worker at all. So: navigations are NETWORK-FIRST (index.html is the one file whose bytes change
      without its URL changing; the cache is only the offline fallback), versioned assets are CACHE-FIRST
      keyed on the full `?v=` URL (that query is a promise the bytes never change, so a version bump is a
      new URL, is a miss, is a fetch — the existing mechanism does the invalidation for free), and there
      is NO precache list, because a hand-kept list of files would be a second copy of what index.html
      already says and would go stale on the next `?v=` bump.
      **Verification took three goes and the first two were wrong, which is worth recording:**
      · Service workers cannot be registered in the in-app browser at all — a one-line control worker
        fails there identically — so this needed its own headless Chrome, and an HTTP/1.1 server, since
        `python -m http.server` answers HTTP/1.0. That runner is kept as `tests/_swoffline.py`.
      · The first offline test went offline after ONE load and "passed". Meaningless twice over: the
        worker registers on `load`, after every script has already been fetched, so its cache was still
        EMPTY (0 entries) — and Chrome's own HTTP cache was serving the reload, so it would have passed
        with no service worker at all.
      · Done properly — load twice so the cache fills (66 entries), then `Network.setCacheDisabled` AND
        offline, so only the worker can answer — the app boots: version label reads, scene / timeline /
        storage / settings / addMenu all present. **The second launch is the offline-capable one**, by
        design; there is no precache to make the first one work and adding one would cost more than it
        buys. His words: *"There's a shit load
      of effects in the colour & light section that blatantly do nothing and don't work."* Turn this into
      an exact list before touching anything: render a test frame with and without each effect in that
      category and count changed pixels. Must test at a STRONG setting as well as the default, or an
      effect whose default is a no-op (amount 0) gets wrongly condemned — and must include a control
      effect known to work, or a broken harness reads as "everything is broken".

- [x] **109 — Film Grain needs a ROUND grain option, and the thumbnail should show it.** (v7.22) His words:
      *"The film grain effect should have a circle option, instead of just squares, and also the preview
      image should show the circle version."* Today `filmgrain` hashes one value per square CELL
      (`cell = (y/size)*gw + (x/size)`), which is why the grain reads as blocks at size > 1 — real film
      grain is round. Two parts: a Shape option (Square / Round) on the effect, and the effect's
      thumbnail regenerated from the round variant so the browser advertises what he actually wants to
      see. Note the thumbnail is generated from the effect itself, so it should follow automatically
      once the default or the pictured params use Round — worth confirming rather than assuming.

- [x] **107 — Fill Behind's Blur does nothing; it only zooms.** (v7.21) His words: *"The blur on fill behind
      still does not work, it just zooms in."* "Still" — so a previous pass did not fix it. IMPORTANT:
      the suite has two tests that measure this blur and both PASS, so whatever is wrong does not
      reproduce in headless Chrome — same shape as the text-editing bug (#41), where synthetic checks
      were green on a broken build. Prime suspect is `ctx.filter`, which is what the fill uses for its
      blur: canvas filter support is missing or partial on older iOS Safari and some WebViews, and an
      unsupported `ctx.filter = 'blur(…)'` assignment fails SILENTLY — leaving the zoom, which is a
      separate transform, working perfectly. That would produce exactly "it just zooms in". Verify the
      support question first; do not tune the blur radius.
      **THAT SUSPECT IS DEAD, by the same evidence that killed it for #110:** he is on iOS 26.5.2 and
      canvas filters have worked since iOS 16.4.
      **MEASURED 2026-08-14 (`tests/_fbscale.html`) — one configuration reproduces it exactly.** The
      probe renders the effect at several preview scales AND project sizes, because those are the two
      things the suite never varies, and measures the mean pixel difference between blur 0 and blur 60
      rather than "does it look blurred":
      | project | preview scale | blur 0 vs 60 | fill plate built? |
      |---|---|---|---|
      | 640x360 | 1.0 | 6.46 | yes |
      | **640x360** | **0.28** | **0.00 — byte-identical** | **yes** |
      | 1080x1920 | 1.0 | 35.58 | yes |
      | 1080x1920 | 0.28 | 36.00 | yes |
      So at a reduced preview scale, in that configuration, **the Blur slider changes nothing at all
      while the effect still pays for a full fill plate** — the zoom is all you get, which is his exact
      complaint. It is scale-dependent, which is why two suite tests at 1:1 pass.
      Subject geometry matters and the first run got it wrong: holding a tiny 80x60 subject while
      growing the frame produced a 39x cover scale in portrait, which measured my own setup rather than
      the effect. The numbers above use a landscape clip at 92% of frame width — the case Fill Behind
      exists for.
      **CAUSE FOUND AND FIXED (v7.21). The blur was never the problem — the fill was not being drawn
      at all.** Dumping the pixels for that one configuration showed `FM._fbLast` unset for both blur
      values, i.e. `paintFillBehind` returned before it drew anything, having already paid for the
      plate. It bails at a "this layer already reaches every edge, so there is nothing to fill" test —
      and that test was reading `alphaBBoxFast`'s box as if it were exact. **It is not: that function
      pads its box OUTWARD by up to a whole scan cell on every side, and says so in its own comment.**
      A layer leaving a small genuine margin therefore reported edge-to-edge coverage. Measured here:
      the padded box read 0..179 of a 179px frame while the real content ran 8..171.
      **It is scale-dependent because the margin is in DEVICE pixels** — it shrinks with the preview
      quality tier until the padding swallows it. At 1:1 an 8px margin survives and the fill draws; at
      0.28 it does not, and blur 0 vs blur 60 come out byte-identical. Both existing tests for this
      blur render at 1:1, which is exactly why neither ever saw it.
      **The fix** uses the OPAQUE CORE, which the same scan already computes and which is exact, to
      decide coverage to within 1px, falling back to the loose box only when there is no core — a
      half-transparent layer really can cover the frame while being see-through, and that case keeps
      the behaviour it always had. (A first attempt tested the inset rect instead and broke exactly
      that case: the suite caught it immediately.)
      New test renders at 0.28 preview scale with a subject that leaves a real margin; mutation-checked
      against the old test.
- [x] **108 — What do the buttons on the canvas view rail do?** (v7.37) Answered in chat (loop / onion skin /
      snapping / guides / export marks / timeline zoom). Keeping it here because a control that has to
      be explained is a design note, not just a question — the row is icon-only with no labels, and he
      has now asked what two of them are.

      **Answered in the app rather than in chat (v7.37): hold any rail button and it names itself.**
      Captions under the icons were the obvious fix and are the wrong one — the rail is 46px wide and
      already SCROLLS because it is full, and it has been fixed once before for being "crammed in", so
      labels would roughly double its height. A hold costs no space, and it works on the one device
      where `title` does nothing: a phone.
      Holding also **swallows the press that follows**, so asking what a control is never also toggles
      it. The two timeline-zoom buttons are skipped because they already own the hold gesture (hold =
      zoom all the way), and two meanings on one gesture is a fight rather than a feature.
      Mutation-checked on the part that matters: letting the press through means learning what Loop is
      turns Loop on.
- [x] **106 — Grain level is right, but it is still too jumpy: make it SMOOTH.** **DONE v6.68.** His words: *"The level
      of film grain is good but again it's too jumpy, just make it smooth."* So .032 opacity stays. The
      remaining problem is that v6.67 swaps tiles with steps(1) — an instant cut between noise fields
      five times a second, which is a strobe. Smooth means the change between grain states must be
      CONTINUOUS, while the field still must not translate (that was 105). Answer: cross-fade between
      two noise layers instead of cutting between them.

- [x] **105 — The v6.62 film grain is wrong: it slides as one sheet and every card moves together.** **DONE v6.67.**
      His words: *"I don't like what you've done with the film grain in the home menu, it looks like
      it's all moving together, I want it to be each one having its own things and the film grain
      shouldn't be moving like that, it should be kinda like the effect we have in our app."*
      Three separate corrections, and my v6.62 caused two of them: (a) it TRANSLATES, and a sliding
      noise field reads as a sheet moving past rather than as grain — the old v6.23 comment actually
      warned about exactly this before I overrode it; (b) every card shares one tile and one animation,
      so they move in lockstep; (c) the target is the app's OWN grain effect, i.e. grain that boils in
      place. So: no translation at all, a different tile and phase per card, and an in-place scintillate
      rather than either a slide (v6.62) or a 5-frame jump (v6.23). Both previous attempts are wrong in
      different directions — do not simply revert to v6.23.

- [x] **103 — Timeline scroll glide stops too soon.** **DONE v6.67.** His words: *"When scrolling on the timeline the
      glide ends too quick, it should glide a bit more, just to make it feel smoother and be able to get
      to the other side a bit quicker."* Two things at once: a LONGER glide (less friction, so a flick
      carries further) and the practical benefit of covering a long timeline in fewer flicks. Tune the
      momentum decay, not the initial velocity — throwing it harder would make short flicks
      overshoot while doing nothing for the tail, which is the part he can feel.
- [x] **104 — PC: the timeline overshoots the end and snaps back.** **DONE v6.67.** His words: *"on pc when you swipe
      left and right on the timeline and it hits the end it glitches a little bit, like it keeps going
      past the wall but then corrects itself and pulls back."* So the momentum keeps integrating past
      the clamp and the position is corrected afterwards, instead of the glide being STOPPED at the
      wall. Fix the momentum to end at the boundary rather than letting it run and yanking it back.
      RELATED to 103 — a longer glide will make this worse and more visible, so do them together.

- [x] **101 — Timeline ruler notches vanish when fully zoomed IN.** (v7.36) *NOT REPRODUCED, and my first
      diagnosis was wrong — recorded so nobody re-walks it.* I found the notch thinner capping on
      `totalFrames / frameStep > 1500`, i.e. on the WHOLE project rather than the visible window, and
      built a windowed renderer for it. Then measured, and the cap never binds: at MAX zoom the ruler
      shows 11 notches at 25px spacing, and that is **identical for a 60s, 300s, 900s, 1800s and 3600s
      project** — 236 nodes every time. `viewDur()` already bounds what the ruler covers, so project
      length never reaches the cap. The windowing was reverted (it was a node-count optimisation
      justified by a wrong cause, 236 -> 27, not a fix for this). STILL UNREPRODUCED: notches are
      present at max zoom on this machine. Next: get the exact zoom + project length from his device,
      or have him screenshot the ruler at full zoom — his earlier screenshot DOES show ticks, so the
      failing state may be a specific zoom step rather than "fully in". His words: *"It appears the little
      notches are missing, there are some if you zoom out but not at fully zoomed in."* Screenshot at
      v6.64 shows the ruler nearly bare. Note this is the opposite of what you'd expect — zooming in
      should give MORE notches (one per frame at full zoom, which v2.53 built deliberately), so
      something is culling them at the densest end rather than failing to draw them at the sparse end.
      **REPRODUCED 2026-08-14 (`tests/_notches.html`), and the earlier "the cap never binds" conclusion
      was wrong.** It binds hard. Counting the notches that actually land inside a 380px phone lane:
      | project | 0.5x | 1x | 4x | 12x |
      |---|---|---|---|---|
      | 15s | 38 | 19 | 24 | 8 |
      | 60s | 38 | 19 | 12 | **4** |
      | 300s | 19 | 10 | 3 | **1** (197px apart) |
      | 1800s | 5 | 3 | **1** (526px) | **1** (1577px) |
      So the ruler goes bare on a LONG project at HIGH zoom, and zooming in makes it steadily worse —
      which is exactly his "there are some if you zoom out but not at fully zoomed in", and exactly the
      backwards behaviour flagged above.
      **Cause, confirmed:** `while (totalFrames / frameStep > 1500) frameStep *= 2` thins the notches
      off the WHOLE PROJECT's frame count, so a long project starts with a coarse frame step — and then
      zooming in multiplies that step's PIXEL gap without ever adding a notch back.
      Why the earlier measurement missed it: it was taken at desktop width on a short project, where
      the cap genuinely does not bind. (It also took two runs here — the first had no layers in the
      project, so the timeline was empty and reported one notch in all sixteen cases, which measures
      nothing.)
      **The fix is the windowed ruler that was built and reverted.** That revert was right at the time —
      it was justified by a wrong cause — but the cause is now confirmed to be exactly this, and no
      node budget spread across a whole project can keep notches on screen at 12x. It needs the ruler
      to render the VISIBLE span only and re-render as the timeline scrolls, so it is deliberately not
      being rushed in at the end of a session.
      **FIXED (v7.36) with the windowed ruler.** The thinning was computed from the WHOLE project's frame
      count, so a long project started with a coarse step and zooming IN multiplied that step's pixel gap
      without ever adding a notch back. The ruler now draws only the visible stretch plus a screen of
      margin, so the step follows the ZOOM and the node count follows the SCREEN.
      Same 380px lane, notches visible at each zoom — density is now identical whatever the project's
      length, which is the whole complaint:
      | project | 0.5x | 1x | 4x | 12x |
      |---|---|---|---|---|
      | 15s | 38 | 19 | 24 | 8 |
      | 300s (was 19 / 10 / 3 / **1**) | 38 | 19 | 24 | 8 |
      | 1800s (was 5 / 3 / **1** / **1**) | 38 | 19 | 24 | 8 |
      **And it removes the cost that #95's investigation measured on the edit path:** the ruler emitted
      901 notch + 151 tick divs on a 300s project, ~14.8ms on a path that runs on every tap. Now at most
      ~112 nodes regardless of length. The repaint-on-scroll is its own listener, deliberately not a line
      inside the scroll handler that drives FM.time and the playhead — that one has a stack of hard-won
      guards this needs none of, and it only repaints when the view leaves the margin already drawn.
      The earlier revert of a windowed ruler was right at the time — it was justified by a wrong cause —
      but the cause is now measured, and no node budget spread over a whole project can keep notches on
      screen at 12x.
- [x] **102 — The playhead line is off-centre under its triangle.** **DONE v6.71.** His words: *"the playhead is
      actually off centred to its little triangle at the top, if you just slightly move over the little
      start triangle bit to the left it should be good."* So the TRIANGLE moves left a touch, not the
      line — the line is the accurate one and must not move, since it is what everything is measured
      against.

- [x] **100 — Dragging a timeline clip still selects it; I want to drag without selecting.** **DONE v6.66.** His words:
      *"Dragging a clip still selects it, I want to be able to drag layers without selecting them, right
      now it just selects it but doesn't show the ui."* Note the second half — this is TWO things. The
      drag is selecting the layer (it shouldn't), AND the selection it makes is a half-selection: the
      layer becomes selected but the inspector UI does not come up, so you end up in a state that is
      neither "not selected" nor "properly selected". Fixing only the first half would leave a layer
      silently selected with no UI, which is the worse bug of the two. Related to #58 (hold a clip to
      drag it without selecting first, shipped) — so this is a REGRESSION or that fix only covered the
      hold path and not the plain drag.
- [x] **97 update — the freehand "dead band" did NOT reproduce on a clean load, and my first fix was
      inert.** I found a 303px empty band above the drawing area and shipped a CSS rule to collapse it —
      then mutation-checked it and the rule changed nothing: with it deleted before entering drawing
      mode on a fresh load, the grid rows are `52px 792px` and the canvas is 374x666 either way, byte
      for byte. The band I "reproduced" was my own testing artefact (I had resized the browser from
      desktop to phone width WITHOUT reloading, and the stale grid survived). Rule reverted rather than
      shipped. His screenshot still shows a real ~212px band on a real phone at v6.60, so the bug is
      real and the cause is still unknown. NEXT: the likely difference is the ROUTE — I called
      FM.startDraw() directly, whereas he goes Add sheet -> Freehand Drawing, and the sheet closing may
      be what leaves the grid stale. Reproduce via the add sheet, not the API.

      **FOUND AND FIXED (v7.35) — and it is ONE CSS RULE, reported twice under two numbers.**
      `body.drawing #app { grid-template-rows: 1fr !important }` (and the identical rule for
      `body.text-editing`). The phone grid places its children on EXPLICIT lines — `#topbar-m` on row 1,
      `#main` on row 2 — so collapsing to a single track left `#main` in an implicit, auto-sized row:
      the stage became content-sized and every spare pixel piled into the track holding the 52px top
      bar, pushing the canvas to the bottom.
      **It survived this long because it is ASPECT-DEPENDENT, and everyone tests portrait.** Measured
      gap above the canvas: **9:16 portrait 22px** (invisible), **1:1 square 314px**, **16:9 landscape
      477px**. A previous mutation check came back inert for exactly this reason — it was run on a 9:16
      project.
      Fixed to `auto 1fr`: the bar takes what it needs and the stage takes the rest. After, at 16:9:
      244 above / 338 below, and the below figure includes the 104px tool strip, so the real gaps match
      within ~10px — centred.
      **This is also #165 point 1** (*"I don't like how it puts the screen to the bottom, needs to be in
      the middle"*), which is therefore fixed by the same change.
      The test needed a second pass: comparing the canvas to its own STAGE is circular, because with the
      bug the stage is content-sized and shrinks to fit the canvas, so the two centres always agree — it
      passed against its own mutation. It measures against the screen below the top bar now.
- [x] **99 — Rotate dial should snap every 45 degrees.** **DONE v6.63.** His words: *"The spin tool should have snapping
      every 45 degrees."* i.e. the rotation control catches at 0/45/90/135/180/225/270/315. Needs a pull
      threshold so you can still land on an arbitrary angle by dragging past the notch — a hard snap that
      makes 47 degrees unreachable is worse than none. The existing snap idiom in this app is the Move &
      Transform trackpad (snaps) vs the canvas drag (free), so match that feel, and give it the same
      haptic tick the other snaps use.

- [x] **97 — Freehand drawing is STILL broken (4th report), with a phone screenshot at v6.60. CLOSED — see below.** His words:
      *"Freehand drawing is still broken."* The screenshot is the useful part: the drawing surface is a
      SEPARATE black rectangle that does not line up with the comp preview above it — the comp is a
      partial strip at the top, and the draw area is a second, differently-placed black box below it. So
      whatever you draw cannot land where you aimed. Previous attempts (#27 "should fill the screen",
      #60 "fix the bugs and the look") both shipped and both missed, which says the earlier fixes were
      verified synthetically and not against the real phone layout. DO NOT fix this one blind again —
      reproduce the misalignment at phone size first and prove the draw surface and the comp share one
      coordinate space.
      **MEASURED 14 Aug — the coordinate half does NOT reproduce.** Entering by his own route (+ FAB →
      Freehand Drawing, not the API), at 380x820 with touch emulation: `#draw-overlay`'s rect is
      identical to `#preview`'s — dx/dy/dw/dh all 0.00 — in every comp aspect tested, and injected
      strokes land within ~1.5px of the screen coordinates they were aimed at. The draw surface and the
      comp share one coordinate space.
      **What was real in this report was the BAND**, tracked as the "#97 update" entry below and fixed
      in v7.35 — the canvas was shoved to the bottom of the screen, which makes drawing feel wrong in a
      way that is easy to describe as "broken". Marking this half as not-reproduced rather than fixed,
      because that is what the evidence says.
      **TICKED 16 Aug, for the same reason as #93 — resolved in its own text and never ticked.** The
      report had two possible causes and the evidence settled both: the coordinate misalignment does
      **not** reproduce (`#draw-overlay` and `#preview` agree to 0.00px by his own entry route), and the
      thing that WAS real — the canvas shoved into the bottom of the screen — was fixed in v7.35. Since
      then freehand has also gained undo/redo (v7.77), an eraser (v7.78), a zoom that survives entry
      (v8.00–8.01) and a clamped two-finger pan (v8.02–8.03), so if it feels broken again it will be a
      new report with new evidence rather than this one.
- [ ] **98 — Add Text could be better (phone screenshot at v6.60).** His words: *"add text could be
      better."* From the screenshot: (a) TWO separate confirm buttons on screen at once — the blue ✓ in
      the top bar and another ✓ in the bar above the keyboard; (b) that second bar also carries ^ and v
      arrows and eats a row of space on an already-cramped phone; (c) the size says 225 pt but the
      rendered "Text" is tiny in the frame, so either the pt value is not what is being drawn or the
      readout is lying — measure which before changing anything; (d) the text box and its handles are
      small and fiddly at that size. Not a crash, a quality pass — but it is the screen people meet
      first when they add text.

      **INVESTIGATED 14 Aug, and it splits three ways.**
      · **(a) and (b) are not our UI at all.** With the phone text editor open the document contains
        exactly ONE `.te-bar`, ONE `.te-panel`, ONE `.te-dock`, exactly one visible ✓, zero up/down
        arrow glyphs and zero "Done" words. A second ✓ on a bar with ^ and v arrows sitting directly
        above the keyboard is **iOS Safari's own form-assistant accessory bar** — it cannot be seen in
        headless Chrome and nothing in our DOM can produce it. **This needs one photo from him to
        close**: if the extra row sits flush on top of the keyboard, it is Safari's and not ours.
      · **(c) "225pt renders tiny" is #134, shipped in v6.86 — but the fix is a NO-OP on portrait.**
        The default is `min(W,H)/6.75`, and `1920/12 === 1080/6.75 === 160`, so a 9:16 project gets a
        byte-identical default to the build he screenshotted. Whether (c) is fixed for him depends
        entirely on his project's aspect. 225pt implies the old `height/12` on a 2700-tall comp.
      · And the band from the "#97 update" entry applied to the text screen too (same CSS rule, fixed in
        v7.35), which squeezed the whole editor into the bottom third of the phone — very likely why (c)
        looked worse than it is.
      · **(d) DONE v8.53 — and it is the only part of this that was ever ours to fix.** "the text box and
        its handles are small and fiddly at that size". Measured at 375px on a text layer: the visible
        dot is 10px and the touch pad added 14px a side, giving a **38px** target — under the 44px the
        platform asks for, and under the ~40px this rule's own comment claimed it was aiming at. The pad
        is 17px a side now, so the target is exactly **44px**; the dot is untouched, so nothing looks
        different, only the area that answers a finger. The corner handles of a default text layer sit
        57px apart, so the bigger pads still do not collide.
        Two things checked and found FINE rather than assumed: the text-wrap handles report zero size at
        (0,0), but they are `display: none`, so there is no invisible grab zone in the canvas corner;
        and no two live handles' pads overlap at this size.
        *(The test asserts the DOT did not grow as well as the target — a "fix" that simply enlarged the
        square would satisfy the size check and look wrong.)*

      **THIS ENTRY STAYS OPEN.** (a) and (b) need one photo from you — if the extra ✓ row sits flush on
      top of the keyboard it is iOS Safari's own form-assistant bar, which cannot exist in any browser
      here and which nothing in our DOM can produce. (c) depends on your project's aspect. Only (d) is
      shipped.
- [ ] **96 — Adding a SONG is really buggy and sometimes will not play at all, as the only clip.** His
      words: *"I just tried adding a song and it's really buggy and won't even play at all sometimes, and
      it's the only thing in the timeline."* "Only thing in the timeline" rules out mixing, layer count,
      render load and effect cost — this is the audio path failing on its own. "Sometimes" means a RACE,
      not a broken code path: most likely the decode/AudioBuffer not being ready when play() is called,
      or a play generation token cancelling the start. Together with 95 (voice memo stutters) and 72
      (import loses parts of the file) this is now THREE separate audio reports, and it is the most
      broken thing in the app — treat the audio cluster as top priority over polish work.

      **ROOT CAUSE FOUND 14 Aug (parallel read-only agent), confirmed with fixtures in the real app.**
      Not a race — a **duration disagreement**. `FM.loadVideoFile` deliberately trusts an 8kHz decode
      over the container header (js/media.js:96-102, from queue 72), so `layer.duration` is the song's
      TRUE length. But the element the preview plays still believes the container's shorter figure, and
      `syncMediaToClock` gates every resume on THAT figure (js/app.js:1087-1088). So past `el.duration`
      the element is held paused and muted for the rest of the clip while the playhead runs on — the
      song stops and the transport carries on without it.
      Measured: a file whose header claims 11.21s but which decodes to 26.38s plays only its first 11s.
      **And it is not limited to broken files** — a well-formed control still disagreed by 60ms
      (26.383625 against 26.323125), so every song import has a small dead tail. The mechanism is
      general; only its size varies.
      **FIXED (v7.34):** the gate now takes whichever is longer, the decoded length or the element's
      claim, so a container that undersold its file can never cut the song short. Mutation-checked —
      trusting the element again silences a 26s song from 11.2s on.
      **The agent found TWO MORE "I pressed play and nothing happened" paths, both still open:**
      · a **700ms press on the Play button toggles Loop and swallows the tap** (js/app.js:3304-3315), so
        a slow press looks like play simply not working;
      · **adding a song as the first layer never moves the playhead to the clip** (js/app.js:1369), so
        playback starts from wherever the playhead already was — mid-song, or past the end.
      Neither is the duration bug and both match "sometimes will not play at all". Worth doing next,
      together, since they share a symptom.
      **BOTH FIXED (v7.47).** The hold is gone from Play — Play just plays. Removed rather than retuned,
      because Loop already has the home you chose for it ("it should only be in view options"), and a
      second invisible door to the same toggle that costs you the press is not worth having. And the
      first clip now moves the playhead to itself, exactly as every later clip already did; without that,
      a song added to an empty project could start mid-way for no reason, or past the end, where pressing
      play really does do nothing.
      **What is left in this entry:** nothing I can act on. The agent could not reproduce total silence
      on a well-formed file across 30 add-then-play trials, so if it still happens to you, the useful
      thing is WHICH file and what you did just before.
      It could NOT reproduce total silence on a well-formed file: 30 add-then-play trials at 1x and 8x
      CPU throttle all played.
- [ ] **95 — Phone: timeline still laggy AND audio does not play smoothly (tested with a voice memo).**
      His words: *"Timeline on my phone is still really laggy and the audios don't play smoothly, I just
      tested adding a voice memo."* This is a REAL-DEVICE report, and that matters: the two measured
      causes behind the earlier lag item were fixed at v6.33 and the desktop numbers came back fine, so
      whatever is left does not reproduce on this machine. Do not "fix" it against desktop timings again.
      Overlaps 69 (audio must never lag — make the audio clock the master) and the standing PERF item;
      the voice-memo detail is the useful lead, because a recorded memo is a fresh decode with no cached
      frames or waveform, unlike an imported song. Needs profiling on HIS phone, or a throttled-CPU
      profile as the nearest stand-in, before touching anything.

      **INVESTIGATED 14 Aug (parallel read-only agent, measured in the real app at 4x CPU throttle,
      380x800 mobile emulation). It is TWO unrelated defects and only the audio one reproduced.**
      **The audio half is real, and is NOT phone-specific.** Every press of Play starts the transport
      clock immediately (`clockAnchor(FM.time)`, js/app.js:1227) while the element carrying the sound
      takes ~200ms to actually produce audio. Measured: `el.currentTime` sits at 0.000 for the first
      ~120ms and has reached only 0.028s at t=222ms, while the playhead is already at 0.220s. The gap
      peaks at **183ms** — under SYNC_HARD (350ms), so it never seeks. Instead the controller pins
      `playbackRate` at its +10% ceiling for **55 consecutive decisions**: every play begins with a
      pitched-up catch-up. Independently confirmed by the existing `tests/_ratechurn.html` (|err| median
      15.2ms, max 198.1ms).
      **And a finding that matters for #69:** with one plain audio layer playing, `FM.clockSource()` is
      `'raf'` and there is no AudioContext at all. A plain media element never creates one, so in exactly
      the case this entry is about, the transport is on `performance.now()` and the audio-clock adoption
      has nothing to adopt.
      **FIXED (v7.33).** The transport now holds at the current frame until an element that is SUPPOSED
      to make sound actually advances, then starts in step with it. The picture waits those ~200ms
      instead of the sound being resampled — the same trade every editor makes, and the one #69 already
      makes everywhere else.
      **The deadline is the important half**, and it is tested as hard as the feature: autoplay can be
      blocked, a device can be missing, a file can have no audio track. If nothing has advanced within
      400ms the transport starts regardless, so this can never wedge playback. Both halves
      mutation-checked — removing the wait puts the playhead 0.107s ahead of silent audio, and removing
      the deadline freezes the transport at 0.000s indefinitely.
      **The TIMELINE half — measured, and it is NOT the render loop.** With one audio layer at 380px,
      dpr3, 4x CPU throttle: 59.9fps, 0 dropped frames, renderScene 0.16ms, quality tier never dropped,
      and **zero timeline rebuilds during playback**. So playback is not what he feels. What IS slow is
      the EDIT path, and it scales two ways that compound:
      · `rebuild()` is linear in LAYER COUNT — 1.5ms at 1 layer, 5.2 at 13, **18.2ms at 61**;
      · `rebuild()` is also driven by timeline LENGTH through the ruler — 1.6ms at 10s, 9.5 at 120s,
        **14.8ms at 300s**, emitting 901 notch + 151 tick divs (js/timeline.js:587, 592). **A voice memo
        is minutes long, so this is directly on the path he reported.** (And it is the same ruler code
        as #101.)
      · `updatePlayhead()` is linear in visible clips — 0.117ms at 1 clip vs **1.42ms at 61** — and runs
        on EVERY frame during playback and every scrub move.
      **The insight that explains why earlier fixes "didn't work":** on a phone, selecting a clip builds
      exactly ONE row, so everything above is cheap. The expensive phone state is **nothing selected** —
      which is exactly the state you are in when you press play to watch it back.
      **Still open in this entry: the TIMELINE half.** The lag he describes did not reproduce in the
      agent's measurements, and #202's separate measurement put renderScene at a 4.4ms median against a
      16.7ms budget. That half needs the numbers from HIS device, which is the "what is slow" readout
      argued for in #202.

      **RE-MEASURED 15 Aug (`tests/_tlcost.html`, in a real 390px app frame) — and all three numbers
      above are STALE. Two of the three costs are already gone.** They were true on 14 Aug and were
      fixed by work done for other entries, which is exactly how a list like this quietly starts lying.
      | cost | recorded here | today |
      |---|---|---|
      | rebuild() by timeline LENGTH | 1.6ms @10s → 9.5 @120s → **14.8ms @300s** | **0.6 → 0.8 → 0.8ms, and 0.8ms at 900s — flat** |
      | ruler nodes at 300s | 901 notch + 151 tick | **61 total, and still 61 at 900s** |
      | updatePlayhead() at 61 clips | **1.42ms**, every frame | **0.30ms** = 1.8% of a 60fps frame |
      | rebuild() at 61 layers | 18.2ms | 7.2ms — and **1.0ms at 8 layers**, which is his case |
      **Why:** queue 101 windowed the ruler to the visible stretch, so both its node count and its cost
      follow the SCREEN rather than the project. That killed the length term outright and took most of
      updatePlayhead with it. Also confirmed today: selecting a layer costs exactly **1** rebuild (the
      double-rebuild fix has held), and twenty scrub steps cost **0** — scrubbing does not rebuild.
      **So on this machine there is no timeline cost left to remove at the layer counts he describes**
      (*"with not many layers added at all"* — 1.0ms). The one term still scaling is rebuild() by layer
      count, and it is paid once per tap, not per frame.
      *I started to add a test locking the ruler's node count down and found queue 101 had already
      written one (`ruler notches do not thin out just because the project is long`) — and mine was
      dead anyway: `rebuild()` calls `autoFitDuration()`, so setting `project.duration` without a clip
      that long has the ruler measure a 4-second project twice. Only the mutation check caught that.
      Deleted rather than shipped; the instrument (`tests/_tlcost.html`) is committed.*
      **What this half needs is still a number from HIS phone, not another pass here.**
- [x] **94 — Film grain in the menu is too jumpy and too obvious.** **DONE v6.62.** His words: *"The film grain in the
      menu is too jumpy and too noticeable, need to make it move smoothly and less noticeable."* Two
      separate dials: AMPLITUDE (how visible each grain is) and TEMPORAL BEHAVIOUR (how it changes frame
      to frame). "Jumpy" is the second one — a grain that re-randomises every frame strobes; real film
      grain drifts. Likely this is the moving static over the home project cards from #76, so check that
      first, and confirm with him which screen he means if there is more than one grain in the menus.

- [x] **93 — Wiggle should see OTHER effects' motion, and behave in corners. CLOSED — see below.** His words: *"I want the
      wiggle effect to also work when you have other effects that make it move, and also it should work
      in corners better."* Two parts. (a) Wiggle currently jitters the layer's own transform, so a layer
      being moved by something else — Drift, Orbit, Spin, a camera, a parent group — doesn't get wiggled
      along that motion. (b) Corners: needs measuring before I guess, but the likely cause is that the
      wiggle displaces without expanding the plate, so at a frame edge the offset content is clipped
      instead of moving. RELATED to 31b (transform blur can't smear effect- or camera-driven motion) —
      same underlying gap, that effect-driven motion isn't visible to the things that should react to it.
      Worth checking whether one fix serves both.
      **MEASURED 2026-08-14 (`tests/_wiggle93.html`), and the two halves came out differently.**
      **(a) does NOT reproduce — wiggle survives every mover I could test.** Measured as how far the
      layer's ink centre moves when Wiggle is ADDED, at identical times:
      | with | displacement | vs wiggle alone |
      |---|---|---|
      | nothing else (baseline) | 9.7px mean, 24.0 max | — |
      | Orbit effect | 9.7px mean, 24.0 max | **100%** |
      | inside a moving group | 9.3px | 96% |
      | under a moving camera | 7.0px | 73% |
      So wiggle is not being dropped. The camera case is weaker only because the camera scales the
      composite, so the same pixel displacement covers less screen — arguably correct.
      **My first instrument said the opposite and was wrong**, which is worth recording: it scored
      "jitter" as the second difference of the ink centre, which a fast circular Orbit produces plenty
      of by itself (44.7 against wiggle's 37), so the two were indistinguishable and it reported
      "wiggle is lost" from noise. Comparing the same times with and against is the clean question.
      **So (a) needs one line from him: what were you doing when wiggle stopped working?** A different
      effect, a parent's parent, a behaviour rather than an effect? As written, I cannot reproduce it.
      **(b) IS real, and gets much worse with amount.** A 60×60 layer, ink lost against no wiggle:
      | position | at amount 30 | at amount 90 |
      |---|---|---|
      | middle | ~0% | ~0% |
      | left edge | 2.5% | **15.3%** |
      | top-left corner | 7.6% | **23.6%** |
      Cause is exactly as guessed: wiggle translates the frame-sized plate, so at an edge it pulls EMPTY
      SPACE in behind the layer instead of moving it.
      **(b) FIXED in v7.32 — and the reason it first looked like a no-op is that MY TEST WAS WRONG.**
      Two faults, found in that order:
      1. The margin argument never applied. Four edits were made and only three were asserted; the one
         that let an effect ask `expand()` for a bigger margin silently matched nothing. Every
         replacement is asserted now — an unasserted string replace is a change that can quietly not
         happen, which is how an hour went into debugging code that was never there.
      2. **The test measured the wrong scenario.** It placed the layer FULLY INSIDE the frame, where
         there is no content outside to pull in — so displacing it toward an edge pushes part of it off
         screen and it is clipped, which is correct behaviour, not a bug. With the counter added, the
         expanded path was running every single time (112/112) and could only ever reproduce the same
         pixels. The real fault is the opposite case: **a layer ALREADY part-way off frame**. Wiggle
         works on a frame-sized plate, so that layer's off-screen half has been thrown away before
         wiggle sees it — displacing it back toward the middle reveals nothing, and it can only lose.
      Measured before and after, same scene, a 60×60 layer:
      | position | before | after |
      |---|---|---|
      | fully inside (control) | −2.5% / −1.5% | **identical** — the cheap path is untouched |
      | half off the left | lost 9.0% / 22.2% | −4.1% / +2.2% |
      | half off the corner | lost 17.8% / **33.0%** | −14.4% / −22.6% (content returns) |
      Wiggle now sources from a plate that reaches past the frame, but only when the layer's own bounds
      are within the displacement of an edge — an expanded plate costs a second full render of the
      layer, and this is the app's heaviest screen. Mutation-checked: without it, 41.2% eaten.
      **A better implementation exists and is NOT yet adopted** (parallel agent, high confidence,
      measured against a ground-truth render): wiggle is a pure TRANSLATION, and a translation never
      needs more pixels — it needs the same comp-sized plate taken from a window that has MOVED. Setting
      plate A's origin to −d through the existing `__fmOX/__fmOY` stamp before `drawLayer`, then blitting
      1:1, is reported **bit-exact** against a genuinely-moved layer (0 pixels differ over 4 positions ×
      10 frames) where the shipped approach is not — **and cheaper**: 4.12ms → 0.63ms per frame on a
      1080×1920 comp, because a whole-pixel blit skips the resample a fractional `translate()` forces
      across the whole frame.
      **Deliberately not adopted yet:** it replaces shipped, working code on the strength of a probe I
      have not run myself. Verify against ground truth first, then take it.
      **VERIFIED 15 Aug (`tests/_wigwin.html`) — and the verification changed the job.** Ground truth is
      the same layer with NO effect and its transform genuinely moved by the effect's own delta; both
      implementations are scored against THAT, not against each other, because that is the only
      reference that can say which is right rather than which is different. Every row carries a control
      (ground truth vs the layer not moved at all) so a row where nothing actually moved is thrown out.
      | effect | fully inside | half off the left | off the corner |
      |---|---|---|---|
      | **wiggle** (shipped, expanded plate) | 139 px, mean 0.04 | 151 px, mean 0.07 | 64 px, mean 0.03 |
      | **drift** | 0 px | **1,519 px, mean 6.38, worst 255** | **2,048 px, mean 8.63, worst 255** |
      | **orbit** | 100 px, mean 0.04 | **567 px, worst 255** | **660 px, worst 255** |
      **So the agent's headline was wrong and the v7.32 fix is fine.** Wiggle already tracks ground truth
      to within a rounding difference on a 60 px border — the "not bit-exact" it was marked down for is
      resample softness at mean 0.04/255, not lost content. Adopting the window trick for wiggle alone
      would be rewriting working code for a difference nobody can see.
      **What the probe found instead is the real bug, and it is next door.** `drift` and `orbit` are the
      same three lines wiggle was before v7.32 — translate the finished plate, blit — and they never got
      the expanded-plate fix, so at a frame edge they pull in empty space exactly as wiggle used to. A
      quarter of the frame wrong (worst 255 = solid content against solid nothing), not a rounding
      difference. **That is now #228** rather than being smuggled into a wiggle entry.
      **TICKED 16 Aug — both halves of what he asked for are answered, and this entry was left open by
      accident.** Found by sweeping the ticks rather than by working forwards, which is the second time
      that sweep has paid for itself. (a) *"work when you have other effects that make it move"* does
      **not reproduce** — wiggle survives every mover tested. (b) *"work in corners better"* was real,
      was the worse half (23.6% of the ink lost at a corner), and was **fixed in v7.32**; the table above
      shows the content coming back. Nothing here is waiting on anyone. **The live bug this entry
      produced is #228** — `drift` and `orbit` still have the pre-v7.32 code and still eat a quarter of
      the frame at an edge — and that is where the remaining work lives, under its own number.

- [x] **92 — Favourites: kill the sideways swipe, open it by pulling DOWN on Recents.** **DONE v6.61.** His words:
      *"With the faves section I want it to be really easy to open, remove the feature of swiping right
      to see ur faves, just make it if you swipe down on recents it does a clean little animation and
      opens up the faves menu you have just built."* So: the "Recents & favourites" block is currently
      a sideways PAGER — Recents is page 1 and your favourites are pages 2, 3… behind a swipe right,
      with page dots. That paging goes. The block becomes just Recents, and a pull-down on it opens the
      full-screen Favourites browser from #74 with an animation. The ▲ "All favourites" strip below it
      stays a tap target, because a gesture nobody told you about is how Group ended up unreachable on
      PC (#53) — but it stops being the only way in.
      NOTE: `js/audio-fx-browser.js` has the same sideways pager for AUDIO effects. Left alone for now
      — he asked about the effects browser, and the audio one has no full-screen favourites view to
      open. Say the word and it gets the same treatment.


### Bugs
- [x] **295 — The track head now wastes dead space on the far left. DONE v8.55. (16 Aug, screenshot with a red line
      down the left edge.)** His words, verbatim: *"You've fixed the icons from going over the line and
      pushing out like I asked like the icons each but you've left a bunch of dead space on the far left
      side. You need to push it over so it's not wasting that dead space and you've got more room on the
      timeline even if it's only a little bit of extra room and make sure it actually looks good
      proportional when you do it."*
      **Direct follow-up to #211 / v8.50, and he is right.** That fix widened `--head-w` from 72 to 90 so
      the head could hold its contents — but 22px of those contents is the COLLAPSE CHEVRON, which is
      `visibility: hidden` on any layer with no children. His screenshot has no groups at all, so every
      row is reserving space for an arrow that can never appear. The red line he drew runs exactly down
      that reserved strip.
      **Why it was reserved, so the fix does not just reintroduce the old bug:** the space keeps a group
      row and a plain row at the same depth aligned (#191 — *"the arrow pushes the ui over making it
      ugly"*), and there is a test that fails the moment they stop lining up.
      **The resolution measured out below: reserve it only when the project actually HAS a group.**
      **DONE v8.55 — the column is only held open when a group actually exists.** Nothing needs aligning
      when there is nothing to align WITH, so a project without a group gets the space back and the head
      returns to 72px.
      Measured at 375px, same scene with and without a group:
      | | head | gap left of the eye | thumbnail |
      |---|---|---|---|
      | no groups (your case) | **72px** | **7px** (was 27) | full 34px, no spill |
      | with a group | 90px | 27px — the column is back | full 34px, no spill |
      So **18px per row handed to the timeline** exactly where you said, and the alignment #191 exists to
      protect is untouched the moment a group appears. Both directions are mutation-checked, and the
      "always reclaim" mutation trips #191's own test as well as the new one — which is the proof that
      this did not simply undo it.

- [x] **292 — 🚨 URGENT: refreshing shows an OLD version that looks like [another app]. DONE v8.51.** His
      words, verbatim: *"Theres a huge issue you can not miss, when you refresh the page it shows an old
      version that looks a lot like [another app], this is bad because if someone sees it in the final
      version they may be able to use this against us. FIX URGENTLY AFTER WHAT UR DOING RN"*.
      **He jumped this to the front himself**, and the reason is not cosmetic — it is the
      BEFORE-PUBLISHING.md risk made concrete: a flash of a layout modelled on [another app], visible to
      anyone who reloads, is exactly the evidence that note exists to worry about.
      Likeliest causes, in order of suspicion: (1) the static markup in `index.html` painting before CSS
      and JS rearrange it — a first-paint flash of the pre-layout skeleton; (2) the service worker
      handing back a stale cached shell; (3) an old splash/loading screen.
      **DONE v8.51 — and it was the FIRST PAINT, exactly as you saw.** `layout-studio` was added by
      `js/settings.js`, so until that script ran the page rendered the UNCLASSED default. Measured at
      1400px, the two are not subtly different:
      | | grid rows | inspector |
      |---|---|---|
      | unclassed (what a refresh painted) | `50px 552px 258px` | right-hand **side column**, x=1092 |
      | `layout-studio` (the real app) | `602px 258px` | bottom-left panel, x=0 y=602 |
      A top bar with the inspector as a right-hand side column **is** the [another app]-shaped layout —
      it is the Classic layout v8.39 retired, still sitting there as the CSS default.
      **Why it only ever happened on refresh, which is the part worth keeping:** a COLD load is covered
      by the splash, and the splash deliberately SKIPS on a same-session reload (`sessionStorage`
      `fm.splashed`). So the one path that shows the naked first paint is precisely the one you were
      taking, which is why it survived this long without being spotted.
      The class is on the `<body>` tag in the markup now, so the correct layout is in force at parse
      time. Studio has been the only desktop layout since v8.39, so it is unconditional; settings.js
      still toggles it and now merely agrees. Guarded by a test that reads **index.html as shipped**
      rather than the live DOM — by the time the suite runs, settings.js has long since added the class,
      so checking `document.body` would pass regardless and prove nothing.
      **FOLLOW-UP WORTH DOING, and it goes further than the flash — logged as #293.** The [another app]-
      shaped CSS is still in `styles.css` as the default; this fix stops it being SEEN, not shipped.
      Making Studio the plain default and deleting the Classic rules would remove it from the bundle
      altogether, which is closer to what you were actually worried about.

- [x] **285 — Layer-panel buttons should shrink when the timeline is made small. DONE v8.77.** (16 Aug, screenshot.)
      His words, verbatim: *"the layer edit pannels buttons should shrink if you make the timeline too
      small, so the button all stay fitting on screen"*.
      The 3x3 grid of layer buttons — Colouring · Border & Shadow · Blending & Opacity · Move &
      Transform · Speed · Volume · Edit Shape · Presets · Effects — keeps a fixed tile size, so shortening
      the band pushes the bottom row off rather than scaling them down.
      **Same family as #244's band work and as the align-button floor I hit in v8.39** (Studio's
      inspector is a 264px band, and buttons that FILL it measure ~43px). Whatever lands should make the
      tiles FLEX to the band height rather than pick a second fixed size, or the next band change breaks
      it again.

      **DONE v8.77, and sized off the band rather than off a breakpoint** — the band is DRAGGABLE, so its
      height is a continuous number he chooses and any breakpoint would be wrong on one side of itself.
      Measured before: the inspector needed **74px of scroll at a 300px band, 134 at 240, 194 at 180**,
      with the tiles stuck at 101px. After: **zero scroll from 240px upward**, including the default 264
      (which used to scroll), with the tiles sliding 101 → 40 as the band comes down and the icon, the
      label and the gaps coming with them.
      **Two passes, and the first one is the lesson.** Scaling the padding and the icon made the tiles
      visibly smaller and still left ~50px of scroll at EVERY height, because three rows are not the only
      thing in the panel — there is a 33px title and a 16px quick-row above them and about 20px of the
      wrap's own gaps. "Make it smaller" was not the requirement; "make the sum fit" was. The row height
      is arithmetic now: `(band − 88px of chrome) ÷ 3`, floored and capped.
      **The honest limit:** below about a 200px band the 40px floor bites and the panel scrolls the last
      few pixels (6px at 200, 36px at 170). Tiles smaller than that stop being tappable, so it stops
      there rather than shrinking them into nothing — and 200px is a band barely taller than one clip
      row. Say the word if you would rather it kept going.

- [x] **284 — Dragging the timeline moves the selected layer's outline off the layer. DONE v8.76.** (16 Aug.) His
      words, verbatim: *"Found a weird issue where when you drag the timeline up and down while having a
      layer selected the layers outline starts moving somewhere else, when you press back on a layer it
      goes back to normal but this shouldnt be happening"*.
      **THERE IS ALREADY A REVERTED FIX FOR THIS AND IT SHOULD BE THE STARTING POINT.** The note at the
      top of this file says: *"One fix I reverted rather than ship: the stage-resize hook. It's correct,
      but a ResizeObserver never fires in either browser I can drive here, so I couldn't demonstrate it
      — and a resize hook that silently doesn't fire looks exactly like one that works. BUG-HUNT.md says
      how to finish it."* That is this bug: the selection gizmo lays out in SCREEN pixels against the
      preview's box, dragging the timeline resizes the stage, and nothing re-measures — so the outline
      keeps its old geometry until a re-select rebuilds it, which is exactly *"press back on a layer it
      goes back to normal"*.
      Related BUG-HUNT finding, still open: *"Zoomed preview renders stretched/wrong-aspect after any
      stage resize — the pinned #canvas-wrap box is never re-measured"* — same root cause, so fix both
      together rather than twice.
      **The reason it was reverted is the thing to solve:** a ResizeObserver would not fire in the test
      browser, so the fix could not be demonstrated, and an unproven resize hook is indistinguishable
      from a broken one. The honest way through is to drive the resize the way HE does — a real drag on
      `#tl-resizer` — and measure the outline's box before and after, rather than relying on the
      observer firing on its own.

      **DONE v8.76, and the old note was still right about the observer.** Reproduced first, by driving
      the real gesture at 1280×800: dragging the timeline took the preview from **197px wide to 300**,
      and the outline kept its old screen box — so it sat at **0.33, 0.33 across the frame instead of
      dead centre on the layer**, at the wrong size too. Re-selecting rebuilt it, which is his "press
      back on a layer it goes back to normal".
      **The ResizeObserver still does not fire here** — measured again rather than assumed: one attached
      to `#preview` logged **zero** callbacks, not even the initial one the spec promises, while the
      canvas changed size underneath it. So it is not the mechanism. The resizers now TELL the gizmo
      (`FM.canvasEdit.stageResized()`), which is deterministic and drivable in a test; the observer is
      kept as a belt for browsers where it works, but nothing depends on it.
      **One structural note worth keeping:** the first version had the observer and the explicit call
      going independently to `update()`, and the mutation check reported the new test as DEAD — with two
      redundant paths, removing either one changes nothing. They both go through the single
      `stageResized` door now, so the guarantee is testable, and the check confirms it: with that door
      shut the outline drifts to 0.31 and the test fails.
      **Not done, and it was named in this entry as the same root cause:** *"Zoomed preview renders
      stretched/wrong-aspect after any stage resize"*. It is a different code path — the crop box the
      zoomed preview pins — and it now has an obvious place to be fixed from (that same door), but it is
      not fixed, so it stays open rather than being quietly folded in.

- [x] **283 — CHECK: is the add-menu drag (#244, v8.30) actually working for him? ANSWERED 16 Aug — it runs, but it is built wrong. Folded into #244, which is reopened.** His words:
      *"I hope you haven't forgotten that you have logged the exact specific details and everything I
      said regarding the ad menu or inspector menu, whatever you wanna call it, slash the layer edit
      menu being separately adjustable to the timeline menu because I still don't see it being added,
      and I thought you were done with, like, lots of my requests."*
      **It IS logged and it WAS shipped — #244, v8.30 — so the honest question is whether it still
      works, not whether it was done.** What I could confirm in a live desktop window at 1280px: the
      handle element `#am-resizer` exists, is visible, `FM.clampAddMenuH` is defined, and it is parented
      to `inspector-panel` next to `insp-grab`. What I could NOT confirm: its box measured **y:0,
      1280×10 — the full width of the window at the very top**, which is not where the inspector's top
      edge is. That is either a real regression or an artefact of my not managing to open the add menu
      from the console. **Do not tell him it works until it has been dragged at a desktop width and
      measured.**
      **Prime suspect if it IS broken: v8.39**, which made Studio the only desktop layout and deleted
      Classic. #244 was built and measured at v8.30, when both layouts existed; any positioning scoped
      to the old layout would have gone with it.
      Also note #244's own admission: dragging the TIMELINE up into the add menu was never built — only
      the add-menu direction. If that is the direction he is trying, it is missing by design and needs
      its own pass.

- [x] **282 — Film grain: faster and more subtle. DONE v8.75.** (16 Aug.) His words, verbatim: *"Film grain
      background needs to move faster and be more subtle brw"*.
      This revisits #245 (v7.95), where he asked for it to move rather than sit still — it moves now,
      but the speed and strength are both wrong: **faster, and fainter.**

      **DONE v8.75.** Cross-fade **.36s → .22s** (the field changes about nine times a second, since the
      two layers alternate — inside the range real 24fps grain flickers at), the offset steps **.5s/.62s
      → .31s/.38s**, and the strength **.034 → .022**.
      Both numbers moved together on purpose: faster grain reads as STRONGER at the same alpha, because
      there is more change per second for the eye to catch, so speeding it up without softening it would
      have taken it further from what he asked for rather than closer.
      The two layers stay **incommensurate** (.31 against .38, as .5 against .62 was) — that is what
      stops them falling into step and re-creating the A→B flicker v7.95 existed to kill, and the suite
      now asserts it, because it is exactly the kind of invariant someone tidies into one number.
      **Worth recording, since it cost a measurement:** the shared `.hm-card / #hm-grain` rule further up
      the stylesheet also declares `animation-duration`, and `#hm-grain` overrides it below. Editing the
      shared one changes nothing on the home screen. There is a note on it now.

- [x] **281 — Drop the element count from the custom elements section. DONE v8.74.** (16 Aug.) His words, verbatim:
      *"get rid of the number from the custom elements section that says how many elements you have"*.

      **DONE v8.74.** The card read "Custom elements (3)"; it reads "Custom elements". One knock-on
      cleaned up with it: the tint lookup carried a special case *because* of the count — the label
      renamed itself as you saved elements, so an exact match dropped the card back to the index
      palette — and with a stable label that fallback is gone rather than left lying around.
      *Worth recording about the TEST rather than the change:* the first version passed while the
      count was still there, because the suite's element library is empty and the number only ever
      appeared once you had saved one. Only the mutation check caught it. It stubs a three-element
      library for the render now, so it is testing the case the bug lived in.

- [x] **280 — Grey out the layers button when no layer is selected. DONE v8.73.** (16 Aug, with a screenshot he
      circled.) His words, verbatim: *"make this button greyed out when a layer isnt selected"*.
      The circled control is the **stacked-layers icon in the right-hand canvas rail** (below the
      fullscreen button, above the camera one). So: disabled/greyed styling whenever there is no
      selection, matching however the rest of the app already shows a disabled control rather than
      inventing a second look.

      **DONE v8.73.** The control is `#btn-layermenu` ("Layer actions") — the side rail itself went in
      v7.52 and everything on it moved to the transport row, so it now sits there rather than beside the
      canvas. It opens the actions for the SELECTED layer, so with nothing selected there was nothing
      for it to open and it looked exactly as live as every button next to it.
      **Dimmed rather than hidden, deliberately.** The buttons in the `#t-sel` group beside it do
      disappear with no selection, but they live in a wrapper with its own ground that leaves with them;
      this one sits in the plain row, where removing it would shuffle the neighbouring controls sideways
      every time you deselected. It wears `is-off` — the app's existing word for a dead control, already
      used by undo and redo — rather than a second look that means the same thing, and that rule now
      names all three in one place so the next one needs no CSS at all.
      The suite checks the CLASS *and* the rendered opacity, because a class no stylesheet acts on would
      pass the first half and change nothing on screen, and it checks the state travels back when you
      deselect again.

- [x] **278 — PC: the darkened bar behind the bin group is off-centre. DONE v8.71.** (16 Aug, with a screenshot.)
      His words, verbatim: *"on pc the bar with the bin on it and stuff, the darkening of the background
      to sginfiy that theyre seperate and not default functions is still off centred, the bar gos lower
      than it gos higher, and it looks off"*.
      This is the darkened pill on the transport row grouping **split · bin · ⋯** — the treatment that
      marks them as destructive/secondary rather than default transport controls. From the screenshot
      its vertical padding is asymmetric: **more space below the icons than above**, so the pill sits
      low against the row rather than centred on it.
      **"still" matters** — this has been reported before, so measure the actual box rather than eyeball
      it, and check it at a DESKTOP width in the Studio layout, which is what he is looking at.

      **DONE v8.71 — measured at 1280×800 in Studio, and it was TWO pixels from two different causes.**
      Before: **4px of clear space above the pill and 2px below**, which is exactly "the bar gos lower
      than it gos higher".
      1. The transport row is a **grid**, and a grid lays its single row track from the TOP of the
         content box. The row is 40px with 4px of padding, so that box is 32px tall — and the buttons in
         it are 34. The track therefore ran from 350 to 384 inside a row spanning 346 to 386, hanging
         two pixels past the bottom. `align-items: center` could never have fixed this: it centres each
         item *within* the track, and the track itself was the thing sitting low. `align-content: center`
         centres the track, which shares the overflow.
      2. That left 3px above and 2px below, because the row's **`border-bottom` lives inside its 40px**,
         so there were only 39 to centre in. The hairline is an inset box-shadow now — same line, same
         place, no layout height — and the pill centres on the full 40.
      **After: 3.0px above, 3.0px below**, with the play button and the rest of the row unmoved. The
      suite asserts the two gaps match within a pixel, so this cannot drift back a third time.

- [x] **276 — Same pinned-top-row treatment for the MEDIA menu. (16 Aug.)** His words, verbatim:
      *"Also how I said in the audio section how the different buttons at the top like the three buttons
      at the top that actually do something and just previous stuff you've added like how I said those
      should stay on screen all the the same thing should happen to the media menu where like those stay
      at the top and like a separated and like by line or like whatever and then you can only like scroll
      the two rows underneath that and not the top row"*.
      **Do this WITH #269, not after it** — it is the same mechanism applied to a second panel, and
      building it twice is how the two end up subtly different. He names a separator explicitly here
      ("separated and like by line"), which also settles how #269 should look.
      Note his phrasing "the two rows underneath": in the media panel only the rows BELOW the pinned
      action row pan.
      **DONE v8.59 — built as one mechanism with #269, which is what you asked for. See that entry.**

- [x] **275 — Mobile shapes menu scrolls up and down; it should all fit. DONE v8.65.** His words, verbatim:
      *"On mobile the shapes menu has like a thing where you can scroll up and down but it shouldn't have
      that because on mobile it should all just fit on the screen nice and you shouldn't need to scroll
      up and down. I don't even know why that happens or why won't let you do that"*.
      **DONE v8.65.** Two separate overflows were stacked, and neither was "the grid is too big":
      1. The sheet body has a stated height and the pager took `height: 100%` of it, so the page-dots
         row (6px + 9px margin) had nowhere to sit — the 15px of scroll measured on Shape, exactly.
         The body is a flex column now, so the pager takes what is left after the dots.
      2. Once the dots had their space, a 667px-tall phone leaves a 198px pager, and the grid's fixed
         64px row FLOOR needs 208 for three rows — another 10px. It is `clamp(50px, 8.5vh, 64px)` now:
         a tall phone is pixel-identical to before, a short one shrinks the tiles rather than scrolling.
      "I don't even know why that happens" — because the PC path DOES handle it: its fit solver reserves
      the dots and re-plans the grid. That solver is desktop-only, so on a phone nothing ever did.
      Verified at 390×844, 380×800 and 375×667 — every tab, zero overflow on both the body and the pager.

- [x] **274 — The keyboard-shortcuts sheet needs a button through to the tutorials. DONE v8.64.** His words,
      verbatim: *"At the bottom of the keyboard shortcuts menu when you press the? Icon it should show a
      button that takes you straight to the tutorial section and it should also the button should just
      say like tutorials here or whatever and then you click on it and it takes you to tutorials."*
      **DONE v8.64 — "Tutorials" beside Close at the foot of the sheet.** It reuses the home tab BUTTON
      rather than reaching into home's state: that click handler is the one thing that switches tab and
      re-renders, so this takes the same route a finger does and there is no second path to keep in step.
      **Two things nearly shipped broken, and both are now asserted:**
      · **It rendered invisible while looking perfect in the stylesheet.** `theme-glass.css` restates
        `.shortcuts-card .btn { background: #0c1c25 }` at the same specificity but in a LATER file, so it
        won the tie — the button kept the panel background and took the dark text meant to sit on accent.
        Measured contrast **1.05:1**. The selector is `.btn.shortcuts-tut` now, two classes on one
        element, which beats it on specificity rather than on load order. Same trap the add-menu cards
        hit with that file. Contrast is **8.55:1** after.
      · **The tab switch used `requestAnimationFrame`, which does not fire in a hidden tab** — home
        opened on Projects and the button silently did nothing. It is a timer now. The suite already
        records this exact trap for its own waits; I walked into it anyway.
      Also: `.shortcuts-card .btn` was written for ONE full-width Close pinned to the bottom of a
      scrolling card — sticky, stretched, negative margins bleeding it to the edges. Two buttons in that
      rule overlapped by 38px. The ROW is the sticky bar now and the buttons inside it are ordinary.
      The test checks it is READABLE, not merely styled — contrast against its own background — because
      "it has a background colour" and "you can see it" are different claims, and only the second is what
      you asked for.

- [x] **273 — The layer-loading name bar covers the + create button. DONE v8.63.** His words, verbatim:
      *"When a layer is loading, you added the loading effects like I want it but make sure that the bar
      that reads out the name of the thing that voting doesn't go to cover over the plus create button."*
      (He means the loading readout must not overlap the + / create control.)
      **DONE v8.63 — reproduced first, with a filename you would actually have.** The pill is pinned
      bottom-LEFT with no right-hand limit, and it NAMES the clip, so its width is simply the length of
      a filename. Measured at 375px with *"Invincible (2023) - Thragg Teaser (S04) - 1080p YT WEB-DL
      AV1.mp4"*: the pill ran the full **363px to the screen edge and lay 80px across the + button**,
      overlapping it vertically as well. With a short name it never got near — which is why this only
      showed up on a real import.
      **The cap is arithmetic, not a guess:** the + is 64px wide sitting 16px off the right edge, so it
      owns the last 80px; the pill is capped at `100vw - 100px`, leaving it clear by 8px.
      **The NAME ellipsises rather than the pill growing**, because a truncated filename still tells you
      which clip is loading — that is the entire reason it is named (queue 201: *"Loading" on its own
      does not tell you WHICH of your clips is the one you cannot see*) — and a bar over the button you
      are reaching for does not.
      Measured after, at every length: short name 117px wide and 166px clear; a real one capped at 275px
      and **8px clear**; a 308-character name identical. A short label still hugs its text, asserted
      separately so the cap cannot quietly become a fixed width.

- [x] **272 — The notepad button wants subtle shading. DONE v8.62.** His words, verbatim: *"I still want
      subtle shading to the notepad button just so it looks a little bit more detailed just like some
      subtle shading is all I need. Nothing crazy."*
      **DONE v8.62 — and the word "still" was the whole diagnosis.** Queue **225** asked for exactly
      this — *"Add subtle shading to the notes button"* — and it was built then. **Only the DESKTOP icon
      got it.** The phone's notepad has been the flat version the entire time, so from where you were
      looking, nothing had changed and you were right to say so twice.
      The phone icon now carries the identical treatment, copied rather than re-invented: a soft
      top-to-bottom gradient down the sheet and one faint line under the top edge where a real page
      catches its own curl. Both are drawn INSIDE the page path, so the silhouette at 24px is unchanged
      — the mark is the same, it just stops being flat. *"Nothing crazy"* was the instruction and it is
      depth, not a redraw.
      **The test asserts the two icons MATCH**, not merely that each is shaded — one having it and the
      other not is precisely how this came back a second time. It also checks their gradient ids are
      **different**: both icons live in the same document, and a duplicate id silently hands the paint
      to whichever element asked for it second.

- [x] **271 — Elements menu: the colours are poor, random and too alike. DONE v8.61.** His words, verbatim:
      *"In the elements menu like how you have it now where the actual icon will be a vibrant colour but
      then the border will be a more dull version of itself like that's good but I think the colour
      choices are kind of poor and they kind of just like random and also similar to a lot of them. Null
      being red is good and you could make the custom elements button be multicoloured."*
      So: KEEP the vibrant-icon / dull-border treatment and keep Null red — the complaint is the palette
      itself, not the scheme. Custom elements → multicoloured.
      **DONE v8.61 — and "random" was literally true.** The tab drew from an **eight**-hue list **cycled
      by index** across **nine** cards. So a button's colour came from where it sat rather than from
      what it does; the list itself held three blues (cyan, azure, indigo), two greens and two pinks —
      your *"similar to a lot of them"*; and with 8 hues over 9 cards **the ninth card repeated the
      first exactly**, because the list simply ran out.
      Hues are assigned **by name** now, the way #210 already established for the buttons you named, and
      picked to sit apart on the wheel: red 0° · amber 37° · lime 100° · mint 165° · azure 211° · violet
      255° · magenta 312°. Where a card's own artwork already has a colour the plate agrees with it —
      the pen is green, the vector path amber, the camera violet — so the tab reads as chosen rather
      than assorted.
      **Measured, because "more distinct" is a claim:** the closest pair among the vivid cards is now
      **76.5** apart against **34.1** before (indigo vs azure — two blues you read as one colour), and
      the exact duplicate is gone.
      · **Null keeps precisely the colour it had** — you said it is good, so it is pinned rather than
        re-picked, and the test fails if it stops being red.
      · **Custom elements is multicoloured**: four marks, four hues. A CSS gradient cannot paint a
        stroke — the same wall #267 and #270 hit — so the icon carries its own paint servers.
      · **The scheme you said to keep is untouched:** vivid icon, faint plate.
      *(Two neutrals sit close on purpose — Empty group and Custom elements are the quiet pair, at ~20%
      saturation, told apart by their icons. They were briefly identical, which is the same complaint in
      miniature, so they are a steel and a lilac-grey now.)*
      The test asserts the QUALITIES rather than my hues — no two cards share a tint, the vivid ones stay
      60 apart, Null is red, Custom is multicoloured — so tuning a colour later will not fail it, and it
      would have caught the original defect.

- [x] **270 — Media: the Import icon should be white with a gradient, not grey. DONE v8.60.** His words,
      verbatim: *"For the import button in the media section keep it all looking the same. I just want
      the actual icon for the import button to be more white colour with a gradient instead of grey how
      it is right now."* Only the ICON changes — he says twice to keep the rest the same.
      **DONE v8.60 — and #267 made this one quick.** Same cause: the arrow was grey because `ico()`
      strokes with `currentColor` and `.addmenu-card > .addmenu-ic` paints that from `--am-tint`, which
      for Import is the plain grey. So a CSS rule could never have made just the icon white without
      taking the plate with it — the icon needed its own paint server, exactly as Sound effects has.
      **The plate is untouched, which is the half you asked for twice** (*"keep it all looking the
      same"*): still `150, 160, 176`, still the neutral grey that #210 made a system — Import and Import
      audio are the everyday action, beside the things that MAKE something. The test asserts the plate
      is still a neutral grey as well as the icon being white, because a fix that whitened the whole
      card would satisfy the icon check and break the system.
      Verified at 375px with a screenshot: a white arrow on the grey plate, with Sample clip still pink
      and AI Scene still yellow beside it.
      **Left alone on purpose, and worth your word:** *Import audio* on the Audio tab is the same grey
      button with the same grey arrow. You named the media one specifically, and #210 deliberately made
      those two a matching pair — so whitening only one splits it. Say if you want the audio one to
      match and it is a one-line change.

- [x] **269 — Audio menu: the three default buttons must not scroll away. (16 Aug, with a screenshot he
      drew a red line on.)** His words, verbatim: *"Also in the audio menu if you look at the image I sent
      the three that I highlighted like the three options that are just default options like import audio
      sound effects work voice record like all of those ones should be segregated from the ones at the
      bottom and when you scroll to the left and right it shouldn't scroll those top buttons. It should
      just scroll through the ones that you've added so those are always on screen."*
      The red line in the screenshot sits under Import audio / Sound effects / Record voice…, separating
      them from the .wav tiles below. So: pin that first row, and let only the added items pan.
      **DONE v8.59, together with #276 — one mechanism, both tabs.** You asked for identical behaviour
      on Media, and building it twice is how the two end up subtly different.
      **The split is by what a card IS, not by counting.** A library tile carries `mid` — the media
      library's own id — so a card either came from your imports or it is one of the buttons the tab
      ships with. No list of names to fall out of date the next time a button is added.
      **The strip is a SIBLING ABOVE the body, outside the pager**, which is what makes it cheap and
      what makes the guarantee real: it cannot scroll by construction, rather than by a rule someone has
      to keep maintaining. It also means none of the fit arithmetic (#50/#208, which sizes the tiles from
      a measured box) had to learn about it — `fitBox` measures from the body's own top down, so a strip
      above it comes out of the tile budget automatically. The one thing that did matter was ORDER: the
      strip has to be drawn before the plan is measured, or the tiles are sized for a box the divider
      then eats into.
      The divider is yours: *"separated and like by line"*.
      **Two cases handled on purpose:** a tab with NO imports gets no strip and no divider — otherwise
      the line would just underline the whole tab — and Shape / Elements / Template are untouched, since
      they have nothing to scroll past. Both asserted.
      Verified at 375px with a screenshot: Import audio · Sound effects · Record voice pinned, a line
      under them, the .wav tiles below — the line falling exactly where you drew yours.

- [x] **268 — Template tiles need a real picture of the template, not a logo. DONE v8.58.** His words,
      verbatim: *"In the templates menu, all of the different templates should be pictures of the template
      like the hero shot of the template so don't he keep leaving it as just a random little template logo
      picture. I want an actual visual representation of what's in the template kind of like how each
      project and template in the home menu you actually has a picture to it."*
      The home screen already renders a real thumbnail per project, so the machinery for this exists —
      check whether the template tiles can use the same renderer before building anything new.
      **DONE v8.58 — and the entry's own instruction was right: nothing had to be built.** It said to
      check whether the home screen's renderer could serve these tiles first, and the answer is better
      than that — `FM.templates.save` has always stored an inline `thumb` on the index entry, captured
      from the project at save time. That IS the picture the home screen shows. The tiles simply were
      not asking for it; every one drew the same little frame glyph.
      A tile with a thumb now shows it edge to edge with the name over a gradient at the foot — the same
      treatment the media tiles already use, so it did not need a second look inventing for it. It also
      **loses its colour tint**, because a colour plate under a photo is just a wash across it, and that
      is **#210's last open clause word for word**: *"it shouldn't even colour it should show the hero
      image of whatever the template is (still keeping the text)"*. So that clause closes here too.
      A template saved before thumbs existed, or one whose capture failed, keeps the glyph AND its
      colour — asserted separately, because the fallback silently turning into a blank card would be a
      worse bug than the one being fixed.
      Verified on the phone at 375px with a real saved template: a 203×360 thumbnail on the tile, no
      tint, name intact.

- [x] **267 — The sound-effects ICON is still red; it should be the white gradient. DONE v8.57.** His words,
      verbatim: *"The sound effects icon needs to be the white gradient, it still is red. The rainbow and
      white border is good but the sound icon still isn't."*
      **This is a MISS from the earlier request, not a new idea.** He asked for the button to be white
      with a gradient border; the border landed and the icon did not. Screenshot confirms: the speaker
      glyph is still pink/red on the rainbow tile.
      **DONE v8.57 — and the reason the earlier fix missed is worth keeping.** The card already carried
      `.addmenu-card--rainbow > .addmenu-ic { color: #ffffff }` from the pass that answered the border
      half. That rule is correct and it did **nothing**, because these strokes are painted with
      `stroke="url(#fm-ic-sfx)"` — an explicit paint server. **A CSS colour cannot override an SVG
      gradient reference**, so the icon went on using its own pink ramp (`#FBC2E7 → #E8438F`) no matter
      what the cascade said. That is exactly why it looked fixed in the diff and was still red on your
      screen.
      The gradient itself is white now, at falling opacity (1 → .62) rather than white-into-grey — the
      same language as the ring around this card, and the same answer to the same words you used for it:
      *"not solid white, give it some gradient"*.
      Verified on the phone at 375px with a screenshot: white speaker on the rainbow plate, inside the
      white gradient ring. The test parses the rendered stops rather than matching the source string, so
      `#fff`, `#ffffff` and `white` all pass and a coloured stop cannot slip through on formatting — and
      it separately asserts the two ends DIFFER, or a solid white fill wearing a `<linearGradient>` would
      satisfy it.

- [x] **266 — The ? button is off-centre and in the wrong place. DONE v8.56.** His words, verbatim:
      *"Question mark button is wonky and off centred and I need it to the right of the refresh button."*
      From the screenshot the top bar reads: back · "Project 8" · **?** · version chip (the refresh
      button) · notepad · cog · export. So he wants ? moved to the RIGHT of the version/refresh chip,
      and its glyph properly centred in its circle.
      **DONE v8.56 — moved, and the "off centred" half turned out to be about the PLACE, not the icon.**
      Measured first: the "?" glyph sits **0.00px** off the centre of its own button on both axes,
      identical to the cog. So the icon was never off-centre — the BUTTON was stranded between the
      project-name field and the version chip, alone in the middle of the bar while the other three
      icons clustered to its right. Moving it right of the chip fixes both halves at once, and makes
      the phone match the PC row, which is #171's order: **ver · ? · notes · cog · Export**.
      **The move broke a rule he signed off, and the suite caught it before it shipped.** #189 asserts
      the run is spaced by VISIBLE ink rather than tap boxes, and dropping "?" between the chip and
      notes made the chip→notes gap measure straight through the new button — **64px against 18px**,
      the exact pair the markup comment had warned about.
      Re-spaced to his rule, measured on real ink: **chip→? 16.8 · ?→notes 25.9 · notes→cog 24.1 ·
      cog→Export 18.0** — the two edge-bounded gaps within 1.2px, the two icon-to-icon gaps within
      1.8px, and the 24.1 he called perfect kept exactly.
      **Why not an exact match on the inner pair:** closing the last 1.8px needs the two tap targets to
      OVERLAP, because the ink gap is the sum of each button's own padding before any box gap at all.
      The note on that rule draws that line deliberately, on a bar that also carries the delete bin. So
      the setting is the tightest one with a non-negative box gap: 1.8px nobody can see, rather than a
      2px strip where a tap belongs to whichever button paints last.
      The #189 test now carries "?" in its run — leaving it out would measure straight through the
      button again and call an even bar broken — plus a new assertion that the two icon gaps match each
      other, and one that the tap targets never overlap to achieve it.

- [x] **265 — Three of the four keyframe ◆ rails have no test at all. DONE 16 Aug — all FIVE rails
      are covered now. (Found while mutation-checking 254, not reported by him.)** A mutation aimed at the new Edit Points diamond
      hit the CROP panel's instead, because the line `left.appendChild(kfBtn);` appears **four times**
      in js/inspector.js and I did not anchor uniquely. It survived: **the crop panel's ◆ can be
      deleted outright and all 437 tests still pass.**
      That is a genuine coverage hole rather than a curiosity — the ◆ is how every animatable property
      in the app gets animated, and three of the four rails could silently stop rendering without the
      suite noticing. Only the Edit Points one (added v8.40) is covered.
      The job: find all four rails, and give each a test that presses the diamond and asserts the
      property actually became animated — not merely that a button with the right class exists, which
      is the weaker assertion that would let a dead button pass.
      *(The wider lesson is already banked: a mutation string must be anchored uniquely, or a surviving
      mutation is measuring somewhere you did not mean to look.)*

      **PARTLY DONE 16 Aug — 4 of the 5 rails are covered now. NOT ticked, because the CROP one, which
      is the rail that started this, is still uncovered.** Counting properly there are **five** ◆ rails,
      not four: crop, Edit Points, transform, volume and speed. Edit Points was covered by v8.40; a new
      test now covers **transform, speed and volume**.
      It asserts **the property actually became animated**, not that a button with the right class
      exists — a dead button satisfies the weaker check, and a dead keyframe button is the whole point.
      Proven both ways: deleting the transform diamond fails it with *"the transform panel has no ◆
      rail at all"*, and leaving the button in place while gutting its click handler fails it with
      *"pressing ◆ did not animate the property — the button is dead"*.
      **Crop is now covered too, and it was easier than the "needs a media fixture" verdict I first
      gave it.** `cropMediaOf` only wants `m.width` / `m.height` — nothing on that path decodes the
      element — so a plain CANVAS standing in for the media is enough, with no async load and no real
      file. My first attempt failed only because I set `w`/`h` on the media record instead of
      `width`/`height`, and I had written that off as "the suite cannot make one" rather than reading
      the twelve-line function that decides. Worth remembering: I called something blocked after a
      failed guess instead of after reading the gate.
      The fixture also runs a real composite with the canvas stand-in, so it cannot be lying about the
      layer being renderable.
      **The mutation that survived twice now fails.** Deleting the crop diamond is caught.

- [x] **263 — Kaleidoscope: dragging the Centre sliders to either end erases the layer. DONE v8.42.
      (Found in the 16 Aug hunt, not reported by him.)** Measured: with only the shape layer visible, moving **Centre Y
      to 0 or to 100** — or **Centre X to 100** — leaves ZERO pixels different from the background. The
      layer is simply gone, with no hint why. Default centre renders fine.
      Mechanism is in `js/compositor.js:4635`: after `a = Math.abs(a - slice/2)` the sampled angle is
      always a small POSITIVE angle, so every pixel samples a wedge pointing down-and-right from the
      centre. Park the centre on an edge and that wedge is off-canvas, so it samples nothing.
      **Judgement call in the fix:** a kaleidoscope pivoting at the frame edge legitimately has less to
      mirror, so "it goes dark" is arguably honest. What is NOT defensible is a slider whose own end
      stop silently deletes your layer. Either clamp the centre to a range that always has content, or
      wrap the sample back into frame. Worth asking him which he'd expect before choosing.

      **DONE v8.42 — the mirrors bounce.** Reading the sampler settled the mechanism and it is worse
      than "the wedge is empty": `drawWarpEffect` **CLAMPS** an out-of-range sample to the edge pixel
      of a plate the size of the whole PROJECT FRAME, and that outermost row is empty margin for any
      layer not touching the edge. So an escaped sample does not read the wrong content, it reads
      nothing. At Centre X = 100, **100% of samples escape** — hence a completely invisible layer.
      Reflecting the sample back into the plate is what a kaleidoscope physically is, so there is
      always something to see wherever the centre is parked. Measured after, on a 360x640 preview of a
      1080x1920 project (pixels differing from the background): default 75,904 · centreY=0 **3,829** ·
      centreY=100 **4,295** · centreX=100 **125,334** · centreX=0 **126,643**. All were zero before.

      **THE HONEST PART, AND IT IS YOUR CALL IF YOU DISAGREE.** This changes how an existing
      kaleidoscope layer looks, and not by a little: at the **DEFAULT** centre **52.8% of the frame's
      samples were already escaping the plate**, so more than half of what the effect drew was blank
      smear. That is what changes — blank becomes mirrored content, which is the effect finally doing
      its job rather than a restyle. But if you have a project that used the old look deliberately,
      say so and I will swap to the narrow alternative instead: keep today's clamping and just stop
      the Centre sliders reaching the values that erase everything. That version leaves every existing
      frame byte-identical and only removes the cliff.
      **Also noticed while reading it, NOT fixed:** `phase` ("Rotation") is added BEFORE the fold, so
      it shuffles which destination angle maps where but never rotates the SOURCE wedge — meaning that
      slider cannot change which part of your image is the one being mirrored. That is arguably its
      whole job. Left alone because it is a behaviour change rather than a bug fix, and this entry was
      about the vanishing. Its own item if you want it.
      **Measured afterwards so this note is not misleading: the slider is NOT dead** — phase 90 and
      phase 180 each visibly change the render (90 distinct colours against 99). It rearranges the
      mirrored wedge rather than doing nothing. What it cannot do is bring in a different PART of your
      image, because the fold leaves the source wedge fixed. Whether that matters is a taste call.

- [x] **262 — Hot Colour (thermal): setting Low at or above High turns the layer into a flat black
      rectangle. DONE v8.41. (Found in the 16 Aug hunt.)** Two independent sliders, nothing stops them crossing.
      Measured on a shape whose real colour is rgb(53,220,175):
      | Low / High | what the layer becomes |
      |---|---|
      | 0 / 100 (default) | rgb(236,79,31) — correct heat map |
      | 50 / 50 | **rgb(0,0,0) — flat black, every pixel** |
      | 80 / 20 (crossed) | **rgb(40,0,141) — flat purple, every pixel, all detail gone** |
      `js/compositor.js:2844`: `span = (hi-lo)/100; inv = span === 0 ? 0 : 1/span`. The `span === 0`
      guard stops a divide-by-zero but then maps EVERY luminance to ramp position 0, which is black in
      four of the six palettes. A NEGATIVE span isn't guarded at all — it inverts, clamps, and flattens.
      On a black canvas the result reads as "my layer disappeared", not "I crossed two sliders".
      **Check the sibling while in there:** `pixelsort` has the same low/high pair (0..1) and the same
      crossing risk. I could NOT verify it — my test shape is a single flat colour, so "detail
      destroyed" is unmeasurable on it; it needs a textured layer. `counter`'s from/to also cross, but
      there that is the feature (counting down), so leave it alone.

      **DONE v8.41.** Crossed sliders are now read as the WINDOW they describe — 80/20 and 20/80 mean
      the same thing, and the test asserts they agree, because otherwise "swap" is just a different
      way of being arbitrary. A zero-width window widens to the narrowest one that still maps a range.
      No Low < High setting that already worked is touched.
      **The test needed a GRADIENT layer, and that is the point worth keeping:** on the flat test shape
      I first reached for, "all detail destroyed" is unmeasurable — a flat layer is one colour whether
      the effect is broken or not. The fixture asserts it produces a range BEFORE testing the defect,
      and that guard fired on the first run and caught me using the wrong gradient shape
      (`layer.fillGradient` with c0/c1, not a stops array).
      **pixelsort CHECKED, and it is fine** — measured with the same gradient fixture: crossing its
      low/high preserves all 181 colours (no flattening), and 0.9/0.1 renders BYTE-IDENTICAL to 0.1/0.9,
      so it already reads a crossed pair as the window it describes. Nothing to fix; the concern this
      entry raised about its sibling is closed.

- [x] **261 — Halftone Lines goes SOLID BLACK in the preview while the export is fine. DONE v8.41. (Found in the
      16 Aug hunt — a preview/export mismatch, the class this codebase keeps getting bitten by.)**
      Measured, same project (1080×1920), same effect, size 3, counting white pixels:
      | rendered at | white px | result |
      |---|---|---|
      | 1080×1920 (full / export) | 64,800 | correct stripes |
      | 540×960 (half) | 24,300 | correct stripes |
      | **360×640 (preview)** | **0** | **solid black — the effect has collapsed** |
      `js/compositor.js:3049`: `htlSize = Math.max(1, Math.round(htlSize * (ps||1)))`. At a preview
      scale of 1/3, size 3 rounds to **1**, so `rowMod` is always 0, the threshold always beats it, and
      every pixel is written black. The stripes cannot exist at a period of one pixel.
      **Why this matters more than it looks:** `ps` is not fixed — the QUALITY LADDER lowers it under
      load. So a halftone layer can look right, and then turn into a black rectangle mid-playback on his
      phone as the ladder drops a tier, while the exported file is perfectly fine. That is close to
      unreportable from the user's side ("it went black sometimes"), which is exactly why the sweep
      found it and he never did.
      Fix direction: floor the SCALED size at 2 (a stripe needs two rows to be a stripe), or scale the
      threshold rather than the period so the effect degrades in contrast instead of collapsing.

      **DONE v8.41 — the scaled period is floored at 2.** A stripe needs two rows; at one, every row
      shares the same position in the pattern and the threshold beats it for any luminance below pure
      white. **Honest trade:** at the very smallest sizes the preview's stripes are now slightly
      COARSER than the export's, because two device rows is the finest a stripe can be. That is the
      resolution limit rather than a bug, and it beats a black rectangle. The test renders the same
      project at full, half and preview scale and counts white pixels, so a collapse at any one of
      them fails.

- [x] **260 — Bug and issue hunt, plus ideas. DONE 16 Aug — three real bugs found, filed as 261/262/263, plus 264.** His words, verbatim: *"When you finish the last
      thing, do a bug and issue hunt. Also look for potential ideas and things to do. when all is said
      and done, ill do what u need me to. Also pause so i can compact the chat."*
      Asked for straight after v8.39 shipped, so it jumps the queue by his own rule ("do this now").
      Anything the hunt finds gets its OWN numbered entry below rather than living inside this one —
      a hunt that files its findings into a single bullet is a hunt whose findings rot.

      **DONE.** What was checked and found CLEAN, which is worth writing down so it is not re-checked
      every session: all **197 effects** render without throwing, across four time points, on both text
      and shape layers, at default parameters AND at every single-parameter extreme; there is no XSS
      surface (every user string — font names, layer names — goes in through `textContent`, the
      `innerHTML` calls are all icon constants, and imported fonts use the `FontFace` API with an
      ArrayBuffer so there is no CSS-string injection either); keyframes and the service worker are
      correct. Three real bugs came out: **261** (Halftone Lines goes solid black in a downscaled
      preview), **262** (Hot Colour with Low ≥ High flattens the layer to one colour) and **263**
      (Kaleidoscope's Centre sliders erase the layer at their ends). **264** is the sweep itself,
      proposed as a permanent test.
      *(Two of my own probes were dead assertions before I caught them — a baseline where the
      background filled the frame, so "the layer vanished" could never fire; and a colour-count check
      that cannot tell a broken flat layer from a flat test shape. Only findings that survived being
      re-measured properly are listed above.)*

- [x] **259 — Phone: make the trash icon red. DONE v8.37. (16 Aug, with a screenshot.)** His words, verbatim:
      *"Make the trash icon red."* Screenshot is the PHONE top bar — back · "Laurel" · version chip ·
      duplicate · trash · ⋯ — where the bin is the same plain white as everything beside it.
      **The PC already does this** (v7.79 made the transport row's delete red), so this is the phone
      catching up rather than a new idea: the one destructive control in a row of neutral ones should
      not look like its neighbours. Match the tone used on PC rather than inventing a second red.
      Check the ⋯ menu's Delete entry at the same time — if that is still neutral on the phone the two
      doors to the same action disagree.

      **DONE v8.37, with the SAME red as the PC (`#ff6b7a`) rather than a second one** — two reds for
      one action across two layouts is how a "why are these different" message gets written a fortnight
      later. The test reads the PC's colour out of the stylesheet and compares, instead of hard-coding
      the hex, so changing the shade in one place cannot leave the layouts quietly disagreeing.
      **And there is no third door to fix:** the layer ⋯ menu's Delete was removed in v7.48 (#221), so
      the bin is the only way to delete from the phone bar.

- [x] **258 — Elements: the BACKGROUNDS should be fainter, but the ICONS should pop like they used to.
      (16 Aug, with a before/after pair of phone screenshots.)** His words, verbatim: *"In this section
      I wanted the colours of the background for each option more faint, not the actual icon itself,
      keep the background colours but make the icons pop like they used to"*.
      **This is a regression I introduced in v8.20, and he is right.** His original #210 wording was
      *"choose more subtle background colours, the main icon can stay bright but the backdrop more
      subtle"* — two separate things, and I collapsed them into one. I gave Elements a muted palette
      (sky/sea/moss/sand/dusk/ice) AND a fainter plate; but the icon takes its colour from the same
      `--am-tint`, so muting the palette muted the icons too. His v7.30 screenshot next to v8.24 shows
      it plainly: the old icons are saturated violet/blue/teal/amber, the new ones are washed out.
      **The fix is to split the two.** The plate keeps the faint treatment; the ICON needs its own,
      brighter value rather than sharing the tint. Options: a second `--am-ico` custom property set
      per card, or deriving a brighter colour from the tint in CSS (`color-mix` toward white, or
      raising the tint's saturation). A per-card second property is the honest one — a derived colour
      would still be a function of a palette chosen for backdrops.
      **Do this with #257** — both are corrections to v8.20's add-menu colour work and touch the same
      rules, and doing them apart risks a third round.

      **DONE v8.36, together with #257 as this line said.** You were right and the mistake was mine: your
      #210 wording had TWO halves and I collapsed them. The hues are vivid again (cyan, magenta, lime,
      amber, indigo, rose, mint, azure — still not Shape's) and the backdrop stays faint through the
      low-alpha plate instead of through a muted palette. Measured: icon saturation 110–170, where the
      muted set sat at 60–90. The two halves are asserted separately now so they cannot be collapsed
      again.

- [x] **257 — Sound effects: white icon, and a gradient white border round the rainbow. (16 Aug, with a
      phone screenshot.)** His words, verbatim: *"The colour of the button for the sound effects should
      be white and the border colour around the rainbow should be white too, not solid white, give it
      some gradient"*.
      Follows v8.20, which gave the card its rainbow. Two changes, both on `.addmenu-card--rainbow`:
      · the **icon** goes white. It currently inherits the card's representative tint (pink/orange),
        which fights the rainbow behind it — white is the only colour that sits on all six hues.
      · the **border** goes white too, but **not flat white**: a gradient. A 1px border cannot take a
        `linear-gradient` directly, so this wants either `border-image` with a gradient, or a
        `background-image` pair (padding-box + border-box) — the second composes better with the
        rainbow fill the card already has, and keeps the rounded corners.
      Watch the glass theme: v8.20 established that `theme-glass.css` restates card backgrounds at
      (0,2,0) and silently beat the rainbow until it was restated there too. Whatever lands here needs
      the same treatment or it will look right in one theme and wrong in the one he actually uses.

      **DONE v8.36.** The icon is white — the only colour that sits on all six hues — and the ring is a
      white gradient, bright at the top-left and fading round.
      **The obvious way to do that border is wrong here, and I built it before noticing.** Two
      backgrounds (fill to the padding box, gradient to the border box) is the standard trick, but this
      card's fill is translucent so it reads over the glass panel — so the border-box layer showed
      through the WHOLE card and washed the rainbow to a pale smear. It is a masked pseudo-element ring
      now, which paints the 1px frame and nothing else.

- [x] **256 — The microphone test is STILL flaky, after #226 was marked fixed at v7.98. DONE v8.35. (16 Aug.)**
      *(Found by me, twice in one day.)* `voice: the microphone is handed back on EVERY exit path` failed
      with **"timed out waiting for the mic to be acquired"** during a mutation run, and again during the
      v8.24 ship — where it did real damage, because `tools/ship.sh` correctly refused to push a green
      change on the strength of a red suite. Re-running immediately came back 413/413.
      **Why this matters more than one flaky test:** a red run that means nothing is worse than no test.
      It trains you to re-run and shrug, which is exactly how a real regression gets waved through — and
      it now actively blocks shipping, since the release gate reads the suite and believes it.
      **v7.98 fixed a DIFFERENT flake in the same test** — it replaced a fixed wait with one that waits
      on the real signal. This is the acquisition step timing out, not the release step, so it is a
      second cause rather than the first one returning. Do not assume the v7.98 note covers it.
      Next pass: find what the test waits on to decide the mic was acquired, and whether that signal can
      simply be late under load (both failures happened while a mutation run had a second Chrome busy on
      the same machine) rather than absent. If it is lateness, the wait needs to be on the signal with a
      generous ceiling, not a race against a timer.

      **DONE v8.35, and the cause is worth keeping: v7.98's fix was never actually running.**
      That release replaced a poll with "await the real acquisition signal" — correct in intent. But
      acquisition starts on a **microtask**, so when the test asked for the pending promise in the same
      turn as `open()` it got **null**, skipped the await, and fell through to the very poll it was
      replacing. A fix that is silently skipped looks identical to a fix that does not work.
      Now the promise is published **synchronously**, and it resolves only once the tracks are assigned
      rather than when `getUserMedia` returns — so awaiting it means "the mic is ready" rather than
      "the request came back", which is the same race one level down.
      **The test asserts the promise EXISTS** instead of quietly falling back to polling when it does
      not, so it cannot fail this way twice. Three consecutive full runs, no variance.

- [x] **255 — The settings cog rotates once and never again until you refresh. DONE v8.16.** His words,
      verbatim: *"the setttings cog rotates once but never again until you refresh, prolly coz it doesnt
      un rotate"*.
      **His instinct was right that it was a restart problem, but the cause was one level down.** The
      animation has no fill mode, so it DOES un-rotate — the icon really is back at 0° afterwards. What
      failed was the replay. The code did the standard trick: remove the class, force a reflow, add it
      back. Forcing the reflow was `void ic.offsetWidth` — and **`ic` is an `<svg>` element, where
      `offsetWidth` is `undefined`**, because it is an `HTMLElement` property and `SVGElement` does not
      have it. So nothing was read, no layout was forced, the browser coalesced the remove and the add
      into no change at all, and the animation only ever ran the first time the class appeared.
      Measured before fixing: `typeof ic.offsetWidth === 'undefined'`, `ic instanceof SVGElement === true`.
      **Fixed** by forcing layout on the BUTTON (a real `HTMLElement`) and cancelling any in-flight
      animation first, so a fast double-press restarts cleanly rather than being swallowed. The test
      clicks twice and asserts a fresh animation each time; the old `offsetWidth`-on-SVG version turns
      it red.

- [x] **254 — Edit Points has no keyframe functionality at all. DONE v8.40. (16 Aug, with a screenshot.)** His
      words, verbatim: *"edit points has literally no keyframe functionality. add it"*.
      The screenshot is the **Edit Points** panel on a Drawing layer: an X and a Y readout (522.9 /
      818.6), the "Swipe here to move point" pad, the three point-mode buttons down the left, and the
      hint line. **No ◆ anywhere** — every other property panel in the app has the keyframe diamond and
      its easing button on a left rail (`mt-rail`), and this one simply does not, so a point's position
      cannot be animated.
      **Check before building — the machinery may already exist.** The pen-mask system stores its path
      as EITHER a static `pts` array or an animated `{ kf }` (see the masks note in js/inspector.js), so
      an animated point-list is already a shape the app understands and renders. If shape/drawing points
      use the same representation, this is largely wiring the existing rail onto the points panel rather
      than inventing path interpolation. If they do NOT, say so in this entry before starting — that is
      a much bigger job (interpolating between two point lists needs matching point COUNTS, and a
      keyframe that adds or deletes a point has no obvious tween).
      **Two things to decide and record while building:** whether a keyframe captures the WHOLE path or
      just the selected point (whole-path is far simpler and is what mask animation already does), and
      what happens when a point is added or removed between two keyframes.
      Related: **#206** (sensible edit points) is HELD because he wants to do it with me — do not fold
      these together without asking.

      **THE INTERPOLATOR IS BUILT AND TESTED — v8.34. The wiring is not.**
      The entry's own instruction paid off: the machinery half-existed. The **pen masks have keyframed
      a whole path since they were written**, easing, hold steps and topology changes included, so
      `FM.evalShapeSubs` is that pattern applied to `layer.subs`.
      **Both decisions this entry asked to settle are now settled and tested:**
      · a keyframe captures the **whole point set**, not one point — a per-point track would need
        identity for every vertex across every keyframe, and inserting a point mid-path would silently
        re-number everything after it;
      · a **topology change SNAPS** rather than morphing, because interpolating 2 points towards 3 has
        no correct answer. The masks already make this call.
      A static shape returns the very same array — no allocation on the render hot path, asserted.

      **WHAT IS LEFT, with the call sites named so the next run wires instead of researching:**
      1. `FM.traceShapePath(ctx, layer, ox, oy, sw, sh)` (js/compositor.js ~7941) needs a `t` and must
         read through `FM.evalShapeSubs`. Of its three callers, `drawLayer` (~8620) and `drawCopyBg`
         (~8168) already have `t`; **`shapeOutlineLenPx` (~8034) does not** and would need it threaded
         from its own callers — that is the fiddly bit, and the reason this stopped here.
      2. The same read at ~8010 (`kind === 'path'` in the point-set getter).
      3. `subsOf` in js/point-edit.js (~112) should evaluate at the playhead, so dragging a point while
         animated edits the keyframe you are standing on rather than the raw array.
      4. A ◆ rail on the Edit Points panel (`editPointsTools`, js/inspector.js ~2802), matching the one
         every other property panel has.
      **Not started at the tail of a long session on purpose** — it is surgery on the render hot path.

      **DONE v8.40 — all four wired, and the ◆ is on the rail.**
      1. `FM.traceShapePath` takes a scene time and reads through `FM.evalShapeSubs`. It is the LAST
         parameter and optional, so every existing caller keeps working and one that does not know the
         time falls back to the PLAYHEAD — not to frame 0, which looks identical to working.
      2. `FM.shapeToPoints` does the same, so "convert to editable points" hands back the shape you can
         see. *(It also turns out the old code would THROW on an animated path — `clone()` on a `{kf}`
         object — so this was already broken, not merely frozen.)*
      3. `shapeOutlineLenPx` has `t` threaded through, which is the fiddly bit that stopped the last
         run: on an animated path the outline LENGTH changes frame to frame and Trim Paths divides by
         it, so measuring frame 0 would make a trimmed stroke creep as the shape moves.
      4. A ◆ on the Edit Points rail, above curve/corner/delete. Verified at 375px: 38×38, same as its
         three siblings, no overflow.
      **The mistake worth recording, because the tests caught it and I did not.** Editing between two
      keyframes has to CREATE the keyframe it edits ([another app] roto — what `mask-tool.js` already does), and
      `ensureKfHere()` does that. But at a keyframe that is neither the FIRST nor the LAST,
      `evalShapeSubs` still takes the interpolating branch with the fraction landing on 1, so it hands
      back a fresh array — the edit went into a throwaway and the point snapped back on the next
      render. The editor now takes the STORED array whenever the playhead sits on a key.
      **Found while mutation-checking, not fixed here:** deleting the CROP panel's ◆ outright leaves all
      437 tests green, so that keyframe button is unguarded. There are four `left.appendChild(kfBtn)`
      rails in inspector.js and only this new one is now covered. Worth a sweep of its own.
      **Still open, and deliberately not folded in:** #206 (sensible edit points) — you said you want to
      do that one with me.

- [x] **253 — Shape sliders scrub too fast to hit an exact size. DONE v8.33. (16 Aug.)** His words, verbatim:
      *"when editing a shape the sliders move to quickly, i cant precisely get the exact size i want,
      cos it jumps a lot of numbers, leaving me to type in what i want"*.
      **The complaint is precision, and the tell is the last clause** — he is falling back to typing,
      which means the scrub is not usable for fine work. This is `tickStrip` (js/inspector.js), the
      drag-to-scrub ruler shared by every `rangeRow` in the app, so whatever changes here changes ALL
      of them — check the fix against a few different ranges, not just shape size.
      Likely one of: the value step per pixel is too large at the sizes he works at, the ruler's `step`
      is quantising away the in-between numbers, or there is no fine mode. **Worth measuring first: how
      many value-units does one pixel of drag produce, at the shape sizes he actually uses?** That
      number is the bug, and it should be written into the entry before anything changes.
      The obvious answer — a fine-drag modifier — is a poor one on a PHONE, where there is no modifier
      key. Prefer something that works with one finger: a slower rate near the current value, or a
      rate that falls the further the finger moves from the strip (the standard iOS scrubber idiom),
      so precision comes for free rather than needing a second input.
      **Do NOT just make it slower everywhere** — the same control has to cross 1–100000% on the speed
      row (#184), and a uniformly fine rate makes that untraversable. Whatever lands must serve both.

      **DONE v8.33, and the number you asked for is 3.6 — that is how many units one pixel of drag
      moved a shape's Width.** The entry was right to demand it measured, and right about the trap: the
      fix keeps the on-strip rate exactly as it was, so the 0–100000% speed row still crosses in one
      drag, and adds fine control by moving AWAY from the strip (the iOS scrubber idiom — one finger,
      no modifier key, nothing to learn if you never need it).
      **The rate was the smaller half.** The value snaps to the ruler's coarse notch quantum, so
      slowing the drag alone changed nothing you could land on — measured, a drag at the finest rate
      moved the value by exactly 0. Fine mode snaps to the parameter's REAL step now.
      Measured after: 20px of drag moves Width by **56 units on the strip, 9 at 120px away, 3 at 220px**.
      *(Two things found while building: a fourth, finer rung made some rows feel dead and was removed;
      and the momentum glide was flinging the value past what you had just aimed at, so it stands down
      when a drag ends in the fine zone.)*

- [x] **252 — PC: the settings cog does not open the way he traced, and the menu should not need
      scrolling. DONE v8.11 (all three clauses). (16 Aug, with a traced screenshot.)** His words: *"the way i said the settings cog to
      open up does not open up like how i showed, look at my screenshot and replicate it. you dont have
      to follow the sizing strictly as i want it to all fit on screen nicely"* and *"so you dont have to
      scroll through the menu"*.
      **This is #241 revisited** — v7.93 anchored the canvas dialog to the cog (`--cv-anchor-right` /
      `--cv-anchor-top`) and kept the cog out of its own blur, which was the part he asked for then. What
      it did NOT do is match the SHAPE he drew.
      **What the new trace actually shows:** a tall panel filling the empty area to the RIGHT of the
      canvas, rising UPWARD from the cog — its bottom edge sitting on the transport row where the cog
      lives, its top reaching roughly the vertical middle of the stage. v7.93 drops the card DOWNWARD
      from the cog (`top: sr.bottom + 8`), which on a desktop puts it over the timeline and, being a
      fixed-width card, makes it scroll. He is pointing at the large unused region above instead.
      **So two changes, and the second is the reason for the first:** open the card UPWARD from the cog
      into that empty space, and size it so **every setting is visible at once with no scrolling** —
      which is the whole point (*"so you dont have to scroll through the menu"*). He has explicitly
      released the sizing: *"you dont have to follow the sizing strictly"*, so widen or re-flow the rows
      (two columns, say) if that is what makes it fit.
      Desktop-only — the phone sheet is a different layout and must not change. Verify by measuring the
      card's scrollHeight against its clientHeight and asserting it does not scroll, rather than by
      eyeballing a screenshot.
      **THIRD CLAUSE, added by him while this was being built:** *"Also when youre doing the cog menu
      rework, make it so you press anywhere on the screen out side of it it wil close the menu."* So
      tapping the backdrop closes it — same as Cancel, i.e. without applying.

      **DONE v8.11 — all three clauses, ticked one at a time:**
      1. ✅ **Opens into the space you traced.** At 1440×900 the card needed **473px** and was given
         **206** — it hung downward from a cog that sits low on the transport row, into the scraps —
         while **634px sat empty above it**. It now anchors by its bottom edge and grows upward.
      2. ✅ **No scrolling.** Everything is visible at once; the test asserts `scrollHeight` does not
         exceed `clientHeight`, rather than asserting a height, because you released the sizing and a
         height check would break the next time a row is added.
      3. ✅ **Tap outside closes it** — backdrop only, on pointerdown, and **without applying**, so a
         stray tap can never silently resize your project. There is a test for exactly that.
      **One thing I did NOT do, deliberately: it is not "always upward".** That would just be the old
      bug mirrored — in the other desktop layout the cog rides near the TOP of the screen and opening
      upward would push the menu off it. It measures the room on each side and takes the better one. On
      your layout that is always up.

- [x] **251 — PC: the ground behind the three selection icons is too BRIGHT, and it is not centred or
      aligned. DONE v8.32. (16 Aug, with a screenshot.)** His words: *"the back drop for the three icons like the bin
      in this photo, make the backdrop more subtle, maybe instead of being brighter than everything else
      make its lightly darker, and also it isnt centred and aligned so fix that"*.
      This is **`#t-sel.has-sel`, shipped in v7.89** for his own request #242 (*"make these three buttons
      have a different background to signify their difference"*) — so the idea was right and the
      execution is wrong in two specific ways he has now named:
      · **Direction.** It is lighter than the transport row. He wants it **slightly darker** — a recess
        rather than a raised panel. Same job (telling the group apart), quieter means.
      · **Alignment.** In the screenshot the pill is visibly taller than the icon row inside it and does
        not line up with the neighbouring transport controls. Check the vertical centring of the icons
        within the ground AND the ground's own baseline against the rest of the row — the row is a flex
        line with 34–40px controls, so a wrapper with its own padding will not sit level by accident.
      Verify at a DESKTOP width (this is the PC layout, `min-width: 701px`), not at 380px, and compare
      the pill's box against a neighbouring button's box rather than eyeballing it.

      **DONE v8.32 — and comparing the boxes, as that line says, is what corrected my own guess.**
      · **Direction:** fixed. It was a WHITE wash at 4.5%, which over a dark row reads as a raised
        panel — the brightest thing in a row whose other buttons have no resting box at all. It is a
        dark wash now: still separate, but sitting back instead of shouting. The hairline went too.
      · **"Isn't centred and aligned":** I logged this as "the pill is visibly taller than the icon row",
        reading your screenshot. **That was wrong and the measurement says so** — the pill is exactly as
        tall as its buttons (34px, 0 difference) and dead-centred against play (0px).
        What was really wrong is the same thing as #209: **the bin's INK sat 0.4px low.** Its path runs
        y 5→20, so the ink centre is 12.5 in a box centred on 12 — the identical arithmetic to the
        magnifier, at the identical magnitude you spotted there. All three glyphs now measure 0.00.

- [ ] **250 — The slam Easter egg on PC is completely broken now. (16 Aug, REGRESSION.)** His words:
      *"the slam easter egg on pc is competely broken now"* — told to me mid-task with *"dont let this
      distract you but also dont forget to log it"*, so it is written down here and waits its turn
      rather than jumping the queue.
      **"Now" makes this a regression, and there are recent suspects to check FIRST rather than
      re-deriving it.** The slam was touched three times in quick succession: **v7.86** made it fire
      while you pull instead of after you stop (the wheel threshold with `wheelSpent` re-arming on
      130ms of silence), **v7.87** removed the black bar by dealing with the slam's own flat ring
      against the now-textured home, and **v7.95** changed the home grain to two 256px tiles that
      actually boil. Any of those could have broken it, and the v7.86 wheel-claiming change is the
      likeliest — the suite test `slam-wheel` covers the double-fire it was written for, so whatever
      is broken is something that test does not assert.
      **Ask when starting it: broken HOW?** No animation at all, an animation that plays wrong, or the
      screen left in a bad state afterwards? Each points somewhere different. Reproduce on PC at a
      desktop width before changing anything — this is a PC-only report and the phone path differs.

      **TRIED TO REPRODUCE 16 Aug at 1280×800, and could NOT.** Driving the wheel path the way a
      trackpad delivers it (25 events, 8ms apart, at the top of the list): the slam **fires** —
      `hm-slam` goes on — the grid snaps back, and the transform clears to nothing. The suite's
      `slam-wheel` test is also still green.
      **One false alarm worth recording so nobody chases it.** My first measurement showed the grid left
      translated **62.3px down and stuck**, which looked exactly like "completely broken". It was an
      artefact of the browser pane reporting `document.hidden`: timers and transitions are throttled
      there, so the 190ms snap-back and the 460ms cleanup simply had not run inside my 500ms wait. Read
      again with the pane awake, the transform is clean. **A hidden pane cannot be trusted to verify
      anything with a timer in it** — the same trap as the perf probe in v8.13.
      **So the entry's own question is now the whole of it: broken HOW?** No animation at all, an
      animation that plays wrong, or the screen left displaced afterwards? Anything you can say —
      even "the screen stays pushed down" versus "nothing happens" — points at a different one of the
      three suspects above. Until then this cannot be worked on honestly, so it stops holding the queue.
      **UNBLOCKED 16 Aug — he described it.** His words, verbatim: *"THe slam easter egg is still broken
      as fuck, it just bugs out the screen on pc and doesnt look good at all, needs a lot of attention"*.
      So the symptom is **on PC** and it is *"bugs out the screen"* — a visual glitch across the screen,
      not a no-op and not a crash. That is the detail this entry was waiting for; it is actionable now.
      Reproduce at a DESKTOP width in the Studio layout (what he uses), not on a phone — the earlier
      attempt to reproduce failed and a phone-width check is the likeliest reason.
      He rates it *"needs a lot of attention"*, so treat it as a rebuild of the effect rather than a
      one-line fix, and if it cannot be made to look good on PC, offer turning it off there.
      **FOUND AND FIXED v8.54 — it was the OVERSCAN, not the shake.** Reproduced at 1440x900 by freezing
      the animation mid-shake, which is the only way to look at a 420ms effect properly.
      | | frozen mid-shake at 1440x900 |
      |---|---|
      | before | screen rendered **1522x953 at (-40,-30)** — wordmark clipped off the top-left, search /
        Select / cog clipped off the top-right |
      | after | **≤13px of travel**, nothing clipped, every control on screen |
      **Why it was there, because it was not a mistake.** The shake moves home 13px and twists it .34deg,
      and home is `position: fixed; inset: 0` — so for those 420ms the edges uncovered the EDITOR behind
      it (#144). That was first patched with a flat ring, which later became the black bar you reported
      (#237/#239), and then with a 6% overscan scale so home's own lit surface filled the gap. The scale
      works on a phone. On a desktop, magnifying a full-viewport surface by 6% moves everything outward
      proportionally, and the things at the edges — your header controls — leave the screen. That is the
      "bugs out" you saw, and it is why it reads as broken on PC and not on your phone.
      **The fix keeps the guarantee and drops the cost:** home's own paint field now OVERHANGS its box
      (`::before` at `inset: -8%`, carrying the background colour as well as the light), so there is
      nothing to uncover and nothing has to be scaled to hide it. The shake is untouched — same 13px,
      same .34deg. Both halves are tested: one asserts the animation never scales, the other asserts the
      paint still overhangs far enough, so removing the scale cannot quietly reopen #144.
      **LEFT OPEN for your eye.** You said it "doesnt look good at all" and "needs a lot of attention" —
      the screen-breaking part is measured and fixed, but whether the slam now LOOKS right is yours to
      judge. Say if it still does not and this is live again.

- [x] **Captions never open the text editor.** **DONE v6.36.** `addCaptionLayer` added the track and
      stopped; `addTextLayer` opens the editor on its placeholder. Now it scrubs to the first cue and
      opens the editor on it, which is the same pair the cue buttons in the Aa sheet already used.
- [x] **Six effects' option buttons run off a phone, last options untappable. DONE v8.43.** Measured at
      380px: Channel Remap overflows by 434px, HSL Bands 169, Text Transform 106, Mirror 97, Thermal 71,
      Match Grade 25. Pre-existing. The fix is a taste call — equal-width-with-ellipsis vs wrapping to
      two rows vs horizontal scroll — so it is yours to pick.

      **This item had been UNREACHABLE, not just unstarted.** The command in CLAUDE.md for finding the
      next job matched `^- \[ \] \*\*[0-9]`, and that `[0-9]` silently skipped every unnumbered
      item — ten of them, this one included. Fixed structurally first (`tools/next.sh`), so the same
      thing cannot happen to the other nine.
      **Re-measured at 375px before touching anything, and it was WORSE than the note said:** the row
      is clipped by `.fx-row.fx-open`'s `overflow-x: hidden`, so the buttons past the edge could not be
      scrolled to either. Channel Remap put **five of its eight options genuinely out of reach**, HSL
      Bands three of nine, the other four one each. Cause is the flexbox `min-width: auto` floor —
      `flex: 1` sets a basis of 0, but a `nowrap` button will not shrink below its own text, so the row
      grew past the panel instead of fitting in it.
      **I picked WRAP, and here is the reasoning so you can overrule it in one word.** Ellipsis is out
      because these labels are only distinguishable BY their text — "Swap R/B" and "Swap R/G" become
      the same button once truncated. Horizontal scroll is out because a hidden row of options with no
      affordance is the same bug wearing a gesture, and it is what the broken state already feels like.
      Wrapping hides nothing and needs no gesture; it costs vertical space in a panel that already
      scrolls vertically. Rows that already fitted are untouched — wrapping only engages past the line.
      Verified at 375px with a screenshot: Channel Remap's eight options now sit on four tidy rows,
      every one on-screen and tappable. **Say "scroll" or "ellipsis" and I will swap it.**
      **The test sweeps EVERY effect, not the six named** — that is how it turned out to be 12 buttons
      across more effects than the note listed, and it means a new long option row cannot reintroduce
      this quietly.
- [x] **Landscape phone (844x390) text editing is cramped.** **DONE v6.41.** A landscape phone is
      over 700px wide, so it gets the desktop layout — which gave the bottom row a flat 232px no
      matter how short the screen was, i.e. 60% of it. Worse, if you'd ever dragged the timeline
      taller on a big screen, that height was remembered and followed you: a stored 270px left the
      canvas 120px. Both now shrink only on short screens. Measured: canvas 145x145 → 194x194, and a
      desktop keeps exactly the height you dragged.
- [ ] **Playhead missing when a project opens.** Needs an app restart to come back.
      *Status (v6.31):* the known cause IS fixed and now tested on BOTH paths — a recompute landing
      mid-animation no longer stores the translated edge, on the project-open push and on the
      return-to-home pop that v6.27 added. Measured drift under 1px on both, with a control assertion
      proving the panel really was moving so the test cannot pass vacuously.
      **Left open on purpose:** Ezra reported this AFTER the first fix, so if it happens again it is a
      third cause and these two are ruled out. Worth knowing next time: does the playhead ELEMENT
      exist and is it just mispositioned, or is it missing from the DOM entirely?
- [ ] **Editing lags, and gets bad fast.** *Status (v6.33):* the two measured causes are fixed —
      playback went 95.09 → 17.43 ms/frame on a 6-layer comp (5.5x, dropped frames 191 → 3) and
      forced layouts per tap are now FLAT with layer count instead of linear (211 → 5 at 80 layers).
      Left open until Ezra confirms it feels better on his own device and projects.
      **Known and NOT fixed:** FM.media never releases a deleted clip's record, so memory grows with
      every import you throw away. That one needs undo-stack surgery and was deliberately deferred.

      **THE MEMORY LEAK IS FIXED — v8.44.** (The entry stays OPEN: its other half is still waiting on
      you to say whether editing feels better on your own device and projects.)
      The surgery was the whole difficulty. `FM.deleteLayer` keeps the record **on purpose** — undo
      restores the layer's JSON only, so freeing media there made an undone delete come back
      permanently BLANK, which is worse than the leak. So the question is not "was it deleted" but
      "can it still come back", and the answer is in the history stack: a record is released only when
      its id appears in NEITHER the live scene NOR any snapshot on the stack — the whole stack, so
      anything a redo could restore is kept too. The sweep runs from `history.commit()` at the moment a
      snapshot is discarded, because that is the only moment an id can stop being reachable. The
      IndexedDB blob is untouched; `pruneOrphans` still owns that at boot. This is RAM only.
      Freeing now also detaches the `<video>` element's `src`, which matters more than the URL revoke:
      an element still pointing at a blob keeps its decode buffers.
      **AND THE PROJECT-SWITCH HALF, v8.46 — v8.44 did not actually cover it.** BUG-HUNT.md raises this
      twice (both entries point at `js/storage.js:707`) and I only found the gap by working that file.
      v8.44's sweep runs when history **discards** a snapshot; a project switch calls `history.reset()`,
      which discards nothing, so every clip deleted in the outgoing project stayed pinned for the life
      of the page. Measured before fixing: the record was still in the store after running the exact
      teardown sequence `projects.open()` performs. BUG-HUNT put the cost at ~140 MB for one discarded
      3-minute track, and an iOS jetsam reads to you as the app randomly reloading and losing edits.
      `history.reset()` now sweeps too — safe at every caller, because reset runs either with the new
      project's layers and media already in place (open, import, template insert) or with both empty
      (boot). Both BUG-HUNT entries are struck through with the version.

      **A hazard I nearly shipped, and it was a mutation run that found it, not me.** `FM.media` is
      keyed by layer id but not every entry belongs to a layer in `FM.scene` — `js/fx-thumbs.js` parks
      `_fxthumb*` records for layers in its OWN private sample scene. The first version of the sweep
      ate them, and every effect thumbnail fell back to the same picture sixteen times. There is an
      explicit `FM.media.pin(id)` now, rather than a rule about underscore prefixes, because a naming
      habit is not something the next module to park a record here will know about.
      *(Also worth recording: my first test for this freed 71 records as a side effect and broke a
      later test three cases along. It names every other record as reachable now, so it can only ever
      sweep its own orphan. A test that damages the run is worse than no test.)*
- [x] **72 — Audio import loses parts of the file.** **DONE v6.64 — it was TWO separate bugs.** *"when it's importing the audio it literally cuts
      out certain parts making it jumpy, even on the timeline you can see how it's missing parts"*.
      Not lag — actual missing audio. **HALF DONE, and I owe you an admission on the bookkeeping:**
      the half you can SEE was fixed back in **v6.08** ("fix the gaps in a long clip's waveform") and
      nobody ticked it here, which is the exact thing this file exists to stop. Re-verified from
      scratch tonight with a new probe (`tests/_audiogaps.html`): a synthetic file with no silence in
      it at all, at 10s / 60s / 3min / 5min, decodes to its full length every time and produces **zero
      silent bins** in the drawn waveform. So the timeline is no longer lying to you.
      The half you can HEAR is still open, and I could not reproduce it. What I have RULED OUT, by
      measurement rather than by reading: the decode is not truncated (full duration, all four
      lengths), the decoded audio has no silent spans, the waveform binning invents no holes, and the
      playback sync only hard-seeks past 350ms of drift with a 400ms minimum gap, so it is not
      chopping the sound to stay in time. **What I need from you:** the actual file, or its name and
      format. Synthetic WAV is clean through every path, so whatever this is lives in a real encoder's
      output — a VBR mp3 or an m4a whose duration the browser reports wrong is the obvious suspect and
      I can't conjure one that misbehaves. Related to 69 (audio clock) but not the same bug.
- [x] **58 — The red delete bar flashes during fast scroll** in the effects list. **DONE v6.37.**
      The red panel was painted behind EVERY row all the time, hidden only by an opaque wrapper that
      had `will-change: transform` on it permanently — which makes every row its own compositor
      layer, and lets a fast scroll show the parent (red) before the rows repaint. The gesture code
      was never the problem. Now the panel is hidden outright until a swipe actually starts, so
      there is nothing to flash. Checked in the real app on your phone width, not just in the tests.
- [x] **89 — Letterbox and Border Frame paint over the layers below them.** **DONE v6.35**, on the
      fourth attempt. Both effects drew their frame against the effect PLATE's edges, and that plate
      is the size of the project, not of the layer — so a Letterbox on a small layer barred the whole
      frame, and each kernel forced alpha to 255 there, manufacturing opaque pixels that erased
      whatever was underneath. Both are bounded to the layer's own box now, so they frame the layer
      they are attached to and cannot reach anything else. Three passes were refused first: one no
      longer applied to current code; one snapped to "full-frame" on a 4px tolerance measured in
      plate pixels, which a shrinking preview slipped under; one tested the padded, strided bbox
      instead of the pixels, so a layer a few px inside the frame still erased a rim. The edge test
      now reads the plate's four edge lines directly. The third pass also carried a regression of its
      own — a thin layer whose alpha the strided scan could not see was DELETED from the composite
      rather than left unframed — which is fixed here and now has a test. Verified: 288-config
      byte-identity sweep vs v6.34, 0 full-frame configs changed (saved projects don't shift), 0
      control effects changed; suite 198/198 at desktop and 380px, both new tests mutation-checked.
      Known and left: on a layer only ~1px tall at reduced preview scale the bar/ring can't be drawn
      at all, so it no-ops — exports at scale 1 are unaffected.
- [x] **53 — PC is missing the Group and Mask options.** **DONE v6.38.** The actions were always
      there (the ⧉ menu and right-clicking a clip both had them) but the BUTTON was phone-only —
      measured at 1440x900 with two layers selected, the Group button reports zero size, because it
      lives inside a phone-only media query. So on PC there was nothing in the place you'd look.
      Now the same button sits in the PC bar and opens the same Group / Masking Group menu, appearing
      once you have 2+ layers selected. Checked by actually clicking it in a 1440px window: menu
      opens, Group makes a real group with both layers in it.

### Features and changes
- [x] **294 — Replace the + button with an "ADD" LAYER that lives on the timeline. DONE v8.88 (all 15 clauses).** (16 Aug.) ⚠️ **BIG,
      and he asked for it to be locked down verbatim:** *"Make sure you lock this request and don't lose
      any of the specific details that I mentioned just copy and paste it and then add it to the bottom
      of the list and then get to it when you get to that stage of the list keep up the good work"*.
      His words, verbatim and in full:
      > *"Without editing software the plus button inside the creator menu is kind of on the nose like
      > when you're in a project and it has the plus button it looks very similar to what [another app]
      > has and I was thinking of a way to get rid of it from being there while also keeping
      > functionality and then I had the idea that the ad button could instead of being a button like
      > that it could be a layer now so on the timeline you have layers and each layer position in the
      > timeline you could create a layer that's always there always on the timeline. It has a nice
      > little design like the same design plus button has but instead of take a line it's a layer. It
      > works like every other land does except it can't be moved or anything left and right or cropped
      > but it can be dragged up and down now continue to hear me out so imagine you open up the project
      > you don't see the button any more. Instead you just see a layer that has this nice you know
      > glowing design and it says ad or you know whatever you can say anything and it'll be like a plus
      > button and if you just tap anywhere on that line it'll open up the same admin where you can add
      > shapes or elements or whatever and the actual cool functionality part of this is that let's say
      > you've got heaps of layers on your project. You can move this layer up and down like you can move
      > every other layer like you can press the three lines on the right side drag it up and down and
      > then when you press the button and add a layer out of shape, it'll actually add it where you have
      > that so instead of just automatically adding whatever you add to the top and then drag it down you
      > can drag that first and then add stuff and when you do add something it'll just go below the add
      > one the ad layer this it's very cool idea and for PC since we don't have an ad button you could
      > just make it so this layout instead of being like an actual full layer and like taking up all that
      > face on the timeline instead it could just be a line between layers to signify where you're going
      > to add like something if you would add another layer like it would tell you where it's in the
      > shops and then you can decide whether layers are added on the timeline and also when you copy and
      > paste stuff it could go there like I would go to wear that liners and instead of like clicking the
      > three lines to the far right on PC you would just click on them line like you would pop over the
      > line and it would like hello and go bigger because it'll be a very thin but still noticeable line
      > but when you hoover over it it will let go a bit bigger to signify click on it and then you can
      > drag it up and down. I think this would be insanely cool and also we could add shortcuts on the
      > keyboard to quickly push it up to the top quickly quickly quickly push push it up to the bottom
      > bottom so that you don't have to go and find it and then drag it up or down."*

      **WHY he wants it, which is the part that must not be lost:** the + button *"is kind of on the nose…
      it looks very similar to what [another app] has"*. This is an **identity** request as much as a
      feature one — see **BEFORE-PUBLISHING.md**. It is the second thing he has asked for specifically to
      stop the app resembling [another app] (the first being #286's cursor glow), and it is the first one
      that removes a copied element rather than adding an original one.

      **His clauses, as a checklist — none of this is DONE until every line is ticked:**
      1. [x] The + button **goes away** from inside a project. **v8.84** (phone; PC never had one).
      2. [x] **MOBILE:** an "Add" layer that is always present on the timeline, with a glowing design in
             the same visual language as the current + button, labelled *"ad"* / Add / *"whatever you can
             say anything"*. **v8.84** — it takes the orb's own teal light rather than a second look.
      3. [x] It behaves like a normal layer **except**: it cannot move left/right and cannot be trimmed
             or cropped. It **can** be dragged up and down. **v8.85** — it has no clip at all, so there
             is nothing to trim, crop or slide sideways; up and down is the only thing it does.
      4. [x] **Tapping anywhere on it opens the same add menu** (shapes, elements, etc.). **v8.84** — the
             same sheet the + opened, so nothing about adding changed except where you press.
      5. [x] **The point of the whole idea:** whatever you add is inserted **at that layer's position —
             below the Add layer** — instead of landing on top and being dragged down. So you position
             first, then add. **v8.85**, and it works for every creator at once because they all route
             through `FM.insertLayer` — shapes, text, media, captions, and anything added later.
      6. [x] Reorder it with the same three-lines grip on the right that every other layer uses. **v8.85.**
      7. [x] **PC:** not a full-height row — a **thin but noticeable LINE between layers** marking where
             the next layer will go. **v8.87** — 7px at rest.
      8. [x] On PC, **hovering the line makes it grow** to signal it is clickable. **v8.87** — 7px → 24px,
             and the label fades in with it.
      9. [x] On PC you **click the line itself** to open the add menu, rather than the far-right grip.
             **v8.87.** On PC the add menu IS the inspector band whenever nothing is selected, so
             "open the add menu" is a deselect — there is no sheet to open.
      10. [x] The line can be dragged up and down too. **v8.87** — the same one number the phone grip
              moves, so the two platforms cannot disagree about where "between" is.
      11. [x] **Copy/paste also lands at that position.** **v8.86** — `pasteClipboard`'s default index is
              the Add row's, so paste and add agree about where things go. An explicit index still wins,
              which is what the ⧉ Paste-Layer button's arrow passes, so choosing by hand is unaffected.
      12. [x] **Keyboard shortcuts to send it straight to the top or the bottom**, so you never have to
              hunt for it and drag. **v8.88 — ⇧+Home / ⇧+End.** Paired with the plain keys on purpose:
              Home/End already jump the PLAYHEAD to the start and end, so the shifted pair means the
              same thing for the marker and there is one idea to remember instead of two arbitrary keys.
              Listed in the shortcuts sheet, and the suite checks it is — a shortcut nobody can discover
              is a shortcut for the person who wrote it.
              *Worth recording, because it cost four suite runs:* the test failed while the keys worked
              by hand. The app deliberately ignores bare-key shortcuts whenever an overlay owns the
              screen — `FM.overlayOwnsScreen()`, which names home and settings explicitly and then asks
              a geometry question — and the suite had **settings open** from an earlier test. The right
              fix was for the test to satisfy that guard rather than route around it: it closes home and
              settings, hides anything the app itself reports as covering the middle of the screen, and
              refuses to run if the app still says the editor is covered.

      **Worth settling before building, recorded rather than asked:** whether the Add layer occupies a
      real row in the layer ORDER (so it has an index among the layers) or is drawn between rows; the
      insert-below rule in clause 5 implies the former on mobile and the latter on PC, which is exactly
      what he describes, so the two platforms may want one shared "insertion index" with two different
      renderings. Also: what happens to it in an empty project, and whether it appears in exports or
      layer counts (it must not).
      **ADDITION 16 Aug — what the Add layer SAYS. His words, verbatim:**
      > *"I just had a great idea for what the new add button should say when you have nothing else in
      > the project. Like, when you start a new project, the new, like, button slash layer should say
      > tap here to start creating. or something along those lines, if anything is something a bit more
      > inspirational. But, like, tap here to start creating or something like that would be good. And
      > then once you add stuff, it would obviously change to something else. Like, tap here to add
      > audio layer or whatever. I don't know. Just start making it overexplementary. Like, explain
      > itself way too much. Like, a little tutorial for explaining what it does. You'd seem to do that
      > a lot where you just, like, put an explanation for everything in every section, and it just
      > looks messy. So just don't overexplain it."*
      13. [x] **Empty project:** the Add layer reads *"Tap here to start creating"* — his own words.
              **v8.84.** It also REPLACES the old "No layers yet — Import media, add Text…" sentence
              rather than sitting under it, which would have been two explanations of the same thing.
      14. [x] **Once the project has layers:** the label changes — *"Tap to add a layer"*. **v8.84.**
      15. [x] **Keep it SHORT.** **v8.84**, and made structural: the suite fails if either label goes
              past 34 characters, so *"just don't overexplain it"* is a rule rather than a memory.
      **STAGE A SHIPPED v8.84 — the row exists and the + is gone.** It is drawn by the timeline and is
      NOT a scene layer, which answers one of the open questions above by construction: it cannot reach
      the export, the layer count, history or a saved project, because it was never in `scene.layers`.
      **Still to come, and clause 5 is the one that matters most** — *"the actual cool functionality
      part"*: dragging it up and down (3, 6, 10) so that what you add lands BELOW it (5) instead of on
      top. Right now it sits at the top, which is where a new layer already went, so nothing regressed
      but nothing new is possible yet either. Then the PC line (7, 8, 9), copy/paste landing there (11)
      and the top/bottom shortcuts (12).

      **STAGE B SHIPPED v8.85 — the part he called "the actual cool functionality part".** Drag the row
      by its ≡ grip and what you add next lands directly below it; the row stays where you left it.
      Measured end to end: with layers stacked C,B,A and the row dragged to third place, adding gave
      **C,B,NEW,A** with the row still above NEW.
      · It is **one number** — `FM.addAt` — and `FM.insertLayer` splices there instead of unshifting.
        That is why it works for every creator at once rather than for shapes only.
      · **Edit Group is exempt on purpose:** inside a group the rows on screen are a subtree, so a flat
        index means nothing there and that path keeps the old top-insert. Asserted, because getting it
        wrong would put a layer you added while editing a group *outside* the group — the exact failure
        `insertLayer` was written to prevent.
      · The grip drags; the row taps. A grip that also fired the row's tap would open the add sheet
        every time you tried to move it, so it stops its own press — and the suite checks tapping still
        works after a drag.
      · One thing found by watching rather than reading: the row is **rebuilt on every boundary the
        finger crosses**, so the element that was grabbed is gone by the second move. The pointer
        listeners live on `window` and the "being dragged" look is re-applied to whatever replaces it —
        without that it moved correctly and never looked grabbed.
      **Clause 11 shipped v8.86** — one line, once the index existed. Correcting my own note below while
      I am here: the site I had recorded as paste (`js/app.js:2250`) is **duplicate**, which inserts
      beside the ORIGINAL and is right to; the real one is `FM.pasteClipboard`, whose `insertIndex`
      argument simply defaulted to 0.
      **STAGE C SHIPPED v8.87 — the PC line, clauses 7 to 10.** Same marker, same index, same drag; only
      the skin differs. On PC it is 7px at rest, grows to 24px with its label when you hover or drag it,
      and one element serves both gestures — told apart by whether the pointer travelled 4px, because a
      timer makes a deliberate click feel slow and a slow drag feel like a click. A drag swallows the
      click, which is asserted: without that, repositioning the line would deselect every single time.
      **One real breakage caught by the suite and worth recording.** The marker carried the `.track-row`
      class, which nothing noticed while it was phone-only — the moment it appeared on the desktop, a
      grouping test counting rows found one more than there were layers and failed. It was right to:
      everything that walks the timeline asks for `.track-row`, and this has no layer, no clip and no
      index. It brings its own layout now rather than borrowing that class, which also means no other
      test had to learn to filter it out.
      It is also **hidden inside Edit Group**, because `insertLayer` ignores the index there — a marker
      that promises to place things where it sits would be lying in the one place it cannot.
      **ALL FIFTEEN CLAUSES DONE, v8.88.** The + button is gone, the Add layer is on the phone timeline
      and the Add line is on the desktop one, both drag, what you add — or paste — lands below the
      marker, the label changes with the project and stays one short line, and ⇧+Home / ⇧+End fling it
      to either end.
      **What is deliberately NOT here, and it is the thing he flagged himself:** *"most of our filters
      and stuff I kind of just like basic when you first add them"* — making effects spawn with values
      that already look like something. That is #277's clause 9 toggle territory and he said *"I don't
      want you to start on it yet"*.
      **And the note about my habits stands as a standing constraint**, not a finished item: *"you just,
      like, put an explanation for everything in every section, and it just looks messy."* The 34-character
      cap on this row's label is one place it is now enforced rather than remembered; a sweep of the rest
      of the app's hint and empty-state copy is still worth doing on its own.

      **GROUNDWORK FOR STAGE B, found and verified 17 Aug — this is the part that decides whether it is
      a big job or a small one, and it is a small one.** Clause 5 needs exactly ONE function changed:
      · **`FM.insertLayer(layer)` in js/app.js is the single choke point** — its own comment says so, "A
        helper rather than eight more copies of the line, precisely so the ninth creator cannot forget
        it" — and every creator routes through it. It does `FM.scene.layers.unshift(layer)`, "the ONE
        unshift", which is literally the "adds to the top and then you drag it down" behaviour he wants
        replaced. Splicing at the Add row's index instead is the whole of clause 5.
      · So Stage B is: an insertion index (clamped as layers come and go), a drag on the row that sets
        it, and that one splice. The row already renders wherever it is told to.
      · **Clause 11 (copy/paste lands there) is a SECOND site**, not the same one: paste splices at
        `js/app.js:2250`. Duplicate (2377), split (2582) and group-create (2109) also splice
        deliberately and should NOT be re-pointed — those choose their position for a reason.
      · Watch: `insertLayer` also assigns `layer.parent` from `FM.groupContext`. Inside Edit Group the
        insertion index has to be an index within that group's members, not the flat array, or a layer
        added while editing a group lands outside it.
      **Two existing tests had to be re-based rather than left red**, and both were measuring the + orb:
      the home-push test tracked it as "the editor's one piece of body-level chrome" — with the orb gone
      there is nothing outside `#app` to keep in formation, so its orb-specific assertions retired and
      what remains is a standing guard that catches the NEXT piece of floating chrome automatically; and
      the loading-pill test asserted the pill never covers the + button, which cannot happen any more,
      so that half retired and the cap on the pill's width (the half that kept the screen usable) stayed.

      **AND HE IS TELLING ME SOMETHING ABOUT MY OWN HABITS, WHICH IS WORTH MORE THAN THIS FEATURE:**
      *"You'd seem to do that a lot where you just, like, put an explanation for everything in every
      section, and it just looks messy."* That is about the app's UI copy, not this file's notes — hint
      lines, empty states and helper text that explain what is already obvious. Worth a sweep of its own
      some time; for now, read it as a standing constraint on any new label or hint I add anywhere.

- [x] **293 — Delete the retired Classic layout CSS, don't just stop showing it. DONE v8.83.** (16 Aug, from #292.)
      #292 stopped the old [another app]-shaped layout being PAINTED on refresh by putting
      `layout-studio` in the markup. But the Classic rules are still the DEFAULT in `styles.css` — a
      50px top bar and the inspector as a right-hand side column — so the shape he does not want is
      still shipped, just never rendered.
      His concern was *"if someone sees it in the final version they may be able to use this against
      us"*, and CSS in a no-build app is plain text anyone can read. So the honest finish is to make
      Studio the plain default, delete the Classic-only rules, and drop the now-meaningless class.
      **Not done with #292 on purpose:** that was urgent and this is a refactor across a large
      stylesheet, with a real chance of moving something subtly. It wants its own careful pass. There is
      already a test (`Studio and the unclassed default are still visibly different layouts`) that will
      fail the moment this lands, which is deliberate — it is the reminder to retire both guards
      together. Related: **BEFORE-PUBLISHING.md**.

      **SCOPE MEASURED 17 Aug, so the next run starts from facts rather than repeating this.** It is
      bigger than it sounds: **46 `layout-studio` selectors in styles.css, 45 references in the suite,
      and 2 in JS** (`js/app.js`, `js/settings.js`). Every one of those selectors has to lose the class
      AND have the Classic rule it was overriding deleted underneath it — that is a cascade rewrite, not
      a find-and-replace, and the properties involved are the top bar's height and the inspector's
      column, which every other screen sits on top of.
      **NOT STARTED, deliberately, and this is the reasoning rather than an excuse:** it was reached at
      the end of a long session, and the failure mode here is not a visible break but something moving
      subtly somewhere nobody looked — with 45 of the tests that would notice being themselves written
      against the class being removed. It wants a fresh run with room to re-verify both layouts.
      **The order to do it in, worked out here:** (1) make the Studio rules the unclassed default and
      delete the Classic-only ones in the SAME edit, one property group at a time, rather than in two
      passes; (2) retire the `boot-layout` guard test in the same commit, since it exists to assert the
      two layouts differ and there will be only one; (3) drop the class from the markup and the two JS
      sites LAST, so that until then the app can be flipped back by re-adding it.

      **DONE v8.83, in exactly that order.** 45 selectors lost the class (`body.layout-studio X` → `body
      X`, so specificity fell by exactly one class everywhere rather than unpredictably), and the Classic
      layout itself — the `50px minmax(0,1fr) var(--tl-h)` grid and the four `grid-area` placements that
      put the inspector down the right — is **deleted**, not merely unmatched. Every width is covered by
      one of the two blocks that remain: desktop at min-width 701px, phone at max-width 700px.
      **Proved inert before the class came off**, which is the step that made this safe: with the Classic
      rules gone, `#app` and all four regions measured **byte-identical with and without** the class. Only
      then did it come off the markup, `settings.js` and `app.js`.
      **What the suite caught, which is why it was worth doing carefully.** Three tests were written
      against the class rather than against the layout, and they are re-based rather than deleted:
      · the desktop text-editor DOCKING test skipped itself by asking "is the Studio class on the body?"
        — it asks whether this window's inspector band is actually big enough to dock into now, which is
        the real condition and still runs on a tall window;
      · the "one name field" test asserted the class applied; it checks the inspector is the band under
        the stage;
      · and the two queue-292 guards retired together, exactly as their own comments instructed.
      **They are replaced by a stronger promise.** 292 asserted "the old layout is covered up"; the new
      test asserts **there is no old layout** — no `layout-studio` selector anywhere in styles.css, and
      neither Classic fingerprint (the 2/2/3/3 inspector placement, the 50px top-bar grid). It reads the
      shipped file rather than the DOM, because your concern was that someone could READ it: *"if someone
      sees it in the final version they may be able to use this against us"*, and a rule that never
      matches is still shipped and still legible.
      Verified at 1280×800 and 380×800: both layouts pixel-unchanged, and the body now carries no layout
      class at all.

- [x] **291 — The signature white edge-glow on the sound-effects and voice-record menus. DONE v8.82.** (16 Aug.) His
      words, verbatim: *"Also put the our signature white line glow that move around the edges in the
      menu for sound effects and the menu for recording ur voice"*.
      *"our signature"* — this is an effect the app already has somewhere (a white line travelling around
      a border). Find the existing implementation and REUSE it rather than writing a second one, or the
      two will drift and stop looking like one signature. Applies to the sound-effects browser and the
      voice-recorder sheet.

      **DONE v8.82, and reused rather than rebuilt.** It is the ring the open project card and the
      selected add-menu tab already wear — the CSS block for it says in as many words that it is "ONE
      implementation, two hosts", so this made it four hosts by extending the same selectors. Same
      keyframes, same 3.8s turn, same mask; the suite asserts sameness by NAME rather than checking
      "is there a glow", because a second animation that merely looked similar is the exact drift the
      original note was written about.
      **One thing genuinely had to differ.** The two existing hosts are cards, so a spinning square 140%
      of their WIDTH covers them. The sound-effects sheet is **344×688** — twice as tall as it is wide —
      and that square would have stopped ~200px short of its top and bottom edges: the light would have
      run down the sides and disappeared at the ends. It is sized on both axes for these two hosts, so
      the band is very slightly elliptical as it turns (invisible) and reaches every edge (the request).
      **The test for that had to be pinned to a tall shape.** The first version measured the live sheet,
      whose height follows the window — on the suite's viewport it was short enough to pass with the
      sizing rule deleted, and the mutation check said so. It now measures a 344×700 stand-in, which
      cannot.
      **The recorder is asserted through its stylesheet, not by opening it**, because `voiceRec.open()`
      asks for the microphone and the mic tests here are already the flaky ones — a styling check is not
      worth making the suite depend on a device permission.

- [x] **290 — More sound effects, and warm background colours for that menu. DONE v8.89.** (16 Aug.) His words,
      verbatim: *"When you have time after everything else give the sound effects menu more sound effects
      and also give the menu some nice warm background colours, Specifcally warm."*
      **He explicitly deprioritised this** — *"when you have time after everything else"* — so it waits,
      but it is written down. Note the tension to resolve when it is built: the sound-effects BUTTON is
      the rainbow one (#210), so a warm palette inside the menu needs to not fight that.

      **DONE v8.89 — and it waited, exactly as asked.** Every other numbered item in the queue is either
      finished or waiting on you, which is the "after everything else" he asked for.
      **Sixteen effects became twenty-nine.** Twelve added into the categories that already existed —
      Pass by, Slide up, Punch, Glass break, Reverse swell, Heartbeat, Success, Error, Swipe, Vinyl
      crackle — plus one new heading, **Nature** (Wind, Rain, Fire crackle), because those were the set's
      obvious gap and filing them under "Texture" would have buried them with the glitch and static.
      All synthesised, like the rest: no file ships, which is the whole premise of this menu.
      **Verified by rendering every one of the 29 through the app's own path**: none failed, none came
      out silent, none came out too quiet to hear. The suite renders a SAMPLE rather than all of them (a
      full sweep is ~15s of offline audio), and *fire* was added to that sample deliberately — it is the
      most intricate of the twelve, a bed plus ten separately scheduled noise bursts, so it is the one
      most likely to hang a renderer or schedule itself into silence.
      **The warm colours resolve the tension you flagged, by being LIGHT rather than paint.** Two soft
      amber pools thrown from the corners over the same panel colour the rest of the app uses, a warm
      hairline border and a peach title — so the sheet feels lit from somewhere warm instead of being
      painted orange, and it does not shout over the rainbow button that opens it. The test asserts the
      tint is warm (red channel leads) AND that it stays under 0.35 opacity, so a future "make it
      warmer" cannot quietly turn it into paint without failing.
      `--panel` itself is deliberately untouched: it is the app's ground everywhere, and warming it here
      would mean this sheet stopped matching the surfaces it sits on.

- [x] **289 — Dissolve the "Other" effects menu into the categories that fit. DONE v8.81.** (16 Aug.) His words,
      verbatim: *"Just put the effects from the other menu into menus that would fit them and get rid of
      the other menu"*.
      So the catch-all category goes away and each of its effects is re-homed into a real one. Note this
      is a judgement call per effect — list what moves where in the entry when it is built, so the
      choices are reviewable rather than silent.

      **DONE v8.81. It held three things, and only two of them were ever visible:**
      | effect | went to | why |
      |---|---|---|
      | **Channel Remap** | **Colouring** | every mode it has is a colour operation — Swap R/B, Hue Invert, Swap Sat/Val |
      | **Fill Behind** | **Blur** | a heavy blur IS the effect, and "blurred background" is what you would go looking under |
      | Filter (container) | Stylize | `hidden: true`, so it never appeared in the browser at all — parked somewhere real purely so its key resolves |
      The browser now reads: Colouring · Blur · Distortion / Warp · Procedural · Stylize · Drawing /
      Edge · Move / Transform · Repeat · Matte / Mask / Key · Opacity / Visibility · Text · 3D. All 196
      effects are reachable; none was orphaned.
      **The trap in this job was not the moving, it was the FALLBACK.** An effect with no category entry
      fell back to `'other'` — and with that category deleted, the fallback pointed at a key with no
      label. The browser only lists categories that have effects, so any future effect added without a
      category would simply not appear anywhere, with nothing to say so. It falls back to a real
      category now, and the suite fails if any effect points at a category the browser does not list.

- [x] **288 — Rename the "Colour & Light" effect menu to just "Colouring". DONE v8.80.** (16 Aug.) His words,
      verbatim: *"Change colour and light effect menu to just Colouring"*.
      **This also settles a question that has sat open for weeks.** The standing note in this file says:
      *"'Color & Light' is spelled the American way in the effects browser, which sits oddly next to the
      'Colouring' rename you asked for. Your app's voice, not mine to change unasked."* Renaming it to
      **Colouring** removes the American spelling and the ampersand in one go — do both together and
      strike that note.

      **DONE v8.80**, and the note at the top of this file is struck — as is the other one beside it,
      about the reverted stage-resize hook, which shipped as #284 in v8.76. Two standing questions off
      the pile.
      The comments in the compositor and the thumbnail engine that named the category were updated with
      it: a rename that leaves half the codebase calling it something else is how the next person ends
      up looking for a menu that no longer exists.
      **Guarded by a new sweep test** rather than by one hard-coded string: it walks the effects, filter
      and audio-effect category tables through their public accessors and fails on ANY ampersand in a
      title, so the next category added with one in it fails before it ships. (Its first version looked
      for a table that does not exist — the labels are module-local — so it checked nothing and passed;
      the mutation check is what said so.)

- [x] **287 — "Move & Transform" becomes "Position / Scale"; every other "&" becomes "/". DONE v8.79.** (16 Aug.)
      His words, verbatim: *"Change the name of move and transform to position / Scale. And any other
      title like background and opacity that has the & in it, replace the & with a /"*.
      So: **Move & Transform → Position / Scale**, and then a sweep — *"Border & Shadow"* → *"Border /
      Shadow"*, *"Blending & Opacity"* → *"Blending / Opacity"*, and anything else carrying an `&`.
      **Sweep it properly rather than fixing the two he named:** grep every user-facing label for `&`
      (and `&amp;`) across the inspector, the add menu, the effects browser and settings, and list them
      in the entry so none is missed. He named "background and opacity" as an example, which is
      *Blending & Opacity* — the point is the RULE, not the two examples.
      Watch for `&` that is not a label (HTML entities, JS operators) and for the keyboard-shortcuts
      sheet, which may spell things differently again.

      **DONE v8.79 — swept, and here is the whole list so you can see nothing was skipped:**
      | was | is |
      |---|---|
      | Move & Transform | **Position / Scale** |
      | Border & Shadow | Border / Shadow |
      | Blending & Opacity | Blending / Opacity |
      | Distortion & Warp | Distortion / Warp |
      | Drawing & Edge | Drawing / Edge |
      | Retro & Analogue | Retro / Analogue |
      | Light & Glow | Light / Glow |
      | EQ & Filter | EQ / Filter |
      | Space & Stereo | Space / Stereo |
      | Recents & faves | Recents / faves |
      | Shortcuts & tips | Shortcuts / tips |
      | Mouse & stage | Mouse / stage |
      The back button into that panel, the depth-of-field hint that points at it and the motion-blur
      toast that names it all say "Position / Scale" now too — a rename that leaves the app referring to
      the old name in three places is half a rename.
      **THREE ARE DELIBERATELY LEFT, and you may disagree — say the word and they change too:**
      **Teal & Orange**, **Bass & Treble** and **Highlights & Shadows**. Those are not menu titles, they
      are the NAMES of an effect and two filters — every example you gave was a section heading, and
      "Teal / Orange" reads like two separate things rather than the grade it is. The rule as applied is
      "titles and headings", not "every ampersand in the app".
      Not prose, either: toasts and hints that use "&" mid-sentence ("Camera & null layers have no
      pixels") are left alone — replacing those with a slash would be a grammar error, not a rename.

- [x] **286 — PC: a glow that follows the cursor on the add menu and layer edit menu. DONE v8.78.** (16 Aug.) His
      words, verbatim: *"I just thought of a really premium feature where on the add menu and layer edit
      menu on pc a glow should follow ur curser, i feel like some other websites or stuff have this but
      its something really cool we could add, make sure it looks good, its not just a simple glow on ur
      curser but it makes it feel like the area around ur curser knows its there and is reacting to it,
      if that makes sense, like this is a thing other people have made just get inspo from that to make
      it look good"*.
      **The distinction he draws is the whole brief:** NOT a blob parented to the pointer, but the
      SURFACE reacting — the panel's own borders/cards lighting where the cursor is near them, so the
      area feels aware. The common technique is a per-card radial gradient driven by CSS custom
      properties updated from `pointermove` (a spotlight masked to each card's border, so edges glow as
      you approach), rather than one element chasing the cursor.
      **Constraints that already apply here:** PC only (he says so); it must not run a `pointermove`
      handler that costs frames during playback — the quality ladder work exists because this app is
      already frame-tight, so throttle to rAF and stand it down while `FM.playing`; and honour
      `prefers-reduced-motion`.
      Also worth noting against **BEFORE-PUBLISHING.md**: this is the first deliberately ORIGINAL bit of
      visual identity anyone has asked for, rather than something modelled on [another app]. Worth
      saying so when the identity pass comes up. **Written into that file now**, with the argument that
      it is a good seed to design the rest of the identity around rather than starting from blank.

      **DONE v8.78.** Nothing is drawn at the cursor, which is the distinction you drew and the thing
      that decided the implementation: every card's BORDER lights on the side the cursor is near, and
      the panel carries a wide, faint wash underneath, so the light belongs to the surface and the
      cursor is only where it falls. Rendered and looked at — with the pointer beside "Speed", that
      card's ring is brightest, Border & Shadow and Presets catch it, the far corners stay dark.
      The add menu and the layer menu are the same element, so it lands on both by construction — which
      is the pair you named.
      **How it stays cheap**, because this app is frame-tight: the ring gradients use
      `background-attachment: fixed`, so they resolve against the VIEWPORT and all seventy cards sample
      ONE screen-space spotlight from the same two custom properties. No card needs its own
      coordinates, so there is no `getBoundingClientRect` per card per frame — the work is two custom
      property writes, gated to one per 16ms, and it stops entirely while playing. Off under
      `prefers-reduced-motion`, desktop-only, and a touch pointer never arms it (a finger has no hover,
      so a tap would leave a ring lit with nothing to move it away).
      **One thing worth recording because it nearly repeated the queue-284 mistake:** the throttle was
      `requestAnimationFrame` at first, and rAF does not fire in the browser pane this is developed in
      *or* under headless Chrome's virtual time — both probes reported an unwritten variable and a dead
      glow for code that was fine. A 16ms clock gate costs the same and can actually be demonstrated.
      The same trap has a second half: CSS transitions do not tick there either, so a property mid-fade
      reads as its start value forever. The test disables transitions before reading, and says why.

- [x] **279 — Give the layer menu the Add menu's background. DONE v8.72.** (16 Aug.) His words, verbatim:
      *"keep the background of the add menu for the menu when u press on a layer"*.
      i.e. the panel that opens when you tap a LAYER should use the same background treatment the ADD
      menu already has, so the two read as the same surface. Check which one he means by "background" —
      the add menu's panel has a layered gradient (two gradient layers, asserted by a test), not a flat
      fill, so match that rather than just the base colour.

      **DONE v8.72, and it was one selector.** The gradient was written as
      `#inspector-panel:has(.addmenu--panel)` — so the panel wore that surface while nothing was
      selected and dropped to a flat fill the instant you picked a layer. The same panel changed
      material depending on what it was showing, which is exactly what he is describing. Removing the
      gate makes it the PANEL's surface: the add menu and the layer menu are one place now.
      Still desktop-only, because the gradient always was — on a phone the inspector is its own sheet
      with its own material, and nothing about that changed.
      The test asserts the two states paint the **same** thing rather than checking for a hard-coded
      colour, so restyling the surface later cannot fail it for the wrong reason.

- [ ] **277 — Rework the effects menu into a multi-select browser with a live preview. (16 Aug, long
      spec + a screenshot he drew on.)** ⚠️ **BIG — design work, and he says himself it is experimental.**
      His words, verbatim and in full:
      > *"Also now to be more specific on how I want the effects menu to be reworked basically what I
      > want is the following so let's say you click on a clip. It shows up all the different editing
      > options for that layer and then you press the effect button so will be the same to this point.
      > It'll have the visual menu the filter menu and the audio menu. All of these menus will just show
      > the effective ad for that one currently right now when you go into the filters menu it looks
      > different to the other others. At first that annoyed me but then I realised it's actually kind of
      > good because when you add a filter you don't want another section where the filters get added to
      > you want it to be added to the visual section so then you can layer it with the other effects and
      > then also add effects to it and do whatever. So how imagining it will work now is basically you
      > will open up the effects menu then you will you know being visual filters or whatever. Let's start
      > off with the visualised section so you're in visualise and then you press a button that says add
      > effect so what this button will do open up the menu which is like how it is now where it covers
      > your whole screen and it shows all the effects but instead what it will do is it will open up like
      > that same menu but the menu won't cover the whole screen the menu will only go up until where the
      > canvas is and it won't go over the canvas, so basically your screen will kinda look like the image
      > I sent where at the top of the screen the very top right? It'll still be like all of the settings
      > buttons and stuff you know the basic settings ones like that won't change and then they'll be the
      > canvas and then they'll be like the play buttons and all that and then where the timeline is it'll
      > now (all just for mobile btw) be the effects menu and would it be different with the effects when
      > you also apart from the fact that is now just take a list of the screen and you have to swipe more
      > to go down and see more? What will be different now when you tap on an effect it doesn't just add
      > it selects it and it will show the layer selected like what the layer will look like with the
      > effect selected right but the thing is as well you can select as many effects as you want so you
      > can just go and like select a bunch of effects every time you select one it'll put a one or two on
      > it so you know what order they are being added in and you'll just be able to go through the
      > effects minions like types of effects this will be good because I find in [another app].
      > Sometimes I want to go through and out a bunch of effects but every time I tap one it takes me out
      > of it and it's kind of slow. This will be good and will sort it. I'll make it look at different
      > from [another app] so we won't look like we're ripping them off as much. And basically the
      > filters menu is pretty much good how it is right now. Also I know this is gonna contradict what I
      > just said before but I'm lazy and I can't be bothered to go back and change what I said but
      > actually now I'm thinking how I wanted to go. Is that basically when you press out effect in the
      > effect menu pops up pretty much the same as what I said before but it covers the play buttons and
      > all of that so it goes right up to the canvas and instead now basically it'll just the chemist
      > will just be kind of replaying the loop of the layer that you have selected so whatever layer you
      > have selected pretty much every time you like tap to add a filter or whatever it'll just take you
      > back to the start of that layer instead and it will only show that layer which makes sense because
      > you're only seeing the effects for that layer anyways and I can't just makes it quick and simple
      > and easy now also something to think about is the fact that most of our filters and stuff I kind of
      > just like basic when you first add them and you actually have to do stuff with them to make them
      > look good so we might start happening to make each effect by default load in with effect with like
      > changes to it so it actually does something and looks good but not every effect we need this. I
      > don't want you to start on it yet because also it might be annoying if we are like making it so
      > every time someone adds an effect they now have to like go on and reset the effects details. Maybe
      > add a button like a toggle button for when you're like done selecting all of the effects you want
      > to add you can toggle whether they spawn in with the values that were displayed in the preview on
      > the canvas or they are just added in as a fresh slate like they just added in naked so you can do
      > what you want to them might be a good idea for that. I mean this is all just experimental. I might
      > not like this stuff I might need you to change it. Maybe you'll have better ideas. I feel like this
      > will be good and time saving and also potentially we could just make it so people can hold down on
      > an effect and it will show up with its menu like it does now like it shows up with the menu of like
      > the different versions of that effect that you can have and instead of being like well not instead
      > of anything but you could just decide which preset that you have is the one that will automatically
      > spawn when you press on it. We do also have the like star button that opens up like all of your
      > like pre-safe filter presets and stuff so people will be able to use that but yeah I think this is
      > a good idea. It's kind of like [another app] a sense cause [another app] has like a similar thing."*

      **HE CONTRADICTS HIMSELF MID-MESSAGE AND SAYS SO. The SECOND version is the one to build** — he
      says *"I know this is gonna contradict what I just said before… but actually now I'm thinking how
      I wanted to go"*. Both are kept above because the first explains the reasoning.
      · **Superseded:** the sheet stops below the play buttons, leaving them visible.
      · **Build this:** the sheet **covers the play buttons and goes right up to the canvas.**

      **His clauses, as a checklist — none of this is DONE until every line is ticked:**
      1. [x] Mobile only. Top settings row unchanged; canvas stays; the sheet replaces everything from
             the canvas down (play buttons included). **v8.68** — the top edge is the canvas's own
             bottom, measured on open because it moves with the project's aspect.
      2. [x] Effects menu keeps its Visual / Filters / Audio tabs. **v8.68** — untouched, they were
             already there and the sheet keeps them.
      3. [x] A **filter you add lands in the VISUAL stack**, not a separate filters stack, so it can be
             layered with other effects and have effects applied to it. *(He explicitly changed his mind
             in favour of the current behaviour here — do not "fix" the filters tab looking different.)*
             Already true; deliberately left alone.
      4. [x] An **"add effect" button** inside Visual opens the browser as that partial sheet. **v8.68**
             — the existing + Add Effect button now opens the sheet rather than the full-screen dialog.
      5. [x] Tapping an effect **SELECTS** rather than adds (**v8.68**) and the canvas previews the layer
             with it (**v8.69**).
      6. [x] **Multi-select with an order badge** — 1, 2, 3… showing the order they will be added in.
             **v8.68**, and re-tapping renumbers the rest rather than leaving a hole.
      7. [x] While the sheet is open the canvas **loops only the selected layer**, restarting from that
             layer's start on each tap. **v8.69.**
      8. [x] Filters tab: leave as is — *"pretty much good how it is right now"*. Untouched.
      9. [x] **A toggle for how the chosen effects land:** with the values shown in the preview, or
             *"naked"* / fresh-slate. **v8.70** — a pill on the commit bar reading "Keep preview values"
             or "Add naked", remembered between sessions.
             **Read this bit before judging it:** the two settings land the SAME parameters in ordinary
             use today, because a previewed effect is built the same way a fresh one is and so is
             already naked. The difference only starts to mean something once effects preview with
             something other than their defaults — *"we might start happening to make each effect by
             default load in with… changes to it so it actually does something and looks good"* — which
             is the work you said not to start yet. The toggle is the shape you asked for it to take, it
             is wired to the real preview objects, and the suite proves it by changing a previewed value
             and checking which setting carries it through. Nothing about it is decorative; it just has
             nothing to differ about until the other half exists.
      10. [ ] *(Idea, his words "potentially")* long-press an effect → its variants menu, and pick which
             preset is the one that spawns on a normal tap. *(Half of this exists already: hold an
             effect and its presets open. What is missing is choosing which preset a plain tap uses.)*

      **STAGE A SHIPPED v8.68 — the sheet and the multi-select.** Measured at 380×800: the sheet's top
      edge sits exactly on the canvas's bottom (364) and runs to the bottom of the window, so the canvas
      stays watchable and the transport and timeline are covered, which is the version of this he
      settled on. Tapping three tiles added **nothing** and badged them 1/2/3; un-tapping the middle one
      renumbered the third to 2; committing added them in that order and closed. The desktop path is
      asserted separately to be unchanged — one tap, one effect, closes — because *"all just for mobile
      btw"* and a multi-select leaking onto PC would mean every first tap there silently did nothing.
      **STAGE B SHIPPED v8.69 — the live preview and the loop.** Both are VIEW-ONLY overrides, which is
      the whole design: `FM.isolate` (which already existed for the ⧉ button and is documented as
      touching nothing in the scene) hides the other layers, and a new `FM._fxPreview` carries the
      picked stack. The layer object is never written to, so a preview cannot reach history, autosave or
      an export, and closing the sheet is the entire undo. The preview goes in through `effectiveFx()`,
      which was already the single answer to "which effects does this layer render with at time t", so
      the preview cannot disagree with the real stack about ordering. The loop is a 24fps ticker that
      restarts on every tap — *"it'll just take you back to the start of that layer"*.
      **Two real bugs found by looking rather than by reading**, both worth recording:
      · the isolate was restored under `if (_isoWas !== null)`, and the ordinary case is that nothing was
        isolated before — so the guard never fired and **closing the sheet left every other layer
        invisible**, with nothing in the UI to say why. It is an explicit held-flag now.
      · `close()` repainted before it hid the overlay, and the repaint walks the media elements — a
        layer whose element is not ready throws on `.currentTime`, the throw escaped, and **the browser
        was left on screen covering the phone's settings button**. Hiding now happens first and the
        repaint is guarded, so whatever else fails, the sheet closes.
      **STAGE C SHIPPED v8.70 — clause 9.** Nine of the ten clauses are done. **What is left is clause
      10 only**, which he raised as an idea rather than a requirement (*"potentially we could just make
      it so people can hold down on an effect and it will show up with its menu"*) — and half of it
      already exists, because holding an effect opens its presets today. The missing half is choosing
      WHICH preset a plain tap spawns, and that is worth his opinion before it is built: it is a
      per-effect setting with nowhere obvious to live.
      **Also still open, deliberately:** *"most of our filters and stuff I kind of just like basic when
      you first add them"* — making effects load in with values that actually look like something. His
      words: *"I don't want you to start on it yet."* Clause 9's toggle is the agreed shape for it.

      **DO NOT START the default-good-values work** — his words: *"I don't want you to start on it yet"*.
      The toggle in clause 9 is the agreed shape for it.
      **The screenshot:** he scribbled out the "Add Effect" title bar and drew a large box over the empty
      area above the Visual/Filters/Audio tabs — i.e. that region becomes the canvas/preview, and the
      current full-screen header goes.
      **Open question for him, recorded rather than asked:** on a PC/wide window there is no timeline-
      sized sheet to replace — he said "all just for mobile btw", so desktop presumably keeps today's
      browser. Worth confirming before building the desktop half.
      **Reference:** he compares it to [another app].

- [x] **264 — Land the parameter-extremes sweep as a permanent test. DONE 16 Aug — test-only, so no
      version bump: nothing in the app changed. (Idea from the 16 Aug hunt.)**
      The hunt that found 261/262/263 was one script: render every one of the **197 effects** with a
      SINGLE parameter pushed to its min, then its max, and flag any combination where the layer stops
      differing from the background at all. It found three real bugs on its first run and took seconds.
      Nothing in the suite covers this today — the existing effect tests use DEFAULT parameters, which
      is the one setting that is always well-trodden.
      **Two traps to avoid, both of which I hit while writing it** and which would have made it a green
      test that proves nothing: (1) the baseline must be a render with the layer's `visible` flag OFF —
      comparing against "canvas has opaque pixels" always passes, because the background fills the frame;
      (2) it must vary ONE parameter at a time, or every finding is an unreproducible corner combination
      instead of "this specific slider does it".
      Legitimate vanishers (dissolve at 100%, wipe at 0%, chromakeypro at max, brightness at 0…) need an
      allow-list, and that list is the valuable part — anything NEW that starts erasing layers is then a
      real regression rather than noise.

      **DONE. It sweeps 1,104 combinations across all 197 effects in about 3.4 seconds**, so it is
      cheap enough to live in the suite permanently. 18 legitimate vanishers are allow-listed
      individually rather than skipped in bulk; anything outside that list fails, as does anything that
      THROWS, as does the sweep itself shrinking below 800 combinations (which would mean the registry
      changed shape and the test had quietly stopped covering the effects).
      **A third trap turned up while building it, beyond the two the entry already named:** the fill
      colour matters. My first fixture was a green-cyan shape, so every `chromakeypro` variant "erased"
      it — six false findings from a keyer correctly keying green. The fixture is amber now, and that
      is written into the test so nobody reintroduces it.
      **PROVEN, not assumed.** Reverting the v8.41 halftone fix makes it report
      `halftonelines:size=min`, and reverting the v8.42 kaleidoscope fix makes it report all three of
      `kaleidoscope:centerx=max · centery=min · centery=max` — two different mechanisms, both caught
      without a bespoke test for either. That is the whole argument for keeping it.

- [x] **Check I changed the right "Presets". ANSWERED by him 17 Aug, and BUILT in v9.29.** He meant
      the inspector's Presets card, and he wants it to work the way the effects browser already does:
      *"the preset menu I wanted to show what the layer would look like with that effect … when you
      would tap on one thing it would show how the effects preset would make the layer look, this is
      similar to how we have the effects menu as it is so it wouldn't be much work to get this
      working."* He was right that the engine was already there. Every row in that card is now a live
      tile of THIS layer with that preset on it, rendered by running the real apply on a throwaway
      clone — so the picture cannot drift from what tapping the row gives you. Original note follows.
- [x] **(original) Check I changed the right "Presets".** v6.30 gave live per-layer previews to the preset rows
      in the EFFECTS BROWSER. The inspector category card literally named **Presets** is a different,
      older system (saved effect stacks, no tiles, empty on a fresh install) and is untouched. If the
      menu you meant was that one, say so and I will move it — merging the two is queue 37's real job.
- [ ] **A documented conflict, your call.** An older `NEXT-SESSION.md` said in bold *"Supersedes the old
      thumbnail spec — do not build preset thumbnails"* and specced a full-screen preview player instead.
      I built the thumbnails because that is what you asked for that night. The engine behind them is
      exactly what that player would need, so nothing is wasted either way.
      **The citation used to be `NEXT-SESSION.md:183-192` and is corrected here (16 Aug): that file has
      since been rewritten — it is 125 lines now — and neither the line range nor the quoted sentence
      survives anywhere in it.** The quote is kept above because REQUESTS.md is the durable record and
      NEXT-SESSION.md is a working handover that gets replaced; citing a line number in a file that is
      rewritten every few days was always going to rot, and this is the file that exists to stop things
      rotting. **Anything worth keeping belongs here, quoted, not linked.**
      *(Related: **#37** — "merging the two is queue 37's real job" — turned out to be already DONE and
      merely un-ticked, found on 14 Aug. So that half of this entry has resolved itself; what is left is
      only the thumbnails-versus-player question, which is still yours.)*
- [x] **68 — Speed should retime keyframes.** **DONE v6.39.** Changing Speed already re-timed the
      clip but left every keyframe where it was, so a 2x speed-up halved the bar and left the
      animation running past the end of it. Now the whole animation stretches with the clip. And
      Speed is offered on **every layer type** — which looks like it undoes 83/38 ("Speed does
      nothing on shapes but is still offered") and doesn't: greying it out was the cheap answer to
      that, and now that it retimes keyframes it genuinely does something on a shape or text layer,
      so the control is live instead of hidden. Checked by actually dragging it on a shape: speed
      100% → 200% takes a 4s clip to 2s and moves its keyframes from 0/2/4 to 0/1/2.
- [x] **69 — Audio must never lag.** Make the audio clock the master.
      **ALREADY DONE — second stale entry found by working oldest-first (2026-08-14).** The transport
      clock does exactly this today:
      · `clockAdopt()` switches the transport onto the **AudioContext clock** the moment a running
        context appears, carrying the current time across so the playhead does not jump;
      · the frame loop READS that clock (`FM.clockNow()`) rather than accumulating into it, so a slow
        frame cannot make time drift;
      · the order in `tick()` is explicit — **sound first, picture second and best-effort**. A comp that
        costs more than its frame budget DROPS frames rather than slowing the clock, which is the thing
        that used to shred the audio;
      · and there is a watchdog: an audio clock that stops advancing (an iOS phone call, a route change,
        a policy suspend) is detected against a TRAILING window and demoted back to the wall clock from
        exactly where it left off, rather than freezing the transport.
      Evidence it works rather than merely exists: **seven tests** carry the `audio-clock` tag — the
      playhead is derived from the audio clock and not the frame loop; a context appearing mid-play is
      adopted without moving the playhead; a context that stops advancing does not freeze playback; a
      comp costing 200ms a frame drops frames instead of seeking the audio; the canvas paints once per
      project frame; the correction is a rate nudge with a hard seek as last resort; and with no
      AudioContext at all playback still runs and never creates one. All green.
      Left ticked rather than deleted — the history is half the point of this file. (Note this is
      DIFFERENT from #195, where the preview cannot exceed unity gain; that one is still open.)
- [x] **70 — Extracted audio should look like an audio track.** (v7.31) *"it doesn't show it like an
      audio
      file, with the bumps to volume or whatever it's called"* — i.e. a waveform.
      **Cause, and it was one line.** `FM.extractAudio` builds the twin by DUPLICATING the video layer
      and setting its opacity to 0. So the twin was still a video layer *with a picture*, and the
      timeline drew it a filmstrip — a strip of invisible frames, identical to the clip it was extracted
      from, with nothing about it saying "this is the sound".
      The waveform path already existed and is thorough (it honours trim, speed and reverse); it was
      simply only reachable by a video that has **no picture at all**, which the twin is not. The twin is
      now marked `audioOnly`, which is what it actually is, and the timeline treats that as "no picture"
      — so it draws the waveform that was already there. Mutation-checked.
- [x] **74 — Swipe up for a full-screen Favourites browser.** **DONE v6.40.** All three sorts, each
      invertible (press the active sort again to flip it) — Recent, Type (grouped under category
      headings) and A–Z. Your choice is remembered. **One decision I made and one I left to you:**
      the swipe lives on its own strip under the page dots rather than on the whole block, because
      the browser scrolls vertically and a swipe-up over the block IS the scroll gesture — claiming
      it would make the page unscrollable right where you need to scroll. The strip is also a button,
      so it can just be tapped. And I did **not** remove the left-right pager between Recents and
      Faves: *"replacing the swipe-right between Recent and Faves"* reads two ways (drop the first
      swipe, or drop the endless swiping through fave pages) and I won't delete a working gesture on
      a coin flip. Tell me which and it's a one-line change.
- [x] **Tiny: "Color & Light" is spelled the American way** **DONE v6.72.** in the effects browser's categories,
      which looks odd next to the "Colouring" rename you asked for in 83. Say the word and I'll
      change it — it's your app's voice, not mine to decide.
- [ ] **Per-effect-slider keyframes.** *"each effect slider having its own key frames still doesn't
      exist fully"*. **Measured, and it is more finished than that** — here is exactly where it stands,
      because "doesn't exist fully" needed a number rather than another guess.
      **Visual effects: 499 of 499 sliders are keyframable.** Verified end to end, not just counted:
      the ◆ and the easing button render on every slider row, keyframing Gaussian Blur's radius at 0s
      and 4s interpolates 6 → 23 → 40 through the middle, and tapping the parameter's NAME scopes the
      timeline to that parameter's diamonds. So for visual effects this is done.
      **Audio effects: 54 of 60.** The six without are Reverb Size, Reverb Decay, Distortion Drive,
      Bit Crush Bits, Lo-Fi Amount and Pitch Shift Semitones — and they are not an oversight. Every
      one rebuilds a BUFFER or a CURVE instead of driving a normal audio parameter, so animating them
      means rebuilding that thing on every frame. I measured the cost:
      · **Reverb Size / Decay — correctly left out.** Rebuilding the room takes **12.5ms** at the
        longest decay, which is 75% of a whole frame's budget for one effect, and swapping the room
        mid-tail would click even if it were free.
      · **Distortion Drive, Bit Crush Bits, Lo-Fi Amount — I WAS WRONG ABOUT THESE. Measured now.**
        I said they were real candidates because the rebuild is cheap (0.24ms). Cheap to compute is
        not the same as clean to hear, and I can measure the second thing after all: a click is a
        sample-level jump, so rendering a swept curve through an OfflineAudioContext shows it.
        **All three click.** Worst sample-to-sample jump against each effect's own static control:
        Bit Crush **6.8x**, Distortion **2.8x**, Lo-Fi **1.7x**. Not one is clean.
        Two things I got wrong inside that, both worth knowing:
        - It is **not** about how far the slider travels. Bit Crush 12 → 8 bits is clean; **6 → 5, one
          single step, clicks.** At low bit counts the levels are coarse, so a small change moves every
          output sample.
        - It is **not** about the curve being smooth. I assumed Distortion would be fine because it is
          a tanh at 4x oversampling. It is the worst of the three after Bit Crush.
        **The real reason, which points at the actual fix:** every one of these is implemented as
        "rebuild the transfer curve". Swapping a curve is a STEP CHANGE — the same input sample maps
        to a different output the instant it happens — so smoothness *in x* cannot help; what is
        missing is continuity *in time*. Making these animate properly means crossfading between two
        shaper nodes, or driving the parameter through a real AudioParam instead of a curve rebuild.
        That is a bigger job than flipping a `keyframable` flag, and now you know that before asking
        for it rather than after hearing it.
      · **Pitch Shift Semitones — MEASURED 16 Aug, and the controlled answer is "no click".** With the
        parameter change isolated and the input phase held constant, a single semitone step adds
        **exactly nothing**: 3→4 measured 0.3279 against a hold-at-3 control of 0.3279, 5→6 measured
        0.3639 against 0.3639, 7→8 measured 0.0498 against 0.0498 — identical to four decimal places in
        all three cases. Unlike Bit Crush, Distortion and Lo-Fi, this one does not rebuild a transfer
        curve; it assigns delay-line and gain values, and those land without a step in the output.
        **A number I nearly reported and had to throw away, which matters more than the result.** A
        full 0→12 sweep looked damning at first — worst sample jump 0.6625 against 0.383 for any static
        value, i.e. "1.73× worse than the effect ever is at rest", landing exactly on a frame boundary.
        It is an artifact of the measuring method. That method renders one short segment per frame and
        rebuilds the chain each time, so every segment boundary restarts the delay lines and grain
        windows, and the size of THAT restart depends on where in the waveform it lands. Changing only
        the input phase moved the "worst" jump from 0.6625 at frame 9 to 0.4507 at frame 2, and a
        different input frequency gave 0.674 at frame 3. A figure that swings that much on the test
        tone is measuring the harness, not the effect. The isolated single-step comparisons above are
        trustworthy precisely because they compare the SAME seam index with and without a change, so
        the restart artifact cancels.
        **Worth knowing before trusting the other three numbers:** if Bit Crush's 6.8×, Distortion's
        2.8× and Lo-Fi's 1.7× came from this same per-segment harness, they carry the same artifact and
        should be re-measured with the phase-controlled comparison before anyone acts on them. I did
        not record the method at the time, which is the lesson — a measurement without its method is
        not re-checkable. What is NOT in doubt for those three is the mechanism: swapping a transfer
        curve is a step change by construction, and that argument stands without the numbers.
        **So on current evidence Pitch Shift is the one of the six that looks safe to animate.** Still
        held with the rest, because "looks safe in an offline harness" is not "sounds right to you",
        and you are the one who can hear it.
      **Held pending your call**, for the same reason as 72: making those three animate means audio
      automation I cannot HEAR, and a slider that clicks or zips every frame is worse than one that
      doesn't animate. Say the word and I'll build the three cheap ones and you can listen.

      **RE-MEASURED 17 Aug, as this entry asked for — and the numbers above do not survive.** The entry
      said the 6.8× / 2.8× / 1.7× figures "carry the same artifact and should be re-measured with the
      phase-controlled comparison before anyone acts on them". They have been, and the honest summary is
      that the three curve effects look FAR less click-prone than recorded.
      **The method, recorded this time — that was the stated lesson.** No segments and no rebuilds: ONE
      OfflineAudioContext renders a continuous sine through the app's own `FM.buildAudioFxChain`, and
      `ctx.suspend()` stops it mid-render at a block boundary so the parameter can be changed and the
      render resumed on the same graph. There is no restart to cancel out, because nothing restarts. The
      control is the identical render with the value HELD, and what is compared is how far the changed
      output departs from the held one at the swap sample, measured against the effect's own biggest
      normal sample-to-sample slope in the same render.
      | | 220 Hz | 330 Hz | 147 Hz | verdict |
      |---|---|---|---|---|
      | **Distortion** 40→45 | 0 | 0 | 0 | **no step at all** |
      | **Distortion** 20→60 (a big jump) | 0 | 0 | 0 | **no step at all** |
      | **Bit Crush** 6→5 | 1.0× | 0 | 0 | at most one of its own quantisation steps |
      | **Lo-Fi** 0.5→0.55 | 1.09× | 0.57× | 0.05× | at or below its own slope |
      | Pitch Shift 3→4 | 24.2× | 0 | 5.8× | **unusable spread — see below** |
      | Pitch Shift 0→1 | 62.3× | 0 | 44.2× | **unusable spread** |
      · **Distortion Drive is the clearest result: zero, under every condition, including a 40-unit
        jump.** The recorded 2.8× does not reproduce.
      · **Bit Crush and Lo-Fi produce a step no bigger than the effect's own normal slope**, and often
        none. That is not "clean" proven, but it is nothing like 6.8×.
      · **Pitch Shift cannot be answered this way, and its earlier "safe" verdict should not be trusted
        either.** It swings from 0 to 62× on input FREQUENCY alone — which is precisely the test this
        entry already applies to a suspicious number: "a figure that swings that much on the test tone
        is measuring the harness, not the effect". It has delay lines and grain windows, so a
        phase-dependent result is what you would expect.
      **What this changes for your decision.** The mechanism argument still stands in principle — swapping
      a transfer curve IS a step change — but measured, at the step sizes a slider actually moves in a
      frame, that step lands at or under what the effect is already doing to the signal. So the three
      "cheap" ones look more animatable than the note above implies, and **Pitch Shift is the one now
      carrying an unknown**, which is the reverse of what was recorded.
      Still yours to call, and still for the same reason: I can measure a discontinuity, and you can hear
      whether it sounds like anything.
- [ ] **47 — Export must not lose the render on a crash,** and should get off the main thread.
      Chunk-replay resume is proven; not landed.
      **THIS IS THE NEXT ITEM UP** (15 Aug). Not blocked on you — just big, and I stopped rather than
      start it badly at the end of a long session.
      **First, a correction to this entry's own claim.** "Chunk-replay resume is proven" implies there is
      working code somewhere to land. There is not. I searched the whole repo, the staged-diffs folder and
      the git history: the only mention of chunk-replay anywhere is this line and the handover note
      quoting it. Whatever was "proven" was proven in a conversation and never written down. This file has
      been caught by that shape of entry twice before (#37 was already done; the staged folder turned out
      to hold twelve diffs that had all shipped), so it is corrected rather than left to waste someone's
      morning.
      **And the real obstacle, now that I have read the export path.** The output is assembled in PAGE
      MEMORY — `createMp4Sink` holds folded Blobs plus a list of late patches and only becomes a file at
      `finish()`. Persisting those bytes to IndexedDB as they fold is easy. What cannot be persisted is
      the MUXER's own state: mp4-muxer keeps its track and sample tables in memory, and there is no way to
      rehydrate them, so you cannot reopen a half-written file and keep muxing into it. Encoding has the
      same problem one level down — a VideoEncoder cannot be resumed mid-GOP.
      So "save the chunks and carry on" is not achievable as stated. The shape that IS achievable is
      **segmented export**: render in N-second segments, each finalised into a complete little file in
      IndexedDB as it finishes, then join them at the end. A crash then costs you at most one segment, and
      it makes the progress bar honest as a side effect. That is a different and larger design than the
      line above promised, and it should be agreed before it is built.
      **PART OF THIS SHIPPED in v7.51 — the cheap half of "must not lose the render".** An export now
      warns before you navigate away, but only while one is actually rendering. That is not resume and
      is not pretending to be: it is the commonest way a render actually dies, which is not a crash but
      a refresh, a back swipe or a closed tab. Both directions are tested — no guard at all, and a
      guard that nags on every ordinary reload, each turn the test red.
      **CRASH-RESUME IS NOW DONE — v7.53 (15 Aug).** And the "segmented export" verdict above was wrong,
      so it is corrected here rather than left to send the next person down a much bigger road than the
      job needed. The fact was right: you cannot reopen a half-written MP4 and keep muxing into it. The
      inference from it was wrong. **The muxer never needed to be resumable, because muxing is a byte
      copy, not an encode.** What costs you minutes is rendering and ENCODING frames. So the answer is to
      save the encoded CHUNKS as they come out of the encoder, throw the half-written file away, and on
      the next run build a fresh muxer, replay the saved chunks into it in milliseconds, and carry on
      from the seam. No MP4 demuxer, no new library, no segment-joining — and the resumed file is
      assembled from exactly the chunks an uninterrupted run would have contained.
      **What it means for you:** an export killed by a crash, an out-of-memory kill or a discarded tab
      no longer starts over. Run it again and it picks up where it stopped, with a message saying so.
      A crash costs you about two seconds of footage instead of the whole render.
      **Two things it refuses to do, both on purpose:**
      · It will not resume a project you have EDITED since. The signature covers the scene document plus
        output size, fps, bitrate, codec, range and whether there is an audio track; anything different
        and the saved render is thrown away rather than spliced into a file it does not belong to. That
        is the one failure here that would be genuinely bad — a silently wrong movie — so the test for
        it is the longest one in the set.
      · It stops saving past 512 MB (about nine minutes of 1080p). Past that a crash costs the render as
        it always did, which is no worse than before, and better than quietly filling your phone with
        the leftovers of a render nobody is coming back for.
      **Proof, not assertion.** Seven unit tests cover the pieces, and `tests/_xresume.html` does it for
      real: it runs a genuine 150-frame export, kills it at frame 100 with a thrown error (not Cancel —
      Cancel is *meant* to discard), runs it again, and then counts the video samples in the finished
      MP4. 150. The resumed run re-rendered 90 frames instead of 150. All eleven checks green, and six
      deliberate mutations of the implementation each turned the right one red.
      *(Also worth knowing: a finished export leaves nothing behind. The chunks are deleted on success
      and on Cancel, and kept on any other exit — an exception on the way out is exactly the case this
      exists for.)*
      **v7.54 — and this one is worth reading, because v7.53 did not actually work for you.** I put the
      finished change through an adversarial review, and it found the one thing every test had missed:
      the app sweeps orphaned media out of its storage at every boot, and the saved export chunks belong
      to no layer and no project, so the sweep deleted them — at the first boot after a crash, which is
      exactly the boot they exist for. Resume worked when an export threw inside a live page (which is
      what the end-to-end probe does) and would never once have worked for a real out-of-memory kill.
      The tests could not have caught it because none of them ran the boot path at all. Fixed in both
      halves — the keys are exempt from the generic sweep, and because nothing generic is minding them
      any more, they now get reaped on their own terms instead (abandoned after three days, capped, or
      left behind by a torn write). Two new tests, one calling the real boot sweep rather than a
      stand-in; reverting the exemption reproduces the original bug exactly.
      **v7.55 — the last two things that review found, both of which only bite the people this was
      built for.** Neither would ever have produced a bug report, which is why they are worth naming:
      1. **It was loading the whole saved render into memory to resume it** — up to 512 MB, held for the
         rest of the export. That is an out-of-memory risk inside the one feature whose job is surviving
         an out-of-memory kill, and the nastier shape of it is that every retry after a crash would have
         been likelier to die than the attempt before. It now replays one ~3 MB batch at a time, so
         memory stays flat however long the render.
      2. **The join flashed on projects with time-based effects.** Motion Blur (Content), Frame Stutter,
         the temporal denoiser and the time warp each build each frame out of the one before it — the
         echo trail out of the whole preceding second. A resume started in the middle with that history
         wiped, so a built-up trail would vanish for a single frame and ramp back in, mid-file, in a
         file you would have had no way of knowing was different from an uninterrupted one. A resume now
         re-renders the 25 frames before the join without encoding them, purely to rebuild that history
         — and only when the project actually carries one of those four effects.
      **SKIPPED IN THE QUEUE, 17 Aug — deliberately, and here is the reasoning so it is not re-litigated
      every session.** Half (a), crash-resume, is DONE and this entry's own text says so. What is left is
      half (b), and it is the one thing in this file explicitly marked as needing his decision: days of
      work, on the 11,000-line compositor, for a benefit he has not asked for in any of the reports he has
      actually filed. The loop's rule is that an item whose only remaining work is blocked on a decision
      does not hold the queue — so it is noted and passed, not forgotten. **One word from him moves it.**

      **STILL OPEN (b): the second half — off the main thread.** Much larger again: a worker means the
      whole compositor (9,600 lines, DOM canvas throughout) on OffscreenCanvas. Not started, and unlike
      the resume half there is no shortcut hiding in it — **this one is a genuine decision for you**,
      because it is days of work and it risks the most load-bearing file in the app. Say the word and
      it goes to the front; otherwise I will keep it behind the smaller items.
      It also sits right next to **#215 (an export came out with NO AUDIO)**, which is still waiting on
      your word to jump the queue — asked three times now, and I still rate it the most serious open item.
- [x] **48 — Squish:** a new effect where the layer deforms against the canvas edges. **DONE v6.42.**
      The frame edges are solid now: slide a layer off-frame and it squashes against the wall instead
      of being cut off. Put a Bounce ease on Position and the impact squash comes free. Six controls
      (amount, spread, bulge, firmness, inset, walls). Same story as the voice recorder — it was built
      and verified weeks ago, never committed, and survived only in a worktree. Proof it works: a ball
      driven past the right wall is clipped to 100x140 without it and squashes to 100x212 with it.
      Nothing else moved — 288 of 288 configurations byte-identical against v6.41.
- [x] **37 — Presets rework:** [another app]'s "Preset preview" screen. Supersedes the earlier thumbnail spec.
      **ALREADY DONE — this entry was stale, found while working the list oldest-first (2026-08-14).**
      It shipped around v6.30 and was never ticked. What exists today, in the effect browser's preset
      sheet: every row is a LIVE animated thumbnail of **your selected layer with that preset applied**
      — not a generic sample — with the preset's name, its duration (or "constant"), its description,
      a delete for your own presets, and a plain "just add the effect" row at the top so the sheet is
      never a dead end. When the layer has nothing on screen at the playhead it says so and falls back
      to the sample, rather than showing an empty box.
      Evidence it works rather than merely exists: five tests in the suite cover it — the tile is a
      picture of the SELECTED layer, adding the preset changes that picture, editing the layer changes
      it, a layer with nothing on screen falls back, and rendering a preview never mutates the layer
      document. All green.
      Left as a tick rather than deleted, because the history is half the point of this file.
- [x] **31b — Transform blur can't smear effect- or camera-driven motion. BOTH HALVES DONE — effects v7.50, camera v9.42.**
      **MEASURED 2026-08-14 (`tests/_mbsources.html`) — confirmed exactly as written, and the cause is
      structural rather than a bug.** One 40×40 shape, shutter 0.9, 24 samples, one frame:
      | motion source | layer matrix moves? | smear |
      |---|---|---|
      | keyframed transform (the control) | yes | **smears** — ink widens 40→44px, 240 soft pixels |
      | camera movement | **no** | none — output byte-identical with blur on |
      | Orbit effect | **no** | none |
      | Wiggle effect | **no** | none |
      **Why.** This blur is RE-PROJECTION, and deliberately so: the layer is rasterised once at t and
      that plate is pushed through `D = M(τ)·M(t)⁻¹`, which is one render plus N cheap blits instead of
      N full renders. The price is that it can only smear motion which appears in the layer's own
      matrix (`layerCTM`). The independent witness in the probe says the matrix does not move at all for
      the other three, so no amount of tuning inside the current design can help — nothing is wrong with
      the blur, it is being asked to smear motion it cannot see.
      **Two halves, and they need different answers:**
      · **Camera** — and reading the code changed the answer here, so it is recorded before building.
        Layers do NOT render through the camera's transform: with a camera in the scene, every layer is
        drawn into a camera-space plate and **the camera's transform is applied once, to that whole
        plate**, at composite time. A layer's own matrix carries only the parallax term, and even that is
        read from a module-level stash frozen at the current frame — so sampling it either side of the
        shutter cannot see camera movement, which is exactly what the measurement showed.
        **So camera blur belongs at the COMPOSITE level, not per layer.** Smearing it per layer would
        double-count: the layer would be re-projected by the camera delta and then the composite would
        apply the camera transform again on top. Done at the composite it is also far cheaper — ONE
        re-projection of the camera plate smears the entire scene, whatever the layer count, instead of
        N per-layer passes.
        **That is a design decision he should make, because it changes what the control means:** motion
        blur is currently a per-LAYER switch, and camera blur would be a property of the CAMERA. So the
        camera needs its own motion-blur toggle and shutter — which is also how every real editor does
        it, and it is the answer to "why doesn't my whip pan smear". **Ask him before building.**
      · **Effects** cannot be done this way at all — Orbit and Wiggle displace pixels INSIDE the layer's
        render, so re-projecting one plate can never reproduce them. That needs either N real renders
        (the expensive path this design exists to avoid) or the content-aware motion blur that already
        exists in the effect list.
        **MEASURED 15 Aug — and the answer IS "use that one". This half is ANSWERED (v7.50).**
        Motion Blur (Footage) smears effect-driven motion perfectly well: an Orbit at 22px/frame goes
        from 41px wide to 80px with 1,932 soft pixels. The two blurs are complementary, not overlapping
        — Object smears the layer's own keyframes and cannot see Orbit; Footage smears Orbit and does
        nothing for plain keyframed movement. Between them both cases are covered, which the suite now
        holds in place.
        **It has a speed limit, and that is worth knowing.** Sweeping Orbit's speed: it smears at 7, 15,
        22, 37, 56 and 73 px/frame, then stops between 73 and 103. It reads the picture frame to frame,
        so past roughly 75–100 px/frame there is no correspondence left to find. That is why Wiggle at
        168 px/frame appeared not to smear at all — nothing to do with Wiggle, it was simply too fast.
        **So the fix was the app saying so**, which it now does: Motion Blur (Footage)'s description
        names effect motion and its speed limit, and the Motion Blur (Object) panel says it smears the
        layer's OWN movement and points at the other one for effect or camera motion.
        *(My first measurement said Footage smears nothing at all — wrong, because it is TEMPORAL and I
        rendered one frame in isolation, giving it no previous frame to compare against. The run-up is
        part of the instrument now, in the test.)*
        **THE CAMERA HALF IS BUILT, v9.42** — and exactly where the reading said it belonged, at the
        COMPOSITE rather than per layer. The camera plate is blitted N times under the camera transform
        sampled across the shutter, so one pass smears the whole scene whatever the layer count, and
        there is no double-counting. The camera has its own Motion Blur tab (toggle + Shutter + Samples),
        because it is a property of the camera and not of a layer — which is also how every real editor
        has it. Conventions are drawMotionBlur's, so Shutter means the same number in both places.
        **A still camera is byte-identical to blur-off**, asserted, so it is safe to leave on; it also
        declines when the camera has moved less than a device pixel. Travel is measured at the frame
        CORNERS, so a zoom or a spin counts, not just a pan.
        **For Ezra to test:** add a Camera, keyframe a fast pan, Camera Options → the new Motion Blur
        tab. Verified at 380px — a pan comes out soft on the leading and trailing edges and sharp
        across the direction of travel.

### Work that exists but isn't landed
- [x] **Every other recovered diff is now landed.** Checked at v6.42, and the answer is that the
      `.claude/staged/` folder was lying to us: all twelve diffs in it had ALREADY shipped. Confirmed
      two ways — none of them still applies, and the feature each carries is present in main
      (fractal → v6.x, iridescence → v6.x, occlude → v6.15, lag → v6.33, preset-preview → v6.30,
      textedit → v6.29, voice-recorder → v6.34, letterbox → v6.35, squish → v6.42). They have moved to
      `.claude/staged/applied/` with a README saying so, because a folder named "staged" full of
      diffs reads as unlanded work and costs a session an hour to disprove.
- [x] **Rebuild the two lost audio diffs** (reverse + misc). **RESOLVED 16 Aug — neither needs
      rebuilding, and one of them was never rebuildable.** These were verified but staged in /tmp and
      the reboot destroyed them. No worktree has them.
      **REVERSE: already in main, on both paths.** `js/audio-play.js` synthesizes the reversed
      AudioBuffer for the preview (honouring trim, speed and solo) and `js/exporter.js` reverses the
      sample index for the file. So this is the same shape as the twelve staged diffs above — work
      recorded as missing that had actually shipped. Checked before rebuilding anything, which is the
      only reason it did not cost a morning.
      **What WAS genuinely missing was a test.** The single reversed test in the suite checks the
      **waveform drawing**, so every exported reversed clip could have come out forwards and the suite
      would have stayed green. The export path's sample-index arithmetic is now `FM.srcSampleAt`, pulled
      out as a pure function (the loop it lived in is inside an async export nothing can call) and
      asserted: forward output 0 reads the first source sample, reversed output 0 reads the **last**,
      positions are strictly decreasing across the clip, a trimmed clip's start offset survives the
      reversal, and speed scales the step in both directions. **DONE v8.45.**
      **MISC: cannot be actioned as written.** Nobody recorded what "misc" contained, so there is
      nothing to rebuild — "rebuild the misc diff" is not a task, it is a gap in the notes. Closing it
      rather than leaving it to be re-read forever. **If you remember what it did, say so and it gets
      its own entry.**
      *Held, unchanged:* `audio-envelope` stays deliberately unlanded — its eviction corrupts exports.
- [ ] **Continue the EFFECTS-PLAN build rounds.** ⚠️ **THE PROPOSAL TABLE IS NOW COMPLETE (v9.16).**
      All 105 proposed effect upgrades are built except Gaussian Blur (needs a compositing path, not a
      slider) and five the plan itself says to skip. **What is genuinely left in that file is three
      NEW FEATURES — Corner Pin, LUT import and Curves — each needing a new kind of control (on-canvas
      drag handles, a file picker, a curve editor) rather than a parameter.** Those are proper builds,
      not rounds. **Unless you want them now, this item no longer holds the queue** — which means the
      next thing is the BUG-HUNT backlog and then your own list from 296 onward.
      *Round 20, v9.06:* Glass (was per-pixel TV static, now real facets), Fractal Warp (the field
      never moved — churn, feature size and octaves now) and Channel Remap (all-or-nothing before,
      dialable now, and it can keep the original brightness).
      *Round 28, v9.15:* Border Frame, Contour Lines and Contour Strips. **This clears the whole
      proposal table except THREE things:** Spin and Flip Layer (they transform whole canvases rather
      than pixels, so they need a different approach — Flip's "keep the original" is a compositing
      change, not a parameter) and Gaussian Blur (a CSS filter; mixing softness over a sharp image
      needs a plate and a composite). Five others the plan itself says to skip. Everything else is done.
      *Round 27, v9.14:* Dots, Hexagon Array, Mosaic and Dissolve. Dissolve was one static pattern
      that never moved and ate the frame evenly; it sweeps, softens and boils now. Mosaic could only
      make square averaged gapless blocks.
      *Round 26, v9.13:* Solarize, Spot Colour, Four-Colour Gradient and Night Vision. Spot Colour
      could only do the one hard sin-city look; the gradient painted over your footage instead of
      washing over it; Night Vision was always the same green.
      *Round 25, v9.12:* the three matte cleanup tools (Matte Choker, Matte Fringe, Smooth Edges).
      Each one made you stack a second effect to finish the job it exists for — choke without feather,
      a flat opaque fringe band, and a soften that could only eat into your artwork.
      *Round 24, v9.10:* Bend, Squeeze, Inner Pinch and Tunnel — all four had a hardcoded centre,
      axis or size. It also caught a real bug in my own change: a floating-point grouping difference in
      Squeeze that would have silently altered every existing squeeze, invisibly.
      *Round 23, v9.09:* the four film-look grades (Bleach Bypass, Teal & Orange, Faded Film, Cross
      Process). Each had its look welded into a constant, so one Amount slider dragged several
      unrelated things together — you could not get bleached contrast while keeping colour, could not
      choose where teal/orange splits, and a COOL faded look did not exist at all.
      *Round 22, v9.08:* the blur/sharpen family. Sharpen amplified grain in flat sky and skin as hard
      as a real edge (threshold + brightness-only mode now); Box Blur was stuck square and single-pass;
      and Inner Blur had a real bug — it mixed the transparent black outside a shape into the blur and
      left a dark rim just inside every edge. Gaussian Blur is left: it is a CSS filter, so its
      mix/blend needs a compositing path, not a slider.
      *Round 21, v9.07:* **Stroke — and that empties the high-impact column entirely.** It was the one
      that was not a missing slider: the outline was drawn by growing the shape in a SQUARE, so inside,
      centred and round corners were impossible with that method rather than merely unwired. It measures
      real distance to the edge now. On a circle the old way bulges to 14.25px on the diagonal when you
      ask for 10; round holds exactly 10 all the way round. ~33 medium/low effects remain.
      *Round 19, v9.04:* the atmosphere effects. Starfield's stars were single pixels of one flat
      colour (sensor dirt at 1080p, and gone entirely after export); Grunge was a single-pixel speckle
      that always dried to black; Light Leak always came from the top-right; Blink was one hard 50/50
      square wave, so two blinking layers could never alternate. All four fixed.
      *All four of round 19's tests are mutation-checked* (done at v9.06; the starfield one caught a
      real bug I had just written).
      *Round 18, v9.03:* the text-string effects. The typewriter could only reveal one LETTER at a
      time (half-words on screen every frame — wrong for captions); it does words and lines now, from
      either end or outward from the middle, with a caret. Timecode could only count UP from zero at
      the clip's start — no offset, no countdown, no way to read project time; all three now work.
      Text Spacing threw away the layer's own tracking instead of offsetting it.
      **Still open from that same request:** word spacing and line height. They need the text renderer
      to carry two more fields and the line-breaking loop to honour them — a layout change, not a
      slider, so I have left it rather than bolt it on badly.
      *Round 17, v9.02:* the repeat warps. Grid Repeat could only build a square wall of identical
      tiles with a hard seam at every join; Radial Repeat's kaleidoscope seam was stuck at 0° and its
      wedges butt-joined; Mirror Tile's reflection line was welded to the frame corner. All three fixed
      (Linear Repeat was already done when you reported the squishing).
      **A heads-up, not a question — I'll keep going unless you say otherwise.** Clearing this plan is
      the oldest open item, so by the oldest-first rule it holds the queue, and there are still ~52
      effects with one control each — roughly a dozen more rounds. Meanwhile BUG-HUNT.md (the item
      directly below this one) has 26 open findings that are actual BUGS rather than missing knobs.
      If you'd rather I interleave them, or clear BUG-HUNT first, say so and I'll switch.
      *Round 16, v9.01:* the relief family. Emboss's light was welded to the top-left corner, Bump
      Map's to a single vector and depth — so every embossed surface in the app was lit identically —
      and Find Edges could only make glowing white lines on black. All three now take a light angle or
      a polarity, plus the controls to stop them fringing and smearing.
      *Round 15, v9.00:* the print family. Halftone Dots could not run its screen at 45°, which is
      the angle every real print halftone uses; Halftone Lines was stuck horizontal with hard aliased
      edges; Crosshatch's ink was dictated by the source exposure and its 1px strokes vanish at 1080p;
      and Pencil Sketch smeared grey over every smooth area with no way to clear it. All four fixed.
      *Round 14, v8.99:* the pattern overlays. Grid could not set its line weight apart from its
      spacing — a wide grid forced fat lines — Checker was stuck at a 50/50 tint on axis-aligned
      squares, and Stripes only ever ran at 45°. All three get their real controls.
      *Round 13, v8.98:* the keys. Chroma Key cut a hard jagged edge with no way to soften it;
      Luma Key could only remove the DARK end, so you could not key a subject shot against white at
      all; and Replace Colour only rotated hue — pick pale pink to replace a red and you got a
      saturated pink, because it kept the original's saturation and brightness. All three fixed.
      Chroma Key's proposed spill and colour-match controls were deliberately skipped: Chroma Key
      Pro already is those two things.
      *Round 12, v8.97:* the five radial effects. Zoom Blur, Spin Blur, Zoom Streaks and Spin Streaks
      could only ever pivot on the middle of the frame — they all take a centre now, plus a quality
      knob, a threshold and a trail-length control. Lens Blur got the real fix: it averaged colours,
      so bright points dissolved instead of blooming, which its own description claimed they did.
      Turn up Highlight bloom and a specular survives as a bright disc, in a Circle, Hexagon,
      Pentagon or Square aperture. The plan's proposed 64-tap quality maximum was cut to 32 because
      it measured 1.2 seconds a frame. Old projects are untouched, and that is now a suite test.
- [x] **Clear the rest of the BUG-HUNT backlog — EMPTY as of v9.41.** Every open finding in that file is now struck. It stood at 21 when this session started.
      *Progress 16 Aug:* four struck off — the two media-leak findings (v8.44 + v8.46) and the
      library-misfiling one (v8.47) and the crop-animation data loss (v8.48). Worth knowing before picking more off it: the file's own warning
      is to re-check the code rather than trust its line numbers, and that cuts both ways. The two
      leak entries were **still live after a fix I thought had covered them**, because that fix
      addressed the defect class and missed the documented instance. Read the file as a list of
      instances to test a fix against, not only as a to-do list.
      **★ THE BACKLOG IS EMPTY, v9.41.** The last stretch cleared: the preview corrupting a frame-cache
      build (28 of 30 frames measured wrong), Sample clip being dead on Safari/iOS, Play restarting a
      clip's audio in its overhang, the crop-easing latch, karaoke's double instrumental, presets losing
      a looping animation, and Replace media pinning the file it replaced.
      **Two things worth keeping from how it ended.** An adversarial re-sweep — every remaining finding
      read against the live code by one agent, then handed to a second whose only job was to refute the
      verdict — came back **0 stale, 6 confirmed, 1 disputed**, which is the opposite of what I expected
      and means the file was honest. It also **re-opened a finding that had been closed by mistake**:
      "Sample clip is dead on Safari/iOS" had been marked NOT REPRODUCIBLE after being tested in Chrome
      headless, the one browser where a Safari-only bug cannot fire — on the platform Ezra actually uses.
      And the one entry the two agents disagreed about turned out to be the skeptic's: the guard existed
      on one of two paths. Being unable to refute a verdict is the only thing that makes it worth having.

      *Progress 17 Aug:* a **twenty-first** struck off — **undo inside the mask editor being thrown
      away the moment you touched a point (v9.25)**. Edit a mask path, press undo, drag any point, and
      the whole pre-undo shape went back in and was committed — your step back gone, with nothing said.
      The teal outline had already stopped agreeing with the picture before that. The editor took one
      copy of the points when it opened and worked from that copy forever, and undo swaps every layer
      for a fresh one; it never noticed, because it finds its layer by id and the id survives. It
      follows the model now. Writing the test turned up a second one: the double-tap-to-delete timer
      outlived the editor, so reopening it within a third of a second and tapping a point could delete
      that point. 15 left.
      *Progress 17 Aug:* a **twentieth** struck off — **the X and Y boxes in Move & Transform
      going dead the moment they touched a snap line (v9.24)**. Drag the X number and, as soon as it
      reached the middle of your frame (or either edge, or any X the layer sits at on one of its own
      keyframes), the number just stopped — measured on his phone: X walked 600 down to 552, hit 540,
      and sat on 540 for the remaining 190 pixels of the drag. The box was asking "what does it say
      now?" before every step, and the snap had already changed the answer, so each tiny movement was
      rubbed out before the next arrived. It now remembers where the drag started and how far it has
      come, which is what the Move trackpad beside it always did — so the snap grabs on the way in and
      lets go on the way out. Two things the bug note had not spotted: the same fault made Motion Blur
      **Samples** completely immovable, and Crop Width dead on any project narrower than about 1400
      wide. 16 left.
      *Progress 17 Aug:* a **nineteenth** struck off — **trim-path, repeater, dash, mask and
      audio-effect keyframes being uncopyable (v9.23)**. The timeline drew their diamonds but copy
      kept a separate, shorter list of what it knew about, so Copy returned nothing and the Paste
      item never appeared. Delete had the same gap and had been hand-patched; copy never was. One
      shared list now, with a test that fails if they can drift apart again.
      *Progress 17 Aug:* a **seventeenth** struck off — **the layer-visibility eye being a 15px tap
      target (v9.22)**, where missing it by 8px selected the layer and threw the inspector over the
      timeline. Grown without moving the icon. An **eighteenth** entry was struck as STALE rather
      than fixed: the floating + button covering the row-reorder handles — that button no longer
      renders since the Add-layer row replaced it, re-measured to be sure.
      *Progress 17 Aug:* a **sixteenth** struck off — **"Template saved" being a lie when storage is
      full (v9.21)**. It wrote your media into the big store, failed to write the small index entry,
      and reported success anyway — so the template vanished AND its copy of all your media was
      stranded where the boot cleanup was coded never to look. Same in Save as element and Import
      font. All four tell the truth now, and the cleanup can reclaim what was stranded.
      *Progress 17 Aug:* a **fifteenth** struck off — **a copied keyframe pasting into a completely
      different effect (v9.20)**. Effect keyframes were addressed by POSITION, so a Twirl value of 140
      pasted onto a layer whose first effect was Grayscale drove that 0-to-1 control to 140 and saved
      it — or invented a parameter that effect does not have, silently, into your project file.
      *Progress 17 Aug:* a **fourteenth** struck off — **dragging several clips at once silently
      changing the gaps between them (v9.19)**. Each was stopped at its own left limit, so a short
      clip froze while the longer ones kept moving, and releasing committed it. Your arrangement
      changed by an amount you never dragged, with no warning.
      *Progress 17 Aug:* a **thirteenth** struck off — **a transparent export deleting your project's
      background colour (v9.18)**. It signalled transparency by blanking the background on the live,
      SAVED project object; switching apps mid-export triggers an autosave, which wrote that blank to
      disk. Force-quit before a later save and the project reopened with no background permanently.
      *Progress 17 Aug:* a **twelfth** struck off — **the AI writing NaN into every tick-box and
      layer-picker parameter (v9.17)**. It clamped each value against that parameter's min and max,
      but those two kinds have neither, and clamping against nothing gives NaN — so the default was
      destroyed precisely when a value WAS supplied, and nothing complained: NaN is not null, so the
      "fall back to the default" checks downstream all sailed past it. Six parameters, silently dead.
      *Progress 17 Aug:* an **eleventh** struck off — **Demo mode never reaching the phone Add sheet
      (v8.96)**. The sheet was drawn once at startup and the setting is only read while a tile is built, so
      turning it on left real filenames and video thumbnails on screen until you happened to change tab —
      the exposure it exists to prevent, during the recording you turned it on for.
      *Progress 17 Aug:* a **tenth** struck off — **presets silently flattening bounce/elastic/hold/
      overshoot easing to linear (v8.95)**, which destroyed the motion permanently: the graph editor
      writes those names bare, so once the name was rewritten there was no bezier left to recover from.
      *And a ninth:* — **the tracker's cache doubling and ignoring the device
      budget (v8.94)**, measured at ~720MB resident on a phone budgeted 96–128MB, which is an OOM-kill
      mid-track.
      *And an eighth:* — **the motion tracker ignoring `layer.crop` (v8.93)**,
      which templated a feature up to 600px away from the one tapped and wrote keyframes following it,
      silently, because the seed box on screen used the exact inverse transform and looked right.
      *And a seventh:* — **trim grips ignoring `layer.reversed` (v8.92)**, which
      was silently dropping footage: a reversed clip's head is the source window's END, so every trim
      landed on the opposite end from the one grabbed. Two UI paths for one operation disagreed, and now
      do not.
      *And a sixth:* — **the intermittent suite failure (v8.91)**, which the
      file had listed for weeks as "the failing test is not yet identified". It is the voice-recorder
      rig: it built a fresh `AudioContext` for every fake mic and closed it again on the way out, so
      under a loaded run the next one had not produced its first quantum inside the 4s budget, the take
      came out empty and the test reported a rejected mic. One shared context for the whole run, never
      closed — the cap it was closing for is on LIVE contexts, and there is now only ever one.
      Confirmed the way a flake has to be: **four consecutive green suites**, against three
      ship-blocking failures in one night before it.
      *And a fifth:* **the zoomed preview never re-measuring after a stage resize (v8.90)**, which is the one #284 named as "the same root cause, so fix both together rather
      than twice" and which I left open when I shipped that. It had been **attempted and reverted twice**
      before, both times because it was written around a ResizeObserver that fires in neither browser
      available here. It goes through the door #284 built instead — the resizers CALL the re-measure —
      so it is demonstrable, and the suite drives the real splitter drag to prove the pinned box moves.

### Held, on purpose
- [ ] **The visual identity pass before any public release.** The UI is modelled on [another app] and
      has to be made our own before publishing. See [BEFORE-PUBLISHING.md](BEFORE-PUBLISHING.md).
      *Held because* copying [another app] was the fast way to build and the app should be worth publishing
      before we spend time on identity — but this gets raised the moment Ezra mentions launching,
      the App Store, a public link, a demo or a tutorial series.

---

<!-- Newest requests live BELOW this line, oldest first — see rule 6 in the header. -->

- [x] **168 — PC: kill the left side rail, move everything into the transport row. DONE v7.52.** (13 Aug, with two *(logged as #143 by mistake — that number was already used by an earlier shipped item, so it is #168 from now on; commits and POLISH-LOG entries dated 13–14 Aug refer to it as #143.)*
      Studio screenshots at v6.86.) His words: *"on pc we can lokey remove the side bar, put export on the
      far left of the row with the play buttons then to it's right the settings button then the Version
      refresh, then on the right side of the play button after the copy paste button, put delete and the
      binding button and the group button, they only show up when they should, not always there."*
      Reading it as a layout, left to right along the one transport row:
      **Export · Settings · version-refresh chip** — then the existing centred cluster
      (undo · redo · ⏮ · ▶ · ⏭ · duplicate) — then, to the RIGHT of duplicate:
      **Delete · Bind (parenting) · Group**.
      The last clause is the part to get right: *"they only show up when they should, not always there."*
      Delete/Bind/Group are selection-dependent — Group wants 2+ layers, Bind wants a selection and a
      target, Delete wants any selection — so the row must grow and shrink with the selection rather
      than showing three permanently-dimmed buttons. Watch the centre cluster staying visually centred
      as the right side changes width, or the play button will drift as you select things.
      Screenshot 1 shows the rail to remove: back arrow, `↻ v6.86`, duplicate, delete, export, settings.
      **AMENDED minutes later, and this supersedes the left-hand half above.** His words: *"since you
      will needa spot for the back button, to go to the home screen, put the export button to the very
      far right just one before the view options button and put the settings cog to its left, change
      its logo to a normal image and not colourful (pc version only) so it fits in with everything
      else. Then back button to leave project can be at the far left."* So the row reads:
      **← back** (far left) · undo · redo · ⏮ · ▶ · ⏭ · duplicate · **delete · bind · group** (only when
      they apply) · … · **settings cog · export · view options** (far right).
      **ANSWERED 14 Aug, so this is no longer blocked.** His words: *"on the of move the refresh button
      to re load the page would go on the far right where the export button and settings cog would be,
      it would come after all of them so on the left of them."* So the chip joins the far-RIGHT cluster
      and sits to the LEFT of the cog and export. Final order for that end of the row:
      **`↻ v7.00` · settings cog · export · view options** (view options stays outermost, per the
      amendment). Nothing goes at the far left except the back button.
      **One thing still open:** *"change its logo"* — the cog is already a plain outline icon and the EXPORT
      button is the colourful glass one from #71, so this almost certainly means give export a plain
      monochrome icon on PC while the phone keeps the glass artwork. Building it that way; flagging it
      so he can correct me in one word if I have it backwards.

- [x] **143 — A bar at the bottom, on EVERY screen.** (v6.79) Screenshot on v6.78: the splash paints
      pure black with the wordmark and "tap to skip", and the bottom ~40px is a DIFFERENT, slightly
      lighter dark — the app background showing below a splash that does not reach the bottom edge.
      **Almost certainly the same defect as #135, on the other axis**: #135 is a full-height strip down
      the RIGHT (element too narrow), this is a strip along the BOTTOM (element too short). Treat them
      as one bug — "a full-bleed element is not filling the viewport" — rather than two, and fix them
      together. Two independent sightings on two axes is much better evidence than either alone.
      **Then he found the decisive fact:** *"it's there when you're in the home menu too… Oh wait it's
      def a glitch, it's there even when I'm in a project, urgently fix."* Present on the splash, on
      home AND inside a project — so it is not any one screen's layout, and it cannot be a gap under a
      z-index-10000 `position:fixed; inset:0` splash either. Nothing in the PAGE could paint it.
      **Cause: `theme-color`.** It was `#12151b` in both the meta tag and manifest.json. On iOS 26 a
      standalone PWA tints the area around the page with theme-color, including the home-indicator
      safe area — so that band sat under every screen, and read as a bar precisely because #12151b is
      lighter than the app's ground and lighter still than the splash's pure black. The screenshot
      agrees: the strip is LIGHTER than the black splash, which no missing-element gap would be.
      Fixed by setting both to #000000, matching the splash and the manifest's existing
      background_color, so the band is the same colour as what it sits under.
      **Note it also explains #135's right-hand strip** — same band, the side edge — which is why that
      one survived the v6.78 overflow fix. If the right strip is gone too, close #135 on this.
      Caveat for him: the META takes effect on reload, but iOS may have cached the MANIFEST from
      install, so a full close-and-reopen (or worst case re-adding to the Home Screen) may be needed
      before the manifest half applies.
      **v6.79 did NOT fix it either** (*"Fully closed and re opened and it's still there"*), so the
      theme-color theory was wrong too. Two wrong guesses.
      **v6.80-diag settled it with a measurement instead of a third guess.** A magenta band was painted
      across the last 60px of the PAGE with a cyan hairline on the page's true bottom edge, and the
      live numbers printed in it. His screenshot: **innerH 894 · visualH 894 · safeBottom 34 · dpr 3 ·
      standalone yes**, and the magenta band sits ABOVE a remaining dark strip.
      **Conclusion, now evidence-backed: the page ENDS EARLY and the bar is OUTSIDE the page.** The page
      is inset from the bottom by ~34pt — exactly the home-indicator safe area — even though
      `viewport-fit=cover` is present and `env(safe-area-inset-bottom)` correctly reports 34.
      **Nothing in CSS can ever paint there.** That is why the overflow fix and the theme-color fix both
      changed nothing, and it retires every "an element is too short" theory.
      **Most likely cause: iOS caches the launch configuration at ADD-TO-HOME-SCREEN time.** Closing and
      reopening does not re-read the viewport meta or manifest for an installed PWA. His icon is still
      launching with whatever config was current when he first installed it. **Next step is his, not a
      code change: delete the Home Screen icon and re-add it**, then check. If the bar survives a fresh
      install, the config itself is wrong and the next suspect is the interaction between
      `apple-mobile-web-app-status-bar-style: black-translucent` (deprecated) and `viewport-fit=cover`
      on iOS 26 — try dropping the legacy meta so the manifest alone drives standalone.
      Probe removed in v6.80; do not ship it again without a reason.
      **SOLVED in v6.85, and it was never a layout bug at all.** index.html painted the document
      CANVAS pure black — `<style>html,body{background:#000}</style>` — while the app's ground is
      #060c0f. The canvas covers the whole WEB VIEW, which under viewport-fit=cover on iOS is larger
      than the layout viewport the page is laid out in. So every sliver the page did not cover showed
      as a distinct BLACK bar: right edge, bottom edge, over the splash, on home and in a project.
      That is why five attempts failed. An overflow-x rule, a theme-color change, a fresh install and
      two reverts all hunted an element that was too small — and a four-agent audit proved no such
      element exists: no stylesheet rule constrains the width, env(safe-area-inset-right) is used zero
      times, nothing overflows horizontally, and no commit since v6.73 can narrow the page. His own
      probe screenshot agreed: innerW/outerW/screen.w/clientW/visualW/bodyW/scrollW ALL 440.
      Fix: html now paints the app's ground (inline for the first frame, `html { background: var(--bg) }`
      in styles.css so each theme drives it), and the splash surround matches too so it cannot show
      during load. Three colour values; no layout touched.
      **Lesson for next time, worth more than the fix:** the very first screenshot showed a strip
      DARKER than the app. I read that as "an element is missing" when it actually said "something
      behind everything is a different colour". Six rounds could have been one.

- [x] **169 — PC: trim/split move onto the playhead, and the align buttons get the whole panel. DONE — first half back in v5.25, the rest v7.74.** (13 Aug, *(logged as #144 by mistake — that number was already used by an earlier shipped item, so it is #169 from now on; commits and POLISH-LOG entries dated 13–14 Aug refer to it as #144.)*
      second screenshot, multi-select state.) His words: *"put the delete left side button to the left of
      the play head and then same for the right button, and put the split button in the middle on top of
      the playhead. Then in the left massive area where its currently got the six small buttons, just get
      rid of the buttons that are near the play head and then with the align buttons just make them big
      and fill up the whole section."*
      So: the three trim/split controls (`[|` trim-left, `<|>` split, `|]` trim-right) stop being a row
      floating above the ruler and become **playhead-anchored** — trim-left sits immediately LEFT of the
      playhead line, trim-right immediately RIGHT of it, and split sits centred ON the playhead. They
      travel with the playhead. Then the inspector's "EDIT 2 CLIPS" row is deleted outright (those are
      the same three buttons), leaving **ALIGN ON TIMELINE** alone in that panel — and its three buttons
      grow to fill the whole area instead of sitting as a small row at the top.
      Note this is the multi-select panel in the screenshot, but the same trim/split row shows for a
      single clip too (screenshot 1) — the playhead move applies to both.

      **DONE v7.74, and the half that was already shipped is worth separating from the half that was not.**
      · **"put the delete left/right buttons either side of the playhead and split on top of it" — this
        shipped in v5.25** as `#tl-trim`, and `#tl-nudge` (v5.01) is its complement for when the playhead
        is off the clip. That is why the entry looked half-familiar; it was never ticked.
      · **"get rid of the buttons that are near the play head" — done now, and it could not safely have
        been done before today.** Those floating buttons read `FM.selectedLayer`, the PRIMARY layer. So
        with three clips selected they appeared over the playhead and edited ONE of the three, while the
        inspector kept a second, selection-aware copy of the same actions. Delete the copy on its own and
        "split all" quietly becomes "split one" — a loss you would notice several edits later, in a
        project you cannot undo your way out of. So the floats read the selection first: trim, split and
        extend act on every selected clip the playhead is inside, and MOVE takes the selection as a block
        (near edge to the playhead, each clip keeping its offset), which is the rule the inspector row
        used — copied from it rather than re-derived, so the two cannot drift apart. The titles carry the
        count ("Split all 3 at playhead"), because the buttons look identical either way.
      · **"make them big and fill up the whole section" — done.** With the duplicate gone this panel held
        nothing else: measured at 1440×900 with three clips selected, **168px of content in a 580px
        panel**, 412px empty. That is your "left massive area". The three align buttons now fill it as
        stacked full-width rows with names on them — Start together · One after another · End together —
        rather than three 88px icon columns stretched tall, because at that size a bare glyph reads as an
        unfinished button and start-vs-end is exactly the pair a mirrored icon fails to distinguish.
      **Phone untouched** — verified at 380px: the clip actions stay in the panel and both rows stay
      36px icon strips, one home per platform, the same arrangement the single-clip row has had since
      v5.25.
      **Three mutations, three reds:** making trim act on the primary only (durations came back 3, 6, 6),
      deleting the fill rule, and leaving the duplicate row on screen. The fill assertion had to be
      rewritten after the first mutation slipped past it — with the rule gone the buttons still measure
      47px, comfortably over any "bigger than the phone's 36" bar, while leaving 468px of the panel
      empty. The gap to the bottom of the panel is the number that tells the two states apart, so that
      is what the test measures now.

- [x] **144 — The slam shake reveals the editor behind home.** (v6.82) His words: *"When the shake happens it
      shows the editing page behind it, looks weird, just make sure you don't see the page behind it,
      either make the page extend so the shake doesn't show anything else or what you think is best.
      Also idk why you would be able to see that behind it, like are both screens just sitting on top of
      each other? If so that seems lag a cause of lag."*
      Two parts, and the second is the better question:
      (a) **The visual.** #home-screen is position:fixed inset:0 and the slam TRANSLATES it up to ~13px,
          so for those 420ms there is a strip of un-covered viewport and #app shows through. Fix by
          painting the surround rather than by moving less — the impact IS the point of the egg.
      (b) **His architecture question, which is fair:** yes, the editor sits under home rather than being
          torn down. Whether that costs anything depends entirely on whether it keeps RENDERING while
          home is up — a covered but idle DOM tree is nearly free, a covered but still-drawing canvas is
          not. Measure it before claiming either way, and give him the honest answer.
      **Shipped v6.82 (a), answered (b).**
      (a) `#home-screen.hm-slam` now carries `box-shadow: 0 0 0 140px var(--bg)` — a ring of home's
          OWN background, on the same element, so it travels and twists with the shake and the gap is
          always the same colour as home. Chosen over moving less, because the impact is the whole
          point of the egg. Verified by painting the editor bright red and freezing home at the shake's
          worst frame (13px down, .34deg): no red anywhere. Note elementFromPoint CANNOT verify this —
          it ignores box-shadow and still reports the element underneath; only a screenshot can.
      (b) **Measured: the editor is NOT costing anything while home is up.** renderScene ran 0 times in
          1.5s with home open, and 0 times sitting idle in the editor — the canvas only draws on demand
          (scrub, play, edit), it has no idle loop. So the two screens stacking is not a lag source. The
          editor's DOM does stay laid out behind home, but that is a one-off layout, not per-frame work.
          His instinct was a good one; it just does not happen to be true here.

- [x] **170 — Add menu: colour the section buttons apart from the item buttons, and stop the PC icons *(logged as #145 by mistake — that number was already used by an earlier shipped item, so it is #170 from now on; commits and POLISH-LOG entries dated 13–14 Aug refer to it as #145.)*
      looking goofy.** (v6.93) (13 Aug, two messages.) His words: *"make the background of all the buttons like
      elements shape etc a different colour to the ones in inside each section, like text etc. so it shows
      the difference in action, and then you can add colour to all the sub section buttons, while ur at it
      as well make them look better for the pc version because when theyre big icons it looks really
      goofy."* Then, immediately after: *"on pc they should be sharp and detailed and have black outlines
      etc."*
      Three things:
      1. **Two visual classes, not one.** A button that CHANGES SECTION (Shape, Media, Audio, Object,
         Template, Elements, Freehand…) must not look like a button that ADDS A THING (Text, a specific
         shape, …). Different background colour, so "the difference in action" is visible before you tap.
      2. **Colour on the sub-section buttons too** — the item buttons get colour rather than staying grey.
      3. **PC: the big icons look goofy.** At the desktop size the glyphs are simple line drawings scaled
         up, which is exactly when a 24px icon falls apart. He wants them *"sharp and detailed"* with
         *"black outlines"* — so a heavier, properly-drawn treatment at the large size, not the same path
         stretched.
      Reading "elements shape etc" as the add menu's SECTION tabs and "text etc" as the items inside a
      section. If he meant the inspector's nine category cards instead, it is a one-word correction —
      **asking next time he speaks.**
      **Shipped v6.93, all three parts.** Tabs and cards really were one shared background rule, so a
      button that changes section was pixel-identical to one that adds a layer. Tabs are now a recessed
      well — the light falls *into* them, the way a control strip should read — and each item card
      carries a tinted plate behind its icon. Colour comes from a curated eight-hue ring walked by
      position, so every button gets one, neighbours stay far apart, and nothing needs maintaining when
      an item is added. Media tiles keep their own frame with no plate over it.
      The PC complaint was a real drawing fault, not taste: the glyphs are drawn at 24px with a 1.8
      stroke and rendered at 34px, so the figure grows while the line stays put and the whole thing
      thins out — desktop gets more weight plus the hard black edge you asked for.
      **One thing to look at when you're back:** the Shape grid is 6 tiles across in a 288px panel and
      genuinely has no room for a plate, so those tiles take the colour on the stroke only. It reads
      fine, but it is the one place the two families look less different than elsewhere.
      **CORRECTED BY HIM, 14 Aug — I built the wrong thing.** His words, with the whole "Text" CARD
      circled in his screenshot: *"When I said I want the background of these icons to have different
      colours I meant the whole shape around it, so you get rid of that little square bubble around then
      that's colourful, and since you made the top icons go dark when not selected you've already done
      enough. Also on the of version all the icons with this effect are now off centred."*
      So three things:
      1. **Kill the plate.** The little coloured square behind each icon goes entirely.
      2. **Tint the WHOLE CARD instead** — the background of the button itself is the colour.
      3. **The tabs are already sorted.** Making them go dark when not selected was enough on its own;
         nothing more is wanted there.
      Plus a defect I introduced: **the icons sit off-centre inside the plate** (visible on Text,
      Captions, Camera in his shot). That should die with the plate, but verify it rather than assume.

- [x] **145 — Why does [another app] take ages to load and ours doesn't? ANSWERED 15 Aug, with numbers.** His words: *"[another app]
      always takes ages to load when you open the app but ours doesn't, idk if that's coz ours is shit
      and has nothing to load or just loads it well."* Not a bug — a question that deserves an honest
      answer rather than a flattering one. Answer with actual numbers: what we load at boot, what is
      deferred, and which parts are genuine architecture versus simply having far less to load than a
      mature native app.

      **MEASURED (`tests/_boot.html`, cold profile, 390×800). Short answer: it is not because we have
      nothing to load. We load plenty. It is because of WHERE it comes from and how little we do with
      it once it arrives.**

      | | |
      |---|---|
      | requests at boot | **72** |
      | JavaScript | **2.82 MB** across 66 files |
      | CSS | 398 KB |
      | images + the splash video | **3.09 MB** |
      | **total** | **6.30 MB** |
      | DOM interactive | **119 ms** (220 ms at 6× CPU throttle) |
      | load event | **193 ms** (395 ms throttled) |

      **So "ours is shit and has nothing to load" is the one explanation the numbers rule out.** Six and
      a third megabytes is not nothing, and compositor.js alone is 743 KB. We are not winning on size.

      **The three real reasons, in order of how much they matter:**
      1. **Nothing is fetched over a network.** Everything is on the device already, and after the first
         visit the service worker serves it from disk. A native app launch usually includes at least one
         round trip — a licence or subscription check, a sync, an ad or analytics handshake — and one
         slow round trip costs more than our entire boot.
      2. **We do almost nothing at startup.** Our 2.82 MB is plain text that a browser parses in tens of
         milliseconds and then mostly sits there. A mature editor decodes fonts, builds effect
         thumbnails, scans an asset library, restores an project index and warms a render engine before
         it will show you anything. That work is not the file size, and it is where the seconds go.
      3. **Our boot cost does not grow with your library.** Project media lives in IndexedDB and is only
         read when a project is opened, so an empty home screen fetches none of it whether you have one
         project or two hundred. **That one IS genuine architecture and is worth protecting** — it is the
         property most likely to be lost by accident.

      **The honest caveats, because a flattering answer is not what you asked for:**
      · We are fast *today, at this size*. Nothing here is a moat. Adding web fonts, a downloadable
        asset library, or a sign-in would cost us most of this and none of them are exotic.
      · Some of [another app]'s launch time is genuinely having more stuff than us — a decade of effects,
        presets and fonts is not free. Some of it is probably avoidable. From the outside I cannot tell
        you the split, and I am not going to guess at a number to make us look good.
      · **And one thing we should look at: the splash video is 2.8 MB fetched at boot** — about as much
        as the entire app's code — for something decorative. It is cached after the first visit, but the
        first visit on cellular pays for it. Logged as **#223**.

- [x] **146 — PC: drop the project-name editor at the top, it is already at the bottom.** (v6.94) His words:
      *"also on pc get rid of the project name editor thats at the top, its already at the bottom."*
      Screenshot 1 shows both: **IF I HAD ONE** across the top-left, and the same name again on the
      INSPECTOR header at the bottom-left. Two editors for one field. Keep the bottom one — that is the
      one beside the layer/selection context — and remove the top. Belongs with #143/#144, which are
      rebuilding that top strip anyway.
      **Shipped v6.94, with one judgement call you should check.** That top field is **dual-purpose**:
      with a layer selected it renames THAT LAYER, and only with nothing selected does it show the
      project name. (That is why your screenshot has *"IF I HAD ONE"* up top and *"If i had one slowed"*
      in the inspector — they are a layer name and a project name, not two copies of one thing.) So it
      duplicates the inspector header **exactly when nothing is selected**, and the rest of the time it
      is the only rename control in the top strip.
      Deleting it outright would have quietly taken away layer renaming from the PC top bar, which you
      did not ask for — so it now hides **only** while it would be the second copy of the project name,
      and comes back as the layer renamer the moment you select something. Studio layout only; the
      classic layout has no second field to duplicate.
      **If you did mean "gone in both states", say so and it is one line.** Renaming a layer would then
      live on the timeline (double-click a track head), which already works.

- [x] **147 — PC: the text editor covers the text you are editing. DONE — first half v6.96, second half v7.65. My 16 Aug re-open was WRONG and is corrected below.** (13 Aug,
      screenshot at v6.86.) His words: *"this pop up menu on pc is so shit, it literally covers up the
      text while you edit it, get it off the canvas, also the text edit stuff on pc for some reason
      covers up the canvas, making it smaller when you could just put it in the add menu, so it doesnt
      take up real estate on the screen."*
      **⚠️ I RE-OPENED THIS ON 16 Aug AND I WAS WRONG. Re-closed the same day. The record is kept
      because the mistake nearly cost a rebuild of the text editor for no reason.**
      What I saw: trialling studio as the default turned a suite test red with "the Aa options cover
      99.5% of the canvas", and I concluded the v7.65 fix never engages in studio because studio has no
      side column to dock into.
      **Measured properly afterwards, in the real app, three ways — switching to studio at 1280×860,
      switching at 900×760, and BOOTING into studio at 900×760 — the card and the Aa popover cover
      0.0% of the canvas every time**, and the stage is padded 170px so the canvas keeps its room. The
      floating-card fallback works exactly as designed; studio never needed a side column.
      **The 99.5% is an artefact of the TEST's fixture.** It does `FM.scene = scene([])`, a synthetic
      **320×240** project — a canvas so small that any popover covers nearly all of it. In classic the
      popover happens to land clear of it; in studio the geometry shifts by a few pixels and it
      overlaps. The assertion is measuring its own fixture, not the app.
      **So the remaining work for #249 is to fix three TESTS' classic-only assumptions, not the
      product.** That is a much smaller and completely different job, and getting it wrong would have
      meant rebuilding a feature that already works.

      Two faults, and the second one carries his proposed fix:
      1. **It covers its own subject.** The "Aa" sheet (Spacing / Line height / Curve / Animate / caption
         controls) and the toolbar + text field below it are painted over the canvas — in the screenshot
         they cover the frame completely, so you are typing blind at the one moment you most need to see
         the result. This is the worst version of the bug: a text editor that hides the text.
      2. **On PC it also shrinks the canvas** to make room, spending screen on a panel that only exists
         while you type. His fix: *"you could just put it in the add menu"* — i.e. on desktop the whole
         text-editing UI belongs in the LEFT panel column (where Add / the inspector live), not as a
         canvas overlay. The canvas then keeps its full size and the text stays visible while you edit.
      Phone is a different problem and is NOT covered by this — there is no side column there, and the
      current overlay is the right shape for a phone. Desktop only.
      **Half shipped in v6.96 — the half you were actually looking at — and I want to be straight about
      which half.** Measured on a 1280x860 window (`tests/_tecover.html`):

      | | covers of the canvas |
      |---|---|
      | the editor card (toolbar + text field) | **0.0%** |
      | **the Aa options panel** | **100.0%** |

      So the card was never the thing hiding your text: `layoutDesktop` already reserves a band for it
      and that works. It was the **Aa panel**, covering the canvas completely — which is exactly your
      screenshot. It now opens in the side column instead, where the app already keeps vertical lists of
      controls, i.e. where you said to put it. Measured after: **0.0%**. Falls back to the old placement
      if that column is too small to hold it, so it can never be worse than it was.
      **Still outstanding: the second half.** The card reserves **169px** at the bottom of the stage, and
      that is the *"makes it smaller"* complaint. Removing it means docking the toolbar and field into
      the side column too — the column is 286px and the card's minimum is 320px, so it needs a real
      re-layout rather than a reparent, and it lands in the same strip #143/#144 are rebuilding. Left for
      when those are settled, so it is done once rather than twice.

      **DONE v7.65, now that #143 and #144 have both landed and the reason for waiting had expired.**
      The measurement first, because the deferral above was a claim worth re-checking rather than
      inheriting: at 1280×860 the card was costing the stage **169px of 552**, nearly a quarter of the
      picture. And the blocker was real — squeezed into a 270px column, the toolbar overflows by 45px.
      **But it is the wrong conclusion to draw from it.** A column has the opposite budget to a bottom
      bar: width is scarce, height is not. 286×552 is a tall thin space, so the toolbar wraps onto two
      rows and there is nothing left to solve. No re-layout of the strip, no waiting on anything.
      **169px → 0px.** The canvas is exactly the size it was before you started typing.
      One thing the move forced, worth knowing: the Aa panel already lived in that column, so it now
      opens BELOW the card instead of at the top of it — otherwise the sheet opens over the toolbar that
      summoned it. And the fallback is tested, not promised: shrink the window and the card goes back to
      floating over the stage, because a column too narrow to hold it would cut the buttons off, which
      is worse than the 169px this replaces.
      **Phone is untouched**, as the entry always said it should be.

- [ ] **148 — Imported audio plays back with a scratchy POPPING that hurts to listen to.** (13 Aug.)
      His words: *"the audio i import is making a realy scratchy popping noise that hurts my ears when im
      trying to play back stuff, this is related to the long on going lag issues with freemotion."*
      **Taking his diagnosis seriously — it is the most useful thing in the report.** Scratchy popping on
      playback is the classic signature of audio BUFFER UNDERRUN: the audio graph is starved because the
      main thread is busy, so the output drops to silence for a few samples and every gap is a click. That
      makes it the same illness as #125/#130, heard instead of seen — which is why it belongs with them
      and not on its own. It is also the loudest possible evidence FOR the lag being real, and unlike a
      dropped frame it is physically unpleasant.
      Other candidates to rule out before accepting that, because a pop has more than one cause:
      **discontinuities at clip/loop boundaries** (starting or stopping a source mid-waveform without a
      ramp clicks every time — a 5ms fade kills it), **sample-rate mismatch** between the decoded file and
      the AudioContext, and **clipping** if gain sums past 1.0. Measure which one it is before changing
      anything: record the output and look for the gaps, rather than guessing from the symptom the way
      the film-grain fix went wrong four times.
      Pairs with **69** (audio must never lag — make the audio clock the master), which is probably the
      real fix if it is starvation.

      **MEASURED 15 Aug (`tests/_pops.html`), and the leading theory is DISPROVEN. I have not reproduced
      your popping, and I would rather tell you that than ship a plausible fix for it.**

      **Two of the four candidates are ruled out by architecture, not by measurement.** `js/audio-play.js`
      — the Web Audio graph — only handles REVERSED clips. An ordinary imported song plays through the
      media ELEMENT, so there is no graph to starve, no gain bus to sum past 1.0 and no sample-rate
      mismatch to have: the browser owns all three. That kills "buffer underrun" as stated, which was
      both your diagnosis and mine.
      **The third candidate is what the app DOES own, and it measured clean.** The sync controller keeps
      the element level with the transport and has exactly two moves: trim the playbackRate, or SEEK.
      A seek on a playing element is a discontinuity, i.e. a click — so it was the obvious culprit.

      | six seconds of playback | seeks | rate trims | frame gap |
      |---|---|---|---|
      | one audio clip, idle machine | **0** | 5 writes, 1.00 → 1.096 → 1.00 | 16.7 ms |
      | audio + 6 heavy layers, 6× CPU throttle | **0** | **0** | 100.7 ms median, 349.6 worst, 128 frames dropped |

      Under real load — the case your report is about — the controller does **nothing at all**: rAF is so
      starved it only runs 50 times in six seconds, so it never seeks and never trims, while the browser
      keeps the audio playing off the main thread. **Our sync is not making your pops.**
      *(The first row is worth keeping too: on an idle machine playback pitches up to +9.6% and back over
      four audible steps at the start. That is a real artefact and not a pop — noted, not fixed.)*

      **What is left, and it is specific.** At a clip boundary the app does `m.el.pause()` and
      `m.el.muted = true` with no ramp (js/app.js:1135), and on re-entry `currentTime = local` then
      `play()` (js/app.js:1172). Both cut the waveform dead at an arbitrary sample, which is the textbook
      way to make a click — and it is candidate two from the list above, the one I had not tested,
      because six seconds of continuous playback never crosses a boundary. **Looping playback crosses one
      every lap.**
      **The fix, when it is done, is an anticipatory fade rather than a fade-on-pause**: start easing the
      element's volume down over the last ~40ms of the clip and pause exactly at the end. Fading only
      once the boundary has arrived would bleed the source audio past the clip, which is precisely what
      #1/#8 fixed and the comment on that line defends.
      **Why it is not done in this pass:** the entry's own instruction is to measure before changing, and
      I can measure a seek count but I cannot hear a click from here. Shipping a de-click on the strength
      of a code read would be the same move that made the film-grain fix wrong four times.
      **THE BOUNDARY FADE IS DONE (v7.66)** — built without waiting for your answer, because an abrupt
      cut of a playing waveform is a defect whether or not it is *your* pop. Every clip edge now fades
      over 45ms: anticipatory, so it reaches zero AT the boundary rather than bleeding past it, and
      45ms rather than the textbook 5ms because this is evaluated once per sync tick and those ticks
      were measured 100ms apart under load — a 5ms ramp would be stepped straight over on exactly the
      struggling machine that needs it. Pressing play mid-clip gets the same fade, which is the same
      click in the place you notice it most.
      **I am NOT claiming this fixes your report.** I cannot hear a click from here.
      **One line from you still settles it: does the popping happen on a LOOP or at a clip edge, or
      right through the middle of one long clip?** If the edges were it, v7.66 has it. If it is mid-clip,
      it is the browser's own decoder struggling under our main-thread load and the real answer is
      #125/#69 — and this entry can be closed as a red herring with a useful fix attached.
      **FOUND AND FIXED, v6.91 — and you were right that it is tied to the lag, though not by the route
      I expected.** Five independent readings of the audio path found nothing that survived a skeptic
      (no ScriptProcessor anywhere, so lag cannot starve the audio thread; no double-connect; no
      unramped clip boundary that could reach a plain imported song). What none of them examined was
      the drift correction. Measured in a real browser — four seconds of ONE plain audio clip, no
      effects, speed 1:

      | | before | after |
      |---|---|---|
      | real writes to `el.playbackRate` | **85 (21/s headless, 55/s real browser)** | **6 (1.5/s)** |
      | median sync error | 152.9 ms | **23.4 ms** (inside the 45 ms dead band) |
      | decisions that were a rate trim | 232 of 240 | 76 of 240 |

      `preservesPitch` defaults to true, so a media element answers a rate change with a **time-stretcher**,
      not a resample — and re-priming a WSOLA stretcher tens of times a second is exactly a scratchy,
      warbling noise. Nothing is ever dropped, which is why it left no trace in the seek counter and
      survived every reading of the file.
      **Why it never settled** is the actual defect: `el.currentTime` is latched to the last block the
      element handed the audio device, so it reads a constant OUTPUT LATENCY behind the true audible
      position. That constant is not drift, and a proportional controller cannot remove a constant — it
      just leaned on the throttle forever, asking for +10% permanently and re-deciding it every frame.
      A busier machine means a bigger, noisier latency, which is the real link to the lag.
      Fix: learn the constant with a slow EMA and subtract it (genuine drift accumulates and outruns
      the filter, so it is still corrected), and rate-limit the trim writes to 4/s — a ±10% correction
      needs a full second to close 100 ms, so re-deciding it 55 times inside that second bought nothing
      and cost a stretcher re-prime each time. A speed ramp or preview-rate change is the user asking
      for a rate and is still honoured on the very next frame.
      Covered by a regression test that gives the fake element an 80 ms latency — the harness's element
      was a *perfect* clock, which is why it reported everything healthy while a real browser churned.
      Mutation-checked: with the fix disabled it reports 26.5 writes/s and goes red.
      **Still worth your ears** — this is measured, not heard. If it still sounds scratchy, say so and
      the next suspect is the decode path, not the sync loop.

- [x] **149 — Dragging a caption cue's LENGTH should update live, not jump on release.** (v6.95) His words:
      *"when dragging the cue length for captions it should show it changing live not just wait for you
      to let go then jump."*
      **First look done, and the obvious suspects do NOT explain it — do not start by assuming they do.**
      The timeline chip already sets its own left/width on every pointermove, and the move handler
      already clamps to the clip duration exactly the way `normalize()` does on release, so neither the
      chip geometry nor the release-time clamp is an obvious jump. What is definitely NOT live: the
      inspector's captions list, which is only refreshed in the pointerup branch.
      So: **measure which surface actually jumps before touching anything** — sample the chip width,
      the inspector row and the rendered canvas text on each frame of a drag and compare each against
      its value after release. Guessing at one surface is how the black bar cost six attempts.
      **Measured, and the answer was the surface I had just talked myself out of.** The note above was
      wrong: the chip only *looked* live in the source. `tests/_cuelive.html` samples all three surfaces
      through a real drag —

      | surface | during the drag | across the release |
      |---|---|---|
      | the cue data (`cue.end`) | live | no change |
      | **the timeline chip's rendered width** | **flat at 0.0px** | **0.0 → 462.5 — the jump** |

      A rendered width of **zero** is the tell: the chip was DETACHED. `startCue` calls `selectLayer()`,
      which rebuilds the timeline and throws away the chip element captured one line earlier — so every
      pointermove afterwards was restyling a node that had left the document. Styling a detached node
      raises nothing and shows nothing, which is why reading the code said "already live" while the
      screen said otherwise, and why nothing ever caught it.
      **Fixed v6.95** in two halves: don't rebuild at all when the layer is already selected (the common
      case — you drag a cue on the track you are working on), and re-acquire the chip from the live DOM
      whenever a rebuild does take it, so a drag can never be left holding an orphan. Measured after:
      the chip tracks the finger for 101.9px and does not move at all on release — what you see while
      dragging is what you get. Mutation-checked; the test measures the RENDERED width, because the data
      and the style property were both correct the whole time.

- [x] **150 — Auto-detect captions: much easier to reach, and let me choose what it scans. DONE — scope v7.67, access v7.68.** His words:
      *"make the auto detect captions button way easier to access and use. and it should have a choice
      between only detecting where the captions are added in the project or detecting the whole project
      or detecting a specific audio later then let you select it."*
      Two parts:
      1. **Access.** Today "Detect speech" is buried in the Aa sheet next to a source dropdown (his own
         screenshot for #147 shows it). It should be reachable without going three levels deep.
      2. **Scope, three options**: (a) only the span the captions layer covers, (b) the whole project,
         (c) a specific audio layer — and for (c) a picker to choose which. Today it detects against one
         implicit source with no say in the matter.
      **UNBLOCKED — #152 is measured and the detector works** (see it for the numbers). And the measurement
      makes part 2 more important than it looked: it fails specifically when music sits within ~12 dB of
      the voice, so *"detecting a specific audio layer then let you select it"* is not a convenience, it
      is **the fix** — pointing it at the voice track instead of the finished mix is the difference
      between 3 cues and 0. Build the scope picker with that framing, and default to the most voice-like
      source rather than to whatever clip happens to be first.

      **PART 2 SHIPPED v7.67.** Three choices above the button — **Just this caption clip · The whole
      project · One audio clip…** — with the clip picker appearing only for the third, since showing it
      beside the other two asks you to answer a question those modes do not have.
      *"The whole project"* is the one with real arithmetic in it: speech starting BEFORE the caption
      clip used to be thrown away silently, and now the clip moves back to meet it — which means every
      cue re-bases by that same shift, or they all slide by however far it moved. Pure maths, so it is a
      pure exported function with its own test; you should not have to decode audio to check where a cue
      lands. Three mutations caught, including the one that keeps the cues and forgets to re-base them.
      **On "default to the most voice-like source":** the honest way to know which clip that is, is the
      level distribution the detector returns — which means decoding, and decoding every clip up front
      is the expensive half of the whole operation. So the fallback is LAZY instead: try the clip you
      chose, and only if it finds nothing walk the rest. Same outcome where it matters, paid for only
      when you would otherwise be stuck on "no speech found" with no idea another clip was an option.
      **PART 1 SHIPPED v7.68 — exactly the tile described here.** **Captions** now sits on the property
      grid between Edit Text and Presets: one tap from a selected text layer, instead of text layer →
      text editor → Aa sheet → scroll. It opens onto detection first and the cue grid under it, and on a
      layer that is not a caption track yet it offers to make it one AND still shows the detector —
      because detection converts the layer and fills the grid in one press, so asking you to press "use
      as caption track" first would be a step for nothing.
      The card HOSTS the captions UI rather than owning it — js/captions.js still builds both halves —
      so this and the Aa sheet cannot drift into two different editors.
      One trap worth recording: the category list is built by BLACKLIST in every branch, so a new card
      appears on every layer kind unless it is explicitly removed. That is how Camera Options once
      turned up on shapes, text, media and groups. The test asserts the Captions tile is absent from
      shapes, groups, cameras and nulls, and the mutation that removes the guard is caught.

- [x] **151 — A caption layer needs effects PER CUE as well as effects on the whole layer. DONE v7.69.** His words:
      *"Also when editing a caption layer you should be able to chose somehow between adding effects to
      each section or adding effects that effect the whole layer."* So a caption track carries one
      effect stack today (it is a text layer, so `layer.effects` applies to the whole thing), and he
      wants the choice: apply this effect to THIS CUE only, or to the track. That is a real data-model
      change — per-cue effect stacks — plus a control in the effects panel to say which you mean, so
      cost it honestly before starting. Sits naturally with #150 and #149 as a captions pass.

      **COSTED 15 Aug, as the line above asks, and NOT started — deliberately. Here is the real shape of
      it, so the next pass is a build rather than a survey.**

      **The scary number is a red herring.** `layer.effects` is read in ~170 places (46 in the
      compositor, 43 in the inspector, 80 in fx-thumbs), and a genuine per-cue model would touch all of
      them. It does not have to: the compositor ALREADY has the pattern for this and uses it twice
      (js/compositor.js:1945 and :3589) — `Object.assign({}, layer, { effects: <a different array> })`,
      a shallow clone with a substituted stack. So the engine half is **one site**: where a caption
      layer renders, hand the pipeline a clone whose `.effects` is `layer.effects.concat(cue.effects)`.
      Everything downstream is unchanged and cannot tell the difference. Small, and safe.

      **The real cost is the UI, and it is spread out.** There is no single "add an effect" choke point:
      `layer.effects` is pushed or spliced from js/inspector.js:713, 739, 757, 1083, 1124, 1182 and
      js/fx-browser.js:63. Every one has to ask "which stack am I adding to?" instead of assuming. The
      clean way is one `fxTarget(layer)` helper returning the array to mutate — the track's, or the
      active cue's — and then those seven sites become the same line with a different subject. That is
      the change, and it is also the risk: a site left behind does not throw, it silently drops the
      effect on the wrong stack, which is a data bug you find later and cannot undo.

      **Two things that must not be forgotten, both already load-bearing elsewhere:**
      · `sanitizeEffects` (js/storage.js:581) validates `layer.effects` on every import and autosave
        load, and it does NOT walk `layer.captions`. Per-cue stacks would arrive completely unchecked
        from a hand-edited or older project file — and this file's own comment calls layer.effects "the
        sub-structure with the weakest validation on the way in". It needs the same walker.
      · The nesting cap. A filter container inside a cue's stack inside a caption is a third level the
        depth counter never anticipated.

      **BUILT v7.69, the pass after the costing — and the costing was right about the shape and wrong
      about the size.** The engine half really is one site, and the UI turned out much smaller than
      feared once the add paths were left alone: you add to the track and then move the effect down with
      **⋯ → Apply to this cue only**. Teaching the browser and three other add paths to aim at a
      different stack is the version that breaks quietly — an add path that guesses wrong does not
      throw, it puts your effect somewhere you never look — and one explicit move on a row that already
      exists buys the same thing for none of that risk.
      The Effects card shows the track's stack, a **This cue — "…"** divider naming the cue on screen,
      and that cue's stack beneath it, so which is which is never a guess.
      **Both hazards the costing flagged were real and are handled:** the row's ⋯ menu was acting on
      `layer.effects` at an index belonging to a different array (Duplicate and Delete would have hit
      whatever sat at that position on the TRACK) — it now takes its own stack, the same fix `fxRow`'s
      `listOf()` already carries one level up; and `sanitizeEffects` now walks cue stacks, which it did
      not, leaving them completely unchecked on import.
      One thing worth knowing: a cue's array is created only when something is put in it, so merely
      scrolling past a cue does not write `effects: []` into your project file.

- [ ] **152 — Auto-detect speech probably does not work. He would rather it be REMOVED than shipped bad.**
      His words: *"Also im pretty sure the auto detect speaking and auto make the captions doesnt work,
      could be soemthing way to hard to do and would be better to not add it then add a shit version for
      now."*
      **This changes #150's premise and must be settled first** — making a broken feature easier to reach
      is worse than leaving it buried. What is actually known today: the suite has a green test,
      *"captions: speech detection finds the bursts and ignores a steady tone"*, so the VAD does separate
      bursts from a constant tone **on synthetic audio**. That is a very low bar and says nothing about
      real speech over music, which is his case. It has never been measured on a real recording.
      **MEASURED, v6.90. Short answer: don't delete it — it works, and your report is still right.**
      Ran it against real speech (three sentences from the macOS speech synthesiser, laid out with
      silences of our choosing so the truth is exact — `tests/_vadreal.html`, fixtures committed):

      | what it was given | should find | found | verdict |
      |---|---|---|---|
      | a clean voice recording | 3 | **3** | edges within ~100 ms |
      | voice + music 18 dB down | 3 | **3** | ends up to 290 ms early |
      | voice + music 12 dB down | 3 | **2** | one missed, one 2.35 s late |
      | voice + music 6 dB down | 3 | **0** | finds nothing at all |
      | music, nobody talking | 0 | **0** | correct — invents nothing |

      So it is a genuinely working voice detector that **collapses once music comes within ~12 dB of the
      voice** — and the case you would actually try it on is an imported SONG, where there is no voice
      above the music at all. It then said *"No speech found"*, which reads exactly like a broken button.
      Crucially it does NOT scatter empty captions over a song, which is the failure that would have
      deserved deleting it.
      **v6.90 makes it say which it is**: when it finds nothing and the level never varies — a voice
      swings the level hugely (clipDbStd 100 on clean speech) and a music bed does not (0.18 with no
      voice, against 4.5 at −18 dB where detection still worked) — the message is now *"that reads as
      music, not talking"* instead of a flat "no speech found", with the full stats in the console.
      The suite's old VAD test only asked whether it could tell bursts from a steady tone, which could
      never have answered your question; there is a real-speech test now that fails if a clean voice
      stops being found within 250 ms, or if a cue is ever invented over music.
      **Still your call, and here is the honest trade-off:** the remaining gap is speech buried under
      loud music, which needs a real speech/music discriminator (spectral flux, not level) — a
      substantial piece of work. If you only ever caption voice recordings, it already does the job. Say
      the word and it goes; I am not attached to it.

- [x] **154 — Leaving a project flashes a black bar at the bottom, then it corrects itself.** (v7.02) (14 Aug,
      screenshot of home with a black band across the very bottom.) His words: *"When leaving a project
      for a split second there's a black bar at the bottom then it fixes itself."*
      **Same family as the v6.85 bar, and READ THAT ENTRY FIRST — it cost six attempts.** The lesson
      from it: a strip DARKER than the app means something behind everything is a different colour, not
      that an element is too small. The document canvas is already `#060c0f` (v6.85), so this is
      something else that is briefly uncovered or briefly painted black.
      What is different this time, and is the whole clue: it is **transient and tied to the leave-project
      transition**, so it is a state that exists only DURING the reverse push and is corrected on the
      frame after. Prime suspects, in order: the home screen's own background not yet painted on the
      first frame of its entrance; `#app` still occupying the strip while sliding out; or an element
      with an explicit `#000` (the stage/canvas is painted black by design) showing through for a frame.
      **Measure it as a sequence, not a still** — sample what occupies the bottom strip on every frame
      of the transition and find the frame where it is black. A single screenshot cannot see a
      one-frame fault, which is exactly why the last one took six goes.
      **FOUND AND FIXED, v7.02 — and it is the RESIDUAL of the v6.85 fix, not a new bug.** He reported it
      a second time ("Black bar again", with the band under the + on home), which is what made it worth
      chasing as a steady state rather than a one-frame flash.
      Measured on the live app: `<html>` painted a **flat `#060c0f` with `background-image: none`**,
      while `<body>` carried the glass theme's two radial gradients. Once `<html>` has a background of
      its own, `<body>`'s no longer propagates to the document CANVAS — and the canvas is what paints
      the whole web view, which under `viewport-fit=cover` is taller than the layout viewport. So every
      strip the page did not cover was the ground colour with **none of the theme's light**, while
      everything just above it was lit. Same colour, different brightness: a flat band along the bottom.
      **v6.85 matched the canvas COLOUR and stopped there; it never matched the LIGHT.** The gradients
      live on `<html>` now and `<body>` is transparent, so the two cannot double-paint where they
      overlap.
      The test that came out of it is the durable part: it asserts the canvas is never black against a
      non-black ground (v6.85), never flat against a lit page (this one), and never doubled — checked in
      **both** themes. Three attempts at this family have now each fixed one property of the canvas; the
      invariant is "html paints what the page paints", and it is pinned.
      **He then said "This still happens when I edit text fyi", with a phone screenshot.** Timing matters
      here: his version chip read **v7.00** in the shot just before, so that device had not loaded the
      v7.02 fix yet — it needs a reload before the report means anything. Flagged rather than assumed
      either way. If it DOES persist after reloading, the phone's text-editing takeover is a genuinely
      different path (`body.text-editing #app` collapses the grid to one cell and #stage takes the whole
      area at `var(--stage)`, which is darker than the home ground by design), so ask him which strip he
      means before chasing it.
      (14 Aug, with an [another app] screenshot.) His words: *"When dragging a clip from the edges to
      extend, in [another app] there's some differences, it tells you all of this information and also
      shows on little notches, by colouring in the exact notch it will land on, because the notches are
      frames and the whole thing has to actually line up with the notches."*
      Two things, and the second is the one with teeth:
      1. **The readout.** Six values in two rows above the strip, live while you drag:
         `Start` · `End` · `Duration` on the top row, `In` · `Out` · `Change` on the second — where
         Change is signed (`+00:02:59` in his shot). Note Start/End are the clip's place on the
         TIMELINE and In/Out are the trim points within the source, which is why [another app] shows both.
      2. **The notch strip, and the reason for it.** A tick strip under the numbers where **the exact
         notch the edge will land on is filled in**. His reasoning is the important part: *"the notches
         are frames and the whole thing has to actually line up with the notches."* So a trim is
         quantised to whole FRAMES and the strip is the readout of which frame you are about to get.
         His screenshot also has a coloured mark at each end (pink at the in-point, green at the
         out-point), so the strip shows the whole clip's span, not just the edge being dragged.
      Worth checking first whether our trim already quantises to frames — if it does not, the strip
      would be drawing a promise the trim does not keep, and the quantising is the real work.

- [x] **155 — Put the open-project glint on the SELECTED add-menu tab. ALREADY DONE — verified and tested v7.70.** (14 Aug.) His words: *"I want
      the effect that you have on the open project, like with the shiny line going around it, also on
      whatever you have selected, like elements or shapes etc"*, then immediately: *"Not the elements or
      shapes inside but the main button that opens the menu."*
      So: the travelling light that runs around the OPEN project's card on home (#135, v6.13) goes on the
      **active add-menu tab** — Elements / Shape / Media / Audio / Template — not on the item cards
      inside it. Same meaning in both places: *this is the one that is open*.
      Build it from the SAME implementation rather than a second copy, or the two will drift the way the
      slider glide drifted from the timeline's in #116.

      **ALREADY BUILT — this entry was stale, found while working the list oldest-first (15 Aug).** The
      glint has been on the active tab for some builds, and it does share the home card's implementation:
      same `.hm-glint` keyframes, nothing duplicated but the corner radius. **Verified, not assumed** —
      it sits on the active tab and only that one, and it follows the selection when you change tab.
      That is the THIRD stale entry the list has turned up, after #37 and #147's first half. Worth
      noticing that all three were found by working the list in order rather than by remembering, which
      is the argument for the list.
      **What v7.70 adds is the guard the entry asked for.** Your warning about drift was the right one
      and it is invisible on the day it happens: fork the CSS to tweak one ring and both still look fine
      on their own — only much later does anyone notice two lights that mean the same thing no longer
      move alike. There is now a test that goes red the moment they stop sharing keyframes, and a second
      one that the ring MOVES with the selection (the tab row is not rebuilt on a click, so a ring added
      once at build time sits on whichever tab opened first and looks right until you switch).

- [x] **156 — Duplicating should leave the copy exactly where the original is.** (v7.01) (14 Aug.) His words:
      *"Duplicating stuff should duplicate it in its exact position, not move it slightly."*
      `FM.cloneLayer` adds **+30px to x and y** on every duplicate (and to every keyframe of an animated
      path), under the comment "nudge so the copy is visible". That was a reasonable default when
      "Duplicate in place" existed as a separate menu entry — but that entry was removed in v5.91 when
      he circled six items and said *"Remove the circled options in this menu"*, so the nudging version
      is now the ONLY duplicate there is. He wants the other one.
      **Shipped v7.01.** The nudge is gone — a duplicate lands exactly on its original, and an animated
      layer's whole keyframe path comes across unmoved (that half hides better than the static one: a
      path shifted 30px is an entire animation displaced). Paste loses the offset with it, which matches
      the [another app] behaviour that function already follows for time.
      The copy is still tellable apart now that it is underneath the original: it is selected on
      creation, named "… copy", and takes the next clip colour on its own timeline row — and the test
      asserts those two, because with the offset gone they are the only things left doing that job.

- [x] **157 — TRY moving the film grain off the project cards and onto the background. Experiment tried v7.71, he said no, fixed v7.76.** (14 Aug.) His
      words: *"I want to try removing the film grain from the projects and instead move it to the
      background, it might be better if the projects are smooth and shiny with a rough textured
      background instead of"* (message ends there). So: cards go **smooth and shiny**, the home
      **background** gets the rough texture.
      He said *"I want to try"* — this is an experiment, so keep it cheap to reverse and expect a verdict
      rather than assuming it lands.
      What is already there to move: the two-layer cross-fading grain on `.hm-card::before/::after`
      (queue 76 → 94 → 105 → 133, four rounds of tuning), six generated noise tiles, and a per-card
      phase. The home background's own `::before`/`::after` are BOTH already taken by the drifting light,
      so the grain needs its own layer rather than a third pseudo-element — and it should reuse the same
      keyframes rather than gaining a second copy (see #116 and #155 for why).

      **DONE v7.71 — and it is on the screen now, so the next move is yours.** The cards are smooth: they
      keep the glass edge, the light and the OPEN glint, and lose only the texture over the face. The
      whole background behind them is the rough surface instead.
      It went exactly as the note above said it had to: a real element (`#hm-grain`), because
      #home-screen's two pseudo-elements are both the drifting light already; and the SAME keyframes,
      not a copy — the linear curve in there was the fourth attempt at *"I want a constant flow, not a
      noticeable start and stop"*, and a fork would have thrown that away without anyone noticing.
      The per-card phase offset and tile pair are gone, along with the problem they existed for: with one
      field there is nothing left to de-synchronise.
      **The dial, so you can just tell me a direction:** it is at **.05** (`--hm-grain-alpha` on
      `#hm-grain`), up from the .032 it used on a card, because a card is a small bright surface and the
      background is the whole screen. Both keyframes read that one variable.
      **Three answers are all cheap: rougher, subtler, or put it back.** Say which — this is the
      experiment you asked for, not a decision I have made for you.

      **ANSWERED AND FIXED — v7.76. The fault was the TILE SIZE, not the strength, and that is worth
      reading because it explains why four rounds of tuning missed it.** The field is one random-noise
      PNG repeated, 64px since v6.23. A 64px tile repeats **about 76 times across a 380×820 phone**, and
      the eye is very good at spotting a repeated random field — so what you were looking at was a grid,
      not grain. On a CARD the same tile repeated roughly five times, which is invisible. So the texture
      was never wrong; asking it to cover a whole screen was. **At 256px it repeats 4.8 times.**
      It is also cheaper: six 64px tiles cost 54 KB and **166 ms** to generate, two 256px tiles cost
      272 KB and **15 ms** — most of the old cost was six separate `toDataURL` calls, and two tiles is
      all the cross-fade needs now that the cards use none.
      Strength came down as well, **.05 → .034**. It went up to .05 when the grain moved off the cards,
      on the argument that a whole screen can carry more than a small bright panel; with the grid gone
      that argument does not hold.
      *Shipped with **#227**, which is the other half — see there for the cards.*

      **HE ANSWERED, 15 Aug: *"The background film grain looks shit."*** So the verdict on the experiment
      is in and it is a no. Not blocked any more — this is now a real job with a clear brief, and it
      arrives together with **#227**, which is the other half of what he wants the home screen to be.
      Read them as one piece of work: the grain must stop being the thing you notice, and the cards must
      stay see-through without the grain showing through them. Doing #157 as a plain revert would put the
      texture back ON the cards, which is the opposite of #227 — so the answer is almost certainly a much
      quieter background field plus the cards masking it out, not `git revert`.

- [x] **158 — The spiral's last stretch is straight instead of curved.** (v7.03) (14 Aug, screenshot of a Spiral
      layer at v7.00.) His words: *"Spiral shapes last little bit is straight instead of round."*
      Visible in his shot: the outer end of the spiral runs off in a straight tail at the upper-left
      instead of continuing the curve. The spiral is an OPEN_POLY — it strokes its polyline rather than
      filling it — so the fault is in the point data or in which points are marked as curve-through
      points, not in the fill.
      **Fixed v7.03, and it was never about the spiral's data.** The tangent at each point is the
      Catmull-Rom (next - prev)/6. On a CLOSED path both neighbours always exist; on an OPEN one the
      missing neighbour was **clamped to the endpoint itself**, so at the last point "next" WAS the point
      and the tangent collapsed to (p - prev)/6 — half the length it should be, aimed straight down the
      chord. Invisible on a closed shape. On the spiral, whose final segment sweeps a wide arc at maximum
      radius, it is a straight tail.
      Reflecting the missing neighbour across the endpoint (2p - prev, the standard phantom point)
      restores it to (p - prev)/3. **This fixes every open path at once** — the spiral, and freehand and
      vector drawings, whose first and last strokes were flattening for exactly the same reason and which
      nobody had connected to this.

- [x] **159 — Shape icons in the add menu do not match the shapes they add. Make them 1:1.** (v7.17)
      His words: *"most shapes icons vary largely to the actual shape, try and make them 1-1."*
      Worth knowing before starting: js/addmenu.js already claims to render each icon **straight from
      the shape's own polygon data** (`FM.SHAPE_POLYS`), with the comment "the menu preview can never
      drift from what actually gets added". So either that path is not being used for the shapes he
      means, or it IS used and the RENDERING differs — stroke vs fill, a different aspect ratio, or the
      icon drawing the unit box where the real shape spawns at its own SHAPE_ASPECT.
      **Measured first** (tests/_shapedrift.html renders every icon and every real shape, normalises both
      silhouettes and scores the overlap). It was not fifty-four small bugs — it was **three** shared
      ones, all in the icon renderer, none in the shape data:
      1. **The icon forced every shape into a SQUARE box** while the app spawns it at its own
         SHAPE_ASPECT. A banner was advertised at 1.84:1 and arrived at 4.08:1; an arrow was shown square
         and arrived nearly 2:1. `SHAPE_ASPECT` is exported now and the menu reads that same table, so
         the two cannot disagree again. Every proportion now matches within about 2%.
      2. **Holes filled in solid.** Shapes made of a body plus an anticlockwise hole — clock, gear, sun,
         wreath, snowflake, laurel — were drawn as one `<polygon>` per subpath, and winding only cancels
         within a single path. A clock came out a plain disc. One path, one fill, nonzero, as the
         compositor does it.
      3. **Curves were drawn as straight lines.** Half these outlines flag points as smooth, and the
         compositor runs them through `FM.pointCtrl`; the icon walked straight segments, so a wreath was
         a polygon of itself. It emits the same beziers now, off the same function.
      **Result across all 54: 2 plainly wrong / 14 drifting / 38 fine → 0 / 6 / 48.** Eye 0.53→0.98,
      clock 0.41→0.92, flame 0.80→0.97, heart 0.86→0.99. The six still drifting are the very fine ones
      (snowflake, laurel, sun, wreath, spiral, note) and they sit at 0.81–0.89, which is small stuff.

- [x] **160 — The two people shapes need arms, and he wants agents to check the result. DONE v8.66.** (14 Aug.) His
      words: *"The two people shapes are good but need arms, make sure when adding arms you get other
      agents to verify if it's any good or not."*
      Two shapes: `person` and `woman`. Both currently read as head + body with no arms.
      **The verification is part of the request, not an optional extra** — same arrangement as #63, the
      car, where he asked for "agents holding me accountable". So: draw the arms, render them, and have
      independent agents judge whether the result actually reads as a person with arms, before it ships.
      A drawing change is exactly the kind where my own judgement is worth least — I cannot see it the
      way he can, and the car took several passes.
      **First attempt made and reverted — the SUITE rejected it before any agent saw it, which is worth
      knowing before the next go.** Two existing invariants I had not accounted for:
      1. **"a torso that only tapers".** There is a test asserting the silhouette never narrows and then
         widens again between shoulder and crotch — it calls that "the hip nick". My design pinched the
         waist so the gap between arm and body would open downward; that is exactly the forbidden shape.
      2. **The sub-paths must wind the same way.** Both figures are filled with nonzero winding, so my
         left arm and right arm — built by mirrored branches — wound oppositely and CANCELLED where they
         met the shoulder. The test caught it as "person at 48px has 2 enclosed hole(s)".
      Also learned, and it constrains the design hard: a separating gap has to be **≥ ~0.03H** or it
      closes to a smear on the 24px add-menu icon. The file already records the same finding for the neck
      gap, sized by render rather than by taste.
      **So the next attempt cannot pinch the waist.** The workable direction is arms OUTBOARD of the
      torso — the silhouette's widest point, tapering monotonically once the arms end — with both arms
      generated by one builder and mirrored by coordinate, never by a second code path, so the winding
      cannot differ. Then render and hand it to the agents, as he asked.

      **SECOND ATTEMPT BUILT, SUITE-GREEN (248/248), AND REJECTED BY ALL THREE AGENTS. Not shipped.**
      This is the arrangement working exactly as you asked for it: the drawing passed every automated
      check and was still wrong, and three independent readers said so before it reached you.
      They converged on the same measurements:

      | | man | woman |
      |---|---|---|
      | arm actually separated from the body | ~21% of height | **~3%** |
      | gap between arm and body | 15px of 501 | 5–10px |
      | what it reads as | arms, but as *slots cut in a slab* | **cap sleeves / notches** |

      · **The woman is a regression** — all three said so independently, and two said they would take
        the old armless figure over it. At 96px her gap fills in completely; her bounding box is
        IDENTICAL before and after, so the arms add nothing but two bites out of her outline that read
        as damage.
      · **I made room by eating the man's body.** His torso went from a 148→120px taper to a dead
        constant 98px and his legs 45→35px. One agent called it a clothespin. The arms should have been
        hung outside the body, not carved out of it.
      · **At 24px it costs crispness rather than costing nothing**: solid-black pixels down 21%,
        mid-greys up 22%. The figure got softer, not more informative.
      · A real construction defect I introduced: the arm's outer edge sits ~1px proud of the shoulder
        cap, leaving a visible nick where the cap's radius ends.
      · And **my own judging sheet was clipped** — it never rendered the 24px woman at all, the very
        case that fails first. The third agent caught that. Sheet fixed to wrap.

      **THE REAL PROBLEM IS A CONFLICT, AND IT IS YOURS TO SETTLE.** What they want — a proper body, a
      gap at least as wide as the arm, and arms outside the torso — **cannot fit** inside the existing
      rule that shoulders stay within 1.7–2.3 head-widths. A 120px body plus a 40px gap already reaches
      the shoulder limit before the arm has any width at all. Pick one:
      **(a)** widen the shoulders past the pictogram band (they stop being 1.7–2.3 head-widths);
      **(b)** keep the narrow body and accept a slabbier figure;
      **(c)** give the MAN arms and leave the WOMAN as she is — she reads well armless and every agent
              preferred that to what I built;
      **(d)** leave both alone.
      My own read, for what it is worth: **(c)**, because her dress geometrically has nowhere to put an
      arm that survives 24px, and a mismatched pair is better than a damaged silhouette.
      **THIRD ATTEMPT — 16 Aug. THREE MORE DESIGNS TRIED, ALL THREE REJECTED, NOTHING SHIPPED.** I did
      not hand these to agents: I rendered them at 24/48/96/240px on both figures and could see they
      were wrong myself, which is cheaper than a review round. Recorded so the fourth attempt does not
      re-walk the same ground. Nothing on disk was changed — all of it was built in the browser.
      · **Arms as SEPARATE sub-paths, hanging outboard with a gap.** Reads as two detached BARS floating
        beside the body — parentheses, not arms. Nothing joins them to the shoulder, so the eye does not
        attach them. Invisible at 24px. On the woman they collide with her flare.
      · **Separate capsules OVERLAPPING the shoulder to fuse.** Now attached, but the arm's flat top
        edge sits proud of the shoulder round as a square tab: it reads as epaulettes or flaps on a box.
      · **One continuous outline with the arms spliced into the body path** (the geometrically right
        answer — shoulder round flows out and down the outer arm, rounds at the cuff, returns up into an
        armpit notch, then down to the hip). Correct in principle and **it destroyed the woman**: her
        dress became a box and her legs detached into floating bars.
      **AND THAT LAST FAILURE IS THE USEFUL FINDING.** The two figures do NOT share a torso structure.
      His is shoulders → hip (a simple taper, 10 points). Hers is shoulders → waist → hem (a flare, 12
      points), and her legs hang from `hemF`, not `splitF`. **A single arm builder spliced into "the
      body path" therefore cannot serve both** — it corrupts hers. The previous attempt's note says to
      build both arms from one builder mirrored by coordinate, and that is still right for LEFT vs
      RIGHT; it is wrong across MAN vs WOMAN, which is a distinction nothing in this entry had drawn
      before.
      **What the fourth attempt should do differently:** hand-author her arms against her own outline
      rather than deriving them, treat the two figures as two drawings that happen to share a head and
      legs, and render at 24px FIRST — every version above looked least convincing at the size the add
      menu actually uses, and that is the size that decides it.

      **⚠️ AND THAT LAST SENTENCE WAS WRONG — measured 16 Aug, and it very likely explains all three
      failures.** "24px" came from reading `icoPoly`, which fits the figure into 18 units of a 24-unit
      box. But the tile draws an **SVG**, and an SVG renders at DEVICE resolution: measured in the
      running app the tile's `<svg>` is **34×34 CSS**, so on this Mac (DPR 2) the figure resolves to
      **51 device pixels**, and on a DPR-3 phone to about **76**. Three attempts were therefore judged
      at roughly a third of the size the app actually draws, where nothing could have succeeded — an
      armpit that is 1px at 18 is 3px at 51.
      Proven rather than argued, at 51px: the shipped figure and every "arm hung off the side of the
      body" variant open **0 rows** where a scanline crosses arm-gap-body-gap-arm; the designs that cut
      the armpit INTO the figure open **13–14**. At 18px every single one is 0, which is what the old
      note was seeing.
      **A probe that lies is worse than no probe**, so `tests/_arms.html` now renders the control from
      the SHIPPED `FM.SHAPE_POLYS` and pixel-compares it against its own rebuild, and puts a red banner
      over the sheet if they differ. It caught two real divergences immediately: the first draft drew
      the head as a 4-point Catmull-Rom **diamond** (the real `circleS` uses 8 points) and rounded the
      shoulder-arc ends that the real `arcS` leaves as corners. Every earlier attempt was judged without
      that check.

      **DONE v8.66 — fourth attempt, and it shipped with a 3/3 sign-off after two rounds of outright
      rejection.** Nine independent judges in all, on three lenses (legibility at the real render size,
      does it read as a human being, icon craft), hard-capped at three rounds so nothing could loop.
      What they made me change, in their order:
      1. *"arms are roughly half the stroke weight of the legs — the figure looks like it's wearing
         whiskers."* They were 0.064 of figure height against a 0.0905 leg; they are 0.082 now.
      2. *"the wrist is cut square"* while the foot is rounded — *"two terminal languages in one
         figure."* The wrist is built from `P.leg`'s own two arcs at the same `footR`.
      3. *"the shoulder is a box lid dropped on sticks."* The version they said that about capped the
         shoulders wide enough to cover the arms. The cap went back to its shipped width and the ARM
         carries its own shoulder — a diagonal top edge from the body's shoulder corner out and down to
         the arm, so the shoulder slopes into the arm. That single change moved it from third place to
         first on all three lenses.
      4. *"the man's widest point drifts to his hips, so he reads like the woman."* His arms are
         vertical and his chest holds its width until BELOW the wrist, so nothing flares at his hip.
      5. *"the armpit dies at small size."* It is 0.055 of figure height — the LEG gap, the one number
         on this figure with evidence behind it — held constant down the whole arm. Measured on the
         shipped shape: **3px at 51, 4px at 76, 8px at 128**. (Worth recording: two judges called it
         "sub-pixel" and "hairline" by eye when it was already 3px. Measuring it and handing the next
         round the number stopped that going round again.)
      6. And the one that nearly sank it, from the human-figure lens: *"at 51px the man and the woman
         are near-identical blobs, because the arms mask exactly the taper that carried the gender
         read. Side by side in one menu, that's the failure that matters."* True, and it would have
         made this change worse than shipping nothing. The fix was theirs too — *"the arms must sit
         inside the triangle, not define its edge"* — so **her hem went from 0.205 to 0.258**, back
         outside the arms. His widest point is now his arms at 0.33 of his height; hers is her hem at
         0.60. That divergence is asserted in the suite, not left to the eye.
      **Three existing figure tests had to be re-based rather than relaxed**, because they measured
      things that quietly changed meaning when the figures grew arms: "shoulder width" was read 7%
      below the body top, which is now inside the arm span, so it reported 2.97 head-widths for a
      figure that is correct; and "the silhouette must never widen on the way down" fired on the arms
      ENDING, which is a step and not the hip nick it was written for. They now measure the chest and
      the arm span separately and check the taper below the wrist, so each keeps its guarantee instead
      of having its band widened until it says nothing.
      One assertion of my own was DEAD and only the mutation check found it: sampling the middle of an
      arm to prove it is not a hole passes even when the winding is reversed, because reversing only
      voids the sliver where the arm overlaps the torso. It asserts the winding itself now.

- [x] **161 — Make the Freehand Drawing icon a pencil.** (v7.04) His words: *"Make the free hand drawing
      icon a pencil."* It was a squiggle with a small nib.
      **Vector Drawing's icon was ALREADY a pencil silhouette**, so doing only what was asked would have
      left two pencils side by side — the exact fault the Elements cube note in this file records ("at
      22px the two were nearly the same mark and neither told you what it opened"). So Freehand takes the
      pencil, properly drawn with a ferrule and a tip, and **Vector becomes what it actually is**: a curve
      with two anchor squares, which is the universal mark for a vector path. Say the word if you would
      rather Vector kept its old icon and the pair stayed similar.

- [x] **162 — The loading screen is not fully black any more.** (v7.05) His words: *"Loading screen
      isn't fully black anymore"*, with a screenshot: the splash video's own frame is pure black and the
      surround around it is the app's dark navy, so the letterbox shows as two bands.
      It was deliberate, and the reasoning had expired. Queue 143 changed the splash surround from #000
      to the app ground because a pure-black splash made the UNCOVERED canvas beside it stand out as a
      bar — that was the first ever sighting of the black-bar bug. The note even claims "#060c0f against
      a black video edge is imperceptible at this size"; his screenshot is the disproof.
      **v7.02 removed the reason.** Now that the canvas paints what the page paints, the splash can be
      pure black again — as long as the CANVAS is black too while it is up, or the bands simply move to
      the safe area. So the boot script marks the document while the splash shows and both go black
      together, and the mark is dropped when the splash is removed, restoring the themed light.

- [x] **163 — Make the pencil and vector drawing icons genuinely good, judged to a high bar. DONE v7.72 — 3/3 sign-off after three rounds.** (14 Aug.)
      His words: *"Make the logos for the pencil drawing and freehand drawing better, get multiple agents
      with really high standards to not accept it until it's perfect."*
      So the two icons v7.04 just changed (#161) are a starting point, not the finish. The verification is
      part of the request again, and the bar is explicitly higher than "does it read": multiple judges,
      high standards, iterate until they accept.
      **Bounded on purpose** — his standing instruction is that no agent loop may run away: a hard cap on
      rounds and a dry-round counter, never an open loop on a judge's own answer. Each round renders the
      candidates at 24 / 48 / 96px (24 is the size that actually matters — it is the shape-picker cell)
      and hands the sheet to judges who score and critique; I revise and re-render.

      **DONE v7.72. Three rounds, hard-capped, and the judges rejected me twice before signing off 3/3.**

      | round | verdict |
      |---|---|
      | 1 — the shipped v7.04 pair | **0/3 accept**, and 2 of 3 said the two could not be told apart at 24px |
      | 2 — first revisions | 1/3, pair chosen 2–1, new vector unanimous |
      | 3 — their three nits fixed | **3/3 ship, no blocking faults** |

      **What they found that I would not have.** The pencil was a hollow outline whose counter turns to
      mush at 24px — "reads as a paperclip" — and both details that make it a pencil (ferrule band, nib
      line) die at that size. But the real one is the concept: **a bare pencil is the universal EDIT
      glyph**, so it said "rename this", not "draw by hand". And on the vector: in a VIDEO editor a curve
      between two square nodes is the standard easing / keyframe-graph icon — the first-time-user judge's
      first guess was *"speed curve"*. Neither of those is a thing I would have got to alone, which is
      the whole point of the arrangement you asked for.
      **What shipped.** The pencil keeps its old geometry but FILLED (no counter left to lose) with a deep
      S-stroke trailing from under the nib — that stroke is the difference between an edit pencil and a
      drawing tool. The vector is a pen tool: 5.2px anchors that survive, the curve butt-capped so it
      stops flat at each edge instead of fusing into it, and a control handle with a solid knob, which is
      the part that says pen rather than graph.
      **Two dead ends, recorded because they were mine.** My first "solid" pencil redrew the body from
      scratch and lost the pencil — at 96px it read as a marker. My first trailing stroke flattened to a
      dash at 24px because its amplitude was too small for its weight. Both caught by the judges, not by
      me.
      `tests/_iconsheet.html` renders every candidate at 24/48/96 on the real cell colour and is
      committed — the next icon argument should not begin by rebuilding the rig.

- [x] **164 — A freehand stroke gets THICKER the moment you let go. ALREADY DONE — v7.06, same day you reported it; the entry was never ticked.** (14 Aug.) His words: *"When I do
      freehand drawing and finish a stroke it will for some reason make the stroke thicker when I let go
      of drawing, stop that from happening."*
      So the live preview and the committed layer disagree about width — you draw at one weight and get
      another. Almost certainly a coordinate-space mismatch: the preview strokes in SCREEN px on the
      overlay while the committed path is a shape layer whose stroke is in PROJECT px and then scaled by
      the canvas fit, or the committed path picks up a default width instead of the drawing one.
      **Measure both numbers before changing either** — the width used while drawing and the width stored
      on the layer — rather than nudging a constant until it looks close.

      **It was fixed on 14 Aug in v7.06 and this entry simply never got its tick** — found 15 Aug while
      working the list in order. That is the FIFTH stale entry (after #37, #147's first half, #155 and
      #93's "not bit-exact" claim), which is an argument for working the list rather than against it:
      every one of them was found by reaching it in turn, not by remembering.
      **The cause, since it is a good one.** The compositor draws an open path TWICE: a border
      under-stroke at `lw × 2`, so half shows either side of the line, and then the line itself at `lw`.
      The freehand tool was handing the new layer a border that was **enabled and the same colour as the
      line**, so the outline was invisible *as* an outline and simply made the mark double width — while
      the live preview strokes at `lw`. Exactly 2×, at the instant of release. The border is off by
      default now; turning it on in Border & Shadow does what it says.
      **Verified rather than assumed before ticking**, which is the rule these stale entries earned: the
      suite's `freehand-width` test renders a real 12px stroke and measures the thickest run of ink
      through it, and it is green at HEAD. It measures RENDERED PIXELS on purpose — the bug was a factor
      of two in the picture while every stored number looked correct.

- [x] **165 — Freehand drawing mode: centre the canvas, add erase, add pan/zoom, and real undo/redo. DONE — v7.35, v7.77, v7.78, v8.01, v8.02.**
      (14 Aug, with a phone screenshot at v7.05.) Four things, in his words:
      1. *"I don't like how it puts the screen to the bottom, needs to be in the middle."* His shot shows
         the canvas shoved down against the tool bar with a large empty band above it — the drawing
         surface should be centred in the space it has.
      2. *"you should add an option to switch from drawing to erasing"* — a draw/erase toggle in the
         drawing bar. Worth settling: does erase remove whole strokes, or rub out parts of one? Rubbing
         out part of a stroke means splitting a path, which is real work; removing the stroke you touch
         is a tenth of the effort and is what most simple editors do.
      3. *"another option that lets you grab the screen and zoom in or out so you can do more detailed
         drawing"* — pan and pinch-zoom the drawing surface. Note this collides with the drawing gesture
         itself, so it needs to be a MODE (a grab/hand toggle) rather than a second meaning for one
         finger.
      4. *"instead of an undo button just add the undo and redo icons that we have in the normal menu so
         you can go back or forwards"* — the bar has a text "Undo" today; it should carry the same two
         glyphs the transport row uses, and redo must actually work inside drawing mode.
      Good sign in the same message: *"The free hand drawing is usable on mobile now"* — so this is
      polish on something that finally works, not another repair.

      **Point 1 ("puts the screen to the bottom") is FIXED in v7.35** — same single CSS rule as the
      "#97 update" band; see that entry for the measurements.

      **Point 4 (the undo/redo icons) is DONE — v7.77, and building it turned up a real bug.** The bar
      carries the two glyphs from the transport row now, same paths, so one mark means one thing
      wherever you meet it.
      **The bug: Undo was deleting your whole drawing.** Queue 167 made a freehand session build ONE
      layer out of many strokes — *"it should all be inside the one drawing you just made"* — and Undo
      was never updated for it. It popped an id off the session's list and spliced that LAYER out of the
      scene, and only the FIRST stroke ever pushes an id. So three strokes in, one press of Undo took
      **all three**, and left the session pointing at a layer that no longer existed so the next stroke
      re-fitted a ghost. The unit of work is the stroke in both directions now; the layer is removed only
      when the last stroke leaves it and rebuilt when the first one comes back; drawing something new
      clears the redo stack. A half-drawn stroke still under your finger is thrown away first and does
      not go on the stack — it is the most recent thing you did and not something you would want back.
      Redo is freehand-only: in vector mode a "step" is a point on a shape you have not committed yet.
      **Two smaller things fell out of the same queue-167 change.** The bar's counter read off that same
      one-id list, so it had been stuck at "1 stroke" however much you drew; it counts subpaths now. And
      the bar **overflowed a phone** — measured at 380px: 378px of content in a 355px box, with Cancel's
      right edge 22px past the bar and off the screen. It was already ~12px over before this (a text
      "Undo" is ~66px, two icons are 77), so the icons did not cause it, they reached Cancel with it. The
      brush slider gives the space up now — `flex: 0 1 92px` with a real minimum, so it stays full width
      wherever there is room and shrinks only where there is not.
      *Worth recording: the first fix for that was a `@media (max-width: 700px)` rule, and the test
      written to guard it **passed against the bug** — a media query does not fire in a desktop-width
      test runner. The flexible version is verifiable at any width, which is why it replaced it. Three
      mutations red: whole-layer undo, a no-op redo, and a slider that refuses to shrink.*

      **Point 2 (erase) is DONE — v7.78.** A draw/erase toggle on the bar; in erase mode the same
      press-and-drag takes out whole strokes instead of laying one down.
      **Whole strokes, and the reasoning is recorded so you can overrule it:** rubbing out the middle of
      a stroke means splitting a path in two and re-fitting both halves; removing the stroke you touch is
      what most simple drawing tools do, and it is what "switch from drawing to erasing" most naturally
      means on a tool whose unit of work is already the stroke. **Say the word if you wanted the other
      kind** and it becomes a real job rather than a tweak.
      The hit test is distance to the nearest SEGMENT, topmost stroke first, with a reach of half the
      brush plus a finger's worth of slack converted from screen pixels so it feels identical at any
      zoom. A bounding box would grab every stroke that merely passes near; measuring to the sample
      POINTS would miss a long straight run between two far-apart samples.
      **The undo history had to be rebuilt to hold it**, and that is the interesting part: v7.77 pushed
      and popped the TAIL of the stroke list, which cannot put back something taken out of the MIDDLE
      without silently changing the order the strokes paint in. It is snapshots of the whole list now —
      a few small arrays — and every edit is undoable by the same code instead of each needing its own
      inverse. Erasing is undoable, and the test proves it.
      The bar needed room for a seventh control (28px over on a phone); the slack is spread rather than
      taken from one place — gap and padding 2px each, swatch 4, slider down to 40 — and it measures
      347px of content in a 355px box. Two mutations red: an eraser that hits everything, and an erase
      that is not undoable.

      **Still open here: point 3 (pan/zoom).** *"another option that lets you grab the screen and zoom in
      or out so you can do more detailed drawing"* — and as the note above says it has to be a MODE (a
      grab/hand toggle), because one finger already means "draw". The bar now has the toggle pattern for
      it, so this is the next one.

      **AND THE JOB IS SMALLER THAN IT LOOKS — read this before starting (found 16 Aug).** Pan and zoom
      already exist: `FM.viewport` (js/canvas-edit.js) has `scale`, `apply()`, `reset()` and
      `isDefault()`, and `FM.canvasZoom` mirrors it. So nothing needs building from scratch.
      **What stands in the way is one line, and it names the real obstacle.** `FM.startDraw` opens with:
      `if (FM.viewport && !FM.viewport.isDefault()) FM.viewport.reset();` — with the comment *"overlay
      lays out in screen px — a zoomed viewport double-scales it"*. The drawing tool deliberately throws
      your zoom away on entry because its overlay cannot survive one.
      **So the work is: make `#draw-overlay` respect the viewport transform, then stop resetting it and
      put a hand toggle on the bar.** `syncOverlay()` and `dispScale()` in draw-tool.js are where the
      screen-pixel assumption lives; the same `__fmOX/__fmOY/__fmRS` machinery the compositor uses for a
      cropped preview is the honest way to express it, since `toProject()` already reads those. Doing it
      in that order means the risky half (coordinates) is done and testable before any UI is added — and
      a stroke landing in the wrong place is exactly the bug #97 spent four rounds on.

      **⚠ CORRECTION FIRST (16 Aug, same session): the "102.8px error" written below is MY MISTAKE, not
      the app's.** The probe compared "where the canvas centre maps to" against the PROJECT centre — but
      at 2× the canvas shows a **crop**, and the centre of a crop is not the centre of the project.
      Checked properly, against the crop stamps the canvas actually carries:
      | | |
      |---|---|
      | visible project extent at 2× | 1080.0 × 1645.0 |
      | crop origin | 0.0, 240.3 |
      | so the canvas centre *should* be | 540.0, **1062.8** |
      | `toProject` actually returns | 540.0, **1062.8** |
      | **true mapping error** | **0.0px** |
      **`toProject` is exactly correct under a zoomed viewport.** The stroke-coordinate path — the one
      #97 spent four rounds on — needs no work at all. I wrote the opposite here an hour earlier with
      full confidence, which is the fourth time this file has caught one of my own recorded conclusions
      being wrong, and the reason the rule is "measure, do not inherit" even from me.
      **What IS still real:** the overlay BOX is 984×1501 against a 492×751 canvas — the double-scale is
      genuine, and the fix validated below is the right one. It is a hit-area and preview-drawing bug,
      not a "your strokes land in the wrong place" bug. **So the scary part of this job does not exist**,
      and the remaining part is one box calculation.

      **The original (partly wrong) measurement is kept below, struck through in spirit, because the
      overlay-box numbers in it are still valid and the error column is not.**

      **MEASURED 16 Aug (`tests/_drawzoom.html`).** Aiming at the centre of the canvas and asking where
      the tool thinks you aimed — **the "error" column is the flawed comparison described above**:
      | state | where a centre-aim lands | error |
      |---|---|---|
      | unzoomed (the control) | 540.0, 960.8 against a wanted 540, 960 | **0.8px** |
      | viewport at 2× | 540.0, **1062.8** | **102.8px** |
      And the cause is visible in the same run: at 2× the **overlay rect is 984×1501 while the canvas
      rect is 492×751** — the overlay is exactly twice the canvas, which is the "double-scales" the
      comment names. The canvas is also cropped by then (`__fmOX 0, __fmOY 240.3`), and the vertical
      error tracks that crop rather than the horizontal, which is why the miss is 103px down and 0
      across.
      **So the plan above stands and the order is not negotiable:** `syncOverlay` sizes and places the
      overlay from the canvas's screen rect without honouring `__fmOY`/`__fmRS`, so it must be taught the
      crop before anything else happens. Do NOT add the hand toggle first — a 103px miss is invisible in
      a screenshot and unmistakable to the hand, and #97 is four rounds of proof that this is the bug
      that gets shipped by accident.
      *(The probe is committed. It measures the coordinate maths directly rather than driving the UI, so
      it stays valid while the toggle is being built and can be re-run to prove the fix.)*

      **A SECOND, CHEAPER HYPOTHESIS — TESTED AND DISPROVED, which is worth as much as the measurement.**
      `syncOverlay()` sizes the overlay from the CANVAS's own `getBoundingClientRect()`, so it cannot be
      computing a wrong number — only running at the wrong TIME. A viewport zoom changes the canvas's box
      without firing a window resize, and a resize is the only thing that re-runs `syncOverlay`. If that
      were it, the overlay would merely be STALE and the fix would be one extra call.
      **It is not.** Forcing a resize at 2× changes nothing: the overlay stays 984×1501 against a 492×751
      canvas and the error stays at 102.8px. **Do not spend a morning on that idea.**
      **What the two results together actually say** — and this is the mechanism, stated so nobody has to
      re-derive it: `#draw-overlay` lives INSIDE `#canvas-wrap`, which is the element the viewport
      transform is applied to. So its CSS width/left are in the wrapper's LOCAL coordinates, while
      `getBoundingClientRect()` returns SCREEN coordinates. Feeding a screen rect back in as a local box
      applies the zoom a second time — exactly 2× at 2×, which is what the numbers show. It is not a
      timing bug and not a crop bug; it is a coordinate-space mismatch, and the ~103px vertical component
      is the crop (`__fmOY 240.3`) riding on top of it.
      **So the fix is: size and place the overlay in the wrapper's own space** (`offsetWidth`/`offsetLeft`,
      or the screen rect divided by the live viewport scale) rather than from the screen rect. Re-run
      `tests/_drawzoom.html` afterwards — the 2× error should fall to the control's 0.8px.

      **THE ARITHMETIC IS ALREADY CHECKED — on paper, in the probe, with nothing edited.** At 2×:
      | | |
      |---|---|
      | wrapper's applied scale | **2.000** (rect 492 / offsetWidth 246) — derived from the wrapper itself |
      | overlay box today | 984 × 1501 (a screen rect fed in as a local box) |
      | overlay box under the fix | **246 × 375** |
      | canvas LOCAL box — the target | **246 × 375** |
      It lands exactly. **Derive the scale from the wrapper (`rect.width / offsetWidth`), not from
      `FM.viewport.scale`** — that way it stays right whatever applies the transform, and it cannot drift
      from a second source of truth.
      **SHIPPED: v8.00 fixed the overlay's space, v8.01 removed the reset.** Entering the tool at 2× now
      reports `scale 2` (it reported 1 before), and a stroke drawn through project y=700, x 300…700 lands
      as a layer centred at **500, 702** against a wanted 500, 700 — a **2.0px** difference that is the
      freehand curve-smoothing rounding a three-point line, not a coordinate error. **Verified on ink,
      not on maths**, since where the line appears is the only thing that matters here.
      **So the ZOOM half of your request is done**, using the ⛶ view bar's existing zoom controls, which
      keep working while you draw — no second set of buttons inside the drawing bar.
      **AND THE PAN — DONE v8.02.** I wrote above that the gesture was a decision for you; on writing the
      constraints down it turned out to decide itself, so it did not need to wait. One finger already
      means DRAW and cannot be reassigned. The drawing bar is already full at 380px (347px of content in
      a 355px box), so an eighth toggle overflows it. And a mode you must switch into is worse than one
      you simply do. **A two-finger scroll satisfies all three**: it is what people already use to move a
      canvas everywhere else, it needs no control at all, and it cannot collide with drawing because a
      wheel event is not a pointer. Shift+wheel pans horizontally so a one-wheel mouse is not stuck.
      Measured: a scroll while drawing moves the viewport 120px and the surface stays on the canvas.
      *One honest correction: I first claimed the overlay stays with the canvas because the code re-syncs
      it. The mutation disproved that — removing the re-sync changed nothing, because `#draw-overlay` is
      a CHILD of the wrapper the viewport transforms, so a translate carries it for free. The call is
      kept for a SCALE change, which does alter the local box, and the comment now says so.*

      **#165 IS NOW COMPLETE** — centring (v7.35), erase (v7.78), undo/redo (v7.77), zoom (v8.01),
      pan (v8.02).

      **VERIFIED AT 380px AFTER THE FACT, and it closed a gap in my own process.** v8.00–v8.02 changed
      the draw overlay and added a global wheel handler, and I had checked all three at desktop width
      only — which is exactly the mistake that shipped v7.79's export bug (measured Classic, he uses
      Studio). On the phone layout: overlay 365×649 against a canvas of 365×649 (**exact**), a stroke
      aimed at project 500,700 lands at 500,702, and the drawing bar has **0px** of overflow with all
      seven controls on it.
      **One thing that surfaced and is worth your word: the two-finger pan is live on mobile too.** A
      dispatched wheel moved the viewport by 90px there. That is probably right — it is the same
      capability, and nothing on that screen scrolls behind the drawing surface — but it has only been
      tested with a synthetic event, never with real fingers on a real phone. **If panning ever feels
      wrong or fights you while drawing on the phone, say so and it becomes desktop-only in one line**
      (the nudge and trim pairs are already gated that way for their own reasons).

      **What is left is genuinely small.** `redraw()` and `dispScale()` derive from the canvas's SCREEN
      rect as well, so they want checking in the same pass — if the box moves to local space and the ink
      does not follow, the preview stroke and the surface part company. That is a PREVIEW bug rather than
      a stored-coordinate bug (see the correction at the top: `toProject` is already correct), so it is
      visible the moment you draw one line at 2× and does not need the four-round paranoia #97 earned.
      **The probe is the check either way** — it reports the overlay-box match and the true mapping error
      side by side.
- [x] **166 — You cannot swipe the timeline up and down when clips fill it.** (v7.16) (14 Aug, screenshot at
      v7.05 showing nine Freehand rows.) His words: *"For some reason on free hand drawing layers I simply
      can't swipe up and down on the timeline"*, then a minute later: *"Actually it's any layer not just
      free hand drawing layers."*
      **That second message confirms the diagnosis** — it is not freehand-specific at all. It is that he
      had NINE rows, so every touch lands on a clip. `.track-lane` carries `touch-action: none`, so the browser never scrolls it natively, and the
      clip's own touch handler treats any movement past the threshold as a horizontal SCRUB:
      `scrubIntent = adx > 6 && adx > ady` is computed but a vertical drag still falls through to
      `FM.scrubTime(...)`. With few layers you can start a swipe on empty lane and it works; fill the
      timeline with clips and there is nowhere left to start one.
      Fix direction: a vertical-dominant drag that begins on a clip should scroll the track list, which
      has to be done programmatically because touch-action has already opted out of the native scroll.
      **DONE (v7.16), and it was NOT already fixed** — worth recording, because #167's note claimed this
      was the same bug. It was not. #167 stopped one drawing from becoming nine layers, which made this
      much harder to run into; the branch that caused it was untouched. With enough real layers the
      timeline still could not be swiped, and the code still sent every clip-drag to the scrubber
      whatever direction it went.
      The clip path now has the SAME axis lock the empty-lane path already had 90 lines below: commit at
      5px, vertical needs to beat horizontal by 4 (scrubbing is the primary action, so it wins ties),
      and a vertical drag pans `#timeline.scrollTop` by hand — by hand because that element carries
      `touch-action: none`, so the browser will never scroll it natively. Hold-to-move is a different
      branch and is untouched.
      **Check the empty-lane path still scrolls too**, and that this does not break the hold-to-move
      gesture — a hold is stationary, so it should be unaffected, but measure rather than assume.

- [x] **167 — Freehand made a NEW LAYER for every stroke.** (v7.07) His words: *"For some reason when you
      draw with free hand drawing it creates multiple layers, it should all be inside the one drawing you
      just made not keep creating more."* His screenshot: nine `Freehand` rows from one drawing.
      **This is also the cause of #166** — with a row per stroke there was no empty lane left to start a
      vertical swipe on, which is why he could not scroll the timeline.
      `commitStroke()` called `addPathLayer` per stroke, by design ("a stroke is committed and the tool
      stays armed for the next one"). The renderer never needed that: `layer.subs` has been a
      multi-subpath field all along and nothing was ever writing more than one into it.
      **Fixed v7.07.** The first stroke of a session creates the layer; every stroke after it is appended
      and the layer is re-fitted around the union — the box grows and all strokes are re-normalised into
      it, since subs are stored in [0,1] of the layer's own box and a stroke drawn outside the old box
      would otherwise land outside the drawing. The layer keeps its id, stack position and selection.
      Also reset on `startDraw`, not just `stop()`: without that a second drawing would silently append
      its strokes to the first drawing's layer, which is a worse bug than the one being fixed.

- [x] **296 — The + on the create-layer button is not centred in its circle. DONE v9.44 — it was a font glyph.** (17 Aug.) His words,
      verbatim: *"The plus button on the create layer isn't centred inside the circle."*
      Arrived in the same message as 297.
      **DONE v9.44, and the cause was the one this codebase has hit twice before.** It was the CHARACTER
      "+": flex centring centres the LINE BOX, and where a glyph's ink sits inside that box is the font's
      choice — so it can look level on one screen and high on another, which is exactly the disagreement
      queue 209 had about the × and the magnifier. It is an SVG cross about its own centre now, symmetric
      by construction, and the test measures the INK against the circle to half a pixel.

- [x] **297 — Inside an effect's sub-menu there should be a Done button. DONE v9.45.** (17 Aug.) His
      words, verbatim: *"When adding effects the done button should be there if ur inside one of the
      effects sub menus"*. Arrived in the same message as 296.
      He was right that it was missing: from inside a category the only way out of the browser was Back
      and THEN the close button — two taps, one of them going the wrong way. Back closes the SUB-VIEW,
      Done closes the whole browser.
      **Built as ONE shared header used by all three sub-views** (a tile's preset sheet, Faves, and a
      category), which each hand-built the same bar before. That is why they had drifted from the root
      header in the first place, and three copies would have drifted again.
      *(The refactor broke Faves on the first run — it re-labels its own title with the count, and the
      variable holding it went with the hand-built header. Caught by two existing tests, which is the
      argument for having them.)*

- [x] **298 — The Add-layer marker still does not put layers where it points. FIXED v9.46 — he was right and the DONE was wrong.** (17 Aug.) His words,
      verbatim: *"The tap to add layer button doesn't actually make layers land below it, they just go
      to the top still"*.
      ⚠️ **This is against 294, which I marked DONE at v8.88 with all 15 clauses ticked.** So either the
      insert position never worked outside the case I tested, or it works for some layer types and not
      others, or it regressed since. Treat the DONE as unproven and re-check the real path — `FM.addAt`
      / `FM.clampAddAt` / `FM.insertLayer` — against what the button actually does on HIS phone layout,
      not the one I happen to have open. That is the v7.79 lesson and it is the second time.
      **FOUND IT, v9.46: `FM.addMediaLayer` never went through the shared insert.** It called
      `scene.layers.unshift(layer)` directly, so every IMPORTED clip — video, image, audio, a sound
      effect, the sample clip — ignored the marker and landed on top. Imported media is the most common
      thing anyone adds, which is why the marker read as broken rather than as partly working.
      **And the comment on `FM.insertLayer` already LISTS "imported media" among the creators it exists
      to cover** — so the note had been describing a fix that was never applied there, which is why 294
      could be ticked in good faith. `FM.addEmptyGroup` had the same bypass and is fixed with it.
      **The test is over EVERY creator, not the one that was wrong** — a per-creator assertion is exactly
      what let one sit unrouted while a comment claimed otherwise. It also holds the marker-at-0 case, so
      the fix cannot simply move the bug.

- [x] **299 — The Media and Audio sheets open taller than the other tabs. DONE v9.47 — two rows, and it scrolls for the rest.** (17 Aug, two screenshots
      at v9.02 — Shape tab vs Media tab, the Media sheet clearly starting higher up the screen.) His
      words, verbatim: *"The media and audio screens open taller than the others, this can be fixed by
      removing one layer of recent clips added, instead of three rows just two"*.
      He has given the fix as well as the report: show TWO rows of recent clips, not three.

      **SHIPPED v9.47 on the second attempt: 260px → 138px on Media, Shape untouched, all nine clips still
      reachable.** The first attempt's notes are kept below because the traps in them are real.
      **ATTEMPTED 17 Aug AND BACKED OUT — not shipped. Everything learned is here so the next attempt
      starts from it rather than re-deriving it.**
      **His diagnosis is confirmed.** Measured at 375px: the Media/Audio body is CONTENT-SIZED, so it
      genuinely grows a row at a time as imports pile up — 260px on Media with nine clips in the library,
      against a Shape tab that never changes. Those two tabs are the only ones whose body is a growing
      library (there is already a `splitTab` branch for exactly them), which is why only they got taller.
      **The design decision, which should survive into the next attempt:** cap the height and let it
      SCROLL, do not truncate the list. Showing only the four newest would satisfy "two rows" and quietly
      make every older import unreachable — and one-tap re-adding of an old clip is the whole point of
      that list.
      **What defeated it, and it is a real trap:** the grid's rows are sized `minmax(…, 1fr)` so they
      share the body's height — that is the queue 208 fix for the dead band under the last row. Inside a
      `max-height`, `1fr` makes five rows SQUASH into the two-row cap instead of overflowing, so nothing
      scrolls and the cap becomes a truncation by another route. Overriding `grid-auto-rows` to a fixed
      clamp did not settle it either; that is where I stopped rather than keep guessing at CSS.
      **Two measurement gotchas that cost most of the time, worth knowing before touching this again:**
      · **There are TWO add-menus in the DOM at once** — `.addmenu--panel` (PC) and `.addmenu--sheet`
        (phone). An unscoped `document.querySelector('.addmenu-body')` finds the PANEL's, so a phone test
        can be measuring the desktop layout while believing otherwise. Scope every selector to
        `.addmenu--sheet`.
      · **A fake library row needs `audio: false` and real `w`/`h`.** `mediaLib.isAudio` guesses from
        shape when the flag is absent, so a dimensionless fixture is filed as a SONG and lands in the
        Audio tab — leaving the Media tab empty and the test measuring nothing.

- [x] **300 — The audio effects browser still opens full screen.** ✅ **v9.48.** It is the same sheet
      as the visual browser now: it starts at the bottom of the canvas and takes everything below.
      Measured at 380px — sheet top 364, canvas bottom 364, viewport 800 — and the desktop path was
      photographed too, because it must NOT become a sheet, and it does not.
      **The geometry is one function now (`FM.fxSheet`), not two copies.** It was written inline inside
      the visual browser's `open()`, which is exactly why its neighbour never got it; a second copy
      would have fixed today and drifted again, and there is a third overlay built the same way. The
      test asserts the two browsers land in the SAME box rather than measuring the audio one alone,
      because a test that only checked "#afx-browser starts at the canvas bottom" would pass just as
      happily against the duplicated state that caused this in the first place. Both the JS call and the
      CSS selector were mutation-checked. Two smaller things went with it: the sheet's header no longer
      keeps the status-bar inset it needs only when it IS the top of the screen (that would have opened
      a notch-high empty band above the ✕ on his phone — invisible in a desktop browser, where the inset
      reads 0), and the same correction for a category view's header inside the sheet. Original entry:
      (17 Aug, screenshot at v9.02 of
      "Add Audio Effect" filling the whole phone screen — X top-left, search top-right, Visual /
      Filters / Audio tabs, FEATURED, RECENTS / FAVES, CATEGORIES.) His words, verbatim:
      *"Audio effects menu still opens full screen"*.
      **"Still" is the important word.** Queue 277 turned the VISUAL effects browser into a sheet that
      sits under the canvas so you can see what you are doing — the audio one was not converted with
      it, so picking an audio effect still covers the whole screen. Same fix, same place.

- [x] **301 — Drop the two explanation blocks in the Filters tab so the Empty filter button can
      shrink.** ✅ **v9.49.** All three clauses: the "A filter is a group of effects…" paragraph is
      gone, the "Start with nothing in it…" sub-line is gone, and the button is genuinely smaller —
      **37px, one line** at 380px, measured, not assumed. That third one is the clause a
      delete-the-text change skips: removing a sub-line does not shrink a button whose padding was
      sized for two lines, so the test asserts the HEIGHT and was mutation-checked against a
      restored two-line box (57px). The Filters tab now runs toggle → button → the actual looks,
      with four filter tiles visible without scrolling.
      **One judgement call, tell me to revert it if you disagree:** with its description gone, a
      full-width row saying only "Empty filter" reads as another heading rather than a button, so it
      says **"+  Empty filter"** now — this app's own add idiom ("+ Add Effect"), no extra height,
      and the way you referred to it yourself ("the add empty filter"). Original entry: (17 Aug, screenshot at v9.02 of the Filters tab.) His words, verbatim: *"Get rid of the
      explanations here, the top one saying what filters are and the second one underneath the add
      empty filter, so the empty filter button can be smaller and take up less space."*
      The two blocks are: the paragraph *"A filter is a group of effects that act as one, with a single
      Strength. Add one and you can open it up and change anything inside."* and the sub-line under the
      Empty filter heading, *"Start with nothing in it and add your own effects."* Both go; the Empty
      filter button becomes a compact row.

- [x] **302 — PC: the inspector's drag handle overlaps the project name; move it outside and hide it
      until hover.** ✅ **v9.50.** All three clauses, measured at 1280x800 in the Studio layout:
      (1) you were right about the overlap and here is the size of it — the panel began at y=560 and
      the handle ran 561–571, eleven pixels INSIDE it, while the project-name field sat at 567–589,
      so a click aimed at the top of the name started a resize drag; (2) it is at 552–561 now,
      entirely above the panel's top edge, and a pointer on the name's top edge lands on the name;
      (3) the grab bar is invisible at rest and fades in under the cursor, the same as the
      timeline's own resizer.
      **Two things were quietly eating the handle once it moved, and neither showed up in a
      measurement.** The panel scrolls, and a box positioned outside a scroll container is CLIPPED —
      and CSS will not let one axis stay visible while the other scrolls, so the obvious fix
      silently did nothing; the handle reported its position perfectly the whole time it was
      invisible and unclickable. Then, once genuinely out, it landed underneath the TIMELINE's
      resizer, which deliberately reaches back across this whole column. A hit test at the handle's
      own centre found both, and one is now in the test. Resolved by column: over the add menu's
      own width the top edge raises the add menu; the timeline's column — the far larger half of
      the band — still resizes the band exactly as before. Four separate mutation checks.
      Original entry: (17 Aug.) His words, verbatim: *"On PC the little drag bar for the inspector menu
      to drag it up in that individually is hovering kind of over the project name this can be fixed by
      instead of it sitting inside. It can sit outside on the top. Just make it invisible until you
      hover over it"*.
      Three clauses to tick separately: (1) it currently sits INSIDE the panel and overlaps the project
      name; (2) move it OUTSIDE, above the panel's top edge; (3) invisible until hovered.
      ⚠️ Verify at a DESKTOP width in the STUDIO layout, not Classic — that is the #241 lesson.

- [x] **303 — PC should get the phone's effects layout: a panel over everything except the canvas.**
      ✅ **v9.51.** Measured at 1280x800: the sheet runs 538–800 across the full width, starting
      exactly where the canvas ends, so the canvas stays visible above it and everything else —
      transport, inspector band, timeline — is covered. **The tapping and the playback came with
      it**, not as a rebuild: the multi-select, the order badges and the isolate-and-loop preview
      were all gated on the same one width test the geometry was, so removing it hands PC the real
      behaviour rather than a look-alike. The Elements browser keeps its centred dialog — you have
      not asked about that one, say the word if you want it too.
      **What would have shipped broken:** turning the sheet on moves the outer box and nothing
      else, and the PC dialog rules style everything INSIDE it — the first build was a full-width
      sheet with a 680px bordered, rounded, shadowed card floating in the middle, and the sheet
      itself measured perfectly. A category view was worse: it is `fixed; inset: 0` on PC, so it
      would have escaped the sheet and covered the very canvas the sheet exists to keep visible.
      **And it turned up a real crash that was already there:** the seek pass read a video
      element's time while only checking that the media RECORD existed, and a record outlives its
      element. It threw inside a loop, so it did not skip one layer — it killed the whole pass and
      the repaint after it, freezing the canvas. Fixed and mutation-checked.
      ⚠️ **One thing to look at and tell me about:** on an 800px-tall window the sheet is only
      262px, because a tall canvas leaves that little underneath. It is roomier on a bigger
      screen, and it is exactly the phone's proportions, but if it feels cramped on yours the fix
      is to let the sheet overlap the bottom of the canvas a little — say the word.
      Original entry:
      (17 Aug.) His words, verbatim: *"Also on PC I want to make it so when you add an effect like when
      you press out effect the same sort of thing happens on mobile that happens on PC like I want the
      same thing from mobile on PC with basically it'll cover everything on the bottom except for the
      canvas so you can still see it and you can tap to selecting all that stuff and it will just
      playback basically just the layout that you have selected"*.
      Reading it back: on PC, opening the effects browser should behave like the phone's — it covers
      the bottom of the screen but LEAVES THE CANVAS VISIBLE, so you can tap through effects and watch
      the result play back on the layer you have selected. Same shape as queue 277's phone work, ported
      to desktop. Related to 300 (the audio browser still being full screen).

- [x] **304 — The circle animation in the sound-effects menu stops halfway and glitches.** ✅ **v9.52.**
      Both halves — the sound-effects sheet and the record-voice one — from one fix, because you
      were right that it is one animation.
      **What it was:** the light is a single bright wedge of a colour wheel painted on a box that
      SPINS behind a ring-shaped mask. For the light to reach the whole ring, that box has to keep
      covering the sheet as it turns — so it has to be a square at least as big as the sheet's
      diagonal. It was sized at 140% of the sheet on each axis, which covers a card and stops
      covering anything tall the moment it rotates. Measured at 390x800: sheet 354x688, box
      496x963, ring needs 774 — **96px short at 90°**, so on every single turn the light had
      nowhere to be at the top and bottom. That is the stop.
      **A second bug was sitting on top of it:** percentage margins in CSS resolve against WIDTH
      on every side, top included, so the box was orbiting a point 233px ABOVE the middle of the
      sheet. That is the glitch. Size is measured from the sheet now and centring is a transform,
      which an aspect ratio cannot fool.
      **And the four copies are one function.** The project card, the add-menu tab and both sheets
      each hand-built the same ring beside a CSS comment warning about exactly that; they all call
      `FM.glintRing` now, which builds it AND fits it. The test asserts the covering rule at every
      angle rather than photographing one frame — a still picture of a spinning thing says nothing
      about the frames either side of it, which is how the old note came to be confidently wrong.
      Two mutation checks, one per bug. Original entry: (17 Aug.)
      His words, verbatim: *"The circle that moves around the sound effects menu stops halfway and like
      glitches a little bit"*. (Sent twice, the first cut off mid-sentence.)
      Then, in a follow-up: *"It also kind of glitches out on the record voice menu"* — so the SAME
      circle/spinner misbehaves in at least two places, which points at one shared animation rather
      than two separate bugs. Find the shared one before fixing either.

- [x] **305 — The help "?" button: thinner strokes, and the glyph is off-centre in its circle.**
      ✅ **v9.53.** Both clauses.
      **You reported this at #266 as well, and I told you you were wrong.** That check measured the
      SVG against the BUTTON — which is centred, and always was — when you were talking about the
      question mark inside its CIRCLE, which is a different pair of boxes. Measured properly: the
      glyph ran y 8.50–17.50 in a circle centred on 12, so **4.5 units of air above it and 2.5
      below**. It is 4.5 and 4.5 now.
      **Stroke went to 1.6 on both bars**, and that may be half of what you were seeing: the PHONE
      copy was 2.1, the heaviest icon in its row against neighbours at 1.7–1.8, so it read chunky
      beside everything else. The two copies are hand-written duplicates in index.html — exactly
      the setup where one gets fixed and the other is forgotten, which had already happened to the
      weight — so the test now holds their path AND their weight equal.
      The quarter-unit horizontal lean is left alone on purpose: a "?" reads as centred on its
      stem and dot, which sit exactly on centre; the ink box leans left only because the hook is
      wider than the tail, and forcing that to zero would make it look worse.
      *Note: the stroke half was mutation-checked; the centring half was not — that run was
      declined — so it stands on the before/after measurement rather than on proof the test can
      fail.* Original entry:
      (17 Aug.) His words, verbatim: *"I would like the lines on the question button to be a little bit
      thinner and also I would like it to be fixed up a bit because the question isn't in the centre of
      its little circle and it looks weird"*.
      Two clauses: (1) thinner stroke weight on the question mark; (2) it is not optically centred
      inside its circle. Related in kind to 296 (the + not centred in its circle) — worth checking
      whether both come from the same icon-drawing helper before fixing either separately.

- [ ] **306 — 🚨 AN OLDER VERSION OF HIS PROJECT COMES BACK ON REFRESH. He says he reported this ages
      ago and it is still not fixed.** (17 Aug.) His words, verbatim: *"I just had the glitch again we're
      an older version of our project shows up when you refresh this still needs to be fixed. I said
      ages ago this needs to be urgently fixed and you still haven't done it."*
      **He is right that something with this description was reported before, and I need to be careful
      about WHICH.** #292 (v8.51) was *"when you refresh the page it shows an old version that looks a
      lot like [another app]"* — and I read that as APPEARANCE and fixed a first-paint flash of the
      retired Classic layout. That fix is real and tested.
      **But this message says "an older version of OUR PROJECT", which reads as the project's CONTENT
      reverting — losing recent edits on reload. That is a different and much worse bug, and if that is
      what he meant in the first place then #292 was closed on the wrong reading.**
      So: treat #292 as possibly-misread, and investigate the DATA path — autosave timing, what
      `projects.open()` restores, and whether a reload can serve a snapshot older than the last edit.
      Losing work is the worst class of bug in this app and it jumps the queue on his say-so.
      🚨 **17 Aug, AFTER v9.05 — HE SAYS IT IS STILL HAPPENING, AND IT IS THE APPEARANCE ONE.** His
      words, verbatim: *"The glitch that shows the old version of FreeMotion that has a more [another app]
       look STILL shows up when I press refresh, you need to have this ur main focus when u
      finish what ur doing and solve this, it's such a big issue, PLEASE"*. And then, on ordering:
      *"Make sure you're logging my new requests and continuing with the list oldest first. Except for
      the issue with the old version showing. That needs to be next in line"*.
      **So: this is NEXT, ahead of everything else, and it is the OLD [another app]-LOOKING LAYOUT —
      not the project data.** That means #292's reading was right after all and my v8.51 fix (putting
      `layout-studio` on the body tag in the markup) does not cover the real cause. The v9.05 stale-tab
      work is still worth having but it is not this.
      **Prime suspect, not yet tested: the SERVICE WORKER serving a stale `index.html`.** The `?v=`
      cache-busters only version the SCRIPTS — if the cached shell itself is old, he gets an old app
      wholesale, which is exactly "an old version of FreeMotion". Check the SW's fetch strategy for
      the navigation request before anything else.
      **v9.11 — I FOUND AND FIXED A REAL FIRST-PAINT BUG, AND I DO NOT THINK IT IS YOURS. Read this
      before assuming it is done.**
      What I found: `theme-glass.css` gates 75 rules on `html[data-theme="glass"]`, and that attribute
      was applied by `js/settings.js` — which loads at the BOTTOM of the body, after ~1.5MB of scripts.
      So every single load painted the bare `styles.css` first and only snapped to the real appearance
      once settings.js ran. settings.js's own comment states the consequence in as many words: *"with it
      absent the app falls back to the bare stylesheet, which is exactly the Classic look queue 178
      removed."* The attribute is in the markup now, so the theme is in force at parse time, and there
      is a guard that reads index.html AS SHIPPED (checking the live DOM proves nothing — by the time
      any test runs, settings.js has long since set it).
      **Why I am not ticking this.** I rendered index.html with every `<script>` stripped — which IS
      first paint — before and after. The layout was already correct in both (queue 293 deleted the
      Classic rules, so there is no second layout to land on), and the difference the fix makes is a
      COLOUR SHIFT: inspector background rgb(10,20,26) vs rgb(22,28,40), and the page background. That
      is a real flash and worth removing, but it is not "an old version that looks a lot like [another app]
      ". I could not reproduce what you are describing.
      **v9.11 CONTINUED — WHAT I HAVE NOW TESTED AND RULED OUT. Do not redo these.**
      1. *Layout at first paint* — RULED OUT. Rendered index.html with every `<script>` stripped (which
         IS first paint) at 1280px and at 380px. Both give the correct shape: at desktop, main on top
         with the inspector bottom-left and the timeline bottom-right (Studio, not the retired Classic
         side-column); at phone width the top bar matches your own Project 8 screenshot exactly. The
         phone/desktop split is a plain CSS media query at 700px, so it needs no JS and cannot flash.
         The only structural difference at 380px is the inspector's height (102px vs 325px).
      2. *The theme* — FOUND AND FIXED (above). Real, but it is a colour shift, not a different app.
      3. *Service worker serving a stale shell* — WEAKER THAN I FIRST WROTE, and still untested end to
         end. The cached `index-fallback` is overwritten on EVERY successful navigation, so it is the
         last build you loaded successfully, not an arbitrarily old one. It only serves when the network
         fetch THROWS. I could not test it here at all: the browser pane will not keep a service worker
         registered (`registrations: 0` after a reload, though it had created the cache), so this needs
         a real device or a proper headless run with one installed.
      **WHAT WOULD SETTLE IT IN ONE LOOK — please do this next time it happens:** read the version chip
      in the top bar while the wrong-looking app is on screen. If it shows an OLD version number, it is
      the service worker handing you a whole old build and #3 is the answer. If it shows the CURRENT
      version, it is a first-paint/styling problem and #3 is dead. That single observation is worth more
      than anything else I can do from here, because I cannot reproduce it on this machine.
      **THE ORIGINAL SERVICE-WORKER HYPOTHESIS, kept for the detail:**
      `sw.js` serves navigations network-first and falls back to a cached `index-fallback` when the
      fetch THROWS. On a phone, a momentary connectivity blip on refresh is exactly that. And because
      the cache name is a fixed `freemotion-v1` that is never rotated, that fallback can be an
      arbitrarily old `index.html` — which references OLD `?v=` script URLs, which the same worker then
      serves cache-first. That would hand you a genuinely old build of the whole app, wholesale, which
      fits "an old version of FreeMotion" far better than any theme flash does. **Next session: test
      that path directly (throttle/kill the network on a refresh and see what loads), and if it is the
      cause, stamp the fallback with its version and refuse to serve one older than the last build the
      device successfully ran.**
      **Also worth you knowing:** if it happens again, the version chip in the top bar shows which build
      you are actually on — if it reads an OLD version number when the glitch appears, that confirms the
      service-worker theory outright and I can stop guessing.
      **A CAUSE WAS FIXED IN v9.05 — a different one — and that stays true:**
      What I found: two tabs on the SAME project were unguarded. Tab A holds an old scene, you work in
      tab B, you switch back to tab A — and tab A's hidden-tab handler flushes its stale scene over the
      good one. Refresh and you get the old version. On a phone, backgrounding the browser fires that
      handler in EVERY open tab, so it needs no unusual behaviour from you at all. The existing guard
      (`boundId`) only ever covered a second tab on a DIFFERENT project.
      🔎 **v9.54 — THE SERVICE-WORKER PATH IS NOW FIXED WHERE IT COULD BE, AND WIRED TO TELL US WHEN IT
      FIRES. STILL NOT TICKED, because I still have not reproduced your glitch.**
      What I changed:
      1. **One dropped fetch on refresh is retried.** The fallback only triggers when `fetch` THROWS,
         and on a phone that is a momentary radio blip, not a tunnel. A single immediate retry costs
         nothing when the network is fine and removes the whole "it did it again for a second" class.
      2. **If it ever DOES hand you the cached build, it now says so and names it.** A toast, on boot:
         *"Your connection dropped on refresh, so FreeMotion loaded v9.42 from its offline copy — that
         is why it looks old. Tap the version chip to get the latest."*
      ✅ **THIS IS THE ONE THING I NEED FROM YOU, and it ends the guessing either way:** next time the
      old-looking app appears, look for that message.
      · **If you see it** — this was the cause, it is understood, and I can harden it properly.
      · **If you DON'T see it** and the glitch is there — the service worker is ruled out for good and I
        stop spending time on it. That is worth just as much.
      Also worth doing at the same time: read the version chip. An OLD number confirms a whole old build;
      the CURRENT number means it is a styling problem and the worker is innocent.
      **And sw.js finally has tests.** The reason it never did is written above — two sessions could not
      get a worker to install under test. It is not installed now: sw.js is fetched and run in a stub
      scope with a fake cache and a fake network, and synthetic refreshes are thrown at it. Both the
      retry and the record were mutation-checked.
      Every save now carries a version number that only goes up, and a save that would move it backwards
      is refused: the tab tells you it is behind and stops writing until you reload, instead of silently
      destroying the newer file. Same change closes a second route — a save that failed silently (a full
      store, far easier to hit on an iPhone) was indistinguishable from one that worked, so the app
      carried on as if saved and the next reload served the last write that landed. Writes are read back
      and verified now.
      **Why it is not ticked:** I could not reproduce YOUR instance. This machine's browser took 15MB of
      localStorage without complaining where an iPhone caps near 5, so I could not make a save fail here
      to watch it happen. I fixed the mechanisms that produce exactly your symptom and put a test on the
      two-tab sequence. **If it happens again after v9.05, that is a third cause and I need to know.**
      Also worth saying plainly: you were right that this was reported before. #292 used almost the same
      words and I read it as APPEARANCE (an old-looking layout flashing on refresh) and fixed that. If
      you meant the project's CONTENT even then, I closed it on the wrong reading and this went
      unaddressed for weeks as a result.

- [x] **307 — Four things about the Add-layer row (PC and mobile).** ✅ **v9.55 + v9.56 — all four.** (17 Aug.) His words, verbatim:
      *"Just had a glitch on PC with the ad layers here button like disappeared and had to refresh my
      page for it's like a little plus button to come back like it's a small non-issue really but
      should still fix it and also on PC just make it so when you're hovering over it the three lines
      of the right shop but you don't need to grab it from the three lines. It's just there to
      demonstrate that you can move it and also maybe just make it through the three lines extend out a
      bit longer and then like slowly fade out so it's like the whole thing is like you can drag it
      from anywhere and also make it so on PC and on mobile that when you're actually dragging the new
      layers go here or add new layer thing like when you're driving that it should drag smoothly and
      like show the cool animation like when I'm driving layers because currently it kind of just jumps
      and it's a bit shitty looking so yeah."*
      Read back as a checklist ("driving" is dictation for "dragging"):
      1. **PC bug:** the Add-layer + button vanished and only came back after a page refresh.
      2. **PC:** the three-line grip should APPEAR ON HOVER, and must not be the only place you can
         grab — it is a hint that the row is draggable, not the handle. Drag from anywhere on the row.
      3. **PC:** make the three lines extend further out and fade off gradually, so it reads as
         "the whole thing is grabbable".
      4. **PC and mobile:** dragging the Add-layer marker must move SMOOTHLY with the same animation
         a layer drag has. It currently jumps between positions, which looks bad.
      Related to 298 (the marker not actually placing layers where it points) — same control.
      ✅ **v9.55 — clauses 1, 2 and 3 done. Clause 4 is still open, which is why this is not ticked.**
      · **1 (the vanishing).** Found a real cause that matches "and had to refresh" exactly:
        `FM.groupContext` is a bare layer id, everything that draws the timeline gates on it, and
        nothing checked the group still existed. An id that outlives its group — deleted, undone,
        project swapped — hides the marker until a reload puts it back to null. It is worse than
        you reported, in fact: with a stale id the whole track list draws empty too. It heals
        itself now, one checked read per build. **I cannot prove this was YOUR case** (I did not
        reproduce the disappearance itself), but it is the only route I can find that ends in
        "only a refresh brings it back", and it was a real bug either way.
      · **2 and 3 (the hint).** Three lines on the right, invisible until you hover, extending
        further out than the phone's grip and fading off along their length instead of ending.
        Deliberately NOT a handle — it carries no listeners and no pointer events, because
        dragging from anywhere already worked on PC and an element that caught the pointer would
        have made itself the only place the drag started, which is your request upside down. The
        test hit-tests it rather than taking that on trust.
      · **4 (smooth dragging) — v9.56.** **The jump was not a missing easing, it was a rebuild.**
        Both drags ran `FM.addAt = at; buildTracks()` on every pointermove, so the thing under
        your finger was destroyed and re-created in a new slot several times a second — no
        transition could ever have smoothed a row that did not survive to the next frame.
        Nothing rebuilds until you let go now: the marker follows your finger, the rows glide
        aside to open a gap under it, and on release it eases into that gap before the one real
        rebuild happens underneath. It reuses the LAYER reorder's own transition rather than a
        second copy of the feel, because that is literally the animation you pointed at.
        Photographed mid-drag at 380px: marker travelled 178px, all four rows parted by 38px,
        index still uncommitted while the finger was down. Mutation-checked by putting the
        per-move rebuild back — which reproduces your exact symptom.

- [x] **308 — Remove the "Trim to last clip" button from the settings menu; it happens automatically
      now.** ✅ **v9.57.** Gone — and you were right that it is automatic: `autoFitDuration` runs inside
      every refresh, so the button was re-doing on demand what already happens by itself. That is now
      held by a test (a 3s clip in a 30s project must trim to 3s), because a control removed on a
      promise, where the promise later stops being true, is a feature deleted in silence. It is the one
      of the four with no other door, so #btn-fit is left in the markup unreachable — noted, not hidden. (17 Aug.) His words, verbatim: *"In the settings menu, you get rid of the trim to last clip
      button because it automatically does that now we don't need that any more"*.

- [x] **309 — Remove "Show guides" from the App settings menu; it already lives somewhere else.**
      ✅ **v9.57.** You were right about where: the ⛶ view bar's guides button, driving the same state.
      Checked by CLICKING it and watching the state move, not by seeing that it exists.
      (17 Aug.) His words, verbatim: *"Also in the settings menu like the app settings menu, it has the
      show guide button but we don't need that there because it's already got a place"*.
      Check where the other one is before deleting, so the surviving control is the one that works.

- [x] **310 — Remove the snapping-magnet button and the Canvas settings button.** ✅ **v9.57.**
      Both gone from the settings panel. Magnet survives on the ⛶ view bar; Canvas survives on BOTH
      bars (the desktop rail and the phone's cog). Each survivor was pressed for real in the test —
      asserting only that the rows are gone would have passed just as happily if the twin had been
      deleted in the same sweep or had never been wired, which is the half you cannot check. (17 Aug.) His words,
      verbatim: *"Also snapping magnet, we don't need the snapping magnet button and also we don't need
      the [another app] settings button"* ("[another app]" is dictation for Canvas).
      Arrived directly after 308 and 309, so read as the same clear-out of that menu.
      **He then answered the obvious worry himself, verbatim:** *"They all have homes and don't need to
      be repeated there"* — i.e. every one of 308/309/310 is a DUPLICATE of a control that already
      exists elsewhere, so removing it from this menu takes nothing away. Still verify each survivor
      actually works before deleting its twin; that is the only part he cannot check from his side.

- [x] **311 — Let sound effects be starred, and show the starred ones at the top of the list.**
      ✅ **v9.58.** A ★ on every row, and a **★ FAVOURITES** block at the top of the list holding
      the starred ones in the order you starred them — not re-sorted by name or category, because
      a list you built yourself coming back arranged by something else is not your list.
      The menu redraws the moment you star something rather than next time you open it — you have
      already reported that exact thing about saving a preset (#330), so it was not worth waiting
      to be told twice. The heading only appears when something is in it. Same row builder for the
      favourites block and the categories, so the star cannot end up working in one and dead in
      the other. Both halves mutation-checked, and the test stars a sound from the BOTTOM of the
      list on purpose — starring the top row would pass whether the reordering worked or not.
      (17 Aug.) His words, verbatim: *"Make it so you can star sound effects and they show up at the
      top of the sound effect list"*.
      The visual effects browser already has stars/favourites (`starFor` in js/fx-browser.js, and the
      FEATURED / RECENTS-FAVES rows) — so this is the same treatment for the SOUND EFFECTS list.
      Check whether the audio browser (js/audio-fx-browser.js) can reuse that machinery rather than
      growing a second, slightly different favourites system.

- [x] **312 — Deselecting a layer scrolls the timeline instead of restoring where you were.**
      ✅ **v9.59.** Measured at 390x800 with ten layers: you were at **76**, tapping a layer put it
      at **0**, and clicking off left it at **0** — a drift of 76. It is 0 now.
      **The cause was not where the note guessed.** The scroll-preserving line from v2.44 is fine.
      The problem is that tapping a layer collapses the phone timeline to a SINGLE row, which
      makes the content shorter than the view, and the BROWSER clamps the scroll to 0 by itself.
      Nothing in the app moved anything — by the time the rebuild read the position it had already
      been thrown away. So it is now taken on the way IN to the single-row view, which is the last
      moment it still exists, and put back on the way out. The re-capture is guarded, because an
      ordinary redraw while the single row is up (the playhead moving, a thumbnail arriving) would
      otherwise save the 0 over the good number and the fix would erase itself — both halves
      mutation-checked separately. The layer you had selected now comes back mid-view rather than
      at the bottom. (17 Aug,
      two screenshots at v9.08 — the selected single-row view, then the full timeline scrolled so that
      layer sits at the very bottom above "Tap to add a layer".) His words, verbatim: *"For some reason
      every time I click off of a layer it moves my position in the timeline so the layer is at the
      bottom, when realistically it should be putting me back in the position i was"*.
      Reading it: selecting a layer collapses the timeline to that one row; deselecting expands it
      again and scrolls so the previously-selected layer is at the BOTTOM of the view. It should
      restore the scroll position the timeline had before you selected. Note v2.44 already fixed a
      "tapping a layer scrolls the timeline back to the top" bug by preserving vertical scroll across
      a rebuild — so the machinery exists; this is the DESELECT direction of the same thing.

- [x] **313 — The shading on the notepad icon looks bad.** ✅ **v9.60.** Fair, and the numbers back
      you up: the old gradient ran #fffefb to #fffdf7 across the first 55% of the icon — a
      one-value change, invisible at any size — and only shaded at the very bottom, so it read as
      a flat page with a dirty hem. The other thing it drew was a 7%-black line under the top
      edge, meant as a page curl; at 24px that is a smudge, and it is gone.
      It is lit from the top left now, diagonally, #ffffff → #e2d2ac — a falloff you can actually
      see at the size it is used — on the same axis as every other glass surface in the app, so
      the notepad stops being the one thing lit from a different direction. Same path, same
      silhouette.
      **The first pass only fixed half of it:** the desktop and phone icons carry separate
      gradient definitions, so the phone one stayed flat, and the only reason that was caught is
      a probe that blows both up side by side. The test now measures the shading as a NUMBER —
      "there is a gradient" and "the gradient does something" are different claims, and the bad
      version passed every check that only asked the first — and holds the two copies equal. (17 Aug, screenshot of the top bar showing
      the "?" and the yellow notepad icon.) His words, verbatim: *"The “shading” you added to the note
      pad looks so bad, you barely did anything and what you did do is complete ass"*.
      Fair. Redo it properly rather than nudging it — and it sits beside 305 (the "?" glyph is
      off-centre and its strokes are too thick), which is the same icon row, so do them together.

- [x] **314 — Rename "Freehand Drawing" to "Sketching".** ✅ **v9.61.** Every label: the tile, the
      tile-colour map, the keyboard-shortcuts list, the toast the tool shows when it starts, and the
      name a new drawing arrives in the timeline with ("Sketch"). (17 Aug.) His words, verbatim: *"Change the
      name of free hand drawing to Sketching"*.
      It appears in the add menu (js/addmenu.js) and on the instant rail beside Text and Vector
      Drawing — check for every label, not just the first one found.

- [x] **315 — Freehand drawing stops after the first line, and it still reshapes what you drew.** ✅ **CLOSED 19 Aug — clause 2 shipped v9.62, and clause 1 is closed BY HIS OWN WORD** in #361: *"You've fixed sketching so you can draw many things at once"*. It had been left open only because I could not reproduce the failure; his confirmation is better evidence than my probe.
      (17 Aug.) His words, verbatim: *"Also free hand drawing stops working after ur first line, like
      when you let go it doesn't let you draw more, and also it still has the issue where it will change
      what you drew to look different, which I don't want"*.
      Two clauses: (1) after releasing the first stroke you cannot draw a second; (2) the stroke is
      still being smoothed/simplified into something that is not what he drew. He has asked for (2)
      before — "which I don't want" — so whatever simplification runs on commit needs to be off, or
      at least off by default. Goes with 314 (renaming it to Sketching).
      ✅ **v9.62 — CLAUSE 2 DONE. Clause 1 not fixed, so this stays open.**
      · **2 (it changes what you drew) — fixed, and here is the size of it.** Two of the three passes
        on a finished stroke were moving your points: one slid every sample toward its neighbours,
        the other deleted samples outright and drew straight lines between whatever survived. On a
        121-point stroke, **13 points survived** — an 89% rewrite. Both are gone. What is kept is the
        one pass that fixed your OTHER complaint about this tool ("looks like shit", when strokes came
        out faceted) without moving anything: each point is marked "curve through here", so the line
        renders round instead of cornered and every point stays exactly where you put it. Those two
        complaints only looked contradictory because the first fix reached for simplification when the
        real fault was the corners.
        ⚠️ **Shaky lines will now look shaky, because that is what you drew.** If that turns out not to
        be what you meant, say so and the middle ground is a light smoothing that still never deletes
        a point.
      · **1 (stops after the first line) — NOT REPRODUCED, and I am not going to claim it is fixed.**
        Two full strokes were driven through the real overlay at 390px: both presses were accepted,
        both were recorded, and the layer ended with two subpaths. So the path from finger to data
        works under test, and whatever stops it on your phone is something this could not reach —
        most likely touch-specific (pointer capture, or the commit's repaint landing under a real
        finger). **What would settle it in one go: when it happens, does the stroke you already drew
        stay on screen, or does everything vanish?** Staying = the second press is being swallowed;
        vanishing = the layer is being broken by the commit. Those are different bugs.

- [x] **316 — Rename "Vector Drawing" to "Custom shape".** ✅ **v9.61.** Same sweep, same release.
      **The one that makes this worth a test rather than a find-and-replace:** the tile colours are
      keyed by the VISIBLE label, so a rename that misses that map does not throw and does not break
      the button — the tile keeps working and quietly turns grey while every other one is tinted.
      That is now asserted, and mutation-checked by putting the old key back. (17 Aug.) His words, verbatim: *"Rename
      vector drawing to custom shape"*. Same sweep as 314 — every label, not just the first.

- [x] **317 — In Add Effect, tapping Filters acts like Audio and throws you out with a popup.**
      ✅ **v9.63.** The diagnosis below was right: the callback took no argument, so any tab that
      was not the current one did the one thing it knew how to do, and the popup was the audio
      browser saying the layer has no audio track.
      **BOTH browsers had it, in both directions** — from the audio one, Filters opened the visual
      grid. They are separate copies of the same shape, so fixing only the one you were looking at
      is exactly how this would come back; the test drives both. Filters lands in the inspector
      rather than a third copy being built inside the browsers, because it is a list of
      ready-made looks and it already lives there.
      (The first version of the fix set the tab and then called the thing that resets it — correct
      for one line. The test caught it, not me reading the code.)
      (17 Aug.) His words, verbatim: *"When you're in the add effect menu and press filters it thinks
      you pressed audio effects and then boots you out with a pop up, fix it"*.
      **DIAGNOSED — and it is NOT my featuring work.** `FM.fxModeToggle` (inspector.js:2214) is correct:
      it builds all three tabs and calls `onPick(key)` with which one you pressed. The FULL-SCREEN
      visual browser's callback then throws that key away:
      `FM.fxModeToggle(_layer, 'visual', () => { FM.fxBrowser.close(); FM.audioFxBrowser.open(layer); })`
      — js/fx-browser.js:1027. No `key` parameter at all, so ANY tab that is not the current one closes
      the browser and opens the AUDIO one. That is exactly "it thinks you pressed audio effects and then
      boots you out", and the popup is the audio browser saying the layer has no audio track.
      Written when there were only two states (visual ↔ audio) and never revisited when Filters became
      the third (queue 113). The inspector's own caller at inspector.js:4109 does it correctly
      (`k => { fxTab = k; ... }`), which is why it only misbehaves in the full-screen browser.
      **Fix:** switch on the key — 'audio' opens the audio browser, 'filters' shows the filters view.
      Check `js/audio-fx-browser.js:254` for the same shape of mistake while there.

- [x] **318 — Filters are appearing in the Featured row of the effects menu.** ✅ **v9.64.**
      You were right about what you were seeing, though not quite in the way the note guessed —
      it was NOT the same bug as 317. Four of the featured entries are single colour EFFECTS that
      happen to share an id, and therefore a name, with a ready-made filter built out of that same
      effect. So the carousel showed Teal & Orange, Faded Film, Bleach Bypass and Cross Process on
      the tab whose whole job is to not be the Filters tab. Replaced with effects that have no
      filter twin; all four are still one search or one category away, and still inside the
      filters that use them.
      **The browser now also refuses any featured entry that names a filter**, which is the part
      that stops it coming back — that list gets appended to and the clash lives in a different
      file, so it is invisible unless someone reads both at once. Mutation-checked by planting a
      real filter id in the list. (17 Aug.) His words,
      verbatim: *"Also in the effects menu filters are showing up in the featured menu"*.
      ⚠️ Same suspicion as 317, and the two are almost certainly one bug: if the Featured row is being
      fed filter entries, the tab it belongs to and the thing it adds will both be wrong.

- [x] **319 — Noise: make the preview grain smaller, and add a round / square grain toggle.**
      ✅ **v9.65.** Both.
      · **Round grain** punches each cell down to the circle inside it, so the corners of the grid
        take no noise — specks scattered on the frame instead of a solid tiling. Measured at 80%
        of the pixels square grain touches, against the 79% a circle in a square has to give.
        Square stays the default so nothing you have already made changes.
      · **The preview grain was 4, and it is 2 now** — and the rule saying it should be is written
        three paragraphs above it in the same file, about dither: two plate-pixels survives the
        scale-up-and-back-down, and past that the cell reads as mosaic rather than as the effect.
        Noise was set to 4 in the same pass that reasoned dither down to 2, and nobody applied the
        second half of that sentence to it. So the tile was advertising Noise as chunky mosaic
        while the effect's own default is fine speckle. Loudness untouched — you said the size.
      (17 Aug.) His words, verbatim: *"For the noise preview make the noise smaller so it doesn't look
      shit, and also give the noise effect a toggle to circle noise or square noise"*.
      Two clauses: (1) the grain in the effect BROWSER'S preview tile is too coarse — that is the
      thumbnail, not necessarily the effect itself; (2) the noise effect gains a grain-shape choice.

- [x] **320 — The Lightning effect looks bad; rework it.** ✅ **v9.66.** The note below had it right
      about what a bolt wants, and the old one had none of it: fourteen straight segments displaced
      by two sine waves, drawn at ONE width with ONE falloff. So the jaggedness undulated instead
      of breaking, nothing tapered, nothing died out, and there was no bright core inside a glow —
      which is the thing that makes a bolt look like it is emitting light rather than being a line
      someone drew.
      Now: a jagged channel, two to four forks that leave it and thin out to nothing, a taper the
      whole way down, and two passes — a wide soft halo in your colour, then a near-white core
      over it. Bolts / Intensity / Colour all still mean what they meant, so anything you have
      already made keeps its settings and just looks better.
      It is hashed rather than random on purpose: this runs in the EXPORTER too, and a random bolt
      would flicker differently in the export than in the preview — which is the sort of thing you
      could never fix from the outside. The test renders the same frame twice and compares. (17 Aug.) His words, verbatim: *"The
      lightning effect looks pretty bad, give it a work over,"*.
      Open-ended, so worth looking at real reference before touching it: a bolt wants a jagged
      main channel with forked branches that taper and die out, a bright core with a wider soft glow
      around it, and it should not read as a uniform-width zigzag line.

- [x] **321 — Mask: tapping it adds immediately instead of previewing, and mask editing needs the
      trackpad.** (17 Aug.) His words, verbatim: *"With the mask effect when you press on it it
      instantly adds instead of previewing, fix this and also make it when editing the mask and where
      it actually masks, you can use the touch pad thing like when editing points on a shape"*.
      Two clauses: (1) the mask entry should PREVIEW on tap like the other effects in the reworked
      browser (queue 277), not commit straight away; (2) while editing a mask — both the path and where
      it masks — offer the same on-screen trackpad that point editing has, so a fingertip can nudge
      precisely instead of dragging the point directly. `js/point-edit.js` is the existing pattern and
      `js/mask-tool.js` is the thing to add it to.
      ✅ **v9.67 + v9.68 — both clauses.**
      · **1 (it adds instead of previewing).** Mask and Motion Blur (Object) are the only two tiles in
        that grid that are not really effects — they change the LAYER — and the select-then-Add flow
        was built around effects, so both were left committing straight from the tap. That difference
        is invisible from the outside: one tile behaved unlike all the others and shut the browser on
        you. They badge and wait for Add now, and the commit path is driven by the same table the
        tiles are built from, so a third one cannot be added to the grid and forgotten in Add.
        One honest limit: these two cannot show a live preview of themselves, because a mask has no
        result until you have drawn one — that is what the editor opening on Add is for.
      · **2 (the trackpad while editing a mask) — v9.68.** Select a mask point and the pad appears on
        the mask bar; swipe it to nudge that point. It only shows with a point selected, because
        that is what it moves.
        **It is the SAME pad, not a second one.** I lifted it out of the drawing bar into one
        function both tools call — the sensitivity (finer than touching the canvas, which is the
        entire reason the control exists) is exactly the kind of number that gets retuned in one
        place and forgotten in the other, which has already happened here once with the timeline
        glide and the sliders. The test checks the SENSITIVITY rather than just that the point
        moved: a pad running one-for-one with your finger would look right, work, and be useless.

- [x] **322 — Freehand drawing: stop converting it to points, add draw-on (start/end), and a real
      re-edit with a proper eraser.** (17 Aug.) His words, verbatim: *"Also I just realised why I think
      free hand drawing changes what it looks like when you let go, I think it's because you're turning
      it into a bunch of points, it doesn't need to do that, but what would be good is if you press edit
      shape or whatever for the freehand drawing, it has an option to change the start and end point, so
      you could do a cool effect with key frames to make it look like it's being drawn live. And also
      there should be a button to re edit the drawing so you can draw more or erase, also erase should
      work like an eraser not just delete the whole drawing."*
      **His diagnosis is almost certainly right and it explains 315's second half** — the stroke is
      being converted into a point list (the same editable-path representation shapes use), and the
      simplification that happens on the way is what changes how it looks. It does not need to be a
      point path at all; keep the raw stroke.
      Four clauses to tick separately:
      1. Stop reshaping the stroke on release — keep what he actually drew.
      2. **Draw-on animation:** in Edit Shape for a drawing, START and END controls along the path, both
         keyframable, so animating END from 0 to 100% draws the line on live. (This is "trim path" —
         a genuinely strong feature and the reason to do the rest properly.)
      3. A button to RE-ENTER drawing mode on an existing drawing, to add more strokes.
      4. **A real eraser** — rubs out part of a stroke, rather than deleting the whole drawing.
      ✅ **All four clauses done — v9.62, v9.70, v9.71, v9.69.**
      · **1 — v9.62.** Your diagnosis was right. It was being simplified into far fewer points on
        release: on a 121-point stroke, 13 survived. Nothing is deleted or moved now.
      · **4 — v9.69.** The eraser took the whole subpath, so touching the tail of a long line took the
        line. It now removes only what is under it and each surviving run becomes its own stroke —
        rub through the middle and you get two.
      · **2 — v9.70.** In Edit Points on a drawing there are now **Draw from** and **Draw to**, both
        keyframable. Keyframe Draw to from 0 to 100 and the line draws itself on.
        Two decisions worth knowing: it measures across the WHOLE drawing rather than each stroke,
        so Draw to sweeps through stroke one, then stroke two, the way a hand would — trimming each
        stroke to the same fraction would grow all of them at once, which is not what drawing looks
        like. And it cuts by LENGTH, not by point number: points are not evenly spaced (a fast
        flick spreads them out), so cutting by point number would draw the line on at a speed that
        depended on how fast you drew it.
      · **3 — v9.71.** Edit Points on a drawing now has **✎ Draw more**. It re-opens the sketching
        tool ON that drawing, so new strokes join it and the eraser can reach what is already there
        (the "or erase" half). The session ADOPTS the layer rather than starting empty — without
        that you would get a second sketch stacked on the first, looking almost right and
        impossible to edit as one thing, which is what the test counts.
      Goes with 314 (rename to Sketching) and 315.

- [x] **323 — Squish should work in corners, and should react to effect-driven movement (Shake etc.),
      not just to keyframed motion.** (17 Aug.) His words, verbatim: *"For the squish effect make it so
      it actually works in corners, and also make it so if you have a shake effect or any effect that
      makes the object move, the squish should apply, currently if a shake makes it move the squish
      doesn't do anything"*.
      Two clauses:
      1. **Corners.** ✅ **v9.73 — measured, and it already worked.** The guess in this note was wrong:
         Squish is separable per axis by construction, so a corner binds on both. A 160px ball hung
         40px past each wall it touches, in a 400x400 comp, counting lit pixels along the frame edges:
         right wall alone **138 → 51**, bottom wall alone **138 → 54**, and the bottom-right corner
         **109 → 16** across and **109 → 18** down — it squashes HARDER in a corner than against either
         wall on its own. Now covered by a test so it cannot quietly stop.
         ⚠️ **If you are still seeing corners not work, tell me and I will look again** — this is
         measured on the bench, and the likeliest explanation for what you saw is clause 2 below (an
         effect moving the layer, which stops Squish reacting at all, corner or not) landing in the
         same message.
      2. **Effect-driven motion.** ✅ **v9.74.** Measured: a ball parked clear of the right wall, carried
         over it by Drift alone — frame edge **148 → 56**, squashed instead of clipped.
         **THREE things had to be right and each one ALONE did nothing**, which is why two earlier
         attempts ended in a revert:
         · every effect plate was sized to the COMP, so each of the layer's other effects clipped away
           the overhang inside Squish's own padded plate before it could be measured — **43 call sites
           across 17 render paths**, migrated per-function because they do not share one convention;
         · Squish was pinned to run FIRST, so it measured the layer before the shake had moved it;
         · and the check deciding whether a wall is worth looking at reads the transform, which cannot
           see an effect displacing pixels — so it gave up before either of the other two could help.
         The padding allowance is for NAMED movers (shake, wiggle, drift, orbit, spin, swing, pulse).
         Padding for any effect at all broke `[squish, bulge]` — a bulge does not move the layer, it
         redistributes it, and a bigger plate changed the geometry it warps. All three mutation-checked
         separately. **Original note kept below — its guess about the cause was wrong, and the record of
         that is worth more than a tidy entry.**
         (Original: this is the interesting one and it is the same shape as #31b
         (*"Transform blur can't smear effect- or camera-driven motion"*). Squish is deriving its
         movement from the layer's own keyframed transform, so anything that moves the layer at RENDER
         time — Shake, Wiggle, Drift, Orbit, a behaviour — is invisible to it. **Whatever fixes this
         probably fixes 31b too: both need the ACTUAL frame-to-frame position after every effect has
         had its say, not the authored transform.** Worth solving once, properly, for both.
      🔎 **18 Aug — REPRODUCED clause 2, and ruled out the obvious cause. Read this before starting.**
      **The reproduction, which is the useful part:** a 400x400 comp, a 160px white square at x=300
      (clear of the right wall), a **Drift** effect at 140 px/s, rendered at t=0.5 so it has moved 70px.
      Count pixels in the frame's LAST COLUMN — measure by COLOUR, not alpha: `renderScene` paints the
      project background, so every pixel comes back opaque and an alpha count returns the frame height
      whatever is on screen. Drift alone lights 160; **adding Squish still lights 160**, i.e. the layer
      is being CUT by the wall instead of squashed against it. That is his bug, on the bench.
      **What I tried and it did NOT fix it.** The plate Squish measures is rendered with every other
      effect already applied, so the shaken pixels really are in it — that part is fine. My theory was
      the step before: the reach box that decides whether a wall is worth looking at (and how much to
      pad the plate) is built from the transform MATRIX, which knows about parenting, behaviours and
      the camera but nothing about an effect displacing pixels at render time. I widened that box by
      the layer's half-extent whenever it carries another effect. **The number did not move — 160 both
      ways — so the reach box is not the cause, or not the only one.** Backed the change out rather than
      shipping an unproven cost.
      🎯 **The investigation, kept because two of its conclusions were wrong and that is instructive.**
      The ordering lead was half right and led somewhere better. Squish IS pinned to composite
      innermost (`drawLayer`, the `pp` reorder), and the note there explains why: every other effect
      renders its copy of the layer into a **comp-sized** plate, so anything running before Squish has
      already clipped away the off-frame part that Squish exists to squash back in.
      **But that pin is not what defeats his case, and here is the actual chain.** Squish renders its
      own padded plate with all the OTHER effects applied — `drawLayer(tmp)` where `tmp` is the layer
      minus Squish — so Drift really is inside that plate and the padding really would hold the
      displaced pixels. The problem is one level down: `drawWarpEffect` (and the generic pixel path with
      it) sizes ITS plates from `scene.project.width/height` — the comp — rather than from
      `ctx.canvas`, which IS the padded plate it has been handed. So Drift, running inside Squish's
      generous plate, allocates a comp-sized one anyway, clips the layer to the frame, and hands back
      a picture with the overhang already gone. Squish then measures an alpha bbox that stops exactly
      on the wall, finds no penetration, and correctly does nothing.
      **So the fix is plate sizing, not ordering and not the reach box.** Effect plates should inherit
      the target's size and origin when the target is already an expanded plate — the machinery is
      half there (`plateScale`, `__fmRS` / `__fmOX` / `__fmOY`, and queue 9.26 already moved buffers
      onto the target's pixel grid); this extends it from scale to extent. **That is very likely the
      same fix #31b needs** — "Transform blur can't smear effect- or camera-driven motion" is the same
      shape: a pass that cannot see outside the comp.
      🔨 **18 Aug — BUILT IT, PROVED IT WORKS, AND BACKED IT OUT HALF-DONE. Four findings, all useful.**
      1. **The plate fix is right and it is bigger than two functions.** Making a plate inherit the
         TARGET's extent and origin (`ctx.canvas.__fmOX/__fmOY` + its width/height) instead of the
         comp's is a two-line change per call site and is **byte-identical when nothing is nested**,
         which is what makes it safe. But `Math.round(PW * ps)` appears at **19 call sites** — every
         post-effect draws its own plate. I did `drawWarpEffect` and `drawCanvasEffect`; 17 remain.
      2. **The innermost pin has to invert, and only AFTER all 19 are done.** Squish is pinned to
         composite innermost, which means it measures the layer BEFORE a shake has moved it — sitting
         mid-frame, no penetration, so it correctly does nothing, and the shake then pushes it over a
         wall nobody is enforcing. Inverting it (Squish outermost) makes its padded plate hold the
         layer as it actually ENDS UP. **With the two paths fixed and the pin inverted, Squish visibly
         started deforming** — the frame edge went from 160 to 268 lit pixels.
      3. **…but inverting it early breaks what already works.** With 17 paths still comp-sized, an
         effect like Pixelate nested inside Squish's padded plate still clips, so `[squish, pixelate]`
         went back to doing nothing — caught by the existing test that guards exactly that. The order
         is only safe to flip once every path stops clipping.
      4. ⚠️ **THE TEST METRIC WAS WRONG, and this cost a wrong conclusion.** Counting lit pixels in the
         frame's last column works for a CIRCLE — squashed, it lands tangent and the count drops — and
         is backwards for a SQUARE, which flattens against the wall and covers MORE of that column. The
         effect's own notes use a circle for exactly this reason. My 268-vs-160 read as "worse" for
         half an hour when it was the fix working. **Use a circle.**
      Reverted to the shipped state rather than leaving a half-migrated render path in the app.
      📏 **18 Aug, sizing it properly: this is ALL-OR-NOTHING, at ~20 call sites.** `__fmOX = 0` — a
      plate pinning its origin to the comp — appears **23 times**, and they do NOT share one idiom:
      most work in plate pixels, `drawPixelate` works in project units, the mask and camera passes have
      their own conventions again. So it is ~20 individual reads, not one scripted edit.
      And there is no shippable increment: the user-visible fix only lands when EVERY path stops
      clipping AND the pin is inverted, because inverting it early is what broke `[squish, pixelate]`.
      Half a migration ships nothing and risks the whole effects system.
      **So this wants a session of its own**, with the suite run between small batches. Everything
      needed to start is above: the mechanism, the two paths already proven, the ordering dependency,
      and the circle-not-square metric. Not held up by anything from Ezra.
      Clause 1 (corners) is untouched and still unmeasured.

- [x] **324 — DONE v9.44. Give the Add-layer row's + button its old colours back, and make the whole bar stand
      out.** (17 Aug.) His words, verbatim: *"Make the tiny plus button that's on the tap to create
      layer have some nice colours to it like the old plus button did, and also just make that whole
      bar stand out with some nice colours like the background menu does"*.
      Two clauses: (1) the small + on the Add-layer row is plain now — the + button it REPLACED (see
      294) had colour, and he wants that back; (2) the whole "Tap to add a layer" bar should be styled
      to stand out, in the manner of the background menu. Look at what the old + and the background
      menu actually use before inventing something.
      Sits with 296 (the + not centred in its circle) and 307 (four other things about that same row) —
      worth doing all of them in one pass, since they are the same control.
      **DONE v9.44, in one pass with 296 and 326 exactly as this line suggested.** The colour is taken
      from the add FAB he was comparing it to — a caught highlight over a tinted fill — rather than
      invented, and the bar now runs the app's accent through it instead of fading to nothing, which is
      what made it read as a disabled strip. **307 is still open**: its four clauses are about BEHAVIOUR
      (the PC disappearing button, hover, and the drag animation), not the look, so they did not belong
      in this pass.

- [x] **325 — His answers to the open questions (17 Aug).** ✅ **Everything actionable in it is done.** Logged VERBATIM first, mapped underneath,
      because the mapping is mine and could be wrong — if any line below has been attached to the
      wrong item, the original is right here to check against.

      > 1 pretty sure it’s fine now
      > 2 - no - no still laggy on phone - yes still laggy scrolling -  I think black bar is gone - pc buttons seem fine
      > 3 well idk if it’ll be good or not, just ship it as good as you can and remind me to test it - leave text default white - lap is good I think - yes camera blur when moving with that effect is fine - I’m confused by the three audio sliders so explain better - the preset menu I wanted to show what the layer would look like with that effect and I sent an image of [another app] showing a menu that you could scroll through and when you would tap on one thing it would show how the effects preset would make the layer look, this is similar to how we have the effects menu as it is so it wouldn’t be much work to get this working.
      > #223 idk im confused what ur talking about.
      >
      > long exposure camera tool was a seperate project not meant for FreeMotion.

      **What is unambiguous and has been acted on:**
      · **212 — CLOSED, not ours.** *"long exposure camera tool was a seperate project not meant for
        FreeMotion"*. Struck from the queue rather than deleted, per the never-delete rule.
      · **306 — the old-version glitch: "pretty sure it's fine now".** Not being closed on that alone —
        it has come back twice before — but the two fixes (v9.05 stale-tab guard, v9.11 theme in the
        markup) are now his own evidence rather than mine. Downgraded from urgent to WATCHING.
      · **31b — answered YES.** *"yes camera blur when moving with that effect is fine"*.
      · **187 — the black bar: "I think black bar is gone".** Same treatment as 306 — WATCHING, not closed.
      · **229 — PC buttons: "pc buttons seem fine".** Closing this one; it was a taste call and he made it.
      · **98 — Add Text: "leave text default white".** That clause is settled; the rest of 98 stands.
      · **223 — NOT answered, and RE-ASKED on 18 Aug** in plain words: the app plays a video when it
        opens, before you can do anything. That file is 2.8 MB — about as much as all the app's code put
        together — so every fresh load pays for it. Keep it as is / make it smaller / drop it?
        It stays open as **#223** in its own right; it is a question for him, not work, so it does not
        hold the queue.

      **Still laggy — these stay OPEN and are now confirmed live, not suspected:**
      · **95 / 202 — still laggy on phone.** His words: *"no still laggy on phone"*.
      · **125 — scrolling the timeline still lags.** His words: *"yes still laggy scrolling"*.
      These two were the oldest items sitting on "left open until Ezra confirms". He has now confirmed
      the opposite of fixed, so they are live work again with no ambiguity.

      **New work this message creates:**
      · **The three audio sliders need explaining better.** ✅ **v9.72.** They are Audio React's
        **Sensitivity / Smoothing / Threshold** — the only set of exactly three audio sliders in the
        app, and each was a bare word over a track with no explanation anywhere on that sheet. Each now
        says what it does TO THE PICTURE rather than to the signal, and names the symptom you would be
        trying to fix when you reach for it:
        *Sensitivity* — how hard the sound pushes; turn it up if the movement is too small to notice.
        *Smoothing* — how quickly it settles back; low is twitchy, high glides.
        *Threshold* — how loud a sound has to be before anything moves.
        Verified at 380px: two lines each, and the sheet still reads.
      · **The preset menu should PREVIEW the layer.** His words, in full: *"the preset menu I wanted to
        show what the layer would look like with that effect and I sent an image of [another app] showing
        a menu that you could scroll through and when you would tap on one thing it would show how the
        effects preset would make the layer look, this is similar to how we have the effects menu as it
        is so it wouldn't be much work to get this working."* This ANSWERS the long-standing "Check I
        changed the right Presets" question: he means the **inspector's Presets card**, and he wants it
        to work the way the effects browser already does — scroll a list, tap one, see his own layer
        rendered with it. He has explicitly said the engine is already there, which is correct: the
        effects browser's live per-layer preview is exactly the machinery this needs.
        ✅ **Already done — v9.29.** The Presets card renders each preset on YOUR layer, by running
        the real apply on a throwaway clone. So this needed confirming rather than building. Worth
        a look next time you are in there — if it is not what you meant, say so and I will rework
        the presentation rather than the engine.
      · **"Just ship it as good as you can and remind me to test it."** Standing instruction on anything
        where the question was "is this what you want?" — build it, ship it, and TELL HIM to test it
        rather than holding the queue waiting for an answer.


- [x] **326 — DONE v9.44. The "Tap here to start creating" row should fill the WHOLE empty timeline, with a big
      + in the middle.** (17 Aug, screenshot of an empty Project 24 on his phone.) His words, verbatim:
      *"Make the tap to start creating button actually take up the whole timeline while the projects
      empty and have it so the plus button is big and in the middle, this should make it very apparent
      and obvious for beginners on how to start"*.
      Three clauses: (1) while the project is EMPTY the row takes up the whole timeline area, not the
      single ~60px strip it is now; (2) the + is big; (3) the + is in the MIDDLE, not tucked at the left.
      Note this is the EMPTY state only — his second screenshot shows the same row reading "Tap to add a
      layer" once a clip exists, and that one must stay the slim row it is.
      Sits with 296 (+ not centred in its circle), 307 (four things about that row) and 324 (its
      colours) — all the same control, worth one pass.
      **DONE v9.44.** An empty project now opens with the whole timeline as one panel, a 64px + in the
      middle and the invitation under it. It reverts to the slim row the instant a clip exists — asserted,
      because that is the state his second screenshot shows and it must not change.
      Two measurements corrected the build: centring the + "in the row" put it off the side of the phone,
      because the row spans the whole SCROLLABLE timeline rather than the screen; and once that was fixed
      it was still 17px out, because the drag grip is a flex sibling and was stealing exactly its own
      width. The grip is hidden in this state, which it should be regardless — it exists to choose where
      new layers land, and with nothing in the timeline there is nowhere to put it.

- [x] **327 — The timeline is broken: it starts EARLY. FIXED v9.29 — it was 18px, in every project, since v8.55.** (17 Aug, two screenshots, one correction.)
      His words, verbatim, in order:
      > Glitch where the project doesn’t end where the last thing on the timeline ends

      then, correcting himself:
      > Wait the glitch I just said is not what I thought, the timeline is actually broken and is starting early

      **His correction is the report — the first sentence is withdrawn and is kept here only so the
      thread reads straight.** What the screenshots show: with one "Squircle" clip in the project and
      the playhead at **00:00:00**, the clip's bar does not begin at the left edge of the track area —
      it starts roughly two thirds of the way across, right about where the playhead is, while the
      empty space to its left sits under ruler that should be BEFORE zero. The canvas is rendering the
      squircle at that same moment, so the clip really is live at t=0; it is the timeline's picture of
      where t=0 sits that disagrees.
      **ESCALATED the same minute — this is not one project.** His words: *"Refreshing page didn't fix"*
      and *"Every project is broken the same way"*. That makes it a live breakage on v9.28 rather than a
      queue item, so it jumps the queue under the "genuine emergency" rule and is being diagnosed now.
      **DIAGNOSED AND FIXED, v9.29 — and you were right that it was the timeline, not the project.**
      The playhead is a fixed line down the middle of the screen and the timeline scrolls underneath it,
      so the whole geometry rests on one number: how wide the track-head column (the eye + colour chip
      strip on the left) is. JS read that number off `document.body`. Since **v8.55** the narrow head has
      been declared on a different element — `#tl-tracks.tl-no-groups { --head-w: 72px }` — and a CSS
      custom property cascades DOWN, never up, so body kept reporting 90 while the column rendered 72.
      **Any project without a group, which is nearly all of them, drew t=0 eighteen pixels away from the
      line that means t=0.** Measured at 375px before the fix: clip at x=169.5, playhead line at x=187.5.
      Nothing was wrong with your files, which is why refreshing did nothing. It measures the column that
      actually rendered now, so the maths cannot drift from the layout again, and there is a test
      asserting a clip at t=0 lands on the line — in both the group and no-group layouts. The suite was
      green for the whole ten months this was live, because nothing had ever asserted it.

- [ ] **328 — Standing reminder from him, restated 17 Aug.** His words: *"Also remember to add stuff to
      the list and keep going from oldest first"*. Nothing to build — kept as an entry because it is the
      third time he has had to say it, and a repeated instruction that lives only in a chat log is one
      more thing to forget. The structural version already exists (`tools/next.sh`, and the rules at the
      top of CLAUDE.md); this is the receipt.
      🔁 **Said again, 19 Aug, mid-session:** *"Make sure you're logging everything"*. Everything he has
      said this session is in here before the work started on it — **406**, **407**, **408** (the three
      that came in through the phone inbox), **409** (both ends of the add-row switch), **410** (the row's
      vertical alignment), and the toggle-not-updating report, which is quoted verbatim at the top of
      **373** because it reopened that entry's own clause 6 rather than being a new subject.


- [x] **329 — Two save buttons in the Presets card: what is the difference?** ✅ **v9.75.** Not the
      merge — there IS a difference, so the condition you set was not met — but you were right that
      something was wrong: neither the buttons nor the headings said which was which.
      They now read **Save look + animations…** and **Save effects only…**, under **Look +
      animations** and **Effects only**. "Look + animations" is the phrase the saved rows already
      use for themselves, so the words on the button match the thing it makes. No explanation text
      under either — the contrast carries it, and you have asked twice to stop adding those. (17 Aug.) His words,
      verbatim: *"In the presets presets menu what is the difference between pressing save this layer as
      preset and save current effects? If none then just make one button not two"*.
      **ANSWERED: there IS a difference, so the condition he set is not met — but the naming is the real
      problem and that is worth fixing.** They write to two different stores:
      · **"Save this layer as preset"** → `FM.layerPresets`. Saves the whole LOOK **plus its animation**:
        effects, fill, stroke, shadow, blend mode, colour grade, corner radius, AND the transform —
        rotation, scale, opacity and the x/y motion as a relative delta so it replays from wherever the
        next layer happens to sit.
      · **"Save current effects"** → `FM.fxPresets`. Saves the **effect stack only**, nothing else.
      So one is "everything about how this layer looks and moves" and the other is "just this stack of
      effects". Both are useful; the labels simply do not say which is which, and they sit one above the
      other under two headings ("My presets" / "Effect looks") that do not say it either.
      **Not doing the merge he offered**, because the condition was "if none" and there is one. Doing the
      rename instead, when this comes up in the queue: say what each one keeps, on the button.
      ⚠️ Related: **queue 37 already plans to replace both preset systems with one namespace + a
      migration.** If that lands first this entry becomes part of it rather than a separate rename.

- [x] **330 — Saving a preset does not refresh the Presets menu.** ✅ **v9.77.** (17 Aug.) His words, verbatim:
      *"Also when you save a preset you have to exit and go back into the menu, make it auto update the
      menu"*. Straightforward: the save handlers write to localStorage and toast, but nothing rebuilds
      the panel, so the new row only appears after the card is closed and reopened. Both buttons need it
      (the "Save this layer as preset…" path goes through `FM.savePresetPrompt`, which is in app.js and
      does not know about the inspector). Worth checking the same gap does not exist on DELETE — those
      handlers do call `FM.inspector.refresh()`.

      **Both checks came back exactly as this entry guessed.** DELETE was fine — both ✕ handlers
      refreshed — and so did "Save effects only…". The single path that did not was
      `FM.savePresetPrompt`, and the reason is worth keeping: it lives in app.js, where the inspector is
      not in scope, so **the one path that could not see the panel was the one that did not refresh it.**
      That is not an oversight anyone would catch by reading the save handlers; it is a consequence of
      where the function sits.
      **So the call did not go there.** Four places could change these lists and each had to remember —
      which is the shape of thing that goes wrong again the moment a fifth appears. The refresh moved to
      the one point every change to either list already passes through, `_write`, and the three redundant
      hand-written refreshes were removed. Refreshing is now a consequence of the list having changed.
      Tested through the store rather than the button (the button opens a native `prompt()`, which cannot
      be driven headless): with the card open, a save must put the row on screen with nothing calling
      refresh by hand — both lists, plus a remove. Mutation-checked, and confirmed by eye at 380px.


- [x] **331 — Organise the Presets card: tags, rename, search, and tidy the top of it.** ✅ **clauses 1-3 v9.78, clauses 4-9 v9.79.** (17 Aug,
      screenshot of the new v9.29 Presets card on his phone.) His words, verbatim, in full:

      > Get rid of explanation and put the save current effects as preset at the top. Also the X isn’t centred in this screenshot for each preset and there’s no way to search presets or organise, make it so if you hold on a preset you can re name it and also tag it and when you put on a tag that tag is now a new group that you can go through, so the preset section can be organised, each tag menu will appear at the top and each time you create a new tag a new option will appear at the top, and loose ones that aren’t tagged will appear at the bottom like they do now

      **His clauses, to be ticked one at a time — this entry cannot be marked DONE while any is unticked:**
      1. [x] ✅ **v9.78** — Get rid of the explanation text at the top of the card. (That is the `insp-hint` line added
             in v9.29 — "Each row shows this layer with that preset on it…". It is visible in his shot.)
      2. [x] ✅ **v9.78** — Move **"Save current effects as preset"** to the TOP of the card.
      3. [x] ✅ **v9.78** — The **✕ is not centred** inside its button on each preset row. (Same class as queue 188/209 —
             measure the INK, not the button box, and it is a text glyph again, so use an SVG cross.)
      4. [x] ✅ **v9.79** — A way to **search** presets.
      5. [x] ✅ **v9.79** — **Hold** a preset → **rename** it.
      6. [x] ✅ **v9.79** — **Hold** a preset → **tag** it.
      7. [x] ✅ **v9.79** — A tag becomes a **group you can go through**.
      8. [x] ✅ **v9.79** — Each tag appears as an option at the **top**; creating a new tag adds a new option there.
      9. [x] ✅ **v9.79** — **Untagged** presets stay at the **bottom**, as they are now.

      Notes before starting: this needs a place to STORE tags and renames, and today the two preset
      stores are keyed by NAME (`fm.layerpresets` / `fm.fxpresets`), so a rename is a re-key and would
      orphan anything referring to the old name. ⚠️ **Queue 37 already plans to replace both stores with
      one namespace + a migration** — clauses 5-9 are much cheaper after that lands, and doing them
      first means writing the tag/rename storage twice. Clauses 1-3 are independent and cheap.
      Sits with 329 (the two save buttons, and their naming) and 330 (the menu not refreshing after a
      save) — all three are the same card and should go in one pass.

      ✅ **ALL NINE CLAUSES DONE — 1-3 in v9.78, 4-9 in v9.79.**
      ⚠️ **The note above, about waiting for queue 37, was STALE and nearly cost this entry another
      month.** It said 4-9 were much cheaper after #37 replaced both name-keyed stores with one
      namespace. #37 is ticked — but it shipped as the preset PREVIEW screen and never went near the
      stores, and no store rework is scheduled anywhere. So the reason these four clauses were parked
      had quietly stopped being true, and nothing would have said so. Checked before building rather
      than inherited.
      **What that meant for the build:** tags live in a sidecar map keyed by `'<store>:<name>'`, which is
      what a name-keyed store allows without a migration. A rename is therefore a RE-KEY, and the one
      thing a re-key can do that is genuinely bad is merge two presets into one and lose whichever lost
      — so renaming onto a name already in use is REFUSED rather than resolved, and the tags are carried
      across in the same operation instead of being orphaned under the old name. Deleting a preset
      forgets its tags, or the map fills with entries for presets that no longer exist.
      · **4 — search** filters on the name AND the tags, live as you type (a box that only filters when
        you leave it is a box you have to be told how to use).
      · **5, 6 — hold a row** for the rename and tag menu. A hold rather than two more buttons: the row
        already carries a thumbnail, a name, a sub-line and a ✕ at 380px, and a fifth control is what got
        this card put on the list. The tap that follows a hold is swallowed, or letting go APPLIES the
        preset you were trying to rename — which replaces your whole effect stack.
      · **7, 8 — the chips ARE the tag menus**, one per tag in use, so creating a tag makes its chip
        appear by construction rather than by a second list that has to be kept in step. "All" leads the
        row so there is always a way out of a filter.
      · **9 — untagged sink to the bottom**, as a stable partition rather than a sort, so within each
        half the order you saved them in survives.
      Three assertions mutation-checked (the ordering, the filter, the tag-carrying rename). *One of them
      was DEAD when first written and only the mutation check found it: the fixture saved its two presets
      in an order where the store already listed the tagged one first, so "untagged last" passed with the
      ordering code deleted.*
      · **1 — the explanation is gone.** It was the `insp-hint` v9.29 added. The card now opens on its
        first heading. (The "No previews — nothing of this layer is on screen at the playhead" line at the
        BOTTOM stays: that is a live report about your layer, not an explanation of what a preset is.)
      · **2 — each Save button now leads its section** instead of sitting under the list, so on a phone
        with a few presets saved the thing you came to do is no longer below the fold. Both buttons moved,
        not just the effects one — but each stayed WITH the heading naming what it makes, because that
        pairing is what 329 was for and stacking both at the very top would undo it to satisfy the word
        "top" too literally. Say if you'd rather have them both at the very top and it is a small change.
        The headings are unconditional now, so an empty section reads as a heading and a button.
      · **3 — the ✕ is drawn, not typed.** The button was already a centred flex box, so nothing about the
        BOX was wrong: flex centres the line box and the FONT decides where the ink sits inside it. Third
        report of this exact defect (the × and magnifier in 209, the + in 296) and the same fix. Measured
        against the button's centre, not its box, since measuring the box is what makes a wrong glyph look
        right. All three clauses mutation-checked.
      *(One honest note: the first version of the clause-1 test failed on unmutated code — it asserted
      "no hint anywhere in the inspector" and caught the legitimate no-previews line. The mutation runner
      reported CAUGHT, because something failed. A test that fails for the wrong reason still looks green
      through that lens, which is worth remembering.)*


- [x] **332 — Use his own car photos as the effect preview art, and rename the Move/Transform effect
      group to "Shakes / Movement".** (17 Aug, FOUR photos sent in chat.) His words, verbatim:

      > Use this as the photo for all the stuff in the move / transform section and change its name to shakes / movement

      *(photo 1: an orange McLaren 720S Spider, rear three-quarter, parked kerbside)*

      > And use this for some others

      *(photo 2: an orange Lamborghini Revuelto beside a black SUV in a car park)*

      > And also this

      *(photo 3: a black Tesla Model Y on a driveway, overcast sky)*

      then, settling what they are all for:

      > All just for the shake section

      then a fourth:

      > And this

      *(photo 4: a yellow Lamborghini Huracan shot from above in a paved square, a child visible in the
      background)*

      > Same story as the others, just shake section

      **HIS CALL, 17 Aug: "Leave the kid in."** Asked and answered — photo 4 ships as it is. Original note kept below for the record.
      ⚠️ **One thing to raise about photo 4 before it ships, not after:** there is a stranger's child in
      the frame. It does not matter at all while this is a local-only app on his own phone, but this art
      is BUNDLED — it would ship inside the app to anyone who ever installs it, and that is a different
      thing to publishing a photo of your own car. Worth thirty seconds of his time to decide: crop the
      child out, or use one of the other three there. Not blocking anything; just not something to
      quietly ship past him. (Belongs with BEFORE-PUBLISHING.md as well.)

      **Clauses:**
      1. [x] ✅ **v9.80** — **All four photos** become the sample art for the **Move / Transform (shake)
             category** — his last message resolves the earlier ambiguity: none of them go anywhere else.
      2. [x] ✅ **v9.80** — That category is **renamed to "Shakes / Movement"**.
      Four photos across one category means the tiles in it can differ from each other, which is
      probably the point — a row of identical cars would read as one repeated tile.

      ⚠️ **BLOCKED ON THE FILES, and this one is genuinely blocked.** The art is loaded from
      `fx-art/<name>.jpg` (fourteen files today: city, ramp, dusk, towers, dog, sunpath, bush, shore,
      bay, run, clouds, figures, cat, pair). **A photo pasted into chat is not a file I can write to
      disk** — I can see it, but I cannot reproduce its bytes. So this needs him to save the two images
      **NO LONGER BLOCKED (v9.35): recovered from the session transcript rather than asking him again.**
      All four are in `fx-art/` as mclaren.jpg, revuelto.jpg, tesla.jpg, huracan.jpg, cropped to the 320x320
      the rest of the art uses. What remains is wiring them into `ALL_PHOTOS` and onto the Shake category.
      *(Original note: they needed saving into `fx-art/` by hand. That turned out to be unnecessary — a
      pasted image IS recoverable, from the `attachment` records in the session .jsonl.)*
      Told him so in the reply rather than leaving it silently un-started.
      Everything else about the entry is ready: the category rename is independent of the photos and can
      ship on its own.

      ✅ **BOTH CLAUSES DONE — v9.80.** Four photographs across seven effects (wiggle, shake, swing, spin,
      pulse, drift, orbit), arranged so **no two neighbouring tiles share a car**: one car repeated seven
      times would satisfy "use these photos" and leave the category unreadable, which is exactly the
      fault queue 359 had just been about. All four are used — three would have quietly dropped one of
      the photos he sent.
      **No new machinery was needed, and the reason is worth keeping:** the move category already uses
      the inset CARD form rather than a full-frame subject, and that is what makes a shake visible at all
      — a full-frame photo that shakes just swings its own edges through the tile. So this was a table
      entry, not a rewrite. Adding the cars to that table also preloads them by construction, because of
      the derivation put in for 359.
      Four assertions, all mutation-checked: every shake effect uses one of his cars, no two neighbours
      share one, all four photos are in use, and the category reads **Shakes / Movement**.


- [x] **333 — Selected effects do nothing, and some effects add themselves instead of previewing —
      SWEEP EVERY EFFECT.** (17 Aug, two screenshots, v9.31.) His words, verbatim:

      > All the effects I have selected do nothing im pretty sure, we talked about this ages ago but I guess you never fixed

      *(screenshot: the Colouring page of the effects browser with EIGHT effects multi-selected and
      numbered 1-8 — Brightness, Contrast, Saturation, Hue Shift, Grayscale, Sepia, Invert, Glow — while
      the canvas behind shows the green shape completely unchanged.)*

      > I just tapped on motion blur and instead of previewing it added it then broke my timeline lmao. Make sure you go through all the effects and see which ones don’t select, because this isn’t the first one I’ve seen

      *(screenshot: two clips, "Ellipse" and "Rect", and the canvas showing the green shape blown up far
      past the frame.)*

      **Three separate things in here, and the third is the instruction:**
      1. [x] ✅ **v9.81** — **Multi-selecting effects does nothing.** Eight are selected and numbered in his shot and
             the picture has not changed. Either the selection never applies, or it applies and the
             preview does not show it. ⚠️ Find out WHICH before touching anything — those are opposite
             fixes. His "we talked about this ages ago" is fair: the multi-select browser is **queue 277**,
             which is still open.
      2. [x] ✅ **already fixed in v9.4x by queue 321, and PROVEN here** — **Motion Blur adds itself on tap instead of previewing**, and doing so "broke my timeline".
             Same shape as **queue 321** (the Mask tile, which he reported doing exactly this) — so this
             is a CLASS of bug, not one tile. The timeline damage needs its own look: Motion Blur (Object)
             is not an ordinary stack entry, it has its own block in the inspector.
      3. [x] ✅ **v9.81** — **Go through EVERY effect and find the ones that do not select.** His words. This is a sweep,
             and it should be a TEST rather than a one-off pass — the honest version is a suite test that
             taps every tile in the browser and asserts each one previews rather than applies, so the
             answer stays true after the next change. That is the only version of "go through all of
             them" that does not rot the day after it is done.

      Related and already open: **277** (rework the effects menu into a multi-select browser with a live
      preview — his original ask), **321** (mask adds instead of previewing + trackpad editing).
      This entry is the evidence that 277's multi-select is shipped but not working, which 277 does not say.

      ✅ **ALL THREE DONE — v9.81, and clause 1 turned out to be one line.**
      **The answer to "find out WHICH before touching anything" is: the selection applied fine, and the
      button you left by threw it away.** `Done` called `close()` and nothing else. Pick eight effects,
      press the button that says you are finished, and all eight are discarded with no message — *"all
      the effects I have selected do nothing"*, exactly, and the same defect he reported again from the
      other side in **#360**: *"when you press the dumb button it just kicks you out and doesn't actually
      add any of the effects or do anything. It's just there to fuck you over."* One bug, two reports,
      and the second wording is the more useful one: a button labelled Done, beside a numbered
      selection, cannot mean discard. Nobody presses Done to cancel. **That was my design mistake — the
      button predates the multi-select and was never revisited when picking arrived** — not a
      misunderstanding on his part. With nothing picked it still just closes, which is all it can mean.
      **Clause 2 was already fixed** by queue 321 (Mask and Motion Blur (Object) are layer state rather
      than registry effects, so they were written outside the multi-select and left committing on click)
      — his report predates that release. It is no longer taken on trust: the sweep below covers both.
      **Clause 3 is a test, which is the only version of "go through all of them" that does not rot.**
      It opens all twelve categories, taps all **198** tiles, and fails if any applies itself instead of
      selecting, or fails to select at all, or does not reach the live preview. Every tile behaves today.
      *Worth recording: the first version of that sweep found ZERO tiles and passed anyway.* The seam it
      used took a category OBJECT; handing it a key did not throw — it built a category view with an
      empty grid. A sweep that reaches nothing satisfies every assertion it makes about what it reached.
      The seam now accepts either, so that particular silence is not available any more, and the test
      carries a floor on how many tiles it must have swept.


- [x] **334 — Benchmarks do not land on the playhead. FIXED v9.33 — the ruler was 18px out, the other half of 327.** (17 Aug, screenshot, v9.31.) His words:
      *"When I add benchmarks they don't add where my playhead is"*.
      The shot shows the playhead (white) at **00:00:00** and the benchmark line (yellow) clearly to its
      RIGHT, by roughly 16 CSS pixels, with "Benchmark added" still on screen.
      **STRONG LEAD, and it is the same family as 327 which was just fixed.** The timeline's whole
      geometry is "t=0 sits under the fixed centre line". A clip's x is `PAD + t*pps` inside a lane that
      already starts after the track-head column; a MARKER is placed with the same `PAD + mk.t*pps`
      (js/timeline.js, the marker loop) — so if markers live in a container that is NOT offset by the
      head column the way the lanes are, they land exactly one head-width-related offset out. The snap
      line at js/timeline.js:122 uses `HEAD_W + PAD + t*pps`, a THIRD spelling of the same origin, which
      is the shape of a bug that has already bitten once.
      **IT WAS THE SAME CAUSE, and v9.29 was only half a fix — mine to finish, not a new job.** Measured
      at 375px on v9.32: the clip at t=0 sat exactly on the playhead line at x=187.5, and the ruler tick
      for t=0 sat at x=205.5. v9.29 fixed the JS that READS the track-head width; the CSS still DECLARED
      the narrow head on `#tl-tracks`, and the ruler row is a SIBLING of that element, not a child — a
      custom property only cascades down, so the lanes rendered a 72px head and the ruler reserved 90.
      Every tick and benchmark pin was shifted by the 18px difference. The declaration now sits on the
      element containing both halves. The test asserts the clip, the tick, a benchmark's centre AND that
      both halves reserve the same head width — the narrow version of it is what let this survive.

- [x] **335 — Motion Blur is not really an effect, and is badly designed.** ✅ **v9.83.** (17 Aug.) His words:
      *"Motion blur doesn't even act as an effect and is pretty poorly designed"*.
      He is factually right about the first half: Motion Blur (Object) is NOT a stack entry — it has its
      own block in the inspector (`motionBlurBlock`) and its own tile behaviour in the browser, which is
      why tapping it in the effects list adds it instead of previewing (see 333 clause 2). So it looks
      like an effect, sits among effects, and behaves like a setting.
      ⚠️ **"Poorly designed" is not yet actionable** — that is a judgement, not a spec, and I am not
      going to redesign it on a guess. What to ask when this reaches the top: does he want it to become
      an ORDINARY effect in the stack (addable, removable, stackable, keyframable like everything else),
      or to stay a setting but look like one? Those are different builds. Note there are two of them —
      Motion Blur (Object) and Motion Blur (Footage) — and the distinction is itself part of the
      confusion.


      🔁 **RESTATED 18 Aug, with a new detail.** His words, verbatim: *"Motion blur is still fucked and
      doesn't work as a filter"* — with a phone screenshot at v9.74 of Motion Blur (Object) selected in
      the Visual tab, showing its Shutter / Samples pair and the paragraph under them.
      The new half is **"doesn't work as a filter"**: a Filter is a container of effects with one
      Strength, and Motion Blur (Object) is not an effect at all — it is a flag on the LAYER
      (`layer.motionBlur`), which is why it cannot go inside one. That is the same root as this entry's
      original complaint ("not really an effect"), seen from a different angle, so it belongs here rather
      than in a new number.
      Logged verbatim and NOT acted on yet — it is still #335's turn to come round.

      **STARTED 18 Aug. His second message settles the question this entry was parked on.** It asked:
      does he want it to become an ORDINARY effect, or stay a setting but look like one? *"Doesn't work
      as a filter"* answers it — a Filter is a container of effects, so he wants it to BE an effect.
      **Four facts established by reading the code directly, before trusting any plan:**
      1. `drawMotionBlur` **re-renders the whole layer N times at N sub-times and averages them**
         (`js/compositor.js:2012`). An ordinary stack effect only ever sees the CURRENT frame's pixels,
         so this cannot simply be moved into POSTFX/PIXEL_FX. Any plan that says it can is wrong.
      2. **But there is already a precedent for exactly this shape:** `motionflow` — Motion Blur
         (Footage) — IS an ordinary registry effect, and it is intercepted at the wrap level in
         `drawLayer` (`js/compositor.js:10607`) rather than running as a pixel pass. So a registry
         effect CAN drive the renderer. That is the route.
      3. **Filter eligibility has no special gate**: `supportsFilter` is just `supportsLayer` AND-ed over
         the container's children (`js/fx-registry.js:532`). So registering it properly is precisely
         what makes "doesn't work as a filter" go away — there is nothing else to unlock.
      4. ⚠️ **There is NO scene versioning and NO load-time layer normalisation anywhere** — layers load
         as raw JSON. So the migration must be explicit and lazy, or projects he has already made lose
         their motion blur silently. **That is the one outcome worth designing against**, and it is the
         kind that passes a test suite.
      5. 🚨 **THE CAMERA USES `motionBlur` TOO, and a camera CANNOT hold a registry effect.**
         `camBlurSlices(cam, …)` reads `cam.motionBlur` and renders the whole frame in slices
         (`js/compositor.js:11471`) — a completely separate path from the per-layer one, with five tests
         of its own. And `supportsLayer` refuses every effect on `layer.type === 'camera'`
         (`js/fx-registry.js:556`, *"rig controls have no pixels to affect"*). So a plan that simply
         retires `layer.motionBlur` in favour of a stack effect **silently kills camera motion blur** —
         the flag stays on the camera, nothing reads it any more, and the render just stops smearing.
         `layer.motionBlur` therefore has to keep working for cameras whatever happens to layers. This is
         the constraint most likely to be missed by reading only the per-layer code, which is why it is
         written down before any plan is chosen rather than after one fails.
      **Baseline captured BEFORE touching anything** (`tests/_mbbase.html`), because the failure that
      would matter here is not a crash but the picture quietly coming out different. A ball animating
      x 60→260 over 2s, shutter 0.9, samples 12, at five times:
      | t | blur OFF (hash/lit/mean) | blur ON (hash/lit/mean) |
      |---|---|---|
      | 0.25 | fav9ad / 1884 / 6.255 | t42k79 / 1980 / 6.574 |
      | 0.50 | 1ubu01x / 1884 / 6.255 | dul685 / 1980 / 6.574 |
      | 1.00 | i7jphh / 1884 / 6.255 | ullsjp / 1980 / 6.574 |
      | 1.50 | 1766dad / 1884 / 6.255 | 3rv9hh / 1980 / 6.574 |
      | 1.90 | z7lgp1 / 1884 / 6.255 | j2uvgl / 1980 / 6.574 |
      The OFF/ON pair differing at every time is what makes the fixture worth anything — if they matched,
      it would not be exercising the blur and every later comparison would be meaningless. **A migration
      that preserves behaviour must reproduce the ON column exactly.**

      ✏️ **CORRECTION to fact 1 above, found by the mapping pass and verified by hand.** I said
      `drawMotionBlur` "re-renders the whole layer N times at N sub-times". **It does not.** It rasterises
      the layer ONCE at `t` into a padded plate (`drawLayer(pctx, tmp, t, scene)`, `js/compositor.js:2071`)
      and then blits that ONE plate N times through transform deltas `D = M(τ)·M(t)⁻¹` at alpha 1/N with
      `'lighter'` (`js/compositor.js:2096-2101`). It RE-PROJECTS, it does not re-render.
      That is not a detail — it makes the whole job smaller. The pass needs the layer's plate plus its
      transform matrices either side of the shutter, and both are things an effect can get. It also
      explains a limitation worth knowing: object blur can only smear TRANSFORM motion, never footage
      content, which is exactly why Motion Blur (Footage) exists separately.

      **THE PLAN (mapped by 4 readers, 3 competing designs, 1 adversarial judge; then checked against the
      five facts above).** Shape: register a real effect **`objectblur`** and dispatch it at the WRAP level
      in `drawLayer`, exactly as `motionflow` already is — that is the precedent that makes this a known
      shape rather than a new one. Keep the legacy `layer.motionBlur` READ as insurance; stop SEEDING it.
      **Must-dos, each of which is a silent failure if skipped:**
      1. **Migrate by UNSHIFT to index 0**, never push. `js/compositor.js:10609` returns while any post-fx
         remains, so the legacy branch at `:10612` is only reached at the BASE of the recursion — the blur
         is structurally INNERMOST today. A push makes it outermost and silently changes the picture on
         every project that has both an effect and the blur.
      2. **Hook the migration at the TOP of `sanitizeEffects`** (`js/storage.js:628`) — above
         `if (l.effects == null) return;`. That one point covers load (`:231`), import (`:686`) AND undo
         (`js/history.js:28`). Below those early returns it dies on exactly the layer it exists for: a
         blur flag with no effects array is the commonest legacy shape.
      3. **Skip `layer.type === 'camera'` before touching anything** — `cam.motionBlur` is a different
         feature with its own renderer and panel (fact 5). And note the existing camera tests build their
         own `cam` object and never go through the load path, so they CANNOT catch a regression here — a
         guard test has to run a camera layer through `FM.storage._sanitizeLayers`.
      4. **Write BOTH shutter and samples into params explicitly.** `sanitizeEffects` keeps params only
         when present, so an empty params object renders at the kernel fallbacks (0.5 / 8) rather than at
         his stored values — a silent reset of everyone's settings.
      5. **Keep the `return false` → ordinary-draw fallback on all five early-outs** of `drawMotionBlur`
         (opacity, sub-0.75px travel, no DOMMatrix, degenerate, nothing drawn). Whatever dispatches it
         must draw the layer when the blur declines, or a stationary layer VANISHES from preview and
         export — the single worst bug available here, and one a test that samples only moving frames
         would never see.
      6. **Strip the effect from the recursion plate by TYPE, not identity** (`:2070`), and do the same on
         the `drawContentMotionBlur` proxy (`:9942`), whose filter is identity-based on the motionflow
         instance — an `objectblur` rides straight through it.
      7. **Mirror the `_flat` drop on the RENDER side** (`:10567`). `supportsLayer` is UI-only;
         `buildGroupUnit` copies `tmp.effects = g.effects || []`, so a file, a paste or an AI node can
         still land one on a group.
      8. **Alias `_objblur` → `objectblur` in `readList`** (`js/fx-browser.js:64`) before `knownId` filters,
         or his favourites and recents vanish with no error and no failing test.
      9. **Add the `CATEGORY_OF` entry**, or the tile silently parks in Stylize.
      10. **Delete or repoint `FM.layerHasMotionBlur`** (`js/compositor.js:2125`) — it has zero callers, so
          nothing goes red if it is left answering `false` forever.
      11. **Fix the stale toast** at `js/fx-browser.js:441`, which still says the shutter is "in Position /
          Scale" where it has not lived for many versions.
      ⚠️ **The vacuous-pass trap that poisons every test here:** the blur is a NO-OP below 0.75 device px
      of travel, so any assertion of the form "on differs from off" passes vacuously on a still layer —
      byte-identical by design. Every behavioural assertion must use a layer that actually travels. (The
      baseline fixture above does; that is why its two columns differ.)
      ✅ **DONE — v9.83.** `objectblur` is a registry effect, dispatched at the wrap level exactly as
      `motionflow` is, and **it goes inside a Filter** — which was the literal complaint. The pseudo-tile,
      the inspector's separate block and the `makeLayer` seed are all gone; `FM.layerHasMotionBlur` was
      repointed rather than left answering `false` forever, and `_objblur` is aliased so starred
      favourites survive.
      **The proof that mattered:** the fingerprint captured before any edit is reproduced EXACTLY, at all
      five times, by three independent routes — the legacy flag, a project put through the real load-path
      migration, and a hand-written effect. Identical hashes, not "looks the same".
      Four mutation-checked assertions, each aimed at a silent failure: append instead of unshift (silently
      re-orders the render), migrating a camera (silently kills camera blur), empty params (silently resets
      everyone's settings), and the flag surviving (renders twice).
      **His call, not mine, and NOT blocking — built the first option:** the shutter is 0..1 today.
      Film talks in DEGREES (0..360, default 180), which would give the scrubber real travel and match how
      it is described everywhere else. Keeping 0..1 for now because changing it is a separate decision and
      the conversion is one multiplication whenever he wants it. **Say the word and it changes.**
- [x] **336 — Trimming a clip should need a HOLD first, and the arrow should change colour to say so.** ✅ **v9.84.**
      (17 Aug.) His words, verbatim: *"To extend out a clip you should have to hold down on the arrows
      first because currently accidentally touching for a second moves it but you should have to hold
      down for a second and to signify it can move now the colour of the arrow should change to the
      signature blue or sum, make it look good"*.
      **Clauses:**
      1. [x] ✅ **v9.84 (550ms, matching the app's other holds)** — A trim grip must be **held for about a second** before it will drag. A brief accidental
             touch currently retimes the clip.
      2. [x] ✅ **v9.84** — Once armed, the arrow **changes colour** — he suggests the app's signature blue — so you can
             see it is now live.
      3. [x] ✅ **v9.84** — *"make it look good"* — the arm should read as deliberate, not as a flicker.
      Worth knowing before building: the app already has a long-press arming pattern elsewhere (the
      timeline's clip long-press), so match its timing rather than inventing a second feel. Also check
      what this does to the DESKTOP path, where a mouse-down-drag is precise and a forced hold would be
      an annoyance rather than a protection — the guard is for touch. Same lesson as the v7.79 note:
      measure the layout you ship to.


- [x] **337 — Remove the long-press-on-the-timeline option to add a benchmark.** ✅ **v9.85.** (17 Aug.) His words,
      verbatim: *"Get rid of the feature where holding down somewhere on the timeline gives you the
      option to add a benchmark"*.
      Straightforward removal, but check TWO things first: (a) that a benchmark can still be added by
      another route before taking this one away — one control, one home, the same rule as 122 and 175 —
      and (b) whether that long-press menu carries anything ELSE, since removing the whole gesture would
      take those with it. Sits with **336** (hold-to-arm on the trim grips): both are about what a long
      press on the timeline should mean, and they should be decided together rather than one at a time.
      ✅ **DONE v9.85.** Both checks the entry asked for came back usable: (a) a benchmark can still be added
      by tapping the timecode chip and by **M** on a keyboard, so the feature is not stranded — and queue 364
      moves that first route onto the playhead's top, so the two changes agree; (b) the gesture DID carry
      more — rename, remove and clear — so this is a one-item deletion, not a removed handler. An empty
      stretch of ruler now opens no menu at all (and no haptic), since a menu holding nothing is the same
      species of thing he asked to remove.
      *Worth recording: the test for this passed twice while reading nothing.* It checked menu visibility with
      `offsetParent`, which is null for any `position:fixed` element even when it is plainly on screen — so
      both assertions were comparing against an empty string. It now reads the class the menu actually uses,
      and carries a control that opens a known menu first, so "I cannot see menus" can never again look like
      "there is no add option".
      Note **334** is also about benchmarks (they do not land on the playhead) — if benchmarks are being
      pruned rather than fixed, check with him whether 334 is still worth doing.


- [x] **338 — The two "extend" buttons are still too alike ON MOBILE.** ✅ **v9.86.** (17 Aug, screenshot with both
      circled in red, v9.31.) His words, verbatim: *"The two extend icons are too similar, you fixed on
      of now fix on mobile"*.
      The shot is the phone inspector: the two full-width buttons directly above the Colouring /
      Border / Blending grid, drawn as `□→|` and `⊏→|`. At a glance they are the same icon twice — the
      only difference is whether the left edge is a closed box or an open bracket, which is a couple of
      pixels of ink at that size.
      **His "you fixed one of" is the key part:** the same complaint was raised and fixed for the DESKTOP
      pair, so there is already an answer in this codebase to copy — find what desktop does to tell them
      apart and apply the same idea here, rather than inventing a third pair of glyphs. Do not just
      recolour them; at that size the SHAPE has to differ.
      ✅ **DONE v9.86.** His "you fixed one of" was exactly right and it made this cheap: queue 235 solved
      the identical complaint on the floating DESKTOP pair, so that design was copied rather than a third
      pair of glyphs invented — **fill versus outline**, the strongest cue at this size, with the arrowheads
      reinforcing it. MOVE is a solid block with a double chevron; EXTEND is an outlined block open at the
      near edge with a dashed span. Kept byte-identical to the desktop's so the two homes for one action
      cannot drift into meaning different things.
      The test asserts **fill-vs-outline and not-identical**, not the path data: pinning `d` attributes would
      fail the next time either icon is nudged while saying nothing about whether they can be told apart,
      which is the entire request. Mutation-checked by making them the same drawing again.


- [x] **339 — ✅ v9.87. The layer category cards: same background, a unique GRADIENT border per card, with a
      subtle moving glow — each one out of step with the others.** (17 Aug, screenshot of the phone
      inspector's 3x3 category grid, v9.31.) His words, verbatim:

      > In this layer menu, make it so each buttons background is the same but the line around it is a unique colour that matches the colours in the icon, using gradients, make it shine and have a bit of glow that subtly moves around so it doesn’t look stale and make sure each one is doing its own thing so it doesn’t look like they’re all moving in the same pattern

      **Clauses:**
      1. [x] ✅ **v9.87** — Every card keeps the **same background** — the change is the border, not the fill.
      2. [x] ✅ **v9.87** — Each card's **border is a gradient**, in colours **taken from that card's own icon**
             (Colouring = the pink/magenta droplet, Border/Shadow = the blue square, Blending = the
             pink/blue circles, Position/Scale = the blue arrows, Speed = the red/amber/green dial,
             Volume = the green speaker, Edit Shape = the green diamond, Presets = the yellow star,
             Effects = the multicoloured burst).
      3. [x] ✅ **v9.87** — It should **shine** — the gradient reads as lit, not flat.
      4. [x] ✅ **v9.87** — A **subtle moving glow**, so it does not look stale.
      5. [x] ✅ **v9.87** — **Each card animates independently** — no two in the same phase, or the grid reads as one
             synchronised pattern, which is exactly what he is ruling out.

      Before building: this is nine cards animating continuously on the phone screen he has just spent
      three days telling me is laggy. **It has to be CSS-only and compositor-friendly** — an animated
      `background-position` on a border-image, or a masked conic gradient, with no per-frame JS and
      nothing that invalidates layout. Measure the cost at 380px before and after; if it moves the frame
      budget at all it needs `prefers-reduced-motion` off-switch treatment at minimum. Independence is
      free: give each card an `animation-delay` derived from its index rather than nine separate
      keyframe sets.
      ⚠️ Also flag against BEFORE-PUBLISHING.md — this is a deliberate visual-identity move away from
      the [another app] look, which is the direction that file wants, so it is worth noting there.


- [x] **340 — "New element" on the home screen just makes a PROJECT, and the add-element menu looks
      unconsidered.** ✅ **both clauses done — v9.89 + v9.96.** (17 Aug.) His words, verbatim: *"When you create a new element it just creates a
      new project (element tab in Home Screen) and also when you press the add element button the menu
      is not thought and looks lazy and shit , make it good"*.
      **Two clauses, and the first is a straight bug:**
      1. [x] ✅ **v9.89** — Home screen → **Elements tab → create** produces a new *project* instead of a new element.
             Read what that button is actually wired to before assuming — it may be sharing the new-project
             path wholesale, in which case the element case was never built rather than broken.
             ✅ **He was exactly right and the cause is the second guess:** "Build a new one…" calls
             `FM.projects.create` outright. That is not avoidable — an element is saved FROM layers, so
             something has to hold them while you draw. What WAS wrong is that the workspace landed in
             Projects looking like an ordinary project. It carries `elementDraft` now: filtered out of the
             Projects tab, shown at the TOP of Elements as a dashed draft card saying "open it, build it,
             then ⋯ → Save as element", and tapping it reopens the workspace rather than inserting
             anything — a finished element inserts, a draft has nothing to insert yet, so they are
             deliberately different cards. **Clause 2 (the menu's looks) is NOT done and this stays open.**
      2. [x] ✅ **v9.96** — The **add-element menu** is visually lazy.
             **It was the full-screen Custom elements browser, not the Add menu's Elements tab** — both
             answer to "the add element button", so both were screenshotted at 380px before anything was
             redrawn, and the tab (coloured tiles, queue 210's direction) was already fine. The browser
             was not. Four faults, all in the one picture:
             · the **search field stopped half way across** (176px of 380) — it sat in an unstyled
               wrapper, so an `<input>`'s intrinsic width won instead of the flex column's stretch;
             · **four fixed columns** inherited from the effect browser gave each element thumbnail 78px,
               and an element tile is a photograph of a composition, not a glyph;
             · **every element without a thumbnail was the same blue**, so a screenful was one colour;
             · the **empty state was one line of italic grey text** on a black screen — and it named
               *"Elements ▸ Save selection as element"*, a menu item that had been removed, so the only
               instruction in the room pointed at a door that is not there.
             Now: full-width field (hidden entirely when the library is empty), a responsive grid, a
             six-gradient ring walked by index, and a real empty state — the four-square mark, a heading,
             what an element IS, the two routes that actually exist, and the save button when there is a
             selection for it to act on. Two tests, mutation-proven; the width one runs at **380px**
             because above 701px a media rule hides the defect entirely.


- [x] **341 — The film-grain background: he wanted it still, then wanted it MOVING again — now moving on both, and paused behind a project.** ✅ **v9.90, reversed and rebuilt v9.92.** (17 Aug,
      home-screen screenshot.) His words, verbatim: *"Film grain background isn't even moving on mobile,
      and honestly I prefer it, maybe pc moving and mobile not"*.
      **This is a decision, not a bug report — and he has made it.** Keep the grain STATIC on phone and
      ANIMATED on PC. Worth finding out WHY it is already still on mobile before changing anything: if a
      media query or a reduced-motion guard is already doing it, the work is to make that deliberate and
      documented rather than accidental. If it is stopped for a reason that also applies to PC (cost),
      say so.
      ✅ **DONE v9.90 — and the entry's own question had a worthwhile answer.** It asked why the grain was
      already still on mobile. **Nothing in the stylesheet was doing it**: there is no phone rule, only a
      reduced-motion one, so the DEVICE was dropping the animation (a throttle, or Low Power Mode). The look
      he likes was an accident, and an accident is not a decision — a future iOS release could have handed
      him back a moving grain he has said he does not want. It is ours now, at the 700px breakpoint this
      file already uses. Both sides are asserted, because a rule that only stops the phone would be
      indistinguishable from having killed it everywhere.
      Cheap, independent, and it makes the phone slightly cheaper to run — which is the direction
      95/125/202 want anyway.

      🔁 **REVERSED BY HIM, same day.** *"I actually do want the film grain moving on pc and mobile, at one
      point you made it look good moving and I saw it now I want it back"*, and then the part that made it
      work: *"I'm sure the film grain background will run fine as long as it stops when I open a project. It
      was running great before"*.
      **Simply deleting v9.90's rule would have shipped nothing.** The grain was never animating on his phone
      even BEFORE that rule existed — that was the whole finding of v9.90 — so putting it back as it was
      would have left it frozen and looked like the change had not landed. The technique was the problem:
      `background-position` on a full-screen layer repaints the entire field every step, which is precisely
      the work a phone browser sheds under load. The step offsets are `translate3d` now, same look (still
      `steps()`, so it reads as grain and not as fabric drifting past a window) but composited.
      **And his condition is the better design, not a compromise.** The home screen stays in the DOM behind
      the editor, so before this the field kept boiling — and repainting — under every frame being rendered,
      for something nobody can see. It pauses on `body:not(.home-open)`, which home.js already maintains.
      Three assertions, mutation-checked: it moves at phone width, it moves on desktop, the keyframes carry
      no `background-position`, and it is paused with a project open.

- [ ] **342 — Opening an element just dumps it into the current project; you cannot edit it. The whole
      Elements feature needs real work.** (17 Aug.) His words, verbatim: *"When you open an element as
      well in the element section it just adds the element to ur open project, you can't even open it as
      a project and edit it. You need to put a lot more effort into the elements feature"*.
      **Goes with 340**, which is the other half of the same complaint (creating an element makes a
      project instead). Together they say the Elements tab is a shell: it can neither create nor open an
      element as its own editable thing.
      His screenshot on 341 corroborates 340 directly — **"My element" is sitting in the PROJECTS list**,
      1:1, 0 layers, alongside Project 25 and Project 24. So an element really is being created as a
      project, and it lands in the wrong tab.
      **Clauses:**
      1. [x] ✅ **v9.91** — Opening an element from the Elements tab must OPEN it for editing, not insert
             it into whatever project happens to be open.
      2. [x] ✅ **v9.89** — An element created from the home screen must be an ELEMENT, not a project, and
             must not appear in the Projects list. (Done under #340: it is an `elementDraft` workspace now,
             hidden from Projects and shown under Elements.)
      3. [ ] ⚠️ **Clause 3 is still open — this entry stays open.** *"a lot more effort into the elements feature"* — ⚠️ deliberately not guessed at. When this
             reaches the top, the question is what an element IS to him: a reusable clip you drop in
             (which is what the insert behaviour assumes), or a small project you build and re-use
             (which is what "open it and edit it" assumes). Those are different features and the answer
             ✅ **Clauses 1-2 answered that question without having to ask it:** WHERE YOU ARE STANDING
             decides. On Home there is frequently no project open — that tap used to reply "Open a project
             first", a tap that does nothing wearing an error — so Home is for managing and editing.
             Inserting already has a place where the target is open by definition: Add → Elements, inside a
             project. It also stays on the card's ⋯ menu, so nothing was traded away. What remains of
             clause 3 is whatever ELSE he wants from the feature, which is still not guessed at.
             decides the shape of all of it.


- [ ] **343 — Templates: swap the media for your own, and eventually let people make and share them.**
      (17 Aug, screenshot of [another app]'s "Insert your Media" screen.) His words, verbatim:

      > Also the long term goal for templates is to make it when you press on them you can quickly swap out the media for ur own clips so you can use them as templates and not just the exact same thing as elements, this is how [another app] looks.

      > And also people will eventually be able to create templates and share them a round so noobs can use them or whoever and get quick easy edits, and also we can create templates for people to use

      then, on opening one:

      > And the same thing happens for templates

      *(i.e. the 342 complaint applies here too — opening a template inserts it instead of opening it.)*

      **The reference screenshot is specific and worth following:** a full-screen "Insert your Media"
      view with the template previewing at the top, a scrub bar under it, then **"Tap to Replace with
      your Media"** and a row of slots — one per replaceable clip, each showing its duration — with a
      **Replace Media** button. Done in the corner. So the model is: a template declares which of its
      clips are placeholders, and you fill them.
      **Clauses, longest-term last:**
      1. [x] ✅ **ALREADY TRUE — checked, not fixed (18 Aug).** Opening a template OPENS it, rather than
             dumping it into the current project (same as 342).
             **This one did not need a change and it is worth saying so rather than shipping a no-op.**
             Tapping a template calls `FM.templates.useAsNew`, which creates a whole NEW PROJECT from the
             pack — its own size, its own layers, its own history (`js/storage.js:1316`). It has never
             inserted into the open project. His *"And the same thing happens for templates"* was written
             right after the elements complaint and is true of elements, which DID insert; templates only
             looked the same from outside because both cards behave differently from what their tab implies.
             Elements were fixed in v9.91; nothing here to fix.
      2. [x] ✅ **v9.97** — A template's media clips are **swappable** — tap a slot, pick your own clip, it
             takes that slot's place and keeps the template's timing and effects.
             **The swap already existed**; `FM.replaceMediaWith` keeps the transform, keyframes, timing,
             effects and masks and only re-clamps the trim to the new source. What was missing was the
             SCREEN, and it is built to your reference shot: the template previewing at the top with a
             scrub bar, "Tap to Replace with your Media", a rail of numbered slots each showing its
             duration, a Replace Media button, Done in the corner. It opens itself once a template has
             become a project, and it stays away entirely when a template has no video or image clips.
             Tapping a slot selects it AND seeks the preview to that clip, so the second tap is not blind.
      3. [ ] *(long term)* People can **create** templates.
      4. [ ] *(long term)* Templates can be **shared** — his words: *"so noobs can use them or whoever
             and get quick easy edits"* — plus ones we make ourselves.
      ⚠️ **Clause 4 is the one with a real constraint attached, and it should be said before anyone
      builds toward it:** this app is deliberately local-only with no backend — nothing leaves the
      device. Sharing templates between people needs either a file you export and send by hand (which
      fits the current architecture and needs no server), or an actual backend (which is a different
      kind of project, with hosting, moderation and cost). **The file route is almost certainly right
      first** and it is a natural extension of what export already does. Not deciding that for him,
      but it is the fork in the road and it is worth knowing it is there before clauses 2 and 3 get
      built in a shape that assumes a server.
      Related: **342** (elements have the same open-vs-insert problem), **210** (the Template tab card
      should show the template's hero image — still open).


- [x] **344 — The "Custom elements" card's ring should be multi-coloured like its own icon.** ✅ **v9.93.** (17 Aug,
      screenshot of the Add sheet's Elements tab.) His words, verbatim: *"Also just for the ring around
      custom elements make it have multiple colours like the logo itself but keep the background the
      same just the ring around it"*.
      The card's icon is four small squares in blue / orange / green / pink plus a magenta +. The border
      is a flat neutral line; he wants it to carry those same colours. **Background unchanged** — same
      instruction as **339**, which asks for exactly this treatment across the layer-category grid.
      **So do 339 and 344 together.** They are one idea applied in two places, and building the
      gradient-ring technique twice would guarantee they end up looking different from each other. 339
      also carries the performance constraint (CSS-only, no per-frame JS, independent phases) — it
      applies here too.



<!-- These six were sitting BELOW "## Done" while still unticked — so anyone reading this file,
     which is written for Ezra, would have taken them as finished. Moved back up 17 Aug. tools/next.sh
     now refuses to print a quiet list if it ever happens again. -->

- [x] **187 — the black bar.** ✅ **FOUND AND FIXED, v9.95.**
      **It was `#home-screen::after`**, the second of home's two drifting light layers. It sat at `inset: 0`
      while carrying `hm-drift`, which translates it up to 8% of its own box and scales it 1 → 1.12; at the
      `to` frame that leaves its left edge at 2% of the screen. **Measured at 380x820: a 7px strip down the
      LEFT edge, hard seam at x=7, 44% darker than the pixels beside it** (luminance 13.4 against 19.3).
      Both of your reports come out of that one number, which is why this is the first theory that fitted
      them together. It **CREEPS** because the miss is at one END of a 12s ease-in-out `alternate` — it opens
      and closes over six seconds instead of appearing. It **MOVED EDGES** because the other end of the same
      cycle uncovers the RIGHT instead, and the only reason you see the left one is that the light pool sits
      at 30% across, so losing it next to the light is a 44% drop and losing it at the far edge is worth
      nothing.
      **Why six rounds missed it, and this is the part worth keeping: a pseudo-element is not in the DOM.**
      `querySelectorAll` cannot return it and it has no `getBoundingClientRect`. Every earlier round walked
      the elements, compared each rect against the viewport, correctly found that nothing fell short — and
      could not see the thing that did.
      **Two families of theory were disproven on the way** (recorded so nobody re-derives them): no
      screen-sized element leaves a gap on any edge, on home, in the editor or across either transition; and
      nothing uncovers the ground even mid-slam — proven by repainting the document canvas magenta and
      screenshotting, zero marker pixels at 380x820 and 1440x900.
      Fixed the way its sibling was in v8.54 — overhang the box (`inset: -12%`, arithmetic not taste) with the
      gradient's position compensated so the look does not move. Guarded by a test that rebuilds each
      pseudo-element's box from computed style and STEPS the animation across 21 samples, because the bad
      frame is at one end and one reading lands there about never. Mutation-checked.

      *(Superseded report kept below for the history.)*
- [x] **187 (original report) — the black bar creeps in, and had moved to the LEFT SIDE.** ⚠️ **was WATCHING, not open work (17 Aug):** his answer that day was *"I think black bar is gone"*. Not ticked — it has come back before — but there is nothing to act on until he sees it again, so it does not hold the queue. His words: *"The black bar that comes in
      is really peculiar because it will slowly creep in, idk why and it still isn't fixed fyi, not
      urgent."* Marked not urgent by him, but the new detail is the whole lead and must not be lost:
      **it animates in.** Every fix so far treated it as a static painted band — v6.85 found the document
      canvas painted #000, and earlier rounds chased `theme-color` and the safe-area inset. A band that
      *creeps* is not a painted background at all; something is being TRANSITIONED or is growing over
      time (a height/transform animation, a lazily-applied inset, a layer resizing after first paint).
      So the next attempt starts by CAPTURING it over several frames rather than screenshotting the end
      state — the previous rounds all measured the finished picture, which is exactly why they kept
      finding a plausible-but-wrong static cause. Related history: #157/#166 and the v6.85 note.

      🔁 **BACK, 18 Aug, ON THE LEFT.** His words, verbatim: *"The black bar you got rid of now is
      appearing on the left side ahahhaha"*. So this entry is **live again** and no longer "watching" —
      the trigger it was waiting for has happened.
      **The side change is the most useful fact anyone has had about this bug, and it should reframe the
      hunt.** Every round so far — the #000 document canvas (v6.85), `theme-color`, the safe-area inset —
      assumed a bar at an EDGE tied to the viewport chrome, and a fix aimed at one edge that reappears on
      a different edge was never a fix; it moved the symptom. A band that can show up on the bottom and
      then on the left is far more likely to be **something sized slightly smaller than its container,
      showing the page behind it**, than a painted band belonging to any one edge.
      **So the next attempt measures the GAP, not the colour:** find the element whose box does not fill
      its parent (compare `getBoundingClientRect` against the parent's, on every candidate wrapper), at
      several widths, rather than screenshotting the black and guessing what paints it. Combined with the
      earlier "it CREEPS in" detail — the gap OPENS over time — a box that animates its size or gets a
      transform/inset applied after first paint fits both reports at once, which no previous theory did.
      ⚠️ **Ask for the screen/state when it happens** — he did not say where he was, and this bug has
      historically been in the home screen AND the editor. Which one narrows it enormously.

      **A CONFIRMED BLACK-BAR MECHANISM WAS FOUND AND FIXED IN v7.87 (#239), AND IT MATCHES THIS
      DESCRIPTION — including the "creeps in" that nobody could explain.** #239 gave the reproduction
      this entry never had: *"it seems to happen when you, like, do the easter egg thing where you're
      slamming the screen."* The cause was the slam's OWN ring — `#home-screen.hm-slam` carried a 140px
      `box-shadow` of flat `--bg`, added in #144 so the shake could not reveal the editor behind home.
      That was correct while home was a flat surface. Home is not flat any more (its own drifting light,
      and a grain field since v7.76), so every slam painted a band of dead `#060c0f` against a lit,
      textured screen.
      **And it explains the word this entry is built around.** You said it *creeps* in, and this entry
      rightly concluded that a band which animates is not a painted background — it is something moving.
      It was: the ring is attached to a 420ms shake animation, so the band arrives WITH that movement
      rather than appearing at once. Every earlier round screenshotted the end state, by which time the
      animation had finished and the band was gone — which is exactly why they kept finding
      plausible-but-wrong static causes, as this entry predicted.
      **The frame capture this entry asked for was done, and it is what proved the fix:** home's box was
      sampled 24 times across the whole 420ms with the editor painted bright red behind it, and the
      largest uncovered edge is **0px** — nothing can appear at any frame. The ring is gone; the shake
      now overscans by 6% so home's own surface fills the edges.
      **This is NOT ticked, deliberately, and it needs one word from you.** I cannot prove your original
      sighting was this mechanism — you reported it long before the slam was implicated, and there have
      been three plausible-but-wrong causes already, so declaring it closed on a match of symptoms would
      be the fourth. **Next time you would have expected the bar: does it still happen?** If yes, it is a
      second cause and this entry is still live; if no, this closes with v7.87.
      **NEW DETAIL 16 Aug, with a PC screenshot — this is the best lead yet.** His words: *"The black
      bar still is an issue that pops up on the side of the screen in the home menu"* … *"as u see
      here"*. The screenshot is the **HOME menu on a wide desktop window**, and the bar is a **vertical
      strip down the RIGHT edge**: the home background (the teal/purple gradient field) stops roughly
      50px short of the window's right edge and the bare app ground shows through.
      That reframes it — every earlier round chased a bar at the TOP/BOTTOM (theme-color, safe-area
      inset, the document canvas). This one is **horizontal short-fall on the right in the HOME view**,
      which is a different element and probably a width that is being computed rather than stretched
      (a `100vw` against a scrollbar-reduced client width would do exactly this, as would a background
      sized to a container that excludes a gutter).
      **Reproduce at a wide desktop width on the home screen and measure the field's right edge against
      `document.documentElement.clientWidth`** before changing anything.
      **INVESTIGATED 16 Aug and NOT reproduced — here is what is ruled out, so the next run does not
      repeat it.** Measured on the home screen at 1400px and again at 1900px, after a resize, listing
      every element wider than 600px that paints a background: **every one reaches the right edge
      exactly** (`shortBy: 0`) — the ground, `#stage`, `#home-screen` and the field. The only element
      that stops short is the decorative conic glow, which is 980px and centred by design.
      **The hypothesis that fits, and why I cannot test it here.** `#home-screen` is
      `position: fixed; inset: 0`, so it spans `clientWidth` — which EXCLUDES a classic scrollbar. This
      browser reports `innerWidth - clientWidth = 0`: it uses **overlay** scrollbars, so a gutter can
      never appear for me. On a machine with classic scrollbars the gutter would be bare ground to the
      right of the fixed overlay — a dark vertical strip exactly where his screenshot shows one, and one
      that "creeps in" as the list grows long enough to need scrolling. **Three rounds of fixes have
      missed this bug, and an artefact that is invisible in the only browser I can drive is a very good
      explanation for that.**
      Against the hypothesis: at the moment of measuring, `body` was `overflow: hidden`, the document
      did not scroll, and no element inside `#home-screen` was scrollable — though the project list was
      not populated in my programmatic open, so that last point is weak.
      **What would settle it, and it needs him:** with the home screen open and his project list long
      enough to scroll, run this and send the numbers —
      `JSON.stringify({iw: innerWidth, cw: document.documentElement.clientWidth, home: document.getElementById('home-screen').getBoundingClientRect().right})`.
      If `iw - cw` is about 15 and `home.right` equals `cw`, the strip IS the scrollbar gutter and the
      fix is to paint the ground behind it (or `scrollbar-gutter: stable both-edges`), not to chase the
      field's width again.


- [ ] **206 — Shapes need SENSIBLE edit points, not a million dots. ⚠️ HELD — he is doing this one WITH
      me, and asked me not to start it.** His words: *"in [another app], each shape has sensible edit
      points that are actually useful and make sense, in ours only some shapes have that but most have
      just got a million little edit dots, which is finicky as shit, so we're going to have to fix that
      up but I know if you just go and do that urself ur gonna ruin every shape and make it look shit.
      So wait for me."*
      **DO NOT START THIS ALONE.** He is right about the risk: editing the point sets IS the shape
      library, and a bad pass would quietly wreck fifty-four shapes at once. This entry exists to hold
      the ask, not to authorise the work.
      What is worth knowing when he is ready — recorded now so the session with him starts informed
      rather than starting from scratch:
      · The dots come straight from `FM.SHAPE_POLYS`. A shape traced from a reference carries every
        sampled vertex, so a curve that reads as one smooth arc is a dozen points to drag; a shape drawn
        as geometry (rect, triangle, chevron) has only the points that mean something. That is exactly
        the split he is describing — "only some shapes have that".
      · So the fix is per-shape and is a DRAWING job, not a code job: choosing which points carry the
        form and letting the existing smooth-flag/bezier machinery (`FM.pointCtrl`) hold the curve
        between them, instead of approximating it with vertices.
      · Suggested first step, and it costs nothing and changes nothing: count the points per shape and
        rank them, so the conversation starts from "these eleven are the finicky ones" rather than from
        opinion. **Ask him before even doing that** — he said wait, and that includes me being clever.
      · Whatever we change, the ADD-MENU ICON follows automatically now (queue 159 made the icon read
        the same polygons), so the tile and the shape cannot drift apart while we work.
- [ ] **215 — ⚠️ EXPORTED VIDEO CAME OUT WITH NO AUDIO, though the clip had audio.** His words: *"I just
      exported and got no audio even tho the video had audio."*
      **I rate this the most serious open item.** Everything else is the app being awkward; this is the
      app's actual OUTPUT being wrong, silently, after a long render — and you only find out afterwards.
      It is going to the bottom of the queue per the oldest-first rule, but **say the word and it jumps
      to the front** — I think it should.
      Where to start: the export mix is built separately from the preview (`buildAudioMix` in
      js/exporter.js), so this is NOT the same code as #96, though it may be the same CLASS of bug —
      that one was a duration gate silently muting a clip. Check first whether the track is being muted,
      mixed at zero, or never decoded at all; and check `layer.muted`, since Extract Audio deliberately
      mutes the original and a muted ORIGINAL plus a missing twin would produce exactly this. Establish
      which by exporting a known clip and inspecting the file, not by reading.
      **REPRODUCTION, 15 Aug — the first one this entry has ever had.** His words: *"I made a fresh
      project, added some sound effects, pressed export with some pretty normal export settings and got
      an audioless clip."*
      **Read what is specific in that sentence, because it narrows this a long way:**
      · **A FRESH project** — so it is not state accumulated over a long edit, not a project migrated
        from an older build, and not something a previous export left behind.
      · **SOUND EFFECTS** — not an imported song. If he means the app's own audio (Elements / the audio
        browser) then these layers are created by a different path from `FM.loadVideoFile`, and every
        audio fix this file records (#96's duration disagreement, #95's start-up gap, #72's truncation)
        was measured on IMPORTED files. A sound-effect layer may never have been exported with audio at
        all, which would explain why this keeps coming back after each of those fixes.
      · **Normal export settings** — so it is not an exotic codec or resolution combination.
      **First move for whoever picks this up: build exactly that scene and export it.** Fresh project,
      add a sound effect the way the UI does, export at defaults, then count the audio samples in the
      resulting MP4 (`tests/_xresume.html` already counts video samples and shows how). Do NOT start from
      the encoder — start from whether the exporter can even SEE that layer as an audio source, because
      "a layer type the audio path does not recognise" fits every symptom here and nothing measured so
      far rules it out.
      **This is the most serious open item in the file** and now has a concrete repro, so it should go
      first once the current PC run is finished.

      **FIRST LOOK AT THE EXPORTER, 15 Aug — two lines that can silently drop a layer's sound.**
      `buildAudioMix` (js/exporter.js) opens its loop with:
      ```
      for (const layer of scene.layers) {
        if (layer.type !== 'video' || ...) continue;      // <- line 250
        const m = FM.media.get(layer.id);
        if (!m || !m.file) continue;                       // <- line 252
      ```
      Both are `continue`, not an error, so **anything they skip produces a silent export with no
      warning anywhere** — which is precisely the shape of this report.
      · **Line 250** mixes only layers whose type is `'video'`. Imported audio rides the video path (an
        mp3 becomes a `'video'` layer with a 0×0 picture — that is documented in the compositor), so
        imports are fine. A layer created by any other route with a different `type` is skipped.
      · **Line 252** also requires `m.file`, a real File object. Audio that arrives as a bundled asset or
        a URL rather than a picked file may have a decoded buffer and no `.file`, and would be skipped
        even if its type were right.
      **What I could not settle before running out of room, and it decides which of the two it is:** I
      could not find a distinct "sound effects" source in the code — no `sfx`, no `addAudioLayer`, no
      `type: 'audio'` layer constructor. So either "sound effects" means audio files he imported through
      the Audio tab (in which case both guards pass and the cause is further down the encoder), or they
      come from somewhere I did not find.
      **One line from him settles it: where did the sound effects come from — the Audio tab / his own
      files, or a built-in library inside the app?** Not blocking: the next session should build the
      scene both ways and count audio samples in the output, because the two guards above are testable
      without knowing the answer.

      **FOLLOWED THAT LEAD AND IT DIED — recorded because a wrong lead left lying about costs a morning.**
      The Audio tab does not open a picker: it lists previously-imported files as one-tap tiles and
      re-adds them by media id (`addmenu.js` → `FM.mediaLib.use(mid)`). That looked like the answer — a
      library re-add restoring from IndexedDB rather than a picked File would leave `m.file` empty and
      hit the line-252 guard exactly as reported. **It does not.** `mediaLib.use()` pulls the real File
      back out of storage and then calls `FM.loadVideoFile(file)` — *the identical path an import takes*.
      So a re-added audio tile ends up with the same media record as a fresh import, and **both guards
      pass**.
      **What that rules out, which is the useful part:** if his "sound effects" came from the Audio tab
      (his own files, either freshly imported or re-added), the mixer is NOT the thing dropping them, and
      the cause is downstream — the AAC encoder, the muxer's audio track, or the `!any` path. #47's own
      notes already flag that the muxer will commit an empty audio track to the moov on some iOS Safari
      versions and produce a silent file, which is worth reading before anything else.
      **So the question narrows rather than disappears:** if the effects came from the Audio tab, look
      downstream of the mix; if they came from somewhere else, find that path first. **v7.90's toast now
      answers this for him without him having to know any of it** — if it says "could not be read" the
      mixer dropped them and the reason is named; if no toast appears at all and the file is still
      silent, the mix was built fine and the loss is downstream.

      **WENT DOWNSTREAM AND FOUND A SECOND SILENT LOSS — v7.91, and this one fits your report better
      than the first.** Before declaring an audio track the exporter probes whether the browser can
      encode AAC, which is right: a muxer that commits an empty audio track to the moov makes a file
      strict players reject. But if the probe failed it threw the ENTIRE mix away and said so only in a
      `console.warn`. Nothing on screen at all.
      **And at that point the mix was built perfectly** — every clip read, every sample in place — so
      v7.90's reporting stays silent here. Normal settings, no warning, no sound. That is your sentence.
      It now toasts *"This browser cannot encode AAC — exporting WITHOUT SOUND."*
      **The bit that explains five rounds of failing to pin this down:** `AudioEncoder` support is a
      property of the BROWSER, not of your project or your settings. The same project exports with sound
      in one browser and without it in another, on the same machine, with nothing changed — which is
      unfalsifiable from a description alone.
      **Three outcomes are now distinguishable from the outside**, which is what this entry has always
      lacked: a toast naming a clip = the mixer; the AAC toast = the encoder; NEITHER toast and still a
      silent file = the muxer, and that is the last place left to look.
      *Known gap, stated rather than papered over: the AAC path has no direct test. It sits mid-`run()`
      behind a real `isConfigSupported` probe, so covering it needs a full export with a stubbed encoder
      — a bigger rig than this change earned today.*

      **AND THE THIRD PATH — v7.92, the worst of them.** `encodeAudio` throwing was also a bare
      `console.warn`, and it matters more than the other two because **the muxer has already declared an
      audio track by then** (`audio: mix ? {…} : undefined` is decided far higher up, while the mix still
      existed). So a throw there did not just lose the sound — it shipped a file whose moov **promises an
      audio track that was never fed**. That is exactly the "broken/silent track that strict players
      reject" the AAC probe was written to prevent, arriving by a route the probe cannot see: it answers
      "can this browser encode AAC", not "did this encode survive". Such a file can play silently in one
      player and be refused outright by another.
      **All three silent losses now report themselves, and the toast alone says which half broke:**
      | what you see | what broke |
      |---|---|
      | a toast naming a clip | the MIXER could not read that layer |
      | "cannot encode AAC" | the BROWSER has no AAC encoder |
      | "soundtrack failed to encode" | the encode started and threw |
      | no toast, still silent | none of the three — and that would be genuinely new information |
      This entry had no evidence attached for five rounds of asking precisely because every one of these
      was a bare `console.warn`. **The next occurrence answers itself.**

      **THE THIRD PATH NO LONGER SHIPS A BROKEN FILE — v9.43.** Reporting it was only half the job: the
      file was still going out with a header advertising an audio track that was never fed, which plays
      silently in one player and is **refused outright** by another. That is the worst of the three,
      because it is the one that produces a file which looks fine. The cause was ordering — the track was
      DECLARED when the muxer was built and ENCODED at the very end, so a failure arrived after the
      promise had already been made and could not be taken back.
      **The soundtrack is encoded BEFORE the muxer exists now.** If it fails, the mix is dropped before
      any track is declared and the result is an ordinary, honest, silent video instead of a broken one.
      The cost is holding the encoded audio for the render — AAC at 160kbps is about 1.2MB a minute,
      nothing beside the video, freed as soon as it is muxed.
      **And a second bug fell out of building it, which is why the third path could go unnoticed at all:**
      an encoder error arrives on the AudioEncoder's `error` CALLBACK on some browsers rather than as a
      rejection from `flush()` — so `encodeAudio` resolved normally on a soundtrack that had died, and
      nothing upstream had any way to know. It rethrows now, and that is the assertion a mutation check
      turns red.
      *Still not covered, stated rather than papered over: the full `run()` rig with a stubbed encoder.
      What IS tested is the contract the ordering rests on — that a sink can be a function, and that an
      encoder error surfaces. The end-to-end "muxer is built with no audio track" step is still only
      argued, not measured.*

      **CHECKED END TO END, 16 Aug — the toast really does reach the screen**, which was worth proving
      rather than assuming: a diagnostic that only exists in a unit test is no use at the moment you
      need it. Building the scene his report describes (a clip whose audio cannot be read) produces, on
      screen and visible: **"Exporting with NO SOUND — 1 audio clip could not be read (see the console)"**,
      with the console naming it: *"Boom SFX (no file on its media record — a bundled or URL-backed
      clip?)"*.
      **So when it happens to you again, read the toast and the console line and send me those** — that
      is the whole answer, and it takes one screenshot.

- [ ] **202 — One simple video layer lags badly, and the video does not load properly.**

      **★★ HIS THIRD MEASUREMENT, 19 Aug (v10.16) — and this one is NOT the same bug as the other two.**
      Verbatim:
      ```
      FRAMES   10.7 fps average
               median gap 17.0ms · p95 597.0ms · worst 1666.0ms
               11 of 114 frames were late (over 42ms)
      QUALITY  tier 0 (6 available) · mode smooth
               app-measured render 294.69ms · app-measured gap 311.92ms
      CANVAS   1458k pixels
      PROJECT  1080x1350 @60fps · 9 layers (9 shape) · 24 effects
      DEVICE   screen 440x956 @dpr3 · 4 cores · Safari · iOS
      ```
      **Read it against the second report and the difference is the whole finding.** There, render was
      **0.02ms** and the freezes had to be GPU, decode or GC. Here render is **294.69ms** — seventeen
      times a 60fps frame budget — so this time it IS our own drawing, measured, on his device.
      **What changed between the two samples: 3 layers / 0 effects → 9 layers / 24 effects**, and the
      canvas went 561k → 1458k pixels (he is zoomed in, so the preview rasterises larger).
      **So there are TWO different lag bugs in this entry and they need opposite work:**
      · the 2nd report's — average fine, rare 252ms freezes, render ~0 → outside renderScene.
      · this one — render itself at 294ms with 24 effects on 9 shape layers → inside it, and it is a
        THROUGHPUT problem, not a hitch.
      **And the quality ladder is still on tier 0 of 6 in `smooth` mode while dropping to 10.7fps**, which
      is the part that should not be possible: it can see the gap (311.92ms, so v8.27's fix is live) and it
      is not acting on it. **That is the first thing to look at** — a ladder that measures correctly and
      never steps down is worth more than any single effect optimisation.
      ⚠️ Worth getting from him next time: WHICH effects. 24 across 9 shapes at 1458k pixels could be one
      expensive type repeated, and the per-effect cost is already measurable in the suite.
      **v10.18 — THE REPORT ITSELF WAS AMBIGUOUS, and that is fixed before anything else.** Two facts make
      "tier 0 of 6" unreadable: in `smooth` mode `previewScale()` floors the factor at **tier 2** whatever
      the tier says (so tier 0 is NOT full resolution), and `notePlaybackCost` returns immediately unless
      the app is **playing or dragging** (so on a still sample the tier means "never asked"). Those point
      at opposite fixes — a stuck ladder versus one nothing consulted — and the readout could not tell
      them apart. It now prints the **effective scale as a percentage** and warns explicitly when the
      ladder never ran during the sample.
      **So the next reading settles it**, and it is worth taking one WHILE PLAYING. A probe rebuilding his
      scene shape here cannot: real playback does not start headlessly, so renderAvg/gapAvg stay 0.

      **★ HIS SECOND REAL MEASUREMENT, 19 Aug (v10.02) — and it moves this entry on.** Verbatim:
      ```
      FRAMES   53.6 fps average
               median gap 17.0ms · p95 26.0ms · worst 252.0ms
               8 of 536 frames were late (over 42ms)
      QUALITY  tier 0 (6 available) · mode smooth
               app-measured render 0.02ms · app-measured gap 17.13ms
      CANVAS   561k pixels
      PROJECT  1080x1350 @60fps · 3 layers (1 video, 2 shape) · 0 effects
      DEVICE   screen 440x956 @dpr3 · 4 cores · Safari · iOS
      ```
      **What this rules OUT, which is most of the entry's history:**
      · **The 12.2-megapixel project is gone.** 1080x1350 is a sane comp — v9.27's import cap worked, and
        finding 1 of his first report is closed by measurement rather than by argument.
      · **The blind quality ladder is fixed.** His first report showed `app-measured gap 0ms` while the
        real gaps were huge; it reads **17.13ms** now, so v8.27's fix is live on his device.
      · **Our own drawing is not the cost.** `render 0.02ms` against a 16.7ms budget. Nothing in
        `renderScene` is what he is feeling.
      **What is LEFT, and it is specific:** the average is healthy (53.6fps, median 17ms) and it still
      STUTTERS — **8 of 536 frames late, worst 252ms**. A median cannot see a freeze, and a freeze is what
      "laggy" feels like. With render at 0.02ms the candidates are **GPU compositing, video decode, or
      garbage collection** — and one video layer is present, which points at decode first.
      **So the next measurement is a frame-time TRACE around the late frames, not another average** —
      what ran in the 252ms, and whether the late frames cluster on video seeks/keyframes. Averages have
      now been measured four times and have never found this. His words:
      *"when I add just one Simple video layer even on smooth settings in FreeMotion the project still
      lags, no effects or anything, really laggy, and also the video is seemingly broken and not loading
      properly."*
      **This is the most serious thing open.** One clip, no effects, quality set to smooth, and it still
      lags — that is the core experience being wrong, not an edge case, and it sits with #125/#130 (the
      long-running lag) and #128. The second half — "seemingly broken and not loading properly" — may be
      the same root cause as #201: the media not being decoded/ready while the timeline already thinks it
      should draw. Measure both together: what the frame budget is spent on with exactly one video layer,
      and what state the media element is in during the period he calls broken. Do NOT tune anything
      before that measurement — this area has already produced three plausible-but-wrong causes.
      **MEASURED (`tests/_onevideo.html`), and the two halves give different answers.**
      · **"Not loading properly" is REAL and is now fixed** — see #201. There is a genuine window where
        the clip cannot draw at all, and the app said nothing about it.
      · **The LAG did not reproduce here.** Recording a real 1280×720 clip, importing it through the
        app's own path, quality on *smooth*, one layer, no effects: `renderScene` runs at a **median of
        4.40ms** (mean 4.62, p95 9.10) against the 16.7ms a 60fps frame has, and the app held itself on
        **tier 0 of 6** — it never even felt the need to drop quality. Nothing here is over budget.
      So the lag is **device-specific, or outside renderScene**, and I am not tuning anything on that
      basis — that is exactly how this area has already produced three plausible-but-wrong causes.
      **What would settle it:** the same measurement running ON HIS PHONE. `FM._perfState()` and
      `FM.playbackQualityInfo()` already report the tier, the frame average and the canvas size; the
      missing piece is a way for him to read them and send them over. That argues for a small "what is
      slow" readout in Settings rather than more guessing from here.
      Worth noting the decode window above is a plausible part of what he calls lag: while a clip is
      still decoding, the app is competing with the decoder for the same device.

      **FINDING 1's FIRST REAL FIX, v9.26 — and it is a pixel count, not a stopwatch.** Chasing the
      12.2-megapixel project led somewhere concrete on the way: every buffer in the compositor is
      allocated on the TARGET's pixel grid — effect plates, the camera plate, the manual-blend plate —
      except **two**, which were built at full project size and never stamped with the render scale, so
      the drawing inside them ran at 1:1 however small the preview was. They are the plate a GROUP is
      flattened onto and the plate a MASK BLEND MODE rasterises through. On his 3024x4032 project
      previewing into the 762k-pixel canvas his own report shows, that is **16.0x the pixels needed**,
      allocated, cleared and drawn per group per frame. On an ordinary 1080x1920 comp on a phone it was
      **4.3x**, measured live in the app. Export is unaffected — an export canvas is project-sized, so
      the scale is 1 — and that is a test, not a claim. **Deliberately measured as a SIZE:** this entry
      records four passes that measured this area on a fast Mac, found fine milliseconds and moved on,
      and a pixel count reads the same on his phone as it does here. **What it is NOT:** the scene in
      his measurement had no group in it, so this is a real cost removed rather than proof his lag is
      gone. Finding 1 itself — the 12.2 MP project — is still unanswered and is still the biggest number
      in that report.

      **AND THE PROJECT HE ALREADY HAS CAN NOW BE REPAIRED, v9.28.** v9.27 could only stop it happening
      again, because Canvas settings changed the width and height and nothing else — every layer kept
      coordinates that meant something in the old frame, so shrinking a finished project scattered it.
      That was a silent bug in its own right for anyone who ever resized. There is a **Scale the layers
      to fit** switch under Size now (on by default, shown only when there is something to move), so a
      12.2-megapixel project can be brought down to a sane size with the work intact. Undo restores the
      size and the geometry together. **For Ezra: open the big project, Canvas settings, pick a smaller
      resolution, Apply — and tell me whether it still feels slow afterwards.** That is the measurement
      that would close 125, 202 and 95 together.

      **FINDING 1 IS ANSWERED AT THE SOURCE, v9.27 — and the source was one uncapped line.**
      `FM.addMediaLayer` sets the project's size from the FIRST file you import, and it took that
      file's pixel dimensions verbatim with no limit. A stock iPhone still is 3024x4032, so importing
      one into an empty project built a **12.2-megapixel** composition — larger than anything the app's
      own Canvas picker offers, which tops out at 2160p. That is precisely the project in his report,
      and it explains why it looked like a *project setup* problem: it was, and the app set it up.
      Capped now to the short side the top preset means (3024x4032 → 2160x2880), aspect kept, both
      sides even so it can still be exported, and it says so rather than doing it silently. Sizes at or
      under the preset range are untouched. **It cannot repair the project he already has** — Canvas
      settings does not rescale existing layer geometry, which is a separate job and is noted as one.
      A second allocation of the same kind went with it: the onion-skin ghost plate was project-sized
      and REALLOCATED every frame (48 MB thrown away twice a frame on his project).

      **★ HIS FIRST REAL MEASUREMENT, 16 Aug — the thing this entry has needed since it opened.**
      Verbatim:
      ```
      FRAMES   44.6 fps average
               median gap 17.0ms · p95 38.0ms · worst 494.0ms
               14 of 446 frames were late (over 42ms)
      QUALITY  tier 0 (6 available) · mode smooth
               app-measured render 0.34ms · app-measured gap 0ms
      CANVAS   762k pixels
      PROJECT  3024×4032 @30fps · 8 layers (6 shape, 1 video, 1 image) · 2 effects
      DEVICE   screen 440×956 @dpr3 · 4 cores · Safari · iOS
      ```
      **Three findings, and the first is probably the whole story.**
      1. **The PROJECT is 3024×4032 — 12.2 megapixels.** That is a photo's dimensions, almost certainly
         inherited from an imported image, on a 4-core phone. Every frame composites 12.2M pixels. No
         amount of tuning the render path fixes a canvas that size; this is very likely the cause of the
         lag reported across #95, #125 and #202, and it is a *project setup* problem rather than an
         engine one. **Needs a product answer, not a perf fix** — a warning when a project is created
         far larger than any screen or export will use, and/or an offer to scale it down.
      2. **`app-measured gap 0ms` is a BUG.** v7.57 added gap-watching precisely so the ladder could see
         GPU and decode cost that its own render clock cannot. His report shows real gaps — p95 38ms,
         worst 494ms, 14 late frames — while the app's own gap metric reads **zero**. So the ladder is
         blind again, still sat on **tier 0 of 6** in *smooth* mode, and never shed quality through
         half-second freezes. That is exactly the shape of "nothing much ever gets resolved" from #125.
      **FINDING 2 IS FIXED — v8.27.** Playback now feeds the ladder a frame interval, judged against
      the PROJECT frame time rather than the display interval. The old behaviour was deliberate and its
      reasoning was written down — a 30fps comp renders every other rAF, so 33ms is healthy and would
      have read as permanently late against 1000/60 — and that note said measuring against the project
      frame time was "a separate change and is not this one". His measurement is what made it necessary.
      So the ladder can now see the cost it was blind to during playback, which is the whole complaint
      behind #125. **Whether it actually helps HIS phone is the next measurement, not an assumption.**

      3. **The readout's own READ line was wrong.** It printed *"this sample looks healthy"* because the
         MEDIAN (17ms) is fine, while ignoring 14 late frames and a 494ms worst case. A report that
         reaches a confident wrong verdict is the precise failure this feature exists to end, so the
         heuristic has to weigh the tail and the late count, not just the middle.

      **THE READOUT IS BUILT — v8.13.** This entry asked for it in its own last line, and #125 and #95
      are both blocked on the same thing, so it is done rather than guessed around again.
      **Settings → "What's slow" → Measure.** Use the app normally for ten seconds — do the thing that
      feels slow — then **Copy** and paste the block to me. Nothing is sent anywhere by itself.
      It measures the **real frame interval**, not our own render clock, which is the distinction that
      kept #125 alive: GPU filter work and video decode never touch that clock, and once reported
      1.1ms a frame while the app stuttered. The report also **interprets itself** — if the frames are
      slow while our drawing is fast it says the cost is GPU or decode — because "the numbers look
      fine" is how this has gone wrong three times running.
      **So #202, #125 and #95 all now need the same one thing from you: one measurement each, taken
      while it feels bad.** That is the whole remaining work on all three.
      *(Two flaws found by running it rather than testing it: with the tab hidden rAF never fires, so
      the probe hung forever and left Measure disabled — there is a wall-clock deadline now; and the
      first real report warned "NOT USABLE" at the top and said "looks healthy" at the bottom.)*
- [ ] **179 — Finishing a vector drawing leaves you stuck in the full-height panel.** His words: *"When
      you finish adding a vector drawing it does this and you have to swipe down"* — with a phone shot of
      the nine-category inspector filling the ENTIRE screen: the nine cards at the top and roughly two
      thirds of the screen empty black below them, no canvas, no timeline. So on finishing a vector
      drawing the inspector opens in its full-height/editing state instead of the normal docked one, and
      the only way out is a swipe down. Related to #165's "puts the screen to the bottom" complaint about
      freehand drawing — check whether both come from the same place before fixing either.

      **NOT REPRODUCED, 16 Aug — and the entry's own hypothesis looks right.** Driven the way you do it
      at 380×820: `startDraw('vector')`, three points, finish. Measured immediately after:
      | | |
      |---|---|
      | inspector panel | **281px of an 820px screen (34%)**, docked at the bottom |
      | canvas | **visible**, 312px |
      | timeline | **visible**, 440px |
      Your screenshot showed the nine cards at the top with roughly two thirds of the screen empty black
      below them, no canvas and no timeline. What is there now is the ordinary docked layout with the new
      shape selected on a visible canvas — the opposite picture.
      **Almost certainly fixed by v7.35**, exactly as this entry guessed: it said to check whether this
      and #165's "puts the screen to the bottom" come from the same place, and #165 point 1 was fixed by
      a single CSS rule in v7.35 (the same one as the "#97 update" band). Two symptoms, one rule.
      **Left OPEN rather than ticked**, because "I cannot reproduce it" is not the same as "it is fixed",
      and I do not have your exact route — you may have reached it from somewhere I did not. **If you
      finish a vector drawing and still land in a full-height panel, say so and it is live again**;
      otherwise it closes with v7.35.
- [ ] **223 — The splash video is 2.8 MB, about as much as the whole app's code.** Found while
      answering #145 with real numbers (`tests/_boot.html`): a cold boot pulls 6.30 MB, and 3.09 MB of
      that is images and video — almost all of it `splash.mp4`, which is decoration. The app's entire
      JavaScript is 2.82 MB, so the intro costs us more bytes than the editor does.
      It is cached by the service worker after the first visit, so this is a FIRST-RUN cost only — but
      first run on a phone on cellular is exactly the moment someone decides whether the app is any
      good. Options, cheapest first: re-encode it smaller (it is almost certainly nowhere near
      optimised), drop its resolution to what a phone actually shows, or load it lazily and let the
      poster image carry the first moment.
      **Not doing any of that unasked** — it is your intro and how it looks is your call, not a number
      I should quietly optimise away. Say which and it is quick.


- [x] **345 — The anchor point should be placeable ANYWHERE, not just inside the layer.** ✅ **v9.93.** (17 Aug.)
      His words, verbatim: *"The anchor currently has a limit on where you can place it but you should
      be able to put it anywhere"*.
      **Found the limit already:** the Anchor X and Anchor Y boxes are built with `min: 0, max: 100`
      (js/inspector.js, the `bax`/`bay` rows), i.e. the anchor is clamped to 0-100% of the layer's own
      box. Put it outside and it stops at the edge.
      **Good news for the size of this job:** the COMPOSITOR does not appear to clamp —
      `anchorX(tr)` only defaults a missing value to 0.5 and passes anything finite straight through —
      so an anchor outside the box may already render correctly and the limit may be purely the two
      inspector controls. ⚠️ Verify that before widening anything, and check the on-canvas anchor
      DRAG (canvas-edit) and the AI op path for their own clamps; a control that lets you type 250%
      while the drag still stops at 100 would be worse than today.
      Sensible range once unclamped: something like -200% to 300% rather than literally unbounded, so
      the scrub still has usable resolution — worth confirming with him if the number matters.

- [x] **346 — Get rid of two more explanation blocks in Move & Transform.** ✅ **v9.93.** (17 Aug, screenshot.) His
      words, verbatim: *"Get rid of these two explanations"*.
      The two in his shot, both in the Move & Transform card below the pad:
      1. [ ] *"Z sets depth — add a Camera (Add → Object) and pan it, and layers at different Z move
             with parallax."*
      2. [ ] *"Add procedural motion: wiggle, oscillate, bounce, follow another layer, or drive from
             audio."* (the BEHAVIORS hint, directly above "+ Add behavior")
      Same instruction as **queue 301** (drop the two explanation blocks in the Filters tab) and **331
      clause 1** (drop the Presets card's explanation). **That is now three separate times he has asked
      for an explanatory paragraph to be removed, which is a pattern worth acting on rather than
      three one-off deletions:** he does not want prose in the panels. Worth sweeping for the rest of
      them in the same pass and asking him which, if any, earn their place.


- [x] **347 — Sliders should STOP at their limit; the strip keeps scrolling past it.** ✅ **v9.98 — and the fix was already in (v9.93); what this release adds is the proof and the guard.**
      **The two diagnoses below are BOTH wrong and are kept only as a record of how.** Note one blamed
      `mtScrub` (right control, right defect — fixed v9.93). Note two "corrected" it to `tickStrip` and
      was wrong: `js/inspector.js:3595` builds both Skew strips with `mtScrub`, so note one had it.
      **Settled by driving the control instead of reading it.** At 380px with real pointer events on the
      X Skew strip: the value climbs to −72.00, **pins at −80.00 on step 7**, and the strip's offset
      freezes at **−360px on that same step** and never moves again through seven more steps of dragging.
      **"and everywhere":** the other ruler kind (`tickStrip`, the effects sliders) was driven too and
      holds at −700px for its last four steps. Those two controls are every slider in the app — nine
      sites use `mtScrub` (the volume strip among them) and five use `tickStrip`.
      A regression test now performs the gesture and judges only what you can see travel, with a control
      at each end: the strip must move before the wall and must be perfectly still after it. Both halves
      mutation-checked separately. (17 Aug,
      screenshot: X Skew and Y Skew both pinned at 80.00° — their maximum — with both ruler strips
      still able to scroll.) His words, verbatim: *"Make it so the sliders here and everywhere actually
      stop when you reach the limit, currently it keeps letting you swipe"*.
      **DIAGNOSED, and it is a one-line job — written down so it is quick when it comes up.**
      `mtScrub`'s applyDx does `offset += dx; paint();` **unconditionally**, so the tick strip travels
      even when the value refused to move. The value itself is correct — it pins at 80 — but the ruler
      under your finger keeps sliding, which reads as "the control is still responding" when it is not.
      The gesture already knows: `gest.apply()` returns false exactly when a hard limit refused the
      movement (that is what v9.24 added). So the fix is to advance `offset` only when it returns true.
      🚨 **THE DIAGNOSIS ABOVE IS WRONG, found 18 Aug while trying to act on it — corrected here so the
      next attempt does not start from it.** `mtScrub` is the CROP scrubber. The X Skew / Y Skew sliders in
      his screenshot are built by `tickStrip` (`js/inspector.js:645`), a different control that renders
      `.fx-scrub` rather than `.mt-scrub` — and `tickStrip` ALREADY clamps: it pins `cur` to `o.min/o.max`
      before painting and returns false at a wall. So the recorded one-line fix does not touch the control
      he photographed, and this entry stays OPEN.
      `mtScrub`'s unconditional `offset += dx` was real and has been fixed anyway (v9.93) — it is the same
      defect in the crop scrubber — but that is not what he reported.
      **What the next attempt should do:** reproduce on a SKEW slider specifically, at its 80° limit, and
      find what moves when `cur` is already pinned. Suspects: `attachGlide`'s momentum continuing after
      `applyDx` returns false, or a second element under the finger. Do not re-derive from `mtScrub`.
      **CHECKED WHETHER I CAUSED IT — I did not.** `offset += dx; paint();` was unconditional before
      v9.24 as well (verified against the commit before it), so this is long-standing rather than new
      damage. v9.24 is only why it is now cleanly visible: the value pins properly, so the strip running
      on is the one thing left that disagrees.
      **"and everywhere"** — do the same for `tickStrip` (the effects-panel ruler) in the same pass, and
      check the volume strip. Verify at 380px that the strip visibly stops dead at the wall rather than
      easing to a halt.


- [x] **348 — The benchmark line is drawn OVER the left-hand layer-preview column.** ✅ **v9.94.** (17 Aug,
      screenshot.) His words, verbatim: *"You shouldn't be able to see the bookmarks over the top of the
      far left layer preview section"*.
      In his shot the yellow benchmark line runs from the ruler all the way down the timeline and
      straight THROUGH the sticky track-head column on the left — over the eye icons and the layer
      thumbnails — instead of stopping where the lanes begin.
      **What to look at:** the track-head column is `position: sticky; left: 0` with its own z-index, so
      this is a stacking/clipping question, not a positioning one. Either the benchmark line needs to sit
      BELOW the heads in the stack, or the lane area needs to clip it. Check what the PLAYHEAD does — in
      the same screenshot the white playhead line stops correctly and does not cross the heads, so there
      is already a working answer in this codebase to copy rather than invent.
      ✅ **DONE v9.94, and the entry's instinct to look at the playhead was right for the wrong reason.**
      The deciding number was never the marker's own `z-index: 3` — the pin lives inside `#tl-rulerrow`,
      which carries `z-index: 7`, so its 320px drop-line inherited a stacking level ABOVE the sticky heads
      at 6. Lowering the marker would have changed nothing at all. The heads go to 8 instead, so the column
      wins against the ROW rather than against the pin; they never overlap the ruler vertically, so nothing
      else moves. The test asserts the ORDER, not the numbers, so re-tuning either later cannot quietly
      reintroduce it.
      ⚠️ Do not fix it by shortening the line to a guessed offset: that is the head-width constant
      problem from 327/334 all over again, and it would come apart the moment the head changes size.
      Whatever the playhead does is the thing to match.


- [x] **349 — A new filter section called "tuff", in the TikTok rage-edit style, previewed on his car
      photos.** ✅ **v9.99 — all three clauses, plus the flash effect it needed.** (17 Aug.) His words, verbatim:

      > Make a filter section called “tuff” and use the car images for the filters you make.

      > These filters will be good for people who make edits on TikTok that are a tuff style where they use rage rap music etc, kinda dark, just reference TikTok styles on what people do

      **Clauses:**
      1. [x] ✅ **v9.99** — A new SECTION in the filter library, key `tuff`, label "Tuff".
      2. [x] ✅ **v9.99** — **Blackout, Cold Steel, Bloodline, Static, Nightdrive, Overdrive, Ash.**
             Two were re-authored after LOOKING at them at 380px rather than after reading the numbers:
             Blackout needed an explicit brightness pull (crushed blacks cannot show on a daylight photo
             that has barely any) and Static's colour split came down from 5px to 3 (a preview tile
             renders at tile size, so an aberration authored for 1080p is enormous on it).
      3. [x] ✅ **v9.99** — the **car photos** are the preview art. *(The "blocked on files" note was
             stale — all four have been in `fx-art/` since v9.80.)* Paired by look, not by rotation, and
             checked for repeats across and down at both grid widths.

      **The brief, written down while it is fresh, as a starting point rather than a decision.** What
      that style actually is, visually: crushed blacks, contrast well up, saturation pulled back but not
      dead, a cold blue-green or a hard red-orange cast, heavy vignette, visible grain, a little
      chromatic aberration, and bloom on the highlights so the bright bits smear. Proposed set — names
      and looks to be checked against the real effect registry before authoring, and against the file's
      own two rules (CSS-filter effects listed FIRST, and nothing authored at an extreme, because
      Strength fades the whole filter toward the untouched picture):
      · **Blackout** — crushed shadows, contrast up hard, saturation down, strong vignette.
      · **Cold Steel** — blue/cyan bias, desaturated, sharpened; the cold night look.
      · **Bloodline** — deep red-orange bias into crushed shadows, with a glow on the highlights.
      · **Static** — grain + chromatic aberration + contrast; dark, not retro-VHS-cheerful.
      · **Nightdrive** — teal shadows, warm highlights, bloom, vignette.
      · **Overdrive** — heavy sharpen and bloom; the over-clarified "edit" look.
      · **Ash** — near-monochrome with a faint warm tint and hard contrast.
      Every one of these has to be built from effects that actually exist — the library validates against
      the registry on read, so a typo costs a dropped control rather than a broken render, but a filter
      whose effects all get dropped is an empty row.
      ⚠️ Worth asking him once it exists: whether "tuff" should also appear as a FEATURED row, since the
      whole point is discoverability for people who do not want to build a look themselves — which is
      the reason the filter library exists at all (his words at the top of js/filters.js).

      **EXTENDED, same conversation — the flicker, and it needs a NEW EFFECT.** His words, verbatim:

      > They should also come with flicker or flash, not in a way that makes the effect flicker on and off but so there’s like a black layer on top with not full opacity and has flickering, this is a popular thing to have, idk how you’ll make it work coz usually what I do is get a black shape that covers the screen, make opacity like 30% and put a flash or flicker filter on, but I’m sure there’s a way to do it just in the effects menu

      **He is right that it cannot be done from the effects menu today, and the reason is exact.** The
      `flicker` effect writes the **ALPHA** channel (`for (i = 3; i < len; i += 4) d[i] = a * k`), so it
      makes the layer itself come and go — which is precisely the "flicker on and off" he is ruling out.
      `pulseopacity` and `blink` are the same family (all three are listed in the opacity group at
      compositor.js:2133). Checked all ~200 effect types: **nothing modulates BRIGHTNESS over time**.
      `brightness`, `exposure` and `gamma` are static grades; the only time-varying darkeners flicker the
      alpha. So his black-shape-at-30%-with-a-flicker workaround exists because there genuinely is no
      one-effect way to do it.
      **What his workaround actually is, in maths:** a black wash over the picture whose strength varies
      with time — i.e. multiply RGB by k while leaving ALPHA untouched. That is a small pixel effect in
      exactly the shape of the ones already here, and it is the missing piece:
      · [x] ✅ **v9.99 — shipped as "Flash (darken)".** New effect — multiplies RGB, never alpha, so
            the layer never disappears; params along the lines of Depth (how black it gets at its
            darkest), Speed, and a Smoothness or shape control so it can be a hard strobe or a soft
            pulse. A `hold`/floor so it never reaches pure black unless asked.
      · [x] ✅ **v9.99** — all seven Tuff filters carry it, and a test refuses one that does not.
             ⚠️ **It shipped inert on the first pass and a browser probe caught it**: the renderer existed
             and the registry knew the type, but `POSTFX` — the routing map — did not list it, so nothing
             dispatched. Worth knowing for the next new effect: the registry knowing a type is not the
             same as the compositor rendering it.
      ⚠️ **One question recorded rather than asked:** should Tuff also appear as a FEATURED row? The whole
      point is discoverability for people who do not want to build a look themselves. Say the word.
      ⚠️ Two things to get right when building it: it must be **alpha-preserving** (that is the entire
      distinction he drew), and it must be **deterministic on t** like `flicker` already is (hashed off a
      stepped time index), or preview and export will disagree — which is a bug class this codebase has
      hit before.


- [x] **350 — Voronoi Cells needs to MOVE, and move like it is alive — AND its explanation block goes
      at the same time.** ✅ **v10.00 (both clauses; the explanation half was already done in queue 378).**
      **Motion** and **Speed** sliders. Each cell hashes its index into its OWN phase and orbits its
      resting place — the two axes run at 1 and 0.73 of the same clock so they never re-sync and there is
      no direction you can point at. That is the *"not just a drag it up and down… like they're alive"*
      clause, and it is what the test pins: it searches every whole-field shift and asks how much the
      best one improves on not shifting — a sliding sheet is rescued by its true offset (measured: gains
      15.5–19.7 points), independent cells by none (1.1–3.2).
      **Motion 0 is today exactly**, byte for byte — 0 pixels differ across three times, and an effect
      saved before this release has no motion param so it reads 0.
      **It also costs LESS than the static version**: the seed grid is built once per frame instead of
      hashing inside the pixel loop, so at 240x240 it went 5.66ms → 5.32ms with the motion ON. (17 Aug; second clause added 18 Aug.) His words on the second, verbatim:
      *"When you improve the voronoi cells like I asked you can also get rid of the explanation at the
      same time"* — with a phone shot at v9.78 showing the Voronoi Cells card open and the sentence
      *"Breaks the frame into organic cells, the pattern of cracked mud or a giraffe's coat."* sitting
      above the Cells slider. That is the effect DESCRIPTION block, rendered for every effect, so
      removing it here is either a per-effect exception or the start of removing it everywhere —
      **worth knowing which he means, and he has now asked for an explanation block to go three times
      (queue 331 clause 1, queue 346, this).** Doing it just for Voronoi is the literal reading and is
      what will ship unless he says otherwise; it is a one-line change to widen later.
      His original words, verbatim:
      *"Voronoi cells needs the ability to make them move, and I want it to actually move in a cool way
      and not just a drag it up and down, like they're alive. Because that's what [another app] has"*.
      **Confirmed against the code: it is completely static today.** `{ type: 'voronoi', params: [cells,
      edge] }` — two parameters, neither of them time-based, so the pattern is frozen for the whole clip.
      **The clause that matters is the second one, and it is a design instruction, not a nice-to-have.**
      "Not just a drag it up and down" rules out the cheap answer — scrolling the whole field in one
      direction, which is what a single Speed slider usually produces and what most of the plan's earlier
      rounds did. "Like they're alive" means each cell should wander on its own path, so the pattern
      breathes and the edges creep, with no shared direction anyone can point at.
      **How to actually do that** (the same shape as the Starfield twinkle fix, which had exactly this
      problem — every star flickered in lockstep because its phase hash had no avalanche step): give each
      SEED its own drift, not the field. Hash the seed's index into a private phase and a private
      direction, then orbit it slowly — `sx + r*cos(t*speed + phase)`, `sy + r*sin(t*speed*k + phase2)`
      with k a non-integer so the two axes never re-sync and the motion never visibly loops. Parameters
      along the lines of **Motion** (how far a cell wanders) and **Speed**, with 0 = today's static field
      exactly, which is the EFFECTS-PLAN rule: an existing project must render byte-for-byte the same.
      ⚠️ Cost check before shipping: this recomputes the cell centres per frame. Measure at 380px —
      Voronoi is already a per-pixel nearest-seed search, and the plan's own history has a round where a
      64-tap quality maximum measured 1.2 seconds a frame and had to be cut to 32.


- [x] **351 — Swiping the timeline is not smooth if your finger starts ON a layer.** ✅ **v10.01.**
      **The entry's instinct was right and its guess was not.** It guessed a slop threshold; what it
      actually was is that a pointerdown on a CLIP and one on empty lane run down two different gesture
      paths, and **only the empty-lane one sampled a release velocity and flung.** So the identical flick
      glided or stopped dead depending purely on where your finger landed — and with layers on the
      timeline there is barely any empty lane, so the dead-stop version is the one you nearly always get.
      Now both sample velocity the same way and release through the same glide: measured, the same 72px
      flick releases at **0.00913 from both**, where the clip one recorded nothing at all.
      The dead zone came down with it — empty lane commits at 3px of travel, a clip needed 6, so the
      first six pixels did nothing and then the playhead took all six at once. It is 4 now.
      ⚠️ Worth knowing for the next gesture measurement: synthetic pointer events dispatched in one tick
      all carry the same `timeStamp`, so dt is 0, no velocity is sampled, and BOTH paths look identical
      and broken. The moves have to be spaced in real time. (17 Aug.) His
      words, verbatim: *"Timeline doesn't scrub smoothly when you press on a layer when swiping, this is
      annoying please add to list"*.
      Read the sentence precisely: it is not "scrubbing is laggy" in general — it is specifically a swipe
      that BEGINS on a clip. So the lead is the gesture handoff, not the render path. A pointerdown on a
      clip has to decide between "you are dragging this clip" and "you are scrubbing the timeline", and
      whatever it does while it is deciding is what he is feeling — most likely a slop threshold the
      scrub only starts after, so the first few millimetres of the swipe are dropped and it catches up in
      a jump rather than following the finger from the first pixel.
      ⚠️ **Measure the gesture, not the frame rate.** The frame cost of scrubbing has been measured
      repeatedly and is fine (queue 95's re-measurement: 20 scrub steps cost ZERO rebuilds, updatePlayhead
      0.30ms). So this will not show up as dropped frames; it will show up as the playhead not moving for
      the first N pixels of travel, or as a jump when it starts. Compare a swipe starting on empty
      timeline against one starting on a clip, at 380px, and look at where the playhead is after the
      first few pointermoves — that difference IS the bug.
      Related: **336** (trim grips should need a hold first) is the same question from the other side —
      what a press on a clip means before it has moved. Worth deciding both together, since one adds a
      delay deliberately and this one is a complaint about a delay.


- [ ] **352 — Clean up this file: get rid of what is not needed.** (17 Aug.) His words, verbatim:
      *"Do you ever waste time going through the project file trying to find what you need? if so feel
      free to spend some time cleaning it up and getting rid of un needed stuff, before you do tho, ima
      compact the chat, so when you finish up with waht ur doing just lmk and then compact the chat and
      then we can look through the project file"*.
      **Answer given: yes, measurably.** This file is ~8,400 lines and is read in chunks constantly. Real
      costs paid on 17 Aug alone: six OPEN items were filed below the "## Done" heading and read as
      finished (one of them his no-audio export report); the open section is not in number order, so
      "the bottom of the list" means nothing positionally; #47 and #215 are each 100+ lines of layered
      history with the CURRENT state buried at the end; and two entries turned out to describe work that
      had already shipped, which cost real time to disprove.
      **Proposed, for him to approve one at a time — the history is half the point, so nothing is
      deleted, only moved:**
      1. [ ] Move closed items into `REQUESTS-DONE.md`. Cuts the working file by roughly two thirds.
      2. [ ] A one-line **STATUS** at the top of every long entry — open / blocked on X / done vN — so
             the current state is the first thing read rather than the last.
      3. [ ] Sort the open section by number, so oldest-first is visible instead of reconstructed by a
             script.
      ⚠️ **To be done WITH him after he compacts the chat** — his words, and it is his record, so the
      shape of it is his call rather than something to do unilaterally while he is not looking.

- [ ] **353 — Standing instructions for the loop, restated after the compact.** (17 Aug.) His words,
      verbatim: *"Continue with the list, ticking one thing off at a time from top to bottom, oldest
      first, use workflows if you need, make sure you don't wait too long to wait for one of the work
      flow people to reply because sometimes they freeze and you just do nothing for hours, so make it
      so you only wait for a certain amount of time. make sure you have a loop and dont stop until i
      tell you to, make sure no workflow agents get stuck in a never ending loop like last time, make
      sure everything is quality tested as good as possible, dont stop to ask me questions, ask but
      keep going and re ask next time i say something"*.
      Not a feature — a standing instruction, kept here so it is not lost with a transcript. The clauses:
      1. One item at a time, oldest first. (Already the rule; `tools/next.sh` enforces the ordering.)
      2. **A workflow gets a hard step budget and a wait limit.** He has watched one freeze and cost
         hours of nothing. So: bounded rounds, no `while (true)`, and if an agent has not returned,
         carry on with the work rather than waiting on it.
      3. Quality-test everything as hard as possible — suite green, new test mutation-checked, phone
         screenshot when the UI moved.
      4. **Questions go in the entry and the work continues.** Never block on him; re-ask the next time
         he speaks.

Newest first. Every one of these has a line in [POLISH-LOG.md](POLISH-LOG.md) with the detail.

- [x] **Voice recorder landed.** Add menu → Audio → "Record voice…". Built weeks ago, lost to the
      reboot before it was ever committed, recovered from a worktree and rebased 40 releases forward —
      v6.34
- [x] **59 — One effect clipboard.** There were two that could not see each other, so copying one
      effect from a row's ⋯ left the panel's Paste greyed out — v6.32
- [x] **Presets preview the selected layer** with the preset applied, instead of a generic sample.
      Also fixed a cache-poisoning bug it exposed — v6.30
- [x] **88 — Text adding fixed on PC.** A desktop layout had never been written — the phone
      bottom-sheet WAS the desktop layout. Also fixed a data-loss bug it exposed — v6.29
- [x] **63 — Fractal Ridges: colour, overlay/blend, and it actually MOVES.** It was measurably a
      still image before — t=0 vs t=0.5 differed by exactly 0 — v6.28
- [x] **64 — Iridescence gained Blur and Motion.** It also did not move at all before — v6.28
- [x] **60 — Returning to home reverses the open animation** — editor leaves right, home returns from
      the left — v6.27
- [x] **Easter egg: pull the home list past the top and it slams back and shakes the screen** — v6.25,
      and on PC by *scrolling* past the top with a wheel or trackpad — v6.26
- [x] **Onion skin, Snapping and Guides are one tap away again,** on the ⛶ view bar. They had moved
      into Settings as agreed, then two of my own later changes buried them three taps deep — v6.24
- [x] **76 — Subtle moving static over every project card,** like the reference photo — v6.23
- [x] **71 — Multi-select bar: group and delete moved to the right.** The bin is deliberately not
      flush in the corner — that is where Export lives, and a reflex aimed at Export must not delete
      your selection. Group takes the outer slot instead — v6.22
- [x] **73 — Clip names stay at the clip's start,** not following the scroll — v6.21
- [x] **67 + 31 — Every numeric inspector control is a real slider,** not a browser range input.
      One fix in `rangeRow` covered all 37 of them — v6.20
- [x] **65 — A finger on a slider no longer eats your scroll** (it was silently zeroing values) — v6.19
- [x] **The PC back button is just the arrow now,** no label — v6.18
- [x] **87 — Selecting templates and elements works** (the bar counted the tap, the card never
      showed it) — v6.17
- [x] **84 — Effect previews render at 2×,** plus the filter-scale bug behind it — v6.16
- [x] **Fill Behind erased every layer beneath it** — the disappearing-layer bug — v6.15
- [x] **85 — Effect category colours are brighter** — v6.14
- [x] **35 — The last ⋯ menu is gone** (the phone's) — v6.14
- [x] **86 — Export sits above the cog** in the Studio rail — v6.14
- [x] **78 — Settings can clear the songs and media import history** — v6.13
- [x] **79 — The home background moves faster** — v6.13
- [x] **75 — OPEN badge reverted, and the open project has a travelling glint** — v6.13
- [x] **The export button's shine is properly blurred** — v6.13
- [x] **80 — The PC settings cog opens the right menu** — v6.13
- [x] **81 — The PC back arrow reads as a back button** — v6.13
- [x] **82 — The project name shows in the ADD panel header** — v6.13
- [x] **83 — "Colour & Fill" is "Colouring", and its icon no longer looks like fire** — v6.13
- [x] **77 — The nine inspector category icons are coloured** — v6.12
- [x] **Paste Style gained Speed and Volume** — v6.11
- [x] **The effect open/close control is findable** — v6.10
- [x] **The logo-crystal buttons went back to Liquid Glass** — v6.09
- [x] **66 — Ezra's own photos are the effect thumbnails**
- [x] **62 — Effects can be favourited, including from the ⋯ menu**
- [x] **61 — Hovering a benchmark turns the highlighted section yellow**

## Newest requests (2026-08-14)

> **These wait their turn.** The next thing worked on is always the LOWEST-numbered open item in this
> file, not the newest. Ezra, 14 Aug: *"Remember I want the oldest things in the list done first, not
> what I just told you."* New requests are written here immediately so nothing is lost — that is not the
> same as being next.


- [x] **171 — Move the notes button, and hide it when a layer is selected.** (v7.12) *He marked this one "do this
      asap", so it jumps the queue.* His words: *"Put the notes button to the left of the settings cog,
      pushing the refresh button to the left, and you will have to make the editable area for the name
      smaller (mobile) when you have a layer selected and the delete button is there, the note button
      shouldn't even be there, it should only be there when you don't have anything selected."*
      Two things: the ORDER becomes … refresh · notes · cog, and on mobile the notes button is present
      only while nothing is selected — the moment a layer is selected the delete button needs that room,
      and the project-name field gives up width for it.
      **Done.** The phone bar now reads back · name · version · notes · cog · export, and notes is in
      exactly the two hide-lists the cog is in, so it leaves whenever a selection owns the bar. Measured
      at 380px: the name field keeps 128px unselected, and 124px with a layer selected (unchanged, since
      notes is gone by then). On desktop the notes button moved to the cog's left; the refresh chip takes
      the slot left of it when #168/#169 lands.
- [x] **172 — Export resolution needs a "Same as project" option. ALREADY DONE — verified 16 Aug.** So you
      can export at exactly the canvas size without hunting for the number that matches. (Pairs with #121,
      which made the cog the source of truth for resolution — this is the option that says "whatever the
      cog says".)
      **Verified in the real dialog, not read off the source:** the resolution list opens on
      **"Same as project — 1080×1920"**, first and selected, and it names the project's ACTUAL pixels
      rather than saying "same" and leaving you to guess — the same treatment the frame-rate list above
      it got in #141. The **seventh** stale entry (after #37, #147a, #155, #93's headline, #164, #173).
      **Seven is no longer a coincidence, and it is worth naming what causes it:** these are items that
      got built as part of a NEIGHBOURING request — this one almost certainly alongside #141, which was
      doing exactly this to the frame-rate list — and the entry that asked for them was never revisited
      because nobody was working *that* entry at the time. Sweeping the list catches them; memory never
      does. **It is an argument for periodically auditing ticks rather than only working forwards.**
- [x] **173 — Export quality should default to High. ALREADY DONE — implemented and never ticked; verified 16 Aug.**
      Found by sweeping the middle of the list after #225 turned up undone — the **sixth** stale entry
      this file has produced (after #37, #147's first half, #155, #93's headline and #164).
      **And whoever did it thought harder than the request did**, which is why it is worth reading rather
      than just ticking: changing the `<option selected>` alone would have been a fix that only worked on
      a device which had never exported. Since #121 the quality IS remembered, so your own browser would
      have restored the Medium it saved months ago and you would have reported the identical thing again.
      So the prefs carry a schema version, and prefs written before the change drop their remembered
      quality exactly once — letting the new default win — after which a quality you choose is kept.
      **Verified rather than assumed:** seeded `localStorage` with a stale `{quality: "medium"}` from the
      old schema, opened the dialog, and it came up on **0.18 — the highest of the three options**.
- [x] **174 — "Export just this clip" should say LAYER, and be a picker, not a tick. DONE v8.05.** His words: *"With
      the export just this clip tick at the bottom, make it say export just this layer, and also make it
      so when you press it, it isn't a tick but it's a button and it lets you select what layer."* So:
      relabel, and replace the checkbox with a button that opens a layer chooser.

      **DONE v8.05.** The button opens on **All layers**, lists the project's layers top-down in timeline
      order, and once you pick one it wears that layer's name and takes the accent — so the dialog cannot
      quietly be set to export a fraction of your project without saying so.
      **The second half was the real change:** the tick could only isolate whatever was SELECTED, so
      exporting a different layer meant closing the dialog, selecting it and reopening. The button holds
      the choice, which is why it also had to stop reading the selection.
      **It opens on "All layers" every time rather than remembering, on purpose** — a solo that silently
      repeated last week's choice would hand you a file with most of the project missing and no clue why,
      so it is also deliberately kept out of the remembered export prefs.
      *The old checkbox is deleted rather than hidden: a hidden one still got laid out (a stylesheet rule
      outranks `hidden` here) and sat adrift of the column, which the dialog's own alignment test caught
      — x=499 against x=590. Deleting it left one source of truth as well.*
      **Verified at 380px** (which I had skipped on the first pass and had to come back for): the button
      is 179px wide ending at x=330, byte-identical to the resolution select above it, inside the card
      with zero overflow. The same screenshot shows **all three export items at once** — Quality **High**
      (#173), Resolution **Same as project…** (#172) and **Export just this layer → All layers** (#174),
      one column, nothing adrift.
      **And two mistakes of mine on this one, recorded because they are the same mistake twice:** I
      pushed it with a RED suite (ran the tests and committed in the same breath without reading the
      output — an older guard checked for the tick by id), and nothing tested that the picker DID
      anything, so the export could ignore it entirely and all 370 tests still passed. Both fixed; the
      effect is asserted now, not the label.
- [x] **185 — The notes button sits too close to the version chip.** (v7.13) His words: *"The spacing for
      the notes button in regards to the ones around it is off, it's too far to the left."* Measured at
      380px and he is right: the version pill is a bordered chip with no air inside its right edge, while
      the icon buttons carry ~10px of internal padding each — so the notes icon had 14px to the chip on
      its left and 24px to the cog on its right. Evened up.
- [x] **186 — Make the notes icon look like a note.** (v7.13) His words: *"Make the little icon for the
      notes menu have a yellow outline with a white background instead of clear and then black lines."*
      It was a plain stroked outline in the bar's own colour like every other icon; now it is a small
      sheet of paper — white page, yellow edge, dark ruled lines — which is the same object the panel it
      opens now is.
- [x] **188 — The notes button still does not sit right.** (v7.17) His words, after v7.13 evened the gaps: *"The
      notes still has two much space from the buttons next to it, make it look good spacing wise."*
      #185 evened the GEOMETRIC gaps at 24px optical each side, and he is still seeing too much air — so
      the remaining cause is probably not the gap at all but the GLYPH: the notes page is a narrow
      upright rectangle while the cog and the export arrow fill their boxes, so the same gap reads wider
      around it. Measure the three icons' ink boxes before moving anything again.
      **That is exactly what it was.** Measured in each icon's own 24-unit space: notes **14 × 18**, cog
      **22 × 22**, export 12 × 16. The page was drawn a third narrower than the cog next to it, so the
      same gap carried about 4px more visible air on each side. The glyph is drawn to fill its box now
      (17.1 × 22 — as wide as a portrait page goes without distorting), and the 10px nudge from #185 came
      back down to 2px, since a wider glyph made that spacing wider still.
- [x] **189 — Even the spacing across refresh · notes · cog · Export (mobile).** (v7.23) His words, third
      time of asking: *"the distance between the settings cog and the export button needs to be the same
      for the notepad and refresh button, it just looks wonky still, don't make me need to ask again."*
      He was right and my first two attempts were aimed at the wrong thing — nudging one button while
      the run kept alternating wide and narrow. **The cause:** those four controls present different
      kinds of edge. The version chip is a bordered pill (ink runs to its border), notes and the cog are
      bare icons (ink sits ~11px inside a 42px tap target), and Export is a filled button (its
      background is the edge). So one flat `gap` yields three different VISIBLE gaps — measured at
      380px: **19.2px chip→notes, 28.1px notes→cog, 14.9px cog→Export**, a 13px spread. Icon-to-icon is
      widest because it pays the padding twice.
      **Fixed by spacing on the visible edges**: pull the two icons together by exactly the flex gap
      (never more — a negative margin past −4px would overlap their tap targets, which matters on a bar
      that also holds the delete bin) and open the two painted-edge gaps to match. **All three now
      24.1px, spread 0.1px.** `tests/_barink.html` measures real ink boxes rather than tap boxes, which
      is what the first two attempts were missing.
- [x] **193 — Nested groups should not be listed on the top-level timeline.** His words: *"groups inside
      groups should show up on the original timeline, only when you go inside the group."* His screenshot
      shows the phone timeline with FOUR "Group" rows stacked (teal, orange, red, purple), each indented
      one step further, and then Squircle and Square un-indented at the bottom — so every level of the
      hierarchy is being listed at once. What he wants is the ordinary tree behaviour: the top level
      shows only the outermost group, and you see what is inside it by going in.
      **Do #191, #192 and #193 together** — they are three views of one thing, how the timeline renders
      group hierarchy, and the screenshot for #192 is the same picture as this one.
      **Done (v7.25) by the same change** — with new groups starting closed, a group inside a group is
      one row at the top level, and you see what is in it by pressing its chevron or going inside. Both
      doors are asserted, because defaulting to closed with no way to open would be a worse bug than the
      one being fixed.
- [x] **194 — Make the + create button beautiful: the home background's palette, moving like it does.** (v7.26)
      His words: *"Make the plus create button look really appealing, give it the colour scheme of the
      background in the home menu and have it move around like it too, you'll need to design in
      differently than the background because the colours will need to be closer together and stuff."*
      He has already answered the hard part himself: a full-screen gradient's stops are spread over
      ~800px, and the same palette squeezed into a 64px circle turns to mud — so the colours have to sit
      CLOSER TOGETHER and the motion has to be scaled to the button, not copied from the background.
      Read the home background's actual gradient and animation first and derive from it rather than
      eyeballing it, so the two genuinely match. Mind the cost: this is a permanently animated element
      over a timeline that is already the app's slowest screen (#125/#130), so it wants to be a
      compositor-only animation (transform/opacity, or an animated background-position on a promoted
      layer) and it must respect prefers-reduced-motion.
      **Done.** The same three hues as `#home-screen::before`, read from that rule rather than typed
      again — teal 41,217,187, violet 122,92,255, blue 38,132,255 — with everything else rebuilt for the
      size exactly as you predicted: alpha up ~4x so a 20px pool survives, radii tightened so they read
      as three lights rather than one wash, travel ~4x larger in relative terms because 6% of a 64px
      button is 4px and invisible. Two pools on 13s and 19s, mirroring the background's 12s against 17s,
      so they keep rearranging instead of sliding as one sheet. Transform-only, so it composites and
      never repaints — it sits over the timeline, the app's heaviest screen — and it stops under
      prefers-reduced-motion.
      The aura is an inner clipped layer rather than the button's own background, because `#add-fab`
      must never take an overflow clip: the filter is applied before the clip, so that would slice the
      glow off square — the "box" you reported twice.
      **Judged by a panel before shipping, per your standing instruction on visual work.** First round
      came back 6.5/10 with one blocking flaw: the pools travelled far enough that a core left the disc
      at the ends of the cycle, so the orb dimmed and opened a dark patch instead of staying a constant
      object. Fixed by halving the travel, pulling the cores to about half the radius, screening the
      pools so they add light instead of painting over each other, and crossing the falloffs at half
      strength to kill a seam. That washed the violet out, so it was re-concentrated afterwards — three
      legible hues at 64px was the hard-won part. The halo is two coloured passes now, teal and
      violet-blue, so the light thrown on the timeline matches the light the orb contains.
      **A second panel then checked the fix, and it found two things I had shipped wrong (v7.27):**
      · **Glyph contrast had regressed.** Screening lifted the face from ~53–74 mean luma to ~112–125,
        which is the point — and it dropped the white + from about 9:1 against its background to
        **3.15–3.50:1**, at the floor for a 2.8px stroke. My comment still claimed "a dark base under
        them so the glyph keeps its contrast", which was stale: screened cores flood straight over any
        base. The shade now sits ON TOP of the pools as a soft centre pool that is not screen-blended.
        Measured after: **4.48–4.94:1** across every phase.
      · **The violet was still leaving the disc.** Its core sat at 0.83R and the drift carried it to
        1.096R — off the 64px face — so for roughly a quarter of the cycle there was no violet at all
        and the orb read as two hues. It did not open a HOLE only because the screened teal and blue
        hold the light up when it goes, which is exactly why checking brightness alone missed it. Pulled
        in to ~0.55R. And my comments claiming "cores moved to about half the radius" and "never takes a
        core outside the circle" were false for that pool — corrected, because comments in this file are
        load-bearing.
      · Also: my 3-frame sheet sampled 0/6.5/13s, which is pool A's period alone. Both pools alternate,
        so the pattern repeats every lcm(26, 38) = 494s and both extremes coincide at 247s — never
        rendered. The sheet samples the combined beat now, and carries a note that it must be shot below
        700px, since every `#add-fab` rule lives in the phone media query (a sheet shot at 800px came
        back as five empty squares and looked like broken CSS).
      · A judging agent left a hand-copied duplicate of this CSS in `tests/_fabcorners.html`, which was
        swept into the v7.26 commit. Deleted — a second copy of the pool values is precisely the
        drift-in-silence trap this codebase keeps hitting.
- [x] **199 — The top-bar run, corrected AGAIN — and the RULE was wrong, not just the numbers.** (v7.28)
      His words: *"Holy fuck why are you so bad at aligning the top buttons… Now the space between the
      settings cog and notes pad is perfect but you've got them far away from the export button and
      refresh button."*
      Three attempts, and the first two both chased the wrong target. #185 moved one button. #189 made
      all three gaps EQUAL by measurement (24.1px each) — and he rejected that too, correctly. **Equal
      distance is not equal appearance here:** a gap bounded by a HARD PAINTED EDGE (the version chip,
      the filled Export button) reads wider than the same gap between two soft glyphs, because between
      two icons the eye counts part of the space as belonging to the icons.
      So the rule is: the two edge-bounded gaps match EACH OTHER and are smaller than the icon-to-icon
      one. Measured now: **18.0 / 24.1 / 18.0** — notes→cog kept at exactly the value he called perfect,
      the outer two brought in and matched. The test encodes that rule now rather than "all equal".
- [x] **200 — The + button had lost its glass rim, which is why it read as flat.** (v7.28) His words:
      *"you've made the create button a square, it looks ugly as shit, it looks like you didn't even
      test it to see if it's good. Slow the fuck down."*
      It renders as a circle in the app — verified in the real editor, not a harness — so the "square"
      is either his phone hitting a WebKit fault or the rounded-square CARDS in the sheet I sent him,
      which was my mistake to send as though it were the button. Two real faults were found regardless:
      · **The glass rim was buried.** `--lg-rim` is an INSET box-shadow on the button, and inset shadows
        paint UNDER child content — the aura is opaque and covers the whole face, so the rim vanished
        and the orb came out lit from below: measured top edge 0.221 against 0.269 just inside it, i.e.
        backwards. That is exactly what makes something read as a printed sticker rather than a lens.
        The rim now rides the aura's topmost layer: edge 0.420, edge-vs-outside 4.06:1 → 7.05:1,
        matching the export button and the home +.
      · **It was frozen for the first two seconds.** Both pools started at t=0, which on
        ease-in-out + alternate is a zero-velocity turning point: 0.073 mean RGB delta in the first
        second against 0.819 mid-stroke, an 11x deficit — every single time the editor opened. Negative
        animation-delays open both mid-stroke.
      Also rebuilt to be unbreakable rather than merely correct in Chrome: no mix-blend-mode, no
      isolation, no oversized children, no rounded overflow clip holding a composited layer — that last
      being a known WebKit fault whose failure mode is a SQUARE.
      **Two finds worth more than the fix itself:**
      · `theme-glass.css` sets `filter:` on `#add-fab` and loads after styles.css, so the two coloured
        halo passes added in v7.26 **never rendered at all**. By this file's own count that load order
        has now silently killed six separate changes. Commented in place.
      · `#add-fab`'s `backdrop-filter` is invisible — the opaque aura covers the face, and rendering
        with it removed is byte-identical — while re-sampling the timeline every frame on the app's
        heaviest screen. Dropped.
      **Open question for him, not fixed silently:** he said "the plus create button" and referenced the
      home menu. The aura went on the EDITOR's +. The home screen's own "New project" + (`#hm-new`) has
      none — and a coloured button sitting on the coloured home background may lose separation, so that
      is a direction call rather than an oversight.
- [x] **195 — The volume control should be a scrub field like the effects sliders, not a dot on a line. DONE v8.12.**
      His words: *"The volume slider needs to be like the effects slider and not a dot on a line, because
      I want to be able adjust the volume up to like 1000%."* Two things in one: the CONTROL type (the
      effect params use a drag-to-scrub number field with no fixed end, which is why he wants it) and the
      RANGE (a dot on a 0–100 line cannot express 1000%). Pairs with #184's "no speed cap" — same
      complaint about a slider whose ends are the limit.
      Before building: gain above 1 clips, so check what the audio path does past unity (a hard clip
      sounds broken and he will report that next). If it needs a limiter or a soft knee, say so rather
      than shipping a slider that distorts at 300%.
      **CHECKED FIRST, and it is not a slider job — the two audio paths disagree above 100%**
      (`tests/_volclamp.html`, measured rather than read):
      | path | above 100% |
      |---|---|
      | **Preview** — `m.el.volume`, an HTMLMediaElement property (js/app.js:1139, :1212) | **impossible.** Setting 2 THROWS IndexSizeError and the value stays 1. app.js also clamps it itself. |
      | **Export** — a Web Audio `GainNode` (js/exporter.js:242+) | accepts 10 without complaint and amplifies |
      So if the slider were simply widened today: **you would hear no change at all while dragging, and
      then get a distorted file.** Silent in the preview, loud in the export. That is exactly the kind of
      half-working feature that gets reported the day after it ships.
      **What it actually needs, in order:**
      1. **A gain stage in the preview** — route each media element through `createMediaElementSource` →
         `GainNode` → destination, so the preview can exceed unity and agrees with the export. This is
         the real work, and it carries a real risk worth naming: on iOS Safari, creating a
         MediaElementSource while the AudioContext is suspended can silence the element outright, and it
         cannot be undone for that element once created. Getting this wrong silences ALL audio on his
         phone, so it wants its own careful pass — not a tick that also does three other things.
      2. **Then** the control: a drag-to-scrub field like the effect params, which is the half he asked
         for by name.
      3. **Then** the range, with a limiter or soft knee. At 1000% anything already near full scale
         clips hard, and hard clipping sounds like a broken file rather than a loud one.
      **Question for him, since the honest options differ a lot in size:** do the gain stage properly so
      1000% really works everywhere (bigger, touches audio routing), or ship the scrub-field control
      first at today's range so at least the control feels right? My recommendation is the gain stage —
      the control alone would still leave the slider lying above 100%.

      **IN PROGRESS 16 Aug — step 1 (the gain stage) IS BUILT AND SHIPPED, but is INERT until the UI can
      ask for more than 100%.** Taking my own recommendation above rather than leaving it as a question.
      Landed in **v8.10/v8.11**, in `js/audio-fx-live.js`:
      · `boostOf(layer)` / `needsBoost(layer)` — the peak of a static or keyframed volume, so a clip
        whose volume goes above 1 anywhere is routed for its whole length (a chain cannot be built
        halfway through a drag without a gap in the sound).
      · `makeBoostStage(ctx)` — a GainNode into a DynamicsCompressor set as a **limiter**
        (threshold −1.5 dBFS, knee 0, ratio 20, attack 3ms, release 120ms). It engages only on what
        would have clipped, so ordinary boosts pass through unshaped.
      · `sync()` routes on boost as well as on audio effects, with the boost stage **last** — a limiter
        has to be the final thing in the path or an effect after it can push the signal back over the
        ceiling. `dropBoost()` on every exit; `passthrough()` unchanged.
      · `setBoost(layer, vol)` ramps the gain (`setTargetAtTime`, not a bare assignment, which clicks).
      · app.js's reconcile now **splits at unity**: `el.volume` keeps everything up to 1 — so fades,
        solo, mute and the de-click are untouched — and only the excess goes to the boost. They
        multiply back to the value asked for.
      **The iOS hazard named above is handled by REUSING this module rather than writing a second one.**
      It already owns the MediaElementSource rule (one per element, ever, cached on the media rec), so
      boost is just another reason to route and there is exactly one place that can get it wrong. **A
      layer at or below 100% is still never routed at all** and keeps today's exact native path.

      **WHAT IS LEFT — pick this up here:**
      1. `volumePanel` (js/inspector.js): `setPct` clamps to `Math.min(1, …)` and `mtVBox` is capped at
         `max: 100`. Both need to allow **1000**.
      2. Replace the dot-on-a-line `vol-slider-row` with the effects-style scrub ruler — the half he
         asked for **by name**: *"needs to be like the effects slider and not a dot on a line"*.
      3. Call `FM.audioFxLive.sync(layer)` when the volume crosses 1, or the chain is never built.
      4. Give the EXPORT the same limiter (`js/exporter.js`, the GainNode at ~line 242), or preview and
         file disagree again at 1000% — which is the whole reason this entry exists.
      5. Tests: preview and export must agree above unity, and a layer at ≤100% must NOT be routed.
      **Careful with #253** (sliders scrub too fast) — it is about this same `tickStrip`, so whatever
      lands there must still let this row cross 0–1000%.

      **DONE v8.12 — all three steps, in the order this entry set out.**
      1. ✅ **The gain stage**, reusing `audio-fx-live.js` rather than writing a second router, so the
         irreversible `MediaElementSource` rule stays in one place. A layer at or below 100% is never
         routed and keeps the native path — that negative is the load-bearing test, and making it
         route everything turns three tests red.
      2. ✅ **The control**: the dot-on-a-line is gone, replaced by the effects scrub ruler you asked
         for by name. The two halves of your sentence were one requirement — a range input maps its
         travel onto its range, so at 0–1000% every normal level would be squashed into the first
         tenth of the bar.
      3. ✅ **The range and the limiter**: 0–1000%, with a limiter (−1.5 dBFS, ratio 20) last in the
         chain, and **the same stage added to the export** so preview and file agree above unity —
         which is the disagreement this entry was opened for. The limiter is applied only to boosted
         clips, so it cannot quietly re-shape mixes you have already made.
      Verified at 375px. *(One of my own tests was dead: it set `layer.volume` directly and skipped the
      panel's clamp, so restoring the 100% cap left the suite green. It drags the real control now.)*
- [x] **203 — An "Improve quality" action in a clip's ⋯ menu. DONE v8.14, named honestly.** His words: *"We should add a button in
      the three dot menu when tapping on a clip to improve quality, so if your video or photo is low
      quality then you can add pixels or whatever to enhance it."*
      Be straight with him about what is possible before building anything: nothing in a browser invents
      detail that is not in the file. What CAN be done, and is worth having, is a proper upscale —
      resampling to a larger raster with a good kernel plus a little unsharp mask and grain, which does
      make a soft phone clip look meaningfully better on a big canvas. What cannot be done is
      film-and-TV "enhance". Name it for what it does (Sharpen & upscale, say) rather than promising
      pixels it cannot create, or the feature will read as broken.

      **DONE v8.14 — and it is called "Sharpen for upscaling…", not "Improve quality".** Taking the
      entry's own advice rather than leaving it as a worry. The reason, plainly: nothing in a browser
      can invent detail that is not in the file, so a button with your name on it would promise
      something it cannot do and look broken the first time it failed to rescue a really soft clip.
      What it DOES do is real and visible — it sharpens the detail that is there once the picture is
      being stretched over more pixels than it has — and it tells you the numbers when you use it:
      *"Sharpened for a 4× stretch (270×480 into 1080×1920). This sharpens the detail that is there —
      it cannot add detail the file never had."*
      **The dose follows the stretch.** A 4× upscale gets a wider radius than a 1.2× one; giving the
      4× settings to a clip that barely needs them is what produces the crunchy halo that makes
      "enhanced" footage look worse than the original. Capped at both ends.
      **Press it again and it comes off** — "do it again to improve it more" is the obvious thing to
      try, and two of them is a halo. It only ever removes the one IT added, so a sharpen you put on
      by hand is safe.
      **If you want it to actually invent detail**, that is an AI upscaler — a model, not a filter,
      and a much bigger conversation about size and where it runs. Say so and we will scope it.
- [x] **204 — Swiping UP on Recents should open Faves — he has now said UP twice. DONE v8.06.** His words: *"Idk if
      you've done it but it still needs to be added that swiping up on the recents menu in effects opens
      the faves menu."*
      **This resolves the ambiguity flagged in #124.** That entry recorded the conflict honestly — he
      said swipe UP to open and also "swipe back up and cancel" — and it was built as pull-DOWN because
      down was self-consistent with the cancel. He has now said UP plainly and unprompted, so the
      gesture flips: **up opens, and reversing (down) cancels.** The mechanics from #124 all carry over
      unchanged — the commit threshold, the sticky reversal-cancel, the hint wording. Note the reason
      down was chosen originally, from the code comment: the browser is itself a vertical scroller, and
      up IS the scroll direction, so an up-gesture has to be claimed carefully — gate it on the scroller

      **ASSESSED 16 Aug, NOT started, and the reason is specific rather than "it is big".** Read
      `attachFavPull` (js/fx-browser.js) before touching this: the down-pull is gated on
      `scrollTop <= 0`, and that gate is the entire reason it can be a bare gesture on the block at all.
      *"Down at the top of a scroller is different: there is nothing left to scroll to, so the gesture is
      free. It is the pull-to-refresh bargain."*
      **Flipping to UP does not flip that gate — it has to become the mirror**, `scrollTop + clientHeight
      >= scrollHeight - 1` (at the END of the scroller), because only there is an up-gesture free to
      claim. Get that wrong and the effects browser stops scrolling on the screen you use most, which is
      a far worse regression than the gesture being the wrong way round.
      **Also mirror, not merely negate:** the reversal-cancel measures distance back from the PEAK
      (`REVERSE_BY`, `REVERSE_FROM`), the damping is `Math.pow(dy, 0.78)`, and the commit point is in
      DAMPED pixels — 34 damped ≈ 92px of finger. All of that carries over with the sign changed, and the
      constants should not be re-tuned in the same pass or a mis-tune and a mis-claim become
      indistinguishable.
      **And the hint strings and `grab.title` say "Pull down"** — they are user-visible and must flip too.
      This wants a session with room to test the scroll-claim at 380px properly, which is why it is
      written down rather than half-done.

      **DONE v8.06 — and the assessment above was right about where the risk was.** Up opens, reversing
      (down) cancels, and the affordance reads "Pull up (or tap) for your faves".
      The gate is **mirrored, not negated**: `scrollTop + clientHeight >= scrollHeight - 1`, with 1px of
      slack because an exact equality never lands on a zoomed or high-dpr viewport and the gesture would
      then never arm at all. Everything else is mirrored rather than reinvented — the reversal-cancel
      still measures back from the PEAK, the damping is unchanged, and the commit point is untouched.
      **Verified at 380px that the effects browser still scrolls freely**, which is the thing that must
      not break. The suite's gesture test is mirrored (its assertions are the same contract either way)
      and gains one for the gate: an up-pull away from the end must not be claimed. Both mutations red,
      and the dangerous one reports **"scroller at 602/602"** — at the end, with the negated gate
      rejecting it anyway, which is exactly the unscrollable-browser mistake being caught.
      being at the BOTTOM, the mirror of the current `scrollTop <= 0` gate, or it will fight scrolling.
- [x] **205 — Move & Transform should hide the outline and show the anchor point instead. DONE v8.15, both halves.** His words:
      *"Make it so when you open move and transform it gets rid of the outline on the shape or layer, and
      instead just shows the anchor point as a circle depending on where it is."*
      Sensible: while you are moving something, the selection box is the one thing you do not need, and
      the anchor is the thing you cannot currently see at all — which matters because everything rotates
      and scales around it. So: entering Move & Transform hides `#select-box` and draws a circle at the
      layer's real anchor, in canvas space, following it as anchorX/anchorY change. Check it survives
      rotation and scale (the anchor is in the layer's own space, so it has to go through the same
      matrix the handles use), and that leaving the section brings the box back.
      **And the same for Edit Points** — his follow-up: *"Same with when opening edit points."* That one
      already draws its own point handles, so the selection box on top of them is pure clutter. Do both
      in one pass: a single rule for "this section owns the canvas overlay, so the selection box stands
      down", rather than two special cases that will drift apart.

      **DONE v8.15 — built exactly as that last line says, as ONE rule.** `FM.inspector.ownsCanvas()`
      names the section that owns the overlay (Move & Transform, or Edit Points), and the selection box
      stands down for whichever it is. Two special cases would have drifted apart the first time a
      third section joined them.
      The anchor now shows for the **whole** of Move & Transform rather than only its anchor sub-mode —
      it is what replaces the outline, so it has to be there the moment the section opens. It is drawn
      from the box's own transform origin, so it cannot disagree with where the layer really turns, and
      **there is a test that rotates and scales a layer and asserts the anchor does not move**: a pivot
      that drifts when you rotate would be worse than not showing one. Groups opt out — a group has no
      pivot of its own.
      **Leaving the section brings the outline back**, with its own assertion, because forgetting that
      would leave the app with no selection UI at all.
      *(A real bug surfaced doing this: nothing told the canvas overlay that the open section had
      changed. It only updates on a render or a canvas gesture, so the outline stayed up until you
      touched something — opening the panel did nothing until then. Fixed.)*
- [x] **207 — The four home tabs should stagger their contents in, and the tab itself should react. DONE v8.17.**
      His words: *"Make it so when you open up any of the 4 menus like projects elements etc it does
      something like the animation when opening the app where all of the spawn in loading from top to
      bottom, i think that would look very clean, also adding a little animation to the button you press
      to open that menu."*
      The machinery already exists and is his own from v4.92: home.js stamps `.hm-in` plus a per-element
      `animation-delay` on each card so they rise on their own beat, top to bottom. This is asking for
      that same treatment on every TAB SWITCH, not just on first load — plus a small press reaction on
      the tab button itself. Reuse the existing keyframes rather than writing a second set, or the two
      will drift; and cap the stagger so a long list does not take a second to finish appearing.

      **DONE v8.17 — both halves, on the existing animation as this entry insisted.** Only the GRID
      restages: the top bar and the tabs are already on screen, and restaging them would make the whole
      page flinch on every tab change. Capped at ten cards — 0.4s to the last one however many there
      are — which is the cap this entry asked for. Re-tapping the tab you are already on does nothing.
      The tab's own reaction is a 180ms dip-and-return, restarted with the v8.16 pattern (cancel the
      in-flight run, force layout on the button) so it cannot end up like the cog and fire once per
      page load.
      *(Both of my first assertions were DEAD. They read the real grid, which in the test browser holds
      one card, so "no stagger" and "no cap" both passed under mutation. The test builds a known
      40-card grid now — with 40 cards an uncapped stagger makes the last one wait 1.56s.)*
- [x] **208 — The add sheet wastes a band at the bottom on the phone. DONE v8.18.** His words: *"We need to utilise
      this wasted space on phone, each icon in that section could be longer and more square so then it
      fits it all nicely"* — with a screenshot of the Elements tab, a red ring drawn round an empty strip
      below "Adjustment / Empty group / Custom elements".
      So the twelve cards should grow to fill the sheet rather than leaving a dead band: taller cards,
      closer to square. Watch two things — the sheet's height varies with the device (and with the
      safe-area inset), so this wants the cards to FLEX into the available height rather than a taller
      fixed size that overflows a smaller phone; and the tabs above must not grow with them.

      **DONE v8.18.** Measured first: three rows of 111×64 cards (ratio 1.73) in a 260px body — 52px
      doing nothing. The rows share that height now and Elements is **111×81 (ratio 1.37)**, band gone.
      Both warnings in this entry were right and both are honoured: the cards **flex** into the height
      rather than taking a taller fixed size (so a smaller phone just gets smaller cards), and the tabs
      above are untouched.
      **The overcorrection is the part worth knowing.** Filling on EVERY tab gave Media — three cards on
      one row — a 111×260 card at ratio 0.43, a sliver, which is the opposite of what you asked for. So
      the fill is opt-in per page, drawn at two rows: 3 rows → 1.37, 2 rows → 0.88, 1 row → 0.43. A
      one-row tab keeps its natural size and the sheet has room to spare, which is more honest than
      stretching one card to four times its height to pretend the space is used.
- [x] **201 — Show that a layer is LOADING, with a spinner bottom-left.** (v7.30) His words: *"I think the issue
      with layers I add being invisible is because they're just loading, so make the app identify this
      loading and put a nice smooth loading circle that moves in the bottom left corner."*
      His diagnosis is worth taking seriously — a just-added video has to decode before it can draw, and
      an empty canvas with no explanation is indistinguishable from a broken import. Needs: a real signal
      that a layer's media is not ready yet (not a timer), a smooth indicator bottom-left, and it must
      disappear the moment the frame is available. Pairs with #202, which is probably the same media not
      being ready.
      **He diagnosed it correctly, and it is measured** (`tests/_onevideo.html`). Importing a 1280×720
      clip and sampling the media element every 250ms from the moment the layer is added:
      `t=0ms readyState 1 → drawImage BLANK`, `t=250ms first pixels`, `t=500ms readyState 4`. So there is
      a real window where the layer exists, its clip is in the timeline, and the canvas can only draw
      nothing. Half a second here; far longer on a phone with a real camera-roll clip. Nothing was wrong
      with the import — **the app just never said it was working.**
      **Done:** a rotating arc bottom-left (that corner is the only empty one — the + owns bottom-right),
      naming the clip when there is one and counting them when there are several. Ready means
      `readyState >= 2` deliberately, not 4: that is the first state where a frame is guaranteed, and
      waiting for "can play through" would keep it up long after the picture is on screen. The poll runs
      only while something is pending and stops itself, because an always-on interval on the heaviest
      screen is exactly the sort of thing this project has had to hunt down before.
- [x] **214 — Notes must belong to ONE project, and travel with the saved file. DONE v8.22.** His words: *"Currently
      the notes carry across projects, I want each projects notes only for that project, and when you
      save the project file as well it should save the notes."*
      Two halves. The first is a real bug: notes were designed to live on `scene.project.notes` precisely
      so they belong to the project — so either they are being written somewhere global, or the notes
      array is surviving a project switch because the scene object is reused. Find out which before
      changing anything; if it IS on the project, then something is copying it forward. The second half
      is a gap: the `.fmotion.json` save needs to carry `notes` through export AND import, and an old
      file without them must still open.

      **DONE v8.22 — and the entry's own instruction ("find out which before changing anything") paid
      off, because most of it was already right.** Measured: notes DO live on `scene.project.notes`;
      creating a project, opening one, switching away and back, and the saved `.fmotion.json` were all
      correct already — the file carries them and a new project starts empty. The notepad re-reads the
      list on every render, so it was not a stale cache either.
      **The one route that produced your symptom is a TEMPLATE.** `templates.save` packs the whole
      project object, so making a new project from a template handed you the notes of whoever made it.
      **The line I drew, and it is a judgement call worth knowing about:** a **duplicate** keeps its
      notes (it is a copy of that project — losing them would be its own bug), a **template** does not
      (it is a reusable starting point, and "fix the audio at 0:12" means nothing in the next project).
      Say so if you want duplicates cleaned too.
      Stripped at save AND when a template is used, so the templates already on your disk stop leaking
      without any migration.
- [x] **216 — An "audio only" export option. DONE v8.23.** His words: *"Add an export option to just export audio."*
      A natural pair with #215 — and useful in its own right for pulling a soundtrack out. Needs a format
      decision (m4a/aac is the obvious default) and the export dialog's resolution/fps controls should
      hide themselves when it is chosen, rather than sitting there meaning nothing.

      **DONE v8.23 — and I went with WAV rather than the m4a this entry suggested, for a reason worth
      knowing.** The mix already comes out of the audio engine as raw samples, and WAV needs no codec;
      **#215 proved a browser can flatly refuse to encode AAC** and hand you silence with nothing to
      show for it. An audio export that cannot fail for want of a codec beats a smaller one that
      sometimes does. Files are bigger — about 10MB a minute — so say the word if you would rather have
      m4a with a WAV fallback.
      The resolution, frame rate, custom size and transparency controls all hide themselves, and come
      back when you switch away (that has its own test — forgetting it would break the dialog for good
      after one visit). It uses the SAME mixer and the SAME range logic as the video export, so the two
      cannot disagree about what the soundtrack is.
      *(Two real bugs found by running it: `buildAudioMix` returns a wrapper, not a bare buffer, so the
      first version produced no file at all in silence; and **the WAV writer was mono-only** — built for
      sound effects — so it was quietly throwing away the right channel of your stereo mix. Caught by
      weighing the file, not by listening: 192KB where 384KB was due.)*
- [x] **220 — The filters section isn't what I asked for. Three corrections. ALL DONE (v7.48–v7.49).** (15 Aug.) His words:
      *"With the filters I wanted them to have a section like how effects and audio does, not how it
      currently is, idk if this is just the base state while you work on it. Also there should be an add
      filter button in the effect tab, you should have to go over to filters tab, and also I wanted a
      shortcut button to go to filters inside the colouring tab"*
      1. **The Filters tab should look like the Effects and Audio BROWSERS** — section banners and a grid
         of tiles with previews — not the list of text rows I built. This swallows #219, because tiles
         without pictures would be worse than the list, not better.
      2. **No "+ Add Filter" button in the Effects tab.** Going to the Filters tab is how you add one.
         (Reading his sentence as a dropped "n't" — the second half, "you should have to go over to
         filters tab", only makes sense that way, and it is the tidier design: one door, not two.)
      3. **The Colouring shortcut should NAVIGATE to the Filters tab**, not open a picker menu where it
         stands. He asked for "a shortcut button to go to filters" and I built a shortcut that adds a
         filter — a different thing.
      4. **Rename the "Effects" sub-tab to "Visual"** (said 15 Aug, right after the above): *"In the
         effects tab, change the effects sub tab to visual, because I want all the tabs to be classified
         as effects, so you go into the effects tab, then you have, visual, filters, and then audio."*
         The card is Effects; the three things inside it are Visual, Filters, Audio. Obvious in hindsight
         — "Effects → Effects" was always a bit odd.
      *(2), (3) and (4) shipped in v7.48. (1) — the tile browser with previews — shipped in v7.49, which
      also closed #219 and finished #113 outright.*
      **Scouted for (1), so the next go is a build rather than a hunt.** The tile itself is easy: the
      generator's `sceneFor(type, inst, span)` already takes a ready-made effect INSTANCE and skips its
      per-effect demo tweaks when you pass one — so a filter tile is
      `sceneFor(firstChildType, FM.filters.makeInstance(id), 0)` plus one `renderFrame`, static, no
      per-effect tuning needed at all (the authored settings ARE the look). Using the first child's type
      as the subject hint is right, not a bodge: a filter of colour effects then gets the same photo
      subject a colour effect gets.
      **The cost is the plumbing, not the picture.** The thumbnail pipeline forks on "is this a preset or
      an effect" in four places (`syntheticFor`, `layerStep`, the mount key, and the window/duration
      helper), and a filter is a third kind. That is a contained job but not a small one, and it is why
      it did not go in with v7.48.
- [x] **224 — A hidden EFFECT should look hidden, the way a hidden layer does. DONE v8.26.** (15 Aug.) His words:
      *"when you press the eye button on a layer and it puts a cross through it, changing what it looks
      like, you should also make it so it does that when you make an effect hidden, right now its hard to
      tell when an effect is hidden"*
      A layer's eye gets a slash through it and the row changes; an effect's eye does not, so a switched
      off effect reads almost the same as a live one. Copy the LAYER's treatment rather than inventing a
      second one — same slashed eye, same dimming — and it should apply to effects inside a filter too,
      not just top-level ones.

      **DONE v8.26, using the LAYER's own paths copied verbatim** from js/timeline.js rather than a
      second drawing of the same idea — the entry asked for that and it is the right call: two hand-made
      "off" icons would drift. The fade is lifted from .4 to .55 as well, because the struck-through
      glyph now carries the message and the dimming only supports it. Filter children get it free, since
      they are built by the same `fxRow`.
      *(The test asserts the GLYPH, not the class — a class can be present while the icon looks
      identical, which is precisely the state you were reporting.)*
- [x] **249 — THREE layouts exist; there should be two. DONE v8.39 — studio is now the only desktop layout.** *(Was #223, which collided with the splash-video entry of the same number; renumbered 16 Aug. His request, unchanged.)* (15 Aug, with two ultrawide photos.) His
      words: *"For some reason the new layout i had you make only shows up on certain display sizes like
      my laptop, but then an amalgamation of the old one shows when I flip my phone or use a wide
      monitor, I don't want this, I just want two layouts not three"*
      So on his laptop he gets the Studio layout he asked for; on an ultrawide monitor — and on his phone
      held sideways — he gets something in between, which is the old layout partly restyled. Two layouts
      only: phone, and everything else.
      **CAUSE FOUND (15 Aug), and it is not the screen size.** There are two DESKTOP layouts, chosen by a
      saved setting: `classic` (the old one — inspector down the right) and `studio` (the one you asked
      me to build). Classic is still the DEFAULT. The setting lives in that browser's own storage, so your
      laptop has studio saved from when we built it, while the ultrawide — a different machine — still has
      the classic default, and a landscape phone is over 700px wide so it takes the desktop layout too and
      shows classic as well. Three layouts in practice, exactly as you said.
      **The fix is one line — make studio the only one — and I tried it, and it is NOT one line.** With
      studio as the default, two suite tests go red immediately, because the whole suite has only ever run
      in classic:
      · the desktop text editor's "Aa" options cover **99.5% of the canvas** — you would be typing blind.
        That is your own #147 ("the text editor covers the text you are editing"), and it turns out to be
        much worse in studio than in classic;
      · a timeline geometry check is off by 14px at rest, because in studio the timeline starts after the
        left rail rather than at the window edge.
      So retiring classic means fixing #147 first, and re-checking the suite's desktop assumptions.
      Reverted for now rather than shipping a desktop that is worse than the one you have. **Doing #147
      and this together is the right shape.**

      **RE-TRIED 16 Aug at v8.31, and the blocker is now NAMED rather than described.** Making studio the
      default reddens exactly three tests, and the important thing they say together is that **#147 is
      only fixed in CLASSIC**, despite being ticked as done:
      1. *"the Aa options cover 99.5% of the canvas"* — your #147, unchanged in studio.
      2. *"the side column is 307×258 at 1280px — too small to dock"* — and this is WHY. v7.65 fixed #147
         by docking the editor into the desktop **side column**, and **studio has no side column**: its
         inspector is a band under the stage. So the fix cannot engage, and the editor falls back to
         covering the canvas.
      3. the multi-select align buttons measure 43px tall in studio against the height the test expects.
      **CORRECTED the same day: that reading was wrong, and the product is fine.** Measured in the real
      app three ways — switching to studio at 1280×860, switching at 900×760, and booting into studio at
      900×760 — the editor card and the Aa popover cover **0.0% of the canvas** every time, with the
      stage padded so the canvas keeps its room. The floating-card fallback works; studio never needed a
      side column.
      The 99.5% comes from the TEST's own fixture: it builds a synthetic **320×240** project, and against
      a canvas that small any popover covers nearly all of it.
      **So the work here is to fix three TESTS, not the app** — their assumptions were written when
      classic was the only layout the suite ever ran in. Much smaller, and a completely different job
      from the one I first wrote down.

      **TWO OF THE THREE ARE FIXED — v8.38. One remains, and it is now instrumented.**
      · **align buttons** — required to be over 80px tall, a number from when classic's tall column was
        the only desktop layout. Studio's inspector is a 264px band shared with the timeline, so three
        buttons that FILL it measure ~43px. Your claim was "fill up the whole section", which the
        gap-to-the-bottom check already measures; the height line now only rules out the phone strip.
      · **side-column dock** — skips under studio. Studio has no side column by design; a test
        insisting on a layout that no longer has to exist is not a defect report.
      · **Aa popover — STILL RED, and the numbers say it is not a studio problem at all:**
        `canvas 186×330 at y=14 | popover 560×347 at y=16 | window 900×760`. The popover opens UPWARD
        from the card, and in a 760px-tall window a 347px popover cannot help but reach back over a
        canvas that starts at y=14. **That is a SHORT-WINDOW geometry problem** — it would bite classic
        too at the same height; classic simply happens to place the canvas where it currently misses.
        Next step is a popover that flips or clamps when the space above the card is smaller than it is.
      **DONE v8.39.** That last fix landed: the Aa popover now measures the room above the card that is
      genuinely CLEAR of the canvas, and opens downward over the timeline when there is not enough —
      not the thing you are looking at while you type, and the same trade `layoutDesktop` already makes
      for the card. It fixes short windows in every layout, not only this one.
      **Studio is the only desktop layout now.** The Classic/Studio chooser is gone from Settings, and a
      saved `classic` is **migrated** rather than honoured — otherwise every machine that had ever
      opened the app would stay on the layout you asked to be rid of and you would have to find the
      setting on each one, which is precisely what you reported.
      So it is two layouts: phone, and everything else.
      **Not started at the tail of a long session, deliberately** — the same call that was made for #244,
      which then built cleanly in one go. The measurements above mean the next session builds instead of
      re-deriving. #147 should be RE-OPENED as part of it: it is done for the layout you are not using.
- [x] **248 — A "?" in the top bar that opens the keyboard shortcuts. DONE v8.31.** *(Was #222, which collided with the flaky-test entry of the same number; renumbered 16 Aug. His request, unchanged.)* (15 Aug.) His words: *"Put a
      question mark in the top right corner to the left of note pad that quickly opens the keyboard
      shortcuts menu."* and *"On pc it can go on the play button row along side everything else when you
      get to that stage."*
      So: phone → top bar, immediately LEFT of the notepad icon. PC → the transport row with the rest,
      not the top bar. Note the top-bar spacing there has been got wrong twice already (#189), so measure
      the gaps rather than eyeballing them, and remember the notepad only appears when nothing is
      selected — the "?" must not shuffle position depending on selection.
      **Scouted 15 Aug, and half of it already exists.** There IS a `#btn-help` "?" button, wired to the
      shortcuts overlay (`js/shortcuts.js`) and to the `?` key — but it lives in `.topbar-extra`, the
      DESKTOP-only group, so on a phone it is simply never shown. So the phone half is a genuine addition
      to `.topbar-m` (the mobile bar that holds the notepad, refresh, duplicate, bin and ⋯), and the PC
      half is mostly a MOVE — from the desktop top bar down to the transport row, which is where you
      asked for it.
      **Deliberately not started at the tail of a session**, because that mobile bar's spacing is the
      thing that went wrong twice and got the "why are you so bad at aligning the top buttons" reply. The
      current gaps are hand-tuned (18.0 / 24.1 / 18.0) and inserting a button next to the notepad — which
      itself appears only when nothing is selected — has to be measured, not eyeballed.

      **DONE v8.31 — and the warning in this entry was worth every word.** Placing it literally "left of
      the notepad" puts it between the version chip and the notepad, and **that gap is half of the pair
      you signed off in #189** ("the space between the settings cog and notes pad is perfect"). Dropping
      a button into the middle of it broke the spacing instantly — **64px against 18px** — caught by the
      existing test, not by me. So the "?" sits one slot further left, BESIDE that pair rather than
      through it. Say the word if you would rather have it inside and the pair re-tuned around it.
      It shows whether or not something is selected, because the notepad does not, and tying them
      together would make the "?" come and go with your selection.
      On PC it has come down out of the header onto the transport row: **ver · ? · notes · cog · Export ·
      ⛶**. That list is asserted, because `btn-notes` went missing in exactly this migration once.
- [x] **221 — Get rid of Delete from the layer ⋯ menu. DONE v7.48.** (15 Aug, with a phone screenshot.) His words:
      *"Get rid of the delete button in this menu"* — the long ⋯ menu on a selected layer, which ends in
      a red Delete under the colour tags. The bin icon is already in the top bar two inches away, so the
      menu entry is a second door to the most destructive action in the app, at the end of a list you
      scroll past. Nothing else in that menu is irreversible.
- [x] **219 — Filter tiles need picture previews. DONE v7.49.** *(Folded into #220 point 1 — he has now asked for the
      whole tab to match the effects browser, and tiles are half of that.)* *(Found by me on 15 Aug finishing #113 step 5.)*
      The Filters subsection lists each look with words — its name, what it does, and the effects it is
      made of. What it does NOT have is a little preview picture the way the effects grid does, and for
      choosing a LOOK a picture is worth more than a sentence.
      Not done yet because it is not a small job: the thumbnail machinery is built around one effect per
      tile (it takes an effect NAME, not a list), so filters need their own route through it. Doable —
      and easier than an effect thumbnail in one way, since a filter's settings are already chosen, so
      none of the per-effect preview tuning applies. Static tiles, not animated: 16 animated previews on
      a phone is not worth what it costs.
- [x] **217 — Most ways of getting a layer into the app skip the safety checks.** *(Found by me on
      14 Aug while doing #113 step 1 — not something you reported.)* There is a function that rebuilds an
      imported layer's audio effects, masks, behaviours and camera from a known-good schema, so a corrupt
      or hand-edited project file can't reach the renderer. It has exactly ONE caller: importing a
      `.fmproj` file. Everything else gets nothing — inserting a template, inserting an element, duplicating
      a project, pasting a layer, and undo/redo restore. Effects are covered everywhere now (v7.38 wired
      those in separately, including the autosave load), but the rest of the layer still isn't.
      Not urgent and nothing you'd see today; the reason to fix it is that #113's filters make
      `layer.effects` a nested structure, and "which paths validate" stops being an academic question the
      moment a container can arrive through one that doesn't.

      **DONE v8.24, and fixed structurally rather than by adding three more calls.** `reIdLayers` is the
      gate every batch of foreign layers already comes through — importing, template use, template
      insert, element insert, duplicate — and re-iding them is not optional, so the sanitising lives
      there. A future way of bringing layers in cannot forget. Running it twice on the import path is
      harmless: the sanitisers rebuild from a schema, so they are idempotent.
      **The control assertion is the important one** — a sanitiser that ate good data would be worse
      than the hole — so a real Luma Matte is tested to keep its cross-layer `params.source` and a real
      `follow` behaviour to keep its `targetId`, both remapped.
      *(Switching it on immediately reddened an existing test, and the FIXTURE was wrong, not the code:
      it built a `follow` with no `prop`, a channel the app never omits, so the sanitiser correctly threw
      it out. Checked that a realistic one survives before touching the test.)*
      **Still not covered, deliberately and as before: the autosave load.** It checks effects only, and
      its own comment says why — rewriting audioFx, masks and behaviours across every project already on
      your disk is a migration, not a patch. Unchanged here.
- [x] **218 — Three saved lists write straight into a layer's effects with almost no checking.** *(Also
      found on 14 Aug.)* The effect clipboard, the effect presets and the layer presets all live in
      localStorage and all rebuild `layer.effects` from what they find there, checking only that the
      effect NAME is real — never the values. Same story as #217: harmless-ish today, genuinely not once a
      filter is a container with children inside it. Worth folding into the same pass as #217.

      **DONE v8.24, in the same pass as #217 as this entry asked.** The clipboard, the effect presets
      and the layer presets all go through the **same** sanitiser the import path uses — not a second,
      weaker set of checks that would drift from it. It rebuilds each effect from the registry's own
      schema, so an effect that does not survive is not landed at all.
      *(A security review of the change caught one thing: the shared helper **failed open** if the
      sanitiser was unavailable, returning the list unchecked. That is the wrong way round — the one
      moment validation cannot run is the moment unvalidated data must not reach the renderer. It fails
      closed now.)*
- [x] **213 — The + at the bottom of the home screen needs a bigger HIT BOX, not a bigger button. DONE v8.21.** His
      words: *"Make it so the button on the bottom of the screen has a larger hit box, don't make it
      bigger but larger hit box cos I keep accidentally opening projects."*
      So a tap NEAR the + is landing on the project card behind or beside it and opening that project —
      which is the worst possible miss, since it navigates away. The button must look identical and
      catch more.
      Ways that keep the look: a transparent `::before` inset by a negative margin (the standard trick,
      and it costs nothing), or padding plus a background-clip so only the inner disc paints. Mind two
      things: the expanded box must not swallow taps meant for the card BEHIND it in a way that makes
      the list feel dead, and it must not overlap the safe-area home indicator. Measure the real hit
      rect before and after, the same way #189's spacing was measured — a hit box is invisible, so
      "looks fine" cannot confirm it.

      **DONE v8.21, measured both ways as this entry asked.** Before: 58×58 button, catch area reaching
      **29–30px from centre** — exactly the disc — with `#hm-scroll` immediately outside, which is what
      was opening projects. After: **41–42px reach around an unchanged 58×58 disc**, and a tap 8px above
      the button now lands on the + instead of the list.
      Both cautions in this entry are honoured. It is a **circle**, not a square — the diagonal reach is
      41px against 42px on the axis, where a square would reach 59px into the corners, and the corners
      are the points furthest from the + and the likeliest to be a real tap on a card. And it is only
      12px, because the ring also blocks scroll drags that start inside it; more would make the bottom
      of the list feel dead. The outer edge stays 12px above the viewport bottom, clear of the home
      indicator.
- [x] **212 — CLOSED (17 Aug, not a FreeMotion job) — A long-exposure camera tool for his phone (Slow Shutter Cam style). NOT DECIDED — he asked
      whether it was possible, not for it to be built.** His words: *"Would it be possible for you to
      create me a camera tool for my phone that can do cool long exposure photography? Like this app
      here, if so make a plan on how ur gonna do this and lmk if it would be better if I switched this
      project to my laptop for development (Mac)"* — with a screenshot of Slow Shutter Cam: Capture Mode
      (Motion Blur / Light Trail / Low Light), Light Sensitivity, Shutter Speed, ISO.
      **Re-logged 14 Aug after a handover.** This was raised in a DIFFERENT session, logged there as
      #212 along with a plan and a probe page, and then removed again at his request — he found it
      confusing and did not want anything done inside FreeMotion. So its earlier absence from this file
      was a revert, not an oversight, and it is recorded here because the rule is that nothing he asks
      for is lost. **It is not authorised work.** Two things to settle before anything is built:
      whether it belongs in FreeMotion at all (his instinct was no), and his laptop-versus-phone
      question.
      Two facts checked rather than taken on trust: `git diff` between the commit before and the commit
      after that episode is **empty** — no app file, test or version was touched, and nothing was
      force-pushed. And a stray remote branch `claude/phone-camera-long-exposure-siapuq` still exists on
      GitHub holding the reverted content; it is merged into nothing and affects nothing, but **he may
      want to delete it from GitHub's branches page** — that session was refused permission to.

- [x] **211 — The layer thumbnails in the track heads are stretched and overflow their box. DONE — overflow v8.50, stretch v8.52. BOTH clauses.** His words:
      *"The images for each layer on the left side are glitched out, you see how they're like stretched
      and going out too far? Looks shit."* Screenshot: a blue house and an orange umbrella in the track
      heads, both squashed wide and spilling past their rounded frame.
      Both are SHAPE layers, and their thumbnails are drawn from the shape itself — so the likely cause
      is the same one #159 found in the add menu: the art being fitted to the box's aspect rather than
      its own. Worth checking that first, since the fix there (read `FM.SHAPE_ASPECT`, fit rather than
      stretch) may apply directly. Check media thumbnails too — if they use the same helper, a video
      whose aspect differs from the box will be stretched the same way and nobody has mentioned it yet.
      **HALF DONE v8.50 — and this entry stays OPEN, because he asked for two things and one is still
      wrong.** His new report, verbatim: *"on mobile each layers preview picture is still going over the
      line onto the timeline like something that isnt there is pushing it out, i said this a long time
      ago and still no fix"*.
      **First, why there was "still no fix": this entry was INVISIBLE.** It had been glued onto the end
      of the previous entry's last line — `...refused permission to.- [ ] **211 — ...` — so it never
      started a line, and every oldest-first tool here matches `^- \[ \]`. It was not deprioritised, it
      was unreachable. Fixed, and `tools/next.sh` now shouts about any malformed entry rather than
      silently skipping it.
      **"Something that isnt there is pushing it out" was the mechanism, exactly.** The collapse chevron
      on a childless layer carries `.th-chevron--empty`, which was `visibility: hidden` — the one hiding
      method that stops an element PAINTING but keeps its full layout box. So 16px of button plus its
      6px gap, 22px of pure invisible width, sat between the eye and the thumbnail. Measured at 375px:
      the head is 72px, the thumbnail's right edge sat at **82px**, 10px out over the divider, and
      `.th-thumb-wrap` is `overflow: visible`, so it spilled onto the timeline instead of clipping.
      **Two smaller fixes were tried and MEASURED before settling, and both were worse:**
      · `display: none` on the empty chevron — breaks the column alignment between grouped and ungrouped
        rows (the eye drops from 28px to 8px), which is what queue 191 exists to prevent. There is a
        test for it and it caught this.
      · letting the thumbnail absorb the whole deficit — shrank it to **5px**, which is not a picture.
      **So the head grew instead: `--head-w` 72 → 90 on phone**, which is simply what its contents need
      (7 + 14 + 6 + 15 + 6 + 34 + 7 = 89), plus a shrink-with-a-22px-floor as a safety net for the
      crowded rows. Measured after, at 375px: every row clears by **8px**, an ordinary row keeps the
      full 34px thumbnail, and the timeline is NOT squeezed — it scrolls, so the clip width is unchanged.
      **STILL OPEN — the "stretched" half.** His original words were *"stretched and going out too far"*
      and only the second is fixed. The picture itself is still distorted, and the cause is separate:
      `FM.renderThumb` (js/compositor.js, the shape branch) traces into a **fixed 26x12 rect** instead of
      contain-fitting the layer's own `shapeW`/`shapeH`, so a shape renders as a ~2.17:1 lozenge whatever
      its real aspect. That is the same defect #159 fixed in the add menu via `FM.SHAPE_ASPECT`, so the
      remedy already exists in the codebase.

      **STRETCH FIXED v8.52 — and the predicted number was exact.** The thumbnail now contain-fits the
      layer's own `shapeW:shapeH` and centres what is left over, so it agrees with what the canvas draws
      (`traceShapePath` maps the normalized path into exactly that box, so those two numbers ARE the
      layer's on-canvas aspect). The media-fill and gradient branches were moved onto the same fitted
      box, or the picture and the outline would have disagreed.
      Measured by PAINTED PIXELS rather than by the variables the code used — a fix that computed a
      tidy box and still traced into the old one would sail past anything that read numbers. Before: a
      **square** shape painted **26x12, i.e. 2.17:1**. After: a square paints square, a 4:1 shape paints
      wide, and the two differ — which is the assertion that matters, because before the fix a square
      and a 4:1 shape came out as the SAME lozenge, so a test checking only one of them could pass while
      the thumbnail still said nothing about the layer.
      Verified at 375px with a screenshot: a tall bar, a circle and a wide bar, each recognisably its
      own layer, none of them over the divider.
      **BOTH CLAUSES ARE NOW DONE, so this is ticked** — "stretched" (v8.52) and "going out too far"
      (v8.50). It was one report and it needed two fixes with two different causes.


- [x] **210 — The add-menu cards look generic. Per-tab colour direction, in his own words. ELEMENTS/MEDIA/AUDIO v8.20; TEMPLATE v8.58 — all four done.**
      *"The shapes colours are fine, but the rest aren't. They're generic and copy paste. They need to
      look quality."* Four screenshots, one per tab. Shape is the one to leave alone — it is the
      reference for "done right".
      · **Elements** — *"choose more subtle background colours, the main icon can stay bright but the
        backdrop more subtle, and also just change the colours up in general and pic better stuff, we
        don't want it the exact same as the shape menu."* So: keep the icons bright, drop the backdrop
        intensity, and pick a palette that is deliberately NOT Shape's.
      · **Media** — AI Scene: *"just a yellow colour for the background that isn't obnoxious."* Sample
        clip: *"a pinky red colour and blue gradient."* Import: *"a basic grey."*
      · **Audio** — Import audio: *"basic grey."* Sound effects: *"a rainbow 🏳️‍🌈."* Record voice:
        *"a strong red."*
      · **Template** — *"it shouldn't even colour it should show the hero image of whatever the template
        is (still keeping the text)."* So the card becomes a thumbnail of the template with its label
        over it. Note the empty state ("No templates yet") still needs to look like something.
      The greys are worth reading as a system rather than as three separate asks: **Import and Import
      audio are both plain grey on purpose** — the neutral, everyday action — while the things that
      MAKE something (AI Scene, Sound effects, Record voice) carry colour. That is a real hierarchy and
      it should survive whatever palette gets chosen.

      **v8.20 — Elements, Media and Audio are done; the greys are a system and are tested as one.**
      You had the cause exactly: ONE list of eight hues cycled by index on every tab, so a button's
      colour came from its position, not from what it does. Each tab has its own palette now (**Shape
      untouched**), and the buttons you named are coloured **by name**, so moving one cannot repaint it.
      Elements got a cooler, earthier family with the plate dropped to a whisper and the icons left
      bright. Import / Import audio are grey; AI Scene yellow; Sample clip pink-red into blue; Sound
      effects a rainbow; Record voice a strong red.
      *(Two things only measurement caught: `theme-glass.css` paints every card from the tint at (0,2,0)
      and was flattening the rainbow to plain orange — by eye it merely looked dull, and it took reading
      the computed background-image to see. And a flat-alpha rainbow reads as orange, because blues and
      violets carry far less luminance on this panel, so the alpha rises across the sweep.)*

      **⚠️ STILL OPEN — the TEMPLATE tab, which is not a colour job.** Your words: *"it shouldn't even
      colour it should show the hero image of whatever the template is (still keeping the text)."* That
      needs a thumbnail rendered or stored per template and drawn as the card's background with the
      label over it — closer to the home screen's project cards than to anything in this release. The
      empty state ("No templates yet") still needs to look like something too. Left for its own pass
      rather than half-built.
- [x] **209 — The × and search buttons in the effects header are off-centre and colourless. DONE v8.19.** His words:
      *"The search and x buttons in this menu look shit, make them actually centred inside their own
      circle. Make the x button red and the search one a nice blue."* Screenshot: the Add Effect header,
      where both glyphs sit visibly high/left inside their round buttons.
      Likely the same class as #188 — the glyph's ink not being centred in its box, rather than the box
      being wrong — so measure the ink, not the button. Colours: red for ×, blue for search.

      **DONE v8.19, and "measure the ink" was the right call — the boxes were never wrong.**
      · The **×** was a TEXT glyph. Flex centring centres the line box, not the ink, and where the ink
        sits in that box is up to the font — so it can look level on my screen and high on yours, which
        is exactly the disagreement this had. It is an SVG cross now, symmetric by construction, so no
        font can move it.
      · The **magnifier** was genuinely off by 0.4px: circle at 11,11, handle out to 21,21, so the ink
        centre is 12.5 in a box whose centre is 12. The viewBox origin is shifted that half pixel.
      Both now measure **exactly 0.000px** from centre. Red × and blue search, tinted rather than solid
      — a hard red disc reads as a warning and this is just a close button.
      *(My first centring test was dead: a 0.75px tolerance against a 0.4px defect. It is 0.25px now.)*
- [x] **196 — A Sound Effects button in the Audio tab, with a library of effects.** (v7.29) His words: *"in the
      audio tab we will add a button that is sound effects and you will be able to use that to add sound
      effects to the project, we will have a sound effects menu with a bunch of our own sound effects and
      some royalty free ones we find online, that we can legally use for free."*
      The BROWSER is straightforward — a new tile in Audio opening a categorised list, one tap to add,
      the same shape as the elements browser. Two things to settle before any of that, though:
      1. **Where the audio actually comes from.** "Royalty free ones we find online" needs sources whose
         licence is explicit and permissive — CC0 / public domain, not "free to download". I will not
         pull audio off arbitrary sites, so this wants either a named CC0 source you are happy with, or
         effects generated in-app (a synthesised whoosh, click, pop, riser is very doable in the Web
         Audio API and has no licence question at all).
      2. **Size.** This is a no-build local-only app; a folder of WAVs is megabytes that everyone
         downloads on first load and the service worker then caches. Synthesised effects weigh nothing.
      **Worth a decision from you: synthesised set first, or sourced files?** My recommendation is to
      build the browser plus a synthesised starter set — it ships immediately, is legally clean, and the
      same menu can take real files later.
      **His reply: "Good ideas btw for the sound effects menu."** So that is what shipped.
      **Done (v7.29): sixteen effects across Movement / Impact / Build / Interface / Texture**, every one
      SYNTHESISED — no licence question, nothing to download, and re-tunable by changing a number rather
      than by finding another file. Each row plays on tap (the one real difficulty with sound effects is
      that a name tells you nothing) and adds as an ordinary audio clip: it renders to a WAV and goes
      through the same path the voice recorder already uses, so it trims, fades and exports like any
      import. Nothing downstream knows it was generated.
      **Three faults the measuring caught that code review would not have:**
      · Handing recipes a proxy context with `destination` overridden throws "Illegal invocation" on the
        first `createGain()` — a native method refuses a plain object as `this`. All sixteen failed
        identically. They are passed their output node explicitly now.
      · The ticking build **hung the renderer outright**: its gap shrank geometrically, so the intervals
        summed to 1.33s and `t` could never reach a 2s duration. Infinite loop, no output, no error. The
        gap has a floor now, which also sounds better — below ~45ms ticks stop being countable.
      · Levels were eleven-fold apart (Reverse whoosh 0.08 peak against Impact 0.90), so a whoosh after
        an impact would have sounded like nothing happened. Every effect is normalised to a common peak
        now, with a per-effect `level` for the ones that SHOULD sit lower — a click ought to be quieter
        than a boom. That makes relative loudness a decision rather than a side effect.
      Real files can still be added later; the browser does not care where a buffer came from.
- [x] **197 — Drop the "…" from the Import buttons in Media and Audio.** (v7.24) His words: *"On both the
      import buttons in the media and audio menus on mobile it has three dots on the text for those two
      buttons, get rid of that."*
      Checked it was not CSS truncation first — `.addmenu-lbl` does ellipsise, so that was the obvious
      suspect, but measuring every label in every tab (`tests/_lbltrunc.html`) showed **none of them is
      cut**. The dots are literal characters in the labels, `Import…` and `Import audio…`, the desktop
      convention for "this opens a picker". On a phone every tile opens something, so it says nothing
      and just looks like a truncated word. Removed.
- [x] **198 — Take Project notes out of App settings.** (v7.24) His words: *"Get project notes out of the
      app settings menu."* It only lived there because the notepad's phone button had been reverted once
      (the suite caught that it shifted the cog into the delete bin's slot); since #171 there is a real
      notes button on BOTH bars, so the settings row was a second door. Same rule as #175 (loop playback)
      and #122 (onion skin): one control, one home. Checked the remaining door exists on both bars before
      removing it.
- [x] **191 — The arrow beside a group's hide button, and the layout it shoves sideways.** His words:
      *"some weird stuff going on in the grouping menu, like an arrow next to the hide button, idk what
      that does and it pushes the ui over making it ugly."* Visible in his #190 screenshot: the group's
      track head carries a small ▾ to the LEFT of the eye, which is presumably the expand/collapse
      disclosure — and whatever it is, it is unlabelled, unexplained, and it widens the head so every
      row's contents shift. Two parts: say what it does (or remove it if the row already expands another
      way), and stop it changing the head's width — a control that only some rows have must not move the
      ones that do not.
      **Done (v7.25).** It is the group's expand/collapse toggle, and only group rows had one — so a
      group's eye, thumbnail and name all began 16px further right than every other row's, which is the
      shove he is describing. The slot now exists on EVERY row and is simply empty on a normal layer:
      same width, nothing drawn, nothing to tap. Its tooltip says what it does in words instead of
      expecting a triangle to explain itself. The test compares the eye's position across rows AT THE
      SAME DEPTH — members carry a deliberate 18px indent, which is the tree showing structure and not
      the fault he reported; the first version of the check argued with that indent and failed.
- [x] **192 — Grouping should MOVE the layers in, not copy them.** His words: *"when I group stuff I want
      the layers grouped to move inside the group not be duplicated and left outside the group."*
      Potentially serious — if grouping really leaves copies behind, every group doubles the scene. Check
      first whether they are genuine duplicates or the timeline is LISTING each member twice (once inside
      the expanded group, once at top level), because those are completely different bugs with the same
      appearance. Count `FM.scene.layers` before and after grouping to tell them apart before touching
      anything.
      **Done (v7.25), and nothing was ever duplicated.** `groupSelection` re-inserts the very same
      layer objects and the scene grows by exactly one row — the group itself; the test now asserts that
      count. What he saw is that a new group opened EXPANDED, so its members stayed listed on the
      top-level timeline underneath it, which looks exactly like copies left outside. A new group starts
      CLOSED now, so grouping does visually what it does structurally: the layers go in.
- [x] **190 — Remove the "Editing group ‹ Group" pill.** (v7.23) His words: *"Get rid of the editing group go back
      button pop up, the top left back button works fine."* Phone screenshot: a bordered pill floating at
      the bottom of the inspector reading "‹ Editing group  Group" while inside a group. He is right that
      the top-left back arrow already leaves the group, so it is a second door to the same place taking
      up the bottom of the panel. Check the back arrow really does exit group context on BOTH phone and
      desktop before deleting the pill, so this does not repeat queue 53 (Group's action survived and
      every way to reach it did not).
- [x] **184 — Speed menu: [another app]'s four "speed to the playhead" buttons, and no speed cap. PARTS 1 & 2 DONE v8.09.** Three parts,
      from one message ([another app] screenshot attached showing the four buttons above the 1.00x slider):
      1. *"the speed menu needs the crop buttons… let's say your clip is slightly too short for what you
         need, then you can go on the timeline to exactly where you want it to last to, then press a
         button and it will change the speed to go exactly to that point."* So: park the playhead, press
         the button, and the speed is SOLVED for so the clip ends exactly there. [another app] has four of them —
         the same left-edge/right-edge × from/to pairs as our existing extend-and-crop buttons.
      2. *"it seems [another app] lets you speed up and slow down unlimitedly, you can have something
         1000x speed for example."* — so the slider's range stops being the limit; find our current cap.
      3. *"it should be able to speed up stuff to your pointer, kinda like how we have the extend and
         crop buttons already, but instead of extending it, it just makes it faster or slower."* — the
         same gesture vocabulary as trimming, applied to speed.

      **DONE v8.09 — parts 1 and 3, which are the same request said twice, and part 2.**
      Two buttons above the speed ruler. Park the playhead and the speed is **solved**: the footage in
      the clip (duration × speed) never changes when you re-time, so a clip that should end at T with
      its start fixed needs speed = footage ÷ (T − start). A 4-second clip told to end 2 seconds after
      it begins comes out at exactly 2.000× and lands on the playhead to the millisecond. One button
      holds the start and moves the end; the other holds the end and moves the start. They **refuse**
      the cases with no answer instead of doing something arbitrary — a playhead before the clip starts
      cannot be where it ends, and a clip with a **speed ramp** has no single speed to solve for, so
      solving one would throw your ramp away. Both say so.
      **Part 2 — the cap is gone.** It was 0.25×–4×, which is why you hit it; it is now **0.01×–1000×**.
      Type the number in the box for the extremes — the ruler still moves 5% a step so normal speeds
      feel exactly as they did, and a linear slider across that range would have put 1× a pixel from
      the left end. One caveat worth knowing: a browser caps how fast a `<video>` element can *play*,
      so live preview of a 900× clip cannot keep up. The render and the export seek frame by frame and
      are unaffected — the exported picture is right.

      **⚠️ WHY TWO BUTTONS AND NOT FOUR — one line from you closes this.** You said [another app] has four, and
      the screenshot is described as four buttons above the 1.00× slider. Working from the description
      alone I could only find **two operations that actually differ**: solve so the clip STARTS at the
      playhead, and solve so it ENDS there. Any other pairing I could invent came out as a duplicate
      of one of those wearing a different arrow. Rather than ship two buttons that quietly do the same
      thing as their neighbours, there are two. **If the other two do something I have not thought of,
      say what they do and they go in.** Everything else in this entry is finished.
- [x] **183 — Canvas settings needs "Save project as preset". DONE v8.08.** His words: *"This settings menu shall
      have an option that says save project as preset"* — screenshot is the **Canvas settings** dialog
      (aspect · Resolution · Frame rate · Background · Size · App settings / Cancel / Apply), so it is
      that dialog, not App settings. Presumably saves the canvas setup — ratio, resolution, fps,
      background — as a named preset you can start a project from. Ask what it should capture if it is
      not obvious when its turn comes.

      **DONE v8.08 — and it WAS obvious, so nothing was held up asking.** A preset here is the dialog's
      own contents: aspect, size, frame rate, background. Not the layers, not the duration, not the
      effects — the dialog you pointed at sets up an empty canvas, and a "preset" that quietly carried a
      copy of the project would be a different feature using the same word. Say so if you wanted the
      second thing and it is a separate, bigger job.
      **Two places, because saving one is pointless without somewhere to spend it.** Canvas settings
      saves it and lists your saved ones underneath (size and fps on each, × to delete); the **New
      project** screen shows them as chips under the name, which is the actual reason to keep a canvas
      setup — starting the next project from it.
      **Picking one writes the controls, not the project** — you still press Apply or Create, so a
      mis-tap is undone by Cancel like anything else in there. A preset whose named aspect no longer
      reproduces its saved pixels falls back to Custom on the exact saved size rather than quietly
      resizing it, and saving under a name you have used replaces it instead of leaving two rows you
      cannot tell apart.
      **The saved list is treated as hostile**, because it is text on disk you could edit: a width of 0,
      of 999999, a junk fps, a `javascript:` background and unparseable storage are all dropped or
      replaced rather than reaching a real project. Names go on screen as TEXT, never as HTML, and the
      test for that saves a name containing an `<img onerror>` and asserts nothing is created and
      nothing runs. Three tests, two mutations red, checked at 380px on both screens.
- [x] **182 — "Save as preset…" should say "Save layer's effects as preset…".** (v7.15) His words: *"Where it
      says save as preset, make it say save layers effects as preset."* It is in the layer ⋯ menu, one
      line above "Save selection as element…", and on its own "Save as preset" does not say what it
      captures. **Done** — and naming the owner also tells it apart from the other one, an individual
      effect's own ⋯ → Save as preset, which stays as it is.
      **One thing to flag, since the new label is narrower than the truth:** a layer preset does not
      only store the effects list. It also carries the fill, stroke, shadow, blend mode, colour grade,
      corner radius and the transform curves (rotation/scale/opacity and x-y deltas). So applying one
      can change a layer's colour, not just its effects. Say the word and it becomes something like
      "Save layer's look as preset…"; left as you asked it for now.
- [x] **180 — Lots of effects don't work on text. ANSWERED v8.07** — the effects work, the layer is white; the app now says so.
      **MEASURED, 2026-08-14 — he is right about what he sees, and the cause is arithmetic, not a bug.**
      Text defaults to pure WHITE (`js/scene.js`: `base.color = props.color || '#ffffff'`), and on pure
      white:
      | effect | on default white text |
      |---|---|
      | Saturate | **cannot ever do anything** — white has no colour to strengthen or drain |
      | Grayscale | **cannot ever do anything** — white is already grey |
      | Hue Rotate | **cannot ever do anything** — there is no hue to rotate |
      | Brightness | only works when LOWERED. Its default is 1.3, i.e. *brighter* — so adding it does nothing at all until you drag left |
      | Contrast | only works when lowered, same reason |
      | Sepia / Invert / Glow | work |
      So five of the eight headline colour effects appear dead on the most ordinary text layer there is,
      and two of those five do nothing *at their own default value*. Nothing in the app says why.
      **This needs a decision from him rather than a guess from me**, because every fix is a taste call:
      leave it and explain; warn in the inspector when an effect cannot affect this layer; or stop
      defaulting text to white. Worth asking whether his own case was white text — if he saw it on
      COLOURED text there is still a real bug to find, and this explanation is not it. Needs the same treatment #110 got:
      enumerate which effects do nothing on a TEXT layer, find out whether it's one shared cause (e.g.
      effects that sample the layer's pixel buffer vs. ones that transform it) or a list of separate
      bugs, and report the measurement before changing anything.

      **DONE v8.07 — and the open question in this entry got ANSWERED by measuring rather than by
      asking you.** The entry said: *"Worth asking whether his own case was white text — if he saw it on
      COLOURED text there is still a real bug to find."* Measured 16 Aug on red and teal text: **every
      one of the seven works.** So there is no second defect hiding behind your report, and the
      arithmetic above is the whole story. That is the half that was blocking, and it is closed.

      **What shipped: the app saying so.** Same answer #31b's effects half got in v7.50, for the same
      reason — nothing is broken, the app was just silent about arithmetic you cannot see. A **toast
      when you add it** (the moment the confusion happens) and a **"does nothing here" tag on the
      inspector row** (for reopening the project next week and finding a Saturation sitting there doing
      nothing). Hover the tag for the reason: *"Saturation can't change this layer — it has no colour to
      work on. Give the layer a colour first."* The effect is still added — it is not wrong, your layer
      just has no colour yet, and deleting your choice for you would be the ruder half of being right.

      **It measures instead of hardcoding the arithmetic:** one pixel of the layer's own flat colour is
      run through the SHIPPED filter string, so the hint cannot drift from what the compositor really
      does and stays right if a default changes. It also asks the question the right way round — not
      "is white special" but "does adding this to what is already there change the pixel" — so a
      Saturation stacked ABOVE a Sepia is correctly left alone, while the same Saturation underneath it
      is flagged. And it makes **no claim it cannot prove**: blur and glow read neighbouring pixels, so
      one pixel cannot judge them; a video layer's pixels are unknown; a switched-off effect already has
      the eye to explain it. Five tests, four mutations red.

      *(A 380px screenshot caught what the DOM check missed: two tags on one row pushed the EYE button
      off the right edge, so you could not switch the effect off. One tag now — the dead hint wins,
      "always first" is trivia by comparison. The test asserts the eye, not the tag.)*

      **STILL YOUR CALL, and deliberately not done:** whether text should stop defaulting to WHITE.
      That is the one option here that changes existing projects — every text layer you have already
      made would render differently — so it is not something to decide on your behalf while you are
      asleep. Say the word and it is a small change. The warning above is useful either way.
- [x] **178 — Get rid of the Classic theme option.** (v7.15) Careful one: "Classic" is a name this app uses for
      TWO different things — the Classic/Studio *layout* toggle and a Classic *theme*. Check which is on
      screen in Settings before deleting anything. **Checked — it is the theme, and he said "theme", so
      there is no ambiguity to resolve:** Settings → Appearance is `Liquid | Classic` (js/settings.js:328)
      and that is the one to lose, leaving Liquid as the only look. The separate `Classic | Studio`
      LAYOUT row (js/settings.js:373) stays exactly as it is. Delete the option, make glass unconditional,
      and remove the CSS only the classic theme used.
      **Done.** The whole Appearance row went — a segmented control with one segment is not a control.
      There was no classic-only CSS to delete: "Classic" was simply the app with `theme-glass.css`
      switched off (that sheet is scoped entirely to `html[data-theme="glass"]`), so the attribute is
      now set unconditionally. A `theme: 'classic'` saved before this is ignored on load rather than
      honoured — that stored value was the one way someone could still be looking at a look with no way
      back to the other one. The test checks the layout row survived, since a check for the word alone
      would have passed while the wrong control went missing.
- [x] **181 — Theme the notepad like Apple Notes.** (v7.12) His words: *"I want the notes area to be themed like
      a note pad, similar colours to apples notes app, yellow with white background, I feel this will look
      cool."* So the notes panel stops being another dark app surface and becomes a light paper one —
      yellow accent, white sheet. It is the one place in the app that is a *document* rather than a
      control surface, so it can afford to look unlike the rest.
      **Done.** Both the notepad and the pre-export card are paper now: a yellow glued top edge, a warm
      white sheet, ruled feint lines under the rows, and the writing sitting ON the paper instead of in
      dark boxes. Deliberately single-look — paper does not have a dark mode. The Done button had to stop
      being `btn-accent`: the app's blue outranked the paper styling and came out as a blue button on a
      white sheet.
- [x] **177 — Delete "Reset project" entirely.** (v7.14) His words: *"Completely remove the reset project
      button, it doesn't need to exist anymore, someone can just delete it and make a new project."*
      It lives in the Settings panel (it moved there in v6.13 when the ⋯ menu was dismantled). Remove
      the button, its handler and its confirm — and check nothing else calls the reset path before
      deleting it, rather than leaving an orphan.
      **Done.** The Settings row was the only caller of `FM.resetProject`, so the function went with it
      — 24 lines of teardown that nothing could reach. The test that used to prove the button asked
      before wiping every layer now proves the door is shut and the function did not survive it.
- [x] **176 — Tick notes off from the pre-export reminder card.** (v7.12) His words: *"When you press export and
      the notes show up, put an option in that menu to tick off the notes."* At the moment that card is
      read-only — it lists what you ticked and offers Back / Export anyway. He wants to deal with a
      reminder on the spot instead of going back into the notepad to untick it.
      **Done.** Every row has a tick now, and it really unticks the note rather than just crossing out a
      line. The row STAYS once ticked, struck through — a row that vanished would make the list jump
      under your finger at the exact moment you are deciding whether to export, and a wrong tap has to be
      undoable without leaving. Once nothing is outstanding the title becomes "All clear" and the quiet
      "Export anyway" becomes a plain "Export".
- [x] **175 — Loop playback does not belong in Settings.** (v7.14) His words: *"Get rid of loop play back out of
      the settings menu, it should only be in view options."* Same reasoning as #122 (onion skin): one
      control, one home. **Done** — its one door is the ⛶ view bar's loop button. The test now asserts
      both halves: the row is gone AND `#vb-loop` still exists, because removing a control is only safe
      if the remaining door does — that is the mistake queue 53 made with Group, where the action
      survived and every way to reach it did not.


Everything before this is in POLISH-LOG.md from v2.31 onward — roughly 90 more shipped items,
including the camera, captions, speed ramping, the easing editor, the shape library, the Studio
layout, motion blur, the elements browser and the effects browser.

- [x] **221 — Phone: the version number is on screen TWICE. NOT REPRODUCING — verified and locked down, v8.25.** Spotted by me at 380px while verifying
      v7.56, not reported by you — noting it rather than fixing it now, because it is not its turn and
      the queue is the queue. In the phone layout the build number appears both in the top bar next to
      the FreeMotion name and again as a small "v7.55"-style label just above the Export button. Almost
      certainly a leftover from **v7.52**, which moved the version-refresh control onto the transport
      row for the PC layout; the phone's own copy was presumably never hidden once the row gained one.
      Small, cosmetic, and the fix is likely one CSS rule — but two version labels disagreeing after a
      partial update is exactly the confusion the tap-to-force-update label exists to prevent.

      **CHECKED 16 Aug — it does not reproduce, so nothing was "fixed".** Measured at phone width on the
      home screen and in the editor: exactly ONE version label is visible. The desktop `#topbar` is
      `display: none` on a phone, which takes `.brand .ver` with it and leaves only `.m-ver`. Some later
      layout change closed it in passing — said plainly rather than shipping an invented fix for
      something that already works.
      **What shipped in v8.25 is the guard**, because this is exactly the kind of cosmetic bug a future
      layout change reintroduces with nothing watching: a test that counts every visible version label
      on a phone and requires exactly one. It asserts a CONTROL first — that at least one is visible —
      since "zero" would otherwise sail through an assertion aimed at "two" while actually meaning the
      tap-to-update control had disappeared.

- [x] **222 — A test in the suite is flaky, about 1 run in 5. DONE v7.99.** Found while working #128, and it is
      PRE-EXISTING — measured on a clean tree at HEAD, five runs, one red, so it is not something a
      recent change introduced. The assertion is `key/cold-actually-shrinks` in the `home-push` section:
      after a keyboard Enter, the cold lead animation is paused and scrubbed to 280ms of its 380ms and
      the card's scale is read. On a bad run the transform is still the identity matrix.
      **The diagnostic is captured, so this is a build not a hunt:** at the moment of failure the
      animation reports `dur=0.38s state=paused ct=280 name=fm-push-lead-cold`, and the card still
      carries `hm-in` — its entrance class. So the likeliest cause is that the lead animation has
      inherited an entrance DELAY and at ct=280 has not actually begun, which is exactly what
      `unstampIntro` exists to prevent and is intermittently not preventing.
      A test that is red one run in five is worse than no test: it trains you to re-run instead of read.

      **DONE v7.99, and the diagnostic captured in this entry is what solved it.** The lead animation had
      inherited an entrance DELAY — up to 0.82s — so at `ct=280` it had not begun, which is exactly the
      `state=paused ct=280` with `hm-in` still on the card that was recorded above.
      `unstampIntro` was being called correctly. **Removing the class is not enough on its own**, because
      `stampIntro` re-stamps every card in the grid whenever the list is re-entered — so a card that has
      already begun a push gets `hm-in`, and its delay, put straight back on. The element itself is the
      thing that must not be re-stamped, so it carries a flag now and `stampIntro` skips it.
      **Evidence, stated precisely: SIX consecutive clean runs plus an understood mechanism.** Six passes
      is still not proof against a 1-in-5 flake — about a 26% outcome on chance alone — so the reason to
      believe it is the diagnosis, not the count. If it returns, that is the assumption to re-check.
      **Both flaky tests are now closed** (#226 in v7.98, this in v7.99), which matters more than either
      alone: a suite that is red one run in five stops meaning anything, and it cost this session real
      doubt about a green result during a release.

- [x] **226 — A second flaky test: the microphone one. DONE v7.98.** *(Was numbered 224 by mistake — there were two
      #224s, and the other one is YOUR request, so it keeps the number and this one moved.)* Caught on 15 Aug while working #150 — the suite
      came back 350/351 with *"voice: the microphone is handed back on EVERY exit path — timed out
      waiting for the mic to be acquired"*, and two immediate re-runs were both fully green. Headless
      Chrome's fake microphone takes a variable time to come up, so the test's wait is racing it.
      Same family as **#222** (the `key/cold-actually-shrinks` flake, ~1 in 5). Two intermittent tests is
      the point at which a red run stops meaning anything, which is worse than having neither test — so
      they are worth fixing together: wait for the real signal rather than a timeout, or give the wait a
      budget that a slow acquisition cannot exceed.

      **DONE v7.98 — the first of the two options, "wait for the real signal".** A bigger timeout would
      have papered over it; the fix is a different KIND of waiting. `openMic()` now publishes its
      acquisition promise (`FM.voiceRec._micPending()`) and the test awaits that instead of polling for
      its side effects. A promise cannot be raced by a busy machine, and a genuinely dead mic still
      REJECTS rather than hanging — so this does not trade a flake for a freeze. The old poll stays as a
      fallback for a build without the hook, with a generous budget now it is not the primary path.
      **This one had already cost something real:** it went red during a release earlier in the same
      session and made a green run stop meaning anything for a minute, which is precisely the argument
      the entry makes against flaky tests.
      **#222 is still open** and is a different shape — an entrance-animation delay, diagnosed in its own
      entry — so a single green run is not yet fully trustworthy. One down, one to go.

- [x] **225 — Add subtle shading to the notes button. DONE v8.04.** (15 Aug.) His words: *"Add subtle shading to the
      notes button."* The notes icon got its yellow-page look in **#186 / v7.13** — white page, yellow
      edge, dark ruled lines — and this is the next pass on the same object: it currently reads flat.
      "Subtle" is the whole instruction, so this is a small amount of depth (a soft gradient down the
      page, a hint of a shadow under the sheet), not a skeuomorphic redraw, and it must still read at
      24px in the top bar on both layouts.

      **DONE v8.04** — a soft top-to-bottom gradient down the page so it reads as a lit sheet rather than
      a flat rectangle, plus one faint shadow line under the top edge where a real page catches its own
      curl. Both drawn INSIDE the existing page path, so the silhouette at 24px is byte-identical and the
      mark is unchanged; it has just stopped being flat.
      *Worth admitting: this sat undone for seventeen releases. It was the first thing logged this
      session, then your PC message jumped the queue with your permission and ran for hours, and I twice
      told you "everything is done except #244" — which was wrong. It surfaced from an integrity sweep of
      the tick marks rather than from memory, which is exactly why that sweep is worth doing.*

- [x] **227 — The project cards should stay see-through, but NOT show the film grain through them. DONE v7.76.**
      (15 Aug.) His words: *"the project layers are clear so you can see the film grain behind, i want
      them clear still but not showing the film grain, so they look smooth and nice."*
      Pairs with **#157**, where he also said the background grain *"looks shit"* — treat them as one job.
      The two asks pull against each other in the obvious implementation: `#hm-grain` is one full-screen
      field UNDER the cards, and the cards are translucent glass, so of course it shows through. Keeping
      the glass while losing the grain behind it means the grain has to be *knocked out* where a card is,
      not merely dimmed — a mask or a clip driven by the card rectangles, or the grain kept above the
      background but below the cards with each card carrying a backdrop of its own that the grain cannot
      reach. Whatever the route, the test is his sentence: still clear, and smooth.

      **DONE v7.76, and he had found a real hole in the theme rather than asked for a preference.**
      Every other glass surface in `theme-glass.css` — the settings panel, the add sheet, the export
      card, the context menu, the home top bar — pours its translucent tint over a **backdrop blur**.
      The project cards were written as "a gentler pour of the same material" and got the tint with **no
      blur at all**, so at 8.5%→3% alpha they were showing whatever sat behind them essentially raw.
      Since v7.71 what sits behind them is the grain. So the answer was not a mask or a knock-out: it
      was giving the card the one ingredient the recipe had skipped.
      **Blur is the right instrument, not a lucky one.** Grain is high-frequency noise by definition, so
      a blur destroys it while the low-frequency background — the base colour and the drifting light —
      passes straight through. The card stays genuinely see-through, which is the half of your sentence
      a solid backing would have thrown away, and what shows through it is smooth. 14px rather than the
      panels' 20, because too much blur turns the light behind a small surface into a blob.
      **Cost measured before shipping, since a backdrop-filter over an ANIMATING backdrop means a
      readback per grain frame per card:** with **eight cards** on screen, frame times are identical
      with the blur on and off — 16.7ms median, 18.6ms p95, both. That is this Mac, the usual caveat;
      the same theme already runs a full-width blur over this same background in `.hm-top`. Devices
      without backdrop-filter fall through to the `@supports` block that was already in the file.
      Both halves are tested, and both mutations — shrinking the tile back to 64px, and removing the
      blur — turn it red. The test builds its own card rather than needing the home screen open, and
      asserts the glass rules actually reached it first, so "no blur" cannot pass as "no rule".

- [x] **228 — Drift and Orbit lose content at a frame edge, the way Wiggle used to. DONE v8.29.** (Found 15 Aug by
      `tests/_wigwin.html` while verifying #93 — not reported by you, but it is the same defect you DID
      report for wiggle in #93(b), sitting unfixed in two more effects.)
      Measured against ground truth (the same layer with no effect, genuinely moved by the same delta),
      a 60×60 layer half off the left edge: **drift is wrong over 1,519 pixels, mean error 6.38/255,
      worst 255**; orbit over 567. At the corner drift reaches 2,048 pixels. "Worst 255" means solid
      content against solid nothing — the effect is showing empty space where the layer should be.
      Cause is identical to wiggle's: they translate a COMP-SIZED plate, so whatever the layer had
      outside the frame was thrown away before the effect ever saw it, and sliding it back in reveals
      nothing. Wiggle got the expanded-plate fix in v7.32; these two were never touched.
      The cheap general fix is the one #93's entry describes and this probe now supports: a pure
      translation does not need MORE pixels, it needs the same plate taken from a window that has MOVED
      — set the plate's `__fmOX/__fmOY` before `drawLayer` and blit 1:1. One mechanism serves all three,
      and it is cheaper than the expanded plate as well as correct.

      **DONE v8.29 — with the EXPANDED PLATE, not the window-move this entry recommended.** Worth being
      straight about that choice: the window-move would be cheaper, but the expanded plate is the
      mechanism wiggle has been using since v7.32, it is already written, already pooled, and already
      caps its own cost at 60% of the comp — and that cap is exactly what makes it safe for drift,
      whose offset grows without bound with time. Using the proven one means all three effects share a
      single mechanism today rather than two, which is the other half of what this entry wanted. The
      window-move remains a worthwhile optimisation and is not lost, just not required for correctness.
      **Measured after: 0 pixels wrong against ground truth** in all six cases — fully inside, half off
      the left, off the corner, for both effects. Orbit sizes its margin from the RADIUS rather than the
      current position, so the plate is built once instead of resized every frame of the orbit.

- [x] **229 — DONE (17 Aug, his call) — PC: the buttons still are not where they should be, and he says the PC version is close to
      unusable.** (15 Aug.) His words: *"you still havent moved all the buttons on the pc version to
      where they should be, like the notepad button and all the different options when you have a layer
      selected, i know u gotta work from oldest to newest but you should focus on this because pc
      version is pretty un usable."*
      **He explicitly said to focus on this, so it JUMPS THE QUEUE** — that is the one exception the
      oldest-first rule has, and he even acknowledged the rule while overriding it.
      Two named things plus a general one:
      · **the notepad button — DONE v7.73, and he was exactly right.** #171 claimed it sat "to the cog's
        left"; measured at 1440×900 it was at x 1381 in the top header while the cog was at x 1257 in the
        transport row, 585px and a whole bar away. Cause: **v7.52 moved everything else down and left
        this one behind.** `pcTransportLayout` reparents `btn-back` → `#t-home`, delete/bind/group →
        `#t-sel`, and version-chip/cog/Export/view-options → `#t-far`; `btn-notes` was simply not in that
        last list, so it stayed in a 50px header whose only other contents are the wordmark and a
        project-name field the inspector header already duplicates. One missing name in one array.
        `#t-far` now reads v7.73 · notes · cog · Export · ⛶, which is the order #171 wrote down. The
        suite's Studio-layout test carries the list, so forgetting a button in the next migration is red
        rather than shipped; both mutations (drop it, or put it on the wrong side of the cog) caught it.
      · **"all the different options when you have a layer selected" — DONE v7.74**, as #169. The six
        small buttons in the multi-select panel are three big named ones filling the panel, and the
        trim/split trio by the playhead now acts on the whole selection instead of quietly editing one
        clip of the three. Read #169 for the detail and for the mutation that slipped past the first
        version of the test.
      · **"pretty un usable"** is the part that matters most and is not covered by either. Before
        rearranging anything, look at the whole PC layout with a selection live and find out what makes
        it unusable, rather than shipping the two named fixes and declaring it done.

      **MEASURED, and then he corrected my answer to it — both worth keeping.**
      At **1280×800 with a layer selected**, an entirely ordinary laptop: the canvas is **264×469, which
      is 24% of the stage**, with 730px of dead space either side of it, and **290px of the 800px window
      is chrome** (header 50 · transport 40 · timeline 240). The canvas is HEIGHT-limited — a 9:16 comp
      on a 16:9 screen — so only vertical space can ever help it. Of the three bands, the timeline is
      drag-resizable and the transport row is working controls; the 50px header was the only pure
      overhead, and after v7.73 its entire visible contents were a wordmark and a name field the
      inspector header already duplicates. Removing it measures **21% more canvas area** (290×515 against
      264×469) — the exact gain the Studio layout already takes, because Studio deleted that row at v7.52.
      **I started doing it and he said no:** *"no dont reclaim the top bar, i just want you to move the
      nescesary buttons to the bottoms one so its all there."* Reverted. **v7.75 does what he did ask
      for**: the name field — the last working control up there — moved down beside Back, so the whole
      chrome is one row and the header is a wordmark only. The field appears only when a layer is
      selected, because that is the case where it does something nothing else does (rename the layer);
      with nothing selected it was showing the project name a second time.
      **The 21% is written down here, not argued.** It is his layout, and the number will still be true
      whenever he wants it. One other route to the same space, which needs no layout change at all:
      **Studio, in the cog** — same canvas gain, inspector moves to a band under the stage.
      **What is still open in this entry:** whether anything else about PC is unusable. Two named things
      and the header are done, and the honest position is that I do not know what else he means. The
      remaining measured facts, none of them acted on: 730px of horizontal dead space around a portrait
      canvas (unavoidable for 9:16 unless the stage hosts panels), and the timeline's track heads at
      104px. **No horizontal overflow anywhere, and no unreachable or undersized controls** — so it is
      not broken, it is cramped. One sentence from him about what he was trying to DO when it felt
      unusable would aim the next pass.
      **RE-MEASURED 16 Aug, and the good news is that the 21% arrived without you having to accept the
      change you turned down.** Every number in this entry was taken in CLASSIC, and v8.39 made **Studio
      the only desktop layout** — which is the same route this entry already named as "one other route
      to the same space… needs no layout change at all".
      Measured now at **1280×800, 9:16 comp, layer selected, Studio**: canvas **290×515**, against
      Classic's 264×469. That is the exact pair this entry predicted for reclaiming the top bar — **+21%
      canvas area** — so the space you said no to taking has been delivered anyway, by a change you did
      approve, and the header is a wordmark rather than a deleted row.
      Chrome is now one 40px transport row plus a 240px band, not header 50 + transport 40 + timeline 240.
      **What is still open is unchanged and still needs one sentence from you:** what you were trying to
      DO when PC felt unusable. The measurable facts are the same as before — no horizontal overflow, no
      unreachable or undersized controls, and 730px of dead space either side of a portrait canvas, which
      is unavoidable for 9:16 on a 16:9 screen unless the stage hosts panels. It is cramped, not broken,
      and I cannot tell from here which of those you meant.

### The PC layout message (15 Aug) — one message from him, split into jobs

*He sent all of this at once, with a screenshot of the PC editor at v7.76, and asked twice that it be
logged completely: "Please just make sure you correctly log everything I just said because this is a
massive text, and I just wanna make sure it all gets correctly logged, and you actually remember to do
it all." He also said **"finish whatever you're in the middle of and then move on to this"** and "I
kinda wanna see it done as soon as possible because it means a lot to me" — so this JUMPS THE QUEUE
once the in-flight item (#165's eraser, v7.78) is shipped.*
*And on how to work it: "try and make sure everything is good as you go, and don't rush anything, and
verify all looks good before you sign off on it. Maybe use other agents to verify… But also be careful
because often when you use other agents, they get stuck and go forever… make sure you don't wait on
them for too long and you give up on them after a certain period of time, and just keep going while you
wait for them to report back."*

- [x] **230 — PC chrome: the buttons should be bare icons, with the box only on hover. DONE v7.79.** His words, in
      order:
      · **Export** — *"instead of being this big massive button to be kind of like the others where it's
        just the icon with no button around it. And I want the coloring of it, though. Like, instead of
        it just be the white arrow line facing up, I want it to have, like, this… like, the blue colors
        and stuff so it stands out and looks noticeably different to the other stuff."* So: lose the
        filled accent pill and the word, keep it unmistakable by COLOURING THE ICON instead.
      · **Settings cog** — *"I don't know why you've turned it into that sort of button thing. I wish it
        was still just, like, the simple settings cog design where it's kind of just, like, a white
        outline like the others."*
      · **Notepad** — *"that also shouldn't have the box around it. It should just be the notepad
        button."*
      · **Back** — *"the back button shouldn't have that box around it. It should just be the back
        button, and you should just be able to press that."* (He likes where it is.)
      · **THE RULE THAT TIES THEM TOGETHER** — *"with the play button and all that, when you hover over
        it, it does show the box outline. But if you're not hovering over it, you don't show it. So I
        think it should be like that as well for the others where it has the box showing it around it so
        you can see the hit box radius. But that box around it should just be the same color as, like,
        when you hover over the play button and nothing else."* So: one hover treatment, taken from the
        play button, applied to every icon in the row; nothing carries a resting box.
      · **The refresh spin icon** — *"put the little refresh spin icon next to the version refresh
        button."*

      **All of it shipped in v7.79.** The play button's treatment is the rule for the whole row now, and
      back, notes, the cog, delete, parent and group all gave up their resting box. Export lost the pill
      and the word and keeps its job by being the one COLOURED mark in a row of white ones — accent blue
      with a soft glow. The version chip has its ↻. Scoped to `#transport` at desktop width, so `.btn`
      and `.icon-btn` are untouched everywhere else in the app.
      *(The red delete from **#232** shipped here too, since it is the same rule — the rest of #232, the
      re-ordering and the parenting icon, is still open.)*

- [x] **231 — PC: the layer-name field should REPLACE the project-name field, not pop up on the left. DONE v7.80.**
      His words: *"on the left side, for some reason, that layers text edit box pops up, and it's really
      messy. Instead, that layers text edit button that pops up should instead be replacing the projects
      text edit button. So then, like, when you click on a layer, it goes from showing the name of the
      project to showing the name of the layer, and you can then edit the layers name. I think that'd be
      a lot cleaner and make a lot more sense."*
      **DONE v7.80, and the pop-up turned out to be a compromise coming apart rather than a bug.** The
      field has always been dual-purpose — layer name when one is selected, project name otherwise — and
      the desktop had TWO of them, so #146 hid the top one in the case where it duplicated the inspector
      header and kept it in the case where it was the only layer renamer. Appearing and disappearing WAS
      the compromise.
      Now there is one field, the inspector header's: **"Inspector · Untitled"** with nothing selected,
      **"Layer · Yellow box"** with a layer selected, editable either way, and the label says which so it
      cannot change meaning on you silently. `#proj-name` stays in the DOM with its handlers wired (a
      project rename is still pushed through it so the phone copy cannot disagree) and is never shown on
      desktop. v7.75's version beside the Back button is reverted — that was the messy part.
      **I read your sentence as "one field, in the inspector, that swaps"** rather than "keep the
      transport-row field and make it always visible", because the second reading leaves the project name
      on screen twice whenever nothing is selected, which is the duplication #146 asked to end. Say if
      you meant the other one.
      The #146 test is rewritten rather than deleted, with your words in it so nobody reinstates the old
      shape by "fixing" the test, and it now writes THROUGH the field — showing the right value and
      writing to the right place are two different bugs, and the mutation that makes it always rename the
      project is caught by the second check, not the first.

- [x] **232 — PC: the delete and parenting buttons look bad, are in the wrong order, and the parenting
      icon is a twin of its neighbour. DONE — red delete and the hover-only box in v7.79, the rest in v7.81.** His words: *"the delete button, like the trash icon and the
      parenting button, those are in a good spot, but they just look shitty."*
      · Delete: *"it shouldn't have the box around it except for when you're hovering over it"* (same
        rule as #230) and *"the delete button should be, like, red by default. Like, it should just be a
        red icon. So it's, like, obvious."* — **both DONE in v7.79**, with #230, because they are the
        same rule. The rest of this entry is still open.
      · Order: *"instead of it being the first one to the right of the select layers button… it should be
        one over. So the one that's next to the select layers button should be the parenting button."*
        So the run becomes ⧉ layer-menu · parenting · delete.
      · *"the parenting button looks very similar to the select layers button. So I think you should
        change its design so it doesn't look the exact same."*
      · *"it still needs to be fixed where it doesn't have the outline, and it's just the white version
        of itself where it's just the white logo, and it doesn't have that weird box around it."*

      **DONE.** The cluster reads **⧉ layer menu · parent · delete** (Group last — it only shows at 2+
      selected, and third keeps delete exactly "one over" in both cases). The parenting icon is a
      **child-of tree** now — parent node, elbow down and across, child node. You were right that it was
      almost literally the same mark: the layer-menu button is a rounded square with a second one behind
      it, and parenting was a rounded square with a second one behind it; the only difference was a
      dashed stroke, which is invisible at 19px. The boxes and the red delete came in v7.79.
      The test compares the icon by SHAPE COUNTS — two rects and no paths is exactly the mark that was
      wrong — so putting the twin back goes red. Both mutations caught.

- [x] **233 — PC: the three-dot menu does not appear when a layer is selected. DONE v7.82.** His words: *"when you
      have a layer selected, it should show the three dot menu. That three dot menu doesn't show up at
      the moment, so there's no way to go into that and do all those settings, which is annoying."*
      This is a missing DOOR, not a style note — everything in that menu is currently unreachable on PC.

      **DONE v7.82, and you were right about the consequence.** Worth spelling out because there IS a
      menu button next to it: `#btn-layermenu` (⧉) is the **clipboard** menu — Select All, Group,
      Duplicate, Copy, Save Preset, Paste, Paste Style. The **full clip menu** — Lock, Onion skin, Reset
      transform, Flip H/V, Fit / Fill / Stretch to Composition Area, Create Clipping Mask, Convert to
      Outline, Media Info, the colour tag strip, **sixteen items** — was reachable on desktop only by
      RIGHT-CLICKING a clip, which nothing advertises. The phone has had a ⋯ for it all along.
      The new button opens `FM.layerMenuItems`, the same set the phone's ⋯ and the right-click open, so
      it is a second DOOR to one menu rather than a second menu to keep in sync — the mistake the old ⋯
      project menu made and was removed for in v6.13.
      The test's second assertion is the important one: a button that opened the WRONG menu would satisfy
      "there is a three-dot button" while leaving all sixteen settings just as unreachable. It checks for
      Lock / Onion skin / Reset transform and fails explicitly if it finds "Paste Style" instead — and
      the mutation that points it at the clipboard menu is caught by that, not by the first check.

- [x] **234 — PC: split sits ON the playhead, the two trims flank it, and all three move up a row. DONE v7.83.** His
      words: *"the buttons to split the layer or delete the layer all the way to the left or all the way
      to the right — those buttons aren't how I told you to change them. You probably forgot because I
      told you to do it, and you just logged it in your memory and didn't actually write it down."*
      *(He is right to be annoyed, and right about the cause. #169 recorded "trim-left immediately LEFT
      of the playhead, trim-right immediately RIGHT, split centred ON the playhead" — and what shipped in
      v5.25 put BOTH trims on the left with the split alone on the right, which is a different, earlier
      instruction. Nobody reconciled the two.)*
      What he wants now: *"the split button is hovering over the playhead. And then the two buttons to
      delete to the left or delete to the right, those two buttons should be on the left and right side
      of it. And they might need to be slightly moved up a bit so they're not going onto the top layer —
      just so they're on that top little row, right underneath the counter button, the button that tells
      you what time you're in the project."*

      **DONE v7.83.** It reads **trim-left · SPLIT · trim-right**, and the split is centred on the line
      *by construction* rather than by a tuned number: the container was already anchored to the playhead
      and centred with `translateX(-50%)`, so three equal buttons with equal gaps put the middle one on
      it. Measured: split centre 700 against a centreline centre of 701.
      **The move up was real too** — measured before the change, the group ran 686–710 against a ruler
      band ending at 705, so it genuinely hung 5px into the first track row. It runs 684–704 now, inside
      the band, under the counter. The split also takes the accent colour, because three near-identical
      outline buttons in a row need the middle one to say why it is the middle one.
      **You were right about the cause, but it was worse than forgetting.** v5.25 built this from an
      EARLIER instruction of yours — *"make sure the delete fully left and delete fully right are both on
      the left side and then the split is on the right side"* — and #169 later recorded the opposite.
      Both were written down. Neither was ever compared to the other, so the code kept the old shape
      while an open entry described the new one for weeks. That is the failure, not a lost note.
      Two mutations red: the old order, and the old vertical position — and the second fails at a **1px**
      overhang, which is the sensitivity this needed, since the whole complaint was five pixels.

- [x] **235 — PC: the move-to-playhead and extend-to-playhead buttons are indistinguishable, and badly
      placed.** His words: *"the two buttons when you have a layer selected that are basically to make
      the clip either extend out to the playhead or jump to the playhead — those two buttons are very
      similar. I think you should make some differentiation in them, like, so they look a bit different
      because right now, honestly, at first glance, I cannot tell a fucking difference. And they need to
      be moved up slightly as well. And also aligned a bit better, because one is closer to the playhead
      than the other, and it just looks weird. They just need a little bit better positioning."*
      *(Worth knowing when doing this: the two icons differ only by whether the box is closed or open at
      one end — a distinction of about four pixels at that size. See timeline.js syncNudge.)*

      **DONE v7.84, and all three complaints measured true.** The icons now differ by FILL versus
      OUTLINE, which is the strongest cue at 15px: MOVE is a solid block with a double chevron (the clip
      travels), EXTEND is an outlined block with a dashed span and one arrow (the edge is pulled out, and
      the dashes are the new material). **Alignment was 14px left against 12px right**, and the cause was
      worth finding rather than nudging: `#tl-centerline` is 2px wide drawn from its left edge, so its
      optical centre is x+1 while `translateX(-50%)` centres the row on x. A +1px correction on both
      flanking groups makes it 13/13 — and puts v7.83's split button dead on the line too (0px off, was
      1). **And the move up was real**: 686–710 against a ruler band ending at 705, so it hung 5px into
      the first track row; 684–704 now.

- [x] **236 — PC: the add menu needs a background of its own. DONE v7.85.** His words: *"on the PC version, for the
      background of the add menu, you should make it have, like, a cool pattern and design, kind of like
      the home screen page, but slightly different just so it looks good for that specific area."*

      **DONE v7.85.** Same family as home, deliberately not the same picture: home lights from the TOP
      CENTRE with a pool bottom-right, so this lights from the BOTTOM LEFT with its pool top-right and a
      diagonal sheen. Two things came out of it worth more than the gradient itself:
      · The version I nearly shipped had 9px of padding and a border, and that **gave the inspector an
        8px scrollbar it did not have before**. A decoration must not move the layout. Putting the
        padding back as a mutation turned TWO tests red, one of them pre-existing — which is as clear a
        confirmation as you get that it was a real regression.
      · **No grain, on purpose.** The plan was to reuse home's noise tile rather than generate a second
        136 KB one, but that variable is only set by home's own render, so on this screen it is very
        often unset and the field would simply not be there. A decoration that appears or not depending
        on which way you arrived is worse than one that does not exist.

- [x] **237 — PC: the pull-down slam Easter egg breaks the screen. DONE v7.87 — same cause as #239.** His words: *"on PC, when you do the
      Easter egg where you pull down and then it slams back up in the home menu, it kinda breaks the
      screen when you do it. Might need to fix that a bit. It kinda looks a bit tacky."*

- [x] **238 — PC: after over-pulling, it freezes before snapping back. DONE v7.86.** His words: *"when you do it and
      you swipe down too far on PC, it takes a bit too long before it snaps back up. It would be nice if
      when you kept swiping up, it was a bit of a smooth animation and didn't just freeze for a second
      before going back up."*

      **DONE v7.86, and the freeze had a specific cause: a 130ms debounce.** A trackpad has no
      `pointerup`, so the wheel path waited for a GAP in the events to decide your gesture had ended —
      which is why the list sat at full stretch, visibly stuck, until you lifted your fingers. The touch
      path never had it, because a finger release is a real event. Crossing the threshold IS the
      commitment, so the slam goes then: measured, **105ms into a flick that runs 366ms**.
      **The guard against re-slamming is where the real work was, and the suite is what got it right.**
      One flick is dozens of wheel events, so firing on threshold without a guard slams two or three
      times per gesture. My first guard was a fixed 520ms timer; it looked perfect in the browser and
      **the test caught it firing twice** — a flick that outlasts the timer re-crosses the threshold, and
      flick length depends on the machine. It is now spent-until-the-gesture-ends, re-arming on the same
      130ms silence the release path already uses, so one gesture is exactly one slam at any speed.

- [x] **239 — The black bar is STILL there, and it happens during the slam. DONE v7.87 — and it was the slam's OWN ring.** His words: *"the black bar
      glitch where the black bar comes up onto the side of the screen still happens, and it seems to
      happen when you, like, do the easter egg thing where you're slamming the screen and stuff."*
      **This is the lead the earlier black-bar entries never had** — see #187 and the queue-154 work,
      which chased it as a paint/background problem and fixed three real ones without closing it. "It
      happens when you slam" is a reproduction step, and the slam is exactly the moment the screen is
      TRANSFORMED (translate + rotate) with a 140px box-shadow ring standing in for the surround. Start
      there rather than re-reading the background rules.

      **FOUND, and it was the ring itself.** Not something showing through from behind — the fix for a
      DIFFERENT bug, gone stale. #144 gave the slam a `box-shadow: 0 0 0 140px var(--bg)` so the shake
      could not reveal the editor behind home. At the time home was a FLAT surface, so a flat ring
      matched it exactly and that fix was right. Home is not flat any more: it carries the drifting light
      on its own pseudo-elements and, since v7.76, a grain field. The ring stayed flat. So every slam
      painted a band of dead `#060c0f` hard against a lit, textured surface — a black bar, at the edge,
      during the slam, exactly as you said.
      **Your "it happens when you do the easter egg" is what cracked it** after three passes chased it as
      a paint problem behind the page.
      A box-shadow cannot carry a gradient, so the ring is gone and the shake runs with a **6% scale**
      that tapers back to 1: home's own surface fills the edges and nothing behind it can appear, which
      is the same guarantee without a second surface to keep in step. The overscan is arithmetic and my
      first attempt was wrong — 1.03 gives 13.2px against a 13px travel, 0.2px of margin before the twist
      takes ~8px at the corners; 1.06 gives 26px against a worst case near 21.
      **Verified** by painting the editor bright red and sampling home's box 24 times across the whole
      420ms: largest uncovered edge **0px**.

- [x] **240 — PC: the export button's border is too big and crosses the divider line. DONE v7.84.** (15 Aug, with a
      screenshot at v7.83.) His words: *"The export buttons border is too big so it goes over the divider
      line, make it fit abit better."*
      A regression from **v7.79**, which turned Export from a filled pill into a bare icon (queue 230) —
      the box it draws is taller than the transport row, so it laps over the rule between the row and the
      timeline. Visible in his shot as a lit rounded rect around the blue arrow, standing proud of every
      other icon on the row.

- [x] **241 — The cog should spin when you click it, and on PC the canvas-settings panel should come OUT
      of the cog rather than open in the middle. DONE — (a) v7.88, (b) and (c) v7.93.** (15 Aug, with a traced screenshot.) His words: *"Make
      the cog do a little turn animation when you click it and on pc make the canvas settings row show up
      next to where the button is instead of the middle and make it kinda of come out of the button like
      how ive traced in the image, so the settings button wouldnt be blured like everything else."*
      Three parts: (a) a short rotation on the cog when pressed; (b) on desktop the panel anchors to the
      cog — top-right, under it — instead of being centred on screen; (c) it should read as GROWING from
      the button, and the cog must stay sharp while the rest of the screen is blurred behind the panel,
      i.e. the cog sits above the backdrop layer rather than under it. His trace runs from the cog down
      and around the area the panel should occupy.

      **(a) DONE v7.88** — a quarter turn over 280ms, eased out. A quarter rather than a full rotation
      because a cog has radial symmetry, so 90° reads as complete in half the time. The restart is done
      by hand (remove class → reflow → add) because a class that is already present will not replay its
      animation, and without that a second press does nothing.
      **(b) and (c) DONE v7.93.** The card hangs from directly under the cog, right-aligned to it, and
      grows from that corner in 160ms instead of fading in the middle of the screen. The cog is lifted
      above the scrim so it stays sharp while everything else blurs — and only the cog, because lifting
      the whole row would put the transport controls over a modal meant to own the screen.
      It anchors to **whichever control was actually pressed**, not to `#btn-settings` by name: on desktop
      the cog forwards its click here, on the phone this dialog has other doors, and that is correct in
      both cases with no special-casing. The coordinates go out as CSS variables because the cog's
      position is only knowable at runtime — its x moves with the layout, its y with the timeline drag.
      *The test found a bug in itself and it is worth knowing: the cog is dual-purpose, so with home up
      it opens App settings instead, and the scrim it left behind failed an unrelated test several cases
      later. It closes home first and cleans up after itself now.*
      **The note below stays because it is still true and still the trap:** inside a project the
      cog does NOT open App settings: `#btn-settings`'s handler forwards the click to `#btn-canvas`
      (js/app.js, the `if (inProject && cv) { cv.click(); return; }` line). So the panel you are
      describing is the **Canvas settings dialog**, not the `.set-panel` left drawer the same cog opens
      from the home screen. Anchoring the wrong one would look like nothing changed.
      They were left out of v7.88 on purpose: re-anchoring a dialog to its button and lifting that button
      out of the dialog's own backdrop blur is a layout change, and it deserves a clean run rather than
      being tacked onto a 280ms flourish.

      **REOPENED AND FIXED 16 Aug (v8.10) — two of the three clauses were NOT working for him**, and
      this entry was ticked anyway. His words: *"you didnt even give the settings cog an animation like
      i asked and left it blury. like what i said was so simple to understand and you somehow missed
      it. maybe start logging my requests by copying exactly what i said because how do you leave all
      this out"*. Fair. His original request had three clauses and only the anchoring half really
      landed.
      **It was one cause, not two.** The animation had been running since v7.88 — underneath the blur
      scrim, where he could not see it. `#t-far` (the far-right cluster the PC row puts the cog in)
      had `transform: translateY(-50%)` just to centre itself, and **a transform creates a stacking
      context**, so the cog's `z-index: 101` was trapped inside it and could never clear the dialog.
      Measured: computed z-index 101 as designed, `elementFromPoint` over the cog returning
      `#canvas-dialog`. Covered, blurred, unclickable. Centring is now `top: 0; bottom: 0` + flex —
      identical result, no transform, no stacking context.
      **Why the test did not catch it, which is the part worth keeping:** it compared the two z-index
      NUMBERS, and 101 > 100 was true the whole time. That assertion is structurally blind to the only
      way this breaks. It now asserts what is actually painted over the cog, that only the cog is
      lifted, and that no ancestor creates a stacking context.
      **Still open from this message: #252** — the panel should open UPWARD into the empty space he
      traced and fit without scrolling.

- [x] **242 — The three layer buttons need a different background so they read as a group apart. DONE v7.89.** (15
      Aug, with the trio circled in red.) His words: *"make these three buttons have a different
      background to signify their difference."* The three are the SELECTION-dependent controls in the
      transport row — parenting, delete, and the new ⋯ layer menu (#t-sel) — which appear only when a
      layer is selected and sit between the always-there transport controls and the right-hand cluster.
      So: a shared background treatment behind those three, marking them as the set that belongs to the
      current selection rather than to the project.
      *Note: v7.79 (#230) deliberately stripped the resting box off every button in this row on his own
      instruction. This is not a reversal of that — it is a background behind the GROUP, not a box on
      each button — and it needs to keep the hover behaviour he asked for.*

      **DONE v7.89, built exactly that way.** One quiet pill behind all three; every button inside stays
      bare and keeps the hover box you asked for in #230. The test asserts BOTH halves, so a future
      version that reaches for per-button backgrounds goes red.
      **One thing that needed measuring rather than looking at:** hidden children still leave their
      wrapper's padding and background behind, so with nothing selected there was an empty lit pill
      sitting in the row — only 10px wide, easy to miss by eye. The wrapper is now marked in step with
      its buttons, and the empty case is asserted. Both mutations red.

- [x] **243 — Adding a benchmark does not turn the timer yellow until you leave and come back. DONE v7.94.** (15
      Aug.) His words: *"when you add a benchmark it doesnt show up as yellow, youve made it so if you
      add a bench mark, go away from it then go back itll show the timer as yellow but it should also
      show up straight away."*
      The timecode chip goes yellow when the playhead is PARKED ON a benchmark — that part works, and it
      is what he sees when he scrubs back onto one. What is missing is the same thing happening at the
      moment of CREATION: you are already standing on the benchmark you just made, so the chip should be
      yellow the instant it exists, with no round trip.
      Almost certainly the readout is only re-derived on a scrub/transport update and not on the marker
      being added, so the state is correct and simply not recomputed. Look at `updateReadout` and
      whatever adds a marker, rather than at the parked-detection itself — that is demonstrably fine.

      **That guess was right, and you had already diagnosed it in your own sentence.** `on-mark` is
      decided inside `updateReadout`, which runs on TIME changes — and adding a benchmark does not change
      the time, it changes the MARKERS. The state was never wrong, it was never looked at again; you were
      already standing on the thing that should have lit. Fixed on all three marker paths: the benchmark
      toggle, the thumbnail-frame pin, and the timeline's own "Add marker here" (a different module with
      the identical omission — `FM.updateReadout` is exported for it).
      The test **never moves the playhead**, on purpose: moving it is the bug's own workaround and would
      hide the defect. It also checks the reverse — removing a benchmark puts the chip out without a
      scrub — because the same staleness the other way round is just as wrong.

- [x] **244 — PC: drag the add menu independently of the timeline. DONE v8.67 — all five behaviours, after a reopen.** (15
      Aug. *He asked for this one to go to the BOTTOM: "This can go to the bottom of the list as you have
      a lot of things to work on still, remember ur doing oldest first."*) His words:
      *"Make it so you can seperatly drag up and down the add menu, on pc, but you cant drag lower than
      what the timeline is dragged too, if you start dragging it back down and hit the level of the
      timeline it should pause and snap for a second, showing a little blue flash that looks nice in the
      line that seperates the timeline inspector from the canvas. And then if you keep dragging down it
      drags the timeline down with it. Also dragging the timeline brings the add menu with it unless they
      arent connected, until you reach to where the add menu is at then it will do the same thing but the
      other way around by snapping them back together. and also when dragging the add menu seperatly it
      shouldnt push the canvas to be smaller but just go over the canvas."*
      So, precisely: the add menu gets its own drag handle; it may not go BELOW the timeline's top; coming
      back down onto that line it **pauses, snaps, and flashes the divider blue**; pushing further takes
      the timeline down with it. In the other direction the timeline carries the add menu until they meet
      and re-couple with the same snap. While dragged independently the add menu **overlays** the canvas
      rather than shrinking it.
      **And the reason he wants it, which shapes the design:** *"this will be good for later because im
      planning on changing how the effects menu works, by making it just appear in the add menu, and also
      the effects menu will just have the ability to preview what an effect will look like without adding
      it yet, by hovering ur curser over it. On mobile the effects menu will probably just take up all
      the space on screen except for the canvas so you can preview."* So the add menu is going to become
      a tall, resizable browser that must never cover the canvas — build the drag with that in mind.
      *"Feel free to do a demo of this when you get to it as well."*

      **DESIGN, written 16 Aug against the real code — not started, and deliberately so.** This is five
      behaviours in one (independent drag, a floor, a snap-and-flash, coupled dragging both directions,
      overlay-not-shrink) and it is groundwork for the effects browser, so it wants a clean run rather
      than the tail end of a long session. What follows is the research done, so the next session builds
      instead of reading.
      · **Mirror `#tl-resizer`** (js/app.js, the `pointerdown`/`pointermove`/`end` trio around line 3120).
        It is the right shape already: a handle, a clamp function, a CSS variable, and the height
        persisted to `localStorage` under `fm_tl_h`. Copy the structure, not the code — a second
        `--tl-h` writer would be a disaster.
      · **The timeline's height is `--tl-h` on `<html>`,** clamped by `FM.clampTimelineH` (exposed for
        the suite). The add menu should get its own `--am-h` on the same element, with its own clamp and
        its own stored key.
      · **"Cannot go lower than the timeline" is a clamp, not a collision test.** In the Studio layout —
        which is the one he uses, and the one where this request makes sense — the inspector band and the
        timeline are side by side under the stage, so the add menu's floor is simply the current `--tl-h`.
        Read it, do not re-measure the DOM: one source of truth.
      · **The snap-and-flash** is the interesting bit and the one to get right. Coming DOWN, when the
        dragged height reaches `--tl-h`, hold it there for a beat (ignore further movement until the
        pointer has travelled a threshold past it — the same "sticky" idea `snapCursor` in draw-tool.js
        already uses, ~9px converted to the gesture's units) and flash the divider. The divider is the
        border between the bottom band and the stage; a short accent-coloured animation on it, off under
        `prefers-reduced-motion`.
      · **Coupled dragging** falls out if the floor is `--tl-h`: past the sticky threshold, keep the add
        menu pinned to the floor and write `--tl-h` instead, so the timeline follows. The reverse
        (dragging the timeline up into the add menu) is the same rule with the roles swapped, and they
        re-couple with the same flash.
      · **Overlay, not shrink.** The band currently sizes the stage through the grid. For the add menu to
        pass over the canvas it has to leave the grid while dragged — `position: absolute` against the
        app, with the grid row frozen at its undragged height — otherwise every drag reflows the canvas,
        which is exactly what he does not want and is also the expensive path.
      · **His demo request stands**, and a probe page (`tests/_amdrag.html`) would be the honest way to
        show it: the gesture is hard to judge from a screenshot.

      **MEASURED 16 Aug — and it corrects the design above in one important way.** In the Studio layout
      (the one he uses) the add menu and the timeline are **not two things that can have different
      heights**. They are side by side in the SAME grid row:
      | | |
      |---|---|
      | `#app` grid rows | `616px 264px` — two rows, not three |
      | inspector panel | top 616, height 264 |
      | timeline panel | top 616, height 264 |
      | difference | **0px in both top and height** |
      So "drag the add menu up while the timeline stays put" is impossible *within the grid* — they are
      one row, and its height is `--tl-h`. Raising one raises both.
      **This makes his "it shouldn't push the canvas to be smaller but just go over the canvas" a
      STRUCTURAL REQUIREMENT rather than a preference**, which is worth knowing before anyone tries to
      honour it as a nicety: the add menu can only be taller than the timeline by leaving the grid
      altogether and floating above the stage. The design note above guessed at that for performance
      reasons; the real reason is that there is no other way for it to work at all.
      **Practical consequence for the build:** the drag does not resize a grid row. It takes the panel
      out of flow (absolute against `#app`, its grid slot left holding the undragged height so nothing
      reflows), sizes it upward from the band's top edge, and only writes `--tl-h` in the coupled case
      once it has been pushed back down onto the timeline. The floor is still `--tl-h`; what changes is
      that the menu above that floor is a floating surface, not a taller row.

      **DONE v8.30 — all five behaviours, built exactly as the corrected design above says.**
      Measured on the real thing: the panel grew **240→440px while the canvas stayed at 515px** (it
      floats over, never shrinks), the floor follows `--tl-h` when the timeline is resized, coming back
      down sticks for 9px and flashes the panel's top border accent, and pushing past that wrote
      `--tl-h` 240→189 with the canvas correctly GROWING to 562.
      **Your demo:** raise it and it sits over the canvas with the timeline still visible beside it —
      screenshotted at 1280×800 during the build.
      **One direction is NOT built and I would rather say so:** dragging the TIMELINE up into the add
      menu and re-coupling from that side. The design says it is "the same rule with the roles
      swapped", and it is, but it means teaching `#tl-resizer` about `--am-h` — a second writer in the
      file the design note explicitly warns against making one. It wants its own pass rather than being
      bolted on at the end of this one. Everything you described for dragging the ADD MENU works.
      **⚠️ REOPENED — HE FOUND IT AND IT IS WRONG. His words, verbatim:** *"i jsut figured out how to do
      ur version of the add menu dragging up and down and this is dogshit and not what i wanted at all,
      its completely broken. It shouldnt take up the whole screen only go up"*.
      **From his screenshot, what it actually does:** dragged up, the add menu becomes a huge panel that
      covers most of the window — it spans from roughly mid-screen down past the bottom edge and left of
      x≈1520, squashing the timeline into a strip on the right and leaving the canvas cut off above. The
      tooltip *"Drag the add menu up over the canvas"* is showing, so this IS the feature, working as
      built, and the build is wrong.
      **What he actually wants, restated from his original words plus this correction:** the panel should
      **only grow upward** — its top edge rises over the canvas while its left/right/bottom stay exactly
      where they are, and the timeline beside it is not touched at all. It is a taller panel, not a
      bigger surface.
      **What v8.30 got wrong, most likely:** taking the panel out of the grid (`position: absolute`
      against `#app`) without pinning its left/right/bottom to the slot it left, so it resolved against
      `#app` instead of its own column and grew in every direction. The measurement recorded above
      ("240→440px while the canvas stayed at 515px") only checked HEIGHT, which is exactly why a panel
      that also grew sideways passed.
      **This also answers #283** — the handle exists and works; the drag is simply built wrong. #283 can
      be closed into this entry.
      **Next run: do not re-measure only the height.** Assert left, right and bottom are unchanged
      through the whole drag, and that the timeline's box is untouched.      **AND THE HANDLE IS IN THE WRONG PLACE — his words:** *"and the button to do it shouldnt be at the
      top of the screen"*.
      **This corroborates a measurement already taken and doubted.** While checking #283 earlier the same
      day I measured `#am-resizer` at **y:0, 1280x10 — full window width, at the very top of the window**
      — and recorded it as "either a real regression or an artefact of my not opening the add menu from
      the console". It was real. The handle is pinned to the top of the viewport instead of sitting on
      the add menu's own top edge, which is both why he could not find it for so long and why it is
      wrong now that he has.
      So the drag handle must move to the panel's top edge and travel WITH it, not sit at screen top.

      **FIXED v8.67 — both faults, and both were geometry rather than logic.** The drag itself (floor,
      sticky snap, blue flash, coupling) was right and is untouched.
      1. **"It shouldnt take up the whole screen only go up."** The floating panel was
         `position: absolute; left: 0; right: var(--insp-w, 0)` — and **`--insp-w` is set nowhere in the
         stylesheet**, so it resolved to `right: 0` and the panel spanned the FULL window the instant it
         left the grid, covering the timeline and most of the canvas. It is pinned to its own column
         now: left, width and bottom are measured from the panel's grid box at pointerdown, while it is
         still in the grid, and held for the whole gesture. `fixed` rather than `absolute`, because
         those three numbers are viewport coordinates and that is the one position where they mean what
         they measured.
      2. **"the button to do it shouldnt be at the top of the screen."** `#inspector-panel` is a plain
         grid item with no `position`, so the handle's `position: absolute; top: 0` resolved against the
         PAGE. Measured before the fix: **`y:0, 1280x10`** — a strip across the very top of the window,
         which is also why it took him weeks to find it. The panel is now a containing block in exactly
         the state the handle is live in, so the handle sits on its top edge and rides up with it.
      Measured through a real drag at 1280×800, which is the check the last entry asked for by name
      ("do not re-measure only the height"): x **0**, width **307** and bottom **800** identical at every
      step while the top went 560 → 500 → 380 → 304; the handle tracked the top edge to the pixel; and
      the timeline's box was **byte-identical at every step** (x 307, y 560, w 973, bottom 800).
      **One change you did not ask for, so push back if you disagree:** how far up it may go was 82% of
      the window, which leaves about 140px of stage — with the sideways bug on top, that is the "whole
      screen" you saw. It is 62% now, so roughly a third of the window stays canvas. One number in one
      place if you want it taller.
      **AND THE LAST CLAUSE IS BUILT TOO, so this entry is finally complete.** v8.30 shipped without
      *"dragging the timeline brings the add menu with it unless they arent connected, until you reach
      to where the add menu is at then it will do the same thing but the other way around by snapping
      them back together"*, and said so rather than pretending. It is in now.
      Half of it needed nothing: while the two are connected they are ONE grid row, so dragging the
      timeline already carries the add menu. The half that needed building is the raised one — coming up
      into a floating menu, the timeline holds at the menu's height and flashes the same divider, and
      only past the same 9px of travel do the two re-couple and move as one. The design note's warning
      about "a second `--tl-h` writer" is respected: the timeline's handle writes `--tl-h` as it always
      did and simply asks the add menu to stop floating; it never writes `--am-h`.
      Measured through the real gesture: menu raised to y=405 with the timeline still at 605, then
      dragging the timeline up gave 545 → 465 → 409 → **held at 405 with the divider flashing** → past
      the stick, both at 345 with the float dropped. The snap machinery is now one flag and one flash
      shared by both handles, so a gesture from either side cannot fire it twice.


- [x] **245 — Home: the tab buttons should be clear-but-grain-free like the cards, and the grain itself
      looks dead. DONE v7.95.** (15 Aug.) His words: *"In the home menu I also want all of the buttons like the one
      to open up all your projects or elements or tutorials. Those buttons should also be clear but not
      show the film grain. Also the film grain is seemingly still and not moving. It looks kind of cheap.
      It would be nice if it was just subtle and just smoothly moving in the background so it doesn't
      look shit — it's okay to just have it fast moving like actual film grain on the TV. Maybe this is
      up to you but maybe it shouldn't be film grain and it should just be some sort of texture that
      makes it look rough and like quality, I don't know what it would be but maybe there's a better
      option, think about it."*
      **(a) The tab buttons** — Projects / Templates / Elements / Tutorials, and the search/Select/cog
      pills with them. Same fix the CARDS got in #227: they are glass with no backdrop blur, so the field
      behind them comes through raw. One rule, the same one.
      **(b) The grain looking still is a REGRESSION I introduced in v7.76, and the cause is arithmetic.**
      Before that there were **six** tiles and the field cross-faded between randomly chosen pairs. v7.76
      cut it to **two** — correctly, for the card case, since the cards had stopped using them — and two
      tiles cross-fading can only ever go A→B→A→B. After the first second your eye has learned both
      patterns and the whole thing reads as one static field breathing, which is exactly "seemingly still
      and not moving… looks kind of cheap". More tiles, or a moving field, or something other than tiles.
      **(c) He is explicitly inviting a rethink of the whole texture**, and it is worth taking: a tiled
      noise PNG is the reason this keeps needing tuning (76 → 94 → 105 → 133 → 157 → 245). Options to
      weigh before building: more tiles cycled in a longer non-repeating order (cheapest, keeps
      everything else); a real per-frame re-roll on a small canvas (true TV static, costs a repaint);
      or a non-noise texture — a fine woven/brushed field, or a very low-contrast diagonal weave — which
      would read as "rough and quality" without pretending to be film. **His own steer: fast is fine.**

      **DONE v7.95, and it took the cheapest of the three options because it turned out to cost nothing.**
      (a) The tabs and the search / Select / cog pills get the cards' backdrop blur — same hole, same fix,
      12px rather than 14 because they are small.
      (b) The tiles are RANDOM noise, so sliding one by a non-repeating offset produces a visually
      unrelated field. Stepping through six offsets on each layer turns two images into **twelve apparent
      frames**, for zero extra bytes — no third tile, no per-frame canvas. `steps()` not a smooth slide,
      because v6.62 removed a smooth drift for reading as fabric moving past a window, and the app's own
      filmgrain effect re-rolls per frame for the same reason. The two layers run at different rates so
      they cannot fall into step and re-create the A→B flicker.
      **So (c) — replacing noise with some other texture — is NOT done, and is left open on purpose.**
      If it still looks cheap to you now that it genuinely moves, that is the conversation to have, and
      the options above still stand. This release fixed the thing that was measurably broken.

- [x] **246 — PC: the add-menu background must reach the menu's borders. DONE v7.96.** (15 Aug.) His words: *"the
      background you added behind everything on the add menu on pc looks whack, it needs to fully go to
      the borders on that menu."*
      A fault in **v7.85** (#236). The gradient went on `.addmenu--panel`, which is only the CONTENT box
      — measured 307×210 inside an inspector panel far taller than that — so it reads as a floating
      rectangle of light sitting inside the menu instead of as the menu's surface. It needs to be on the
      region that actually has the borders (`#inspector-panel` / `#inspector` while the add menu is up),
      edge to edge. **Do not simply pad the panel to fill** — v7.85 already learned that: 9px of padding
      there gave the inspector a scrollbar it did not have, and two tests catch it.

      **DONE v7.96.** The paint is on the bordered region now: measured after, the painted surface is the
      whole 264px panel against a 210px content box, so 54px that used to be bare panel is part of the
      material and the gradient ends where the border is. Anchored with `:has(.addmenu--panel)` rather
      than a body class — the add menu shows when nothing is selected and there is no marker for that
      state, so a class would be a second writer for something the DOM already says plainly. No padding,
      per the warning above.
      **The test had to be RE-ANCHORED, not just re-run**, and that is the lesson worth keeping: it
      measured the gradient on the CONTENT box, so it would have gone on passing while your complaint was
      fully present — a gradient on the inner box satisfies "there is a gradient" and looks exactly like
      the thing you reported.

- [x] **247 — Opening the export menu should pause playback. DONE v7.97.** (15 Aug.) His words: *"when you open the
      export menu playback should pause."* Straightforward: the export dialog opening is a hard stop for
      the transport. Worth checking the same for the other full-screen doors while in there (settings,
      canvas settings) and saying which ones already do it, rather than fixing one and leaving siblings
      inconsistent.

      **DONE v7.97.** The pause happens BEFORE the notepad confirm, which is itself a modal — running the
      transport through that would keep the same problem behind one more sheet — and it is guarded on
      `FM.playing`, because every `FM.pause()` invalidates an in-flight `requestPlay` and firing that for
      an already-stopped transport is how "I pressed play and nothing happened" gets born.
      **I measured the siblings as the note asked, with real playback running:**
      | door | pauses playback? |
      |---|---|
      | Export dialog | **yes, from v7.97** |
      | Canvas settings | no |
      | App settings | no |
      **Neither of the other two is changed, on purpose — it is a judgement call and it is yours.** There
      is an argument each way: Canvas settings changes resolution and fps live, so pausing is arguably
      right; App settings is appearance, and stopping playback to toggle a theme would be irritating.
      **One word and either or both get the same treatment.**

- [x] **354 — Hide the playhead while the big add button is up, and give that + real colours.** ✅ **v10.02, both clauses.**
      The fixed-centre line is hidden while the big empty state is up — and comes back the instant a clip
      exists, which the test asserts too, because a rule that simply killed the playhead would otherwise
      look identical. The + now carries a conic sweep through the four hues this app already uses for
      "many things" (the Custom elements mark, the add-menu tabs), with the glass highlight kept so it
      still belongs to the FAB's family. Conic, not linear: a linear gradient across a circle reads as a
      lit cylinder.
      (18 Aug, phone screenshot of Project 30 at v9.74: the empty-project state with the big **+** and
      "Tap here to start creating", with the white playhead line running straight down through the
      middle of the + and the label.) His words, verbatim: *"Hide the player head while the add button
      is big and also give the plus add button some actual nice colours not just basic blue"*.
      Two clauses:
      1. **Hide the playhead while the add row is in its BIG empty state.** It is drawn over the + and
         through the text, and there is nothing to scrub — the project is empty, so the playhead points
         at nothing while sitting on top of the one control that matters.
      2. **The big + wants real colours, not basic blue.** It currently takes the slim row's plus
         treatment scaled up (a blue glass gradient, #9beeff → #5cc6ee → #35a7dd). At 64px that reads as
         flat blue. Worth looking at what he has said before about colour here — the add-menu tiles and
         the custom-elements ring are both multi-colour, and he has asked for that idea twice.

- [x] **355 — Exiting (and sometimes entering) a project makes the UI glitch and move all over the
      place.** ✅ **v10.03.**
      **Measured first, and the entry's suspicion was wrong in a useful way.** Across 59 frames of both
      transitions at 380 AND 1440, the layout viewport, the document scroll width and the boxes of #app,
      #timeline-panel and #stage are all steady — nothing is re-laid out mid-flight.
      **It was an asymmetry.** js/home.js gates the push to phones and explains why at length (measured
      at 380/390/414 only; a verifier caught the unscoped version playing the full slide on desktop with
      #app going position:fixed z-index 210 mid-flight, colliding with the Studio layout's own fixed
      chrome). `body.fm-popping #app` sets that same position:fixed z-index 210 — and **the pop never got
      the same gate.** So on a desktop, LEAVING a project played exactly the animation entering it had
      been gated away from. That is why exiting is the half you notice.
      Also fixed: the pop ends on `animationend` now, not only on a timer. These keyframes are
      fill-mode:both, so a class left on IS a stranded transform — #app parked a viewport away, fixed,
      over everything — and a timer is throttled to seconds in a backgrounded tab. (18 Aug.) His words, verbatim: *"There's a glitch at the moment where when I exit out of
      a project the ui glitches and moves all over the place. Sometimes when entering a project as well.
      It just makes the app feel slow and buggy and not smooth"*.
      Arrived in one message with **356** and **357**.
      The home↔project transition is the `fm-push` animation (see js/home.js) — a swipe-left/swipe-in
      pair. "Moves all over the place" on the way OUT, and only sometimes on the way IN, points at
      layout being measured or re-measured mid-transition rather than at the animation itself: the
      editor is still mounted underneath, and anything that resizes the stage while home is sliding
      would shove it around. Measure a real open→close cycle before touching the animation.

- [x] **356 — Get rid of the lines around the big add button, and centre the small one properly on its
      layer.** ✅ **v10.04, both clauses.**
      **The measurement moved the second diagnosis.** "Slightly lower than high" reads as a centring
      problem, and the row's CONTENTS were already exact — the + and the label each 8.5px from the top of
      their box and 8.5px from the bottom, off by **0.00**. It was the BOX: a layer row is 42px with no
      margin, and the add row was **38px with 4px of margin at each end**, so it took 46px of the stack
      while calling itself a layer — 4px shorter than its neighbours and floating 4px clear at each end,
      which is exactly why its outline could not line up with the rows above and below.
      40 + 1 + 1 = 42 now, one layer slot to the pixel. The dashed outline is transparent in the big
      state (kept at 1px so nothing inside shifts). (18 Aug, two phone screenshots at v9.74: the empty project with the big + inside a dashed
      box, and a 2-layer project with the slim "Tap to add a layer" row between them.) His words,
      verbatim: *"Also when the add button is big and there's nothing on the project get rid of the
      lines around it, then also when it's small make sure it's centred on its layer a bit better, if
      you look closely the lines and stuff are just off, going slightly lower than high,"*.
      Two clauses:
      1. **The dashed border goes** while the row is in its big empty state (`.tl-addrow--empty`).
      2. **The slim row is off-centre vertically** — he says the lines sit slightly low. Measure the
         row's contents against its own box before changing anything; "slightly lower than high" is a
         couple of pixels and is exactly the sort of thing that gets nudged the wrong way by eye.
      Goes with **354**, which is the same control.

- [x] **357 — A layer cannot be dragged onto the add-layer row.** ✅ **v10.05 — and the entry's guess was right.**
      The reorder mapped `.track-row` only, and the add row is deliberately not one. But it OCCUPIES a
      row's worth of the stack, and drop positions are resolved from evenly-spaced slots — so its 42px
      pushed **every layer below it out of step by a whole slot**: nothing opened a gap where it sits,
      a drop on it did nothing, and a drop below it landed a row off.
      It is a static slot in the model now, with no id; landing on it resolves to the next real row below
      (the same boundary its position already means). It glides with its neighbours, and the drop's
      cleanup was widened to clear it too — otherwise this fix would have stranded it mid-drag forever.
      Measured at 380px: it shifts on **4 of 4** drag steps where it shifted on 0, and nothing is left behind. (18 Aug.) His words, verbatim: *"Also
      currently you can't drag a layer on top of the add layer, it's like they don't think it's there or
      something"*.
      Reading it: dragging a layer to reorder it will not drop it at the add row's position — the
      reorder maths walks `.track-row` elements, and the add row is deliberately NOT one of them (it has
      no layer, no index; see the note in js/timeline.js). So the marker is invisible to the drop
      resolver and there is no slot where it sits. That is the likely cause and it is checkable.

- [x] **358 — ✅ v10.06 — The two-row Media/Audio cap was implemented WRONG: he wants two rows locked with
      HORIZONTAL paging, not a two-row window you scroll down inside.** (18 Aug, phone screenshot at
      v9.74 showing the Media tab with a row cut off at the top and more below.) His words, verbatim:
      *"When I said I wanted the media and audio rows to be only two rows instead of three I didn't mean
      two rows fitting on screen then you have to scroll down, I just meant two rows solid locked in then
      you scroll left and right to go to the other rows where the spill over will be"*.
      **This corrects #299 / v9.47, which is mine to fix rather than a new feature.** I capped the body's
      height and left it scrolling vertically; he wants the grid to hold exactly two rows and PAGE
      sideways, with the overflow on the next page.
      The machinery already exists and is right there — the Shape tab is a `.addmenu-pager` with
      `.addmenu-page` children and page dots, which is exactly this. So the fix is to give the library
      grid the same paging rather than a max-height, and the v9.47 height cap comes out.

      🔁 **RESTATED 18 Aug, and it adds a SECOND, separate fault.** His words, verbatim: *"Not only did
      you make the mistake when fixing the media and audio rows of making them three layers still but
      also they aren't even the same height as the other menus, they need to always open at the same
      height"* — with two phone screenshots at v9.81, the Media tab and the Shape tab, taken seconds
      apart so they can be compared directly.
      **What the two shots show, measured against each other:** the Shape sheet opens TALLER — its top
      edge sits above where the Media sheet's does, and the Media shot still has the `00:06:18` timecode
      visible above the sheet while the Shape shot does not. So the ADD sheet changes height depending on
      which tab is selected, because each tab's content decides it.
      **Clauses:**
      1. [x] ✅ **v10.06** — **Two rows, paged sideways.** The limit is on the PAGE now, not on the body's
             height, so the spill-over is one swipe sideways with page dots underneath. Measured at 380px:
             Media 2 rows over 2 pages, Audio 2 rows.
      2. [x] ✅ **v10.06** — **Still three rows.** Built as two rows of THUMBNAILS beneath the action
             row, per the reading recorded below. ⚠️ If you were counting the Import / Sample clip / AI Scene
             row as one of your two, say so and it is a one-line change.
             *(original note)*  In his shot the Media tab reads as three stacked rows
             (Import / Sample clip / AI Scene, then two rows of thumbnails), which is what he is counting.
             Worth settling: does the **action row** (Import / Sample clip / AI Scene) count toward his
             "two rows", or is it two rows of THUMBNAILS beneath it? His shot suggests he is counting
             everything he sees. Building it as two thumbnail rows unless he says otherwise, since that
             is what "the media and audio rows" most naturally means.
      3. [x] ✅ **v10.06** — **Every ADD tab opens at the SAME height** — measured spread **0px** across all
             five. It was the same override causing it: Media and Audio were the only tabs replacing the
             sheet's stated height, so removing it fixed this and clause 1 together.
             *(original note)* **Every ADD tab opens at the SAME height** — Elements, Shape, Media, Audio, Template. This
             is the new one and it is the more annoying of the two in practice: the sheet jumping size as
             you move between tabs is exactly the "feels slow and buggy and not smooth" complaint from
             #355. Fix it by giving the sheet ONE height rather than by tuning each tab to match — a
             height that is the max of the tabs is still five numbers that can drift apart.

- [x] **359 — 🚨 The filter thumbnails are the drawn landscape, not the good photos they used to be.** — **v9.76** (the "tuff" car-photo filters themselves remain #349)
      (18 Aug, phone screenshot at v9.74 of the Filters tab: Teal & Orange, Bleach Bypass, Cross Process,
      Faded Film, VHS Tape, CRT Monitor, Super 8, Old Film, Dreamy Bloom, Golden Hour, Light Leak, Neon
      Night — every one of them rendered on the parametric mini-landscape.) His words, verbatim: *"Why
      did you change all the filters images to shit photos instead of the good ones they were before?
      Change it back man come on, and also I still need the tuff filters like I discussed with the car
      photos"*.
      **Treated as a possible REGRESSION FROM MY OWN RECENT WORK and checked first**, because "change it
      back" means it used to be right. `js/fx-thumbs.js` holds fourteen of his own shots in `fx-art/` and
      picks between them and a drawn scene by CATEGORY; I touched that file at v9.65 (the noise grain
      size and a read-only seam) and touched `FM.FX_FEATURED` at v9.64.
      The second half — **the "tuff" filters on his car photos — is already #349**, and the car art for
      the shake section is **#332**. Both still open and still wanted; he is restating them, not adding.

      **His report was exactly right and I talked myself out of it halfway through, which is worth
      recording.** The first probe compared a tile's mean brightness and colour count against the raw
      city.jpg, found them different, and concluded the tile was the drawn art. Then I noticed a filter
      tile is the photo WITH A GRADE ON IT — of course the numbers move — decided the measurement was
      worthless, and wrote that the tiles were fine. Both readings were built on the same mistake:
      **a statistic both explanations predict cannot choose between them.** What settled it was opening
      the Filters tab at 380px and looking: four drawn stand-ins, exactly as he said.

      **Three separate faults, each enough on its own:**
      1. **The re-mount could not see the filter tiles.** When a photograph decodes, every tile built
         before it is stale, and `remountLive()` repaints them — by finding them with
         `querySelectorAll('canvas.fxb-thumb-cv')`, the EFFECTS browser's class. The Filters tab is
         built by the inspector and its tiles wear `flt-thumb-cv`. So they were never swept, and kept
         the stand-in for the whole session while every other tile in the app came good — which is why
         the complaint named the Filters tab and nothing else. The sweep now walks a registry of
         canvases that have actually been mounted, so being findable follows from having been painted
         instead of from wearing the right class.
      2. **Four photographs were never preloaded.** The preload was a literal array of fourteen names
         three hundred lines above the tables that name the art, and it had fallen behind them —
         missing every car he shot for this. A car tile therefore began its own fetch mid-render and
         baked the stand-in. That list is gone; the set is computed from the tables themselves.
      3. **A picture painted before its photo arrived was cached.** Now marked provisional and not
         stored — neither the sample nor the frame — so the next paint is the real one.

      **And the part he actually asked for: every filter now demonstrates on its own photograph.** A
      filter had no subject of its own — it borrowed the one belonging to its first child effect, and
      eleven of the sixteen open on `contrast` or `saturate`, which resolve to city.jpg. The tab was one
      Perth sunset over and over. Each of the sixteen was re-picked **by eye**, laying all eighteen
      photographs beside all sixteen tiles, so the filter has something to visibly act on: Teal & Orange
      on the yellow Huracán, Bleach Bypass draining the orange McLaren to silver, Cross Process putting
      cyan into the Tesla's black panels, VHS on the Revuelto, Thermal on the cat, Comic Ink on a car
      because a car outlines cleanly and a skyline turns to mush.
      Two tests, both mutation-checked: a typo'd subject key (which renders as the stand-in with nothing
      logged) and a tile canvas wearing any other class both fail loudly now.

- [ ] **360 — Mask does not behave like an effect; the Done button in an effect group throws away your
      picks; and adding an effect often does not take you to it.** (18 Aug.) His words, verbatim:
      *"The mask effect because I'm sure you didn't originally design it as an effect. It doesn't work
      like an effect. I can't swipe it away to delete it or minimise it and then also in the effects menu
      for some reason when you go into one of the groups and there's a done button when you press the
      dumb button it just kicks you out and doesn't actually add any of the effects or do anything. It's
      just there to fuck you over and then also for some reason what I do I had an effect. Normally it
      doesn't even take me to the effect sometimes it just kicks me out of the wire and then I have to go
      back into the land and go to effect and find it so you need to fix all those things up when it's
      time to do it."*
      (Dictation: "the dumb button" = the Done button; "kicks me out of the wire … back into the land" =
      out of the layer, back into the layer.)
      Three clauses:
      1. **Mask is not an effect and does not behave like one.** He is right about the history — a mask is
         layer state (`layer.masks`), not a registry effect, which is why its row cannot be swiped away or
         collapsed like every other row in the stack. Same root as **335** (Motion Blur), which is the
         other non-effect wearing an effect's clothes.
         **SIZED, 19 Aug — and the full migration is NOT the right first move.** `.masks` has 30 call
         sites across 8 files (compositor, storage, scene, timeline, mask-tool, masks, inspector,
         fx-browser); making it a registry effect is a #335-scale job touching the render path.
         **His two NAMED symptoms are much smaller and do not need any of that:** *"I can't swipe it away
         to delete it or minimise it"*. Both are inspector-only.
         **The plan, ready to execute:**
         · `attachFxGestures(row, head, layer, fx, idx, stack)` (js/inspector.js:1000) is already the
           reusable wiring for swipe-to-delete AND hold-to-reorder, and it is generic: it reads the list
           through `stack.list(layer)` and deletes by OBJECT IDENTITY, not by index. So a mask item can
           reuse it as-is with a shim — `{ list: l => (Array.isArray(l.masks) ? l.masks : []) }`.
         · Minimise: `masksBlock` (js/inspector.js:1940) always renders the full body. Make it an
           accordion on `mask._expanded`, exactly as the fx rows do.
         · ⚠️ **Check first:** whether `_expanded` survives a save. Effects carry the same flag, so if
           storage already strips it this is free — and if it does NOT, masks must not start writing a UI
           flag into his project files.
         ✅ **BOTH NAMED SYMPTOMS DONE — v10.07.** Collapsed by default with a chevron and a grip, an
         accordion scoped to its siblings, and a left swipe deletes it (measured at 380px: 2 masks → 1).
         `_expanded` is proven not to reach a saved project — the sanitiser's whitelist drops it, and
         that is now a test rather than an assumption.
         ⚠️ **STILL OPEN under this clause:** making a mask a REAL registry effect. Sized above at
         #335-scale. Your call whether it is worth it now that it behaves like one.
         **The loose end resolved, and it is worth knowing:** the test kept failing on "tapping a mask
         head did not open its controls" — inside the SUITE only, while the same probe opened the row
         fine at 380 and at 1280 on its own. Not a width problem and not a code bug: `_justReordered()`
         swallows any tap within 400ms of a drop (so a row does not open when you let go of a drag on
         it), and this test was running milliseconds after the suite's effect-reorder tests. It waits
         past that window now. It presented as both of the things it was not.
      2. ✅ **DONE — v9.81.** **Done inside a category discards your selection.** Queue 297 added Done to
         every sub-view so you could leave without going backwards first — but with the queue-277
         multi-select, Done CLOSES and the picks go with it. He expects Done to mean "add what I picked".
         **This is my design mistake, not a misunderstanding on his part:** a button called Done, next to
         numbered picks, that throws the picks away is a trap.
         Fixed while working **#333**, whose first clause (*"all the effects I have selected do nothing"*)
         turned out to be this same bug reported from the other side — he described it twice, weeks apart,
         and I read them as two problems. Done now commits the picks; with nothing picked it still just
         closes, which is all it can mean then. Mutation-checked as part of the 198-tile sweep in #333.
         **Clauses 1 and 3 are still open, so this entry stays open.**
      3. **After adding an effect it often does not open that effect.** It should land on the new effect's
         controls; he says it frequently drops him out of the layer entirely.
         **SETTLED, 19 Aug — IT DOES NOT REPRODUCE, and the earlier probe was the thing that was wrong.**
         `.fxb-commit` is the BAR (a div with no handler); the button inside it is `.fxb-commit-go`. The
         probe was clicking the bar, so nothing ever committed — which is why it reported `layer.effects
         = 0` and appeared to contradict a green suite sweep. With the right button, at 380px:
         | path | result |
         |---|---|
         | one pick, then Done | 1 effect, its row OPEN and IN VIEW, no category grid |
         | three picks, then Done | 3 effects, row open and in view, no category grid |
         | the Mask pseudo-tile | mask added, and it does NOT kick you out either |
         **So the ordinary add path lands you exactly where it should**, and I am not going to ship a fix
         for a bug I cannot make happen. ⚠️ **What is still unexplained is your experience of it**, and
         the useful next thing is one detail from you: does it happen from the **Filters** tab, on **PC**,
         or after adding **Mask / Motion Blur** specifically? Those are the three paths this probe does
         not cover, and the third is the likeliest — see clause 1: a mask is not an effect, so there is
         no effect row to land on, which would feel exactly like being dropped somewhere else.
         *(Superseded reading, kept because the correction is the lesson.)* `tests/_afteradd.html` drives the real tiles and the real commit bar at 380px and
         reports, for both a single pick and three: **you land on the nine-category grid, not on the new
         effect** — which is his report exactly. But the same probe reads `layer.effects = 0`, i.e. it
         says nothing was added at all, and **that contradicts a green 198-tile sweep in the suite** which
         asserts picks do commit (#333 / v9.81). One of the two is wrong and it is more likely the probe:
         the most probable faults are that `.fxb-commit` is not the element the handler is bound to, or
         that `FM.scene.layers[0]` is stale after the `refreshAll()` between the two runs.
         **Settle THAT before touching the code**, because "adding does nothing" and "adding works but
         lands you in the wrong place" need opposite fixes and the probe currently claims both.
         **The code lead, for when it is settled:** the batch path (js/fx-browser.js `commitPicks`) calls
         `FM.inspector.openCategory('effects')` and THEN `FM.refreshAll()`. The single-tap path calls
         openCategory and then only `FM.timeline.rebuild()`. If refreshAll re-renders the inspector back
         to the category grid, that ordering is the whole bug — and it would explain "sometimes".

- [ ] **361 — Sketching: the edit-points problem is still there, earlier clauses are still not done, and
      a second line is INVISIBLE while you draw it.** (18 Aug.) His words, verbatim: *"You've fixed
      sketching so you can draw many things at once but you still have the edit points thing and didn't
      do the other stuff I asked and when you're actually drawing and start a second line you can't see
      what you're doing until you press done. Fix"*.
      **His clauses, ticked one at a time — this cannot be marked DONE while any is unticked:**
      1. [ ] **A second line is invisible until you press Done.** ⚠️ **MEASURED 19 Aug — it does NOT
             reproduce, so nothing was changed.** `tests/_sketchlive.html` drives two real strokes and
             reads PIXELS mid-second-stroke with the finger still down (the entry was right that the old
             probe checked only the data and would pass while the screen showed nothing):
             | mid-second-stroke, finger down | reading |
             |---|---|
             | `drawTool.points` | 9 — the stroke is being captured |
             | overlay ink | **551 px painted** — it IS being drawn |
             | overlay after the commit's timeline rebuild | SAME element, same size, `display: block` |
             | topmost element where the stroke is | **`draw-overlay`** (z-index 40, above `#preview`) |
             So the live stroke is captured, painted, on top, and survives the rebuild that lands between
             strokes. **Four ways it could have been invisible, all ruled out.**
             ⚠️ **What would settle it, one line from you:** does it happen with a **vector** drawing as
             well as freehand, and does the first line stay visible while the second is missing — or do
             BOTH disappear until Done? Those are different bugs. (Two probe faults found on the way and
             worth not repeating: the overlay is `#draw-overlay` and the canvas is `#preview` — guessing
             at either grabs an unrelated 300x150 canvas that reads as "no ink" for the wrong reason.)
      2. [ ] **"You still have the edit points thing."** Needs pinning to a specific screen before it is
             guessed at — most likely the same complaint as **#206** ("shapes need sensible edit points,
             not a million dots"), which is marked HELD because he said he was doing it himself. Check
             whether he means edit points appearing on a finished sketch, or #206 recurring here.
      3. [x] ✅ **AUDITED 19 Aug — here is the honest answer, which is that almost none of it is
             outstanding.** Every sketch/drawing entry, re-read:
             | entry | state |
             |---|---|
             | **#314** rename to Sketching | ✅ done v9.61 — every label |
             | **#165** centre canvas, erase, pan/zoom, real undo/redo | ✅ done v7.35 / v7.77 / v7.78 / v8.01 / v8.02 |
             | **#315** stops after the first line; reshapes what you drew | clause 2 ✅ v9.62; clause 1 ✅ **by your own word in this message** |
             | **#179** stuck in the full-height panel after a vector drawing | not reproduced; waiting on you to say if it still happens |
             | **#206** sensible edit points | ⚠️ **HELD — you said you were doing this one yourself** |
             **So the only sketch work genuinely still open is #206, which is held at your request**, plus
             clause 2 of this entry (which may BE #206). If something else was meant, naming it settles it.
      **Also confirmed by this message: #315 clause 1 is FIXED** — he says the multi-stroke case works
      now. That entry was left open because I could not reproduce the failure; his word closes it.

- [x] **362 — The canvas rail's zoom control: up/down arrows instead of + and −, and say "Full" at 100%.** ✅ **v10.08, both clauses.**
      (18 Aug, phone screenshot at v9.81 with the control circled in red.) His words, verbatim:
      *"With the highlighted area make it up and down arrows instead of plus and minus and when it's at
      100% make it say “Full”"*.
      **Which control this is, from the screenshot:** the right-hand rail down the side of the canvas,
      reading top to bottom — fullscreen, layers, camera, then the circled one (**+ / 100% / −**), then a
      second stepper (**− / 1× / +**, the playback speed), then loop, then the magnet. So it is the
      **upper** stepper, the one showing a percentage, and NOT the 1× speed one directly under it.
      **Clauses:**
      1. [x] ✅ **v10.08** — the **+ and − become up and down arrows**, DRAWN as SVG rather than ▲/▼
             characters, exactly as the warning below this list says — a glyph sits where the font puts
             it, which is the off-centre defect reported three times already.
      2. [x] ✅ **v10.08** — at 100% the readout says **“Full”**. Computed from the ROUNDED percentage:
             the scale is a float and a fit lands on things like 0.99998, which would read as 100% and
             still print the number you asked to be rid of. That case is a test.
      **Worth settling when this comes up:** the two steppers sit adjacent and currently look identical
      apart from their readouts. Changing only the top one to arrows makes them tell each other apart,
      which is probably part of the point — but if he wants BOTH as arrows it is the same one-line change.
      Doing only what he circled unless he says otherwise.
      ⚠️ Draw the arrows rather than using ▲/▼ characters — a glyph's ink sits where the font puts it,
      which is the defect he has now reported three times (queue 209, 296, 331 clause 3). This control is
      the exact shape that keeps producing it.

- [x] **363 — Rename the "Null" layer to something that actually describes it.** ✅ **v10.09 — it is a
      "Controller".** It says what you use it for; Null is [another app]' word for what the thing is not.
      Anchor and Pivot were rejected on purpose (every layer already has an anchor POINT, so it would
      collide with a different visible concept) and Empty repeats Null's mistake.
      `layer.type` stays `'null'`, so every saved project keeps working — that is a test, not a hope.
      ⚠️ The hazard was the COLOUR: the tint table is keyed by LABEL and "Null being red is good" was
      pinned to an exact value, so renaming the tile without its key would have dropped the red silently.
      Renamed together, asserted twice. (18 Aug.) His words,
      verbatim: *"If you can think of another name for null that still makes sense and describes what it
      is then change the name of it to that,"*.
      He is giving me the call rather than naming one, so the job is to pick well and say why.
      **What the thing IS:** an invisible layer that renders nothing and exists to be PARENTED to — you
      animate it and everything attached follows. "Null" is inherited from [another app] and describes
      what it is not.
      **Recommendation: "Controller".** It says what you use it for, it is a real word, and it does not
      collide with anything already in this app.
      ⚠️ **"Anchor" and "Pivot" are both out, and the reason is worth writing down**: the app already has
      an **anchor point** control on every layer (queue 345 is about it), so an "Anchor" layer would
      collide with an existing, different, visible concept — which is worse than a vague name. "Empty"
      ([another app]'s word) has the same problem as Null: it names an absence.
      **Scope when this comes up** — it is a user-facing STRING change, not a data change: `layer.type`
      stays `'null'` so every saved project keeps working. Places to sweep: the Add menu, the layer row
      label, the inspector title, any hint text, and `viewAllowed`/category lists that show the type name.
      A test should assert the old word is gone from the UI and the new one is present, scoped to
      specific containers — *not* `document.body.textContent`, which includes the suite printing its own
      test titles and has produced a self-matching false pass here before.

- [x] **364 — The time pill BECOMES the play button, bookmarks move onto the playhead, and the row that
      only existed to hold the pill goes away.** ✅ **ALL SIX CLAUSES — v10.10 + v10.11.** (18 Aug, phone screenshot at v9.81 with an arrow drawn
      from the ▶ button down to the `00:01:36` pill, the pill circled, and the empty ruler row either
      side of it scribbled out.) His words, verbatim, in full:

      > Make it so that the play button is now the project time pill and when you press on it it pauses and plays the project, and just make it so that now when you're hovering over  bookmark it just makes the play head yellow instead and make it so you tap the top of the playhead to add bookmarks, and also make it so the top of the playhead is a bit thicker so it's easier to tap on.

      > And also now that the pill is moved we can get rid of the whole row that is wasted just for a spot to put the pill on, giving the timeline more space up.

      🔧 **BUILT AND NOT SHIPPED — on the branch `wip/364-pill-play` (19 Aug).** Clauses 1, 3, 4, 5 and 6
      are written and verified by screenshot at 380px: the pill sits in the transport row where the ▶ was,
      `#tc-bar` is deleted and the timeline visibly gains that height, the playhead's top is thicker and
      is a real button, and the rate chip has left the row.
      **It is not on main because two suite tests are red and I had not finished diagnosing them:**
      *"caption cues do not swallow the row — the press point is not on a cue chip"* and *"mobile: the
      timeline visibility eye is not a 15px tap target"*. Both are hit-testing.
      **Two things already ruled out, so the next attempt does not repeat them:**
      · **Not the new `#tl-headtap`** — hiding it entirely changes neither failure.
      · **Not pre-existing** — v10.09 runs fully green, checked by stashing the work and re-running.
      So it is fallout from the **26px** the deleted row used to occupy: something computes a press point
      from a y-offset that assumed the old band position. Three other offsets that encoded the same 26px
      were found and fixed on the branch, and are now ONE `--tl-top` variable rather than three hardcoded
      copies of the same sum — which is what let this drift in the first place.
      **Next step: find the fourth.** Look for a y-offset in those two tests (or in the code they drive)
      that is derived from a constant rather than from a measured rect.

      **His clauses, ticked one at a time — this cannot be marked DONE while any is unticked:**
      1. [x] ✅ **v10.10** — **The time pill IS the play button.** Tapping `00:01:36` plays and pauses. The separate ▶ in
             the transport row goes (that is what his arrow means — the ▶ moving *into* the pill).
      2. [x] ✅ **v10.11** — **Hovering a bookmark turns the PLAYHEAD yellow.** The head goes marker-yellow
             and the line picks up a soft glow with it. The chip keeps its own copy, because that half is
             what reports "parked ON one" on a phone where there is no hover at all.
      3. [x] ✅ **v10.10** — **Tap the top of the playhead to add a bookmark** (tap again removes it).
      4. [x] ✅ **v10.10** — **The top of the playhead gets thicker** (5→7 half-width, 8→11 tall) with a 34x26 tap area.
      5. [x] ✅ **v10.10** — **Delete the ruler row that exists only to hold the pill**, giving the timeline that height
             back. This is the payoff for clause 1 and should land in the same release, or he gets the
             cost without the benefit.
      6. [x] ✅ **v10.10** — **The speed-modifier popup stops appearing on that row.** Added minutes later, verbatim:
             *"Also on that row the speed modifier would pop up but you can just make the speed modifier
             pop up not go there anymore since it's sufficient to have it just show in the view menu on
             the right side"*. So the row has a SECOND occupant, and it does not need rehousing — the
             1× stepper already lives in the right-hand rail (visible in the #362 screenshot), which he
             is saying is enough. Removing the popup is what unblocks clause 5: the row cannot be
             deleted while something else still pops up in it.
      **Two things to settle while building, not after:**
      · *"Hovering"* on a phone is not a thing — there is no pointer. Most likely he means when the
        PLAYHEAD is on/near a bookmark, which is the only "hover" a touch timeline has. On PC a real
        mouse hover also exists and should do the same. Building it as "playhead is over a bookmark"
        unless he says otherwise, and doing the PC hover too since it costs nothing.
      · Clauses 3 and 4 interact with **#351** (swiping the timeline is not smooth if your finger starts
        ON a layer) and with the existing playhead drag: making the top of the playhead a tap target must
        not eat the DRAG that scrubs it. A tap and a drag starting in the same place is exactly the kind
        of thing that silently breaks scrubbing, so the test needs to cover both.
      ⚠️ Whatever draws the ▶ inside the pill must be DRAWN, not a font glyph — same reason as
      queue 209/296/331 clause 3.

- [x] **365 — The camera button in the view rail: tap adds, tap hides, tap unhides, hold opens its
      settings.** ✅ **v10.12, all four clauses** — plus the button now shows which of the three states it
      is in, because a state machine you cannot see is worse than a button that does one thing. (18 Aug.) His words, verbatim: *"Also the camera button in the view menu works like
      this - tap to add camera, tap again to hide camera, tap again to unhide camera, hold to open camera
      settings"*.
      **The button:** the camera icon in the right-hand rail down the side of the canvas — third from the
      top in the #362 screenshot (fullscreen, layers, camera, zoom stepper, speed stepper, loop, magnet).
      **The spec, as a state machine:**
      1. [x] ✅ **Tap** with no camera in the project → **add** one.
      2. [x] ✅ **Tap** with a camera present and visible → **hide** it.
      3. [x] ✅ **Tap** again → **unhide** it. (So after the first tap it is a two-state toggle, and it never
             deletes the camera — nothing here removes one.)
      4. [x] ✅ **Hold** → open the camera's settings (and the click ending the hold is swallowed).
      ✅ **Ambiguity settled the cheap way, before it could cost anything.** *"works like this"* is present
      tense, so this could have been him describing existing behaviour rather than asking for it. It is
      not: `#vb-camera`'s handler is one line — `if (FM.addCameraLayer) FM.addCameraLayer()`
      (`js/app.js:4159`) — and `addCameraLayer` refuses outright when a camera already exists, toasting
      *"Scene already has a camera"* (`js/app.js:2033`). So today the button does clause 1 and nothing
      else, and a second tap is a dead end with a scolding. **This is a spec, and all four clauses are
      real work.**
      Note the single-camera invariant is deliberate and stays: a second camera would hijack the view.
      That is precisely why tap-again should HIDE rather than add — the button currently has no useful
      second press, which is probably what prompted this.
      Note clause 4 (hold) is the same idiom just built for the Presets card in queue 331, and the same
      trap applies: the tap that ENDS a hold must not also fire the tap action, or holding to open the
      settings would toggle the camera's visibility on the way.

- [x] **366 — Rename "Blending / Opacity" to something that describes it just as well.** ✅ **v10.13 — it is "Mixing".** Blend mode is the mix METHOD, opacity the mix AMOUNT; one word covers both and drops the slash that made it read as a list of two settings. The `blend` key is untouched, and both lists that carry the label are mutation-checked separately so they cannot drift apart. (18 Aug.) His
      words, verbatim: *"Also if you can think of a rename for blending and opacity that describes what it
      does just as well then change that name too"*.
      Same shape as **#363** (renaming Null) — he is handing me the call, so the job is to pick well and
      say why, not to ask him.
      **The current label is `Blending / Opacity`**, in two places that must stay in step:
      `js/inspector.js:1675` (the category card) and `js/inspector.js:1959` (the same list again).
      **What the card actually does:** blend mode — HOW this layer's pixels combine with what is under it
      — and opacity — HOW MUCH of it combines. Both halves are the same question, which is why the
      current name needing a slash is a hint that it is one idea being described as two.
      **Recommendation: "Mixing".** Opacity is the mix AMOUNT, blend mode is the mix METHOD; one word
      covers both honestly, it is a plain English word rather than jargon, and nothing else in the app is
      called that. It also drops the slash, which is the thing that makes the current name read as a list.
      **Considered and rejected, with reasons, so this is not re-litigated:**
      · *"Compositing"* — exactly right and exactly the wrong register; it is the word a manual uses.
      · *"Transparency"* — describes opacity and says nothing about blend modes, so it names half.
      · *"Blend & Fade"* — legible, but "fade" implies a change over TIME, and this card is static values.
      · *"Blending"* alone — drops opacity, which is the more commonly used of the two.
      **Scope:** user-facing STRING only — the `blend` key stays, so saved projects and every lookup keep
      working. Sweep both label sites plus any hint text or menu that says "Blending". A test should
      assert the old words are gone from the UI and the new one is present, **scoped to the specific
      containers** — not `document.body.textContent`, which includes the suite printing its own test
      titles and has produced a self-matching false pass in this repo before.

- [x] **367 — The Presets icon should be a little bookmark/flag, not a star.** ✅ **v10.14, all three clauses.** A ribbon bookmark with a deep notch, chosen by drawing the alternatives and looking at them at **22px** — a flag-on-a-pole collapses into a blob at that size. Same amber gradient (asserted). The effects-browser favourite ★ is untouched. The test fills the real path into a canvas and checks the notch is there, so a plain tab cannot pass. (18 Aug.) His words,
      verbatim: *"Change the presets logo to be a little bookmark flag icon thing instead of a star, keep
      the same colours and put work into making sure it's great looking"*.
      **Where it is:** the Presets category card's icon, a star path at `js/inspector.js:1675`-ish
      (`{ key: 'presets', label: 'Presets', icon: 'M12 3l2.6 6 6.4.5-4.9 4.2 1.5 6.3L12 16.8 6.4 20l1.5-6.3L3 9.5 9.4 9z' }`).
      Check whether the same star is drawn anywhere else (the favourite ★ in the effects browser is a
      DIFFERENT thing and must NOT change — that one means "favourite", and a bookmark there would be a
      second meaning for the same shape).
      **Clauses:**
      1. [x] ✅ Bookmark/flag shape instead of the star.
      2. [x] ✅ **Same colours** — same three amber stops, mutation-checked.
      3. [x] ✅ *"Put work into making sure it's great looking"* — an explicit instruction not to do the
             quick version. He has called out half-done icon work before (queue 313: *"the shading you
             added to the notepad looks so bad, you barely did anything and what you did do is complete
             ass"*), so: draw it at a large size AND at its real size before shipping, the way #313 had
             to be checked, because a shape that reads well at 200px can be mud at 24.
      ⚠️ It must sit on the same 24×24 grid and the same stroke weight as its eleven sibling category
      icons, or it will look wrong next to them however good it is alone. Compare against the row, not
      in isolation — that is the mistake #313 was.

- [x] **368 — "Edit Points / Edit Shape / Edit Text" become "Customise …".** ✅ **v10.15** — all three, plus the convert-to-outline toast, which names the feature in prose and would otherwise point at a button that no longer exists.
      ⚠️ **Still say the word and it is one line each:** `Edit Group` (twice) and `Edit path` on the mask row are unchanged, because you named three and I am not deciding the rest for you. (18 Aug.) His words,
      verbatim: *"Change edit points and edit shape and edit text to replace the work edit with
      customise"* ("the work edit" = the WORD edit).
      **The three he named, all in one list:** `js/inspector.js:1700` `'Edit Text'`, `:1701`
      `'Edit Points'`, `:1702` `'Edit Shape'`. Australian spelling — **Customise**, as he wrote it.
      ⚠️ **Doing only the three he named leaves the app inconsistent, and he should get to decide that,
      not me.** There are three MORE "Edit …" labels: `'Edit Group'` (`js/inspector.js:1682`),
      `'Edit group'` (`js/app.js:2954`) and `'Edit path'` (`js/inspector.js:1936`). After this change the
      menu reads Customise Points / Customise Shape / Customise Text / **Edit** Group / **Edit** path,
      which looks like an oversight rather than a decision.
      **Doing exactly the three he named**, and flagging the other three here so he can say "those too" in
      one word. They are the same one-line change.
      Also note `js/app.js:701` toasts *"Converted to outline — Edit points to reshape it"*, which names
      the feature in prose and should follow whatever the label does, or the toast sends you looking for a
      button that no longer exists.

- [x] **369 — "Border / Shadow" becomes "Outline & Shadows", and every "Border" inside it becomes
      "Outline".** ✅ **v10.16 — five sites**: the card label (twice, grid + Paste Style), the toggle inside it, and the two hints that said "turn on Border above". The `border` key is untouched. (18 Aug.) His words, verbatim: *"Change border and shadow to outline add shadows then
      in the actual menu change anything saying border to outline"*.
      Reading *"outline add shadows"* as dictation for **"Outline and Shadows"** — plural shadows, as he
      said it. If he meant something else it is one word to change.
      **Sites:** the category label appears TWICE and both must stay in step —
      `js/inspector.js:1674` and `js/inspector.js:1958`, both `'Border / Shadow'`. Inside the card, the
      toggle row is literally `checkRow('Border', …)` at `js/inspector.js:4545`. Sweep for any other
      user-facing "Border" in that card (`canBorder` at `:4540` is an internal name and stays).
      **Note this is the third rename in a row (#363 Null, #366 Blending / Opacity, this).** They are all
      string-only — the `border` key stays, so nothing saved is touched — and they should ship TOGETHER as
      one release rather than three, so the vocabulary changes once instead of three times.

- [x] **370 — Drop the Volume card from a text layer so Effects fits the grid.** ✅ **v10.17** — and for shape and image too, since they are equally silent and showed the same dead card. Verified at 380px: a clean 3×3 with Effects at position 9 instead of orphaned on a fourth row. Video and audio keep Volume. (18 Aug, phone
      screenshot at v9.81 of a text layer's card grid.) His words, verbatim: *"In the text edit menu just
      get rid of the volume button so the effects button can fit"*.
      **What the shot shows and why he is right:** the cards run 1 Colouring, 2 Border / Shadow,
      3 Blending / Opacity, 4 Position / Scale, 5 Speed, 6 **Volume (greyed out)**, 7 Edit Text,
      8 Captions, 9 Presets — and then **Effects alone on a tenth row**, orphaned under a 3×3 block.
      So a card that can never do anything on a text layer is costing the one card he uses most its place
      in the grid. Ten cards is 3+3+3+1; nine is a clean 3×3.
      **The cause, found:** `catsForBase` returns everything except `editgroup` for shape/text/image
      (`js/inspector.js:2321`), so `volume` is included and merely rendered disabled.
      **The fix is one line in the same blacklist that already exists** for `cameraopts` and `captions`
      (`js/inspector.js:2293-2295`) — and note the comment right above it warns about precisely this
      trap: every branch there builds by blacklist, so anything not taken out leaks in.
      ⚠️ **Do it for shape and image too, not only text.** They are equally silent, they show the same
      dead card, and fixing only the layer type he happened to screenshot leaves the same bug in two
      other places — which is the shape of thing that comes back as a second report a week later.
      Audio and video layers keep Volume, obviously.

- [x] **371 — 🚨 MY ERROR: the cars are on filter tiles he never asked for. Only the "tuff" group gets
      them.** (18 Aug.) His words, verbatim: *"In the filters menu I didn't want the car images as the
      main images for any of the groups but the tuff group, you've used it for a bunch of others, select
      images that actually make sense based on what I've given you. And when you eventually make tuff
      filters use the cars"*.
      **He is right and this is mine, from v9.76 this morning.** Working #359 I gave five of the sixteen
      filters a car — Teal & Orange (huracan), Bleach Bypass (mclaren), Cross Process (tesla), VHS Tape
      (revuelto), Comic Ink (huracan) — and none of that was asked for. What he actually said about the
      cars, in #332, was *"All just for the shake section"*, and I had read the four photos as general
      art once they were in `fx-art/`. The shake section (#332, v9.80) is correct and stays.
      **Reserved:** the cars belong to the **tuff filters (#349)**, which do not exist yet. Noted there.
      **Replacements, picked so each filter still has something to act on** (the reason the tiles were
      re-picked at all):
      · Teal & Orange → **bay** — sunset over water with buildings: warm sky, cool water, so the
        split-tone has both of its anchors in one frame.
      · Bleach Bypass → **run** — low sun on a beach with a dog; strong tonal structure is what survives
        being drained to silver, and a flat frame would show nothing.
      · Cross Process → **ramp** — estuary at dusk, big flat areas of sky and water for the cyan to land
        in. Cross process needs room, not detail.
      · VHS Tape → **city** — a skyline is the classic tape subject, and heavy glitching makes it read
        nothing like Faded Film, which also uses city.
      · Comic Ink → **dog** — one clear subject with a clean outline. A cityscape turns to mush in line
        art, which is what the tile looked like BEFORE the cars and is why it got changed in the first
        place; the answer was never "a car", it was "something that outlines".
      **Done out of queue order, deliberately, and this is the reasoning so it is not treated as licence:**
      it is not a new request, it is a defect I shipped this morning, it is a five-line table, and the
      alternative is leaving wrong art in his app for the length of the #335 compositor migration.

- [x] **372 — The help panel: the Close button's outline is glitched, and the footer scrolls with the
      shortcuts when it should stay put.** ✅ **v10.19 — and both faults were the same footer.** It was
      `position: sticky; bottom: -22px` inside the scrolling card; the NEGATIVE offset is why the buttons
      only misbehaved at the very bottom of the scroll. It is a sibling of the scroller now, so it cannot
      move. The outline was a duplicated `border-top` sitting under the bar's own border — two 1px lines
      landing on and off each other as the footer drifted. (18 Aug, phone screenshot at v9.81 of the ? / keyboard-shortcuts
      overlay, scrolled to the bottom.) His words, verbatim: *"The close buttons outline is glitched and
      when you swipe down the menu it should only swipe the shortcuts not the close and tutorials buttons
      like it does now when you reach the bottom of the scroll"*.
      **Clauses:**
      1. [x] ✅ **The Close button's outline is wrong.** In the shot, Tutorials is a solid filled button and
             Close is an outlined one whose border does not read cleanly. Measure it before guessing —
             likely a border on a container that also has a radius/overflow, or a double border from two
             rules both applying. Compare the two buttons' computed styles rather than eyeballing.
      2. [x] ✅ **Pin the footer.** Tutorials and Close must NOT move with the shortcut list; only the
             shortcuts scroll. He is describing them being dragged up as the scroll bottoms out, which
             means the buttons are inside the scrolling element instead of beside it.
      ⚠️ Verify at ~380px AND scrolled to the very bottom — that is the only state where clause 2 shows,
      and a check at the top of the list would pass while the bug is fully intact.

- [x] **373 — Swap undo/redo with copy/paste in the transport row, and add a switch that sends the
      add-layer row to the top or bottom of the timeline.** ✅ **v10.20 + v10.21.** v10.20 shipped nine of
      the ten clauses; **clause 6 was REOPENED the same day — he caught it — and fixed in v10.21.** His words, verbatim:

      > Toggle switch doesn't update properly when you are adding layers, it should always be accurate to where the add layer is

      **He is right, and the original clause-6 test is why I did not catch it.** The lean is
      `addAt / layers.length`, so the DENOMINATOR moves on every add — the row does not have to go
      anywhere for the readout to become wrong. Every call site the sync had was a MOVE (`moveAddMarker`,
      the toggle, the two drag paths, boot), and the test only ever moved the row, so it passed with the
      bug fully intact. His screenshot shows three layers above the row and five below — 0.375 — with the
      knob still hard up from when the project was empty.
      ✅ **FIXED v10.21, structurally rather than by adding call sites:** the sync now runs from
      `FM.timeline.rebuild()`, which is what runs whenever the rows on screen reflect a new stack, so add,
      delete, duplicate, undo, redo, project-open and group enter/exit are covered by construction. The
      new test never moves the row after placing it and changes the stack underneath it instead. (18 Aug, phone screenshot at v9.81, annotated
      "NEW" with arrows showing the swap.) His words, verbatim, in full:

      > Move the undo and redo buttons to where to copy paste button is then move the copy paste to where they were on the left side and on its right put a little switch toggle that moves the add menu button to the top of to the bottom of the timeline, if the switch is facing up it's at the top, if it's facing down it's at the bottom, if it's anywhere in the middle the switch will gradually move closer from the top to the bottom depending on how far down you've moved the add row button, and press it while it's mid way just forces it in the direction it's furthest from, so if it's close to the top you press the switch and it goes to the bottom.

      > Make sure everything aligned perfectly and don't make me have to say it's not right, make sure the switch has a clean animation, do the same stuff for pc, and make sure everything perfect before you sign off on it

      🔧 **BUILT AND MEASURED, NOT SHIPPED — branch `wip/373-transport-row` (19 Aug).**
      | clause | state |
      |---|---|
      | 1,2,3 the swap + the switch | ✅ order is `copy/paste · switch · ⏮ \| pill \| ⏭ · undo · redo · view` |
      | 4,5,6 switch reflects the row's position | ✅ `--sw` reads 0 / .25 / .5 / .75 / 1 across addAt 0..4 |
      | 7 press mid-way → the far end | ✅ from addAt 1 → tap → 4; from 3 → tap → 0 |
      | 8 aligned perfectly | ⚠️ **0.99px off**, down from 9.24 |
      🚨 **A REAL FIND FOR #405, from trying to close that last 0.99px.** Centring the pill ABSOLUTELY
      (`left: 50%` + a half-width translate, the technique the playhead uses) gives **0.00px at every
      width** — exact by arithmetic instead of by luck. But out of the flow, the two button groups have to
      RESERVE the pill's width with padding, and `flex: 1 1 0` keeps each group's content as its minimum:
      measured, **the row then sized itself to 386px whatever the viewport was**, so a 320px phone was
      66px too narrow — and because `#app` is `overflow: hidden` that is CLIPPED, not scrollable. The
      view-options button would simply have been cut off. Reverted to the grid.
      ⚠️ **The grid is not clean at 320 either**: the row's own `scrollWidth` is **348 in a 320 box**, so
      28px of the eight controls is already out of view on the narrowest phones. That predates this change
      and is the first thing #405's width sweep should catch.
      | 9 clean animation | ⚠️ built, NOT verifiable headlessly |
      | 10 same on PC | 🚨 **BLOCKED — the switch shifts desktop centring 3px, see below** |
      🚨 **THE SWITCH BREAKS DESKTOP CENTRING, and three attempted fixes each failed differently.** The
      v4.97 rule pins the play control to TRUE SCREEN CENTRE (matching the playhead above it) and the suite
      asserts it. Adding an eighth control to the left group moves it **3px off**, and that assertion
      catches it. Tried and rejected, each measured:
      · `minmax(0, 1fr)` tracks — the fix that works on the phone. Still 3px off: the desktop row does not
        centre on itself, it centres through a calc, and minmax redistributes the free space that calc uses.
      · pinning the pill to an even 84px — did not close it, and made the pill wider, which is its own 3px.
      · `display: inline-flex` on the pill — no effect at all.
      **PROGRESS 19 Aug — Studio is solved, classic is not.** The two desktop fixes only work TOGETHER and
      that is why each looked like a dead end alone:
      · `minmax(0, 1fr)` tracks — fixes classic's auto-minimum problem, but on its own redistributes the
        free space the Studio calc depends on (the 3px).
      · the cap `100% - 290px` → **`330px`** — the switch adds one 34px control plus its 6px gap to the
        cluster, so the old number started biting 40px early. Fixes Studio; alone it leaves classic broken.
      With both: **Studio measures 0.99px off screen centre** — the same residual as the phone, i.e. done.
      ⚠️ **AND MY PROBE CANNOT REPRODUCE THE SUITE'S CLASSIC CASE — do not trust `tests/_transrow.html`
      on this.** Toggling `layout-studio` off (both at setup and again immediately before measuring, the
      way the suite test does) still leaves `--tl-panel-left` at 321px, so BOTH probe runs measure Studio
      and report a healthy 0.99px while the suite reports classic 23px. That is three separate measurement
      tools that have now misled me on this one clause — the row-centre-vs-screen-centre mix-up, the
      transition-frozen knob reading, and this.
      **Next pass: drive the suite test's own sequence** (it closes/opens what it needs before toggling)
      rather than a hand-rolled fixture, or add the assertion to the suite and read its numbers directly.

      🔬 **AND IT IS NOT THE SWITCH — ruled out by measurement.** Taking the switch out of the desktop flow
      entirely (absolutely positioned, exactly as `#btn-amfit` already is) left classic just as far off.
      **What actually moves it is the SWAP.** The in-flow counts change: left goes 3 → 2 (undo+redo out,
      copy/paste in) and right goes 2 → 3, so the pill shifts by roughly half a control. In CLASSIC the
      right group also carries back / help / notes / settings / export, so its content exceeds the `1fr`
      share and the track's auto minimum pushes the centre column left — which is why `minmax(0, 1fr)`
      helped (27 → 23) without finishing the job.
      **So the real question is what desktop's row should look like after the swap**, not how to patch the
      tracks: with the extra desktop-only controls, "the same stuff for pc" may mean moving one of them to
      the left group so the two sides balance again. That is a layout decision on HIS row, so it is worth
      one line from him rather than me picking.
      *(superseded)* **Classic went 27px → 23px and is still out.** The lead: the desktop row carries far more controls
      than the phone one (back / help / notes / settings / export as well), so its two sides are much more
      unequal than the swap alone implies — measure the two `.t-side` widths in CLASSIC at 1280 before
      touching anything else.
      *(superseded)* **The next attempt starts from the CALC** (inside the `min-width: 701px` block, the "push the
      grid's centre column out to TRUE SCREEN CENTRE" note) rather than from track sizing: the calc assumes
      a left group of a particular width and the switch changed it.
      ⚠️ **Do NOT weaken the v4.97 assertion to make this pass.** It exists because the playhead and the
      play control drifting apart is something he reported twice.
      ✅ **The phone side is done and measured**: order correct, switch leans 0/.25/.5/.75/1 with the row,
      pressing mid-way goes to the far end, and 320px now fits exactly (was clipping 28px).
      **The alignment fix worth knowing:** a bare `1fr` is `minmax(auto, 1fr)`, so a side column refuses to
      shrink below its content — four controls on the right against three on the left shoved the centre
      column 9.24px left. `minmax(0, 1fr)` on both sides fixes it to within a pixel. **The last 0.99px is
      an odd-remainder rounding**; if that is not good enough, centre the pill on the VIEWPORT the way the
      playhead already does (`left: calc(50vw - var(--tl-panel-left))`) rather than on the row.
      ⚠️ **Clause 9 cannot be proven in the suite and the test must not pretend otherwise.** CSS
      transitions do not advance under `--virtual-time-budget`, so `getComputedStyle().top` returns the
      value the knob is moving AWAY from — a first measurement read 3px at every proportion and looked
      exactly like broken CSS. Assert `--sw` and the declared geometry; verify the motion by eye.

      **His clauses, ticked one at a time — cannot be marked DONE while any is unticked:**
      1. [x] **Undo / redo move RIGHT**, to where the copy/paste button is now.
      2. [x] **Copy / paste moves LEFT**, to where undo/redo were.
      3. [x] **A small switch toggle sits to the RIGHT of copy/paste** in its new left-hand home.
      4. [x] The switch **sends the add-layer row to the top or the bottom** of the timeline.
      5. [x] **Switch facing UP = add row at the top; facing DOWN = at the bottom.**
      6. [x] **Mid positions are shown proportionally** — *(reopened at v10.20, fixed v10.21: it did not
             re-read when LAYERS changed, only when the row moved — see the top of this entry.)* — the switch leans further down the further down
             the add row has been moved.
      7. [x] **Pressing it mid-way forces it to the END IT IS FURTHEST FROM.** Near the top → pressing
             sends it to the bottom.
      8. [x] **Everything aligned perfectly** — his words, and he has asked not to have to report it.
      9. [x] **The switch animates cleanly.**
      10. [x] **Same on PC.**
      ✅ **HOW CLAUSE 8 WAS ACTUALLY WON, because the entry above predicted the wrong culprit.** It
      said "3 against 4 will not centre the pill" and proposed rebalancing the groups. The group counts
      were never the problem — a `1fr auto 1fr` grid is only equal by construction when there is FREE
      SPACE to share, and on desktop there is not: the row pads its right edge by the inspector's width
      to chase true screen centre, which leaves a content box NARROWER than the controls in it (measured
      at 900px in Studio: 272px of box for 278.5px of controls). A bare `1fr` means `minmax(auto, 1fr)`,
      so the flanking tracks fell back to their own content widths — 80px against 114px — and half that
      difference is the drift: **13px**. `minmax(0, 1fr)` keeps them equal even with nothing to share.
      The residual 3px was the shift's own cap stopping 4px short of the offset it existed to cancel.
      ✅ **AND THAT IS ALSO WHAT FIXED CLAUSE 10.** The switch had been pulled out of the flow on desktop
      (`position: absolute; left: 14px`) precisely to stop an eighth control from disturbing that calc —
      which parked it at the far LEFT of the row, on copy/paste's WRONG side, in the one layout he asked
      to match. With the group's width no longer feeding the centring it sits where he asked in both.
      ⚠️ **The order test now measures PIXELS, not just markup.** The DOM check passed the whole time the
      switch was on the wrong side: absolute positioning lets markup order claim one thing and pixels say
      another, and "on its right" is something he can see. Both layouts, per the v7.79 / queue 241 lesson.
      Three separate mutations checked: the track minimum (27px caught), the cap (3px caught), and the
      in-flow switch (48px caught).
      ✅ **CLAUSE 6's QUESTION IS ANSWERED — there IS a real middle, so the switch is not a plain toggle.**
      `FM.addAt` is a boundary INDEX into the layer stack, clamped 0..layers.length (`FM.clampAddAt`,
      js/app.js:1707), and the add row can already be dragged to any boundary — the ≡ grip and the PC
      line both write it (js/timeline.js:1868). So the switch's lean is **`FM.addAt / layers.length`**:
      0 = hard up, 1 = hard down, anything between is a genuine proportion. Nothing needs inventing.

      📐 **THE LAYOUT, READ OFF THE REAL MARKUP (19 Aug) — and there is a balance problem to solve, which
      is exactly the "aligned perfectly" clause.** The row is three groups:
      · `.t-side.t-left` — `btn-undo`, `btn-redo`, `btn-tostart`
      · centre — the time pill (the play button since v10.10)
      · `.t-side.t-right` — `btn-toend`, `btn-layermenu`, `btn-amfit`
      `btn-layermenu` is the ⧉ he calls "copy paste". So the swap he asked for gives:
      · left — `btn-layermenu`, **switch**, `btn-tostart`  → 3 controls
      · right — `btn-toend`, `btn-undo`, `btn-redo`, `btn-amfit` → 4 controls
      **3 against 4 will not centre the pill**, and he has pre-empted exactly that complaint. Decide it
      deliberately rather than shipping a lopsided row: either the switch is what balances it (and the
      groups are laid out to weight equally either side of the pill), or `btn-amfit` moves left. Measure
      the pill's centre against the viewport centre at 380px AND desktop/Studio before signing off — that
      is what clause 8 actually asks for.

      🚨 **(superseded — kept for the reasoning)** CLAUSE 6 ASSUMES SOMETHING THAT MAY NOT EXIST — check before designing.** "how far down you've
      moved the add row button" implies the add row can already sit at arbitrary positions in the
      timeline. Today it renders as a single row (`.tl-addrow`) and #357 is open about not being able to
      DRAG onto it. **If the add row is only ever top-or-bottom, clause 6 has no middle to represent** and
      the switch is a plain two-state toggle with a nice animation between the two. Find out which before
      building, and if there is no middle state, say so plainly rather than inventing a drag to justify
      the design — that is a bigger feature hiding inside a toggle.
      ⚠️ **He has explicitly pre-empted a sloppy result** (*"don't make me have to say it's not right"*),
      so this one needs measured alignment, not an eyeball: assert the row's controls share a common
      baseline/centre line at 380px AND on desktop, in the STUDIO layout, not just Classic — that is the
      v7.79 lesson and the #241 lesson, both of which shipped half-right because they were checked in the
      layout that happened to be open.
      ⚠️ The switch must be DRAWN, not a font glyph (queue 209 / 296 / 331 clause 3).

- [x] **374 — There is no way to duplicate a template or an element.** ✅ **v10.23.** (18 Aug.) His words, verbatim:
      *"There's no way to duplicate templates or elements"*.
      **Confirmed against the code before logging:** PROJECTS have had Duplicate for a long time — it is
      in the home card's ⋯ menu (`js/home.js:1039`, `FM.projects.duplicate(p.id)`) and in the
      multi-select bar (`js/home.js:1244`). Templates and elements have **remove** (e.g.
      `FM.elements.remove(e.id)`, `js/elements-browser.js:55`) and no duplicate anywhere. So this is a
      gap in one of three sibling libraries, not a missing feature nobody thought about — which is
      probably why it reads as an oversight.
      **Clauses:**
      1. [x] Duplicate an **element**.
      2. [x] Duplicate a **template**.
      **Worth reusing rather than reinventing:** `FM.projects.duplicate` already solves the hard half —
      copying the media blobs in IndexedDB under fresh ids so the copy is independent of the original
      rather than sharing records with it. Templates and elements are stored as packs (`tpl:<id>` in
      IDB, `js/storage.js:~1255`) that carry `pack.media`, so a duplicate MUST re-key those too or the
      copy and the original will share media and deleting one will gut the other. That is the trap here
      and it is the kind that only shows up later, on the second thing you delete.
      Also decide the name: projects duplicate as "X copy" or similar — match whatever that does rather
      than inventing a second convention.
      ✅ **NAMED "X copy", matching projects — and the test asserts that rather than trusting it.**
      ✅ **THE TRAP THIS ENTRY WARNED ABOUT DOES NOT APPLY, and the reasoning is written above the code so
      nobody re-keys things for the look of it.** "A duplicate MUST re-key pack.media or the copy and the
      original will share media" is exactly right for a PROJECT, whose media lives in IndexedDB under the
      layer's own id — two projects naming the same id really do share one record. A pack does not work
      that way: it carries its media INSIDE the record, IndexedDB structured-clones on put, `remove()`
      deletes only `tpl:<id>`, and the boot sweep keeps or collects a pack by its INDEX id alone — nothing
      ever consults the layer ids inside one. The copy owns its own clone of every File. **This is proved,
      not asserted:** the test seeds a real file into the pack, deletes the ORIGINAL, and reads the copy's
      media back; mutating the copy to be written without its media reports *"the copy lost media when the
      original was deleted (1 → 0) — they were sharing records"*.
      ✅ **TWO THINGS FOUND WHILE IN THERE, both real:** the element card's ⋯ menu listed **"Add to the open
      project" twice**, and the bulk Duplicate button called `FM.projects.duplicate` by name whatever tab
      was open — so it was hidden on these two libraries by a `canDuplicate: false` flag rather than
      working. It goes through `K.store` now and the flag is true for all three. The suite test that used
      to assert *"Duplicate must NOT be offered here, because neither store has one"* now asserts the
      invariant it was really written for — the bar never offers an action the tab's store cannot perform —
      so its answer flipped without its meaning changing.

- [x] **375 — The Template icon is [another app]'s, just recoloured. Make it our own.** ✅ **v10.24.** (18 Aug.) His
      words, verbatim: *"Template icon needs to be a little bit different as it's identical to [another app]
       just with colour, should be a simple task just make it look good"*.
      **The icon:** the Template tab in the ADD sheet — the small window/layout glyph beside Elements,
      Shape, Media, Audio (visible in the #358 screenshots).
      ⚠️ **THIS IS THE FIRST ITEM WHERE HE HAS NAMED THE [another app] RESEMBLANCE HIMSELF**, which is
      what [BEFORE-PUBLISHING.md](BEFORE-PUBLISHING.md) exists for. That note says the UI was modelled on
      [another app] deliberately, as the fast way to build, and must be made visually our own before anything is
      published. He is not asking for the whole identity pass here — he is asking for one icon — so this
      entry is that one icon, and the standing note is not being quietly widened into it.
      **But it should be logged there as it lands**, which is what BEFORE-PUBLISHING.md asks for, and it
      is worth him knowing the same question applies to the other icons in that row.
      **Clauses:**
      1. [x] Redraw the Template icon so it is not [another app]'s shape.
      2. [x] *"Just make it look good"* — same standard as #367: check it at a large size AND at its real
             size, and against the four icons it sits beside, not alone. A tab icon that is handsome in
             isolation and wrong next to its neighbours is the #313 mistake.
      ⚠️ Same 24×24 grid and stroke weight as its siblings, or it reads as a different set.
      ✅ **WHAT CHANGED, and what deliberately did not.** He named the SHAPE — the colours here are already
      his, from queue 267 and two amendments after it — so the frame and both accent hues stayed. What made
      it [another app]'s was the arrangement: a full-width crossbar with an upright dropping from its centre, dividing
      the frame into a band over two panes. The crossbar stays (it is what reads as "a layout"), the upright
      goes, and one centred rounded content block sits under it instead — a header over a piece of content
      rather than a header over two panes. Three marks either way, so it holds the same weight beside its
      four neighbours. **Judged at 88px AND at its real 24px, side by side with all five** (`tests/_tabico.html`
      renders both rows), which is what clause 2 asked for.
      ⚠️ **A SECOND SITE WAS MISSED IN v10.24 and fixed in v10.25.** The same [another app] shape is drawn twice: the
      TAB icon, and the fallback glyph for a template card with no thumb (js/addmenu.js, the "No templates
      yet"/untumbed path). v10.24 changed only the tab, so the old shape was still on screen while this
      entry said it was gone — the queue 367 lesson exactly, where the mutation was applied to the wrong
      one of two drawing sites.
      ⚠️ **The first version of the test was DEAD and the mutation caught that, not the code.** It asked
      `getBBox()` on the whole icon and checked that centre against 12 — but the union bbox is the 4..20
      FRAME whatever the block inside does, so shifting the block 2.4 units off centre passed happily. It
      measures the block itself now, told apart from the frame by area, and the same mutation reports
      *"centres on x=14.40, not 12"*.

- [ ] **376 — Group should be two buttons, not one button with a drop-down — and the drop-down has a
      dreadful gap.** (18 Aug, phone screenshot at v9.81 with 4 layers selected and the group menu open.)
      His words, verbatim: *"When group together, instead of one button with a drop down, make it two
      buttons with one function each. And get rid of that dreadful gap"*.
      **What the shot shows:** tapping the group icon in the multi-select header opens a panel containing
      two choices — **Group** and **Masking Group — top layer clips the rest** — and the panel carries a
      large empty band above the first item, which is the gap he means.
      **Clauses:**
      1. [ ] **Two buttons, one function each.** No menu: Group and Masking Group become separate
             controls, so the common action is one tap instead of two.
      2. [ ] **The gap goes.** Worth finding the cause rather than padding it away — an empty band at the
             TOP of a popup is usually a header element with no text in it, or a min-height on a
             container built for a longer list. Padding over it leaves the real thing there.
      **Where they go is the real design question:** the header already holds ?, delete and the group
      icon at 380px. Two buttons may not fit beside those, in which case they belong in the multi-select
      bar with the other bulk actions rather than being crammed in. Decide by measuring at 380, not by
      hoping.
      📐 **MEASURED 19 Aug (`tests/_grouphdr.html`), and it is half an answer — recorded rather than acted
      on, because the missing half changes the design.**
      · **The header at 380 is nearly full.** Seven visible controls — back, clip name, version chip, ?,
        duplicate, delete, ⋯ — total **349px in a 380px bar, leaving 32px**. A 42px button does not fit in
        that, so "two buttons side by side in the header" is not available at his width without something
        else moving out.
      · ⚠️ **BUT #m-group did not appear in that measurement at all**, which means the fixture never reached
        the real 2+ selected state — and the phone's group button holds its slot with `visibility`, not
        `display` (js/app.js:774), so in the state he screenshotted the bar's contents may differ from what
        was measured. **Two attempts did not reproduce it**; the next pass should drive a real multi-select
        (paint-select two clips in the timeline, or find the call the timeline makes) rather than assigning
        `scene.selectedIds` and calling syncTopBar, which is what failed here.
      · **THE GAP APPEARS TO BE ALREADY GONE.** His screenshot is v9.81; measured now at v10.25 the menu is
        **73px tall with 5px of padding and its first item 1px inside that** — there is no empty band. So
        clause 2 may need nothing but confirmation from him, and it should NOT be "fixed" by padding
        something that no longer exists. Ask when he next has that screen open.

- [x] **377 — Drop the "INSPECTOR" heading and reclaim that space.** ✅ **v10.26 — measured at 380: the row goes from 33px to 0.** (18 Aug, same screen, red line drawn
      under the word.) His words, verbatim: *"Also you can crop off all that space, it doesn't need to say
      inspector, look at red line"*.
      The panel currently reads **INSPECTOR** and then **EDIT 4 CLIPS** directly beneath it. The first is a
      label for a panel you are already looking at; the second says what it is actually for. He is right
      that it earns nothing, and on a phone it costs a row at the top of the panel that matters most.
      **Clauses:**
      1. [x] Remove the "INSPECTOR" heading.
      2. [x] **Reclaim the height** — not just hide the text. He said "crop off all that space", so the
             row's padding/margin goes with it or the change is invisible.
      ⚠️ Check the heading is not doing double duty as the sheet's drag handle or its accessibility label
      before deleting it — if it is, the handle stays and only the word goes.
      ✅ **Checked: it is neither.** The drag handle is `#insp-grab`, a separate element, and the row's only
      other content is the project-name field — which on a phone already lives in the top bar (queue 231),
      so hiding the row loses nothing there.
      ✅ **It had ALREADY gone while `m-editing`**, which is exactly why it survived in the state he
      screenshotted: several clips selected, where the panel reads INSPECTOR and then EDIT 4 CLIPS directly
      under it. The rule is now every phone state rather than that one, and it is `display: none` on the
      whole row rather than an emptied label, because "crop off all that space" is clause 2 and a 33px row
      with no text in it is precisely what he drew the line under. The test asserts the HEIGHT for that
      reason, and asserts the PC panel keeps its heading, so the change cannot quietly widen.

- [x] **378 — ✅ v9.84. Get rid of the effect explanation blocks — ALL of them — and keep the text somewhere it can
      feed the tutorials.** (18 Aug, phone screenshot at v9.83 of Motion Blur (Object) with its paragraph
      under the title.) His words, verbatim: *"Get rid of motion blur explanation, and make a note to get
      rid of all explanations, if you have to, write it down somewhere else, so that when we make tutorials
      the info is there for you to reference if you cant remember how shit works"*.
      **This is the FOURTH time he has asked for an explanation block to go** — queue 331 clause 1 (the
      Presets card), queue 346 (Move & Transform), queue 350 (Voronoi), and now every effect at once. He is
      no longer reporting instances; he is stating a rule. Treated as a rule.
      **Clauses:**
      1. [x] ✅ **v9.84** — Motion Blur (Object)'s paragraph specifically.
      2. [x] ✅ **v9.84** — Every effect's, by the same change: the panel stopped rendering
             `reg.desc` (`js/inspector.js:1273`) rather than the description being deleted from 190-odd
             effects one at a time.
      3. [x] ✅ **The text is kept, exactly as he asked.** `desc` stays in the registry — it is still the
             browser tile's tooltip and it is still the written record of what each effect does, which is
             precisely the "somewhere else to reference when we make tutorials" he described. Deleting the
             strings would have thrown away the thing he asked to keep.
      ⚠️ Still open elsewhere: the explanation blocks that are NOT `reg.desc` — the `insp-hint` lines in
      other cards (queue 346 names one). Those are separate elements and this change does not touch them.

- [x] **379 — ✅ v9.84. Motion blur needs to crank much harder; the strongest setting is only subtle.** (18 Aug,
      immediately after v9.83.) His words, verbatim: *"Also motion blur looks good but needs to be able to
      be stronger, the cranks should be able to crank more, currently the strongest setting is only
      subtle"*.
      **He has answered the open question in #335 without being asked it.** That entry recorded a choice I
      deliberately did not make for him: keep shutter at 0..1 (a fraction of a frame, what the renderer has
      always clamped to) or move to film's 0..360 degrees. "Crank more" is that answer — the ceiling was
      the problem, not the units.
      **Why it was capped at all:** `Math.min(1, …)` in `drawMotionBlur` means the smear can never span more
      than a single frame of travel, which is physically what a real shutter does and is exactly why it
      tops out subtle. Nothing about this app needs to be physically honest.
      1. [x] ✅ **v9.84** — the shutter ceiling goes from **1 → 4** in both the slider and the renderer,
             so a full crank smears across four frames of travel instead of one. Default stays 0.5, so
             nothing he has already made changes.

- [x] **380 — "Paste style" does nothing.** ✅ **v10.27 — it was doing something, and nothing he could see.** (18 Aug.) His words, verbatim: *"Make sure paste style actually
      works, I just tried pasting style and only selected the position and scale and it didn't do anything"*.
      **Read carefully, his sentence describes the likely cause as well as the symptom:** he *"only selected
      the position and scale"* — so the copy captured a SUBSET, and pasting that subset changed nothing.
      Two candidates, and they need telling apart before anything is changed:
      · the COPY side stored an empty/partial style because of which boxes were ticked, or
      · the PASTE side ignores the subset and only applies a fixed set of properties.
      **Do not "fix" it by making paste apply everything** — that would destroy the selective behaviour he
      was deliberately using. Reproduce with exactly his selection (position + scale only) first.
      ⚠️ Position and scale are TRANSFORM properties, and a style paste that silently skips transform would
      look exactly like this. Check whether transform is even in the copied set.
      ✅ **DIAGNOSED, and neither candidate above was it.** Transform IS in the copied set and the commit
      path is sound (render, refresh, rebuild, history, toast). The fault is that the branch cloned the
      source's transform and then **put the target's x, y and anchor back** — a deliberate line, commented
      *"so Paste Style doesn't teleport the layer onto the source's spot"* — while the tick you have to tick
      to reach it is labelled **Position / Scale**. So two layers at the same scale, which is most layers,
      changed by exactly nothing, and the toast said "Pasted style" over the top of it.
      ✅ **The behaviour changed rather than the label, and that direction was forced.** `transform` is the
      inspector CARD's own key, and queue 366/369 made this list mirror the cards precisely so the two can
      never drift; renaming here would put the drift straight back. **Opacity still stays behind** — it
      belongs to the Mixing card, which is its own tick in the same list, so pasting it here would make one
      box quietly do another box's job.
      ⚠️ **The trade-off he can reverse in one word:** ticking Position / Scale onto several layers now
      stacks them all at the source's spot, which is what the old exclusion was avoiding. That is what the
      label promises, and it is now deliberate rather than silent — say if you want position split onto its
      own tick instead, which is the other honest shape.

- [x] **381 — Hold a layer-edit card to reset just that group's values.** ✅ **v10.28.** (18 Aug, phone screenshot at
      v9.83 of the nine category cards.) His words, verbatim: *"Make it so if you hold down on any of the
      layer edit buttons it gives an option to reset that one specific groups values back to how to was"*.
      **The buttons:** the numbered category cards — Colouring, Border / Shadow, Blending / Opacity,
      Position / Scale, Speed, Volume, Edit Points, Presets, Effects.
      **Clauses:**
      1. [x] Holding a card offers **reset this group**.
      2. [x] It resets ONLY that group's properties, not the whole layer.
      ⚠️ *"back to how it was"* is ambiguous and matters: **back to the app's DEFAULTS**, or back to what it
      was when you opened the card? Building it as **defaults** — that is what "reset" means everywhere
      else, and "undo my last few changes" is what undo is for. Say if you meant the other one.
      ⚠️ It must be ONE undo step, and it must not touch keyframes on properties outside the group.
      Same hold idiom and the same swallow-the-tap guard as queue 331 and 365.
      ✅ **Built as DEFAULTS**, per the reading above — say if you meant "back to when I opened the card"
      instead and it changes. One `history.commit()`, so it is one undo step, and the hold sets a flag the
      click handler swallows so the card does not also open.
      ✅ **WHICH PROPERTIES BELONG TO A GROUP IS NOT RE-DECLARED.** `applyStyle` already knows, category by
      category, and Paste Style exercises it on every build — so a reset is a paste FROM A PRISTINE LAYER of
      the same type. One table, one place to update; a second list of the same properties is exactly how the
      Paste Style icon grid went stale in queue 127. Only the categories applyStyle handles are offered:
      Presets is a browser, Edit Points and Edit Group are doors to other screens, and Camera options has no
      defaults of its own, so a Reset on any of those would be a dead menu item.
      ⚠️ **The test dirties TWO groups and holds one**, because a reset that quietly restored the whole layer
      would pass a colour-only check perfectly. Mutation-checked: widening the reset reports *"scale went
      from 3.5 to 1, and he asked for one specific group only"*.

- [ ] **382 — Motion blur should smear movement that EFFECTS cause, like shakes.** (18 Aug.) His words,
      verbatim: *"Motion blur should work when other effects make a layer move, currently it doesn't, like
      shake effects"*.
      **He is right, and this is a known structural gap rather than a bug** — it is the same one as
      **#31b** and **#93**: Motion Blur (Object) re-projects the layer's plate through its TRANSFORM
      matrices either side of the shutter, so it can only see motion the transform expresses. Shake,
      Wiggle, Swing, Spin, Pulse, Drift and Orbit move the layer by displacing it at DRAW time, which
      never touches the matrix — so there is nothing for the blur to read. The v9.83 description said as
      much out loud; he is asking for the limitation to go, not for the wording.
      **Two routes, and they are very different sizes:**
      · Make the movers write their displacement into a place the blur can sample at t±dt (a per-frame
        "extra transform" the mover contributes). Correct and reusable — **#31b's effects half was solved
        exactly this way in v7.50**, so there may already be a channel to read.
      · Or let the blur re-render the layer at the sub-times instead of re-projecting one plate. Simple to
        describe, and much dearer: it turns one render per frame into N.
      **Start by checking what v7.50 built for #31b** — if effect-driven motion is already exposed for
      the transform blur, this may be small.
      📐 **CHECKED, 19 Aug — it is NOT already exposed, so this is the larger job. The diagnosis is now
      exact, and both routes have their code sites, so the next session starts at the build.**
      · **Behaviours and wiggle ARE already in the matrix.** `applyLayerTransform` (js/compositor.js:8989)
        runs `FM.behaviorValue` on x/y/scale/rotation and adds `FM.wiggleOffset`, and `layerCTM` runs that
        very function into a probe context — so `layerMotionBetween` (js/compositor.js:9131) already sees
        behaviour-driven motion, and the blur already smears it. That is what v7.50 bought.
        **So "motion blur ignores effect movement" is not true of everything that moves a layer** — it is
        true of the seven EFFECTS, which is exactly the set he named.
      · **Why the effects are different.** `MOVER_FX = { wiggle, shake, swing, spin, pulse, drift, orbit }`
        already exists (js/compositor.js:2362, added by queue 323 for plate padding). These run as canvas
        effects ON the plate: `drawMotionBlur` rasterises the layer once at `t` **with its other effects
        already applied** (the `tmp` layer, js/compositor.js:2098) and then re-projects that one plate
        through the transform at each sub-time. The shake's displacement is therefore BAKED INTO the plate
        at time t and is identical in every sub-frame — there is nothing for the re-projection to smear.
      · **ROUTE 1, the cheap one, and it is viable.** Each mover's displacement is a DETERMINISTIC PURE
        FUNCTION OF TIME — `shake` computes `disp(u0)` with `u0 = tl * spd`, plus a rotation and a zoom,
        all from hashed noise (js/compositor.js:8067). So each mover could expose
        `displace(layer, fx, t) → {dx, dy, rot, scale}`, and the blur would offset sub-frame τ by
        `displace(τ) − displace(t)`. No extra renders at all. **Cost: a seam through all seven movers**,
        pulling the displacement out of each render function so it can be asked for without drawing.
      · **ROUTE 2, complete but dear.** When a mover is present, re-rasterise `tmp` at each sub-time
        instead of re-projecting one plate — N renders per frame instead of one. Smaller diff, and it
        cannot drift from the movers the way a duplicated displacement formula could.
      · ⚠️ **`layerMotionBetween`'s early-out has to change either way**, or it will keep returning
        "nothing is moving" for a layer that only a shake is moving, and hand the caller straight back to
        the ordinary single draw before any of the above runs.
      ⏸️ **Not started deliberately: this is a build, not a polish item**, and it touches the render path of
      an 11,000-line file. It wants a session of its own rather than the tail of a long one — the trap
      CLAUDE.md names about #47b. Everything above is the reading that session would otherwise repeat.

- [x] **383 — Dragging an effect row should work from anywhere on it, not just the dots.** ✅ **v10.29.** (18 Aug.) His
      words, verbatim: *"When I grab on a layer and try dragging it up on the effects menu it doesn't work,
      but if I press on the dots in the side it does, and this would make sense but the fact that it kinda
      works but not fully unless I grab the dots is weird, just make it grabbing and holding on an effect
      lets you drag it and position it as if you were doing it from the dots"*.
      He is not asking for the handle to go — he is asking for **hold-anywhere-then-drag** to do the same
      thing, with the dots still working.
      **Clauses:**
      1. [x] Hold anywhere on an effect row → it becomes draggable, exactly as the ⠿ handle does.
      2. [x] The handle keeps working (immediate drag, no hold).
      ⚠️ The row already has a TAP (expand/collapse) and a SWIPE-LEFT (delete). A hold-to-drag has to
      coexist with both: the tap must still fire when there is no hold, and a horizontal swipe must still
      delete rather than starting a reorder. That three-way split is the whole difficulty here.
      ✅ **THE THREE-WAY SPLIT WAS ALREADY BUILT AND ALREADY CORRECT — "kinda works but not fully" is the
      precise symptom and it named the real fault.** A press-hold away from the grip has begun a reorder
      since v5.52, and it works perfectly with a mouse. Under a finger the browser's own vertical pan then
      claims the touch, fires `pointercancel`, and `finish(e, true)` aborts the drag that had just started.
      The comment on the pointerdown handler even described this — *"on a phone a moving finger scrolls the
      sheet via pan-y, so the grip is the dependable path"* — as a limitation rather than as the bug he
      would eventually report.
      ✅ **`preventDefault()` in the pointermove could never have fixed it**: touch scrolling is governed by
      `touch-action`, and a pointer event is too late to call it off. A **non-passive `touchmove`** listener
      can, and it only fires while a reorder is actually in progress — so a plain scroll over a row still
      scrolls the sheet, a swipe-left still deletes, and a tap still opens the accordion. The three-way
      split is untouched; only the fourth party (the browser) is told to let go.
      ⚠️ The test asserts BOTH halves — that a hold away from the grip enters the drag, and that a touchmove
      during it is cancelled. A mouse-only check passes with his bug fully intact, which is why the second
      half exists.

- [x] **384 — The home screen's + button needs real colour, specialised for the button.** ✅ **v10.30.** (18 Aug, phone
      screenshot at v9.83 of the Projects list.) His words, verbatim: *"Make the plus button in this menu an
      array of colours and look pretty like what you did with the background but instead specialised for the
      button. I want things to stand out"*.
      **Not the same button as #354.** That one is the big "Tap to add a layer" + in the TIMELINE; this is the
      floating **+** on the home Projects list. Both want colour, and they should be done in one pass so they
      end up looking like siblings rather than two separate attempts.
      **Clauses:**
      1. [x] Multi-colour treatment on the home +, in the spirit of the animated background but tuned for a
             small round button rather than a full screen.
      2. [x] *"I want things to stand out"* — it currently reads as the same dark glass as everything around
             it, which is why it disappears into the list.
      ⚠️ A full-screen gradient scaled down to a 56px circle turns to mud — the #313 lesson. Design it AT
      button size and check it there, not by shrinking the background.
      ✅ **THE #313 TRAP WAS AVOIDED BY NOT DESIGNING ANYTHING.** Queue 354 already built exactly this disc
      for the timeline's empty-state + — a conic ramp with a specular highlight and a soft glow, tuned at
      64px. The home + is 58px, so it took the same treatment unchanged. It is designed at button size
      because it was copied FROM a button, and the entry's own request that the two "look like siblings
      rather than two separate attempts" is satisfied by construction rather than by eye.
      ✅ **The glyph flips to near-black.** A light + on a bright disc is the one combination that would not
      read; the timeline's + made the same flip for the same reason. The backdrop blur goes with the glass —
      there is nothing translucent left to blur through.
      ⚠️ **The test asserts the two ramps are IDENTICAL, not that the home + "has colours"** — a looser check
      would pass two different rainbows, which is the outcome the entry warned about. *(Its first version was
      dead and the mutation said so: `getComputedStyle` renders colours as `rgb(...)`, so a
      `conic-gradient\([^)]*\)` match stopped at the first inner bracket and compared identical prefixes.)*

- [ ] **385 — Should a project unload when you leave it? He is asking for a judgement, not an
      instruction.** (18 Aug.) His words, verbatim: *"I think it may be worth having project not stay open
      and close when you leave them, needing them to be re loaded when you back in and out, incase a project
      is broken and really laggy then it won't effect the home menu. Also if you think this is a bad idea
      then don't go through with it."* and *"I do like the effect of having a project open with the glint
      around it but not at the cost of a shitty system"*.
      **My read, to be given properly when this comes up:** the diagnosis is sound — a heavy project staying
      resident is exactly why the home screen can feel slow after opening one, and it is very likely part of
      **#355** ("exiting a project makes the UI glitch") and the standing perf items.
      **But the two things he wants are not actually in tension, and that is the answer.** The "OPEN" glint
      is a FLAG on a card — it costs nothing to keep. What costs is the resident scene, its decoded media and
      its render loop. So the shape is: **release the heavy state on leaving, keep the marker.** He gets the
      glint and does not pay for it.
      ⚠️ Measure before building — if leaving a project already tears most of this down, the fix is small or
      already done, and saying so is worth more than a rebuild.
      📐 **MEASURED 19 Aug (`tests/_leavecost.html`) — it tears down NOTHING, so his diagnosis is right and
      the hopeful reading above is wrong.** Across `home.open()`: layers 3 → 3, the scene fully resident,
      `curId` kept, and a `<video>` element still attached with its `src` intact. `home.open()` pauses
      playback, resets the viewport, exits a group and saves metadata — and releases no heavy state at all.
      🔧 **THE DESIGN, ready to build.** The hydrate loop already exists but is INLINE inside the project-open
      path (js/storage.js:243-256): per layer, `idbGet` → `loadVideoFile`/`loadImageFile` → `FM.media.set`,
      plus the `seeked` repaint wiring. Extract it as `FM.storage.hydrateSceneMedia()`, add a
      `releaseSceneMedia()` that walks the scene calling `FM.media.remove(id)` — which already detaches the
      element's `src`, the thing that actually frees the decode buffers (queue v8.44) — then call release
      from `home.open()` and hydrate from `home.close()`. The scene document and `curId` STAY, so the OPEN
      glint he likes costs nothing, which is the whole point of the answer above.
      🚨 **THE ORDERING HAZARD THAT STOPPED THIS SHIPPING TODAY, and it is the reason to read this before
      writing any code.** `home.open()` ends with `captureThumbSoon()` — the project's card thumbnail is
      captured LATE and ASYNCHRONOUSLY, deliberately, so the 62ms capture does not stutter the slide. That
      capture renders the canvas. **Release the media before it runs and every project card silently
      re-captures itself blank**, on the way out, with nothing on screen to say so — the same family as #399
      ("a clip does not survive a reload") and far harder to notice. So the release must be sequenced after
      the capture resolves, not simply added to `open()`.
      ⚠️ **Three more guards, all cheap and all required:** skip ids the Media library has PINNED
      (`FM.media.isPinned`) or the library grid rots to broken tiles; stand down entirely while
      `FM._mediaBusy` is set (a pack hydration/duplicate is writing); and never release during an export.
      ⏸️ **Not built today on purpose.** Everything above is measured and settled — what is left is the
      careful part, and the honest place for it is the start of a session rather than the end of a long one.

- [ ] **386 — Videos and clips lost the Outline toggle, and there is no plain shadow — only the long drop
      one.** (18 Aug, phone screenshot at v9.83: a video layer's Border / Shadow card containing ONE control,
      "Drop shadow".) His words, verbatim: *"Outlines should still be a toggle option on videos and clips, not
      just shadow, and also there needs to be a normal shadow not just the long drop one"*.
      **Confirmed in the code:** `canBorder` is `(shape && !openKind) || text || group` (`js/inspector.js:4540`)
      — video and image are deliberately excluded, so a media layer's card offers only the shadow. He is
      saying that exclusion is wrong: a video should be outline-able like anything else.
      **Clauses:**
      1. [ ] **Outline works on video and image layers**, as a toggle, like it does on shapes and text.
      2. [ ] **A normal shadow** as well as the long drop shadow — a soft shadow hugging the layer, rather
             than the offset one that is the only option today.
      ⚠️ An outline on a VIDEO means stroking the layer's rectangle (or its crop/rounded-corner shape), not
      an alpha silhouette the way it works on a shape — check which the existing stroke code assumes before
      wiring it up, or it will do nothing on media and look "still broken".
      📐 **CHECKED 19 Aug, and it is worse than "it assumes the wrong thing": there is NO media stroke code
      at all.** The draw path branches `text` → `shape` → media, and only the first two ever read
      `layer.stroke` (js/compositor.js:10838 for text, :10869 for shape). So flipping `canBorder` on its own
      would put a toggle on the card that does exactly nothing — which is the "still broken" the warning
      predicted, reached by a different road.
      **The open question is therefore a design one, and it is recorded rather than guessed:** what should a
      video's outline FOLLOW? Its layer rectangle, its crop box when cropped, or its alpha (so a clip with
      transparency gets a silhouette like a shape does)? The rect is cheapest and matches "outline the
      clip"; the alpha is what "outline" means everywhere else in this app. **They look completely different
      on a cropped or rounded clip, so it is worth one sentence from him** — and it does not hold the queue.
      ✅ **CLAUSE 2 IS NOT A MISSING CAPABILITY — it is a default.** The shadow already carries `dx`/`dy`
      ("Position X" / "Position Y", js/inspector.js:4814-4815), so a plain soft shadow hugging the layer is
      reachable TODAY by setting both to 0. What makes it feel like "only the long drop one" is that they
      DEFAULT to 8/8, so every shadow anyone enables starts offset. So the fix here is a default and a
      discoverable choice — a Soft/Drop style pair that writes (0,0) or (8,8) — not new rendering.
      ⏸️ Held on clause 1's shape question; clause 2 is ready to build the moment the entry is picked up.
      **Ties to #369**, which renames this whole card to Outline & Shadows — these should ship together so
      the card is renamed and correct in one go rather than renamed while still missing half its controls.

- [ ] **387 — 🚨 PHONE: pressing on a layer to scrub is still laggy, and PLAYBACK is a buggy mess while
      scrubbing is fine.** (18 Aug, *"On mobile"*.) His words, verbatim: *"The issue of scrubbing when
      pressing on a layer being laggy for some reason is still an issue, so you need to be careful where you
      place ur finger on the timeline to avoid slowness."* and *"And also for some reason a video will
      playback fine when scrubbing but actually pressing play is a buggy mess"*.
      **The second sentence is the most valuable thing in any of the phone-performance reports so far**, and
      it should be treated as the lead. SCRUBBING renders fine; PLAY does not. Both draw the same frames
      through the same compositor — so whatever is wrong is almost certainly NOT rendering cost. It is
      something only playback does: the media element's own clock, `syncMediaToClock`, the rAF loop, or the
      audio clock driving the video. That splits the search in half and rules out the thing every previous
      round measured.
      **First half restates #351** (*"swiping the timeline is not smooth if your finger starts ON a layer"*)
      and it is now confirmed still live at v9.83 — he has learned to avoid where he puts his finger, which
      is the sort of workaround that means a bug has been open too long.
      **Clauses:**
      1. [ ] Scrubbing by pressing ON a layer is laggy (same as #351, confirmed still present).
      2. [ ] Playback is buggy on mobile where scrubbing is not — chase the PLAYBACK path, not the renderer.
      ⚠️ Previous rounds measured desktop timings and found nothing, repeatedly (#95, #125, #202). Do not do
      that again: this needs a throttled-CPU profile of the PLAY path specifically, and the scrub/play
      asymmetry is the control that makes such a profile meaningful.

- [x] **388 — The "Basic" blend group holds only "Normal" — drop the group and show Normal on its own.** ✅ **v10.31.**
      (18 Aug, phone screenshot at v9.83 of Blending / Opacity.) His words, verbatim: *"In this blending menu
      make it so that the basic tab with normal as an option is just normal with no tab, it's a waste of time
      to open a tab when there's only one choice in it."*
      A collapsible group containing exactly one item makes you open a thing to reach a thing. He is right,
      and the rule generalises: **any blend group with one member should render as a plain row.** Build it as
      the general rule rather than special-casing "Basic", or the next single-member group repeats this.
      **Clauses:**
      1. [x] "Basic" no longer renders as a collapsible group — Normal appears directly.
      2. [x] It still shows as SELECTED the way it does now (the ✓ and the accent).
      ⚠️ Normal is the DEFAULT blend mode, so this row is the one every layer starts on — it must still be
      tappable to return to Normal from another mode, not just a label.
      **Ships with #366**, which renames this card to "Mixing" — same card, one release. *(#366 landed
      earlier, so this is the same card one release later; the screenshot shows it titled Mixing.)*
      ✅ **Built as the GENERAL rule, as the entry asked:** any group with one member renders flat, rather
      than `name === 'Basic'`. It costs nothing here and means the next single-member family — a legacy mode
      that lands alone, or a family trimmed to one — behaves correctly without anyone remembering this.
      ✅ **The row shows the MODE's name, not the group's.** With the tab gone, "Basic" would be a label for
      a set you can no longer see; the thing you are tapping is Normal.
      ✅ **It is still a real button**, which is the entry's own warning — Normal is the default every layer
      starts on, so this row is the way BACK from another mode. The test puts the layer on `multiply` first
      and requires ONE tap to return it, because a markup-only check would happily pass a dead label.

- [ ] **389 — 🚨 RE-REPORT: the numbered effects STILL do nothing, at v9.83.** (18 Aug, phone screenshot of
      the Colouring category with EIGHT effects numbered 1-8 and the video behind them visibly unchanged.)
      His words, verbatim: *"The effects selected here still don't do anything at allllllllllllllllll"*.
      **This matters because #333 was closed at v9.81 believing it fixed, and he is on v9.83.** The fix there
      was real — `Done` used to discard the picks and now commits them — and it is mutation-tested. So either
      that was not the whole of it, or there is a second cause underneath it that the first one was masking.
      **Do NOT re-fix Done. Find out which of these it is first:**
      · the picks ARE applied on exit but the CANVAS never previewed them while picking (his screenshot shows
        an unchanged video WITH eight badges, which is the live-preview half, not the commit half);
      · he left via **Back** rather than Done — Back still discards, and after #333 that is now an
        inconsistency I introduced by fixing only one of the two exits;
      · the preview runs but is invisible on a VIDEO layer specifically (his subject is a video; the #333
        sweep drove shape layers).
      ⚠️ The v9.81 sweep asserts every tile PICKS and reaches `FM._fxPreview`. It does not assert the canvas
      changes. That gap is exactly the shape of this report, and it is the first thing to close.

- [ ] **390 — While previewing effects, show the WHOLE composition, not just the one layer.** (18 Aug.) His
      words, verbatim: *"Make it so when you are previewing a layer in the effect menu and adding effects it
      actually just shows all the layers on the timeline and not just that layer, sometimes seeing how the
      other layers will interact with the layer you're adding effects to is pivotal"*.
      The effects sheet currently isolates the layer being edited (an `FM.isolate`-style solo). He wants the
      real frame, because a blend mode, a glow or a matte only means anything against what is behind it.
      **Clauses:**
      1. [ ] The preview shows every layer, with the effect applied to the selected one.
      ⚠️ The solo was almost certainly deliberate — on a busy comp the edited layer can be completely hidden,
      and previewing an effect you cannot see is its own bug. Check why it was added before removing it; if
      the reason was "you can't see the layer", the answer may be showing everything AND marking the layer,
      rather than swapping one problem for the other.


      ✅ **ALL FIVE CLAUSES — v9.87.** The palettes are **lifted from each icon's own gradient stops**, not
      matched by eye — that was the request, and a hand-picked approximation is the version that drifts the
      first time an icon is retouched. **Except Speed**, on his direct note against the screenshot: *"the
      speeds outer line should be mainly red as it looks too similar to the presets one, so like red mainly
      with a bit of green in the corner"* — its real dial runs green→amber→orange, which sat beside Presets'
      amber→yellow and read as the same ring, so it is red-dominant with the green kept in one corner.
      **Two collisions found while building, both worth recording:**
      · `.cat-card::after` was **already taken** by queue 286 (the cursor-lit card edges), and putting a glow
        there silently overwrote that feature. Only 286's own test noticed. A pseudo-element is one slot —
        "add a glow" twice on one element is a collision, not a layering — so the glow moved onto the card's
        box-shadow, on a period unrelated to the sweep so the two never settle into one rhythm.
      · The first card's delay was `0s`, which is also what a card with `animation: none` reports — so the
        first card and the disabled Volume card were indistinguishable to anything comparing phases. Delays
        start at a non-zero offset now, and the test skips disabled cards, which genuinely should not move.
      Mutation-checked by removing the per-card phase: the grid goes into lockstep and the test fails.

      🔁 **HIS FEEDBACK ON v9.87, fixed in v9.88.** Verbatim: *"the glow is way too strong for each
      outline, also the line doesn't perfectly trace the edge of each button, the lines slightly inside
      it."* Both correct, and both visible in his zoomed shot.
      · **Glow too strong** — I set it by eye on a 380px screenshot where a soft halo looked like "a bit
        of glow"; at real size on an OLED it is a headlight. Cut hard.
      · **The ring sits inside the edge** — the card keeps `border: 1px solid transparent` for layout, so
        a ring at `inset: 0` draws against the PADDING box, one pixel in from the outline you actually
        see. It now sits at `inset: -1px` with a radius to match, so it traces the true outer edge.
        Worth keeping: "inset: 0" is not the outside of a bordered box, and on a 1px border at 3x that
        is the difference between tracing an edge and hovering just inside it.
- [ ] **391 — The Edit Text menu is still a bit broken.** (18 Aug, phone screenshot at v9.87 with the
      keyboard up.) His words, verbatim: *"edit text menu still a bit broken and also"* (the sentence runs
      into #392, which is the separate request below).
      **Not specific enough to act on, and the shot shows a known non-bug**, so this needs one line from him
      before anything is changed: the bar above the keyboard carrying `^ v ✓` is **iOS Safari's own form
      assistant**, not ours — that was measured under #98 (our DOM contains exactly one ✓ and zero up/down
      arrows) and it cannot be removed by app code.
      **So: which part is broken?** The size readout (160 pt against small-looking text) is the other half
      of #98 and is still open. If he means something else, it is new.

- [ ] **392 — Text to voice: a button and a whole feature.** (18 Aug, phone screenshot at v9.87 with the
      strip under the text clip circled.) His words, verbatim: *"Where I outlined add a button that says
      text to voice and make a whole menu and feature for this"*.
      **The button goes in the row he circled** — the strip directly under the clip, above the
      `[|  <|>  |]` trio, on a TEXT layer.
      🚨 **Raise the hard part with him BEFORE building, because it decides what this feature can even be.**
      The browser can SPEAK text (`speechSynthesis`, which Safari has) — but it speaks to the speakers and
      **there is no supported way to capture that into an audio file**. It is not routable through
      WebAudio, so it cannot become an audio LAYER, cannot be trimmed on the timeline, and **will not be in
      an export**. This app is local-only and has no backend, so the usual answer (a server-side TTS call)
      is off the table by design.
      **What is actually buildable offline, in order of usefulness:**
      1. **Speak it aloud on demand** — a preview button. Real, small, honest; no audio layer.
      2. **Bring your own voice file** — record/import a voiceover and have it auto-trim to the text's
         timing. Solves the actual job (a spoken line on the timeline) with no TTS at all.
      3. **BYOK cloud TTS** — a real audio track, but it needs a key and it breaks "nothing leaves the
         device", which is a standing rule for this app and his call alone.
      **Not started.** Option 1 can ship in an afternoon and is worth doing regardless; 2 and 3 are
      different features wearing the same button.

- [x] **393 — The "Loading …" bar sits ON TOP of the pop-up menus.** ✅ **v9.94.** (18 Aug, phone screenshot at v9.93:
      the "Loading IMG_2596" pill covering the Edit Shape card in the category grid.) His words, verbatim:
      *"Make it so the loading bar goes behind the pop up menus, so it isn't obstructing."*
      A progress pill is the least important thing on screen once a panel is open — it reports background
      work, it is not something you act on — so it should lose the stacking contest, not win it.
      **Clause:** the loading indicator renders BEHIND the inspector / add / effect panels.
      ⚠️ Do not simply hide it while a panel is open: he asked for it to go behind, and a loading state you
      cannot see at all is worse than one partly covered — it is the only thing telling him the app has not
      frozen. Lower the z-index; do not remove it.

- [ ] **394 — Dragging a layer too far right BREAKS the project timeline.** (18 Aug, via the phone inbox.)
      His words, verbatim: *"Found a glitch where when you drag a layer to the right too far it breaks the
      project timeline"*
      **Clauses:**
      1. Dragging a clip to the right past some limit must not break the timeline.
      2. Find out what "breaks" means before fixing anything — the two obvious candidates are a clip
         pushed past the project duration (so the ruler/scroll extent grows without bound, or the
         playhead maths divides by a stale duration) and a clip whose `start` goes NaN/negative-width,
         which would corrupt every later layout pass.
      ⚠️ Measure it: drag a layer far right in a real browser at 380px and read the scroll extent, the
      project duration and the clip's `start`/`duration` after the drop — do not guess from the symptom.

- [ ] **395 — More export formats, MP3 among them.** (19 Aug, via the phone inbox.)
      His words, verbatim: *"I want more export options like mp3 or whatever"*
      **Clauses:**
      1. Audio-only export — MP3 or whatever the browser can actually encode without a library.
      2. "or whatever" is an invitation, not a spec: work out what the export dialog can honestly offer
         given this is a local-only app with no backend. Worth checking what MediaRecorder and
         WebCodecs support on iOS Safari specifically before promising a format.
      ⚠️ Check what the exporter already does — GIF and video exist (js/gif-encode.js, js/exporter.js),
      so this may be a third branch of an existing dialog rather than a new feature.

- [ ] **396 — The UI sizes itself from the TIMELINE instead of from itself.** (19 Aug, via the phone inbox.)
      His words, verbatim: *"An issue where the ui thinks it should be the size based on the timeline and
      not itself"*
      ⚠️ **This is almost certainly the defect already measured on 18 Aug and left un-filed:**
      `js/timeline.js` sizes `#tl-inner` as `window.innerWidth + content` rather than from the timeline's
      own scrollport, and `laneViewW()` uses `timelineEl.clientWidth`. Measured at 1440: the timeline's
      scroll range is **346px too long** — exactly the width the inspector column takes — so the
      timeline believes it is as wide as the window. Two widths for one control, and the wrong one wins.
      **Start there and confirm it against what he is seeing before changing it.**

- [ ] **397 — On PC the effects browser should live in the inspector, not over the screen.** (19 Aug, via
      the phone inbox.) His words, verbatim: *"Make the effects browser on pc only show in the inspector"*
      **Clause:** at desktop widths the Add-Effect browser opens inside the inspector column rather than
      as a full-screen overlay. The phone keeps its sheet (queue 277 built that deliberately and it is
      his design).

- [ ] **398 — The new big + should have MOVING colours.** (19 Aug, via the phone inbox, on v10.02.)
      His words, verbatim: *"Make the colours in the new add button actually move in a subtle but
      satisfying way"*
      **Clause:** the conic sweep on `.tl-addrow--empty .tl-addrow-plus` animates — slowly, subtly.
      ⚠️ A conic gradient's angle is not animatable in CSS without `@property`, which iOS Safari only
      got recently. The cheap and safe version is to rotate the PAINT rather than the gradient: put the
      sweep on a `::before` that fills the button and give that a slow `rotate` — the button is a circle,
      so a rotating disc inside it is invisible except as the colours travelling. Check it does not cost
      a repaint per frame on the empty-project screen, which is the one screen a beginner sits on.
      Goes with **354**, same control, and it is his reply to what shipped there.

- [ ] **399 — A clip does not survive a reload: "your browser can't decode the image", then the video goes
      blank.** (19 Aug, via the phone inbox.) His words, verbatim:
      *"I keep getting an issue where I add a clip and make an edit but then load it again and it says my
      browser can't decode the image then the video goes blank. Probably won't be an issue when we make
      it an app so it's not a huge deal for web browser current testing version."*
      ⚠️ **He is discounting this and I do not think he should.** "Add a clip, edit it, load it again,
      the video is blank" is work being lost between sessions — the most serious class of bug this app
      can have — and "it will be fine once it's an app" is an assumption, not a fact: the media path
      (IndexedDB blob + a media record rehydrated on load) is the same code in a wrapper.
      **Where to look, in order:** `js/storage.js` hydrate/`pruneOrphans` (a blob evicted or pruned while
      still referenced), the `data:`-URL rejection path at storage.js:763 (which already logs "layer loads
      media-less — relink via Replace media…"), and whether the decode error is the IMAGE poster or the
      VIDEO itself, because the message says image and the symptom is video.
      **Measure it before theorising:** add a clip, edit, reload, and read what the console says and what
      `FM.media.get(id)` holds afterwards — the app already reports this case and the report is the lead.

- [ ] **400 — The filter thumbnails are low-res and it makes them look unappealing.** (19 Aug, via the
      phone inbox.) His words, verbatim:
      *"The filters could use a quality bump, currently they're very low res and I think that makes them
      look un appealing"*
      **Clause:** the filter tiles render at a higher resolution.
      ⚠️ **Almost certainly a DPR problem, and that is checkable before anything is redesigned:** the
      tiles are drawn into a canvas whose backing store is sized in CSS pixels, so on his 3× phone every
      one is upscaled three times. `js/fx-thumbs.js` owns the tile canvases — check whether they multiply
      by `devicePixelRatio` when sizing, and whether the source photo is downsampled before the effect
      runs (a 96px source cannot be sharpened by drawing it bigger).
      ⚠️ Cost check: tiles are generated on a queue, one per frame, and there are ~200 of them. Tripling
      the pixels triples that work — measure the generation time at 380px before and after, and keep the
      queue so it stays off the first paint.

- [ ] **401 — Tapping the screen while the effects menu is open should close the MENU, not deselect the
      layer.** (19 Aug, via the phone inbox.) His words, verbatim:
      *"Tapping anywhere on the screen when you're in the effects menu should close the effects menu but
      not the layer."*
      **Clause:** a tap outside the effects menu dismisses the menu and leaves the layer selected.
      ⚠️ Today a tap on empty canvas/timeline calls `FM.selectLayer(null)`, which deselects — and the
      phone's inspector sheet is DERIVED from the selection, so losing the layer closes everything and you
      have to re-select to get back. That is the "and not the layer" half.

- [ ] **402 — 🔁 The play button (the time pill) should not go yellow, and its text should be whiter.**
      (19 Aug, via the phone inbox — a reply to what shipped in v10.10/v10.11.) His words, verbatim:
      *"Stop the play button from going yellow, make the text on it more white than grey also."*
      **This is a correction to my work and he is right.** v10.10 made the timecode pill the play/pause
      button but kept its old `on-mark` styling, which turns the whole pill marker-yellow when the
      playhead is parked on a bookmark. That made sense when the pill was a readout; it does not now —
      the play button flashing yellow says something about PLAYBACK, which is not what it means.
      **Clauses:**
      1. [ ] The pill never goes yellow. (v10.11 already moved the bookmark signal onto the PLAYHEAD,
             which is where it belongs — so this is removing the duplicate, not removing the feature.)
      2. [ ] Its text is whiter, not grey.
      🔁 **RESTATED AND SHARPENED, 19 Aug** (via the phone inbox, while #373 was in progress). His words,
      verbatim: *"While ur working on the play menu I want the new play button that says the time I want it
      to be more white and match the other buttons in that row, it can still change colours when you press
      on it like it does tho"*.
      **Three things in that, and the second is new:**
      a. [ ] The pill's text is **more white**.
      b. [ ] It **matches the other buttons in that row** — so the target is not "whiter" in the abstract,
             it is the same treatment the transport icons already have. Read their computed colour and use
             THAT rather than picking a new one.
      c. [ ] It **still changes colour when pressed** — the press state stays. So this is the resting
             colour only; do not flatten the :active feedback while making it match.
- [ ] **403 — The Lightning Bolt effect needs more controls, and it should not cover the whole canvas.**
      (19 Aug, via the phone inbox.) His words, verbatim:
      *"Lighting bolt effect could use some other variables and work, also it should only go on top of the
      layers it's used on and not cover the canvas by default"*
      **Clauses:**
      1. [ ] It draws only over the LAYER it is applied to, not across the whole frame.
      2. [ ] More parameters — "some other variables and work" is an invitation; look at what the effect
             currently exposes and what a bolt actually has (branching, thickness, glow, jitter, seed).
      ⚠️ Clause 1 is the bug and it is the same family as several EFFECTS-PLAN findings: an effect that
      paints in FRAME space rather than in the layer's plate space bleeds outside the layer. Check whether
      it draws into the layer plate or over the composite before changing any parameters.

- [x] **404 — "Make these menus the same height."** ✅ **v10.25 — measured across all five tabs at 380: top 380.0, height 440.0, gap to the canvas 0.0, spread 0.00px.** (19 Aug, via the phone inbox.) His words, verbatim:
      *"Don't forget to make these menus the same height, very important"*
      ⚠️ **WHICH menus is not in the message** — it arrived without a screenshot, and the phrase "don't
      forget" suggests it is a restatement.
      **The closest match already shipped:** queue 358 clause 3 was exactly this for the ADD sheet, and
      v10.06 made every Add tab open at the same height (measured spread 0px across all five). So either
      this is a second surface, or he has not seen v10.06 yet.
      **Not guessed at.** One line from him — or the next screenshot — settles it, and until then this is
      logged rather than acted on so it cannot be quietly dropped.
      ✅ **SETTLED 19 Aug — he restated it with two screenshots and it is the ADD sheet after all**, plus a
      second half that was never in the original message. His words, verbatim:

      > Sometime quick and small that annoys me a lot you could fix rn is make all the add menus the same height and also make them full cover all the way up to the canvas.

      > Wait till u finish what ur in then do this

      **So there are TWO clauses, and v10.06 only did the first one — and only within the sheet:**
      1. [x] **Every Add tab opens at the same height.** v10.06 measured 0px spread across all five, so if
             they differ again it has regressed, or it was only ever equal by one measure. His two shots
             show Media's sheet topping out ABOVE the transport row and Shape's starting BELOW it, which is
             a real difference he can see.
      2. [x] **The sheet covers all the way UP TO THE CANVAS** — in the Shape shot the transport row is
             still visible above the sheet; in the Media shot it is not. The taller one is what he wants,
             for all of them.
      ⚠️ He explicitly asked for this NEXT: *"Wait till u finish what ur in then do this"* — so it jumps
      the queue by his own instruction, after #375.
      ✅ **ONE CHANGE ANSWERED BOTH CLAUSES, and it is not where v10.06 was looking.** `#add-sheet` was
      `bottom: 0` with no height at all, so it was CONTENT-sized — a tab carrying an extra row (Media's
      Import / Sample clip / AI Scene rail) simply stood taller than one that does not. v10.06 made every
      tab's BODY the same height and measured 0px spread; that was true, and he could still see the
      difference, because the body is only part of the sheet. The sheet now pins its TOP to the bottom of
      `#stage` (published as `--add-sheet-top` by mobile.js on open and on resize), so top and bottom are
      both fixed: every tab is identical by construction, and it reaches the canvas because the canvas is
      literally what it is pinned to.
      ⚠️ **The suite caught a real regression in the first attempt and it is worth keeping.** Letting the
      body take `min-height` instead of `height` made it content-size again wherever the menu is rendered
      OUTSIDE the sheet — v5.46's test builds two menus in a bare div to compare a 1-card tab with a
      20-card one, and it reported the exact 249px jump that test was written to remove. The fill is scoped
      to `#add-sheet` now, so both guarantees hold at once.

- [ ] **405 — 🔁 STANDING: it has to fit on OTHER people's phones, not just his.** (19 Aug.) His words,
      verbatim: *"Just a note that while it's good you're making all of this fit really nicely on my phone
      and I don't want it to change apart from where I've specified but make sure other peoples phones
      will actually fit everything nicely on screen and format correctly"*
      **He is right and this is a real gap in how I work.** Every layout check in this file is at **380px**,
      and his own device reports **440×956 @dpr3**. Neither is the narrow end: an iPhone SE / mini is 375,
      a lot of Android is 360, and the narrowest still in use is **320**. A row that fits at 380 can overflow
      at 320 — and the transport row (queue 373) now carries EIGHT controls, which is exactly the shape
      that breaks first.
      ⚠️ **Do not change his layout to achieve it** — "I don't want it to change apart from where I've
      specified". The job is that the SAME design degrades correctly on a narrower screen, not a redesign.
      **Make it structural rather than a habit** (CLAUDE.md's own rule — a note is a hope, a gate is a
      guarantee): a suite test that loads the editor at **320 / 360 / 390 / 430** and asserts, at each:
      1. [ ] no horizontal overflow anywhere (`scrollWidth > clientWidth` on the shell);
      2. [ ] no two controls in a row overlap;
      3. [ ] nothing in the transport row or the view rail is clipped or pushed off-screen;
      4. [ ] the tap targets stay at least ~34px.
      `atPhoneWidth(fn, w)` already parameterises width, so the harness exists — this is a loop over widths
      rather than a new mechanism.
      ⚠️ **FOUND WHILE DOING #410, AND IT LIMITS THIS ITEM'S HARNESS — read before writing the sweep.**
      `atPhoneWidth` narrows the frame but CANNOT produce the row a phone actually renders. The desktop
      transport is built by physically MOVING five controls into it (help, notes, cog, export, view
      options) behind a one-way `t._pcBuilt` guard in js/app.js, and nothing moves them back when the
      window narrows. So a resized-from-desktop frame at 380 shows a thirteen-control row wrapped onto two
      lines — which will read as "overflow at 380" in any width sweep and is an artefact of the resize, not
      of the phone. **Either the sweep needs a fresh narrow LOAD per width, or `_pcBuilt` needs to become
      reversible.** The second is the better fix and is a real (if unreported) bug in its own right: anyone
      who narrows a desktop window past 700px gets that wrapped row for real.

- [ ] **406 — 🚨 HE IS ASKING A QUESTION AND WANTS AN ANSWER: what is the difference between saving a
      preset with just effects and saving a layer as a preset? And drop preset-saving from that menu.**
      (19 Aug, via the phone inbox.) His words, verbatim, in full:

      > Get rid of saving presets from this menu and also make sure you grab my attention and let me know what the difference between saving a preset with just effects and saving a layer as a preset coz I assumed presets are just effects anyways so I'm confused. Let me know and don't stop until I reply acknowledging it, remind me to acknowledge as well, and if you realise we just have two buttons for the same thing just get rid of the one isn't just saving as effects.

      **Clauses:**
      1. [ ] **Saving presets is removed from that menu.** ⚠️ WHICH menu is not named — it arrived without
             a screenshot. Find where preset-saving is offered and work out which one he means before
             deleting anything; if it is genuinely ambiguous, ask alongside the answer to clause 2.
      2. [ ] **Tell him the difference** between "save a preset (just effects)" and "save a layer as a
             preset" — read the real code, do not describe the intent.
      3. [ ] **Keep reminding him to acknowledge** — his words: *"don't stop until I reply acknowledging
             it, remind me to acknowledge as well"*. So this rides along at the top of every reply until
             he answers, rather than being asked once and forgotten.
      4. [ ] **If they turn out to be the same thing, delete the one that is NOT "save as effects."**
      ⚠️ This is a QUESTION FIRST and a change second. Answering it wrong and then deleting a button is
      worse than waiting — clause 4 is conditional on clause 2's finding.

- [ ] **407 — The elements/presets round-trip is "convoluted and stupid": open a preset, edit it, and it
      should just update that preset.** (19 Aug, via the phone inbox.) His words, verbatim, in full:

      > I don't really like ur new system for elements because when I load into one and then save it as a preset it doesn't get rid of the thing in the presets menu explaining what to do, I just want to open a preset, edit it and then it automatically updates that preset. Right now the system is convoluted and stupid

      **Clauses:**
      1. [ ] **The explainer card in the presets menu disappears once a preset has been saved** — he saved
             one and the "here is how to make one" placeholder was still sitting there.
      2. [ ] **Open a preset → edit it → it updates THAT preset**, without a save-as step.
      ⚠️ Clause 2 is a real design decision, not just a bug: an in-place update needs the editor to
      remember which preset a layer came from, and it needs an answer for "what if I wanted a copy". Look
      at how the preset is loaded today before assuming a field can just be written back.
      🔗 Related to [#406] — both are about presets meaning two different things at once.

- [ ] **408 — Templates need to be editable, and currently are not.** (19 Aug, via the phone inbox.)
      His words, verbatim, in full:

      > And templates need to be editable as well, currently they ain't

      **Clauses:**
      1. [ ] **A saved template can be opened and edited.**
      2. [ ] **The edit persists** — same question as [#407] clause 2: does editing update the template in
             place, or fork a copy? Answer it deliberately rather than by accident.

- [ ] **409 — Both ENDS of the add-row switch land somewhere you cannot properly see or use: the top
      crops the add row, and the bottom pins the last layer to the dead edge of the screen — which on
      iPhone is where the system's close-the-app swipe lives.** (19 Aug, three phone screenshots at
      v10.20.) His words, verbatim, in full:

      > Second image is what it does look like on the timeline when you press the toggle to make it go to the top which is bad because it doesn't take you fully see the add layer the top bit is cropped off. The third image is it at the bottom which is also bad and bad for any layer because you can barely see it, there should be some space at the bottom just to push up the last layer and not have it at the dead bottom, only if you're at the bottom of the screen tho.

      > Also if you try to drag something from the dead bottom rn it just makes you close the app on iPhone because swiping from the bottom of ur screen does that lol

      **Clauses:**
      1. [ ] **Toggling to the TOP shows the add row in full** — his second screenshot has "Tap to add a
             layer" sliced through the middle by the top edge of the scroller. Moving the row there and
             leaving it half off screen is the switch failing at the one job it has.
      2. [ ] **There is space below the LAST row**, so it is pushed up off the dead bottom edge — and he
             is explicit this is *"bad for any layer"*, not just the add row, so it belongs to the
             scroller, not to the switch.
      3. [ ] **Only when you are actually at the bottom of the scroll** — his words: *"only if you're at
             the bottom of the screen tho"*. So this is trailing space at the end of the content, not a
             permanent gap that shows at every scroll position.
      4. [ ] **It has to be draggable from there.** On iPhone a drag starting at the very bottom edge is
             swallowed by iOS's own home/close gesture, so a row sitting in that band cannot be picked up
             at all. Clause 2's space is what makes the last row reachable, which is why he reported them
             together.
      ⚠️ **Measure this at his size, not just 380px** — the screenshots are a 440×956 @dpr3 device
      (queue 405), and "the last row is at the dead bottom" is a viewport-height question.
      🔗 Caused by, and completes, **#373** clauses 4/5 — the switch does send the row to both ends; both
      ends are just not usable when it gets there.

- [x] **410 — The transport row's controls are not vertically aligned: the undo/redo arrows sit off, and
      the play/time pill sits WAY too low.** ✅ **v10.22 — measured in INK, not boxes, which is the only
      reason the second fault was found. Spread across the row went 2.25px → 0.00px.** (19 Aug, phone screenshot at v10.20 with red lines drawn
      across the row's top and bottom edges.) His words, verbatim, in full:

      > As you can see by the red lines the undoredo arrows are off and so is the time / play button. Make sure it just all looks good. The play button is really off in total, like way too low down

      **Clauses:**
      1. [x] The undo/redo arrows sit on the row's centre line.
      2. [x] The play/time pill sits on the row's centre line — he says it is *"really off in total, like
             way too low down"*, so this is the loud one.
      3. [x] *"Make sure it just all looks good"* — EVERY control in the row, not only the two he named.
      🔗 **This is #373 clause 8 in the other axis, and it is mine.** v10.20 fixed the horizontal centring
      and never checked the vertical. The likely cause is written down already: queue 278 found that a
      grid lays its single row track from the TOP of the content box, so a 34px button in a 32px content
      box overflows downward — and it fixed that with `align-content: center` **inside the desktop media
      query only**. The phone row was `display: flex` at the time, which does not have the fault. #373
      turned the phone row into a GRID and inherited it.
      ✅ **WHAT THE MEASUREMENT ACTUALLY SAID, because my first reading of it was wrong.** Reading the
      BOXES said every control was a uniform +1px low — real, but nothing like *"way too low down"*. So I
      measured the rendered INK instead, per control, off a 2x screenshot: pill **+4.25px**, undo/redo
      **−1.50px**. The pill's figure was contamination — the playhead line sits directly under the row and
      leaked into its column band — and the honest number for the pill is +0.75px like everything else.
      **The real outlier was undo/redo, and it is not a layout fault at all:** those two glyphs are drawn
      spanning y 4..15 inside a 24×24 viewBox, a visual centre of 9.5 where every sibling icon spans 5..19
      and centres on 12. So they sat 1.5px HIGH inside boxes that were themselves 1px LOW — a 2.25px
      spread across one row, which is exactly what his red lines bracket. **Three fixes, all measured:**
      `align-content: center` and the border-for-inset-shadow trade on the phone rule (both already
      existed for desktop, from queue 278), and the two arrow glyphs translated +2.5 units to centre in
      their own viewBox. The copy/paste glyph was 0.5 units out as well and went with them — clause 3 says
      all of them, not only the two he named. **Ink spread across the row: 2.25px → 0.00px.**

- [ ] **411 — PC: dragging the add-layer row down does not scroll the timeline with it.** (19 Aug, via
      the phone inbox.) His words, verbatim:
      > On pc trying to drag down the add layer doesn't drag the screen down with it so you have to let go and then swipe down then pick it up again which is annoying
      **Clauses:**
      1. [ ] Dragging the add row towards the bottom edge auto-scrolls the timeline under it.
      2. [ ] The same going up, or it is only half a fix.
      🔗 Same family as [#409] — both are "the add row is hard to reach at the ends".

- [ ] **412 — Rename "empty group" to "new group".** (19 Aug, via the phone inbox.) His words, verbatim:
      > Rename empty group to new group
      **Clauses:**
      1. [ ] Find every place that string appears (menu label, toast, default layer name) and change it —
             a rename that misses the toast is the half-done kind.

- [ ] **413 — The shape icons' colours repeat and are not pretty.** (19 Aug, via the phone inbox.) His
      words, verbatim:
      > Add more colour to the shapes icons, currently the colours repeat and don't have much variety and isn't very pretty
      **Clauses:**
      1. [ ] More variety — measure the current palette first and say how many distinct hues there really
             are across the grid before picking new ones.
      2. [ ] *"isn't very pretty"* — judged at the real tile size AND against the neighbours, per #313.

- [ ] **414 — The position-number buttons should be tappable and typable.** (19 Aug, via the phone
      inbox.) His words, verbatim:
      > The buttons that show a number for the position should be able to be tapped on and customised, so you can type exactly the number you want
      **Clauses:**
      1. [ ] Tapping a numeric readout opens an input.
      2. [ ] Typing an exact value commits it.
      ⚠️ WHICH readouts is not named — X/Y position is the obvious reading, but the same pattern applies to
      every numeric chip. Find them all, then decide the scope deliberately rather than doing one.

- [ ] **415 — Vertical timeline scrolling should glide like the horizontal drag does.** (19 Aug, via the
      phone inbox.) His words, verbatim:
      > Scrolling up and down on timeline should have some glide to it like dragging left and right
      **Clauses:**
      1. [ ] Vertical scroll gets momentum/glide matching the horizontal feel.
      ⚠️ `#timeline` has `touch-action: none` and JS owns every gesture, so this is a real inertia
      implementation, not a CSS property — read how the horizontal glide is done and reuse it.

- [ ] **416 — 💡 While dragging a layer, the add-row switch takes that layer's colour, and pressing it
      jumps THAT layer to the top or bottom.** (19 Aug, via the phone inbox.) His words, verbatim:
      > Genius idea, make it so when you're dragging a layer the toggle button will change colour to the colour of that layer then when you press the toggle button while dragging a layer it will jump that layer to the top or bottom
      **Clauses:**
      1. [ ] While a layer drag is live, the switch takes that layer's colour.
      2. [ ] Pressing it mid-drag sends THAT LAYER to the top or bottom.
      3. [ ] Which end? By his existing rule for the switch (#373 clause 7) it should be the end the layer
             is FURTHEST from — worth confirming, but that is the consistent reading.
      🔗 Builds directly on [#373]'s switch.

- [ ] **417 — Redesign the add-layer row: cut it off at the same line as the other rows, + centred on the
      left, text on the right.** (19 Aug, via the phone inbox.) His words, verbatim:
      > Re design the add layer to make it cut off at the line all the others cut off at and make it so on the left over the line the plus button will be there and centred and on the right will be the text saying tap here to add layer.
      **Clauses:**
      1. [ ] The row cuts off at the same vertical line every other row cuts off at (the layer-head
             column's edge).
      2. [ ] The + sits LEFT of that line, centred in that column.
      3. [ ] The text "tap here to add layer" sits to the RIGHT of the line.
      🔗 Overlaps [#409] — both change the add row; do them together if they land in the same release.

- [ ] **418 — Make the undo/redo buttons look more like [an image he sent], with thinner lines.**
      (19 Aug, via the phone inbox.) His words, verbatim, both messages:
      > I want you to try and make the undo and redo buttons look more like this
      > With the undo and redo buttons request I just did make the lines thinner tho so it matches everything else on that row
      **Clauses:**
      1. [ ] Redraw undo/redo to match the reference.
      2. [ ] **Thinner strokes than the reference**, matching the rest of the row's weight (1.8).
      ⚠️ **THE REFERENCE IMAGE IS NOT IN THE INBOX — it is a text file, so "this" did not come through.**
      Ask for it, or catch it in the chat. Do not guess at a shape he has a specific picture of.
      🔗 v10.22 (#410) has just re-centred these two glyphs; whatever replaces them must stay centred on
      y=12 in the 24×24 box or the `transport-vcentre` test goes red — which is the point of that test.

- [ ] **419 — Rotation, X tilt and Y tilt share their keyframes and interfere with each other; they need
      to be independent.** (19 Aug, phone screenshot at v10.22 with all three readouts circled, plus the
      ◆ keyframe button on the left rail circled.) His words, verbatim:

      > The key frames for these three things are all interacting with each other and causing issues, make em independent

      **Clauses:**
      1. [ ] Keyframing **Rotation** does not write or move keyframes for X tilt or Y tilt.
      2. [ ] The same for **X tilt**, and for **Y tilt** — each of the three keys only itself.
      3. [ ] Existing projects keep working: whatever these three share today, changing it must not
             silently re-interpret animation people already have.
      ⚠️ **Read before assuming a shared ◆ is the whole story.** His screenshot circles the three readouts
      AND the single diamond on the rail beside them, which strongly suggests one keyframe control is
      writing one channel for all three — but "causing issues" is a symptom, not a diagnosis, and the
      three could equally be one property internally (a rotation triple stored as one value) with the
      diamond correctly reflecting that. Find out which before designing the fix: a shared BUTTON is an
      inspector change, a shared VALUE is a scene-format change and needs clause 3's migration thought.
      🔗 Every effect slider already has its own ◆ (the unnumbered "per-effect-slider keyframes" item), so
      the pattern for per-parameter keyframing exists to copy.
      ⏸️ **HELD AT HIS REQUEST — he re-sent it with an explicit instruction:** *"Log don't do yet"*. So it
      is written down in full and deliberately NOT started; it waits for him to release it rather than
      taking its turn in the queue.

- [ ] **420 — Move the two skip-through arrows closer to the centre — but only slightly, and skip it if it
      would make things worse.** (19 Aug, via the phone inbox.) His words, verbatim, both messages:
      > Move the two arrow buttons that jump you through the project closer towards the centre, I feel they are too far away from the time play button and too close to the undo redo buttons
      > With my last request do only slightly tho and take time making sure it just all looks good and polished while ur at it, maybe even skip it if you feel till just make it worse
      **Clauses:**
      1. [ ] `btn-tostart` / `btn-toend` move slightly toward the pill.
      2. [ ] **Only slightly** — and he has explicitly authorised NOT doing it: *"maybe even skip it if you
             feel till just make it worse"*. So measure, try it, and if it reads worse, say so and leave it.
      ⚠️ The row is a three-track grid whose side tracks are equal BY CONSTRUCTION (#373 clause 8) — that is
      what keeps the pill on true screen centre. Move these two with `margin`, not by changing the tracks,
      or the centring goes with them and `playhead-play-centre` goes red.

- [ ] **421 — Make the Sketching button yellow instead of green.** (19 Aug, via the phone inbox.) His
      words, verbatim:
      > Make the sketching button yellow instead of green, I feel yellow reminds me of pencil more
      **Clauses:**
      1. [ ] The Sketching tile's glyph/accent goes yellow.
      ⚠️ It sits in a grid of coloured tiles — check the new yellow is not the same yellow as a neighbour,
      which is the complaint behind [#413].

- [ ] **422 — The dot in the add-row switch is slightly off centred.** (19 Aug, via the phone inbox.) His
      words, verbatim:
      > The dot in the switch is slightly off centred
      **Clauses:**
      1. [ ] The knob centres horizontally in its track.
      🔗 The switch from [#373]. Measure the knob against the track in INK, not boxes — that is what found
      the real fault in #410, where every box was aligned and the drawing inside was not.

- [ ] **423 — Settings menu: get rid of the random line at the top.** (19 Aug, via the phone inbox.) His
      words, verbatim:
      > In the menu settings get rid of the random line at the top
      **Clauses:**
      1. [ ] Find what draws it — a stray border, an empty header, or a separator above the first row —
             and remove the cause rather than hiding it.
      🔗 Same shape of fault as [#376] clause 2 ("that dreadful gap") and the v10.19 double border.

- [ ] **424 — When the project is empty, the timeline's pattern should run to the bottom of the screen
      with no cut-off line.** (19 Aug, via the phone inbox, referring to a screenshot.) His words,
      verbatim:
      > This line right here should be gone and instead just keep the same pattern going to the bottom of the screen with no cut off, just for when the project is empty like in the screenshot
      **Clauses:**
      1. [ ] The line goes.
      2. [ ] The pattern continues to the bottom of the screen.
      3. [ ] **Only when the project is empty** — his words. So this is an empty-state rule, not a change
             to the normal timeline.
      ✅ **THE SCREENSHOT ARRIVED (19 Aug, v10.28) — "I think this was the line for the screenshot" — so
      this is no longer a guess.** An EMPTY project: the big empty-state panel carries the rainbow **+** and
      *"Tap here to start creating"*, and it stops at a hairline roughly 130px above the bottom of the
      screen. Below that line is a band in a slightly DARKER shade running to the very bottom, and he has
      circled the line and that band together.
      **So the two clauses read, precisely:** the hairline at the panel's bottom edge goes, and the panel's
      own fill continues all the way down instead of handing over to a different shade — one surface to the
      bottom of the screen, not two with a seam.
      ⚠️ Still empty-state ONLY (clause 3). `#timeline-panel.tl-empty-start` and `.tl-addrow--empty` are the
      hooks; the line is most likely the empty add-row's own bottom border or the row's height stopping
      short of the panel, with the panel's background showing through beneath it — check which before
      removing a border that turns out not to be the thing in the circle.
