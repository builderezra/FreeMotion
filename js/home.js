/* FreeMotion — Home screen (project browser).
 * Full-screen overlay above the editor: all projects at a glance (thumbnail cards), plus a
 * Templates tab. Backed by FM.projects / FM.templates (storage.js). The editor stays mounted
 * underneath — opening a project just swaps the scene and hides this overlay.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  /* ---------- THE TRAVELLING EDGE-LIGHT, built and FITTED in one place -------------------------
   * Ezra, originally: "make it so the project that's open, along the border of it has a moving glint
   * that follows around it" (queue ~110), then the same light on the open add-menu tab (queue 155) and
   * on the sound-effects and record-voice sheets (queue 291). Four hosts, one signature — the CSS has
   * carried a note for three releases about what happens when surfaces meant to feel identical each get
   * their own copy, and all four still hand-built the same two elements.
   *
   * QUEUE 304 IS WHAT "FITTED" MEANS, and it is why this is a function rather than four copies of two
   * lines. His words: *"The circle that moves around the sound effects menu stops halfway and like
   * glitches a little bit"*, and *"It also kind of glitches out on the record voice menu"*.
   *
   * The light is one bright wedge of a conic gradient painted on a box that SPINS behind a ring-shaped
   * mask. For the light to reach every part of the ring, that box has to still cover the host at every
   * angle — so it must be a SQUARE at least as big as the host's diagonal. It was sized at 140% of the
   * host on each axis, which covers a card and stops covering anything tall the moment it turns.
   * Measured on the sound-effects sheet at 390x800: card 354x688, comet box 496x963, and the ring needs
   * 774 of diagonal — at 90° the box fell 96px short, so for a stretch of every single turn the light
   * had nowhere to be at the top and bottom. That is the "stops halfway".
   * There was a second fault stacked on it, from the same override: the box was centred with
   * `margin-top: -70%`, and PERCENTAGE MARGINS ALL RESOLVE AGAINST WIDTH — top and bottom included. On
   * a 354-wide, 963-tall box that is -248px where half the height is 481, so the comet was orbiting a
   * point 233px above the middle of the card. Both are gone: the size is measured here, and the
   * centring is a transform, which cannot be fooled by an aspect ratio.
   *
   * 1.5 rather than the exact diagonal because √2 ≈ 1.415 is the worst case and a little margin costs
   * nothing — the box is masked down to a 1.5px ring either way.
   * A ResizeObserver rather than a one-shot measurement because the host is usually NOT in the document
   * yet when its ring is built (the sheets append the ring to a detached card), so the first read is
   * 0x0; the observer is what makes the number arrive at all, and it keeps it right if the window is
   * resized while the sheet is open. Where there is no observer the CSS falls back to what it did
   * before, which is correct for the card-shaped hosts and no worse for the others.
   */
  FM.glintRing = function (host, cls) {
    if (!host) return null;
    const g = document.createElement('span');
    g.className = cls;
    g.setAttribute('aria-hidden', 'true');   // decoration: the OPEN badge / .active carry this for a reader
    g.appendChild(document.createElement('i'));
    host.appendChild(g);
    const spin = g.firstChild; let up = false;
    const fit = () => {
      const r = host.getBoundingClientRect();
      const d = Math.ceil(Math.max(r.width, r.height) * 1.5);
      if (d > 0) g.style.setProperty('--glint-d', d + 'px');
      if (d > 0 && !up) phase();
      up = d > 0;
    };
    /* ⚠️ EVERY RING STARTS AT A RANDOM POINT OF ITS ORBIT — queue 589. Ezra: *"the shiny outline starts
       playing from the top left but I feel it add this vibe of constantly resetting, coz it starts again
       at the top left each time - make it so it spawns at a random paint of the spin cycle, this will
       make it feel less janky."*
       A freshly-created element starts its animation at t=0, so the comet was at the same place on every
       single tap — which is exactly the "constantly resetting" he is describing.
       ⚠️ **A NEGATIVE delay, not a positive one.** Negative starts the animation already part-way
       through; positive would make it WAIT, which is the opposite of what he asked for and would read as
       the ring being broken for the first second.
       ⚠️ **THE DURATION IS READ OFF THE ELEMENT, NEVER HARD-CODED.** It is 3.8s today in four different
       rules (hm/am/sfx/vr-glint); a literal here would be a second copy of a number that must agree
       forever, and it would silently stop randomising the moment anyone changed the speed of one of them.
       ⚠️ **This is the one place every glint ring in the app is built**, so all four get it — the same
       reason it was centralised in queue 304.
       ⚠️ **AND IT IS ASKED WHEN THE RING COMES UP, NOT WHEN IT IS BUILT.** Most cards are drawn before they stand in the page (the Add menu, Home's
       open card, Sound Effects, the recorder), and there an element has no animation to read the length of: those rings got no delay and began at the top
       left as before, except on a tab pressed inside an open menu. fit() runs again when the card first has a size (the observer below, before the frame is
       painted), and once more each time a hidden card is shown, so no two openings look alike. */
    function phase() {
      const dur = parseFloat(getComputedStyle(spin).animationDuration) || 0;
      if (dur > 0) spin.style.animationDelay = (-(Math.random() * dur)).toFixed(3) + 's';
    }
    fit();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(fit);
      ro.observe(host);
      g._fmGlintRO = ro;    // held on the ring, so it is collected with it when the host goes
    }
    return g;
  };

  let root = null, grid = null, tab = 'projects';
  /* multi-select for bulk delete / duplicate. ⚠️ THIS SAID "(projects tab only)" UNTIL v13.61 AND HAD
     BEEN WRONG SINCE v5.04 — `render()` says "Select works on EVERY tab now". A stale comment is not
     harmless: queue 617's first diagnosis quoted this line as the CAUSE of "you can't do the select
     delete", and the real cause was that draft cards never called `selectify`. */
  let selectMode = false;
  const selected = new Set();             // ids ticked while in select mode
  let query = '';                         // live search text ('' = not searching)

  /* ---------- home → project PUSH ---------------------------------------------------------------
   * Ezra: "when you tap on a project the project that you tapped on swipes to the left and then the
   * project actual screen comes in by swiping from the right."
   *
   * Five moving parts, all of them CSS (see the fm-push block in styles.css) — this file only
   * stamps and unstamps classes:
   *   .fm-card-press  on pointerdown, synchronously, so the card answers the finger on that frame
   *   .fm-intro-cut   on a card tapped mid-entrance: the entrance is dropped so the press can be seen
   *   .fm-card-lead   on the tapped card: it leaves ahead of its own screen
   *   .fm-lead-cold   + on a lead whose press was never painted, so it leads from rest, not from .965
   *   .fm-push-out / .fm-push-in  on #home-screen / #app: the two screens crossing
   *
   * The press is the whole hand-off and it is the part that has been wrong every round. An open is async —
   * the media has to decode — so between the finger lifting and the push starting there can be a
   * second or more with nothing else moving, and the press is the only thing telling the user their
   * tap landed. So it has an OWNER (pressHeld) for the length of that wait, and the push starts the
   * lead from wherever the press actually left it (pressPainted). Every path that gives the press up
   * without handing it to a push eases it back rather than snapping.
   *
   * The push is armed only by the paths that actually LAND YOU IN A PROJECT. Every other caller of
   * close() (text-edit's guard, settings' import, the test harnesses) gets the old instant close,
   * unchanged, because they are not a screen transition and several of them measure the editor on
   * the very next line.
   *
   * TEARDOWN IS NOT OPTIONAL. #app carries a transform for the length of the push, and a transform
   * makes an element the containing block for every position:fixed descendant — leave it on and the
   * editor's sheets, FAB and menus are re-rooted to #app forever. endPush() therefore runs from
   * animationend AND from a timer backstop AND from open(), and it always strips both.
   */
  /* Ezra: "I need the animation for when you open a project to be a bit slower". 280 -> 380.
     Published to CSS as --fm-push-ms just below, so the stylesheet's durations and this constant
     cannot drift apart — this number also drives the backstop timer, and a backstop that fires before
     the animation it guards leaves a stranded transform on #app. */
  const PUSH_MS = 380;
  /* ═══ THE OPEN-PROJECT FRAME PROBE (queue 508). Ezra, three times: "the animation when opening a
   * project still looks really janky" — and on 1 Sep he confirmed it on his phone at v14.10, where the
   * same transition measures 0 frames over 33ms out of 56 on this Mac, with sixteen cards, with and
   * without the card blur. #95, #125 and #387 hit the same wall: a lag that only exists on his device
   * cannot be fixed by measuring here. So, the playback watchdog's answer — instrument it ON his phone
   * and put the reading behind Settings → Copy. Every rAF timestamp from the moment the push starts
   * (the card begins to glide) until 400ms after the home screen is gone (the editor's first build lands
   * inside that tail, which is the suspect the entry names) is recorded, and the report says how many
   * frames were long, how long, and WHEN — so "phase 2 joining while the editor builds" is a number, not
   * a theory. Nothing here changes the transition. */
  const OPEN_TAIL_MS = 400;
  const openProbe = (function () {
    let t = [], raf = 0, live = false, tailUntil = 0, meta = null;
    function tick(now) {
      t.push(now);
      if (live || now < tailUntil) raf = requestAnimationFrame(tick);
      else { raf = 0; finish(); }
    }
    function begin(info) {
      if (raf) cancelAnimationFrame(raf);
      t = []; live = true; tailUntil = 0; meta = info || {};
      raf = requestAnimationFrame(tick);
    }
    function settle() { if (!live) return; live = false; tailUntil = performance.now() + OPEN_TAIL_MS; }
    function cancel() { if (raf) cancelAnimationFrame(raf); raf = 0; live = false; t = []; }
    function finish() {
      if (t.length < 2) return;
      const gaps = []; for (let i = 1; i < t.length; i++) gaps.push(t[i] - t[i - 1]);
      const sorted = gaps.slice().sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      const worst = sorted[sorted.length - 1];
      const long = []; gaps.forEach((g, i) => { if (g > 33) long.push(Math.round(t[i] - t[0]) + 'ms:' + Math.round(g)); });
      const ver = (document.querySelector('.brand .ver') || {}).textContent || '';
      const lines = [
        'FreeMotion open-project report ' + new Date().toISOString().replace('T', ' ').slice(0, 19) + (ver ? ' ' + ver.trim() : ''),
        'device      ' + innerWidth + 'x' + innerHeight + ' @' + (devicePixelRatio || 1) + 'x  hidden=' + document.hidden + '  ' + (navigator.userAgent || '').replace(/Mozilla\/5\.0 /, '').slice(0, 90),
        'scene       cards on screen ' + (meta.cards == null ? '?' : meta.cards) + ', layers in the project ' + (meta.layers == null ? '?' : meta.layers),
        'frames      ' + t.length + ' over ' + Math.round(t[t.length - 1] - t[0]) + 'ms (push ' + (meta.pushMs || '?') + 'ms + ' + OPEN_TAIL_MS + 'ms tail)',
        'frame gap   median ' + med.toFixed(1) + 'ms, worst ' + worst.toFixed(1) + 'ms',
        'long frames ' + long.length + ' over 33ms' + (long.length ? '  at ' + long.slice(0, 12).join(' ') + (long.length > 12 ? ' …' : '') : ''),
        'verdict     ' + (worst <= 34 ? 'smooth here' : long.length <= 1 ? 'one hitch' : 'janky: ' + long.length + ' long frames'),
      ];
      try { localStorage.setItem('fm.lastOpenReport', lines.join('\n')); } catch (e) {}
    }
    return { begin: begin, settle: settle, cancel: cancel, last: function () { try { return localStorage.getItem('fm.lastOpenReport') || ''; } catch (e) { return ''; } } };
  })();
  FM._openProbe = openProbe;   // seam: the suite drives a push and reads the report back
  /* THE PROJECT ARRIVES MORE SLOWLY THAN THE LIST LEAVES (queue 459). Ezra: *"I want it so the project
     swipes to the left first with a smooth animation that is well designed, and then after it does the
     swipe to the left the project opens from the right smoothly and slowly, currently it's very cutty
     and they move at the same time and it's just off"*.
     Two separate complaints in that sentence — they overlap, and the arrival is not slow — so there are
     two numbers now instead of one. */
  const PUSH_IN_MS = 520;
  let pushOutAt = 0;      // when phase 1 began; phase 2 waits for it to finish. See armPushIn.
  // The two long waits, in one mutable object rather than as consts, so the regression suite can
  // drive the abandon path without sleeping for eight seconds. Nothing in the app writes to it.
  //   release — a finger lifted off a card that then opened nothing (see releasePress)
  //   stuck   — an open that never settled at all (see holdPress and openAbandoned)
  const WAIT = { release: 600, stuck: 8000 };
  /* ⚠️ A PUSH THAT NEVER FINISHES MUST NOT BE ABLE TO PERSIST (queue 553). Ezra sent a photograph of the
     app half-drawn: the HOME screen filling the left ~78% and the EDITOR squeezed into a strip down the
     right — both on screen at once, which is phase 1 done and phase 2 never arriving.
     There WAS a stuck watchdog, and it is not enough. `waitTimer` is shared: `armPushIn` clears it on its
     first line and then re-uses it for its own phase-1 wait, so between those two moments — and on any
     path that clears it without re-arming — nothing is left guarding the parked state. `pushTimer` does
     not help either: it is armed INSIDE armPushIn, so it only ever guards a phase 2 that has already
     started. The one state with no guard is exactly the one he photographed.
     ⚠️ COULD NOT REPRODUCE IT, and that is stated rather than glossed: 8 stress cycles of leave/re-open
     at varied timings all completed cleanly at v12.66. His shot is v12.43. So this is not "the fix" —
     it is the guarantee that the state cannot survive whatever caused it, which is the only honest thing
     to build without a repro.
     Its own timer, cleared ONLY by endPush, and it FINISHES the push rather than aborting it: the
     project has almost certainly loaded by then, and showing him the editor is recoverable where leaving
     both screens up is not. */
  let strandedTimer = 0;
  const STRANDED_MS = 9000;   // longer than WAIT.stuck, so the ordinary abort path still goes first
  let pushTimer = 0, pushLead = null, pressEl = null, pressTimer = 0, closing = false;
  // The waiting phase's own backstop (queue 128) — see startPush. It replaces the press backstop on
  // the split path: the press is handed to the push on the tap, so an open that never settles no
  // longer strands a pressed card, it strands the whole transition.
  let waitTimer = 0;
  // Deferred card-thumbnail capture — see the note in open(). (queue 128)
  let thumbTimer = 0, thumbIdle = 0;
  /* True for the whole of a two-phase push. #home-screen is the honest end-of-push signal for a
   * one-shot push because both motion modes animate it — but when the editor waits for a load, home
   * finishes FIRST and its animationend would end the push with the editor barely into its entrance.
   * On this path the arriving editor owns the ending instead (onAppPushEnd). (queue 128) */
  let splitRun = false;
  let afterPush = null;   // what comes once the move is over: a template asking for his media (459). Dropped when he is back on Home before that
  // Who owns the press, and has it actually been seen. Both are load-bearing:
  //   pressHeld    — an async open (project / template / element) has taken the press for the length
  //                  of its wait. While it is set NOTHING else may move or drop the press: not a
  //                  second tap on the same card, not a tap on a different card, not the release
  //                  timer. Before this existed a second tap threw the press away and the push then
  //                  snapped the card back to scale(.965) in one frame (numbers on openProject).
  //   pressPainted — has the pressed card been on screen for a whole frame? Only then can the push
  //                  start the lead from the pressed scale. A keyboard Enter, or a tap whose open
  //                  finishes inside the same task, never paints the press, and starting the lead
  //                  from .965 in that case is a pop in the other direction (see startPush).
  let pressHeld = false, pressPainted = false;
  // Declared up here rather than beside openProject because setPress reads it: a second card tapped
  // while the first is still opening must not steal the press even before holdPress has run.
  let _opening = false, _openingAt = 0;
  // …and a way OUT of it. `_opening` is cleared in openProject's `finally`, which means it is never
  // cleared at all if FM.projects.open()'s promise simply never settles — a decode that hangs, a
  // rejected media permission that leaves a dangling await. Before this, that stranded the whole home
  // screen for the rest of the session: setPress returned early on `_opening` forever, so NO card
  // ever showed a press again, on any tab, and every tap was silently dropped. Past WAIT.stuck the
  // press backstop has already eased the card off and nothing on screen is holding the wait, so the
  // open is treated as abandoned: presses answer again and a fresh tap is allowed to try. Inside the
  // window the guard is exactly as it was — two overlapping open() loads leaked media and raced
  // refreshAll, which is the whole reason it exists.
  function openAbandoned() { return _opening && (Date.now() - _openingAt) > WAIT.stuck; }

  // ease=true lets the card glide back to rest (see .fm-card-unpress) instead of snapping. Used by
  // every path that gives the press up WITHOUT handing it to a push; the hand-off itself is instant,
  // because fm-push-lead takes the transform over on that same frame.
  function clearPress(ease) {
    clearTimeout(pressTimer); pressTimer = 0;
    pressHeld = false; pressPainted = false;
    const card = pressEl; pressEl = null;
    if (!card) return;
    card.classList.remove('fm-card-press');
    if (!ease) { card.classList.remove('fm-card-unpress'); return; }
    card.classList.add('fm-card-unpress');
    setTimeout(() => card.classList.remove('fm-card-unpress'), 260);
  }
  // A CARD YOU HAVE YOUR FINGER ON IS NO LONGER ENTERING. The once-per-session entry stagger
  // (stampIntro, below) runs @keyframes hm-rise, which animates TRANSFORM — and a running animation
  // always beats a plain declaration, so for as long as it plays `.hm-card.fm-card-press { transform:
  // scale(.965) }` does literally nothing. Measured on a real cold launch at 380x800 — splash played,
  // dismissed by tapping it, Input.dispatchTouchEvent, per-frame computed style, top level: press
  // class on at 79.5ms and the card sat at scale 1.0000 for 14 consecutive frames / 232ms, then the
  // push arrived at 311.5ms and jumped it 1.0000 → 0.9650 in ONE frame. With a slower open the press
  // stayed invisible for 34 frames / 533ms and then popped on its own the instant hm-rise ended.
  // Two animations fighting over one property cannot be arbitrated, so the entrance is DROPPED on
  // this card instead: removing .hm-in cancels it, nothing fills forwards, and the card lands exactly
  // where the entrance was taking it. Only its OPACITY is eased on the way (see .fm-intro-cut) — a
  // card caught at 8% would otherwise flash to solid on the same frame. The transform deliberately
  // does NOT ease: the press is answering a finger and has to land on that frame.
  function cutIntro(card) {
    if (!card.classList.contains('hm-in') && !card.classList.contains('hm-in-fab')) return;
    card.style.setProperty('--cut-from', getComputedStyle(card).opacity);   // read BEFORE the cancel
    unstampIntro(card);
    card.classList.add('fm-intro-cut');
    setTimeout(() => { card.classList.remove('fm-intro-cut'); card.style.removeProperty('--cut-from'); }, 200);
  }
  function setPress(card) {
    // An open in flight owns the press. A second tap — on that card or on any other — is ignored
    // rather than moving the acknowledgement onto a card that is not the one loading; openProject
    // ignores the tap itself for the same reason, so moving it would be a lie either way.
    if (pressHeld || (_opening && !openAbandoned())) return;
    if (pressEl === card) return;
    clearPress();
    pressEl = card; pressPainted = false;
    card.classList.remove('fm-card-unpress');
    cutIntro(card);                        // or the entrance animation owns transform and the press is invisible
    card.classList.add('fm-card-press');   // synchronous: no rAF, no transition — see styles.css
    // One frame later the press is really on screen, and only then may the push start the lead from
    // the pressed scale. rAF callbacks run before that frame's paint, so this is exactly "a frame
    // happened between the press and the push".
    requestAnimationFrame(() => { if (pressEl === card) pressPainted = true; });
  }
  // The release arms a 600ms timer to drop the press (see projectCard's pointerup). That timer is for
  // a tap that never opens anything — it must NOT fire while an open is actually running, and an open
  // routinely runs longer than 600ms because the project's media has to decode. Measured on a 900ms
  // open before this existed: press on at t=42, dropped at t=756, then 335ms of completely dead screen
  // (card back at transform:none, nothing else moving), and at t=1108 the push started and snapped the
  // card back to scale(.965) in ONE frame — the popped frame this whole hand-off is designed to avoid.
  // So anything that takes the tap and then goes async calls this to take the press with it, and hands
  // it to startPush (which clears it) or drops it itself when it gives up.
  function releasePress(card) {
    if (pressHeld || pressEl !== card) return;   // an open already owns it, or this is not its card
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => clearPress(true), WAIT.release);
  }
  // "That tap turned out not to be a tap" — a drag, a pointercancel, a select-mode tick. Never takes
  // the press off a card that an open is still waiting on.
  function cancelPress(card) {
    if (pressHeld) return;
    if (card && pressEl !== card) return;
    clearPress(true);
  }
  // The long backstop is not the mechanism, only insurance: a load that never settles at all must not
  // leave a card pressed for the rest of the session. It hands over CLEANLY — the press eases off
  // (no snap) and pressPainted goes with it, so a push that finally arrives at t=12s leads from rest
  // instead of jumping back to the pressed scale on its first frame.
  function holdPress() {
    clearTimeout(pressTimer);
    pressHeld = !!pressEl;
    pressTimer = pressEl ? setTimeout(() => clearPress(true), WAIT.stuck) : 0;
  }
  // Everything the once-per-session entry stagger leaves on an element (stampIntro, below: the .hm-in
  // class plus an INLINE animation-delay, 0.49s on the first card). An inline delay outranks every
  // stylesheet rule, and fm-push-lead is declared `both` — so a lead card still carrying one holds
  // its `from` state for the whole push and never moves. Measured on a real cold launch at 380x800,
  // before this call existed: computed animation-delay during the push 0.49s, card-minus-home offset
  // 22.09px on the first push frame and 22.09px on the last, i.e. EXTRA LEAD 0.00px and opacity
  // 1 → 1. The headline of the whole feature, absent on the one launch every new user sees.
  // Two call sites, both load-bearing: setPress (via cutIntro) so the press can own the transform,
  // and startPush so the lead is not frozen by an inherited delay. ONE line clears both halves of the
  // stamp — assigning '' to the `animation` SHORTHAND removes every longhand it covers, delay
  // included, so the `n.style.animationDelay = ''` that used to sit above it was dead code (which is
  // why mutating it never turned the suite red).
  function unstampIntro(n) {
    n.classList.remove('hm-in', 'hm-in-fab');
    n.style.animation = '';   // clears the inline animation-delay stampIntro wrote, and any other longhand
    /* …and it must STAY unstamped (queue 222). Removing the class is not enough on its own: stampIntro
     * re-stamps every card in the grid whenever the list is re-entered, so a card that has already
     * begun a push can have `hm-in` — and with it an entrance DELAY of up to 0.82s — put straight back
     * on. The lead animation then inherits that delay and has not started when the push is scrubbed to
     * 280ms, which is exactly the diagnostic the flaky test captured: `state=paused ct=280` with the
     * card still carrying `hm-in` and the transform still identity, about one run in five.
     * A flag on the node is the smallest honest fix: the element itself is the thing that must not be
     * re-stamped, so the element carries the answer. */
    n._fmNoIntro = 1;
  }
  // hide=true finishes the push (the home screen goes away); hide=false just unwinds it, which is
  // what open() needs when you come back before the 280ms is up.
  function endPush(hide) {
    const then = hide ? afterPush : null; afterPush = null;
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = 0; }
    if (waitTimer) { clearTimeout(waitTimer); waitTimer = 0; }
    if (strandedTimer) { clearTimeout(strandedTimer); strandedTimer = 0; }   // queue 553 — see armStrandedGuard
    splitRun = false;
    // A pop and a push are mutually exclusive, and fm-pop-out is `animation-fill-mode: both` — so if a
    // pop is still classed on when a push begins or ends, its FINAL frame stays applied to #app. Even
    // at the identity matrix that is fatal: any transform on #app makes it the containing block for
    // every position:fixed panel in the editor, which then positions against #app instead of the
    // viewport. The suite caught exactly that, reporting "matrix(1, 0, 0, 1, 0, 0)" after a push.
    endPop();
    const app = document.getElementById('app');
    if (root) { root.classList.remove('fm-push-out'); if (hide) root.classList.add('hidden'); }
    if (hide) openProbe.settle(); else openProbe.cancel();   // queue 508: keep sampling through the editor's first build; an unwind is not an open
    if (app) { app.classList.remove('fm-push-in', 'fm-push-wait'); app.removeEventListener('animationend', onAppPushEnd); }
    document.body.classList.remove('fm-pushing');
    if (pushLead) {
      pushLead.classList.remove('fm-card-lead', 'fm-lead-cold');
      pushLead.style.removeProperty('--lead-from');
      pushLead = null;
    }
    clearPress();
    closing = false;
    if (then) setTimeout(then, 0);
  }
  /* ---- the POP: the push, run backwards, on the way back to home (v6.27, queue 60) --------------
   * Ezra: "reverse the open animation when returning to home." Opening a project has pushed since
   * v5.x — the card leaves left, the editor arrives from the right — but coming back was instant,
   * so the two directions did not agree and the app felt like it only had a forward gear.
   * The CSS for this already existed and had never been wired: fm-pop-out (the editor leaving right),
   * fm-pop-in (home returning from the left), the #add-fab viewport variant, and the reduced-motion
   * guard. All that was missing was the JS to put the classes on and take them off again.
   *
   * Cleanup is belt-and-braces for the same reason endPush is: animationend does NOT fire if the tab
   * is hidden mid-animation, and a stranded transform on #app is a permanent, unrecoverable bug — the
   * editor would sit a screen to the right forever. So a timer always finishes the job, and endPop is
   * safe to call twice. */
  let popTimer = 0, hasOpened = false;
  function endPop() {
    if (popTimer) { clearTimeout(popTimer); popTimer = 0; }
    const app = document.getElementById('app');
    if (app) app.removeEventListener('animationend', onPopEnd);
    if (app) app.classList.remove('fm-pop-out');
    if (root) root.classList.remove('fm-pop-in');
    document.body.classList.remove('fm-popping');
  }
  /* Take the card's fresh thumbnail once the app has nothing better to do (queue 128).
   *
   * WHEN, and why it is not simply "after the animation": the capture is ~60ms at phone speed, and
   * measured with a plain timer two runs in four still put a frame over 50ms right where you land —
   * you arrive on the grid and it hitches under your thumb. requestIdleCallback spends that time in a
   * gap instead, and the timeout means it can never be starved. The setTimeout is the fallback for
   * browsers without it, and the animation length is the floor either way: dropping a 60ms capture
   * INSIDE a running 380ms animation would be the stutter this whole item is about.
   *
   * The card keeps its previous thumbnail until then, which is a picture of the project you were
   * looking at seconds ago — a far smaller cost than the 81ms stall it replaces. */
  function captureThumbSoon() {
    if (thumbTimer) { clearTimeout(thumbTimer); thumbTimer = 0; }
    if (thumbIdle && window.cancelIdleCallback) { try { cancelIdleCallback(thumbIdle); } catch (e) {} }
    thumbIdle = 0;
    const grab = function () {
      thumbTimer = 0; thumbIdle = 0;
      if (!root || root.classList.contains('hidden')) return;   // left again already — nothing to refresh
      try { FM.projects.touchCurrent(true); } catch (e) {}
      render();
      /* …AND ONLY NOW MAY THE PROJECT'S MEDIA GO (queue 385).
       * This is the ordering hazard that held the whole item up for a day. The capture above RENDERS
       * THE CANVAS to make the card's picture, and it is deliberately late and asynchronous so its
       * ~62ms does not stutter the slide home. Release the media anywhere earlier — in open(), which
       * is where it obviously belongs — and every project card quietly re-captures itself BLANK on the
       * way out, with nothing on screen to say so. Same family as #399 ("a clip does not survive a
       * reload") and much harder to notice. So the release hangs off the END of the capture, which is
       * the last thing that needs the media, and releaseSceneMedia re-checks for itself that the
       * project is still left by the time its own reads return. */
      if (FM.storage && FM.storage.releaseSceneMedia) FM.storage.releaseSceneMedia();
      if (FM.releaseScratchSoon) FM.releaseScratchSoon();   // …and the canvases and planes its effects drew in: up to 100 MB of a 4K project was held for as long as he stayed on Home
    };
    thumbTimer = setTimeout(function () {
      thumbTimer = 0;
      if (window.requestIdleCallback) thumbIdle = requestIdleCallback(grab, { timeout: 1500 });
      else grab();
    }, PUSH_MS + 80);
  }

  /* Ends the pop the moment its animation really finishes, rather than only when a timer says it
     should have (queue 355). The push has had this since it was written — see onPushEnd — and the pop
     was left on a bare setTimeout alone. Every one of these keyframes is `animation-fill-mode: both`,
     so the CLASS is the geometry: leave it on and #app stays translated a full viewport away, as a
     position:fixed z-index 210 box over everything. A timer is fine until the tab is backgrounded
     mid-transition, where it is throttled to seconds — and coming back to a screen that has "moved all
     over the place" is precisely the report. Same filter as onPushEnd: #app is the one element that
     animates on this path, and the card entrances and both backdrop drifts bubble their animationend
     through these same nodes. */
  function onPopEnd(e) {
    if (e.target !== e.currentTarget || e.pseudoElement) return;
    if (e.animationName !== 'fm-pop-out') return;
    endPop();
  }

  function startPop() {
    const app = document.getElementById('app');
    if (!app || !root) return;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;                       // the CSS zeroes these animations anyway; don't even class up
    /* THE POP IS A PHONE BEHAVIOUR TOO (queue 355). His words: "when I exit out of a project the ui
       glitches and moves all over the place. Sometimes when entering a project as well."
       The gate below this function explains, at length, why the PUSH is restricted to phones: it was
       designed and measured at 380/390/414 only, and a verifier caught the unscoped version playing the
       full slide on desktop with #app going position:fixed z-index 210 mid-flight at 1280x720, where
       the Studio layout has its own fixed chrome to collide with. Every word of that applies to this
       direction — `body.fm-popping #app` sets the same position:fixed z-index 210 — and the pop was
       never given the same gate. So on a desktop, LEAVING a project played exactly the animation
       entering it was gated away from, which is why exiting is the half he notices most. Desktop keeps
       the instant swap, in both directions, until that case is measured on its own terms. */
    if (!pushAllowed()) return;
    endPop();                                 // a second Back before the first finished restarts cleanly
    void app.offsetWidth;
    app.classList.add('fm-pop-out');
    root.classList.add('fm-pop-in');
    document.body.classList.add('fm-popping');
    app.addEventListener('animationend', onPopEnd);   // same ref every time, so this registers once
    const ms = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fm-push-ms')) || 380;
    popTimer = setTimeout(endPop, ms + 140);          // backstop only: animationend does not fire on a hidden tab
  }

  function onPushEnd(e) {
    // #home-screen is the one element that animates on BOTH paths (slide and reduced-motion fade),
    // so it — not #app — is the honest end-of-push signal. Filter hard: the card entrances and the
    // two backdrop drifts all bubble their animationend through this same node.
    if (e.target !== root || e.pseudoElement) return;
    if (e.animationName !== 'fm-push-out' && e.animationName !== 'fm-push-fade') return;
    /* …unless the editor has not arrived yet. On the two-phase path (queue 128) the home screen leaves
     * on the tap while the project is still loading, so its animation routinely finishes FIRST — and
     * ending the push here would hide home, unpark the editor and drop the whole transition on the
     * floor mid-load. While #app is parked, the push is not over; onAppPushEnd finishes it instead. */
    if (splitRun) return;   // the editor ends this one — see splitRun
    endPush(true);
  }
  // Returns whether a push actually started — close() uses that as the value of `closing`, so a page
  // with no #app (never happens in the app, does happen in a stripped test page) still closes cleanly.
  // The push is a PHONE behaviour: it was designed, measured and verified at 380/390/414 only, and a
  // verifier caught the unscoped version playing the full 280ms slide on desktop with #app going
  // position:fixed z-index 210 mid-flight at 1280x720 — where the Studio layout has its own fixed
  // chrome to collide with and nothing had been measured. Desktop keeps the instant swap until that
  // case is measured on its own terms.
  let pushAllowed = function () {
    return !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  };

  try { document.documentElement.style.setProperty('--fm-push-ms', PUSH_MS + 'ms'); } catch (e) {}
  try { document.documentElement.style.setProperty('--fm-push-in-ms', PUSH_IN_MS + 'ms'); } catch (e) {}

  /* TWO-PHASE PUSH (queue 128). Ezra: "make it so the animation of the project layer moving to the
   * left happens instantly, so it feels responsive, then smoothly the project should swoop in too."
   *
   * That is a description of a split, and the measurement backs it: openProject awaits the project
   * load and only THEN starts the push, so nothing on screen can move until the load resolves — 28ms
   * on this desktop, **113ms at 6× CPU throttle on a four-layer project**, and it grows with the
   * project. The animation itself was measured smooth at 6× (worst frame 18ms, no frame over 50), so
   * there was never any stutter to fix; the whole complaint is that dead time.
   *
   * Phase 1 runs on the tap: the card and the home screen leave immediately. Phase 2 runs when the
   * load resolves: the editor swoops in.
   *
   * The reason this is a split and not simply "start the push earlier" is the artefact that would
   * cause — #app still holds the PREVIOUS project, so an early push would slide the old project in
   * for 113ms and then swap it underneath the user, which is worse than the wait. So phase 1 also
   * PARKS #app off the right edge (fm-push-wait, a static transform, no animation), which is where
   * fm-push-in would have started it from anyway. What the vacated space shows meanwhile is the theme
   * background that body.fm-pushing already gives #app, not the old project. */
  /* The end-of-push signal for the two-phase path. #home-screen is the honest signal for a one-shot
   * push because it animates on both the slide and the reduced-motion fade — but when the editor waits
   * for a load, home has long since finished, so the arriving editor is the thing that says "done". */
  function onAppPushEnd(e) {
    if (e.pseudoElement || e.animationName !== 'fm-push-in') return;
    const app = document.getElementById('app');
    if (e.target !== app) return;
    endPush(true);
  }

  function armPushIn() {
    const app = document.getElementById('app');
    if (!app || !app.classList.contains('fm-push-wait')) return false;
    if (waitTimer) { clearTimeout(waitTimer); waitTimer = 0; }
    /* ONE MOTION AT A TIME (queue 459). Phase 2 used to start the instant the project had loaded, which
     * is right when loading is slow — the list is still travelling and the join is invisible — and is
     * exactly his complaint when it is fast: a small project loads in a few tens of ms, so both halves
     * ran together and the whole thing read as one cut rather than two moves.
     * So phase 2 waits for phase 1 to actually finish. THIS DOES NOT REINSTATE THE DEAD TIME queue 128
     * removed: that was the CARD not leaving until the load finished, and the card still leaves on the
     * tap. Something is moving at every moment; the two things simply no longer move at once.
     * Re-entered rather than recursed so the guards above run again on the second pass. */
    const since = pushOutAt ? (Date.now() - pushOutAt) : PUSH_MS;
    if (since < PUSH_MS) {
      if (waitTimer) clearTimeout(waitTimer);
      waitTimer = setTimeout(() => { waitTimer = 0; armPushIn(); }, PUSH_MS - since);
      return true;
    }
    app.classList.remove('fm-push-wait');
    app.classList.add('fm-push-in');
    app.addEventListener('animationend', onAppPushEnd);   // same ref every time, so this registers once
    // The backstop starts HERE, not at the tap: it guards the incoming animation, and during phase 1
    // there is no incoming animation to guard. Armed at the tap it could fire mid-load and tear the
    // push down with the editor still parked off-screen.
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushTimer = 0; endPush(true); }, PUSH_IN_MS + 140);
    return true;
  }
  // The load failed, or there is nothing to arm phase 2 with. Put the home screen back rather than
  // leave it dimmed at -24% with the editor parked off-screen and nothing coming.
  function abortPush() {
    const app = document.getElementById('app');
    if (app) app.classList.remove('fm-push-wait');
    endPush(false);
  }

  /* ═══ A PUSH MUST NOT SURVIVE THE APP BEING PUT AWAY (queue 553). Ezra's screenshot: the home screen
   * on the left ~78% and the editor squeezed down the right — both drawn at once — and on 1 Sep he
   * confirmed it still happens "when the app comes back". That is the two-phase push caught mid-flight by
   * the app going to the background: CSS animations pause on a hidden page, so `animationend` never
   * fires; the 9s stranded timer (v12.67) is the only rescue, and a backgrounded tab throttles timers,
   * an iOS PWA freezes them outright — so the picture can sit there for as long as he looks at it.
   * Nothing here listened for the app coming BACK. Now it does: on `pageshow` and on a visibilitychange
   * to visible, a push that is still in flight is FINISHED, not aborted — by then the project has all but
   * certainly loaded, and the editor is recoverable where two half-screens are not (the same call the
   * stranded timer makes). A pop has its own backstop timer and is left alone. */
  function mediaBack() {   // what opening Home let go of the open project's media (queue 385, see close)
    if (!FM.storage || !FM.storage.hydrateSceneMedia) return;
    FM.storage.hydrateSceneMedia({ onlyMissing: true }).then(function (n) {
      if (!n) return;   // nothing was released, or nothing came back — leave the frame alone
      if (FM.loadingDot) FM.loadingDot.check();   // decoding from cold again; say so, as an open does
      if (FM.seekVideosToTime) FM.seekVideosToTime();
      FM.storage.warmReverseCaches();
      if (FM.requestRender) FM.requestRender();
    });
  }
  function finishIfStranded(why) {
    const app = document.getElementById('app');
    const mid = document.body.classList.contains('fm-pushing') ||
      !!(app && (app.classList.contains('fm-push-wait') || app.classList.contains('fm-push-in')));
    if (!mid) return false;
    try { console.warn('[home] a push was still in flight on ' + why + ': finishing it (queue 553)'); } catch (e) {}
    endPush(true); mediaBack();   // #508: the project that was on its way may never come
    return true;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) finishIfStranded('visibilitychange'); });
  window.addEventListener('pageshow', () => { finishIfStranded('pageshow'); });
  FM._finishIfStranded = finishIfStranded;   // seam: the suite stages a parked push and fires the resume events

  function startPush(lead, wait) {
    const app = document.getElementById('app');
    if (!root || !app) { if (root) root.classList.add('hidden'); return false; }
    // PHONE ONLY, and gated HERE rather than in the stylesheet on purpose. Every rule in the push
    // block keys off `fm-pushing` / `fm-push-out` / `fm-push-in`, so withholding the class makes all
    // of them inert at once — correct by construction, where a width-scoped @media block is one more
    // list that the next rule added below it can quietly fall outside of. This repo has been bitten
    // four times by exactly that shape of miss.
    // The behaviour was measured only at phone widths (380/390/414). A verifier found the unscoped
    // version playing the full 280ms slide on desktop, with #app going position:fixed z-index 210
    // mid-flight at 1280x720 — unverified there, and the Studio layout has its own fixed chrome to
    // collide with. Desktop keeps HEAD's instant swap until that case is measured on its own terms.
    // Exposed as FM.home._pushAllowed so the suite can BOTH assert the gate itself (it must be false
    // at desktop width) and override it to exercise the push, because tests/run.html drives the app in
    // a 900px frame where the real gate is legitimately false and no push would ever run.
    if (!pushAllowed()) {
      root.classList.add('hidden');
      return false;
    }
    if (pushTimer) endPush(false);           // a second push on top of a running one: restart it
    pushOutAt = Date.now();                  // phase 2 measures its wait from here (queue 459)
    openProbe.begin({ cards: root ? root.querySelectorAll('.hm-card').length : null, layers: FM.scene && FM.scene.layers ? FM.scene.layers.length : null, pushMs: PUSH_MS + PUSH_IN_MS });   // queue 508
    /* Armed HERE, at the moment the editor is parked, and cleared only by endPush — see STRANDED_MS.
       Every other timer in this file is shared or conditional; this one exists so that no path, however
       it fails, can leave both screens on screen. */
    if (strandedTimer) clearTimeout(strandedTimer);
    strandedTimer = setTimeout(() => {
      strandedTimer = 0;
      const a = document.getElementById('app');
      if (!a || !(a.classList.contains('fm-push-wait') || a.classList.contains('fm-push-in'))) return;
      try { console.warn('[home] the push never finished: finishing it (queue 553)'); } catch (e) {}
      endPush(true); mediaBack();
    }, STRANDED_MS);
    /* A pop still classed on #app would BEAT the park. fm-pop-out has animation-fill-mode:both, and a
     * running animation always wins over a plain declaration — so `fm-push-wait`'s static transform is
     * silently ignored and the editor sits wherever the pop's last frame left it, part-way on screen
     * with the previous project showing. endPush has guarded this for the same reason since the suite
     * caught a stranded matrix on #app; the entry side never did, because until the two-phase push
     * everything here was an animation too and could compete on equal terms. (queue 128) */
    endPop();
    // WARM = this card is pressed and that press has been painted, so fm-push-lead can start from the
    // pressed scale and the release into the push is continuous. COLD = it has not: keyboard Enter
    // (no finger, and click runs in the same task as the keydown), an open that resolved without a
    // frame in between, or the 8s backstop having already let go. Starting a cold card at scale(.965)
    // is a 3.5% jump on the push's first frame — the exact pop this hand-off exists to remove — so
    // the cold card leads from rest instead. Measured, keyboard Enter at 380x800: 1.000 → 0.965 in
    // one frame before this existed, 1.000 → 0.999 after.
    const warm = !!(lead && lead === pressEl && pressPainted);
    if (lead && lead.isConnected) {
      pushLead = lead;
      // Opacity gets the same treatment as scale: start the lead from where the card ACTUALLY is.
      // A card tapped mid-entrance is still easing in (.fm-intro-cut) when the push takes over, and a
      // flat `opacity: 1` in the keyframes stepped it 0.34829 → 1.00000 in one frame. Read before the
      // classes go on, so this is the pre-push value and not the keyframe's own `from`.
      lead.style.setProperty('--lead-from', getComputedStyle(lead).opacity);
      unstampIntro(lead);                    // an inherited intro delay would freeze the lead: see unstampIntro
      lead.classList.add('fm-card-lead');
      if (!warm) lead.classList.add('fm-lead-cold');
    }
    clearPress();                            // instant, not eased — fm-push-lead owns the transform from this frame
    document.body.classList.add('fm-pushing');
    root.classList.add('fm-push-out');
    // Phase 1 parks the editor where fm-push-in would have begun; phase 2 (armPushIn) starts it moving.
    /* 459 again (25 Dec): TWO MOVES WITH NOTHING TO LOAD AS WELL. The card of the project that is open already, a new project, a template and an element have nothing
       to wait for, so they still ran both at once ("they move at the same time and it's just off"), and Home's end at 380 ms cut the editor's 520 ms short.
       Whoever asks for less motion sees nothing slide, so nothing waits. */
    const two = !wait && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    app.classList.add(wait || two ? 'fm-push-wait' : 'fm-push-in');
    root.addEventListener('animationend', onPushEnd);   // same function ref every time, so this registers once
    // Backstop. animationend does not fire if the tab is hidden mid-push, and a stranded transform
    // on #app is a permanent bug — so the timer always finishes the job. On the waiting path it is
    // armed by armPushIn instead, because there is nothing to back up until the editor is moving.
    if (!wait && !two) pushTimer = setTimeout(() => { pushTimer = 0; endPush(true); }, PUSH_MS + 140);
    /* AN OPEN THAT NEVER SETTLES MUST NOT STRAND THE TRANSITION. Before the split, a hung open left a
     * card pressed and holdPress's WAIT.stuck timer let it go. On this path the press was handed to
     * the push on the tap, so what a hung open strands now is the push itself — home dimmed at -24%,
     * the editor parked off-screen, and nothing ever arriving. Same deadline, same reasoning, applied
     * to the thing that is actually at risk. (queue 128) */
    if (wait) waitTimer = setTimeout(() => { waitTimer = 0; abortPush(); }, WAIT.stuck);
    splitRun = !!wait || two;
    if (two) armPushIn();   // nothing to load: it comes as soon as the list has left
    return true;
  }

  /* The project cards' film-grain static (v6.23, queue 76). Ezra sent a reference photo and asked for
   * "a static effect to each project that is subtle and moves like how the static looks in this image",
   * clarifying he meant the CARDS on the home screen, not anything inside a project.
   *
   * The tile is GENERATED here rather than shipped as an asset: a 64px noise PNG is a few KB of
   * base64 that would have to live in the CSS or the repo, and generating it costs about a
   * millisecond, once, on a canvas we throw away. It is also the only honest way to get real
   * per-pixel noise — a CSS gradient cannot make one, and feTurbulence costs a filter pass per frame.
   *
   * Grey, not colour, and only the alpha varies: coloured noise over a card tints it, and these cards
   * carry the user's own thumbnails.
   *
   * SIX TILES, RE-ROLLED IN PLACE — third attempt, and the first two failed in opposite directions
   * (queue 105). v6.23 stepped ONE tile between five offsets: that is a sheet of noise lurching
   * sideways eight times a second, and Ezra called it "too jumpy". v6.62 made the same offset slide
   * smoothly instead, which he liked even less — "it looks like it's all moving together", and he is
   * right, because a translating noise field reads as fabric passing behind a window rather than as
   * grain. The mistake both times was animating POSITION at all.
   *
   * Real grain does not travel; it boils where it sits. The app's own filmgrain effect already does
   * exactly that (js/compositor.js: `const frame = Math.floor(t * 24)` — "re-roll per frame: static
   * grain reads as dirt on the lens"), which is what Ezra means by "kinda like the effect we have in
   * our app". So: several independent tiles, swapped in place, with the background-position never
   * touched. Six is enough that the cycle does not read as a repeating loop and cheap enough to
   * generate once (~6 KB of base64 total, about a millisecond each).
   *
   * They are shared across cards, but each card is given its own negative animation-delay by
   * renderCards, so no two cards are showing the same tile at the same moment — "each one having its
   * own things" without paying for N canvases.
   *
   * TWO TILES OF 256, not six of 64 (v7.76, queue 157). Ezra, on the field after it moved to the
   * background: "The background film grain looks shit." The strength was not the fault — the TILE SIZE
   * was. A 64px tile repeats about 76 times across a 380x820 phone, and the eye is very good at
   * spotting a repeated random field: what you see is a grid, not grain. On a card it repeated roughly
   * five times, which is why four rounds of tuning on the cards never turned this up and why it only
   * became ugly the moment the same field was asked to cover a screen. At 256 it repeats 4.8 times.
   * Measured, because the arithmetic is not obvious: six 64px tiles cost 54 KB and about 166 ms to
   * generate; two 256px tiles cost 272 KB and about 15 ms. So the bigger field is TEN TIMES cheaper to
   * build as well as far better looking — most of the old cost was six separate toDataURL calls.
   * Two is enough now that the cards no longer use these at all (v7.71): the background needs exactly
   * a pair to dissolve between, and the per-card phase offset it had six for is gone. */
  const STATIC_TILES = 2;
  /* The tile SIZE is the whole of queue 157's fix, and it is invisible when it regresses: a 64px field
     looks perfectly fine in a screenshot of one card and reads as a grid across a phone. So it is a
     named constant the suite can assert on rather than a local nobody can reach. */
  const STATIC_PX = 256;
  let staticURL = null;
  function ensureStaticTile() {
    if (staticURL) return staticURL;
    try {
      const N = STATIC_PX;
      for (let k = 0; k < STATIC_TILES; k++) {
        const c = document.createElement('canvas');
        c.width = c.height = N;
        const g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const v = (Math.random() * 255) | 0;
          d[i] = d[i + 1] = d[i + 2] = 255;   // white grain; the ALPHA is what varies
          d[i + 3] = v;
        }
        g.putImageData(img, 0, 0);
        const url = 'url("' + c.toDataURL('image/png') + '")';
        document.documentElement.style.setProperty('--hm-static-' + k, url);
        if (k === 0) { staticURL = url; document.documentElement.style.setProperty('--hm-static', url); }
      }
    } catch (e) { staticURL = null; }   // no canvas → the CSS vars stay unset and the overlay draws nothing
    return staticURL;
  }

  /* ---- The overpull slam (v6.25) ----------------------------------------------------------------
   * Ezra: "when you swipe down in the Home Screen and keep swiping down even tho you reached the top,
   * the project will just slam back up really hard and shake the screen."
   *
   * An Easter egg, so it has exactly one job: be fun, and be impossible to trigger by accident. The
   * whole gesture only exists while the list is ALREADY at the top and you keep pulling — which is a
   * dead gesture otherwise, so nothing is taken away to pay for it.
   *
   * The pull is damped on a curve rather than following the finger 1:1, for the same reason every
   * rubber-band scroll is: a linear pull feels like the list has come loose. `Math.pow(dy, .78)` gives
   * ground quickly at first and then resists, so it feels attached to something.
   *
   * On release the return is NOT a spring — a spring says "gently corrected". Ezra asked for a slam,
   * so it is a hard cubic that arrives fast and stops dead, and the SCREEN takes the impact: the shake
   * is on #home-screen, decaying over 420ms, because a slam that only moved the list would read as a
   * scroll animation rather than as something hitting a wall.
   *
   * Two guards worth naming: nothing fires below PULL_MIN, so a short overscroll during ordinary
   * scrolling stays silent; and it is skipped entirely under prefers-reduced-motion, where a screen
   * shake is not a joke but a problem. */
  /* PULL_SOFT is where the pull starts getting heavy — NOT where it stops (queue 131). Ezra: "you
   * should still be able to drag it down as freely as you want and at any point of letting go after a
   * certain amount it does the slam." The old code did Math.min(PULL_MAX, …), a hard cut: past it the
   * list stopped answering the finger entirely, which is exactly what he described as a freeze.
   * Now everything past PULL_SOFT is compressed to 28% rather than discarded, so it keeps moving at
   * any distance — heavier and heavier, never stuck. CANCEL_UP is how far you have to move UP before
   * this counts as "no, I'm scrolling back" — see the pointermove handler for why 0 is not enough. */
  const PULL_SOFT = 150, PULL_MIN = 64, CANCEL_UP = 12;
  function damp(dy) {
    if (dy <= 0) return 0;
    const raw = Math.pow(dy, 0.78);
    return raw <= PULL_SOFT ? raw : PULL_SOFT + (raw - PULL_SOFT) * 0.28;
  }
  let pull = null;
  // `ease` FIRST, then the transform — setting the transition afterwards would apply to the NEXT
  // change, not this one, and the return would snap with no animation at all.
  function setPull(px, ease) {
    if (!grid) return;
    grid.style.transition = ease || '';
    grid.style.transform = px ? 'translate3d(0,' + px.toFixed(1) + 'px,0)' : '';
  }
  function slam() {
    if (!grid || !root) return;
    // The list snaps back over 190ms on a curve that is fast in and flat out — it arrives, it does not
    // settle. The shake is a separate, longer animation so the impact outlasts the movement.
    setPull(0, 'transform 190ms cubic-bezier(.7,0,.2,1)');
    root.classList.remove('hm-slam');
    void root.offsetWidth;                                   // restart the animation if it is already running
    root.classList.add('hm-slam');
    if (navigator.vibrate) { try { navigator.vibrate([14, 26, 9]); } catch (e) {} }
    setTimeout(() => { if (root) root.classList.remove('hm-slam'); if (grid) grid.style.transition = ''; }, 460);
  }
  function initOverpull() {
    const sc = root && root.querySelector('.hm-scroll');
    if (!sc || sc._overpull) return;
    sc._overpull = 1;
    const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sc.addEventListener('pointerdown', (e) => {
      if (selectMode || reduced()) return;                   // a paint-select drag owns the gesture
      if (sc.scrollTop > 0) return;                          // only from a list already at the top
      pull = { y: e.clientY, id: e.pointerId, px: 0 };
    });
    sc.addEventListener('pointermove', (e) => {
      if (!pull || e.pointerId !== pull.id) return;
      const dy = e.clientY - pull.y;
      // The list scrolling away from the top ends it — that genuinely IS a scroll, not a pull.
      if (sc.scrollTop > 0) { if (pull.px) setPull(0); pull = null; return; }
      /* THE BUG THAT MADE THIS EGG UNREACHABLE ON A PHONE (queue 132). This used to read
       *     if (dy <= 0 || sc.scrollTop > 0) { … pull = null; return; }
       * and `pull = null` is permanent — nothing re-arms it until the next pointerdown. A real finger's
       * FIRST pointermove very often reports the same clientY as the pointerdown, so dy === 0, and the
       * whole gesture died on frame one. Every synthetic test jumped 20px on the first move and so
       * never produced dy === 0, which is why this passed verification more than once while never
       * working on his phone. Confirmed by git: the block is byte-identical to the day it shipped, so
       * it never regressed — it was always broken on real touch.
       * Now only a deliberate UPWARD move cancels; dy of 0, or a pixel of jitter while you hold still,
       * simply parks the pull at 0 and keeps the gesture alive. */
      if (dy <= -CANCEL_UP) { if (pull.px) setPull(0); pull = null; return; }
      pull.px = damp(dy);
      setPull(pull.px);
    });
    const release = () => {
      if (!pull) return;
      const px = pull.px; pull = null;
      if (px >= PULL_MIN) slam();
      else if (px) setPull(0, 'transform 220ms cubic-bezier(.22,.8,.3,1)');   // short pull → just glide back, no joke
    };
    sc.addEventListener('pointerup', release);
    sc.addEventListener('pointercancel', release);
    sc.addEventListener('pointerleave', release);
    /* The OTHER half of why this never fired on iOS (queue 132). At scrollTop 0 a downward drag is
     * Safari's own rubber-band gesture, and the moment WebKit latches onto it as a scroll it fires
     * pointercancel at us — which runs release() with pull.px still tiny, well under PULL_MIN. So even
     * with the dy===0 bug above fixed, the pull would be taken away mid-gesture.
     * preventDefault on touchmove while a pull is actually live stops Safari starting that bounce, so
     * the gesture stays ours. It is scoped hard: only while `pull` exists AND the finger has already
     * moved down, so ordinary scrolling in every other direction and position is untouched — the
     * listener bails instantly the rest of the time. passive:false because a passive listener is
     * forbidden from calling preventDefault at all. */
    sc.addEventListener('touchmove', (e) => {
      if (pull && pull.px > 0 && e.cancelable) e.preventDefault();
    }, { passive: false });

    /* …and the same thing on a WHEEL (v6.26). Ezra: "for the easter egg to work you should make it on
     * pc when scrolling and you reach the top you can keep scrolling." He is right that the drag
     * version above simply does not exist on a desktop — nobody scrolls a list by dragging it with a
     * mouse, so on PC the egg was unreachable.
     *
     * A wheel has no release event, so the burst has to be timed out: 130ms of silence ends the
     * gesture. That is long enough to bridge the gaps inside one trackpad flick and short enough that
     * two deliberate pushes are two attempts, not one.
     *
     * deltaY < 0 is scrolling UP — the wheel equivalent of pulling the list down — and it only counts
     * while the list is already at the top. preventDefault (hence passive:false) stops the browser
     * running its own overscroll bounce or, on some setups, a back-navigation gesture underneath ours.
     * The accumulator is in the same units as the drag, so the two paths reach the threshold at the
     * same felt effort and share one PULL_MIN. */
    /* ⚠️ A MOUSE WHEEL COULD NEVER REACH THE THRESHOLD (queue 250). Ezra, 16 Aug: "the slam easter egg
       on pc is competely broken now" — and it was, for anyone using a WHEEL rather than a trackpad.
       MEASURED, one notch at a time, at 1440px:
         trackpad flick (小 deltas, 16ms apart) → peak 62px, slams
         wheel notches 90ms apart              → peak 42px, slams
         wheel notches 200ms apart             → peak  0px, NOTHING
         wheel notches 350ms apart             → peak  0px, NOTHING
       The arithmetic: one notch is ~120 units and `damp(120)` is 41.9px, under the 64px threshold. So a
       wheel MUST accumulate across notches — and the idle timer threw the accumulator away after 130ms,
       which is shorter than the gap between two notches of an ordinary mouse wheel. A trackpad delivers
       dozens of events a few milliseconds apart and sails past; a wheel never got off the ground.
       THE CAUSE OF THE CAUSE: one timer was doing two unrelated jobs. "The pull has gone stale, glide it
       back" and "this flick has already slammed, stay spent" are different questions with different
       right answers, and sharing a 130ms constant meant the second one's value decided the first's.
       Split, and named, so neither can be tuned into the other again:
         IDLE  — how long a pull survives with no wheel events. Must outlast a wheel's notch cadence.
         REARM — how much silence ends a gesture, so one flick is one slam. Deliberately LONGER than
                 IDLE: if it were shorter, a slow continuous wheel would re-arm between notches and
                 slam every couple of clicks, which is the double-fire v7.86's cooldown exists to stop. */
    const WHEEL_IDLE = 420, WHEEL_REARM = 520;
    let wheelAcc = 0, wheelTimer = 0, wheelSpent = 0, spentTimer = 0;
    sc.addEventListener('wheel', (e) => {
      if (selectMode || reduced()) return;
      if (sc.scrollTop > 0 || e.deltaY >= 0) {      // scrolled away from the top, or scrolling down
        if (wheelAcc) { wheelAcc = 0; setPull(0, 'transform 200ms cubic-bezier(.22,.8,.3,1)'); }
        clearTimeout(wheelTimer); wheelTimer = 0;
        return;
      }
      e.preventDefault();
      wheelAcc += -e.deltaY;
      const px = damp(wheelAcc);
      /* FIRE THE MOMENT IT IS FAR ENOUGH, not 130ms after you stop (v7.86, queue 238). Ezra: "when you
       * do it and you swipe down too far on PC, it takes a bit too long before it snaps back up. It
       * would be nice if when you kept swiping up, it was a bit of a smooth animation and didn't just
       * freeze for a second before going back up."
       * That freeze was this debounce. A trackpad has no pointerup, so the wheel path waited for a gap
       * in the events to decide the gesture was over — which means at full stretch the list SAT there,
       * fully pulled and visibly stuck, until you took your fingers off. The touch path never had this:
       * it slams on release, and release is a real event. Crossing the threshold IS the commitment, so
       * the slam goes now and the rest of the flick is swallowed by a short cooldown.
       * The cooldown is what makes this safe: one flick delivers dozens of wheel events, and without it
       * the accumulator would climb back over PULL_MIN and re-slam two or three times per gesture. */
      if (px >= PULL_MIN && !wheelSpent) {
        clearTimeout(wheelTimer); wheelTimer = 0;
        clearTimeout(spentTimer);
        wheelAcc = 0; wheelSpent = 1;
        spentTimer = setTimeout(() => { spentTimer = 0; wheelSpent = 0; }, WHEEL_REARM);   // …and arm the re-arm even if no further events arrive
        slam();
        return;
      }
      /* Once a flick has slammed it is SPENT until the gesture actually ends, and "ends" means a gap in
       * the events rather than a fixed number of milliseconds. A timed cooldown was the first attempt
       * and the suite caught it firing twice: a flick that outlasts the timer re-crosses the threshold
       * and slams again, and how long a flick lasts depends on the machine — mine ran 366ms and the
       * test runner's ran longer. Re-arming on the same 130ms silence the release path already uses
       * makes one gesture exactly one slam at any speed. */
      if (wheelSpent) {
        wheelAcc = 0;
        clearTimeout(spentTimer);
        spentTimer = setTimeout(() => { spentTimer = 0; wheelSpent = 0; }, WHEEL_REARM);
        return;
      }
      setPull(px);   // same curve as the drag, so both paths feel identical and share PULL_MIN
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelTimer = 0;
        const rest = damp(wheelAcc);
        wheelAcc = 0;
        if (rest) setPull(0, 'transform 220ms cubic-bezier(.22,.8,.3,1)');
      }, WHEEL_IDLE);
    }, { passive: false });
  }

  /* #1389 (20): the name a card, a heading, a menu or a button says for a saved project (a template, an element). One saved empty, or as spaces only, before the fields refused
     that, is Untitled everywhere here, so nothing on Home is a nameless row or a button for nothing */
  function nameSaid(x, none) { const s = x && x.name != null ? String(x.name) : ''; return s.trim() ? s : none || 'Untitled'; }
  function el(tag, cls, text) {
    const d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }
  /* #1255: a mark that was a typed character (a play triangle is a colour emoji on an iPhone) is one of the app's own drawings,
     by name: play, tutorial, template, element (FM.ICON, js/drawn-x.js). An unknown name draws nothing. */
  function drawnMark(tag, cls, name) {
    const d = el(tag, cls), ic = FM.drawnIcon && FM.drawnIcon(name);
    if (ic) d.appendChild(ic);
    return d;
  }

  /* ⋯ AS THREE REAL DOTS (queue 652). Ezra: "for mobile you can just make it so when you click on the
     three dots it does a little animation with the three dots around it".
     It was the single character ⋯, and you cannot animate the dots of a glyph — only the whole glyph,
     which is a different thing from what he asked for and reads as the BUTTON bouncing rather than the
     dots doing something. Three spans can stagger.
     Same shape everywhere: four call sites built this button by hand with the same three arguments, so
     they are one function now — the alternative is the #116 failure where two copies of one control
     drift and he has to report it twice.
     ⚠️ The glyph is gone from the DOM, so an aria-label replaces the text a screen reader used to get.
     Existing code finds this button by CLASS (`closest('.hm-card-more')`), never by its text — checked
     before changing it, because a text lookup would have broken silently. */
  function moreBtn() {
    const b = el('button', 'hm-card-more');
    b.setAttribute('aria-label', 'More');
    b.appendChild(el('span', 'hm-dot'));
    b.appendChild(el('span', 'hm-dot'));
    b.appendChild(el('span', 'hm-dot'));
    /* The class is added on POINTERDOWN, not on click: on a phone the menu opens on click, and by then
       the sheet is on its way up and an animation underneath it is not seen. The CSS decides whether it
       actually plays — it is gated to touch, because on a PC the cursor-lit ring is the feedback. */
    var popT = null;
    b.addEventListener('pointerdown', function () {
      b.classList.remove('hm-more-pop');
      void b.offsetWidth;                      // restart the animation on a second tap
      b.classList.add('hm-more-pop');
      /* ⚠️ A TIMER AS WELL AS THE EVENT, and both are needed — measured, not defensive habit.
         Under `prefers-reduced-motion` the dots carry `animation: none`, so `animationend` NEVER FIRES
         and the class would sit on the button for the rest of the session, holding the reduced-motion
         fallback tint on. The same happens in any browser that has stopped animating a hidden tab. */
      if (popT) clearTimeout(popT);
      popT = setTimeout(function () { popT = null; b.classList.remove('hm-more-pop'); }, 700);
    });
    /* ⚠️ AND ONLY THE LAST DOT ENDS IT. `animationend` BUBBLES, and the three dots are staggered
       0/60/120ms — so a listener that fired on the first one would strip the class 120ms before the
       third dot had started, and two of the three would never move. The bug looks like "the animation
       is subtle" rather than like a bug, which is why it is worth the guard. */
    b.addEventListener('animationend', function (ev) {
      if (ev.target === b.lastElementChild) { if (popT) { clearTimeout(popT); popT = null; } b.classList.remove('hm-more-pop'); }
    });
    return b;
  }

  /* ---- Pinned items (queue 138) -----------------------------------------------------------------
   * Ezra: "if you press the three dots on a project or even template etc you can press pin and the
   * project will stay at the top … Make sure you can pin as many as you want."
   *
   * Kept HERE rather than on the project/template/element records: pinning is a property of how YOUR
   * home screen is arranged, not of the thing itself. Writing it onto the record would mean a save
   * through three different stores (and a project save rewrites the whole scene just to set a flag),
   * and a pinned project exported and re-imported would arrive pinned on someone else's home — which
   * is plainly wrong.
   *
   * Keyed BY TAB, so the same id pinned as a project and as a template stay independent, and a tab
   * added later gets an empty list for free instead of throwing. No cap anywhere: he asked for as
   * many as you want, so nothing here slices. */
  const PIN_KEY = 'fm.home.pins';
  let pinState = null;
  function pinsAll() {
    if (pinState) return pinState;
    pinState = { projects: [], templates: [], elements: [] };
    try {
      const raw = JSON.parse(localStorage.getItem(PIN_KEY) || '{}');
      // Rebuilt from the schema rather than trusted wholesale — this is user-editable storage, and a
      // string where an array belongs would take the whole home screen down on the first render.
      Object.keys(pinState).forEach(k => {
        if (Array.isArray(raw[k])) pinState[k] = raw[k].filter(v => typeof v === 'string');
      });
    } catch (e) {}
    return pinState;
  }
  function pinsFor(t) { const a = pinsAll(); if (!Array.isArray(a[t])) a[t] = []; return a[t]; }
  function isPinned(t, id) { return pinsFor(t).indexOf(id) !== -1; }
  function togglePin(t, id) {
    const a = pinsFor(t), i = a.indexOf(id);
    if (i === -1) a.push(id); else a.splice(i, 1);
    try { localStorage.setItem(PIN_KEY, JSON.stringify(pinsAll())); } catch (e) {}
    return i === -1;
  }
  /* A STABLE partition, not a sort key: pinned cards move to the front and everything keeps the order
   * it already had. So whichever order the tab is in — recently edited, or A–Z from Settings — still
   * holds inside each block, and pinning never scrambles a list you already know how to read.
   * Ids of deleted items simply never match anything, so they are inert rather than needing a sweep. */
  function pinSort(t, list, idOf) {
    const p = pinsFor(t);
    if (!p.length) return list;
    const hit = [], rest = [];
    list.forEach(x => (p.indexOf(idOf(x)) !== -1 ? hit : rest).push(x));
    return hit.concat(rest);
  }
  // The indicator: a small tack on the thumb's free corner (OPEN owns top-left, the duration owns
  // bottom-left). Same dark glass plate as those two so it reads as one family rather than a new badge
  // style, and it sits INSIDE existing furniture instead of adding a row to the card.
  function pinBadge() {
    const b = el('span', 'hm-pin');
    b.setAttribute('aria-label', 'Pinned');
    b.title = 'Pinned to top';
    b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">'
      + '<path d="M9.6 1.4l5 5-1.9 1.9-1.2-.4-2.7 2.7.5 2.5-1.3 1.3-3.1-3.1-3.3 3.3-.8-.8 3.3-3.3-3.1-3.1 1.3-1.3 2.5.5 2.7-2.7-.4-1.2z"/>'
      + '</svg>';
    return b;
  }
  // One menu row, built the same way for all three card types so the wording never drifts apart.
  function pinMenuItem(t, id) {
    const on = isPinned(t, id);
    return { label: on ? 'Unpin' : 'Pin to top', action: () => {
      const nowOn = togglePin(t, id);
      render();
      if (FM.toast) FM.toast(nowOn ? 'Pinned to top' : 'Unpinned', 1200);
    } };
  }
  // role=button divs don't synthesise a click from Enter/Space like a real <button> — wire it so the
  // cards are keyboard-activatable (they announce as buttons to screen readers but did nothing on Enter).
  // Enter/Space is a tap with no finger, so it gets the same press: without one the card sat at
  // transform:none for the whole load and then jumped to the pressed scale on the push's first frame.
  // The press is set BEFORE click() and released on keyup, so a held key reads exactly like a held
  // finger; if click() runs in the same task (an already-open project) the press never paints and
  // startPush leads cold instead — see startPush's `warm`.
  function keyActivate(elm) {
    elm.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (e.repeat) return;          // a held key must not re-fire the activation
      setPress(elm);
      elm.click();
    });
    elm.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') releasePress(elm); });
    elm.addEventListener('blur', () => cancelPress(elm));   // focus moved on; an open in flight keeps its press
  }
  function ago(ts) {
    if (!ts) return '';
    const s = Math.max(1, (Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }
  function fmtDur(s) {
    s = Math.max(0, Math.round(s || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function aspectLabel(w, h) {
    if (!w || !h) return '';
    const r = w / h;
    if (Math.abs(r - 9 / 16) < 0.02) return '9:16';
    if (Math.abs(r - 16 / 9) < 0.02) return '16:9';
    if (Math.abs(r - 1) < 0.02) return '1:1';
    if (Math.abs(r - 4 / 5) < 0.02) return '4:5';
    if (Math.abs(r - 4 / 3) < 0.02) return '4:3';
    return w + '×' + h;
  }
  // "1080p" the way every editor labels it: the SHORT side (1080×1920 portrait is still 1080p).
  function resLabel(w, h) { return (w && h) ? Math.min(w, h) + 'p' : ''; }
  function fmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getFullYear();
  }

  /* ---------- search: forgiving name + date matching -------------------------------------------
   * Nothing here demands an exact query. Names match on substring, word-prefix, typo distance and
   * subsequence; date queries parse loosely ("yesterday", "last week", "aug", "2/8/26") into a
   * range and score by CLOSENESS, so the nearest project still surfaces when nothing falls inside
   * the range. Every result carries a 0..1 score; the list is ranked by it, best first.
   */
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const DAY_MS = 86400000;
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s_\-]+/g, ' ').trim(); }

  // Levenshtein distance — the typo tolerance ("prject" still finds "Project").
  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      }
      const t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }
  // Initials / skipped-letter match ("sct" → "Spin Cut Transition"), scored by how tightly packed it is.
  function subseq(s, q) {
    let i = 0, first = -1, last = -1;
    for (let j = 0; j < s.length && i < q.length; j++) {
      if (s.charAt(j) === q.charAt(i)) { if (first < 0) first = j; last = j; i++; }
    }
    if (i < q.length) return 0;
    return Math.max(0.35, q.length / (last - first + 1));
  }
  // Initials, the way people actually abbreviate: "sct" → Spin Cut Transition.
  function initialsScore(s, q) {
    if (q.indexOf(' ') >= 0 || q.length < 2) return 0;
    const words = s.split(' ').filter(Boolean);
    if (words.length < 2 || q.length > words.length) return 0;
    for (let st = 0; st + q.length <= words.length; st++) {
      let ok = true;
      for (let i = 0; i < q.length; i++) if (words[st + i].charAt(0) !== q.charAt(i)) { ok = false; break; }
      if (ok) return st === 0 ? 0.84 : 0.78;
    }
    return 0;
  }
  function nameScore(name, q) {
    const s = norm(name), t = norm(q);
    if (!s || !t) return 0;
    if (s === t) return 1;
    const at = s.indexOf(t);
    if (at === 0) return 0.96;
    if (at > 0) return 0.9 - Math.min(0.12, at / 200);
    const words = s.split(' ').filter(Boolean);
    if (words.some(w => w.indexOf(t) === 0)) return 0.88;
    const ini = initialsScore(s, t);
    if (ini) return ini;
    let best = 0;
    for (const c of [s].concat(words)) {
      if (!c) continue;
      const sc = 1 - lev(c, t) / Math.max(c.length, t.length);
      if (sc > best) best = sc;
    }
    return Math.max(best * 0.86, subseq(s, t) * 0.7);
  }

  function dayStart(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayEnd(ts) { const d = new Date(ts); d.setHours(23, 59, 59, 999); return d.getTime(); }
  function daysInMonth(y, mo) { return new Date(y, mo + 1, 0).getDate(); }
  // the Monday a day's week began on, BACK weeks earlier (#1388 (14)). By the calendar, not by 24 hours times seven: a day can have 23 or 25
  function weekStart(ts, back) { const d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 - 7 * (back || 0)); return d.getTime(); }
  function monthIndex(w) {
    if (!w || w.length < 3) return -1;
    if (w === 'sept') return 8;
    for (let i = 0; i < 12; i++) if (MONTHS[i].indexOf(w) === 0) return i;
    return -1;
  }
  function monthRange(y, mo) { return { a: new Date(y, mo, 1).getTime(), b: new Date(y, mo + 1, 1).getTime() - 1 }; }
  // A day that doesn't exist ("31/6", "29/2/25") is NOT silently rolled into the next month — JS Date
  // would happily do that and we'd then announce "1 match" for a date the project was never touched on.
  function dayRange(y, mo, d) {
    if (d < 1 || d > daysInMonth(y, mo)) return null;
    const t = new Date(y, mo, d).getTime();
    return { a: dayStart(t), b: dayEnd(t) };
  }
  // Two-digit years: 26 → 2026, 99 → 1999 (nobody's editing video in 2099).
  function fullYear(y) { y = +y; return y >= 100 ? y : (y <= 79 ? 2000 + y : 1900 + y); }

  // Loose date query → {a, b} millisecond range, or null when the text isn't date-ish at all.
  function parseDateQuery(raw) {
    // NOT norm() — that collapses hyphens, which would eat "2026-08-02" and "2-8-26"
    const t = String(raw == null ? '' : raw).toLowerCase().replace(/\s+/g, ' ').trim();
    if (!t) return null;
    const now = Date.now(), D = new Date(now);
    let m;
    if (t === 'today') return { a: dayStart(now), b: dayEnd(now) };
    if (t === 'yesterday') return { a: dayStart(now - DAY_MS), b: dayEnd(now - DAY_MS) };
    /* #1388 (14): HIS WEEKS, Monday to Sunday. They were counted back from today, so on Wednesday 16 December "last week" was the 3rd to the 9th
       and his projects of Friday and Sunday were in neither week's words: "Nothing matched". */
    if (t === 'this week' || t === 'week') return { a: weekStart(now), b: dayEnd(now) };
    if (t === 'last week') return { a: weekStart(now, 1), b: weekStart(now) - 1 };
    if (t === 'this month' || t === 'month') return monthRange(D.getFullYear(), D.getMonth());
    if (t === 'last month') return monthRange(D.getFullYear(), D.getMonth() - 1);
    if (t === 'this year' || t === 'year') return { a: new Date(D.getFullYear(), 0, 1).getTime(), b: new Date(D.getFullYear() + 1, 0, 1).getTime() - 1 };
    if (t === 'last year') return { a: new Date(D.getFullYear() - 1, 0, 1).getTime(), b: new Date(D.getFullYear(), 0, 1).getTime() - 1 };
    // "3 days ago", "2 weeks ago", "6 months ago"
    m = t.match(/^(\d{1,3}) *(d|day|days|w|week|weeks|mo|month|months|y|year|years) *ago$/);
    if (m) {
      const n = +m[1], u = m[2];
      if (u[0] === 'd') { const ts = now - n * DAY_MS; return { a: dayStart(ts), b: dayEnd(ts) }; }
      if (u[0] === 'w') { const ts = now - n * 7 * DAY_MS; return { a: dayStart(ts - 3 * DAY_MS), b: dayEnd(ts + 3 * DAY_MS) }; }
      if (u[0] === 'm') return monthRange(D.getFullYear(), D.getMonth() - n);
      return { a: new Date(D.getFullYear() - n, 0, 1).getTime(), b: new Date(D.getFullYear() - n + 1, 0, 1).getTime() - 1 };
    }
    // ISO-ish: 2026-08-02, 2026/08, 2026-8
    m = t.match(/^(\d{4})[-\/](\d{1,2})(?:[-\/](\d{1,2}))?$/);
    if (m) { const y = +m[1], mo = +m[2] - 1; if (mo >= 0 && mo < 12) return m[3] ? dayRange(y, mo, +m[3]) : monthRange(y, mo); }
    // Day-first (he's in Perth): 2/8, 2-8-26, 02/08/2026
    m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2}|\d{4}))?$/);
    if (m) {
      const d = +m[1], mo = +m[2] - 1, y = m[3] ? fullYear(m[3]) : D.getFullYear();
      if (d >= 1 && d <= 31 && mo >= 0 && mo < 12) return dayRange(y, mo, d);
    }
    // Month names: "august", "aug 2026", "2 aug", "aug 2", "2 august 2026"
    const w = t.split(' ').filter(Boolean);
    if (w.length && w.length <= 3) {
      let mo = -1, day = 0, year = 0, ok = true;
      for (const part of w) {
        const mi = monthIndex(part);
        if (mi >= 0 && mo < 0) { mo = mi; continue; }
        if (/^\d{1,2}(st|nd|rd|th)?$/.test(part) && !day) { day = parseInt(part, 10); continue; }
        if (/^\d{4}$/.test(part) && !year) { year = +part; continue; }
        ok = false; break;
      }
      if (ok && mo >= 0) {
        const y = year || D.getFullYear();
        if (day >= 1) { const r = dayRange(y, mo, day); if (r) return r; }   // "feb 30" → fall back to the whole month rather than a wrong day
        return monthRange(y, mo);
      }
    }
    // A bare plausible year
    m = t.match(/^(\d{4})$/);
    if (m && +m[1] >= 1990 && +m[1] <= 2100) return { a: new Date(+m[1], 0, 1).getTime(), b: new Date(+m[1] + 1, 0, 1).getTime() - 1 };
    return null;
  }
  // Inside the range = a perfect hit; outside it fades over ~6 weeks so "closest" still means something.
  function dateScore(ts, range) {
    if (!ts || !range) return 0;
    if (ts >= range.a && ts <= range.b) return 1;
    const outDays = (ts < range.a ? range.a - ts : ts - range.b) / DAY_MS;
    return Math.max(0, 0.85 - outDays * 0.02);
  }
  // Best of name / created / edited. A date only counts as a real MATCH when the project actually
  // falls inside the range — proximity is for ranking the "closest" fallback, so asking for "today"
  // can't claim last week's project as a hit. `why` explains a date-driven row on the sub-line.
  function scoreProject(p, q, range) {
    const n = nameScore(p.name, q);
    let d = 0, inRange = false, why = '';
    if (range) {
      const cts = p.created || 0, ets = p.modified;
      const cs = dateScore(cts, range), es = dateScore(ets, range);
      d = Math.max(cs, es);
      inRange = d >= 1;
      // Only ever say "created" when a creation date was actually recorded — pre-v3.68 cards have
      // only an edit date, and labelling that as the creation date would be a plain lie.
      if (d > 0) why = (cts && cs >= es) ? ('created ' + fmtDate(cts)) : ('edited ' + fmtDate(ets));
    }
    return { score: Math.max(n, d), exact: n >= 0.45 || inRange, why: d > n ? why : '' };
  }

  /* ═══ queue 921 S8 review · §19.6: WHAT IS SHARED, SAID ON HOME ════════════════════════════════════════════
     §19.6 was deferred from S3 to S5/S6 and never built: going Home while sharing, the card said OPEN and nothing
     else while the relay and the knock door were still live; and a guest's linked copy was indistinguishable from
     his own project — after a Leave and a rejoin, two identical "Untitled" cards — with a ⋯ menu that offered
     Duplicate (which handed the copy's room token to a second card) and Save as template/element. With Labs on
     only (§23: nothing collab with it off). */
  function collabOf(p) {
    const C = FM.collab;
    if (!C || !C.ui || !C.ui.labsOn || !C.ui.labsOn()) return null;
    const s = C.session;
    if (s && s.isOwner && C.active && s.pid === p.id) return { kind: 'live', n: s.peerIds ? s.peerIds().length : 0 };
    if (p.collab && typeof p.collab === 'object') {
      const now = s && !s.isOwner && C.active && s.gpid === p.id && !s.ended && s.online !== false;
      return { kind: 'shared', host: (C.ui.cleanName && C.ui.cleanName(p.collab.hostName)) || 'the owner',
        color: (C.ui.cleanColor && C.ui.cleanColor(p.collab.hostColor)) || null, now: !!now, seen: +p.collab.seen || 0, ended: !!p.collab.ended };
    }
    /* #967 B3 (J3-2, J4-7): a project he shared and then left for another keeps its room, and nothing on its card said so
       — it was invisible, and reopening it re-armed it. Now it says SHARED · paused (his pick 2, A). */
    if (C.ui.isSharing && C.ui.isSharing(p.id)) return awayPids.has(p.id) ? { kind: 'away' } : { kind: 'paused' };
    return null;
  }
  /* #967 B3 review: a kept room that ANOTHER FreeMotion tab or window is sharing right now is live there, not paused — it
     says LIVE · other tab (red, stacked like paused). The locks are read when Home draws, and a card whose answer changed
     by the time they come back is redrawn in place. */
  let awayPids = new Set();
  function readAwayPids() {
    const U = FM.collab && FM.collab.ui;
    if (!U || !U.sharedAway || !U.labsOn || !U.labsOn()) { awayPids = new Set(); return; }
    U.sharedAway().then(function (set) {
      const was = awayPids;
      awayPids = set;
      const moved = [...set].filter(function (x) { return !was.has(x); }).concat([...was].filter(function (x) { return !set.has(x); }));
      moved.forEach(function (pid) {
        const card = grid && grid.querySelector('.hm-card[data-pid="' + (window.CSS && CSS.escape ? CSS.escape(pid) : pid) + '"]');
        const th = card && card.querySelector('.hm-thumb');
        const p = th && (FM.projects.list() || []).find(function (x) { return x.id === pid; });
        if (!p) return;
        const old = th.querySelector('.hm-live'), cx = collabOf(p);
        if (old) old.remove();
        if (cx) th.appendChild(liveBadge(cx));
      });
    });
  }
  function liveBadge(cx) {
    const dim = cx.kind === 'shared' && !cx.now;   // #967 B3 (J4-9): ended, or not connected — its line says which
    const b = el('span', 'hm-live' + (cx.kind === 'shared' ? ' hm-shared' : '') + (cx.kind === 'paused' ? ' hm-paused' : '') + (cx.kind === 'away' ? ' hm-away' : '') + (dim ? ' hm-dim' : ''));
    if (cx.kind === 'shared' && cx.color) { const d = el('span', 'hm-live-dot'); d.style.background = cx.color; b.appendChild(d); }
    /* "SHARED · paused" is 88 px on one line and the thumbnail has 76 — so it stands on two, SHARED over paused (the dot
       is kept in the words, hidden by the stack). */
    if (cx.kind === 'paused' || cx.kind === 'away') {
      b.appendChild(el('span', null, cx.kind === 'away' ? 'LIVE' : 'SHARED')); b.appendChild(el('span', 'hm-live-sep', ' · '));
      b.appendChild(el('span', 'hm-live-q', cx.kind === 'away' ? 'other tab' : 'paused'));
    }
    else b.appendChild(document.createTextNode(cx.kind === 'live' ? (cx.n ? 'LIVE · ' + cx.n : 'LIVE') : 'SHARED'));
    return b;
  }
  /* #967 B3 (J4-10) + review: WHAT DELETING A SHARED PROJECT DOES, for both doors to it — the card's ⋯ Delete… and Select →
     Delete. The second one had been missed: it asked the plain "Delete 1 project?" about the project Sam was working in,
     and the switch away from it told him `paused` — "the owner will be back" — about a project that no longer existed.
     The shared ones among `ids`, the people in the live one, and which project that is; and the end said to them first. */
  function sharedOf(ids) {
    const U = FM.collab && FM.collab.ui;
    const out = { ids: [], who: [], live: null };
    if (!U || !U.isSharing || !U.labsOn || !U.labsOn()) return out;
    ids.forEach(function (id) {
      if (!U.isSharing(id)) return;
      out.ids.push(id);
      const here = U.peopleIn ? U.peopleIn(id) : [];
      if (here.length) { out.live = id; here.forEach(function (n) { out.who.push(n); }); }
    });
    return out;
  }
  function namesOf(list) { return list.length <= 1 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
  function endSharedFor(id) {
    const U = FM.collab && FM.collab.ui;
    if (U && U.endForDelete) { try { U.endForDelete(id); } catch (e) {} }
  }
  /* ═══ DELETE… ON A PROJECT THAT CAN'T BE OPENED (#1004 + #1005, the PM's ask) ═══════════════════════════════════════
     A stored project that is there but cannot be read keeps a card so it can be got rid of (#1005), and its Delete… asked
     the ordinary 'Delete "Beach day (unreadable)"? This cannot be undone.', which says neither what is wrong nor that
     anything could be kept. It says it plainly now, and the left answer is Save a copy. A tap on the dim area, or Escape,
     puts the question away and deletes nothing (js/ask.js cancelValue); after a copy the same question comes back with a
     plain Cancel. Every other card's Delete… is the one in projectCard, unchanged. */
  async function deleteUnreadable(p, shared) {
    const said = 'This project can’t be opened. Deleting it removes it for good.';
    let answer = await FM.ask({ title: 'Delete project', message: said, cancel: 'Save a copy', cancelValue: 'copy', ok: 'Delete', danger: true });
    if (answer === 'copy') {
      /* THE COPY IS OFFERED HERE, BEFORE ANYTHING IS DELETED: the stored text, exactly as it is, as a file
         (FM.storage.saveUnreadableCopy), because once the card goes that text is all that is left of the project and a
         damaged one can still be recovered later. */
      if (!FM.storage.saveUnreadableCopy(p.id)) {
        if (FM.toast) FM.toast('There was nothing left to save. That project is no longer on this device', 3200);
        render(); return;
      }
      answer = await FM.ask({ title: 'Delete project', message: said, ok: 'Delete', danger: true });
    }
    if (answer !== true) return;
    await FM.projects.remove(p.id, shared && (() => endSharedFor(p.id))); render();   // #1233: the sharing ends once nothing can refuse the delete any more
  }
  /* ═══ #1255 HX2 + HR3: A PROJECT'S DELETE AND RENAME IN THE NEW LOOK (his picks, 24 Nov: "hx2," and "HR3 is good.") ═══════════
     Only while the look is on (lookOn); with it off the ⋯ menu asks FM.ask exactly as before. They answer as FM.ask does, so the
     callers keep their semantics: Delete resolves true and anything else (Cancel, a tap on the dim area, Escape) false; Rename
     resolves the field's text and anything else null. On a phone (up to 700 px) both are sheets from the bottom over a scrim
     (home2/HX2-dark-phone, home2/HR3-dark-phone): Delete shows the project's picture, name and details, the question, a
     full-width Delete in a rose outline and Cancel under it; Rename is a short sheet on the keyboard, Cancel and the title over
     the picture, the field with the name chosen, and Rename in one row. On a computer (home2/HX-REC-dark-desk,
     home2/HR-REC-dark-desk) Delete is a panel hung from the ⋯ on its pointer, and Rename turns the project's own row into the
     field with Cancel and Rename. Names are text only (el sets textContent). Rules: tools/look/layout/home-sheets.css. */
  const HX_MQ = '(max-width: 700px)';
  let hxNow = null;   // the one on screen: { box, scrim, end(answer) }
  function hxPhone() { return !!(window.matchMedia && matchMedia(HX_MQ).matches); }
  function hxSvg(ds, cls) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
    ds.forEach(d => { const q = document.createElementNS(NS, 'path'); q.setAttribute('d', d); s.appendChild(q); });
    return s;
  }
  function hxThumb(p, parent) {
    const t = el('span', 'hx-th'); parent.appendChild(t);
    t.setAttribute('aria-hidden', 'true');
    if (FM.projects.getThumb) FM.projects.getThumb(p.id).then(url => { if (url) { const img = document.createElement('img'); img.src = url; img.alt = ''; t.appendChild(img); } }).catch(() => {});
    return t;
  }
  function hxProject(p, parent) {   // the picture, the name and its details: length · layers · when
    const row = el('div', 'hx-proj'); parent.appendChild(row);
    hxThumb(p, row);
    const vs = el('div', 'hx-vs'); row.appendChild(vs);
    vs.appendChild(el('div', 'hx-nm', nameSaid(p)));
    const bits = [fmtDur(p.duration)];
    if (p.layers != null) bits.push(p.layers + (p.layers === 1 ? ' layer' : ' layers'));
    if (p.modified) bits.push(ago(p.modified));
    vs.appendChild(el('div', 'hx-ln', bits.join(' · ')));
  }
  /* #1255 HX2 FOR THE REST OF HOME'S DELETES (a template, an element, a draft, and Select's bulk Delete): the same sheet or panel,
     with what is being deleted drawn as a project's is. A draft is a project and draws as one (hxProject); a template or an element
     brings its own stored poster (it.thumb, the picture its card shows), several at once the first one's poster, how many, and
     their names. Text only, as el sets it; the poster is the card's own data URL or the stored project picture. */
  function hxItem(it, parent) {
    const row = el('div', 'hx-proj'); parent.appendChild(row);
    if (it.pid) hxThumb({ id: it.pid }, row);
    else {
      const t = el('span', 'hx-th'); row.appendChild(t); t.setAttribute('aria-hidden', 'true');
      if (it.thumb) { const img = document.createElement('img'); img.src = it.thumb; img.alt = ''; t.appendChild(img); }
    }
    const vs = el('div', 'hx-vs'); row.appendChild(vs);
    vs.appendChild(el('div', 'hx-nm', it.name));
    if (it.line) vs.appendChild(el('div', 'hx-ln', it.line));
  }
  /* Select's bulk Delete: the first one's poster, how many of what, and the first three names */
  function hxMany(ids, noun) {
    const lib = noun === 'template' ? FM.templates : noun === 'element' ? FM.elements : null;
    const find = id => (lib ? (lib.list() || []).find(x => x.id === id) : null) || (FM.projects.list() || []).find(x => x.id === id) || null;
    const first = lib ? (lib.list() || []).find(x => x.id === ids[0]) : null;
    const names = ids.map(id => nameSaid(find(id)));
    return { thumb: first ? first.thumb : null, pid: first ? null : ids[0], name: ids.length + ' ' + noun + (ids.length === 1 ? '' : 's'),
      line: names.slice(0, 3).join(', ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '') };
  }
  function hxShown(b) { if (!b || !b.isConnected) return null; const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; }
  /* a computer's panel hangs 9 px under the ⋯ on a 12 x 9 pointer centred on it, right edge to the ⋯'s, or above it where it does
     not fit below; with no ⋯ to hang from it sits in the middle */
  function hxHang(box, from) {
    const r = hxShown(from), w = box.offsetWidth, h = box.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    if (!r) { box.style.left = Math.max(12, Math.round((vw - w) / 2)) + 'px'; box.style.top = Math.max(12, Math.round((vh - h) / 2)) + 'px'; box.classList.add('hx-mid'); return; }
    const left = Math.round(Math.min(Math.max(12, r.right - w), vw - w - 12));
    const up = r.bottom + 9 + h > vh - 12 && r.top - 9 - h >= 12;
    box.style.left = left + 'px';
    box.style.top = Math.round(up ? r.top - 9 - h : r.bottom + 9) + 'px';
    box.style.setProperty('--hx-ox', Math.round(Math.min(Math.max(18, r.left + r.width / 2 - left), w - 18)) + 'px');
    if (up) box.classList.add('hx-up');
  }
  function hxClose(answer) { if (hxNow) hxNow.end(answer); }
  function hxOpen(kind, p, opts) {
    hxClose(kind === 'delete' ? false : null);
    return new Promise(resolve => {
      const host = document.getElementById('home-screen') || document.body, phone = hxPhone(), del = kind === 'delete';
      const row = !del && !phone ? hxShown(document.querySelector('#home-screen .hm-grid > .hm-card[data-pid="' + cssId(p.id) + '"]')) : null;
      const shape = phone ? 'hx-sheet' : row ? 'hx-inrow' : 'hx-pnl';
      const scrim = el('div', 'hx-scrim hx-arrive' + (phone ? '' : ' hx-clear'));
      scrim.setAttribute('aria-hidden', 'true');
      const box = el('div', 'hx-box hx-on ' + shape + ' hx-' + kind + ' hx-arrive');
      box.setAttribute('role', del ? 'alertdialog' : 'dialog'); box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', del ? (opts.title || 'Delete project') : 'Rename project');
      if (phone) box.appendChild(el('span', 'hx-grab')).setAttribute('aria-hidden', 'true');
      let field = null;
      const cancelB = el('button', 'hx-btn hx-cancel', 'Cancel'); cancelB.type = 'button';
      if (shape === 'hx-pnl') { const t = hxSvg([], 'hx-ptr'); t.removeAttribute('viewBox'); t.setAttribute('viewBox', '0 0 12 9'); const NS = 'http://www.w3.org/2000/svg'; [['hx-pf', 'M0 9L6 0l6 9z'], ['hx-ps', 'M0 9L6 0l6 9']].forEach(a => { const q = document.createElementNS(NS, 'path'); q.setAttribute('class', a[0]); q.setAttribute('d', a[1]); t.appendChild(q); }); box.appendChild(t); }
      if (del) {
        const bd = el('div', 'hx-bd'); box.appendChild(bd);
        bd.appendChild(el('h2', 'hx-title', opts.title || 'Delete project'));
        if (opts.item) hxItem(opts.item, bd); else hxProject(p, bd);   // a template, an element or several at once draw their own (hxItem)
        bd.appendChild(el('p', 'hx-msg', opts.message));
        const go = el('button', 'hx-btn hx-del'); go.type = 'button';
        go.appendChild(hxSvg(['M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2a1.5 1.5 0 0 0 1.5 1.3h6.2a1.5 1.5 0 0 0 1.5-1.3L17.5 7', 'M10 11v6M14 11v6'], 'hx-ic'));
        go.appendChild(document.createTextNode('Delete'));
        go.addEventListener('click', () => end(true));
        const ft = el('div', 'hx-ft'); box.appendChild(ft);
        if (phone) { ft.appendChild(go); ft.appendChild(cancelB); } else { ft.appendChild(cancelB); ft.appendChild(go); }
      } else {
        field = document.createElement('input');
        field.type = 'text'; field.className = 'hx-field'; field.value = p.name || '';
        field.setAttribute('aria-label', 'Rename project'); field.setAttribute('enterkeyhint', 'done'); field.autocomplete = 'off'; field.spellcheck = false;
        const save = el('button', 'hx-btn hx-save', 'Rename'); save.type = 'button';
        save.addEventListener('click', () => end(field.value));
        field.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); end(field.value); } });
        if (phone) {
          const hd = el('div', 'hx-shd'); box.appendChild(hd);
          cancelB.classList.add('hx-txt'); hd.appendChild(cancelB);
          hd.appendChild(el('h2', 'hx-title', 'Rename project'));
          hd.appendChild(el('span', 'hx-gap'));
        }
        const line = el('div', 'hx-row'); box.appendChild(line);
        hxThumb(p, line);
        line.appendChild(field);
        if (!phone) line.appendChild(cancelB);
        line.appendChild(save);
      }
      cancelB.addEventListener('click', () => end(del ? false : null));
      scrim.addEventListener('click', () => end(del ? false : null));
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(del ? false : null); } };
      window.addEventListener('keydown', onKey, true);   // on the window, so Escape reaches it before anything of Home's on the document
      const vv = window.visualViewport;   // a phone's keyboard: the rename sheet sits on it
      const lift = () => { if (vv) box.style.setProperty('--hx-kb', Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 'px'); };
      if (phone && !del && vv) { vv.addEventListener('resize', lift); vv.addEventListener('scroll', lift); lift(); }
      let done = false;
      function end(answer) {
        if (done) return; done = true;
        if (hxNow && hxNow.box === box) hxNow = null;
        window.removeEventListener('keydown', onKey, true);
        if (phone && !del && vv) { vv.removeEventListener('resize', lift); vv.removeEventListener('scroll', lift); }
        box.classList.remove('hx-on', 'hx-arrive'); scrim.classList.remove('hx-arrive');
        box.inert = true;
        if (phone) {   // the sheet slides away; anything that looks for it finds it gone at once (no .hx-on)
          box.classList.add('hx-leave'); scrim.classList.add('hx-leave');
          let gone = false;
          const off = () => { if (gone) return; gone = true; box.remove(); scrim.remove(); };
          box.addEventListener('animationend', e => { if (e.target === box) off(); });
          setTimeout(off, 400);
        } else { box.remove(); scrim.remove(); }
        resolve(answer);
      }
      hxNow = { box: box, scrim: scrim, end: end };
      host.appendChild(scrim); host.appendChild(box);
      if (shape === 'hx-inrow') {
        box.style.left = Math.round(row.left) + 'px'; box.style.top = Math.round(row.top) + 'px';
        box.style.width = Math.round(row.width) + 'px'; box.style.height = Math.round(row.height) + 'px';
      } else if (shape === 'hx-pnl') hxHang(box, opts.from);
      if (field) { try { field.focus({ preventScroll: true }); } catch (e) { field.focus(); } field.select(); }
      else { try { cancelB.focus({ preventScroll: true }); } catch (e) {} }
    });
  }
  /* #967 B3 (J4-11): the projects with save points, read when Home draws — "Earlier versions…" shows on those only. */
  let ckptPids = null;
  function readVersionPids() {
    const U = FM.collab && FM.collab.ui;
    if (!U || !U.versionPids || !U.labsOn || !U.labsOn()) return;
    U.versionPids().then(function (set) { ckptPids = set; });
  }
  /* #967 B3 (his pick 4, A): every way Home opens ANOTHER project asks first while somebody who joined with a code is in —
     for them the switch is the end (collab-ui.js U.switchAsk). Resolves true to go ahead. */
  async function leaveOk() {
    const U = FM.collab && FM.collab.ui;
    return !(U && U.confirmSwitch) || !!(await U.confirmSwitch());
  }
  /* WHICH EDITOR A NEW PROJECT OPENS IN (8 Nov, queue 980: sheet 2's pick 2A, D3 A, decided 6 Nov) — the one this device last
     switched to in the ⚙ cog (FM.editor.forNew: 'simple' only when fm.editor.last says so, else 'full'). Asked by Home's two
     new-project doors only: Create in New project, and a template's New project from template. Opening an existing project
     never asks: its own card decides. */
  function newEditor() {
    try { return (FM.editor && FM.editor.forNew) ? FM.editor.forNew() : 'full'; } catch (e) { return 'full'; }
  }
  /* …and whether there is anything to ask, synchronously: a card tap with nothing to ask must reach the push in the same
     task as the click (openProject), so it does not await a question that is not there. */
  function switchAsked() {
    const U = FM.collab && FM.collab.ui;
    return !!(U && U.switchAsk && U.switchAsk());
  }

  /* ═══ #1255 HOME IN THE NEW LOOK: A PROJECT IS A QUIET ROW (his picks H9r and N1, on a phone) ═══════════════════════════════════
     His words: "h9r dark home minimal is great" (21 Nov), and of the whole redesign, "this whole project like thing we were doing
     was supposed to be like rethinking how everything could be laid out, not just recoloring stuff" (23 Nov). So while the new
     look is ON (FM.newLook.on(): the look that is really on, never one only chosen whose stylesheet has not arrived) a project's
     card is also a ROW: class hm-row, the project's shape as --hm-ar (width over height) for its picture's frame, the name in a
     span of its own with the pin after it, and ONE line under it: a dot, Open and the length for the project open in this tab,
     else the length and how long ago it was edited (a friend's copy says whose it is; a search by date says why it matched).
     Everything the card has today stays in it (OPEN, the length and the pin on the picture, the sizes, the edited line):
     tools/look/layout/home.css hides what the row says in words, and only on a phone, where the row is drawn. With the look off
     none of this runs and the card is exactly today's. js/home.js re-draws an open Home when the look goes on or off (fm-look). */
  function lookOn() { return !!(FM.newLook && FM.newLook.on && FM.newLook.on()); }
  const ROW_PIN = '<path d="M12 17v4.5"/><path d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2v.8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>';
  function rowPin() {   // the board's pin, drawn in the text's own colour; a constant, nothing from the project goes in it
    const t = document.createElement('template');
    t.innerHTML = '<svg class="hm-name-pin" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Pinned" focusable="false">' + ROW_PIN + '</svg>';
    return t.content.firstChild;
  }
  function rowLine(words, open) {   // built from nodes: a search's reason and a friend's name are plain text
    const ln = el('div', 'hm-line');
    if (open) { const d = el('span', 'hm-line-dot'); d.setAttribute('aria-hidden', 'true'); ln.appendChild(d); }
    words.filter(Boolean).forEach((w, i) => {
      if (i) { const s = el('span', 'hm-line-sep', '·'); s.setAttribute('aria-hidden', 'true'); ln.appendChild(s); }
      ln.appendChild(el('span', 'hm-line-b', w));
    });
    return ln;
  }

  /* ═══ #1255 THE TEMPLATES AND ELEMENTS TABS IN THE NEW LOOK (his picks HT2 and HE2, phone and computer) ═══════════════════════════
     His words, 24 Nov: "Yeah, just go for HT2." and "For the Elements tab, just go with the recommended one." (HE2). While the look
     is on, a template's card is also a POSTER (class hm-poster: its picture at the template's own shape, --hm-ar, on a quiet tile,
     the name and ONE line under it, the shape and the length), and an element's a TILE (class hm-tile: a square on a dark checker,
     the ⋯ on the tile, the name and the layer count under it). A draft is the same, with a Draft tag and its state in words (what
     it says today, without the instructions: his rule of no explanation lines). The pin is the board's drawing on a dark plate.
     tools/look/layout/home-library.css draws them; with the look off none of this runs and every card is today's. */
  function lookShape(card, w, h) { if (w > 0 && h > 0) card.style.setProperty('--hm-ar', String(Math.round(w / h * 10000) / 10000)); }
  function lookPinBadge() {   // a constant, nothing from the record goes in it
    const t = document.createElement('template');
    t.innerHTML = '<span class="hm-pin hm-pin-n" role="img" aria-label="Pinned"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + ROW_PIN + '</svg></span>';
    return t.content.firstChild;
  }
  function libLine(words, tag) {   // plain text nodes, as rowLine; a draft's tag leads
    const ln = rowLine(words, false);
    if (tag) ln.insertBefore(el('span', 'hm-line-tag', tag), ln.firstChild);
    return ln;
  }

  /* ═══ #1255 H9a: HOME ON A COMPUTER, THE PANEL BESIDE THE LIST (his pick, 21 Nov: "h9a computer is good") ═══════════════════════
     Under the new look, from 1100 px (tools/look/layout/pc-home.css, which draws the rest of the frame), the first column of Home is
     a panel (#hm-side) for one thing: on Projects the project open in this tab (else the first one listed), with Continue editing,
     Duplicate, Export and its ⋯; on Templates the chosen template (HT2's computer board: New project from template, Edit template);
     on Elements the chosen element (HE2's: Edit element, Add to the open project); while he selects, what is chosen (HM2's: the
     count, the names, Duplicate and Delete). Every button is one the item already has (its own ⋯ menu's actions, the select bar's),
     never a second copy of one. A click on a template or an element with the panel on screen chooses it; on the chosen one it opens,
     as one click does today. Drawn after every render (renderSelBar calls it) and only redrawn when what it shows changes, so its
     picture is not fetched twice. With the look off the panel is never made, and one left from the look is taken away. */
  const SIDE_MQ = '(min-width: 1100px)';
  const sideIds = { templates: null, elements: null };
  let sideKey = '';
  // an id inside a CSS selector is escaped (the 29 Nov security review): every id is storage.js newId() today, so this only hardens
  const cssId = (id) => (window.CSS && CSS.escape ? CSS.escape(String(id)) : String(id).replace(/["\\]/g, '\\$&'));
  function sideRoom() { return !!(window.matchMedia && matchMedia(SIDE_MQ).matches); }
  function sideList(kind) { return kind === 'templates' ? pinSort('templates', FM.templates.list() || [], t => t.id) : pinSort('elements', FM.elements.list() || [], e => e.id); }
  function sideChosenId(kind) {   // the one he chose, while it is still there, else the first listed
    const list = sideList(kind), hit = list.find(x => x.id === sideIds[kind]);
    return hit ? hit.id : (list[0] ? list[0].id : null);
  }
  function sideChoose(kind, id, card) {   // true when the click chose it (the panel is on screen and it was not the chosen one)
    if (!lookOn() || !root || !root.classList.contains('hm-side-on') || !sideRoom() || sideChosenId(kind) === id) return false;
    sideIds[kind] = id;
    cancelPress(card);
    if (grid) grid.querySelectorAll('.hm-card.hm-chosen').forEach(c => c.classList.remove('hm-chosen'));
    card.classList.add('hm-chosen');
    renderSide();
    return true;
  }
  const SIDE_IC = {   // the drawings on the panel's buttons: constants, nothing from a record goes in them
    go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    dup: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
    exp: '<path d="M12 14.5V3.5M7.5 8l4.5-4.5L16.5 8"/><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    del: '<path d="M4.5 7h15M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2M6.5 7l.8 11.6A2 2 0 0 0 9.3 20.5h5.4a2 2 0 0 0 2-1.9L17.5 7"/>',
  };
  function sideIcon(k) {
    const t = document.createElement('template');
    t.innerHTML = '<svg class="hm-side-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + SIDE_IC[k] + '</svg>';
    return t.content.firstChild;
  }
  function sideBtn(cls, words, ic, act, after) {   // words are constants; the icon leads, or follows the words (the arrow)
    const b = el('button', cls);
    b.type = 'button'; b.title = words;   // the words show as a hint where a narrower panel draws the button as its drawing alone
    if (ic && !after) b.appendChild(sideIcon(ic));
    b.appendChild(el('span', 'hm-side-w', words));
    if (ic && after) b.appendChild(sideIcon(ic));
    b.addEventListener('click', act);
    return b;
  }
  function sideMore(name, menu) {   // the item's own ⋯ menu, hung from this button
    const b = moreBtn();
    b.classList.add('hm-side-more');
    b.setAttribute('aria-label', 'More actions for ' + name);
    b.addEventListener('click', ev => { ev.stopPropagation(); menu(b); });
    return b;
  }
  function sidePic(w, h, src, check) {   // the picture at the thing's own shape on its stage (a black frame while there is none)
    const stage = el('div', 'hm-side-stage' + (check ? ' hm-side-ck' : ''));
    if (w > 0 && h > 0) stage.style.setProperty('--hm-ar', String(Math.round(w / h * 10000) / 10000));
    const pic = document.createElement(src ? 'img' : 'span');
    pic.className = 'hm-side-pic';
    if (src) { pic.alt = ''; if (typeof src === 'string') pic.src = src; else src.then(u => { if (u) pic.src = u; else pic.removeAttribute('src'); }).catch(() => {}); }
    stage.appendChild(pic);
    return stage;
  }
  /* #1029: a card's name stands on one line and ends in … when it is long, so the pointer resting on it says it in full */
  function named(full) { const n = el('div', 'hm-name', full); n.title = full; return n; }
  function sideHead(side, status, name, sub) {
    const hd = el('div', 'hm-side-head');
    if (status) { const st = el('div', 'hm-side-st'); if (status.dot) { const d = el('span', 'hm-side-dot'); d.setAttribute('aria-hidden', 'true'); st.appendChild(d); } st.appendChild(document.createTextNode(status.words)); hd.appendChild(st); }
    const nm = el('h2', 'hm-side-name', name);
    hd.appendChild(nm);
    if (sub) hd.appendChild(el('div', 'hm-side-sub', sub));
    side.appendChild(hd);
  }
  function sideFacts(side, facts) {   // [label, value] pairs, the empty ones left out
    const dl = el('dl', 'hm-side-dl');
    facts.filter(f => f[1]).forEach(f => { const d = el('div'); d.appendChild(el('dt', null, f[0])); d.appendChild(el('dd', null, String(f[1]))); dl.appendChild(d); });
    side.appendChild(dl);
  }
  function sideCard(sel, make) {   // the item's card in Home's own list, or one made for its actions (a search can hide the row)
    const c = grid && grid.querySelector(sel);
    return (c && c._fmSide) ? c : make();
  }
  function sideProject() {
    const list = projectsInGridOrder();
    if (!list.length) return null;
    const openId = FM.storage.openProjectId(), p = list.find(x => x.id === openId) || list[0], open = p.id === openId;
    return {
      key: ['p', p.id, p.name, p.width, p.height, p.fps, p.layers, p.duration, p.modified, open ? 1 : 0].join('|'),
      label: open ? 'Open project' : 'Last edited project',
      refresh: side => {   // the same project shown again: only its picture can have changed (a new one is taken after Home opens)
        const pic = side.querySelector('.hm-side-stage > img.hm-side-pic');
        if (pic) FM.projects.getThumb(p.id).then(u => { if (u && pic.isConnected && pic.getAttribute('src') !== u) pic.src = u; }).catch(() => {});
      },
      build: side => {
        const card = sideCard('.hm-card[data-pid="' + cssId(p.id) + '"]', () => projectCard(p)), S = card._fmSide;
        side.appendChild(sidePic(p.width, p.height, FM.projects.getThumb(p.id), false));
        sideHead(side, open ? { dot: true, words: 'Open in the editor' } : null, nameSaid(p));
        sideFacts(side, [['Aspect', aspectLabel(p.width, p.height)], ['Resolution', p.width && p.height ? p.width + ' × ' + p.height : ''], ['Frame rate', p.fps ? p.fps + ' fps' : ''],
          ['Layers', p.layers != null ? String(p.layers) : ''], ['Length', fmtDur(p.duration)], ['Edited', ago(p.modified)]]);
        const acts = el('div', 'hm-side-acts'), has = S ? S.items().filter(Boolean).map(x => x.label) : [];
        const run = w => () => { const it = S && S.items().find(x => x && x.label === w); if (it && it.action) it.action(); };
        if (S) acts.appendChild(sideBtn('hm-side-go', 'Continue editing', 'go', () => S.go(), true));
        if (has.indexOf('Duplicate') >= 0) acts.appendChild(sideBtn('hm-side-b', 'Duplicate', 'dup', run('Duplicate')));
        if (has.indexOf('Export video…') >= 0) acts.appendChild(sideBtn('hm-side-b', 'Export', 'exp', run('Export video…')));
        if (S) acts.appendChild(sideMore(nameSaid(p), S.menu));
        side.appendChild(acts);
      },
    };
  }
  function sideItem(kind) {   // the chosen template or element
    const id = sideChosenId(kind), x = id && sideList(kind).find(y => y.id === id);
    if (!x) return null;
    const tpl = kind === 'templates', n = x.count || 0;
    return {
      key: [kind, x.id, x.name, x.width, x.height, x.duration, n, x.thumb ? x.thumb.length : 0].join('|'),
      label: tpl ? 'Chosen template' : 'Chosen element',
      build: side => {
        const card = sideCard('.hm-card[data-pid="' + cssId(x.id) + '"]', () => (tpl ? templateCard(x) : elementCard(x))), S = card._fmSide;
        side.appendChild(sidePic(tpl ? x.width : 1, tpl ? x.height : 1, x.thumb || null, !tpl));
        sideHead(side, { words: tpl ? 'Template' : 'Element' }, nameSaid(x, tpl ? 'Template' : 'Element'));
        sideFacts(side, tpl ? [['Aspect', aspectLabel(x.width, x.height)], ['Size', x.width && x.height ? x.width + ' × ' + x.height : ''], ['Length', fmtDur(x.duration)]]
          : [['Layers', String(n)], ['Size', x.width && x.height ? x.width + ' × ' + x.height : ''], ['Length', x.duration ? fmtDur(x.duration) : '']]);
        const acts = el('div', 'hm-side-acts');
        if (S && tpl) { acts.appendChild(sideBtn('hm-side-go', 'New project from template', 'go', () => S.go(), true)); acts.appendChild(sideBtn('hm-side-b', 'Edit template', 'edit', () => S.edit())); }
        if (S && !tpl) { acts.appendChild(sideBtn('hm-side-go', 'Edit element', 'go', () => S.go(), true)); acts.appendChild(sideBtn('hm-side-b', 'Add to the open project', 'add', () => S.use())); }
        if (S) acts.appendChild(sideMore(nameSaid(x, tpl ? 'Template' : 'Element'), S.menu));
        side.appendChild(acts);
      },
    };
  }
  function sideSelection() {   // HM2 on a computer: what Select has chosen, with the select bar's own Duplicate and Delete
    const K = selKind(), ids = [...selected], all = K.noun === 'project' ? (FM.projects.list() || []) : sideList(tab);
    const picked = ids.map(id => all.find(x => x.id === id) || (FM.projects.list() || []).find(x => x.id === id)).filter(Boolean);
    const n = ids.length, noun = K.noun + (n === 1 ? '' : 's');
    return {
      key: ['sel', tab, ids.join(',')].join('|'),
      label: 'Selection',
      build: side => {
        const stage = el('div', 'hm-side-stage');
        if (picked.length) {
          const fan = el('div', 'hm-side-fan');
          picked.slice(0, 2).forEach(x => {
            const one = sidePic(x.width || 1, x.height || 1, K.noun === 'project' ? FM.projects.getThumb(x.id) : (x.thumb || null), false).firstChild;
            if (x.width > 0 && x.height > 0) one.style.setProperty('--hm-ar', String(Math.round(x.width / x.height * 10000) / 10000));
            fan.appendChild(one);
          });
          stage.appendChild(fan);
        }
        side.appendChild(stage);
        const len = picked.reduce((s, x) => s + (x.duration || 0), 0), lay = picked.reduce((s, x) => s + (x.layers || x.count || 0), 0);
        const names = picked.slice(0, 3).map(x => nameSaid(x)).join(', ') + (picked.length > 3 ? ' and ' + (picked.length - 3) + ' more' : '');
        sideHead(side, { words: 'Selected' }, n + ' ' + noun, n ? [names, K.noun === 'project' ? fmtDur(len) : '', lay ? lay + (lay === 1 ? ' layer' : ' layers') : ''].filter(Boolean).join(' · ') : '');
        const acts = el('div', 'hm-side-acts');
        const fwd = sel => () => { const b = document.querySelector('#hm-selbar ' + sel); if (b && !b.disabled) b.click(); };
        if (K.canDuplicate) { const d = sideBtn('hm-side-b hm-side-wide', 'Duplicate', 'dup', fwd('.hm-selbtn:not(.danger):not(.hm-selall):not(.hm-selcancel)')); d.disabled = !n; acts.appendChild(d); }
        const x = sideBtn('hm-side-b hm-side-wide danger', 'Delete', 'del', fwd('.hm-selbtn.danger')); x.disabled = !n; acts.appendChild(x);
        side.appendChild(acts);
      },
    };
  }
  function renderSide() {
    if (!root) return;
    let side = document.getElementById('hm-side');
    const what = (lookOn() && tab !== 'tutorials' && sideRoom()) ? (selectMode ? sideSelection() : tab === 'projects' ? sideProject() : sideItem(tab)) : null;
    if (!what) {   // the look off, a screen under 1100 px, Tutorials, or nothing to show: no panel, and the list takes the whole width
      if (side) side.remove();
      if (root.classList.contains('hm-side-on')) root.classList.remove('hm-side-on');
      sideKey = '';
      return;
    }
    root.classList.add('hm-side-on');
    if (side && side.parentNode === root && sideKey === what.key) { if (what.refresh) what.refresh(side); return; }
    if (!side) { side = el('aside', 'hm-side'); side.id = 'hm-side'; }
    if (side.parentNode !== root) root.insertBefore(side, root.querySelector('.hm-scroll'));
    sideKey = what.key;
    side.textContent = '';
    side.setAttribute('aria-label', what.label);
    what.build(side);
  }

  function projectCard(p, subOverride) {
    // a DIV, not a button — a card is a <button> and the ⋯ is a nested <button>, which is invalid
    // HTML and silently breaks the inner tap on iOS Safari (the "three dots do nothing" bug).
    const isOpen = p.id === FM.storage.openProjectId();   // THIS tab's project (queue 936 review): a window with nothing open must not badge another window's
    const card = el('div', 'hm-card' + (isOpen ? ' hm-open' : '') + (selectMode && selected.has(p.id) ? ' hm-sel' : ''));
    /* NO PER-CARD GRAIN ANY MORE (queue 157) — the four rounds of tuning that produced the phase
       offset and the per-card tile pair moved to the background with the field itself, where there is
       one surface and so nothing to de-synchronise. The cards are smooth now; see #hm-grain. */
    card.setAttribute('role', 'button'); card.tabIndex = 0; card.dataset.pid = p.id;
    card.setAttribute('aria-label', nameSaid(p) + ', open project');
    const th = el('div', 'hm-thumb');
    // Thumbnails now live in IndexedDB (out of the autosave-hot index) — load async, placeholder first.
    const ph = drawnMark('span', 'hm-thumb-empty', 'play'); th.appendChild(ph);
    FM.projects.getThumb(p.id).then(url => { if (url) { const img = document.createElement('img'); img.src = url; img.alt = ''; img.addEventListener('load', () => { if (ph.parentNode) ph.remove(); }); th.insertBefore(img, ph); } });
    th.appendChild(el('span', 'hm-dur', fmtDur(p.duration)));   // Timecode badge on the thumb
    if (isOpen) th.appendChild(el('span', 'hm-open-badge', 'OPEN'));
    if (isPinned('projects', p.id)) { th.appendChild(pinBadge()); card.classList.add('is-pinned'); }
    const cx = collabOf(p);
    if (cx) th.appendChild(liveBadge(cx));
    // The tick is selectify's now (v6.17) — appending one here as well would put TWO in the corner.
    const name = named(nameSaid(p));
    // duration lives on the thumb badge; the meta line carries the set: aspect · resolution · fps · layers
    const meta = el('div', 'hm-meta');
    const mi = txt => { if (txt) meta.appendChild(el('span', 'hm-mi', txt)); };
    mi(aspectLabel(p.width, p.height));
    mi(resLabel(p.width, p.height));
    mi(p.fps ? p.fps + 'fps' : '');       // older cards have no fps yet — it fills in when the project is next opened
    mi(p.layers != null ? p.layers + (p.layers === 1 ? ' layer' : ' layers') : '');
    /* #967 B3 (J4-9): a friend's copy says where it stands — live now, ended, or not connected; it said nothing after
       "Shared by Ezra" once the owner had ended it or gone away. */
    const sub = el('div', 'hm-sub', subOverride || (cx && cx.kind === 'shared'
      ? 'Shared by ' + cx.host + (cx.ended ? ' · ended' : cx.now ? ' · live now' : ' · not connected')
      : 'edited ' + ago(p.modified)));
    let rowLn = null;   // #1255: the row's one line, under the new look only (see lookOn)
    if (lookOn()) {
      card.classList.add('hm-row');
      if (p.width > 0 && p.height > 0) card.style.setProperty('--hm-ar', String(Math.round(p.width / p.height * 10000) / 10000));
      const nameT = el('span', 'hm-name-t', name.textContent);
      name.textContent = ''; name.appendChild(nameT);
      if (isPinned('projects', p.id)) name.appendChild(rowPin());
      const since = subOverride || (cx && cx.kind === 'shared' ? sub.textContent : ago(p.modified));
      rowLn = isOpen ? rowLine(['Open', fmtDur(p.duration), subOverride], true) : rowLine([fmtDur(p.duration), since], false);
    }
    const more = moreBtn();
    more.setAttribute('aria-label', 'Project actions');
    let menuFrom = null;   // #1255 HX2: the button the menu opened from, for the computer's Delete panel to hang from
    const menu = (btn) => {   // #1255 H9a: the ⋯ menu, from the row's ⋯ or from the button on the computer's panel beside the list
      menuFrom = btn;
      const r = btn.getBoundingClientRect();
      /* `{ right, above }` at the end of this call (queue 918.13), and on the template / element / draft ⋯
         below: the menu hangs under the ⋯, right edge to right edge, at every window width (or sits above
         it when there is no room below). It opened from the dot's LEFT edge and hung 106px past the card
         column at 1280, and the `innerWidth - 210` clamp put it somewhere else again at 900. */
      FM.contextMenu.show(Math.min(r.left, window.innerWidth - 210), r.bottom + 4, items(), { right: r.right, above: r.top, from: r, opener: btn });   // #1255 D1: under the new look it hangs from the ⋯ on a pointer
    };
    const items = () => [
        { label: 'Open', action: () => openProject(p.id) },
        pinMenuItem('projects', p.id),
        { label: 'Rename…', action: async () => { const n = await (lookOn() ? hxOpen('rename', p, { from: menuFrom }) : FM.ask({ title: 'Rename project', input: { value: p.name || '' }, ok: 'Rename' })); /* #1255 HR3 under the look */ if (n && n.trim()) { await FM.projects.rename(p.id, n.trim()); render(); revealCard(p.id); } } },   // a rename re-sorts the card (latest edit first, or A–Z) — show him where it went
        // queue 915 clause 3: duplicate() now says when there is no whole copy — the template/element twins' wording
        /* §19.6: somebody else's shared copy is not his to duplicate, template or share — it can be kept as his
           own (the same detach Leave does), exported, or left and deleted. */
        ...(cx && cx.kind === 'shared' ? [
          /* #1091: a watch-only copy (FM.collab.watchOnly — shared to watch, exporting off) has nothing to keep, so
             Leave & delete is its one way out. */
          ...((FM.collab && FM.collab.watchOnly && FM.collab.watchOnly(p.id)) ? [] : [{ label: 'Keep as my own copy', action: async () => {
            if (!await FM.ask({ title: 'Keep this as your own project?', message: 'It stops being a copy of ' + cx.host + '’s project and becomes yours. Their changes stop arriving.', ok: 'Keep as mine' })) return;
            const s = FM.collab.session;
            if (s && !s.isOwner && s.gpid === p.id) { await FM.collab.leave({ keep: true }); }
            else {
              try { FM.projects.patchCollab(p.id, { ended: 'left' }); } catch (e) {}
              const nid = await FM.projects.detachLinked(p.id);
              if (!nid && FM.toast) FM.toast('Could not make it your own. The device may be full');
            }
            render();
          } }]),
          { label: 'Leave & delete', danger: true, action: async () => {
            if (!await FM.ask({ title: 'Leave and delete this copy?', message: 'Your copy of ' + cx.host + '’s project is removed from this device. Their project is not touched.', ok: 'Leave & delete', danger: true })) return;
            const s = FM.collab.session;
            if (s && !s.isOwner && s.gpid === p.id) await FM.collab.leave({ keep: false });
            else await FM.projects.remove(p.id);
            render();
          } }
        ] : [
          { label: 'Duplicate', action: async () => {
            if (FM.toast) FM.toast('Duplicating…', 1200);
            const had = new Set(FM.projects.list().map(x => x.id));
            const ok = await FM.projects.duplicate(p.id);
            render();
            if (!ok) {
              // queue 1003: storage is blamed only when a write was refused for room; a clip that could not be read is not "full"
              const full = FM.projects.lastDuplicateWhy && FM.projects.lastDuplicateWhy() === 'space';
              if (FM.toast) FM.toast(full ? 'Could not make the copy. Storage is full' : 'Could not make the copy');
              return;
            }
            const made = FM.projects.list().find(x => !had.has(x.id));
            if (made) revealCard(made.id);   // the copy lists FIRST — from down the list it landed off screen and Duplicate looked like it did nothing
          } },
          /* §19.6: "Share live…" after Duplicate — it opens the project, then the Share panel.
             #967 (his words: "you can never turn it off on any project ever"): a project that is live, or holds a room
             kept from before, offers Stop sharing here instead — the same question as the panel's, and it drops the
             room without opening (and so re-arming) the project. And "Share live…" opens the people door, never an arm:
             on a phone that is the Friends block, where only Start sharing starts anything (U.openPeople). */
          ...((FM.collab && FM.collab.ui && FM.collab.ui.labsOn && FM.collab.ui.labsOn() && FM.collab.ui.share)
            ? [(FM.collab.ui.isSharing && FM.collab.ui.isSharing(p.id))
              ? { label: 'Stop sharing', danger: true, action: async () => {
                if (await FM.collab.ui.stopSharing(p.id)) render();
              } }
              : { label: 'Share live…', action: async () => {
                const ok = await openProject(p.id);
                if (!ok) { if (ok === false && FM.toast) FM.toast('Busy opening a project. Try again'); return; }
                if (lookOn() && FM.collab.ui.shareHome) { setTimeout(() => { try { FM.collab.ui.shareHome(); } catch (e) {} }, 260); return; }   // #1255 HL2: its own sheet (the Friends block itself where it cannot be)
                setTimeout(() => { try { (FM.collab.ui.openPeople || FM.collab.ui.share)(); } catch (e) {} }, 260);
              } }] : [])
        ]),
        /* queue 921 S7 review: the save points taken while he shared this project, readable WITHOUT sharing it
           again (Share would arm a new room, and write a save point of its own, just to show the list). With
           Labs on only, and never on somebody else's shared copy — the save points are the owner's. */
        ...((FM.collab && FM.collab.ui && FM.collab.ui.labsOn && FM.collab.ui.labsOn() && FM.collab.ui.versions && !p.collab && ckptPids && ckptPids.has(p.id))
          ? [{ label: 'Earlier versions…', action: () => { FM.collab.ui.versions(p.id, nameSaid(p)); } }] : []),
        // Sits directly under Duplicate: both make a NEW thing out of this project, so they read as a
        // pair. It was buried below Select… (a mode, not a creation) and Ezra asked for a feature that
        // was already here — which is a findability problem, not a missing one.
        /* UPDATE THE TEMPLATE THIS PROJECT CAME FROM (queue 408 clause 2). Ezra: "templates need to be
           editable as well, currently they ain't."
           Opening a template already forks a real, fully editable project — the missing half was the way
           back. It shows only when this project came from a template that still exists, so it is never a
           dead entry, and it sits directly above "Save as template…" because the two are the same pair as
           Update/Save on presets: one overwrites where you came from, the other makes a new one. */
        ...(function () {
          const src = p.fromTemplate && (FM.templates.list() || []).find(t => t.id === p.fromTemplate);
          if (!src) return [];
          return [{ label: 'Update template “' + src.name + '”', action: async () => {
            if (!await FM.ask({ title: 'Update template', message: 'Replace the “' + src.name + '” template with this project as it is now?', ok: 'Update' })) return;
            if (FM.toast) FM.toast('Updating template…', 1200);
            const ok = await FM.templates.updateFrom(src.id, p.id);
            if (FM.toast) FM.toast(ok ? 'Updated “' + src.name + '”' : 'Could not update the template');
            render();
          } }];
        })(),
        ...(cx && cx.kind === 'shared' ? [] : [
        { label: 'Save as template…', action: async () => {
          const n = await FM.ask({ title: 'Save as template', message: 'Template name', input: { value: p.name || 'My template' }, ok: 'Save' }); if (!n || !n.trim()) return;
          const ok = await FM.templates.save(n.trim(), p.id);
          if (FM.toast) FM.toast(ok ? 'Template saved' : 'Could not save template');
        } },
        // The other half of "build a new element": the same shelf as Save as template, because from
        // here they are the same gesture — turn this project into a reusable thing.
        { label: 'Save as element…', action: async () => {
          const n = await FM.ask({ title: 'Save as element', message: 'Element name', input: { value: p.name || 'My element' }, ok: 'Save' }); if (!n || !n.trim()) return;
          const ok = await FM.elements.saveFromProject(p.id, n.trim());
          if (FM.toast) FM.toast(ok ? 'Element saved' : 'Could not save element');
          render();
        } }]),
        { label: 'Select…', action: () => { enterSelect(p.id); } },
        // EXPORT VIDEO — the same dialog the editor's Export button opens (format, resolution, frame
        // rate, quality, range). It used to fire FM.storage.exportFile() the instant you tapped, which
        // silently downloaded a .fmotion.json project file: no options, and not what "Export" means to
        // anyone. Rendering video needs the scene and its media actually loaded, so this opens the
        // project first and leaves you in it — you are exporting THAT project, so that is where you
        // should be standing.
        { label: 'Export video…', action: async () => {
          const ok = await openProject(p.id);
          if (!ok) { if (ok === false && FM.toast) FM.toast('Busy opening a project. Try again'); return; }   // null = he chose to stay (queue 690): nothing to add
          // let the editor finish laying out before the dialog measures the project for its presets
          setTimeout(() => { if (FM.showExportDialog) FM.showExportDialog(); }, 260);
        } },
        // the project FILE (.fmotion.json) is a different thing — a backup you can re-import — so it
        // keeps its own entry, and still exports without stealing the OPEN badge from your project
        { label: 'Save project file…', action: async () => {
          /* ⚠️ ANOTHER PROJECT IS SAVED FROM WHERE IT IS STORED, NOT BY OPENING IT (queue 690, seventh hunt). This opened
             the card's project, exported it and opened his own again — and that second open is a reload from disk: his
             undo history, his playhead and his selected layer were all gone when he went back in, and the card he only
             backed up was re-pictured from its first frame. FM.storage.exportProjectFile writes the same file from the
             stored project and leaves the open one alone (and with nothing open, nothing is opened — queue 936). */
          if (p.id !== FM.storage.openProjectId()) {
            if (!(await FM.storage.exportProjectFile(p.id)) && FM.toast) FM.toast('That project is no longer on this device', 3200);
            return;
          }
          const ok = await openProject(p.id, true);   // his OPEN project: no switch — this only puts back any media Home released (queue 385)
          if (!ok) { if (ok === false && FM.toast) FM.toast('Busy opening a project. Try again'); return; }   // another open in flight: exporting now would serialize the WRONG scene
          await FM.storage.exportFile();
        } },
        /* #967 B3 (J4-10): a friend's copy has ONE delete — Leave & delete, above — not a second, generic Delete… beside it.
           And Delete on a project he is sharing says who is in it, and ends it for them first (`ended` — not the `paused`
           the switch away from a deleted open project would otherwise have told them). */
        ...(cx && cx.kind === 'shared' ? [] : [
        { sep: true },
        { label: 'Delete…', danger: true, action: async () => {
          const sh = sharedOf([p.id]), who = sh.who, shared = sh.ids.length > 0;
          // #1004 + #1005: a project that can't be opened is asked about in its own words, with Save a copy first
          if (FM.projects.isUnreadable && FM.projects.isUnreadable(p.id)) { await deleteUnreadable(p, shared); return; }
          const message = who.length ? namesOf(who) + (who.length === 1 ? ' is' : ' are') + ' working in this now. Deleting ends it for everyone. This cannot be undone.'
            : shared ? 'Delete "' + nameSaid(p) + '"? It is shared, so deleting it stops sharing, and the link and short code stop working. This cannot be undone.'
            : 'Delete "' + nameSaid(p) + '"? This cannot be undone.';
          if (!await (lookOn() ? hxOpen('delete', p, { message: message, from: menuFrom }) : FM.ask({ title: 'Delete project', message: message, ok: 'Delete', danger: true }))) return;   // #1255 HX2 under the look
          await FM.projects.remove(p.id, shared && (() => endSharedFor(p.id))); render();   // #1233: as in deleteUnreadable
        } }]),
      ];
    more.addEventListener('click', (ev) => { ev.stopPropagation(); menu(more); });
    // #1255 H9a: what the computer's panel beside the list does for this project (renderSide); nothing with the look off
    if (lookOn()) card._fmSide = { go: () => openProject(p.id, false, card.isConnected ? card : undefined), menu: menu, items: items };
    const body = el('div', 'hm-body');
    body.appendChild(name); body.appendChild(meta); body.appendChild(sub);
    if (rowLn) body.appendChild(rowLn);
    card.appendChild(th); card.appendChild(body);
    if (!selectMode) card.appendChild(more);   // the ⋯ menu is redundant while selecting (the check owns that corner)
    // The open project's travelling glint (Ezra: "make it so the project that's open, along the border
    // of it has a moving glint that follows around it"). It is a light running around the card's EDGE,
    // not a glow on the card, so it can be obvious without changing the contrast of anything you read.
    // Added last so it paints over the thumb and the ⋯, and marked aria-hidden — the OPEN badge on the
    // thumbnail is what carries this meaning for a screen reader; this is the same fact, in light.
    // The <i> is the part that spins; .hm-glint masks it down to a 1.5px ring (see styles.css).
    if (isOpen) FM.glintRing(card, 'hm-glint');
    // Select, the ticks, the hold and the drag-paint all come from selectify now (v6.17) — this block
    // used to hold its own copy, which is exactly why the other two tabs never had any of it.
    // projectCard doesn't use the return value: its ⋯ is appended above, under its own `!selectMode`.
    selectify(card, th, p.id, () => openProject(p.id, false, card));
    keyActivate(card);
    return card;
  }

  /* ═══ SHOW HIM WHERE THE CARD WENT (queue 690, seventh hunt) ═══════════════════════════════════════════════════════
   * The list is sorted — latest edit first, or A–Z — so a Duplicate or a Rename from a card's ⋯ puts the result
   * somewhere else in it: the copy is the newest project, so it lists first. From a project down a long list that was
   * 4,000 px above the screen, and Duplicate's only message was Duplicating…, so to him it did nothing and the natural
   * next move was to press it again and make a second copy. A renamed card simply vanished from where he was looking.
   * So the list scrolls to the card (smoothly, so he sees which way it went — instantly with reduced motion) and the
   * card is outlined in the accent for a moment once it has ARRIVED: a 4,000 px glide takes about a second (measured
   * 1.1 s at 380), and an outline lit at the start had nearly faded by the time the card reached him. Nothing moves
   * when the card is already in full view. */
  function revealCard(id) {
    const sc = root && root.querySelector('.hm-scroll');
    const find = () => id && grid && grid.querySelector('.hm-card[data-pid="' + id + '"]');
    const c = find();
    if (!sc || !c) return false;   // not listed (a search is on and it does not match) — nothing to show
    const flash = () => {
      const k = find(); if (!k) return;   // a rebuild since — the live card is the one he sees
      k.classList.remove('hm-found'); void k.offsetWidth; k.classList.add('hm-found');
      setTimeout(() => k.classList.remove('hm-found'), 1700);
    };
    const r = c.getBoundingClientRect(), s = sc.getBoundingClientRect();
    if (r.top >= s.top + 8 && r.bottom <= s.bottom - 8) { flash(); return true; }
    const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
    const to = Math.max(0, Math.min(max, sc.scrollTop + (r.top - s.top) - (sc.clientHeight - r.height) / 2));   // the card in the middle of the list
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try { sc.scrollTo({ top: to, behavior: reduced ? 'auto' : 'smooth' }); } catch (e) { sc.scrollTop = to; }
    // Light it when the glide lands — or stops (his finger caught it), or after 1.6 s whatever happened.
    const t0 = performance.now(); let last = -1, still = 0;
    const settle = () => {
      const y = sc.scrollTop;
      still = Math.abs(y - last) < 0.5 ? still + 1 : 0; last = y;
      if (Math.abs(y - to) < 2 || still >= 6 || performance.now() - t0 > 1600) flash(); else requestAnimationFrame(settle);
    };
    requestAnimationFrame(settle);
    return true;
  }

  /* ---------- paint-select: drag across cards to select a run of them ---------------------------
   * Same gesture the timeline uses on track heads, so it feels like one app: the selection this
   * drag makes is always the SPAN anchor→current card, which means dragging back the way you came
   * un-selects what you passed instead of forcing you to undo it by hand. Cards ticked before the
   * gesture started are never disturbed.
   *
   * Deliberately does NOT re-render while dragging — render() rebuilds the grid, which would detach
   * the card under your finger mid-gesture. Classes are painted straight onto the elements and the
   * bar is reconciled on release.
   */
  let paint = null;
  function cardEls() { return grid ? [].slice.call(grid.querySelectorAll('.hm-card[data-pid]')) : []; }
  function paintClasses() {
    cardEls().forEach(el => {
      const on = selected.has(el.dataset.pid);
      el.classList.toggle('hm-sel', on);
      const chk = el.querySelector('.hm-check');
      if (chk) { chk.classList.toggle('on', on); chk.textContent = on ? '✓' : ''; }
    });
  }
  function beginPaint(id, y) {
    const ids = cardEls().map(el => el.dataset.pid);
    const anchor = ids.indexOf(id);
    if (anchor < 0) return;
    paint = { ids: ids, anchor: anchor, pre: new Set(selected), last: anchor, moved: false, y: y, raf: 0 };
    // The cards' own pointerup only fires when you release ON the card you started from. Releasing
    // over a gap, over the select bar, or outside the grid left `paint` alive with its auto-scroll
    // rAF still running — the list kept scrolling by itself and the next tap painted a range.
    paint.onUp = function () { endPaint(); };
    window.addEventListener('pointerup', paint.onUp);
    window.addEventListener('pointercancel', paint.onUp);
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
  }
  function paintTo(clientY) {
    if (!paint) return;
    const els = cardEls();
    // Use each card's vertical band rather than elementFromPoint, so sliding sideways off the card
    // (or past the ends of the list) keeps extending the range instead of stalling.
    let idx = paint.last;
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) { idx = i; break; }
      if (i === 0 && clientY < r.top) idx = 0;
      if (i === els.length - 1 && clientY > r.bottom) idx = els.length - 1;
    }
    paint.last = idx;
    const lo = Math.min(paint.anchor, idx), hi = Math.max(paint.anchor, idx);
    selected.clear();
    paint.pre.forEach(v => selected.add(v));           // pre-existing ticks survive untouched
    for (let i = lo; i <= hi; i++) selected.add(paint.ids[i]);
    paintClasses();
    renderSelBar();
  }
  // Auto-scroll when the finger sits near the top/bottom of the list, so a long run is reachable.
  function paintAutoScroll() {
    if (!paint) return;
    const sc = root && root.querySelector('.hm-scroll');
    if (sc) {
      const r = sc.getBoundingClientRect(), EDGE = 56;
      let d = 0;
      if (paint.y < r.top + EDGE) d = -(EDGE - (paint.y - r.top));
      else if (paint.y > r.bottom - EDGE) d = EDGE - (r.bottom - paint.y);
      if (d) { sc.scrollTop += d * 0.35; paintTo(paint.y); }
    }
    paint.raf = requestAnimationFrame(paintAutoScroll);
  }
  function endPaint() {
    if (!paint) return;
    if (paint.raf) cancelAnimationFrame(paint.raf);
    if (paint.onUp) { window.removeEventListener('pointerup', paint.onUp); window.removeEventListener('pointercancel', paint.onUp); }
    const did = paint.moved;
    paint = null;
    // `_paintedAway` exists to swallow the click that ends a drag — but that click lands on the card
    // you RELEASED over, so the flag on the card the drag STARTED from was never cleared and quietly
    // ate a genuine tap on it later. Clear them all once the click has had its turn (a 0ms timeout
    // runs after the click event that follows pointerup).
    setTimeout(function () { cardEls().forEach(function (el) { el._paintedAway = false; }); }, 0);
    renderSelBar();
    return did;
  }

  function toggleSel(id) {
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    // update the tapped card IN PLACE — a full render() rebuilt the whole grid and re-fetched every
    // thumbnail from IndexedDB per tick (each card flashing its ▶ placeholder) on a big library
    const card = grid && grid.querySelector('.hm-card[data-pid="' + id + '"]');
    if (card) {
      const on = selected.has(id);
      card.classList.toggle('hm-sel', on);
      const chk = card.querySelector('.hm-check');
      if (chk) { chk.classList.toggle('on', on); chk.textContent = on ? '✓' : ''; }
    }
    renderSelBar();
  }
  function enterSelect(preId) {
    selectMode = true; selected.clear(); if (preId) selected.add(preId);
    render();
    // The menu opener is replaced by render(). Keep keyboard users at the selection controls.
    // (#1255 HM2: under the new look a phone's Cancel is in the header, #hm-selhead — the one that is drawn takes the focus)
    const cancel = [].slice.call(document.querySelectorAll('#hm-selhead .hm-selcancel, #hm-selbar .hm-selcancel')).filter(b => b.getClientRects().length)[0];
    if (cancel) cancel.focus({ preventScroll: true });
  }
  /* WHICH SELECTED IDS A STORE CAN ACTUALLY DUPLICATE (queue 834 u14). A DRAFT is a project wearing an
     Elements/Templates card, so its id means nothing to FM.elements / FM.templates — the same routing the
     bulk DELETE handler already does. Its own function so the rule is assertable without owning a draft,
     a store and a select bar. */
  function dupPlan(ids) {
    const draftIds = new Set((FM.projects.list() || []).filter(x => x.elementDraft || x.templateDraft).map(x => x.id));
    const doable = ids.filter(id => !draftIds.has(id));
    return { doable: doable, drafts: ids.length - doable.length };
  }
  FM._dupPlan = dupPlan;   // suite seam

  function exitSelect() { selectMode = false; selected.clear(); const b = document.getElementById('hm-selbar'); if (b) b.remove(); render(); }

  // Bottom action bar shown while selecting: Delete (n) · Duplicate (n) · Select all · Cancel.
  /* Per-tab from v5.04. Everything here used to be hardwired to FM.projects, which was safe only
   * because Select could not be entered anywhere else. Now that it can, each action has to resolve
   * against the list actually on screen — otherwise "Delete 3" on the Templates tab would have gone
   * looking for three template ids in the PROJECT store. */
  function selKind() {
    if (tab === 'tutorials') return null;   // nothing selectable: a lesson has no actions (#1082)
    /* canDuplicate is true for all three now (queue 374). It was false here because only FM.projects had
       a duplicate() — and the bulk handler called FM.projects.duplicate() by name whatever tab was open,
       so had the button ever been shown on these two it would have looked up a template id in the project
       store, found nothing and returned silently. Both stores have one now, and the handler goes through
       K.store, so the button and the thing it calls can no longer disagree about which library it is in. */
    if (tab === 'templates') return { noun: 'template', store: FM.templates, canDuplicate: true };
    if (tab === 'elements') return { noun: 'element', store: FM.elements, canDuplicate: true };
    return { noun: 'project', store: FM.projects, canDuplicate: true };
  }
  /* One empty state for all three tabs (v5.30). It used to be a single line of 13px italic
     --text-faint pinned to the TOP of the tab body: measured at 380x820 that was a 26px paragraph
     followed by 517px of dead background, and at 1440x900 a single 11px line above a 611px void —
     99.1% of the body empty. It read as a broken page rather than an empty one, and it is the first
     thing a new user sees on two of the three tabs.
     A mark, a bold title and one short line, centred by the CSS below. The Elements copy was five
     lines of explainer; centring five lines of small italic would not have helped, so it is trimmed
     to the sentence that actually says what an element IS. */
  function emptyState(mark, title, line) {
    const box = el('div', 'hm-empty');
    box.appendChild(drawnMark('div', 'hm-empty-mark', mark));   // #1255: `mark` is the NAME of a drawing now
    box.appendChild(el('div', 'hm-empty-title', title));
    if (line) {   // queue 936: the Projects one is a title and nothing else — his words, "just say Lets make something"
      const p = document.createElement('p');
      p.textContent = line;
      box.appendChild(p);
    }
    return box;
  }

  /* queue 936: the doodle-swoop arrow to the + (js/home-arrow.js), drawn once the empty state has laid out. While the
     intro is still hiding Home (.hm-preintro) it waits for the intro to hand over, so its own draw-on is seen, not
     played behind the logo. */
  function arrowSoon(api) {
    api = api || FM.homeArrow;   // #1255 HF4: the first run's runway (FM.homeRunway, js/home-arrow.js) is drawn the same way
    if (!api || !root) return;
    if (api.hold) api.hold();   // queue 989: still empty — the arrow that is up stays until its redraw takes over
    // not isOpen(): render() runs INSIDE open(), before the screen is un-hidden; one frame later it is laid out
    // …and a timer as well as the frame: a page the browser is not painting (hidden, or off screen) runs no frames at all
    const draw = () => {
      let done = false;
      const go = () => { if (done) return; done = true; if (root && !root.classList.contains('hidden') && tab === 'projects') api.draw(); };
      requestAnimationFrame(() => requestAnimationFrame(go));
      setTimeout(go, 150);
    };
    if (!root.classList.contains('hm-preintro')) { draw(); return; }
    const mo = new MutationObserver(() => { if (!root.classList.contains('hm-preintro')) { mo.disconnect(); setTimeout(draw, 260); } });
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  /* ═══ #1255 HF4: HIS FIRST RUN UNDER THE NEW LOOK (home3/HF4r-{dark,light}-{phone,desk}; 1255-PICKS.md's First run row) ═══════
     His words (REQUESTS.md, the HF4 entry): "maybe we should just have the first thing is like it just saying make your first
     video ... instead of it saying, let's see what you're made of, it could just be, some text that's like, let's get started ...
     And then you click on that and it takes you to that tutorial. And then once you beat that tutorial, it will take you to the
     next one ... or get straight into it ... a different type of arrow pointing towards the plus to create button at the bottom in
     the middle". So with no project yet and the look on, Projects is: Let's get started in the display face; lesson 1 under it as
     a card (its number on the accent's soft ground, its title, Tutorial and its place in its chapter, a chevron) that opens it
     (FM.tutorials.startFirst, whose Next walks on); "or get straight into it" under that, which does what the + does; and the
     runway, dots from under those words to the + (FM.homeRunway, js/home-arrow.js), in place of queue 936's swoop. Every word is
     textContent and the chevron a constant drawing. With the look off none of this runs: Projects is queue 936's screen, swoop and
     all. tools/look/layout/home-first.css lays it out. */
  function firstRunOn() { return lookOn() && !!FM.homeRunway; }
  function firstRun() {
    // it comes in (.hm-first-in) only when Home has just opened or come back to Projects: a redraw (a refresh, a picture grab, a
    // look change) keeps it still, as the runway carries on (queue 989's lesson)
    const box = el('div', 'hm-first' + (!FM.homeRunway.enter || FM.homeRunway.enter() ? ' hm-first-in' : ''));
    box.appendChild(el('h2', 'hm-first-title', 'Let’s get started'));
    const card = el('button', 'hm-first-card');
    card.type = 'button';
    card.appendChild(el('span', 'hm-first-nt', '1'));
    const tx = el('span', 'hm-first-tx'), tt = el('span', 'hm-first-tt', 'Make your first video'), g = el('span', 'hm-first-g');
    const sep = el('span', 'hm-first-sep', '·'), of = el('span', 'hm-first-of', '1 of 5');
    sep.setAttribute('aria-hidden', 'true');
    g.append(el('span', 'hm-first-kind', 'Tutorial'), sep, of);
    tx.append(tt, g);
    card.appendChild(tx);
    const NS = 'http://www.w3.org/2000/svg', cv = document.createElementNS(NS, 'svg'), cp = document.createElementNS(NS, 'path');
    [['class', 'hm-first-cv'], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.6'], ['stroke-linecap', 'round'],
      ['stroke-linejoin', 'round'], ['aria-hidden', 'true'], ['focusable', 'false']].forEach(a => cv.setAttribute(a[0], a[1]));
    cp.setAttribute('d', 'M9.5 6l6 6-6 6');
    cv.appendChild(cp);
    card.appendChild(cv);
    card.addEventListener('click', () => { if (FM.tutorials && FM.tutorials.startFirst) FM.tutorials.startFirst().catch(() => {}); });
    box.appendChild(card);
    const or = el('button', 'hm-first-or', 'or get straight into it');
    or.type = 'button';
    or.addEventListener('click', () => { const plus = document.getElementById('hm-new'); if (plus) plus.click(); });
    box.appendChild(or);
    // the lesson's own title and its place in its chapter, as the Tutorials tab says them, once the list has come
    if (FM.tutorials && FM.tutorials.list) FM.tutorials.list().then(all => {
      const items = all.filter(e => (e.mode || 'full') === 'full'), f = items[0];
      if (!f || !box.isConnected) return;
      tt.textContent = f.title;
      of.textContent = '1 of ' + items.filter(e => e.group === f.group).length;
    }).catch(() => {});
    return box;
  }

  /* #1255 HM2's two drawings for the actions (home2/HM2-dark-phone): constants, nothing from a record goes in them */
  const SEL_DUP = '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M14.25 11.6v5.3M11.6 14.25h5.3"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>';
  const SEL_DEL = '<path d="M4.5 7h15M9.5 7V5.2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7"/><path d="m6.5 7 .8 11.6a1.6 1.6 0 0 0 1.6 1.5h6.2a1.6 1.6 0 0 0 1.6-1.5L17.5 7"/><path d="M10.2 11v5.5M13.8 11v5.5"/>';
  function selIcon(d) {
    const t = document.createElement('template');
    t.innerHTML = '<svg class="hm-selbtn-ic" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
    return t.content.firstChild;
  }
  function renderSelBar() {
    renderSide();   // #1255 H9a: the computer's panel follows every render and every change to what is selected (nothing with the look off)
    let bar = document.getElementById('hm-selbar');
    if (!selectMode) { if (bar) bar.remove(); const h = document.getElementById('hm-selhead'); if (h) h.remove(); return; }
    if (!bar) { bar = el('div', 'hm-selbar'); bar.id = 'hm-selbar'; root.appendChild(bar); }
    bar.innerHTML = '';
    const K = selKind();
    const n = selected.size;
    const count = el('span', 'hm-selcount', n + ' selected');
    /* #1383 (7b): once everything shown is ticked the button is Deselect all, and a tap clears the ticks and stays in Select.
       Unticking any one card redraws this bar (toggleSel), so it reads Select all again. */
    const allOn = shownIds.length > 0 && shownIds.every(id => selected.has(id)), allWord = allOn ? 'Deselect all' : 'Select all';
    const all = el('button', 'hm-selbtn hm-selall', allWord);
    // "all" = everything CURRENTLY LISTED — with a search active, ticking things you can't see (and
    // then hitting Delete) would be a nasty surprise. No fallback to a store's full list any more:
    // an empty shownIds now means the grid is genuinely empty, and "select all of nothing" is
    // nothing. The old `|| FM.projects.list()` fallback was the trap that made this dangerous.
    const selectAll = () => { if (allOn) selected.clear(); else shownIds.forEach(id => selected.add(id)); renderSelBar(); render(); };
    all.addEventListener('click', selectAll);
    const dup = el('button', 'hm-selbtn', 'Duplicate');
    dup.disabled = !n;
    /* ⚠️ IT SAID "Duplicating 1…" AND NOTHING HAPPENED (queue 834 u14).
       Two silences, both here. First, a DRAFT is a project wearing an Elements/Templates card — the
       same thing the Delete handler below routes around — so `FM.elements.duplicate(draftId)` is asked
       for a pack that store has never held, returns false, and the loop moves on. The draft card's own
       ⋯ menu offers no Duplicate at all, so this is not a capability being taken away: it is the bulk
       bar finally agreeing with the card. Second, `duplicate()` returns FALSE for every other failure
       too (no pack, a full localStorage index) and the return value was thrown away — so a real
       element that could not be copied looked exactly like one that was. Count what actually worked
       and say it. */
    dup.addEventListener('click', async () => {
      if (!n) return;
      const ids = [...selected];
      const plan = dupPlan(ids), doable = plan.doable, drafts = plan.drafts;
      const noun = K.noun === 'template' ? 'a template' : 'an element';
      if (!doable.length) {
        if (FM.toast) FM.toast(drafts === 1 ? 'That is a draft, not ' + noun + '. Open it and save it first, then it can be duplicated'
                                            : 'Those are drafts, not ' + noun.replace(/^an? /, '') + 's. Open one and save it first, then it can be duplicated');
        return;
      }
      if (FM.toast) FM.toast('Duplicating ' + doable.length + '…');
      let done = 0;
      for (const id of doable) { try { if (await K.store.duplicate(id) !== false) done++; } catch (e) {} }
      if (FM.toast) {
        const skipped = drafts ? ' · ' + drafts + ' draft' + (drafts === 1 ? '' : 's') + ' skipped' : '';
        FM.toast(done === doable.length ? 'Duplicated ' + done + skipped
                                        : done + ' of ' + doable.length + ' duplicated. The rest could not be copied' + skipped);
      }
      exitSelect();
    });
    const del = el('button', 'hm-selbtn danger', 'Delete');
    del.disabled = !n;
    del.addEventListener('click', async () => {
      if (!n) return; let ids = [...selected];
      /* #967 B3 review: the shared projects among them — said, and ended for the people in them first (sharedOf). */
      const sh = K.noun === 'project' ? sharedOf(ids) : { ids: [], who: [], live: null };
      const liveName = sh.live ? nameSaid((FM.projects.list() || []).find(x => x.id === sh.live)) : '';
      const onlyName = sh.ids.length === 1 ? nameSaid((FM.projects.list() || []).find(x => x.id === sh.ids[0])) : '';
      const shareNote = sh.who.length ? ' ' + namesOf(sh.who) + (sh.who.length === 1 ? ' is' : ' are') + ' working in “' + liveName + '” now. Deleting ends it for everyone.'
        : sh.ids.length ? ' ' + (sh.ids.length === 1 ? '“' + onlyName + '” is shared' : sh.ids.length + ' of them are shared') + ', so deleting stops sharing, and the link and short code stop working.'
        : '';
      const bt = 'Delete ' + ids.length + ' ' + K.noun + (ids.length === 1 ? '' : 's'), bq = bt + '?' + shareNote + ' This cannot be undone.';
      if (!await (lookOn() ? hxOpen('delete', null, { title: bt, message: bq, from: del, item: hxMany(ids, K.noun) }) : FM.ask({ title: bt, message: bq, ok: 'Delete', danger: true }))) return;   // #1255 HX2 under the look
      if (FM.toast) FM.toast('Deleting ' + ids.length + '…');
      if (K.noun === 'project') {
        // delete the CURRENTLY-OPEN project LAST: remove() does a full project-switch (media decode +
        // refreshAll) whenever it deletes the open one, so deleting it first made every other doomed
        // project get fully opened in turn — order it last so that expensive switch happens once.
        const cur = FM.storage.openProjectId();
        ids = ids.sort((a, b) => (a === cur ? 1 : 0) - (b === cur ? 1 : 0));
      }
      /* ⚠️ A DRAFT IS A PROJECT WEARING AN ELEMENTS-TAB CARD, so it must not go through that tab's
         store — `FM.elements.remove(draftId)` would be asked to delete something it has never heard
         of. Route by what the id actually IS. `discardDraftAnyway` is the same call the card's own ⋯
         menu uses, so bulk and single delete cannot drift apart, and it carries the switch-away that
         queue 617 clause 4 needed. */
      const draftIds = new Set((FM.projects.list() || []).filter(x => x.elementDraft || x.templateDraft).map(x => x.id));
      for (const id of ids) {
        if (draftIds.has(id)) await FM.projects.discardDraftAnyway(id);
        else await K.store.remove(id, sh.ids.indexOf(id) >= 0 && (() => endSharedFor(id)));   // #1233: as in deleteUnreadable
      }
      exitSelect();
    });
    /* Select now starts from a card's menu. Cancel stays available on every screen, including phones,
       where it sits beside the count above the bulk actions instead of being squeezed off the edge. */
    const cancel = el('button', 'hm-selbtn hm-selcancel', 'Cancel');
    cancel.addEventListener('click', exitSelect);
    bar.appendChild(count); bar.appendChild(el('span', 'hm-selspacer')); bar.appendChild(all);
    // Duplicate is projects-only: neither FM.templates nor FM.elements has one, and a button that
    // throws is worse than a button that isn't there.
    if (K.canDuplicate) bar.appendChild(dup);
    bar.appendChild(del); bar.appendChild(cancel); bar.appendChild(el('span', 'hm-selbreak'));
    /* #1255 HM2 ("Go for HM2.", 24 Nov): under the new look the HEADER becomes Cancel, the count and Select all, and the DOCK the
       actions, Duplicate and Delete, each a drawing over its word. The header is #hm-selhead, laid over Home's top bar (so it sits
       exactly where the bar's buttons are); the bar below keeps every control it has today, and tools/look/layout/home.css shows
       each in its one place on a phone (a computer keeps today's bar until H9a's frame is built). With the look off none of this
       is made and the bar is today's. */
    const head0 = document.getElementById('hm-selhead'), top = lookOn() && root.querySelector('.hm-top');
    if (!top) { if (head0) head0.remove(); return; }
    const head = head0 || el('div', 'hm-selhead');
    if (!head0) { head.id = 'hm-selhead'; head.setAttribute('role', 'toolbar'); head.setAttribute('aria-label', 'Selection'); top.appendChild(head); }
    head.innerHTML = '';
    const hc = el('button', 'hm-selbtn hm-selcancel', 'Cancel');
    hc.addEventListener('click', exitSelect);
    const ha = el('button', 'hm-selbtn hm-selall', allWord);   // #1383 (7b): the same word as the bar's
    ha.addEventListener('click', selectAll);
    head.appendChild(hc); head.appendChild(el('span', 'hm-selcount', n + ' selected')); head.appendChild(ha);
    [[dup, SEL_DUP], [del, SEL_DEL]].forEach(x => { const w = x[0].textContent; x[0].textContent = ''; x[0].appendChild(selIcon(x[1])); x[0].appendChild(el('span', 'hm-selbtn-t', w)); });
  }

  /* Everything a card needs to take part in Select, factored out of projectCard so templates and
   * elements behave identically instead of approximately (v5.04). Three things have to move together
   * or Select looks broken: the tick, the outline, and the click. The fourth — hiding ⋯ — matters
   * because the check occupies that corner, and two overlapping controls in one corner on a phone is
   * a coin flip about which one you hit. */
  function selectify(card, th, id, defaultAction) {
    /* THE ID STAMP. Everything that updates a card in place finds it with
     * `.hm-card[data-pid="<id>"]` — toggleSel, paintClasses, cardEls, the hold path's `live` lookup.
     * Only projectCard used to set it, so on the Templates and Elements tabs (v6.17, Ezra:
     * "Selecting templates and elements doesnt work properly") a tap in select mode went into the
     * `selected` set and updated the count on the bar, and then failed to find the card — no tick, no
     * outline, nothing on screen. The state was right and the screen was wrong, which is the worst of
     * the two, because the next thing you press is Delete. */
    card.dataset.pid = id;
    if (selectMode) {
      if (selected.has(id)) card.classList.add('hm-sel');
      th.appendChild(el('span', 'hm-check' + (selected.has(id) ? ' on' : ''), selected.has(id) ? '✓' : ''));
    }
    card.addEventListener('click', () => {
      if (card._paintedAway) { card._paintedAway = false; cancelPress(card); return; }   // that "click" was the end of a drag-select
      if (card._tapHandled) { card._tapHandled = false; return; }   // pointerup already took this tap — see queue 648 below
      if (selectMode) { cancelPress(card); toggleSel(id); } else defaultAction();
    });
    /* …and the GESTURES, which lived in projectCard and so existed on one tab in three (v6.17).
     * On Projects you could hold a card to enter Select and drag across to take a run; on Templates
     * and Elements neither did anything, so the only way in was the header button and the only way to
     * pick five was five taps. This function's whole reason for existing is that the three tabs
     * "behave identically instead of approximately" — the gesture is part of behaving. */
    let holdTimer = null, downY = 0, downX = 0;
    card.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (ev.target.closest && ev.target.closest('.hm-card-more')) return;   // the ⋯ stays a button
      downX = ev.clientX; downY = ev.clientY;
      /* ⚠️ IN SELECT, ONLY A MOUSE PAINTS STRAIGHT AWAY (queue 690, seventh hunt). A finger used to as well: every
         pointerdown in Select began a paint and every card was `touch-action: none`, so with Select on a swipe on the
         list ticked each card it crossed and the list did not move — measured, a real 250 px swipe that scrolls the
         list 235 px with Select off moved it 0 px and ticked two projects. Select is how he tidies a big library (Home
         says so itself from 60 projects), and the projects he wants are the ones below the first screen.
         So a finger in Select does what it does outside it, and what the timeline's track heads have always done —
         the gesture he pointed at when he asked for this ("the drag thing that we have elsewhere", v3.86): a swipe
         scrolls, a HOLD starts the paint, and the same finger slides on to tick a run (the touchmove guard at the
         bottom keeps that slide from turning into a scroll). A mouse cannot scroll by dragging, so its drag still
         paints the moment it moves, as before. */
      if (selectMode && ev.pointerType === 'mouse') { beginPaint(id, ev.clientY); return; }
      if (!selectMode) setPress(card);   // synchronous, on THIS frame — the press is the tap's only acknowledgement until the project has loaded
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        holdTimer = null;
        if (!card.isConnected) return;
        if (!selectMode) {
          cancelPress(card);   // a HOLD is not a tap: the render below throws this node away, so let the press go with it rather than leaving pressEl pointing at a detached card
          /* ⚠️ THE CARD UNDER HIS FINGER MUST NOT MOVE (queue 690, seventh hunt). This render swaps every card for a
             new one while the finger is still down, and the slide that follows ticks whatever card is under the
             finger NOW. If anything above the card changes height the whole list jumps under him — the You have N
             projects note used to leave the list here, 70 px, and the slide ticked a project he never touched. The
             note stays now (render); this puts back any shift that is left, so the rule does not rest on every
             line above the cards keeping its height. */
          const sc = root && root.querySelector('.hm-scroll');
          const top0 = card.getBoundingClientRect().top;
          selectMode = true; selected.clear(); selected.add(id);
          document.body.classList.add('hm-selecting');
          render();                                   // one rebuild to draw the checks, BEFORE painting starts
          const now = grid && grid.querySelector('.hm-card[data-pid="' + id + '"]');
          if (sc && now) { const d = now.getBoundingClientRect().top - top0; if (Math.abs(d) >= 1) sc.scrollTop += d; }
        }
        selected.add(id);   // the card he is holding starts the run — ticked by the hold itself, in Select or entering it
        beginPaint(id, downY);
        if (paint) {
          paint.moved = true;
          paint.y = downY;
          // render() above replaced this card, so `card` is now a detached node — flag the LIVE one
          // (whichever node the follow-up click actually lands on) or the release immediately
          // un-ticks the thing you just held to select.
          const live = grid && grid.querySelector('.hm-card[data-pid="' + id + '"]');
          if (live) live._paintedAway = true;
          card._paintedAway = true;
          // Arm the auto-scroll here too. The pointermove branch below only starts it on the
          // moved:false → true transition, and this path has already set moved — so entering select
          // mode by HOLD and then dragging to the edge of the list never scrolled.
          paint.raf = requestAnimationFrame(paintAutoScroll);
          paintClasses(); renderSelBar();
        }
      }, 380);
    });
    card.addEventListener('pointermove', (ev) => {
      if (holdTimer && Math.hypot(ev.clientX - downX, ev.clientY - downY) > 10) { clearTimeout(holdTimer); holdTimer = null; }
      // a drag is a scroll, not a tap — let go of the press the moment it stops being one
      if (pressEl === card && Math.hypot(ev.clientX - downX, ev.clientY - downY) > 10) cancelPress(card);
      if (!paint) return;
      if (!paint.moved && Math.hypot(ev.clientX - downX, ev.clientY - downY) < 8) return;   // still a tap, not a drag
      if (!paint.moved) { paint.moved = true; card._paintedAway = true; paint.raf = requestAnimationFrame(paintAutoScroll); }
      ev.preventDefault();
      paint.y = ev.clientY;
      paintTo(ev.clientY);
    });
    const finish = () => { clearTimeout(holdTimer); holdTimer = null; return endPaint(); };   // returns whether it was a DRAG
    // The release deliberately does NOT let go of the press: click fires next, and the push takes the
    // card over from the same scale, so unpressing here would flash it back to full size first. The
    // timer is the escape hatch for a tap that never opens anything (a second tap during a load, a
    // release that turned out to be the end of a drag-select).
    card.addEventListener('pointerup', (ev) => {
      const dragged = finish();
      releasePress(card);
      /* ═══ A TAP IN SELECT MODE MUST NOT DEPEND ON THE CLICK ARRIVING (queue 648) ══════════════
       * Ezra: *"When selecting projects in the home menu it seemingly doesn't let me tap to select and
       * I have to do the drag hold thing or nothing else will work"*.
       * ⚠️ I COULD NOT REPRODUCE IT, and this fix is written to say so honestly. A synthetic tap on a
       * desktop browser selects correctly — measured: the card gains `hm-sel` and its tick. What that
       * test cannot reproduce is the one thing his phone does differently: **the click is the browser's
       * to give.** Selection happened ONLY in the click handler, and inside a scrollable list a touch
       * that the browser decides was a scroll fires `pointercancel` and NO click. That is precisely
       * "tap does nothing, hold-and-drag works" — the drag path never needed the click.
       * So the tap is handled where it cannot be taken away: on pointerup, when the gesture did not
       * move. The click still handles the mouse case, and `_tapHandled` stops the two double-toggling
       * — cleared on a 0ms timeout for the same reason `_paintedAway` is, because that runs after the
       * click that may or may not follow. */
      if (selectMode && !dragged && !card._paintedAway) {
        card._tapHandled = true;
        setTimeout(function () { card._tapHandled = false; }, 0);
        cancelPress(card);
        toggleSel(id);
      }
    });
    card.addEventListener('pointercancel', () => { finish(); cancelPress(card); });
    /* ⚠️ A MOUSE DRAG FROM THE CARD'S PICTURE IS A PAINT, NOT THE PICTURE BEING PICKED UP (queue 690, seventh hunt).
       The thumbnail is an <img>, and the browser drags an image by default: on PC, in Select, a drag that began on a
       card's picture — the biggest thing on the card — lifted a ghost of the picture, the browser cancelled the pointer,
       and not one card was painted. Found by the control that checks the mouse drag-select survived the swipe fix. */
    card.addEventListener('dragstart', (ev) => { ev.preventDefault(); });
    /* ⚠️ HOLD-THEN-SLIDE HAS TO BE OURS, NOT A SCROLL (queue 690, HUNT-c). Holding a card enters Select and the same
       finger is meant to slide on and tick a run. With a real finger only the held card got ticked: the browser reads
       touch-action at touchstart, when the card was still an ordinary scrollable card, so the first move after the
       hold became a pan and pointercancel ended the paint. preventDefault in pointermove cannot stop a pan; only a
       touchmove can. (Since the seventh hunt the card stays scrollable in Select too, and a hold there starts the
       paint the same way — so this guard is what makes the slide paint in both.)
       ⚠️ ON THE CARD ITSELF, NOT THE LIST OR THE WINDOW: the hold's render() throws this node away while the finger is
       still on it, and a touch keeps its original target, so its events never bubble past the detached card. Only
       while a paint has actually started (`moved` — set by the hold, or by a real drag in Select), so ordinary
       scrolling and a plain tap are untouched. No scroll cost: `.hm-scroll` already holds a non-passive touchmove
       for the pull-to-slam, so every card was already in a blocking region. */
    card.addEventListener('touchmove', (ev) => { if (paint && paint.moved && ev.cancelable) ev.preventDefault(); }, { passive: false });
    return !selectMode;   // caller uses this to decide whether to append its ⋯ button
  }

  /* WHAT "Save template file…" SAYS (queue 888 for clips; ChatGPT's 70797f4c for fonts, landed in B1, #1069). The font
     names come from storage's own omittedFontSummary, so a template file and a project file label a font the same way:
     too big, not stored, or could not be read — the last was called "not stored" here, which sends him looking for a
     font that IS on his device. One function so a test can read the words without packing a real template. */
  /* `noun` (#948 fix 4): an element file says the same things in its own word. Left out, it is the template's, word for word. */
  function templateFileMessage(result, noun) {
    const N = noun === 'Element' ? 'Element' : 'Template';
    if (!result) return { text: 'Could not save that ' + N.toLowerCase() + ' file' };
    const missing = result.omitted || [], fonts = result.omittedFonts || [];
    const fontNote = fonts.length ? 'WITHOUT ' + FM.storage.omittedFontSummary(fonts) + '. Text may use a fallback on another device.' : '';
    if (missing.length) {
      const absent = missing.filter(m => m.missing);
      const names = absent.concat(missing.filter(m => !m.missing)).slice(0, 2).map(m =>
        m.missing ? m.layer + ' (not stored)' : m.file + ' (' + m.mb + ' MB, too big)').join(', ');
      return { text: N + ' file saved WITHOUT ' + missing.length +
        (missing.length === 1 ? ' media file: ' : ' media files: ') + names +
        (missing.length > 2 ? ' and more' : '') + '. ' +
        (absent.length ? 'Re-import or replace missing source media. ' : '') +
        (missing.length > absent.length ? 'Use a smaller clip for files that are too big.' : '') + (fontNote ? ' Also ' + fontNote : ''), ms: 12000 };
    }
    return fonts.length ? { text: N + ' file saved ' + fontNote, ms: 12000 } : { text: N + ' file saved. Send it to anyone' };
  }

  function templateCard(t) {
    const card = el('div', 'hm-card');   // div not button — same nested-button fix as projectCard
    card.setAttribute('role', 'button'); card.tabIndex = 0;
    const look = lookOn();   // #1255 HT2: a poster under the new look (see lookShape)
    const th = el('div', 'hm-thumb');
    if (t.thumb) { const img = document.createElement('img'); img.src = t.thumb; img.alt = ''; th.appendChild(img); }
    else th.appendChild(drawnMark('span', 'hm-thumb-empty', 'template'));
    th.appendChild(el('span', 'hm-dur', fmtDur(t.duration)));
    if (isPinned('templates', t.id)) { th.appendChild(look ? lookPinBadge() : pinBadge()); card.classList.add('is-pinned'); }
    card.appendChild(th);
    const body = el('div', 'hm-body');
    body.appendChild(named(t.name || 'Template'));
    body.appendChild(el('div', 'hm-meta', aspectLabel(t.width, t.height)));
    if (look) { card.classList.add('hm-poster'); lookShape(card, t.width, t.height); body.appendChild(libLine([aspectLabel(t.width, t.height), fmtDur(t.duration)])); }
    card.appendChild(body);
    const more = moreBtn();
    const menu = (btn) => {   // #1255 H9a: from the poster's ⋯ or from the button on the computer's panel beside the list
      const r = btn.getBoundingClientRect();
      FM.contextMenu.show(Math.min(r.left, window.innerWidth - 210), r.bottom + 4, [
        { label: 'New project from template', action: use },
        { label: 'Duplicate template', action: async () => { if (FM.toast) FM.toast('Duplicating…', 1200); const ok = await FM.templates.duplicate(t.id); render(); if (!ok && FM.toast) FM.toast('Could not duplicate. Storage is full'); } },
        // Share it (queue 343). His choice over links: *"just project files that people can download"*.
        // Since #948 fix 4 it is a .fmtemplate.json, which opens straight into Templates (storage.js importParsed).
        { label: 'Save template file…', action: async () => {
          if (FM.toast) FM.toast('Packing…', 1200);
          const result = await FM.templates.exportFile(t.id);
          if (FM.toast) { const m = templateFileMessage(result); FM.toast(m.text, m.ms); }
        } },
        pinMenuItem('templates', t.id),
        { label: 'Select…', action: () => enterSelect(t.id) },
        { sep: true },
        { label: 'Delete template…', danger: true, action: async () => { const q = 'Delete template "' + t.name + '"?'; if (!await (lookOn() ? hxOpen('delete', t, { title: 'Delete template', message: q, from: btn, item: { thumb: t.thumb, name: t.name || 'Template', line: aspectLabel(t.width, t.height) + ' · ' + fmtDur(t.duration) } }) : FM.ask({ title: 'Delete template', message: q, ok: 'Delete', danger: true }))) return; await FM.templates.remove(t.id); render(); } },   // #1255 HX2 under the look
      ], { right: r.right, above: r.top, from: r, opener: btn });   // #1255 D1: under the new look it hangs from the ⋯ on a pointer
    };
    more.addEventListener('click', (ev) => { ev.stopPropagation(); menu(more); });
    more.setAttribute('aria-label', 'Template actions');
    /* ⚠️ TAPPING A TEMPLATE NOW EDITS THAT TEMPLATE (queue 505 clause 4). Ezra, 1 Sep: "The element opens
       as its own document" — asked as "Elements AND templates", and templates were the half left over.
       The tap used to run `use()` below (mint a project, then the fill-in sheet), which is his "pressing a
       template just creates itself as a project". That path is still one tap away on the ⋯ menu as
       "New project from template"; the card itself opens the template's own workspace, and going Home
       writes the edit back into the same template — `templates.openForEdit` / `commitDraft`, the
       element pair's shape. */
    let editing = false;   // two quick taps must not mint two workspaces (review, 2 Sep)
    async function edit() {
      if (editing) return;
      editing = true;
      holdPress();
      try {
        if (!(await leaveOk())) return;   // #967 B3
        const pid = await FM.templates.openForEdit(t.id);
        if (pid === false) return;   // queue 690: his open project could not be saved and he chose to stay
        if (!pid) { if (FM.toast) FM.toast('That template’s data is missing. Save it again'); return; }
        FM.home.close({ push: true, lead: card });
        if (FM.toast) FM.toast('Editing “' + (t.name || 'template') + '”', 2400);
      } finally { clearPress(true); editing = false; }
    }
    async function use() {
      if (!(await leaveOk())) { cancelPress(card); return; }   // #967 B3
      holdPress();   // building a project out of a template is the same long async wait as opening one
      if (FM.toast) FM.toast('Creating project…');
      try {
        const ok = await FM.templates.useAsNew(t.id, { editor: newEditor() });   // 8 Nov, queue 980 (2A): the editor last switched to
        if (ok) {
          FM.home.close({ push: true, lead: card });
          /* AFTER the push, not during it (queue 343 clause 2). The overlay is position:fixed, and
             body.fm-popping/fm-pushing put #app on a transform for the length of the animation — a
             fixed child raised mid-push would be re-rooted to that transformed ancestor and travel
             with it. Waiting the push out also means the first thing you see is the template, not a
             file-picker screen sliding in over a screen that is still moving. */
          /* ⚠️ AND SAY SO WHEN THERE IS NOTHING TO SWAP (queue 619). `open()` returns FALSE and shows
             nothing when the template has no video or image layers — deliberately, because a "replace
             your media" screen over an empty row would be worse. The cost of that silence is what he
             reported: *"pressing a template just creates itself as a project, not what I wanted and I
             specified many times to fix this."*
             MEASURED: a template of text + shapes yields 0 slots and no sheet; the same template with
             one image yields 1 slot and the sheet opens. His own projects are shapes and text — the
             logo, the rects, the captions — so the feature has been working correctly and doing
             nothing, every time, without a word.
             Silence is the bug, not the behaviour. Same shape as queue 603 and queue 618 clause 2:
             the app knew exactly why and said nothing, so it read as the feature being absent. */
          const ask = () => {
            if (!FM.templateFill) return;
            if (FM.templateFill.open()) return;
            /* THIS MESSAGE USED TO BE THE WHOLE FIX, and queue 619 replaced it with the feature.
               It said "no photos or videos… it is text and shapes, so it opened as a project", which
               was true and fired EVERY time, because his templates ARE text and shapes. Now text and
               shape layers are fillable slots, so reaching this line means the template has no media,
               no text and no shapes — very nearly an empty one — and the message has to say that
               instead, or it names a cause that is no longer the cause. */
            if (FM.toast) FM.toast('That template has nothing to fill in (no clips, text or shapes), so it opened as a project.', 4600);
          };
          if (closing) afterPush = ask; else setTimeout(ask, 420);   // once both moves are over, however long they take (459)
        } else if (FM.toast) FM.toast('Could not load that template');
      } finally { clearPress(true); }   // eased: on the push path startPush already took it, so this only runs when nothing happened
    }
    if (look) {   // #1255 HT2 on a computer: the chosen template is the one the panel beside the list shows (renderSide)
      card._fmSide = { go: use, edit: edit, menu: menu };
      if (sideChosenId('templates') === t.id) card.classList.add('hm-chosen');
    }
    // a click on a template with the panel on screen chooses it (sideChoose); otherwise, and on the chosen one, it edits it as today
    if (selectify(card, th, t.id, () => { if (!sideChoose('templates', t.id, card)) edit(); })) card.appendChild(more);
    keyActivate(card);
    return card;
  }

  // An ELEMENT is a saved bundle of layers — a watermark, a logo, a lower-third — that you drop into
  // any edit instead of rebuilding it or hunting for the project you made it in. Its card leads with
  // INSERT, because that is the entire point of the thing; a template's leads with "new project".
  function elementCard(e) {
    const card = el('div', 'hm-card');   // div not button — same nested-button fix as projectCard
    card.setAttribute('role', 'button'); card.tabIndex = 0;
    const look = lookOn();   // #1255 HE2: a tile under the new look (see lookShape)
    const th = el('div', 'hm-thumb');
    if (e.thumb) { const img = document.createElement('img'); img.src = e.thumb; img.alt = ''; th.appendChild(img); }
    else th.appendChild(drawnMark('span', 'hm-thumb-empty', 'element'));
    if (isPinned('elements', e.id)) { th.appendChild(look ? lookPinBadge() : pinBadge()); card.classList.add('is-pinned'); }
    card.appendChild(th);
    const body = el('div', 'hm-body');
    body.appendChild(named(e.name || 'Element'));
    const n = e.count || 0;
    body.appendChild(el('div', 'hm-meta', n + (n === 1 ? ' layer' : ' layers')));
    if (look) { card.classList.add('hm-tile'); body.appendChild(libLine([n + (n === 1 ? ' layer' : ' layers')])); }
    card.appendChild(body);
    const more = moreBtn();
    const menu = (btn) => {   // #1255 H9a: from the tile's ⋯ or from the button on the computer's panel beside the list
      const r = btn.getBoundingClientRect();
      FM.contextMenu.show(Math.min(r.left, window.innerWidth - 210), r.bottom + 4, [
        { label: 'Add to the open project', action: use },
        { label: 'Duplicate element', action: async () => { if (FM.toast) FM.toast('Duplicating…', 1200); const ok = await FM.elements.duplicate(e.id); render(); if (!ok && FM.toast) FM.toast('Could not duplicate. Storage is full'); } },
        /* #948 fix 4: "Elements can't be shared at all" — now a file of their own, opened straight into Elements */
        { label: 'Save element file…', action: async () => {
          if (FM.toast) FM.toast('Packing…', 1200);
          const result = await FM.elements.exportFile(e.id);
          if (FM.toast) { const m = templateFileMessage(result, 'Element'); FM.toast(m.text, m.ms); }
        } },
        pinMenuItem('elements', e.id),
        { label: 'Select…', action: () => enterSelect(e.id) },
        { sep: true },
        { label: 'Delete element…', danger: true, action: async () => { const q = 'Delete element "' + e.name + '"?'; if (!await (lookOn() ? hxOpen('delete', e, { title: 'Delete element', message: q, from: btn, item: { thumb: e.thumb, name: e.name || 'Element', line: n + (n === 1 ? ' layer' : ' layers') } }) : FM.ask({ title: 'Delete element', message: q, ok: 'Delete', danger: true }))) return; await FM.elements.remove(e.id); render(); } },   // #1255 HX2 under the look
      ], { right: r.right, above: r.top, from: r, opener: btn });   // #1255 D1: under the new look it hangs from the ⋯ on a pointer
    };
    more.addEventListener('click', (ev) => { ev.stopPropagation(); menu(more); });
    more.setAttribute('aria-label', 'Element actions');
    /* OPENING AN ELEMENT NOW OPENS IT (queue 342 clause 1). Ezra: *"When you open an element as well in
       the element section it just adds the element to ur open project, you can't even open it as a project
       and edit it."*
       The ambiguity his entry flagged — is an element a clip you drop in, or a small project you build and
       re-use — is settled by where you are standing when you tap it. On HOME there is frequently no project
       open at all; this very function used to answer a tap with "Open a project first", which is a tap that
       does nothing dressed as an error. Inserting already has a home that always makes sense: Add → Elements,
       inside a project, where the thing you are inserting INTO is by definition open.
       So the Elements tab is where you manage and EDIT them, and inserting stays where it belongs. Nothing
       is lost — insert is still on this card's ⋯ menu for when a project happens to be open.
       Editing reuses `elements.insert` wholesale rather than re-deriving media hydration: a fresh transparent
       draft is opened first, so "insert into the current project" and "open for editing" are the same code
       path pointed at different projects. */
    /* ⚠️ EDITING AN ELEMENT NOW EDITS THAT ELEMENT (queue 505). This used to mint a fresh workspace on
       every tap and tell him to run "⋯ → Save as element" — advice that MADE A DUPLICATE, because that
       route always mints a new element id. Measured: one element became two, and the workspace was left
       behind each time. `openForEdit` reuses the element's own workspace and carries its id, and going
       Home writes the edit back into the same element and puts the workspace away. */
    async function edit() {
      holdPress();
      try {
        if (!(await leaveOk())) return;   // #967 B3
        const pid = await FM.elements.openForEdit(e.id);
        if (pid === false) return;   // queue 690: his open project could not be saved and he chose to stay
        if (!pid) { if (FM.toast) FM.toast('That element’s data is missing. Save it again'); return; }
        FM.home.close({ push: true, lead: card });
        if (FM.toast) FM.toast('Editing “' + (e.name || 'element') + '”', 2400);
      } finally { clearPress(true); }
    }
    async function use() {
      // Elements go INTO a project, so there has to be one open. Home is reachable with no project
      // loaded (first run, or after deleting the last one) — say so rather than failing silently.
      if (!FM.storage.openProjectId()) {   // THIS tab's project (queue 936 review)
        cancelPress(card);
        if (FM.toast) FM.toast('Open a project first, then add the element', 2200);
        return;
      }
      holdPress();   // inserting an element decodes its media too — same wait, same press to hold
      try {
        const ok = await FM.elements.insert(e.id);
        if (ok) { FM.home.close({ push: true, lead: card }); if (FM.toast) FM.toast('Added “' + e.name + '”'); }
        else if (FM.toast) FM.toast('That element’s data is missing. Save it again');
      } finally { clearPress(true); }
    }
    if (look) {   // #1255 HE2 on a computer: the chosen element is the one the panel beside the list shows (renderSide)
      card._fmSide = { go: edit, use: use, menu: menu };
      if (sideChosenId('elements') === e.id) card.classList.add('hm-chosen');
    }
    // tap EDITS; insert lives on the ⋯ menu (queue 342); with the computer's panel on screen a click chooses first (sideChoose)
    if (selectify(card, th, e.id, () => { if (!sideChoose('elements', e.id, card)) edit(); })) card.appendChild(more);
    keyActivate(card);
    return card;
  }

  // The + button is per-TAB (Ezra: "the templates and elements sections should actually work when you
  // press the create button, rn if you press the create button it creates a project not a template").
  // On Templates and Elements it opens the #948 card (openLibNew, below): start one from scratch, or
  // make one out of a project — never a + that silently makes a project under a list of templates.
  /* An element still being built. Deliberately NOT elementCard: that one inserts a finished element into
     the open project, and a draft has nothing to insert yet — tapping it must OPEN it to keep working.
     One control, one meaning. */
  function elementDraftCard(p) {
    /* Built with el(), not innerHTML — the name is user text, and every other card in this file already
       goes through el() so it lands as textContent. Following the idiom is both safer and shorter than
       introducing an escaper this file has never needed. */
    /* DIV, NOT BUTTON (queue 525) — the same nested-button fix elementCard and projectCard already
       carry. This card gained a ⋯ button of its own, and a <button> inside a <button> is invalid HTML
       that browsers resolve by dropping one of them. */
    const card = el('div', 'hm-card hm-card-draft');
    card.setAttribute('role', 'button'); card.tabIndex = 0;
    /* A PICTURE, NOT A DIAMOND (queue 618 clause 1). Ezra: *"they have the weird icon still instead of
       showing what the element is when ur in the elements tab home menu"*.
       ⚠️ THE PICTURE WAS ALREADY THERE. A draft IS a project, so the autosave path has been capturing
       its thumbnail into IndexedDB all along — measured before building this: both drafts on the test
       device had one stored (1631 and 2919 chars of data URL). The card simply never asked. So this is
       the same async lookup `projectCard` does, not a new thumbnail pipeline.
       The drawn mark stays as the placeholder underneath: it shows while the lookup is in flight, and remains
       for a draft genuinely too new to have been snapshotted yet. */
    const dthumb = el('div', 'hm-thumb hm-thumb-draft');
    const dph = drawnMark('span', 'hm-thumb-empty', 'element');
    dthumb.appendChild(dph);
    if (FM.projects.getThumb) {
      FM.projects.getThumb(p.id).then(function (url) {
        if (!url) return;
        const img = document.createElement('img');
        img.src = url; img.alt = '';
        /* Remove the mark only once the picture has actually painted — dropping it on assignment leaves
           an empty box for as long as the decode takes, which reads as a broken card. Same order
           projectCard uses. */
        img.addEventListener('load', function () { if (dph.parentNode) dph.remove(); });
        dthumb.insertBefore(img, dph);
      }).catch(function () {});
    }
    card.appendChild(dthumb);
    const body = el('div', 'hm-meta');
    body.appendChild(named(nameSaid(p)));
    /* SAY WHICH KIND OF DRAFT THIS IS (queue 525). Two very different things wear this card:
       · `ofElement` set → a workspace that is EDITING an existing element (queue 505's one-workspace-
         per-element route). Closing it writes back into that element. Worth naming, because deleting it
         is not the same act as deleting an unfinished sketch.
       · no `ofElement` → either a brand-new "Build a new one…" workspace, or one of the orphans left
         behind by the pre-v12.26 behaviour.
       ⚠️ **Those last two are NOT distinguishable and this does not pretend otherwise.** Both are
       created with `{ elementDraft: true }` and no element id, so a label claiming "orphan" would be a
       guess dressed as a fact — and the guess would be wrong every time he had just started one. They
       share the honest label they already had; what is new is that he can now throw either away. */
    const ofName = p.ofElement && ((FM.elements && FM.elements.list ? FM.elements.list() : []).find(e => e.id === p.ofElement) || {}).name;
    // …or a TEMPLATE (queue 505 clause 4) — same card, same "close it to save" promise, its own noun
    const tplEntry = p.ofTemplate ? (FM.templates && FM.templates.list ? FM.templates.list() : []).find(t => t.id === p.ofTemplate) : null;
    const ofTpl = tplEntry && tplEntry.name;
    /* THE PROMISE HAS TO BE TRUE (queue 771, hunt LOW #44). A draft whose template (or element) has since been deleted
       has nothing to save back to; the card used to promise "close it to save your changes back" anyway. */
    const orphanT = !!(p.ofTemplate && !tplEntry), orphanE = !!(p.ofElement && !ofName);
    /* queue 915 clause 8: a TEMPLATE workspace with no template pointer — what a backup restore brings one
       back as (the pointer is deliberately not restored; see storage.js buildBackup). It sits under
       Templates, so it must not tell him to save it as an element. */
    const looseT = !!(p.templateDraft && !p.ofTemplate);
    body.appendChild(el('div', 'hm-sub', p.ofTemplate
      ? (orphanT ? 'Its template was deleted' : ('Editing ' + (ofTpl ? '“' + ofTpl + '”' : 'a template')))
      : p.ofElement
      ? (orphanE ? 'Its element was deleted' : ('Editing ' + (ofName ? '“' + ofName + '”' : 'an element')))
      /* #948 fix 2: started from the + card, it saves itself when he goes Home; a card he sees was refused or left another way: not saved yet */
      : (p.libNew === 'element' || p.libNew === 'template') ? 'Not saved yet'
      : 'Draft'));
    /* #1255 HT2 / HE2: under the new look a draft is a poster on Templates and a tile on Elements, its line a Draft tag and its
       state in words (the line above says the same with the instructions, and stays in the card, hidden by the look) */
    if (lookOn()) {
      card.classList.add(p.templateDraft ? 'hm-poster' : 'hm-tile');
      if (p.templateDraft) lookShape(card, p.width, p.height);
      body.appendChild(libLine([p.ofTemplate ? (orphanT ? 'Its template was deleted' : 'Editing ' + (ofTpl ? '“' + ofTpl + '”' : 'a template'))
        : p.ofElement ? (orphanE ? 'Its element was deleted' : 'Editing ' + (ofName ? '“' + ofName + '”' : 'an element'))
        : 'Not saved yet'], 'Draft'));
    }
    card.appendChild(body);
    /* A WAY TO THROW ONE AWAY BY HAND (queue 525). Deliberately NOT automatic: an orphan may hold work
       he never got round to saving as an element, and that is his to decide. `discardDraft` is the
       right call rather than `remove` — remove() opens another project, or CREATES an "Untitled" when
       you delete the current one, which would manufacture the very thing queue 505 was about. */
    const more = moreBtn();
    more.setAttribute('aria-label', 'Draft actions');
    more.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const r = more.getBoundingClientRect();
      FM.contextMenu.show(Math.min(r.left, window.innerWidth - 210), r.bottom + 4, [
        { label: 'Open and keep building', action: () => card.click() },
        /* SAVE AS ELEMENT, ON THE CARD THAT TELLS HIM TO USE IT (queue 618 clause 2).
           Ezra: *"they still tell you to manually save it urself"* — and the instruction was not even
           followable. This card's subtitle reads "Draft — open it, build it, then ⋯ → Save as element",
           and until now this ⋯ menu held exactly two items: Open and keep building, and Delete draft.
           **The action it named was on a DIFFERENT card's menu** (the project card, and the editor's).
           So he tapped ⋯ where the app pointed him, found neither of the two options was the one it had
           just named, and reasonably concluded the thing was telling him to do something he could not.
           That is a broken instruction, not a workflow preference.
           Same call the project card makes, so the two cannot drift apart. ⚠️ It is NOT automatic: a
           draft may be a sketch he never wants filed, and minting elements he did not ask for is the
           failure #505 is about. The instruction is now true; whether it should happen by itself is a
           separate question and his to answer. */
        p.ofTemplate ? null : looseT ? { label: 'Save as template…', action: async () => {   // queue 915 clause 8
          const n = await FM.ask({ title: 'Save as template', message: 'Template name', input: { value: p.name || 'My template' }, ok: 'Save' });
          if (!n || !n.trim()) return;
          const ok = await FM.templates.save(n.trim(), p.id);
          if (ok) libNewFiled(p.id);   // #948 review: filed by hand — this draft stays, and must not file itself again on the way Home
          if (FM.toast) FM.toast(ok ? 'Template saved' : 'Could not save template');
          render();
        } } : { label: 'Save as element…', action: async () => {
          const n = await FM.ask({ title: 'Save as element', message: 'Element name', input: { value: p.name || 'My element' }, ok: 'Save' });
          if (!n || !n.trim()) return;
          const ok = await FM.elements.saveFromProject(p.id, n.trim());
          if (ok) libNewFiled(p.id);   // #948 review: …and if the put-away below is refused, the draft left must not file itself again
          /* ⚠️ AND THE DRAFT GOES WITH IT (queue 690, HUNT-c) — which is what the Elements tab's own note in render()
             has always promised. It used to stay: the element appeared, and beside it this card, still reading "Draft —
             open it, build it, then ⋯ → Save as element". Two cards for one thing, one telling him it was never saved;
             doing what it said made a second copy of the element, and nothing ever put the draft away.
             Only after a save that LANDED — a refused one keeps the draft, because then it is the only copy of his work.
             Nothing is lost: saveFromProject packs the layers AND their files into the element. `discardDraftAnyway` is
             the call Delete draft makes, so it also handles the draft being the project still open behind Home. */
          if (ok) { try { await FM.projects.discardDraftAnyway(p.id); } catch (e) {} }
          if (FM.toast) FM.toast(ok ? 'Element saved' : 'Could not save element');
          render();
        } },
        { label: 'Select…', action: () => enterSelect(p.id) },
        { sep: true },
        { label: 'Delete draft…', danger: true, action: async () => {
          const q = 'Delete the draft “' + nameSaid(p) + '”? ' + (p.ofTemplate ? 'Anything in it that you have not saved back to its template will be lost.' : p.ofElement ? 'Anything in it that you have not saved back to its element will be lost.' : looseT ? 'It was never saved as a template, so everything in it will be lost.' : 'It was never saved as an element, so everything in it will be lost.');   // queue 771: the right noun
          if (!await (lookOn() ? hxOpen('delete', p, { title: 'Delete draft', message: q, from: more }) : FM.ask({ title: 'Delete draft', message: q, ok: 'Delete', danger: true }))) return;   // #1255 HX2 under the look: a draft is a project, drawn as one
          /* DO IT FOR HIM (queue 617 clause 4). This used to call `discardDraft`, which refuses on the
             draft you have open, and then TOLD HIM to go and open another one first — so the last
             draft in the list could never be deleted. His words: "as long as there's one left I can't
             delete it". `discardDraftAnyway` switches away first, which is what the toast was asking
             him to do by hand. */
          const res = await FM.projects.discardDraftAnyway(p.id);
          if (!res.ok && FM.toast) {
            /* The last project is no longer a refusal (queue 936): with nothing left, nothing is open and Home shows
               its empty state. What remains is a store that said no. */
            FM.toast('That draft could not be deleted.', 4200);
          }
          render();
        } },
      ].filter(Boolean), { right: r.right, above: r.top, from: r, opener: more });   // #1255 D1, as the cards' ⋯
    });
    /* ⚠️ THE ⋯ IS APPENDED ONLY WHEN NOT SELECTING, exactly as projectCard does it — the tick occupies
       that same corner, and two overlapping controls in one corner on a phone is a coin flip about
       which one you hit. */
    if (!selectMode) card.appendChild(more);
    /* DRAFTS JOIN SELECT (queue 617 clause 3). Ezra: *"You have to manually delete them you can't do
       the select delete"* — and he was right, but NOT for the reason this entry first blamed.
       `selectify` exists precisely so "templates and elements behave identically instead of
       approximately" (v5.04), and v6.17 already fixed the tick-and-outline half for those two tabs.
       Draft cards simply never called it: they carried a bare click handler and were invisible to
       Select, on a tab where Select otherwise works.
       ⚠️ THE COMMENT AT THE TOP OF THIS FILE SAYS "projects tab only" AND IS STALE — `render()` says
       "Select works on EVERY tab now (v5.04)". Two comments disagreeing, and the older one is the one
       this entry's first diagnosis quoted. Fixed below so it cannot mislead a third time. */
    selectify(card, dthumb, p.id, async () => {
      if (p.id !== FM.storage.openProjectId() && !(await leaveOk())) { cancelPress(card); return; }   // #967 B3
      if ((await FM.projects.open(p.id)) === false) return;   // queue 690: his project could not be saved and he chose to stay
      FM.home.close({ push: true, lead: card });
    });
    keyActivate(card);
    return card;
  }

  /* THE PROJECTS GRID'S OWN LIST AND ORDER, in one place (queue 834 u15).
     The + button's "which project?" menu built its own list from `FM.projects.list()` raw, and that is
     two different lists from the one on screen: it included element and template DRAFTS — hidden
     workspaces, offered as if they were projects, which is the whole of the complaint queue 340 fixed
     for the grid — and it was in the store's own order (most recently created) rather than the order
     Settings → Project sorting asks for, with pins ignored. So the first 14 the menu showed were not
     the first 14 anywhere. One function now answers "which projects, in what order", and both callers
     use it. */
  function projectsInGridOrder() {
    const byName = FM.settings && FM.settings.get('sort') === 'name';
    return pinSort('projects', (FM.projects.list() || []).filter(p => !p.elementDraft && !p.templateDraft).slice().sort(byName
      ? (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true, sensitivity: 'base' })
      : (a, b) => (b.modified || 0) - (a.modified || 0)), p => p.id);
  }
  FM._projectsInGridOrder = projectsInGridOrder;   // suite seam

  /* ═══ #948 — THE + ON TEMPLATES AND ELEMENTS OPENS A PROPER CARD (option A) ═══════════════════════════════════════
     His words, 26 Sep (#944): "in the templates elements sections the plus button still just open up a shitty tiny
     menu instead of like a proper thought out one … I do want elements and templates to be their own things, not
     just reskinned projects". Three menus were drawn over the real Home and sent (tools/design/948-options.html); on
     11 Oct the PM picked A under his standing rule (#1130). A is ONE CARD, the New project card's look:
       · a tile to start from scratch, the shape picked on the tile itself (1:1 · 9:16 · 16:9 · 4:5) — since #1243 H3 (below)
         four shape buttons under a Blank heading instead, one tap each, and no description;
       · under it, his projects in a sideways row with their real pictures. One tap makes that project a template
         (or an element), named after it, and he stays on Home to see it arrive;
       · Cancel.
     "One tap either way" was A's whole case against B, so neither route asks for a name: a project tap uses the
     project's name, and from scratch starts as Template N / Element N, renamed in the editor's name field.
     The words are the drawing's, except one: the blank template's line said "Pick its shape and length", and the
     length is not picked here — it is as long as what he builds — so it says "Pick its shape, then build it".
     Starting from scratch makes a workspace (FM.templates / FM.elements .startNew in storage.js); nothing here
     writes a library entry by hand. Every name is user text and goes in through el(), i.e. textContent; the pictures
     are the same IndexedDB thumbnails the Projects grid shows (FM.projects.getThumb). */
  /* ═══ #1243 H3 — THE CARD, REWORKED, AND NO EXPLANATIONS ═══════════════════════════════════════════════════════════════
     His words, 8 Nov: "I think you've kind of half-assed the menu to like create a new element or a new template. I think you
     should work on that. I don't think you need an explanation in each one what those are. Like if people don't know what
     something is, they can go to like tutorials and stuff. You don't need to put an explanation on literally everything. Like
     everything you add always has an explanation. Like you don't need that."
     Plan 1243-E H3, option A (RECOMMENDED; B was two big halves, Blank and From a project, each its own step; C was today's
     layout minus the words): the sub-line under the title, the tile's description and the toast after the build are gone;
     the four shapes ARE the buttons, each drawn at its true proportion, and ONE tap builds that shape (the old tile took two:
     a chip, then the tile); his projects sit in a bigger row with their names under the pictures, headed From a project; and
     Cancel is a quiet text button. The section heads (Blank, From a project) are labels, not explanations. */
  const LN_SHAPES = [['1:1', 1080, 1080], ['9:16', 1080, 1920], ['16:9', 1920, 1080], ['4:5', 1080, 1350]];
  const LN_WORDS = {
    elements: { kind: 'element', title: 'New element', blankT: 'Blank', fromT: 'From a project' },
    templates: { kind: 'template', title: 'New template', blankT: 'Blank', fromT: 'From a project' },
  };
  const LN_FRAME = { w: 44, h: 50 };   // the box each shape is drawn inside, in CSS px: the tallest (9:16) fills its height
  let lnBusy = false, lnBack = null;
  function lnIsOpen() { const d = document.getElementById('hm-libnew'); return !!d && !d.classList.contains('hidden'); }
  function lnRoot() {
    let d = document.getElementById('hm-libnew');
    if (d) return d;
    d = el('div', 'hidden');
    d.id = 'hm-libnew';
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'hm-libnew-title');
    /* The backdrop closes it on the CLICK of a press that BEGAN on the backdrop — #hm-dialog's rule (queue 947): closing
       on the way down hands the rest of a phone tap to whatever is under it, and the + is right there. */
    let downOnScrim = false;
    d.addEventListener('pointerdown', e => { downOnScrim = e.target === d; });
    d.addEventListener('click', e => { const began = downOnScrim; downOnScrim = false; if (began && e.target === d) lnClose(); });
    (root || document.body).appendChild(d);
    return d;
  }
  function lnClose(leaving) {
    const d = document.getElementById('hm-libnew');
    if (!d || d.classList.contains('hidden')) return;
    d.classList.add('hidden');
    d.textContent = '';   // built fresh on every open: a project renamed or deleted since must never be offered
    const back = lnBack; lnBack = null;
    if (!leaving && back && back.isConnected && back.focus) { try { back.focus({ preventScroll: true }); } catch (e) {} }   // not when Home itself is going
  }
  /* #1243 H3: one shape button — its outline drawn at the shape's own proportion inside a fixed box, the ratio under it.
     One tap builds a blank one of that shape (lnBuild). */
  function lnShapeTile(which, s) {
    const W = LN_WORDS[which];
    const b = el('button', 'hm-ln-shape');
    b.type = 'button';
    b.dataset.shape = s[0];
    b.setAttribute('aria-label', 'Blank ' + W.kind + ', ' + s[0]);
    const box = el('span', 'hm-ln-box');
    box.setAttribute('aria-hidden', 'true');
    const fit = Math.min(LN_FRAME.w / s[1], LN_FRAME.h / s[2]);
    const fr = el('span', 'hm-ln-frame');
    fr.style.width = (s[1] * fit).toFixed(2) + 'px';
    fr.style.height = (s[2] * fit).toFixed(2) + 'px';
    box.appendChild(fr);
    b.appendChild(box);
    b.appendChild(el('span', 'hm-ln-sl', s[0]));
    b.addEventListener('click', () => lnBuild(which, s[0]));
    return b;
  }
  // A plain mouse wheel moves the row sideways (his #976: "on pc without trackpad there seems to be no way to slide").
  function lnWheel(e) {
    const sc = e.currentTarget;
    if (!e.deltaY || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const max = sc.scrollWidth - sc.clientWidth;
    if (max <= 0) return;
    const to = Math.max(0, Math.min(max, sc.scrollLeft + e.deltaY));
    if (to === sc.scrollLeft) return;
    e.preventDefault();
    sc.scrollLeft = to;
  }
  function lnProjectTile(p, which) {
    const b = el('button', 'hm-ln-pc');
    b.type = 'button';
    b.dataset.pid = p.id;
    b.setAttribute('aria-label', nameSaid(p) + (which === 'templates' ? ', save it as a template' : ', save it as an element'));
    const th = el('span', 'hm-ln-th');
    const ph = drawnMark('span', 'hm-thumb-empty', 'play');   // the placeholder projectCard shows until the picture has painted
    th.appendChild(ph);
    if (FM.projects.getThumb) FM.projects.getThumb(p.id).then(url => {
      if (!url) return;
      const img = document.createElement('img');
      img.src = url; img.alt = ''; img.draggable = false;
      img.addEventListener('load', () => { if (ph.parentNode) ph.remove(); });
      th.insertBefore(img, ph);
    }).catch(() => {});
    b.appendChild(th);
    b.appendChild(el('span', 'hm-ln-nm', nameSaid(p)));
    b.appendChild(el('span', 'hm-ln-mt', [aspectLabel(p.width, p.height), fmtDur(p.duration)].filter(Boolean).join(' · ')));
    b.addEventListener('click', () => lnFromProject(which, p));
    return b;
  }
  function openLibNew(which) {
    const W = LN_WORDS[which];
    if (!W) return;
    const d = lnRoot();
    d.textContent = '';
    lnBack = document.activeElement;
    const card = el('div', 'hm-dlg-card hm-ln-card');
    card.dataset.kind = W.kind;
    const title = el('div', 'hm-dlg-title', W.title);
    title.id = 'hm-libnew-title';
    card.appendChild(title);
    const body = el('div', 'hm-dlg-scroll hm-ln-body');
    // #1243 H3: Blank — the four shapes are the buttons, one tap each (no sub-line, no description: his words above)
    body.appendChild(el('div', 'hm-fld-label hm-ln-lbl', W.blankT));
    const shapes = el('div', 'hm-ln-shapes');
    shapes.setAttribute('role', 'group');
    shapes.setAttribute('aria-label', W.blankT);
    LN_SHAPES.forEach(s => shapes.appendChild(lnShapeTile(which, s)));
    body.appendChild(shapes);
    body.appendChild(el('div', 'hm-fld-label hm-ln-lbl', W.fromT));
    const list = projectsInGridOrder();   // the Projects grid's own list and order — no hidden workspaces (queue 834 u15)
    if (!list.length) body.appendChild(el('div', 'hm-ln-none', 'No projects yet'));   // #1243 H3: a fact, not a how-to
    else {
      const strip = el('div', 'hm-ln-strip');
      list.forEach(p => strip.appendChild(lnProjectTile(p, which)));
      strip.addEventListener('wheel', lnWheel, { passive: false });
      body.appendChild(strip);
    }
    card.appendChild(body);
    const act = el('div', 'hm-dlg-actions');
    const cancel = el('button', 'hm-ln-cancel', 'Cancel');
    cancel.type = 'button';
    /* at once, like New project's Cancel (his words in #947). ⚠️ #948 review: NOT addEventListener('click', lnClose) — that
       handed lnClose the click EVENT as its `leaving` argument, truthy, the value Home closing passes, so Cancel was the one
       way out that did not give the focus back to the + (Escape and the backdrop always did). */
    cancel.addEventListener('click', () => lnClose());
    act.appendChild(cancel);
    card.appendChild(act);
    d.appendChild(card);
    d.classList.remove('hidden');
    // a keyboard lands on the first shape, so Enter starts one; a phone gets no focus ring it did not ask for
    const first = shapes.firstChild;
    const hasKeyboard = !window.matchMedia || matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (hasKeyboard) setTimeout(() => { if (first && first.isConnected) { try { first.focus({ preventScroll: true }); } catch (e) {} } }, 30);
  }
  function lnFreeName(which) {
    const noun = which === 'templates' ? 'Template' : 'Element';
    const lib = which === 'templates' ? FM.templates.list() : FM.elements.list();
    const drafts = (FM.projects.list() || []).filter(p => (which === 'templates' ? p.templateDraft : p.elementDraft));
    const taken = new Set(lib.concat(drafts).map(x => String(x.name || '').trim().toLowerCase()));
    let n = 1;
    while (taken.has((noun + ' ' + n).toLowerCase())) n++;
    return noun + ' ' + n;
  }
  async function lnBuild(which, shape) {
    if (lnBusy) return;
    const s = LN_SHAPES.filter(x => x[0] === shape)[0] || LN_SHAPES[0];
    lnBusy = true;
    try {
      lnClose(true);
      if (!(await leaveOk())) return;   // #967 B3: a new workspace is another project too
      const store = which === 'templates' ? FM.templates : FM.elements;
      const pid = await store.startNew(lnFreeName(which), { width: s[1], height: s[2] });
      if (!pid) { if (pid !== false && FM.toast) FM.toast('Could not start that. The device may be full', 4200); return; }   // false = he chose to stay (queue 690)
      FM.home.close({ push: true });   // #1243 H3: no toast — the bar at the top already says New element: / New template:
    } finally { lnBusy = false; }
  }
  /* #948 fix 2: is THIS tab's open project a workspace the + card started (storage.js commitLibDraft)? Its kind, or null.
     A workspace already editing one (ofElement / ofTemplate) is commitDraft's, never this. */
  function libNewKind() {
    const P = FM.scene && FM.scene.project;
    if (!P || P.ofElement || P.ofTemplate) return null;
    const pid = FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null;
    const rec = pid ? (FM.projects.list() || []).find(p => p.id === pid) : null;
    return rec && (rec.libNew === 'element' || rec.libNew === 'template') ? rec.libNew : null;
  }
  /* ⚠️ #948 review: A + CARD DRAFT HE HAS FILED BY HAND IS FILED. One he left without going Home (a project switch inside the
     editor, a refused save) stays a draft that says it saves itself, and its card's ⋯ still offers Save as template / Save
     as element. Those saves left `libNew` on, so the next time he went Home from that draft it filed itself AGAIN — a
     second template (Save as template keeps the draft, as it always has) or a second element (when the put-away after Save
     as element was refused). Taking the marker off once his save has landed makes it an ordinary older draft. */
  function libNewFiled(pid) {
    try {
      const idx = FM.projects.list() || [];
      const r = idx.find(p => p.id === pid);
      if (r && r.libNew) { delete r.libNew; FM.projects.saveIndex(idx); }
    } catch (e) {}
  }

  /* ═══ #948 fix 3 — EDITING A TEMPLATE OR AN ELEMENT SAYS SO ═════════════════════════════════════════════════════════
     The list sent with the 948 sheet, item 3: "Editing a template or element looks exactly like editing a project. Same
     bar, same Export button, and nothing says what you're editing." Fix: "a slim bar saying “Editing element: Logo sting
     · Done”, and no Export button while you're in it." Read from the code on 26 Sep: nothing in app.js, mobile.js or
     timeline.js knew a workspace from a project. Now one class on <body>, `lib-edit`, while THIS tab's open project is a
     template or element workspace, and a pill at the top of the stage: what it is, its name, and Done — which is the
     way Home, the funnel that saves it (commitDraft / commitNew). styles.css hides both Export buttons under the class.
     Synced on every way into the editor: Home closing (every card, every route), a project switch from inside the
     editor (storage.js open() calls FM.libEditSync), and the boot that lands straight in the editor (init). The name
     is text only, and follows the editor's name field as he types — it is the name the element or template takes. */
  function libEditState() {
    const P = FM.scene && FM.scene.project;
    const pid = FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null;
    if (!P || !pid) return null;
    /* the index decides first (948 review O1): a stray ofElement / ofTemplate on an ordinary project's doc must never hide its
       Export or put up an editing bar whose Done saves nothing — commitDraft refuses a record that is not a draft, the same guard */
    const rec = (FM.projects.list() || []).find(p => p.id === pid);
    if (!rec || !(rec.elementDraft || rec.templateDraft)) return null;
    if (P.ofElement) return { kind: 'element', what: 'Editing element:', saves: true };
    if (P.ofTemplate) return { kind: 'template', what: 'Editing template:', saves: true };
    const kind = rec.elementDraft ? 'element' : 'template';
    if (rec.libNew) return { kind: kind, what: kind === 'element' ? 'New element:' : 'New template:', saves: true };
    if (rec.ofElement || rec.ofTemplate) return { kind: kind, what: kind === 'element' ? 'Editing element:' : 'Editing template:', saves: true };
    return { kind: kind, what: kind === 'element' ? 'Element draft:' : 'Template draft:', saves: false };   // an older draft: not saved by itself (fix 2)
  }
  function libBar() {
    let b = document.getElementById('lib-bar');
    if (b) return b;
    const stage = document.getElementById('stage');
    if (!stage) return null;
    b = el('div');
    b.id = 'lib-bar';
    b.appendChild(el('span', 'lb-what'));
    b.appendChild(el('span', 'lb-name'));
    const dot = el('span', 'lb-dot', '·');
    dot.setAttribute('aria-hidden', 'true');
    b.appendChild(dot);
    const done = el('button', 'lb-done', 'Done');
    done.type = 'button';
    done.addEventListener('click', () => {
      if (FM.groupContext && FM.exitGroup) FM.exitGroup(true);
      if (FM.home) FM.home.open();
    });
    b.appendChild(done);
    stage.appendChild(b);
    return b;
  }
  function libBarName(v) {
    const n = document.querySelector('#lib-bar .lb-name');
    if (n) n.textContent = String(v || '').trim() || 'Untitled';
  }
  function libEditSync() {
    let s = null;
    try { s = libEditState(); } catch (e) { s = null; }
    document.body.classList.toggle('lib-edit', !!s);
    if (!s) return;
    const b = libBar();
    if (!b) return;
    b.dataset.kind = s.kind;
    b.querySelector('.lb-what').textContent = s.what;
    libBarName(FM.scene.project.name);
    b.querySelector('.lb-done').setAttribute('aria-label', s.saves ? 'Done: back to Home, where this ' + s.kind + ' is saved' : 'Done: back to Home');
  }
  FM.libEditSync = libEditSync;
  async function lnFromProject(which, p) {
    if (lnBusy) return;
    lnBusy = true;
    const name = nameSaid(p).trim();
    try {
      lnClose();
      if (FM.toast) FM.toast('Saving…', 1200);
      if (which === 'templates') {
        const ok = await FM.templates.save(name, p.id);
        if (FM.toast) FM.toast(ok ? 'Saved “' + name + '” as a template' : 'Could not save that template. The device may be full', ok ? 3200 : 4600);
      } else {
        const ok = await FM.elements.saveFromProject(p.id, name);
        // an element is layers, so an empty project makes none — say that, not a storage error (storage.js refuses it)
        if (FM.toast) FM.toast(ok ? 'Saved “' + name + '” as an element' : p.layers === 0 ? 'That project is empty. There is nothing in it to make an element from' : 'Could not save that element. The device may be full', ok ? 3200 : 4600);
      }
      tab = which;
      render();
    } finally { lnBusy = false; }
  }
  function newFromTab() {
    if (tab === 'templates' || tab === 'elements') { openLibNew(tab); return; }
    newProjectDialog();
  }

  // `lead` is the card you tapped, if you tapped one — it leads the push out (see the push block at
  // the top of the file). The push starts HERE rather than on the tap because the editor sliding in
  // has to be showing the project you asked for; starting it earlier would slide in the previous
  // project and swap its contents mid-flight. The card's press state covers the wait.
  async function openProject(id, keepOpen, lead) {
    // A second tap while the first project's media is still decoding is IGNORED — the tap AND its
    // press. (Two overlapping open() loads leaked media and raced refreshAll, which is why the tap is
    // dropped at all.) It used to clearPress() here, which threw away the press the FIRST tap is
    // still holding, and the card the user is waiting on went dead. Measured at 380x780 with a
    // 1200ms open — same card tapped twice: press on at 33ms, gone at 739ms, 619ms of dead screen,
    // then the push snapped it back to scale(.965) in ONE frame at 1358ms. A different card tapped
    // was worse: the press moved to card B at 656ms, died 100ms later, and card A — the one actually
    // loading — sat at rest for 717ms before popping. The card that is loading keeps the press; the
    // second tap gets nothing, which is the truth of what the app is doing.
    // …but only for as long as that first open is plausibly still running. An open whose promise
    // never settles at all would otherwise wall the home screen off permanently — see openAbandoned.
    if (_opening && !openAbandoned()) return false;
    /* #967 B3: ANOTHER project, while a friend who joined with a code is in — ask first (leaveOk). Stay resolves null, like
       the storage question below: nothing moved, and nothing to report. Asked, then the busy check again: he can take a
       while to answer, and another open may have started meanwhile. */
    if (id !== FM.storage.openProjectId() && switchAsked()) {
      if (!(await leaveOk())) { cancelPress(lead || null); return null; }
      if (_opening && !openAbandoned()) return false;
    }
    /* END ANY DRAWING SESSION BEFORE A PROJECT LOADS (queue 453, v11.22).
     * FM.drawTool is ONE module-level object, not per-project state, so an unfinished sketch survived
     * a project switch entirely: you came back to the drawing toolbar over a project you had never
     * drawn in, holding strokes belonging to a scene that was no longer loaded.
     * The teardown was already exported and already correct — draw-tool.js's `_stop` — and the suite
     * had been calling it for releases. Nothing in the APP ever did. That is the whole bug: not a
     * missing function, a missing call at the seam.
     * Placed BEFORE the load, so the overlay and its body classes are gone before the new scene
     * paints; after the load it flashes. Unconditional on purpose — `_stop` is idempotent and cheap
     * when nothing is active, and a condition here is one more thing that can be wrong at a seam whose
     * entire job is to leave no state behind. */
    if (FM.drawTool && FM.drawTool._stop) FM.drawTool._stop();
    /* ⚠️ queue 690: STORAGE FULL — ASK BEFORE THE PUSH, NOT HALF-WAY THROUGH IT. When the last save of the open
       project was refused, leaving it throws away what is only on screen, so projects.open() asks first. Asked
       from inside open() the question would land on a half-pushed Home; asked here, nothing has moved yet, and
       Stay leaves him on Home with his project still open. A flag read, so an ordinary tap costs nothing and
       reaches the push in the same task as before. Resolves null (not false) so the ⋯ actions do not report
       "busy" for a choice he just made. */
    /* 1187: …and the same for a clip whose FILE never reached storage (FM.storage.unlandedFiles, a map lookup like the
       flag above): confirmLeave waits for a write still running, saves once more, and asks only if the disk still lacks it —
       here, before the push, rather than from inside open(). Asked (or waited on), then the busy check again, as for leaveOk:
       another open may have started meanwhile. */
    let confirmed = false;
    const st = FM.storage;
    if (id !== st.openProjectId() && ((st.lastWriteRefused && st.lastWriteRefused()) || (st.unlandedFiles && st.unlandedFiles().length))) {
      const from = st.openProjectId();
      if (!(await FM.projects.confirmLeave())) return null;
      /* (review F2) the wait can be a big clip's whole write, with nothing held: if he went back to the editor meanwhile, or
         another project opened, this tap is stale — it must not switch him later, unasked, with `confirmed` set. */
      if (!FM.home.isOpen() || st.openProjectId() !== from) { cancelPress(lead || null); return null; }
      confirmed = true;
      if (_opening && !openAbandoned()) return false;
    }
    _opening = true; _openingAt = Date.now();
    holdPress();   // this open now owns the press — no release timer, and no other card, may take it
    /* THE CARD LEAVES ON THE TAP (queue 128). Everything below used to happen after `await open(id)`,
     * so nothing on screen could move until the project had loaded: 113ms of dead time at phone speed
     * on a four-layer project, growing with the project. Phase 1 goes first and phase 2 waits for the
     * load — see armPushIn.
     * Only when a push is actually going to play. On desktop close() hides home instantly, and
     * starting THAT before the load would show the previous project for the whole load, which is the
     * artefact this split exists to avoid rather than cause. */
    const needsLoad = id !== FM.storage.openProjectId();   // THIS tab's (queue 936 review): with nothing open here, another window's project must LOAD, not just close Home over a blank
    const split = !keepOpen && needsLoad && FM.home.pushWillRun && FM.home.pushWillRun();
    let phase1 = false;
    if (split) {
      FM.home.close({ push: true, lead: lead, wait: true });
      // close() reports nothing, and startPush can decline (no #app, a reduced-motion path, the gate).
      // The class is the honest answer to "did phase 1 actually happen?".
      const _a = document.getElementById('app');
      phase1 = !!(_a && _a.classList.contains('fm-push-wait'));
    }
    try {
      if (needsLoad) {
        /* queue 690: false = the project could not be saved and he chose to stay (a save that failed only at the
           switch itself, so the question above did not fire). Nothing was torn down — put Home back as it was. */
        /* #1233: before the card about another window is shown, the slide that had begun is taken back, so the card lies over Home */
        const asking = () => { if (phase1) { phase1 = false; try { FM.home.abortPush(); } catch (e2) {} } };
        if ((await FM.projects.open(id, { confirmed: confirmed, asking: asking })) === false) {
          if (phase1) { try { FM.home.abortPush(); } catch (e2) {} }
          return null;
        }
      }
      /* SAME PROJECT, NO LOAD — SO NOTHING PUTS ITS MEDIA BACK (queue 385).
       * `needsLoad` is false when you re-open the project you were already in, and that path is not
       * only the ordinary "tap the OPEN card": "Save project file…" runs it with keepOpen, so home
       * never closes and the close() hydrate never fires — and `serializeScene` reads FM.media, so the
       * .fmotion.json would come out with the scene and NO MEDIA, silently. Awaited, because the
       * caller exports on the next line. `onlyMissing` makes it free when nothing was released. */
      else if (FM.storage && FM.storage.hydrateSceneMedia) {
        /* NOT awaited unless the caller is about to READ the media. Tapping the card of the project you
           are already in must start its push in the SAME TASK as the click — an await here yields, the
           close slips a task, and the hand-off the push test measures is gone. So the hydrate runs in
           the background for a normal tap (close() would fire it anyway) and is waited on only for
           keepOpen, which is "Save project file…" serializing FM.media on the very next line. */
        const back = FM.storage.hydrateSceneMedia({ onlyMissing: true }).then(function (n) {
          if (!n) return;
          if (FM.seekVideosToTime) FM.seekVideosToTime();
          FM.storage.warmReverseCaches();
          if (FM.requestRender) FM.requestRender();
        });
        if (keepOpen) await back;
      }
      // Opening a project restores its media from IndexedDB, so the same not-yet-decoded window applies
      // — arguably more so, since it is every clip at once rather than one (queue 201).
      if (FM.loadingDot) FM.loadingDot.check();
      // Phase 2, or the ordinary one-shot close when there was no phase 1 (desktop, keepOpen, or a
      // push that declined to start). armPushIn reports false if there is nothing waiting, so a
      // phase 1 that quietly did not happen still gets a real close rather than being stranded.
      if (!keepOpen && !(phase1 && FM.home.armPushIn())) FM.home.close({ push: true, lead: lead });
      return true;   // callers (e.g. Export) need to know the switch actually happened, not got skipped
    } catch (e) {
      // The load failed with the home screen already half-way out. Put it back, rather than leave it
      // dimmed at -24% with the editor parked off-screen and nothing ever arriving.
      if (phase1) { try { FM.home.abortPush(); } catch (e2) {} }
      throw e;
    } finally {
      _opening = false;
      // Every way out: the push started (startPush already took the press, so this is a no-op), or
      // keepOpen meant there was never going to be one, or open() threw. None of them may leave it on.
      clearPress(true);
    }
  }

  // ids visible in the grid right now, whichever tab is showing (search-aware; Select-all uses it).
  // It MUST be filled on every tab, not just projects. Two things read it and both fail dangerously
  // if it is stale: pruneSelection() drops every tick whose id isn't in here, and Select-all falls
  // back to FM.projects.list() when it is empty — so on the Templates tab an unfilled shownIds would
  // have made "Select all" tick your PROJECTS and Delete destroy them.
  let shownIds = [];
  let introShown = false, introPending = false, introTimer = 0;   // the once-per-session entry stagger (see stampIntro)
  // A tick only counts while you can SEE the card. Without this, selecting three projects and then
  // typing a search would leave "3 selected" on the bar and Delete would take three projects that
  // are no longer on screen — the exact surprise the Select-all guard exists to prevent.
  function pruneSelection() {
    if (!selectMode || !selected.size) return;
    const live = new Set(shownIds);
    [...selected].forEach(id => { if (!live.has(id)) selected.delete(id); });
  }
  /* queue 828 suite seam: what is ticked, and what is actually on screen. The bug was the gap between the
     two on the Templates and Elements tabs, and a test that cannot see both cannot measure it. Attached to
     FM.home BELOW, after the object literal that would otherwise replace them. */
  function selectionState() { return { selectMode: selectMode, selected: [...selected], shown: shownIds.slice() }; }
  function setSelectionForTest(ids) { selectMode = true; selected.clear(); (ids || []).forEach(id => selected.add(id)); }
  function render() {
    if (!grid) return;
    readVersionPids();    // #967 B3: which projects have save points, for their ⋯ (read in the background)
    readAwayPids();       // #967 B3 review: which kept rooms another tab is sharing right now (their badges say so)
    ensureStaticTile();   // one-time; the CSS vars it sets are what #hm-grain draws
    /* Give the background its pair of fields to dissolve between (queue 157). Two DIFFERENT tiles, or
       the cross-fade has nothing to cross to and the grain sits perfectly still. */
    const gEl = document.getElementById('hm-grain');
    if (gEl && !gEl._tiled && staticURL) {
      gEl._tiled = 1;
      // With exactly two tiles there is nothing to choose between — it is 0 and 1. The random pick
      // this used to make was for six tiles and would now sometimes have picked the same one twice.
      gEl.style.setProperty('--hm-grain-a', 'var(--hm-static-0)');
      gEl.style.setProperty('--hm-grain-b', 'var(--hm-static-1)');
    }
    // Select works on EVERY tab now (v5.04). What does NOT survive a tab change is the SELECTION —
    // ids are only meaningful within their own list, and carrying three ticked project ids into the
    // Templates tab is how "delete 3" ends up deleting the wrong three things. The tab handler
    // clears the set; the MODE stays on, which is what you want when you're tidying up two lists.
    document.body.classList.toggle('hm-selecting', selectMode);   // hides the pins and the + while selecting (a finger still scrolls — see selectify)
    grid.innerHTML = '';
    shownIds = [];
    // queue 936: the drawn arrow belongs to the EMPTY Projects tab only — redrawn below when it is. queue 989: on a Home that
    // is already on screen (a thumbnail grab, a migrate, a sort change) the clear is SOFT — arrowSoon() below holds the arrow
    // and its redraw carries the draw on from where it was, instead of starting it again from the middle of it
    if (FM.homeArrow) FM.homeArrow.clear({ soft: !root.classList.contains('hidden') });
    if (FM.homeRunway) FM.homeRunway.clear({ soft: !root.classList.contains('hidden') });   // #1255 HF4: the first run's runway, the same way
    root.querySelectorAll('.hm-tab').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    /* #1255 H9a: under the new look a computer's search is a field in the bar that says what it searches (its words are this name,
       pc-home.css); with the look off it is today's "Search projects", put back if the look had changed it */
    const sBtn = document.getElementById('hm-search-btn'), sName = lookOn() && tab !== 'projects' ? 'Search ' + tab : 'Search projects';
    if (sBtn && sBtn.getAttribute('aria-label') !== sName) sBtn.setAttribute('aria-label', sName);
    searchWords();   // #1383 (6): the field's words and the date chips follow the tab
    if (tab !== 'tutorials' && FM.tutorials) FM.tutorials.close();   // #1082: an open lesson belongs to its tab
    // Keep the legacy programmatic Select control in sync; cards' menus are the visible entry.
    const selBtn = document.getElementById('hm-select-btn');
    if (selBtn) { selBtn.textContent = selectMode ? 'Done' : 'Select'; selBtn.classList.toggle('on', selectMode); }
    // the + means something different on each tab — say which, so it isn't a mystery button
    const newBtn = document.getElementById('hm-new');
    /* #1243 H4 — his words, 8 Nov: "when you go to the tutorials menu, it gets rid of like the massive plus button to like create
       stuff, which I guess makes sense. But also I think you should just make it, if you're in the tutorials menu and you press
       the plus to create button, it should just like open up the create new project menu. And if you do anything, then it will
       just create a new project and put you in the projects menu, just so it doesn't get rid of the plus button and look ugly."
       So the + stays on Tutorials (it used to hide there) and is New project: newFromTab sends every tab but Templates and
       Elements to the New project card, Create opens the project the way it does from Projects, and Home always comes back on
       Projects (open() sets the tab), where the new card is first. Plan option A (RECOMMENDED); B, staying on Home and showing
       the card arrive without opening it, was not built. An open lesson still covers the + (the reader sits above it). */
    if (newBtn) { newBtn.style.display = ''; newBtn.setAttribute('aria-label', tab === 'templates' ? 'New template' : tab === 'elements' ? 'New element' : 'New project'); }
    if (tab === 'projects') {
      /* Order follows Settings → Project sorting: most recently EDITED first (so the project you just
         worked on is the front card), or plain A–Z by name; then pinned cards are lifted to the front,
         keeping that order inside each block (queue 138). Element DRAFTS are not projects and do not
         belong in this list (queue 340) — they are the workspace a new element is built in, and showing
         them here is the whole of his complaint that "it just creates a new project".
         All three rules live in projectsInGridOrder(), because the + button's "which project?" menu got
         every one of them wrong by building its own list (queue 834 u15).
         Pins are deliberately NOT applied to the search results below: with a query typed you want the
         best MATCH first, and a pinned project outranking a closer one reads as broken search. */
      const list = projectsInGridOrder();
      if (query) {
        if (!list.length) { if (firstRunOn()) { grid.appendChild(firstRun()); arrowSoon(FM.homeRunway); } else { grid.appendChild(emptyState('play', 'Let’s see what you’re made of')); arrowSoon(); } renderSelBar(); return; }   // #1255 HF4 under the look
        const range = parseDateQuery(query);
        const scored = list.map(p => { const r = scoreProject(p, query, range); return { p: p, score: r.score, exact: r.exact, why: r.why }; })
          .sort((a, b) => (b.score - a.score) || ((b.p.modified || 0) - (a.p.modified || 0)));
        const strong = scored.filter(x => x.exact);
        const shown = strong.length ? strong : scored.slice(0, 5);   // never a dead end: fall back to the closest few
        grid.appendChild(el('div', 'hm-note', strong.length
          ? (strong.length + (strong.length === 1 ? ' match' : ' matches') + (range ? ' for that date' : '') + ', best first')
          : 'Nothing matched “' + query + '” exactly. Closest projects:'));
        shown.forEach(x => { shownIds.push(x.p.id); grid.appendChild(projectCard(x.p, x.why || undefined)); });
        pruneSelection();
        renderSelBar();
        return;
      }
      if (!list.length) {
        if (firstRunOn()) { grid.appendChild(firstRun()); arrowSoon(FM.homeRunway); }   // #1255 HF4: his first run under the new look (above)
        else { grid.appendChild(emptyState('play', 'Let’s see what you’re made of')); arrowSoon(); }
      }
      // gentle housekeeping nudge on a big library (thumbs are out of the hot path now, so this is
      // informational — never a "you must delete to fix lag" like some other editors)
      /* ⚠️ IT STAYS WHILE SELECTING (queue 690, seventh hunt). It used to be left out with Select on, and Select
         comes on from a HOLD, while his finger is still on a card — so the rebuild took the note out from above the
         cards and every one of them jumped 70 px up under his finger. The slide that followed then ticked one
         project further down than his finger went, and that one went with the next Delete. Same note, same place,
         in both modes: nothing above the cards changes height when Select comes on or goes off. */
      const h = FM.projects.health && FM.projects.health();
      if (h && h.level !== 'ok') {
        grid.appendChild(el('div', 'hm-note', h.count + ' projects'));
      }
      list.forEach(p => { shownIds.push(p.id); grid.appendChild(projectCard(p)); });
      pruneSelection();
    } else if (tab === 'tutorials') {
      // #1082: the lessons (js/tutorials.js). The list arrives by fetch, so the cards go in when it lands — and not at
      // all if he has moved to another tab by then (still()). Search filters them by title and group.
      if (FM.tutorials) FM.tutorials.fill(grid, query, { emptyState: emptyState, still: () => tab === 'tutorials' });
      else grid.appendChild(emptyState('tutorial', 'Tutorials are coming'));
    } else if (tab === 'templates') {
      let list = pinSort('templates', FM.templates.list(), t => t.id);
      if (query && list.length) {
        // templates carry no dates — name matching only, same forgiving scorer
        const scored = list.map(t => ({ t: t, score: nameScore(t.name, query) })).sort((a, b) => b.score - a.score);
        const strong = scored.filter(x => x.score >= 0.45);
        const shown = strong.length ? strong : scored.slice(0, 5);
        grid.appendChild(el('div', 'hm-note', strong.length ? (strong.length + (strong.length === 1 ? ' match' : ' matches') + ', best first') : 'Nothing matched “' + query + '” exactly. Closest templates:'));
        shown.forEach(x => { shownIds.push(x.t.id); grid.appendChild(templateCard(x.t)); });
        pruneSelection();   // queue 828: a search hides ticked items, and Delete would still take them
        renderSelBar();
        return;
      }
      if (!list.length) grid.appendChild(emptyState('template', 'No templates yet'));   // #948: the + card does both
      list.forEach(t => { shownIds.push(t.id); grid.appendChild(templateCard(t)); });
      /* ⚠️ queue 828: THE TICK LIST MUST ONLY EVER HOLD WHAT IS ON SCREEN. pruneSelection exists for this
         and its own comment describes the surprise — the PROJECTS tab called it on both its paths, and the
         Templates and Elements tabs called it on none. So: tick three elements, tap search, type a query
         that matches one, and Delete removed all three. Templates and elements are IndexedDB packs with
         their media inside them, there is no undo and no backup, and the confirm only shows a COUNT — so
         the two he could not see were gone with nothing on screen having named them. */
      // A template being edited has a workspace (queue 505 clause 4); it is hidden from Projects, so it
      // has to be visible HERE or a failed commit would leave it nowhere he can see or delete it.
      (FM.projects.list() || []).filter(p => p.templateDraft).forEach(p => { shownIds.push(p.id); grid.appendChild(elementDraftCard(p)); });
      /* ⚠️ …AND THE PRUNE COMES AFTER THE DRAFTS, NOT BEFORE THEM (queue 898). It used to sit above the line
         that adds them to shownIds, so every render dropped a ticked draft as "not on screen" while its card
         was right there: holding a draft card entered Select mode with nothing ticked, and Select all ticked
         only the templates — so Delete removed those and silently left behind the draft, the one card holding
         unsaved work. The Elements branch below already had the order right; this is that order. */
      pruneSelection();
    } else {
      // ELEMENTS — same shape as the templates branch, including the forgiving name search.
      let list = pinSort('elements', FM.elements.list(), e => e.id);
      if (query && list.length) {
        const scored = list.map(e => ({ e: e, score: nameScore(e.name, query) })).sort((a, b) => b.score - a.score);
        const strong = scored.filter(x => x.score >= 0.45);
        const shown = strong.length ? strong : scored.slice(0, 5);
        grid.appendChild(el('div', 'hm-note', strong.length ? (strong.length + (strong.length === 1 ? ' match' : ' matches') + ', best first') : 'Nothing matched “' + query + '” exactly. Closest elements:'));
        shown.forEach(x => { shownIds.push(x.e.id); grid.appendChild(elementCard(x.e)); });
        pruneSelection();   // queue 828: same as above — Templates and Elements never called this, Projects always did
        renderSelBar();
        return;
      }
      /* DRAFTS LEAD THE TAB (queue 340). "Build a new one…" has to make a workspace to draw in — an
         element is saved FROM layers, so there is nothing to save until something exists. Until now that
         workspace was an ordinary project sitting in the Projects list, which is exactly what he
         reported: *"When you create a new element it just creates a new project"*.
         It is a draft now: hidden from Projects, shown HERE, and labelled as unfinished so the tab tells
         the truth about what it holds. Tapping one reopens it to keep building; it becomes a real
         element when you save it from the project's ⋯ menu, and the draft goes with it. */
      const drafts = (FM.projects.list() || []).filter(p => p.elementDraft);
      if (!list.length && !drafts.length) grid.appendChild(emptyState('element', 'No elements yet'));
      drafts.forEach(p => { shownIds.push(p.id); grid.appendChild(elementDraftCard(p)); });
      list.forEach(e => { shownIds.push(e.id); grid.appendChild(elementCard(e)); });
      pruneSelection();   // queue 828: the elements list too — see the note on the templates branch
    }
    renderSelBar();
    if (introPending) { introPending = false; stampIntro(); }
  }

  /* First-open entry animation (v4.92). Ezra: "when all the projects and things on screen are loading
   * for the first time after the transition, they load by fading in from bottom to top, don't do like
   * a wave transition that effects everything but every individual project and then option fades in."
   *
   * So the delay is stamped per ELEMENT rather than animating one container — the top-bar buttons
   * first, then the tabs, then each card, then the + last, each on its own beat. Reading order, which
   * is also the order they'd assemble if you were building the screen by hand.
   *
   * The step is capped at 14 items: a 40-project library on a 55ms step would take 2.2s to finish
   * arriving, and by then it stops reading as an entrance and starts reading as a slow app. Past the
   * cap everything shares the last beat, which off-screen cards do anyway.
   *
   * Delay goes in a style attribute rather than an nth-child rule because the count is unknown and
   * the cards are rebuilt on every render — CSS can't see how many there are. */
  /* WHEN the entry plays, as opposed to what it does.
   *
   * On a cold launch the splash video covers the screen for ~3s, and home.open() runs the moment the
   * scripts finish — so the first version of this played the entire stagger behind an opaque splash
   * and was finished 200ms BEFORE the dissolve even started (measured: intro done at t=2101ms, fade
   * began at t=2281ms). Nobody ever saw it. It now waits for the splash's own dismiss event and
   * starts 20ms into the cut (.28s ease since #1223; it was 150ms into a .9s dissolve), while the black
   * is still ~95% up — so the cards rise in through the clearing black rather than being revealed
   * already in place.
   *
   * No splash (same-session reload, reduced motion, a skipped launch) → run immediately.
   * The 6s fallback covers a splash that is torn down some other way; go() is idempotent. */
  // Is there a splash still to come down? Present-but-hidden and mid-dissolve both mean NO, and
  // getting that wrong is what blanked the home screen (see the comment in armIntro). Its own
  // function so the regression test can put the DOM in each state and call the real thing, rather
  // than re-implementing the condition and asserting against its own copy.
  function splashIsUp() {
    const sp = document.getElementById('splash');
    return !!sp && !sp.classList.contains('hidden') && !sp.classList.contains('splash-out');
  }

  function armIntro() {
    if (!root) return;
    // "Is there a splash to wait for?" — and that is NOT the same question as "does #splash exist".
    // The boot script plays the splash ONCE PER SESSION (sessionStorage 'fm.splashed'), and on a
    // repeat load it returns before `sp.classList.remove('hidden')`, so the element is still sitting
    // in the DOM — hidden, display:none, with no listeners, no timers, and no dismiss() ever wired
    // up. Testing for the element alone took the "splash is up" branch on every one of those loads:
    // .hm-preintro went on (which is `opacity: 0` for every child of #home-screen) and the code then
    // waited for an fm:splash-dismiss that nothing would ever dispatch. The 6s backstop eventually
    // cleared it, so the symptom was a home screen that was INVISIBLE BUT STILL CLICKABLE for six
    // seconds — Ezra: "when i exit a project nothing loads, i can still press on the screen and load
    // projects but they just arent visibly there… it happens if i refresh while in a project."
    // (Refreshing inside a project is what separates the two cases: home is not opened at boot, so
    // this runs for the first time later, on the way OUT of the project, long after the splash slot
    // has passed.) `splash-out` is checked too: mid-dissolve the event has already been dispatched,
    // and a listener added after it would wait just as forever.
    if (!splashIsUp()) { introPending = true; return; }   // nothing to wait for → render() stamps
    // Splash is up. Hide the content NOW (see .hm-preintro in styles.css) — leaving it visible is
    // what made the dissolve show a finished screen behind a still-playing logo.
    root.classList.add('hm-preintro');
    let ran = false;
    const go = () => {
      if (ran || !root) return;
      ran = true;
      root.classList.remove('hm-preintro');
      root.classList.add('hm-intro');
      // stamp directly rather than re-rendering: the cards are already built, and a rebuild would
      // re-read every thumbnail out of IndexedDB for nothing
      stampIntro();
    };
    document.addEventListener('fm:splash-dismiss', () => setTimeout(go, 20), { once: true });
    setTimeout(go, 6000);   // a splash torn down some other way must never leave the screen blank
  }

  function stampIntro() {
    if (!root) return;
    const seq = [];
    root.querySelectorAll('.hm-top > *').forEach(n => seq.push(n));
    root.querySelectorAll('.hm-tabs > *').forEach(n => seq.push(n));
    if (grid) Array.prototype.forEach.call(grid.children, n => seq.push(n));
    const step = 0.055, cap = 14;
    seq.forEach((n, i) => {
      if (n._fmNoIntro) return;   // already pushed off this screen — re-stamping would re-attach an entrance delay (queue 222)
      n.classList.add('hm-in');
      n.style.animationDelay = (0.05 + Math.min(i, cap) * step).toFixed(3) + 's';
    });
    const fab = document.getElementById('hm-new');
    if (fab) {
      fab.classList.add('hm-in-fab');
      fab.style.animationDelay = '0.05s';   // with the bar at the top, never after the last project (Ezra, 23 Dec: it "always loads in last and it looks really tacky")
    }
    // Strip the whole thing once it has played. The class is what arms the animation, so leaving it
    // on would restage the screen on every tab switch and every search keystroke. 2s is past the
    // longest possible finish (0.05 + 15×0.055 delay + 0.55 duration ≈ 1.43s).
    clearTimeout(introTimer);
    introTimer = setTimeout(stripIntro, 2000);
  }

  // Shared by the first-load stagger and the per-tab one (queue 207) — two copies of this would
  // drift, and the one that drifted would leave `hm-intro` on and restage the screen on every
  // keystroke in the search box.
  function stripIntro() {
    if (!root) return;
    root.classList.remove('hm-intro', 'hm-restage');
    root.querySelectorAll('.hm-in, .hm-in-fab').forEach(n => {
      n.classList.remove('hm-in', 'hm-in-fab');
      n.style.animationDelay = '';
    });
  }

  /* ---- Stagger the CARDS on every tab switch (queue 207) ---------------------------------------
   * His words: "when you open up any of the 4 menus like projects elements etc it does something
   * like the animation when opening the app where all of the spawn in loading from top to bottom."
   *
   * Reuses stampIntro's own class and keyframes rather than a second set, which the entry asks for
   * by name — two sets of entrance animations would drift, and the drifted one is the one you would
   * see most. The differences from first load are deliberate:
   * · only the GRID is stamped. The top bar and the tabs are already on screen and staying there;
   *   restaging them would make the whole page flinch every time you changed tab.
   * · a tighter step and a lower cap. First load is a moment you are watching; a tab switch is one
   *   you are trying to get through, and the entry says to cap it so a long list does not take a
   *   second to finish appearing. 10 × 0.04 = 0.4s to the last card, whatever the count. */
  /* ⚠️ A TAB CHANGE IS NOT A FIRST OPEN (queue 504). Ezra: "I sometimes get a glitch when opening the
     other sections like elements or projects in the home menu where all the icons on screen go away
     which looks buggy."
     This re-added `hm-intro` on every tab change — the class the comment beside it says is "for the
     first open of a session", and warns that "leaving it on would restage the whole screen every time
     you switched tabs". That is precisely what it did to itself. `hm-intro` drives the background
     blooms AND is what scopes the cards' entrance, so switching section replayed the whole opening
     sequence: each card held at its keyframe-zero state through a stagger of up to 0.4s and then rose
     over 0.5s, while the backdrop bloomed again underneath. For ~0.9s the grid is mostly empty, which
     is exactly "all the icons go away".
     So tab changes get their OWN class: the same rise, shorter, staggered tighter, and without the
     background restarting. The first open is untouched — that animation is his (queue 207) and he
     likes it; it just should not fire when you tap Elements. */
  function stampCards(mode) {
    if (!root || !grid) return;
    const restage = mode === 'restage';
    root.classList.add(restage ? 'hm-restage' : 'hm-intro');
    const step = restage ? 0.018 : 0.04, cap = restage ? 6 : 10;
    Array.prototype.forEach.call(grid.children, (n, i) => {
      if (n._fmNoIntro) return;   // pushed off this screen already — see queue 222
      n.classList.remove('hm-in');
      n.classList.add('hm-in');
      n.style.animationDelay = (Math.min(i, cap) * step).toFixed(3) + 's';
    });
    clearTimeout(introTimer);
    // past the longest delay + duration for whichever entrance is running
    introTimer = setTimeout(stripIntro, restage ? 500 : 1200);
  }
  FM._hmStampCards = stampCards;   // read by the suite

  // Search bar show/hide. Closing always clears the query so reopening Home is never mysteriously filtered.
  /* #1255 HS2 ("Go for the recommended HS2 search bar.", 24 Nov): under the new look, on a phone, the search is at the BOTTOM. The
     bar takes the dock's place and sits on the keyboard while it is up (FM.screen's fixedBottom, written as --hm-kb on Home while
     the search is open), one row of date chips above the field (a chip fills the field with its words and searches; the last one
     is last month by name, searched with its year), Cancel beside the field, and no hint line; nothing at the top moves
     (tools/look/layout/home.css). The chips and Cancel carry the hidden attribute: only the look's stylesheet shows them, so with
     the look off the bar is today's even after they were made. */
  let searchKb = null;   // FM.screen.watch's undo while the look's search is open
  /* #1383 (6): the date chips are the PROJECTS' search. Templates, elements and tutorials carry no dates (they are matched by name
     only), so on those tabs the row is taken out (#1385 TS1: Tutorials too), and it comes back on the next search on Projects.
     Taken out rather than hidden: the look's stylesheet is what shows it. */
  function searchChips(bar, inp) {
    const have = bar.querySelector(':scope > .hm-search-chips'), want = tab === 'projects';
    if (have && !want) have.remove();
    if (have || !want) return;
    const row = el('div', 'hm-search-chips'); row.hidden = true;
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Search by date');
    const last = new Date(); last.setDate(1); last.setMonth(last.getMonth() - 1);
    [['Yesterday', 'Yesterday'], ['This week', 'This week'], ['Last week', 'Last week'], ['This month', 'This month'],
      [last.toLocaleString('en', { month: 'long' }), last.toLocaleString('en', { month: 'long' }) + ' ' + last.getFullYear()]].forEach(w => {
      const c = el('button', 'hm-search-chip', w[0]); c.type = 'button';
      c.addEventListener('click', () => { inp.value = w[1]; query = w[1]; render(); });
      row.appendChild(c);
    });
    bar.insertBefore(row, bar.firstChild);
  }
  /* #1383 (6): …and the field says what it searches. Under the look, on every tab but Projects (#1385 TS1: Tutorials too), its words
     and its name are the search button's there ("Search templates", "Search elements", "Search tutorials"); on Projects they are
     index.html's own, read once and put back. Run by every render, so a tab change with the search open follows. */
  function searchWords() {
    const inp = document.getElementById('hm-search-input'), bar = document.getElementById('hm-searchbar');
    if (!inp) return;
    if (inp.dataset.fmPh == null) { inp.dataset.fmPh = inp.getAttribute('placeholder') || ''; inp.dataset.fmAl = inp.getAttribute('aria-label') || ''; }
    const lib = lookOn() && tab !== 'projects', words = lib ? 'Search ' + tab : null;
    const ph = words || inp.dataset.fmPh, al = words || inp.dataset.fmAl;
    if ((inp.getAttribute('placeholder') || '') !== ph) inp.setAttribute('placeholder', ph);
    if (al) { if (inp.getAttribute('aria-label') !== al) inp.setAttribute('aria-label', al); } else if (inp.hasAttribute('aria-label')) inp.removeAttribute('aria-label');
    if (bar && lookOn() && !bar.classList.contains('hidden')) searchChips(bar, inp);
  }
  function searchLook(bar, inp, on) {
    if (searchKb) { searchKb(); searchKb = null; }
    if (root) root.style.removeProperty('--hm-kb');
    if (!on || !lookOn()) return;
    searchChips(bar, inp);   // #1383 (6): on Projects only
    if (!bar.querySelector(':scope > .hm-search-cancel')) {
      const cancel = el('button', 'hm-search-cancel', 'Cancel'); cancel.type = 'button'; cancel.hidden = true;
      cancel.addEventListener('click', () => toggleSearch(false));
      bar.appendChild(cancel);
    }
    if (FM.screen && root) {
      const kb = () => { if (root) root.style.setProperty('--hm-kb', Math.round(FM.screen.metrics().fixedBottom) + 'px'); };
      kb(); searchKb = FM.screen.watch(kb);
    }
  }
  function toggleSearch(force) {
    const bar = document.getElementById('hm-searchbar'), btn = document.getElementById('hm-search-btn'), inp = document.getElementById('hm-search-input');
    if (!bar || !inp) return;
    const on = force != null ? force : bar.classList.contains('hidden');
    bar.classList.toggle('hidden', !on);
    searchLook(bar, inp, on);   // #1255 HS2 (above): nothing with the look off
    if (btn) { btn.classList.toggle('on', on); btn.setAttribute('aria-expanded', on ? 'true' : 'false'); }
    // focus SYNCHRONOUSLY inside the tap handler — WebKit only raises the software keyboard for a
    // focus() that still holds the user-gesture token, and a setTimeout callback has lost it
    if (on) { inp.focus(); }
    else {
      inp.value = '';
      if (query) { query = ''; render(); }
    }
  }

  function refreshHomeProfile() {
    const b = document.getElementById('hm-profile-btn');
    if (!b) return;
    const ui = FM.collab && FM.collab.ui;
    const p = ui && ui.getProfile ? ui.getProfile() : null;
    const parts = p ? p.name.trim().split(/\s+/) : [];
    const initials = parts.length ? (Array.from(parts[0])[0] || '') + (parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] || '') : '') : '';
    b.classList.toggle('has-profile', !!p);
    b.querySelector('.hm-profile-initials').textContent = initials.toLocaleUpperCase();
    if (p) b.style.setProperty('--hm-profile-color', p.color);
    else b.style.removeProperty('--hm-profile-color');
    b.setAttribute('aria-label', p ? p.name + ': local profile and friends' : 'Set up local profile and join friends');
  }

  // A Home portrait is a small local image, separate from fm.profile. The latter is shared with
  // collaborators; putting a photo there would send it to peers and inflate every signalling message.
  const HOME_PHOTO_DB = 'fm-home-profile-photo';
  /* #1243 G5: three keys in this one local database. 'avatar' is the round crop the button shows (as before); 'avatar-src' is the
     photo he picked, shrunk to at most 1600 px; 'avatar-frame' is where the circle sat on it ({cx, cy, s}: its centre as a fraction
     of the photo's width and height, and the zoom over the cover scale), so Reframe photo… opens where he left it. All three stay
     on this device: none goes near fm.profile or a peer. 'put' writes all three in one transaction; 'delete' removes all three;
     'getAll' reads them. */
  const HOME_PHOTO_KEYS = ['avatar', 'avatar-src', 'avatar-frame'];
  let homePhotoURL = null, homePhotoInput = null, homePhotoReadVersion = 0, homePhotoActionVersion = 0;
  let homePhotoWrite = Promise.resolve();
  function homePhotoStore(mode, value) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('Local photo storage is unavailable')); return; }
      const open = indexedDB.open(HOME_PHOTO_DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('photos');
      open.onerror = () => reject(open.error || new Error('Could not open local photo storage'));
      open.onsuccess = () => {
        const db = open.result;
        let result = null;
        try {
          const read = mode === 'get' || mode === 'getAll';
          const tx = db.transaction('photos', read ? 'readonly' : 'readwrite');
          const os = tx.objectStore('photos');
          let req = null;
          if (mode === 'get') req = os.get('avatar');
          else if (mode === 'getAll') {
            result = {};
            HOME_PHOTO_KEYS.forEach(k => { const r = os.get(k); r.onsuccess = () => { result[k] = r.result; }; });
          } else if (mode === 'put') {
            const v = value instanceof Blob ? { avatar: value } : (value || {});
            os.put(v.avatar, 'avatar');
            if (v.src instanceof Blob) os.put(v.src, 'avatar-src'); else os.delete('avatar-src');
            if (v.frame) os.put({ cx: v.frame.cx, cy: v.frame.cy, s: v.frame.s }, 'avatar-frame'); else os.delete('avatar-frame');
          } else HOME_PHOTO_KEYS.forEach(k => os.delete(k));
          if (req) req.onsuccess = () => { result = req.result; };
          tx.oncomplete = () => { db.close(); resolve(result); };
          tx.onerror = () => { db.close(); reject(tx.error || new Error('Could not save local photo')); };
          tx.onabort = () => { db.close(); reject(tx.error || new Error('Could not save local photo')); };
        } catch (e) { db.close(); reject(e); }
      };
    });
  }
  function queueHomePhotoWrite(mode, value, version) {
    // A put already in flight must finish before a later Remove deletes it.
    // A slow crop queued after Remove must not write the photo back.
    const write = homePhotoWrite.catch(() => {}).then(async () => {
      if (version !== homePhotoActionVersion) return false;
      await homePhotoStore(mode, value);
      return version === homePhotoActionVersion;
    });
    homePhotoWrite = write;
    return write;
  }
  function showHomePhoto(blob) {
    const b = document.getElementById('hm-profile-btn'), img = b && b.querySelector('.hm-profile-photo');
    if (!img) return;
    if (homePhotoURL) URL.revokeObjectURL(homePhotoURL);
    homePhotoURL = blob instanceof Blob ? URL.createObjectURL(blob) : null;
    if (homePhotoURL) img.src = homePhotoURL;
    else img.removeAttribute('src');
    b.classList.toggle('has-photo', !!homePhotoURL);
  }
  function loadHomePhoto() {
    const version = ++homePhotoReadVersion;
    const actionVersion = homePhotoActionVersion;
    return homePhotoStore('get').then(blob => { if (version === homePhotoReadVersion && actionVersion === homePhotoActionVersion) showHomePhoto(blob); }).catch(() => {});
  }
  /* ═══ #1243 G5 — REFRAME THE PROFILE PICTURE WHEN ADDING IT ═══════════════════════════════════════════════════════════
     His words, 8 Nov: "And also, when you add a profile picture to your custom profile, you should be able to reframe it to
     decide where the picture lands, like what most apps have."
     It used to centre-crop the moment the file was picked. Now the pick opens a sheet (#hm-reframe): the photo under a circle,
     first scaled to cover it and centred; a drag moves it (pointer capture), a pinch, the slider, the wheel on a PC or + / −
     zoom it from 1× to 5× of the cover scale; the arrow keys move it; it is held so the circle is always covered. Nothing is
     saved until Use photo, which draws the circle into a 256 px JPEG and keeps the shrunk photo and the frame beside it (the
     keys above), so Reframe photo… in the profile menu reopens it where he left it. Cancel saves nothing.
     THE PHOTO IS HIS AND NEVER LEAVES THE DEVICE: it is decoded from his file into an app-made blob URL set as a property, drawn
     into canvases, and stored only in this IndexedDB database. No markup is ever built from it. */
  const RF_MAX = 5, RF_OUT = 256, RF_SRC_MAX = 1600, RF_KEY_STEP = 10;
  let rf = null, rfPick = 0, rfResize = null;
  function rfIsOpen() { return !!rf; }
  // The photo he picked, shrunk to at most RF_SRC_MAX on its long side, as a JPEG blob (what Reframe… reopens from).
  function rfShrink(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that photo')); };
      img.onload = () => {
        URL.revokeObjectURL(url);
        try {
          const W = img.naturalWidth, H = img.naturalHeight;
          if (!W || !H) throw new Error('That photo has no pixels');
          const f = Math.min(1, RF_SRC_MAX / Math.max(W, H));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(W * f)); c.height = Math.max(1, Math.round(H * f));
          const g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, c.width, c.height);
          c.toBlob(b => b ? resolve(b) : reject(new Error('Could not prepare that photo')), 'image/jpeg', .9);
        } catch (e) { reject(e); }
      };
      img.src = url;
    });
  }
  function rfDecode(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob), img = new Image();
      img.onload = () => (img.naturalWidth && img.naturalHeight) ? resolve({ img: img, url: url }) : (URL.revokeObjectURL(url), reject(new Error('That photo has no pixels')));
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that photo')); };
      img.src = url;
    });
  }
  // keep the zoom in 1..RF_MAX and the circle covered: the window it shows is min(W, H) / s source px across
  function rfClamp(f, W, H) {
    const s = Math.max(1, Math.min(RF_MAX, isFinite(f.s) ? f.s : 1));
    const side = Math.min(W, H) / s;
    const hx = side / 2 / W, hy = side / 2 / H;
    const cx = Math.max(hx, Math.min(1 - hx, isFinite(f.cx) ? f.cx : 0.5));
    const cy = Math.max(hy, Math.min(1 - hy, isFinite(f.cy) ? f.cy : 0.5));
    return { cx: cx, cy: cy, s: s };
  }
  // the circle's region of the photo, drawn into a RF_OUT px square canvas (synchronous; the JPEG is made by the caller)
  function rfCrop(img, frame) {
    const W = img.naturalWidth, H = img.naturalHeight, side = Math.min(W, H) / frame.s;
    const sx = frame.cx * W - side / 2, sy = frame.cy * H - side / 2;
    const c = document.createElement('canvas');
    c.width = c.height = RF_OUT;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, sx, sy, side, side, 0, 0, RF_OUT, RF_OUT);
    return c;
  }
  /* the stage's size and the circle's diameter, in CSS px, as laid out — offset/client sizes, NOT boxes: the card pops in with
     a scale animation, and a box read during it would size the photo for a circle that is still growing */
  function rfGeom() {
    const st = rf;
    return { D: st.ring.offsetWidth || 1, sw: st.stage.clientWidth, sh: st.stage.clientHeight };
  }
  function rfK(s) {   // CSS px per photo px at zoom s
    return rfGeom().D / Math.min(rf.W, rf.H) * s;
  }
  function rfDraw() {
    const st = rf;
    if (!st) return;
    const g = rfGeom(), k = rfK(st.f.s);
    st.img.style.width = (st.W * k).toFixed(2) + 'px';
    st.img.style.height = (st.H * k).toFixed(2) + 'px';
    st.img.style.transform = 'translate(' + (g.sw / 2 - st.f.cx * st.W * k).toFixed(2) + 'px, ' + (g.sh / 2 - st.f.cy * st.H * k).toFixed(2) + 'px)';
    st.slider.value = String(st.f.s);
  }
  function rfPan(dx, dy) {   // move the photo by (dx, dy) CSS px
    const st = rf, k = rfK(st.f.s);
    st.f = rfClamp({ cx: st.f.cx - dx / (k * st.W), cy: st.f.cy - dy / (k * st.H), s: st.f.s }, st.W, st.H);
    rfDraw();
  }
  function rfZoomAt(px, py, s2) {   // zoom to s2 keeping the photo point under (px, py) — CSS px from the stage centre — still
    const st = rf, k = rfK(st.f.s);
    const z = Math.max(1, Math.min(RF_MAX, s2)), k2 = rfK(z);
    const X = st.f.cx * st.W + px / k, Y = st.f.cy * st.H + py / k;
    st.f = rfClamp({ cx: (X - px / k2) / st.W, cy: (Y - py / k2) / st.H, s: z }, st.W, st.H);
    rfDraw();
  }
  function rfFromCentre(e) {
    const s = rf.stage.getBoundingClientRect();
    return { x: e.clientX - s.left - s.width / 2, y: e.clientY - s.top - s.height / 2 };
  }
  function rfClose() {
    const st = rf;
    if (!st) return;
    rf = null;
    if (rfResize) { window.removeEventListener('resize', rfResize); rfResize = null; }
    st.sheet.classList.add('hidden');
    try { FM.modalFocus(st.sheet, null); } catch (e) {}
    st.sheet.textContent = '';
    URL.revokeObjectURL(st.url);
    if (st.back && st.back.isConnected && st.back.focus) { try { st.back.focus({ preventScroll: true }); } catch (e) {} }
  }
  function rfUse() {
    const st = rf;
    if (!st) return;
    homePhotoReadVersion++;   // a slow initial read must not replace the photo he has just framed
    const version = ++homePhotoActionVersion;
    const frame = { cx: st.f.cx, cy: st.f.cy, s: st.f.s }, src = st.src;
    let canvas = null;
    try { canvas = rfCrop(st.img, frame); } catch (e) { canvas = null; }
    rfClose();
    if (!canvas) { if (FM.toast) FM.toast('Could not prepare that photo', 3500); return; }
    canvas.toBlob(async blob => {
      try {
        if (!blob) throw new Error('Could not prepare that photo');
        if (version !== homePhotoActionVersion) return;
        if (await queueHomePhotoWrite('put', { avatar: blob, src: src, frame: frame }, version)) showHomePhoto(blob);   // keep the old photo on a failed write
      } catch (e) { if (version === homePhotoActionVersion && FM.toast) FM.toast(e.message || 'Could not save that photo', 3500); }
    }, 'image/jpeg', .85);
  }
  function rfSheet() {
    let d = document.getElementById('hm-reframe');
    if (d) return d;
    d = el('div', 'hidden');
    d.id = 'hm-reframe';
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'hm-reframe-title');
    (root || document.body).appendChild(d);
    return d;
  }
  // open the sheet on `src` (a Blob he picked, or the one kept from last time) at `frame` (null = cover and centre)
  async function openReframe(src, frame) {
    const got = await rfDecode(src);
    /* Home may have closed while the photo was being read (review E2-3): close() ran rfClose() when nothing was open yet, so a
       sheet opened now would sit over the editor with the editor made inert behind it. Leaving Home is a Cancel, late or not. */
    if (!FM.home || !FM.home.isOpen()) { URL.revokeObjectURL(got.url); return; }
    if (rf) rfClose();
    const sheet = rfSheet();
    sheet.textContent = '';
    const st = { sheet: sheet, src: src, url: got.url, img: got.img, W: got.img.naturalWidth, H: got.img.naturalHeight, back: document.activeElement, ptr: new Map() };
    st.f = rfClamp(frame || { cx: 0.5, cy: 0.5, s: 1 }, st.W, st.H);
    const card = el('div', 'hm-dlg-card hm-rf-card');
    const title = el('div', 'hm-dlg-title', 'Move and scale');
    title.id = 'hm-reframe-title';
    card.appendChild(title);
    const stage = el('div', 'hm-rf-stage');
    stage.tabIndex = 0;
    stage.setAttribute('role', 'group');
    stage.setAttribute('aria-label', 'Photo position');
    st.img.className = 'hm-rf-img';
    st.img.alt = '';
    st.img.draggable = false;
    stage.appendChild(st.img);
    const ring = el('div', 'hm-rf-ring');
    ring.setAttribute('aria-hidden', 'true');
    stage.appendChild(ring);
    card.appendChild(stage);
    const zoom = el('div', 'hm-rf-zoom');
    // the small and big squares at the slider's ends are real 44 px buttons: they look like zoom out / zoom in, so they are (review E2-6)
    const less = el('button', 'hm-rf-less');
    less.type = 'button'; less.setAttribute('aria-label', 'Zoom out');
    const more = el('button', 'hm-rf-more');
    more.type = 'button'; more.setAttribute('aria-label', 'Zoom in');
    const slider = document.createElement('input');
    slider.type = 'range'; slider.className = 'hm-rf-slider';
    slider.min = '1'; slider.max = String(RF_MAX); slider.step = '0.01';
    slider.setAttribute('aria-label', 'Zoom');
    zoom.appendChild(less); zoom.appendChild(slider); zoom.appendChild(more);
    card.appendChild(zoom);
    const act = el('div', 'hm-dlg-actions');
    const cancel = el('button', 'hm-rf-cancel', 'Cancel');
    cancel.type = 'button';
    const use = el('button', 'accent hm-rf-use', 'Use photo');
    use.type = 'button';
    act.appendChild(cancel); act.appendChild(use);
    card.appendChild(act);
    sheet.appendChild(card);
    Object.assign(st, { stage: stage, ring: ring, slider: slider });
    rf = st;
    cancel.addEventListener('click', () => rfClose());
    use.addEventListener('click', () => rfUse());
    slider.addEventListener('input', () => { if (rf === st) rfZoomAt(0, 0, parseFloat(slider.value) || 1); });
    less.addEventListener('click', () => { if (rf === st) rfZoomAt(0, 0, st.f.s / 1.25); });
    more.addEventListener('click', () => { if (rf === st) rfZoomAt(0, 0, st.f.s * 1.25); });
    /* The dimmed backdrop is deliberately NOT a Cancel, unlike #hm-libnew's and #hm-dialog's: a stray tap beside the card would
       throw away the framing he has just dragged into place. Cancel, Escape and leaving Home are the ways out (review E2-6). */
    /* a drag moves the photo; two fingers pinch. Captured so a finger that leaves the circle keeps moving it — the capture is
       asked for politely, because a pointer the browser does not know (a synthetic one) cannot be captured and must not throw */
    stage.addEventListener('pointerdown', e => {
      if (rf !== st) return;
      e.preventDefault();
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      st.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    stage.addEventListener('pointermove', e => {
      if (rf !== st || !st.ptr.has(e.pointerId)) return;
      const prev = st.ptr.get(e.pointerId);
      if (st.ptr.size === 1) {
        st.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
        rfPan(e.clientX - prev.x, e.clientY - prev.y);
        return;
      }
      const pts = Array.from(st.ptr.values());
      const other = pts.filter(p => p !== prev)[0];
      st.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 4 && d1 > 0) {
        const mid = rfFromCentre({ clientX: (other.x + e.clientX) / 2, clientY: (other.y + e.clientY) / 2 });
        rfZoomAt(mid.x, mid.y, st.f.s * d1 / d0);
        rfPan((e.clientX - prev.x) / 2, (e.clientY - prev.y) / 2);
      }
    });
    const lift = e => { st.ptr.delete(e.pointerId); };
    stage.addEventListener('pointerup', lift);
    stage.addEventListener('pointercancel', lift);
    stage.addEventListener('lostpointercapture', lift);
    // the wheel on a PC zooms at the cursor
    stage.addEventListener('wheel', e => {
      if (rf !== st || !e.deltaY) return;
      e.preventDefault();
      const p = rfFromCentre(e);
      rfZoomAt(p.x, p.y, st.f.s * Math.exp(-e.deltaY * 0.002));
    }, { passive: false });
    // the keys: arrows move it (Shift for bigger steps), + and − zoom it, Enter uses it, Escape is the document's (below)
    stage.addEventListener('keydown', e => {
      if (rf !== st) return;
      const step = e.shiftKey ? RF_KEY_STEP * 4 : RF_KEY_STEP;
      const k = e.key;
      if (k === 'ArrowLeft') rfPan(-step, 0);
      else if (k === 'ArrowRight') rfPan(step, 0);
      else if (k === 'ArrowUp') rfPan(0, -step);
      else if (k === 'ArrowDown') rfPan(0, step);
      else if (k === '+' || k === '=') rfZoomAt(0, 0, st.f.s * 1.1);
      else if (k === '-' || k === '_') rfZoomAt(0, 0, st.f.s / 1.1);
      else if (k === 'Enter') { if (!e.repeat) rfUse(); }
      else return;
      e.preventDefault();
    });
    sheet.classList.remove('hidden');
    rfDraw();
    rfResize = () => { if (rf === st) rfDraw(); };
    window.addEventListener('resize', rfResize);
    try { FM.modalFocus(sheet, st.back); } catch (e) {}
    const hasKeyboard = !window.matchMedia || matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (hasKeyboard) { try { stage.focus({ preventScroll: true }); } catch (e) {} }
  }
  // Reframe photo…: the kept photo at the kept frame (a photo saved before #1243 G5 kept only its crop, so that is reframed)
  async function reframeHomePhoto() {
    try {
      const all = await homePhotoStore('getAll');
      const src = (all && all['avatar-src'] instanceof Blob) ? all['avatar-src'] : (all && all.avatar instanceof Blob ? all.avatar : null);
      if (!src) throw new Error('There is no photo to reframe');
      const f = all['avatar-src'] instanceof Blob ? all['avatar-frame'] : null;
      await openReframe(src, f && typeof f === 'object' ? { cx: +f.cx, cy: +f.cy, s: +f.s } : null);
    } catch (e) { if (FM.toast) FM.toast(e.message || 'Could not open that photo', 3500); }
  }
  function chooseHomePhoto() {
    if (!homePhotoInput) return;
    homePhotoInput.value = '';
    homePhotoInput.click();  // synchronous with the menu tap, so iOS keeps its file-picker gesture
  }
  function initHomePhoto() {
    if (homePhotoInput) return;
    homePhotoInput = document.createElement('input');
    homePhotoInput.type = 'file'; homePhotoInput.accept = 'image/*'; homePhotoInput.hidden = true;
    homePhotoInput.setAttribute('aria-label', 'Choose local profile photo');
    document.body.appendChild(homePhotoInput);
    homePhotoInput.addEventListener('change', async () => {
      const file = homePhotoInput.files && homePhotoInput.files[0];
      if (!file) return;
      /* #1243 G5: a pick opens the reframe sheet and saves NOTHING; Use photo is the action (rfUse takes the write versions, so a
         pick he cancels cannot void a Remove still in flight). A newer pick wins over a slower decode of an older one. */
      const pick = ++rfPick;
      try {
        if (file.size > 15 * 1024 * 1024 ||
            (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)))
          throw new Error('Choose a JPEG, PNG, WebP or HEIC photo under 15 MB');
        const src = await rfShrink(file);
        if (pick !== rfPick) return;
        await openReframe(src, null);
      } catch (e) { if (pick === rfPick && FM.toast) FM.toast(e.message || 'Could not open that photo', 3500); }
    });
    // Escape cancels the sheet (and is answered, so the editor behind never sees it)
    document.addEventListener('keydown', e => { if ((e.key === 'Escape' || e.key === 'Esc') && rfIsOpen()) { e.preventDefault(); rfClose(); } });
    loadHomePhoto();
    window.addEventListener('pagehide', () => showHomePhoto(null));
    window.addEventListener('pageshow', e => { if (e.persisted) loadHomePhoto(); });
  }

  /* #1255 HP2 ("HP2,", 24 Nov: Who you are, then what to do): under the new look the profile menu opens on a head, his picture or
     his initials, his name and his profile's colour with the words Local profile, then the same items in the same order, each with
     its drawing (home2/HP2-dark-phone), in three groups. Built from nodes: the name is his own text. With no profile there is no
     head (there is nobody to name yet); with the look off the menu is today's. */
  const PROF_IC = {
    edit: '<circle cx="10" cy="8" r="3.3"/><path d="M3.8 19.5c.5-3.3 2.9-5 6.2-5 1.1 0 2.1.2 2.9.5"/><path d="m14.6 20 .4-2.4 4.6-4.6 2 2-4.6 4.6z"/>',
    photo: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="m20.5 16-4.6-4.6L7 19"/>',
    reframe: '<path d="M7 3.5v13.5h13.5"/><path d="M3.5 7h13.5v13.5"/>',
    remove: SEL_DEL,
    join: '<circle cx="9" cy="8.6" r="2.9"/><path d="M3.6 18.8c.4-3 2.5-4.6 5.4-4.6s5 1.6 5.4 4.6"/><circle cx="16.6" cy="9.6" r="2.3"/><path d="M16.2 14.3c2.4 0 4 1.4 4.3 4"/>',
    settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  };
  function profIcon(d) {
    const t = document.createElement('template');
    t.innerHTML = '<svg class="ctx-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
    return t.content.firstChild;
  }
  function profileHead(p, b) {
    const h = el('div', 'ctx-head'), av = el('span', 'ctx-head-av'), photo = b.querySelector('.hm-profile-photo');
    if (b.classList.contains('has-photo') && photo && photo.getAttribute('src')) { const im = document.createElement('img'); im.src = photo.getAttribute('src'); im.alt = ''; av.appendChild(im); }
    else av.textContent = (b.querySelector('.hm-profile-initials') || {}).textContent || '';
    const who = el('span', 'ctx-head-who'), sub = el('span', 'ctx-head-sub'), dot = el('i', 'ctx-head-dot');
    dot.setAttribute('aria-hidden', 'true');
    if (p.color) dot.style.background = p.color;   // his profile's own colour, through the CSSOM (never markup)
    sub.appendChild(dot); sub.appendChild(document.createTextNode('Local profile'));
    who.appendChild(el('b', 'ctx-head-name', nameSaid(p))); who.appendChild(sub);
    h.appendChild(av); h.appendChild(who);
    return h;
  }
  function openHomeProfileMenu() {
    const b = document.getElementById('hm-profile-btn');
    const ui = FM.collab && FM.collab.ui;
    if (!b || !ui || !FM.contextMenu) return;
    const p = ui.getProfile();
    const r = b.getBoundingClientRect();
    const look = lookOn(), ic = (it, k) => { if (look) it.iconEl = profIcon(PROF_IC[k]); return it; };   // #1255 HP2 (above)
    FM.contextMenu.show(r.left, r.bottom + 4, [
      ...(look && p ? [{ headEl: profileHead(p, b) }, { sep: true }] : []),
      ic({ label: p ? 'Edit local profile…' : 'Set up local profile…', action: () => ui.profile({ force: true }).then(refreshHomeProfile) }, 'edit'),
      ic({ label: 'Choose profile photo…', action: chooseHomePhoto }, 'photo'),
      ...(b.classList.contains('has-photo') ? [ic({ label: 'Reframe photo…', action: reframeHomePhoto }, 'reframe')] : []),   // #1243 G5
      ...(b.classList.contains('has-photo') ? [ic({ label: 'Remove profile photo', action: () => {
        homePhotoReadVersion++;
        const version = ++homePhotoActionVersion;
        queueHomePhotoWrite('delete', null, version).then(removed => { if (removed) showHomePhoto(null); }).catch(() => { if (version === homePhotoActionVersion && FM.toast) FM.toast('Could not remove that photo', 3500); });
      } }, 'remove')] : []),
      ...(look ? [{ sep: true }] : []),
      ic({ label: 'Join a friend’s project…', action: () => ui.joinDoor() }, 'join'),
      ...(look ? [{ sep: true }] : []),
      ic({ label: 'Settings', action: () => { if (FM.settings) (FM.settings.open || FM.settings.toggle)(); } }, 'settings'),
    ], { right: r.right, above: r.top, from: r, opener: b });   // #1255 D1: under the new look it hangs from the button on a pointer
  }

  /* ---------- new-project dialog: every canvas option up front ---------------------------------
   * Aspect ratio + resolution (or a free custom W×H), frame rate (presets or custom), background
   * colour (or transparent) and the exact pixel size — so a project starts the way you want it
   * instead of being corrected later in Canvas settings. The picks are remembered for next time.
   */
  const NEWP_KEY = 'fm.newproj';
  /* queue 1258 clause 1 — his words, 23 Nov: "Just logging this now, by default, 60 FPS should be selected."
     NP_FPS is the frame rate the dialog stands on when nothing is remembered (it was 30). NP_FPS60_KEY marks the ONE-TIME
     move of a remembered 30 to 60 (npFps60Once below): his phone holds the 30 every earlier version defaulted to, so a new
     fallback alone would never show him 60. */
  const NP_FPS = 60;
  const NP_FPS60_KEY = 'fm.newproj.fps60';
  let npAspect = 'custom', npBg = '#000000', dlgEsc = null;
  const npEl = id => document.getElementById(id);
  const npClampDim = v => Math.max(16, Math.min(7680, Math.round((parseInt(v, 10) || 16) / 2) * 2));   // even + sane bounds, same clamp as Canvas settings
  function npCompute() {
    if (npAspect === 'custom') return { w: npClampDim(npEl('hm-new-w').value), h: npClampDim(npEl('hm-new-h').value) };
    const base = parseInt(npEl('hm-new-res').value, 10) || 1080;
    const pr = npAspect.split(':').map(Number), a = pr[0], b = pr[1];
    let w, h;
    if (a >= b) { h = base; w = base * a / b; } else { w = base; h = base * b / a; }   // the resolution is always the SHORT side
    return { w: Math.round(w / 2) * 2, h: Math.round(h / 2) * 2 };
  }
  function npFps() {
    const sel = npEl('hm-new-fps');
    const raw = (sel && sel.value === 'custom') ? (npEl('hm-new-fps-num') || {}).value : (sel ? sel.value : NP_FPS);
    return npClampFps(raw);
  }
  const npClampFps = v => Math.max(1, Math.min(120, parseInt(v, 10) || NP_FPS));   /* queue 1258: an empty Custom box means the default, 60 */
  /* queue 1258 clause 1 — THE ONE-TIME MOVE OF A REMEMBERED 30 TO 60. Every version before this one opened the dialog on 30
     and remembered it at Create, so his phone's 'fm.newproj' almost certainly says fps 30 although he never chose it; with
     only the fallback changed he would see nothing. So the first time the dialog opens after this release: the flag is
     written FIRST, and only if it reads back (a store that refuses writes moves nothing, as before), a remembered 30 becomes
     60 — in the memory too, so a Cancel does not bring the 30 back next time. The flag is written whatever was remembered
     (nothing, 30, 24 …), so the move can never fire later: from then on whatever he picks at Create is remembered exactly
     as before, and a 30 he picks himself stays 30. Projects already made are not touched — their fps is their own. */
  function npFps60Once(saved) {
    let fresh = false;
    try {
      if (localStorage.getItem(NP_FPS60_KEY)) return;
      localStorage.setItem(NP_FPS60_KEY, '1');
      fresh = localStorage.getItem(NP_FPS60_KEY) === '1';
    } catch (e) { return; }
    if (!fresh || !saved || Number(saved.fps) !== 30) return;
    saved.fps = NP_FPS;
    try { localStorage.setItem(NEWP_KEY, JSON.stringify(saved)); } catch (e) {}
  }
  function npUpdate() {
    const custom = npAspect === 'custom';
    npEl('hm-new-res-row').classList.toggle('hidden', custom);
    npEl('hm-new-custom-size').classList.toggle('hidden', !custom);
    npEl('hm-new-custom-fps').classList.toggle('hidden', npEl('hm-new-fps').value !== 'custom');
    const dlg = npEl('hm-dialog');
    // aria-pressed too — the accent border is the ONLY selected-state cue otherwise, which tells a
    // screen-reader user (and a colour-blind one, on Black vs Charcoal) nothing at all
    dlg.querySelectorAll('.hm-aspect').forEach(b => { const on = b.dataset.aspect === npAspect; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    dlg.querySelectorAll('.hm-bg-sw').forEach(b => { const on = b.dataset.bg === npBg; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    const s = npCompute();
    npEl('hm-new-size').textContent = s.w + ' × ' + s.h + '  ·  ' + npFps() + ' fps';
    npK3Sync();   // #1255 K3: the new look's sheet follows every change (nothing while the look is off)
  }
  /* Canvas presets saved in the editor (queue 183) offered here, which is the only place they are
     actually worth anything — the point of saving a canvas setup is starting the NEXT project from
     it. Picking one writes the controls below and leaves you on the dialog, so you still name the
     project and still press Create; nothing is created behind your back.
     Names are user text and go in by textContent, never innerHTML. */
  /* ═══ THE NEW PROJECT + GETS ITS OWN ENTRANCE — THE RIPPLE (queue 947) ═══════════════════════════════════════════════
     #947, his words: the + to make a new project should not open the way everything else does — it should "actually
     look really good and be really well thought out". Three were drawn and sent 26 Sep (tools/design/947-options.html),
     and #974 (28 Sep) played all three at random so he could live with them. On 29 Sep he picked, his words:
     *"My fave animation for pressing the create button is the one where the white line pulses out. I also like that
     when you press cancel it goes away straight away."* — option C, the ripple, and a Cancel that does not animate.
     So this is the ONLY entrance now; A (the orb became the card, and Cancel flew it back) and B (a canvas outline was
     drawn) are DELETED, not hidden behind a flag, and the + no longer asks FM.variant which one to play:
       a ring in the orb's colours spreads out from the + and the dimmed screen opens behind it as a growing circle; the
       card rises from below with a small overshoot, the fields rise in one by one, and the + turns into an ×.
     Everything is Web Animations with an id 'np947-C-<part>', so the suite can find exactly these. The card's CSS
     pop/hinge (and the scrim's bloom) are switched off inline for the open, since this entrance replaces them.
     ⚠️ NOTHING OUTLIVES THE CARD. The ring is removed on a TIMER once the card has landed (#571: animations do not
     advance in a background tab, so nothing may wait on `finished`), and EVERYTHING — the orb's own turn into an × above
     all — is cancelled the moment the dialog is hidden, by whatever route (Create, Cancel, Escape, the backdrop, Home
     closing). That is a MutationObserver on the dialog's class, not a line in each route, because a route added later
     would otherwise leave the + turned on Home. Cancel, Escape and the backdrop hide the card AT ONCE — his words above.
     Reduced motion: no entrance at all, as the CSS already does for the card. Numbers and computed styles only reach
     these nodes — nothing he typed. */
  const NP_FX_MS = 640;
  let npFx = null;   // the entrance of the card on screen: { anims, orbAnims, nodes, timer, O, orb, orbPaint }
  function npFxReduced() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function npFxClear() {
    const f = npFx;
    npFx = null;
    if (!f) return;
    clearTimeout(f.timer);
    f.anims.concat(f.orbAnims).forEach(a => { try { a.cancel(); } catch (e) {} });
    f.nodes.forEach(n => { if (n.parentNode) n.parentNode.removeChild(n); });
    const dlg = document.getElementById('hm-dialog'), card = dlg && dlg.querySelector('.hm-dlg-card');
    if (dlg) { dlg.style.animation = ''; npDlgPaint(dlg, true); }
    if (card) card.style.animation = '';
  }
  /* The dialog's own dim and blur: off while the ripple's scrim paints them (see npFxC), back when it lands or goes. */
  function npDlgPaint(dlg, on) {
    dlg.style.background = on ? '' : 'transparent';
    dlg.style.backdropFilter = on ? '' : 'none';
    dlg.style.webkitBackdropFilter = on ? '' : 'none';
  }
  /* The entrance has landed: the ring and the scrim go and the dialog paints its own dim again (in the same task, so no
     frame shows neither), the card is its plain self. Only the orb stays as the entrance left it (turned to an ×) until
     the card goes away. */
  function npFxLand() {
    const f = npFx;
    if (!f) return;
    f.anims.forEach(a => { try { a.cancel(); } catch (e) {} });
    f.anims = [];
    f.nodes.forEach(n => { if (n.parentNode) n.parentNode.removeChild(n); });
    f.nodes = [];
    const dlg = document.getElementById('hm-dialog');
    if (dlg) npDlgPaint(dlg, true);
  }
  function npFxStagger(f, card, from) {
    const kids = Array.prototype.slice.call(card.querySelectorAll('.hm-dlg-title, .hm-dlg-scroll > *, .hm-dlg-actions'));
    kids.slice(0, 14).forEach((k, i) => {
      const s = Math.min(.82, from + i * .035), e = Math.min(1, s + .22);
      f.anims.push(npKf(k, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 0, transform: 'translateY(12px)', offset: s }, { opacity: 1, transform: 'none', offset: e }, { opacity: 1, transform: 'none' }], 'fields'));
    });
  }
  function npKf(el, frames, part, opts) {
    const a = el.animate(frames, Object.assign({ duration: NP_FX_MS, fill: 'both' }, opts || {}));
    a.id = 'np947-C-' + part;
    return a;
  }
  const npBox = (l, t, w, h, r) => ({ left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px', borderRadius: r });
  /* #1255 K3, THE LOGGER'S RULING (8 Dec): ON A COMPUTER THE + STAYS STILL. The +'s turn below was drawn for the round + that rests
     centred at the foot (translateX(-50%) is its resting place, so it turns where it stands into an ×). Under the new look a
     computer's + is the word pill in Home's bar instead (tools/look/layout/pc-home.css: a key in the bar's grid, not fixed), and the
     same frames tipped the whole "+ New project" over and slid it left by half its width while the dialog was up; K-REC-dark-desk
     draws it still. So only a + fixed at the foot turns (a phone's, and every + with the look off); the pill keeps its box and its
     transform, and the ring still pulses out from it. Read from the + as it is laid out, never from the screen's width. */
  function npOrbTurns(orb) { return getComputedStyle(orb).position === 'fixed'; }
  function npFxC(f, dlg, card) {
    const O = f.O;
    const ox = O.left + O.width / 2, oy = O.top + O.height / 2;
    const far = Math.hypot(Math.max(ox, innerWidth - ox), Math.max(oy, innerHeight - oy));
    const circ = rad => 'circle(' + rad + 'px at ' + ox + 'px ' + oy + 'px)';
    /* ⚠️ THE CIRCLE OPENS ON A LAYER OF ITS OWN, NEVER ON #hm-dialog (#947 review). Chrome does not hit-test an element
       while a clip-path animation is running on it — even at a circle wider than the screen — so with the reveal on the
       dialog itself, every press for the whole 640 ms went THROUGH the dim, the card, Cancel and the × to Home: measured
       with real touch, a tap on the backdrop opened the project under it, and a click on it at 1280 put Home into select
       mode with the card still up. The dim is painted by this scrim instead (pointer-events:none, behind the card) and the
       dialog paints nothing of its own until the entrance lands, so the backdrop, the card and the × take presses from
       frame one. The scrim takes ALL of the dialog's paint, the light Home's blur of what is behind included
       (theme-glass.css) — the dialog's own blur would otherwise frost the whole screen at once, outside the circle. */
    const scrim = document.createElement('div');
    scrim.className = 'np-fx np-fx-scrim';
    scrim.setAttribute('aria-hidden', 'true');
    const dcs = getComputedStyle(dlg), blur = dcs.backdropFilter || dcs.webkitBackdropFilter || 'none';
    scrim.style.cssText = 'position:absolute;inset:0;z-index:-1;pointer-events:none;';
    scrim.style.backgroundColor = dcs.backgroundColor;
    scrim.style.backgroundImage = dcs.backgroundImage;
    scrim.style.backdropFilter = blur; scrim.style.webkitBackdropFilter = blur;
    dlg.insertBefore(scrim, dlg.firstChild);
    npDlgPaint(dlg, false);
    f.nodes.push(scrim);
    f.anims.push(npKf(scrim, [{ clipPath: circ(0) }, { clipPath: circ(far), offset: .55 }, { clipPath: circ(far) }], 'reveal', { easing: 'cubic-bezier(.3,0,.2,1)' }));
    const ring = document.createElement('div');
    ring.className = 'np-fx np-fx-ring';
    ring.setAttribute('aria-hidden', 'true');
    ring.style.cssText = 'position:fixed;pointer-events:none;border-radius:50%;z-index:211;padding:3px;box-sizing:border-box;background:' + f.orbPaint +
      ';-webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;filter:drop-shadow(0 0 10px rgba(127,212,255,.7));';
    /* #1255 K3, THE LOGGER'S RULING (8 Dec): UNDER THE NEW LOOK THE RING IS THE +'S OWN COLOUR. The paint above is the +'s
       background image (the orb's gradient), and the look's + is a flat colour with no image, so under the look the ring was a
       transparent line on every device and only the dim's circle showed. So there its line is the +'s colour as laid out, read
       as the ring starts (Dark, Light and any later theme follow), with no glow: the look draws none, only flat colour and
       hairlines. The 3 px line, the timing and the fade are #947's own; with the look off this line does nothing (the orb's
       gradient and its glow, as before). */
    if (lookOn()) { ring.style.background = getComputedStyle(f.orb).backgroundColor; ring.style.filter = 'none'; }
    document.body.appendChild(ring);
    f.nodes.push(ring);
    const R = rad => npBox(ox - rad, oy - rad, rad * 2, rad * 2, '50%');
    f.anims.push(npKf(ring, [Object.assign(R(29), { opacity: 1 }), Object.assign(R(far * .62), { opacity: .9, offset: .45 }), Object.assign(R(far), { opacity: 0, offset: .62 }), Object.assign(R(far), { opacity: 0 })], 'ring', { easing: 'cubic-bezier(.3,0,.2,1)' }));
    f.anims.push(npKf(card, [{ opacity: 0, transform: 'translateY(90px) scale(.92)' }, { opacity: 0, transform: 'translateY(90px) scale(.92)', offset: .22 }, { opacity: 1, transform: 'translateY(-8px) scale(1.01)', offset: .7 }, { opacity: 1, transform: 'none' }], 'card', { easing: 'cubic-bezier(.3,0,.3,1)' }));
    f.orbAnims = npOrbTurns(f.orb) ? [npKf(f.orb, [{ transform: 'translateX(-50%) rotate(0deg)' }, { transform: 'translateX(-50%) rotate(135deg)', offset: .5 }, { transform: 'translateX(-50%) rotate(135deg)' }], 'button', { easing: 'cubic-bezier(.3,0,.2,1)' })] : [];
    npFxStagger(f, card, .45);
  }
  function npEntrance(dlg, orb, O) {
    npFxClear();
    if (npFxReduced() || !orb || !(O && O.width > 0) || !dlg.animate) return;
    const card = dlg.querySelector('.hm-dlg-card');
    if (!card) return;
    dlg.style.animation = 'none'; card.style.animation = 'none';   // this entrance replaces the scrim's bloom and the card's pop
    const f = npFx = { anims: [], orbAnims: [], nodes: [], O: O, orb: orb, orbPaint: getComputedStyle(orb).backgroundImage };
    npFxC(f, dlg, card);
    f.timer = setTimeout(npFxLand, NP_FX_MS + 40);
  }
  /* Cancel, Escape and the backdrop all come here, and the card goes AT ONCE — his words: "when you press cancel it goes
     away straight away". The observer in init() ends the entrance and gives the + back. */
  function npDismiss() {
    const dlg = document.getElementById('hm-dialog');
    if (dlg && !dlg.classList.contains('hidden')) dlg.classList.add('hidden');
    if (dlg) FM.modalFocus(dlg, null);
  }

  /* ═══ #1255 K3: NEW PROJECT AS ONE SHORT SHEET, IN THE NEW LOOK (his pick, 1255-PICKS.md row 101, FINAL: "K3 is good.") ═══════
     Boards: create/K3-dark-phone, create/K-REC-light-phone, create/K-REC-dark-desk, create/K-REC-light-desk. ONLY while the look is
     on (lookOn()), built each time the dialog opens and taken away again whenever it is hidden (any route: Create, Cancel, the ×,
     Escape, the backdrop, Home closing) or the look goes off, so with the look off the dialog is today's to the element.
     ON A PHONE (up to 700 px) a sheet from the bottom: the handle; Cancel and the title in a 52 px head; the canvas's own shape (a
     72 x 96 preview on the chosen ground) beside the name and the Canvas line; the six aspect tiles in ONE row that scrolls sideways
     (the Custom tile keeps "Auto adjusts", his 15:28); then ONE line that folds size, rate and background ("Size, rate, background"
     over what is chosen) with Change; and at the foot the Simple or Full switch beside Create. ON A COMPUTER a 480 px dialog in the
     middle: the title and an × in a 60 px head, the same body, and at its foot the switch, Esc, Cancel and Create; Escape, Cancel and
     the × close it (Escape is today's own: dlgEsc). Change opens every option as today: Resolution and Frame rate as rows of buttons
     that set the same selects (so npUpdate and Create read them as before), Custom… for any other rate, and Background's swatches.
     It opens on 60 fps under the look (a project made with the look off keeps today's default, the rate he last used).
     NOTHING OF TODAY'S MOVES BUT THE TWO ROWS OF ASPECT TILES, which go into one scrolling row while the sheet is up and back after:
     the title, Cancel, Create and the Editor switch keep their places in the page, and tools/look/layout/home-create.css lays them
     out. Its words are fixed strings and the selects' own option names (textContent); nothing he typed goes in. */
  let np3 = null;   // the sheet's own parts while it is up: { card, rows, nodes, open, pvIn, chips, sum, sumV, sumCh, res, fps, fpsB }
  function np3Build() {
    const card = document.querySelector('#hm-dialog > .hm-dlg-card'), scroll = card && card.querySelector(':scope > .hm-dlg-scroll');
    const acts = card && card.querySelector(':scope > .hm-dlg-actions'), cancel = npEl('hm-cancel'), res = npEl('hm-new-res'), fsel = npEl('hm-new-fps');
    const rows = scroll ? Array.prototype.slice.call(scroll.querySelectorAll(':scope > .hm-aspects')) : [];
    const resRow = npEl('hm-new-res-row'), fRow = fsel && fsel.closest('.hm-fld');
    if (!card || !scroll || !acts || !cancel || !res || !fsel || !rows.length || !resRow || !fRow || fRow.parentNode !== scroll) return;
    const o = np3 = { card: card, rows: rows, nodes: [], open: false };
    const add = (n, parent, before) => { parent.insertBefore(n, before || null); o.nodes.push(n); return n; };
    const hide = n => { n.setAttribute('aria-hidden', 'true'); return n; };
    card.classList.add('np3');
    add(hide(el('span', 'np3-grab')), card, card.firstChild);                       // a phone's handle
    const x = el('button', 'np3-x'); x.type = 'button'; x.setAttribute('aria-label', 'Cancel');   // a computer's ×
    x.appendChild(hxSvg(['M7 7l10 10M17 7 7 17'], 'np3-ic'));
    x.addEventListener('click', npDismiss);
    add(x, card, scroll);
    const esc = hide(el('span', 'np3-esc')); esc.appendChild(el('kbd', null, 'Esc'));   // a computer's reminder that Escape closes it
    add(esc, acts, cancel);
    const pv = hide(el('span', 'np3-pv')); o.pvIn = pv.appendChild(el('i'));
    add(pv, scroll, scroll.firstChild);
    const chips = o.chips = el('div', 'np3-chips');
    chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Aspect ratio');
    add(chips, scroll, rows[0]);
    rows.forEach(r => chips.appendChild(r));
    const sum = o.sum = el('button', 'np3-sum'); sum.type = 'button'; sum.setAttribute('aria-expanded', 'false');
    const tx = el('span', 'np3-tx'); tx.appendChild(el('span', 'np3-k', 'Size, rate, background')); o.sumV = tx.appendChild(el('span', 'np3-v'));
    const ch = el('span', 'np3-ch'); o.sumCh = ch.appendChild(el('span', null, 'Change')); ch.appendChild(hxSvg(['M7 10l5 5 5-5'], 'np3-ic'));
    sum.append(tx, ch);
    sum.addEventListener('click', () => np3Fold(!o.open));
    add(sum, scroll, resRow);
    const pick = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change')); };   // the select's own change: npUpdate, as a pick there
    const segOf = (label, cls) => { const s = el('div', cls); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label); return s; };
    o.res = el('div', 'np3-row np3-res');
    o.res.appendChild(el('div', 'np3-fl', 'Resolution'));
    const rs = o.res.appendChild(segOf('Resolution', 'np3-seg'));
    Array.prototype.forEach.call(res.options, op => {
      const b = el('button'); b.type = 'button'; b.dataset.v = op.value;
      b.setAttribute('aria-label', op.textContent);   // its full name for a screen reader, whichever form the row draws
      b.appendChild(np3ResName(op.textContent));
      b.addEventListener('click', () => pick(res, op.value));
      rs.appendChild(b);
    });
    add(o.res, scroll, resRow);
    o.fps = el('div', 'np3-row np3-fps');
    const fl = o.fps.appendChild(el('div', 'np3-fl')); fl.appendChild(el('span', null, 'Frame rate')); o.fpsB = fl.appendChild(el('b'));
    const fr = o.fps.appendChild(el('div', 'np3-fpsrow')), fs = fr.appendChild(segOf('Frame rate', 'np3-seg'));
    Array.prototype.forEach.call(fsel.options, op => {
      const b = el('button', op.value === 'custom' ? 'np3-cus' : null, op.value === 'custom' ? op.textContent : op.value); b.type = 'button'; b.dataset.v = op.value;
      if (op.value !== 'custom') b.setAttribute('aria-label', op.textContent);
      b.addEventListener('click', () => pick(fsel, op.value));
      (op.value === 'custom' ? fr : fs).appendChild(b);
    });
    add(o.fps, scroll, fRow);
  }
  /* Resolution's name in pieces a narrow row can stack (the logger's ruling, 8 Dec): today's "1080p (FHD)" is the size, a space and
     its tier in brackets. home-create.css draws it as the one line it is, or, where the row has no room for that line with the
     chosen ring 4 px clear of it, as the size over its tier with the brackets put away. Only the option's own words, by textContent. */
  function np3ResName(t) {
    const m = /^(\S+)\s+\((.+)\)$/.exec(t), n = el('span', 'np3-rn');
    if (!m) { n.textContent = t; return n; }
    const tier = el('span', 'np3-rt');
    tier.append(el('span', 'np3-rp', '('), m[2], el('span', 'np3-rp', ')'));
    n.append(el('span', 'np3-rz', m[1]), ' ', tier);
    return n;
  }
  function np3Fold(open) {
    const o = np3;
    if (!o) return;
    o.open = !!open;
    o.card.classList.toggle('np3-open', o.open);
    o.sum.setAttribute('aria-expanded', o.open ? 'true' : 'false');
    o.sumCh.textContent = o.open ? 'Less' : 'Change';
  }
  function np3Off() {
    const o = np3;
    if (!o) return;
    np3 = null;
    const scroll = o.chips.parentNode;
    if (scroll) o.rows.forEach(r => scroll.insertBefore(r, o.chips));   // the tiles' two rows back where they were
    o.nodes.forEach(n => { if (n.parentNode) n.parentNode.removeChild(n); });
    o.card.classList.remove('np3', 'np3-open');
  }
  /* Background's name on the folded line: the swatch's own title (Black, White, Green screen, Transparent), else the colour he chose */
  function np3BgName() {
    const sw = Array.prototype.find.call(document.querySelectorAll('#hm-dialog .hm-bg-sw'), b => b.dataset.bg === npBg);
    return sw ? (sw.getAttribute('title') || '') : String(npBg).toUpperCase();
  }
  /* After every npUpdate: the preview's shape and ground, the folded line, and which button of each row is the chosen one */
  function npK3Sync() {
    const o = np3;
    if (!o) return;
    const s = npCompute(), res = npEl('hm-new-res'), fsel = npEl('hm-new-fps'), custom = npAspect === 'custom';
    const k = Math.min(56 / s.w, 78 / s.h);   // the canvas's shape inside 56 x 78, in the 72 x 96 frame
    o.pvIn.style.width = Math.max(2, Math.round(s.w * k)) + 'px';
    o.pvIn.style.height = Math.max(2, Math.round(s.h * k)) + 'px';
    o.pvIn.style.background = /^#[0-9a-f]{6}$/i.test(npBg) ? npBg : '';
    o.pvIn.classList.toggle('np3-none', npBg === 'none');
    const shown = sel => { const op = sel.options[sel.selectedIndex]; return op ? op.textContent : ''; };
    const rate = fsel.value === 'custom' ? npFps() + ' fps' : (shown(fsel) || npFps() + ' fps');
    o.sumV.textContent = [custom ? s.w + ' × ' + s.h : shown(res), rate, np3BgName()].join(' · ');
    o.fpsB.textContent = rate;
    o.res.classList.toggle('np3-hide', custom);   // Custom asks for a width and height instead, as today (#hm-new-custom-size)
    o.res.querySelectorAll('button[data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === res.value ? 'true' : 'false'));
    o.fps.querySelectorAll('button[data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === fsel.value ? 'true' : 'false'));
  }
  /* The dialog is up: the chosen tile scrolled into the row's view, clear of its fade (a phone's row is wider than the sheet) */
  function np3Reveal() {
    const o = np3, c = o && o.chips, a = c && c.querySelector('.hm-aspect.active');
    if (!a || c.scrollWidth <= c.clientWidth + 1) return;
    const room = c.clientWidth - 36;
    if (a.offsetLeft + a.offsetWidth > c.scrollLeft + room) c.scrollLeft = a.offsetLeft + a.offsetWidth - room;
    else if (a.offsetLeft < c.scrollLeft) c.scrollLeft = a.offsetLeft;
  }
  /* newProjectDialog, before its npUpdate: K3 under the look (and on 60 fps), today's dialog without it */
  function npK3Open(fsel, fnum) {
    np3Off();
    if (!lookOn()) return;
    fsel.value = String(NP_FPS); fnum.value = NP_FPS;
    np3Build();
    np3Fold(false);
  }
  /* init: whatever hides the dialog takes the sheet's parts away; the look going off while it is up does too */
  function npK3Wire() {
    const d = npEl('hm-dialog');
    if (!d) return;
    if (window.MutationObserver) new MutationObserver(() => {
      if (!np3) return;
      if (d.classList.contains('hidden')) np3Off(); else np3Reveal();
    }).observe(d, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('fm-look', () => { if (np3 && !lookOn()) np3Off(); });
  }

  /* queue 991 — THE SUGGESTED NAME GETS OUT OF HIS WAY. Ezra, 29 Sep: *"On mobile when naming a project you have to delete
     the text saying project 1 before you start typing - just make it auto delete that when you want to name ur project"*.
     On a phone the field is not auto-focused (the keyboard would push Create off screen — below), so his tap put the caret
     after "Project 1" and "Beach" became "Project 1Beach" (reproduced with a real tap at 390). A select-all on focus is the
     obvious answer and the riskier one for his phone: iOS Safari is known to place the caret from the tap AFTER the focus
     event, undoing a selection made there, and a selection it keeps comes with handles and a Cut/Copy/Paste bar (known
     behaviour, not measured here — there is no iPhone in this build). So instead: the moment the field is focused while
     it still holds the untouched suggestion, it empties, and the suggestion stays on show as the placeholder; typing
     starts a fresh name, leaving it empty (blur) puts "Project N" back, and Create uses "Project N" whenever it is left
     empty — so an untouched name still makes "Project N". The PC's own auto-focus keeps its select-all (the first key
     replaces it there already); a click or tap into the field while it still holds the suggestion empties it as well — a
     pointerdown listener, because a click into the field the PC has ALREADY focused fires no focus event (991 review). */
  let npDefaultName = '', npAutoFocus = false;
  function newProjectDialog() {
    const dlg = document.getElementById('hm-dialog');
    const orb = document.getElementById('hm-new');
    const orbRect = orb ? orb.getBoundingClientRect() : null;   // read BEFORE the card covers it (#947's ripple starts here)
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(NEWP_KEY)) || {}; } catch (e) {}
    npAspect = 'custom';   // his words, 25 Dec: "Custom should be the first option and default not the last": every time, whatever shape the last project had
    npBg = (saved.bg === 'none' || /^#[0-9a-f]{6}$/i.test(saved.bg || '')) ? saved.bg : '#000000';
    // set every control EVERY time (not just when remembered) — the dialog is reused, so a value
    // left behind by the previous open would silently become the next project's setting
    npEl('hm-new-res').value = String(saved.res || 1080);
    npEl('hm-new-w').value = saved.w || 1080;
    npEl('hm-new-h').value = saved.h || 1920;
    const fsel = npEl('hm-new-fps'), fnum = npEl('hm-new-fps-num');
    npFps60Once(saved);   /* queue 1258: a 30 every earlier version picked for him opens on 60, once */
    const wantFps = String(saved.fps || NP_FPS);
    let has = false;
    for (let i = 0; i < fsel.options.length; i++) if (fsel.options[i].value === wantFps) has = true;
    if (has) { fsel.value = wantFps; fnum.value = wantFps; }   // #1385 C1: Custom opens on the rate picked, as Canvas settings' does
    else { fsel.value = 'custom'; fnum.value = wantFps; }
    if (/^#[0-9a-f]{6}$/i.test(npBg)) npEl('hm-new-bg').value = npBg;
    const input = npEl('hm-new-name');
    /* queue 915 clause 9: COUNT WHAT HE CAN SEE, AND NEVER SUGGEST A NAME HE ALREADY HAS. list() includes
       the hidden element/template workspaces, so two of those made "Project 5" with two projects on screen;
       and a count is not a free name — delete "Project 2" of three and it offered "Project 3" again. */
    const mine = projectsInGridOrder();
    const taken = new Set(mine.map(p => String(p.name || '').trim().toLowerCase()));
    let nth = mine.length + 1;
    while (taken.has('project ' + nth)) nth++;
    input.value = 'Project ' + nth;
    npDefaultName = input.value;       // queue 991: what an empty name means, and what the empty field shows
    input.placeholder = npDefaultName;
    npK3Open(fsel, fnum);   // #1255 K3: under the new look, the short sheet on 60 fps; with it off, today's dialog as it was
    npUpdate();
    dlg.classList.remove('hidden');
    npEntrance(dlg, orb, orbRect);   // queue 947: the +'s own entrance, the ripple he picked
    npAutoFocus = true;
    try { FM.modalFocus(dlg, orb); } finally { npAutoFocus = false; }
    // Focus the name field on a real keyboard only. On a phone, auto-focus throws the software
    // keyboard up the instant the dialog opens and pushes Create/Cancel off the visual viewport
    // (measured: a 667pt screen leaves ~380pt, the card is ~550pt) — the name already has a sane
    // default, so tapping the field when you actually want to rename is the better trade.
    const hasKeyboard = !window.matchMedia || matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (hasKeyboard) setTimeout(() => { npAutoFocus = true; try { input.focus(); input.select(); } finally { npAutoFocus = false; } }, 30);
  }
  async function createFromDialog() {
    const dlg = npEl('hm-dialog');
    const name = (npEl('hm-new-name').value || '').trim() || npDefaultName || 'Untitled';   // queue 991: left empty = the suggestion
    const s = npCompute(), fps = npFps();
    try { localStorage.setItem(NEWP_KEY, JSON.stringify({ res: npEl('hm-new-res').value, fps: fps, bg: npBg, w: s.w, h: s.h })); } catch (e) {}
    dlg.classList.add('hidden');
    FM.modalFocus(dlg, null);
    if (!(await leaveOk())) return;   // #967 B3: New project is another project too — Stay leaves him on Home
    /* ⚠️ queue 690 (HUNT-a): A TILE IS A PROMISE. Only Custom says Auto adjusts (his words, #659); the other five
       name a shape and a size, and he picked one. The first clip or photo used to replace that size with the
       file's own for EVERY tile (FM.addMediaLayer), so a 16:9 project turned portrait the moment his phone clip
       landed and a 1080p one became 4K. `sizePicked` rides on the project so addMediaLayer can tell his choice
       from a size nobody chose; Custom leaves it off and keeps adjusting, as its label says. */
    /* 8 Nov (queue 980, sheet 2's pick 2A): …and it opens in the editor this device last switched to in the ⚙ cog (newEditor);
       the dialog itself looks and works as today. */
    const pid = await FM.projects.create({ name: name, width: s.w, height: s.h, fps: fps, background: npBg === 'none' ? null : npBg, sizePicked: npAspect !== 'custom', editor: newEditor() });
    if (!pid) return;   // queue 690: his open project could not be saved and he chose to stay — Home stays as it is
    FM.home.close({ push: true });   // same hand-off as tapping a card — every route from home into a project pushes
  }

  FM.home = {
    _draftCard: elementDraftCard,   // suite seam (queue 771): the card renderer itself, so a test can render one without owning a draft
    _emptyState: emptyState,        // suite seam (#1255): an empty state's renderer, so a test can read its drawn mark without emptying a tab
    init() {
      root = document.getElementById('home-screen');
      if (!root) return;
      grid = root.querySelector('.hm-grid');
      initOverpull();
      const sc = root.querySelector('.hm-scroll');
      if (sc) {
        let lastFade = -1;
        const syncFade = () => {
          const fade = Math.max(0, Math.min(32, Math.round(sc.scrollTop)));
          if (fade !== lastFade) { lastFade = fade; sc.style.setProperty('--hm-scroll-fade', fade + 'px'); }
        };
        sc.addEventListener('scroll', syncFade, { passive: true });
        syncFade();
      }
      root.querySelectorAll('.hm-tab').forEach(b => b.addEventListener('click', () => {
        const changed = tab !== b.dataset.tab;
        // keep select MODE across tabs, drop the SELECTION — see the note in render()
        if (changed) selected.clear();
        tab = b.dataset.tab; render();
        /* The tab itself reacts (queue 207: "adding a little animation to the button you press").
           Restarted the careful way — cancel any run in flight, then force layout on the BUTTON.
           `b` is a real HTMLElement so offsetWidth works here, unlike the <svg> that made the cog
           turn exactly once per page load (queue 255); the pattern is kept identical anyway so the
           next person copying it copies the version that works. */
        if (b.getAnimations) b.getAnimations().forEach(a => { try { a.cancel(); } catch (e) {} });
        b.classList.remove('hm-tab-pop');
        void b.offsetWidth;
        b.classList.add('hm-tab-pop');
        // …and the cards restage, but ONLY when the tab actually changed. Re-tapping the tab you are
        // already on should do nothing rather than replay the whole grid.
        if (changed) stampCards('restage');   // the short one — a tab change is not a first open (queue 504)
      }));
      document.getElementById('hm-new').addEventListener('click', newFromTab);   // per-tab: project / template / element
      // The visible Select entry is in each card's ⋯ menu. This hidden control keeps older
      // programmatic callers working while the selection bar supplies the visible exit.
      const top = root.querySelector('.hm-top');
      if (top && !document.getElementById('hm-select-btn')) {
        const sb = el('button', 'hm-select-btn', 'Select'); sb.id = 'hm-select-btn';
        sb.addEventListener('click', () => { if (selectMode) exitSelect(); else enterSelect(); });
        top.querySelector('.hm-top-actions').appendChild(sb);
      }
      // Settings is the left anchor; the wordmark and right actions are centred independently.
      if (top && !document.getElementById('hm-settings-btn')) {
        const cg = el('button', 'hm-search-btn', ''); cg.id = 'hm-settings-btn';
        cg.setAttribute('aria-label', 'Settings'); cg.title = 'Settings';
        cg.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';   // same mark as the editor's cog
        cg.addEventListener('click', () => { if (FM.cogTurn) FM.cogTurn(cg); if (FM.settings) (FM.settings.toggle || FM.settings.open)(); });   // queue 762: tap again to close; queue 946: it turns
        top.prepend(cg);
      }
      const profileBtn = document.getElementById('hm-profile-btn');
      if (profileBtn) profileBtn.addEventListener('click', openHomeProfileMenu);
      initHomePhoto();
      window.addEventListener('fm:profile-change', refreshHomeProfile);
      window.addEventListener('storage', e => { if (e.key === 'fm.profile') refreshHomeProfile(); });
      refreshHomeProfile();
      // re-sort / re-render when a setting that affects this screen changes
      if (FM.settings) FM.settings.onChange(() => { if (FM.home.isOpen()) render(); });
      /* #1255: …and when the new look goes on or off. Switched on, its stylesheet arrives AFTER the setting changed (index.html's
         new-look script puts html[data-ui] on at its load and says so with fm-look), so the render above still drew cards; this
         one draws the rows. Off, or a stylesheet that never arrived, gives the cards back the same way. */
      window.addEventListener('fm-look', () => { if (FM.home.isOpen()) render(); });
      /* #1255 H9a: the computer's panel comes and goes with the room for it (renderSide does nothing with the look off) */
      if (window.matchMedia) {
        const sideMq = matchMedia(SIDE_MQ), sideFit = () => { if (FM.home.isOpen()) renderSide(); };
        if (sideMq.addEventListener) sideMq.addEventListener('change', sideFit); else if (sideMq.addListener) sideMq.addListener(sideFit);
      }
      // The home ⋯ is GONE (v5.24). Its only two entries — Import project file and Shortcuts — moved
      // into the settings cog beside it, which is where app-level actions already live. Ezra: "Put the
      // options that show up in the three dots that are in the home menu specifically inside the menus
      // settings cog menu." Two front doors to the same cupboard, and the ⋯ was the emptier one.
      // search: magnifier → name/date bar over the list
      const sBtn = document.getElementById('hm-search-btn'), sInp = document.getElementById('hm-search-input');
      if (sBtn && sInp) {
        sBtn.addEventListener('click', () => toggleSearch());
        // debounced: render() rebuilds every card and re-reads each thumbnail from IndexedDB, so a
        // per-keystroke rebuild made a big library strobe its ▶ placeholders while typing
        let sTimer = null;
        sInp.addEventListener('input', () => {
          clearTimeout(sTimer);
          sTimer = setTimeout(() => { query = sInp.value.trim(); render(); }, 110);
        });
        sInp.addEventListener('keydown', e => {
          if (e.key === 'Escape') { e.preventDefault(); toggleSearch(false); }
          else if (e.key === 'Enter') { e.preventDefault(); sInp.blur(); }   // phones: close the keyboard, keep the results
        });
        /* #1255 H9a, under the new look on a computer only (from 701 px): the field in the bar opens with the / key it shows, and
           closes when he leaves it empty (a date chip fills it before the check, the clear button keeps the focus in it). */
        const pcSearch = () => lookOn() && FM.home.isOpen() && !!(window.matchMedia && matchMedia('(min-width: 701px)').matches);
        document.addEventListener('keydown', e => {
          if ((e.key !== '/' && e.key !== 'Escape') || e.ctrlKey || e.metaKey || e.altKey || !pcSearch()) return;
          const t = e.target, tag = t && t.tagName, bar = document.getElementById('hm-searchbar');
          if (!bar || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;   // the field's own Escape is above
          if (document.querySelector('#hm-dialog:not(.hidden), #hm-libnew:not(.hidden), #hm-reframe:not(.hidden), .tut-reader') || (FM.contextMenu && FM.contextMenu.isOpen && FM.contextMenu.isOpen()) || (FM.settings && FM.settings.isOpen && FM.settings.isOpen())) return;
          const open = !bar.classList.contains('hidden');
          if (e.key === '/' && !open) { e.preventDefault(); toggleSearch(true); }
          else if (e.key === 'Escape' && open && !selectMode) { e.preventDefault(); toggleSearch(false); }   // after a date chip took the focus
        });
        sInp.addEventListener('blur', () => setTimeout(() => {
          const bar = document.getElementById('hm-searchbar');
          if (pcSearch() && bar && !bar.classList.contains('hidden') && document.activeElement !== sInp && !sInp.value.trim()) toggleSearch(false);
        }, 160));
        const clr = document.getElementById('hm-search-clear');
        if (clr) clr.addEventListener('click', () => {
          sInp.value = ''; query = '';
          render(); sInp.focus();
        });
      }
      /* #1383 (7a): ESCAPE LEAVES SELECT, at any width, with the look on or off, as Cancel does. Not while a dialog, a menu,
         Settings or a lesson is up (each answers its own Escape; the look's confirm takes it on the window first), not from a
         field (the search field's Escape closes the search), and not when something has already answered it. */
      document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.defaultPrevented || !selectMode || !FM.home.isOpen()) return;
        const t = e.target, tag = t && t.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
        if (hxNow || document.querySelector('#hm-dialog:not(.hidden), #hm-libnew:not(.hidden), #hm-reframe:not(.hidden), .tut-reader') || (FM.contextMenu && FM.contextMenu.isOpen && FM.contextMenu.isOpen()) || (FM.settings && FM.settings.isOpen && FM.settings.isOpen())) return;
        e.preventDefault();
        exitSelect();
      });
      // modal manners for the (now much bigger) new-project dialog: Escape closes, so does a tap on
      // the backdrop — on a phone with the keyboard up, the buttons can be the hardest thing to reach
      dlgEsc = e => { const d = document.getElementById('hm-dialog'); if (e.key === 'Escape' && d && !d.classList.contains('hidden')) { e.preventDefault(); npDismiss(); } };   // queue 947: at once
      document.addEventListener('keydown', dlgEsc);
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && lnIsOpen()) { e.preventDefault(); lnClose(); } });   // #948: the + card, the same manners
      /* ⚠️ ON CLICK, NOT POINTERDOWN, and only when the press BEGAN on the backdrop — the rule js/ask.js and the canvas
         dialog (queue 690) already follow. Closing on the way down handed the rest of a phone tap to what was under the
         backdrop, because the click is hit-tested after the card has gone: the + sits right there, so a tap on the dimmed +
         shut the card and opened it again — and #947's ripple turns that + into an × that asks to be tapped (#974 review:
         real touch at 380 and 440, the × reopened the card with a new entrance every time). */
      let npDownOnScrim = false;
      document.getElementById('hm-dialog').addEventListener('pointerdown', e => { npDownOnScrim = !!(e.target && e.target.id === 'hm-dialog'); });
      document.getElementById('hm-dialog').addEventListener('click', e => {
        const began = npDownOnScrim; npDownOnScrim = false;
        if (began && e.target && e.target.id === 'hm-dialog') npDismiss();
      });
      /* queue 947: whatever hides the card (Create, Cancel, Escape, the backdrop, Home closing, a test) ends its entrance
         and gives the + back — see npFxClear. Watched, not called from each route, so no route can forget it. */
      if (window.MutationObserver) new MutationObserver(() => {
        const d = document.getElementById('hm-dialog');
        if (npFx && d && d.classList.contains('hidden')) npFxClear();
      }).observe(document.getElementById('hm-dialog'), { attributes: true, attributeFilter: ['class'] });
      npK3Wire();   // #1255 K3: the new look's sheet is taken away whenever the dialog is hidden
      // new-project dialog wiring
      const dlg = document.getElementById('hm-dialog');
      dlg.querySelectorAll('.hm-aspect').forEach(b => b.addEventListener('click', () => { npAspect = b.dataset.aspect; npUpdate(); }));
      dlg.querySelectorAll('.hm-bg-sw').forEach(b => b.addEventListener('click', () => {
        npBg = b.dataset.bg;
        if (/^#[0-9a-f]{6}$/i.test(npBg)) npEl('hm-new-bg').value = npBg;
        npUpdate();
      }));
      npEl('hm-new-bg').addEventListener('input', () => { npBg = npEl('hm-new-bg').value; npUpdate(); });
      npEl('hm-new-res').addEventListener('change', npUpdate);
      npEl('hm-new-fps').addEventListener('change', npUpdate);
      ['hm-new-w', 'hm-new-h', 'hm-new-fps-num'].forEach(id => { const inp = npEl(id); if (inp) inp.addEventListener('input', npUpdate); });
      // #1380 (3): when he leaves a box it says what the project will be made with (js/app.js boxSays), as Canvas settings' boxes do
      if (FM.boxSays) {
        ['hm-new-w', 'hm-new-h'].forEach(id => FM.boxSays(npEl(id), () => npClampDim(npEl(id).value)));
        FM.boxSays(npEl('hm-new-fps-num'), () => npClampFps(npEl('hm-new-fps-num').value));
      }
      npEl('hm-new-name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); createFromDialog(); } });
      // queue 991: the untouched suggestion empties when he goes to name the project, and comes back if he leaves it empty
      npEl('hm-new-name').addEventListener('focus', () => { const f = npEl('hm-new-name'); if (!npAutoFocus && npDefaultName && f.value === npDefaultName) f.value = ''; });
      npEl('hm-new-name').addEventListener('blur', () => { const f = npEl('hm-new-name'); if (npDefaultName && !f.value.trim()) f.value = npDefaultName; });
      /* …and a press INTO the field empties it too (991 review). On the PC the dialog focuses the field itself, so a click
         into it fires no focus event — the click only collapsed the select-all to a caret after "Project 1", and "Beach"
         became "Project 1Beach" (measured with a real mouse at 1280). The press lands before the caret is placed, so the
         caret goes into an empty field; on the phone it runs just ahead of the focus handler, which then finds it empty. */
      npEl('hm-new-name').addEventListener('pointerdown', () => { const f = npEl('hm-new-name'); if (npDefaultName && f.value === npDefaultName) f.value = ''; });
      dlg.querySelector('#hm-create').addEventListener('click', createFromDialog);
      dlg.querySelector('#hm-cancel').addEventListener('click', npDismiss);   // queue 947: Cancel closes it at once
      /* #948 fix 3: the editing bar's name follows the editor's name field as he types (all three: PC, phone, Studio).
         Read from the PROJECT after the field's own handler has run (a 0 ms timer): on PC the same field renames the
         selected LAYER when there is one, and that must not rename the bar. */
      document.addEventListener('input', e => {
        const t = e.target;
        if (t && (t.id === 'proj-name' || t.id === 'proj-name-m' || t.id === 'proj-name-s') && document.body.classList.contains('lib-edit')) {
          setTimeout(() => { if (FM.scene && FM.scene.project) libBarName(FM.scene.project.name); }, 0);
        }
      }, true);
      libEditSync();   // a boot that lands straight in the editor (a reload while editing one) says so too
    },
    open() {
      if (!root) return;
      refreshHomeProfile();
      endPush(false);   // coming back before the push finished: unwind it, and never leave the transform on #app
      if (FM.pause) FM.pause(); else FM.playing = false;   // silence playback under the overlay (#r4)
      if (FM.groupContext && FM.exitGroup) FM.exitGroup(true);   // home always shows the top-level project
      if (FM.viewport) FM.viewport.reset();   // closing a project resets the preview pan/zoom (view-only)
      /* AND END ANY SKETCH IN PROGRESS (queue 453, v11.23 — the half v11.22 missed).
       * v11.22 cleared the sketch when a project was OPENED, which fixed coming back. It did nothing
       * about LEAVING, and measured, leaving was the uglier half: with a freehand sketch running,
       * FM.home.open() left drawTool.active true and painted the drawing overlay (365x649) and its
       * toolbar (357x52) ON TOP OF THE HOME SCREEN — the project's drawing chrome over your project
       * list. Ezra's report opens with exactly this: "when you leave a project mid drawing".
       * This is the honest home for it: open() is already where closing a project unwinds playback,
       * group context and the viewport. The sketch is one more thing that must not outlive the
       * project, and it belongs beside them rather than only at the far end of the round trip. */
      if (FM.drawTool && FM.drawTool._stop) FM.drawTool._stop();
      /* METADATA NOW, PICTURE LATER (queue 128, the closing half). This used to be
       * `touchCurrent(true)` — a forced thumbnail capture — and startPop() is the LAST line of this
       * function, so every millisecond here is a millisecond in which the finger has lifted and
       * nothing on screen has moved. Measured at 6x CPU throttle: open() blocked for 81ms and **62ms
       * of it was this one call**. The card grid needs the metadata to render; it does not need the
       * new picture until you can see it, and the cards are sliding in. */
      FM.projects.touchCurrent(false, true);   // name/size/duration/layer count only — no capture
      /* ⚠️ COMING HOME IS WHAT SAVES AN ELEMENT EDIT (queue 505). This is the one funnel out of the
         editor, so it is where the workspace hands its layers back to the element it came from and
         then puts itself away. Read BEFORE the commit, because committing switches project.
         Deliberately not awaited: open() is animation-critical (the note above measures 62ms of it as
         a visible stall), and this does IndexedDB work. Same fire-and-re-render idiom as
         migrateThumbs two lines below. */
      const draftingElement = !!(FM.scene && FM.scene.project && FM.scene.project.ofElement);
      const draftingTemplate = !!(FM.scene && FM.scene.project && FM.scene.project.ofTemplate);   // queue 505 clause 4 — the template twin
      const startedNew = libNewKind();   // #948 fix 2: one the + card started saves itself, like an edit — read before, too
      const startedName = startedNew ? (String(FM.scene.project.name || '').trim() || 'it') : '';
      if (selectMode) { selectMode = false; selected.clear(); }
      // First open of the session only — this is the arrival, not a screen you keep re-entering.
      const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!introShown && !reduce) { introShown = true; armIntro(); }
      tab = 'projects';       // set BEFORE toggleSearch: clearing a live query re-renders, and doing that on a stale 'templates' tab built a grid we immediately throw away
      toggleSearch(false);    // Home always opens on the full library, never a stale filter
      // one-time: lift legacy inline thumbs out of the index into IDB, then re-render so cards refill
      if (FM.projects.migrateThumbs) FM.projects.migrateThumbs().then(() => { if (root && !root.classList.contains('hidden')) render(); });
      if (draftingElement && FM.elements && FM.elements.commitDraft) {
        /* ⚠️ AND LAND HIM BACK IN THE ELEMENTS TAB (queue 505). Ezra: "you delete it then leave the
           element, now you're still in the element section". Committing has to switch the open document
           to a real project — storage always has one — but that is plumbing, not where he should find
           himself. He came from Elements, he was editing an element, so that is the tab that should be
           in front when he gets back. It was dropping him on Projects. */
        /* queue 915 clause 2: AND SAY SO WHEN IT DID NOT SAVE — the template twin below always has. A
           refused write used to be reported as success (storage.js elements.updateFrom), so this silence
           was never reached; now that a failure really returns false, the only message left was a vague
           media toast. The draft is kept either way, and it lives under Elements, so that is where he lands. */
        FM.elements.commitDraft().then((ok) => {
          tab = 'elements';
          if (!ok && FM.toast) FM.toast('Could not save that edit back to the element. Your work is kept as a draft under Elements', 4600);
          if (root && !root.classList.contains('hidden')) render();
        }).catch(() => {});
      }
      if (draftingTemplate && FM.templates && FM.templates.commitDraft) {
        // Same funnel, same landing rule: he was editing a template, so Templates is where he gets back to.
        FM.templates.commitDraft().then((ok) => {
          tab = 'templates';                       // either way he lands where the template — or its kept draft — is
          if (!ok && FM.toast) FM.toast('Could not save that edit back to the template. Your work is kept as a draft under Templates', 4600);
          if (root && !root.classList.contains('hidden')) render();
        }).catch(() => {});
      }
      if (startedNew) {
        /* #948 fix 2: the list sent with the 948 sheet — "A new element is really a hidden project. It only becomes an element
           if you remember ⋯ → Save as element" — and the fix it named: "it saves itself as an element when you leave, the
           way editing an existing one already does". Same funnel, same landing rule, and it SAYS what happened. */
        const store = startedNew === 'element' ? FM.elements : FM.templates;
        const a = startedNew === 'element' ? 'an element' : 'a template', tabName = startedNew === 'element' ? 'Elements' : 'Templates';
        store.commitNew().then((res) => {
          if (!res) return;
          tab = startedNew === 'element' ? 'elements' : 'templates';
          if (FM.toast) {
            if (res === 'saved') FM.toast('Saved “' + startedName + '” as ' + a, 3200);
            else if (res === 'empty') FM.toast('Nothing was added, so no ' + startedNew + ' was made', 3200);
            else FM.toast('Could not save that as ' + a + '. Your work is kept as a draft under ' + tabName, 4600);
          }
          if (root && !root.classList.contains('hidden')) render();
        }).catch(() => {});
      }
      render();
      root.classList.remove('hidden');
      // Only RETURNING plays the pop. The first open of the session is the app arriving from the
      // splash, and sliding home in from the left there would look like it came back from somewhere
      // it has never been. hasOpened is its own flag rather than piggy-backing on introShown, which
      // never flips under reduced motion and would have made this fire on boot for exactly the people
      // who least want it.
      if (hasOpened) startPop();
      hasOpened = true;
      /* …and the picture, once the animation it was blocking is over. Deliberately after the pop
       * rather than one frame into it: the capture is 62ms at phone speed, which dropped inside a
       * running animation would be the stutter this is supposed to remove. The card keeps its previous
       * thumbnail for the length of the slide, which is a project you were looking at a moment ago. */
      captureThumbSoon();
      document.body.classList.add('home-open');
      // Remember which screen the user is on, so a refresh / force-update reload puts them back
      // there instead of always landing on the project browser (the boot path reads this).
      try { localStorage.setItem('fm.view', 'home'); } catch (e) {}
    },
    // close({ push, lead }) plays the home → project push (see the block at the top of this file).
    // Called with nothing, it is byte-for-byte the close it has always been: the overlay is hidden on
    // this line, which several callers depend on.
    close(opts) {
      if (!root) return;
      // Keyboard activation of a card has no outside pointerdown to dismiss its ⋯ menu.
      // The menu lives under body, so hiding Home alone leaves it over the editor.
      if (FM.contextMenu && FM.contextMenu.hide) FM.contextMenu.hide();
      const push = !!(opts && opts.push) && !root.classList.contains('hidden');
      document.getElementById('hm-dialog').classList.add('hidden');
      FM.modalFocus(document.getElementById('hm-dialog'), null);
      lnClose(true);   // #948: the + card is Home's too — it must not ride into the editor
      rfClose();       // #1243 G5: so is the reframe sheet — leaving Home is a Cancel
      document.body.classList.remove('home-open');
      if (push) {
        // `closing` makes isOpen() report false for the length of the push, so nothing downstream can
        // tell an animating close from a finished one and try to close it a second time. Assigned
        // AFTER the call: startPush may unwind a push already in flight, and that resets the flag.
        closing = startPush(opts.lead, !!(opts && opts.wait));
      } else {
        endPush(false);
        root.classList.add('hidden');
      }
      /* THE OTHER HALF OF queue 385 — put back what leaving released.
       * close() is the ONE funnel back into the editor: every card tap, every template, every route
       * ends here, and openProject only calls projects.open() when the id actually CHANGES
       * (`needsLoad`), so returning to the project you just left never reloads anything. Hydrating
       * here rather than there is what makes that path work.
       * `onlyMissing` makes it a no-op in every other case — after a real load every layer already has
       * its record — so this costs one skipped loop on the common path. */
      /* #508: …unless he goes into ANOTHER project and the editor is parked for it (`wait`, and the slide did start). What is in the editor is then the project he is leaving: its photos and clips were read
         and decoded once more, and it was drawn whole, only to be let go again a moment later, while the new one was waiting for its turn. Taken back, Home stands here again and they stay let go. */
      const onward = push && closing && !!(opts && opts.wait);
      if (!onward) mediaBack();
      if (!onward && FM.requestRender) FM.requestRender();
      libEditSync();   // #948 fix 3: a template or element workspace says so, and has no Export
      try { localStorage.setItem('fm.view', 'editor'); } catch (e) {}   // in the editor now — reloads return here
      /* #967: a project he shared, kept behind Home at a cold launch, starts sharing again when he goes INTO it — not
         while Home is on screen (collab-ui.js resumeOpen). A no-op with Labs off, or with nothing kept. */
      if (FM.collab && FM.collab.ui && FM.collab.ui.afterHomeClose) { try { FM.collab.ui.afterHomeClose(); } catch (e) {} }
      if (FM.storage && FM.storage.sayLost && !(opts && opts.wait)) FM.storage.sayLost();   // #1233: a project whose last change was not kept says so inside it, not over Home. `wait`: he goes into another one, which says its own once it is open
    },
    // Phase 2 of the two-phase push (queue 128) — see armPushIn. Returns false when there was no
    // phase 1 to complete, so a caller can fall back to the ordinary one-shot close.
    armPushIn() { return armPushIn(); },
    abortPush() { abortPush(); },
    // Whether a push would actually run for this close. openProject needs to know BEFORE it starts,
    // because the two-phase split is only correct when the push is going to play: on desktop close()
    // hides home instantly, and splitting that would show the previous project for the whole load.
    pushWillRun() { return pushAllowed(); },
    isOpen() { return !!root && !root.classList.contains('hidden') && !closing; },
    /* queue 915 clause 4: Settings → Restore has called `FM.home.refresh` since the day it was written,
       behind an `&& FM.home.refresh` that quietly made it a no-op — this method did not exist. So "Restored
       2 projects" appeared over a grid that did not change, and the natural next move, restoring again,
       ADDS everything a second time. Re-render only while Home is on screen; a hidden grid is rebuilt on open. */
    refresh() { if (root && !root.classList.contains('hidden')) render(); },
    _splashIsUp: splashIsUp,   // exposed for the regression test — see armIntro
    _armIntro: armIntro,   // the same, for #1223's test of when the entrance starts
    /* The card-tap path itself, as a seam. "Save project file…" reaches it with keepOpen, which is the
       one route that leaves home OPEN and then serializes FM.media — so the media release (queue 385)
       has to be driven through THIS, not through close(), to prove that path is safe. */
    _openProject: openProject,
    _named: named,   // suite seam (#1029)
    _waits: WAIT,              // ditto: the suite shortens WAIT.stuck rather than sleeping 8s for it
    // The phone gate, as a swappable function rather than an inline matchMedia. The suite asserts the
    // REAL one is false in its own 900px frame (that IS the desktop case) and then swaps in a stub to
    // drive the push behaviour itself — otherwise every push assertion would be dead code in a runner
    // that can never be 700px wide, which is exactly the "a test that cannot run is not a test" trap.
    get _pushAllowed() { return pushAllowed; },
    set _pushAllowed(fn) { pushAllowed = fn; },
    // The grain field's shape, for the suite — see STATIC_PX (queue 157).
    _grain: { tile: STATIC_PX, tiles: STATIC_TILES },
  };
  FM.home._render = function (which) { if (which) tab = which; render(); };   // queue 828 suite seam: the render is where the pruning lives
  /* #948 fix 4: a template or element file just added lands him on its tab — only while Home is on screen (Home opens on
     Projects every time, so a tab set behind the editor would mean nothing). */
  FM.home.showTab = function (which) {
    if (which !== 'projects' && which !== 'templates' && which !== 'elements' && which !== 'tutorials') return;
    if (!root || root.classList.contains('hidden')) return;
    if (tab !== which) selected.clear();
    tab = which;
    render();
  };
  FM.home.refreshProfilePhoto = loadHomePhoto;
  // #1243 G5 suite seam: the open reframe sheet's frame and the circle's diameter, or null when it is shut
  FM.home._reframe = function () { return rf ? { cx: rf.f.cx, cy: rf.f.cy, s: rf.f.s, D: rfGeom().D, W: rf.W, H: rf.H } : null; };
  FM.home.templateFileMessage = templateFileMessage;
  FM.home._selectionState = selectionState;   // queue 828
  FM.home._setSelection = setSelectionForTest;   // queue 828
  /* #1255 suite seams: a project's card from a made-up record (a row under the new look, today's card without it), and a pin set
     or cleared for one project id (returns whether it is pinned now), so a test can draw a pinned row and put the pin back */
  FM.home._projectCard = projectCard;
  FM.home._pin = function (id, on, t) { t = t || 'projects'; if (isPinned(t, id) !== !!on) togglePin(t, id); return isPinned(t, id); };
  // …and a template's, an element's and a draft's card the same way (HT2, HE2: a poster and a tile under the look)
  FM.home._templateCard = templateCard;
  FM.home._elementCard = elementCard;
  FM.home._draftCard = elementDraftCard;

})(window.FM);
