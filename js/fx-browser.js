/* FreeMotion — full-screen Add-Effect browser ([the reference app] style): search · auto-scrolling featured
 * carousel · Recents grid that PULLS DOWN to the favourites browser + star-to-favourite · category banners that open
 * a per-category effect list. Adds exactly ONE effect per tap (the single add path). Reads FM.fxRegistry. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* THE SHEET GEOMETRY, shared (queue 277 built it, queue 300 made it shared).
   *
   * Ezra: "the menu won't cover the whole screen the menu will only go up until where the canvas is",
   * then, correcting himself in the same message, "it covers the play buttons and all of that so it
   * goes right up to the canvas". So the top edge is the bottom of the CANVAS, MEASURED — the canvas
   * box depends on the project's aspect, so a hard-coded height would be wrong for most projects.
   *
   * WHY IT LIVES HERE RATHER THAN INSIDE ONE BROWSER'S open(). It was written inline in
   * FM.fxBrowser.open, so the AUDIO browser — a sibling overlay with the same markup and the same
   * class names — never got it, and kept covering the whole screen for three weeks after the visual
   * one stopped. That is queue 300 in one sentence. A second copy would fix today and drift tomorrow
   * (there is a third overlay, #el-browser, built the same way); one function that every browser calls
   * cannot drift. FM.fxSheet is the seam the suite holds both browsers against.
   *
   * AND ON PC TOO, SINCE QUEUE 303. His words: *"on PC I want to make it so when you add an effect …
   * the same sort of thing happens on mobile that happens on PC … basically it'll cover everything on
   * the bottom except for the canvas so you can still see it and you can tap to selecting all that
   * stuff and it will just playback basically just the layout that you have selected"*. That is this
   * function's geometry plus the multi-select and the preview loop, all three of which were gated on
   * one `max-width: 700px` test — the class is what every one of them keys off, so removing the width
   * check hands PC the whole phone behaviour rather than a look-alike. The desktop dialog it replaces
   * is still there for the ELEMENTS browser, which he has not asked about.
   *
   * Returns whether the sheet is on, because both callers branch on it.
   */
  /* ⚠️ THE PIN HAS TO BE RE-MEASURED, NOT JUST SET ONCE (queue 528). Ezra: *"Effects menu could pop up
     slightly higher to remove this slight gap"*.
     `--fxb-top` is the canvas's measured bottom, so at the moment of opening it is exact — MEASURED at
     380px and at his own 440px, on 1:1, 9:16, 16:9 and 4:5: the sheet sits 0.17-0.35px under the canvas,
     which is rounding and nothing else. That is why the first pass at this could not reproduce his gap.
     **It appears when the canvas MOVES after the sheet is already up**, because the pin was computed once
     in this function and never again. MEASURED: open the sheet on a 9:16 project, change the project to
     16:9, and the canvas bottom rises from 424.8 to 364.5 while the sheet stays at 425 — **a 60.5px gap**,
     exactly the strip he circled. A plain window `resize` did not fix it either, so a rotate, the
     keyboard appearing, or browser chrome collapsing all strand it the same way.
     So the placement is a function that can be re-run, and it is re-run whenever the canvas box changes.
     A ResizeObserver rather than a resize listener because the canvas also changes shape without the
     window doing anything — a project-size change is the case that produced the 60.5px above.
     No feedback loop: this writes the SHEET's top, never the canvas's box.
     Applied in `FM.fxSheet`, which queue 300 made the one function every browser calls — so the visual
     browser, the audio browser and #el-browser all get it and cannot drift apart. */
  function placeSheet(root) {
    if (!root) return;
      /* #1255 B4r: under the new look on a computer the browser is the full-height LEFT panel (see b4r below). Its place is
         the stylesheet's (tools/look/layout/effects.css), so nothing is measured here. The docked class stays on, so every
         internal sized for a panel on a computer (queue 397 and 481: the toggle in the header, the cards) stays as it is.
         A window narrowed to a phone, or the look turned off, gives the panel up here and falls through to today's places.
         S71l (#1289): AND ONE WIDENED AGAIN GIVES IT BACK. Nothing did, so the browser came back to a computer's width in today's dock, over the
         settings it had stood beside, until it was closed and opened. An audio category has its wider page again with it (#1274). */
      if (b4rWanted() && root.classList.contains('fxb-sheet') && !root.classList.contains('fxb-b4r') && !root.classList.contains('hidden')) {
        b4r(root, true);
        if (root.id === 'afx-browser' && root.querySelector(':scope > .fxb-catview')) b4rWide(true);
      }
      if (root.classList.contains('fxb-b4r')) {
        if (b4rWanted()) {
          root.classList.add('fxb-in-inspector');
          root.style.setProperty('--fxb-top', '0px'); root.style.setProperty('--fxb-bottom', '0px');
          ['--fxb-left', '--fxb-right'].forEach(k => root.style.removeProperty(k));
          return;
        }
        b4r(root, false);
      }
      /* ON A DESKTOP IT LIVES IN THE INSPECTOR (queue 397). Ezra: "Make the effects browser on pc only show
         in the inspector." The phone keeps its full-bleed sheet — that is queue 277's design and his.
         The overlay is NOT reparented into the panel: it is `position: fixed`, so publishing the panel's
         rect as four variables puts it exactly over that column while every internal — the sheet class,
         the commit bar, the pager, the preview loop — keeps working unchanged. Reparenting would have
         moved it inside a scrolling container and broken all four.
         Guarded on a real width: a collapsed or hidden inspector would otherwise pin the browser into a
         zero-width strip, which is a worse bug than the one being fixed. Falls back to the canvas-bottom
         sheet whenever the panel is not there to sit in. */
      const wide = !window.matchMedia || window.matchMedia('(min-width: 701px)').matches;
      const insp = wide ? document.getElementById('inspector-panel') : null;
      const ir = insp ? insp.getBoundingClientRect() : null;
      if (ir && ir.width > 200 && ir.height > 120) {
        root.style.setProperty('--fxb-top', Math.round(ir.top) + 'px');
        root.style.setProperty('--fxb-left', Math.round(ir.left) + 'px');
        root.style.setProperty('--fxb-right', Math.round(window.innerWidth - ir.right) + 'px');
        root.style.setProperty('--fxb-bottom', Math.round(window.innerHeight - ir.bottom) + 'px');
        root.classList.add('fxb-in-inspector');
      } else {
        root.classList.remove('fxb-in-inspector');
        ['--fxb-left', '--fxb-right'].forEach(k => root.style.removeProperty(k));
        /* ⚠️ queue 814: THE ON-SCREEN KEYBOARD SHRINKS THE VISUAL VIEWPORT, NOT window.innerHeight. This
           branch was re-run on every visualViewport resize — the wiring was there — and then recomputed
           only the sheet's TOP from the canvas, which the keyboard does not move. So the whole lower half
           of the sheet, the Add bar included, sat behind the keyboard the moment he typed in the search
           box, and nothing on screen said why. The bottom is now lifted by however much of the window the
           keyboard is covering, and it goes back to 0 when it closes. */
        root.style.setProperty('--fxb-bottom', (FM.kbInset ? FM.kbInset() : 0) + 'px');
        /* #1243 F10 — REVERSES QUEUE 277/528's "right up to the canvas". His words: "the visual menu… will open up to
           wherever… the bottom of the canvas is… I hate it… it covers the entire… bottom area… covering that row [the
           switch / play / jump / undo row] is where… the visual menu should stop… And the filters menu the same."
           So on a phone the sheet's top is THE SHEET LINE, FM.mobile.sheetLine(): the stage's bottom edge, which is the
           top of the transport row (#transport). It covers that row and never climbs into the letterbox under a wide
           canvas, whatever the project's aspect. The one line every phone panel uses (#1243 R rule 3), read, not forked.
           The canvas bottom is only the fallback for a page with no stage to measure. */
        const line = FM.mobile && FM.mobile.sheetLine ? FM.mobile.sheetLine() : 0;
        const cv = document.getElementById('preview');
        const top = line > 0 ? line : (cv ? Math.floor(cv.getBoundingClientRect().bottom) : 0);
        root.style.setProperty('--fxb-top', Math.max(0, top) + 'px');
      }
  }

  /* ═══ #1255 B4r: THE EFFECTS BROWSER ON A COMPUTER UNDER THE NEW LOOK (1255-PICKS.md 3.5, his final pick; rule 28) ═══════
   * His words: "b4 for pc is good" (21 Nov), then "I think I'm fine with it being forced to open up fully, and then it just
   * like pushing the canvas to be smaller. As long as that doesn't cause any bugs, just fix it." (23 Nov). The boards
   * (browser/B4r-{dark,light}-desk) draw a full-height LEFT panel, 460 px of a 1440 x 900 screen, opened fully with no drag,
   * left by Esc and by its close button, with the stage and the band beside it.
   * HOW. The look on and a computer's width (701 px and up): FM.fxSheet puts `fxb-b4r` on the browser and `fxb-b4r-open` on
   * the body, and tools/look/layout/effects.css moves #app right by the panel's width and folds the inspector's column to
   * nothing, the way drawing mode folds it (the browser covered that column anyway: queue 397 docked it there). Then, IN THE
   * SAME TASK, before a frame is painted: the canvas is re-fit for its new box (FM.resizeCanvas: the backing store and the
   * crop), the selection box and the knob re-placed (FM.canvasEdit.stageResized) and the timeline rebuilt for its new lane.
   * That is the "one step": the window's own path is debounced (120 ms for the canvas, 150 ms for the timeline), and a frame
   * of the old canvas in the new box is exactly where a tap lands somewhere else. Closing is the same step backwards, and
   * what a re-fit can move but must not (the timeline's zoom and vertical scroll, the viewport's zoom and pan) is taken
   * when the panel opens and put back after the close has put the playhead back (a microtask: close() parks the playhead
   * after this runs). Only what the PANEL moved: a value he changed himself while it was up (a wheel over the timeline or
   * the canvas reaches them, and is no tap-away) is read off the difference between the panel's own re-fit and the moment
   * it closes, and is his to keep. With the look off, or on a phone, none of this runs and the browser is exactly today's. */
  const b4rRoots = new Set();
  let _b4rSnap = null;
  const B4R_SAME = {
    zoom: function (a, b) { return a == null || b == null || Math.abs(a - b) <= 1e-6; },
    top: function (a, b) { return Math.abs(a - b) <= 0.5; },
    vp: function (a, b) { return !a || !b || (a.x === b.x && a.y === b.y && a.scale === b.scale); },
  };
  // what he changed while the panel was up becomes the value to come back to
  function b4rAdoptHis(s) {
    if (!s || !s.open || !s.close) return;
    Object.keys(B4R_SAME).forEach(k => { if (!B4R_SAME[k](s.open[k], s.close[k])) s[k] = s.close[k]; });
    s.open = s.close = null;
  }
  function b4rWanted() {
    const look = (FM.newLook && FM.newLook.on) ? FM.newLook.on() : (document.documentElement.getAttribute('data-ui') || '');
    if (look !== 'cutline' && look !== 'light') return false;
    if (window.matchMedia && !window.matchMedia('(min-width: 701px)').matches) return false;
    return !!(document.getElementById('app') && document.getElementById('preview'));
  }
  function b4rTake() {
    const tl = document.getElementById('timeline'), vp = FM.viewport;
    return {
      zoom: (FM.timeline && FM.timeline.getZoom) ? FM.timeline.getZoom() : null,
      top: tl ? tl.scrollTop : 0,
      vp: vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null,
    };
  }
  function b4rRefit() {
    /* S71l (#1289): THE ROW IS MEASURED WHERE IT STANDS NOW. Play is centred on the screen by the panel's left edge (styles.css), which only the
       timeline's rebuild below writes: by the edge it had before this step, the row dropped its band as the browser closed and took it back a
       frame later, and the canvas jumped 40 px with it */
    const tp = document.getElementById('timeline-panel');
    if (tp) document.documentElement.style.setProperty('--tl-panel-left', tp.getBoundingClientRect().left + 'px');
    try { if (FM.pcTransportRoom) FM.pcTransportRoom(); } catch (e) {}   // first: the row's band (#801/#970) moves the stage's foot
    try { if (FM.resizeCanvas) FM.resizeCanvas(); } catch (e) {}
    try { if (FM.canvasEdit && FM.canvasEdit.stageResized) FM.canvasEdit.stageResized(); } catch (e) {}
    try { if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild(); } catch (e) {}
    try { if (FM.fitBarsTogether) FM.fitBarsTogether(); } catch (e) {}
    try { if (FM.refreshPreviewScale) FM.refreshPreviewScale(); } catch (e) {}   // its fm-viewport event moves the overlays that listen for it
  }
  function b4rPutBack() {
    if (document.body.classList.contains('fxb-b4r-open')) return;   // opened again in between (Visual to Audio): its own close puts it back
    const s = _b4rSnap; _b4rSnap = null;
    if (!s) return;
    b4rAdoptHis(s);
    const now = b4rTake(), tl = document.getElementById('timeline'), vp = FM.viewport;
    try { if (!B4R_SAME.zoom(now.zoom, s.zoom) && FM.timeline && FM.timeline.setZoom) FM.timeline.setZoom(s.zoom); } catch (e) {}
    if (tl && !B4R_SAME.top(now.top, s.top)) tl.scrollTop = s.top;
    if (vp && s.vp && !B4R_SAME.vp(now.vp, s.vp)) { vp.x = s.vp.x; vp.y = s.vp.y; vp.scale = s.vp.scale; try { vp.apply(); } catch (e) {} }
  }
  /* #1255 MO1 ON A COMPUTER (row 156; menus simple4/menus/MO-REC-{dark,light}-desk): "PC: the panel slides in on the left and
     the picture slides right to stay centred", one 320 ms ease-out, replacing the cut. PLAYED OVER THE ONE STEP, never instead
     of it: the layout, the canvas's backing store and the timeline are final before the first frame of the slide, and the slide
     is two transforms (Web Animations, gone at their end), so nothing is laid out or re-fit frame by frame and a reading at any
     moment of it finds the re-fit exact. The panel and #main (the stage, half the panel's width: the picture's centre moves by
     half of what the stage lost on its left) only. The timeline band is never moved by a transform: it measures its own left
     for the centre line (timeline.js recomputePad), so it re-lays in the step. A tab switch (Visual to Audio closes one browser
     and opens the other in the same task) does not slide again; reduced motion or a hidden page get the step alone. */
  const B4R_SLIDE_MS = 320, B4R_EASE = 'cubic-bezier(.2,.8,.2,1)';
  let _b4rSlides = [], _b4rShutAt = -1e9;
  const b4rNow = () => (window.performance && performance.now) ? performance.now() : Date.now();
  function b4rSlideStop() { const s = _b4rSlides; _b4rSlides = []; s.forEach(a => { try { a.cancel(); } catch (e) {} }); }
  function b4rSlide(root, w0, r0) {
    b4rSlideStop();
    if (!root || !root.animate || document.hidden || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    if (b4rNow() - _b4rShutAt < 60) return;   // the other tab of the same panel, opened as this one closed
    const app = document.getElementById('app'), main = document.getElementById('main');
    /* #1255 S70 (the logger's round 3, the overshoot): the stage slides by the room it really lost, the margin now less the margin it
       had. Over the inspector's own full-height card (S70 B) #app already stood that card's width to the right, so the stage moves
       only by the difference; measured from nothing it slid by the browser's whole width and overshot by half the card.
       #1305: opened from the ADD card, a wide picture already stood right of that card's column (r0, its room: #1288), so its part is
       less by that much. The panel's own slide is the same. */
    const w = app ? (parseFloat(getComputedStyle(app).marginLeft) || 0) - (w0 || 0) : 0;
    if (!(w > 0)) return;
    const o = { duration: B4R_SLIDE_MS, easing: B4R_EASE };
    const a = root.animate([{ transform: 'translateX(-100%)' }, { transform: 'none' }], o);
    a.id = 'fxb-mo1-panel'; _b4rSlides.push(a);
    if (main && main.animate) { const b = main.animate([{ transform: 'translateX(' + (-(w - (r0 || 0)) / 2) + 'px)' }, { transform: 'none' }], o); b.id = 'fxb-mo1-stage'; _b4rSlides.push(b); }
    _b4rSlides.forEach(x => { x.finished.then(() => { _b4rSlides = _b4rSlides.filter(y => y !== x); }, () => {}); });
  }
  /* #1285 (hunt LOW): MO1 WHEN THE STAGE LOSES NO ROOM. The panel is never narrower than the shared column (tools/look/layout/effects.css),
     and from 701 to 937 px it is exactly that column, as wide as the inspector's full height card (S70 B: #app already stood that
     card's width to the right): opened over it there the stage loses nothing, and b4rSlide, which slides by the room the stage
     lost, plays nothing at all. The panel still slides in on the left on MO1's clock, and the stage's own part is the room it lost,
     none: a 0 px transform, so the two still run as one. Wider (938 px and up) b4rSlide plays and this does nothing. Called right
     after b4rSlide; it plays only when that played nothing for this reason, under the same conditions (a page on screen, motion
     allowed, not the other tab of the same panel). It never touches what b4rSlide plays. */
  function b4rSlideSame(root, w0) {
    const app = document.getElementById('app'), main = document.getElementById('main');
    const m1 = app ? parseFloat(getComputedStyle(app).marginLeft) || 0 : 0, w = app ? m1 - (w0 || 0) : 0;   // the room the stage lost, as b4rSlide reads it
    if (_b4rSlides.length || !root || !root.animate || document.hidden || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    if (b4rNow() - _b4rShutAt < 60) return;
    if (!(w0 > 0) || Math.abs(w) > 0.5) return;   // only over the card, at the card's own width
    const o = { duration: B4R_SLIDE_MS, easing: B4R_EASE };
    const a = root.animate([{ transform: 'translateX(-100%)' }, { transform: 'none' }], o);
    a.id = 'fxb-mo1-panel'; _b4rSlides.push(a);
    if (main && main.animate) { const b = main.animate([{ transform: 'translateX(0px)' }, { transform: 'none' }], o); b.id = 'fxb-mo1-stage'; _b4rSlides.push(b); }
    _b4rSlides.forEach(x => { x.finished.then(() => { _b4rSlides = _b4rSlides.filter(y => y !== x); }, () => {}); });
  }
  /* #1305: a wide picture's room beside the ADD card (js/addmenu.js, #1288) decided in the panel's own step, not a frame later */
  function b4rRoom() { try { if (FM.a2rRoom) FM.a2rRoom.now(); } catch (e) {} }
  function b4r(root, on) {
    const had = b4rRoots.size > 0;
    if (on) { b4rRoots.add(root); root.classList.add('fxb-b4r'); }
    else { b4rRoots.delete(root); root.classList.remove('fxb-b4r'); }
    const now = b4rRoots.size > 0;
    if (now === had) return;
    if (now) {
      if (!_b4rSnap) _b4rSnap = b4rTake();   // one still waiting to be put back is the true one: keep it…
      else b4rAdoptHis(_b4rSnap);            // …with whatever he changed under the browser that just closed
      const app = document.getElementById('app'), w0 = app ? (parseFloat(getComputedStyle(app).marginLeft) || 0) : 0;   // S70: the room #app had already given
      const vp = FM.viewport, keep = vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null;
      const d3 = desk3From();                // #1289: where the card and #app stood before the step
      const r0 = FM.a2rRoom ? FM.a2rRoom.room() : 0;   // #1305: the room a wide picture had beside the ADD card
      document.body.classList.add('fxb-b4r-open');
      desk3Class(desk3Wanted());             // #1289: an effect open in the card: the three columns, in the same step
      b4rRoom();                             // #1305: the panel has the column now, so the picture's room goes in this step
      b4rRefit();
      /* #1255 S70 (round 3): the pan and zoom are kept through the opening too, as through the inspector card's own move */
      if (vp && keep && (vp.x !== keep.x || vp.y !== keep.y || vp.scale !== keep.scale)) { vp.x = keep.x; vp.y = keep.y; vp.scale = keep.scale; try { vp.apply(); } catch (e) {} }
      _b4rSnap.open = b4rTake();             // what the panel itself made of them; anything else by the close is his
      b4rSlide(root, w0, r0);                // MO1, over the finished step
      b4rSlideSame(root, w0);                // #1285: and the panel's slide when the stage lost no room
      desk3Ride(d3, false, null);            // #1289: and the card to the middle column on the same clock
      desk3Watch(true);
    } else {
      b4rSlideStop();
      _b4rShutAt = b4rNow();
      if (_b4rSnap) _b4rSnap.close = b4rTake();
      const d3 = desk3From();                // #1289
      document.body.classList.remove('fxb-b4r-open');
      document.body.classList.remove('fxb-b4r-wide');   // #1274: an audio category's wider panel goes with the panel, in the same step
      desk3Class(false); desk3Watch(false);  // #1289: the three columns go with the panel, in the same step
      b4rRoom();                             // #1305: and the ADD card is back, with the picture's room beside it
      b4rRefit();
      desk3Ride(d3, true, null);             // #1289: the card back from the middle column and the stage by half the room, on MO1's clock
      Promise.resolve().then(b4rPutBack);
    }
  }
  /* #1274 MEQ2 AND MVO2 ON A COMPUTER (1255-PICKS rows 172 and 173, "PC with the category rail"; boards menus2/MEQ-REC-* and
     MVO-REC-*-desk): inside an audio category the panel is the boards' wider one, 540 of a 1440 x 900 screen with the category
     rail beside the grid, where the audio tab itself is 460 (MAU-REC). tools/look/layout/text-audio.css gives body.fxb-b4r-wide
     that width; this puts the class on and off in the panel's own one step: the class, then the re-fit, before a frame is
     painted. What he changed under the panel so far is kept as his FIRST, and the open reading is taken again after the
     re-fit, so the widening's own re-fit is never mistaken for his at the close. Closing the panel drops it (b4r above).
     THE WIDEN AND THE NARROW RIDE THE PANEL'S OWN SLIDE (the logger's review of #1274 phase 1: "nothing jumps"): b4rWideSlide
     plays MO1's two transforms over the finished step, from where the panel's right edge and the stage's middle were. */
  function b4rWide(on) {
    const want = !!on && b4rRoots.size > 0, body = document.body;
    if (body.classList.contains('fxb-b4r-wide') === want) return;
    const root = b4rRoots.size ? Array.from(b4rRoots)[0] : null, w0 = root ? root.getBoundingClientRect().width : 0;
    if (_b4rSnap) { _b4rSnap.close = b4rTake(); b4rAdoptHis(_b4rSnap); }
    body.classList.toggle('fxb-b4r-wide', want);
    b4rRefit();
    if (_b4rSnap) _b4rSnap.open = b4rTake();
    if (root) b4rWideSlide(root, root.getBoundingClientRect().width - w0);
  }
  /* MO1's slide, for a change of width (DW px, + wider): the panel from DW to the left of its place, so its right edge starts where
     it was, and #main from half of DW, so the picture's middle starts where it was, in the same 320 ms ease-out, gone at its end
     (FM.fxB4r.settle finishes it). The layout, the canvas's backing store and the timeline are final before its first frame, as
     on the open. Narrowing, the panel starts to the RIGHT of its place: what that uncovers at its left is painted in the panel's
     own surface for those frames (a shadow as wide as DW, no blur), so no gap shows. Reduced motion or a hidden page get the
     step alone. */
  function b4rWideSlide(root, dw) {
    b4rSlideStop();
    if (!root || !root.animate || !(Math.abs(dw) >= 0.5) || document.hidden || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const main = document.getElementById('main'), o = { duration: B4R_SLIDE_MS, easing: B4R_EASE };
    const from = { transform: 'translateX(' + (-dw) + 'px)' }, to = { transform: 'none' };
    if (dw < 0) { const bg = getComputedStyle(root).backgroundColor; from.boxShadow = dw + 'px 0px 0px 0px ' + bg; to.boxShadow = '0px 0px 0px 0px ' + bg; }
    const a = root.animate([from, to], o);
    a.id = 'fxb-wide-panel'; _b4rSlides.push(a);
    if (main && main.animate) { const b = main.animate([{ transform: 'translateX(' + (-dw / 2) + 'px)' }, { transform: 'none' }], o); b.id = 'fxb-wide-stage'; _b4rSlides.push(b); }
    _b4rSlides.forEach(x => { x.finished.then(() => { _b4rSlides = _b4rSlides.filter(y => y !== x); }, () => {}); });
  }
  FM.fxB4r = {
    wanted: b4rWanted,
    isOpen: function () { return b4rRoots.size > 0; },
    wide: b4rWide,   // #1274: true while an audio category is open on the panel, false when it closes (see b4rWide)
    /* #1255 MCE2 (row 145): a panel that is not one of the effects sheets (#el-browser) takes the same place and the same step */
    on: function (root) { if (root && b4rWanted()) { b4r(root, true); return true; } return false; },
    off: function (root) { if (root && b4rRoots.has(root)) b4r(root, false); },
    settle: function () { _b4rSlides.slice().forEach(a => { try { a.finish(); } catch (e) {} }); },   // suite seam: MO1's slide at its end
    _snap: function () { return _b4rSnap; },   // suite seam
  };

  /* ═══ #1289: M6r DESK'S THREE COLUMNS ON A COMPUTER (PICKS row 162; boards menu/M6r-{dark,light}-desk, M6r-dark-desk-1280) ═══
     Under the look on a computer at least 1180 px wide, while the visual effects browser is up as B4r's panel AND the Full
     editor's card (S70 B, body.insp-full-open) holds an open effect (js/inspector.js marks that row .fx-m6r-full), body.fxb-desk3
     is on and tools/look/layout/effects.css lays the board's three columns: the browser, the open effect's settings (the card
     itself, moved to the middle column) and the stage with the timeline at its foot. The class goes on and off ONLY in the
     panel's one step: with the panel itself (b4r above), or, while the panel is up, when the open effect opens or closes or the
     card goes (the inspector is watched only while the panel is up), or when the window crosses 1180 px. That step is b4rWide's:
     what he changed under the panel is his first, then the class, the refit (b4rRefit), his pan and zoom put back, the panel's
     reading taken again. Then MO1's clock (320 ms ease-out, transforms gone at their end; reduced motion or a hidden page: the
     step alone): the card from where it stood, the browser's right edge from where it was, the stage by half the room it lost
     or gained. The audio browser keeps today's panel over the card (its categories take the wider page). With the look off, on
     a phone, under 1180 px or in the Simple editor (which has no card) nothing here runs. */
  const DESK3_MIN = 1180;
  let _desk3Obs = null;
  /* S71l: THE WINDOW TOOK THE COLUMNS, made narrower than 1180 px while they were up. Made wider again they are back whatever the card shows by then, a
     setting's curve or its Filters too, as they would have stayed (desk3Wanted's last line). Forgotten once they are up, and when a browser closes. */
  let _desk3Narrow = false;
  function desk3Root() { let r = null; b4rRoots.forEach(x => { if (x.id === 'fx-browser') r = x; }); return r; }
  function desk3Fits() { return !window.matchMedia || window.matchMedia('(min-width: ' + DESK3_MIN + 'px)').matches; }
  function desk3Wanted() {
    if (!b4rWanted() || !desk3Fits()) return false;
    const b = document.body, insp = document.getElementById('inspector');
    if (!b.classList.contains('fxb-b4r-open') || !b.classList.contains('insp-full-open') || b.classList.contains('fxb-b4r-wide') || !desk3Root()) return false;
    if (insp && insp.querySelector('.fx-row.fx-open.fx-m6r-full:not(.mask-item)')) return true;
    /* S71f (the review): once they are up he works in the card, and what he goes to from the open effect (a setting's curve, the card's
       Filters or Audio, another section) is drawn there: without this the columns ended and the browser covered it. Only the effects'
       own list with nothing open in it ends them, or the card going */
    return (b.classList.contains('fxb-desk3') || _desk3Narrow) && !!(FM.inspector && FM.inspector.fxListOpen && !FM.inspector.fxListOpen());
  }
  /* what the step starts from: the card's box while it is drawn, the room #app had given, the browser panel's width */
  function desk3From() {
    const p = document.getElementById('inspector-panel'), app = document.getElementById('app'), r = p ? p.getBoundingClientRect() : null, root = desk3Root();
    return { on: document.body.classList.contains('fxb-desk3'), card: (r && r.width > 0 && r.height > 0) ? r : null,
      m: app ? (parseFloat(getComputedStyle(app).marginLeft) || 0) : 0, root: root, rw: root ? root.getBoundingClientRect().width : 0 };
  }
  function desk3Class(on) { document.body.classList.toggle('fxb-desk3', !!on); if (on) _desk3Narrow = false; }
  /* MO1's clock over the finished step. STAGE: #main by half the room #app's margin moved (the panel's own opening slide already
     moves it, so the opening passes false). ROOT: the browser's right edge from where it was, b4rWideSlide's way (narrowing, what
     its move uncovers at its left is painted in its own surface). The card slides from its old box; a card that was not drawn
     fades in; a card that goes is gone in the step, under the browser's panel. */
  function desk3Ride(d, stage, root) {
    const on = document.body.classList.contains('fxb-desk3');
    if (!d || (!on && !d.on) || document.hidden || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    if (on && b4rNow() - _b4rShutAt < 60) return;   // the other tab of the same panel, opened as this one closed: no second move
    const o = { duration: B4R_SLIDE_MS, easing: B4R_EASE }, p = document.getElementById('inspector-panel'), r1 = p ? p.getBoundingClientRect() : null;
    const add = (a, id) => { a.id = id; _b4rSlides.push(a); a.finished.then(() => { _b4rSlides = _b4rSlides.filter(y => y !== a); }, () => {}); };
    if (p && p.animate && r1 && r1.width > 0 && r1.height > 0) {
      if (d.card) {
        const dx = d.card.left - r1.left, dy = d.card.top - r1.top;
        if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) add(p.animate([{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'none' }], o), 'fxb-desk3-card');
      } else add(p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: B4R_SLIDE_MS, easing: 'ease-out' }), 'fxb-desk3-card');
    }
    if (root && root.animate && d.rw > 0) {
      const dw = root.getBoundingClientRect().width - d.rw;
      if (Math.abs(dw) >= 0.5) {
        const from = { transform: 'translateX(' + (-dw) + 'px)' }, to = { transform: 'none' };
        if (dw < 0) { const bg = getComputedStyle(root).backgroundColor; from.boxShadow = dw + 'px 0px 0px 0px ' + bg; to.boxShadow = '0px 0px 0px 0px ' + bg; }
        add(root.animate([from, to], o), 'fxb-desk3-browser');
      }
    }
    const app = document.getElementById('app'), main = document.getElementById('main');
    if (stage && app && main && main.animate) {
      const w = (parseFloat(getComputedStyle(app).marginLeft) || 0) - d.m;
      if (Math.abs(w) >= 0.5) add(main.animate([{ transform: 'translateX(' + (-w / 2) + 'px)' }, { transform: 'none' }], o), 'fxb-desk3-stage');
    }
  }
  /* while the panel is up: the open effect opening or closing, the card going, or the window crossing 1180 px decides again, in one step */
  function desk3Sync() {
    if (!b4rRoots.size) return;
    const want = desk3Wanted();
    if (want === document.body.classList.contains('fxb-desk3')) return;
    if (!want) _desk3Narrow = !desk3Fits();
    const d = desk3From(), vp = FM.viewport, keep = vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null;
    b4rSlideStop();
    if (_b4rSnap) { _b4rSnap.close = b4rTake(); b4rAdoptHis(_b4rSnap); }
    desk3Class(want);
    b4rRefit();
    if (vp && keep && (vp.x !== keep.x || vp.y !== keep.y || vp.scale !== keep.scale)) { vp.x = keep.x; vp.y = keep.y; vp.scale = keep.scale; try { vp.apply(); } catch (e) {} }
    if (_b4rSnap) _b4rSnap.open = b4rTake();
    desk3Ride(d, true, d.root);
  }
  /* S71f (the review): THE SETTINGS BESIDE THE BROWSER TAKE THE CLOCK BACK. They are live in the three columns and write at FM.time, which
     the browser's preview moves 24 times a second: one drag of a ruler on a setting with keyframes left a key at every frame the preview
     passed, over his own. So a press or a key in the card, or a wheel turn on one of its sliders, holds the preview first (holdLoop, below);
     heard before the settings' own hands (capture), and only while the columns are up.
     S71l: and so does a press on the rest of the editor that is no tap away (js/app.js): on the stage while the card's page works there, where a
     fill is dragged to its place (js/fill-drag.js), and the right press that opens a clip's menu, whose keyframes are pasted at the playhead. */
  const DESK3_HOLD = ['pointerdown', 'keydown', 'wheel'];
  function desk3Hold(e) {
    if (!document.body.classList.contains('fxb-desk3')) return;
    if (e.type === 'wheel' && !(e.target && e.target.closest && e.target.closest('[role="slider"], input'))) return;   // scrolling the card writes nothing
    holdLoop();
  }
  /* S71l (#1289): THE SETTINGS LET GO OF THE STAGE'S PREVIEW, AND WHAT IS PICKED HERE IS ON IT AGAIN. There is one preview (FM._fxPreview), and the card's
     Filters use it too: a look under the mouse, and every way off a page of the card, left it empty (js/inspector.js clearFilterPreview), so the
     numbers stayed on the tiles and the stage showed none of it. At rest, for the clock is his while he works in the card. */
  function desk3Preview() {
    if (FM._fxPreview || !_picked.length || !document.body.classList.contains('fxb-desk3')) return;
    const layer = liveLayer();
    if (!layer) return;
    FM._fxPreview = { id: layer.id, list: previewStack() };
    if (FM.requestRender) FM.requestRender();
  }
  /* S71l (#1289): THE CARD HAS TURNED TO ANOTHER LAYER (the right press on a clip chooses it), and the browser stayed on the one before: what was picked
     beside the new layer's settings landed on the old one. It leaves as on a tap away, so the picks land on the layer they were picked for. */
  function desk3Left() {
    const id = FM.scene && FM.scene.selectedId;
    return !!(_layer && id && id !== _layer.id && FM.layerById(FM.scene, _layer.id) && document.body.classList.contains('fxb-desk3') && FM.fxSheetExit && FM.fxSheetExit());
  }
  FM._fxPicksBack = desk3Preview;   // for the end of a look's preview, which rebuilds nothing (js/inspector.js restartFilterPreview)
  function desk3Watch(on) {
    if (_desk3Obs) { _desk3Obs.disconnect(); _desk3Obs = null; }
    const insp = document.getElementById('inspector'), card = document.getElementById('inspector-panel'), app = document.getElementById('app');
    if (card) DESK3_HOLD.forEach(t => { card.removeEventListener(t, desk3Hold, true); if (on) card.addEventListener(t, desk3Hold, { capture: true, passive: true }); });
    if (app) { app.removeEventListener('pointerdown', desk3Hold, true); if (on) app.addEventListener('pointerdown', desk3Hold, { capture: true, passive: true }); }
    if (!on || !insp || !window.MutationObserver) return;
    _desk3Obs = new MutationObserver(() => { if (desk3Left()) return; desk3Sync(); desk3Preview(); });
    _desk3Obs.observe(insp, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    _desk3Obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });   // the card itself coming or going (S70's fullSet runs after the build)
  }
  window.addEventListener('resize', desk3Sync);
  FM.fxB4r.desk3 = { wanted: desk3Wanted, on: function () { return document.body.classList.contains('fxb-desk3'); }, sync: desk3Sync, min: DESK3_MIN };   // suite seams for the 1289 tests

  // one watcher per root, torn down with the sheet — see the note above placeSheet
  function watchSheet(root) {
    unwatchSheet(root);
    const again = () => { if (root.classList.contains('fxb-sheet')) placeSheet(root); };
    const cv = document.getElementById('preview');
    if (cv && window.ResizeObserver) {
      const ro = new ResizeObserver(again);
      ro.observe(cv);
      /* #1243 F10: the sheet line is the stage's bottom, so the stage and the timeline panel are watched too — a band float
         or a resize moves the transport row without the canvas changing size. */
      ['stage', 'timeline-panel'].forEach(id => { const n = document.getElementById(id); if (n) ro.observe(n); });
      root._fxbRO = ro;
    }
    // …and the things a ResizeObserver on the canvas can miss: an orientation change or the visual
    // viewport moving under us. FM.screen.watch hands back one unsubscribe that cannot be missed.
    if (FM.screen && FM.screen.watch) root._fxbUnwatch = FM.screen.watch(again);
  }
  function unwatchSheet(root) {
    if (root._fxbRO) { try { root._fxbRO.disconnect(); } catch (e) {} root._fxbRO = null; }
    if (root._fxbUnwatch) { try { root._fxbUnwatch(); } catch (e) {} root._fxbUnwatch = null; }
  }

  /* queue 814: how much of the window something is covering from the bottom — the on-screen keyboard in
     practice. `window.innerHeight` does not change when it opens; the VISUAL viewport does. Exported so
     the suite can drive it: a real keyboard cannot be raised in a headless browser, and a test that can
     only run on his phone is a test nobody runs. */
  FM.kbInset = function () {
    const vv = window.visualViewport;
    if (!vv || !isFinite(vv.height)) return 0;
    return Math.max(0, Math.round(window.innerHeight - (vv.height + (vv.offsetTop || 0))));
  };
  const sheetRoots = new Set();   // every root currently in sheet mode (#fx-browser, #afx-browser)
  /* queue 805: the band's float moves the panel without resizing the canvas or the window, which are the
     only two things watchSheet listens for — so the drag calls this after every height write. */
  FM.fxSheetReplace = function () { sheetRoots.forEach(r => { if (r.classList.contains('fxb-sheet')) placeSheet(r); }); };
  /* ⚠️ queue 809/810: WHICH BROWSER IS OPEN — ASKED, NOT LISTED. Three places needed to know (the
     tap-away exit, the keyboard, Escape) and all three named `#fx-browser` literally, so the AUDIO
     browser got none of them: tapping away left it open over a layer it was no longer editing and the
     effect landed on the old one. Every browser goes through FM.fxSheet, so the set it already keeps is
     the honest register — a new one is covered the day it is written, which is the same reasoning as
     FM.overlayOwnsScreen's geometry test rather than a list of ids. */
  FM.fxSheetOpen = function () {
    let found = null;
    sheetRoots.forEach(r => { if (!r.classList.contains('hidden')) found = r; });
    return found;
  };
  /* And HOW to leave it: each browser hangs its own exit on its root when it builds, so the picks are
     applied exactly as its commit bar would (queue 389 — "a tap-away is an exit like any other")
     instead of a generic hide that skips its teardown. The fallback is the safety net for a browser
     that forgot to register one. */
  FM.fxSheetExit = function () {
    const r = FM.fxSheetOpen();
    if (!r) return false;
    if (typeof r._fxExit === 'function') r._fxExit();
    else { r.classList.add('hidden'); FM.fxSheet(r, false); }
    return true;
  };
  FM.fxSheet = function (root, on) {
    if (!root) return false;
    const sheet = on !== false;
    root.classList.toggle('fxb-sheet', sheet);
    if (sheet) { sheetRoots.add(root); if (b4rWanted()) b4r(root, true); placeSheet(root); watchSheet(root); }
    else {
      sheetRoots.delete(root);
      unwatchSheet(root);
      root.classList.remove('fxb-in-inspector');
      ['--fxb-top', '--fxb-left', '--fxb-right', '--fxb-bottom'].forEach(k => root.style.removeProperty(k));
      if (b4rRoots.has(root)) b4r(root, false);   // #1255 B4r: the canvas and the timeline back in the same step
      _desk3Narrow = false;                       // S71l (#1289): closed, whatever its window did before
    }
    return sheet;
  };
  FM._fxSheetPlace = placeSheet;   // suite seam: re-place without reopening

  const RECENTS_KEY = 'fm.fx.recents', FAV_KEY = 'fm.fx.fav', RECENTS_CAP = 8;   // PAGE_SIZE went with the sideways pager (queue 92); js/audio-fx-browser.js keeps its own
  // Two entries in this browser are NOT registry effects — Mask and Motion Blur (Object) are
  // pseudo-tiles that drive layer state directly. They still look like effects and sit in the same
  // grid, so they are favouritable like everything else; readList has to stop filtering them out.
  // (Declared here, populated after the tile builders exist — see PSEUDO_TILES.) (#62)
  let _into = null;   // the filter container an add is destined for, or null for the layer's own stack
  /* S71l (#1289): …AS THE LAYER HOLDS IT NOW. An undo puts new objects in the place of every layer's, and in the three columns he can undo with
     this browser up: the filter he pressed + Add effect in was then no longer found, and what he picked for it landed on the layer's own
     list. It is found again by what an undo leaves alone: what it is called, and which of the filters called that it was (_intoNth, read
     while it is still the layer's own; -1 for one that never was). Null when that filter is really gone, or when none asked. */
  let _intoNth = -1;
  function intoNow(layer) {
    if (!layer || !FM.isFxContainer(_into)) return null;
    const same = (layer.effects || []).filter(e => FM.isFxContainer(e) && e.fid === _into.fid && e.name === _into.name), at = same.indexOf(_into);
    if (at >= 0) { _intoNth = at; return _into; }
    if (same[_intoNth]) _into = same[_intoNth];
    return same[_intoNth] || null;
  }
  // `_objblur` LEFT this table at queue 335: Motion Blur (Object) is a real registry effect now, so it
  // gets an ordinary tile, an ordinary row and a place inside a Filter. Mask is still layer state and
  // still needs the pseudo machinery, which is why the machinery stays.
  const PSEUDO = { _mask: 'Mask' };
  /* Own keys only. This one is the sharpest of the family, because the ids it is keyed by come
   * straight out of localStorage ('fm.fx.recents' / 'fm.fx.fav') and PSEUDO_TILES is CALLED, not just
   * tested: a stored id of 'toString' passes knownId, survives readList, and tileForId then invokes
   * Object.prototype.toString and hands back the STRING '[object Undefined]' — which grid.appendChild
   * rejects with "parameter 1 is not of type 'Node'", taking the effects browser down on open. The
   * favourites list has a second route to the same place: favLabel returns the function itself and
   * the sort calls .localeCompare on it. */
  Object.setPrototypeOf(PSEUDO, null);
  function knownId(id) { return !!(PSEUDO[id] || FM.fxRegistry.get(id)); }
  /* `_objblur` → `objectblur` (queue 335). Favourites and recents are RAW ids in localStorage and
     knownId drops anything it does not recognise — with no error and nothing in the suite watching —
     so without this rename the one user who starred Motion Blur (Object) silently loses it. */
  const ID_ALIAS = { _objblur: 'objectblur' };
  Object.setPrototypeOf(ID_ALIAS, null);
  function readList(key) { try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a.map(id => ID_ALIAS[id] || id).filter(knownId) : []; } catch (e) { return []; } }
  function writeList(key, arr) { try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {} }
  /* 1176 leftover, bughunt6 #15's twin: the recents are written as they are STORED, the way the star now writes the
     favourites (readStored, below). Built on readList, adding one effect deleted every recent this build does not know, so a
     newer build's recents were gone after an older one was opened. What is DRAWN is still readList's. The cap counts what is
     stored, so the list stays the last 8 effects added on any build. */
  function pushRecent(id) { const a = readStored(RECENTS_KEY).filter(x => x !== id); a.unshift(id); writeList(RECENTS_KEY, a.slice(0, RECENTS_CAP)); }
  function isFav(id) { return readList(FAV_KEY).indexOf(id) >= 0; }
  /* bughunt6 #15: readList filters for SHOWING only. The star used to write readList's answer back, so starring anything
     deleted every favourite this build does not know (after a rollback, or an effect since retired): queue 721's class,
     fixed there for presets. The star now edits the list as it is stored: every string kept whatever it names (an old id
     renamed by ID_ALIAS), anything that is not a string dropped. What is DRAWN is still readList's, so a stored 'toString'
     still never reaches a tile. */
  function readStored(key) { try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a.filter(id => typeof id === 'string').map(id => ID_ALIAS[id] || id) : []; } catch (e) { return []; } }
  function toggleFav(id) { const a = readStored(FAV_KEY); const on = a.indexOf(id) < 0; writeList(FAV_KEY, on ? a.concat([id]) : a.filter(x => x !== id)); return on; }

  /* #1255 EM2: in the Full editor under the look a tile's star is the EM sheet's drawing, Favourite filled and Not a favourite drawn
     in its line (FM.ICON star, starOff); with the look off, or in Simple, it is today's typed star (FM._fullLook, js/inspector.js) */
  function emStar(star, on) {
    if (!(FM._fullLook && FM._fullLook() && FM.drawnIcon)) return;
    const d = FM.drawnIcon(on ? 'star' : 'starOff');
    if (!d) return;
    star.textContent = '';
    star.appendChild(d);
    star.setAttribute('data-em', on ? 'star' : 'starOff');
  }
  /* …and the Faves button: its caret is the sheet's caret, and its star the sheet's Favourite, the one star of the app (its own copy
     drew the points a little differently) */
  function emFaves(grab) {
    if (!(FM._fullLook && FM._fullLook() && FM.drawnIcon && FM.ICON)) return;
    const chev = grab.querySelector('.fxb-favmore-chev'), star = grab.querySelector('.fxb-favmore-star'), d = FM.drawnIcon('caret');
    if (chev && d) { chev.textContent = ''; chev.appendChild(d); chev.setAttribute('data-em', 'caret'); }
    if (star && FM.ICON.star) {
      star.innerHTML = FM.ICON.star;
      star.setAttribute('stroke', 'currentColor'); star.setAttribute('stroke-width', '1.6'); star.setAttribute('stroke-linejoin', 'round');
      star.setAttribute('data-em', 'star');
    }
  }
  /* …and the typed chevrons of a category page's Back and of its neighbours' names under the list: the sheet's back, and the same
     turned for next, drawn where they stand (FM.drawSignIn), each typed chevron kept for a screen reader only, so a name's words and
     its no-break space are what they were */
  function emArrows(btn) {
    if (!btn || !(FM._fullLook && FM._fullLook() && FM.drawSignIn)) return btn;
    FM.drawSignIn(btn, '‹', 'back', 'fm-ic-sign fxb-chev');
    FM.drawSignIn(btn, '›', 'next', 'fm-ic-sign fxb-chev');
    return btn;
  }
  /* …and the Faves page's sort direction on its chosen sort: the sheet's Sort order mark taken apart (the logger's call, 7 Dec), its
     down half while the order runs as the sort says and its up half once a second tap turns it round (FM.ICON sortDown, sortUp) */
  function emSort(span, inv) {
    if (!span || !(FM._fullLook && FM._fullLook() && FM.drawnIcon)) return;
    const name = inv ? 'sortUp' : 'sortDown', d = FM.drawnIcon(name);
    if (!d) return;
    span.textContent = '';
    span.appendChild(d);
    span.setAttribute('data-em', name);
  }
  // One star, used by every tile builder. It used to be inlined in tile() only, which is exactly why
  // the featured carousel, Mask and Motion Blur (Object) had no way to be favourited. (#62)
  function starFor(id, onStarChange) {
    const star = el('span', 'fxb-star' + (isFav(id) ? ' on' : '')); star.textContent = '★';
    star.title = 'Favourite';
    emStar(star, isFav(id));
    star.addEventListener('click', (e) => {
      e.stopPropagation();          // never let the star's tap also ADD the effect
      const on = toggleFav(id);
      star.classList.toggle('on', on);
      emStar(star, on);
      if (onStarChange) onStarChange();
    });
    return star;
  }

  let root, scrollEl, searchInput, _layer, autoTimer = 0, autoPauseUntil = 0, _searchDebounce = 0;

  // Category-gradient swatch + glyph (Phase 1) stays as the instant placeholder/fallback; a canvas
  // fades in over it once FM.fxThumbs live-renders the real effect on a mini scene (Phase 2).
  function thumb(reg) {
    const t = el('div', 'fxb-thumb'); t.dataset.cat = reg.category;
    t.appendChild(el('span', 'fxb-thumb-glyph', (reg.label || '?').slice(0, 1).toUpperCase()));
    const cv = el('canvas', 'fxb-thumb-cv');
    t.appendChild(cv);
    if (FM.fxThumbs) FM.fxThumbs.mount(cv, reg.type); // engine sizes backing store + adds .ready on first paint
    return t;
  }

  // The ONE add path — exactly one push, then close + refresh the inspector/timeline/canvas.
  // `preset` (optional) = an FM.effectPresets entry: same flow, but the instance carries the
  // preset's params with keyframes re-anchored at the playhead (or the clip start if the playhead
  // is outside the clip) — park the playhead on the beat, add "Beat Slam", the hit lands there.
  function addEffect(id, preset, quiet, seed) {
    // Re-resolve from the LIVE scene by id: the overlay caches _layer at open(), but a delete (Backspace)
    // or undo (Cmd+Z, which rebuilds layer objects) can orphan it — pushing into the detached object would
    // silently lose the effect (history.commit snapshots the live scene without it).
    const layer = (FM.scene && _layer) ? FM.scene.layers.find(l => l.id === _layer.id) : null;
    if (!layer) { FM.fxBrowser.close(); return; }
    let inst;
    if (preset && FM.effectPresets) {
      const st = layer.start || 0, du = layer.duration || 0;
      const ph = (!_held && typeof _anchorTime === 'number') ? _anchorTime : ((typeof FM.time === 'number') ? FM.time : st);   // queue 722: where he PARKED it, not where the loop is (S71l, #1289: with the loop held the playhead is his, so where it stands)
      const anchor = (ph >= st && ph < st + du - 0.01) ? ph : st;
      inst = FM.effectPresets.makeInstance(preset, anchor);
    } else if (seed) {
      /* The instance the PREVIEW was drawn with (queue 277 clause 9) — cloned, not adopted, so the
         layer never ends up holding an object the browser also has a reference to. */
      inst = JSON.parse(JSON.stringify(seed));
    } else {
      inst = FM.fxRegistry.makeInstance(id);
    }
    if (!inst || !FM.fxRegistry.supportsLayer(id, layer)) {
      const reg = FM.fxRegistry.get(id);
      let msg;
      if (layer.type === 'adjustment') msg = 'Adjustment layers only do colour, blur & pixel grades. Add this to the layer itself';
      else if (layer.type === 'camera' || layer.type === 'null') msg = 'Camera & controller layers have no pixels. Effects can’t apply to them';
      else msg = 'That effect needs ' + (reg && reg.appliesTo === 'text' ? 'a text layer' : 'a video or image layer');
      if (FM.toast) FM.toast(msg, 2000);
      return;
    }
    if (!layer.effects) layer.effects = [];
    // Into a filter, if one asked for it AND it is still in this layer's stack — an undo between
    // opening the browser and picking an effect can take the container with it (or put it there again as a new object: intoNow).
    const box = intoNow(layer);
    if (box && FM.isFxContainer(inst)) { if (FM.toast) FM.toast('A filter can’t hold another filter', 1800); return; }
    const dest = box ? box.effects : layer.effects;
    dest.forEach(e => { e._expanded = false; });          // accordion: the newcomer is the one open editor
    inst._expanded = true;                                    // land with the new effect's controls ready to tweak
    dest.push(inst);                      // <- exactly one entry
    /* If it provably cannot do anything to this layer, say so NOW (queue 180). This is the moment the
       confusion happens: you tap Saturation on white text, the picture does not change, and without
       this the app's only answer is silence. It still gets ADDED — the effect is not wrong, the layer
       has no colour yet, and deleting someone's choice for them would be the ruder half of being
       right. The inspector row carries the same sentence for when you come back later. */
    if (FM.fxDeadOnLayer && FM.toast) {
      const why = FM.fxDeadOnLayer(inst, layer, FM.time);
      if (why) FM.toast(why, 3600);
    }
    pushRecent(id);
    if (quiet) return true;               // batch commit (queue 277): close and land once, at the end
    FM.fxBrowser.close();
    // Land ON the new effect's controls. inst._expanded above only decides which row is open —
    // it does nothing if the inspector has meanwhile fallen back to the category grid, which is
    // what made adding an effect look like it just closed the layer.
    if (FM.inspector) {
      if (FM.inspector.openCategory) FM.inspector.openCategory('effects');
      else FM.inspector.refresh();
      // …and bring it into view: on a phone the new row is usually below the fold, so without this
      // you arrive at the right panel and still cannot see the controls you just added.
      requestAnimationFrame(() => {
        const open = document.querySelector('.fx-row.fx-open');
        if (open && open.scrollIntoView) open.scrollIntoView({ block: 'nearest' });
      });
    }
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.requestRender) FM.requestRender();
    if (FM.history) FM.history.commit();
    if (FM.toast) FM.toast('Added ' + (FM.fxRegistry.get(id).label) + (preset ? ': ' + preset.name : ''), 1100);
  }

  /* Tap anywhere empty to back out of a sub-view (Ezra, 2026-08-07). The ‹ Back button is a long
   * reach with one thumb, and once you are three categories deep it is the only way out. Any tap
   * that does not land on something interactive now backs out one level.
   *
   * It has to be a TAP, not a pointerdown: the category grid scrolls, and dismissing the list out
   * from under a drag would make the sheet feel broken. So arm on pointerdown over empty space, and
   * only fire on pointerup if the finger barely moved and did not linger. Every tile, preset row and
   * nav arrow is a <button>, so `closest('button')` is the whole interactive test. */
  const TAP_SLOP = 10, TAP_MS = 700;
  function tapOutToClose(view, closeView) {
    let x0 = 0, y0 = 0, t0 = 0, armed = false;
    view.addEventListener('pointerdown', (e) => {
      armed = !(e.target.closest && e.target.closest('button, a, input, textarea, select, label, canvas'));
      x0 = e.clientX; y0 = e.clientY; t0 = perfNow();
    });
    view.addEventListener('pointercancel', () => { armed = false; });
    view.addEventListener('pointerup', (e) => {
      if (!armed) return;
      armed = false;
      if (Math.abs(e.clientX - x0) > TAP_SLOP || Math.abs(e.clientY - y0) > TAP_SLOP) return;   // that was a scroll
      if (perfNow() - t0 > TAP_MS) return;                                                       // that was a hold
      closeView();
    });
  }

  // ---- long-press (or right-click) an effect → its preset sheet ----
  /* A hold is judged by the events' own time stamps, never by when the timer happens to run (#1267). On a busy page the 420 ms
     timer can run before the lift it should have lost to is handled: a quick tap then opened the presets sheet and its click was
     thrown away (v18.59's second ship: one real tap at the end of a long pass picked nothing). So the timer only says a hold may
     be due; the decision waits one more task, behind a lift already queued, and a lift decides by its own down-to-up time. */
  const LP_MS = 420, LP_SLOP = 10;
  const evTime = (e) => (e && e.timeStamp > 0 ? e.timeStamp : perfNow());
  function attachLongPress(elm, reg) {
    let timer = 0, x0 = 0, y0 = 0, t0 = 0, down = false;
    const clear = () => { if (timer) { clearTimeout(timer); timer = 0; } };
    const end = () => { clear(); down = false; };
    const fire = () => {
      end(); elm._lpFired = true;
      if (navigator.vibrate) { try { navigator.vibrate(10); } catch (_) {} }
      openPresets(reg);
    };
    elm.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('.fxb-star')) return;   // holding the ★ must not also open the preset sheet (#62)
      x0 = e.clientX; y0 = e.clientY; t0 = evTime(e); down = true; elm._lpFired = false;
      clear();
      timer = setTimeout(() => { timer = setTimeout(() => { timer = 0; if (down) fire(); }, 0); }, LP_MS);
    });
    elm.addEventListener('pointermove', (e) => { if (down && (Math.abs(e.clientX - x0) > LP_SLOP || Math.abs(e.clientY - y0) > LP_SLOP)) end(); });   // a scroll-drag is not a hold
    elm.addEventListener('pointerup', (e) => { const held = down && evTime(e) - t0 >= LP_MS; end(); if (held) fire(); });   // a hold the busy page had not acted on yet
    elm.addEventListener('pointercancel', end);
    elm.addEventListener('pointerleave', end);
    // desktop parity: right-click = presets (and block the OS menu the mobile hold would trigger)
    elm.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!elm._lpFired) { elm._lpFired = true; openPresets(reg); } });
  }

  /* #1255 M5, PRESS AND HOLD AN EFFECT (PICKS row 158, FINAL: "m5 is good but that should be when u hold on an effect"; boards
     menu/M5-{dark,light}-phone; on a computer Q19's default, "hover plays the preview and a click adds"). ONLY while the new look is
     on, in the browser's sheet (a phone) or B4r's panel (a computer); with the look off nothing here runs and today's hold opens the
     presets, a tap picks.
       - A PHONE: hold a tile (or a New card) for 360 ms and the canvas plays it, through the browser's own preview (the picks so far
         and this one, the layer looping from its start, the whole frame); the stage says Trying <name> (no line explains the
         gesture: rule 14, 23 Nov, came after the board, and the gesture is taught by its lesson step, #1291); over the sheet's scrim
         its card comes up: the tile's own picture, larger, with its number and the favourite star on it (the browser's Faves' own,
         B1r), its name, what it does, how many settings, and Presets and Add <name> led by the app's plus. Let go on the tile or the
         card and it is added (after any picks, as one step, the way a preset row tapped with picks lands); let go on Presets and its
         presets open; on the star and it is a favourite (or no longer one), nothing added; let go anywhere else and nothing changes:
         the preview goes back to the picks. It starts before today's 420 ms hold, which would have opened the presets: that one
         stands down while this is up (openPresets' first line). The number is the effect's place in its category as that page lists
         it (the board's 41 is Halation's place in Colouring). Beside how many settings, the board's second meta (its Works on the
         whole layer) says which layers the effect works on, built from the registry (m5Reach, below; the logger's call of 8 Dec).
       - A COMPUTER (Q19): pointing at a tile for 250 ms plays it on the canvas the same way, the stage says Trying <name>, and
         moving off puts the picks' preview back. A click still PICKS it, as today's panel does, and not Q19's "a click adds": M3 and
         B4r draw a picked tile and the add bar on a computer (rows 157 and 161, both shipped, and the 1255 effects test holds the
         pick), so the click first ends the hover (m5Settle) and the tile is picked once; the bar adds the picks.
     Every word goes in by textContent. */
  const M5_HOLD_MS = 360, M5_HOVER_MS = 250, M5_SLOP = 10;
  const M5_PLUS = 'M12 5v14M5 12h14';   // the app's own plus: app.js's ICON_PLUS and home.js's SIDE_IC.add draw this same path
  let _m5 = null;   // the hold or the hover in progress: { kind, id, reg, elm, was (the picks before it), card, scrim, stage, raf }
  function m5Look() { const look = (FM.newLook && FM.newLook.on) ? FM.newLook.on() : ''; return look === 'cutline' || look === 'light'; }
  function m5Desk() { return !!(root && root.classList.contains('fxb-b4r')); }
  function m5Up() { return !!(root && root.isConnected && !root.classList.contains('hidden')); }
  /* the visible stage: the preview's own area, above the sheet on a phone */
  function m5Stage(reg, kind) {
    const box = el('div', 'fxb-m5-stage'); box.setAttribute('aria-hidden', 'true');
    const live = el('span', 'fxb-m5-live'); live.appendChild(el('i', null)); live.appendChild(document.createTextNode('Trying ' + reg.label));
    box.appendChild(live);
    box.dataset.kind = kind;
    const m = document.getElementById('main') || document.getElementById('preview');
    const r = m ? m.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, bottom: window.innerHeight };
    let bottom = r.bottom;
    if (!m5Desk() && root) { const t = root.getBoundingClientRect().top; if (t > r.top && t < bottom) bottom = t; }
    box.style.left = r.left + 'px'; box.style.top = r.top + 'px'; box.style.width = r.width + 'px'; box.style.height = Math.max(0, bottom - r.top) + 'px';
    document.body.appendChild(box);
    return box;
  }
  /* the app's plus, drawn as the board draws Add's (menu/M5-*-phone .ad .ic: 18 px, a 2.2 stroke in the button's own ink; the
     look's effects.css sizes it, these attributes only keep it a plus without the look) */
  function m5Plus() {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('class', 'fxb-m5-plus'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2.2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('d', M5_PLUS); s.appendChild(p);
    return s;
  }
  /* THE CARD'S SECOND META: which layers the effect works on, true for every effect (the design check of 8 Dec). The truth is the gate
     every add path asks, FM.fxRegistry.supportsLayer (appliesTo, the adjustment gate, the three a group cannot take), put to each kind
     of layer an effect can go on; a camera or a controller takes none at all (the add path's own toast says so), so neither is asked.
     Each answer has its line, in the add path's own names for the kinds (its toasts: a text layer, a video or image layer, adjustment
     layers); an answer with no line draws nothing rather than claim more, and the 1255 M6r card test sweeps every effect, so a new gate
     cannot slip past unworded. Every line starts Works on, so the five read as one family (the logger, 8 Dec). The three's words are
     the logger's pick, measured in Chrome on Time Echo's card at 390 (the look's Newsreader at 12 px, its optical size following the
     size): 297.2 px beside its 10 settings, of the row's 316; with layers on the end they came to 327.1 and took two lines. */
  const M5_KINDS = ['video', 'image', 'text', 'caption', 'shape', 'group', 'adjustment'];
  const M5_REACH = {
    'video image text caption shape group adjustment': 'Works on any layer',
    'video image text caption shape group': 'Works on all but adjustment layers',
    'video image text caption shape': 'Works on all but groups and adjustments',
    'text': 'Works on text layers',
    'video image': 'Works on video and image layers'
  };
  function m5Reach(reg) {
    const on = M5_KINDS.filter(k => FM.fxRegistry.supportsLayer(reg.id, { type: k })).join(' ');
    return Object.prototype.hasOwnProperty.call(M5_REACH, on) ? M5_REACH[on] : '';
  }
  /* a layer that takes no effect at all (a camera, a controller: supportsLayer refuses them every effect) gets no line on the card,
     which closes up with the settings alone on their row: Works on any layer would read as a promise the add then refuses (the
     logger's call of 8 Dec; why a controller shows an Effects page at all is #1315) */
  function m5NoFx(layer) { return !!layer && !FM.fxRegistry.all().some(r => FM.fxRegistry.supportsLayer(r.id, layer)); }
  function m5Card(elm, reg) {
    const scrim = el('div', 'fxb-m5-scrim'); scrim.setAttribute('aria-hidden', 'true');
    const card = el('div', 'fxb-m5-card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', reg.label);
    const big = el('div', 'fxb-m5-big'), cv = el('canvas', 'fxb-m5-cv');
    big.appendChild(cv); card.appendChild(big);
    /* its number on the picture, as the board draws it (menu/M5-*-phone .big .no): the effect's place in its category as that page
       lists it, the list the page draws its tiles from and its banner counts (the board's 41 is Halation's place in Colouring) */
    const at = FM.fxRegistry.byCategory(reg.category).findIndex(r => r && r.id === reg.id);
    if (at >= 0) { const no = el('span', 'fxb-m5-no', String(at + 1).padStart(2, '0')); no.setAttribute('aria-hidden', 'true'); big.appendChild(no); }
    /* the favourite star, the same favourites as the browser's Faves (B1r): a lift on it stars or unstars the effect */
    const fav = isFav(reg.id), st = el('button', 'fxb-m5-star' + (fav ? ' on' : ''), '★'); st.type = 'button'; st.dataset.m5 = 'star';
    emStar(st, fav);   // #1255 EM2: the sheet's star here too
    st.setAttribute('aria-label', fav ? 'Remove ' + reg.label + ' from favourites' : 'Favourite ' + reg.label);
    big.appendChild(st);
    const bd = el('div', 'fxb-m5-bd');
    bd.appendChild(el('span', 'fxb-m5-nm', reg.label));
    if (reg.desc) bd.appendChild(el('span', 'fxb-m5-ds', reg.desc));
    /* the board's meta row (.mt2): how many settings, then which layers it works on, 10 px apart on one line (no line while the
       browser adds to a layer that takes no effect, m5NoFx) */
    const n = (reg.params || []).length, reach = m5NoFx(_layer) ? '' : m5Reach(reg);
    if (n || reach) {
      const mt = el('span', 'fxb-m5-mt');
      if (n) mt.appendChild(el('span', 'fxb-m5-mtn', n === 1 ? '1 setting' : n + ' settings'));
      if (reach) mt.appendChild(el('span', 'fxb-m5-reach', reach));
      bd.appendChild(mt);
    }
    const acts = el('div', 'fxb-m5-acts');
    if (FM.effectPresets) { const ps = el('button', 'fxb-m5-ps', 'Presets'); ps.type = 'button'; ps.dataset.m5 = 'presets'; acts.appendChild(ps); }
    /* Add leads with the app's plus, 7 px before its words (the board's .ad); the words are their own span, so a long name takes a
       second line rather than being cut */
    const ad = el('button', 'fxb-m5-ad'); ad.type = 'button'; ad.dataset.m5 = 'add';
    ad.appendChild(m5Plus()); ad.appendChild(el('span', 'fxb-m5-adw', 'Add ' + reg.label));
    acts.appendChild(ad); bd.appendChild(acts); card.appendChild(bd);
    root.appendChild(scrim); root.appendChild(card);
    return { card: card, scrim: scrim, cv: cv, src: elm.querySelector('.fxb-thumb-cv') };
  }
  /* each frame while it is up: the card's picture is the tile's live one, drawn to cover; and a browser closed under it takes it
     away without touching the picks (close() has already cleared them) */
  function m5Tick() {
    const h = _m5; if (!h) return;
    if (!m5Up()) { m5Drop(); return; }
    if (!h.elm.isConnected) { m5End('cancel'); return; }   // its tile was rebuilt (a star, a search): the picks go back too, no phantom pick
    if (h.cv && h.src && h.src.width > 0 && h.src.height > 0) {
      try {
        const dpr = window.devicePixelRatio || 1, w = Math.max(1, Math.round(h.cv.clientWidth * dpr)), hh = Math.max(1, Math.round(h.cv.clientHeight * dpr));
        if (h.cv.width !== w) h.cv.width = w;
        if (h.cv.height !== hh) h.cv.height = hh;
        const sw = h.src.width, sh = h.src.height, k = Math.max(w / sw, hh / sh), cw = w / k, ch = hh / k;
        h.cv.getContext('2d').drawImage(h.src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, hh);
      } catch (e) { /* a picture that cannot be copied leaves the card's ground */ }
    }
    h.raf = requestAnimationFrame(m5Tick);
  }
  function m5Visuals(h) {
    if (h.raf) cancelAnimationFrame(h.raf);
    [h.card, h.scrim, h.stage].forEach(n => { if (n && n.parentNode) n.parentNode.removeChild(n); });
    (h.frozen || []).forEach(f => { f[0].style.overflow = f[1]; });
    if (h.elm) h.elm.classList.remove('fxb-m5-src');
  }
  function m5Drop() { const h = _m5; _m5 = null; if (h) m5Visuals(h); }   // the browser went: the visuals only
  function m5Begin(kind, elm, reg) {
    if (_m5) m5End('cancel');
    if (!m5Up() || !reg || !FM.fxRegistry.get(reg.id)) return;
    const h = { kind: kind, id: reg.id, reg: reg, elm: elm, was: _picked.slice(), card: null, scrim: null, stage: null, cv: null, src: null, raf: 0 };
    _m5 = h;
    if (_picked.indexOf(reg.id) < 0) _picked.push(reg.id);   // the browser's preview, with this one on top of the picks
    try { restartPreview(); } catch (e) {}
    elm.classList.add('fxb-m5-src');
    h.stage = m5Stage(reg, kind);
    if (kind === 'hold') {
      Object.assign(h, m5Card(elm, reg));
      /* the grid and the New row under the finger hold still while it slides to the card (each scroller's own overflow, put back
         by m5Visuals; its scroll position is kept) */
      h.frozen = [];
      for (let n = elm.parentElement; n && n !== document.body; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (/(auto|scroll)/.test(cs.overflowX + ' ' + cs.overflowY)) { h.frozen.push([n, n.style.overflow]); n.style.overflow = 'hidden'; }
        if (n === root) break;
      }
    }
    h.raf = requestAnimationFrame(m5Tick);
  }
  function m5End(how) {
    const h = _m5; if (!h) return;
    _m5 = null;
    m5Visuals(h);
    _picked = h.was;
    paintPicks();   // a tile born while it was up (a star, a search) was drawn with it picked: every tile says the picks again
    if (how === 'add') { commitPicks(h.was.indexOf(h.id) >= 0 ? undefined : { id: h.id }); return; }   // already picked: added once
    try { restartPreview(); } catch (e) {}
    if (how === 'presets') openPresets(h.reg);
    /* the star: the same favourite the browser's star keeps, its tile's own star told at once */
    if (how === 'star') { const on = toggleFav(h.id), ts = h.elm.querySelector('.fxb-star'); if (ts) { ts.classList.toggle('on', on); emStar(ts, on); } }
  }
  /* what a lift at (x, y) means: a card button says itself; the card or the held tile adds; anything else cancels */
  function m5Where(x, y) {
    const h = _m5; if (!h) return 'cancel';
    const at = document.elementFromPoint(x, y);
    const b = (at && at.closest) ? at.closest('[data-m5]') : null;
    if (b && h.card && h.card.contains(b)) return b.dataset.m5;
    if (at && ((h.card && h.card.contains(at)) || h.elm.contains(at))) return 'add';
    return 'cancel';
  }
  function m5Track(x, y) {
    const h = _m5; if (!h || !h.card) return;
    const w = m5Where(x, y);
    h.card.querySelectorAll('[data-m5]').forEach(b => b.classList.toggle('hot', b.dataset.m5 === w));   // .hot: under the finger (the star's .on is its favourite)
    h.card.classList.toggle('off', w === 'cancel');
  }
  /* a computer (Q19): a click picks the tile as today's panel does. The hover put the tile on top of the picks for its preview, so
     the hover goes back to the picks first, and the click then picks it once instead of taking it off again (guardedAdd asks) */
  function m5Settle() { if (_m5 && _m5.kind === 'hover') m5End('cancel'); }
  function m5Attach(elm, reg) {
    if (!elm || !reg || PSEUDO[reg.id]) return;
    let timer = 0, x0 = 0, y0 = 0, pid = null, hov = 0;
    const clear = () => { if (timer) { clearTimeout(timer); timer = 0; } };
    const mine = kind => !!(_m5 && _m5.elm === elm && _m5.kind === kind);
    elm.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || (e.button && e.button !== 0) || !m5Look() || m5Desk() || !sheetMode()) return;
      if (e.target && e.target.closest && e.target.closest('.fxb-star')) return;   // holding the star is the star's
      x0 = e.clientX; y0 = e.clientY; pid = e.pointerId; clear();
      timer = setTimeout(() => { timer = 0; if (pid != null && elm.isConnected) m5Begin('hold', elm, reg); }, M5_HOLD_MS);
    });
    elm.addEventListener('pointermove', e => {
      if (e.pointerId !== pid) return;
      if (timer && (Math.abs(e.clientX - x0) > M5_SLOP || Math.abs(e.clientY - y0) > M5_SLOP)) { clear(); pid = null; return; }   // a scroll is not a hold
      if (mine('hold')) m5Track(e.clientX, e.clientY);
    });
    elm.addEventListener('pointerup', e => {
      if (e.pointerId !== pid) return;
      clear(); pid = null;
      if (!mine('hold')) return;
      elm._lpFired = true;                                  // the click this lift makes must not also pick it
      m5End(m5Where(e.clientX, e.clientY));
    });
    /* a page that takes the touch for a scroll (the finger slid toward Presets) cancels the pointer, not the hold: from there the
       finger is followed by its touch events, all passive (a blocking listener on every tile would make each scroll of the grid
       wait for the page), and the lift is read from its touchend; the scrollers under it are held still by m5Begin */
    elm.addEventListener('pointercancel', e => { if (e.pointerId !== pid) return; clear(); pid = null; if (mine('hold')) _m5.touch = true; });
    elm.addEventListener('touchmove', e => { const t = e.touches && e.touches[0]; if (t && mine('hold') && _m5.touch) m5Track(t.clientX, t.clientY); }, { passive: true });
    elm.addEventListener('touchend', e => { const t = e.changedTouches && e.changedTouches[0]; if (!t || !mine('hold') || !_m5.touch) return; elm._lpFired = true; m5End(m5Where(t.clientX, t.clientY)); }, { passive: true });
    elm.addEventListener('touchcancel', () => { if (mine('hold')) m5End('cancel'); }, { passive: true });
    elm.addEventListener('pointerenter', e => {
      if (e.pointerType !== 'mouse' || !m5Look() || !m5Desk()) return;
      clearTimeout(hov);
      hov = setTimeout(() => { hov = 0; if (elm.isConnected && m5Up() && !mine('hover')) m5Begin('hover', elm, reg); }, M5_HOVER_MS);   // leaving first clears this timer
    });
    elm.addEventListener('pointerleave', () => { clearTimeout(hov); hov = 0; if (mine('hover')) m5End('cancel'); });
  }
  FM._fxM5 = { state: function () { return _m5 ? { kind: _m5.kind, id: _m5.id } : null; }, begin: function (kind, elm, id) { const reg = FM.fxRegistry.get(id); if (reg) m5Begin(kind, elm, reg); }, end: function (how) { m5End(how); }, where: function (x, y) { return m5Where(x, y); } };   // suite seams for the 1255 M5 tests
  /* …and two more, for the CONTROLs of the review's fixes (58b363132): drop() is what a rebuilt tile used to get (the visuals only,
     the hover's pick kept), commit(tail) is the add path itself, so a test can hand it the tail the old hold always passed */
  FM._fxM5.drop = function () { m5Drop(); };
  FM._fxM5.commit = function (tail) { commitPicks(tail); };
  FM._fxM5.reach = function (id) { const reg = FM.fxRegistry.get(id); return reg ? m5Reach(reg) : ''; };   // the card's second meta for any effect, so the suite sweeps them all
  /* ---- MULTI-SELECT (queue 277) -------------------------------------------------------------
   * Ezra: "when you tap on an effect it doesn't just add it selects it… you can select as many
   * effects as you want so you can just go and like select a bunch of effects every time you select
   * one it'll put a one or two on it so you know what order they are being added in… I find in
   * [the reference app]. Sometimes I want to go through and out a bunch of effects but every time I tap one
   * it takes me out of it and it's kind of slow."
   * PHONE ONLY, because that is what he asked for ("all just for mobile btw") and because the desktop
   * browser is a centred dialog with no timeline-sized space to become. On desktop a tap still adds
   * one effect and closes, exactly as before.
   * The pick list is ORDERED — it is the order they will be added in, which is what the badge says —
   * so a re-tap removes and renumbers rather than toggling a flag. */
  let _picked = [];
  const sheetMode = () => !!(root && root.classList.contains('fxb-sheet'));
  function pickIndex(id) { return _picked.indexOf(id); }
  /* ONE TILE'S NUMBER — and every tile gets it AT BIRTH (queue 690). paintPicks below used to be the only thing that drew
     the badges, and it ran on open(), on a pick and on Clear; every screen that builds FRESH tiles — a category (and its
     ‹ › arrows), the search results, the faves, the main grid after a search is cleared — never called it. So a picked
     effect came back BARE the next time he saw it, while the bar still said Add 1 effect, and a bare tile reads as not
     picked: he taps it to pick it, and togglePick UN-picks it. Another way his picks "do nothing". Rather than a call at
     the end of each of those builders (the next one would forget), the tile paints itself where it is born: guardedAdd
     and the Mask tile call this the moment they give it its data-fxid, which is the mark paintPicks finds tiles by. */
  function paintPick(elm) {
    const n = pickIndex(elm.dataset.fxid);
    let b = elm.querySelector('.fxb-pick');
    if (n < 0) { if (b) b.remove(); elm.classList.remove('is-picked'); return; }
    if (!b) { b = el('span', 'fxb-pick'); elm.appendChild(b); }
    b.textContent = String(n + 1);
    elm.classList.add('is-picked');
  }
  function paintPicks() {
    if (!root) return;
    root.querySelectorAll('[data-fxid]').forEach(paintPick);
    const bar = root.querySelector(':scope > .fxb-commit');   // this browser's own: the Filters side's bar wears the same class inside the list (#1299)
    if (bar) {
      bar.classList.toggle('hidden', !_picked.length);
      const btn = bar.querySelector('.fxb-commit-go');
      if (btn) btn.textContent = _picked.length === 1 ? 'Add 1 effect' : 'Add ' + _picked.length + ' effects';
    }
  }
  /* ---- THE PREVIEW, AND THE LOOP (queue 277, clauses 5 and 7) --------------------------------
   * "it'll just take you back to the start of that layer instead and it will only show that layer which
   * makes sense because you're only seeing the effects for that layer anyways".
   * Both halves are VIEW-ONLY overrides — `FM.isolate` (which already exists and is documented as
   * touching nothing in the scene) for "only show that layer", and `FM._fxPreview` for the stack. The
   * layer object is never written to, so closing the sheet is the entire undo and a preview can never
   * reach history, autosave or an export.
   * The loop is a plain 24fps ticker rather than real playback: it must not fight the transport, and it
   * has to restart on every tap, which a play/pause API is a clumsy way to ask for. */
  /* `_isoHeld` is a separate flag rather than a null check on `_isoWas`, and that is not fussiness:
     the first version restored with `if (_isoWas !== null)`, and the ordinary case is that nothing was
     isolated before the sheet opened — so `_isoWas` was null, the guard never fired, and closing the
     sheet LEFT THE LAYER ISOLATED with every other layer invisible. Found by closing it and looking,
     not by reading the code. */
  let _loopTimer = 0, _isoWas = null, _isoHeld = false, _loopFrom = 0, _loopGen = 0;   // _loopGen: which preview loop a booked frame belongs to
  /* THE PARKED PLAYHEAD (queue 722, hunt HIGH #5). The sheet's preview loop drives FM.time from the moment the browser
     opens, and a preset's keyframes were anchored at FM.time when its row was tapped — wherever the loop happened to
     be, a different point from the one the row's thumbnail previewed. "Park the playhead on the beat, add Beat Slam,
     the hit lands there" is the promise; this is the time he parked it at, captured before the loop takes the clock. */
  let _anchorTime = null, _anchorScene = null;
  /* S71f (#1289, the review): THE LOOP HELD. He works in the settings beside the browser (desk3Hold): the loop stops, what it previews stays on
     the stage at rest, and the playhead goes back to where he parked it, so what he sets lands there. The next pick starts it again.
     While it is held the playhead is his (the card's keyframe arrows move it), so where it stands at the next pick, at Add or at the
     close is the parked time from then on (rePark). */
  let _held = false;
  function holdLoop() {
    if (_held || !_loopTimer) return;
    _held = true;
    _loopGen++; clearTimeout(_loopTimer); _loopTimer = 0;
    if (FM._pacedWait) FM._pacedWait(0);
    settleFades(FM._fxPreview && FM._fxPreview.list);
    if (typeof _anchorTime === 'number' && _anchorScene === FM.scene && FM.setTime) { try { FM.setTime(_anchorTime); } catch (e) { /* as stopPreview: a media element that is not ready must not take his press down with it */ } }
  }
  function rePark() {
    if (!_held) return;
    _held = false;
    if (_anchorScene && _anchorScene === FM.scene && typeof FM.time === 'number') _anchorTime = FM.time;
  }
  /* `backTo` is the parked time to put the playhead back on (queue 690) — see close(). Without one it repaints where it is. */
  function stopPreview(backTo) {
    rePark();
    _loopGen++;   // a frame already running books no successor
    if (_loopTimer) { clearTimeout(_loopTimer); _loopTimer = 0; }
    if (FM._pacedWait) FM._pacedWait(0);   // the wait it had booked is over: the next drag's frame interval is all real
    FM._fxPreview = null;
    if (_isoHeld) { FM.isolate = _isoWas; _isoWas = null; _isoHeld = false; }
    /* THE REPAINT CANNOT BE ALLOWED TO TAKE THE CLOSE DOWN WITH IT. `FM.setTime` walks the media
       elements to re-seek them, and a layer whose element is not ready throws on `.currentTime` — which
       happened, in the suite, three tests deep: `close()` called this FIRST, the throw escaped before
       the overlay was hidden, and the effects browser was left on screen covering the phone's settings
       button. Two changes, because either alone would have been enough and both are cheap: the repaint
       is guarded, and `close()` hides the overlay before calling this. */
    try {
      if (typeof backTo === 'number' && FM.setTime) FM.setTime(backTo);   // one repaint, at the frame he parked on
      else if (FM.refreshCanvas) FM.refreshCanvas();
      else if (FM.setTime) FM.setTime(FM.time);
    } catch (e) { /* a preview that cannot repaint is a stale frame; a close that throws is a trapped user */ }
  }
  function previewStack() {
    /* Rebuilt from the picked ids each time rather than kept in step by hand: the list is short, the
       instances are cheap, and one source of truth beats two that can drift. Pseudo-tiles (Mask,
       Motion Blur (Object)) are layer state rather than effects, so they cannot be previewed — they
       are skipped rather than crashing makeInstance. */
    return _picked.map(id => (PSEUDO[id] ? null : FM.fxRegistry.makeInstance(id))).filter(Boolean);
  }
  /* A PREVIEW THAT SHOWS THE WHOLE RANGE (queue 995). His words, answering "how strong should Gradient Overlay start":
     "in the preview just made it fade stronger and weaker". So while it is picked in the sheet, the previewed copy's
     Amount breathes from 0.2 to 1 and back every three seconds (a cosine, so it eases at both ends), and he sees every
     strength it has before he adds it, instead of one fixed guess at the right one.
     It stays VIEW-ONLY like the rest of this preview: the wave writes to the previewed instance, never the layer, and
     settleFades() puts the resting value back before anything lands — with "Keep preview values" on, the seed is that
     instance, and a mid-fade 0.47 would otherwise become his effect's Amount. Under reduced motion nothing moves and the
     preview shows the value that will land. One table, so another strength-led effect is one line if he wants it. */
  const PREVIEW_FADE = { gradientoverlay: { key: 'amount', lo: 0.2, hi: 1, period: 3 } };
  const _fadeRest = new WeakMap();      // previewed instance -> the value it had before the wave touched it
  function fadeAt(f, ms) {
    const ph = ((ms / 1000) % f.period) / f.period;
    return Math.round((f.lo + (f.hi - f.lo) * (0.5 - 0.5 * Math.cos(ph * 2 * Math.PI))) * 1000) / 1000;
  }
  function fadePreview(ms) {
    const list = FM._fxPreview && FM._fxPreview.list;
    if (!list || reducedMotion()) return;
    list.forEach(inst => {
      const f = inst && PREVIEW_FADE[inst.type];
      if (!f || !inst.params) return;
      if (!_fadeRest.has(inst)) _fadeRest.set(inst, inst.params[f.key]);
      inst.params[f.key] = fadeAt(f, ms);
    });
  }
  function settleFades(list) {
    (list || []).forEach(inst => {
      const f = inst && PREVIEW_FADE[inst.type];
      if (f && inst.params && _fadeRest.has(inst)) inst.params[f.key] = _fadeRest.get(inst);
    });
  }
  FM._fxPreviewFade = PREVIEW_FADE;   // for the suite
  /* ═══ #1392: A PREVIEW THAT CANNOT MOVE IS DRAWN ONCE, NOT 24 TIMES A SECOND ═══════════════════════════════════════════════════════
   * His words (20 Dec): "The new effects look good but I'm la" / "I'm lagging like crazy", on his iPhone (21 Dec). The loop below draws
   * the whole frame up to 24 times a second from the moment the sheet opens until it is held or shut, whether or not anything in the
   * frame can move: on a still photo with Oil Paint or Soften Skin every frame is a main-thread pass over the whole plate that draws
   * the very picture already on the stage.
   * So the loop does not draw a frame whose picture CANNOT differ from the last one it drew: it stays booked and looks again at its
   * own cadence, drawing nothing, until the picture can change. CLAIMED ONLY WHEN PROVABLE (cannotMove's standard, below). It takes
   * all of: nothing playing and the onion skin off; the playhead where this loop's last frame left it (moved by anything else, the loop
   * takes the clock back, as it always has); every effect picked here in STILL_KERNELS (so the Gradient Overlay wave never rests); and
   * every layer the loop's span reaches a picture with no clock of its own (a photo that is not a GIF, a shape, or a sound with no
   * picture) that lasts the whole span, with no key anywhere in it (a setting, a mask, the transform), no behaviour, wiggle, parent,
   * transition, caption or Outline, and only effects in STILL_KERNELS: kernels whose picture is their plate's and their settings' alone (no
   * clock, no seed of their own, no history: PIXEL_FX.softskin and .oilpaint in js/compositor.js read t only through their settings,
   * and Oil Paint's bristle noise has its fixed seed). Anything less certain draws
   * every frame as before, so whatever moves keeps moving. What changes the picture without the clock (a setting dragged, the layer
   * moved, the canvas resized, or sharpened when the motion stops) is painted by the app's own render, as with the sheet shut; and
   * every look asks again, so play, a moved playhead, a key or a moving effect starts the frames again at once.
   * FM._fxRestOff is the suite's control (every frame drawn, the old loop), not a setting. */
  const STILL_KERNELS = { softskin: 1, oilpaint: 1 };
  FM._fxRestOff = false;
  let _loopRest = false, _loopDrawn = 0;   // #1392: the loop is booked and drawing nothing; the frames it has drawn (a count for the suite)
  function stillKernels(list) { return (list || []).every(f => !!f && STILL_KERNELS[f.type] === 1); }
  /* no key anywhere in it (FM.isAnimated's shape: an object holding a kf array), found by walking keys, not bytes: a shape filled with a
     photo keeps the photo as a data URL on the layer, and a JSON pass over that on every look cost a phone milliseconds and garbage (the
     #1392 review). Strings, numbers, typed arrays and objects that are not plain data are passed over; a _ field is the app's own, never
     saved (FM.jsonReplacer), so never a key. */
  function unkeyed(o) {
    const seen = new Set();
    const walk = v => {
      if (!v || typeof v !== 'object' || ArrayBuffer.isView(v) || seen.has(v)) return true;
      seen.add(v);
      if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (!walk(v[i])) return false; return true; }
      const pr = Object.getPrototypeOf(v);
      if (pr !== Object.prototype && pr !== null) return true;
      if (Array.isArray(v.kf)) return false;
      for (const k in v) if (k.charCodeAt(0) !== 95 && !walk(v[k])) return false;
      return true;
    };
    try { return walk(o); } catch (err) { return false; }
  }
  function stillOnStage(L, lo, hi) {   // false when this layer might make two frames of the span [lo, hi) differ
    if (!L) return true;
    const s = +L.start, e = s + (+L.duration), tr = L.trIn, td = tr ? +tr.d : 0;
    if (td > 0 && s - td / 2 < hi && s + td / 2 > lo) return false;   // the transition at its cut reaches into the span
    if (s >= hi || e <= lo) return true;                               // never on the stage while it loops
    if (L.type === 'video' && !(L.effects || []).length && !(L.behaviors && L.behaviors.length) && FM.noPicture && FM.noPicture(L)) return true;   // a sound: no picture to change (a behaviour could lift an extracted sound's opacity 0)
    if (L.type !== 'image' && L.type !== 'shape') return false;
    if (!(s <= lo && e >= hi) || L.parent || tr || (L.behaviors && L.behaviors.length) || (L.wiggle && L.wiggle.enabled)) return false;
    if (L.captions && L.captions.length) return false;                  // a cue's own effects come and go with it (compositor effectiveFx)
    if (L.type === 'image') {
      if (L.stroke && L.stroke.enabled) return false;                  // its Outline is an effect of its own (compositor effectiveFx)
      const m = FM.media && FM.media.get ? FM.media.get(L.id) : null, f = m && m.file;
      if (!m || m.anim || m._gifBack || (f && (f.type === 'image/gif' || /\.gif$/i.test(f.name || '')))) return false;   // a GIF moves; a photo not loaded yet repaints when it lands
    }
    return stillKernels(L.effects) && unkeyed(L);   // a key anywhere in it: a setting, a mask, the transform
  }
  /* a Soften Skin or an Oil Paint in the picks or on a layer in the span: the frames worth resting for. Without one the loop draws as it
     always has (the #1392 review): a sheet on plain shapes still loops its layer (queue 390), and its pacing is measured (editing lags c, d). */
  function heavyHere(lo, hi) {
    const has = list => (list || []).some(f => !!f && STILL_KERNELS[f.type] === 1);
    if (FM._fxPreview && has(FM._fxPreview.list)) return true;
    return FM.scene.layers.some(L => !!L && +L.start < hi && +L.start + (+L.duration) > lo && has(L.effects));
  }
  function previewStill(lo, hi) {
    if (FM._fxRestOff || FM.playing || FM.onionSkin || !FM.scene || !Array.isArray(FM.scene.layers)) return false;
    if (FM._fxPreview && !(stillKernels(FM._fxPreview.list) && unkeyed(FM._fxPreview.list))) return false;   // the picks: what is previewed on the layer
    return heavyHere(lo, hi) && FM.scene.layers.every(L => stillOnStage(L, lo, hi));
  }
  FM._fxPreviewStill = previewStill;   // for the suite: (from, to) of a span
  function restartPreview() {
    if (!sheetMode()) return;
    const layer = (FM.scene && _layer) ? FM.scene.layers.find(l => l.id === _layer.id) : null;
    if (!layer) return;
    rePark();   // S71f: before the loop moves the clock again
    FM._fxPreview = { id: layer.id, list: previewStack() };
    if (!_isoHeld) { _isoWas = FM.isolate || null; _isoHeld = true; }
    /* THE PREVIEW SHOWS THE WHOLE COMPOSITION NOW (queue 390) — and this REVERSES his own earlier words,
       which is why the old ones are still quoted above rather than deleted. He asked for the solo at queue
       277 (*"it will only show that layer which makes sense because you're only seeing the effects for that
       layer anyways"*) and has since changed his mind, with a reason that outranks it: *"sometimes seeing
       how the other layers will interact with the layer you're adding effects to is pivotal"*. He is right
       — a blend mode, a glow or a matte means nothing against an empty frame.
       It CLEARS the isolate rather than simply not setting one, because a solo he switched on himself
       before opening the sheet would hide exactly the layers he is now asking to see. The save/restore
       machinery is unchanged, so his own solo comes back the moment the sheet closes — which is what
       `_isoHeld` is for, and the note above it explains what happens when that restore is got wrong. */
    FM.isolate = null;                                 // …the whole frame, not just this layer
    if (FM.playing && FM.pause) FM.pause();            // the sheet owns the clock while it is open
    const st = layer.start || 0, du = Math.max(0.25, layer.duration || 0);
    _loopFrom = Date.now();
    if (_loopTimer) { clearTimeout(_loopTimer); _loopTimer = 0; }
    const gen = ++_loopGen;
    let spent = 0, frameEnd = 0, busyAt = 0, extended = false, threw = null, drawnAt = NaN;   // drawnAt: FM.time as this loop's last frame left it (#1392)
    _loopRest = false;
    const t00 = performance.now();
    try { if (FM.setTime) FM.setTime(st); }            // "take you back to the start of that layer"
    catch (e) { threw = e; }                           // …and like any frame, one that throws still books the next (below)
    drawnAt = threw ? NaN : FM.time;                   // a frame that threw is not one to rest on (#1392)
    spent = performance.now() - t00; frameEnd = performance.now();
    fadePreview(0);                                    // queue 995: the first frame is already on the wave, at its weakest
    /* EACH FRAME BOOKS THE NEXT (the unnumbered Editing lags entry, (c), 6 Nov). This was setInterval(…, 1000 / 24), which
       fires whether or not the last frame has finished. FM.setTime paints synchronously, so on a layer whose frame costs
       more than 42 ms the ticks ran back to back and the sheet he was tapping in had no main thread left between them.
       Now each frame, the restart's own included, books its successor when it is done: 24 a second while frames are
       cheap, and otherwise not before the phone has been left as long as it was busy. Busy counts the repaints that
       landed inside the wait too (a video layer's seek repaints when its frame decodes: FM._queuedRenderMs), so a heavy
       clip keeps the same share as a shape; that top-up is asked once per frame, so a stream of other repaints cannot
       stall the preview. The wait is told to the app (FM._pacedWait), whose motion detector takes it out of the frame
       interval: chosen idle is neither lateness nor a still hand. It never exceeds PACE_CAP, under the detector's own
       500 ms and 700 ms, so a heavy stack stays a motion and the quality ladder can bring it down to where it fits; until
       it has, a frame dearer than that gets less than its own time back. A frame that throws (a media element not ready,
       see stopPreview) still books the next, as the interval did, and one from a stopped or restarted loop books nothing. */
    const FRAME = 1000 / 24, PACE_CAP = 400;
    const queued = () => (FM._queuedRenderMs ? FM._queuedRenderMs() : 0);
    const book = ms => {
      if (FM._pacedWait) FM._pacedWait(ms);
      _loopTimer = setTimeout(frame, ms);
    };
    const arm = () => { busyAt = queued(); book(Math.min(PACE_CAP, Math.max(FRAME - spent, spent))); };
    const frame = () => {
      if (gen !== _loopGen) return;
      _loopTimer = 0;
      /* #1392: AT REST (previewStill, above). Nothing on the stage can change with the clock and the playhead is where the last frame
         left it, so this look draws nothing and books the next; the app's own repaints while it rests are not the loop's to pay back.
         Only on a frame INSIDE the layer: a start off the frame grid (after a phone clip of 7.234 s) snaps the restart's frame to just
         before it, where the layer is not drawn; the next frame lands inside, and the loop rests there. */
      let still = false;
      try { still = FM.time === drawnAt && drawnAt >= st && drawnAt < st + (+layer.duration || 0) && sheetMode() && previewStill(st, st + du); } catch (e) { still = false; }
      if (still) {
        if (!_loopRest) { _loopRest = true; if (FM._pacedWait) FM._pacedWait(0); }   // the wait it had booked is over (as holdLoop)
        busyAt = queued();
        _loopTimer = setTimeout(frame, FRAME);
        return;
      }
      _loopRest = false;
      const extra = queued() - busyAt;                 // repaints inside the wait: time the phone was not his
      const owed = Math.min(PACE_CAP, spent + extra) - ((performance.now() - frameEnd) - extra);
      if (!extended && extra > 1 && owed > 4) { extended = true; busyAt = queued(); book(owed); return; }
      extended = false;
      const t0 = performance.now();
      let drew = false;
      try {
        if (sheetMode() && FM.setTime) {
          _loopDrawn++;
          fadePreview(Date.now() - _loopFrom);         // …before the repaint, so the frame drawn is the value set
          FM.setTime(st + (((Date.now() - _loopFrom) / 1000) % du));
        }
        drew = true;
      } finally {
        drawnAt = drew ? FM.time : NaN;                // a frame that threw is not one to rest on (#1392)
        spent = performance.now() - t0; frameEnd = performance.now();
        if (gen === _loopGen) arm();
      }
    };
    arm();
    if (threw) throw threw;   // the tap that restarted it still hears why, as it did before; the loop is booked first
  }
  FM._fxPreviewLoop = () => ({ booked: !!_loopTimer, gen: _loopGen, held: _held });   // for the suite
  FM._fxPreviewRest = () => ({ rest: _loopRest && !!_loopTimer, drawn: _loopDrawn });   // for the suite (#1392 (b): resting, and the frames the loop has drawn)

  function togglePick(id) {
    const i = pickIndex(id);
    if (i >= 0) _picked.splice(i, 1); else _picked.push(id);
    paintPicks();
    restartPreview();      // every tap re-previews AND restarts the layer, which is what he asked for
  }
  /* ---- HOW THEY LAND (queue 277, clause 9) ---------------------------------------------------
   * "Maybe add a button like a toggle button for when you're like done selecting all of the effects
   * you want to add you can toggle whether they spawn in with the values that were displayed in the
   * preview on the canvas or they are just added in as a fresh slate like they just added in naked so
   * you can do what you want to them."
   * ON  = the effects land carrying exactly the parameters the preview was drawn with.
   * OFF = fresh instances, default parameters — "naked".
   * WORTH KNOWING TODAY: the two settings currently produce the SAME parameters, because a previewed
   * effect is built with `makeInstance` and so is already naked. The difference only starts to mean
   * something when effects preview with something other than their defaults — which is exactly the
   * "make each effect load in with changes to it so it actually does something" work he asked me NOT
   * to start ("I don't want you to start on it yet"). The toggle is the agreed shape for it, so it is
   * built and wired to carry the real preview objects; it is not a control pretending to do something. */
  const KEEP_KEY = 'fm.fx.keepPreviewValues';
  function keepValues() { try { return localStorage.getItem(KEEP_KEY) === '1'; } catch (e) { return false; } }
  function setKeepValues(on) { try { localStorage.setItem(KEEP_KEY, on ? '1' : '0'); } catch (e) {} }
  FM._fxKeepValues = keepValues;      // for the suite

  /* `last` (queue 690) is one more effect to land AFTER the picks, in the same commit: a preset row tapped while he has
     numbered picks — see addFromSheet. Only an object with a string id counts, because this is also bound straight to a
     click (the bar's Add), and a click event must never be read as an effect to add. */
  function commitPicks(last, stay) {   // STAY: added, with the browser left open (he is only going to its Filters side, #1299)
    const list = _picked.slice();
    const tail = (last && typeof last.id === 'string') ? last : null;
    /* Snapshot the previewed instances BEFORE stopPreview clears them — that is the whole point of the
       toggle, and reading them afterwards would hand back an empty list. */
    const shown = (FM._fxPreview && FM._fxPreview.list) ? FM._fxPreview.list.slice() : [];
    settleFades(shown);     // queue 995: a fading preview lands at rest, never at whatever strength the wave was passing
    const keep = keepValues();
    _picked = [];
    stopPreview();          // the previewed copies go before the real ones land, or the layer gets both
    if (!list.length && !tail) { FM.fxBrowser.close(); return; }
    /* In tap order, and quietly — addEffect closes the browser and jumps the inspector on its own,
       which is right for one tap and wrong nine times in a row. */
    let added = 0;
    /* 1047: ONE ADD IS ONE UNDO STEP. Mask (addMaskFromBrowser) commits even on this quiet path, so Mask picked FIRST and,
       say, Gaussian Blur after it made two steps: the first Undo took back the Blur and left the Mask (Blur first, then Mask,
       happened to be one, because the Mask's commit then held both). Muted around every add, so the commit below is the
       only one; unmuted in a finally, so a throw cannot leave history off. Not re-indented, so the loop keeps its history. */
    if (FM.history && FM.history.mute) FM.history.mute();   // 1047
    try {
    list.forEach((id, i) => {
      /* A pseudo-tile is not an effect instance, so it cannot go through addEffect — it changes the
         LAYER (a mask, or the object motion-blur flag). Routed by the same table the tiles are built
         from, so adding a third pseudo entry cannot leave the commit path behind. */
      if (PSEUDO[id]) { if (PSEUDO_ACTION[id] && PSEUDO_ACTION[id](true)) added++; return; }
      const seed = keep ? (shown.find(sh => sh && (sh.type === id || sh.id === id)) || null) : null;   // queue 759: by id — `shown` and `list` are not the same length once pseudo-tiles are filtered out
      if (addEffect(id, null, true, seed)) added++;
    });
    // …and the preset he tapped last lands last, numbered after his picks the way it was chosen (queue 690).
    if (tail && addEffect(tail.id, tail.preset || null, true)) added++;
    } finally { if (FM.history && FM.history.unmute) FM.history.unmute(); }   // 1047: see the mute above the loop
    if (!stay) {
    FM.fxBrowser.close();
    if (FM.inspector) { if (FM.inspector.openCategory) FM.inspector.openCategory('effects'); else FM.inspector.refresh(); }
    }
    if (FM.refreshAll) FM.refreshAll();
    if (FM.history && FM.history.commit) FM.history.commit();
    if (FM.toast && added) FM.toast(added === 1 ? 'Added 1 effect' : 'Added ' + added + ' effects', 1500);
  }
  FM._fxPicks = () => _picked.slice();     // read-only, for the suite

  // The click that ENDS a long-press must not also add the plain effect.
  function guardedAdd(elm, id) {
    elm.dataset.fxid = id;                 // so the badge painter can find every tile in one sweep
    paintPick(elm);                        // …and born wearing its number if it is already picked (queue 690, see paintPick)
    return () => {
      if (elm._lpFired) { elm._lpFired = false; return; }
      m5Settle();   // #1255 M5 (Q19): a hover up goes back to the picks first, so the click below picks the tile once, as today's panel does
      if (sheetMode()) { togglePick(id); return; }
      addEffect(id);
    };
  }

  // ---- "Mask" as an addable entry (Ezra: pressing + Add Effect should offer Mask) ----
  // Not a real effect instance: tapping it ADDS A PEN MASK to the layer and opens the mask editor.
  // Injected into the Matte category grid + search results; pure UI, the effect registry stays clean.
  /* `quiet` is the batch path (queue 321). commitPicks runs several of these in a row and closes ONCE
     at the end, so a pseudo-tile that closed the browser itself would tear it down under the second
     item in its own list — the same reason addEffect grew this parameter at queue 277. */
  function addMaskFromBrowser(quiet) {
    const layer = (FM.scene && _layer) ? FM.scene.layers.find(l => l.id === _layer.id) : null;
    if (!layer) { if (!quiet) FM.fxBrowser.close(); return; }
    if (['shape', 'text', 'image', 'video', 'adjustment'].indexOf(layer.type) < 0) {
      if (FM.toast) FM.toast('Masks need a layer with pixels. Camera/controller/group can’t be masked', 1900);
      return;
    }
    if (!Array.isArray(layer.masks)) layer.masks = [];
    const m = (FM.masks && FM.masks.make) ? FM.masks.make('add')
      : { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), enabled: true, mode: 'add', feather: 0, opacity: 1, invert: false, closed: true, path: [] };
    layer.masks.push(m);
    // queue 560: born as a member of the effect stack, outermost — which renders exactly like an unmarked mask and
    // makes it draggable among the effects from its first moment. Adjustment layers never dispatch post-fx, so not there.
    if (layer.type !== 'adjustment') { if (!Array.isArray(layer.effects)) layer.effects = []; layer.effects.push({ type: 'penmask', maskId: m.id }); }
    if (!quiet) FM.fxBrowser.close();
    if (FM.inspector) FM.inspector.refresh();
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();
    /* The mask EDITOR only opens on the single-tap path. In a batch it would land on top of whatever
       else was picked, and you would be drawing a mask before seeing the rest of what you added. */
    if (!quiet && FM.maskTool && FM.maskTool.open) FM.maskTool.open(layer.id, m.id);
    return true;
  }
  function maskTile(onStarChange) {
    const wrap = el('button', 'fxb-tile'); wrap.title = 'Mask: draw a shape that reveals part of this layer';
    const t = el('div', 'fxb-thumb'); t.dataset.cat = 'matte';
    /* 2x raster, 96-unit drawing (v6.16). These two tiles are hand-drawn rather than rendered by
       fx-thumbs, so they need the same resolution bump by hand — otherwise they are the only soft
       thumbnails in a grid of sharp ones. g.scale keeps every coordinate below in 96-space. */
    const cv = el('canvas', 'fxb-thumb-cv'); cv.width = 192; cv.height = 192;
    const g = cv.getContext('2d'); g.scale(2, 2);
    g.fillStyle = '#1c2536'; g.fillRect(0, 0, 96, 96);
    g.fillStyle = '#2fd0b5';
    g.beginPath(); g.rect(12, 20, 72, 56); g.arc(48, 48, 20, 0, Math.PI * 2, true); g.fill('evenodd');
    g.setLineDash([4, 3]); g.strokeStyle = '#e8ecf4'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(48, 48, 20, 0, Math.PI * 2); g.stroke();
    cv.classList.add('ready');
    t.appendChild(cv);
    wrap.appendChild(t);
    wrap.appendChild(el('span', 'fxb-tile-name', 'Mask'));
    wrap.appendChild(starFor('_mask', onStarChange));
    /* PICK, DON'T COMMIT (queue 321). Ezra: *"With the mask effect when you press on it it instantly
       adds instead of previewing"*. Queue 277 made every ordinary tile select-then-Add, and these two
       PSEUDO tiles — Mask and Motion Blur (Object) — were left calling their action straight from the
       click, because they are layer state rather than registry effects and the multi-select was built
       around effect instances. From the outside that distinction is invisible: one tile in the grid
       behaves differently from all the others and shuts the browser on you.
       They badge and wait for Add now, like everything else. What they still cannot do is show a live
       PREVIEW of themselves — a mask has no result to preview until you have drawn one, which is what
       the editor that opens on Add is for. */
    wrap.dataset.fxid = '_mask';
    paintPick(wrap);                       // born wearing its number, like every other tile (queue 690)
    wrap.addEventListener('click', () => { if (sheetMode()) togglePick('_mask'); else addMaskFromBrowser(); });
    return wrap;
  }

  // ---- "Motion Blur (Object)" as an addable entry ----
  // Ezra: "I'm only seeing motion blur footage, we need a motion blur for the actual object."
  // It already existed and WORKED — it was just a checkbox buried in Move & Transform, while he
  // (reasonably) goes looking in the effects list, where the only two hits are Motion Blur (Footage),
  // which blurs movement INSIDE the clip, and Directional Blur, which ignores movement entirely.
  // Same pseudo-entry trick as Mask: this drives layer.motionBlur rather than pushing an effect
  // instance, so every existing project keeps rendering and exporting exactly as before.
  /* Motion Blur (Object) has NO pseudo-entry here, and that is finished business — see the note on
   * `_objblur` above: queue 335 made it a real registry effect, so it is an ordinary tile in the blur
   * category with an ordinary effect card, and its Shutter comes from the catalog (which reaches 12).
   * `objectBlurTile()` and `enableObjectBlur()` were left behind by that change and sat here unrendered
   * and uncalled until 1 Sep. They are deleted rather than annotated because reading them cost a
   * session the best part of an hour chasing a bug that did not exist: they described a desktop route
   * that set the legacy `layer.motionBlur` flag, which nothing has done since queue 335.
   * `ID_ALIAS` STAYS — a favourite saved under the old `_objblur` id is still in someone's
   * localStorage, and that mapping is the only thing that keeps it working. */


  // Build whatever tile an id names — a registry effect or one of the two pseudo-entries. This is what
  // lets the Favourites page hold a favourited Mask / Motion Blur (Object) instead of dropping it. (#62)
  const PSEUDO_TILES = { _mask: maskTile };
  // What each pseudo tile DOES, keyed the same way its tile is — so the commit path and the grid can
  // never disagree about which entries exist (queue 321).
  const PSEUDO_ACTION = { _mask: addMaskFromBrowser };
  Object.setPrototypeOf(PSEUDO_ACTION, null);
  Object.setPrototypeOf(PSEUDO_TILES, null);   // own keys only — see PSEUDO. This table gets CALLED.
  function tileForId(id, onStarChange) {
    if (PSEUDO_TILES[id]) return PSEUDO_TILES[id](onStarChange);
    const reg = FM.fxRegistry.get(id);
    return reg ? tile(reg, onStarChange) : null;
  }

  // navigator.clipboard needs a secure context — hidden-textarea copy covers plain file:// use.
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { if (FM.toast) FM.toast('Copy failed. Export from a saved preset later', 1800); }
    ta.remove();
  }

  // The layer this browser is adding to, re-read from the LIVE scene. The overlay caches _layer at
  // open(), and a delete or an undo rebuilds layer objects — addEffect has always re-resolved by id
  // for that reason, and a preview rendered from a detached object would be a picture of a layer
  // that no longer exists.
  function liveLayer() { return (FM.scene && _layer) ? FM.scene.layers.find(l => l.id === _layer.id) : null; }

  /* A PRESET ROW IS AN EXIT TOO (queue 690). Queue 389 made every way out of the browser mean Done — the X, the backdrop,
     the Visual/Filters/Audio switch — because his report was eight numbered badges and *"The effects selected here still
     don't do anything at allllllllllllllllll"*. The rows in a presets sheet were the one exit that was missed: each called
     addEffect on its own, whose close() empties the picks, so picking Gaussian Blur and Zoom Blur and then holding Shake
     for its Beat Slam landed ONLY the Shake and threw the two numbered picks away without a word — while the Done button
     at the top of the very same sheet adds them. With picks on the board the row joins them: his picks in their numbered
     order, then the preset he tapped, in one commit (one undo step, one toast). With nothing picked it is exactly the
     single add it always was. The Default row goes the same way — it is a preset row with no preset. */
  function addFromSheet(id, preset) {
    if (_picked.length) { commitPicks({ id: id, preset: preset || null }); return; }
    addEffect(id, preset);
  }

  // Full-cover preset sheet for one effect (same chrome as the category view, incl. the
  // depth-tracked pause of the featured auto-scroll).
  FM._fxOpenPresets = function (reg) { return openPresets(reg); };   // suite seam (queue 407)
  function openPresets(reg) {
    if (_m5) { if (_m5.kind === 'hold') return; m5End('cancel'); }   // #1255 M5: today's hold stands down while M5's is up (its card holds Presets)
    if (!FM.effectPresets) return;
    const view = el('div', 'fxb-catview');
    _catDepth++; stopAuto();
    const closeView = () => {
      const _t0 = performance.now(), _q0 = (FM.fxThumbs && FM.fxThumbs.queueState) ? FM.fxThumbs.queueState().queued : 0;
      view.remove(); if (--_catDepth <= 0) { _catDepth = 0; if (_featRow && _featRow.isConnected) startAuto(_featRow); }
      backReport((typeof cat !== 'undefined' && cat && cat.label) ? cat.label : (typeof reg !== 'undefined' && reg && reg.label) ? reg.label + ' presets' : 'Favourites', _t0, _q0);   // queue 712: category / presets sheet / favourites
    };
    tapOutToClose(view, closeView);
    view.appendChild(subTop(reg.label, closeView));
    // What it does, then the words it answers to. Holding a tile is the one moment someone is asking
    // "what IS this?", so the answer goes above the presets rather than after them.
    if (reg.desc) {
      const d = el('div', 'fxb-desc'); d.textContent = reg.desc; view.appendChild(d);
    }
    if (reg.tags && reg.tags.length) {
      const tw = el('div', 'fxb-tags');
      reg.tags.slice(0, 10).forEach(function (t) { tw.appendChild(el('span', 'fxb-tag', t)); });
      view.appendChild(tw);
    }

    const scroller = el('div', 'fxb-catview-scroll');
    const list = el('div', 'fxp-list');

    /* Every thumb in this sheet is a picture of THE SELECTED LAYER with that preset on it (Ezra:
     * "the presets menu should show a preview of what the layer will look like when you add the
     * effects"). Decided ONCE for the sheet, not per row: canPreviewLayer renders the frame with and
     * without the layer to find out whether the layer contributes any pixels at all, and asking it
     * six times would render it six times — it is memoised per scene signature, but the sheet also
     * wants a single honest answer to put on screen. */
    const target = liveLayer();
    const onLayer = !!(target && FM.fxThumbs && FM.fxThumbs.canPreviewLayer && FM.fxThumbs.canPreviewLayer(target, reg.type));
    if (target && !onLayer) {
      const why = (FM.fxRegistry.supportsLayer && !FM.fxRegistry.supportsLayer(reg.id, target))
        ? ('“' + reg.label + '” can’t apply to a ' + (target.type || 'layer') + ' layer')
        : 'nothing of this layer is on screen at the playhead';
      list.appendChild(el('div', 'fxp-note', 'Previews below use a sample: ' + why + '.'));
    }

    // One tappable preset row: live animated thumb + name + duration badge + description.
    function presetRow(preset, mine) {
      const row = el('button', 'fxp-row');
      const th = el('div', 'fxb-thumb fxp-thumb'); th.dataset.cat = reg.category;
      const cv = el('canvas', 'fxb-thumb-cv');
      th.appendChild(cv);
      if (FM.fxThumbs && FM.fxThumbs.mountPreset) FM.fxThumbs.mountPreset(cv, preset, onLayer ? target : null);
      row.appendChild(th);
      const txt = el('div', 'fxp-txt');
      const nameLine = el('div', 'fxp-name', preset.name);
      nameLine.appendChild(el('span', 'fxp-dur', preset.dur > 0 ? (+preset.dur.toFixed(2)) + 's' : 'constant'));
      txt.appendChild(nameLine);
      if (preset.desc) txt.appendChild(el('div', 'fxp-desc', preset.desc));
      row.appendChild(txt);
      if (mine) {
        const del = el('span', 'fxp-del', '✕'); del.title = 'Delete this preset';
        if (FM.drawnX) FM.drawnX(del, 16);   // queue 965: one drawn ✕ for the app
        del.addEventListener('click', (e) => {
          e.stopPropagation();
          FM.effectPresets.remove(preset.id);
          row.remove();
          if (FM.toast) FM.toast('Preset deleted', 1100);
        });
        row.appendChild(del);
      }
      row.addEventListener('click', () => addFromSheet(reg.id, preset));
      return row;
    }

    // Plain add row first — the sheet must never be a dead-end vs a normal tap.
    const plain = el('button', 'fxp-row');
    const pth = el('div', 'fxb-thumb fxp-thumb'); pth.dataset.cat = reg.category;
    const pcv = el('canvas', 'fxb-thumb-cv'); pth.appendChild(pcv);
    // Same rule for the plain-add row: your layer with the effect at its defaults, or the sample
    // tile (with its demo overrides) when the layer has nothing to show.
    if (FM.fxThumbs) {
      if (onLayer && FM.fxThumbs.mountLayerFx) FM.fxThumbs.mountLayerFx(pcv, reg.type, target);
      else FM.fxThumbs.mount(pcv, reg.type);
    }
    plain.appendChild(pth);
    const ptxt = el('div', 'fxp-txt');
    ptxt.appendChild(el('div', 'fxp-name', 'Default'));
    // The effect's own sentence when it has one — far more use than "Plain <name> at its normal settings".
    ptxt.appendChild(el('div', 'fxp-desc', reg.desc || ('Plain ' + reg.label + ' at its normal settings')));
    plain.appendChild(ptxt);
    plain.addEventListener('click', () => addFromSheet(reg.id, null));
    list.appendChild(plain);

    const pools = FM.effectPresets.for(reg.type);
    if (pools.mine.length) {
      const sec = el('div', 'fxb-sec-title fxp-sec', 'Your presets');
      // The shipping hand-off: copies ALL your presets (every effect) as JSON — paste them to
      // Claude to bake into the app so every install gets them.
      const exp = el('button', 'fxp-export', 'Export all');
      exp.title = 'Copy all your presets as code (to ship them into the app)';
      exp.addEventListener('click', (e) => {
        e.stopPropagation();
        const code = FM.effectPresets.exportCode();
        const done = () => { if (FM.toast) FM.toast('Copied ' + FM.effectPresets.custom().length + ' preset(s). Paste to Claude to ship them into the app', 3200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, () => fallbackCopy(code, done));
        else fallbackCopy(code, done);
      });
      sec.appendChild(exp);
      list.appendChild(sec);
      pools.mine.forEach(p => list.appendChild(presetRow(p, true)));
    }
    if (pools.shipped.length) {
      list.appendChild(el('div', 'fxb-sec-title fxp-sec', 'Presets'));
      pools.shipped.forEach(p => list.appendChild(presetRow(p, false)));
    }
    if (!pools.mine.length && !pools.shipped.length) {
      /* SAY WHICH presets are missing, and name the exact action (queue 407 clause 1, and the same
         confusion as queue 406). Ezra: "when I load into one and then save it as a preset it doesn't get
         rid of the thing in the presets menu explaining what to do."
         It is not stuck — this list holds presets saved from THIS EFFECT's own ⋯, and he had saved a
         LAYER preset or an effects-only one, which live in different stores and never appear here. The old
         wording ("No presets for X yet — … ⋯ → Save as preset") read as "you have not saved anything",
         and pointed at a menu item whose label no longer exists. Naming the scope and the current label
         makes the message true and makes it obvious what would clear it. */
      list.appendChild(el('div', 'fxb-empty', 'No ' + reg.label + ' presets yet. These are saved from ' + reg.label + '’s own ⋯ → “Save this effect as preset…”. Whole-look and effects-only presets live in the layer’s Presets card instead.'));
    }
    scroller.appendChild(list);
    view.appendChild(scroller);
    root.appendChild(view);
  }

  // A tappable effect tile (thumb + name + ★ favourite toggle).
  /* ⚠️ FOUR EFFECTS DO NOTHING AT THEIR OWN DEFAULTS, AND NOTHING SAID SO (queue 529, and it is the
     only explanation that survived verifying the whole pick path).
     v10.32 measured every Colouring effect at the parameters `makeInstance` gives it: 39 of 43 change
     about half the frame, and these four change **ZERO pixels**, because each needs an input the default
     cannot invent — a colour to replace, a grade to match, a band to move, a threshold to cross.
     They are picked, they land on the layer, and the canvas does not move. From the outside that is
     indistinguishable from being ignored, which is Ezra's report three times over: *"You got the effects
     I have selected working at one point but now they aren't again"*, with eight badges on screen.
     ⚠️ THIS IS A LABEL, NOT NEW DEFAULTS. Giving filters better starting values is the HELD item he
     asked me not to start (*"most of our filters I kind of just like basic when you first add them"*),
     and this deliberately does not touch it — it only stops silence being mistaken for a broken pick.
     ⚠️ The suite keeps its OWN copy of this list on purpose (KNOWN_NOOP), measured from the render
     rather than read from here, and asserts the two agree — so fixing one of these four fails loudly
     until both are updated, instead of the label quietly lying. */
  const NEEDS_INPUT = { darkglow: 1, replacecolor: 1, hslbands: 1, matchgrade: 1 };
  FM._fxNeedsInput = function (id) { return !!NEEDS_INPUT[id]; };
  FM._fxNeedsInputList = function () { return Object.keys(NEEDS_INPUT).sort(); };
  /* ⚠️ AND AN EFFECT WHOSE SOURCE LAYER IS EMPTY NEEDS ONE TOO — queue 599, DERIVED rather than listed.
     Found by sweeping: `lumamatte` and `compoundblur` change **0 pixels** on a real moving video clip
     with a passing control, and the reason is not subtle — each takes a **`source: layer` parameter that
     defaults to an empty string.** They cannot do anything until you point them at a layer, and **neither
     was marked.**
     ⚠️ **DERIVED, NOT ADDED TO THE LIST.** Putting two more names in NEEDS_INPUT would fix today and fall
     behind the next effect that takes a source — the same rot the preload list in js/fx-thumbs.js
     suffered (queue 359: "a literal array ... had fallen four behind"). **Asking the registry means any
     future source-taking effect is covered the day it is written.**
     ⚠️ **A `layer` param is the ONLY kind that can be proven empty this way** — a range or a segment
     always has a usable value, so this cannot misfire on an ordinary parameter. */
  function needsSourceLayer(id) {
    let ps = null;
    try { ps = FM.fxRegistry.paramsOf(id); } catch (e) { return false; }
    if (!Array.isArray(ps)) return false;
    const src = ps.filter(function (p) { return p && p.type === 'layer'; });
    if (!src.length) return false;
    // An effect whose layer picker is OPTIONAL works without one — Squish squashes against the frame by default and
    // only uses "Collide with" when Collide says so (queue 539) — so it is not "Needs a setting". The def says which.
    const _def = (FM.EFFECTS || []).find(function (d) { return d && d.type === id; });
    if (_def && _def.layerOptional) return false;
    let inst = null;
    try { inst = FM.fxRegistry.makeInstance(id); } catch (e) { return false; }
    if (!inst || !inst.params) return false;
    return src.every(function (p) { const v = inst.params[p.key]; return v === '' || v == null; });
  }
  FM._fxNeedsSource = needsSourceLayer;   // seam: the suite asks the real rule
  function needsInputHint(id) {
    return (NEEDS_INPUT[id] || needsSourceLayer(id)) ? el('span', 'fxb-needs', 'Needs a setting') : null;
  }

  /* ---- SAY IT BEFORE HE SPENDS THE PICK (queue 572) ---------------------------------------------
   * Ezra, for the fourth time: *"These effects still don't work, you've tried to fix it so many times,
   * what's going on?"* — with a screenshot of THIS browser and eight effects selected on white text.
   * **The effects are not broken and four attempts have now been spent proving that.** MEASURED on his
   * exact case (white text "0.00", 240x180, default instances): Brightness 1.3, Contrast 1.3 and
   * Grayscale change **0 pixels**, while Sepia changes 2,257, Invert 2,454 and Glow 12,346. A white
   * SHAPE behaves identically, so it is nothing to do with text — **those three cannot move pure
   * white.** Brightness 1.3 on 255 is 255.
   * **The bug is WHEN the app says so.** It already knows: put those three on the layer and the effects
   * STACK tags all three "does nothing here" (js/inspector.js, via FM.fxDeadOnLayer). But that is the
   * stack — his screenshot is the BROWSER, where he picks. So the flow was: choose eight, press Add, go
   * back, and only then discover three were never going to do anything. Silence until it is too late to
   * matter reads exactly like being ignored.
   * So the same proof is asked at PICK time and shown on the tile, in the marker slot queue 529 already
   * built for "Needs a setting" — the entry is explicit that this reuses that surface rather than
   * inventing a second one.
   * ⚠️ **It is PROVEN, never guessed.** FM.fxDeadOnLayer pushes one pixel of the layer's flat colour
   * through the shipped filter string and only answers when nothing moved, so a tile can never be
   * labelled dead on a hunch. Anything it cannot prove stays silent.
   * ⚠️ **A default instance, tested ON TOP of the layer's current stack.** makeInstance gives what a tap
   * would actually add, and fxDeadOnLayer treats an instance that is not in the list as appended — so
   * the answer accounts for what is already on the layer, which is the honest question.
   * ⚠️ **Cached per layer AND per stack depth.** This runs once per tile and the browser draws a lot of
   * them; the key changes the moment the layer or its effect count does, so the label cannot go stale
   * behind an add or a delete. */
  /* ---- THE MOTION FAMILY (queue 598) — the gap FM.fxDeadOnLayer cannot see -----------------------
   * `fxDeadOnLayer` proves an effect dead by pushing one PIXEL through the filter string, so it can only
   * ever reason about COLOUR. The two motion blurs are dead for a different reason — nothing is moving —
   * and it has no way to know. MEASURED at v13.05: on a still shape both change **0 pixels**, and the
   * browser said nothing about either.
   * ⚠️ **THE APP ALREADY KNEW AND SAID IT IN THE WRONG PLACE.** `objectblur`'s own registry description
   * ends *"It does nothing on a layer that is not moving."* That is the fact, sitting in a paragraph he
   * reads AFTER picking. This is the fourth time the same shape has come up (#572, #578, #595, #597).
   * ⚠️ **CLAIMED ONLY WHEN PROVABLE, matching the standard next door.** A video layer's picture moves by
   * itself, and an effect can move a layer without touching its transform — so this only speaks up for a
   * layer that CANNOT move: a shape or text, no animated transform channel, and nothing else in the
   * stack. Anything less certain stays silent, exactly like the colour check. */
  const MOTION_FX = {
    objectblur: 'This layer never moves, so there is no movement to smear. Animate its position, scale or rotation first.',
    motionflow: 'Nothing moves inside this layer, so there is nothing to blur. It reads the picture frame to frame.',
    /* #966 B17: it drags the picture along what MOVES, frame to frame — on a still layer nothing is dragged, and the picture shows
       unchanged. Same certainty as the footage blur above (cannotMove is the same test). */
    moshbloom: 'Nothing moves inside this layer, so there is nothing to drag the picture along and it shows unchanged. It reads the picture frame to frame: put it on video, or on a layer that moves.',
  };
  function cannotMove(layer) {
    /* ⚠️ A STILL PHOTO DOES NOT MOVE BY ITSELF EITHER (queue 863). This read "shape or text, otherwise it
     * moves" with the comment "video moves by itself" — true of VIDEO, whose picture changes frame to
     * frame, and false of an IMAGE, which is as still as a rectangle. So the two motion effects were
     * badged "this layer never moves" on a shape and said NOTHING on a photograph in the identical
     * situation: measured in the running app, `objectblur` on a never-animated shape returns "This layer
     * never moves, so there is no movement to smear", and on a never-animated image returns nothing.
     * That is the exact shape of every "I added it and nothing happened" report — and a photograph is the
     * commonest layer in the app. A VIDEO still returns false here, which is the reason the line exists. */
    if (!layer || (layer.type !== 'shape' && layer.type !== 'text' && layer.type !== 'image')) return false;
    if ((layer.effects || []).length) return false;                                   // an effect can move it
    if (layer.parent) return false;                                                     // queue 746: a child rides its parent's motion — fx-thumbs walks the chain the same way
    if (layer.type === 'text' && FM.textHasAnim && FM.textHasAnim(layer)) return false;   // queue 795: a text animator moves every glyph — the badge said "never moves" over it
    const tr = layer.transform || {};
    const anim = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation', 'rotationX', 'rotationY', 'skewX', 'skewY', 'anchorX', 'anchorY', 'z']   // queue 746: an animated anchor or depth moves it too
      .some(k => FM.isAnimated && FM.isAnimated(tr[k]));
    if (anim) return false;
    if (layer.behaviors && layer.behaviors.length) return false;                      // wiggle et al move it
    if (layer.wiggle && layer.wiggle.enabled) return false;
    return true;
  }

  /* ── THREE FAMILIES THE APP COULD ALWAYS HAVE EXPLAINED, AND NEVER DID (queue 906/907) ──────────
   * Every one of these was found by rendering a category onto one of HIS photographs and looking at
   * it (#859 clause 1), then measuring what the eye saw. Every condition below was verified by
   * experiment before it was written — not read off the source and assumed — because two of them
   * looked settled and were wrong:
   *  · Drop Shadow measured 0 whether the layer filled the frame or not, which said "it never works
   *    on a photo". It was a BLACK shadow on a BLACK background. On white: 0 at full frame, 19.04 at
   *    half size. So "the layer fills the frame" is the condition, and the first reading was the test.
   *  · Backdrop Clone was assumed to need "something behind"; measured, alone it renders 100% BLACK
   *    and with one shape behind it clones it exactly (mean RGB 204,51,102 for a #cc3366 shape).
   * That last one is worse than a silent no-op: his picture is REPLACED BY BLACK, which reads as the
   * app breaking rather than as an effect with nothing to work on. */
  const COVERS_FRAME_FX = {
    fillbehind: 'This layer already fills the frame, so there is no empty space behind it to fill.',
    dropshadow: 'This layer fills the whole frame, so its shadow falls outside the edges where you cannot see it. Shrink the layer first.',
    /* queue 908, and it nearly went in as something far worse. Judging 3D by eye, Depth Push rendered
     * IDENTICALLY to the untouched photo — and a sweep of its own controls said it stayed at zero even
     * with depth at 100, which reads as "this effect is completely dead". It is not: the fixture was
     * full-frame, where the extruded sides fall outside the edges exactly as Drop Shadow's does.
     * Measured at half scale: 9.89 on a dark background, 35 on a light one, 49.49 at depth 100.
     * So it belongs in this family, and "Depth Push does nothing at any setting" would have been a
     * false accusation against a working effect. */
    rasterextrude: 'This layer fills the whole frame, so the solid sides it builds fall outside the edges where you cannot see them. Shrink the layer first.',
    /* queue 910, from judging Repeat by eye. Tiles repeats the layer INTO the space around it, so a
     * layer that already reaches every edge has nowhere to tile. Measured as a clean gradient rather
     * than a cliff, which is what makes coverage the right condition: 0 at full frame, 6.46 at 95%,
     * 17.7 at 85%, 29 at 70%, 35.45 at half. */
    tiles: 'This layer already reaches every edge, so there is no room around it to repeat into. Shrink the layer first.',
  };
  const NEEDS_FOOTAGE_FX = {
    temporaldenoise: 'This layer has no footage to compare frames across, so there is no grain to melt. It works on video.',
    framestutter: 'This layer has no footage to hold and repeat: every frame of it is the same picture. It works on video.',
  };
  /* #966 B53: Deflicker evens out brightness that CHANGES from frame to frame, so it needs a picture that changes. Narrower than
     NEEDS_FOOTAGE_FX on purpose (silent unless certain): only a photo, shape or text with NOTHING in its effect stack — an Exposure
     or a Flash (darken) already on it can make it flicker, and then this is exactly the effect to add. A video, a group, or any layer
     with an effect says nothing. (Not read: a shape whose fill colour is keyframed to flash would be badged — rare enough to name
     here rather than guess at.) */
  const STEADY_FX = {
    deflicker: 'Nothing on this layer changes brightness from frame to frame, so there is no flicker to even out. It works on video, or on a layer with a flashing effect under it.',
  };
  const NEEDS_BACKDROP_FX = {
    copybg: 'There is nothing behind this layer to copy, so it comes out black. Put a layer underneath it first.',
    magnifybg: 'There is nothing behind this layer to magnify, so it comes out black. Put a layer underneath it first.',
  };
  /* Is there any layer BEHIND this one? Measured, not assumed: index 0 is the FRONT, so "behind"
     means a higher index. Deliberately conservative — it claims only when the array holds nothing at
     all after this layer, never when something behind is merely hidden or not yet started, because
     those are answers that change with the playhead and a badge that flickers is worse than none. */
  function nothingBehind(layer) {
    const ls = (FM.scene && FM.scene.layers) || [];
    const i = ls.indexOf(layer);
    return i >= 0 && i === ls.length - 1;
  }

  let _deadCache = new Map();
  function deadHereWhy(id) {
    if (NEEDS_INPUT[id] || needsSourceLayer(id)) return null;   // that tile already carries the other marker
    if (!FM.fxDeadOnLayer || !FM.fxRegistry || !FM.fxRegistry.makeInstance) return null;
    const layer = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
    if (!layer) return null;
    // A layer this effect cannot go on at all is a DIFFERENT message, already given at add time.
    if (FM.fxRegistry.supportsLayer && !FM.fxRegistry.supportsLayer(id, layer)) return null;
    /* ⚠️ THE KEY CARRIES "CAN THIS LAYER MOVE", AND LEAVING IT OUT WAS A REAL BUG — caught by the
       control while adding the motion family. Animating a layer changes the ANSWER for the two motion
       blurs and changes neither the layer id nor its effect count, so a cached "it never moves" would
       have survived him keyframing the thing and gone on lying. Any input to the answer belongs in the
       key; this one is a boolean, so it costs nothing. */
    /* ⚠️ AND THE LAYER'S COLOUR IS IN THE KEY TOO (queue 603), for exactly the reason the note above
       gives about movement: it is an INPUT to the answer. Without it, a shape that was WHITE when the
       picker first cached "layer has no colour" kept that badge after he coloured it in — the effect
       would then work perfectly while the tile went on saying it could not. Caught by the control half
       of the 603 test ("a badge that always fires tells him nothing") on its first run, which is the
       whole argument for writing the control. */
    /* queue 859: the colour component is now FM._fxProbeKey, not FM.flatColorOf. Same reason the note
       above gives, extended to photographs: flatColorOf is null for EVERY image, so a photo's key was
       "-" whatever picture was in it, and two different photos — or one photo replaced by another —
       shared a cache slot and inherited each other's badges. _fxProbeKey carries a signature of the
       colours actually sampled, and still returns the plain hex for a flat fill, so nothing about the
       shape/text path changes. */
    /* queue 906: …and "does this layer already fill the frame" is an input too, for Backfill and only
       for Backfill. Leaving it out would be the SAME bug the two notes above record: he scales the
       photo down, the effect starts having something to fill, and a cached "no empty space" badge
       goes on lying. Computed only for that one id, because it costs a layer CTM and every other tile
       would pay for an answer it never reads. */
    /* …computed ONLY for the ids that read them, because each costs something no other tile wants:
       coverage costs a layer CTM, and the backdrop answer changes when he adds or removes any layer. */
    const covered = (COVERS_FRAME_FX[id] && FM._fillBehindCovered)
      ? (FM._fillBehindCovered(layer, FM.time, FM.scene) ? '|C' : '|c') : '';
    const behind = NEEDS_BACKDROP_FX[id] ? (nothingBehind(layer) ? '|B0' : '|B1') : '';
    const key = layer.id + '|' + ((layer.effects || []).length) + '|' + (cannotMove(layer) ? 'S' : 'M')
              + '|' + (FM._fxProbeKey ? (FM._fxProbeKey(layer) || '-') : (FM.flatColorOf ? (FM.flatColorOf(layer) || '-') : '?')) + covered + behind + '|' + id;
    if (_deadCache.has(key)) return _deadCache.get(key);
    // The motion family first — it is a cheaper question than pushing a pixel through a filter.
    if (MOTION_FX[id] && cannotMove(layer)) { _deadCache.set(key, MOTION_FX[id]); return MOTION_FX[id]; }
    /* ── queue 906: two more effects the app KNEW were dead and never said so ────────────────────
     * Found by judging the Blur category by eye on a photograph (#859 clause 1) and then measuring
     * what the eye saw: of 19 blur effects, five render nothing on a still photo. Three already say
     * why — Motion Blur (Object) and (Footage) via the motion family above, Compound Blur via its
     * "Needs a setting" marker. These two said NOTHING, and in both cases the condition was already
     * written down somewhere in this codebase:
     *  · Backfill — the renderer has called fillBehindCovered() every frame since it shipped, purely
     *    to skip the work, and the registry's own description ends "Does nothing if the layer already
     *    covers the canvas". Asked through FM._fillBehindCovered so this cannot drift from the test
     *    the renderer actually uses.
     *  · Temporal Denoise — its description says "For low-light footage" and it averages across
     *    FRAMES. A photograph, a shape or a line of text has one frame, so there is nothing to
     *    average. Same certainty as the motion family, which is already badged.
     * Both are conservative in the same direction as everything else here: silent unless certain. */
    if (COVERS_FRAME_FX[id] && FM._fillBehindCovered && FM._fillBehindCovered(layer, FM.time, FM.scene)) {
      const w = COVERS_FRAME_FX[id]; _deadCache.set(key, w); return w;
    }
    if (NEEDS_FOOTAGE_FX[id] && layer.type !== 'video') {
      const w = NEEDS_FOOTAGE_FX[id]; _deadCache.set(key, w); return w;
    }
    // the effect count is in the key, so adding a flashing effect under it lifts this at once
    if (STEADY_FX[id] && (layer.type === 'image' || layer.type === 'shape' || layer.type === 'text') && !(layer.effects || []).length) {
      const w = STEADY_FX[id]; _deadCache.set(key, w); return w;
    }
    if (NEEDS_BACKDROP_FX[id] && nothingBehind(layer)) {
      const w = NEEDS_BACKDROP_FX[id]; _deadCache.set(key, w); return w;
    }
    let why = null;
    try {
      const inst = FM.fxRegistry.makeInstance(id);
      if (inst) why = FM.fxDeadOnLayer(inst, layer, FM.time);
    } catch (e) { why = null; }                       // never break the browser over a hint
    if (_deadCache.size > 400) _deadCache = new Map();
    _deadCache.set(key, why);
    return why;
  }
  FM._fxDeadHereWhy = deadHereWhy;                    // seam: the suite asks the real thing, not a copy
  /* WHAT THE BADGE SAYS IS THE WHOLE FIX (queue 603). It used to read "does nothing here" with the
   * REASON in `title` — a hover tooltip, which a phone cannot show. So the app knew exactly why and
   * put it in the one place he could never reach, and "does nothing here" reads as *this effect is
   * broken*, not *your layer is white*. That is three angry reports, the last of them: "none of the
   * black and white filters actually make anything black and white STILL … a lot of effects like
   * saturation just don't fucking work".
   * MEASURED, and he was right about what he saw and wrong about the cause: on a WHITE shape —
   * which is what every one of his screenshots shows — grayscale takes 255,255,255 to 255,255,255,
   * saturation and hue likewise. Nothing is broken. White has no colour to remove. On a coloured
   * layer all four work (measured: 224,96,60 → 121,121,121 for grayscale).
   * ⚠️ THIS IS THE #129 LESSON REPEATING — "the app worked out the answer and then wrote it somewhere
   * you could never read it". Same fix: say it where he is, in words that name the cause.
   * The badge now carries the SHORT cause, and a tap gives the full sentence (the tappable toast from
   * v11.83). `title` stays for the desktop hover, which was never the broken half. */
  function deadShortLabel(why) {
    if (/no colour to work on/i.test(why)) return 'layer has no colour';
    if (/already pure white/i.test(why)) return 'layer is pure white';
    if (/already pure black/i.test(why)) return 'layer is pure black';
    if (/never moves|does not move|cannot move|nothing moves/i.test(why)) return 'layer never moves';   // queue 744: Motion Blur (Footage) says "Nothing moves inside this layer" and fell to the label queue 603 removed
    if (/at this value/i.test(why)) return 'no change at this value';
    if (/no flicker/i.test(why)) return 'nothing flickers here';   // #966 B53 Deflicker on a still layer
    return 'does nothing here';
  }
  function deadHereHint(id) {
    const why = deadHereWhy(id);
    if (!why) return null;
    const s = el('span', 'fxb-needs fxb-dead', deadShortLabel(why));
    s.title = why;
    /* Tappable, and it must NOT also pick the effect — the badge sits inside the tile, whose own tap
       adds or picks. A tap here is a question about the tile, not a choice of it. #1077: so the answer says how to choose it anyway. */
    s.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); if (FM.toast) FM.toast(why + ' Tap the picture to add it anyway.', 5200); });
    s.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); });
    return s;
  }
  FM._fxDeadShortLabel = deadShortLabel;   // seam: the suite asserts the wording, not a copy of it

  function tile(reg, onStarChange) {
    const wrap = el('button', 'fxb-tile'); wrap.title = reg.label;
    if (NEEDS_INPUT[reg.id] || needsSourceLayer(reg.id)) wrap.title = reg.label + ': does nothing until you give it a setting';
    wrap.appendChild(thumb(reg));
    wrap.appendChild(el('span', 'fxb-tile-name', reg.label));
    // queue 572: the "Needs a setting" marker, or — when the app can PROVE it — "does nothing here",
    // said before the pick rather than after it. One marker, never two: they cannot both apply.
    { const h = needsInputHint(reg.id) || deadHereHint(reg.id); if (h) { wrap.appendChild(h); if (h.title) wrap.title = reg.label + ': ' + h.title; } }
    wrap.appendChild(starFor(reg.id, onStarChange));
    wrap.addEventListener('click', guardedAdd(wrap, reg.id));
    attachLongPress(wrap, reg);   // hold (or right-click) → preset sheet
    m5Attach(wrap, reg);          // #1255 M5: under the look, hold = the big preview (a phone); point = the preview (a computer)
    return wrap;
  }

  // Section A — auto-scrolling, swipeable "New" carousel.
  function buildFeatured() {
    const sec = el('div', 'fxb-section');
    /* "New", not "Featured" (queue 445, clause 1). Ezra: "in the effects menu change the featured row to
       New". It is the honest word for what the row actually is — FX_FEATURED leads with the newest
       effects, so "Featured" was promising an editorial pick the list does not make. */
    sec.appendChild(el('div', 'fxb-sec-title', 'New'));
    const row = el('div', 'fxb-featured');
    /* …and nothing whose id is also a FILTER's (queue 318). Cleaning FM.FX_FEATURED fixes today; this
       is what stops it coming back, because that list is appended to and the collision lives in a
       different file — an effect and a ready-made filter can share an id (the filter is built FROM the
       effect), and the carousel then shows a tile wearing the filter's name on the tab whose whole job
       is to not be the Filters tab. */
    (FM.FX_FEATURED || []).map(id => FM.fxRegistry.get(id)).filter(Boolean)
      .filter(reg => !(FM.filters && FM.filters.get && FM.filters.get(reg.id)))
      .forEach(reg => {
      const card = el('button', 'fxb-card'); card.title = reg.label;
      // …and the New carousel gets it too (queue 572). A dead pick is just as silent from up here, and
      // this row is the first thing on the screen.
      { const h = needsInputHint(reg.id) || deadHereHint(reg.id); if (h) { card.appendChild(h); if (h.title) card.title = reg.label + ': ' + h.title; } }
      card.appendChild(thumb(reg));
      card.appendChild(el('div', 'fxb-card-name', reg.label));
      card.appendChild(starFor(reg.id, rerenderPaged));   // the featured row had no ★ at all, so the newest effects — which lead FX_FEATURED — were exactly the ones you could not favourite (#62)
      card.addEventListener('click', guardedAdd(card, reg.id));
      attachLongPress(card, reg);
      m5Attach(card, reg);   // #1255 M5, as the tiles
      row.appendChild(card);
    });
    // pause auto-scroll while he is using it, and for a while after (queue 931 — see FM.carouselPause below)
    FM.carouselPause(row, () => autoPauseUntil, (t) => { autoPauseUntil = t; });
    sec.appendChild(row);
    /* A mouse pages it with ‹ › (queue 977: "on pc without trackpad there seems to be no way to slide the new section in
       effects menu"). The rail is this section, so the row keeps its parent (917.13 finds the title through
       row.parentElement). A page turn holds the auto-scroll first: its 30 ms tick writes scrollLeft and would cancel the
       smooth scroll halfway. */
    if (FM.railArrows) FM.railArrows(sec, row, { item: '.fxb-card', onPage: () => { autoPauseUntil = Math.max(autoPauseUntil, perfNow() + CAROUSEL_PAUSE_MS); } });
    return { sec: sec, row: row };
  }

  /* Section B — RECENTS, and the door to the Favourites browser (queue 92).
   *
   * This used to be a sideways PAGER: Recents was page 1 and your favourites were pages 2, 3… behind
   * a swipe right, with page dots. Ezra: "remove the feature of swiping right to see ur faves, just
   * make it if you swipe [up] on recents it does a clean little animation and opens up the faves
   * menu you have just built." He is right that it was the wrong door — three grey dots are not an
   * affordance, and the favourites you had starred were invisible until you swiped at something that
   * did not look swipeable.
   *
   * So the section is now exactly what its title says, and favourites live in ONE place: the
   * full-screen browser from queue 74, reachable two ways — pull the block down, or tap the strip.
   * The strip stays because a gesture nobody told you about is how Group ended up unreachable on the
   * PC (queue 53); the gesture is the fast path, not the only path.
   *
   * NOTE the sideways pager still exists in js/audio-fx-browser.js for AUDIO effects, and it still
   * uses .fxb-pager/.fxb-page/.fxb-dots — which is why those CSS rules are scoped to #afx-browser
   * now rather than deleted. */
  function buildPaged(rerender) {
    const sec = el('div', 'fxb-section fxb-recents');   // .fxb-recents is rerenderPaged's anchor — it used to key off .fxb-pager, which no longer exists
    sec.appendChild(el('div', 'fxb-sec-title', 'Recents'));
    const recents = readList(RECENTS_KEY);
    const favs = readList(FAV_KEY);          // only for the strip's count now, not for paging

    /* The hint that is revealed in the gap the block leaves as you pull it down. It sits BEHIND the
     * block (negative margin, so it takes no layout space) and is uncovered rather than animated in,
     * which is what makes the gesture read as pulling a drawer open instead of nudging a box. */
    const hint = el('div', 'fxb-pullhint');
    hint.innerHTML = '<span class="fxb-pullhint-ico">★</span><span class="fxb-pullhint-txt">Faves</span>';
    sec.appendChild(hint);

    const body = el('div', 'fxb-recents-body');   // the part that MOVES; the hint must stay put
    if (!recents.length) body.appendChild(el('div', 'fxb-empty', 'No recent effects yet'));
    else {
      const grid = el('div', 'fxb-grid');
      recents.forEach(id => { const t = tileForId(id, rerender); if (t) grid.appendChild(t); });
      body.appendChild(grid);
    }

    const grab = el('button', 'fxb-favmore');
    grab.type = 'button';
    // "Don't name it all faves, just faves" (#124) — it was "All favourites", and the "All" was doing
    // no work: there is only one faves screen, so the word only ever added length to a 11px caps label.
    /* A REAL BUTTON, NOT A NOTCH (queue 462). Ezra: *"Make the faves menu a big button and not just
       this small notch, and give it some nice shiny golden background colours"*.
       The star is the same mark that flags a favourite on every tile, so the button says what it opens
       without needing the word — and it is what earns the gold. The grab bar stays, small and above the
       face: the pull-down gesture is a real feature (queue 74) and removing its only affordance would
       hide it, but it is no longer the whole control. */
    grab.innerHTML = '<span class="fxb-favmore-bar"></span>'
      + '<span class="fxb-favmore-face">'
      +   '<svg class="fxb-favmore-star" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
      +     '<path d="M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.75L12 16.9l-5.2 2.7 1-5.75-4.2-4.1 5.8-.85z"/>'
      +   '</svg>'
      +   '<span class="fxb-favmore-txt">Faves' + (favs.length ? ' \u00b7 ' + favs.length : '') + '</span>'
      +   '<span class="fxb-favmore-chev">\u25be</span>'
      + '</span>';
    grab.title = 'Pull up (or tap) for your faves, with sorting';
    emFaves(grab);
    grab.addEventListener('click', () => openFavourites());   // a drag that ended here never reaches this: attachFavPull swallows that click in the capture phase
    body.appendChild(grab);
    sec.appendChild(body);

    attachFavPull(sec, body, hint);
    return sec;
  }

  /* ---- the pull-down itself --------------------------------------------------------------------
   * Mechanics are the house ones rather than new inventions: the claim rules come from makeSwipeDown
   * (js/mobile.js:80) — 6px with axis dominance, bail on any upward move, setPointerCapture once
   * claimed, listeners on window, pointercancel NEVER commits — and the damping curve comes from the
   * home overpull (js/home.js:386), Math.pow(dy, 0.78) capped, because a pull that follows the finger
   * 1:1 feels like the section has come loose.
   *
   * IT IS GATED ON BEING AT THE END OF THE SCROLLER (see atEnd), and that is the whole reason this can
   * be a bare gesture on the block at all.
   * DIRECTION FLIPPED AT v8.06 (queue 204), and the gate did NOT simply flip with it. This was built as
   * a pull-DOWN gated on `scrollTop <= 0`: down at the top of a scroller is free, because there is
   * nothing left to scroll up to. Ezra then asked twice for UP — "it still needs to be added that
   * swiping up on the recents menu in effects opens the faves menu" — and up is only free at the OTHER
   * end, where there is nothing left to scroll down to. Negating the gate instead of mirroring it would
   * have claimed the scroll direction in the middle of the list and made the browser unscrollable,
   * which is a far worse regression than the gesture being the wrong way round.
   * It is the pull-to-refresh bargain, upside down.
   *
   * Under prefers-reduced-motion the gesture is not armed at all, the same call home.js makes for the
   * overpull: better that the feature simply is not there than that it fires a silent version of
   * itself. The strip is still a button, so nothing becomes unreachable. */
  /* BOTH NUMBERS ARE IN DAMPED PIXELS, NOT FINGER PIXELS, which is the trap this constant fell into
   * first time: Math.pow(dy, 0.78) turns a 150px drag into 49.8, so a commit point of 62 needed about
   * 210px of travel on a 259px-tall section — unreachable in practice, and the harness caught it as
   * "the armed state never lights". 34 is ~92px of finger travel (92^0.78), which is a deliberate pull
   * on a phone but nowhere near a whole screen. PULL_MAX 88 caps the stretch at ~310px. */
  let _unbindPull = null;
  const PULL_MAX = 88, PULL_COMMIT = 34;
  const FLICK_VY = 0.5, FLICK_MIN = PULL_COMMIT * 0.45;
  /* REVERSING CANCELS, AND THE CANCEL STICKS (queue 124). Ezra: "since people may start swiping and not
   * want to go in that menu … you can just swipe back up and cancel the swipe to opening the menu."
   * Releasing short of the commit point already did nothing, so a reversal all the way back was already
   * harmless — but that is a POSITION rule, and at full stretch it is a useless one: from PULL_MAX you
   * would have to haul the finger ~220px back up before the gesture disarmed. What he is describing is a
   * DECISION: change your mind, pull back a bit, and it is off — wherever you happened to be.
   * So the trigger is distance back from the PEAK, not absolute position, and once it fires the drag is
   * dead for good; pushing back down cannot re-arm it. A gesture that could flip-flop under the finger
   * would leave you unsure what you had chosen at the exact moment you let go, which is the whole
   * anxiety the request is about.
   * 12 damped px is 39–52px of real finger travel depending where you reversed from (the damping curve
   * squashes the top end) — far beyond hand jitter, well short of a hauling motion. */
  const REVERSE_BY = 12, REVERSE_FROM = PULL_COMMIT * 0.5;
  /* AT THE END, not at the top (queue 204). Ezra asked twice for swipe UP, and the gate could not simply
   * be negated: the down-pull was legal because `scrollTop <= 0` means there is nothing left to scroll
   * UP to, so the gesture is free. An up-pull is only free at the other end, where there is nothing left
   * to scroll DOWN to. Getting this backwards does not make the gesture wrong, it makes the effects
   * browser unscrollable — a far worse regression than the direction, and on the screen he uses most.
   * The 1px slack absorbs fractional scrollHeight on a zoomed or high-dpr viewport, where an exact
   * equality never lands and the gesture would simply never arm. */
  function atEnd(sc) { return sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1; }
  function reducedMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function attachFavPull(sec, body, hint) {
    if (reducedMotion()) return;
    let sy = 0, sx = 0, lastY = 0, lastT = 0, vy = 0, id = null, live = false, claimed = false, px = 0;
    let peak = 0, dead = false;
    const scroller = () => sec.closest('.fxb-scroll');
    const txt = hint.querySelector('.fxb-pullhint-txt'), ico = hint.querySelector('.fxb-pullhint-ico');
    /* The hint says which of the three things is about to happen, because "nothing visibly different"
     * is not an answer to "what will letting go do?". Written on state CHANGE only — this runs inside
     * pointermove, and rewriting identical text every frame is layout the gesture does not need. */
    let shown = '';
    const say = state => {
      if (state === shown) return;
      shown = state;
      hint.classList.toggle('armed', state === 'armed');
      hint.classList.toggle('cancelled', state === 'cancelled');
      if (ico) ico.textContent = state === 'cancelled' ? '↓' : '★';   // reversing an UP pull means going back down
      if (txt) txt.textContent = state === 'armed' ? 'Release to open' : state === 'cancelled' ? 'Cancelled' : 'Faves';
    };
    const set = (v, ease) => {
      body.style.transition = ease || '';
      body.style.transform = v ? 'translate3d(0,' + (-v).toFixed(1) + 'px,0)' : '';   // negative: pulls UP (queue 204)
      // The hint brightens with the pull and goes accent once you are past the commit point, so the
      // finger knows it has done enough BEFORE it lifts — the one thing a pull gesture must tell you.
      hint.style.opacity = v ? Math.min(1, v / (PULL_COMMIT * 0.75)).toFixed(2) : '';   // fully lit just before it arms, so the accent flip is the last thing that happens
      if (!dead) say(v >= PULL_COMMIT ? 'armed' : 'pulling');
    };
    let eating = null;
    const disarmEat = () => { if (eating) { sec.removeEventListener('click', eating, true); eating = null; } };
    const armEat = () => {
      disarmEat();
      eating = ev => { ev.stopPropagation(); ev.preventDefault(); disarmEat(); };
      sec.addEventListener('click', eating, true);
    };
    const down = e => {
      disarmEat();                                             // a new touch always clears a stale trap
      if (live || e.pointerType === 'mouse' && e.button !== 0) return;
      const sc = scroller();
      if (!sc || !atEnd(sc)) return;                             // only from a browser already at the END — see atEnd
      if (e.target.closest('input, textarea, select')) return;
      live = true; claimed = false; px = 0; peak = 0; dead = false; id = e.pointerId;
      say('pulling');   // reset on the NEXT gesture, not on release — letting go is exactly when you still want to be reading "Cancelled"; by then the hint is fading out anyway
      sy = lastY = e.clientY; sx = e.clientX; lastT = e.timeStamp; vy = 0;
    };
    const move = e => {
      if (!live || e.pointerId !== id) return;
      const dy = e.clientY - sy, dx = e.clientX - sx;
      if (!claimed) {
        if (dy > 4) { live = false; if (_unbindPull) _unbindPull(); return; }   // downward → this is a scroll, let it go (queue 759: and let the window listeners go with it)
        if (dy < -6 && -dy > Math.abs(dx)) { claimed = true; try { body.setPointerCapture(id); } catch (_) {} }
        else return;
      }
      const sc = scroller();
      if (!sc || !atEnd(sc)) { set(0); live = false; if (_unbindPull) _unbindPull(); return; }   // scrolled away mid-pull (queue 759: unbind here too)
      if (e.cancelable) e.preventDefault();
      const now = e.timeStamp, dt = now - lastT;
      if (dt > 0) vy = (e.clientY - lastY) / dt;
      lastY = e.clientY; lastT = now;
      if (dead) return;                                          // cancelled: hold the block home, but keep eating the scroll until the finger leaves
      px = Math.min(PULL_MAX, Math.pow(Math.max(0, -dy), 0.78));   // -dy: the pull is UP now (queue 204)
      if (px > peak) peak = px;
      if (peak >= REVERSE_FROM && peak - px >= REVERSE_BY) {      // pulled back → decided against it
        dead = true; px = 0;
        say('cancelled');
        set(0, 'transform 200ms cubic-bezier(.22,.8,.3,1)');      // glides home under the finger, so the cancel is something you SEE, not something you find out on release
        hint.style.opacity = '1';                                 // …and the word stays lit while it does, then fades with the section
        setTimeout(() => { if (hint) hint.style.opacity = ''; }, 320);
        return;
      }
      set(px);
    };
    const settle = (e, aborted) => {
      if (!live || (e && e.pointerId !== id)) return;
      const was = claimed, amt = dead ? 0 : px, killed = dead;
      live = false; claimed = false; px = 0; peak = 0; dead = false;
      if (_unbindPull) _unbindPull();
      try { body.releasePointerCapture(id); } catch (_) {}
      if (!was) return;
      /* A claimed drag must not also count as a tap on whatever it started on: the effect TILES are
       * plain buttons (built by tileForId, shared with search and the category views), so a drag that
       * began on a tile would otherwise ADD that effect on release. Swallow exactly one click in the
       * capture phase, so it never reaches the tile or the strip.
       * NO TIMER DISARMS IT. The first cut cleared the trap on setTimeout(0), which the harness caught
       * failing: background the tab mid-drag — switching apps on a phone is exactly that — and the
       * timer is throttled for minutes, leaving the strip and every tile dead to the touch with no way
       * to tell why. The trap now clears on whichever comes first, the click it was set for or the
       * next pointerdown, so it can never outlive the gesture that set it. */
      armEat();
      /* A flick still opens it, but only with a floor under it — the same velocity-AND-distance pair
       * the effect-row swipe uses (js/inspector.js:816). Velocity alone let a 28px nudge open the
       * whole favourites screen, which is exactly the kind of thing you hit by accident while
       * scrolling and cannot explain afterwards. */
      if (!aborted && !killed && (amt >= PULL_COMMIT || (vy > FLICK_VY && amt > FLICK_MIN))) {
        if (navigator.vibrate) { try { navigator.vibrate(9); } catch (_) {} }
        set(0, 'transform 190ms cubic-bezier(0,0,.2,1)');
        openFavourites(true);
      } else {
        set(0, 'transform 220ms cubic-bezier(.22,.8,.3,1)');      // abandoned → glide back, the home-overpull return
      }
      setTimeout(() => { if (body) body.style.transition = ''; }, 260);
    };
    /* The window listeners are bound only WHILE a drag is live, not for the life of the section.
     * rerenderPaged() replaces this whole section on every ★ toggle, so the permanent version leaked a
     * fresh move/up/cancel trio each time — and worse, the old closures kept firing against a detached
     * body forever. Binding on pointerdown and unbinding in settle() means at most one trio exists, and
     * it dies with the gesture.
     * lostpointercapture is in there because setPointerCapture on an element that then gets replaced
     * mid-drag delivers neither pointerup nor pointercancel; without it `live` would stay true and the
     * gesture would refuse to start ever again. */
    const bind = on => {
      const f = on ? window.addEventListener : window.removeEventListener;
      f.call(window, 'pointermove', move, { passive: false });
      f.call(window, 'pointerup', settle);
      f.call(window, 'pointercancel', cancel);
      f.call(window, 'lostpointercapture', cancel);
    };
    const cancel = e => settle(e, true);        // the OS (or a rebuild) stole it → snap back, never open
    body.addEventListener('pointerdown', e => { down(e); if (live) bind(true); });
    _unbindPull = () => bind(false);
  }

  /* ---- Section B½ — the full-screen FAVOURITES browser (queue 74) ------------------------------
   * Ezra: "swipe up for a full-screen Favourites browser… sorting by recency, effect type and A–Z,
   * each with an inverted order."
   *
   * WHY IT IS A HANDLE AND NOT A BARE SWIPE-UP ON THE SECTION. This browser is itself a vertical
   * scroller, so "swipe up anywhere on the Recents & favourites block" is the same gesture as
   * "scroll down past it" — wiring that would make the page unscrollable at exactly the point you
   * need to scroll through it. The swipe lives on its own strip instead, which also means it can be
   * TAPPED. A gesture with no visible affordance is how Group ended up unreachable on the PC (queue
   * 53): the action existed, and nobody could find the door.
   *
   * The three orders are the three questions actually being asked — "what did I just star", "show me
   * all my blurs together", "where is the one called Chromatic something". Each inverts, so that is
   * six. The choice is remembered, because a sort you have to re-pick every time is a sort you stop
   * using.
   *
   * Recency is derived, not stored: toggleFav APPENDS, so array order IS the order things were
   * starred, and newest-first is simply that reversed. No new persisted field, and no migration for
   * anyone's existing favourites. */
  const FAVSORT_KEY = 'fm.fx.favSort';
  const FAV_SORTS = [
    { key: 'recent', label: 'Recent' },
    { key: 'type',   label: 'Type' },
    { key: 'az',     label: 'A to Z' },
  ];
  function favSortRead() {
    try { const o = JSON.parse(localStorage.getItem(FAVSORT_KEY) || '{}');
      return { key: FAV_SORTS.some(s => s.key === o.key) ? o.key : 'recent', inv: !!o.inv }; }
    catch (e) { return { key: 'recent', inv: false }; }
  }
  function favSortWrite(o) { try { localStorage.setItem(FAVSORT_KEY, JSON.stringify(o)); } catch (e) {} }
  function favLabel(id) { const r = FM.fxRegistry.get(id); return PSEUDO[id] || (r && r.label) || id; }
  function favCatKey(id) {
    if (id === '_mask') return 'matte';          // the pseudo-entries sort into the categories they lead
    const r = FM.fxRegistry.get(id); return (r && r.category) || '';
  }
  function favCatLabel(key) {
    const c = (FM.fxRegistry.categories() || []).find(x => x.key === key);
    return c ? c.label : 'Other';
  }
  // Sorted COPY — never the stored array, because the stored order is the recency record.
  function favSorted(ids, sort) {
    const out = ids.slice();
    if (sort.key === 'recent') out.reverse();                       // stored oldest→newest, so newest first
    else if (sort.key === 'az') out.sort((a, b) => favLabel(a).localeCompare(favLabel(b)));
    else if (sort.key === 'type') out.sort((a, b) => {
      const ca = favCatLabel(favCatKey(a)), cb = favCatLabel(favCatKey(b));
      return ca === cb ? favLabel(a).localeCompare(favLabel(b)) : ca.localeCompare(cb);
    });
    if (sort.inv) out.reverse();
    return out;
  }

  /* fromPull: the view is being opened by the pull-down gesture rather than a tap, so it enters as a
   * continuation of that drag — sliding down from above, the direction the finger was already going.
   * A tap gets the same entrance minus the travel. This is the first panel in the browser with an
   * entrance at all (catview and the browser itself just appear), which is the point: the gesture
   * needs somewhere to land or the pull feels like it did nothing and the screen merely changed. */
  function openFavourites(fromPull) {
    const view = el('div', 'fxb-catview fxb-favview' + (reducedMotion() ? ' fxb-favview-fade' : (fromPull ? ' fxb-favview-pull' : ' fxb-favview-in')));
    _catDepth++; stopAuto();
    const closeView = () => {
      const _t0 = performance.now(), _q0 = (FM.fxThumbs && FM.fxThumbs.queueState) ? FM.fxThumbs.queueState().queued : 0;
      view.remove(); if (--_catDepth <= 0) { _catDepth = 0; if (_featRow && _featRow.isConnected) startAuto(_featRow); }
      backReport((typeof cat !== 'undefined' && cat && cat.label) ? cat.label : (typeof reg !== 'undefined' && reg && reg.label) ? reg.label + ' presets' : 'Favourites', _t0, _q0);   // queue 712: category / presets sheet / favourites
    };
    tapOutToClose(view, closeView);

    /* Faves re-labels its own title as the count changes, so it keeps a handle on it. Asked for from the
       shared header rather than hand-built, which is the whole point of having one. */
    const favTop = subTop('Faves', closeView);
    const title = favTop.querySelector('.fxb-catview-title');
    view.appendChild(favTop);

    const bar = el('div', 'fxb-favsort');
    const scroller = el('div', 'fxb-catview-scroll');
    view.appendChild(bar);
    view.appendChild(scroller);

    function paint() {
      const sort = favSortRead();
      const ids = readList(FAV_KEY);
      title.textContent = 'Faves' + (ids.length ? ' · ' + ids.length : '');
      bar.innerHTML = '';
      FAV_SORTS.forEach(s => {
        const b = el('button', 'fxb-sortbtn' + (s.key === sort.key ? ' on' : ''), s.label);
        b.type = 'button';
        b.title = 'Sort by ' + s.label.toLowerCase();
        b.addEventListener('click', () => {
          // Tapping the ACTIVE sort flips it. One control, two jobs — and it means the invert is
          // discoverable by pressing the thing you already pressed, rather than hidden behind a
          // second icon you have to know about.
          const cur = favSortRead();
          favSortWrite(s.key === cur.key ? { key: cur.key, inv: !cur.inv } : { key: s.key, inv: false });
          paint();
        });
        if (s.key === sort.key) b.appendChild(el('span', 'fxb-sortdir', sort.inv ? ' ↑' : ' ↓'));
        if (s.key === sort.key) emSort(b.querySelector(':scope > .fxb-sortdir'), sort.inv);   // #1255 EM2
        bar.appendChild(b);
      });

      scroller.innerHTML = '';
      if (!ids.length) {
        scroller.appendChild(el('div', 'fxb-empty', 'Tap ★ on any effect to favourite it'));
        return;
      }
      const sorted = favSorted(ids, sort);
      if (sort.key === 'type') {
        // Grouped, with a heading per category — "sort by type" that produced one flat run would be
        // sorted and unreadable, which is not what the word means to anyone looking for their blurs.
        let cur = null, grid = null;
        sorted.forEach(id => {
          const ck = favCatLabel(favCatKey(id));
          if (ck !== cur) {
            cur = ck;
            scroller.appendChild(el('div', 'fxb-sec-title', ck));
            grid = el('div', 'fxb-grid'); scroller.appendChild(grid);
          }
          const t = tileForId(id, paint); if (t && grid) grid.appendChild(t);
        });
      } else {
        const grid = el('div', 'fxb-grid');
        sorted.forEach(id => { const t = tileForId(id, paint); if (t) grid.appendChild(t); });
        scroller.appendChild(grid);
      }
    }
    paint();
    root.appendChild(view);
    return view;
  }
  FM._fxOpenFavourites = openFavourites;   // so the suite can open it without synthesising the gesture

  // Section C — category banners → per-category effect list (slide-in sub-screen).
  function buildCategories() {
    const sec = el('div', 'fxb-section');
    sec.appendChild(el('div', 'fxb-sec-title', 'Categories'));
  /* ONE ICON PER CATEGORY (queue 461). Ezra: *"Make an icon for each section that resembles the overall
   * theme in some way, like for colouring you could do an interesting colour palette but do something
   * distinct for each one"*, and *"Instead of how it is rn with random colours"*.
   * The tiles carried a colour and a word and nothing else, and the colours are per-category but carry
   * no meaning you can read — which is his complaint. The colours are kept (they are deliberate; the
   * Text one is even deliberately neutral, see styles.css) and the icon is what says what the section
   * IS.
   * Drawn to the app's existing icon family — 24 viewBox, 1.7 stroke, round caps — so they sit with the
   * add-menu tabs rather than looking imported. Every silhouette is distinct from every other AND from
   * the five add-menu tabs: no cube here, because Elements already owns that shape. */
  const CAT_ICON = {
    // a painter's palette, his own example
    color: '<path d="M12 3.4c-4.9 0-8.9 3.5-8.9 7.9 0 3.1 2.3 4.7 4.5 4.7h1.5a1.8 1.8 0 0 1 1.4 3c-.5.7-.2 1.7.9 1.7 4.9 0 8.9-3.9 8.9-8.7s-4-8.6-8.3-8.6z"/><circle cx="8.1" cy="9.1" r=".95"/><circle cx="12" cy="7.4" r=".95"/><circle cx="15.9" cy="9.6" r=".95"/>',
    // one sharp edge, one that has gone soft
    blur: '<circle cx="9.3" cy="12" r="4.1"/><circle cx="15.6" cy="12" r="5.3" stroke-dasharray="2.1 2.5"/>',
    // a straight grid pushed out of true
    distort: '<path d="M3.4 8.6c2.9-2.4 5.7 2.4 8.6 0s5.7 2.4 8.6 0M3.4 15.4c2.9-2.4 5.7 2.4 8.6 0s5.7 2.4 8.6 0"/>',
    // something being made out of nothing
    proc: '<path d="M12 3.5l1.1 2.7 2.7 1.1-2.7 1.1L12 11.1l-1.1-2.7-2.7-1.1 2.7-1.1z"/><circle cx="6.2" cy="15.2" r="1.5"/><circle cx="11.9" cy="17.7" r="1.1"/><circle cx="17.4" cy="13.8" r="1.8"/>',
    // a cut gem — a look applied over the top
    stylize: '<path d="M12 3.6l4.7 4.1-4.7 12.2-4.7-12.2z"/><path d="M7.5 7.7h9"/>',
    // a pen nib
    drawing: '<path d="M5.9 18.4l1.6-4.9 8.6-8.6a1.9 1.9 0 0 1 2.7 2.7l-8.6 8.6z"/><path d="M14.6 6.4l3.1 3.1"/>',
    // held still in the middle, thrown about at the edges
    move: '<rect x="9.1" y="7.4" width="5.8" height="9.2" rx="1.4"/><path d="M5.9 9.6v4.8M3.2 11.1v1.8M18.1 9.6v4.8M20.8 11.1v1.8"/>',
    // the same tile, again
    repeat: '<rect x="3.9" y="3.9" width="6.8" height="6.8" rx="1.4"/><rect x="13.3" y="3.9" width="6.8" height="6.8" rx="1.4"/><rect x="3.9" y="13.3" width="6.8" height="6.8" rx="1.4"/><rect x="13.3" y="13.3" width="6.8" height="6.8" rx="1.4"/>',
    // the subject you are keeping, inside the frame you are dropping
    matte: '<rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2"/><circle cx="12" cy="10.3" r="2.2"/><path d="M8.9 16.4a3.9 3.9 0 0 1 6.2 0"/>',
    // solid on one side, see-through on the other
    opacity: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 4v16"/><path d="M14.6 7.6h2.8M14.6 11.2h2.8M14.6 14.8h2.8"/>',
    // a letter
    text: '<path d="M6.4 18.6L12 5.2l5.6 13.4"/><path d="M8.5 14.2h7"/>',
    // depth WITHOUT a cube — Elements already owns that silhouette
    threed: '<path d="M3.4 14.7l8.6-4.2 8.6 4.2-8.6 4.2z"/><path d="M12 10.5V4.4"/><path d="M9.5 6.8L12 4.3l2.5 2.5"/>',
    other: '<circle cx="12" cy="12" r="7.6"/><path d="M12 8.2v4.4l3 1.8"/>',
  };
  const catIcon = (key) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (CAT_ICON[key] || CAT_ICON.other) + '</svg>';

    const list = el('div', 'fxb-cats');
    FM.fxRegistry.categories().forEach(cat => {
      const b = el('button', 'fxb-banner'); b.dataset.cat = cat.key;
      const ico = el('span', 'fxb-banner-ico'); ico.innerHTML = catIcon(cat.key);
      b.appendChild(ico);
      b.appendChild(el('span', 'fxb-banner-label', cat.label));
      b.appendChild(el('span', 'fxb-banner-count', String(FM.fxRegistry.byCategory(cat.key).length)));
      b.addEventListener('click', () => openCategory(cat));
      list.appendChild(b);
    });
    sec.appendChild(list);
    return sec;
  }

  /* ONE header for every sub-view of the browser — Back on the left, the title, Done on the right.
   *
   * The three sub-views (a tile's preset sheet, Faves, and a category) each built this by hand, and each
   * had only "‹ Back". Ezra: "when adding effects the done button should be there if ur inside one of
   * the effects sub menus" — and he is right that it was missing: from inside a category the only way
   * out of the browser was Back and THEN the close button, so finishing took two taps and one of them
   * went the wrong way.
   * Back closes the SUB-VIEW, Done closes the WHOLE browser. Built once rather than three times so the
   * two cannot drift apart — which is how they came to differ from the root header in the first place. */
  /* ═══ SAY THE REAL THING, WHERE HE IS (queue 661) ══════════════════════════════════════════════
   * Ezra, with a red square selected on his phone: seven tiles badged "no change at this value" —
   * Brightness, Contrast, Saturation, Hue Shift, Grayscale, Sepia, Invert. *"These effects still don't
   * work on mobile, this is probably the biggest issue you still haven't solved."*
   * 🚨 THE APP ALREADY KNEW, AND HAD WRITTEN THE ANSWER SOMEWHERE HE WOULD NEVER LOOK. `js/perf-probe.js`
   * has said this since queue 645, verbatim: *"THIS DEVICE CANNOT RUN CANVAS FILTERS. Brightness,
   * Saturation, Contrast, Grayscale, Sepia, Invert, Hue Shift, Blur and Glow will do NOTHING here, and
   * they fail silently — which is why they work on the PC and not on this device."* That sentence lives
   * inside a diagnostics readout he has to go hunting for. `FM.cssFxUnavailable()` was written to be
   * asked this question and **had no callers at all**.
   * ⚠️ THIS IS THE #129 AND #215 LESSON FOR THE THIRD TIME — the app works out the answer and puts it
   * where he cannot read it, while the screen he IS looking at tells him something else and wrong.
   * So it goes on every effects page, and only ever on a device where it is true. */
  function deviceFilterBanner() {
    const gone = (FM.cssFxUnavailable && FM.cssFxUnavailable()) || [];
    if (!gone.length) return null;
    const b = el('div', 'fxb-devwarn',
      'This device can’t run canvas filters: Brightness, Contrast, Saturation, Hue Shift, ' +
      'Grayscale, Sepia, Invert, Blur and Glow will do nothing here. It is the device, not the effect.');
    b.title = 'Tap for more';
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (FM.toast) FM.toast('These effects are drawn with a browser feature this device does not support. ' +
                             'They work on your PC. Nothing is wrong with your project.', 7000);
    });
    return b;
  }
  FM._fxDeviceFilterBanner = deviceFilterBanner;   // suite seam

  /* THE INSTRUMENT INSTEAD OF THE QUESTION (queue 712). The only fact that needed his phone was "does Back from a
   * category stall?" — so the phone records it, exactly as #768 did for a scrub: how long until the main thread could
   * breathe after the tap (a setTimeout(0)), how many tiles were queued, and how long until they had all been built.
   * Settings → Your last Back from an effects category → Copy. */
  function backReport(label, t0, q0) {
    try {
      let yieldMs = null;
      setTimeout(function () { yieldMs = performance.now() - t0; }, 0);
      const started = performance.now();
      (function poll() {
        const q = (FM.fxThumbs && FM.fxThumbs.queueState) ? FM.fxThumbs.queueState() : { queued: 0, rafArmed: false };
        const drained = performance.now() - t0;
        if ((q.queued === 0 || !q.rafArmed) && yieldMs != null || performance.now() - started > 10000) {
          const ver = (document.querySelector('.brand .ver') || document.querySelector('.ver') || {}).textContent || '';
          const y = yieldMs == null ? 10000 : yieldMs;
          const lines = [
            'FreeMotion back report ' + new Date().toISOString().replace('T', ' ').slice(0, 19) + (ver ? ' ' + ver.trim() : ''),
            'device      ' + innerWidth + 'x' + innerHeight + ' @' + (devicePixelRatio || 1) + 'x  ' + (navigator.userAgent || '').replace(/Mozilla\/5\.0 /, '').slice(0, 90),
            'category    ' + label,
            'tiles       ' + q0 + ' queued at Back' + (q.queued ? ', ' + q.queued + ' still waiting off-screen (deferred)' : ''),
            'first yield ' + Math.round(y) + 'ms until the app could take a tap again',
            'drained     ' + Math.round(drained) + 'ms until nothing on screen was still building',
            'verdict     ' + (y <= 100 ? 'instant here' : y <= 500 ? 'a short stall (' + Math.round(y) + 'ms)' : 'stalled: ' + Math.round(y) + 'ms before the app could breathe'),
          ];
          try { localStorage.setItem('fm.lastBackReport', lines.join('\n')); } catch (e) {}
          return;
        }
        requestAnimationFrame(poll);
      })();
    } catch (e) {}
  }
  function subTop(titleText, closeView) {
    const top = el('div', 'fxb-catview-top');
    const back = el('button', 'fxb-back', '‹ Back');
    emArrows(back);   // #1255 EM2
    back.addEventListener('click', closeView);
    top.appendChild(back);
    top.appendChild(el('div', 'fxb-catview-title', titleText));
    /* DONE ADDS WHAT YOU PICKED (queue 333 clause 1 / queue 360). It used to call close() and nothing
       else, so every numbered pick was thrown on the floor — Ezra, twice, from opposite directions:
       *"All the effects I have selected do nothing im pretty sure, we talked about this ages ago but I
       guess you never fixed"* (a screenshot of EIGHT effects numbered 1-8 and an unchanged canvas), and
       *"when you press the dumb button it just kicks you out and doesn't actually add any of the effects
       or do anything. It's just there to fuck you over"*.
       He is describing one defect from two angles, and the second quote is the more useful one: a button
       labelled Done, beside a numbered selection, cannot mean "discard". Nobody presses Done to cancel.
       That was my design mistake, not a misreading on his part — the button predates the multi-select
       and was never revisited when picking arrived.
       With nothing picked it still just closes, which is the only thing it can mean then. */
    const done = el('button', 'fxb-back fxb-subdone', 'Done');
    done.type = 'button';
    done.title = 'Add the effects you picked and close';
    done.addEventListener('click', () => { if (_picked.length) commitPicks(); else FM.fxBrowser.close(); });
    top.appendChild(done);
    /* The banner rides with the header so every sub-view gets it without each one remembering.
       Returns a fragment rather than the bare header — callers only ever appendChild it. */
    const warn = deviceFilterBanner();
    if (!warn) return top;
    const frag = document.createDocumentFragment();
    frag.appendChild(top); frag.appendChild(warn);
    return frag;
    }

  function openCategory(cat) {
    const view = el('div', 'fxb-catview');
    // pause the featured auto-scroll + its thumbnail ticker while a full-cover category view is open
    // (they were repainting invisibly underneath)
    _catDepth++; stopAuto();
    const closeView = () => {
      const _t0 = performance.now(), _q0 = (FM.fxThumbs && FM.fxThumbs.queueState) ? FM.fxThumbs.queueState().queued : 0;
      view.remove(); if (--_catDepth <= 0) { _catDepth = 0; if (_featRow && _featRow.isConnected) startAuto(_featRow); }
      backReport((typeof cat !== 'undefined' && cat && cat.label) ? cat.label : (typeof reg !== 'undefined' && reg && reg.label) ? reg.label + ' presets' : 'Favourites', _t0, _q0);   // queue 712: category / presets sheet / favourites
    };
    tapOutToClose(view, closeView);
    view.appendChild(subTop(cat.label, closeView));
    const grid = el('div', 'fxb-grid');
    if (cat.key === 'matte') grid.appendChild(maskTile());   // Mask leads its home category
    FM.fxRegistry.byCategory(cat.key).forEach(reg => grid.appendChild(tile(reg, null)));
    const scroller = el('div', 'fxb-catview-scroll'); scroller.appendChild(grid);
    view.appendChild(scroller);
    // Prev/next category arrows pinned under the list — page through every category in place
    // instead of Back → pick → Back → pick. Wraps at the ends. (Ezra)
    const cats = FM.fxRegistry.categories();
    const ci = Math.max(0, cats.findIndex(c => c.key === cat.key));
    const prev = cats[(ci - 1 + cats.length) % cats.length];
    const next = cats[(ci + 1) % cats.length];
    const nav = el('div', 'fxb-catnav');
    nav.style.cssText = 'display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid var(--line);background:var(--panel-2, rgba(16,20,28,.96));';
    const go = (target) => { view.remove(); _catDepth--; openCategory(target); };   // balance the depth: openCategory re-increments, so a nav nets zero (else each arrow leaked +1 and froze the Featured auto-scroll forever)
    /* #1279 (the logger, 4 Dec, the #1276 rule): a neighbour's name WHOLE, never an ellipsis. Docked in the inspector with the look
       off, the 307 px column cut "‹ Drawing / …" and "Shakes / Mo…" at 1280, "Shakes / Move…" at 1440: a name that does not fit
       takes a second line, broken at a space (its longest word is the least a button narrows to, so no word is cut), and the arrow
       is held to its word by a no-break space so it never sits alone on a line. The count stays between them, the gaps as they were. */
    const mkBtn = (label, target) => {
      const b = el('button', 'fxb-back', label);
      emArrows(b);   // #1255 EM2
      b.style.cssText = 'flex:1;min-height:40px;padding:0 10px;text-align:center;white-space:normal;overflow-wrap:normal;';   // .fxb-back has no padding, so these paged to ~19px tall — under the thumb minimum, and a near-miss lands on the nav div, which has no handler
      b.addEventListener('click', () => go(target));
      return b;
    };
    nav.appendChild(mkBtn('‹ ' + prev.label, prev));
    nav.appendChild(el('span', 'fxb-catnav-pos', (ci + 1) + '/' + cats.length)).style.cssText = 'color:var(--text-dim);font-size:11px;flex:none;';
    nav.appendChild(mkBtn(next.label + ' ›', next));
    view.appendChild(nav);
    root.appendChild(view);
  }

  /* WHICH EFFECTS A TYPED WORD FINDS, written once (#954). buildSearchResults draws exactly these, and the suite asks the same
     function through FM._fxSearchMatch, so "his old name still finds the renamed effect" is proved through the real rule
     rather than a copy of it. */
  function searchMatches(q) {
    const needle = String(q || '').toLowerCase();
    const catLabel = {};
    (FM.fxRegistry.categories() || []).forEach(c => { catLabel[c.key] = (c.label || '').toLowerCase(); });
    // match the label, the type id, OR the category name — so "3d", "blur" or "warp" surface
    // the whole family, not just effects that happen to carry the word in their title.
    // Name, id, category, DESCRIPTION and TAGS — so "shutter", "angle" or "smear" find the thing you
    // meant even when the word never appears in its title. (Ezra: "when you search for effects it
    // will also show effects with descriptions matching what you searched".)
    return FM.fxRegistry.all().filter(r =>
      r.label.toLowerCase().indexOf(needle) >= 0 ||
      (r.type || '').toLowerCase().indexOf(needle) >= 0 ||
      (catLabel[r.category] || '').indexOf(needle) >= 0 ||
      (r.desc || '').toLowerCase().indexOf(needle) >= 0 ||
      (r.tags || []).some(function (t) { return t.indexOf(needle) >= 0; })
    );
  }
  FM._fxSearchMatch = function (q) { return searchMatches(q).map(r => r.type); };   // suite seam (#954): the ids a search shows, in order

  function buildSearchResults(q) {
    if (mes2On()) return mes2Results(q);   // #1255 MES2: under the look, the Full editor's matches grouped by category (below)
    const grid = el('div', 'fxb-grid fxb-search-grid');
    const needle = q.toLowerCase();
    if ('mask'.indexOf(needle) >= 0 || needle.indexOf('mask') >= 0) grid.appendChild(maskTile());   // the pseudo-entry is searchable too
    // …and so is the object blur. Match the words someone would actually type when the clip they
    // MOVED isn't smearing: "motion", "blur", "object", plus its controls.
    searchMatches(q).forEach(reg => grid.appendChild(tile(reg, null)));
    if (!grid.children.length) grid.appendChild(el('div', 'fxb-empty', 'No effects match “' + q + '”'));
    return grid;
  }

  /* #1255 MES2, THE EFFECTS SEARCH IN THE NEW LOOK (1255-PICKS.md row 164: "Grouped by category; a chip that is on is a soft fill";
     his pick by his own rule for the rows he did not name; boards menus2/MES2-dark-phone and MES-REC-{light-phone,dark-desk,
     light-desk}). Only in the Full editor with the look on (FM._fullLook, js/inspector.js); tools/look/layout/search-filters.css
     paints it. The matches are today's (searchMatches, the one rule, and Mask by its own name), drawn under their categories, the
     category with the most matches first, each with its title and its count. Above them a row of chips, All and then each
     category with its count, narrows the matches to one category; the chosen chip is the paper chip in Dark and the ink chip in
     Light (rule 41: the board's soft vermilion chip is overruled, as the inspector's chosen options are). Every tile is today's
     (tile, maskTile), so a pick, its number, the preview, the star and a held tile's presets are today's. The field keeps its
     place and its listeners: mes2Field lays the board's magnifier, the count of matches (on a computer) and the clear button over
     it, in a row of their own right after it, and marks the browser so the stylesheet can draw it. With the look off, or in the
     Simple editor, the search is today's one grid. */
  let _mes2Cat = null;   // the category the chips narrowed the matches to (null: All); forgotten with the words
  function mes2On() { return !!(FM._fullLook && FM._fullLook()); }
  const MES2_ICO = '<svg class="fxb-sover-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';
  const MES2_X = '<span class="fxb-sover-disc"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg></span>';
  function mes2Field(q) {
    if (!root || !searchInput) return;
    const on = mes2On();
    root.classList.toggle('fxb-mes2', on);
    root.classList.toggle('fxb-mes2-q', on && !!q);
    if (!q) _mes2Cat = null;
    let over = root.querySelector(':scope > .fxb-sover');
    if (!on) { if (over) over.remove(); return; }
    if (!over) {
      over = el('div', 'fxb-sover');
      over.hidden = true;   // shown only by the look's stylesheet: with the look off it can never be drawn
      over.insertAdjacentHTML('afterbegin', MES2_ICO);   // fixed drawings, never his data
      over.appendChild(el('span', 'fxb-sover-n'));
      const x = el('button', 'fxb-sover-x');
      x.type = 'button';
      x.title = 'Clear the search';
      x.setAttribute('aria-label', 'Clear the search');
      x.insertAdjacentHTML('afterbegin', MES2_X);
      x.addEventListener('click', () => { searchInput.value = ''; rebuild(); searchInput.focus(); });
      over.appendChild(x);
    }
    if (searchInput.nextElementSibling !== over) searchInput.insertAdjacentElement('afterend', over);
    if (!q) over.querySelector('.fxb-sover-n').textContent = '';
  }
  function mes2Results(q) {
    const box = el('div', 'fxb-search-grid fxb-sgrouped');
    const needle = q.toLowerCase(), regs = searchMatches(q);
    const mask = 'mask'.indexOf(needle) >= 0 || needle.indexOf('mask') >= 0;   // the pseudo entry, as today's grid finds it
    const count = {};
    regs.forEach(r => { count[r.category] = (count[r.category] || 0) + 1; });
    if (mask) count.matte = (count.matte || 0) + 1;
    const total = regs.length + (mask ? 1 : 0);
    const said = root && root.querySelector(':scope > .fxb-sover > .fxb-sover-n');
    if (said) said.textContent = total === 1 ? '1 effect' : total + ' effects';
    if (!total) { box.appendChild(el('div', 'fxb-empty', 'No effects match “' + q + '”')); return box; }
    const cats = (FM.fxRegistry.categories() || []).filter(c => count[c.key]);
    Object.keys(count).forEach(k => { if (!cats.some(c => c.key === k)) cats.push({ key: k, label: k }); });   // a category the list does not name keeps its matches
    cats.sort((a, b) => count[b.key] - count[a.key]);   // the most matches first; a tie keeps the list's own order
    if (_mes2Cat && !count[_mes2Cat]) _mes2Cat = null;
    const chips = el('div', 'fxb-schips'), row = el('div', 'fxb-schips-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Narrow to a category');
    const chip = (key, label, n) => {
      const on = key === _mes2Cat;
      const b = el('button', 'fxb-schip' + (on ? ' on' : ''), label);
      b.type = 'button';
      b.dataset.cat = key || '';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.appendChild(el('span', 'fxb-schip-n', String(n)));
      b.addEventListener('click', () => { if (_mes2Cat === key) return; _mes2Cat = key; rebuild(); if (scrollEl) scrollEl.scrollTop = 0; });
      row.appendChild(b);
    };
    chip(null, 'All', total);
    cats.forEach(c => chip(c.key, c.label, count[c.key]));
    chips.appendChild(row);
    box.appendChild(chips);
    cats.forEach(c => {
      if (_mes2Cat && c.key !== _mes2Cat) return;
      const g = el('div', 'fxb-sgroup');
      g.dataset.cat = c.key;
      const h = el('div', 'fxb-sec-title fxb-sgroup-h', c.label);
      h.appendChild(el('span', 'fxb-sgroup-n', String(count[c.key])));
      g.appendChild(h);
      const grid = el('div', 'fxb-grid');
      if (c.key === 'matte' && mask) grid.appendChild(maskTile());   // Mask leads its home category, as on its page
      regs.forEach(r => { if (r.category === c.key) grid.appendChild(tile(r, null)); });
      g.appendChild(grid);
      box.appendChild(g);
    });
    return box;
  }
  FM._fxMes2Cat = function (key) { if (key !== undefined) { _mes2Cat = key || null; rebuild(); } return _mes2Cat; };   // suite seam

  /* ═══ #1299: THE FILTERS SIDE, IN HERE (MFL2 as its boards draw it: this sheet on a phone, this panel on a computer, the switch at
   * Filters; menus2/MFL2-dark-phone, MFL-REC-{light-phone,dark-desk,light-desk}) ═══
   * Until now the switch's Filters shut this browser and opened the inspector's Effects card on its Filters tab: one press and the
   * menu he was in was gone, the way back led to the layer's own stack, and the switch he had pressed had moved. Under the new look,
   * in the Full editor, the browser stays: its list gives way to that same tab, built by the one builder (js/inspector.js
   * filtersSection, FM.fxFilters), so a pick, the preview on his canvas, Strength, the hold to compare, the stars, the search and
   * Add to all are the same code in both places. Visual brings the effects menu back where the switch is.
   * - GOING TO ANOTHER SIDE ADDS WHAT IS NUMBERED (queue 389's rule: an exit never throws his picks away), as it did when it shut the
   *   browser: the effects picked before Filters, the looks picked before Visual or Audio, the X and Esc.
   * - The effects' preview loops the clip from its start and owns the clock (restartPreview); the looks preview on the frame he is on,
   *   as they do in the card. So the clock goes back to where he parked it as Filters comes up, and is his while it is.
   * - Adding into a filter's own list (opts.into) keeps the old way: a filter does not go inside a filter.
   * With the look off, or in the Simple editor, none of this runs. The card's own Filters tab stays for its other doors (its Filters
   * shortcut and its own switch): #1243 F9, "from the preview area… can still stay small". */
  let _side = 'visual', _sideOnly = false;   // _sideOnly: he is going to another side, so what is added must not shut the browser
  function fltHere() { return !!(mes2On() && sheetMode() && !_into && FM.fxFilters && FM.filters && FM.filters.all().length && liveLayer()); }
  const fltHost = {
    layer: liveLayer,
    again: function () { if (_side === 'filters') rebuild(); },
    /* something was added: out, onto the Effects card, where what was added is (commitPicks' way) */
    done: function () { if (_sideOnly) return; FM.fxBrowser.close(); if (FM.inspector && FM.inspector.openCategory) FM.inspector.openCategory('effects'); },
  };
  /* the looks he has numbered, added by the bar's own Add; false with none, or with no layer left to add them to (a way out then only shuts it) */
  function fltAdd() {
    const go = FM.fxFilters && FM.fxFilters.picks() && liveLayer() ? scrollEl.querySelector('.flt-commit .fxb-commit-go') : null;
    if (go) go.click();
    return !!go;
  }
  /* ONE LIST OF FILTERS. The card's own tab and this side number the same filters, so as this one comes up the card goes back to its effects, beside it (M6r desk's
     three columns; js/inspector.js keeps the other way) or under it: opened on this side by the audio menu, the browser left the card on its own list, and once the
     browser shut that list stood there with a number and an Add that did nothing */
  function oneList(side) { if (side === 'filters' && FM.inspector && FM.inspector.filtersOpen && FM.inspector.filtersOpen()) FM.inspector.openFxTab('visual'); }
  function setSide(side) {
    if (side === _side) return;
    _sideOnly = true;
    try { if (_side === 'filters') fltAdd(); else if (_picked.length) commitPicks(null, true); } finally { _sideOnly = false; }
    m5Drop();
    root.querySelectorAll('.fxb-catview').forEach(v => v.remove()); _catDepth = 0;
    clearTimeout(_searchDebounce); searchInput.value = ''; searchInput.classList.add('hidden'); mes2Field('');
    oneList(side);
    if (side === 'filters') { stopAuto(); stopPreview(parkedTime()); _anchorTime = null; _anchorScene = null; }
    else { FM.fxFilters.clear(); _anchorTime = (typeof FM.time === 'number') ? FM.time : null; _anchorScene = FM.scene; }
    sideIs(side);
    scrollEl.scrollTop = 0;
    rebuild(); paintPicks();
    if (side === 'visual') restartPreview();
  }
  /* open() while the menu is up already beside an open effect's settings (M6r desk's three columns): it goes to the side that was asked for as its own
     switch does, so what he numbered on the other is added. True when there is nothing more to open */
  function fltBeside(layer, opts) {
    const to = layer || (FM.scene && FM.layerById(FM.scene, FM.scene.selectedId));
    if (!_layer || !to || to.id !== _layer.id || !document.body.classList.contains('fxb-desk3') || root.classList.contains('hidden')) return false;
    if (opts && opts.side === 'filters') { setSide('filters'); return true; }
    if (_side === 'filters') setSide('visual');
    return false;
  }
  function sideIs(side) {
    _side = side; root.classList.toggle('fxb-flt', side === 'filters');
    const b = root.querySelector('.fxb-top > .fxb-search-btn'); if (b) b.setAttribute('aria-label', side === 'filters' ? 'Search filters' : 'Search effects');
  }
  /* the list of that side; its place kept when it is drawn again (a star, a filter deleted) */
  function fltSide(y) {
    scrollEl.appendChild(FM.fxFilters.section(liveLayer(), fltHost));
    scrollEl.scrollTop = y;
  }
  /* the time he parked the playhead at before the preview took the clock, while it belongs to this project (queue 690; close); while the preview
     is held it is where he has the playhead now (S71f, rePark) */
  function parkedTime() { rePark(); return (typeof _anchorTime === 'number' && _anchorScene && _anchorScene === FM.scene) ? _anchorTime : null; }

  /* The Visual/Audio switch that leads the browser (queue 45). Ezra: "put a toggle at the top that
   * switches from showing you either the normal effects or audio ones." The two browsers are separate
   * full-screen overlays with identical chrome, so switching = close this one, open the other at the
   * same scroll position of the page (the top). Built by FM.fxModeToggle so the greying rule — and
   * what it says when you tap it — is written once, in inspector.js, for all three places it appears. */
  function modeToggle() {
    if (!FM.fxModeToggle || !_layer) return null;
    /* THE KEY, NOT AN ASSUMPTION (queue 317). Ezra: *"When you're in the add effect menu and press
       filters it thinks you pressed audio effects and then boots you out with a pop up"*. He is
       describing this callback exactly: it took no argument, so ANY tab that was not the current one
       closed the browser and opened the AUDIO one — and the popup was the audio browser explaining
       that the layer has no audio track. Written when there were only two sides, and never revisited
       when Filters became the third at queue 113. The inspector's own caller has always passed the key
       through, which is why this only ever misbehaved in the full-screen browser. */
    const tg = FM.fxModeToggle(_layer, _side, (key) => {
      const layer = _layer;
      if (key === _side) return;                    // already here
      if (key === 'visual' || (key === 'filters' && fltHere())) { setSide(key); return; }   // #1299: this browser's own other side
      if (_side === 'filters' && FM.fxFilters.picks()) { _sideOnly = true; try { fltAdd(); } finally { _sideOnly = false; } }
      // …and switching side is an exit too: picks made here must not vanish on the way to Audio (queue 389)
      if (_picked.length) commitPicks(); else FM.fxBrowser.close();
      if (key === 'audio') { if (FM.audioFxBrowser) FM.audioFxBrowser.open(layer); return; }
      // Filters is a list of ready-made looks rather than a grid of tiles, and it lives in the
      // inspector. Hand it back there instead of keeping a second copy of it in here.
      /* #1243 F9 — "from add effect → filters… automatically have it expanded": the Filters tab opens grown on a phone. */
      if (FM.inspector && FM.inspector.openFxTab) FM.inspector.openFxTab(key, { tall: true });
    });
    // The audio answer may not be known yet (it means decoding the file). The toggle rendered
    // optimistically; if the probe comes back "no track", re-render so the side greys out.
    if (FM.fxProbeAudioSide) FM.fxProbeAudioSide(_layer, id => { if (_layer && _layer.id === id && root && !root.classList.contains('hidden')) rebuild(); });
    return tg;
  }

  let _featRow = null, _catDepth = 0;
  function rebuild() {
    if (_side === 'filters' && !fltHere()) { if (FM.fxFilters) FM.fxFilters.clear(); sideIs('visual'); }   // the look went off under it, or the layer did
    const fltY = _side === 'filters' ? scrollEl.scrollTop : 0;
    scrollEl.innerHTML = '';
    /* WHERE THE Visual/Filters/Audio TOGGLE LIVES (queue 481). Ezra, of the PC layout: "visual filter
       and audio buttons are at the top along side the search and X button to save space."
       On a PC the browser is docked into the inspector column — measured 346px wide, near enough a
       phone — so a full-width row of its own costs 52px of a 500px-tall panel for three buttons. In the
       header it costs nothing: the row is already there for the X and the search button, and the
       "Add Effect" title beside them is saying what the panel obviously is.
       ⚠️ **NOW ON THE PHONE TOO — queue 584, and it is the same request a second time.** This used to be
       gated on `fxb-in-inspector` because he had said "on pc" twice, so the phone kept the toggle where
       queue 45 put it. He has now asked for the phone: *"This space here is very wasted, my idea is to
       move the search and x out buttons onto the same row as the filters / effects / audio rows and just
       make those buttons smaller to fit them on either side."* **The gate was my inference from "on pc",
       not an instruction to leave the phone alone** — so it goes.
       MEASURED at 380px before: `.fxb-top` is **53px tall and holds two 38px buttons** with an empty
       title between them, and `.fxmode` is a further 40px below it. That is his "very wasted" band.
       The docked layout has run this arrangement at **346px** since queue 481 — near enough a phone that
       the sizing carries across rather than needing a second set of rules.
       The header is NOT rebuilt by rebuild(), so a stale toggle would accumulate there on every
       re-render — hence the unconditional remove first, which also cleans up if the window is resized
       between rebuilds. */
    const tg = modeToggle();
    const topRow = root.querySelector('.fxb-top');
    const stale = topRow && topRow.querySelector('.fxmode'); if (stale) stale.remove();
    if (tg) {
      if (topRow) {
        topRow.insertBefore(tg, topRow.querySelector('.fxb-search-btn'));
      } else {
        scrollEl.appendChild(tg);                 // no header to put it in — keep it above everything
      }
    }
    if (_side === 'filters') { fltSide(fltY); return; }   // #1299
    const q = (searchInput.value || '').trim();
    mes2Field(q);   // #1255 MES2: the field's drawing and its clear button under the look (none with it off)
    if (q) { scrollEl.appendChild(buildSearchResults(q)); stopAuto(); return; }
    const feat = buildFeatured();
    scrollEl.appendChild(feat.sec);
    scrollEl.appendChild(buildPaged(rerenderPaged));   // star toggles do a LIGHT paged rerender (below), not a full rebuild
    scrollEl.appendChild(buildCategories());
    _featRow = feat.row;
    if (!_catDepth) startAuto(feat.row);
  }
  /* Toggling a ★ only needs the Recents section rebuilt — a full rebuild() also restarts the featured
   * carousel from the left, which is the v3.23 fix and must not be undone.
   * THE ANCHOR IS .fxb-recents. It used to be .fxb-pager, and when the pager was deleted for queue 92
   * that selector would have quietly returned null on every star toggle, falling through to the full
   * rebuild() below — no error, no failing test, just the carousel jumping back to the left each time
   * you favourited something. Anchoring on a class the section will always have is the fix. */
  function rerenderPaged() {
    const oldSec = scrollEl.querySelector('.fxb-recents');
    if (!oldSec) { rebuild(); return; }
    oldSec.replaceWith(buildPaged(rerenderPaged));
  }

  // tiny monotonic clock (Date.now is fine in app runtime, just not in workflow sandbox)
  function perfNow() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  /* ═══ THE "NEW" STRIP STOPS WHILE HE LOOKS AT IT (queue 931) ═══════════════════════════════════════════════════════
   * Ezra: "when you swipe on that, it should pause it from auto scrolling for a bit because like it's annoying when you
   * try to slide it to see something at the start, but then it instantly starts scrolling. So you can't see the first
   * effect that shows up." The pause was 3 s counted from the PRESS — so a slow swipe resumed under his finger, the tick
   * then wrote scrollLeft over the fling (which kills a momentum scroll on iOS: "instantly starts"), and a wheel or
   * trackpad scroll on PC never paused it at all.
   * Now: held while a pointer is down on it; every scroll that is NOT the strip's own tick — a drag, the fling after it, a
   * wheel — pushes the pause to CAROUSEL_PAUSE_MS from that moment; and it resumes from wherever he left it. One helper for
   * the effects and the audio-effects strips, so the two cannot disagree. */
  const CAROUSEL_PAUSE_MS = 8000;
  /* ═══ …AND WHILE HIS MOUSE RESTS ON IT (#1346 item 1) ═══════════════════════════════════════════════════════════════════
   * From his test pass on a computer: "resting the mouse on a tile in the effects New row without moving, the row keeps
   * auto-scrolling under the cursor, so the preview flips between Title Warp and Laser Beam. A click could hit the wrong effect."
   * A press, a drag, a wheel and a key held the strip; a mouse lying still did nothing at all, so the cards went on sliding
   * under it. Now every tick asks first (row._autoWaits, below): while the mouse lies on the strip, or on the strip's own ‹ ›,
   * nothing moves, and once it has gone the strip waits the same CAROUSEL_PAUSE_MS as after a scroll.
   * ASKED, NOT LISTENED FOR. A strip built under a mouse that is already there (the click that opened the browser, a search
   * cleared) need not be sent a pointerenter, and one taken away under it (another tab, a category over it, the browser shut)
   * is sent no pointerleave: a flag set by those two would miss the first and stay set after the second. So the page keeps the
   * mouse's last place and the tick looks there. A finger or a pen forgets that place: they hold the strip by pressing it, as
   * before, and never by resting over it. So does the mouse leaving the window. */
  let _mouse = null;   // { x, y }: where the page last saw a mouse; null once a finger or a pen came, or the mouse left
  const sawPointer = (e) => { _mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null; };
  ['pointermove', 'pointerdown', 'pointerover'].forEach(t => document.addEventListener(t, sawPointer, { capture: true, passive: true }));
  document.documentElement.addEventListener('pointerleave', () => { _mouse = null; });
  function mouseOn(row) {
    if (!_mouse) return false;
    const r = row.getBoundingClientRect();
    if (_mouse.x < r.left || _mouse.x >= r.right || _mouse.y < r.top || _mouse.y >= r.bottom) return false;
    const at = document.elementFromPoint(_mouse.x, _mouse.y);
    return !!(at && row.parentElement && row.parentElement.contains(at));   // the strip or its ‹ ›, not something open over it
  }
  /* ═══ …AND IT OPENS ON ITS FIRST CARD (#1346 item 5) ═══════════════════════════════════════════════════════════════════
   * The same test pass: "First tile in effects New row and audio Featured row opens half cut off at the left edge." The strip is
   * built at its start, its first card whole under the title, but its tick set off at once, 40px a second: two seconds after it
   * opened, when he had found it, half of that card had gone past the sheet's edge. (Not the soft edge of js/rail-arrows.js: the
   * left one is drawn only once a strip has moved, and only for a mouse.) So the strip stands on its first card for
   * CAROUSEL_OPEN_MS each time it is shown (startAuto: the browser opened, a search cleared, a category over it closed) and then
   * sets off. Only while it IS at its start: one he has moved, or that was on its way, answers to the pause alone. */
  const CAROUSEL_OPEN_MS = 3000;
  FM.carouselPause = function (row, get, set) {
    const push = (ms) => { const t = perfNow() + ms; if (t > get()) set(t); };
    let under = false;   // the mouse lay on it at the last tick
    /* May the strip not move on this tick? Both browsers' ticks ask this before anything else. */
    row._autoWaits = () => {
      if (mouseOn(row)) { under = true; return true; }
      if (under) { under = false; push(CAROUSEL_PAUSE_MS); }
      if (perfNow() - row._autoFrom < CAROUSEL_OPEN_MS && row.scrollLeft < 2) return true;   // just shown: its first card, whole
      return perfNow() < get();
    };
    let held = false, lastInput = -1e9;
    const touched = () => { lastInput = perfNow(); };
    row.addEventListener('pointerdown', () => { held = true; touched(); push(60000); });   // held; a release this row never hears still resumes within a minute
    const release = () => { if (!held) return; held = false; touched(); set(perfNow() + CAROUSEL_PAUSE_MS); };
    row.addEventListener('pointerup', release);
    row.addEventListener('pointercancel', release);   // the browser took the pan — the scroll events below keep it paused
    row.addEventListener('wheel', () => { touched(); push(CAROUSEL_PAUSE_MS); }, { passive: true });
    row.addEventListener('keydown', () => { touched(); push(CAROUSEL_PAUSE_MS); });
    /* A scroll counts as HIS only close behind his own input — a drag, the fling after it (each of whose events re-arms
       the window, so a long fling stays his to the end), a wheel, a key. Not every scroll that is not the tick's: the
       browser moves the strip itself when its box changes (the PC browser docking into the inspector clamps it), and that
       read as a swipe and froze the strip for eight seconds the moment it opened. */
    row.addEventListener('scroll', () => {
      if (Math.abs(row.scrollLeft - (typeof row._autoLeft === 'number' ? row._autoLeft : -99)) <= 1) return;   // the tick's own write
      if (!held && perfNow() - lastInput > 2500) return;                                                         // not him
      touched();
      push(held ? 60000 : CAROUSEL_PAUSE_MS);
    }, { passive: true });
  };
  FM._carouselPauseMs = CAROUSEL_PAUSE_MS;   // for the suite
  FM._carouselOpenMs = CAROUSEL_OPEN_MS;     // …and how long a strip stands on its first card
  FM._fxAutoPausedFor = function () { return Math.max(0, autoPauseUntil - perfNow()); };   // suite seam: ms of pause left
  function stopAuto() { if (autoTimer) { clearInterval(autoTimer); autoTimer = 0; } }
  function startAuto(row) {
    stopAuto();
    if (row) row._autoFrom = perfNow();   // on show from now (#1346 item 5, above)
    autoTimer = setInterval(() => {
      if (!row || !row.isConnected) { stopAuto(); return; }
      if (row._autoWaits()) return;   // he is on it, or was a moment ago (FM.carouselPause)
      const max = row.scrollWidth - row.clientWidth;
      if (max <= 2) return;
      if (row.scrollLeft >= max - 0.5) return;   // reached the end → STOP here (hit the wall, no loop-back)
      row.scrollLeft = Math.min(max, row.scrollLeft + 1.2);
      row._autoLeft = row.scrollLeft;   // so the strip's own scroll event is not taken for his (queue 931)
    }, 30);
  }
  // Seam: the suite reads this builder's title string rather than OPENING the browser, because
  // opening it mounts every effect thumbnail and a later thumbnail measurement then goes red (queue 445).
  FM._buildFeaturedSrc = function () { return String(buildFeatured); };


  FM.fxBrowser = {
    isFav: isFav, toggleFav: toggleFav,   // so an applied effect's ⋯ menu can favourite it too (#62)
    // Suite seams: whether the sheet is up, and a way to open a category sub-view without hunting for
    // its tile in the grid.
    isOpen: function () { return !!(root && !root.classList.contains('hidden')); },
    side: function () { return _side; },   // 'visual' or 'filters' (#1299)
    /* #1299: the card's own Filters, or the Filters button in Colouring & Media, pressed while this menu shows the filters beside the card (M6r
       desk's three columns, js/inspector.js fltBeside). They open no second list; the press is answered here: the list back at its top, and
       with TYPING (a mouse's press or a key's) its search focused to type in. False when this menu is not showing them */
    fltTop: function (typing) {
      if (!root || root.classList.contains('hidden') || _side !== 'filters') return false;
      scrollEl.scrollTop = 0;
      const q = typing ? scrollEl.querySelector('.flt-q') : null;
      if (q) q.focus({ preventScroll: true });
      return true;
    },
    /* can the Filters side be shown in here for this layer? The audio browser's switch asks before it opens this one on it (#1299) */
    hasFilters: function (layer) { return !!(layer && mes2On() && FM.fxFilters && FM.filters && FM.filters.all().length); },
    /* WHICH LAYER THIS BROWSER IS ADDING TO (queue 905). Needed by FM.deleteLayer, which already stops
       the text editor, the crop tool, the point editor, the fill drag and the tracker when the layer
       under them disappears — and did not know about this one, so the effects browser sat open over a
       layer that no longer existed. Asked rather than stored anywhere else, for the same reason
       FM.fxSheetOpen asks instead of keeping a list of ids. */
    layerId: function () { return _layer ? _layer.id : null; },
    /* Takes the category OBJECT or just its key. It used to take only the object, and passing a key
       did not throw — `cat.key` came back undefined, byCategory(undefined) returned nothing, and you
       got a category view containing an empty grid. A sweep written against that reaches zero tiles and
       passes every assertion it makes about the tiles it reached. Resolving the key here means the
       wrong call is impossible rather than merely documented. */
    _addEffect: function (id, preset) { return addEffect(id, preset); },   // suite seam (queue 722)
    /* #1255 IF2 RECENTS IN REACH (1255-PICKS.md 3.7, "IF2 is good."): under the new look the inspector's Effects page shows the
       recent effects under Add Effect while the layer has none. It asks THIS file for them (the list as drawn here, newest
       first), for each one's picture (the same live tile picture the browser draws), and to add one straight onto a layer by
       the one add path (addEffect: the same push, the same recents, the same landing on its controls), so nothing about an
       effect being added is written twice. */
    recents: function () { return readList(RECENTS_KEY); },
    thumbFor: function (id) { const reg = FM.fxRegistry.get(id); return reg ? thumb(reg) : null; },
    addTo: function (layer, id) { if (!layer || !id) return false; _layer = layer; _into = null; return addEffect(id); },
    _deadShortLabel: deadShortLabel,   // suite seam (queue 744)
    _cannotMove: cannotMove,   // suite seam (queue 746)
    _openCategory: function (cat) {
      const c = (cat && typeof cat === 'object') ? cat : (FM.fxRegistry.categories() || []).filter(x => x.key === cat)[0];
      if (!c) throw new Error('no such effect category: ' + cat);
      return openCategory(c);
    },
    init: function () {
      root = document.getElementById('fx-browser'); if (!root) return;
      scrollEl = root.querySelector('.fxb-scroll');
      searchInput = root.querySelector('.fxb-search-input');
      /* EVERY EXIT NOW MEANS THE SAME THING AS Done (queue 389, and it is queue 333's other half).
         `close()` clears `_picked`, so leaving by the X, by the PC backdrop, or by switching to Filters /
         Audio threw every numbered pick on the floor without a word — while Done, fixed in v9.81, applied
         them. Two exits from one screen disagreeing about what your picks mean is the defect, and it is the
         same argument #333 settled for Done: *"a button labelled Done, beside a numbered selection, cannot
         mean discard"*. Neither can an X, once there are eight badges on screen — his re-report is
         *"The effects selected here still don't do anything at allllllllllllllllll"* with exactly that
         picture, and closing by the X is the likeliest way to have reached it.
         Discarding is still one tap away and now has exactly ONE affordance, which is the commit bar's
         **Clear** — an explicit control that says what it does, rather than three exits that quietly do it. */
      const exitBrowser = () => { if (_side === 'filters') { if (!fltAdd()) FM.fxBrowser.close(); return; } if (_picked.length) commitPicks(); else FM.fxBrowser.close(); };   // #1299: the looks he numbered are added too
      FM._fxExitBrowser = exitBrowser;   // suite seam
      root._fxExit = exitBrowser;        // queue 809/810: how FM.fxSheetExit leaves THIS browser
      root.querySelector('.fxb-close').addEventListener('click', exitBrowser);
      // Click the backdrop (outside the centred panel, on PC) → close. The panel's own clicks have
      // target inside .fxb-top / .fxb-scroll etc., so only a hit on the root backdrop itself closes.
      root.addEventListener('pointerdown', (e) => { if (e.target === root) exitBrowser(); });
      /* The commit bar. It only ever shows in sheet mode and only with something picked, so the
         desktop dialog and an untouched sheet look exactly as they did. */
      if (!root.querySelector('.fxb-commit')) {
        const bar = el('div', 'fxb-commit hidden');
        const clear = el('button', 'fxb-commit-clear', 'Clear');
        const go = el('button', 'fxb-commit-go', 'Add');
        const keep = el('button', 'fxb-commit-keep');
        const paintKeep = () => {
          const on = keepValues();
          keep.classList.toggle('on', on);
          keep.textContent = on ? 'Keep preview values' : 'Add naked';
          keep.title = on
            ? 'Effects land with the values the preview was drawn with'
            : 'Effects land fresh, with their default values';
        };
        keep.addEventListener('click', () => { setKeepValues(!keepValues()); paintKeep(); });
        paintKeep();
        clear.addEventListener('click', () => { _picked = []; paintPicks(); restartPreview(); });
        go.addEventListener('click', () => commitPicks());   // not bound bare: commitPicks' argument is an effect to add, and a click event is not one
        bar.appendChild(clear); bar.appendChild(keep); bar.appendChild(go);
        root.appendChild(bar);
      }
      const searchBtn = root.querySelector('.fxb-search-btn');
      /* #1299: on the Filters side the magnifier goes to that side's own field, which is already on show; Esc in it, empty, leaves as here */
      searchBtn.addEventListener('click', e => { if (_side !== 'filters') return; e.stopImmediatePropagation(); const f = scrollEl.querySelector('.flt-q'); if (f) f.focus(); });
      scrollEl.addEventListener('keydown', e => {
        if ((e.key !== 'Escape' && e.code !== 'Escape') || _side !== 'filters' || !e.target.classList || !e.target.classList.contains('flt-q') || e.target.value) return;
        e.preventDefault(); e.stopPropagation(); exitBrowser();
      });
      searchBtn.addEventListener('click', () => { searchInput.classList.toggle('hidden'); if (!searchInput.classList.contains('hidden')) searchInput.focus(); else { searchInput.value = ''; rebuild(); } });
      /* queue 809: Escape inside the search box was swallowed — the window handler returns early for
         an editable target, and the input itself only listened for 'input'. So it neither cleared the
         search nor closed the browser: the one key everyone presses to back out did nothing at all.
         Clears a search first, leaves the browser when there is nothing left to clear. */
      searchInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' && e.code !== 'Escape') return;
        e.preventDefault(); e.stopPropagation();
        if ((searchInput.value || '').trim()) { searchInput.value = ''; rebuild(); return; }
        searchInput.classList.add('hidden');
        if (FM._fxExitBrowser) FM._fxExitBrowser();
      });
      searchInput.addEventListener('input', () => { clearTimeout(_searchDebounce); _searchDebounce = setTimeout(rebuild, 120); });   // debounce: every keystroke tore down + rebuilt the whole result grid, re-mounting a canvas per match
    },
    open: function (layer, opts) {
      if (!root) FM.fxBrowser.init();
      if (!root) return;
      if (fltBeside(layer, opts)) return;   // #1299
      /* S71f (#1289, the review): in the three columns the card's own + Add Effect can be pressed while this browser is up beside it. For the
         list it is adding to there is nothing to do; for another one (a filter's own) the picks stay with it, and in both the parked
         time, because the clock here is the preview's */
      const to = layer || (FM.scene && FM.layerById(FM.scene, FM.scene.selectedId));
      const here = !!(_layer && to && to.id === _layer.id && document.body.classList.contains('fxb-desk3') && !root.classList.contains('hidden'));
      const up = here && _anchorScene === FM.scene;
      const into = (opts && opts.into) || null;
      if (up && into === intoNow(to)) { _into = into; return; }   // S71l: asked again after an undo it is the same list too
      _layer = to;
      // opts.into: add into a FILTER's own list rather than the layer's stack (queue 113). Held by
      // identity, and re-checked against the live layer at add time — the same reason addEffect
      // re-resolves the layer rather than trusting the one cached here.
      _into = into; _intoNth = -1; intoNow(to);
      if (!_layer) { if (FM.toast) FM.toast('Select a layer first', 1400); return; }
      searchInput.value = ''; searchInput.classList.add('hidden');
      if (!up) {
        _picked = []; _held = false;
        _anchorTime = (typeof FM.time === 'number') ? FM.time : null;   // queue 722: BEFORE restartPreview() moves the clock
        _anchorScene = FM.scene;                                          // queue 690: the parked time belongs to THIS project — see close()
      }
      oneList(opts && opts.side);          // #1299: before the sheet, so an effect open in the card brings the three columns up in its one step
      const sheet = FM.fxSheet(root);      // the sheet (queue 277, and PC too since 303) — geometry defined once, up top
      if (_side === 'filters' && FM.fxFilters) FM.fxFilters.clear();
      sideIs(opts && opts.side === 'filters' && fltHere() ? 'filters' : 'visual');   // #1299: the audio browser's Filters opens it there
      if (_side === 'filters') { _anchorTime = null; _anchorScene = null; scrollEl.scrollTop = 0; }
      root.classList.remove('hidden');
      rebuild();
      paintPicks();
      if (_side === 'filters') return;
      if (sheet) restartPreview();     // isolate + loop the layer straight away, with an empty stack
      // one-time discoverability nudge for the hidden gesture (people who have met it elsewhere know it; new users don't)
      if (FM.toast && !localStorage.getItem('fm.fx.presetHint')) {
        try { localStorage.setItem('fm.fx.presetHint', '1'); } catch (_) {}
        FM.toast('Tip: hold any effect to browse its presets', 2600);
      }
    },
    /* HIDING COMES FIRST, before anything that could throw. Everything after it is teardown, and one
       of those steps repaints — which can throw on a media layer whose element is not ready. When it
       did, the overlay stayed on screen with no way out. Whatever else fails here, the browser closes. */
    close: function () {
      _into = null; if (!root) return;
      root.classList.add('hidden');
      /* THE PLAYHEAD GOES BACK WHERE HE PARKED IT (queue 690). The preview loop took the clock the moment the
         sheet opened — setTime(layer.start), then 24 frames a second — and this used to throw the parked time
         away and stop the loop wherever it happened to be. So every trip through + Add Effect, adding one or
         backing out with the X, came back with the playhead somewhere random inside the clip (measured: parked
         at 2.5s, back at 1.27s by the X and 0.67s by Add). The canvas showed a different frame from the one he
         was working on, and the next keyframe he set — often on the effect he had just added — landed at the
         wrong time. Queue 722 already promised the parked time matters ("park the playhead on the beat, add
         Beat Slam, the hit lands there"); the hit landed there and he was taken somewhere else to look at it.
         Only when the project is the one he parked it in: a scene swapped underneath the sheet keeps its own. */
      rePark();   // S71f: held, the playhead is already where he has it
      const parked = parkedTime();
      if (_side === 'filters') { sideIs('visual'); if (FM.fxFilters) FM.fxFilters.clear(); scrollEl.innerHTML = ''; }   // #1299: the next opening is on the effects, and no look is left mounted
      _picked = []; _anchorTime = null; _anchorScene = null; FM.fxSheet(root, false);
      stopPreview(parked); stopAuto();
      if (FM.fxThumbs) FM.fxThumbs.stopAll();
      root.querySelectorAll('.fxb-catview').forEach(v => v.remove());
      _catDepth = 0;   // belt-and-braces: a leaked depth must never survive close/reopen
      if (FM.releaseScratchSoon) FM.releaseScratchSoon();   // #1095: every pick deepened the previewed stack, and its plates were kept for the life of the page (compositor.js)
    },
  };
})(window.FM);
