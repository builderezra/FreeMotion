/* FreeMotion — Timeline UI: each layer is a row with a HEAD (eye/thumb/name/lock,
 * drag-to-reorder) + a clip LANE (colored bar, keyframes, trim grips, waveform). The timeline
 * IS the layer manager — there is no separate layers panel. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let rulerEl, tracksEl, playheadEl, innerEl, snaplineEl, loopRegionEl, timelineEl;
  let HEAD_W = 172;
  let zoom = 1;          // 1 = fit-to-width; >1 zooms in (lanes scroll horizontally, heads stay pinned)
  // Fixed-centre playhead — now UNIVERSAL (phone AND desktop): the line (#tl-centerline) is
  // CSS-pinned at TRUE screen centre (left: 50vw) and NEVER moves; the content scrolls under it. PAD
  // shifts the ruler/clips/keyframes right so the current time lands exactly under that line —
  // PAD = (half the viewport) − head column. Left pad lets t=0 reach centre; the trailing pad in
  // applyInnerWidth() lets t=duration reach it too. (isPhone() below is kept only for TOUCH-input
  // behaviours like pinch-zoom and clip long-press — it no longer gates the playhead mechanic.)
  let PAD = 0, scrub = null, pinch = null; const pointers = new Map();
  // The scrollLeft value the playhead itself last wrote. A native 'scroll' whose scrollLeft matches this
  // was caused by us (time→scroll) and must be ignored; anything else is a real user scroll that should
  // DRIVE the playhead (so the view + FM.time can never decouple → no "click sends me to the start").
  let lastProgScroll = -1;
  let userScrollAt = 0, scrollSettle = 0;   // user-scroll grace window: while swiping, the finger owns scrollLeft
  const TRIM_EDGE = 46;     // px from a viewport edge that triggers auto-scroll while trimming
  let trimScrollRAF = 0;
  /* ⚠️ THE PHANTOM CLICK — queue 707, measured 2 Sep with real touch. Holding a trim grip on a phone arms the
     trim, and arming selects the layer, and selecting opens the docked edit sheet — UNDER THE FINGER. When
     the finger lifts, the browser dispatches its compatibility `mouseup` and `click` at the release point,
     and they hit-test into the sheet that was not there when the finger landed. A 3px tremor put that click
     on `.qr-nudge` and the clip's start jumped to the playhead: 2/2.5 became 0/4.5 with nothing dragged;
     without the tremor it landed on a row gap and nothing happened, which is why it looked random. The trim
     code never ran (FM._lastTrim stayed null); the SHEET did it. So: after a touch gesture on the timeline
     ends, clicks are swallowed for a moment. 300ms is far past the synthesized click (same task as the
     touchend) and well short of any deliberate tap. */
  let clickShieldUntil = 0;
  /* NEVER SHORTEN AN ACTIVE SHIELD (queue 710). Every touch release re-arms this; a plain assignment let a later,
     shorter re-arm cut an earlier one off. Extend or keep, never shrink — a shield the next tap can cut short is
     not a shield. */
  function shieldClicks(ms) { const until = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + (ms || 300); if (until > clickShieldUntil) clickShieldUntil = until; }
  FM._clickShieldReset = function () { clickShieldUntil = 0; };   // seam: a test that arms a long shield must be able to drop it
  FM._shieldClicks = shieldClicks;   // seam
  FM._clickShieldLeft = () => Math.max(0, clickShieldUntil - (typeof performance !== 'undefined' ? performance.now() : Date.now()));   // seam: ms of shield remaining
  document.addEventListener('click', (e) => {
    if ((typeof performance !== 'undefined' ? performance.now() : Date.now()) < clickShieldUntil) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  /* The same thing for dragging a clip BODY (queue 115). Ezra: "when dragging a layer and you get to
   * the end of the screen, make it so the screen moves so you can keep dragging… like how we have the
   * selecting multiple layers tool." Separate handle from the trim one because both can never be live
   * at once but sharing a variable would silently couple two loops that stop for different reasons.
   * CLIP_SCROLL_MAX is a structural brake, not a tuning knob — see clipEdgeScroll. */
  let clipScrollRAF = 0;
  const CLIP_SCROLL_MAX = 1200;   // ~20s of continuous edge-hold at 60fps; a real drag never reaches it
  function isPhone() { return window.matchMedia('(max-width: 700px)').matches; }
  /* WHO THE PLAYHEAD BUTTONS ACT ON (queue 169). The floating nudge pair and trim/split trio used to
   * read FM.selectedLayer — the PRIMARY layer — so with three clips selected they showed themselves
   * over the playhead and then quietly edited one of the three. The inspector carried a second,
   * selection-aware copy of the same six buttons, which is the duplication Ezra asked to end: "get rid
   * of the buttons that are near the play head". Deleting the inspector copies is only safe once these
   * mean the same thing, so they read the selection now. With one clip selected the set is [that clip]
   * and every path below is the one that already shipped. */
  function clipToolAll() {
    const ids = FM.selectionIds ? FM.selectionIds() : (FM.scene.selectedId ? [FM.scene.selectedId] : []);
    return ids.map(id => FM.layerById(FM.scene, id)).filter(Boolean);
  }
  /* ⚠️ queue 816: A LOCKED CLIP IS NOT A TARGET. A locked layer stays SELECTABLE on purpose (see the
     clip-body handler: "locked: selectable, never movable"), and every other way of retiming one refuses
     — the body drag, the reorder handle, the keyboard nudge. These four helpers did not, so A trimmed the
     head, D the tail and S split a clip he had locked precisely so that could not happen. Filtered here,
     at the one place all of them read, rather than in four bodies that would drift apart again. The rail
     hides itself as a consequence, which is the honest signal; the keys say why (see clipKeyAction). */
  function clipToolTargets() { return clipToolAll().filter(l => !l.locked); }
  /* 0 = the playhead is inside at least one selected clip, so trim and split can do something.
   * ±1 = it is off every one of them, and the sign says which way the block has to travel.
   * null/0-length = nothing selected. For a single clip this is exactly FM.clipPlayheadSide. */
  function clipToolSide(layers) {
    if (!layers || !layers.length || !FM.clipPlayheadSide) return 0;
    if (layers.some(l => FM.clipPlayheadSide(l) === 0)) return 0;
    const lastEnd = Math.max.apply(null, layers.map(l => l.start + l.duration));
    return FM.time >= lastEnd ? 1 : -1;
  }
  /* ═══ THE CLIP OPERATIONS BEHIND THE BUTTONS AND THE KEYS (queue 765). One body each, so a key and its button
   * can never disagree. Playhead INSIDE the selected clip(s): trim the start, split, trim the end. OUTSIDE: move
   * the block to the playhead, or stretch its near edge out to meet it. Each returns true when something changed.
   * The bodies are the ones the buttons had; they moved here unchanged. */
  function clipCutTargets() { return clipToolTargets().filter(l => FM.time > l.start + 1e-4 && FM.time < l.start + l.duration - 1e-4); }
  function clipAfterCut() { FM.refreshAll(); if (FM.history) FM.history.commit(); }
  function clipTrimStart() {
    const ls = clipCutTargets(); if (!ls.length) return false;
    ls.forEach(l => {
      const cut = FM.time - l.start;
      /* ⚠️ queue 914.2: THE SOURCE CUT AWAY IS MEASURED BEFORE THE HEAD MOVES. layerSourceAdvance integrates the
         speed curve from `l.start`, and speed keyframes are in absolute project time — so asked AFTER the head
         had moved, it integrated [new start, new start + cut] instead of the part actually cut away, and on a
         0.5x → 2x ramp the surviving picture jumped 0.375s of source forward (#912 audit). FM.trimLayerHead and
         the trim grip both ask first; FM.headSourceDelta is that question. A flat speed gives the same number
         either way, so only a ramped clip changes. Reversed stays untouched — its head is the window END. */
      const src = FM.headSourceDelta ? FM.headSourceDelta(l, cut) : (FM.layerSourceAdvance ? FM.layerSourceAdvance(l, cut) : cut * (l.speed || 1));
      l.start = FM.time; l.duration -= cut;
      if (l.type === 'video' && !l.reversed) l.trimStart = (l.trimStart || 0) + src;
      /* ⚠️ queue 817: AND THE CUES COME WITH IT. Caption times are stored LOCAL to the clip, so anything
         that moves `start` has to take the same amount back out of them — the comment on FM.shiftLayerCues
         says "a THIRD caller turned up and had lost it", and this key was the fourth. Without it, trimming
         a second off the head showed every caption a second late and pushed the last ones off the end,
         while dragging the same clip's grip by the same amount left them exactly where they were. */
      if (FM.shiftLayerCues) FM.shiftLayerCues(l, cut);
      if (FM.shiftLayerFxClock) FM.shiftLayerFxClock(l, cut);   // queue 823: and the effect clock, or Drift/Spin jump
    });
    clipAfterCut(); return true;
  }
  function clipTrimEnd() {
    const ls = clipCutTargets(); if (!ls.length) return false;
    ls.forEach(l => {
      const nd = FM.time - l.start;
      /* ⚠️ queue 914.3: A REVERSED CLIP'S TAIL IS THE SOURCE WINDOW'S START. It plays
         `trimStart + (total - adv)`, so shortening `duration` alone shrank `total` and slid every frame that was
         kept by the amount cut — the first frame was no longer the one he had been looking at (#912 audit). The
         window's start has to come UP by the source the tail consumed, measured on the real curve before the
         duration changes: the same rule the right trim grip's `rev` branch and FM.extendClipTo apply. */
      if (l.type === 'video' && l.reversed) {
        const gone = FM.speedAdvanceOver ? FM.speedAdvanceOver(l, nd, l.duration) : (l.duration - nd) * (FM.speedAt ? FM.speedAt(l, l.start) : 1);
        l.trimStart = (l.trimStart || 0) + gone;
      }
      l.duration = nd;
    });
    clipAfterCut(); return true;
  }
  async function clipSplit() {
    const ls = clipCutTargets(); if (!ls.length) return false;
    /* queue 823: ONE UNDO FOR ONE PRESS. FM.splitLayer commits history itself, so splitting a selection of
       four clips left four entries and undo took them apart one at a time — it read as undo only half
       working. FM.duplicateSelection has muted the inner commits and written one at the end since it was
       written (js/app.js), for exactly this; same pattern, restored in a finally so a throw mid-way cannot
       leave history muted for the rest of the session. */
    const hist = FM.history, batch = !!(hist && hist.mute && ls.length > 1);
    /* bughunt2 #1: AN UNDO OR REDO DURING THE BATCH ENDS IT. Each split awaits a media load, and history.undo is
       not muted — only commit is — so an Undo pressed mid-batch restores the scene from the snapshot BEFORE the one
       this batch started on. FM.splitLayer abandons the split it is in (the head it cut is gone), but the loop
       would carry on splitting the RESTORED copies of the remaining clips by id, and the commit below would then
       push that as a new step and throw the redo tail away. While muted nothing else can move the stack, so a
       change in its position or length means an undo, redo or reset happened: split nothing more, commit nothing. */
    const steps = () => (hist && hist._steps) ? hist._steps() : null;
    const at = steps();
    const moved = () => { const s = steps(); return !!(at && s && (s.index !== at.index || s.len !== at.len)); };
    if (batch) hist.mute();
    try {
      for (const l of ls) {
        if (moved()) break;
        if (FM.layerById(FM.scene, l.id) !== l) continue;   // replaced under us: never split a restored copy by id
        await FM.splitLayer(l.id);
      }
    }
    finally { if (batch) hist.unmute(); }
    if (batch && !moved()) hist.commit();
    return true;
  }
  /* ═══ ON A CLIP'S EDGE (#1380 clause 6). His words: "Text clip at 0, playhead at 0: A does nothing; S says "No more source to extend into"".
     There the clip has no part to cut and nowhere to go (its edge is where the key would bring it), and a text has no source at all. So A, S and D
     say the one thing that is true, and the source line is left to the one case it is about: a video or a sound whose file has no more to give.
     "On the edge" is FM.clipPlayheadSide's own width. A move looks at the near edge of the whole block, a stretch at each clip's own. The line
     names the playhead and the clip he can see here, so it is said only while this timeline is the one on the screen (tlSeen). */
  const EDGE = 1e-4;
  function onOwnEdge(l) { return Math.abs(FM.time - l.start) <= EDGE || Math.abs(FM.time - (l.start + l.duration)) <= EDGE; }
  function allOnEdge(ls) { return !!ls.length && ls.every(onOwnEdge); }
  function blockOnEdge(ls) {
    if (!ls.length) return false;
    const first = Math.min.apply(null, ls.map(l => l.start)), last = Math.max.apply(null, ls.map(l => l.start + l.duration));
    return Math.abs(FM.time - first) <= EDGE || Math.abs(FM.time - last) <= EDGE;
  }
  function edgeLine(ls) { return ls.length > 1 ? 'The playhead is on the clips’ edge. Move it into a clip to cut or split.' : 'The playhead is on the clip’s edge. Move it into the clip to cut or split.'; }
  function tlSeen() { return !!timelineEl && timelineEl.clientWidth > 0 && getComputedStyle(timelineEl).visibility !== 'hidden'; }
  function sayOnEdge(ls) { if (FM.toast) FM.toast(edgeLine(ls), 2600); return false; }
  /* #1386 (15), #1387 (4): what a press that changed nothing says when the edge line does not (this timeline is not the one on the screen, or a video or
     a sound has run out). A move is there already, and only a video or a sound has a source to run out of. */
  function noSource(ls) { return ls.some(l => l.type === 'video' && !onOwnEdge(l)) ? 'No more source to extend into' : ls.length > 1 ? 'Those clips already reach the playhead' : 'That clip already reaches the playhead'; }
  function clipNudge(one, many, still, none) {
    const targets = clipToolTargets();
    if (!targets.length) return false;
    if (still(targets) && tlSeen()) return sayOnEdge(targets);
    if (targets.length === 1 ? one(targets[0], FM.time) : many(targets, FM.time)) {
      FM.requestRender(); FM.timeline.rebuild();
      if (FM.inspector) FM.inspector.refresh();
      if (FM.history) FM.history.commit();
      return true;
    }
    if (FM.toast) FM.toast((none || noSource)(targets), 1500);
    return false;
  }
  /* Many clips move as a BLOCK and every clip keeps its offset from it. Snapping them all to one start would
     destroy the timing between them, which is the opposite of what a multi-select is for. Copied from the
     inspector row this replaced (inspector.js alignRow) rather than re-derived, so the two cannot disagree. */
  function clipMoveToPlayhead() {
    return clipNudge(
      (l, t) => FM.moveClipTo(l, t),
      (ls, t) => {
        const firstStart = Math.min.apply(null, ls.map(l => l.start));
        const lastEnd = Math.max.apply(null, ls.map(l => l.start + l.duration));
        const d = t - (t >= lastEnd ? lastEnd : firstStart);
        if (!d) return false;
        /* bughunt2 #3: A GROUP BAR IN THE SELECTION CARRIES ITS MEMBERS, the rule FM.moveClipTo applies to one clip and
           FM.moveLayerToPlayhead to a selection. Without it the bar slid to the playhead and the layers inside it stayed
           where they were, so the group's window no longer held its own contents. Locked members stay put, as they do
           there; a member that is also selected is in the set once, so it moves once. */
        const movers = new Set(ls);
        ls.forEach(l => { if (l.type === 'group' && FM.groupDescendants) FM.groupDescendants(l.id).forEach(m => { if (m && !FM.staysPut(m)) movers.add(m); }); });
        movers.forEach(l => { l.start += d; if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(l, d); });
        return true;
      }, blockOnEdge, ls => ls.length > 1 ? 'Those clips are already at the playhead' : 'That clip is already at the playhead');
  }
  function clipExtendToPlayhead() {
    return clipNudge(
      (l, t) => FM.extendClipTo(l, t),
      (ls, t) => ls.reduce((moved, l) => (FM.extendClipTo(l, t) ? true : moved), false), allOnEdge);
  }
  /* queue 816: a key pressed on a locked clip has to SAY so. Silence would read as the key being
     broken — and on the phone the rail is hidden in this state, so the keyboard is the only way in. */
  function sayLocked() {
    const all = clipToolAll();
    if (all.length && all.every(l => l.locked) && FM.toast) FM.toast(all.length > 1 ? 'Those clips are locked' : 'That clip is locked', 1600);
  }
  /* ═══ THE PHONE'S BUTTONS ARE THESE BODIES TOO (queue 914.1). The phone has no key rail — styles.css hides it
   * under 700px — so the quick row under a clip and the multi-select "Edit N clips" row are its A / S / D. They
   * kept their own copies of every body, and each fix that landed here passed them by: a phone Trim-start put
   * every caption a second late (817), made Drift/Spin jump (823), and trimmed, split and moved a clip he had
   * LOCKED (816) — all measured by the #912 audit. The buttons call this by NAME rather than by key letter:
   * each one is drawn for a side of the playhead, and a letter would re-decide the action from wherever the
   * playhead is at the press. Returns what the body returns (split is async and returns its promise). */
  function clipOpAction(name) {
    const body = { trimStart: clipTrimStart, trimEnd: clipTrimEnd, split: clipSplit, move: clipMoveToPlayhead, extend: clipExtendToPlayhead }[name];
    if (!body) return false;
    if (!clipToolTargets().length) { sayLocked(); return false; }
    return body();
  }
  /* ═══ A / S / D (queue 765, clauses 2–4). His words: "A will be cut all the way to the left and jump to left, S will
   * be split down the middle, D will be Jump to the right. also for the split ones when hovering over a layer they
   * will be the same, but the others will have to change based on what side of the layer u are on. coz a is always
   * resmbling of the left and d for the right. Make it so if ur not hovering over the clip tho and you press s no
   * matter which side it will extend the clip to the playhead. while a and d just bring it to the playhead."
   * Read as: playhead INSIDE the selected clip → A cuts away the left part, S splits, D cuts away the right part —
   * the same whichever way round. Playhead OUTSIDE → S stretches the near edge out to it, whichever side it is on;
   * A brings the clip LEFT to it when the playhead is on the left, D brings it RIGHT when on the right, and the
   * letter for the other side does nothing (A is always the left, D always the right). The reading is logged in
   * REQUESTS.md #765 as a question he can correct. Returns true when something changed. */
  function clipKeyAction(k) {
    const targets = clipToolTargets();
    if (!targets.length) { sayLocked(); return false; }
    const side = clipToolSide(targets);
    if (side === 0) {
      if (k === 'a') return clipTrimStart();
      if (k === 'd') return clipTrimEnd();
      if (k === 's') { clipSplit(); return true; }
      return false;
    }
    if (k === 's') return clipExtendToPlayhead();
    if ((k === 'a' && side < 0) || (k === 'd' && side > 0)) return clipMoveToPlayhead();
    if ((k === 'a' || k === 'd') && blockOnEdge(targets) && tlSeen()) return sayOnEdge(targets);   // #1380 (6): the far side's key, on the edge
    return false;
  }
  function fps() { return FM.scene.project.fps || 30; }
  function snapT(t) { const f = fps(); return Math.round(t * f) / f; }
  // The current time sits at TRUE SCREEN CENTRE (v4.97). Ezra: "i meant i want the play head and
  // button centred to the screen not the timeline."
  //
  // The complication is that the line and the content live in different coordinate spaces.
  // #tl-centerline is absolutely positioned inside #timeline-panel, and the content's x is also
  // measured from that panel — but in Studio the panel starts after the left rail and the inspector,
  // so "half the viewport" from the panel's edge is NOT half the viewport from the screen's. Neither
  // the original `innerWidth/2` (which landed at panelLeft + innerWidth/2 = 1126px on a 1440 screen)
  // nor v4.96's panel-centre (923px) was screen centre (720px).
  //
  // So panelLeft is measured once here and published as --tl-panel-left. CSS subtracts it from 50vw
  // for the line, and the same number is subtracted here for the content — one measurement, two
  // consumers, so they cannot drift apart. It is written on every recompute (init, rebuild, resize,
  // and the ResizeObserver below that catches a layout switch), never per frame during a drag: the
  // iOS URL-bar drift this file warns about came from per-frame rect reads, not from this.
  //
  // …and it is measured in the editor's OWN LAYOUT, with any ancestor transform taken back out.
  // getBoundingClientRect() reports where a box is PAINTED, and the project-open push (js/home.js)
  // makes #app position:fixed and slides it a whole viewport across the screen for PUSH_MS. Any
  // recompute landing inside that window used to store the TRANSLATED edge — and one reliably does:
  // the deferred filmstrip build below (`FM.buildClipStrip(m, 8).then(… rebuild())`) resolves a
  // couple of ms AFTER the push starts, so opening any project holding an image or video clip
  // stored `--tl-panel-left: 390px` on a 390px phone. The line is pinned at
  // calc(50vw - var(--tl-panel-left)) = 195 - 390 = -195px, i.e. a full half-screen off the left
  // edge, and nothing recomputes again once the push ends — so the playhead is simply GONE for the
  // rest of the session and only a restart brings it back. Measured on v5.93 at 390x844: 12 of 12
  // cold opens of a one-image project, 8 of 8 with four images, 0 of 8 with no media at all (no
  // media, no deferred strip, no rebuild inside the window) — which is exactly why it reads as
  // intermittent from the outside.
  //
  // Both consumers of this number — the line and the clip content — live INSIDE that transform and
  // ride it, so the transform is precisely the part that must not be counted. Subtracting it makes
  // the measurement correct at EVERY instant of the animation instead of only after it: no timer,
  // no setTimeout tuned against PUSH_MS, nothing to race. Verified against the truth (the at-rest
  // value) on every frame of a real push: raw rect drifted 0 → 1440px, this drifted 0.00px, in
  // classic and in Studio (where the honest answer is 405.59px, not 0).
  function panelLeft() {
    const p = document.getElementById('timeline-panel');
    if (!p) return 0;
    let L = p.getBoundingClientRect().left;
    for (let n = p; n && n !== document.documentElement; n = n.parentElement) {
      const t = getComputedStyle(n).transform;
      if (t && t !== 'none') L -= translateX(t);
    }
    return L;
  }
  // translateX out of a computed `transform`. Every transform this app ever puts on an ancestor of
  // the timeline is a pure translate3d — the four project-open/close keyframes (fm-push-in,
  // fm-push-out, fm-pop-in, fm-pop-out) and nothing else — so the x offset is the matrix's e/m41
  // component. Falls back to parsing the string where DOMMatrixReadOnly is missing, and to 0 (i.e.
  // today's raw behaviour) if it cannot tell, because a wrong guess here moves the playhead.
  function translateX(t) {
    try { if (window.DOMMatrixReadOnly) return new DOMMatrixReadOnly(t).m41 || 0; } catch (e) {}
    const m3 = /matrix3d\(([^)]+)\)/.exec(t);
    if (m3) return parseFloat(m3[1].split(',')[12]) || 0;
    const m2 = /matrix\(([^)]+)\)/.exec(t);
    if (m2) return parseFloat(m2[1].split(',')[4]) || 0;
    return 0;
  }
  /* HOW WIDE THE TRACK-HEAD COLUMN ACTUALLY IS.
   *
   * Every clip's x, the scrub mapping and PAD are all built on this number, and t=0 is supposed to land
   * exactly under the fixed centre line. It was read as
   *     getComputedStyle(document.body).getPropertyValue('--head-w')
   * in three places — and since v8.55 that has been the WRONG ELEMENT. The narrow head is declared as
   *     #tl-inner.tl-no-groups { --head-w: 72px; }   (it was on #tl-tracks — see the note at buildTracks)
   * and a custom property cascades DOWN, never up, so body kept reporting the :root value of 90 while
   * the column rendered at 72. A project with no groups — which is most projects — therefore drew every
   * clip 18px to the LEFT of the time the playhead said it was at, in every project, in every session,
   * and a refresh could not help because nothing was wrong with the saved file. That is exactly what he
   * reported: "the timeline is actually broken and is starting early … every project is broken the same
   * way … refreshing page didn't fix".
   *
   * So it MEASURES the column that really rendered rather than reading a constant off some element and
   * hoping the two agree. A future rule can move the variable anywhere it likes; the geometry cannot
   * drift from the layout again, because it is now taken FROM the layout. The variable is only the
   * fallback for the first call, before any head exists to measure. */
  function readHeadW() {
    const hs = document.querySelector('#tl-tracks .tl-headspace') || document.querySelector('#tl-tracks .track-head');
    if (hs) { const w = hs.getBoundingClientRect().width; if (w > 1) return Math.round(w); }
    const src = document.getElementById('tl-tracks') || document.body;
    return parseInt(getComputedStyle(src).getPropertyValue('--head-w'), 10) || HEAD_W;
  }
  FM._tlHeadW = readHeadW;   // suite seam: the measured column, to check against the clip geometry
  /* #1255 AUD3, THE LOGGER'S CALL (11 Dec): THE LINE LEAVES THE SCREEN'S MIDDLE ONLY WHERE THAT MIDDLE IS NOT AT LEAST LINE_IN
     PAST THE LEFT EDGE OF THE LANES ON SCREEN, AND THEN IT STANDS IN THE MIDDLE OF THOSE LANES. His v4.97 feel stays: the line stays
     put and the lanes move under it. But a left panel under the look on a computer (body.fxb-b4r-open: Sound effects, Audio react,
     the effects and the elements browsers) moves #app right by its own width, and the screen's middle then fell on the track heads
     or under the panel itself while PAD, which cannot go below 0, left the current time elsewhere: measured on 25c05548c at 1280,
     Sound effects put the line at 641 over the heads with the time at 693, Audio react put it behind its 704 px panel with the time
     at 808. The inspector's column does the same on a narrow computer (its 300 px and the 104 px heads pass the middle below 808
     px, so the line stood on the heads 44 px left of the time at 720), and a middle only just past the heads put the knob on
     their edge (16 px past them at 840). So where the screen's middle is less than LINE_IN past the left edge of the lanes he can
     see, the line stands in the middle of those lanes (the timeline's own width less the head column) and PAD puts the current
     time under it, clear of the panel and the heads. Anywhere else, a panel up or not (the effects browser at 1280 leaves the
     middle well inside), nothing changes: the screen's middle. Only the left edge is asked: every panel that moves the lanes
     opens on their left, so the lanes run to the window's right edge, far past the middle. The same one measurement feeds both
     consumers, as --tl-panel-left does: --tl-line-x is the line's place inside the panel, removed whenever it is the screen's
     middle, so styles.css falls back to today's 50vw.
     …and the place is this timeline's to choose only while its own lanes are drawn: under another timeline drawn over them (this
     one's lanes hidden, visibility), the line keeps the screen's middle that timeline measures its own time from, checked again
     after every rebuild, whichever timeline drew (lineGuard, below fireRebuilt). */
  const LINE_IN = 32;   // px the screen's middle must be past the lanes' left edge for the line to stay there
  function lanesDrawn() { return !!timelineEl && getComputedStyle(timelineEl).visibility !== 'hidden'; }
  function lineMid(L) {
    const half = window.innerWidth / 2;
    if (!lanesDrawn()) return half;
    if (half >= L + HEAD_W + LINE_IN) return half;
    return Math.round(L + HEAD_W + laneViewW() / 2);
  }
  function recomputePad() {
    const L = panelLeft(), mid = lineMid(L), root = document.documentElement.style;
    root.setProperty('--tl-panel-left', L + 'px');
    if (mid !== window.innerWidth / 2) root.setProperty('--tl-line-x', (mid - L) + 'px');
    else root.removeProperty('--tl-line-x');
    lineIn(mid !== window.innerWidth / 2);
    PAD = Math.max(0, mid - L - HEAD_W);
  }
  /* …AND A LINE IN THE LANES BEGINS UNDER THE FAR RUN'S BAND (979). On a computer whose transport row hangs its far run in a band
     under the row (styles.css: at 1226 px and under, or .t-band past it) that band holds the line's top, the far run at its right
     end, and the middle of the lanes falls on its buttons: measured, the disc stood on the version chip at 1280 with Sound
     effects up (a click there updates the app) and on the cog, the notes or help from 701 to 869 px beside the inspector. So a
     line in the lanes is marked .tl-in-lanes and styles.css starts it under the band, where the lanes' ruler starts, its disc
     clear of every button; a line at the screen's middle stands in the band as before, where nothing sits. */
  function lineIn(on) { const cl = document.getElementById('tl-centerline'); if (cl) cl.classList.toggle('tl-in-lanes', on); }
  function lineGuard() { if (!lanesDrawn()) { document.documentElement.style.removeProperty('--tl-line-x'); lineIn(false); } }
  // NOTE: #tl-centerline is pinned ENTIRELY in CSS (left: 50vw, or --tl-line-x from recomputePad above while the screen's middle
  // is not LINE_IN past the lanes' left edge, written only on a recompute like --tl-panel-left). JS never positions it per frame, so it
  // physically cannot move — reading getBoundingClientRect per-frame was what let it drift on real
  // iOS (URL-bar collapse shifts the viewport mid-drag). JS only scrolls the content under the line.
  function showSnap(t) { if (snaplineEl) { snaplineEl.style.left = (HEAD_W + PAD + t * pxPerSec()) + 'px'; snaplineEl.classList.remove('hidden'); } }
  function hideSnap() { if (snaplineEl) snaplineEl.classList.add('hidden'); }
  let dragging = false;
  let kfDrag = null;
  // Every diamond a keyframe drag carries — the live stack at its time (queue 690), or the one it started on.
  const kfDots = (g) => (g && g.dots && g.dots.length) ? g.dots : (g && g.dot ? [g.dot] : []);
  /* queue 921 S7 (§16.3): this device's role may not change the edit. Asked at each gesture START, after the
     selection handling, so a Viewer can still pick a clip to look at. */
  const roNow = () => !!(FM.collab && FM.collab.readOnly && FM.collab.readOnly());
  // Press-and-hold before a keyframe becomes draggable. Was 600ms ("hold on it for a second"), which
  // in the hand felt like waiting rather than deciding; 320ms still can't be hit by a tap or by the
  // start of a timeline scrub (both move within ~100ms) but stops the deliberate press from dragging.
  const KF_HOLD_MS = 320;
  /* ⚠️ AN ARMED HOLD IS STILL A HOLD UNTIL THE FINGER REALLY TRAVELS (queue 690). On the phone the hold IS the only way
     into a keyframe's menu — Delete, easing, loop — because a finger never double-clicks or right-clicks. Once the hold
     armed, the drag branch used to treat ANY pointermove as a retime, and a real finger resting on glass for half a
     second always drifts a pixel or two: measured with a trusted touch, a 1px tremor during a 0.65 s hold and the menu
     never opened. His #625: "sometimes I try to delete them and I can’t". 6px is the trim grip's own "a finger that
     has not moved 6px since it landed" (queue 707), and under the pre-arm 10px, so a hold that survives arming keeps
     surviving the same wobble after it. */
  const KF_DRAG_SLOP = 6;
  const TAP_SLOP = 10;   // #1383 (3): how far a finger may wander on the add row, or on a waiting track, and still have tapped it
  let trimDrag = null;
  let clipMove = null;   // dragging a clip body to reposition it in time
  function unliftClips() { if (tracksEl) tracksEl.querySelectorAll('.clip-lifted').forEach(c => c.classList.remove('clip-lifted')); }   // #1075: the lift ends with the gesture, however it ends

  let slipDrag = null;   // SLIP: sliding the media inside a clip while its timeline position stays put
  let cueDrag = null;    // moving / trimming one CAPTION CUE inside its track's clip
  let lpFiredAt = 0;     // when a header long-press fired — suppresses the trailing click/contextmenu
  let clipTap = null;    // touch: pending gesture on a clip (tap=select, drag=scrub, long-press=move)
  let lastClipTap = null;   // #1388 (2): the last plain tap on a clip { id, at }, so a second one within 350 ms is a double-tap
  /* ⚠️ queue 823: A GESTURE BELONGS TO THE FINGER THAT STARTED IT. The window-level handlers below acted on
     whatever pointerId arrived, and the gestures carried no owner to compare against — so a SECOND touch
     anywhere OUTSIDE #timeline drove the drag and committed it: tap and lift and the clip dropped where it
     stood; move and the clip flew to that finger's x. A second touch INSIDE the timeline was already safe
     (it becomes a pinch, which aborts and restores), which is exactly why this was scoped to outside. The ≡
     reorder drag never had the hole because its listeners live on the captured handle rather than on the
     window; this gives the others the same ownership by hand.
     A gesture with no `pid` — one driven synthetically, or created by a path that does not know its pointer
     — owns every pointer, exactly as before. */
  function foreignPointer(e) {
    const g = clipMove || trimDrag || kfDrag || slipDrag || cueDrag;
    return !!(g && g.pid != null && e && e.pointerId != null && e.pointerId !== g.pid);
  }
  FM._foreignPointer = foreignPointer;   // suite seam
  let snapping = true;   // magnet toggle: snap clip/trim edges to playhead / clip edges / 0
  let rebuildPending = false;      // a rebuild requested mid-gesture — deferred to the gesture's end
  /* The layer-name box a double-click opened, while it holds the caret (queue 690, sixth hunt) — see rebuild(). */
  let nameEditing = null;
  /* ⚠️ queue 815: A LAYER-NAME PAN IS A GESTURE TOO. It scrolls the layer list, its state lives in the
     head's own closure, and its listeners are on the head element — so a rebuild that empties the track
     list (a waveform or a filmstrip arriving, or the 150ms resize rebuild when the Android address bar
     slides) destroyed the element under his finger and the rest of the drag scrolled nothing. Every
     other timeline gesture is named in the defer gate below; this one never was, and the symptom is
     indistinguishable from the timeline being laggy. Module-level because the gate cannot see a closure. */
  let headPan = false;
  let reorderActive = false;       // a ≡ reorder drag is in flight (its listeners live on the captured handle — a rebuild would kill it)
  let abandonActiveReorder = null;   // the live ≡ drag's own abort — the switch's throw ends the gesture through it (queue 924)
  /* ⚠️ A GESTURE FLAG THAT OUTLIVES ITS GESTURE BREAKS THE TIMELINE PERMANENTLY, AND IT DID (queue 541).
     Ezra: "i broke the timeline somehow, fix this issue" — his PC screenshot shows layer rows drawn on
     top of one another with the ≡ handles piled up in a stack, and it does not recover.
     Reproduced exactly: start a ≡ reorder drag and then let the pointer be LOST — no pointerup, no
     pointercancel, which is what a browser-stolen pointer, an OS window switch or a torn-out captured
     element all look like from here. Two things then hold at once, and together they are fatal:
       · the rows are still carrying the `row-part` transforms that glide them apart — measured
         translateY(-42px), i.e. exactly one row height, so row 2 sits ON TOP of row 1; and
       · `rebuild()` below refuses EVERY future rebuild while a gesture flag is set, so nothing ever
         clears them. The DOM is frozen mid-drag for the rest of the session while the real scene keeps
         moving underneath it.
     The cleanup path itself is thorough — it just never runs. So the fix is not another `removeEventListener`
     for one more way a pointer can vanish; it is that a REFUSED REBUILD MUST BE ABLE TO NOTICE THE
     GESTURE IS DEAD. `gestureStamp` is touched whenever a gesture starts or the pointer actually moves,
     and a refusal older than STALE_MS is treated as wreckage and cleared. That turns "broken until you
     reload" into "self-heals at the next rebuild request", for every one of the flags below rather than
     for the one way in I happened to think of. */
  let gestureStamp = 0;
  const STALE_MS = 1200;
  function touchGesture() { gestureStamp = (typeof performance !== 'undefined' ? performance.now() : Date.now()); }
  FM._timelineTouchGesture = touchGesture;   // suite seam
  /* WHAT KEEPS THE STAMP FRESH — and note what this deliberately does NOT do.
     A `pointermove` carrying `buttons !== 0` is a live drag, so it refreshes the stamp and the gesture
     is never mistaken for wreckage however long he takes. A move with `buttons === 0` refreshes
     NOTHING, so a gesture whose pointer has gone quietly accrues staleness while he carries on using
     the app, and the next rebuild request heals it.
     ⚠️ THE FIRST VERSION TREATED `buttons === 0` AS PROOF AND CANCELLED THE GESTURE ON THE SPOT. Two
     trim tests went red, because they synthesise pointermove without a `buttons` field — which defaults
     to 0. I could have "fixed" those two tests; that would have been reshaping a passing test to fit
     new code, and it would have rested on the assumption that every real browser and every input device
     reports `buttons` correctly for the whole of a drag. If that assumption is ever wrong the cost is
     trimming and clip-dragging dying under his hands, which is far worse than the bug being fixed.
     Not stamping is strictly safer: it cannot cancel anything by itself, and it still heals. */
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', function (ev) {
      if (!(clipMove || trimDrag || kfDrag || slipDrag || reorderActive)) return;
      if (ev.buttons !== 0) touchGesture();
    }, true);
  }
  /* A STILL FINGER IS NOT A DEAD GESTURE (queue 781 — the half of queue 751 that v15.44 described and never wrote).
     The stamp only moves on pointermove, so a finger RESTING on a clip for longer than STALE_MS — not moving, not at an
     edge — read as wreckage, and the next rebuild request (a filmstrip arriving, a resize) snapped the clip back mid-hold.
     So the pointers that are DOWN are counted here, at window level in the capture phase, where no handler can stop the
     event before it is seen: an old stamp is dead only when nothing is held. A pointer the browser never releases (the
     queue-541 case this must not undo) still heals, because past HARD_STALE_MS a stamp is dead regardless — twenty
     seconds without a single move is not a drag anyone is making. `lostpointercapture` is deliberately NOT a release:
     it fires when capture is handed off with the finger still down. A window blur drops everything — the OS took the
     pointer and no `pointerup` is coming. */
  const heldPointers = new Map();                // pointerId -> when it was last seen down (a press, or a move with a button)
  const HARD_STALE_MS = 20000;
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  /* An entry older than HARD_STALE_MS is not a finger, it is a pointer whose release this page never saw — the same
     lost pointer queue 541 heals — and it must not vouch for every LATER gesture for the rest of the session. So the
     count only believes entries younger than the ceiling, and prunes the rest as it goes. */
  function heldCount() {
    const t = nowMs(); let n = 0;
    heldPointers.forEach((seen, id) => { if (t - seen > HARD_STALE_MS) heldPointers.delete(id); else n++; });
    return n;
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', function (ev) { heldPointers.set(ev.pointerId, nowMs()); }, true);
    const release = function (ev) { heldPointers.delete(ev.pointerId); };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', function () { heldPointers.clear(); });
    /* A move reporting NO button for a pointer this map still holds is the browser saying it is up — the queue-541
       shape exactly (the pointer vanished without an up, and he carried on moving the mouse). It only stops the
       pointer COUNTING as held; the stamp still has to be STALE_MS old before anything is recovered, so a synthetic
       move without a `buttons` field (the trap the note above records) cannot cancel a live gesture by itself.
       A move WITH a button re-stamps the entry: a live finger keeps its place; a phantom never does. */
    window.addEventListener('pointermove', function (ev) {
      if (!heldPointers.has(ev.pointerId)) return;
      if (ev.buttons === 0) heldPointers.delete(ev.pointerId); else heldPointers.set(ev.pointerId, nowMs());
    }, true);
  }
  function gestureIsStale() {
    const age = nowMs() - gestureStamp;
    if (age > HARD_STALE_MS) return true;          // nobody drags for twenty seconds without moving — heal even if a pointer looks held
    if (age <= STALE_MS) return false;
    return heldCount() === 0;                      // old stamp AND nothing down: wreckage. Old stamp with a finger down: a still hold.
  }
  FM._heldPointers = heldPointers;               // suite seam (queue 781)
  FM._gestureIsStale = gestureIsStale;
  /* PIN THE STAGE WHILE A FINGER IS ON THE TIMELINE (queue 429 clause 2). `svh` is the right unit and the harness cannot
     prove it — headless has no browser chrome, so vh and svh are one number there, and the one fact left in this entry was
     "does the + still shift when you swipe, on your phone". The measurable option the entry itself named: for the life of
     a touch gesture on the timeline, --stage-h is the stage's CURRENT height in px, set inline on <html>, so whatever the
     viewport does under the finger the stage cannot grow and the add row's + cannot move. Released on pointerup/cancel.
     tests/_swipeonrow.html case D (the frame grows 820→880 mid-swipe) reads 0px of + movement with this in place.
     ⚠️ THE VARIABLE LIVES ON #app, NOT <html> (5 Sep, the same day). The first version wrote it inline on the root element
     and test 699's control swipe then moved nothing one run in two — an inline style on <html> restyles the whole document
     under the gesture. #app is the element whose grid rule reads --stage-h, and there the write touches nothing else.
     Measured: 699 alone 2/4 with the var on <html> (rounded or exact), 4/4 with no writes, 4/4 with it on #app. */
  /* #1243 S7 (his words, 8 Nov: "switching back and forth between simple and complex, and now… the clips text caption sound buttons are
     all… pushed up for some reason"). MEASURED at 380 with real touch (CDP touch events; the session's s7touch.py): a finger down on
     Full's timeline whose release never arrives left Full's stage height (337.6 px) pinned on #app, and back in Simple the stage stayed
     at Full's height, the project row 134 px above its place with empty space under it, until the next release that reached window. A
     background trip with the finger down did the same. Which of his gestures lost the release is not measured (no iPhone here); one known
     way is WebKit's: a touch's release goes to the element it went down on even after a rebuild took that element out of the page, where
     a listener on window never hears it. So the pin now belongs to ONE gesture in ONE editor: Simple never pins; an editor switch
     (js/editor-mode.js apply), the page being hidden or going away, the window losing focus, and a hold with no movement for STALE_MS all
     let it go; and the release is also heard on the element the finger went down on. */
  (function () {
    const STALE_MS = 4000;
    let pinned = false, at = null, lastMove = 0, watch = 0;
    function pin(e) {
      if (pinned || e.pointerType !== 'touch') return;
      if (FM.editor && FM.editor.isSimple && FM.editor.isSimple()) return;   // #1243 S7: Full's pin, for Full's gesture only
      const t = e.target && e.target.closest ? e.target.closest('#timeline') : null;
      if (!t) return;
      const st = document.getElementById('stage'); if (!st) return;
      const h = st.getBoundingClientRect().height; if (!(h > 0)) return;
      const app = document.getElementById('app') || document.documentElement; app.style.setProperty('--stage-h', h.toFixed(3) + 'px'); pinned = true;   // the EXACT height: a rounded one shifted the grid by a fraction of a pixel and rebuilt the timeline under a swipe (5 Sep)
      at = e.target; lastMove = Date.now();
      try { at.addEventListener('pointerup', unpin, true); at.addEventListener('pointercancel', unpin, true); } catch (er) {}
      watch = setInterval(function () { if (pinned && Date.now() - lastMove > STALE_MS) unpin(); }, 500);
    }
    function moved(e) { if (pinned && e.pointerType === 'touch') lastMove = Date.now(); }
    function unpin() {
      if (!pinned) return;
      pinned = false;
      clearInterval(watch); watch = 0;
      if (at) { try { at.removeEventListener('pointerup', unpin, true); at.removeEventListener('pointercancel', unpin, true); } catch (er) {} at = null; }
      const app = document.getElementById('app') || document.documentElement; app.style.removeProperty('--stage-h');
    }
    window.addEventListener('pointerdown', pin, true);
    window.addEventListener('pointermove', moved, true);
    window.addEventListener('pointerup', unpin, true);
    window.addEventListener('pointercancel', unpin, true);
    document.addEventListener('visibilitychange', function () { if (document.hidden) unpin(); });
    window.addEventListener('pagehide', unpin);
    window.addEventListener('blur', unpin);
    FM._stagePinned = function () { return pinned; };   // suite seam
    FM._stageUnpin = unpin;                             // js/editor-mode.js apply: a switch of editor ends the pin
  })();
  function recoverStuckGesture() {
    restoreGestures();   // queue 796: the clip (and its group), trim, keyframes and slip go BACK where they started — not left where the lost pointer dropped them
    reorderActive = false; kfDrag = null; trimDrag = null; clipMove = null; slipDrag = null; unliftClips();
    FM._dragOrderIds = null; FM.dragLayerId = null; FM.dragAddAt = null; FM.dragLayerAt = null; FM.dragLayerIds = null; FM.dragLayerSpan = null;
    abandonActiveReorder = null;
    /* …AND THE THINGS THE GESTURE PUT ON SCREEN (queue 751, hunt MEDIUM #34). This recovers a drag whose pointer was lost,
       but it used to clear only the STATE, so a recovered trim left its HUD and snap line painted and the sheet suppressed
       — the variables were tidy and the screen was not. Line 299 already says the suppression must lift "by every route,
       not only the tidy one"; this is one of the routes it meant. */
    if (typeof hideTrimHud === 'function') hideTrimHud();
    if (typeof hideSnap === 'function') hideSnap();
    FM._sheetSuppressFor = null;
    if (FM.syncAddSwitch) FM.syncAddSwitch();
    if (tracksEl) [].slice.call(tracksEl.querySelectorAll('.track-row, .tl-addrow')).forEach(r => {
      r.classList.remove('row-dragging', 'row-moving', 'row-part'); r.style.transform = '';
    });
  }
  /* ONE answer to "what colour is this clip", because queue 416 gives the add-row switch that colour while
     you drag a layer — and a second copy of this expression would be the switch and the clip disagreeing
     about which layer you are holding. */
  function clipColorOf(layer) {
    return (layer.clipColorSet && layer.clipColor) || shapeClipColor(layer) || cutlineClipColor(layer) || layer.clipColor || '#3a5a8c';
  }
  /* #1255, the new dark look: under html[data-ui="cutline"] a clip whose colour was NOT chosen (it is just the next
     entry off scene.js's spawn palette) draws in the Cutline layer palette by layer type. A chosen colour and a shape's
     fill still win above, exactly as today. Display only: nothing is written to the layer. */
  const CUTLINE_TYPE = { video: '#e9a07a', image: '#86b8dc', text: '#c6a6f0', shape: '#f2c14e', audio: '#ec88a4',
    group: '#aaa298', adjust: '#93cc9b', adjustment: '#93cc9b', camera: '#aaa298' };
  const CUTLINE_SPAWN = { '#2bbfa8': '#86b8dc', '#e0913f': '#e9a07a', '#df5b5b': '#ec88a4', '#9b6dff': '#c6a6f0',
    '#46c98a': '#93cc9b', '#4d8bf0': '#86b8dc', '#e85f9e': '#ec88a4', '#d9b13f': '#f2c14e' };
  /* #1255 (the design review's H4): the LIGHT look draws by type too, from .fm-light's --layer-* palette, so a layer
     keeps its colour across a theme switch. */
  const LIGHT_TYPE = { video: '#e3926a', image: '#7aaed6', text: '#b896ec', shape: '#ecb93e', audio: '#e67b9a',
    group: '#aba293', adjust: '#86c290', adjustment: '#86c290', camera: '#aba293' };
  const LIGHT_SPAWN = { '#2bbfa8': '#7aaed6', '#e0913f': '#e3926a', '#df5b5b': '#e67b9a', '#9b6dff': '#b896ec',
    '#46c98a': '#86c290', '#4d8bf0': '#7aaed6', '#e85f9e': '#e67b9a', '#d9b13f': '#ecb93e' };
  function cutlineClipColor(layer) {
    const ui = document.documentElement.getAttribute('data-ui');
    if (ui === 'light') return LIGHT_TYPE[layer.type] || LIGHT_SPAWN[String(layer.clipColor || '').toLowerCase()] || null;
    if (ui !== 'cutline') return null;
    return CUTLINE_TYPE[layer.type] || CUTLINE_SPAWN[String(layer.clipColor || '').toLowerCase()] || null;
  }
  FM._recoverStuckGesture = recoverStuckGesture;   // suite seam (queue 751): drive the real recovery
  FM._ensureTrimHud = ensureTrimHud;               // …and build the two things it must take down, since both are lazy
  FM._showSnap = showSnap;
  FM._clipColorOf = clipColorOf;

  /* ═══ A KEYFRAMED COLOUR, DRAWN ALONG THE CLIP (queue 679) ════════════════════════════════════
   * His idea, verbatim: "what if you do key frames and the layer keeps changing colour? Make the layer
   * on the timeline also change colour, like the star of the layer will be green and you'll see it fade
   * to blue later on the layer, NOT LIKE AN ANIMATION, still colours along the layer where it changes".
   * The last clause is the whole design: he does not want the bar to animate as the playhead moves — he
   * wants the entire colour arc readable at once, as a static strip. So this is a chart of colour over
   * time, not a preview.
   * ⚠️ THE STOPS ARE PLACED BY THE CLIP'S OWN CLOCK, NOT BY RAW KEYFRAME TIME. A keyframe sits at a
   * scene time; the bar spans the clip's trimmed, speed-mapped extent. Mapping one to the other through
   * the same fxLocalTime the renderer uses is what stops a trimmed or ramped clip drawing its colours
   * in the wrong places — which would be worse than not drawing them at all, because it would look
   * deliberate.
   * Returns null when there is nothing to show, so a layer with one colour or none is untouched — his
   * own requirement, and the thing most likely to break quietly. */
  function clipColorStops(layer) {
    if (!layer || layer.type !== 'shape') return null;
    const mode = FM.fillModeOf ? FM.fillModeOf(layer) : 'solid';
    if (mode === 'gradient' || mode === 'media') return null;   // those already carry their own paint
    const p = layer.fill;
    if (!FM.isAnimated || !FM.isAnimated(p)) return null;
    const kf = (p.kf || []).slice().sort((a, b) => a.t - b.t);
    if (kf.length < 2) return null;
    const dur = Math.max(0.0001, layer.duration || 0);
    const start = layer.start || 0;
    const seen = [];
    for (const k of kf) {
      /* Keyframe times are ABSOLUTE project seconds in this app (shapeClipColor below says so, and the
         compositor evaluates a fill at scene time) — the comment that stood here claimed the opposite and the
         line under it believed it (queue 724, hunt HIGH #7): `k.t / dur` drew a clip starting at 2s with its arc
         late and squashed, and a clip starting a duration or more in as one solid colour. The bar's own clock
         is the clip's start. Clamped rather than dropped: a keyframe just off either end still tells you which
         way the colour was heading at that edge. */
      const pct = Math.max(0, Math.min(100, ((k.t - start) / dur) * 100));
      const col = FM.evalProp(p, k.t);
      if (typeof col !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(col)) return null;   // not a colour track after all (#1297: the whole value, not its first character: it is written into the bar's CSS)
      seen.push({ pct: pct, col: col });
    }
    // Every stop the same colour is a flat fill wearing a gradient's clothes — say so and let the
    // ordinary path draw it, or a static layer would gain a pointless second code path.
    if (seen.every(x => x.col === seen[0].col)) return null;
    if (seen[0].pct > 0) seen.unshift({ pct: 0, col: seen[0].col });
    if (seen[seen.length - 1].pct < 100) seen.push({ pct: 100, col: seen[seen.length - 1].col });
    return seen;
  }
  FM._clipColorStops = clipColorStops;   // suite seam
  const stripCache = new Map();    // layerId -> {key, canvas}: rendered filmstrip/waveform reuse across rebuilds
  /* ⚠️ #860 (stress hunt): MARK AND SWEEP, NOT A 40-SLOT FIFO. The cache used to drop its OLDEST entry whenever it held more
     than 40, and a hit did not move its entry to the back. buildTracks walks the rows in the same order on every pass, so
     above 40 picture clips each new entry evicted the one the walk would ask for ten rows later: the hit rate was 0 %, and
     every rebuild (every tap, selection and keyframe edit) re-allocated and re-drew every strip, which is the canvas churn
     this cache exists to stop. (compositor.js found the same thing: FIFO eviction chased the draw pointer.)
     Now nothing is evicted by count. At the start of each buildTracks the scene's layers are the MARK, and any entry whose
     layer is no longer in the scene (deleted, or a project closed) is SWEPT. Not "drawn this pass": the phone's one-row solo
     view and a collapsed group draw only some rows, and sweeping the rest would repaint them all on the next tap. Every
     entry kept belongs to a layer that exists, and is the same canvas its row shows, so this holds nothing extra beyond a
     hidden row's strip. Waveform entries are keyed 'w' + layer id and are marked the same way. */
  function sweepStripCache() {
    if (!stripCache.size) return;
    const live = new Set();
    FM.scene.layers.forEach(l => { if (l) { live.add(l.id); live.add('w' + l.id); } });
    stripCache.forEach((v, k) => { if (!live.has(k)) stripCache.delete(k); });
  }
  FM._tlStripCacheSize = () => stripCache.size;   // suite seam: what the sweep left behind
  const EASE_LABELS = { linear: 'Linear', easeIn: 'Ease In', easeOut: 'Ease Out', easeInOut: 'Ease In-Out', overshoot: 'Overshoot', anticipate: 'Anticipate' };

  // Abandon any in-flight clip/trim/keyframe gesture and RESTORE its pre-gesture values. Pinch-start
  // and pointercancel must never leave a half-applied edit in the scene (a moved clip whose keyframes
  // never followed, a half-trim, a mid-drag keyframe time) — that state would ride silently into the
  // next history.commit and autosave.
  /* RESTORE, THEN (SEPARATELY) REBUILD. `restoreGestures` puts every in-flight gesture's subject back where it started
     and clears the gesture; `abortGestures` is that plus the rebuild and render. Split (queue 796) because
     recoverStuckGesture runs INSIDE rebuild() and used to null `clipMove` without restoring anything — a clip whose
     pointer was lost stayed wherever the last pointermove had dragged it, and its group with it. It now restores here
     and lets the rebuild it is already inside carry on. */
  function restoreGestures() {
    const had = clipMove || trimDrag || kfDrag || slipDrag || cueDrag;
    if (cueDrag) { cueDrag.cue.start = cueDrag.s0; cueDrag.cue.end = cueDrag.e0; cueDrag = null; }
    if (slipDrag) { slipDrag.layer.trimStart = slipDrag.trim0; endSlipGhost(slipDrag); slipDrag = null; }
    if (clipMove) {
      clipMove.layer.start = clipMove.origStart;
      (clipMove.group || []).forEach(g => { g.layer.start = g.origStart; });
      // Before clipMove is nulled — the restore reads the width it borrowed off the gesture. (queue 115)
      endClipEdgeScroll();
      clipMove = null; unliftClips();
      FM._sheetSuppressFor = null;   // the gesture is over by every route, not only the tidy one (queue 433)
    }
    if (trimDrag) {
      const L = trimDrag.layer;
      L.start = trimDrag.start; L.duration = trimDrag.dur;
      if (L.type === 'video') L.trimStart = trimDrag.trim;
      /* queue 817: …AND THE CUES, which the drag has been re-basing on every move. The copy taken at
         pointerdown was already sitting on the gesture (`caps`) for exactly this, and the restore did not
         use it — so a trim abandoned by a lost pointer put the clip back and left its captions shifted by
         however far the finger had travelled. */
      if (trimDrag.caps) L.captions = trimDrag.caps.map(c => ({ ...c }));
      /* 1176 leftover: …AND THE EFFECT CLOCK. A head trim re-bases fxTimeOffset on every move, forward and reversed (queue
         823, #1107), and this put everything else back and left it, so a trim abandoned by a lost pointer returned the clip
         to where it started with every Drift, Spin, Orbit, Wiggle and Shake on it running on a clock shifted by however far
         the finger had travelled. The value it had at pointerdown goes back exactly; a clip that had none gets none again. */
      if (trimDrag.fxHad === true) L.fxTimeOffset = trimDrag.fxRaw;
      else if (trimDrag.fxHad === false) delete L.fxTimeOffset;
      trimDrag = null; hideTrimHud();
    }
    if (kfDrag) {
      if (kfDrag.orig) {
        kfDrag.kfs.forEach((k, i) => { k.t = kfDrag.orig[i]; });
        /* #1203: …AND THE ORDER. The drag sorts the list on every move that carries a key past its neighbour, so with the times put
           back alone a second finger or a lost touch left the list out of order: the diamonds looked untouched and the layer stood
           still from that key to the end, in the preview and the export, saved like that. */
        if (FM.sortKeyframes && kfDrag.layer) FM.sortKeyframes(kfDrag.layer);
      }
      if (kfDrag.holdTimer) clearTimeout(kfDrag.holdTimer);
      if (kfDrag.armTimer) clearTimeout(kfDrag.armTimer);   // a stale arm timer would colour a dead diamond
      kfDots(kfDrag).forEach(d => d.classList.remove('kf-dragging'));
      kfDrag = null;
    }
    /* #768 H6 (the 22 Oct review's refuter, H6-a): a clip scrub torn down here ends its scrub report too, or the probe ran on until
       the next pointerup anywhere. Only a clip scrub's own: a second finger can make a clipTap during a lane scrub. */
    if (clipTap && clipTap.axis === 'x') scrubProbe.cancel();
    if (clipTap) { if (clipTap.holdTimer) clearTimeout(clipTap.holdTimer); clipTap = null; }   // orphaned hold timer could grab the WRONG clip later
    return had;
  }
  function abortGestures() {
    const had = restoreGestures();
    if (had) { hideSnap(); FM.timeline.rebuild(); FM.requestRender(); }
  }

  /* ═══ WHOSE LAYERS ARE IN FLIGHT RIGHT NOW (queue 921 S0, spec §8.7) ══════════════════════════════
   * The ids every live timeline gesture is holding, including the clips riding along in a multi-clip
   * move. FM.cancelGesturesOn asks this: when somebody else deletes a layer you happen to be dragging,
   * the drag has to be put back and dropped, or its pointerup writes a start time onto a layer that no
   * longer exists — and the next diff sends that. */
  function gestureLayerIds() {
    const out = [];
    const add = id => { if (id && out.indexOf(id) < 0) out.push(id); };
    if (clipMove) { add(clipMove.layer && clipMove.layer.id); (clipMove.group || []).forEach(g => add(g.layer && g.layer.id)); }
    if (trimDrag) add(trimDrag.layer && trimDrag.layer.id);
    if (slipDrag) add(slipDrag.layer && slipDrag.layer.id);
    if (kfDrag) add(kfDrag.layerId || (kfDrag.layer && kfDrag.layer.id));
    if (cueDrag) add(cueDrag.layerId || (cueDrag.layer && cueDrag.layer.id));
    /* …AND THE PENDING TOUCH GESTURE (review fix). clipTap is created on every touch pointerdown on a
       clip and is a GRIP on that layer — its hold timer promotes it to a clipMove 350ms later, and that
       timer's only guard is `clipTap.layer !== layer`, which passes because it closed over the same
       object. Left out of this list, a cancel during the long-press window returned "nothing was held",
       the timer then grabbed a layer that had just been deleted or leased away, and the release wrote
       FM.scene.selectedId = <dead id> — re-breaking the 629 rule cancelGesturesOn had applied three
       lines earlier. beginCue already tears clipTap down for the same reason. */
    if (clipTap) add(clipTap.layer && clipTap.layer.id);
    return out;
  }
  /* Newly-keyframed props (loopMode still undefined) INHERIT the layer's loopMode so they don't freeze
     at their last keyframe — but initialize-only: an explicit per-prop loop set in the graph editor must
     NOT be clobbered back to the layer value on every rebuild. (The clip-menu Loop toggle still writes
     all props explicitly, so it keeps working.)
     queue 921 S0: lifted out of rebuild() unchanged. It is a DERIVED WRITE — it edits the document from
     the document — so collab has to run it before every diff, or the value would land as somebody's
     "edit" on whichever device rebuilt its timeline first (spec §11.1). rebuild() still calls it.
     #1307: not for a prop with one key. There is nothing to repeat yet, and the sanitiser takes the loop off a list of one
     (storage.js safeKfProp), so on the owner of a live project this wrote it and the check took it away on every tick, one
     message each time. The second key makes it inherit. */
  function inheritLoopModes() {
    FM.scene.layers.forEach(l => { if (l.loopMode && l.loopMode !== 'none') FM.animatedProps(l).forEach(p => { if (p.loopMode == null && p.kf.length > 1) p.loopMode = l.loopMode; }); });
  }
  /* Listeners for "the rows on screen were just rebuilt" (queue 921 S0). Returns its own unsubscribe.
     Each is isolated: a listener that throws must not take the rebuild — and therefore the timeline —
     down with it. */
  const rebuiltFns = [];
  function fireRebuilt() {
    for (let i = 0; i < rebuiltFns.length; i++) { try { rebuiltFns[i](); } catch (e) { try { console.warn('[timeline] an onRebuilt listener threw', e); } catch (_) {} } }
  }
  rebuiltFns.push(lineGuard);   // #1255 AUD3: the line's place leaves with this timeline's lanes (recomputePad's note)

  // Snap a proposed clip start so the clip's start OR end lands on 0 / playhead / another clip edge.
  // Returns { v: snapped start, snapped: bool, guide: alignment time for the guide line }.
  function snapStart(layer, ns, pps, excl, sup) {
    if (!snapping) return { v: ns, snapped: false, guide: 0 };   // clip start may go NEGATIVE (drag past 0); floor applied by the caller
    const snapPx = 7, dur = layer.duration;   // 7 SCREEN px — the time radius scales with zoom automatically (7/pps seconds)
    const starts = [0, FM.time], ends = [FM.time];
    // sup: targets this clip was ALREADY sitting on when the drag began — the user just snapped
    // there and is dragging again, so re-offering the same magnet would fight the nudge (Ezra)
    const supHit = (c) => sup && sup.some(sv => Math.abs(sv - c) < 1e-3);
    // excl: every layer riding in the SAME drag — a co-dragged clip's edge is a moving target that
    // feeds back through the group-delta and ratchets the whole selection along in snap-sized steps
    FM.scene.layers.forEach(l => { if (l.id !== layer.id && !(excl && excl[l.id])) { starts.push(l.start, l.start + l.duration); ends.push(l.start, l.start + l.duration); } });
    (FM.scene.project.markers || []).forEach(mk => { starts.push(mk.t); ends.push(mk.t); });
    let best = ns, bestD = snapPx / pps, snapped = false, guide = 0;
    starts.forEach(c => { if (supHit(c)) return; if (Math.abs(ns - c) < bestD) { bestD = Math.abs(ns - c); best = c; snapped = true; guide = c; } });
    ends.forEach(c => { if (supHit(c)) return; const s = c - dur; if (s >= 0 && Math.abs(ns - s) < bestD) { bestD = Math.abs(ns - s); best = s; snapped = true; guide = c; } });
    return { v: best, snapped: snapped, guide: guide };   // may be negative (start before 0); caller floors it
  }
  // The snap targets a clip currently SITS on (drag-start inventory for the suppression above).
  function snappedTargetsOf(layer) {
    const eps = 1e-3, out = [], s0 = layer.start, e0 = layer.start + layer.duration;
    const cands = [0, FM.time];
    FM.scene.layers.forEach(l => { if (l.id !== layer.id) cands.push(l.start, l.start + l.duration); });
    (FM.scene.project.markers || []).forEach(mk => cands.push(mk.t));
    cands.forEach(c => { if (Math.abs(c - s0) < eps || Math.abs(c - e0) < eps) out.push(c); });
    return out;
  }

  // Snap a single edge time (a trim grip) to 0 / playhead / another clip's edge.
  function snapEdge(layer, edge, pps, sup) {
    if (!snapping) return { snapped: false, guide: edge };
    const snapPx = 7, cands = [0, FM.time];
    const supHit = (c) => sup && sup.some(sv => Math.abs(sv - c) < 1e-3);
    FM.scene.layers.forEach(l => { if (l.id !== layer.id) cands.push(l.start, l.start + l.duration); });
    (FM.scene.project.markers || []).forEach(mk => cands.push(mk.t));
    let best = edge, bestD = snapPx / pps, snapped = false;
    cands.forEach(c => { if (supHit(c)) return; if (Math.abs(edge - c) < bestD) { bestD = Math.abs(edge - c); best = c; snapped = true; } });
    return { snapped: snapped, guide: best };
  }

  // `only` (optional) restricts the delete to ONE property container. Without it this strips every
  // keyframe at `tt` across the whole layer — which was right when diamonds were merged, but wrong
  // now that each property owns its own: deleting a visible keyframe also silently destroyed the
  // dimmed ones sitting behind it at the same time, on properties you weren't even looking at.
  /* EVERY keyframable slot on a layer, as (container, key) with a stable string ADDRESS.
     ONE list, because there used to be TWO and they drifted. The timeline draws a diamond for every
     container FM.animatedProps knows — which includes trim-path, the repeater, the dash offset, mask
     paths and audio-effect params — while delete and copy each kept their own, shorter, hand-written
     list. Those diamonds could therefore be neither deleted nor copied: double-clicking one did
     nothing at all and pushed an empty undo step, and Copy returned zero entries so the Paste item
     never even appeared. Delete was patched by hand at some point; copy never was, which is exactly
     the drift a second list guarantees. Both read this now, so a slot that can draw a diamond can
     always be deleted and copied.
     It lists every slot whether animated or not, deliberately: paste has to resolve an address on a
     TARGET layer where the property is still static. */
  function keyframeSlots(layer) {
    const out = [];
    const add = (c, k, addr, fx) => { if (c) out.push({ c: c, k: k, addr: addr, fx: fx || null }); };
    Object.keys(layer.transform).forEach(k => add(layer.transform, k, 'transform.' + k));
    add(layer, 'volume', 'volume'); add(layer, 'speed', 'speed');
    add(layer, 'fill', 'fill'); add(layer, 'color', 'color');
    if (layer.fillGradient) ['ox', 'oy'].forEach(k => add(layer.fillGradient, k, 'fillGradient.' + k));
    ['fillImgX', 'fillImgY'].forEach(k => add(layer, k, k));
    if (layer.stroke) ['width', 'color'].forEach(k => add(layer.stroke, k, 'stroke.' + k));
    if (layer.crop) ['x', 'y', 'w', 'h'].forEach(k => add(layer.crop, k, 'crop.' + k));
    if (layer.shadow) ['blur', 'dx', 'dy', 'alpha', 'color'].forEach(k => add(layer.shadow, k, 'shadow.' + k));
    if (layer.trimPath) ['start', 'end', 'offset'].forEach(k => add(layer.trimPath, k, 'trimPath.' + k));
    /* The drawing's own draw-on — see the note beside the matching line in js/scene.js. Addressed as
       `drawOn.*` rather than the raw property name so a slot address can never be confused with a
       video's `trimStart`, which is seconds of source and must stay a plain number. */
    if (layer.type === 'shape' && layer.shape === 'path' && !layer.closed) {
      add(layer, 'trimStart', 'drawOn.from');
      add(layer, 'trimEnd', 'drawOn.to');
    }
    if (layer.stroke && layer.stroke.dash) add(layer.stroke.dash, 'offset', 'dash.offset');
    if (layer.repeater) ['copies', 'offsetX', 'offsetY', 'rotation', 'scale', 'opacity'].forEach(k => add(layer.repeater, k, 'repeater.' + k));
    (layer.masks || []).forEach((m, i) => { if (m) add(m, 'path', 'mask.' + i + '.path'); });
    if (layer.type === 'shape' && layer.subs) add(layer, 'subs', 'subs');   // queue 914.7: Edit Points' keyframed point set — see js/scene.js
    FM.eachFx(layer, (fx, path) => { if (fx.params) Object.keys(fx.params).forEach(k => add(fx.params, k, FM.fxAddr(path, k, 'effect', '.'), fx)); });
    (layer.audioFx || []).forEach((fx, i) => { if (fx && fx.params) Object.keys(fx.params).forEach(k => add(fx.params, k, 'audiofx.' + i + '.' + k, fx)); });
    return out;
  }
  FM._keyframeSlots = keyframeSlots;   // suite hook: the two lists must not drift again

  /* WHICH KEYFRAME CARRIES A DIAMOND'S EASE (queue 690). FM.evalProp eases a move by the keyframe it ENDS on (js/scene.js
     reads `b.ez` / `b.bez` / `b.e`, b being the later key), and the graph editor writes there too — so a diamond's ease is
     the move ARRIVING at it. The FIRST keyframe has nothing arriving: its own ease is read by nothing, ever (before it
     evalProp returns its value flat, and a loop wraps back INTO the range, never onto it). The hold menu wrote there
     anyway, so an ease picked on the first diamond of an A-to-B move — half the diamonds of the commonest animation there
     is — turned it green and left the move exactly as linear as before. On a phone that menu is the way in to easing.
     So the first diamond speaks for the move LEAVING it: its menu writes, and its colour reads, the next keyframe. Every
     other diamond is unchanged. By time, not by array position, so an unsorted list cannot pick the wrong neighbour. */
  function easeKfOf(prop, kf) {
    const list = prop && Array.isArray(prop.kf) ? prop.kf : null;
    if (!list || list.length < 2 || !kf) return kf;
    let before = false, next = null;
    list.forEach(k => {
      if (k === kf) return;
      if (k.t < kf.t) before = true;
      else if (k.t > kf.t && (!next || k.t < next.t)) next = k;
    });
    return (!before && next) ? next : kf;
  }

  function deleteKeyframesAt(layer, tt, only) {
    const slots = keyframeSlots(layer);
    slots.forEach(({ c, k }) => {
      const p = c[k];
      if (!FM.isAnimated(p)) return;
      if (only && p !== only) return;   // scoped delete: leave every other property alone
      const removed = p.kf.filter(kf => Math.abs(kf.t - tt) < 1e-3);
      if (!removed.length) return;
      p.kf = p.kf.filter(kf => Math.abs(kf.t - tt) >= 1e-3);
      if (p.kf.length === 0) c[k] = removed[0].v;   // last keyframe gone → revert to static
    });
  }

  // Copy/paste keyframes: snapshot value+easing of every animated prop with a keyframe at `tt`,
  // keyed by an ADDRESSING PATH (not a live object ref), then re-drop at the playhead onto the
  // CURRENTLY SELECTED layer. Path-keying survives the source prop reverting to static and lets
  // you copy on one layer and paste onto another.
  function propKey(layer, p) {
    foundType = null;
    const hit = keyframeSlots(layer).filter(sl => sl.c[sl.k] === p)[0];
    if (!hit) return null;
    if (hit.fx && hit.fx.type) foundType = hit.fx.type;   // so paste can refuse a different effect
    return hit.addr;
  }
  /* The TYPE of the effect the last propKey() resolved into, or null. An effect keyframe's address is
     positional — "the Nth effect's `amount`" — which is fine within one layer and meaningless across
     two. Copy is an advertised cross-layer feature, so the type has to travel with the key. */
  let foundType = null;
  function lastFxType() { const v = foundType; foundType = null; return v; }
  function resolveSlot(layer, key) {
    const hit = keyframeSlots(layer).filter(sl => sl.addr === key)[0];
    return hit ? { c: hit.c, k: hit.k, fx: hit.fx } : null;   // null: the target lacks this slot → paste skips it
  }
  function copyKfAt(layer, tt) {
    FM.kfClipboard = [];
    FM.animatedProps(layer).forEach(p => {
      const k = p.kf.find(kf => Math.abs(kf.t - tt) < 1e-3);
      if (k) {
        const key = propKey(layer, p);
        if (key) {
          /* ⚠️ `ez` TOO. It is the PARAMETERISED easing the graph editor writes ({fam, preset, p} — Bounce,
             Elastic, Steps and the rest), and js/scene.js gives it priority OVER both `bez` and `e`, so
             dropping it does not fall back to something close: it falls back to whatever plain `e`
             happens to say, which applyEzPreset leaves at 'easeInOut'. A Bounce silently becomes an
             ease. Found 1 Sep by two independent audits landing on the same field (queue 701). */
          const en = { key: key, v: Array.isArray(k.v) ? JSON.parse(JSON.stringify(k.v)) : k.v, e: k.e, bez: k.bez ? k.bez.slice() : null,
                       ez: k.ez ? { fam: k.ez.fam, preset: k.ez.preset, p: Object.assign({}, k.ez.p || {}) } : null };
          const ft = lastFxType(); if (ft) en.fxType = ft;   // so paste can refuse a different effect
          // spatial motion-path tangents ride along — dropping them turned a smoothed keyframe into a kink on paste
          if (typeof k.ti === 'number' && isFinite(k.ti)) en.ti = k.ti;
          if (typeof k.to === 'number' && isFinite(k.to)) en.to = k.to;
          FM.kfClipboard.push(en);
        }
      }
    });
    return FM.kfClipboard.length;
  }
  /* #1388 (8), #1389 (17): a locked clip, its grips and its diamonds do not move, and a pull on one says why, once. A mouse pulls when it has gone 5 px with the button down; a finger's
     slide is the timeline's own scrub, so a finger pulls by resting on it as it would to pick up an unlocked one. */
  function lockedPull(layer, e, grip, words) {   // grip: a handle, which a finger pulls at once; words: for a group kept by a locked layer in it
    if (!FM.heldByLock || !(words || FM.heldByLock(layer))) return;
    const tell = () => { if (words) FM.toast(words, 2200); else FM.lockedNo(layer); };
    const x = e.clientX, y = e.clientY, pid = e.pointerId, finger = e.pointerType === 'touch' && !grip; let t = 0;
    const far = ev => { if (ev.pointerId !== pid || Math.hypot(ev.clientX - x, ev.clientY - y) < (finger ? 8 : 5)) return; off(); if (!finger) tell(); };
    const up = ev => { if (ev.pointerId === pid) off(); };
    const off = () => { clearTimeout(t); window.removeEventListener('pointermove', far, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); };
    window.addEventListener('pointermove', far, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
    if (finger) t = setTimeout(() => { off(); if (!pinch) tell(); }, 350);
  }
  function pasteKfAtPlayhead() {
    if (!FM.kfClipboard || !FM.kfClipboard.length) return;
    const layer = FM.selectedLayer(FM.scene);
    if (!layer) return;
    if (FM.lockedNo && FM.lockedNo(layer)) return;   // #1389 (17)
    /* bughunt2 #5: A KEYFRAME LIVES ON A FRAME, and the same frame is the same keyframe (queue 625 — scene.js upsertKeyframe).
       This wrote straight into the list with a millisecond round and a 1e-3 match, so pasting onto a playhead within the same
       frame as an existing key that sat off the grid (1.0125 s at 30 fps, from before 625's snap) stacked a near-duplicate on
       top of it: two diamonds drawn as one, and deleting one left the other. Now it lands where upsertKeyframe would put it —
       snapped to the frame — and replaces any key within half a frame, exactly as every other keyframe write does. */
    const t = FM.snapKfTime ? FM.snapKfTime(FM.time) : Math.round(FM.time * 1000) / 1000;
    const near = FM._halfFrame ? FM._halfFrame() : 1e-3;
    FM.kfClipboard.forEach(en => {
      const slot = resolveSlot(layer, en.key);
      if (!slot) return;                                  // target lacks this effect/param → skip
      /* AN EFFECT ADDRESS IS POSITIONAL, so "the 1st effect's amount" copied from a Twirl lands on
         whatever the target's 1st effect happens to be. Dozens of effects share the name `amount` with
         wildly different ranges — Twirl is -360..360, Grayscale is 0..1 — so pasting a Twirl keyframe
         of 140 onto a Grayscale silently drove it to fully desaturated and committed it. Worse, if the
         target effect had no such parameter at all, the line below INVENTED one and serialised the
         junk into the project, while the user saw no keyframe appear and no error. */
      if (en.fxType && (!slot.fx || slot.fx.type !== en.fxType)) return;   // a different effect entirely
      if (slot.fx && !(slot.k in slot.c)) return;         // this effect does not have that parameter
      let p = slot.c[slot.k];
      if (!FM.isAnimated(p)) { p = { kf: [] }; slot.c[slot.k] = p; }   // create container if static/missing
      const hit = p.kf.find(k => Math.abs(k.t - t) < near);
      const vv = Array.isArray(en.v) ? JSON.parse(JSON.stringify(en.v)) : en.v;
      // tangents overwrite-or-clear on the hit branch too — keeping the target's stale ti/to applied the OLD curve shape to the new value
      if (hit) {
        hit.v = vv; hit.e = en.e; if (en.bez) hit.bez = en.bez.slice(); else delete hit.bez;
        if (en.ti != null) hit.ti = en.ti; else delete hit.ti;
        if (en.to != null) hit.to = en.to; else delete hit.to;
        if (en.ez) hit.ez = { fam: en.ez.fam, preset: en.ez.preset, p: Object.assign({}, en.ez.p || {}) }; else delete hit.ez;
      } else {
        const nk = { t: t, v: vv, e: en.e };
        if (en.bez) nk.bez = en.bez.slice();
        if (en.ez) nk.ez = { fam: en.ez.fam, preset: en.ez.preset, p: Object.assign({}, en.ez.p || {}) };
        if (en.ti != null) nk.ti = en.ti;
        if (en.to != null) nk.to = en.to;
        p.kf.push(nk); p.kf.sort((a, b) => a.t - b.t);
      }
    });
    FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); FM.requestRender(); if (FM.history) FM.history.commit();
  }
  FM.pasteKfAtPlayhead = pasteKfAtPlayhead;   // the layer ≡/⋯ menu needs it: a layer with NO keyframes has no diamond to long-press
  // …and its other half, exposed for the same reason deleteKeyframesAt is: the suite has to be able to
  // prove copy/paste addresses the slot it actually meant, without faking a long-press on a diamond.
  FM.copyKfAt = copyKfAt;

  function shade(hex, pct) {
    const n = parseInt(hex.slice(1), 16);
    const f = pct / 100;
    const ch = (v) => Math.round(Math.max(0, Math.min(255, v + 255 * f)));
    const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  /* ---- shape clips wear the shape's own colour ---- */
  // Only #rgb / #rrggbb / #rrggbbaa parse; anything else (rgb(), a named colour) returns null and
  // the caller falls back to the assigned palette colour.
  function hexToHsl(v) {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(v || '').trim());
    if (!m) return null;
    let h6 = m[1];
    if (h6.length === 3) h6 = h6[0] + h6[0] + h6[1] + h6[1] + h6[2] + h6[2];
    else if (h6.length === 8) h6 = h6.slice(0, 6);          // drop the alpha — the bar is always opaque
    const n = parseInt(h6, 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    let hue = 0, sat = 0;
    if (d > 0) {
      sat = d / (1 - Math.abs(2 * l - 1));
      hue = 60 * (mx === r ? (((g - b) / d) % 6) : mx === g ? ((b - r) / d + 2) : ((r - g) / d + 4));
      if (hue < 0) hue += 360;
    }
    return { h: hue, s: sat, l: l };
  }
  function hslToHex(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    let r, g, b;
    if (h < 60) { r = c; g = x; b = 0; } else if (h < 120) { r = x; g = c; b = 0; }
    else if (h < 180) { r = 0; g = c; b = x; } else if (h < 240) { r = 0; g = x; b = c; }
    else if (h < 300) { r = x; g = 0; b = c; } else { r = c; g = 0; b = x; }
    const hx = v => Math.round(Math.max(0, Math.min(1, v + m)) * 255).toString(16).padStart(2, '0');
    return '#' + hx(r) + hx(g) + hx(b);
  }

  // WCAG relative luminance. HSL lightness is NOT perceptual: yellow at l=0.44 is roughly three
  // times as bright as blue at the same l, so clamping l alone leaves a yellow bar unreadable under
  // the white clip label. Contrast has to be measured, not assumed.
  function relLum(hex) {
    const n = parseInt(hex.slice(1), 16);
    const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  }

  // A shape layer's clip is tinted with that shape's own fill so a track reads at a glance.
  // The first cut forced every bar dark enough for a WHITE label, which is fine for blues and reds
  // and turns yellow into olive mud (Ezra: "the colours are kinda ugly"). A bar can't carry a hue
  // faithfully and be guaranteed dark at the same time — so the bar keeps the colour and the LABEL
  // adapts instead (see labelInkFor). Lightness is still bounded, but only to keep the track
  // coherent: nothing washes out to near-white or sinks to near-black.
  // A grey/white shape has no hue to keep, so it stays neutral rather than being handed a red.
  // Fill is read at the clip's OWN start, not the playhead, so an animated fill doesn't make the bar
  // shimmer while you scrub. Keyframe times are absolute project seconds.
  function shapeClipColor(layer) {
    if (!layer || layer.type !== 'shape') return null;
    const t0 = layer.start || 0;
    const mode = FM.fillModeOf ? FM.fillModeOf(layer) : 'solid';
    let src = null;
    if (mode === 'gradient' && layer.fillGradient) src = layer.fillGradient.c0;
    else if (mode === 'none' || mode === 'media') src = (layer.stroke && layer.stroke.enabled) ? layer.stroke.color : null;
    if (!src) src = FM.evalProp(layer.fill, t0);            // outline-only / media shapes still carry a fill underneath
    const c = hexToHsl(src);
    if (!c) return null;
    const s = c.s < 0.08 ? c.s : Math.max(0.45, Math.min(0.82, c.s));   // stay saturated — a desaturated bar is the muddy one
    return hslToHex(c.h, s, Math.max(0.36, Math.min(0.58, c.l)));
  }

  // Which ink the clip's name should use on a given bar — the reason the bar no longer has to be
  // darkened to suit a fixed white. Bright bars (yellow, lime, cyan) take dark text, dark bars take
  // white, and the two are compared rather than split on a threshold: hues that sit in the middle
  // (a hot pink, a mid orange) are close either way, and a fixed cutoff hands those the worse of
  // the two. Measured against the MIDDLE of the bar's gradient, which is where the label actually
  // sits — it is vertically centred, not against the lightest or darkest edge.
  const INK_DARK = { color: '#0b1016', shadow: '0 1px 1px rgba(255,255,255,.45)' };
  const INK_LIGHT = { color: '#ffffff', shadow: '0 1px 2px rgba(0,0,0,.9), 0 0 3px rgba(0,0,0,.65)' };
  function labelInkFor(hex) {
    const mid = /^#[0-9a-f]{6}$/i.test(hex) ? shade(hex, -6) : '#3a5a8c';   // the gradient runs +8 → -20
    const L = relLum(mid);
    const vsLight = 1.05 / (L + 0.05);
    const vsDark = (L + 0.05) / (relLum(INK_DARK.color) + 0.05);
    return vsDark > vsLight ? INK_DARK : INK_LIGHT;
  }

  // Which slice of the SOURCE file a clip actually plays, as fractions of the whole file. A trimmed
  // clip used to draw the ENTIRE song inside its bar, so the peaks under the playhead were not the
  // audio you were hearing. Anything unknown — no source duration, a speed ramp that reports nothing
  // finite — falls back to the whole file, i.e. the old behaviour, never to an empty strip.
  function waveWindow(m, layer, srcSpan) {
    const out = { a: 0, b: 1, reversed: !!layer.reversed };
    const D = m && m.duration;
    if (!isFinite(D) || D <= 0 || !isFinite(srcSpan) || srcSpan <= 0) return out;
    const t0 = Math.max(0, Math.min(D, layer.trimStart || 0));
    const t1 = Math.max(t0, Math.min(D, t0 + srcSpan));
    if (t1 - t0 < 1e-6) return out;
    out.a = t0 / D; out.b = t1 / D;
    return out;
  }

  // Bar pitch in BACKING pixels. 1.25 is what a clip has always drawn at (600 peaks across a 10 s
  // clip's 750 px bar at zoom 1) — chosen so short clips look byte-for-byte as they did.
  const WAVE_BAR_PITCH = 1.25;

  // The clip waveform. `win` is the source-time window from waveWindow (optional; omitted = whole
  // file). `cssW` is the width the canvas is DISPLAYED at, which is not its backing width — see below.
  //
  // Bars come from the CANVAS WIDTH, not from the peak count, and each bar is the MAX of every peak
  // inside it. That aggregation is the half of the gap fix that lives here. Peaks now arrive at a
  // fixed rate per second, so a 5-minute song hands this thousands of them; drawing one bar per peak
  // would overdraw them into a solid slab in a 380 px phone lane. Taking a max over a contiguous run
  // instead keeps the envelope honest at every zoom — and since a max can only read too HIGH, this
  // step can never invent a hole, which is exactly what the old decimated sampling did.
  //
  // The gap between bars is capped in SCREEN pixels rather than left at a flat 30% of the pitch. The
  // backing buffer is clamped to 8192 px (iOS renders wider canvases blank) while the CSS width is
  // not, so a 5-minute clip is stretched 2.33x at zoom 1 and 7x at zoom 3 — and the stretch applies
  // to the gaps as much as the bars. A 30% gap became 9.3, then 28, CSS pixels of genuine blank: a
  // comb, on screen, in a song with no silence in it. Dividing the cap by the stretch keeps the gap
  // at most ~1.5 px of the timeline the eye actually sees, at any zoom and any clip length.
  function drawWaveform(canvas, peaks, win, cssW) {
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const total = peaks ? peaks.length : 0;
    if (!total || !(W >= 1) || !(H >= 1)) return;
    let a = (win && isFinite(win.a)) ? Math.max(0, Math.min(1, win.a)) : 0;
    let b = (win && isFinite(win.b)) ? Math.max(0, Math.min(1, win.b)) : 1;
    if (!(b > a)) { a = 0; b = 1; }
    const i0 = Math.min(total - 1, Math.floor(a * total));
    const i1 = Math.max(i0 + 1, Math.min(total, Math.ceil(b * total)));
    const span = i1 - i0;
    const bars = Math.max(1, Math.min(span, Math.round(W / WAVE_BAR_PITCH)));
    const bw = W / bars;
    const stretch = (isFinite(cssW) && cssW > 0) ? Math.max(1, cssW / W) : 1;
    const barW = Math.max(0.6, bw - Math.min(bw * 0.3, 1.5 / stretch));
    const rev = !!(win && win.reversed);   // a reversed clip plays that same source window backwards
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    for (let i = 0; i < bars; i++) {
      const s = i0 + Math.floor(i * span / bars);
      const e = (i === bars - 1) ? i1 : Math.max(s + 1, i0 + Math.floor((i + 1) * span / bars));
      let mx = 0;
      for (let j = s; j < e; j++) { const v = peaks[j]; if (v > mx) mx = v; }
      const h = Math.max(1, mx * H * 0.9);
      ctx.fillRect(rev ? W - (i + 1) * bw : i * bw, (H - h) / 2, barW, h);
    }
  }

  /* #508: WHAT COMES LATE IS DRAWN INTO ITS OWN BAR. A clip's little pictures and the shape of its sound are read once the project is open, and each of them used to have the whole timeline built
     again, every row and the ruler, most of them while the project was still sliding in. Only the bar has changed, so only the bar is drawn, in every clip that shows this file. With the other
     editor's timeline on the screen that one is built again, as before: it draws its own. */
  function barsCome(m) {
    if (!tlSeen()) { FM.timeline.rebuild(); return; }
    tracksEl.querySelectorAll('.clip').forEach(c => { if (c._paintBar && FM.media.get(c.dataset.id) === m) c._paintBar(); });
  }

  // A row of frame thumbnails along the clip bar. `frames` are ImageBitmaps; for an image clip it's
  // one frame (tiled); for video a handful of distinct frames cycled across the width.
  function drawFilmstrip(canvas, frames, m) {
    const ctx = canvas.getContext('2d'), H = canvas.height;
    ctx.clearRect(0, 0, canvas.width, H);
    const aspect = (m.width || 16) / (m.height || 9);
    const tileW = Math.max(18, Math.round(H * aspect));
    for (let x = 0, i = 0; x < canvas.width; x += tileW, i++) {
      const f = frames[i % frames.length];
      if (f) { try { ctx.drawImage(f, x, 0, tileW, H); } catch (e) {} }
      ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(x + tileW - 1, 0, 1, H);   // frame divider
    }
  }

  // ---- SLIP ghost (premium slip): while sliding the media inside a clip, the WHOLE source shows
  // on that row — dimmed monochrome outside the clip, full colour inside the fixed clip window —
  // so you can see exactly how much footage remains on each side and watch the film slide under
  // the window. Time-accurate: each strip frame sits at its true source-time slot.
  function beginSlipGhost(sd, clipEl) {
    const m = sd.m;
    const lane = clipEl.parentNode; if (!lane) return;
    const srcW = Math.max(8, Math.round((m.duration / sd.rate) * sd.pps));
    const bw = Math.min(8192, srcW), H = 32;   // same iOS backing-width cap as the clip filmstrips
    const cv = document.createElement('canvas');
    cv.className = 'slip-ghost';
    cv.width = bw; cv.height = H;
    cv.style.width = srcW + 'px'; cv.style.height = H + 'px';
    lane.appendChild(cv);
    sd.ghost = cv; sd.gW = srcW; sd.gBW = bw; sd.gH = H;
    if (!m.stripFrames && !m._stripPending && FM.buildClipStrip) {
      m._stripPending = true;   // frames arrive async → repaint the ghost mid-drag when they land
      FM.buildClipStrip(m, 8).then(() => { m._stripPending = false; if (slipDrag === sd) renderSlipGhost(sd); });
    }
    renderSlipGhost(sd);
  }
  function renderSlipGhost(sd) {
    const cv = sd.ghost; if (!cv) return;
    const m = sd.m, L = sd.layer, pps = sd.pps, bw = sd.gBW, H = sd.gH, k = bw / sd.gW;
    const trim = L.trimStart || 0;
    cv.style.left = (PAD + (L.start - trim / sd.rate) * pps) + 'px';   // source t=0 anchored so the window stays put while the film slides
    cv.style.top = '5px';
    const g = cv.getContext('2d');
    g.clearRect(0, 0, bw, H);
    const frames = m.stripFrames || [];
    const N = Math.max(1, frames.length);
    const aspect = (m.width || 16) / (m.height || 9);
    const tileW = Math.max(18, Math.round(H * aspect));
    const drawStrip = () => {
      for (let x = 0; x < bw; x += tileW) {
        const f = frames.length ? frames[Math.min(N - 1, Math.floor(x / bw * N))] : null;   // frame chosen by SOURCE TIME at this x
        if (f) { try { g.drawImage(f, x, 0, tileW, H); } catch (e) {} }
        else { g.fillStyle = 'rgba(120,130,150,.22)'; g.fillRect(x, 0, tileW - 1, H); }
        g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x + tileW - 1, 0, 1, H);
      }
    };
    g.save(); g.filter = 'grayscale(1) brightness(.45)'; drawStrip(); g.restore();   // the unused footage, B&W
    const wx = (trim / sd.rate) * pps * k, ww = Math.max(2, L.duration * pps * k);
    g.save(); g.beginPath(); g.rect(wx, 0, ww, H); g.clip(); g.filter = 'none'; drawStrip(); g.restore();   // the clip's window, colour
    const atEnd = trim <= 1e-4 || trim >= sd.max - 1e-4;
    g.strokeStyle = atEnd ? '#ff9042' : 'rgba(47,208,181,.95)';   // orange = jammed against a source end
    g.lineWidth = 2; g.strokeRect(wx + 1, 1, ww - 2, H - 2);
    // slack readouts: seconds of unused footage beyond each side of the window (timeline seconds)
    const lSec = trim / sd.rate, rSec = (sd.max - trim) / sd.rate;
    /* #1255 HF4: under the new look its words are the look's face (--font-ui, Newsreader: his pick, Newsreader for everything),
       read once a slip; with the look off the system stack they always were */
    if (sd.face == null) sd.face = (document.documentElement.getAttribute('data-ui') && getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim()) || '-apple-system, system-ui, sans-serif';
    g.font = '600 10px ' + sd.face; g.textBaseline = 'middle';
    // drawn before that face had loaded (FM.faceSoon, js/compositor.js), the ghost draws again once it has, while this slip lasts
    if (!sd.faceAsked && FM.faceSoon) { sd.faceAsked = true; FM.faceSoon(g.font, '0.5s', () => { if (slipDrag === sd && sd.ghost) renderSlipGhost(sd); }); }
    const label = (txt, x, align) => {
      g.textAlign = align;
      const w = g.measureText(txt).width;
      const bx = align === 'left' ? x - 3 : x - w - 3;
      g.fillStyle = 'rgba(6,9,14,.72)'; g.fillRect(bx, H / 2 - 8, w + 6, 16);
      g.fillStyle = '#e8ecf4'; g.fillText(txt, x, H / 2 + 0.5);
    };
    if (lSec > 0.05 && wx > 52 * k) label('◂ ' + lSec.toFixed(1) + 's', wx - 6, 'right');
    if (rSec > 0.05 && bw - wx - ww > 52 * k) label(rSec.toFixed(1) + 's ▸', wx + ww + 6, 'left');
    // the ⇄ handle, redrawn at the window centre so it stays visible above the ghost
    const cx = wx + ww / 2;
    g.fillStyle = 'rgba(8,12,18,.82)'; g.strokeStyle = 'rgba(47,208,181,.9)'; g.lineWidth = 1;
    g.beginPath(); g.roundRect(cx - 20, H / 2 - 9, 40, 18, 9); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.font = '600 12px ' + sd.face; g.textAlign = 'center';
    g.fillText('⇄', cx, H / 2 + 0.5);
  }
  function endSlipGhost(sd) { if (sd && sd.ghost) { sd.ghost.remove(); sd.ghost = null; } }

  // Pixels per second within the clip LANE. Fit-to-viewport at zoom 1; scaled by `zoom`.
  /* clientWidth is a GEOMETRY READ, so asking for it while buildTracks is appending rows forces a
   * synchronous layout — one PER CLIP, inside a single task. Measured with Chrome's LayoutCount over
   * 12 taps: 24.1 forced layouts per tap at 5 layers, 61.4 at 20, 111.4 at 40, 211.4 at 80, costing
   * 14.7 ms of layout alone at 80. The lane width cannot change during a rebuild, so cache it for the
   * duration of one and let every clip read the same number.
   * `_laneW` is seeded by the FIRST call inside the rebuild — which is applyInnerWidth(), exactly the
   * value the ruler is already drawn with — so the ruler is unchanged and the clips now agree with it
   * instead of possibly re-measuring after a scrollbar appeared. Cleared in rebuild()'s finally, so a
   * genuine resize between rebuilds is still measured fresh. */
  let _laneW = 0, _laneFrozen = 0;
  let builtGeom = null;   // { pad, lane } the last rebuild laid the clips out with (queue 918.5, see the ResizeObserver)
  let simpleGeom = null;   // Simple mode #1272: { left, width } of the panel when Simple last drew (see the ResizeObserver)
  function laneViewW() {
    if (_laneFrozen && _laneW) return _laneW;
    const w = Math.max(1, ((timelineEl ? timelineEl.clientWidth : (tracksEl ? tracksEl.clientWidth : 800)) || 800) - HEAD_W);
    if (_laneFrozen) _laneW = w;
    return w;
  }
  // The REAL project duration drives the ruler extent + scrollable width. 0 = a genuinely empty,
  // zero-length timeline (no phantom scaffold, nothing to scroll).
  function viewDur() { return Math.max(0, FM.scene.project.duration || 0); }
  // FIXED pixels-per-second — the time scale does NOT depend on the project length. So a 1-second clip
  // is always physically 1 second wide (and STAYS that width when you trim it), a 5s clip is 5× wider,
  // and an empty project has zero width. No fit-to-viewport rescaling (which sprang trimmed clips back
  // to full width) and no divide-by-zero. ~SPAN_AT_ZOOM1 seconds fill the lane at zoom 1; zoom scales it.
  const SPAN_AT_ZOOM1 = 5;
  /* THE DEEPEST ZOOM A PROJECT CAN BE LAID OUT AT (#860 hunt #7). Blink stores a box's width and position as a
     LayoutUnit, and the largest one is (2^31 - 1)/64, about 33,554,431 px. The strip is the scrollport plus duration × pps,
     so at 12× on a 1500 px lane (3600 px/s) a project past about 2.6 h asked for more than that: the browser clamps
     the strip and the clips' positions, and the ruler, the clips and the scroll range stop agreeing. 3.3e7 px of
     content leaves the scrollport half a million px of room under the limit. Applied HERE, the one place every
     time-to-pixel conversion goes through, and not only in setZoom: a clip added later makes the project longer
     while the zoom stays where it was. A short project is unchanged (12 until about 2.6 h at a 1500 px lane). */
  const LAYOUT_MAX_CONTENT = 3.3e7;
  function maxZoomAt(lane) { return Math.min(12, LAYOUT_MAX_CONTENT / Math.max(1, viewDur() * lane / SPAN_AT_ZOOM1)); }
  function maxZoom() { return maxZoomAt(laneViewW()); }
  function effZoom() { return Math.min(zoom, maxZoom()); }
  function pxPerSec() { const lane = laneViewW(); return (lane / SPAN_AT_ZOOM1) * Math.min(zoom, maxZoomAt(lane)); }
  FM._tlPxPerSec = pxPerSec;   // suite seam, same as FM._tlHeadW: lets a test derive the content width
  /* The lane width the strip was last sized for (#955). The scroll listener compares it with the lane on screen: a
     difference means the window or the panel changed width since, so the strip's scroll range is stale and any
     scroll right now is the BROWSER clamping scrollLeft into it, not a hand. 0 = never sized. */
  let sizedLaneW = 0;
  // Widen the inner area so the lanes overflow + scroll (heads are sticky-pinned). viewport + content
  // pads both sides so t=0 AND t=duration can each scroll under the fixed centre line (50vw).
  function applyInnerWidth() {
    // re-read --head-w every rebuild so a state-driven head width (overview eye-only vs edit pill)
    // keeps PAD / clip-x / scrub math in sync (was only re-read on init + resize).
    HEAD_W = readHeadW();
    recomputePad();
    if (!innerEl) return;
    const content = viewDur() * pxPerSec();
    /* THE TIMELINE'S OWN WIDTH, NOT THE WINDOW'S (queue 396). Ezra: "An issue where the ui thinks it should
       be the size based on the timeline and not itself" — the same fault from the other side.
       The pad exists so t=0 AND t=duration can each scroll under the fixed centre line, and the amount
       needed for that is the SCROLLPORT's width: lead pad + content + trail pad = PAD + content +
       (scrollport − PAD − HEAD_W) + HEAD_W = content + scrollport. Using `window.innerWidth` is only the
       same number when the timeline fills the window, which is true on a phone and false on a desktop,
       where the inspector column sits beside it. Measured at 1440: the scroll range ran **346px too long
       — exactly the inspector's width** — so the end of the project scrolled well past the centre line and
       left a screenful of dead space no clip could ever reach.
       `laneViewW() + HEAD_W` is the scrollport, and it is read through laneViewW deliberately: that helper
       already freezes its value during a gesture, so a drag cannot make the extent flicker mid-move. */
    sizedLaneW = laneViewW();   // #955: the lane this strip is now sized for — see the scroll listener
    innerEl.style.width = ((sizedLaneW + HEAD_W) + content) + 'px';
  }

  // Map a clientX to project time, accounting for the head column + the PAD origin shift.
  function timeFromX(clientX) {
    const rect = innerEl.getBoundingClientRect();
    const x = clientX - rect.left - HEAD_W - PAD;
    const t = x / pxPerSec();
    return Math.max(0, Math.min(FM.scene.project.duration, t));
  }

  // timecode MM:SS:FF for a given time (frame-accurate)
  function tc(t) { const f = fps(); const tot = Math.round(t * f); const ff = tot % f; const s = Math.floor(tot / f); const mm = Math.floor(s / 60); const ss = s % 60; const p2 = n => (n < 10 ? '0' : '') + n; return p2(mm) + ':' + p2(ss) + ':' + p2(ff); }
  /* WHAT PART OF THE RULER IS ACTUALLY ON SCREEN, in project seconds, plus a screen of margin either
   * side so ordinary scrolling never reaches bare ruler before the next repaint. Derived from the two
   * elements' real rects rather than from scrollLeft, so it cannot drift out of step with whatever the
   * head width and padding happen to be. */
  function rulerWindow() {
    const dur = rulerDur(), pps = pxPerSec();
    if (!rulerEl || !timelineEl || !pps) return { a: 0, b: dur, all: true };
    const rr = rulerEl.getBoundingClientRect(), tr = timelineEl.getBoundingClientRect();
    if (!tr.width || !rr.width) return { a: 0, b: dur, all: true };
    const x0 = tr.left - rr.left, x1 = x0 + tr.width;
    const m = tr.width;                                   // one screen of margin on each side
    return {
      a: Math.max(0, (x0 - m - PAD) / pps),
      b: Math.min(dur, (x1 + m - PAD) / pps),
      all: false,
    };
  }
  let _rulerAt = null, _rulerRAF = 0;   // the window the ruler was last drawn for
  /* #1330 EE3: OVER THE WAITING TRACKS THE MARKS RUN ON TO THE SCREEN'S RIGHT EDGE, as their board draws them. An empty project is
     0 s long, so the ruler was one mark at 0 and slots 3 s wide had nothing to be read against. The marks only: the strip's width,
     its scroll range and the scrub still go by viewDur, so there is nothing to scroll to. Whole frames that fit, less half of one:
     buildRuler rounds the last frame UP, and zoomed in, where a frame is 23 px, that mark stood past the edge and made a range. */
  /* #1389 (10): …and over a project shorter than a second (a 5 s clip at 1000× is 0.005 s long), which left the ruler that same one mark. The strip is as
     wide as the lane and the project together, so that is how far they run: no scroll range is made here either. */
  function rulerDur() {
    const d = viewDur();
    if (d >= 1 || (!d && !waitingTracks())) return d;
    const f = fps();
    return Math.max(d, (Math.floor(((laneViewW() - PAD - 1) / pxPerSec() + d) * f) - 0.5) / f);
  }

  /* THE BOOKMARK LINES STOP AT THE HEAD DIVIDER (queue 429, clause 1 — the half that survived). Ezra,
   * 21 Aug: *"the bookmarks still don't get cut off there and show up there when they should get cut off"*.
   * The pins live on the ruler and their drop-lines overflow down over the tracks. Queue 348 put the
   * layer heads ABOVE them (z 8 > the ruler row's 7), so over a layer the head hides the line — but the
   * head column is not opaque everywhere: the add row's + cell is transparent (its dashes cross the
   * divider on purpose, queue 567) and below the last row there is nothing at all. Measured 2 Sep at
   * 380px, scrolled: two lines running down the head side through the + cell and the empty area.
   * Occluding is out — an opaque cell on the add row would hide the dashes 567 asked to keep — so the
   * ruler is CLIPPED instead: everything left of the divider, in ruler coordinates, is scrollLeft (the
   * ruler starts where the head ends). The bound has to follow the scroll, so it is written from the
   * scroll listener too — one custom-property write, no layout read. The clip's bottom edge is pushed a
   * viewport below the ruler so the lines' full length (queue 536 clause 4) is untouched. */
  function syncMarkerClip() {
    if (rulerEl && timelineEl) rulerEl.style.setProperty('--tl-clipx', Math.max(0, timelineEl.scrollLeft) + 'px');
  }
  function markReach() {
    const panel = document.getElementById('timeline-panel'), pb = panel ? panel.getBoundingClientRect() : null;
    return pb ? Math.max(0, Math.round(pb.bottom - rulerEl.getBoundingClientRect().top - 7)) : 0;
  }
  function buildRuler() {
    const dur = rulerDur(), pps = pxPerSec(), f = fps();
    // FRAME NOTCHES: a fine tick per frame (thinned so they stay >=5px apart; denser as you zoom in).
    const frameW = pps / f;
    let frameStep = 1; while (frameW * frameStep < 5) frameStep *= (frameStep < 5 ? 5 : 2);
    // MAJOR timecode ticks ~every 88px.
    const nice = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const majStep = nice.find(s => s * pps >= 88) || nice[nice.length - 1];
    const markH = markReach();   // #508: read before the ticks go in: a box asked for after them makes the browser lay the page out once more for the same answer
    let html = '';
    const totalFrames = Math.ceil(dur * f);
    /* ONLY THE VISIBLE STRETCH (queue 101, and the rebuild cost in queue 95).
     * This used to emit a notch for the WHOLE project and then thin them to keep the node count under
     * 1500 — which is why "the little notches are missing… not at fully zoomed in": the thinning was
     * computed from the project's length, so a long project started coarse and zooming IN multiplied
     * that step's pixel gap without ever adding a notch back. Measured on a 380px lane: a 1800s project
     * showed ONE notch, 1577px apart, at 12x zoom, and 300s showed one 197px apart.
     * It also made every rebuild cost the whole timeline: 901 notch + 151 tick divs at 300s, ~14.8ms
     * per rebuild, on a path that runs on every tap.
     * Windowing fixes both at once — the step now follows the ZOOM alone, and the node count follows
     * the screen rather than the project. */
    const win = rulerWindow();
    _rulerAt = win;
    const winFrames = Math.max(1, (win.b - win.a) * f);
    while (winFrames / frameStep > 2000) frameStep *= 2;   // a backstop, not the thinning rule
    const fr0 = Math.max(0, Math.floor((win.a * f) / frameStep) * frameStep);
    const fr1 = Math.min(totalFrames, Math.ceil(win.b * f));
    for (let fr = fr0; fr <= fr1; fr += frameStep) { const t = fr / f; html += '<div class="notch" style="left:' + (PAD + t * pps) + 'px"></div>'; }
    // Major ticks are LINES only — no numbers. The single centred timecode pill is the only readout
    // (Ezra: "I only want the numbers on the little counter in the middle").
    let tickStep = majStep;
    while ((win.b - win.a) / tickStep > 800) tickStep *= 2;
    const t0 = Math.max(0, Math.floor(win.a / tickStep) * tickStep);
    for (let t = t0; t <= Math.min(dur, win.b) + 1e-6; t += tickStep) { html += '<div class="tick" style="left:' + (PAD + t * pps) + 'px"></div>'; }
    rulerEl.innerHTML = html;
    /* HOW FAR THE BOOKMARK LINES REACH (queue 536 clause 4). They are drawn on the RULER and overflow
       downwards over the tracks, so their length cannot come from their own box — it was a hardcoded
       320px in the stylesheet, which is why they stopped short of the bottom at every timeline height
       except the one it was written at. Measured from the panel each time the ruler is built, which is
       every rebuild and every resize. */
    if (markH) rulerEl.style.setProperty('--tl-mark-h', markH + 'px');
    syncMarkerClip();
    (FM.scene.project.markers || []).forEach(mk => {
      const el = document.createElement('div');
      el.className = 'tl-marker' + (mk.thumb ? ' thumb' : '');   // the pinned thumbnail-frame marker is a smaller distinct pin
      el.style.left = (PAD + mk.t * pps) + 'px';
      el.title = mk.thumb ? ('Thumbnail frame @ ' + mk.t.toFixed(2) + 's') : ((mk.label || 'Marker') + ' @ ' + mk.t.toFixed(2) + 's');
      // Hovering a benchmark lights the timecode chip yellow. The marker's own glow is pure CSS
      // (:hover); only the chip needs JS, because CSS can't reach across to it. Separate class from
      // the parked-on-a-marker state so updateReadout's toggle can't clobber a live hover. (#61)
      el.addEventListener('pointerenter', () => markHover(true, !!mk.thumb));
      el.addEventListener('pointerleave', () => markHover(false, !!mk.thumb));
      // No double-click rename here any more (queue 725 / #590: "Rename is removed outright, including any other route").
      rulerEl.appendChild(el);
    });
    // A rebuild replaces the marker elements, so a pointerleave for the old one never arrives and
    // the chip would be stranded yellow. Re-derive from the browser's own hit-testing instead of
    // remembering: :hover is accurate for wherever the cursor actually is now. (#61)
    /* Both hit-tests, not one: re-deriving with a single boolean would light a hovered THUMBNAIL pin
       yellow after every rebuild, which is the state queue 658 exists to remove. */
    markHover(!!rulerEl.querySelector('.tl-marker:hover'), !!rulerEl.querySelector('.tl-marker.thumb:hover'));
  }

  /* The hover half — and since queue 364 it lights the PLAYHEAD as well as the chip. His words:
     "when you're hovering over a bookmark it just makes the play head yellow instead".
     "Instead" is the operative word: the chip used to be the only thing that answered, and the chip has
     since become the play/pause control, so pointing at a bookmark to make the PLAY button flash yellow
     would say the wrong thing entirely. The playhead is where bookmarks live now — you tap its head to
     add or remove one — so the playhead is what should answer.
     Both are toggled together rather than moving it, because the chip's version is also what reports
     "you are parked ON one" on a phone, where there is no hover at all (#61). */
  /* `thumb` splits the hover the same way `on-thumb` splits the parked state (queue 658): the
     thumbnail pin reads BLUE, an ordinary benchmark reads yellow. Two arguments rather than one class
     name, so the caller cannot forget which kind it hovered. */
  function markHover(on, thumb) {
    const ro = document.getElementById('time-readout');
    if (ro) { ro.classList.toggle('mark-hover', on && !thumb); ro.classList.toggle('thumb-hover', on && !!thumb); }
    const cl = document.getElementById('tl-centerline');
    if (cl) { cl.classList.toggle('mark-hover', on && !thumb); cl.classList.toggle('thumb-hover', on && !!thumb); }
  }

  function isSelected(id) { return id === FM.scene.selectedId || !!(FM.scene.selectedIds && FM.scene.selectedIds.indexOf(id) >= 0); }

  // group-membership helpers (cycle-safe parent walks)
  function inGroup(layer) {
    let pid = layer.parent, hops = 0;
    while (pid && hops++ < 64) { const p = FM.scene.layers.find(l => l.id === pid); if (!p) return false; if (p.type === 'group') return true; pid = p.parent; }
    return false;
  }
  function inSubtree(layer, gid) {
    let pid = layer.parent, hops = 0;
    while (pid && hops++ < 64) { if (pid === gid) return true; const p = FM.scene.layers.find(l => l.id === pid); if (!p) return false; pid = p.parent; }
    return false;
  }
  function hiddenByCollapse(layer) {
    let pid = layer.parent, hops = 0;
    while (pid && hops++ < 64) { const p = FM.scene.layers.find(l => l.id === pid); if (!p) return false; if (p.type === 'group' && p.collapsed) return true; pid = p.parent; }
    return false;
  }

  /* …and in a LOCKED group, which holds what is in it closed until he unlocks it (#1389 (17)): no row, so none of a row's roads */
  function hiddenByLock(layer) { const h = layer.parent && FM.heldAround ? FM.heldAround(layer) : null; return !!h && h !== layer; }

  /* ═══ DRAG ACROSS THE EYES TO HIDE A RUN OF LAYERS (queue 515) ═══════════════════════════════════
   * Ezra: "make it so if you press on the eye icon and then drag your finger down to make stuff hidden,
   * you can just keep doing that … quickly do a lot". The paint-drag every file manager and DAW has.
   *
   * THREE THINGS DECIDE THE SHAPE OF THIS, and the first is the one that would bite hardest:
   *  1. **IT CANNOT REBUILD THE TIMELINE AS IT GOES.** The old handler called `FM.timeline.rebuild()`
   *     on every toggle, which throws away and re-creates the very element the pointer is captured on —
   *     the drag would die on its first row. So each eye is repainted IN PLACE and the rebuild happens
   *     once, at the end.
   *  2. **ONE INTENT FOR THE WHOLE SWEEP** (his clause 3). The first eye you press decides the state;
   *     everything you drag over is set to THAT, not toggled individually. Otherwise dragging back over
   *     a row undoes it and the gesture is useless for "make stuff hidden".
   *  3. **ONE HISTORY ENTRY.** Committing per layer would make Undo walk back through a sweep one row at
   *     a time, which is not what the gesture felt like doing.
   * Mouse and touch alike, which is his "on, like, phone and PC" — pointer events cover both, and the
   * capture means the row under the finger no longer has to be the row the gesture started on.
   * `buttons === 0` ends a mouse sweep whose release we never heard, the same guard queues 511/541
   * needed for the resizers — scoped to a mouse for the reason recorded there. */
  var eyePaint = null;
  /* #1017's click ear, mended before it shipped (19 Dec: v18.87's finger pass, test 926 on a 360 phone): a finger's or a mouse's own
     press paints the eye at once and its release rebuilds the rows, so the click that press makes next lands on the NEW eye the
     rebuild drew in the old one's place (a finger's click goes where it lands). A mark on the old eye could not stop it, and one tap
     hid the layer and showed it again. The release's time, taken once the rows are rebuilt, is kept here instead: a click on an eye
     within a second of it is that press's own click, with nothing left to do */
  var eyeUpAt = -1e9;
  function paintEyeEl(el, visible) {
    if (!el) return;
    el.classList.toggle('off', !visible);
    el.title = visible ? 'Hide layer' : 'Show layer';
    el.setAttribute('aria-pressed', String(!visible));
    el.innerHTML = visible
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.16 3.19M6.6 6.6A18 18 0 0 0 1 12s4 8 11 8a9 9 0 0 0 5.4-1.6"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
  }
  function applyEyeTo(el) {
    if (!eyePaint || !el) return;
    var id = el.dataset && el.dataset.lid;
    if (!id || eyePaint.seen[id]) return;
    var L = FM.layerById(FM.scene, id);
    if (!L || L.visible === eyePaint.want) { eyePaint.seen[id] = 1; return; }
    eyePaint.seen[id] = 1;
    L.visible = eyePaint.want;
    paintEyeEl(el, eyePaint.want);
    eyePaint.changed++;
    FM.requestRender();
  }
  function endEyePaint() {
    if (!eyePaint) return;
    var changed = eyePaint.changed, byPointer = eyePaint.byPointer;
    eyePaint = null;
    window.removeEventListener('pointermove', onEyeMove, true);
    window.removeEventListener('pointerup', endEyePaint, true);
    window.removeEventListener('pointercancel', endEyePaint, true);
    if (changed) {
      FM.timeline.rebuild();
      if (FM.reconcileAudio) FM.reconcileAudio();
      if (FM.history) FM.history.commit();          // ONE entry for the whole sweep
    }
    if (byPointer) eyeUpAt = performance.now();     // after the rebuild: the click this press makes comes after it (eyeUpAt)
  }
  function onEyeMove(e) {
    if (!eyePaint) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) { endEyePaint(); return; }
    var el = document.elementFromPoint(e.clientX, e.clientY);
    applyEyeTo(el && el.closest ? el.closest('.th-eye') : null);
  }
  function beginEyePaint(el, e) {
    var id = el.dataset && el.dataset.lid;
    var L = id ? FM.layerById(FM.scene, id) : null;
    if (!L) return;
    eyePaint = { want: !L.visible, seen: {}, changed: 0, byPointer: !!(e && e.type === 'pointerdown') };
    applyEyeTo(el);
    window.addEventListener('pointermove', onEyeMove, true);
    window.addEventListener('pointerup', endEyePaint, true);
    window.addEventListener('pointercancel', endEyePaint, true);
  }
  FM._eyePaintActive = function () { return !!eyePaint; };   // suite seam

  /* #1389 (19), his words: "layer Hide/Show eye isn't a button, keyboard can't reach it". THE EYES ARE ONE STOP OF THE TAB KEY, the chosen layer's or,
     with none chosen, the first on screen. From there Up and Down go from eye to eye and bring its row into sight, Home and End go to the ends, and
     Space and Enter hide and show. While an eye has the keys they are its own: none of them plays, moves the chosen layer or moves the playhead. An eye
     each would have been a stop for every layer, with its reorder handle, which no key can use, another. */
  function allEyes() { return tracksEl ? [].slice.call(tracksEl.querySelectorAll('.th-eye')) : []; }
  function eyeOf(all, id) { return all.filter(function (e) { return e.dataset.lid === id; })[0] || all[0]; }
  function setEyeStop() {
    const all = allEyes(), at = document.activeElement, on = all.indexOf(at) >= 0 ? at : eyeOf(all, FM.scene.selectedId);
    all.forEach(function (e) { e.tabIndex = e === on ? 0 : -1; });
  }
  function goToEye(eye) {
    if (!eye) return;
    eye.focus({ preventScroll: true });          // the browser would count a row under the ruler as in sight
    const row = eye.closest('.track-row').getBoundingClientRect(), top = document.getElementById('tl-rulerrow').getBoundingClientRect().bottom;
    const foot = timelineEl.getBoundingClientRect().top + timelineEl.clientTop + timelineEl.clientHeight;
    if (row.top < top) timelineEl.scrollTop -= top - row.top; else if (row.bottom > foot) timelineEl.scrollTop += row.bottom - foot;
  }
  function onEyeKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;                      // undo and the rest are the app's
    if (FM.overlayOwnsScreen && FM.overlayOwnsScreen()) return;          // Home or a panel lies over the timeline: a layer would hide unseen
    if (e.key === 'Tab') { e.stopPropagation(); return; }                // to the next control: from inside the timeline the app's own Tab walks the layers
    const all = allEyes(), i = all.indexOf(this);
    let to = null;
    if (e.key === 'ArrowDown') to = all[i + 1];
    else if (e.key === 'ArrowUp') to = all[i - 1];
    else if (e.key === 'Home' && !e.shiftKey) to = all[0];
    else if (e.key === 'End' && !e.shiftKey) to = all[all.length - 1];
    else if (e.key === 'Enter' || e.key === ' ') { if (!e.repeat) { beginEyePaint(this, e); endEyePaint(); } }   // held down it is one press
    else if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    goToEye(to);
  }
  /* A press of a mouse or a finger leaves no focus here, or the next arrow, meant for the layer, would walk the eyes and Space would hide one. A finger's
     tap brings its focus after the release, on the eye the rebuild drew (eyeUpAt). */
  function onEyeFocus() {
    if ((eyePaint && eyePaint.byPointer) || performance.now() - eyeUpAt < 1000) this.blur(); else setEyeStop();
  }

  /* #1017: what a row says to a screen reader: which layer it is, that it is hidden or locked, and whether it is a chosen one. A group and not a button,
     because the eye inside it is one. It takes no focus: Tab on the picture goes from layer to layer already, and a row that kept the focus after a
     click would take the arrow keys that move the layer */
  function sayHead(head, layer, chosen) {
    head.setAttribute('role', 'group');
    const up = followed(layer);
    head.setAttribute('aria-label', layer.name + (layer.visible ? '' : ', hidden') + (layer.locked ? ', locked' : '') + (up ? ', follows ' + (up.name || up.type) : '') + (bareMask(layer) ? ', a clipping mask with nothing below it' : ''));
    if (chosen) head.setAttribute('aria-current', 'true'); else head.removeAttribute('aria-current');
  }
  /* #1387 (16): a clipping mask that has lost what it cut (deleted, hidden, moved from under it) draws nothing at all, and only its row can say so.
     Turning one on over nothing is refused already (#1385 CM1, FM.clipHasBelow) */
  function bareMask(layer) { return layer.blendMode === 'mask-include' && !!FM.clipHasBelow && !FM.clipHasBelow(layer); }
  /* #1387 (18): the layer this one follows (its parent), for its row's mark; not the group it is in, which the row says by standing in it */
  function followed(layer) {
    const p = layer.parent ? FM.scene.layers.find(l => l.id === layer.parent) : null;
    return p && p.type !== 'group' ? p : null;
  }
  function buildHead(layer, index) {
    const head = document.createElement('div');
    head.className = 'track-head' + (isSelected(layer.id) ? ' sel' : '') + (layer.id === FM.scene.selectedId ? ' primary' : '');
    head.dataset.idx = index;   // reorder moved to the right-edge ≡ handle (pointer-based)
    sayHead(head, layer, isSelected(layer.id));

    const eye = document.createElement('span');
    eye.className = 'th-eye' + (layer.visible ? '' : ' off');
    eye.innerHTML = layer.visible
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.16 3.19M6.6 6.6A18 18 0 0 0 1 12s4 8 11 8a9 9 0 0 0 5.4-1.6"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
    eye.title = layer.visible ? 'Hide layer' : 'Show layer';
    eye.setAttribute('role', 'button'); eye.setAttribute('aria-label', 'Hide ' + layer.name); eye.setAttribute('aria-pressed', String(!layer.visible));   // one name, pressed or not: a name that changed too would say it twice
    eye.tabIndex = -1;                                // setEyeStop gives the Tab key its one
    eye.addEventListener('keydown', onEyeKey); eye.addEventListener('focus', onEyeFocus); eye.addEventListener('blur', setEyeStop);
    eye.dataset.lid = layer.id;                       // so a paint-drag can find which layer an eye belongs to
    eye.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); beginEyePaint(eye, e); });
    /* #1017: a screen reader presses a button with a click and no pointer before it. The eye had no ear for one, so the click went on to the row and chose
       the layer. After a finger's or a mouse's own press there is nothing left for the click to do: it comes just after that press's release, on the eye
       the release's rebuild drew, so the mark is the rows' own (eyeUpAt), not this eye's */
    eye.addEventListener('click', (e) => { e.stopPropagation(); if (performance.now() - eyeUpAt < 1000) { eyeUpAt = -1e9; return; } beginEyePaint(eye, e); endEyePaint(); });

    // #117 — a locked layer wears a red padlock on its preview. Ezra: "When you lock a layer put a
    // red lock icon on the layer's preview image." The badge is a DOM overlay inside a wrapper, NOT
    // painted into the 38x24 bitmap: renderThumb also feeds the parent-picker rows and the ⋯ menus,
    // and a lock baked into the canvas would leak into every one of them.
    const thumbWrap = document.createElement('span');
    thumbWrap.className = 'th-thumb-wrap' + (layer.locked ? ' locked' : '');
    const thumb = document.createElement('canvas');
    thumb.className = 'th-thumb'; thumb.width = 38; thumb.height = 24;
    FM.renderThumb(layer, thumb);
    thumbWrap.appendChild(thumb);
    if (layer.locked) {
      const lock = document.createElement('span');
      lock.className = 'th-lock';
      lock.title = 'Layer is locked';
      // Drawn TWICE: a dark halo underneath, then the red on top. A drop-shadow filter was the first
      // attempt and it muddied the glyph — at 13px the blur bleeds into a shape only 13px wide, so
      // #ff4d4d photographed as a dull brick. A hard second copy keeps the red exactly the red.
      lock.innerHTML = '<svg viewBox="0 0 24 24">' +
        '<g fill="#080c11" stroke="#080c11" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<path d="M7.7 10.6V7.5a4.3 4.3 0 0 1 8.6 0v3.1"/><rect x="3.6" y="10.4" width="16.8" height="10.6" rx="2.8"/></g>' +
        '<path d="M7.7 10.6V7.5a4.3 4.3 0 0 1 8.6 0v3.1" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round"/>' +
        '<rect x="3.6" y="10.4" width="16.8" height="10.6" rx="2.8" fill="currentColor"/></svg>';
      thumbWrap.appendChild(lock);
    }
    if (bareMask(layer)) {
      const bare = document.createElement('span');
      bare.className = 'th-bare'; bare.textContent = '!';
      thumbWrap.title = 'Clipping mask with nothing below it: this layer does not show';
      thumbWrap.appendChild(bare);
    }
    const up = followed(layer);
    if (up) {   // the Parent button's own drawing, small, in the preview's corner
      const link = document.createElement('span');
      link.className = 'th-link';
      link.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3.25" width="6.5" height="6.5" rx="1.7"/><rect x="14.5" y="14.25" width="6.5" height="6.5" rx="1.7"/><path d="M6.25 9.75v5.75a2 2 0 0 0 2 2h6.25"/></svg>';
      thumbWrap.title = (thumbWrap.title ? thumbWrap.title + '. ' : '') + 'Follows ' + (up.name || up.type);
      thumbWrap.appendChild(link);
    }

    const name = document.createElement('span');
    name.className = 'th-name'; name.textContent = layer.name; name.title = layer.name + '  (double-click to rename)';
    name.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const input = document.createElement('input');
      input.className = 'th-name-edit'; input.value = layer.name;
      input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') input.blur(); else if (ev.key === 'Escape') { input.value = layer.name; input.blur(); } });
      input.addEventListener('blur', () => { if (nameEditing === input) nameEditing = null; const v = input.value.trim(); if (v && v !== layer.name) { layer.name = v; if (FM.history) FM.history.commit(); } FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); });
      name.replaceWith(input); input.focus(); input.select();
      nameEditing = input;   // rebuild() waits for it; the blur above lets go first, so its own rebuild flushes whatever waited
    });

    /* THE CHEVRON'S SLOT EXISTS ON EVERY ROW (queue 191). Ezra: "an arrow next to the hide button, idk
     * what that does and it pushes the ui over making it ugly."
     * It is the group's expand/collapse toggle, and only group rows had one — so a group's eye, thumb
     * and name all started 16px further right than every other row's, and the whole head read as
     * shunted sideways next to its neighbours. A control that only some rows carry must not move the
     * ones that do not, so the slot is always there and merely EMPTY on a normal layer: same width,
     * nothing drawn, nothing to tap.
     * The title also now says what it is in words rather than expecting a triangle to explain itself. */
    // (Solo "S" button removed per Ezra — was the per-layer "isolate this layer" toggle.)
    /* ⚠️ THE CHEVRON IS GONE (queue 655 clause 1, v14.42). Ezra: "when you add groups they have a small
     * drop down button that needs removing cos I don't want the feature".
     * The block above is kept as history because it explains a column that no longer exists.
     * NOTHING IS STRANDED, and that was checked before deleting rather than assumed. A group is still
     * created CLOSED — `g.collapsed = true` in js/app.js, which he asked for (an open group left its
     * members listed underneath it, "which looks exactly like copies left outside") — and the way to
     * look inside is still Edit Group. That app.js comment names both routes itself: "the chevron, OR
     * ENTERING THE GROUP, is how you look inside." One of the two is being removed, not the capability.
     * AND REMOVING IT KILLS A WHOLE CLASS OF BUG. The 22px column was the only reason the head column
     * had two widths, which is what made the timeline jump 16px on the first redraw after grouping
     * (measured in v14.41). A width that cannot change cannot be read stale. */
    if (layer.type === 'group') head.classList.add('group-head');   // styles + tests key off this; only the button went
    if (inGroup(layer)) head.classList.add('in-group');
    const stripe = document.createElement('span');
    stripe.className = 'th-stripe';
    stripe.style.background = layer.labelColor || 'transparent';
    stripe.style.opacity = layer.labelColor ? '1' : '0';
    head.append(stripe, eye, thumbWrap, name);
    let headCaught = false;   // queue 690: this press caught a glide — see glideCatch; the click it makes is not a tap
    head.addEventListener('click', (e) => {
      if (Date.now() - lpFiredAt < 800) return;                 // the long-press that just fired isn't a tap (survives the DOM rebuild)
      if (headCaught) { headCaught = false; return; }           // a touch that stopped a gliding timeline selects nothing (queue 690)
      if (FM.selectMode) { FM.toggleSelect(layer.id); FM.refreshAll(); return; }   // select-mode: taps toggle membership
      if (e.shiftKey || e.metaKey || e.ctrlKey) FM.toggleSelect(layer.id); else FM.selectLayer(layer.id);
    });
    // HOLD the header cell (mouse OR touch) → multi-select mode; keep holding and DRAG up/down
    // to paint more rows into the selection. Reordering lives on the right-edge ≡ handle now, so a
    // mouse hold no longer conflicts with anything. Android's synthetic long-press contextmenu is
    // suppressed via the shared lpFiredAt window (see contextmenu handler).
    // A drag on the header also PANS the list. #timeline sets touch-action:none so JS owns every
    // gesture, and the scroller's own pan handler deliberately skips .track-head — so before this,
    // putting a finger on a layer name and dragging did nothing at all: the hold timer cancelled on
    // movement and no other handler picked the gesture up. On a phone the header column is most of
    // what you can reach, so that read as "the layers don't scroll".
    let lpTimer = null, lpStart = null, panning = false, panFrom = 0, panMoved = false, lpFired = false;
    let panVY = 0, panLastY = null, panLastT = 0;   // queue 690: the pan's release velocity, px/ms
    head.addEventListener('pointerdown', (e) => {
      headCaught = caughtGlide(e);   // before any early return, so a stale catch can never eat a later real tap
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('.th-eye')) return;   // buttons stay buttons (the chevron went in v14.42)
      lpStart = { x: e.clientX, y: e.clientY };
      panning = false; panMoved = false; lpFired = false;
      panVY = 0; panLastY = null; panLastT = 0;
      panFrom = timelineEl ? timelineEl.scrollTop : 0;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => { lpTimer = null; if (!head.isConnected) return; lpFired = true; beginPaintSelect(layer); }, 380);   // a mid-press rebuild detaches the head — its up/cancel can then never clear this timer (phantom select-mode)
    });
    head.addEventListener('pointermove', (e) => {
      if (!lpStart) return;
      const dx = e.clientX - lpStart.x, dy = e.clientY - lpStart.y;
      if (lpTimer && Math.hypot(dx, dy) > 10) { clearTimeout(lpTimer); lpTimer = null; }
      if (lpTimer) return;                       // still inside the hold window — not a pan yet
      if (lpFired) return;                       // the hold fired — paint-select owns this gesture
      // Commit to panning only once the gesture is clearly vertical, so a sideways smudge on a
      // header can't hijack it, and a tap never turns into a 1px scroll.
      if (!panning && Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
        panning = true;
        headPan = true;                          // queue 815: hold the rebuild while this drag runs
        try { head.setPointerCapture(e.pointerId); } catch (_) {}
      }
      if (panning && timelineEl) {
        e.preventDefault();
        touchGesture();                          // queue 815: a live pan, so the stale-gesture healer leaves it alone
        panMoved = true;
        // queue 690: sample the release velocity, the lane pan's own way, so a flick from a name glides too (see below)
        const pNow = e.timeStamp || performance.now(), pDt = pNow - (panLastT || pNow);
        if (pDt > 0) { const pvy = (e.clientY - (panLastY != null ? panLastY : e.clientY)) / pDt; panVY = panVY * 0.35 + (-pvy) * 0.65; }
        panLastY = e.clientY; panLastT = pNow;
        const max = Math.max(0, timelineEl.scrollHeight - timelineEl.clientHeight);
        timelineEl.scrollTop = Math.max(0, Math.min(max, panFrom - dy));
      }
    });
    // A pan must not also select the layer it started on — the click fires after pointerup.
    head.addEventListener('click', (e) => { if (panMoved) { e.stopPropagation(); panMoved = false; } }, true);
    /* queue 815: the flag is cleared on the way out and the deferred rebuild is flushed, exactly like
       every other gesture's release path — otherwise one pan would freeze the timeline for good. */
    const endHeadPan = () => { headPan = false; if (rebuildPending) { rebuildPending = false; FM.timeline.rebuild(); } };
    /* ⚠️ A FLICK FROM A LAYER NAME GLIDES (queue 690). This pan (queue 815) set scrollTop and nothing else, so the list
       stopped dead the instant his finger lifted — measured with a trusted touch, 132 -> 132px, where the identical flick
       from bare lane glided on 80px. On the phone the name column is the natural place to scroll a long layer list
       from, and #415 asked for the glide without any exception for where the finger starts. Same "was the finger still
       travelling when it lifted" rule as the lane: a deliberate settle (>90ms since the last move) lands where it is. */
    head.addEventListener('pointerup', (e) => {
      if (panning && panMoved) {
        const up = (e && e.timeStamp) || performance.now();
        startScrollMomentum((up - panLastT) < 90 ? panVY : 0);
      }
      clearTimeout(lpTimer); lpTimer = null; lpStart = null; panning = false; lpFired = false; endHeadPan();
    });
    head.addEventListener('pointercancel', () => { clearTimeout(lpTimer); lpTimer = null; lpStart = null; panning = false; panMoved = false; endHeadPan(); });
    head.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (Date.now() - lpFiredAt < 800) return; FM.selectLayer(layer.id); if (FM.contextMenu && FM.layerMenuItems) FM.contextMenu.show(e.clientX, e.clientY, FM.layerMenuItems(layer)); });
    return head;
  }

  // Long-press fired on a header: enter select mode and PAINT-SELECT — every row the pointer passes
  // while held joins the selection. No timeline rebuild mid-gesture (it would detach the node
  // under the pointer); highlights are applied directly and the full refresh runs on release.
  function beginPaintSelect(layer) {
    lpFiredAt = Date.now();
    FM.selectMode = true;
    if (!isSelected(layer.id)) FM.toggleSelect(layer.id, true);
    syncPaintClasses();   // sets sel-mode + sel-multi through the one owner (app.js syncSelectionChrome)
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (_) {} }
    // RANGE painting: the selection made by this gesture is always the span anchor→current row.
    // Drag down to add rows; drag BACK the way you came and the rows you passed unselect again
    // (all the way back to just the anchor) — no manual deselecting. Rows selected BEFORE the
    // gesture are never touched.
    const anchorIdx = FM.scene.layers.indexOf(layer);
    const preSel = new Set(FM.selectionIds ? FM.selectionIds() : []);   // includes the anchor (added above)
    let gestureAdded = new Set();
    let lastEv = null, autoRAF = 0, scrollAcc = 0, lastT = 0;
    const EDGE = 44;   // px zone at the list's top/bottom that arms auto-scroll while painting
    const stopScroll = ev => ev.preventDefault();   // keep the browser from panning instead of painting

    // Which layer row sits at this viewport Y? DRIFT-TOLERANT: uses the row whose vertical band
    // contains Y (not elementFromPoint), so sliding sideways onto a clip lane keeps painting; and
    // when the finger is past the top/bottom of the list it CLAMPS to the nearest row so an
    // auto-scroll drag keeps extending the range instead of stalling.
    function rowIdxAtY(clientY) {
      const heads = tracksEl.querySelectorAll('.track-head');
      if (!heads.length) return null;
      let bestIdx = null, bestDist = Infinity;
      for (const hd of heads) {
        const idx = parseInt(hd.dataset.idx, 10);
        if (isNaN(idx)) continue;
        const r = hd.getBoundingClientRect();
        if (clientY >= r.top && clientY <= r.bottom) return idx;   // direct hit
        const d = clientY < r.top ? r.top - clientY : clientY - r.bottom;
        if (d < bestDist) { bestDist = d; bestIdx = idx; }
      }
      return bestIdx;
    }
    function paintAt(clientY) {
      const curIdx = rowIdxAtY(clientY);
      if (curIdx == null || anchorIdx < 0) return;
      const lo = Math.min(anchorIdx, curIdx), hi = Math.max(anchorIdx, curIdx);
      const want = new Set();
      for (let i = lo; i <= hi; i++) { const L = FM.scene.layers[i]; if (L && !preSel.has(L.id)) want.add(L.id); }
      let changed = false;
      gestureAdded.forEach(id => { if (!want.has(id)) { if (isSelected(id)) FM.toggleSelect(id, true); changed = true; } });   // backtracked past → unselect (true = SILENT: no mid-gesture rebuild storm)
      want.forEach(id => { if (!gestureAdded.has(id)) { if (!isSelected(id)) FM.toggleSelect(id, true); changed = true; } });
      if (!changed) return;
      gestureAdded = want;
      syncPaintClasses();
      if (navigator.vibrate) { try { navigator.vibrate(5); } catch (_) {} }
    }
    // The list scrolls WITH you when you keep dragging into the top/bottom edge — same eased,
    // time-based, capped feel as the reorder handle. As rows scroll under the finger we re-paint,
    // so the selection keeps extending to whatever's newly on screen.
    function edgeScroll(now) {
      autoRAF = 0;
      if (!lastEv || !timelineEl) return;
      const vr = timelineEl.getBoundingClientRect(), y = lastEv.clientY;
      let dir = 0, depth = 0;
      if (y < vr.top + EDGE) { dir = -1; depth = (vr.top + EDGE - y) / EDGE; }
      else if (y > vr.bottom - EDGE) { dir = 1; depth = (y - (vr.bottom - EDGE)) / EDGE; }
      if (!dir) { lastT = 0; scrollAcc = 0; return; }   // finger left the edge zone → stop (move() re-arms it)
      depth = Math.min(1, depth); depth *= depth;                       // ease-in
      const t = now || performance.now();
      const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;    // seconds this frame (clamped for stalls)
      lastT = t;
      scrollAcc += dir * 520 * depth * dt;                             // 520 px/SECOND top speed
      const step = Math.trunc(scrollAcc);
      if (step) {
        scrollAcc -= step;
        const max = Math.max(0, timelineEl.scrollHeight - timelineEl.clientHeight);
        const b = timelineEl.scrollTop;
        timelineEl.scrollTop = Math.max(0, Math.min(max, b + step));
        if (timelineEl.scrollTop !== b) paintAt(y);   // new rows scrolled under the finger → paint them
      }
      autoRAF = requestAnimationFrame(edgeScroll);
    }
    const move = (ev) => {
      lastEv = ev;
      paintAt(ev.clientY);
      const vr = timelineEl ? timelineEl.getBoundingClientRect() : null;
      if (vr && (ev.clientY < vr.top + EDGE || ev.clientY > vr.bottom - EDGE) && !autoRAF) { lastT = 0; autoRAF = requestAnimationFrame(edgeScroll); }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('touchmove', stopScroll);
      if (autoRAF) { cancelAnimationFrame(autoRAF); autoRAF = 0; }
      lpFiredAt = Date.now();   // swallow the trailing click wherever it lands
      FM.refreshAll();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('touchmove', stopScroll, { passive: false });
  }
  function syncPaintClasses() {
    const sel = new Set(FM.selectionIds ? FM.selectionIds() : []);
    tracksEl.querySelectorAll('.track-head').forEach(h => {
      const L = FM.scene.layers[parseInt(h.dataset.idx, 10)];
      h.classList.toggle('sel', !!(L && sel.has(L.id)));
      if (L) sayHead(h, L, sel.has(L.id));
    });
    if (FM.syncSelectionChrome) FM.syncSelectionChrome();   // one owner for sel-multi/sel-mode (see app.js)
  }

  // ≡ drag handle at each row's RIGHT edge: press + drag vertically to reorder layers.
  // Pointer-based (mouse AND touch). iOS-style reorder:
  //  • rows PART to open a real gap where the drop will land (animated), instead of just a line
  //  • a multi-selection stacks into one tight block under the finger and drops as a unit
  //  • auto-scrolls (time-based, eased, capped) when you drag to the top/bottom edge
  //  • drop target + row shifts are computed from NATURAL geometry snapshotted at grab time,
  //    so the parting transforms can never feed back into the hit-testing and oscillate
  //  • survives a mid-drag rebuild (autosave/playback): re-acquires its rows by layer id
  function buildDragHandle(row, layer, index) {
    const h = document.createElement('button');
    h.className = 'row-drag'; h.tabIndex = -1;   // no key drags it, so it is no stop on the way through the timeline (#1389)
    h.title = 'Drag to reorder (multiple if selected)';
    h.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    h.addEventListener('contextmenu', e => e.preventDefault());
    h.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (layer.locked) { if (!roNow()) lockedPull(layer, e, true); return; }   // locked layers keep their z-order too
      const kept = FM.lockedInside && FM.lockedInside(layer);
      if (kept) { if (!roNow()) lockedPull(layer, e, true, 'A layer in this group is locked: unlock ' + (kept.name || 'it') + ' first'); return; }   // …and so does a group with one in it
      if (reorderActive) return;  // a prior drop is still settling (150ms) — its deferred moveLayers would otherwise wipe this one
      e.preventDefault(); e.stopPropagation();
      try { h.setPointerCapture(e.pointerId); } catch (_) {}
      touchGesture();   // queue 541: a gesture that never gets stamped looks stale to rebuild() the instant it starts
      reorderActive = true;   // defers rebuilds (a rebuild would destroy this captured handle → dead drag + zombie autoscroll) and blocks pinch-start
      /* …and say WHICH layer, for queue 416. Ezra: "when you're dragging a layer the toggle button will
         change colour to the colour of that layer then when you press the toggle button while dragging a
         layer it will jump that layer to the top or bottom." Published rather than passed, because the
         switch lives in app.js and has no other way to know a drag is happening. */
      FM.dragLayerId = layer.id;
      /* …and WHERE it is (queue 924). Ezra, the fifth time: "When you drag any layer … the level of where the
         switch is should resemble where that layer is in the project. And also it should update live."
         Every earlier fix (#438, #533, #570, #865) made the switch follow the ADD ROW more faithfully during a
         layer drag — and the add row only moves when the dragged layer CROSSES it, so for most of a drag the
         switch sat still. He was never talking about the add row: while a layer is in hand, the switch shows
         THAT LAYER's level. `FM.dragLayerAt` is where the held BLOCK's top would sit in the project if he let go —
         set just below, once the block is known, and moved by layout() on every pointermove. */
      if (FM.syncAddSwitch) FM.syncAddSwitch();

      // if the grabbed layer is inside the current multi-selection, move the whole set together
      const sel = FM.selectionIds ? FM.selectionIds() : [];
      const stays = id => { const l = FM.layerById(FM.scene, id); return !!FM.heldByLock && (FM.heldByLock(l) || !!FM.lockedInside(l)); };   // #1389 (17): a locked one among them stays where it is
      let groupIds = (sel.length > 1 && sel.indexOf(layer.id) >= 0) ? sel.filter(id => !stays(id)) : [layer.id];
      // a GROUP row carries its members with it — the members' array slots are what actually
      // renders (the unit draws at the bottom-most member), so moving only the group layer was a lie
      if (FM.groupDescendants) {
        const expand = [];
        groupIds.forEach(id => {
          expand.push(id);
          const l = FM.layerById(FM.scene, id);
          if (l && l.type === 'group') FM.groupDescendants(id).forEach(m => { if (expand.indexOf(m.id) < 0) expand.push(m.id); });
        });
        groupIds = expand;
      }
      const groupSet = {}; groupIds.forEach(id => { groupSet[id] = 1; });
      /* THE BLOCK, NOT THE ROW (queue 924 review). A multi-selection or a group carries layers with it — some of them
         with no row on screen (a collapsed group's members) — so the switch shows where the whole carried block sits:
         its top index over the slots it could occupy (n − its size), 0 at the top of the project and 1 at the bottom.
         `FM.dragLayerIds` is the block itself, so the switch can throw all of it rather than tear one layer out. */
      FM.dragLayerIds = groupIds.slice();
      FM.dragLayerSpan = Math.max(1, FM.scene.layers.filter(l => groupSet[l.id]).length);
      FM.dragLayerAt = FM.scene.layers.findIndex(l => groupSet[l.id]);
      if (FM.syncAddSwitch) FM.syncAddSwitch();

      const startY = e.clientY, startScroll = timelineEl ? timelineEl.scrollTop : 0;
      const EDGE = 44;   // px zone at the list's top/bottom that arms auto-scroll during a reorder drag
      let moved = false, dropBeforeId, dropAddAt = null, autoRAF = 0, lastEv = e, scrollAcc = 0, lastT = 0
      let restOrder = [];   // non-dragged layer ids, scene order (queue 480 — see acquire)

      // NATURAL geometry model — snapshotted at grab (no transforms exist yet), in CONTENT coordinates
      // (viewport top + scrollTop), so it stays valid through auto-scroll and row transforms.
      let statics = [], dragged = [], slotH = 43, blockH = 43, listTop = 0, grabOffset = 0, lastGap = -1, gapTops = [];
      function acquire() {
        const sc = timelineEl.scrollTop;
        /* THE ADD ROW IS A SLOT TOO (queue 357). Ezra: "currently you can't drag a layer on top of the
           add layer, it's like they don't think it's there or something."
           He is describing the model exactly. This mapped `.track-row` only, and the add row is
           deliberately not one — it has no layer and no index. But it OCCUPIES a row's worth of the
           stack, and every position below is resolved from `listTop + j * slotH`, i.e. from an
           assumption that the rows are evenly spaced. So the add row's 42px shifted every layer beneath
           it out of step with the model by a whole slot, and nothing opened a gap where it sits — a drop
           there did nothing and a drop below it landed one row off.
           It joins the list as a static with no id. It can never be dragged (it is not a layer, so it is
           never in groupSet) and it is never a drop TARGET in its own right — `beforeId` below resolves
           it to whatever real row follows it, which is the same boundary its own position means. */
        const all = [].slice.call(tracksEl.querySelectorAll('.track-row, .tl-addrow')).map(r => {
          const isAdd = r.classList.contains('tl-addrow');
          const hd = isAdd ? null : r.querySelector('.track-head');
          const L = hd && FM.scene.layers[parseInt(hd.dataset.idx, 10)];
          return { id: (!isAdd && L) ? L.id : null, isAdd: isAdd, el: r, top: r.getBoundingClientRect().top + sc };
        });
        if (!all.length) { statics = []; dragged = []; return; }
        /* ⚠️ ROWS ARE NOT ALL THE SAME HEIGHT — queue 521, and the reason #357, #443 and #480 all
           shipped green and he kept seeing the same bug. On PC the add row is a 7px LINE
           (`.tl-addrow--line`, see the class list in the add-row builder); on the phone it is a full
           42px row. Every position in this gesture used to be resolved from `listTop + j * slotH`, an
           assumption that the rows are evenly spaced — so the add LINE was handed a 43px slot it does
           not draw, and every row below it sat ~34px above where the model put it. MEASURED at 1280px
           with the marker after 2 of 4 layers: the whole visible band from the line down through three
           quarters of the next row (y 739–774) resolved to the same gap, and that gap dropped the
           layer ABOVE the marker. Landing below it needed the finger two rows lower, inside a row that
           is already past it. Ezra: "When I try to place a layer below the ad layer, the layer that's
           for creating stuff, it just automatically jumps on top of it, which I don't want."
           The three earlier repairs were all measured with `tests/_adddrop.html` at 380px — the one
           width where the add row IS a full row and the uniform model is correct. Same lesson as
           v7.79: measure the layout you ship to, not the one you have open.
           So each row carries its OWN pitch now and the gap positions are a running sum of them. On
           the phone every pitch is equal and this is exactly the old arithmetic. */
        all.forEach((r, i) => {
          r.pitch = Math.max(1, i < all.length - 1 ? (all[i + 1].top - all[i].top)
                                                   : (r.el.getBoundingClientRect().height + 1));
        });
        listTop = all[0].top;
        statics = all.filter(r => r.isAdd || !groupSet[r.id]);
        dragged = all.filter(r => !r.isAdd && groupSet[r.id]);
        // the lifted block is all track rows, so IT is uniform — slotH stays the block's own pitch
        slotH = (dragged[0] || all[0]).pitch;
        // gapTops[j] = where the top of the block lands if it is inserted before statics[j]
        gapTops = [listTop];
        statics.forEach(sr => gapTops.push(gapTops[gapTops.length - 1] + sr.pitch));
        /* ⚠️ ROWS ARE NOT LAYERS — queue 480, RE-OPENED after I shipped this as fixed at v11.94.
           `statics` is what is ON SCREEN. A collapsed group (`hiddenByCollapse`), Edit Group and the
           phone's solo row each hide layers that still occupy slots in `scene.layers`. But `FM.addAt`
           and `FM.dragAddAt` are indices INTO scene.layers — the marker is drawn before the first
           visible row whose layer index reaches it, and the add switch divides the number by
           `scene.layers.length`. The v11.94 fix wrote a position among ROWS straight into both, and
           the comment below it asserted the two were the same thing ("its index among statics IS its
           layer index"). They are equal only when every layer has a row, which is the one case I had
           open while testing. Collapse a group and the marker lands somewhere else entirely — which is
           Ezra's "it just teleports it back under", still there after I told him it was gone.
           `restOrder` is the layer order the drop produces minus the block being carried, so a row's
           position in it IS how many layers end up above the marker. Built once per gesture, not per
           pointermove: the reorder is deferred, so scene.layers cannot change while the finger is down. */
        restOrder = FM.scene.layers.filter(l => !groupSet[l.id]).map(l => l.id);
        blockH = Math.max(1, dragged.length) * slotH;
        const prim = dragged.find(d => d.id === layer.id) || dragged[0];
        grabOffset = prim ? (startY + startScroll) - prim.top : 0;   // where in the primary row the finger grabbed
        dragged.forEach(d => d.el.classList.add('row-dragging'));
        statics.forEach(s => s.el.classList.add('row-part'));        // transitioned: rows glide apart/together (the add row included — see acquire)
      }
      // statics index -> how many LAYERS sit above that row once the dragged block is lifted out
      const baseAbove = (sIdx) => {
        for (let k = sIdx; k < statics.length; k++) {
          if (statics[k].isAdd) continue;
          const bi = restOrder.indexOf(statics[k].id);
          if (bi >= 0) return bi;
        }
        return restOrder.length;                    // nothing real below it — the marker belongs at the end
      };
      function layout() {   // position the block under the finger, open the gap, resolve the drop target
        if (!dragged.length || !dragged[0].el.isConnected) { acquire(); if (!dragged.length) return; }   // mid-drag rebuild → re-grab fresh rows
        // phone SOLO view: the selected layer is the only visible row — there is nowhere to drop, and
        // resolving against zero statics used to silently send the layer to the BOTTOM of the stack
        if (!statics.length) { dropBeforeId = undefined; return; }
        const sc = timelineEl.scrollTop;
        const pi = Math.max(0, dragged.findIndex(d => d.id === layer.id));
        // the grabbed layer stays under the finger; the rest of the selection stacks tight around it
        let blockTop = (lastEv.clientY + sc) - grabOffset - pi * slotH;
        const maxTop = gapTops[statics.length];
        blockTop = Math.max(listTop - slotH * 0.4, Math.min(maxTop + slotH * 0.4, blockTop));   // soft clamp to the list
        // gap index from the block's position on GAPLESS coordinates — independent of the gap itself, so no
        // feedback. Nearest entry in the table rather than a division, because the rows it measures are not
        // all the same height (queue 521 — see acquire).
        let g = 0;
        for (let j = 1, best = Math.abs(blockTop - gapTops[0]); j < gapTops.length; j++) {
          const d2 = Math.abs(blockTop - gapTops[j]);
          if (d2 < best) { best = d2; g = j; }
        }
        // bottom slot: inside Edit Group the view shows ONLY the group's members, so "very bottom"
        // must mean the bottom of the GROUP (before whatever follows its last member in the full
        // stack) — a raw null sent the member to the bottom of the entire project.
        let bottomBefore = null;
        if (FM.groupContext && statics.length) {
          const idx = FM.scene.layers.findIndex(l => l.id === statics[statics.length - 1].id);
          for (let i2 = idx + 1; i2 < FM.scene.layers.length; i2++) { if (!groupSet[FM.scene.layers[i2].id]) { bottomBefore = FM.scene.layers[i2].id; break; } }
        }
        /* LAND ON THE ADD ROW AND YOU MEAN THE BOUNDARY IT MARKS — the next real row below it. That was
           already the rule for the DROP, and the gap the finger could see did not obey it (queue 443).
           Ezra: "the add layer is still not acting like a layer in the sense when I try to drag a layer
           below it it doesn't let me and stuff, just a bit buggy."
           MEASURED at 380px with the add row at index 2 (tests/_adddrop.html): dropping ON it and
           dropping just BELOW it both produced L0,L1,L4,L2,L3 — which is correct and unavoidable, since
           six gap positions have to map to five real boundaries. What was NOT correct is what you saw
           while deciding: at the gap ON the add row the rows opened ABOVE it and the layer then landed
           BELOW it. The preview and the result disagreed for a whole row's height, which is exactly what
           "it doesn't let me" feels like — you aim at the gap you can see and get somewhere else.
           So the add row is not a slot for the GAP either: a gap that lands on it is pushed one past it,
           and the same number then drives both the layout and the target. What you see is where it goes,
           and the unavoidable collapse now happens with both positions showing the identical preview. */
        /* ⚠️ QUEUE 480 REVERSES THE RULE ABOVE, and the two entries that "fixed" this are why it is
           spelled out. Ezra, 23 Aug: *"I said this ages ago but you still cant drag stuff on top of the
           add layer it just teleports it back under"*.
           v10.05 decided that landing ON the add row means the boundary BELOW it, and v10.82 made the
           gap agree with that so the preview stopped lying. Both were sound repairs of what they were
           looking at — and together they made the position he is asking for UNREACHABLE. Measured with
           `tests/_adddrop.html` at the add row's own slot: slots 2 and 3 both landed "before L2", so
           there was no way to put a layer above the marker at all.
           **The premise both entries shared was wrong: it is not six gap positions mapping to five
           boundaries.** The add row is itself movable (`FM.addAt`), so the sixth position is real — it
           is expressed by the ADD ROW moving down, not by the layer order changing. Both positions
           insert the layer in the same place; what differs is which side of it the marker ends up on.
           So the gap now opens where the finger is, and a drop on the add row carries the marker below
           the block. `FM.dragAddAt` right below has ALREADY been reporting exactly this to the add
           switch since queue 438 — the switch leaned as if the layer went above while the drop put it
           below, so this also settles a disagreement that was already on screen. */
        const addIdx = statics.findIndex(sr => sr.isAdd);
        const onAdd = (addIdx >= 0 && g === addIdx);
        const ge = g;                              // the gap opens where he is aiming (queue 480)
        // the add row is not a layer, so the LAYER still lands past it; only the marker differs
        const tIdx = onAdd ? g + 1 : g;
        dropBeforeId = statics[tIdx] ? statics[tIdx].id : bottomBefore;
        dropAddAt = null;                                                  // set below, from the SAME number the switch shows
        /* Seam (queue 449): what the gesture ACTUALLY resolved, straight from the code that resolved it.
           A probe inferring the gap from row TRANSFORMS read the top of the list as disagreeing by one
           slot, and could not tell a real off-by-one from its own reading — near the top the block's
           soft clamp can put the gap at 0 while the row it would push is already at rest, so there is
           nothing to see and the probe picks the next row down. It was the probe: with these numbers
           reported, all six slots agree. Kept because the next gesture question will want it.
           BEHIND A FLAG, because this runs on every pointermove of a drag: unset it costs one property
           read, and building the object and mapping `statics` per frame in the gesture path #387 is
           about would be exactly the wrong place to spend. */
        if (FM._dragDebug) {
          FM._dragGap = { g: g, ge: ge, addIdx: addIdx, before: dropBeforeId,
                          statics: statics.map(sr => sr.isAdd ? '[ADD]' : sr.id) };
        }
        /* THE SWITCH FOLLOWS THE DRAG, NOT THE DROP (queue 438). Ezra: "The switch doesn't update live
           when dragging layers or the main create layer. Make it update as ur dragging."
           He is right and the reason is structural: the switch reads `FM.addAt`, and a reorder is
           DEFERRED — `reorderActive` holds off every rebuild and the real `moveLayers` does not run
           until the drop — so `addAt` cannot change while your finger is down. Meanwhile the add row is
           one of the `statics` above and is visibly sliding, so the row moved and the control that
           reports where it is did not.
           `addAt` itself must NOT be written here: the drag can still be cancelled, and a half-applied
           index would survive it. So the live value is published beside `FM.dragLayerId` — same
           lifetime, same reason, cleared by the same line — and the switch prefers it while it exists.
           The arithmetic: `baseAbove` gives how many LAYERS sit above the marker once the block is
           lifted out — NOT its index among statics, which is only the same number when every layer has
           a row on screen (see acquire). If the block has opened its gap at or above the marker it ends
           up above it too, so the marker's layer index rises by the block's size. */
        /* …and the DROP now applies that same number (queue 521, second half). It used to be written
           only when the finger landed ON the add row, so every other gap left `FM.addAt` alone — which
           is why dropping into the gap directly BELOW the line put the layer above the marker: the
           order was right and the marker never moved to match. MEASURED before the fix: the live
           switch already read 1 while the drop left it at 2, so the preview and the result had been
           disagreeing on screen the whole time. One number, computed once, shown live and applied at
           the drop. A drag that does not cross the marker computes the value it already has, so
           `applyDrop`'s `!== FM.addAt` guard keeps it a no-op — the marker only moves when the block
           actually crosses it. */
        /* ⚠️ AND WHEN THERE IS NO ADD ROW ON SCREEN, COMPUTE IT ANYWAY — queue 865, his THIRD report.
           Ezra: "the switch still doesn't update live when you are moving around layers", after #416
           and #570 both shipped as fixed. Both really did fix it, and the ≡ reorder and the add-row
           grip are both measured live and correct at 380px today (0.5 → 0.25 exactly as the layer
           crosses the marker). What neither covered is the state where the add row is NOT DRAWN AT ALL.
           `addRowWanted()` is `!liveGroupCtx()`, so INSIDE EDIT GROUP there is no `.tl-addrow` — while
           the reorder handles are still built (they only depend on `!soloId`). So you can reorder, and
           `statics.findIndex(isAdd)` is −1, and `dropAddAt` was set to NULL for the whole gesture.
           `addSwitchProportion` then falls back to `FM.addAt`, which CANNOT change during a deferred
           reorder — so the switch shows one stale number from pointerdown to pointerup, and `applyDrop`
           skips the marker too, leaving it stale AFTER the drop as well. MEASURED, 380px, touch, four
           layers, marker at 2: with the add row removed the switch sat at 0.5 for all eight samples of
           the drag while the layer order genuinely changed underneath it. That is his bug exactly.
           🔑 THE MARKER EXISTS EVEN WHEN ITS ROW DOES NOT. `FM.addAt` is a number of layers, not a
           DOM node, so it can be carried through the reorder arithmetically: the marker should stay
           between the same two NON-DRAGGED layers it is between now. `k` is how many non-dragged layers
           are above it today; `baseAbove(g)` is where the block will be inserted among those same
           non-dragged layers; and if the block lands at or above `k` the marker gains the whole block.
           That is the identical shape as the add-row formula, expressed in `restOrder` space instead of
           in `statics` space — which is why the test below can demand the two AGREE whenever both are
           available, rather than trusting that I got a second copy of the rule right. */
        const ai = statics.findIndex(sr => sr.isAdd);
        if (ai >= 0) {
          dropAddAt = baseAbove(ai) + (g <= ai ? dragged.length : 0);
        } else {
          const at = (FM.clampAddAt ? FM.clampAddAt() : (FM.addAt | 0));
          let k = 0;
          for (let i2 = 0; i2 < at && i2 < FM.scene.layers.length; i2++) if (!groupSet[FM.scene.layers[i2].id]) k++;
          const ins = baseAbove(g);
          dropAddAt = k + (ins <= k ? dragged.length : 0);
        }
        FM._dragAddAtFromRow = ai >= 0;   // for the suite: which of the two branches produced this number
        FM.dragAddAt = dropAddAt;
        /* THE HELD BLOCK'S OWN LEVEL (queue 924), read off the DROP TARGET itself — `moveLayers(groupIds, dropBeforeId)`
           puts the block's top exactly where `dropBeforeId` sits among the layers that are not moving, and at the end
           when there is none. So the switch and the drop are one number and cannot disagree. It was first computed as
           `baseAbove(g) + pi`, and the review found three places that number was not where the layer lands: inside
           Edit Group the bottom slot is the bottom of the GROUP (`bottomBefore`), not of the project; `pi` counts rows
           on screen while the block can carry members that have none; and a group reported its own row, not its block.
           It steps a slot at a time, which is what he picked in #570 ("stepped"). */
        if (dropBeforeId !== undefined) {
          const land = dropBeforeId === null ? -1 : restOrder.indexOf(dropBeforeId);
          FM.dragLayerAt = land >= 0 ? land : restOrder.length;
        }
        if (FM.syncAddSwitch) FM.syncAddSwitch();
        if (g !== lastGap) {
          lastGap = g;
          try { if (navigator.vibrate) navigator.vibrate(5); } catch (_) {}   // tick on Android; iOS ignores
          /* …and repaint the CANVAS in the order this drop would produce (queue 502). Only when the gap
             actually changes, not on every pointermove: the picture can only differ when the insertion
             point does, and a re-render per frame of a drag is exactly the cost #387 is about.
             View-only — see FM.renderScene. The real reorder still happens once, at the drop. */
          const ins = baseAbove(g);
          const order = restOrder.slice(0, ins).concat(dragged.map(d => d.id), restOrder.slice(ins));
          FM._dragOrderIds = order.length === FM.scene.layers.length ? order : null;
          if (FM.requestRender) FM.requestRender();
        }
        dragged.forEach((d, k) => { d.el.style.transform = 'translateY(' + (blockTop + k * slotH - d.top) + 'px)'; });
        statics.forEach((s, j) => {
          const target = gapTops[j] + (j >= ge ? blockH : 0);   // packed layout with the gap open at ge — the SAME number the drop uses (queue 443)
          const shift = target - s.top;
          s.el.style.transform = shift ? ('translateY(' + shift + 'px)') : '';
        });
      }
      function autoScroll(now) {
        /* ⚠️ `!reorderActive` IS THE LOOP'S WAY TO DIE WHEN THE GESTURE IS RECOVERED RATHER THAN RELEASED
         * (queue 838). `moved` never goes back to false, so a recovery — a lost pointer, an app switch, a
         * notification, the Android address bar — cleared the drag at recoverStuckGesture (which sets
         * reorderActive = false) and left THIS loop asking for frames for ever: it went on pinning the
         * scroll, re-publishing FM._dragOrderIds and FM.dragAddAt through layout(), calling for a render,
         * and buzzing the phone on every gap change, against a drag nobody is holding. The two sibling
         * loops already die this way (`if (!clipMove)`), and cleanup() clears the same flag on a normal
         * drop, so the ordinary path is unchanged. */
        autoRAF = 0; if (!moved || !reorderActive) return;
        const vr = timelineEl.getBoundingClientRect(), y = lastEv.clientY;
        let dir = 0, depth = 0;
        if (y < vr.top + EDGE) { dir = -1; depth = (vr.top + EDGE - y) / EDGE; }
        else if (y > vr.bottom - EDGE) { dir = 1; depth = (y - (vr.bottom - EDGE)) / EDGE; }
        if (!dir) { lastT = 0; scrollAcc = 0; return; }   // finger left the edge zone → stop (move() re-arms it)
        // TIME-based, EASED, capped: gentle creep right at the edge, quicker only as you push deeper in — and
        // the same real speed on 60Hz and 120Hz screens (was 15px/FRAME ≈ 900–1800px/s and impossible to control).
        depth = Math.min(1, depth); depth *= depth;                       // ease-in
        const t = now || performance.now();
        const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;    // seconds this frame (clamped for stalls)
        lastT = t;
        scrollAcc += dir * 520 * depth * dt;                             // 520 px/SECOND top speed
        const step = Math.trunc(scrollAcc);                              // apply whole px, keep the sub-px remainder
        if (step) {
          scrollAcc -= step;
          const b = timelineEl.scrollTop; timelineEl.scrollTop = b + step;
          if (timelineEl.scrollTop !== b) layout();
        }
        autoRAF = requestAnimationFrame(autoScroll);
      }
      const move = (ev) => {
        lastEv = ev;
        if (!moved && Math.abs(ev.clientY - startY) < 4) return;
        if (!moved) { moved = true; acquire(); }
        layout();
        const vr = timelineEl.getBoundingClientRect();
        if ((ev.clientY < vr.top + EDGE || ev.clientY > vr.bottom - EDGE) && !autoRAF) { lastT = 0; autoRAF = requestAnimationFrame(autoScroll); }
      };
      const unlisten = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', abort); if (autoRAF) cancelAnimationFrame(autoRAF); };
      const cleanup = () => {
        reorderActive = false;
        /* The order preview is view-only and must not outlive the gesture (queue 502) — cleared HERE,
           which every ending runs through: the drop, a cancel, and a browser-stolen pointer alike.
           ⚠️ CLEARING THE OVERRIDE IS NOT THE SAME AS UNDOING IT (25 Aug, found while fixing 521).
           The canvas keeps whatever was last painted, so a drag that ends without reordering — a
           cancel, a pointer the browser steals — left the picture showing the order you ALMOST dropped
           into, with nothing to correct it until something else happened to repaint. The variable was
           tidy and the screen was wrong. So ask for a frame on the way out. */
        const hadPreview = !!FM._dragOrderIds;
        FM._dragOrderIds = null;
        if (hadPreview && FM.requestRender) FM.requestRender();
        FM.dragLayerId = null;                                  // the switch goes back to its own colour (queue 416)
        FM.dragAddAt = null;                                    // …and back to the real index (queue 438)
        FM.dragLayerAt = null; FM.dragLayerIds = null; FM.dragLayerSpan = null;   // …and to the add row's level, not the layer's (queue 924)
        abandonActiveReorder = null;
        if (FM.syncAddSwitch) FM.syncAddSwitch();
        // clear via a fresh query too — a mid-drag rebuild can leave our stored refs detached
        // `.tl-addrow` too — it is a slot in the model now (queue 357), so it also carries row-part and
        // an inline transform, and clearing only the track rows would strand the add row where the drag
        // left it for the rest of the session.
        [].slice.call(tracksEl.querySelectorAll('.track-row, .tl-addrow')).forEach(r => { r.classList.remove('row-dragging', 'row-moving', 'row-part'); r.style.transform = ''; });
        if (rebuildPending) FM.timeline.rebuild();   // flush anything deferred while we held the DOM
      };
      const up = () => {
        unlisten();
        // SETTLE: glide the lifted block into its slot (the .row-part 150ms transition) before the
        // DOM reorders underneath — dropping used to teleport everything into place. (iOS feel)
        if (moved && dragged.length && dragged[0].el.isConnected) {
          const g = Math.max(0, lastGap);
          const targetTop = gapTops[Math.min(g, gapTops.length - 1)];   // the open gap's top, in the same content coords as layout()
          dragged.forEach((d, k) => {
            d.el.classList.add('row-part');        // row-part's transition outranks row-dragging's none
            d.el.style.transform = 'translateY(' + (targetTop + k * slotH - d.top) + 'px)';
          });
          setTimeout(() => { cleanup(); applyDrop(); }, 160);
          return;
        }
        cleanup();
        if (moved) applyDrop();
      };
      /* The marker's position is separate state from the layer order, and this is the whole of queue
         480's "it teleports it back under": dropping the row that is ALREADY directly below the marker
         onto it leaves the layer order identical, `FM.moveLayers` returns early on an unchanged order
         by design, and the row springs back having changed nothing. The only thing that should move in
         that case is the marker. So it is applied separately, and a marker-only change rebuilds on its
         own — no history entry, because `FM.addAt` is view state and not part of the scene document. */
      const applyDrop = () => {
        const wantAdd = (dropAddAt != null && dropAddAt !== FM.addAt) ? dropAddAt : null;
        if (wantAdd != null) { FM.addAt = wantAdd; if (FM.clampAddAt) FM.clampAddAt(); }
        const before = FM.scene.layers.slice();
        if (dropBeforeId !== undefined && FM.moveLayers) FM.moveLayers(groupIds, dropBeforeId);
        const orderChanged = FM.scene.layers.some((l, i) => l !== before[i]);
        if (wantAdd != null && !orderChanged) {
          if (FM.syncAddSwitch) FM.syncAddSwitch();
          if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
        }
      };
      const abort = () => { unlisten(); cleanup(); };   // pointercancel (browser stole the gesture) = never apply the move
      /* A THROW IS A DROP (queue 924 review). Pressing the switch while holding a layer throws the block to the far end;
         the gesture then has to END, or its own release re-applies the finger's slot and puts the layer straight back —
         and until then the rows, the canvas preview and the knob all describe the finger, not the throw. */
      /* …and it FORGETS THIS FINGER (queue 924 review, caught by the suite's leaked-gesture check with a real touch): the
         throw rebuilds the rows, the ≡ handle holding the touch leaves the document, and a touch's later events belong to
         the element it started on — so the lift is delivered to a detached node and never reaches window's release
         listener. The gesture is over by our own hand; the pointer must stop vouching for a finger that is still "down". */
      const pid = e.pointerId;
      abandonActiveReorder = () => { heldPointers.delete(pid); pointers.delete(pid); abort(); };   // both trackers: the held-pointer map AND the pinch tracker
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', abort);
    });
    return h;
  }

  function buildLane(layer) {
    const pps = pxPerSec();
    const lane = document.createElement('div');
    lane.className = 'track-lane';

    const clip = document.createElement('div');
    // A hidden layer used to look EXACTLY like a visible one on the timeline — the only tell was the
    // struck-through eye way over in the track head, which you don't look at while you're wondering
    // why nothing is rendering. Ezra: "when you make a clip hidden it darkens the layer on the
    // timeline so you dont get confused and miss why its hidden."
    clip.className = 'clip' + (isSelected(layer.id) ? ' sel' : '') + (layer.reversed ? ' reversed' : '') + (layer.type === 'group' ? ' group-bar' : '') + (layer.visible === false ? ' clip-hidden' : '');
    clip.style.left = (PAD + layer.start * pps) + 'px';
    clip.style.width = Math.max(8, layer.duration * pps) + 'px';
    // A clip colour that was CHOSEN (clipColorSet) beats the shape's fill — it was set deliberately.
    // Every other clipColor is just the next entry off the spawn palette, so the fill wins over it.
    const col = clipColorOf(layer);
    /* queue 679 option C, his pick. The horizontal colour arc goes UNDER the existing vertical shade,
       which is kept at low alpha so a clip still reads as a raised bar rather than a flat swatch — the
       shading is what gives the timeline its depth, and dropping it for the gradient would trade one
       thing he likes for another. The dark fade behind the NAME is CSS (.clip-name's own ground): the
       name already sits on the lowest-contrast surface in the editor, and putting it on a moving one
       without that would make a measured problem worse. */
    const stops = clipColorStops(layer);
    if (stops) {
      clip.classList.add('clip-kfcolor');
      clip.style.background =
        'linear-gradient(180deg, rgba(255,255,255,.10), rgba(0,0,0,.20)), ' +
        'linear-gradient(90deg, ' + stops.map(x => x.col + ' ' + x.pct.toFixed(2) + '%').join(', ') + ')';
    } else {
      clip.style.background = 'linear-gradient(180deg, ' + shade(col, 8) + ', ' + shade(col, -20) + ')';
    }
    clip.style.borderColor = shade(col, 24);
    clip.dataset.id = layer.id;

    // Each clip shows its NAME on the bar (the track-head becomes eye-only in the overview).
    // Hidden on the SELECTED clip (its name lives in the edit pill + it shows the ‹ › grip caps).
    const clabel = document.createElement('span');
    clabel.className = 'clip-label';
    clabel.textContent = layer.name;
    // Ink is chosen per clip, not fixed white — that is what lets the bar above carry a genuinely
    // bright colour instead of being darkened until a white label survives on it.
    /* ⚠️ ON A KEYFRAMED-COLOUR BAR THE INK CANNOT BE CHOSEN FROM ONE COLOUR (queue 679 + 674).
     * `labelInkFor` picks light or dark ink by measuring the clip's SINGLE colour — which is right for
     * a flat bar and meaningless for a gradient, because the colour under the label is only one point
     * of an arc that may run from near-black to near-white. Picking from the start colour would make
     * the label unreadable the moment the arc goes the other way.
     * Option C's whole point is that the label gets a FIXED ground of its own — the dark fade behind
     * it — so the honest answer is a fixed light ink to match that ground, not a measurement of a
     * colour the text is not sitting on. #674 already records this ink-choice as the only measured
     * contrast failure in the editor (1.10:1); this stops the gradient making a known problem worse. */
    /* …AND OVER A FILMSTRIP THE INK IS NEVER CHOSEN FROM THE BAR COLOUR (queue 674). A video or image clip's
       label sits on its FRAMES, not on the bar: the bar colour only shows at the ends. labelInkFor(col) picked
       a dark ink for a light bar and drew it over dark frames — the QA pass measured that at 1.10:1, the one
       contrast failure in the editor — while `.clip-label`'s own rule (white with a shadow) was written for
       exactly this ground and was being overridden by the very line below. Tinted ink stays for solid bars. */
    let ink = stops ? INK_LIGHT : labelInkFor(col);   // (test 679 pins this exact expression: a gradient never measures one colour)
    const onPicture = (layer.type === 'video' || layer.type === 'image') && !layer.audioOnly;
    if (onPicture) ink = INK_LIGHT;   // queue 674: over frames, always the white-on-shadow the CSS rule was written for
    clabel.style.color = ink.color;
    clabel.style.textShadow = ink.shadow;
    clip.appendChild(clabel);
    const rampSpeed = FM.isAnimated(layer.speed);   // animated speed is an OBJECT — never do arithmetic on it raw
    if (rampSpeed || (layer.speed && Math.abs(layer.speed - 1) > 1e-3)) {
      /* #1380 (7 and 8): THE SPEED SITS AFTER THE NAME. It was pinned to the clip's top right corner, so on a short piece it lay over the name,
         and on a clip whose end is out of view it lay under the ≡. It is in the name's own row now, which updatePlayhead already ends before
         the ≡. In a row too short for both the name wins and the badge is not seen (styles.css, .clip-label.has-speed). */
      const words = document.createElement('span');
      words.className = 'clip-words';
      words.textContent = layer.name;
      clabel.textContent = '';
      clabel.classList.add('has-speed');
      clabel.appendChild(words);
      const sb = document.createElement('span');
      sb.className = 'clip-speed';
      /* #1255 (no emoji as an icon): a speed ramp's badge wore the lightning emoji; it is the drawn ramp now (a curve between two
         speeds, the logger's board) and the word. A fixed string; a flat speed stays plain text. */
      if (rampSpeed) sb.innerHTML = '<svg class="clip-speed-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 18H7c4.5 0 5.5-12 10-12h3.5"/><circle cx="7" cy="18" r="1.7" fill="currentColor" stroke="none"/><circle cx="17" cy="6" r="1.7" fill="currentColor" stroke="none"/></svg>ramp';
      else sb.textContent = (Number.isInteger(layer.speed) ? layer.speed : +layer.speed.toFixed(2)) + '×';
      clabel.appendChild(sb);
    }
    if (layer.type === 'video') {
      const m = FM.media.get(layer.id);
      // trimmed-source indicator: a striped edge where there's more source beyond the trim
      if (m && isFinite(m.duration)) {
        const srcSpan = rampSpeed ? FM.layerSourceAdvance(layer, layer.duration) : layer.duration * FM.speedAt(layer, layer.start);   // speedAt for the static case (queue 451)
        if (layer.trimStart > 0.03) clip.appendChild(Object.assign(document.createElement('div'), { className: 'clip-trim l' }));
        if (layer.trimStart + srcSpan < m.duration - 0.05) clip.appendChild(Object.assign(document.createElement('div'), { className: 'clip-trim r' }));
      }
    }
    // Video + image clips show a FILMSTRIP of frames on the bar (distinct frames for video; the
    // photo, tiled, for an image). Built lazily + cached on the media record (m.stripFrames).
    /* #508: drawn here, and drawn again alone when its pictures or its sound's shape have come (barsCome): `bar` is what stands in the clip for them, a mark in its place until then */
    let bar = null;
    const show = el => { if (bar && bar.parentNode === clip) bar.replaceWith(el); else clip.appendChild(el); bar = el; };
    clip._paintBar = () => {
    if (layer.type === 'video' || layer.type === 'image') {
      const m = FM.media.get(layer.id);
      if (m && m.el) {
        /* `audioOnly` is set by FM.extractAudio (queue 70): the twin is a copy of a video layer, so it
           HAS a picture and was drawn a filmstrip — a strip of invisible frames identical to the clip
           it came from. Marking it audio routes it down the waveform path below, which already handles
           trim, speed and reverse; it was only ever unreachable for a layer that had a picture. */
        const hasPicture = !layer.audioOnly && (layer.type === 'image' || (m.width > 0 && m.height > 0));
        // Cap the backing width: duration*pps is unbounded (long clip × deep zoom) and a canvas wider
        // than ~16384px renders BLANK on iOS Safari. CSS keeps the clip full-width; only the off-screen
        // backing buffer is capped (slightly lower-res at extreme zoom, but actually visible). (#9)
        const stripW = Math.min(8192, Math.max(2, Math.round(Math.max(8, layer.duration * pps))));
        if (hasPicture) {
          // CACHE the rendered strip (module map, keyed by LAYER id — layers can share one media
          // record, so caching on the record would let clips steal each other's canvas). rebuild fires
          // on every tap/selection/keyframe edit, and re-allocating + re-blitting a ~1MB canvas per
          // video clip each time is what churns iOS Safari's canvas memory. During a pinch reuse the
          // cached strip at ANY width (CSS stretches it; the pinch-end rebuild re-crisps it).
          /* mediaRev IS IN THE KEY BECAUSE NOTHING ELSE IN IT CHANGES ON A REPLACE (#686). stripCache is
             keyed by layer.id, and "Replace media…" deliberately swaps the file UNDER THE SAME LAYER,
             so the id is the one thing guaranteed not to move. Every other part of this key is
             geometry: on an image→image swap the width, the trim and the duration are all untouched
             (the duration re-clamp below only runs for a video), and an image always yields exactly
             ONE strip frame — so the key was byte-identical before and after and the OLD canvas was
             handed straight back. The canvas updated, the bar did not, every single time.
             layer.mediaRev was already being incremented on every replace — it exists so the swap
             lands in the undo history — and it is the only value in scope that actually tracks WHICH
             FILE this is. Being part of the layer's saved state, it also means undo puts the old
             strip back rather than leaving the new one behind. */
          const sKey = stripW + '|' + (layer.trimStart || 0) + '|' + layer.duration + '|' + (m.stripFrames ? m.stripFrames.length : -1) + '|' + ((m.rev != null ? m.rev : layer.mediaRev) || 0);   // #1112: the revision of the record the frames came from. After an Undo of a replace the layer is back at the old one while the new file is still in its place for a moment, and that moment's strip was kept under the old file's key
          const hit = stripCache.get(layer.id);
          let strip = (hit && (hit.key === sKey || pinch)) ? hit.canvas : null;
          if (!strip) {
            strip = document.createElement('canvas');
            strip.className = 'clip-filmstrip';
            strip.width = stripW; strip.height = 32;
            if (m.stripFrames && m.stripFrames.length) {
              drawFilmstrip(strip, m.stripFrames, m);
              stripCache.set(layer.id, { key: sKey, canvas: strip });   // bounded by sweepStripCache (#860), not by count
            } else if (m.stripFrames === undefined && !m._stripPending && !FM.playing && FM.buildClipStrip) {
              m._stripPending = true;   // build ONCE; m.stripFrames is then set (even to []) so this never re-fires
              FM.buildClipStrip(m, 8).then(() => { m._stripPending = false; barsCome(m); });
            }
          }
          show(strip);
        } else if (m.file) {
          // a video with NO picture (used purely for audio) → waveform, not a black filmstrip
          if (m.waveform && m.waveform.length) {
            const wSpan = rampSpeed ? FM.layerSourceAdvance(layer, layer.duration) : layer.duration * (layer.speed || 1);
            const win = waveWindow(m, layer, wSpan);
            // The width the canvas is SHOWN at. Above ~129 s at zoom 1 this runs away from stripW,
            // which is clamped to 8192, and that ratio is what inflates every gap the strip draws.
            const wCssW = Math.max(8, layer.duration * pps);
            // The key has to name everything the picture depends on. It used to be width + peak
            // COUNT, which never mentions the peak VALUES: a rebuild after the peaks changed handed
            // back the stale canvas, and because stripW saturates at 8192 the key also stopped
            // changing across a wide band of zooms, so long clips got STRETCHED instead of redrawn.
            // m.waveformV is bumped by getWaveform on every (re)compute; the window terms cover trim,
            // speed and reverse, which the strip now honours.
            const wKey = 'w' + stripW + '|' + Math.round(wCssW) + '|' + m.waveform.length + '|' + (m.waveformV || 0)
              + '|' + win.a.toFixed(6) + '|' + win.b.toFixed(6) + '|' + (win.reversed ? 'r' : 'f');
            const whit = stripCache.get('w' + layer.id);
            let wc = (whit && (whit.key === wKey || pinch)) ? whit.canvas : null;
            if (!wc) {
              wc = document.createElement('canvas');
              wc.className = 'clip-wave';
              wc.width = stripW; wc.height = 32;
              drawWaveform(wc, m.waveform, win, wCssW);
              stripCache.set('w' + layer.id, { key: wKey, canvas: wc });   // bounded by sweepStripCache (#860)
            }
            show(wc);
          } else {
            show(document.createComment('its sound'));
            if (!m._wfPending && !m.waveform) FM.getWaveform(m).then(() => { barsCome(m); });
          }
        }
      }
    }
    };
    clip._paintBar();
    clip.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.button !== 0) return;
      if (pinch) return;   // a pinch already owns both fingers — its second finger must not spawn a clipTap that later "taps" a random clip
      if (e.shiftKey || e.metaKey || e.ctrlKey) { FM.toggleSelect(layer.id); return; }   // multi-select, no drag
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      if (isTouch) {
        // Model: touch-down does NOT select. A clean tap selects (pointerup); a horizontal drag
        // scrubs the playhead; an already-selected clip can be press-held to move it in time.
        clipTap = { layer: layer, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, downTime: timeFromX(e.clientX), baseTime: FM.time, moved: false, holdTimer: null, lastMoveAt: performance.now(), startScrollTop: timelineEl ? timelineEl.scrollTop : 0, axis: null, caught: caughtGlide(e),   // caught: queue 690
          onPart: !!(e.target && e.target.closest && e.target.closest('.clip-grip, .cap-cue')),   // #1388 (2): a trim grip's or a caption's own tap never opens the card
          wasPlaying: !!FM.playing || pausedByPress === e.pointerId };   // #1388 (2), its review: a tap that stops playback only stops it (#timeline's capture-phase pointerdown has paused already and noted the finger)
        // ANY unlocked clip, selected or not. Ezra: "On mobile you can only drag clips on the timeline
        // if you have them selected, you should be able to drag clips by holding down on them without
        // selecting." Requiring a prior selection made moving a clip a two-gesture job — tap it, wait
        // for the sheet, then press-hold — when the hold alone is unambiguous.
        /* queue 921 S7 (§16.3): a Viewer's or Commenter's clips are locked clips — the tap still selects and the
           finger still scrubs, but a hold never picks one up. A courtesy; the host refuses the move anyway. */
        if (!layer.locked && !roNow()) {
          // Press-and-HOLD (finger settled) on a clip grabs it to move in time. But a finger
          // that is still travelling is a SCRUB, not a hold — a slow "drag the line over the clips to
          // find a spot" gesture emits continuous pointermoves and may cover <8px in the first 350ms.
          // So only convert to a clip move once the finger has gone still for ~150ms; otherwise leave
          // clipTap intact and let it scrub. (Fixes the phone fixed-centre playhead "moves over clips".)
          const armHold = () => {
            clipTap.holdTimer = setTimeout(() => {
              // clipTap.layer check: a pinch once orphaned this timer, and a fast follow-up tap on a
              // DIFFERENT clip then made the stale closure grab the wrong layer. Never fire cross-clip.
              if (!clipTap || clipTap.moved || clipTap.layer !== layer) return;
              if (performance.now() - clipTap.lastMoveAt > 150) {
                // carry the whole multi-selection, exactly like the desktop mouse path — a touch
                // hold-move on one selected clip must not silently break the others' relative sync
                // Grabbing a clip that was NOT selected selects it first, so what you are dragging is
                // visibly the thing you grabbed. Safe to rebuild here: the pointer capture lives on
                // innerEl, which survives a rebuild, not on the clip element which does not.
                /* Ezra, twice: "I still need it so I can drag clips on the timeline without it opening
                   up the editing panel." The select below is deliberate — you must SEE which clip you
                   grabbed — but on a phone the inspector sheet is DERIVED from the selection
                   (js/mobile.js syncSheet), so showing the grab also threw the panel over the timeline
                   you were dragging on. Grabbing STAMPS THE LAYER ID here, and the sheet
                   leaves that one selection alone.
                   Two earlier shapes of this were caught by the suite and are worth recording. A
                   "drag in progress" predicate polled the live drag state, and a clip drag can end by a
                   path that leaves that state set — the sheet then never opened again all session. A
                   bare boolean one-shot fared no better: syncSheet returns early when the viewport is
                   not a phone, so a flag set on desktop survived until some later phone-sized sync
                   consumed it and suppressed an unrelated panel. Stamping the LAYER ID bounds the
                   blast radius to the one selection it was meant for, and any other selection clears
                   it on sight. */
                FM._sheetSuppressFor = layer.id;
                /* A GRAB NO LONGER SELECTS. Third time on this one, and the earlier compromise is now
                 * overruled by the person using it — Ezra: "Dragging a clip still selects it, I want to
                 * be able to drag layers without selecting them, right now it just selects it but
                 * doesn't show the ui." The old reasoning (kept below in the sheet-suppress note) was
                 * that you must be able to SEE which clip you grabbed, so it selected and then hid the
                 * phone sheet. That produced the exact half-state he is describing: the layer IS
                 * selected, the panel is not up, and nothing on screen tells you which of the two you
                 * are in. The clip visibly moving under the finger is feedback enough; a selection is
                 * a mode, and a drag should not silently change your mode. Tapping still selects — see
                 * the pointerup handler, which is where selection now happens for taps on both phone
                 * and desktop. */
                let group = [];
                const selIds = FM.selectionIds ? FM.selectionIds() : [];
                if (selIds.length > 1 && selIds.indexOf(layer.id) >= 0) {
                  /* queue 823: LOCKED CLIPS DO NOT COME ALONG. The mouse path a few lines down refuses a
                     locked layer outright ("locked: selectable, never movable"), but this touch path built
                     the co-drag list straight from the selection — so on the phone a locked clip inside a
                     multi-selection moved with the rest and stayed moved. */
                  group = selIds.filter(id => id !== layer.id).map(id => { const l = FM.layerById(FM.scene, id); return l && !l.locked ? { layer: l, origStart: l.start } : null; }).filter(Boolean);
                }
                touchGesture();   // queue 541: a gesture that never gets stamped looks stale to rebuild() the instant it starts
                clipMove = { pid: clipTap.pointerId, layer: layer, startX: clipTap.startX, origStart: layer.start, origProjDur: (FM.scene.project.duration || 0), moved: false, downTime: clipTap.downTime, group: group, sup: snappedTargetsOf(layer) };
                /* Ezra, twice: "I still need it so I can drag clips on the timeline without it opening
                   up the editing panel." The selectLayer above is deliberate — you must be able to SEE
                   which clip you grabbed — but on a phone the inspector sheet is DERIVED from the
                   selection (js/mobile.js syncSheet), so selecting to show the grab also threw the
                   panel up over the timeline you were dragging on. This flag says "a clip drag owns
                   the screen"; the sheet consults it and stays down. Cleared on pointerup/cancel. */
                clipTap = null;
                clip.classList.add('clip-lifted');   // #1075: the tell an iPhone can see
                if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) {} }
              } else {
                armHold();   // finger still moving → keep waiting for it to settle
              }
            }, 350);
          };
          armHold();
        } else if (!roNow()) lockedPull(layer, e);
        try { innerEl.setPointerCapture(e.pointerId); } catch (_) {}   // a released/synthetic pointerId throws NotFoundError; every other call site in this app already guards
        if (FM.playing) FM.pause();
        return;
      }
      // --- desktop (mouse): select immediately + set up clip-move (unchanged) ---
      const selIds = FM.selectionIds ? FM.selectionIds() : [];
      let group = [];
      if (selIds.length > 1 && selIds.indexOf(layer.id) >= 0) {
        // dragging part of a multi-selection → keep the set, make this clip primary, move them together
        if (FM.scene.selectedId !== layer.id) { FM.scene.selectedId = layer.id; if (FM.inspector) FM.inspector.refresh(); FM.timeline.rebuild(); }
        group = selIds.filter(id => id !== layer.id).map(id => { const l = FM.layerById(FM.scene, id); return l && !l.locked ? { layer: l, origStart: l.start } : null; }).filter(Boolean);   // queue 823: …and the mouse path skips them in the co-drag too
      }
      // else: NOT selected here any more. A mouse press that turns into a drag must not change the
      // selection; a press that turns out to be a plain click selects on release, below.
      if (layer.locked && !roNow()) lockedPull(layer, e);
      if (layer.locked || roNow()) { FM.selectLayer(layer.id); return; }   // locked: selectable, never movable — so there is no drag to wait for (queue 921 S7: a Viewer's clips too)
      touchGesture();   // queue 541: a gesture that never gets stamped looks stale to rebuild() the instant it starts
      clipMove = { pid: e.pointerId, layer: layer, startX: e.clientX, origStart: layer.start, origProjDur: (FM.scene.project.duration || 0), moved: false, downTime: timeFromX(e.clientX), group: group.filter(g => !g.layer.locked), sup: snappedTargetsOf(layer) };
      try { innerEl.setPointerCapture(e.pointerId); } catch (_) {}   // a released/synthetic pointerId throws NotFoundError; every other call site in this app already guards
      if (FM.playing) FM.pause();
    });
    clip.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); FM.selectLayer(layer.id); if (FM.contextMenu && FM.layerMenuItems) FM.contextMenu.show(e.clientX, e.clientY, FM.layerMenuItems(layer)); });
    clip.addEventListener('dblclick', (e) => { e.stopPropagation(); FM.selectLayer(layer.id); if (FM.inspector && FM.inspector.openCategory) FM.inspector.openCategory('element'); });
    ['left', 'right'].forEach(edge => {
      const grip = document.createElement('div');
      grip.className = 'clip-grip ' + edge;
      grip.title = 'Trim ' + edge + ' edge';
      /* (No "re-mark armed on rebuild" here, and this note is so nobody adds one. rebuild() DEFERS while a
         trim is live — queue 541, `rebuildPending` — and the one path that proceeds, a gesture dead for
         STALE_MS, clears trimDrag as wreckage first. A rebuilt grip can never belong to a live trim, so the
         line was unreachable; it was added on 2 Sep for a "lost blue" that measurement then disproved.) */
      /* A TRIM MUST BE HELD BEFORE IT WILL DRAG (queue 336). Ezra: *"To extend out a clip you should have
         to hold down on the arrows first because currently accidentally touching for a second moves it
         but you should have to hold down for a second and to signify it can move now the colour of the
         arrow should change to the signature blue or sum"*.
         Retiming a clip is a destructive edit reachable by brushing a 13px target while scrolling, and
         nothing about the old behaviour distinguished a deliberate grab from a graze.
         TOUCH ONLY. A mouse-down on a 13px target is already deliberate — it cannot happen while
         scrolling — so forcing a desktop user to wait half a second would be an annoyance protecting
         against nothing. The guard exists for fingers, so it applies to fingers.
         The pointer is captured only ON ARMING. Capturing at pointerdown would swallow the swipe that a
         graze actually is, so brushing a grip mid-scroll would stop the scroll dead — trading a wrong
         trim for a stuck timeline.
         ⚠️ **300ms, NOT 550 — queue 577.** Ezra: *"The time to hold to extend a clip is too long, shorten
         it."* It was 550 to match the Add menu's long-press and the Presets card's hold, and matching
         them was the right instinct for a gesture nobody had complained about; he has now complained, so
         the feel he is actually holding wins over the consistency argument.
         **The hold is NOT what protects against a mis-trim — the MOVE is.** Any pointermove past the
         slop threshold calls `disarm()` and kills the timer outright, so a scroll cannot arm a trim at
         300ms any more than at 550: the finger is moving, and moving cancels. Shortening the timer
         trades none of that safety away, which is why this is one number and not a redesign.
         300ms is still comfortably longer than a tap (~80-120ms), so a quick touch cannot arm it either.
         ⚠️ **ONE PLACE.** The tests that wait "past the hold" are written against this value; if it
         changes again, change them with it. */
      const ARM_MS = 300;
      FM._trimArmMs = ARM_MS;   // seam: the suite reads the real number rather than hard-coding a copy
      let armTimer = null, armAt = null;
      let armWatch = null;   // the window-level watchers of the pending touch hold, so disarm() can drop them
      const unwatch = () => { if (!armWatch) return; if (armWatch.move) window.removeEventListener('pointermove', armWatch.move, true); window.removeEventListener('pointerup', armWatch.end, true); window.removeEventListener('pointercancel', armWatch.end, true); armWatch = null; };
      const disarm = () => { if (armTimer) { clearTimeout(armTimer); armTimer = null; } armAt = null; unwatch(); grip.classList.remove('armed'); };
      const beginTrim = (e) => {
        if (roNow()) return;   // queue 921 S7: no trim for a Viewer or Commenter
        try { grip.setPointerCapture(e.pointerId); } catch (_) {}   // keep the drag alive if the mouse leaves the window
        const m = FM.media.get(layer.id);
        // `caps` is the cue list AS IT WAS AT THE GRAB — every move recomputes from the original, the
        // same way `start`/`dur`/`trim` above do. Shifting the live list per move would compound.
        touchGesture();   // queue 541: a gesture that never gets stamped looks stale to rebuild() the instant it starts
        trimDrag = { pid: e.pointerId, fx0: (parseFloat(layer.fxTimeOffset) || 0), fxHad: Object.prototype.hasOwnProperty.call(layer, 'fxTimeOffset'), fxRaw: layer.fxTimeOffset, layer: layer, edge: edge, startX: e.clientX, lastX: e.clientX, _scrollFrames: 0, startScroll: timelineEl ? timelineEl.scrollLeft : 0, start: layer.start, dur: layer.duration, trim: layer.trimStart, srcDur: (m && m.duration) ? m.duration : Infinity, type: layer.type, sup: snappedTargetsOf(layer), caps: Array.isArray(layer.captions) ? layer.captions.map(c => ({ ...c })) : null };
        FM.selectLayer(layer.id);
        if (FM.playing) FM.pause();
      };
      grip.addEventListener('pointerdown', (e) => {
        const isTouch = (e.pointerType === 'touch' || e.pointerType === 'pen');
        /* ⚠️ TOUCH MUST NOT SEIZE THE GESTURE HERE — queue 699. This used to stopPropagation()
           unconditionally, which meant the CLIP's own pointerdown never ran and `clipTap` — the thing
           the window pointermove uses to scrub and to scroll — was never created. `#timeline` is
           touch-action:none, so the browser would not scroll it natively either. The result, MEASURED at
           380px: the ~13px grip at each end of every clip was a DEAD STRIP. An identical 60px swipe moved
           the playhead 1.28s -> 7.01s and the scroll 0 -> 440px from the clip body, and 0.00s / 0px from
           a grip. No trim, no scrub, no scroll — the gesture was simply swallowed.
           The comment below argues for exactly the opposite of what the code did: "brushing a grip
           mid-scroll would stop the scroll dead — trading a wrong trim for a stuck timeline."
           THE CAPTION CUE CHIPS ALREADY SOLVE THIS, and this is their model copied verbatim (#136,
           `startCue`/`beginCue`): the CLIP is the default owner, a finger has to SETTLE to take the
           grip, and the winner is decided by the CLOCK — 300ms here against the clip's own 350ms — not
           by a race or a stopPropagation. Their comment states the rule: "Move first and the clip
           scrubs." A mouse still seizes immediately; a desktop press on a 13px target is unambiguous and
           cannot happen mid-scroll, and desktop scrolling is the wheel, which none of this touches.
           ⚠️ AN EARLIER ATTEMPT AT THIS REPLAYED the original pointerdown onto the clip once the finger
           proved it was scrolling. It worked, and it was withdrawn: it MANUFACTURED gesture state
           outside the normal path and left `clipTap`/`clipMove` live after the gesture ended, which
           queue 577's hygiene check caught three times. Not taking the gesture in the first place adds
           no state at all — `clipTap` is created by the clip's own handler and cleared by the same
           window pointerup that clears it for every other row. */
        if (!isTouch) { e.stopPropagation(); e.preventDefault(); }
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (layer.locked && !isTouch) lockedPull(layer, e);   // a finger's press goes on to the clip, which answers for its grips
        if (layer.locked || pinch) return;   // locked: no trims; pinch fingers never start a trim
        /* Expressed as "guard FINGERS", not "exempt mice". Keyed the other way round it also caught
           every pointer whose type is unset — synthetic events, and anything a browser reports oddly —
           and silently put them behind a hold they can never satisfy. A trim that simply stops working
           for an input nobody thought about is a worse failure than the graze this guards against. */
        if (!isTouch) { beginTrim(e); return; }
        disarm();
        const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
        armAt = { x: x0, y: y0 };
        const at = { clientX: x0, pointerId: pid };   // the event object is recycled; the two fields it needs are not
        /* ⚠️ THE WATCHERS LIVE ON WINDOW, IN THE CAPTURE PHASE, FILTERED BY POINTER ID — not on the grip.
           This is the half of the cue-chip model the first version of this fix did NOT copy, and it is
           the half that matters. Because the clip's handler now runs, it calls
           `innerEl.setPointerCapture(pid)` and the browser RETARGETS every later event for that finger to
           #tl-inner. An element-level listener on the grip is then simply out of the path: it never sees
           the move, so the 8px slop check is dead — and worse, Chrome fires a boundary `pointerleave` on
           the grip at the instant capture transfers, and the old `pointerleave -> disarm` killed the hold
           the moment a real finger twitched. MEASURED with trusted CDP touch, 2 Sep: a 3px tremor during
           the hold left the grip un-armed and the gesture became a CLIP MOVE at 350ms — a destructive
           retime from a finger that was trying to trim. Synthetic PointerEvents cannot be captured
           (`setPointerCapture` throws for them, swallowed), so the suite and both hand probes measured a
           world with no capture in it and passed. Window + capture-phase + pointerId is what survives
           someone else capturing the pointer; `startCue` says exactly this in its own comment. */
        const move = (ev) => { if (ev.pointerId !== pid) return; if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) disarm(); };   // travelling → it was a scroll all along
        const end = (ev) => { if (ev.pointerId === pid) disarm(); };
        armWatch = { move, end };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', end, true);
        window.addEventListener('pointercancel', end, true);
        armTimer = setTimeout(() => {
          armTimer = null; unwatch();
          if (layer.locked || pinch) return;
          /* AN ORPHAN CAN NEVER TRIM. A rebuild() during the hold (a waveform arriving, a selection
             elsewhere) destroys this grip; the finger is now over a NEW element that never saw a
             pointerdown, and a trim started from here would retime a clip nobody is touching. Structural,
             not a hope: the check is on the element itself. (Found by the 2 Sep review of this change.) */
          if (!grip.isConnected) return;
          /* The clip's pending gesture has to be TORN DOWN, not left running — its own hold timer is
             50ms behind this one and would otherwise fire mid-trim and grab the clip as well. Lifted from
             `beginCue`. Guarded to THIS finger on THIS clip: an unguarded null here could swallow a fresh
             tap on a different clip, which is the same cross-clip fault the clip's own hold timer already
             guards against with `clipTap.layer !== layer`. */
          if (clipTap && clipTap.pointerId === pid && clipTap.layer === layer) { if (clipTap.holdTimer) clearTimeout(clipTap.holdTimer); clipTap = null; }
          grip.classList.add('armed');     // the colour change IS the signal that it is live now
          beginTrim(at);
          if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) {} }   // the cue chips do; same gesture, same tell
          /* Armed is a state of the FINGER, so it ends when the finger does. The move watcher is gone
             (a trim is supposed to travel), but the release still has to take the colour back — the old
             element-level pointerup did that, and queue 336's test holds it to it. Window-level for the
             same reason as above: by now #tl-inner or this grip has the pointer captured. */
          const released = (ev) => { if (ev.pointerId !== pid) return; unwatch(); grip.classList.remove('armed'); };
          armWatch = { move: null, end: released };
          window.addEventListener('pointerup', released, true);
          window.addEventListener('pointercancel', released, true);
        }, ARM_MS);
      });
      /* No element-level pointermove / pointerup / pointerleave watchers here any more — see the block
         above for why they were dead on a real finger and lethal on a twitching one. A MOUSE never arms
         (it trims at once), so it never needed them. */
      clip.appendChild(grip);
    });
    // SLIP: the clip keeps its exact place and length on the timeline — dragging the
    // ⇄ pill slides the MEDIA inside it. Shown on the selected video clip when the source has slack
    // beyond the visible span (nothing to slip otherwise).
    if (layer.id === FM.scene.selectedId && layer.type === 'video' && !layer.locked) {
      const m = FM.media.get(layer.id);
      const advTotal = FM.layerSourceAdvance ? FM.layerSourceAdvance(layer, layer.duration) : layer.duration * (FM.isAnimated(layer.speed) ? 1 : (layer.speed || 1));
      if (m && isFinite(m.duration) && m.duration - advTotal > 0.05) {
        const slip = document.createElement('div');
        slip.className = 'clip-slip';
        slip.title = 'Slip: slide the media inside the clip (position & length stay put)';
        slip.textContent = '⇄';
        { const d = FM.drawnIcon && FM.drawnIcon('swap'); if (d) { slip.textContent = ''; slip.appendChild(d); slip.setAttribute('data-em', 'swap'); } }   // #1255 EM2: the EM sheet's swap, drawn (the Full editor's timeline only)
        /* ⚠️ queue 822: ON A FINGER, SLIP HAS TO BE ARMED — IT CANNOT JUST TAKE THE TOUCH. This pill is
           absolutely centred on the clip, which on a 314px phone lane is exactly where a thumb lands to
           scrub. It used to stopPropagation + preventDefault and create the drag for EVERY pointer type,
           so the clip's own handler never ran and #timeline sets `touch-action: none` — meaning an
           ordinary sideways swipe across a selected video clip silently re-timed its media and committed
           it. A destructive edit hiding inside the most ordinary gesture on the phone.
           So touch now uses the SAME 300ms arm the trim grips use, including tearing down the clip's own
           pending gesture on arm and the vibrate that tells him it went live. A mouse is unchanged: it
           slips at once, as it always has. */
        const armSlip = (e, immediate) => {
          if (pinch || roNow()) return;   // queue 921 S7: no slip for a Viewer or Commenter
          try { slip.setPointerCapture(e.pointerId); } catch (_) {}
          touchGesture();   // queue 541: a gesture that never gets stamped looks stale to rebuild() the instant it starts
          slipDrag = { pid: e.pointerId, layer: layer, startX: e.clientX, trim0: layer.trimStart || 0, rate: advTotal / Math.max(1e-6, layer.duration), max: m.duration - advTotal, m: m, pps: pxPerSec() };
          FM.selectLayer(layer.id);
          if (FM.playing) FM.pause();
          beginSlipGhost(slipDrag, clip);
          if (!immediate) { slip.classList.add('armed'); if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) {} } }
        };
        slip.addEventListener('pointerdown', (e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (pinch) return;
          if (e.pointerType === 'mouse') { e.stopPropagation(); e.preventDefault(); armSlip(e, true); return; }

          const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY;
          let armTimer = setTimeout(() => {
            armTimer = null;
            if (!slip.isConnected) return;
            // the clip's own pending tap must be torn down, or its hold fires mid-slip and grabs the clip too
            if (clipTap && clipTap.pointerId === pid && clipTap.layer === layer) { if (clipTap.holdTimer) clearTimeout(clipTap.holdTimer); clipTap = null; }
            armSlip({ pointerId: pid, clientX: x0 }, false);
          }, FM._trimArmMs || 300);   // queue 822: the trim grips' own number, read from their seam — this block is not in their scope
          const cancel = () => {
            if (armTimer) { clearTimeout(armTimer); armTimer = null; }
            slip.classList.remove('armed');
            window.removeEventListener('pointermove', moved, true);
            window.removeEventListener('pointerup', cancel, true);
            window.removeEventListener('pointercancel', cancel, true);
          };
          // Travel before the hold fires means he is scrubbing, not slipping: hand the gesture back.
          const moved = (ev) => {
            if (ev.pointerId !== pid || !armTimer) return;
            if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) cancel();
          };
          window.addEventListener('pointermove', moved, true);
          window.addEventListener('pointerup', cancel, true);
          window.addEventListener('pointercancel', cancel, true);
        });
        clip.appendChild(slip);
      }
    }
    // CAPTION CUES on the bar. Cue times are LAYER-LOCAL, so they are positioned relative to the
    // clip's own left edge and travel with it for free when the clip is moved or trimmed. Each chip
    // can be dragged (move) or grabbed by an edge (trim) — the timing work of captioning done where
    // you can see it against the waveform, instead of in a pair of number fields.
    if (FM.captions && FM.captions.isTrack(layer) && !layer.locked) {
      clip.title = layer.name;   // #1384 (5): its cues are the words on it, so its name is not drawn under them (styles.css) and is said here
      FM.captions.cues(layer).forEach((cue, ci) => {
        const seen = cueSeen(layer, cue), w = Math.max(4, (seen.e - seen.s) * pps);
        const chip = document.createElement('div');
        /* WIDE ENOUGH TO HAVE ENDS (queue 441). Two grips are 20px of the chip, so on a short cue they
           cover the whole thing: you can neither trim it (the marks have nowhere to draw) nor move it
           (there is no middle left to grab). Below 46px the cue is move-only, which is the honest
           behaviour for something that small — and it is why the grips are gated on a class rather than
           always present. */
        const wide = w >= 46;
        chip.className = 'cap-cue' + (FM.captions.indexAt(layer, FM.time) === ci ? ' live' : '') + (wide ? ' cap-cue--wide' : '');
        chip.style.left = (seen.s * pps) + 'px';
        chip.style.width = w + 'px';
        chip.dataset.ci = ci;
        // textContent, never innerHTML: cue text is user data and lands in the DOM here.
        const lbl = document.createElement('span');
        lbl.className = 'cap-cue-lbl';
        lbl.textContent = (cue.text || '').trim() || '…';
        chip.appendChild(lbl);
        chip.title = (cue.text || '(empty cue)') + '  ' + cue.start.toFixed(2) + ' to ' + cue.end.toFixed(2) + 's\nDrag to move (press-and-hold on touch) · edges to trim · double-click to type';
        /* #136 — TOUCH must not lose the whole row to the cues. Ezra: "I can't do anything like drag
           the timeline or layer when you have a captions layer selected."
           A captions track's cues can blanket its entire bar — his screenshot showed exactly that,
           one clip spanning the timeline — and every chip used to seize the gesture on pointerdown
           with stopPropagation + preventDefault. That kept the clip's OWN handler from ever running,
           so on that one row there was no scrub, no hold-to-move, and no scroll: every finger that
           landed hit a chip. Nothing was locked; the cues had simply eaten the surface.
           The clip is the default owner now. A finger has to SETTLE on a chip to take it — the same
           press-and-hold that grabs a clip — and 300ms beats the clip's own 350ms, so which one wins
           is decided by the clock, not by a race. Move first and the clip scrubs, exactly as it does
           on every other row. A mouse still grabs a cue immediately: a desktop drag on a chip is
           unambiguous and desktop scrolling is the wheel, which none of this touches. */
        const CUE_HOLD = 300;
        const beginCue = (mode, clientX, pointerId, captureEl) => {
          // The clip's pending gesture has to be torn down, not left running: its own hold timer is
          // 50ms behind and would otherwise fire mid-cue-drag and grab the clip as well.
          if (clipTap) { if (clipTap.holdTimer) clearTimeout(clipTap.holdTimer); clipTap = null; }
          try { if (captureEl && pointerId != null) captureEl.setPointerCapture(pointerId); } catch (_) {}
          cueDrag = { pid: (pointerId != null ? pointerId : null), layer: layer, cue: cue, ci: ci, mode: mode, startX: clientX, s0: cue.start, e0: cue.end, moved: false, chip: chip };
          /* #149 — Ezra: "when dragging the cue length for captions it should show it changing live not
           * just wait for you to let go then jump."
           * This line was the cause, and it is not obvious from reading it. selectLayer() rebuilds the
           * timeline, which THROWS AWAY the chip element captured one line above — so every pointermove
           * afterwards restyled a node that was no longer in the document. Measured
           * (tests/_cuelive.html): the cue data moved live, and the chip's rendered width sat at 0.0 for
           * the whole drag and then stepped to 462.5 the instant the release rebuilt it. That is exactly
           * the jump he is describing, and it is why "the chip already updates live" was true of the
           * code and false on screen.
           * Two halves: don't rebuild when the layer is already selected (the common case — you drag a
           * cue on the track you are working on), and re-acquire the chip from the live DOM when a
           * rebuild does happen, so the drag is never left holding a detached node. */
          if (FM.scene.selectedId !== layer.id) FM.selectLayer(layer.id);
          if (FM.playing) FM.pause();
        };
        const seekToCue = () => {
          seekCue(layer, cue);
        };
        const startCue = (e, mode) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (pinch) return;
          const captureEl = mode === 'move' ? chip : e.currentTarget;
          if (e.pointerType === 'touch' || e.pointerType === 'pen') {
            const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
            let armed = true, timer = 0;
            const unwatch = () => {
              armed = false; clearTimeout(timer);
              window.removeEventListener('pointermove', watch, true);
              window.removeEventListener('pointerup', release, true);
              window.removeEventListener('pointercancel', unwatch, true);
            };
            const watch = (ev) => {
              if (ev.pointerId !== pid) return;
              if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) unwatch();   // travelling → it was a scrub/scroll all along
            };
            const release = (ev) => {
              if (ev.pointerId !== pid) return;
              const clean = armed && Math.abs(ev.clientX - x0) <= 8 && Math.abs(ev.clientY - y0) <= 8;
              unwatch();
              // A clean tap on a cue still parks the playhead on it, the way it did before the hold
              // existed — that readout is how you see which cue you are about to type into.
              if (clean) seekToCue();
            };
            timer = setTimeout(() => {
              if (!armed) return;
              unwatch();
              if (pinch) return;
              beginCue(mode, x0, pid, captureEl);
              if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) {} }
            }, CUE_HOLD);
            window.addEventListener('pointermove', watch, true);
            window.addEventListener('pointerup', release, true);
            window.addEventListener('pointercancel', unwatch, true);
            return;   // deliberately NOT stopping propagation: the clip keeps the gesture unless the hold fires
          }
          e.stopPropagation(); e.preventDefault();
          beginCue(mode, e.clientX, e.pointerId, captureEl);
        };
        /* queue 823: a press that lands on a cue's own GRIP belongs to the grip. On a mouse the grip stops
           propagation, so this never fired for it; on TOUCH the grip deliberately does not (queue 136 —
           the clip keeps the un-armed gesture), so this handler ran too and started a MOVE, which is what
           the window handlers then drove. The arrows were painted on the cue, the phone buzzed as though a
           trim had armed, and the cue moved instead of being trimmed — a finger could never trim a cue. */
        chip.addEventListener('pointerdown', (e) => {
          if (e.target && e.target.closest && e.target.closest('.cap-cue-grip')) return;
          startCue(e, 'move');
        });
        chip.addEventListener('dblclick', (e) => {
          e.stopPropagation(); e.preventDefault();
          FM.selectLayer(layer.id);
          seekCue(layer, cue);
          if (FM.textEdit) FM.textEdit.start(layer.id, { selectAll: true });
        });
        if (wide) ['l', 'r'].forEach(side => {
          const g = document.createElement('div');
          g.className = 'cap-cue-grip ' + side;
          g.addEventListener('pointerdown', (e) => startCue(e, side === 'l' ? 'trimL' : 'trimR'));
          chip.appendChild(g);
        });
        clip.appendChild(chip);
      });
    }
    lane.appendChild(clip);

    // keyframe diamonds for the selected layer (absolute project time, lane-relative px)
    if (layer.id === FM.scene.selectedId) {
      // ONE DIAMOND PER PROPERTY, not one per time (Ezra). Keyframes used to be merged: every
      // property that had a keyframe at 1.2s shared a single diamond, and dragging it retimed all of
      // them at once. Now each animated property owns its own, so a slider's keyframes are its own.
      //
      // TWO STATES, and the default is the quiet one (v5.42). Ezra, with screenshots: on first
      // tapping a layer "they're clearly showing you where they are but you can't move them yet or
      // hover over them or anything at all"; then, once he opens a specific property's editor, that
      // property's keyframes "become clear and highlighted when you go over them, whilst the others
      // stay as outlines."
      // So a keyframe is LIVE — solid, draggable, and lit when the playhead reaches it — only while
      // the editor that owns it is open. Everything else is a hollow outline and completely inert.
      // This inverts what nothing-focused used to mean: it made every keyframe on the layer live and
      // draggable, so simply selecting a clip armed a dozen diamonds you had no reason to touch.
      const focus = FM.kfFocusProps ? FM.kfFocusProps(layer) : null;
      const inFocus = (prop) => !!focus && focus.indexOf(prop) >= 0;
      const entries = [];
      /* #1380 (8): AN OUTLINE IS DRAWN ONLY INSIDE ITS OWN PIECE. A split leaves a looping move whole in both pieces (splitAnimated, js/app.js)
         and a trim leaves the keys it went past, so hollow diamonds stood in the empty lane beside the clip. The keys themselves do not change:
         the move needs them. A key whose editor is open is drawn wherever it is, since it may be the one he has just made or is dragging. */
      const inPiece = (kt) => kt >= layer.start - 1e-3 && kt <= layer.start + layer.duration + 1e-3;
      FM.animatedProps(layer).forEach(prop => {
        const live = inFocus(prop);
        prop.kf.forEach(kf => { if (live || inPiece(kf.t)) entries.push({ prop: prop, kf: kf, t: Math.round(kf.t * 1000) / 1000, live: live }); });
      });
      // outlines first so the live ones paint over them where they share a time
      entries.sort((a, b) => (a.live === b.live) ? 0 : (a.live ? 1 : -1));
      /* ⚠️ LIVE DIAMONDS STACKED AT ONE TIME ARE ONE DIAMOND (queue 690 — his #625 by another route). The Position ◆
         keys X AND Y together, and every open panel arms ALL its channels until he taps one name, so each position
         keyframe was two live diamonds on the very same pixel: he sees one. The drag carried only the one on top, so a
         second diamond was left where he picked it up and X and Y now arrived at different times, bending the move —
         *"sometimes I try to move key frames and it just duplicates them"*; and Delete removed only the top one, so the
         diamond was still there — *"and sometimes I try to delete them and I cant"*. Measured with a trusted touch: X
         stayed at 3.000 s while Y went to 3.467 s.
         So a gesture on a live diamond acts on every LIVE keyframe at its time: drag, double-click, Delete, easing.
         What his "one diamond per property" ended is untouched — an OUTLINE (a property whose editor is not open) is
         never in the stack, and tapping one name (X) narrows the live set to that property alone, so X can still be
         moved on its own. Still drawn one per property, so the counts every panel test reads do not change. */
      const liveStackAt = (t) => entries.filter(en => en.live && en.t === t);
      entries.forEach(entry => {
        const tt = entry.t;
        const dot = document.createElement('div');
        entry.dot = dot;   // the stack's drag moves every diamond in it, not just the one the finger landed on
        // colour by THIS keyframe's own easing (it used to take the first property that happened to
        // have a keyframe at this time, which was arbitrary once several shared one) — read from the keyframe that
        // actually shapes the move, which for the first diamond is the next one (easeKfOf, queue 690)
        const shapeKf = easeKfOf(entry.prop, entry.kf);
        const dotEase = shapeKf.e || (shapeKf.bez ? 'custom' : 'linear');
        const easeClass = dotEase === 'hold' ? 'ease-hold'
          : dotEase === 'linear' ? 'ease-linear'
            : (dotEase === 'overshoot' || dotEase === 'anticipate') ? 'ease-back'
              : dotEase === 'custom' ? 'ease-custom' : 'ease-smooth';
        dot.className = 'kf-dot ' + easeClass + (entry.live ? ' kf-live' : ' kf-idle');
        dot.style.left = (PAD + tt * pps) + 'px';
        /* #1388 (13): THE TRIM GRIP STAYS ON TOP. A chosen clip's grips stand just outside its ends, and a keyframe on its first frame lay over the left one, its wide
           touch pad too, so the clip could not be trimmed there. A diamond within a pad's reach of an end now goes under the grip (.kf-edge), and one on the end
           itself is drawn 8 px in, so both show (a chosen clip's name starts after it, and ends before it: .kf-last). The ones close behind it close up, so they
           keep their order. Its time does not change, and while it is dragged it is drawn at that time. One outside the clip (only an open editor draws those)
           stays over the grip: there is nowhere else to take hold of it. */
        const inL = (tt - layer.start) * pps, inR = (layer.start + layer.duration - tt) * pps, IN = Math.min(8, (inL + inR) / 4);
        if (inL > -0.5 && inR > -0.5) {
          if (Math.min(inL, inR) < 26) dot.classList.add('kf-edge');
          const by = inL < 2 * IN ? IN - inL / 2 : inR < 2 * IN ? inR / 2 - IN : 0;
          if (by) dot.style.setProperty('--kf-in', by.toFixed(1) + 'px');
          if (by < 0) clip.classList.add('kf-last');
        }
        dot.dataset.t = tt;   // updatePlayhead reads this to light the one under the playhead
        // An inert diamond must not advertise a gesture it will refuse. It keeps its title as a
        // sign-post to the thing that WOULD make it draggable.
        dot.title = entry.live
          ? 'Drag to retime · double-click to delete'
          : 'Open this property\u2019s editor to move this keyframe';
        dot.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); e.preventDefault();
          if (e.pointerType === 'mouse' && e.button !== 0) return;   // right-click is the MENU, never a drag
          if (layer.locked && entry.live && !roNow()) lockedPull(layer, e);
          if (layer.locked || pinch) return;
          try { dot.setPointerCapture(e.pointerId); } catch (_) {}   // survive a release outside the window
          if (!entry.live) return;   // dimmed = belongs to a property you are not editing
          // ONLY the properties whose editor is open move — retiming every property that shared the time was the
          // merged behaviour Ezra asked to end, and an outline is never live. But every LIVE keyframe stacked at this
          // time moves together (queue 690, see liveStackAt): they are one diamond on screen.
          const stack = liveStackAt(tt);
          const kfs = stack.map(en => en.kf);
          const dots = stack.map(en => en.dot).filter(Boolean);
          // orig: pre-drag times, so pinch-start/pointercancel can RESTORE instead of half-applying
          // HOLD TO DRAG (Ezra). A keyframe used to retime from the very first pixel, which made it
          // far too easy to nudge one while scrubbing past. Now the gesture has to be held before it
          // arms, and the diamond changes colour the moment it does, so you can see it is live.
          //
          // The 450ms touch timer that used to open the easing menu had to move: it fired BEFORE any
          // arm delay and nulled kfDrag, so a hold-to-drag could never have armed on a phone. The two
          // now share one hold — arm at KF_HOLD_MS, and if you let go without moving, that same hold
          // opens the menu instead. One gesture, both outcomes, and touch keeps its route in.
          if (roNow()) return;   // queue 921 S7: a Viewer's keyframes are read, never dragged
          touchGesture();   // queue 541: a gesture that never gets stamped looks stale to rebuild() the instant it starts
          kfDrag = { pid: e.pointerId, layer: layer, kfs: kfs, dot: dot, dots: dots, orig: kfs.map(k => k.t), armed: false,
                     downX: e.clientX, downY: e.clientY,   // where the press landed — the arm test measures travel FROM here
                     finger: e.pointerType !== 'mouse',   // queue 690: a touch/pen swipe that leaves before the arm becomes a scrub
                     // Carry the menu opener WITH the gesture. Release is handled by a window-level
                     // pointerup (it has to be, or letting go off the diamond strands the drag), and
                     // openKfMenu lives in this per-diamond closure — calling it from there threw
                     // "openKfMenu is not defined" every single time, which killed the hold-to-open
                     // route into easing entirely. On touch that is the ONLY route: dblclick and
                     // right-click never fire on a finger.
                     openMenu: (mx, my) => openKfMenu(mx, my) };
          kfDrag.armTimer = setTimeout(() => {
            if (!kfDrag || kfDrag.dot !== dot) return;
            kfDrag.armTimer = 0;
            kfDrag.armed = true;
            kfDots(kfDrag).forEach(d => d.classList.add('kf-dragging'));
            if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) {} }
          }, KF_HOLD_MS);
          if (FM.playing) FM.pause();
        });
        // The keyframes a gesture on THIS diamond acts on: the live stack at its time (queue 690), or itself alone.
        const stackOf = () => (entry.live ? liveStackAt(tt) : [entry]);
        dot.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          if (FM.lockedNo && FM.lockedNo(layer)) return;   // #1389 (17): a double-click deleted the keyframe of a locked layer
          // this diamond's live stack only — the dimmed ones behind it survive (queue 690: X AND Y, not one of them)
          stackOf().forEach(en => deleteKeyframesAt(layer, tt, en.prop));
          FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); FM.requestRender(); if (FM.history) FM.history.commit();
        });
        const openKfMenu = (mx, my) => {
          if (!FM.contextMenu || !FM.EASE_PRESETS) return;
          /* #1387 (3): THE EASE IN USE CARRIES THE TICK. Read as the diamond's colour reads it, from the keyframe that shapes the
             move (easeKfOf); a Bounce-style `ez` is none of these entries. Several keyframes on different eases tick none. */
          const inUse = {};
          stackOf().forEach(en => { const k = easeKfOf(en.prop, en.kf); if (k) inUse[k.ez ? 'ez' : (k.e || (k.bez ? 'custom' : 'linear'))] = true; });
          const inUseKeys = Object.keys(inUse);
          const easeNow = inUseKeys.length === 1 ? inUseKeys[0] : null;
          // Easing is per-KEYFRAME too. It used to sweep every animated property that happened to have
          // a keyframe at this time, so easing a scale keyframe silently re-eased position as well.
          const items = Object.keys(FM.EASE_PRESETS).map(key => ({
            label: EASE_LABELS[key] || key, checked: easeNow === key,
            action: () => {
              /* ⚠️ queue 818: `ez` GOES TOO. A keyframe eased from the Bounce / Elastic / Steps rail carries
                 an `ez` block, and FM.evalProp resolves `ez` BEFORE `bez` and `e` — so writing a plain ease
                 here changed nothing at all: the render kept bouncing while the diamond recoloured to the
                 ease it had just written and the graph editor still reported Bounce. Three parts of the UI
                 disagreeing, and on a phone this menu is the ONLY way in, because a double-click never fires
                 on a finger. The graph editor's own writer has deleted it since it was written, with a
                 comment saying why; this copy never did. */
              /* queue 690: onto the keyframe that SHAPES the move (easeKfOf — the next one, for the first diamond), and
                 onto every live keyframe stacked here, so the Position diamond eases X and Y alike. */
              stackOf().forEach(en => { const k = easeKfOf(en.prop, en.kf); k.bez = FM.EASE_PRESETS[key].slice(); k.e = key; delete k.ez; });
              FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); FM.requestRender(); if (FM.history) FM.history.commit();
            },
          }));
          items.push({ sep: true });
          items.push({
            label: 'Hold (step)', checked: easeNow === 'hold',
            action: () => {
              // queue 818: Hold has to beat a live Bounce too; queue 690: on the keyframe that shapes the move, for the whole stack
              stackOf().forEach(en => { const k = easeKfOf(en.prop, en.kf); k.e = 'hold'; delete k.bez; delete k.ez; });
              FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); FM.requestRender(); if (FM.history) FM.history.commit();
            },
          });
          // Loop the whole layer's keyframed animation past its last keyframe (applies to all animated props).
          items.push({ sep: true });
          const curLoop = layer.loopMode || 'none';   // layer-level source of truth (props synced in rebuild)
          [['none', 'Loop: off'], ['cycle', 'Loop: cycle'], ['pingpong', 'Loop: ping-pong']].forEach(pair => {
            items.push({
              label: pair[1], checked: curLoop === pair[0],   // #1255 EM2: checked draws the tick (js/contextmenu.js)
              action: () => {
                layer.loopMode = pair[0];
                FM.animatedProps(layer).forEach(p => { p.loopMode = pair[0]; });
                FM.requestRender(); if (FM.history) FM.history.commit();
              },
            });
          });
          items.push({ sep: true });
          items.push({ label: 'Copy keyframe', keeps: true, action: () => copyKfAt(layer, tt) });
          if (FM.kfClipboard && FM.kfClipboard.length) items.push({ label: 'Paste keyframe at playhead', action: () => pasteKfAtPlayhead() });
          // dblclick never reaches touch (the dot's pointerdown preventDefault suppresses it), so the
          // long-press menu is also the phone's route to DELETE
          items.push({ sep: true });
          items.push({ label: 'Delete keyframe', danger: true, action: () => {
            stackOf().forEach(en => deleteKeyframesAt(layer, tt, en.prop));   // scoped, same as double-click
            FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); FM.requestRender(); if (FM.history) FM.history.commit();
          } });
          if (FM.heldByLock && FM.heldByLock(layer)) items.forEach(it => { if (it.action && !it.keeps) it.disabled = true; });   // #1389 (17): read, not changed
          FM.contextMenu.show(mx, my, items);
        };
        dot.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); openKfMenu(e.clientX, e.clientY); });
        dot.title = 'Drag to retime · hold or right-click for easing/delete · double-click to delete';
        /* #1380 (8): an outline goes in BEFORE the clip, so the clip's name is drawn over it and not the other way round (styles.css gives the
           two one level, and a live diamond near an end the same); a live diamond goes in after the clip and stays in front of the name. */
        if (entry.live) lane.appendChild(dot); else lane.insertBefore(dot, clip);
      });
    }
    return lane;
  }

  /* ---- THE ADD LAYER (queue 294) --------------------------------------------------------------
   * Ezra: "the plus button inside the creator menu is kind of on the nose… it looks very similar to what
   * [the reference app] has", and his idea for replacing it — "the ad button could instead of being a button
   * like that it could be a layer now… if you just tap anywhere on that line it'll open up the same
   * admin where you can add shapes or elements".
   * It is NOT a scene layer and must never become one: it is a row this function draws, so it cannot
   * reach the export, the layer count, history, or a saved project by construction rather than by being
   * filtered out of each of them in turn.
   * What it SAYS is his too, and short is the requirement: "when you start a new project… tap here to
   * start creating", and then "once you add stuff, it would obviously change" — followed immediately by
   * "just don't overexplain it". So: one line, two states, no helper text under it. */
  function addRowLabel() {
    return FM.scene.layers.length || waitingTracks() ? 'Tap to add a layer' : 'Tap here to start creating';   // #1330 EE3: over the waiting tracks this is every project's slim row. There only its name says so: the board draws no words (editor.css)
  }
  /* The drag survives the row being REBUILT, which it is on every boundary the finger crosses — the
     whole track list is re-laid so the row appears in its new place. The element that was grabbed is
     therefore gone by the second move, so the "being dragged" look has to be re-applied to whatever
     replaces it, and the pointer listeners live on `window` rather than on the grip for the same
     reason. Without this the row moved correctly and never looked grabbed. */
  let addDragging = false;

  /* ⚠️ THE WIDTH, NOT FM.mobile (queue 917 finding 2). This used to ask `FM.mobile.isPhone()` — and
     FM.mobile is created by js/mobile.js, which loads AFTER app.js and sets itself up on
     DOMContentLoaded, after the app's first timeline build has already run. So on every launch the
     first build asked a module that did not exist yet, got "not a phone", and drew the PC's 7px line
     with the playhead through it — no big "+ Tap here to start creating", no readable way to add
     anything. Opening the project from Home does not rebuild the timeline, so it stayed wrong until
     something else happened to (FM.refreshAll, for one, redraws it correctly).
     Measured at 380px on a fresh launch: row `tl-addrow tl-addrow--line`, no `.tl-empty-start`.
     isPhone() above is the same media query FM.mobile.isPhone runs, and it exists from the first line. */
  function isPhoneNow() { return isPhone(); }

  /* ---- THE SOLO VIEW, AND THE SCROLL POSITION IT DESTROYS (queue 312) ---------------------------
   * His words: *"every time I click off of a layer it moves my position in the timeline so the layer is
   * at the bottom, when realistically it should be putting me back in the position i was"*.
   *
   * MEASURED AT 390x800 WITH TEN LAYERS, because the cause is not where it looks. rebuild() has
   * carried a scroll-preserving line since v2.44 and it is not broken — it reads scrollTop before the
   * DOM is emptied and writes it back afterwards, which is exactly right. The problem is that by the
   * time it reads, the number is already gone:
   *   · scrolled to 76 in a list 488 tall inside a 361 viewport
   *   · tap a layer -> the phone SOLO view draws ONE row, so the content is now SHORTER than the
   *     viewport and the browser clamps scrollTop to 0 on its own. Measured: 0.
   *   · tap off -> rebuild reads 0, restores 0, faithfully. Drift: -76.
   * Nothing in the app moved the timeline. The browser did, in the gap between the two rebuilds, and
   * every later read is of a position that has already been thrown away.
   *
   * So the position is captured on the way IN to solo — the last moment it still exists — and put back
   * on the way out. Re-capture is guarded: while solo, ordinary rebuilds (the playhead, a filmstrip
   * arriving) would otherwise capture the clamped 0 over the good value and the fix would erase itself.
   *
   * `soloLayerId` is shared with buildTracks rather than the condition being written twice. It is four
   * clauses long, and two copies of it are two chances for the capture to fire in a state the drawing
   * does not agree is solo — which is a bug that would look like this one and not be this one. */
  let preSoloScroll = null;
  function soloLayerId() {
    // Never while multi-selecting: you need every row visible to build the set.
    if (FM.selectMode || (FM.scene.selectedIds && FM.scene.selectedIds.length > 1)) return null;
    if (!isPhoneNow()) return null;
    /* #1255 TL2 (TP2, TR2 and TU2, "In the add row"): while a tool's row stands in the add row's place under the new look, the list is
       whole, as the boards draw it (js/motion-path.js FM.toolRow) */
    if (FM.toolRow && FM.toolRow.list && FM.toolRow.list()) return null;
    const id = FM.scene.selectedId;
    return (id && FM.scene.layers.some(l => l.id === id)) ? id : null;
  }
  FM._soloLayerId = soloLayerId;   // seam: the suite asks the real condition, not a copy of it

  /* ---- THE EMPTY-TIMELINE STATE IS A FACT ABOUT THE SCENE, NOT ABOUT THE ADD ROW ----------------
   * This lived inside buildAddRow, and that is the oldest open bug in the list: *"Playhead missing when
   * a project opens. Needs an app restart to come back."* Two earlier rounds ruled out the open path —
   * the centreline is always in the DOM and always centred (`tests/_phopen.html`) — and the answer was
   * one step past where they stopped looking.
   *
   *   empty project on a phone -> the class goes ON, the big + fills the timeline, the playhead hides
   *   (queue 354, deliberately). Tap + and add your first layer. Every creator SELECTS what it made, a
   *   selected layer on a phone triggers the solo view, and the solo branch of buildTracks does not draw
   *   an Add row — so buildAddRow never ran, so the class was never taken off, so the playhead stayed
   *   hidden with a clip on screen. Measured at 380px (`tests/_phhead.html`): layers 1, .tl-empty-start
   *   still true, `display: none`. It came back on the next rebuild that was not soloed — tapping off the
   *   layer — or on a reload, which is the restart he reported.
   *
   * A flag describing "is the scene empty" cannot be computed inside a function that only runs in some of
   * the states it describes. It is applied from buildTracks now, which runs on EVERY rebuild, so no branch
   * can skip it. buildAddRow reads the same helper rather than a second copy of the condition. */
  function isEmptyStart() { return isPhoneNow() && !FM.scene.layers.length && !waitingTracks(); }
  /* ---- #1330 EE3: UNDER THE NEW LOOK AN EMPTY PROJECT IS THREE TRACKS, WAITING ---------------------------------------------
   * Ezra, of the big + at the start: "I don't think you thought of any possibilities of what this can look like differently and
   * also in its current state it looks kind of bad". It looked bad because the look never drew this state: the old orb, a disc
   * with a turning rainbow, stood inside the square outline the look gives the add row's +. Its board (home4, EE3) draws the
   * look's own slim add row on top, and under it a Media, a Text and an Audio track in their layer colours, each with a dashed
   * slot at time 0: one tap on a slot adds that one thing, and the + has the rest.
   * isEmptyStart above is the OLD empty state and everything hung on it (the orb and its words, the wash, the area's press, the
   * hidden playhead). It is now "empty, and no waiting tracks", so with the look off, and in Simple, it is what it was.
   * ON A COMPUTER THEY ARE THE SAME ROWS (the logger's call, 12 Dec: "the phone's three slots on the PC's own rows"), placed by the
   * same numbers, at the computer's own sizes (the EE3 block of tools/look/layout/editor.css). Its line between layers, with the
   * words that show under a pointer, is not drawn while there are none to stand between (buildAddRow). Two things a phone does not
   * ask: the + has no sheet to open there (openPanelMenu), and a track has to answer the keys (waitTab, and buildWaitTrack). */
  const WAIT_S = 3;   // how long a waiting slot is, in seconds at the timeline's own zoom
  /* tab + tile name the ADD sheet's own tile (js/addmenu.js) a slot stands for; art is whose drawing the gutter wears: the menu
     draws Audio on its tab and Text on its tile, and one meaning has one drawing. Media's tab is a little picture in filled colours: drawn
     in one line, as the gutter draws it (editor.css), its hills came out through the corners of its frame. So Media wears the menu's own
     line drawing of a photo, which is the board's. */
  const WAIT_TRACKS = [
    { key: 'media', type: 'video', name: 'Media', words: 'Video or photo', tab: 'media', tile: 'Import media', art: 'photo' },
    { key: 'text', type: 'text', name: 'Text', words: 'A title or words', tab: 'object', tile: 'Text', art: 'tile' },
    { key: 'audio', type: 'audio', name: 'Audio', words: 'Music or sound', tab: 'audio', tile: 'Import audio', art: 'tab' },
  ];
  function waitingTracks() { return !FM.scene.layers.length && !!(FM._fullLook && FM._fullLook()); }
  FM._waitingTracks = waitingTracks;   // seam, as _isEmptyStart: the suite asks the real condition
  /* THEIR GUTTER IS THE TIMELINE'S REAL HEAD COLUMN, on a phone 96 px while they wait (its own is 66, with no room for an icon and a
     name; a computer's 104 has it): .tl-waiting on #tl-inner carries the --head-w (editor.css), so the ruler, the playhead, the add
     row and the slots keep one origin by construction. Every rebuild starts with it off and Full's own path puts it on, before
     anything is laid out: a rebuild may hand the screen to the Simple editor, whose scale is read off this same column. */
  function syncWaiting(on) {
    if (!innerEl || innerEl.classList.contains('tl-waiting') === on) return;
    innerEl.classList.toggle('tl-waiting', on);
    HEAD_W = readHeadW();
    recomputePad();
  }
  /* WHAT A SLOT ADDS IS THE ADD SHEET'S OWN TILE, found on every tap and called as its card calls it, so a change to the tile moves
     both. Nothing waits between the tap and the call: an iPhone opens a picker only inside the tap itself. */
  function waitTile(t) {
    const tab = ((FM.addMenu && FM.addMenu._tabs && FM.addMenu._tabs()) || []).find(x => x.key === t.tab);
    const list = tab ? (typeof tab.options === 'function' ? tab.options() : tab.options) : null;
    return { tab: tab, tile: (list || []).find(o => o.label === t.tile) };
  }
  /* ONE BUTTON, THE WHOLE ROW: the icon, the name, the slot and the lane beside it do the same thing, so nothing in a row that looks
     like a button is dead. Not a .track-row, for the add row's own reason: it has no layer, no clip and no index. */
  function buildWaitTrack(t) {
    const span = (cls, kids) => { const s = document.createElement('span'); s.className = cls; s.append(...(kids || [])); return s; };
    const art = t.art === 'photo' ? { icon: FM.addMenu && FM.addMenu.photoIcon } : waitTile(t)[t.art];
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'tl-wait';
    row.dataset.k = t.key;
    row.setAttribute('aria-label', t.name + ': ' + t.words);
    row.style.setProperty('--k', clipColorOf({ type: t.type }));   // the colour its layer's own bar will be drawn in
    const ic = span('tl-wait-ic'), plus = span('tl-wait-plus');
    if (art && art.icon) ic.innerHTML = String(art.icon).replace(/fm-ic-/g, 'fm-wt-');   // the app's own drawing. Its paint ids are renamed: two of one id on a page steal each other's paint
    plus.innerHTML = PLUS_SVG;
    const slot = span('tl-wait-slot', [plus, span('tl-wait-words', [t.words])]);
    slot.style.left = PAD + 'px';                              // buildLane's numbers for a layer at 0, so the bar starts where its slot did
    slot.style.width = (WAIT_S * pxPerSec()) + 'px';
    row.append(span('tl-wait-head', [ic, span('tl-wait-name', [t.name])]), span('tl-wait-lane', [slot]));
    row.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();                 // the tap is this row's alone, as the add row's is
      if (roNow()) return;                                     // a Viewer adds nothing (his rows are hidden too, editor.css)
      const tile = waitTile(t).tile;
      if (tile && tile.add) tile.add();
      else if (isPhoneNow()) openFromArea(growOrigin(e, null));   // no such tile any more: the whole menu, never a dead button
      else openPanelMenu(e);
    });
    /* ENTER AND SPACE PRESS IT, as they press any button. Space is the app's play and pause (js/app.js, on the window), which takes
       the key from the browser, so a track in focus started playback and added nothing. Held down, either is one press. */
    row.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.stopPropagation();
      if (e.repeat) e.preventDefault();
    });
    return row;
  }
  /* TAB REACHES THEM. While the keys are on nothing, or inside this timeline, the app's Tab walks the LAYERS, and it takes the key from
     the browser whether it finds one or not (js/app.js): over an empty project Tab did nothing at all. With the tracks waiting it goes
     to the first of them, as it goes to the first layer, and from there on it is the browser's own, track to track and out. Never
     past a dialog (it makes everything behind it inert), a screen over the editor or an effects browser, which keep their own Tab.
     And only while they can be pressed: sketching hides the timeline and holds Tab itself (js/app.js), and a sheet can lie over it. Taken
     with no track to go to, the key was the browser's, and it walked the focus off the drawing. */
  function waitTab(e) {
    if (e.key !== 'Tab' || e.metaKey || e.ctrlKey || e.altKey || !timelineEl || !waitingTracks()) return;
    const at = document.activeElement, none = !at || at === document.body;
    if (!none && !timelineEl.contains(at)) return;              // from any other control the key is the browser's already
    if (timelineEl.closest('[inert]') || (FM.overlayOwnsScreen && FM.overlayOwnsScreen()) || (FM.fxSheetOpen && FM.fxSheetOpen())) return;
    const first = tracksEl.querySelector('.tl-wait'), panel = document.getElementById('timeline-panel'), r = timelineEl.getBoundingClientRect();
    if (!first || !panel || !panel.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) return;
    e.stopPropagation();
    if (none && !e.shiftKey) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener('keydown', waitTab, true);   // once, for the app's life, and before the app's own on the window
  /* ON A COMPUTER THE WHOLE ADD MENU IS THE PANEL BESIDE THE TIMELINE: the sheet is a phone's. With nothing chosen it is up already,
     so a + that only asked for it was answered by nothing to see. This puts away a browser lying over it (Sound effects, Elements),
     draws it as a press on the line between layers does, with a deselect, and lights the panel's edge once; from the keyboard the
     focus goes on to its open tab. */
  function openPanelMenu(e) {
    if (document.body.classList.contains('fxb-b4r-open')) [FM.sfx, FM.elementsBrowser].forEach(b => { if (b && b.close) b.close(); });
    if (FM.selectLayer) FM.selectLayer(null);
    const panel = document.getElementById('inspector-panel'), tab = panel && panel.querySelector('.addmenu-tab.active');
    if (!tab) return;
    if (e && e.type === 'keydown') tab.focus({ preventScroll: true });
    if (!panel.animate) return;
    const lit = panel.animate([{ offset: 0, borderTopColor: 'var(--n-accent)', borderRightColor: 'var(--n-accent)', boxShadow: 'var(--n-add-shadow), 0 0 0 2px var(--n-accent)' }], { duration: 700, easing: 'ease-out' });
    lit.id = 'tl-panel-lit';
  }
  function applyEmptyStart() {
    const tlPanel = document.getElementById('timeline-panel');
    if (tlPanel) tlPanel.classList.toggle('tl-empty-start', isEmptyStart());
    // queue 964: the keyboard ring (styles.css, :has(.tl-addrow:focus-visible)) starts below the ruler row, like the pulse
    const tlEl = document.getElementById('timeline'), rulerEl = document.getElementById('tl-rulerrow');
    if (tlPanel && tlEl && rulerEl && isEmptyStart()) tlPanel.style.setProperty('--tl-area-top', (tlEl.offsetTop + rulerEl.offsetHeight) + 'px');
    bindEmptyTap(tlPanel);
  }
  /* ⚠️ A TAP ANYWHERE IN THE EMPTY TIMELINE OPENS THE ADD SHEET — queue 571 clause 2. Ezra: *"make it
     so when you tap anywhere on the timeline it works, currently the bottom of the screen has a cut
     off."* He is describing a real strip, and it is not one gap but two, MEASURED at 380px:
     **the add row ends at y=744, `#tl-tracks` at 797, and the panel at 820.** `#tl-tracks` carries
     `padding-bottom: 52px + safe-area` (room for the last lane to scroll clear of the bottom controls,
     which an empty project has no need of), and the tracks box itself then stops 23px short of the
     panel. **76px of what looks like timeline is not the row and never receives its click.**
     The fix is the listener, NOT the geometry. Stretching the row to fill would work today and break the
     next time either of those two paddings changes, and it would also enlarge the very box queue 356
     asked to disappear. `#timeline` already runs to the bottom of the panel — the empty-state wash is
     painted on it for exactly that reason (styles.css, `.tl-empty-start #timeline`) — so the tap belongs
     there.
     ⚠️ **BOUND ONCE FOR THE APP'S LIFETIME, not per rebuild.** applyEmptyStart runs on EVERY rebuild;
     adding a listener here without the flag would stack one per rebuild and open the sheet N times. */
  function bindEmptyTap(tlPanel) {
    const tl = document.getElementById('timeline');
    if (!tl || !tlPanel || tl._emptyTapBound) return;
    tl._emptyTapBound = true;
    tl.addEventListener('click', (e) => {
      if (!tlPanel.classList.contains('tl-empty-start') && !(isPhoneNow() && waitingTracks())) return;   // #1330 EE3: the bare timeline round the waiting tracks opens the menu too, which is the same clause
      /* The add row has its OWN click handler — letting this one fire too would open the sheet twice.
         Everything else here is a control that means something on its own. */
      if (e.target.closest && e.target.closest('.tl-addrow, button, input, select, textarea, a, [role="button"], #tl-ruler, .tl-ruler')) return;
      openFromArea(growOrigin(e, null));   // queue 981: at once (no hold), with the lights on the menu's edges; queue 1084: from the finger
    });
    /* ⚠️ THE AREA'S PRESS (OUTLINE + COLOUR) IS ON pointerdown, NOT click — queue 964 (replacing #571 clause 3).
       #571's brief still holds. Ezra: *"do a nice little
       colourful reaction when you press on this screen, something that comes from where you tapped,
       like those keyboards that light but based on what button you press."*
       **"When you PRESS"** is the word doing the work. A reaction fired on `click` arrives after the
       finger lifts, which on a phone is 100-300ms later and reads as lag rather than response — the
       whole point of this kind of feedback is that it is the same instant as the touch.
       It fires on the WHOLE empty screen including the ＋ and the add row, unlike the click handler
       above: he asked for a reaction to pressing *this screen*, and a dead patch under the one button
       he is most likely to press would be the opposite of what he described. */
    tl.addEventListener('pointerdown', (e) => {
      if (!tlPanel.classList.contains('tl-empty-start')) return;
      areaFx(tl, e.clientX, e.clientY);
    });
  }

  /* ---- THE EMPTY AREA ANSWERS A PRESS (queue 964 — replaces #571's small burst and #600's resting box) ----
   * Ezra, 26 Sep, on the empty project: *"the blue bar that's supposed to go around. The edges doesn't fully go
   * around the edges at the top and also it just stays there [gets stuck]"* … *"the animation you made for like
   * when you tap on the screen looks really shitty"* … *"actually play in that whole … touch pad area … something
   * a lot more colourful"* … *"make sure that like the blue lines in the outside actually look good and actually go
   * away like they actually pulse when you tap on it … and they pulse all the way around it not just like all the
   * lines appear at once"*.
   * MEASURED at 380x800 and 440x956 before this was written (plan: tools/design/plans/2026-09-26-emptytap/plan.md):
   *   - THE TOP WAS MISSING because the old box was an inset box-shadow on #timeline, and #tl-rulerrow (22px,
   *     sticky, z-index 7, opaque rgb(10,20,26)) sits inside #timeline (first child of #tl-inner) — a descendant paints over its
   *     parent's background, and an inset shadow IS background. elementFromPoint along #timeline's top edge
   *     returned .tl-headspace / #tl-ruler at every sample; the sides started at the ruler's bottom (y 435).
   *   - IT STUCK because it was a STATE (:hover / :focus-within), not an event. The row is tabIndex 0, so a tap
   *     focuses it; measured: focus stays on the row through openAdd() AND closeAdd(), so :focus-within is still
   *     true and the box is still painted when the menu goes away. iOS keeps :hover after a tap as well.
   * So the outline is now an EVENT: drawn on pointerdown, travelling, and removed — nothing about it is a state
   * that can be left on. It lives in #timeline-panel, OUTSIDE the scroller, above the ruler row (z-index 8), and
   * its box is measured from the ruler's bottom to #timeline's bottom: the area you can actually see.
   * ⚠️ TEARDOWN IS A setTimeout, NOT animationend/finish — kept from #571: animations do not advance in a
   * backgrounded tab, and a node waiting for them would live for as long as the app does.
   * ⚠️ ONLY transform AND opacity ARE ANIMATED on the colour layer (plus stroke-dashoffset on a few SVG paths), so
   * the press keeps running on the compositor while openAdd() builds the menu on the main thread. */
  /* bottom-centre → up both sides → meet at the top. 360, not the 620 first drawn: the plan's ASK 2 (a) paired it with a
     300 ms menu hold. The hold is gone (queue 981 — the menu opens at once, see openFromArea), and 360 stays: it is the
     length of the add sheet's own swing (fm-hinge-up, 360 ms), and the same lap now runs round the MENU's edges as it
     comes up, so the lights meet at its top just as it lands. */
  const FX_PULSE_TRAVEL = 360;
  const FX_PULSE_MS = 1100;      // …then the trail fades out
  const FX_PRESS_MS = 950;
  const FX_CALM_MS = 260;        // reduced motion: one short fade, no travel, no growth
  const FX_MAX = 3;              // live colour layers; a drum-roll of taps cannot pile up nodes
  const SVGNS = 'http://www.w3.org/2000/svg';
  let fxSafeBottom = null;
  let fxSeq = 0;
  function fxReduced() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; }
  }
  /* env(safe-area-inset-bottom) as a number: the pulse's bottom corners must clear the iPhone's rounded screen
     corners, which a desktop never has. Read once — it does not change while the app runs in one orientation. */
  function fxSafeBottomPx() {
    if (fxSafeBottom !== null) return fxSafeBottom;
    const p = document.createElement('div');
    p.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom,0px)';
    document.body.appendChild(p);
    fxSafeBottom = parseFloat(getComputedStyle(p).paddingBottom) || 0;
    p.remove();
    return fxSafeBottom;
  }
  /* THE AREA — what he calls the touch pad: #timeline's box below the sticky ruler row. One function, used by the
     outline, the colour and the keyboard ring alike, so the three cannot disagree about where the edges are. */
  function emptyArea(tl) {
    const r = tl.getBoundingClientRect();
    const ruler = document.getElementById('tl-rulerrow');
    const top = ruler ? Math.min(r.bottom, Math.max(r.top, ruler.getBoundingClientRect().bottom)) : r.top;
    return { left: r.left, top: top, width: tl.clientWidth || r.width, height: r.bottom - top, bottom: r.bottom };
  }
  function fxHost(a, cls) {
    const panel = document.getElementById('timeline-panel');
    if (!panel) return null;
    const pr = panel.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'tl-areafx ' + cls;
    el.setAttribute('aria-hidden', 'true');
    el.style.left = (a.left - pr.left - panel.clientLeft) + 'px';
    el.style.top = (a.top - pr.top - panel.clientTop) + 'px';
    el.style.width = a.width + 'px';
    el.style.height = a.height + 'px';
    panel.appendChild(el);
    return el;
  }
  function fxTeardown(el, ms) { setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, ms); }
  // #571's keyboard, kept: every spot has its own colour and the same spot always answers the same way.
  function fxHue(a, x, y) { return Math.round(((x - a.left) / a.width) * 300 + ((y - a.top) / a.height) * 60) % 360; }

  /* ---- THE OUTLINE: two lights race up BOTH sides from the bottom-middle and meet at the top-centre ----
     His two briefs in one shape: #616 *"pulse from the bottom to the top and actually go across the top line"*, and
     now *"all the way around it not just like all the lines appear at once"*. Each half is its own <path>, so both
     lights cover the same distance and meet exactly at the top-centre. A drawn-on trail follows each head and fades
     once they meet — the lines GO AWAY (his clause 5).
     WHERE THEY START: ONE PLACE, THE BOTTOM-MIDDLE (queue 964, decided 11 Oct). From v17.12 two starts played at random
     (queue 974): the bottom-middle, and the point of the edge nearest his finger. On 11 Oct the PM decided it under his
     standing rule (#1130, "Go through each one and see where it's an obvious yes"; he can overrule): *"Aurora, with the
     outline starting at the bottom middle; the other variants are removed."* So the nearest-edge start — its rim walk and
     its cut half a perimeter away — is DELETED, not left behind a flag (#974: the losers go when he picks). Its code is
     still in git (v17.55) if he ever asks for it back.
     SVG dashes, not a conic gradient: a conic maps ANGLE, and on a 380x365 box it would crawl and then snap across
     the corners (the #616 note makes the same argument for the slim row). A dash moves at constant speed along the
     real perimeter at any aspect ratio. Lengths come from getTotalLength() in px — not `pathLength`, which older
     WebKit ignored for dashes. */
  /* IN is how far inside the box the line runs, rt its top corners' radius. The area uses 4 and 14; the add menu's rim
     (queue 981) runs right ON its edge, round its own 16px corners. */
  function fxRim(W, H, sb, IN, rt) {
    IN = IN === undefined ? 4 : IN;
    return { x0: IN, x1: W - IN, T: IN, B: H - Math.max(IN, Math.round(sb * 0.6)), rt: rt === undefined ? 14 : rt, rb: sb > 0 ? 34 : 14, cx: W / 2 };   // big bottom corners clear the phone's rounded screen
  }
  /* The two halves of the rim, one up each side: bottom-centre → corner → side → corner → top-centre. */
  function fxHalves(g) {
    const half = function (s) {   // s = -1 left, +1 right
      const xe = s < 0 ? g.x0 : g.x1, sw = s < 0 ? 1 : 0;
      return 'M' + g.cx + ',' + g.B + ' L' + (xe - s * g.rb) + ',' + g.B + ' A' + g.rb + ',' + g.rb + ' 0 0 ' + sw + ' ' + xe + ',' + (g.B - g.rb) +
        ' L' + xe + ',' + (g.T + g.rt) + ' A' + g.rt + ',' + g.rt + ' 0 0 ' + sw + ' ' + (xe - s * g.rt) + ',' + g.T + ' L' + g.cx + ',' + g.T;
    };
    return { a: half(-1), b: half(1), from: [g.cx, g.B], meet: [g.cx, g.T] };
  }
  function areaPulse(a) {
    const host = fxHost(a, 'tl-areafx--pulse');
    if (!host) return null;
    const W = a.width, H = a.height;
    fxLap(host, W, H, fxHalves(fxRim(W, H, fxSafeBottomPx())));
    fxTeardown(host, FX_PULSE_MS + 150);
    return host;
  }
  /* THE LAP ITSELF — two lit heads with drawn-on trails, one per half; where they meet they simply fade (queue 1131: Ezra,
     11 Oct, "get rid of the little white glow burst thing that happens when the glow lines … touch another" — the soft
     white flash that used to bloom there is gone). Shared by the
     area's outline and the add menu's rim (queue 981), so the two are the same light by construction: same colours,
     same glow, same speed. W x H is the box the halves were drawn in; the svg fills `host`. */
  function fxLap(host, W, H, halves) {
    const mx = halves.meet[0], my = halves.meet[1];
    const id = 'fxp' + (++fxSeq);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    // numbers and constants only — nothing user-supplied reaches this markup
    svg.innerHTML = '<defs><linearGradient id="' + id + 't" x1="' + halves.from[0] + '" y1="' + halves.from[1] + '" x2="' + mx + '" y2="' + my + '" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0" stop-color="#5ac7ed"/><stop offset=".55" stop-color="#96e8ff"/><stop offset="1" stop-color="#c9b8ff"/></linearGradient></defs>';
    host.appendChild(svg);   // attached BEFORE getTotalLength — detached paths measure 0 in some engines
    const ease = 'cubic-bezier(.33,0,.2,1)';
    const travelEnd = FX_PULSE_TRAVEL / FX_PULSE_MS;
    [halves.a, halves.b].forEach(function (d) {
      const mk = function (cls, stroke, w, op) {
        const p = document.createElementNS(SVGNS, 'path');
        p.setAttribute('class', cls); p.setAttribute('d', d); p.setAttribute('fill', 'none');
        p.setAttribute('stroke', stroke); p.setAttribute('stroke-width', w); p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-opacity', op);
        svg.appendChild(p);
        return p;
      };
      const trails = [mk('fx-trail', 'url(#' + id + 't)', 6, 0.22), mk('fx-trail', 'url(#' + id + 't)', 1.6, 1)];
      const heads = [[mk('fx-head', '#5ac7ed', 10, 0.22), 110], [mk('fx-head', '#96e8ff', 5, 0.45), 70], [mk('fx-head fx-core', '#f2fdff', 2.4, 1), 40]];
      const L = trails[1].getTotalLength();
      trails.forEach(function (tp) {
        tp.style.strokeDasharray = L + ' ' + L;
        tp.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: FX_PULSE_TRAVEL, easing: ease, fill: 'forwards' });
        tp.animate([{ opacity: 0.95 }, { opacity: 0.95, offset: travelEnd }, { opacity: 0 }], { duration: FX_PULSE_MS, fill: 'forwards' });
      });
      heads.forEach(function (hd) {
        const p = hd[0], len = hd[1];
        p.style.strokeDasharray = len + ' ' + (L * 2);
        p.animate([{ strokeDashoffset: len }, { strokeDashoffset: len - L }], { duration: FX_PULSE_TRAVEL, easing: ease, fill: 'forwards' });
        p.animate([{ opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: (FX_PULSE_TRAVEL - 40) / FX_PULSE_MS },
          { opacity: 0, offset: (FX_PULSE_TRAVEL + 140) / FX_PULSE_MS }, { opacity: 0 }], { duration: FX_PULSE_MS, fill: 'forwards' });
      });
    });
    return svg;
  }

  /* ---- THE COLOUR: "AURORA", EVERY PRESS (queue 964, decided 11 Oct) ----
     The plan drew three (tools/design/plans/2026-09-26-emptytap/: A Aurora in prod-areafx.js, B Rings and sparks and C
     Key ripple in prod-press-BC.js), and from v17.12 all three played, one at random per press (queue 974 — Ezra, 28 Sep:
     *"make them all happen in the app but it's just random which one so I can decide which is best over use time"*).
     On 11 Oct the PM decided it under his standing rule (#1130; he can overrule): *"Aurora, with the outline starting at
     the bottom middle; the other variants are removed."* So B and C are DELETED, not left behind a flag, and FM.variant
     is no longer asked — nothing here is chosen any more. Their code is still in the plan folder and in git (v17.55).
     Six soft colour curtains leave the finger and spread to fill the WHOLE area (clause 4: *"not just a small little
     touch thing … cook up the whole area"*), over a tint of the same palette, with a white-hot flash where he touched.
     The palette starts at the hue of the spot he pressed (#571's keyboard). Everything is transform and opacity on eight
     elements; `mix-blend-mode: screen` on the layer makes colour ADD light to the dark wash instead of greying it, and
     leaves the white caption white. */
  function areaPress(a, x, y) {
    const host = fxHost(a, 'tl-areafx--press');
    if (!host) return null;
    const W = a.width, H = a.height, lx = x - a.left, ly = y - a.top, h = fxHue(a, x, y), N = 6;
    host.dataset.x = String(Math.round(lx)); host.dataset.y = String(Math.round(ly)); host.dataset.h = String(h);
    const add = function (cls, css) { const d = document.createElement('div'); d.className = cls; d.style.cssText = css; host.appendChild(d); return d; };
    const tint = add('fx-tint', 'width:' + W + 'px;height:' + H + 'px;background:linear-gradient(90deg,hsla(' + h + ',95%,55%,.20),hsla(' +
      (h + 80) + ',95%,55%,.16),hsla(' + (h + 160) + ',95%,55%,.20))');
    tint.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: FX_PRESS_MS, fill: 'both' });
    const CW = Math.round(W / 2.6), CH = Math.round(H * 1.5);
    for (let i = 0; i < N; i++) {
      const hh = (h + i * 42) % 360;
      const tx = W * (i + 0.5) / N, drift = (i % 2 ? 1 : -1) * 18;
      const c = add('fx-curtain', 'width:' + CW + 'px;height:' + CH + 'px;background:radial-gradient(closest-side,hsla(' + hh + ',100%,70%,.95),hsla(' +
        (hh + 18) + ',100%,60%,.55) 45%,hsla(' + (hh + 30) + ',100%,55%,0) 100%)');
      const y0 = ly - CH / 2, y1 = H / 2 - CH / 2;
      c.animate([
        { transform: 'translate(' + (lx - CW / 2) + 'px,' + y0 + 'px) scale(.12,.18)', opacity: 0 },
        { transform: 'translate(' + (tx - CW / 2) + 'px,' + y1 + 'px) scale(.85,.9)', opacity: 0.95, offset: 0.32 },
        { transform: 'translate(' + (tx - CW / 2 + drift) + 'px,' + y1 + 'px) scale(1.15,1.05) skewX(' + (drift / 3) + 'deg)', opacity: 0 }
      ], { duration: FX_PRESS_MS, delay: Math.abs(tx - lx) / W * 90, easing: 'cubic-bezier(.2,.75,.3,1)', fill: 'both' });
    }
    const core = add('fx-core', 'width:160px;height:160px;background:radial-gradient(closest-side,rgba(255,255,255,.95),hsla(' + h +
      ',100%,78%,.6) 38%,hsla(' + h + ',100%,70%,0))');
    core.animate([{ transform: 'translate(' + (lx - 80) + 'px,' + (ly - 80) + 'px) scale(.15)', opacity: 1 },
      { transform: 'translate(' + (lx - 80) + 'px,' + (ly - 80) + 'px) scale(1.4)', opacity: 0 }],
      { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both' });
    fxTeardown(host, FX_PRESS_MS + 200);
    return host;
  }

  /* Asked the OS for less motion: the press is still ACKNOWLEDGED — a flat wash of the spot's colour and a still
     outline, faded in and out once. Nothing travels, nothing grows. (#571 showed nothing at all here.) */
  function areaCalm(a, x, y) {
    const host = fxHost(a, 'tl-areafx--calm');
    if (!host) return null;
    const h = fxHue(a, x, y);
    host.dataset.h = String(h);
    host.style.background = 'hsla(' + h + ',90%,60%,.16)';
    host.style.boxShadow = 'inset 0 0 0 1.5px rgba(150,232,255,.75)';
    host.style.borderRadius = '14px';
    host.animate([{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: FX_CALM_MS, easing: 'ease-out', fill: 'forwards' });
    fxTeardown(host, FX_CALM_MS + 120);
    return host;
  }

  /* THE ONE ENTRY POINT — the pointerdown listener in bindEmptyTap calls this, and so does the suite. */
  function areaFx(tl, clientX, clientY) {
    if (!tl) return;
    const a = emptyArea(tl);
    if (!(a.width > 0) || !(a.height > 0)) return;
    const panel = document.getElementById('timeline-panel');
    if (!panel) return;
    if (fxReduced()) {
      if (!panel.querySelector('.tl-areafx--calm')) areaCalm(a, clientX, clientY);
      return;
    }
    // one lap at a time: a second tap mid-lap does not restart it (a restart reads as a jump)
    if (!panel.querySelector('.tl-areafx--pulse')) areaPulse(a);
    if (panel.querySelectorAll('.tl-areafx--press').length < FX_MAX) areaPress(a, clientX, clientY);
  }

  /* ---- THE MENU OPENS AT ONCE — AND THE LIGHTS GO ROUND IT (queue 981) --------------------------------------------
     Ezra, 29 Sep: *"I actually have a problem with every animation when you press on the tap here to start creating
     area, that being the menu takes too long to pop up - since the menu is clear anyways, it doesnt matter if it pops up
     straight away as you can see the animations underneath. Maybe when u fix this make sure the white lines on the
     borders that glow, appear on the edges of the add menu as it loads up"*.
     That answers #964's ASK 2 ("how long does the menu wait?") with NO WAIT. The 300 ms hold counted from the press is
     gone, with its timer, its cancel-on-leave listener and HOLD_MS: the tap opens the menu in the same task as its click,
     exactly like the + on a project with layers. The colour keeps playing — it lives in #timeline-panel, which opening
     the menu never touches, and the glass sheet (82% tint + blur) lets it through.
     THE LIGHTS: the area's outline would now run UNDER the menu, blurred, and meet under it. So the lap moves onto the
     menu: the same two lights (fxLap — same colours, glow and speed) run round #add-sheet's own rim while it swings up
     (fm-hinge-up is 360 ms, the lap's length), meet at its top as it lands, and fade; the area's lap hands over by
     fading out, so there is one set of lights, not a sharp one over a blurred echo. The rim is a CHILD of the sheet so
     it rides the swing with it, and it starts where the area's does: the bottom-middle (#964's pick, 11 Oct — the
     nearest-edge start is gone, so a press no longer has to hand its finger's position on to the menu).
     Reduced motion: no lights at all — the menu still opens at once (on its plain slide).
     Nothing can open behind Home any more: there is no timer left to fire after he has gone. The check below stays for
     the one path that is not a tap — Enter on a row that kept focus after he left.
     ⚠️ THE ARRIVING MENU TAKES NO TAPS (#981 review). Opened in the tap's own click, the sheet covers the area ~90 ms
     into its 360 ms swing, so the SECOND tap of a quick double-tap landed on whichever card had swung under the finger —
     measured with real touches at 390x844: a Captions layer added, or Custom shape's drawing bar opened. The #964 hold
     had absorbed that (a second press re-armed it). So while the sheet is still arriving its CONTENTS are not
     hit-testable (`.is-arriving`, styles.css); the sheet itself still is, so the tap-away in js/app.js sees a tap ON the
     menu and leaves it open. The guard lasts as long as the sheet's own arrival — the swing, or the plain slide under
     reduced motion, read from its running animations rather than a copied number — and never less than a double-tap's
     window; a press that began inside it has its click stopped too (see guardArrival).
     And an already-open menu is not re-lit: Enter again on the row (it keeps focus) would have run a fresh lap round a
     settled menu. The lights are for the menu AS IT LOADS UP. */
  const RIM_IN = 1.5;       // the rim runs this far inside the sheet's border box: ON the edge, not beside it
  /* ---- QUEUE 1084 (half a): ON THE EMPTY PROJECT THE MENU GROWS OUT OF WHERE HE TAPPED ----
     His pick, 7 Oct: "i want the circle one for when a project is empty". This is the one door that asks js/mobile.js to
     grow it (openAdd's `grow`); the setting, reduced motion and the phone test are decided there, so with the setting off
     the menu opens exactly as it did. The origin is the finger; a key has no finger, so it is the big +'s centre (the
     control it opens from) — and a scripted click with no point the same.
     THE LIGHTS HAND OVER ONCE: the area's own outline lap fades in 160 ms as the circle starts (the #981 hand-over,
     unchanged), and the menu's rim lap (menuRim) does NOT run on a menu that is growing — the circle's lit edge
     (.add-grow-ring) is the glowing line now, on the edge of the shape as it loads up. Two shapes of light at once is the
     clash his clause 4 names. The Aurora colour keeps playing under the see-through menu, as #981 clause 2 asked. */
  function growOrigin(e, ctl) {
    if (e && e.type !== 'keydown' && isFinite(e.clientX) && isFinite(e.clientY) && (e.clientX || e.clientY)) return { x: e.clientX, y: e.clientY };
    const plus = (ctl && ctl.querySelector && ctl.querySelector('.tl-addrow-plus')) || document.querySelector('.tl-addrow .tl-addrow-plus');   // #1330 EE3: the big + with the look off, the slim row's + over the waiting tracks
    const box = plus || ctl;
    if (!box || !box.getBoundingClientRect) return null;
    const r = box.getBoundingClientRect();
    return (r.width > 0 || r.height > 0) ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }
  function openFromArea(origin) {
    const wait = waitingTracks();   // #1330 EE3: from the bare timeline round the waiting tracks, the same circle and the same guard; the lights below belong to the old empty screen
    if (!(wait || isEmptyStart()) || (FM.home && FM.home.isOpen && FM.home.isOpen())) return;
    if (!(FM.mobile && FM.mobile.openAdd)) return;
    const sheet = document.getElementById('add-sheet');
    const wasOpen = !!(sheet && sheet.classList.contains('open'));
    FM.mobile.openAdd({ grow: true, origin: origin || growOrigin(null, null) });   // queue 1084: mobile.js grows it only if the setting is on
    if (!sheet || !sheet.classList.contains('open')) return;   // a Viewer adds nothing (openAdd refused), so no lights
    if (wasOpen) return;                                          // nothing is arriving: no guard, no second lap
    guardArrival(sheet);
    if (wait) return;
    const grown = sheet.classList.contains('add-grow');           // queue 1084: the circle's edge is the light, so no rim lap
    if (grown) [].slice.call(sheet.querySelectorAll('.add-sheet-rim')).forEach(function (n) { n.remove(); });
    else if (!menuRim(sheet)) return;
    // the area's lap hands over to the menu's (queue 1084: or to the circle's edge)
    const panel = document.getElementById('timeline-panel');
    const lap = panel && panel.querySelector('.tl-areafx--pulse:not(.is-handed-over)');
    if (lap) {
      lap.classList.add('is-handed-over');
      lap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
      fxTeardown(lap, 200);
    }
  }
  /* ---- QUEUE 1084 (half b): ON A PROJECT WITH LAYERS THE ROW ITSELF STRETCHES INTO THE MENU ----
     His pick, 7 Oct: "i want b for when u are pressing the add layer" — the redrawn D4b, built in js/mobile.js stretchAdd.
     This is the slim row's door; mobile.js decides (the Settings switch, a phone, motion allowed), so with the switch off
     this IS the plain openAdd() the row always made, and nothing below runs.
     CLAUSE 4, ONE LIGHT: the row's press band (#616, lit on pointerdown) stops the moment the row becomes the shape; the
     shape's moving edge (.add-stretch-edge) starts lit in the band's colours and carries that light out into the menu,
     instead of the band running on underneath it. No rim lap either (that is the empty screen's, menuRim).
     And the arriving menu takes no taps for as long as it is still arriving (guardArrival, as the empty screen's does). */
  function openFromRow(row, pulse) {
    if (!(FM.mobile && FM.mobile.openAdd)) return;
    const sheet = document.getElementById('add-sheet');
    const wasOpen = !!(sheet && sheet.classList.contains('open'));
    FM.mobile.openAdd({ grow: true, from: 'row', row: row });
    if (wasOpen || !sheet || !sheet.classList.contains('open') || !sheet.classList.contains('add-grow')) return;
    guardArrival(sheet);
    if (pulse) pulse.classList.remove('is-pulsing');
  }
  /* A double-tap's second tap comes within this of the first one's lift (the usual platform window). The guard never
     lifts sooner, so the plain 220 ms slide under reduced motion protects a double-tap as well as the 360 ms swing —
     measured with real touches at 390x844: with 220 ms a second press 229 ms after the first lift picked Custom shape. */
  const DOUBLE_TAP_MS = 300;
  function guardArrival(sheet) {
    let ms = DOUBLE_TAP_MS;   // …or what is left of the sheet's own arrival (fm-hinge-up, or the slide), if longer
    sheet.getAnimations().forEach(function (an) {
      const t = an.effect && an.effect.getComputedTiming ? an.effect.getComputedTiming() : null;
      if (t && isFinite(t.endTime)) ms = Math.max(ms, t.endTime - (+an.currentTime || 0));
    });
    /* A PRESS THAT BEGAN WHILE IT ARRIVED KEEPS NOTHING, EVEN IF IT LIFTS AFTER. A touch's click is hit-tested again at the
       lift, not where the press landed — measured: a second press on the arriving sheet, its lift a few ms after the guard
       came off, and the click went to the Captions card under it. So the click of a press begun during the arrival is
       stopped here, before it reaches any card. Once, on the sheet itself, capture phase. */
    if (!sheet._arriveHooked) {
      sheet._arriveHooked = true;
      sheet.addEventListener('pointerdown', function () { sheet._arrivePressAt = sheet.classList.contains('is-arriving') ? performance.now() : 0; }, true);
      sheet.addEventListener('click', function (e) {
        const at = sheet._arrivePressAt;
        sheet._arrivePressAt = 0;
        if (at && performance.now() - at < 1500) { e.stopPropagation(); e.preventDefault(); }
      }, true);
    }
    clearTimeout(sheet._arriveTimer);
    sheet.classList.add('is-arriving');
    sheet._arriveTimer = setTimeout(function () { sheet._arriveTimer = 0; sheet.classList.remove('is-arriving'); }, Math.ceil(ms));
  }
  function menuRim(sheet) {
    [].slice.call(sheet.querySelectorAll('.add-sheet-rim')).forEach(function (n) { n.remove(); });
    if (fxReduced()) return null;
    // the LAYOUT box — offset* ignore the swing's transform, which is mid-flight right now
    const W = sheet.offsetWidth, H = sheet.offsetHeight;
    if (!(W > 0) || !(H > 0)) return null;
    const host = document.createElement('div');
    host.className = 'add-sheet-rim';
    host.setAttribute('aria-hidden', 'true');
    host.style.left = -sheet.clientLeft + 'px'; host.style.top = -sheet.clientTop + 'px';   // over the border, not inside it
    host.style.width = W + 'px'; host.style.height = H + 'px';
    sheet.appendChild(host);
    const r = parseFloat(getComputedStyle(sheet).borderTopLeftRadius) || 16;
    fxLap(host, W, H, fxHalves(fxRim(W, H, fxSafeBottomPx(), RIM_IN, Math.max(0, r - RIM_IN))));
    fxTeardown(host, FX_PULSE_MS + 150);
    return host;
  }
  FM._areaFx = { area: emptyArea, fire: areaFx, PULSE_MS: FX_PULSE_MS, PULSE_TRAVEL: FX_PULSE_TRAVEL, PRESS_MS: FX_PRESS_MS, CALM_MS: FX_CALM_MS, MAX: FX_MAX, RIM_IN: RIM_IN };
  FM._isEmptyStart = isEmptyStart;   // seam: the suite asks the real condition, not a copy of it

  const PLUS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.6v12.8M5.6 12h12.8"/></svg>';   // the add row's + and, #1330 EE3, a waiting slot's: one drawing
  function buildAddRow() {
    /* TWO RENDERINGS, ONE IDEA (queue 294, clause 7). On a phone it is a layer: "an actual full layer".
       On PC he asked for something smaller — "instead of being like an actual full layer and like taking
       up all that face on the timeline instead it could just be a line between layers to signify where
       you're going to add" — because the desktop timeline shows many more rows and a full one would cost
       real estate the phone can spare. Same element, same index, same drag: only the skin differs. */
    const phone = isPhoneNow();
    /* #1330 EE3: OVER THE WAITING TRACKS A COMPUTER DRAWS THE PHONE'S ROW TOO, its + in the head column above theirs. The line, its
       words and its three hint lines say where between the layers the next one goes, and there are no layers yet. */
    const wait = waitingTracks(), line = !phone && !wait;
    const row = document.createElement('div');
    /* NOT a `.track-row`, deliberately. It carried that class while it was phone-only and nothing
       noticed; the moment it appeared on the desktop too, a grouping test counting rows found one more
       than there were layers and failed — correctly, because the app was telling it there was an extra
       track. Everything that walks the timeline asks for `.track-row`, and this is not one: it has no
       layer, no clip, no index. It brings its own layout instead of borrowing that class's. */
    /* EMPTY PROJECT → the row IS the timeline (queue 326). His words: "make the tap to start creating
       button actually take up the whole timeline while the projects empty and have it so the plus button
       is big and in the middle, this should make it very apparent and obvious for beginners on how to
       start". Only while there is nothing to show: the moment a clip exists it goes back to the slim row,
       which is the state his second screenshot shows and which must not change. */
    const empty = isEmptyStart();
    /* AND THE PLAYHEAD GOES WITH IT (queue 354). Ezra, with a screenshot of exactly this: "Hide the
       player head while the add button is big". The fixed-centre line is drawn straight down through
       the + and through the label, and in an empty project it is pointing at nothing — there is no
       clip to scrub past it, so it is a ruler over a blank page sitting on top of the one control that
       matters. The flag goes on the PANEL rather than on the row because #tl-centerline is a sibling
       of #timeline, not a descendant of it, so a class on the row could never reach it — and it is
       applied from buildTracks, not from here, because this function does not run in every state the
       flag has to be right in. See isEmptyStart above. */
    row.className = 'tl-addrow' + (line ? ' tl-addrow--line' : '') + (empty ? ' tl-addrow--empty' : '') + (addDragging ? ' tl-addrow-dragging' : '');
    row.setAttribute('role', 'button');
    row.tabIndex = 0;
    row.setAttribute('aria-label', line ? 'Where new layers go: click to add, drag to move' : phone ? addRowLabel() : 'Click to add a layer');
    const inner = document.createElement('div');
    inner.className = 'tl-addrow-inner';
    /* AN SVG CROSS, NOT THE CHARACTER "+" (queue 296). His report was that it "isn't centred inside the
       circle", and it was not: flex centring centres the LINE BOX, and where a glyph's ink sits inside
       that box is up to the font — so it can look level on one screen and high on another. Exactly the
       same finding as the × and the magnifier in queue 209, which were fixed the same way. Two strokes
       about (12,12) are symmetric by construction, so no font can move them again. */
    /* THE PRESS PULSE (queue 616). Ezra: *"when you press on the timeline add area it has those lines
       pulse from the bottom to the top and actually go across the top line and not cut off on the
       sides, with a really clean a good animation inspired by the lines that we have circle around the
       project you have open"*.
       ⚠️ A REAL ELEMENT, NOT `::after`. The row's `::before` already carries the resting decoration and
       is switched OFF entirely in the empty state
       (`#timeline-panel.tl-empty-start .tl-addrow--empty::before { content: none }`) — and the empty
       state is precisely the screen he photographed. A child element is drawn in both states, spans the
       WHOLE row rather than stopping at the project's end, and leaves the queue-550/551 bounding of the
       resting box alone. */
    const pulse = document.createElement('span');
    pulse.className = 'tl-addrow-pulse';
    pulse.setAttribute('aria-hidden', 'true');

    const plus = document.createElement('span');
    plus.className = 'tl-addrow-plus';
    plus.innerHTML = PLUS_SVG;
    const label = document.createElement('span');
    label.className = 'tl-addrow-label'; label.textContent = line ? 'New layers go here' : row.getAttribute('aria-label');
    /* THE + GETS THE HEAD COLUMN, THE TEXT GETS THE LANE (queue 417). Ezra: "Re design the add layer to
       make it cut off at the line all the others cut off at and make it so on the left over the line the
       plus button will be there and centred and on the right will be the text saying tap here to add
       layer."
       Every other row is head + lane, split by a rule at `--head-w`; this one was a single box with both
       marks huddled at the left, which is why it never lined up with anything. Wrapping the + in a box of
       exactly `--head-w` puts the divider on the same pixel as every other row's by construction rather
       than by a number copied here. */
    const head = document.createElement('span');
    head.className = 'tl-addrow-head';
    head.appendChild(plus);
    inner.append(head, label);
    row.appendChild(inner);
    row.appendChild(pulse);
    /* FIRED ON POINTERDOWN, not on click (queue 616). He said *"when you press"*, and press is the
       moment the finger lands — waiting for click would start the light after the sheet has already
       begun opening, which is the half-beat that makes an animation feel bolted on.
       The class is removed on animationend so a second press replays it; without that the animation
       runs once and every later press does nothing. */
    const firePulse = () => {
      pulse.classList.remove('is-pulsing');
      void pulse.offsetWidth;                 // reflow, so re-adding the class restarts the animation
      pulse.classList.add('is-pulsing');
    };
    pulse.addEventListener('animationend', () => pulse.classList.remove('is-pulsing'));
    // queue 964: on the empty screen the AREA pulse answers a press; this row-sized band would be a second box
    if (!empty) row.addEventListener('pointerdown', firePulse);
    /* #1243 G7 — his words: "when you tap on the tap to add layer… the bottom line goes solid, but the top line stays dotted…
       tap and hold… you can notice that." The press used to be the row's :hover (sticky on a phone), which lit the ROW's own
       border — dashed on three sides, the solid separator on the fourth — round the separate dashed box. Now the press is a
       class while the finger is down, and it lights only the dashed box (::before, styles.css): all four edges go solid. */
    if (!empty) {
      const unpress = () => row.classList.remove('is-pressed');
      row.addEventListener('pointerdown', () => row.classList.add('is-pressed'));
      ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(ev => row.addEventListener(ev, unpress));
    }
    const open = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      /* On a phone this is the sheet the + button used to open. On PC there is no + and no sheet — the
         add menu IS the inspector band whenever nothing is selected — so "open the add menu" is a
         deselect. Clause 9: "you would just click on them line". */
      if (phone) {
        // queue 1084: on the empty screen the menu grows from the finger — or, for a key (no finger), from this row's big +
        if (empty) openFromArea(growOrigin(e, row));   // queue 981: at once, with the lights on the menu's edges (the empty screen only)
        else openFromRow(row, pulse);   // queue 1084 b: the row stretches into the menu (switch on); off, the plain openAdd() it always was
      }
      else if (wait) openPanelMenu(e);   // #1330 EE3: nothing is chosen over an empty project, so a deselect alone would show nothing
      else if (FM.selectLayer) FM.selectLayer(null);
    };
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') open(e);
      else if (e.key === 'Tab' && row.matches(':focus-visible')) e.stopPropagation();   // #1389: Tab brought him here, so it takes him on, to the eyes or out
    });
    if (!line) {
      row.addEventListener('click', open);
      row.appendChild(buildAddGrip(row));      // ≡ on the right, like every other row
      if (wait) row.lastChild.setAttribute('aria-disabled', 'true');   // #1330 EE3: nothing to drag it past yet. Dim, and a press on it is the row's (editor.css)
    } else {
      attachLineDrag(row, open);               // the line is both the button and the handle
      /* THE THREE LINES AS A HINT, NOT A HANDLE (queue 307, clauses 2 and 3). His words: *"when you're
         hovering over it the three lines of the right sho[w] up but you don't need to grab it from the
         three lines. It's just there to demonstrate that you can move it and also maybe just make it
         through the three lines extend out a bit longer and then like slowly fade out so it's like the
         whole thing is like you can drag it from anywhere"*.
         So this is deliberately NOT `buildAddGrip`, which is the phone's real handle and owns its own
         pointer listeners. Dragging from anywhere already worked on PC — `attachLineDrag` is on the row
         — and what was missing was any sign of it. A second element that also captured the pointer
         would take the gesture away from the row and make the hint the only place that worked, which is
         the opposite of what he asked for. It carries no listeners and no pointer events at all. */
      const hint = document.createElement('div');
      hint.className = 'tl-addrow-hint';
      hint.setAttribute('aria-hidden', 'true');
      hint.innerHTML = '<span></span><span></span><span></span>';
      row.appendChild(hint);
    }
    /* ⚠️ THE TINT AND THE DASHES STOP AT THE HEAD DIVIDER, AND END WITH THE PROJECT (queue 550 clause 1
       and queue 551). Ezra, twice, from one annotated screenshot:
         *"that line should stop the blue dotted lines and blue background but keep the plus"*
         *"Make the add layer also end at the end of the project and not the end of the screen, so you
          can see easier when the actual project has hit its end"*
       Both describe the same rectangle, so they are one measurement. The ROW keeps its full width — the
       ＋ lives in the head column and must not move — and the decoration moves onto a pseudo-element
       spanning [row edge, project end], which is what --ar-x0 / --ar-x1 carry. (It spanned
       [divider, project end] between v12.66 and v12.80; see the note on x0 below — he asked for the left
       half back.)
       ⚠️ MEASURED at 380px rather than derived: the head is **66px** there while `--head-w` says 82px
       (the phone overrides it), so reading the variable would have put the line 16px wrong. Clips sit at
       `PAD + t * pxPerSec()` inside the lane, so the project's end is head + PAD + duration x pps.
       Read off the live head for exactly that reason. */
    row._place = function () {   // #508: called by buildTracks when every row is in (see there)
      const firstHead = tracksEl.querySelector('.track-head');
      const headW = firstHead ? firstHead.getBoundingClientRect().width : 0;
      const dur = Math.max(0, (FM.scene.project && FM.scene.project.duration) || 0);
      /* ⚠️ x0 IS 0, NOT THE DIVIDER — HE REVOKED THAT HALF (queue 567, 26 Aug). Queue 550 clause 1 asked
         for the dashes and tint to STOP at the head divider, and that shipped at v12.66. Having lived
         with it he asked for it back: *"I actually kinda preferred it how it was when it went over the
         line of the left, the right side being cut off is good but can you undo what I said?"*
         So the decoration runs from the row's own edge again, straight over the divider, and `headW` is
         no longer read for the LEFT bound.
         ⚠️ **`x1` IS UNCHANGED AND MUST STAY** — that is queue 551, the right-hand end at the project's
         end, which he explicitly kept: "the right side being cut off is good". The two bounds came from
         one measurement and it would be easy to revert both together; do not.
         (The DIVIDER itself still runs the full height of this row — queue 550 clause 2, v12.74. That is
         the line, not the decoration, and it is not what he is talking about here.) */
      const x0 = 0;
      /* #1330 EE3: a 0 s project has no end to stop at, so over the waiting tracks the row ends with their slots, and never past the
         lane on screen (there is no strip to scroll there, and a box wider than it would make one). */
      const x1 = waitingTracks() ? HEAD_W + Math.min(laneViewW(), PAD + WAIT_S * pxPerSec()) : headW + PAD + dur * pxPerSec();
      row.style.setProperty('--ar-x0', x0.toFixed(1) + 'px');
      // never shorter than a nub: a 0s project would otherwise draw a hairline with no bar beside the ＋
      row.style.setProperty('--ar-x1', Math.max(x0 + 24, x1).toFixed(1) + 'px');
    };
    return row;
  }

  /* ON PC THE LINE IS BOTH (clauses 9 and 10): "you would just click on them line", and "then you can
   * drag it up and down". One element, two gestures, told apart by whether the pointer travelled — a
   * threshold rather than a timer, because a timer makes a deliberate click feel slow and a slow drag
   * feel like a click. Below the threshold the pointerup fires the click; past it the drag takes over
   * and the click is swallowed, or every reposition would also open the menu. */
  /* ONE THRESHOLD, BOTH DRAG PATHS (queue 678). It lived inside attachLineDrag, so the grip path had
     no threshold at all and treated a tap as a drag. Hoisted rather than copied: two numbers that are
     supposed to mean the same thing are exactly what #116 warns about. */
  const SLOP = 4;

  function attachLineDrag(row, open) {
    let down = false, moved = false, y0 = 0, motion = null, wantAt = 0;
    /* THE LIST SCROLLS WITH YOU (queue 411). Ezra: "On pc trying to drag down the add layer doesn't drag
       the screen down with it so you have to let go and then swipe down then pick it up again which is
       annoying."
       Every other vertical drag in this timeline already does this — the reorder handle and paint-select
       both arm an eased, time-based edge scroll — and this one, the newest, simply never got it. Same
       shape and the same numbers as those two (44px zone, 520px/s top speed, eased by depth², clamped dt
       so a stalled frame cannot lurch), so the three feel identical under the finger.
       The drop boundary is recomputed on every scrolled frame, not just on pointermove: with a still
       finger at the edge the rows travel underneath it, and a marker that only updated on movement would
       sit frozen while the list slid past.
       ⚠️ This is the THIRD local copy of this loop in the file. Extracting one helper is the right
       follow-up; doing it here would mean rewriting two working gestures at the same time as fixing a
       third, which is a worse trade than one more copy. */
    const EDGE = 44;
    let autoRAF = 0, lastEv = null, lastT = 0, scrollAcc = 0;
    const stopAuto = () => { if (autoRAF) cancelAnimationFrame(autoRAF); autoRAF = 0; lastT = 0; scrollAcc = 0; };
    function autoScroll(now) {
      autoRAF = 0;
      if (!down || !moved || !lastEv || !timelineEl || !motion) return;
      const vr = timelineEl.getBoundingClientRect(), y = lastEv.clientY;
      let dir = 0, depth = 0;
      if (y < vr.top + EDGE) { dir = -1; depth = (vr.top + EDGE - y) / EDGE; }
      else if (y > vr.bottom - EDGE) { dir = 1; depth = (y - (vr.bottom - EDGE)) / EDGE; }
      if (!dir) { lastT = 0; scrollAcc = 0; return; }
      depth = Math.min(1, depth); depth *= depth;
      const t = now || performance.now();
      const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;
      lastT = t;
      scrollAcc += dir * 520 * depth * dt;
      const step = Math.trunc(scrollAcc);
      if (step) {
        scrollAcc -= step;
        const b = timelineEl.scrollTop; timelineEl.scrollTop = b + step;
        if (timelineEl.scrollTop !== b) { wantAt = motion.boundaryAt(y); motion.to(wantAt, y - y0); FM.dragAddAt = wantAt; if (FM.syncAddSwitch) FM.syncAddSwitch(); }
      }
      autoRAF = requestAnimationFrame(autoScroll);
    }
    const move = (e) => {
      if (!down) return;
      lastEv = e;
      if (!moved && Math.abs(e.clientY - y0) < SLOP) return;
      if (!moved) {
        moved = true; addDragging = true; row.classList.add('tl-addrow-dragging');
        motion = addDragMotion(row); motion.begin();     // snapshot BEFORE anything moves
      }
      e.preventDefault();
      wantAt = motion.boundaryAt(e.clientY);
      motion.to(wantAt, e.clientY - y0);
      /* THE SWITCH MOVES WITH THE LINE, NOT AFTER IT (queue 924, clause 1). The phone's grip has published
         where the row is on every move since queue 438; this — the PC line, the other way to drag the add row —
         never did, so on a PC the switch sat still for the whole drag and jumped on release. Same channel, same
         rule, cleared in finish(). */
      FM.dragAddAt = wantAt;
      if (FM.syncAddSwitch) FM.syncAddSwitch();
      if (timelineEl) {
        const vr = timelineEl.getBoundingClientRect();
        if ((e.clientY < vr.top + EDGE || e.clientY > vr.bottom - EDGE) && !autoRAF) { lastT = 0; autoRAF = requestAnimationFrame(autoScroll); }
      }
    };
    const finish = () => {
      addDragging = false;
      row.classList.remove('tl-addrow-dragging');
      FM.addAt = wantAt;
      FM.dragAddAt = null;                        // the real index is authoritative again (queue 924)
      if (FM.syncAddSwitch) FM.syncAddSwitch();   // the switch leans with the DRAG too (queue 373 clause 6) — these two paths set addAt directly, not through moveAddMarker
      buildTracks();          // the ONE rebuild of the whole gesture, after the marker has landed
    };
    const end = (e) => {
      if (!down) return;
      down = false;
      stopAuto();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (moved && motion) { motion.settle(wantAt, finish); motion = null; }
      else if (!moved) open(e);
      moved = false;
    };
    row.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      down = true; moved = false; y0 = e.clientY;
      e.preventDefault();
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
  }

  /* The insertion point nearest the pointer, read off the LAYER rows on screen. Each row votes for the
   * boundary above it or below it depending on which half the pointer is in, which is the same rule a
   * drag-to-reorder uses and the reason it feels like one. Shared by the phone's ≡ grip and the PC
   * line, because two copies of this would be two things to keep agreeing about where "between" is. */
  function boundaryFor(clientY) {
    const rows = [].slice.call(tracksEl.querySelectorAll('.track-row'));
    if (!rows.length) return 0;
    const idxOf = (r) => {
      const hd = r.querySelector('.track-head');
      const i = hd ? parseInt(hd.dataset.idx, 10) : NaN;
      return isFinite(i) ? i : FM.scene.layers.length;
    };
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return idxOf(rows[i]);
      if (clientY < r.bottom) return idxOf(rows[i]) + 1;
    }
    return FM.scene.layers.length;
  }

  /* DRAGGING IT (queue 294, clauses 3, 6 and 10). "you can move this layer up and down like you can
   * move every other layer like you can press the three lines on the right side drag it up and down".
   * So it gets the same ≡ grip in the same place, and the grip — not the row — is what drags: the row
   * itself is one big tap target that opens the add menu, and a control that both opens a sheet and
   * reorders on the same gesture would fire the wrong one half the time.
   * The layers' own reorder is not reused, deliberately. That code moves an entry inside
   * scene.layers and is keyed by a layer index; this row is not a layer and moves nothing — it only
   * changes a number. Borrowing it would have meant teaching it about a row that has no layer, which
   * is how the two would drift. */

  /* ---- DRAGGING THE MARKER SMOOTHLY (queue 307, clause 4) ---------------------------------------
   * His words: *"make it so on PC and on mobile that when you're actually dragging the new layers go
   * here or add new layer thing… it should drag smoothly and like show the cool animation like when
   * I'm dragging layers because currently it kind of just jumps and it's a bit shitty looking"*.
   *
   * THE JUMP WAS THE REBUILD. Both drags did `FM.addAt = at; buildTracks()` on every pointermove —
   * so the marker did not move at all, the entire track list was thrown away and re-laid with the
   * marker in a different slot. That is a teleport by construction, and no amount of easing on the row
   * could have smoothed it, because the row you were looking at no longer existed a frame later.
   *
   * So nothing is rebuilt until the finger lifts. The marker follows the pointer on a transform, the
   * rows it passes glide aside to open a gap, and on release the marker glides into that gap before the
   * single real rebuild happens underneath it. That is the same three-part shape the layer reorder uses
   * — which is what he means by "the cool animation like when I'm dragging layers" — and it reuses that
   * feature's `.row-part` transition rather than declaring a second one that could be retuned alone.
   *
   * GEOMETRY IS SNAPSHOTTED AT THE START and never re-read, because every row is under a transform for
   * the rest of the gesture and `getBoundingClientRect` reports the TRANSFORMED box. Asking the live
   * DOM where the boundaries are, mid-drag, would be asking about positions the rows only hold because
   * of the drag itself — the answer would chase its own tail. `boundaryAt` is therefore the snapshot's
   * own copy of `boundaryFor`, and takes the same rule.
   * The marker's height is re-read each move rather than captured: on PC the line GROWS from 7px to
   * 24px when the dragging class lands, on a transition, so a height read at the start of the gesture
   * is the wrong one for every frame after it, and the gap would be a third of the marker.
   */
  function addDragMotion(rowEl) {
    /* ⚠️ IN CONTENT COORDINATES — the list's own, not the screen's (queue 924 review; the fault is #411's). Every position
       here was a viewport rectangle snapshotted at grab time, and the PC line's auto-scroll then scrolled the list under
       a still pointer and asked `boundaryAt` the same screen y against the same stale rectangles — so it answered the
       same slot every frame: the switch froze, the drop landed on the row that was under the pointer BEFORE the scroll,
       and the line drifted off the pointer. The layer reorder has worked in content coordinates for exactly this reason
       (acquire: "viewport top + scrollTop, so it stays valid through auto-scroll"). Same here: snapshot + scrollTop, and
       every query adds the scroll as it is NOW. With no scroll the numbers are the old ones exactly. */
    const scNow = () => (timelineEl ? timelineEl.scrollTop : 0);
    const sc0 = scNow();
    const rows = [].slice.call(tracksEl.querySelectorAll('.track-row')).map(r => {
      const hd = r.querySelector('.track-head');
      const i = hd ? parseInt(hd.dataset.idx, 10) : NaN;
      const b = r.getBoundingClientRect();
      return { el: r, idx: isFinite(i) ? i : FM.scene.layers.length, top: b.top + sc0, bottom: b.bottom + sc0 };
    });
    const markerTop = rowEl.getBoundingClientRect().top + sc0;
    const slot0 = FM.clampAddAt ? FM.clampAddAt() : (FM.addAt || 0);
    const markerH = () => rowEl.getBoundingClientRect().height;
    const shiftFor = (at, idx, h) => {
      if (at > slot0 && idx >= slot0 && idx < at) return -h;   // it was below the marker, now it is above
      if (at < slot0 && idx >= at && idx < slot0) return h;    // …and the other way
      return 0;
    };
    /* ⚠️ THIS RETURNED THE BOTTOM OF THE GAP AND `settle` USED IT AS THE TOP (queue 678, v14.52).
     * `below.top + shiftFor(...)` is the post-shift TOP of the row the marker lands ABOVE — which is
     * the far side of the opened gap. The marker is `h` tall and belongs on the near side, so the
     * target is that minus `h`. Wrong by exactly one marker-height at every position, in both
     * directions, and wrong even when you drop where you started.
     * 🔑 THE TELL THAT THIS IS A SLIP AND NOT A DELIBERATE OFFSET: the OTHER branch — the drop-at-the-
     * very-bottom case — already computes the correct value, because `shiftFor` returns -h there and
     * cancels it. So the one place it looked right was the bottom of the list, and everywhere else it
     * glided a row too far.
     * WHAT IT LOOKED LIKE: on release the add row sails PAST the gap it just opened, lands on top of
     * the row below, sits there for the 165ms settle, then snaps back when the rebuild runs. The
     * insertion index was always correct — so it reads purely as "it jumps at the end of every drag",
     * which is queue 307's complaint ("it kind of just jumps and it's a bit shitty looking") still
     * alive inside the code written to fix it. */
    const gapTop = (at, h) => {
      const below = rows.filter(r => r.idx >= at)[0];
      if (below) return below.top + shiftFor(at, below.idx, h) - h;
      const last = rows[rows.length - 1];
      return last ? last.bottom + shiftFor(at, last.idx, h) : markerTop;
    };
    const clear = () => { rows.forEach(r => { r.el.classList.remove('row-part'); r.el.style.transform = ''; }); rowEl.style.transform = ''; };
    return {
      any: rows.length > 0,
      boundaryAt(yv) {
        if (!rows.length) return 0;
        const y = yv + scNow();   // the pointer's SCREEN y, placed in the list as it is scrolled now
        for (let k = 0; k < rows.length; k++) {
          if (y < rows[k].top + (rows[k].bottom - rows[k].top) / 2) return rows[k].idx;
          if (y < rows[k].bottom) return rows[k].idx + 1;
        }
        return FM.scene.layers.length;
      },
      begin() { rows.forEach(r => r.el.classList.add('row-part')); },
      to(at, dy) {
        const h = markerH();
        rowEl.style.transform = 'translateY(' + Math.round(dy + (scNow() - sc0)) + 'px)';   // the list scrolled under the pointer: follow it
        rows.forEach(r => { r.el.style.transform = 'translateY(' + shiftFor(at, r.idx, h) + 'px)'; });
      },
      // Exposed so a test can compare the settle TARGET with where the marker actually comes to rest
      // after the rebuild. Those two must be the same number; that they were not is queue 678.
      targetTopFor(at) { return gapTop(at, markerH()) - scNow(); },   // on SCREEN, as the test measures the marker
      settle(at, done) {
        rowEl.classList.add('tl-addrow-settling');
        rowEl.style.transform = 'translateY(' + Math.round(gapTop(at, markerH()) - markerTop) + 'px)';
        setTimeout(() => { clear(); rowEl.classList.remove('tl-addrow-settling'); done(); }, 165);
      },
      abort() { clear(); },
    };
  }

  function buildAddGrip(row) {
    const grip = document.createElement('div');
    grip.className = 'tl-addrow-grip';
    grip.setAttribute('aria-label', 'Drag to choose where new layers go');
    grip.innerHTML = '<span></span><span></span><span></span>';
    let dragging = false, motion = null, wantAt = 0, y0 = 0, gripMoved = false;
    const move = (e) => {
      if (!dragging) return;
      /* ⚠️ A TAP IS NOT A DRAG (queue 678, v14.52). `motion` is built on POINTERDOWN here with no
       * threshold, and `end()` settled whenever `motion` existed — so simply TAPPING the grip ran the
       * whole landing animation: every row took `.row-part`, the marker glided a full row down, held
       * for 165ms and snapped back, for a gesture that changed nothing. On a phone that is the most
       * likely thing to do to a grip by accident, and it looks like the app lurching.
       * The PC line path has always had this guard (`if (moved && motion)`); the grip never did. Same
       * SLOP the line uses, so the two behave alike. */
      if (!gripMoved && Math.abs(e.clientY - y0) < SLOP) return;
      gripMoved = true;
      e.preventDefault();
      wantAt = motion ? motion.boundaryAt(e.clientY) : boundaryFor(e.clientY);
      if (motion) motion.to(wantAt, e.clientY - y0);
      /* AND THE SWITCH COMES WITH IT (queue 438, his second case: "or the main create layer").
         `wantAt` is already the live answer — the row is drawn at it on every move — but `FM.addAt` is
         not written until `finish`, deliberately: the drop settles with an animation and a cancelled
         drag must leave the index alone. Measured before this line: dragging the grip the length of the
         list left the switch on 0.50 for the whole gesture and then snapped it to 1.00 on release.
         Published on the same channel the layer reorder uses, so there is ONE rule for "where is the
         add row right now" rather than two that can disagree. */
      FM.dragAddAt = wantAt;
      if (FM.syncAddSwitch) FM.syncAddSwitch();
    };
    const finish = () => {
      addDragging = false;
      row.classList.remove('tl-addrow-dragging');
      FM.addAt = wantAt;
      FM.dragAddAt = null;                        // the real index is authoritative again
      if (FM.syncAddSwitch) FM.syncAddSwitch();   // the switch leans with the DRAG too (queue 373 clause 6) — these two paths set addAt directly, not through moveAddMarker
      buildTracks();          // the ONE rebuild of the whole gesture (queue 307 clause 4)
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (gripMoved && motion) { const m = motion; motion = null; m.settle(wantAt, finish); }
      else { if (motion) { motion.abort(); motion = null; } addDragging = false; row.classList.remove('tl-addrow-dragging'); FM.dragAddAt = null; if (FM.syncAddSwitch) FM.syncAddSwitch(); }
      gripMoved = false;
    };
    grip.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();      // never let the grip's press also open the add menu
      dragging = true; addDragging = true; y0 = e.clientY;
      wantAt = FM.clampAddAt ? FM.clampAddAt() : (FM.addAt || 0);
      row.classList.add('tl-addrow-dragging');
      motion = addDragMotion(row); motion.begin();
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
    grip.addEventListener('click', (e) => { e.stopPropagation(); });
    return grip;
  }
  /* PHONE ONLY so far. His PC half is a different shape — "instead of being like an actual full layer…
     it could just be a line between layers" — and is not built yet; on a desktop the add menu is
     already a permanent panel rather than a button, so nothing there is replaced by this. */
  /* A GROUP CONTEXT WHOSE GROUP IS GONE IS NOT A GROUP CONTEXT (queue 307, clause 1). His report:
     *"Just had a glitch on PC with the ad layers here button like disappeared and had to refresh my page
     for it's like a little plus button to come back"*.
     `FM.groupContext` is a bare id held in app.js, and everything that draws the timeline gates on it:
     the Add-layer marker is hidden inside a group (see below), and `inSubtree` decides which rows are
     drawn at all. If that id ever outlives its group — the group deleted while its owner did not clear
     the context, an undo that rebuilt the layer objects, a project swapped underneath it — then
     `inSubtree` matches nothing, `addRowWanted` is false, and the marker is gone until a reload puts
     the id back to null. Which is exactly the shape of what he saw.
     So it heals rather than being trusted: one read, checked against the live scene, clearing itself if
     the group has gone. Cheap (a `some` over the layer list, once per build) and it cannot be forgotten
     by a future caller the way a note asking people to clear it could be. */
  function liveGroupCtx() {
    const id = FM.groupContext;
    if (!id) return null;
    if (FM.scene.layers.some(l => l.id === id && l.type === 'group')) return id;
    FM.groupContext = null;
    if (document.body) document.body.classList.remove('group-editing');
    return null;
  }
  FM._liveGroupCtx = liveGroupCtx;    // seam: the suite drives the stale case through the real function

  function addRowWanted() {
    /* Both platforms now — the phone as a layer, the desktop as a line (clause 7).
       NOT inside Edit Group: `FM.insertLayer` deliberately ignores the index there (a flat index means
       nothing in a subtree), so showing a marker that promises to place things would be a lie. */
    return !liveGroupCtx();
  }

  /* ⚠️ THE CHEVRON COLUMN'S CLASS IS DECIDED HERE AND CALLED FROM TWO PLACES (queue 655 clause 2).
   * It used to live inside `buildTracks`, which `rebuild()` runs AFTER `applyInnerWidth()`. So on the
   * one rebuild that follows grouping, the lane geometry was computed while the head column was still
   * the OLD width, and only then did the class change and widen it.
   * 📐 MEASURED at 380px, two clips, tap Group, exactly ONE rebuild: the head goes 66 → 82px and a clip
   * at t=0 lands **16px to the right of the centreline** — which is precisely 82 − 66. A second rebuild
   * puts it back to 0, which is why this never showed up in a test: the existing ones call
   * `FM.refreshAll(); FM.timeline.rebuild();` and measure the second pass.
   * That 16px jump IS the "glitches the timeline when a group is added" half of his report.
   * Idempotent by construction (`classList.toggle` with an explicit boolean), so calling it from both
   * `rebuild()` and `buildTracks()` costs nothing — and `buildTracks` keeps its call because the
   * add-row drag paths invoke it standalone, where `rebuild()` never runs. */
  function syncGroupClass() {
    const _ctx = liveGroupCtx();
    const noGroups = _ctx
      ? !FM.scene.layers.some(l => l.type === 'group' && inSubtree(l, _ctx))
      : !FM.scene.layers.some(l => l.type === 'group');
    tracksEl.classList.toggle('tl-no-groups', noGroups);
    if (innerEl) innerEl.classList.toggle('tl-no-groups', noGroups);
  }

  /* #508: THE ADD ROW IS MEASURED ONCE, WHEN THE ROWS ARE ALL IN. Its tint ends with the project, and where that is hangs on the head column's real width: read while the rows were still going in,
     the browser laid the half-built page out for it, and then the whole one again for the playhead. */
  function buildTracks() {
    drawTracks();
    const add = Array.from(tracksEl.children).filter(r => r._place)[0];
    if (add) add._place();
  }
  function drawTracks() {
    sweepStripCache();   // #860: first, so every return below (an empty scene included) has swept
    tracksEl.innerHTML = '';
    applyEmptyStart();   // every rebuild, every branch — see isEmptyStart
    /* RESERVE THE CHEVRON COLUMN ONLY WHEN A GROUP EXISTS (queue 295). Every childless layer carries a
     * `visibility: hidden` chevron so that a group row and a plain row at the same depth line up (#191
     * — "the arrow pushes the ui over making it ugly"). That is worth 22px in a project that HAS a
     * group, and it is 22px of dead strip down the left of every row in a project that does not — which
     * is what he photographed: "you've left a bunch of dead space on the far left side".
     * Nothing needs aligning when there is nothing to align WITH, so the column is only held open while
     * the scene actually contains a group. The alignment invariant is untouched the moment one exists. */
    /* ON #tl-inner, NOT #tl-tracks — and that one word is the whole of queue 334.
     * This class carries `--head-w: 72px`, the narrow track-head a project without groups gets. It used
     * to live on #tl-tracks, and the RULER ROW is a sibling of that element, not a child: a custom
     * property cascades DOWN, so the ruler kept the 90px default while the lanes rendered at 72. The
     * ruler — and therefore every tick and every benchmark pin on it — sat 18px to the RIGHT of the
     * clips and of the playhead line that share their origin. He reported it as "when I add benchmarks
     * they don't add where my playhead is", and he was reading it exactly right.
     * This is the SAME defect as v9.29 (queue 327), which fixed the JS side and left the CSS side: there,
     * the maths read the variable off the wrong element; here, the variable was declared on one. Putting
     * it on the shared ancestor is what makes both halves of the timeline agree by construction. The
     * class stays on #tl-tracks too, because .tl-no-groups .th-chevron--empty keys off it. */
    /* ⚠️ …AND IT IS THE ROWS ON SCREEN THAT DECIDE, NOT THE DOCUMENT (queue 632). Ezra: *"Inside
     * groups the ui is cooked on the left it has heaps of wasted space"*.
     * The rule above reserves the chevron column while the SCENE contains a group — which is true the
     * whole time you are INSIDE one, because the group you entered is still a layer. But that group is
     * not drawn: only its children are, and if none of THEM is a group there is nothing on screen to
     * align with. So the column was held open for a row that is not there.
     * 📐 MEASURED at 375px, the eye icon: **x=4 outside a group, x=32 inside one** — 28px of a phone's
     * width, on a 3px stripe and a 12px chevron with nothing to disclose. That is the same complaint as
     * #295 and #191, one level deeper, and the reasoning written for those applies unchanged: nothing
     * needs aligning when there is nothing to align WITH. A nested group inside the group still
     * reserves it, so the invariant holds exactly where it means something. */
    syncGroupClass();
    if (waitingTracks()) {   // #1330 EE3: the look's own add row, then the three tracks
      tracksEl.append(buildAddRow(), ...WAIT_TRACKS.map(buildWaitTrack));
      return;
    }
    if (!FM.scene.layers.length) {
      /* On a phone the Add row IS the empty state — it says "tap here to start creating", which is both
         the invitation and the control, so a sentence above it explaining the same thing is the exact
         over-explaining he asked me to stop doing. */
      if (addRowWanted()) { tracksEl.appendChild(buildAddRow()); return; }
      const empty = document.createElement('div');
      empty.className = 'tl-empty'; empty.textContent = 'No layers yet';   // #1349: the Add menu has no Sample clip to point at
      tracksEl.appendChild(empty);
      return;
    }
    // Phone-edit: when a clip is selected on a phone, show ONLY that clip's row
    // (the others hide so the property options can dock right under it).
    // Never solo during multi-select / select-mode — you need every row visible to build the set.
    const soloId = soloLayerId();
    const gctx = liveGroupCtx();
    FM.scene.layers.forEach((layer, index) => {
      if (soloId && layer.id !== soloId) return;
      if (hiddenByLock(layer)) return;
      if (gctx) { if (!inSubtree(layer, gctx)) return; }   // Edit Group: only the group's members, fully expanded
      else if (hiddenByCollapse(layer) && layer.id !== soloId) return;   // members of a collapsed group stay off-screen (except the phone-solo row itself)
      const row = document.createElement('div');
      row.className = 'track-row';
      row.append(buildHead(layer, index), buildLane(layer));
      /* NO REORDER HANDLE ON THE PHONE'S SOLO ROW (queue 522). Ezra: "on mobile make it so that when
         you have a layer selected, the drag button goes away because you're not gonna be using it when
         you have a layer selected because you can't even see the other layers to drag it with."
         His reasoning IS the implementation note: `soloId` is set only on a phone with exactly one
         layer selected, and in that state this loop draws exactly ONE row. A reorder handle then has
         nothing to reorder against — there is no second row on screen to drop past.
         NOT BUILT rather than hidden with CSS, deliberately: a `display:none` handle is still a real
         element with a real pointerdown listener, and the gesture code it starts (acquire/layout)
         reasons about `statics` — which in solo view is empty, the one case its own comment calls out
         as having "nowhere to drop". Not creating it removes the state instead of covering it up. */
      if (!soloId) row.appendChild(buildDragHandle(row, layer, index));   // ≡ right-edge reorder
      tracksEl.appendChild(row);
    });
    /* AT ITS OWN INDEX (queue 294, clause 5). The row is drawn before the layer that currently sits at
       FM.addAt, and FM.insertLayer splices new layers at that same number — so what you add appears
       directly BELOW the row, exactly as he described, and the row stays where you left it. */
    if (addRowWanted() && !soloId) {
      const at = FM.clampAddAt ? FM.clampAddAt() : 0;
      /* Counted against the rows ON SCREEN rather than scene.layers, because a collapsed group hides
         members: the marker belongs beside what the eye can see. */
      const before = [].slice.call(tracksEl.children).filter(r => {
        const hd = r.querySelector && r.querySelector('.track-head');
        const i = hd ? parseInt(hd.dataset.idx, 10) : -1;
        return isFinite(i) && i >= at;
      })[0];
      tracksEl.insertBefore(buildAddRow(), before || null);
    }
    /* The view rail's Camera and Layers buttons describe the same layers this just drew (queue 926): every change a
       person can see — the eye, undo, a remote edit, the camera button itself — ends in a rebuild, so this is the one
       place their state cannot be skipped. */
    if (FM._syncViewRail) FM._syncViewRail();
    setEyeStop();   // #1389 (19): here and not in rebuild, which is not the only one that draws the rows
  }

  // ---- inertial scrubbing: a flick keeps gliding after you let go, decelerating to a stop ----
  /* Named constants rather than literals, and EXPOSED, because of queue 116: the effect sliders were
   * built to share this feel, queue 103 retuned the number here from 0.9 to 0.947, and the sliders
   * were left on the old value under a comment saying they matched. Two things meant to feel the same
   * drifted apart in silence for months. The suite now asserts they are equal, which needs both sides
   * readable from outside. */
  const MOM_FRICTION = 0.947, MOM_MAX_V = 0.028, MOM_STOP = 2.2e-4;
  /* ⚠️ THE CAP AND THE STOP THRESHOLD ARE PIXEL QUANTITIES, NOT TIME ONES (queue 614). Ezra: "the
     swiping on the timeline stops too soon, when the project gets bigger and I'm zoomed out and stuff
     the swiping feels off ... make sure the swiping is adjusted for how zoomed in the timeline is".
     startMomentum() works in project-seconds per ms, and these two were expressed in those units — but
     how a fling FEELS is a pixel phenomenon, and pxPerSec() is the conversion. It changes with zoom, so
     a constant in seconds means a different feel at every zoom level:
       · zoomed IN  — a given finger speed is a small time-velocity, under the cap, feels right (this is
         the zoom the numbers were tuned at, which is why it always felt fine there);
       · zoomed OUT — the SAME finger speed is a large time-velocity, so the cap slams it and the glide
         starts slower than the finger was moving, then crosses the stop threshold while still visibly
         travelling and dies. Both halves of his report come from that one unit mismatch, and it worsens
         with project length because longer projects are viewed further out.
     The px pair below is the same tuning expressed in px/ms: at 62.8 px/s (zoom 1, measured) 0.028 s/ms
     IS 1.76 px/ms and 2.2e-4 s/ms IS 0.0138 px/ms. So the feel at the zoom he is used to is unchanged —
     queue 103 tuned that glide to his taste and this must not re-tune it — and every OTHER zoom now
     matches it instead of drifting.
     ⚠️ MOM_FRICTION is NOT converted: dimensionless per-frame multiplier, no units to convert.
     ⚠️ NO SILENT FALLBACK. The first attempt used `|| MOM_MAX_V` if pxPerSec() looked bad, and when the
     browser served a CACHED timeline.js the measurement showed the old numbers — which read as "the fix
     does not work" and cost a revert of a fix that was fine. A fallback that quietly restores the old
     behaviour is indistinguishable from the change not loading. pxPerSec() cannot be 0 here: laneViewW()
     is non-zero whenever a fling can be started, because the user just dragged inside that lane. */
  const MOM_MAX_V_PX = 1.76, MOM_STOP_PX = 0.0138;
  const momCapTime  = () => MOM_MAX_V_PX / pxPerSec();
  const momStopTime = () => MOM_STOP_PX / pxPerSec();
  let momentumRAF = 0;
  /* HOW FAST EACH GLIDE IS GOING RIGHT NOW (queue 690), so a touch that lands on a moving timeline can tell a CATCH
     from a TAP — see glideCatch where the timeline's capture-phase pointerdown reads them. momV is project-seconds per
     ms (like the fling's own v); scrollMomV is px per ms. Only meaningful while their rAF is armed. */
  let momV = 0, scrollMomV = 0;
  const GLIDE_CATCH_PX = 0.05;   // px/ms — a glide faster than this is caught by a touch, not tapped through
  let glideCatch = null;         // pointerId of the touch that just caught a moving timeline (queue 690)
  let pausedByPress = null;      // #1388 (2): pointerId of the press whose #timeline capture-phase pointerdown stopped playback
  const caughtGlide = (e) => glideCatch != null && e && e.pointerId === glideCatch;
  function stopMomentum() { if (momentumRAF) { cancelAnimationFrame(momentumRAF); momentumRAF = 0; } }
  /* Exposed for the suite (queue 351). Whether a released swipe FLINGS is the whole difference between
     a scrub that feels smooth and one that stops dead, and it cannot be read off the playhead position
     afterwards — a glide that is legitimately tiny and a glide that never started look the same. So the
     release velocity is recorded here, at the one place both gesture paths have to come through. */
  let _lastFling = null;
  function startMomentum(vTimePerMs) {   // vTimePerMs = project-seconds per ms at release
    _lastFling = { v: vTimePerMs, at: performance.now() };
    stopMomentum();
    let v = vTimePerMs;
    if (!isFinite(v) || Math.abs(v) < 4e-5) return;     // too gentle to bother → just settle
    /* GLIDE LENGTH (queue 103). Ezra: "the glide ends too quick, it should glide a bit more … and be
     * able to get to the other side a bit quicker."
     * The distance a flick covers is v0 * 16.67 / (1 - friction), so FRICTION is the lever, not the
     * launch speed: throwing it harder would make short flicks overshoot while leaving the long tail —
     * the part he can actually feel — just as short. At 0.9/frame a full-speed flick travelled ~3.7s
     * of timeline; 0.947 takes the same flick to ~8.8s. The velocity clamp is raised only modestly,
     * from 0.022 to 0.028, so a deliberate hard flick crosses more ground without a light one
     * becoming twitchy. The stop threshold comes down with it, because at the old 5e-4 the tail was
     * being cut off while still visibly moving — which is itself part of "ends too quick". */
    const _cap = momCapTime(), _stop = momStopTime();   // resolved ONCE at release — zoom cannot change mid-glide
    v = Math.max(-_cap, Math.min(_cap, v));
    momV = v;
    let last = null;   // the frames' own clock (js/inspector.js attachGlide says why)
    const step = (now) => {
      const dt = last === null ? 1000 / 60 : Math.min(48, now - last); last = now;   // a first step of 0 would end a fling from the very start
      v *= Math.pow(MOM_FRICTION, dt / 16.67);          // friction per frame — see the note above
      momV = v;
      let t = FM.time + v * dt;
      const dur = FM.scene.project.duration;
      if (t <= 0) { t = 0; v = 0; } else if (t >= dur) { t = dur; v = 0; }
      FM.scrubTime(t, true);                            // no per-frame snap → smooth glide (coalesced render/seek)
      if (Math.abs(v) > _stop) momentumRAF = requestAnimationFrame(step);   // stop once it is imperceptible (px-based — see the constants)
      else { momentumRAF = 0; FM.setTime(FM.time); }    // settle onto the exact frame
    };
    momentumRAF = requestAnimationFrame(step);
  }

  /* VERTICAL GLIDE (queue 415). Ezra: "Scrolling up and down on timeline should have some glide to it
     like dragging left and right."
     "Like dragging left and right" is the specification, so this shares the horizontal fling's CONSTANTS
     rather than getting its own — `MOM_FRICTION` is the same lever queue 103 tuned by feel, and a second
     number here would drift from it exactly the way the effect sliders did (see the note above those
     constants, which exists because that already happened once).
     It has to be written at all because `#timeline` is `touch-action: none` and JS owns every gesture, so
     there is no native scroll inertia to inherit — the vertical branch panned `scrollTop` directly and
     stopped dead on release while the horizontal branch flung. */
  let scrollMomRAF = 0;
  function stopScrollMomentum() { if (scrollMomRAF) { cancelAnimationFrame(scrollMomRAF); scrollMomRAF = 0; } }
  let _lastScrollFling = null;
  FM._tlLastScrollFling = function () { return _lastScrollFling; };   // suite seam: did the release FLING?
  /* ONE FRAME of a vertical glide, as a pure function (queue 472). Position in, position out — it
     touches no element, so the suite can drive it frame by frame and choose its own frame deltas.
     That matters here more than usual: the bug this exists to hold shut only shows when a frame lands
     sub-pixel, so a test that flicks the real timeline passes on every run where the frame happens to
     land late. It read as a FLAKY TEST for weeks for exactly that reason. Driven directly it is
     deterministic, and the mutation that reintroduces the bug is caught every time.
     `viewTop` is where the list actually is, which is not always where we left it — the user can scroll
     mid-glide. Far from our float means something else moved it, so follow; near it means the snap ate a
     sub-pixel step, which is the case the old code fatally mistook for "hit the end". */
  function momentumStep(pos, v, dt, viewTop, maxTop) {
    v *= Math.pow(MOM_FRICTION, dt / 16.67);                          // the SAME friction as the horizontal fling
    if (Math.abs(pos - viewTop) > 2) pos = viewTop;                   // something else moved the list — follow it
    pos += v * dt;
    const target = Math.max(0, Math.min(maxTop, pos));
    const clamped = target !== pos;                                   // the CLAMP moved it: genuinely at an end
    return { top: target, pos: target, v: v, stop: clamped || Math.abs(v) <= 0.01 };
  }
  FM._tlMomentumStep = momentumStep;   // suite seam: one glide frame, without needing a gesture

  function startScrollMomentum(vPxPerMs) {
    _lastScrollFling = { v: vPxPerMs, at: performance.now() };
    stopScrollMomentum();
    let v = vPxPerMs;
    if (!timelineEl || !isFinite(v) || Math.abs(v) < 0.02) return;     // too gentle to bother
    v = Math.max(-4.2, Math.min(4.2, v));                             // px/ms cap ≈ a hard flick
    scrollMomV = v;
    let last = null;   // …the same here
    /* A FLOAT POSITION, because `scrollTop` SNAPS (queue 472). The loop used to read scrollTop back each
       frame and stop when the write did not change it — reading "no movement" as "hit the end of the
       list". But scrollTop quantises to half-pixels, so when the first animation frame lands a fraction
       of a millisecond after the fling is armed, `v * dt` is sub-pixel, the assignment rounds straight
       back to where it was, and the glide CANCELS ITSELF ON FRAME ONE.
       Measured: ten identical flicks, two of them dead — velocity 1.83 px/ms, well past the threshold,
       scrollTop frozen at its release value for all 90 frames while the eight good runs moved on the
       very first frame. Intermittent because it depends on when the first frame lands, which is why it
       read as a flaky TEST for weeks; it is the app, and it means a real flick sometimes does not glide.
       Keeping the position as a float and clamping it ourselves separates the two cases the old check
       confused: "too small to register yet" (keep going, it accumulates) from "genuinely at an end"
       (the clamp moved it, so stop). It still follows the view if something else scrolls it. */
    let pos = timelineEl.scrollTop;
    const step = (now) => {
      const dt = last === null ? 1000 / 60 : Math.min(48, now - last); last = now;
      const maxTop = timelineEl.scrollHeight - timelineEl.clientHeight;
      const s = momentumStep(pos, v, dt, timelineEl.scrollTop, maxTop);
      timelineEl.scrollTop = s.top; pos = s.pos; v = s.v; scrollMomV = v;
      scrollMomRAF = s.stop ? 0 : requestAnimationFrame(step);
    };
    scrollMomRAF = requestAnimationFrame(step);
  }

  /* ═══ THE SCRUB FRAME PROBE (queue 768). Ezra: "Scrubbing when you have a layer selected mobile is jumpy
   * and not smooth". Three probes here at 380px — nothing selected, a shape selected, Position/Scale open
   * — all measured flat (worst 18ms, none over 33ms), so the stutter is on HIS device and depends on what
   * the selection brings with it. The same answer as the open-project probe (queue 508): record every frame
   * of a scrub on the device that runs it, together with what was selected and which panel was open, and
   * put it behind Settings → Your last scrub → Copy. Nothing about the scrub itself changes. */
  const scrubProbe = (function () {
    let t = [], raf = 0, live = false, tailUntil = 0, meta = null;
    function tick(now) { t.push(now); if (live || now < tailUntil) raf = requestAnimationFrame(tick); else { raf = 0; finish(); } }
    function begin(info) { if (raf) cancelAnimationFrame(raf); t = []; live = true; tailUntil = 0; meta = info || {}; raf = requestAnimationFrame(tick); }
    function settle() { if (!live) return; live = false; tailUntil = performance.now() + 250; }   // through the release fling
    /* tailUntil is reset too (queue 887). Without it, a cancel arriving inside the 250ms release tail
       left a future timestamp behind, so anything asking "is this still running" got a stale yes. */
    function cancel() { if (raf) cancelAnimationFrame(raf); raf = 0; live = false; tailUntil = 0; t = []; }
    /* SEAM (queue 887): whether the probe's rAF loop is still armed. The leak this exists to catch is
       invisible from outside — a loop firing 60x/second forever looks exactly like an idle app until
       the battery and the memory say otherwise — so a test cannot reach it without being able to ask. */
    function isLive() { return !!raf; }
    function finish() {
      if (t.length < 4) return;
      const gaps = []; for (let i = 1; i < t.length; i++) gaps.push(t[i] - t[i - 1]);
      const sorted = gaps.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)], worst = sorted[sorted.length - 1];
      const long = []; gaps.forEach((g, i) => { if (g > 33) long.push(Math.round(t[i] - t[0]) + 'ms:' + Math.round(g)); });
      const ver = (document.querySelector('.brand .ver') || {}).textContent || '';
      const lines = [
        'FreeMotion scrub report ' + new Date().toISOString().replace('T', ' ').slice(0, 19) + (ver ? ' ' + ver.trim() : ''),
        'device      ' + innerWidth + 'x' + innerHeight + ' @' + (devicePixelRatio || 1) + 'x  ' + (navigator.userAgent || '').replace(/Mozilla\/5\.0 /, '').slice(0, 90),
        'selection   ' + (meta.selected || 'none') + '   panel ' + (meta.panel || '?') + (meta.fx ? ' + effects browser' : '') + (meta.origin ? '   from the ' + meta.origin : ''),
        'project     ' + (meta.layers == null ? '?' : meta.layers) + ' layers, ' + (meta.effects == null ? '?' : meta.effects) + ' effects on the selected layer',
        'frames      ' + t.length + ' over ' + Math.round(t[t.length - 1] - t[0]) + 'ms of scrub (+250ms tail)',
        'frame gap   median ' + med.toFixed(1) + 'ms, worst ' + worst.toFixed(1) + 'ms',
        'long frames ' + long.length + ' over 33ms' + (long.length ? '  at ' + long.slice(0, 12).join(' ') + (long.length > 12 ? ' …' : '') : ''),
        'verdict     ' + (worst <= 34 ? 'smooth here' : long.length <= 2 ? 'a couple of hitches' : 'jumpy: ' + long.length + ' long frames'),
      ];
      try { localStorage.setItem('fm.lastScrubReport', lines.join('\n')); } catch (e) {}
    }
    return { begin: begin, settle: settle, cancel: cancel, isLive: isLive, last: function () { try { return localStorage.getItem('fm.lastScrubReport') || ''; } catch (e) { return ''; } } };
  })();
  FM._scrubProbe = scrubProbe;   // seam: the suite drives a real scrub and reads the report back
  /* ═══ WHAT A SCRUB REPORT SAYS ABOUT ITS GESTURE, IN ONE PLACE (#768 H6, the 22 Oct hunt and its refuter). This lived
   * inline in beginScrub, and beginScrub is only the LANE's and the ruler's start (and the keyframe hand-off's). A sideways
   * swipe that starts ON A CLIP runs the clipTap branch of the window pointermove instead, which never began the probe, so
   * that gesture wrote no report at all and Settings → Your last scrub went on showing an OLDER lane scrub. On his phone a
   * selected layer collapses the timeline to its one row (the solo view), so the clip is exactly where his thumb lands: the
   * likeliest version of the gesture he is asked to paste was the one never recorded. Both starts now take their meta from
   * here, so what a report says about the selection, the panel and the project cannot drift between the two. `origin` is
   * new: it says which start this was, so a paste names the path it measured. */
  function scrubMeta(origin) {
    const sel = FM.scene && FM.scene.selectedId ? FM.layerById(FM.scene, FM.scene.selectedId) : null;
    return { selected: sel ? sel.type + (sel.effects && sel.effects.length ? ' with effects' : '') : 'none', panel: (FM.inspector && FM.inspector.currentView) ? FM.inspector.currentView() : '?', fx: !!(FM.fxBrowser && FM.fxBrowser.isOpen && FM.fxBrowser.isOpen()), layers: FM.scene && FM.scene.layers ? FM.scene.layers.length : null, effects: sel && sel.effects ? sel.effects.length : 0, origin: origin || 'timeline' };
  }
  function beginScrub(e, origin) {
    scrubProbe.begin(scrubMeta(origin));
    stopMomentum();                                     // a fresh grab kills any in-flight glide
    stopScrollMomentum();                               // …the vertical one too (queue 415)
    dragging = true;
    try { innerEl.setPointerCapture(e.pointerId); } catch (_) {}   // a released/synthetic pointerId throws NotFoundError; every other call site in this app already guards
    if (FM.playing) FM.pause();
  }

  // Apply a trim to trimDrag.layer for a pointer at clientX. SCROLL-AWARE: the delta counts both finger
  // movement AND how far the timeline has auto-scrolled since the grab, so when the view scrolls out from
  // under the finger the edge keeps tracking it (the screen-edge position stays put while the clip grows).
  /* ---- THE TRIM READOUT AND ITS NOTCH STRIP (queue 153) ------------------------------------------
   * His words, with an [the reference app] screenshot: *"When dragging a clip from the edges to extend, in
   * [the reference app]'s there's some differences, it tells you all of this information and also shows on
   * little notches, by colouring in the exact notch it will land on, because the notches are frames and
   * the whole thing has to actually line up with the notches."*
   * Two things, and he was explicit about both:
   *  · SIX VALUES in two rows — Start · End · Duration, then In · Out · Change, with Change signed.
   *    Start/End are the clip's place on the TIMELINE; In/Out are the trim points inside the SOURCE,
   *    which is why [the reference app] shows both and why a shape (no source) shows a dash rather than a made-up number.
   *  · A NOTCH STRIP with the exact landing notch filled, and a coloured mark at each end — pink at the
   *    in-point, green at the out-point — so it reads as the whole clip's span, not just the edge.
   * This can only be honest because v11.57 made the trim land on whole frames; before that the strip
   * would have been drawing a promise the trim did not keep, which the entry itself warned about. */
  var trimHud = null;
  function tcOf(t, fps) {
    var tot = Math.round(Math.abs(t) * fps), ff = tot % fps, sTot = Math.floor(tot / fps);
    var m = Math.floor(sTot / 60), sec = sTot % 60, p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return (t < 0 ? '-' : '') + p2(m) + ':' + p2(sec) + ':' + p2(ff);
  }
  function ensureTrimHud() {
    if (trimHud) return trimHud;
    trimHud = document.createElement('div');
    trimHud.id = 'tl-trimhud';
    trimHud.className = 'tl-trimhud hidden';
    trimHud.innerHTML =
      '<div class="tth-row">' +
        '<span class="tth-cell"><i>Start</i><b data-k="start"></b></span>' +
        '<span class="tth-cell"><i>End</i><b data-k="end"></b></span>' +
        '<span class="tth-cell"><i>Duration</i><b data-k="dur"></b></span>' +
      '</div>' +
      '<div class="tth-row">' +
        '<span class="tth-cell"><i>In</i><b data-k="in"></b></span>' +
        '<span class="tth-cell"><i>Out</i><b data-k="out"></b></span>' +
        '<span class="tth-cell"><i>Change</i><b data-k="chg"></b></span>' +
      '</div>' +
      '<div class="tth-notches" data-k="notches"></div>';
    document.body.appendChild(trimHud);
    return trimHud;
  }
  function updateTrimHud() {
    if (!trimDrag) return;
    var hud = ensureTrimHud(), L = trimDrag.layer;
    var fps = FM.scene.project.fps || 30;
    var startT = L.start, endT = L.start + L.duration;
    var set = function (k, v) { var el = hud.querySelector('[data-k="' + k + '"]'); if (el) el.textContent = v; };
    set('start', tcOf(startT, fps));
    set('end', tcOf(endT, fps));
    set('dur', tcOf(L.duration, fps));
    /* IN/OUT ARE SOURCE TIMES, and only a clip with a source has them. A shape or a text layer gets a
       dash — inventing a number here would be the readout lying about what it knows. A ramped speed has
       no single rate, so the out-point is the honest `trimStart + duration x speed` only when it does. */
    var hasSrc = (L.type === 'video') && (L.trimStart != null);
    if (hasSrc) {
      var sp = FM.isAnimated(L.speed) ? null : (L.speed || 1);
      set('in', tcOf(L.trimStart, fps));
      set('out', sp == null ? '~' : tcOf(L.trimStart + L.duration * sp, fps));
    } else { set('in', ''); set('out', ''); }
    // CHANGE is signed, and it is the movement of the edge being dragged — not of the whole clip.
    var moved = (trimDrag.edge === 'right')
      ? (endT - (trimDrag.start + trimDrag.dur))
      : (startT - trimDrag.start);
    set('chg', (moved >= 0 ? '+' : '') + tcOf(moved, fps));

    /* THE NOTCH STRIP — A WINDOW ROUND THE EDGE, not the whole clip.
       The first build drew one tick per frame across the clip's whole span, and it was wrong for a
       reason worth recording: if the strip IS the clip, then the edge being dragged is ALWAYS at one
       end of it, so "the exact notch it will land on" carries no information at all — and on an
       18-second clip the 551 ticks thinned into a solid block anyway.
       So the strip is a window of frames centred on the edge under your finger, one tick per frame, with
       the landing frame filled in the middle. That is the thing he asked for: *"colouring in the exact
       notch it will land on, because the notches are frames"*.
       The in/out marks still appear, but only when those points actually fall inside the window — a mark
       pinned to the strip's end regardless would be decoration claiming to be information. */
    var box = hud.querySelector('[data-k="notches"]');
    if (box) {
      var SPAN = 20;                                   // frames either side of the edge
      var edgeT = (trimDrag.edge === 'right') ? endT : startT;
      var edgeF = Math.round(edgeT * fps);
      /* THE FILLED NOTCH IS A CLAIM (queue 753, hunt MEDIUM #36): "this edge lands on this frame". A snap to another
         clip's edge wins over the frame grid, and that edge can sit between frames (an imported clip's duration is
         whatever the file is) — the strip used to fill the middle notch regardless. It fills only when the edge is on
         a frame; off the grid the strip says so with a class instead of a filled notch that is not true. */
      var onFrame = Math.abs(edgeT * fps - edgeF) < 0.02;
      box.classList.toggle('tth-offgrid', !onFrame);
      var html = '';
      for (var k = -SPAN; k <= SPAN; k++) {
        var x = ((k + SPAN) / (SPAN * 2)) * 100;
        var isLanding = (k === 0) && onFrame;
        // every fifth frame reads a little stronger, so the eye can count without labels
        var cls = 'tth-n' + (isLanding ? ' on' : (((edgeF + k) % 5 === 0) ? ' five' : ''));
        html += '<i class="' + cls + '" style="left:' + x.toFixed(3) + '%"></i>';
      }
      // …and the clip's own ends, shown only if they are inside the window being looked at.
      var inF = Math.round(startT * fps), outF = Math.round(endT * fps);
      var place = function (f, cls) {
        var d = f - edgeF;
        if (d < -SPAN || d > SPAN) return '';
        var x = ((d + SPAN) / (SPAN * 2)) * 100;
        return '<i class="tth-mark ' + cls + '" style="left:' + x.toFixed(3) + '%"></i>';
      };
      html += place(inF, 'in') + place(outF, 'out');
      box.innerHTML = html;
    }

    // Park it above the clip's lane, clamped so it can never leave the screen.
    var clipEl = tracksEl.querySelector('.clip[data-id="' + L.id + '"]');
    if (clipEl) {
      var cr = clipEl.getBoundingClientRect(), hr = hud.getBoundingClientRect();
      var w = hr.width || 200, h = hr.height || 74;
      var left = Math.min(Math.max(6, cr.left + cr.width / 2 - w / 2), window.innerWidth - w - 6);
      var top = Math.max(6, cr.top - h - 10);
      hud.style.left = Math.round(left) + 'px';
      hud.style.top = Math.round(top) + 'px';
    }
    hud.classList.remove('hidden');
  }
  function hideTrimHud() { if (trimHud) trimHud.classList.add('hidden'); }

  function applyTrimAt(clientX) {
    if (!trimDrag) return;
    const fps = FM.scene.project.fps || 30, pps = pxPerSec();
    let dt = Math.round((((clientX - trimDrag.startX) + (timelineEl.scrollLeft - trimDrag.startScroll)) / pps) * fps) / fps;
    // CRITICAL: an animated speed prop is an OBJECT — the old `L.speed || 1` divided by it → NaN
    // durations that collapsed the whole timeline. Ramped speed goes through the integral instead.
    const L = trimDrag.layer, ramped = FM.isAnimated(L.speed), sp = ramped ? 1 : (L.speed || 1);
    const movingEdge = trimDrag.edge === 'right' ? (trimDrag.start + trimDrag.dur + dt) : (trimDrag.start + dt);
    const se = snapEdge(L, movingEdge, pps, trimDrag.sup);
    /* Seam: the last trim step, as the code saw it. A real-touch probe (queue 707) watched a 3px release
       retime a clip to t=0 and nothing outside this function could say which term did it. */
    FM._lastTrim = { clientX: clientX, startX: trimDrag.startX, scrollLeft: timelineEl.scrollLeft, startScroll: trimDrag.startScroll, pps: pps, dt: dt, movingEdge: movingEdge, snapped: se.snapped, guide: se.guide, edge: trimDrag.edge };
    if (se.snapped) { dt += (se.guide - movingEdge); showSnap(se.guide); }
    else {
      hideSnap();
      /* LAND THE EDGE ON A WHOLE FRAME (queue 153). His words, about [the reference app]'s trim readout:
         *"the notches are frames and the whole thing has to actually line up with the notches."*
         The DELTA above is already quantised (`Math.round(sec*fps)/fps`) — but that only makes the CHANGE
         a whole number of frames, not the result. An imported clip's duration is whatever the file is
         (11.21s, say), so start+duration sits between frames and every quantised drag keeps it there.
         Measured before this: a clip at start 0.017 / duration 2.013 trimmed by a whole-frame delta
         landed its edge at 2.0967s — between notches, for ever.
         So the EDGE is what gets rounded, not the movement. A snap wins outright when one is active: an
         edge lined up with another clip matters more than the frame grid, and since every edge that goes
         through here is now frame-aligned anyway, the two agree in practice.
         Only the edge being DRAGGED moves — the opposite edge stays exactly where it was, which is what
         dragging one end of a clip should do. */
      const frameEdge = Math.round(movingEdge * fps) / fps;
      dt += (frameEdge - movingEdge);
    }
    /* A REVERSED CLIP'S ENDS ARE SWAPPED, and this function did not know (BUG-HUNT: "Trim grips ignore
       layer.reversed — trimming a reversed video edits the wrong end of the source and drops footage").
       `FM.layerLocalTime` evaluates a reversed clip as `trimStart + (duration*sp - adv)`, so its FIRST
       frame is the source window's END and its LAST frame is the window's START. Every edit below was
       therefore applied to the opposite end from the one being dragged: cutting 2s off the head of a
       reversed clip threw away 2s of the TAIL and shifted every remaining frame.
       The rest of the app already branches on this — `splitLayer` does, and the inspector's Trim-start
       button refuses on a reversed clip rather than get it wrong — so this is the odd one out, not a new
       idea. */
    const rev = L.type === 'video' && !!L.reversed;
    /* Run a speed-curve measurement on the layer AS IT WAS AT THE GRAB (queue 690, fourth hunt). The live
       L.start / L.duration have already moved on earlier frames of this drag, and FM.speedAdvanceOver lays
       its window off L.start — the speed keyframes are in project time. Put back on a finally. */
    const atGrab = fn => { const s0 = L.start, d0 = L.duration; L.start = trimDrag.start; L.duration = trimDrag.dur; try { return fn(); } finally { L.start = s0; L.duration = d0; } };
    /* bughunt7 #7: A HEAD DRAG THAT COMES BACK TO ITS GRAB PUTS THE EFFECT CLOCK AND THE CUES BACK TOO. Both head branches re-base
       fxTimeOffset (and the forward one a caption track's cues) only for a delta off zero, and the delta is frame-rounded, so a
       drag back to a frame-aligned start is exactly 0: start and duration went back and the clock and cues kept the last step's
       values. Release compares start, duration and trim only, so it committed nothing, but the live layer kept them and the next
       commit or autosave recorded them. At zero, after a move away, the values from pointerdown go back exactly, as the cancel's
       restore puts them (a clip that had no fxTimeOffset gets none); a press that has not moved yet writes nothing. `cues`: the
       forward branch's caption re-base rides along (the reversed branch never had one). */
    const headRebase = (delta, cues) => {
      if (Math.abs(delta) > 1e-9) {
        if (cues && Array.isArray(L.captions)) L.captions = shiftCues(trimDrag.caps, delta);
        L.fxTimeOffset = (trimDrag.fx0 || 0) + delta;
        trimDrag.headMoved = true;
        return;
      }
      if (!trimDrag.headMoved) return;
      trimDrag.headMoved = false;
      if (cues && trimDrag.caps && Array.isArray(L.captions)) L.captions = trimDrag.caps.map(c => ({ ...c }));
      if (trimDrag.fxHad === true) L.fxTimeOffset = trimDrag.fxRaw;
      else if (trimDrag.fxHad === false) delete L.fxTimeOffset;
    };
    if (trimDrag.edge === 'right') {
      let nd = Math.max(0.1, trimDrag.dur + dt);
      if (rev && ramped) {
        /* A REVERSED RAMP'S TAIL, through the curve (queue 690, fourth hunt) — the same repair FM.extendClipTo
           had on 21 Aug. The flat branch below uses sp, which is 1 for ANY ramp, so the source the new tail
           plays did not equal the source trimStart gave up, and every frame already on screen slid by the
           difference. Growing is capped by the source below trimStart, solved on the real curve; shrinking
           hands back exactly what the cut part played. */
        let extra;
        if (nd > trimDrag.dur) {
          nd = Math.max(0.1, atGrab(() => FM.speedAdvanceSolve(L, trimDrag.dur, nd, trimDrag.trim)));
          extra = atGrab(() => FM.speedAdvanceOver(L, trimDrag.dur, nd));
        } else extra = -atGrab(() => FM.speedAdvanceOver(L, nd, trimDrag.dur));
        L.trimStart = Math.max(0, trimDrag.trim - extra);
        L.duration = nd;
      } else if (rev) {
        /* The TAIL is the window START. Lengthening the clip consumes source BELOW trimStart, so the
           window end is held and trimStart comes down — and the limit is trimStart reaching 0, not
           `srcDur - trimStart`, which is the head's limit and would have let this run off the source. */
        const extra = (nd - trimDrag.dur) * sp;
        let nt = trimDrag.trim - extra;
        if (nt < 0) { nd = Math.max(0.1, trimDrag.dur + trimDrag.trim / sp); nt = 0; }
        L.trimStart = nt;
        L.duration = nd;
      } else {
        if (L.type === 'video' && isFinite(trimDrag.srcDur)) nd = Math.min(nd, FM.maxDurForSource(L, trimDrag.srcDur - L.trimStart, nd));
        L.duration = nd;
      }
    } else {
      let delta = dt;
      if (trimDrag.start + delta < 0) delta = -trimDrag.start;
      if (trimDrag.dur - delta < 0.1) delta = trimDrag.dur - 0.1;
      if (rev) {
        /* The HEAD is the window END, and the window end IS `trimStart + duration*sp` — so shortening
           from the head is purely a duration change and `trimStart` must not move. Growing it walks the
           window end up through the source, which is what has to be clamped.
           #1107 (AU1-2): clamped ON THE SPEED CURVE, measured at the grab. It was `(srcDur - trim) / sp`, and sp is 1 for any
           ramp, so a ramped reversed clip's head could be pulled out until its first frame read past the end of the file. */
        if (isFinite(trimDrag.srcDur)) delta = atGrab(() => FM.revHeadGrowLimit(L, delta, trimDrag.srcDur, trimDrag.trim));
        L.start = trimDrag.start + delta;
        L.duration = trimDrag.dur - delta;
        /* #1107 (AU1-1): THE EFFECT CLOCK MOVES WITH THE HEAD ON A REVERSED CLIP TOO (queue 823's rule). The forward branch
           below re-bases it, and so do the A key and Extend, but this branch did not: dragging a reversed clip's left grip in
           by 1 s wound every Drift, Spin, Orbit, Wiggle and Shake on it back by 1 s and the picture jumped. Re-based from the
           value at pointerdown, as the forward branch does, so the moves of one drag do not compound. */
        headRebase(delta, false);
      } else {
        /* THE SOURCE THE CUT CONSUMED, THROUGH THE RAMP'S INTEGRAL (queue 690, fourth hunt). This was
           `trim + delta × speedAt(new head)` — the instantaneous rate at the new head times the whole cut —
           which is only right when the speed is flat. On a 0.5x -> 2x ramp a 2 s head trim advanced
           trimStart by 2.0 s of source where the cut part had played 1.5 s, and every frame he kept
           jumped half a second (15 frames) the moment he dragged the handle. FM.trimLayerHead, the A key
           and Extend were all moved onto FM.headSourceDelta on 21 Aug (queue 914.2) — and the tests for
           that drove FM.trimLayerHead, calling it the grip; it never was. This is the grip.
           Measured at the grab (atGrab, above). A flat clip keeps its old multiply. */
        const srcOf = d => ramped ? atGrab(() => FM.headSourceDelta(L, d)) : d * sp;
        let srcD = srcOf(delta);
        if (L.type === 'video' && trimDrag.trim + srcD < 0) {
          /* Pulled back past the first frame of the source: the head can only go back as far as the
             source before trimStart lasts. Flat: exact division. Ramp: bisect the curve, as
             FM.speedAdvanceSolve does forwards — the consumed source only grows as the head goes back. */
          if (!ramped) delta = -trimDrag.trim / sp;
          else {
            let lo = delta, hi = 0;
            atGrab(() => { for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (FM.speedAdvanceOver(L, mid, 0) > trimDrag.trim) lo = mid; else hi = mid; } });
            delta = hi;
          }
          srcD = srcOf(delta);
        }
        L.start = trimDrag.start + delta;
        L.duration = trimDrag.dur - delta;
        if (L.type === 'video') L.trimStart = Math.max(0, trimDrag.trim + srcD);
        /* A CAPTION TRACK'S CUES ARE ITS SOURCE, AND A HEAD TRIM MUST NOT DRAG THEM (bug hunt, 21 Aug).
           Cue times are layer-LOCAL (`t - layer.start`) with no trim offset, so raising `start` slid
           every caption later in project time. Measured on a 1.6s track: a 0.367s head trim moved a cue
           from 2.200-2.500 to 2.567-2.867 — captions timed against the audio lose sync with it, which is
           the whole point of having timed them.
           This is the SAME compensation the line above makes for video: a head trim advances `trimStart`
           so the picture stays where it was. A caption track has no `trimStart`, so the offset goes onto
           the cues instead. Both keep the CONTENT still while the window moves over it.
           Non-destructive on purpose — cues pushed before the new head keep negative times rather than
           being deleted, so dragging the head back out brings them back, exactly as re-extending a video
           brings its frames back. `indexAt` only ever matches `lt >= c.start && lt < c.end`, so a
           negative cue simply never shows.
           queue 823: the effect clock is re-based from the value at pointerdown for the same reason the cues are — a drag
           reports its position every frame, so adding to the live value would compound it. Both in headRebase (above). */
        headRebase(delta, true);
      }
    }
    // belt-and-braces: a non-finite number must NEVER reach the scene (it cascades into every layout)
    if (!isFinite(L.duration) || L.duration < 0.1) L.duration = trimDrag.dur;
    if (!isFinite(L.start)) L.start = trimDrag.start;
    if (L.trimStart != null && !isFinite(L.trimStart)) L.trimStart = trimDrag.trim;
    const pps2 = pxPerSec();
    const clipEl = tracksEl.querySelector('.clip[data-id="' + L.id + '"]');
    if (clipEl) { clipEl.style.left = (PAD + L.start * pps2) + 'px'; clipEl.style.width = Math.max(8, L.duration * pps2) + 'px'; }
    // widen the scroller (current pps — no rescale) so the extending edge + auto-scroll have room
    if (innerEl) {
      // …and the same scrollport, for the same reason (queue 396): this widens the scroller DURING a trim,
      // so a window-sized pad here would put the 346px of dead space straight back the moment you dragged.
      const need = (laneViewW() + HEAD_W) + Math.max(FM.scene.project.duration, L.start + L.duration) * pps2 + 120;
      if ((parseFloat(innerEl.style.width) || 0) < need - 0.5) innerEl.style.width = need + 'px';
    }
    updateTrimHud();
    FM.requestRender();
  }

  /* ONE WRITER for "a head trim moves the window, not the cues" (bug hunt, 21 Aug). Both the grip drag
   * and FM.trimLayerHead below need it, and the first version of this fix wrote the rule out twice —
   * which is the thing this file warns about repeatedly, and which a mutation immediately proved: the
   * suite drives the seam, so a mutation in the grip's copy SURVIVED. One function, two callers, and a
   * mutation to it now fails the test.
   * Both callers pass the list AS IT WAS AT THE GRAB, never the live one: shifting the live list per
   * pointermove would compound the delta on every frame of the drag. */
  /* #1206: WHAT OF A CUE SHOWS. One can begin before its clip's head or end after its tail: a trim leaves it so, and so does a Split of a trimmed clip.
     Its chip is as long as the part inside, a tap goes to that part, and an edge is pulled from where it is seen. One wholly outside is left there. */
  function cueSeen(layer, cue) {
    const D = layer.duration > 0 ? layer.duration : Infinity;
    return cue.end > 0 && cue.start < D ? { s: Math.max(0, cue.start), e: Math.min(D, cue.end) } : { s: cue.start, e: cue.end };
  }
  function seekCue(layer, cue) {
    const seen = cueSeen(layer, cue);
    if (FM.scrubTime) FM.scrubTime((layer.start || 0) + seen.s + Math.min(0.05, (seen.e - seen.s) / 2));
  }
  function shiftCues(caps, delta) {
    if (!Array.isArray(caps)) return null;
    return caps.map(c => {
      const o = { ...c, start: c.start - delta, end: c.end - delta };
      /* #1206: …AND THE MARKS A SPLIT LEAVES ON THE CUE IT CUT IN TWO. animFrom and animTo are clip-local times like the two above:
         left behind, they said the words began or ended somewhere else by the length of the trim. */
      if (Number.isFinite(c.animFrom)) o.animFrom = c.animFrom - delta;
      if (Number.isFinite(c.animTo)) o.animTo = c.animTo - delta;
      return o;
    });
  }

  /* THE CUE RULE, exported, because a THIRD caller turned up and had lost it (bug hunt, 21 Aug).
   * FM.extendClipTo made the very same three head writes as FM.trimLayerHead below and simply did not
   * re-base the captions — which is precisely the "two copies of the rule come to disagree" failure the
   * comment above predicts. Measured: extending a caption track's head by 1s slid every cue 1s earlier
   * while trimLayerHead held them still (tests/_extendcues.html).
   * Callers pass the head movement that ACTUALLY landed, not the one they intended, so a clamped or
   * rejected edit shifts nothing. */
  FM.shiftLayerCues = function (layer, delta) {
    if (!layer || !isFinite(delta) || !delta || !Array.isArray(layer.captions)) return;
    layer.captions = shiftCues(layer.captions, delta);
  };

  /* ⚠️ queue 823: THE EFFECT CLOCK MOVES WITH THE HEAD TOO, and for the same reason the cues do. Every
     time-driven effect — Drift, Spin, Orbit, Wiggle, Shake — is driven by "seconds since this clip began"
     (FM.fxLocalTime = t - layer.start + fxTimeOffset), so moving `start` forward by a second rewinds all of
     them by a second and the picture SNAPS. A split has carried the phase across the cut since the day it
     was written (js/app.js, `B.fxTimeOffset = … + into`) precisely because the jump was measured there —
     211px of centroid shift on a 320px canvas for Drift. A head TRIM is the same discontinuity and had
     none of it. Exported and written once, like the cue rule above, because this is now the third caller
     and the reason that rule has a comment about a third caller. */
  FM.shiftLayerFxClock = function (layer, delta) {
    if (!layer || !isFinite(delta) || !delta) return;
    const n = parseFloat(layer.fxTimeOffset);
    layer.fxTimeOffset = (isFinite(n) ? n : 0) + delta;
  };

  /* Head-trim as a function, so the suite can drive the thing the grip drives (bug hunt, 21 Aug).
   * Driving the GRIP from a test is not equivalent: a touch trim requires a deliberate 550ms hold before
   * it arms (queue 336), so a synthetic press-and-drag arms nothing and measures nothing — which is what
   * two runs of tests/_capdrift.html did while reporting "cues stayed put".
   * Same three writes the grip's forward-clip head branch makes, and the SAME cue compensation, because
   * two copies of that rule is how they come to disagree. */
  FM.trimLayerHead = function (layer, delta) {
    if (!layer || !isFinite(delta)) return;
    const caps = Array.isArray(layer.captions) ? layer.captions.map(c => ({ ...c })) : null;
    /* Computed BEFORE start/duration move, and through the RAMP'S INTEGRAL rather than the instantaneous
     * rate at one end (bug hunt, 21 Aug) — on a 0.5x -> 2x ramp the old flat multiply displaced the
     * surviving picture by 0.125s of source per second trimmed. FM.headSourceDelta is signed. */
    const srcDelta = (FM.headSourceDelta ? FM.headSourceDelta(layer, delta)
                                         : delta * (FM.speedAt ? FM.speedAt(layer, layer.start) : 1));
    layer.start = (layer.start || 0) + delta;
    layer.duration = Math.max(0.1, (layer.duration || 0) - delta);
    if (layer.type === 'video') layer.trimStart = (layer.trimStart || 0) + srcDelta;
    if (caps) layer.captions = shiftCues(caps, delta);
    FM.shiftLayerFxClock(layer, delta);   // queue 823
  };

  /* The placement half of a clip-body drag, lifted out of the pointermove handler so the edge-scroll
   * loop can re-run it with the finger standing still. Same maths as before, and only one copy of it:
   * a second copy is how a clip ends up in one place while the guide says another. (queue 115)
   *
   * Deliberately NOT done by dispatching a synthetic pointermove, which is how the previous attempt
   * reused the handler. Every other drag handler in the app also listens on window, so a replayed
   * event reached edit-points and the text editor too — two of the three unrelated tests that attempt
   * turned red. A direct call reaches the timeline and nothing else. */
  /* The lowest start the PRIMARY may take so that no member of the selection goes under its own
     floor. Pure, and exported, because the drag itself needs pointer events and a live DOM — this is
     the whole of the logic that was wrong, so this is the part worth being able to test directly. */
  function groupDragFloor(primaryDuration, primaryOrigStart, group) {
    let minDelta = -(primaryDuration - 0.1) - primaryOrigStart;
    (group || []).forEach(g => {
      const d = -(g.duration - 0.1) - g.origStart;
      if (d > minDelta) minDelta = d;
    });
    return primaryOrigStart + minDelta;
  }
  FM._groupDragFloor = groupDragFloor;
  FM._applyClipMoveAtSrc = function () { return String(applyClipMoveAt); };
  /* Same reasoning as the line above, for the auto-scroll (queue 524). Brake 4 refuses to scroll right
     while the drag is pinned at its ceiling, and its effect — the clip no longer marching backwards
     away from the finger — is a SCREEN position under a real pointer, which this suite's iframe cannot
     produce (clip rects are 0 there). So the brake is checked where the ceiling already is: on the
     source of the function that has to carry it. */
  FM._clipEdgeScrollSrc = function () { return String(clipEdgeScroll); };

  /* AND ONE CEILING FOR THE WHOLE SELECTION (queue 394). Ezra: *"Found a glitch where when you drag a
   * layer to the right too far it breaks the project timeline"*, and with a screenshot: *"it just keeps
   * going past the timeline"*.
   * There was a floor and NO ceiling — a clip could be dragged arbitrarily far right, stranding it in
   * empty space with nothing bounding it, and the ruler and scroll width grew to follow. His screenshot
   * shows exactly that: a clip sitting off beyond the right-hand edge with every other row empty.
   * THE RULE: no clip may START later than the project's end AS IT WAS WHEN THE DRAG BEGAN. You can
   * still move a clip to the end and extend the project — that is how a project gets longer, and each
   * drag extends it by at most one clip's length — but you cannot open a void larger than the whole
   * project in one gesture.
   * Measured from the drag's START, never from the live duration, for the same reason the auto-scroll
   * brake a thousand lines down says so: autoFitDuration grows the project as the clip moves, so a
   * ceiling read live would be pushed right by the very drag it is meant to bound, and never bind.
   * SHARED, exactly like the floor. Clamping each clip against its own limit is what silently broke
   * multi-clip sync before (see the note in applyClipMoveAt) — the short one stops, the long ones carry
   * on, and the arrangement moves by an amount nobody dragged. So: find the smallest delta ANY member
   * can take, and bound the primary by that. The selection stops as a unit.
   * A clip that ALREADY starts past the end (an older project, an import) is never yanked backwards —
   * the ceiling can only ever be at or ahead of where it started. */
  function groupDragCeil(primaryOrigStart, group, projDur) {
    let maxDelta = projDur - primaryOrigStart;
    (group || []).forEach(g => {
      const d = projDur - g.origStart;
      if (d < maxDelta) maxDelta = d;
    });
    return primaryOrigStart + Math.max(0, maxDelta);
  }
  FM._groupDragCeil = groupDragCeil;
  // Exposed so the suite can assert the DRAG actually applies the ceiling, not merely that the
  // arithmetic is right. Removing the clamp from the call site left the helper untouched and a
  // helper-only test passed happily — a function only the tests call is a decoration, not a seam.
  // A real clip drag cannot be driven in the suite's iframe (clip rects come back 0 there), so the
  // call site is checked the way this file already checks pause(): on its source.

  function applyClipMoveAt(x, shiftKey, quiet) {
    if (!clipMove || !tracksEl) return;
    const pps = pxPerSec();
    const dx = x - clipMove.startX;
    // A clip can be dragged PAST 0 into negative start — it keeps going (you just can't scroll
    // before 0 to see the hidden part). Floor it so at least a sliver stays at/after 0 (never vanishes).
    /* ONE FLOOR FOR THE WHOLE SELECTION (BUG-HUNT). Each clip used to be floored against its OWN
       duration — the primary here, every secondary below — so the moment a SHORT clip hit its floor it
       stopped following the shared delta while the longer ones kept going. The offsets between the
       selected clips silently changed, and pointerup committed it: shiftLayerKeyframes runs per layer
       with each layer's own actual delta, autoFitDuration runs, history commits. The arrangement moved
       by an amount nobody dragged, with no warning — each bar just stopped on its own.
       The code a thousand lines up already states the invariant this broke: "a touch hold-move on one
       selected clip must not silently break the others' relative sync".
       So: find the smallest delta ANY member can take, and floor the primary by that. The selection
       then stops as a unit the instant its most-constrained member would go under.
       With nothing else selected this is exactly the old expression — origStart cancels — so a
       single-clip drag is unchanged. */
    const floor = groupDragFloor(clipMove.layer.duration, clipMove.origStart,
      (clipMove.group || []).map(g => ({ duration: g.layer.duration, origStart: g.origStart })));
    // The ceiling (queue 394). `origProjDur` is the project's length when the drag began — see the note
    // on groupDragCeil for why it must not be read live.
    const ceil = groupDragCeil(clipMove.origStart, clipMove.group,
      (clipMove.origProjDur != null ? clipMove.origProjDur : (FM.scene.project.duration || 0)));
    const raw = Math.min(ceil, Math.max(floor, clipMove.origStart + dx / pps));
    const sr = shiftKey ? { v: raw, snapped: false, guide: 0 } : snapStart(clipMove.layer, raw, pps, clipMove._excl, clipMove.sup);   // Shift bypasses snap; co-dragged clips excluded; just-snapped targets suppressed
    clipMove.layer.start = Math.min(ceil, Math.max(floor, sr.v));
    if (sr.snapped) showSnap(sr.guide); else hideSnap();
    const clipEl = tracksEl.querySelector('.clip[data-id="' + clipMove.layer.id + '"]');
    if (clipEl) clipEl.style.left = (PAD + clipMove.layer.start * pps) + 'px';
    // group move: every selected clip takes the SAME delta, unclamped — the shared floor above has
    // already guaranteed none of them can go under, so re-clamping here is what broke the sync.
    const delta = clipMove.layer.start - clipMove.origStart;
    (clipMove.group || []).forEach(g => {
      g.layer.start = g.origStart + delta;
      const ge = tracksEl.querySelector('.clip[data-id="' + g.layer.id + '"]');
      if (ge) ge.style.left = (PAD + g.layer.start * pps) + 'px';
    });
    /* ⚠️ PINNED AT THE CEILING — recorded here because this is where `ceil` is already known, and the
       auto-scroll a hundred lines down needs it (brake 4). Recomputing it there would be a second copy
       of a rule that exists once. */
    clipMove.atCeil = clipMove.layer.start >= ceil - 1e-6;
    /* ⚠️ THE PROJECT GROWS WHILE YOU DRAG, NOT ON RELEASE (queue 524). Ezra: "Dragging to the right
       breaks when you reach the project end instead of extending out the project please fix."
       It already extended — but only after you let go, so during the gesture the ruler simply stopped
       and nothing said the project was about to get longer. Now the timeline lengthens underneath the
       clip as it travels, which is the thing he could not see happening.
       GROW ONLY. `FM.autoFitDuration` is the release path and it also SHRINKS to the furthest clip end;
       running that mid-drag would fight the ceiling and re-cut the project on every frame. This only
       ever pushes the end outwards, and pointerup still runs the real fit.
       THE RULER IS REBUILT ONLY WHEN THE WHOLE SECOND CHANGES. buildRuler() is windowed to the visible
       stretch (queue 101/95) so it is cheap, but this path runs on every pointermove of the most common
       gesture in the app — the one three separate reports call laggy on his phone — and a rebuild per
       frame is exactly the cost the per-move path was designed to avoid. Between boundaries the ruler
       is at most a second short, which is under one tick and invisible. */
    let farEnd = clipMove.layer.start + (clipMove.layer.duration || 0);
    (clipMove.group || []).forEach(g => { const e = g.layer.start + (g.layer.duration || 0); if (e > farEnd) farEnd = e; });
    const P = FM.scene.project;
    if (farEnd > (P.duration || 0) + 1e-6) {
      const wasWhole = Math.ceil(P.duration || 0);
      P.duration = Math.round(farEnd * 1000) / 1000;
      if (Math.ceil(P.duration) !== wasWhole) {
        buildRuler();
        const need = PAD + P.duration * pps + laneViewW();
        if ((parseFloat(innerEl.style.width) || 0) < need) innerEl.style.width = need + 'px';
      }
    }
    /* `quiet` is the auto-scroll calling. It skips the canvas repaint, and that is not an
     * optimisation — it is the whole reason the previous three attempts at this feature went red.
     *
     * FM.requestRender feeds noteMotion (js/app.js), the adaptive-quality heuristic: enough renders
     * close together and the app decides it is IN MOTION and calls resizeCanvas() to drop the preview
     * to a lower resolution, snapping back a moment after you stop. That is correct behaviour and it
     * is why an editor looks softer while you drag. But a rAF loop repainting every frame while the
     * finger sits still holds the preview in that state, and three tests that measure canvas geometry
     * were then measuring a canvas that had quietly been resized underneath them — "the box is 157px
     * off the text" and "the point landed at u=0". Nothing in the scene, the scroller or the scroll
     * position was wrong, which is exactly why two attempts were spent looking at those.
     *
     * The cost is small and worth naming: while the finger is HELD at the edge the canvas does not
     * repaint, so if the playhead sits over the clip the picture lags the scroll. Every actual finger
     * movement repaints, and so does releasing — and while you are edge-scrolling you are looking at
     * the timeline, where the clip does keep moving, not at the canvas. */
    if (!quiet) FM.requestRender();
  }

  /* Drag a clip to the edge of the screen and the timeline comes to meet you (queue 115) — the
   * behaviour the paint-select drag and a trim already have.
   *
   * THREE BRAKES, and each one is a bug that actually happened rather than defensive habit:
   *  1. STOP IF THE SCROLL DID NOT MOVE. `v !== 0` only says the finger is inside the edge band.
   *     Pinned at scrollLeft 0, a leftward step is a no-op — so the loop re-armed forever, re-placing
   *     the clip and re-rendering every frame off a pointer that had not moved.
   *  2. A HARD FRAME CAP. A headless test starts a drag and never releases it; a loop that only ends
   *     on pointerup then never ends, and an earlier attempt hung the whole suite exactly that way.
   *     A cap makes an endless loop structurally impossible rather than merely unlikely.
   *  3. A BOUNDED SCROLLER. A trim cannot extend past its media, so growing the scroller to meet it
   *     terminates. A clip move has no such limit, and "grow the scroller, then scroll into the space
   *     you just made" is unbounded — one missed pointerup and the timeline runs away at 120px a
   *     frame. Capped at the end of the composition (or the dragged clip) plus half a screen. */
  /* Stop the loop wherever a gesture ends — pointerup, pointercancel, or an abort. It also stops on
   * its own the moment clipMove goes null, but a frame already queued would still run once, and a
   * feature whose failure mode is "a loop nobody is watching" should not rely on that. */
  function endClipEdgeScroll() {
    if (clipScrollRAF) { cancelAnimationFrame(clipScrollRAF); clipScrollRAF = 0; }
  }

  function clipEdgeScroll() {
    clipScrollRAF = 0;
    touchGesture();   // queue 751: an edge-hold IS a live gesture — the finger stops moving and this loop does the travelling, so without a stamp here rebuild() calls it stale and recovers a drag that is still happening
    if (!clipMove || !clipMove.moved || !timelineEl) return;
    if (++clipMove._scrollFrames > CLIP_SCROLL_MAX) return;                    // brake 2
    const rect = timelineEl.getBoundingClientRect();
    /* ⚠️ queue 823: THE SAME EDGE BAND AS A TRIM, not the raw 46px. queue 707 shrank the trim's band to 6%
       of the lane because 46px is a quarter of a phone's timeline — and wired `trimZonePx` into the trim
       path only. On a 380px screen the head takes 66px, so the lane is 314px and a raw 46px band on each
       side made 29% of it a trigger, against 15% for a trim on the same screen. Nudging a clip that
       happened to sit near an edge started a scroll nobody asked for, and the ramp below divides by the
       same number, so it also ran twice as fast for the same finger position. */
    const zone = trimZonePx(rect);
    const x = clipMove.lastX, headRight = rect.left + HEAD_W, MAX = 22;
    let v = 0;
    if (x > rect.right - zone) v = Math.min(MAX, ((x - (rect.right - zone)) / zone) * MAX);
    else if (x < headRight + zone) v = -Math.min(MAX, (((headRight + zone) - x) / zone) * MAX);
    if (v === 0) return;
    /* BRAKE 4 — MEASURED, and it is the whole of what "breaks" means in queue 524.
     * Once `start` is pinned at the ceiling the clip cannot move right any further, but this loop kept
     * scrolling anyway, and every scroll shifts the drag origin (`clipMove.startX -= moved`) so the
     * clip's SCREEN position marches left while the finger travels right. Traced on a 4s clip in a 4s
     * project, 45px steps: left went 584 → 560 → 516 → 472 → 428 → 404 — the clip ran backwards, away
     * from the finger, all the way to where it started. Not a freeze; the opposite of the gesture.
     * Scrolling right at the ceiling reveals nothing, because nothing can go there. So: stop.
     * Returning without re-arming is safe and is what `v === 0` above already relies on — the next
     * pointermove near an edge re-arms the loop, so dragging back off the ceiling resumes normally. */
    if (v > 0 && clipMove.atCeil) return;
    if (v > 0 && innerEl) {                                                    // brake 3
      /* The limit is computed from where the clip STARTED, never from where it is now. Deriving it
       * from the live position looks equivalent and is the runaway itself: the loop pushes the clip
       * right, which pushes the limit right, which makes room to scroll further, which pushes the clip
       * further. Measured — the scroller went 900px → 1904px off a single test drag, and stayed there.
       * `origStart` cannot move for the length of the drag, so this terminates by construction. */
      const pps = pxPerSec();
      /* ⚠️ `origProjDur`, NOT the live duration — this used to read `FM.scene.project.duration`, which
       * was safe only while nothing grew it mid-drag. Queue 524 now does, so a live read would be the
       * runaway this brake's own comment warns about: the clip grows the project, the project raises
       * the limit, the limit makes room to scroll further. Both terms are now frozen at drag start. */
      const far = Math.max((clipMove.origProjDur != null ? clipMove.origProjDur : FM.scene.project.duration), clipMove.origStart + clipMove.layer.duration);
      const limit = PAD + far * pps + timelineEl.clientWidth;
      const need = Math.min(limit, timelineEl.scrollLeft + timelineEl.clientWidth + v + 120);
      if ((parseFloat(innerEl.style.width) || 0) < need) innerEl.style.width = need + 'px';
    }
    const before = timelineEl.scrollLeft;
    timelineEl.scrollLeft = Math.max(0, before + v);
    const moved = timelineEl.scrollLeft - before;
    if (!moved) return;                                                        // brake 1
    clipMove.edgeScrolled = true;   // queue 690: the release adopts the time this scroll put under the centre line
    /* The origin shift. The finger has not moved but the content under it has, so the clip must move
     * by the scrolled amount. Shifting the drag's ORIGIN by that amount makes the existing `dx` absorb
     * it with no second term anywhere — without this the clip stops dead at the edge while the timeline
     * slides underneath it, which feels worse than having no auto-scroll at all. */
    clipMove.startX -= moved;
    applyClipMoveAt(clipMove.lastX, clipMove.lastShift, true);   // quiet: see applyClipMoveAt
    clipScrollRAF = requestAnimationFrame(clipEdgeScroll);
  }

  // The trim auto-scroll zone for THIS viewport: TRIM_EDGE on a desktop, 6% of the width on a phone (queue 707).
  function trimZonePx(rect) { return Math.min(TRIM_EDGE, Math.max(12, Math.round(rect.width * 0.06))); }
  FM._trimZonePx = trimZonePx;   // seam: the test reads the real zone rather than copying 6%
  FM._trimDrag = function () { return trimDrag; };   // seam (queue 752): the brake counter
  // While a trim finger sits near a viewport edge, scroll the timeline so the clip can keep extending past
  // the screen. Re-arms via rAF until the finger leaves the edge or the drag ends.
  function trimEdgeScroll() {
    trimScrollRAF = 0;
    touchGesture();   // queue 751: same for a trim held at the edge
    if (!trimDrag || !timelineEl) return;
    if (++trimDrag._scrollFrames > CLIP_SCROLL_MAX) return;   // the same brake as clipEdgeScroll, for the same reason (queue 524 / 707)
    const rect = timelineEl.getBoundingClientRect(), zone = trimZonePx(rect);
    const x = trimDrag.lastX, headRight = rect.left + HEAD_W, MAX = 22;
    let v = 0;
    if (x > rect.right - zone) v = Math.min(MAX, ((x - (rect.right - zone)) / zone) * MAX);
    else if (x < headRight + zone) v = -Math.min(MAX, (((headRight + zone) - x) / zone) * MAX);
    if (v === 0) return;
    if (v > 0 && innerEl) {   // ensure room to the right before scrolling into it
      const need = timelineEl.scrollLeft + timelineEl.clientWidth + v + 120;
      if ((parseFloat(innerEl.style.width) || 0) < need) innerEl.style.width = need + 'px';
    }
    const before = timelineEl.scrollLeft;
    timelineEl.scrollLeft = Math.max(0, before + v);
    if (timelineEl.scrollLeft !== before) trimDrag.edgeScrolled = true;   // queue 690: see adoptEdgeScrolledTime
    applyTrimAt(trimDrag.lastX);
    trimScrollRAF = requestAnimationFrame(trimEdgeScroll);
  }

  /* LETTING GO MUST NOT THROW THE VIEW BACK (queue 690, fourth hunt). Queue 115 made a clip — and a trim
     handle, which had it first — carry the timeline along when he holds it at the screen edge, his words
     "without needing to let go and then scroll". The scroll handler ignores those scrolls on purpose
     (`if (trimDrag || clipMove || kfDrag || scrub) return`), so FM.time never followed the view; and the
     release's rebuild runs updatePlayhead, which writes scrollLeft = FM.time × px-per-second. So the moment
     he lifted his finger the timeline jumped back to where the playhead was BEFORE the drag, and what he
     had just placed was off the screen — measured at 380: the clip went from x 309..435 under his finger
     to x 629..755; on PC a trimmed end went from x 1268 to x 2615. He had to scroll to find it, which is
     the very chore 115 was built to save him.
     The fixed-centre rule (the scroll handler below) says whatever sits under the centre line IS the
     current time, so the release adopts it — read from scrollLeft BEFORE the rebuild (which may re-zoom),
     and AFTER autoFitDuration, because scrubTime clamps to the project and a trim does not grow the
     project until the fit runs. Only when the edge really scrolled: a drag that never reached the edge
     leaves the playhead exactly where it was. The gesture must already be cleared, or updatePlayhead
     refuses to write scrollLeft. An ABORTED drag (restoreGestures) puts the clip back and keeps the old
     view on purpose — the view follows the edit, and there is no edit. */
  function adoptEdgeScrolledTime(g) {
    if (!g || !g.edgeScrolled || !timelineEl || !timelineEl.clientWidth || !FM.scrubTime) return;
    FM.scrubTime(snapT(Math.max(0, timelineEl.scrollLeft / pxPerSec())));
  }

  /* ═══ HOW FAR ONE WHEEL EVENT ZOOMS (queue 690, sixth hunt) ═════════════════════════════════════════════════════
   * Both wheel zooms — this timeline's Cmd/Ctrl+wheel and the preview's (js/canvas-edit.js onWheel) — multiplied by a
   * FIXED step per event and chose the direction with `deltaY < 0 ? in : out`. The size of the event was thrown away,
   * and that broke two things a Mac trackpad does all the time:
   *   · a PINCH arrives as a stream of tiny Ctrl+wheel events (Chrome sends deltaY = −100·ln(scale) in all), so a
   *     gentle pinch-out — a dozen 1.5px events, the fingers spread a fifth — zoomed the timeline 5.35×, while one
   *     whole 100px notch of a mouse wheel zoomed it 1.15×. He could not zoom a little: it slammed toward the limit;
   *   · a SIDEWAYS swipe has deltaY 0, and 0 is not < 0, so every event of it was a zoom OUT — twelve took the preview
   *     to 0.40×, and with the camera selected zoomed his camera out, keyed it at the playhead and saved it.
   * So the factor follows the event: exp(−deltaY/100) is exactly the scale the fingers made, and it is capped at the
   * old per-event step, so one notch of a mouse wheel (100px, well past the cap) zooms precisely as far as it always
   * did. An event with no up-or-down in it, or more sideways than up-or-down, zooms nothing (1). Lines (deltaMode 1,
   * Firefox's wheel) and pages (2) are brought to pixels first, or a Firefox notch of 3 would barely move. */
  FM.wheelZoomFactor = function (e, step) {
    let dy = +e.deltaY || 0, dx = +e.deltaX || 0;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    dy *= unit; dx *= unit;
    if (!dy || Math.abs(dx) > Math.abs(dy)) return 1;
    return Math.max(1 / step, Math.min(step, Math.exp(-dy / 100)));
  };

  FM.timeline = {
    /* End the live ≡ drag WITHOUT its drop (queue 924 review) — for the switch's throw, which is a drop of its own. A
       no-op when nothing is being dragged. */
    abandonReorder() { const f = abandonActiveReorder; if (f) f(); return !!f; },
    // Whether a trim drag is live. Read-only seam: the hold guard (queue 336) is only meaningful if a
    // test can tell "a trim started" from "nothing happened", and without this the mouse half of that
    // test can only assume it worked — which is not a test.
    _trimming: function () { return !!trimDrag; },
    inheritLoopModes: inheritLoopModes,   // queue 921 S0: the derived write rebuild() has always done
    /* WHERE A MOMENT IN TIME SITS ON THE RULER, in #tl-inner coordinates (queue 921 S0). The one place
       this arithmetic is written for anything drawn ACROSS the timeline rather than inside a lane — the
       snap line and the loop region already use exactly this, and presence's remote playheads will. A
       second hand-written copy is how an overlay ends up a head-width out at one zoom and right at
       another, which is the whole reason it is a function. */
    timeToX: function (t) { return HEAD_W + PAD + (t || 0) * pxPerSec(); },
    /* Simple mode P1: the ONE time scale both timelines draw with (Full's #timeline stays laid out under Simple's), and
       whether a Full gesture is live (the editor switch refuses — shakes — rather than tear a drag out from under a finger). */
    pxPerSec: function () { return pxPerSec(); },
    gestureLive: function () {
      if (!(clipMove || trimDrag || kfDrag || slipDrag || cueDrag || reorderActive || headPan)) return false;
      if (!gestureIsStale()) return true;          // a live hold: a fresh stamp, or a finger still down (queue 781)
      /* queue 541's wreckage (a lost pointer): it refused the switch with a shake and no line, on every tap, until something
         else rebuilt (review 6 Oct). Put it back exactly as rebuild() does — Simple's rebuild returns before that check. */
      recoverStuckGesture();
      if (FM.requestRender) FM.requestRender();
      return false;
    },
    /* Call `fn` at the end of every REAL rebuild (never a deferred one). Returns the unsubscribe. */
    onRebuilt: function (fn) {
      if (typeof fn !== 'function') return function () {};
      rebuiltFns.push(fn);
      return function () { const i = rebuiltFns.indexOf(fn); if (i >= 0) rebuiltFns.splice(i, 1); };
    },
    /* Put every in-flight gesture back where it started and drop it (queue 921 S0, spec §8.7). With a
       predicate, only when one of the layers being held matches — the restore itself is all-or-nothing
       because restoreGestures is, and that is honest: at most one gesture is ever live, plus the clips
       riding along with a multi-clip move. Returns whether anything was aborted. */
    abortGestures: function (pred) {
      if (typeof pred === 'function' && !gestureLayerIds().some(id => pred(id))) return false;
      const live = !!(clipMove || trimDrag || kfDrag || slipDrag || cueDrag || clipTap);   // clipTap too: a finger inside the hold window is holding that layer (review fix)
      abortGestures();
      return live;
    },
    // exposed for the suite (queue 364 clause 2): a real :hover cannot be synthesised, so the thing the
    // hover DRIVES is what gets driven.
    _markHover: markHover,
    /* Which timeline gesture, if any, is still live. Exposed because a drag that OUTLIVES the thing
     * that started it is invisible state: nothing on screen says so, the timeline does not complain,
     * and the next feature to key off `clipMove` inherits a drag it never started. That is not
     * hypothetical — it is what the #115 edge-scroll tripped over, and it cost a bisect to find
     * because the symptom appeared in three unrelated tests measuring canvas geometry.
     * Read-only: a snapshot of booleans, so nothing outside can steer a gesture. */
    /* One frame of the clip auto-scroll, with no gesture required (queue 115). A seam purely so the
     * suite can assert the thing that cost this feature three attempts: that a loop frame does NOT
     * repaint the canvas, because repainting every frame holds the preview in motion mode and resizes
     * it underneath anything measuring canvas geometry. Guarded on there being no live drag, so it
     * can never steer a real one. */
    /* A SCRIPTED CLIP DRAG, driven through the real applyClipMoveAt (queue 524). A genuine pointer
     * drag cannot be driven in the suite's iframe — clip rects come back 0 there, which is why the
     * ceiling is checked on this function's SOURCE. But the two things queue 524 changed are pure
     * state, not geometry: whether the project grows while the finger is still down, and whether the
     * drag knows it is pinned at its ceiling. Both are reachable without a single rectangle.
     * `applyClipMoveAt` reads a screen x and divides by pxPerSec(), so the caller passes SECONDS and
     * this converts — and its only DOM read is a `.clip` lookup that is already null-guarded.
     * Restores the layer starts and the duration on the way out, so nothing survives the call. */
    _dragTrace: function (offsetsSec, projDur) {
      if (clipMove) return null;                           // never reach into a real drag
      const L = (FM.scene.layers || [])[0];
      if (!L) return null;
      const P = FM.scene.project;
      const saveStarts = FM.scene.layers.map(l => l.start), saveDur = P.duration;
      if (projDur != null) P.duration = projDur;
      const pps = pxPerSec();
      const out = [];
      touchGesture();
      clipMove = { layer: L, origStart: L.start, origProjDur: (P.duration || 0), startX: 0, moved: true, group: [], _excl: {}, sup: null };
      try {
        (offsetsSec || []).forEach(sec => {
          applyClipMoveAt(sec * pps, true, true);          // shiftKey: bypass snapping, so this measures the clamp and the growth, not the snap targets
          out.push({ start: +L.start.toFixed(3), dur: +(P.duration || 0).toFixed(3), atCeil: !!clipMove.atCeil });
        });
      } finally {
        clipMove = null; hideSnap();
        FM.scene.layers.forEach((l, i) => { l.start = saveStarts[i]; });
        P.duration = saveDur;
      }
      return out;
    },
    _edgeScrollTick: function (quiet) {
      if (clipMove) return false;                          // never reach into a real drag
      const L = (FM.scene.layers || [])[0];
      if (!L) return false;
      /* A throwaway gesture over a real layer, because the guard at the top of applyClipMoveAt means
       * a tick without one would return before reaching the branch under test — a seam that always
       * passes is the exact kind of dead test this feature has already produced. The layer's start is
       * put back, so nothing survives the call. */
      const save = L.start;
      touchGesture();   // queue 541: a gesture that never gets stamped looks stale to rebuild() the instant it starts
      clipMove = { layer: L, origStart: L.start, origProjDur: (FM.scene.project.duration || 0), startX: 0, moved: true, group: [], _excl: {}, sup: null };
      try { applyClipMoveAt(0, false, quiet !== false); }
      finally { L.start = save; clipMove = null; hideSnap(); }
      return true;
    },
    _dragState: function () {
      const live = [];
      if (clipMove) live.push('clipMove');
      if (trimDrag) live.push('trimDrag');
      if (kfDrag) live.push('kfDrag');
      if (slipDrag) live.push('slipDrag');
      if (cueDrag) live.push('cueDrag');
      if (clipTap) live.push('clipTap');
      /* A finger still in the pinch tracker after a test is leaked state too, and the nastiest kind: every
         later one-finger gesture then reads as a pinch's SECOND finger, and three unrelated flick/drag/hold
         tests fail saying their fixtures made no gesture. That is exactly how it surfaced on 2 Sep (queue
         699's orphan sub-case pressed and never lifted). Named here so it is charged to the culprit. */
      if (pointers.size) live.push('pointers:' + pointers.size);
      return { any: live.length > 0, live: live };
    },
    // …and the way to end one. abortGestures already exists for pinches and rebuilds; the suite needs
    // it so one test's leaked drag cannot be charged to the next test that runs.
    _abortGestures: function () { abortGestures(); pointers.clear(); pinch = null; heldPointers.clear(); },   // the suite's reset: fingers too (pinch AND held — queue 781), or one leak poisons every gesture test after it
    // The scrub glide's tuning, exposed so the suite can pin the effect sliders to it — see queue 116.
    /* maxV/stopAt are DERIVED per zoom now (queue 614) — reporting the old seconds constants here
       would be a seam that lies. friction is unchanged and is what the glide-parity test compares. */
    get momentumTuning() {
      return { friction: MOM_FRICTION, maxV: momCapTime(), stopAt: momStopTime(),
               maxVPx: MOM_MAX_V_PX, stopAtPx: MOM_STOP_PX };
    },
    _lastFling: function () { return _lastFling; },
    _fling: startMomentum, _scrollFling: startScrollMomentum, _glides: function (stop) { if (stop) { stopMomentum(); stopScrollMomentum(); } return !!(momentumRAF || scrollMomRAF); },   // suite seams: a flick without its gesture
    _clearFling: function () { _lastFling = null; },
    // exposed so the suite can prove delete-parity with FM.animatedProps without faking a double-click
    deleteKeyframesAt: deleteKeyframesAt,
    // Read-only view of the magnet. The ⋯ menu could not tick 'Snapping' because this was a
    // module-local with no way out — so the one timeline toggle that DEFAULTS ON was also the one
    // that never showed its state, and tapping it looked like it did nothing.
    isSnapping: function () { return snapping; },
    init() {
      rulerEl = document.getElementById('tl-ruler');
      tracksEl = document.getElementById('tl-tracks');
      playheadEl = document.getElementById('tl-playhead');
      innerEl = document.getElementById('tl-inner');
      timelineEl = document.getElementById('timeline');
      HEAD_W = readHeadW();
      const zo = document.getElementById('btn-zoomout'), zi = document.getElementById('btn-zoomin');
      if (zo) zo.addEventListener('click', () => this.zoomBy(1 / 1.5));
      if (zi) zi.addEventListener('click', () => this.zoomBy(1.5));
      const sn = document.getElementById('btn-snap');
      // Announce the new state — see the note on btn-onion in js/app.js. Snapping is invisible until
      // the next drag, so without this the button looks like it did nothing at all. (queue 111)
      if (sn) sn.addEventListener('click', () => {
        snapping = !snapping; sn.classList.toggle('active', snapping);
        if (FM.toast) FM.toast(snapping ? 'Snapping on' : 'Snapping off', 1500);
      });
      // Cmd/Ctrl + wheel zooms the timeline — by as much as the wheel moved, so a trackpad pinch zooms as far as the
      // fingers spread and a mouse notch still steps 1.15× (queue 690, sixth hunt: see FM.wheelZoomFactor above)
      if (timelineEl) timelineEl.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();   // held even when nothing zooms: Ctrl+wheel is the BROWSER's page zoom otherwise
        const f = FM.wheelZoomFactor(e, 1.15);
        if (f !== 1) this.zoomBy(f, timeFromX(e.clientX));
      }, { passive: false });
      // FIXED-CENTRE CONTRACT: whatever sits under the centre line IS the current time. A plain horizontal
      // scroll (trackpad / scrollbar / wheel) therefore MOVES the playhead. Without this, scrolling left
      // scrollLeft decoupled from FM.time, so the next render (selecting/deselecting a clip) snapped the
      // view back to the playhead — the "I'm 40s in, click a clip, get sent to the start" bug.
      /* The ruler now draws only what is on screen (see buildRuler), so it has to be redrawn as the
       * view moves. Deliberately its OWN listener rather than a line inside the handler below: that one
       * drives FM.time and the playhead and has a stack of hard-won guards, and this needs none of
       * them. Repaints only when the view has left the margin the last paint covered — during a normal
       * flick that is a handful of repaints, not one per frame — and coalesces onto a rAF. */
      if (timelineEl) timelineEl.addEventListener('scroll', () => {
        syncMarkerClip();                                            // one style write; see buildRuler
        if (_rulerRAF || !_rulerAt || _rulerAt.all) return;
        const w = rulerWindow();
        const covered = w.a >= _rulerAt.a && w.b <= _rulerAt.b;
        if (covered) return;
        _rulerRAF = requestAnimationFrame(() => { _rulerRAF = 0; buildRuler(); });
      }, { passive: true });
      if (timelineEl) timelineEl.addEventListener('scroll', () => {
        if (trimDrag || clipMove || kfDrag || scrub) return;            // those drive scroll/time themselves
        // A HIDDEN timeline cannot have been scrolled by a hand. While the focused text editor is
        // open, body.text-editing hides #timeline-panel, so every updatePlayhead write to scrollLeft
        // is clamped to 0 by a 0-width box — and this handler read that clamp as "the user scrolled
        // to the start" and dragged the playhead back to 0. Anything that seeks while the editor is
        // open (walking captions cue by cue, for one) was silently undone a frame later.
        if (!timelineEl.clientWidth) return;
        /* ⚠️ …AND A RESIZED ONE WAS NOT SCROLLED BY A HAND EITHER (#955, hunt MEDIUM). The strip is sized
         * for the scrollport the last layout saw: scroll range = (scrollport + project) − scrollport = the
         * project. Widen the window and the scrollport grows while the strip keeps its old width until the
         * debounced rebuild, so the range shrinks under the playhead's scrollLeft and the browser pulls it
         * back into range — and this handler read that pull as a scroll and moved the playhead to it.
         * Measured on v17.11, a 2 s project at 1.2 s or 1.9 s: 900→1280 and a phone's 380→700 put the
         * playhead at 0, 1280→1600 at 0.47 s; narrowing never clamps, so only widening lost it. The same
         * pull comes from anything that widens the timeline without resizing the window (the PC text
         * editor hiding the inspector, a layout switch), and the ResizeObserver fires AFTER the scroll
         * event, so the check lives here, where the wrong conclusion was drawn.
         * The lane this strip was sized for differing from the lane on screen means the geometry moved
         * under the strip: re-size it for the new lane and put the strip back under FM.time, which is
         * the only record of where the playhead was. It fires at most once per width change — sizing
         * the strip is what makes the two agree again — so a hand's next scroll drives the playhead as
         * before. The clips follow on the rebuild the resize / ResizeObserver already schedule.
         * The one cost, accepted: a hand's scroll that happens to be the FIRST event after a width change
         * (a desktop scrollbar appearing as rows are added is the everyday case) is not read — one event,
         * a few px, and the strip stays under the playhead — rather than being read against a stale strip. */
        if (sizedLaneW && Math.abs(laneViewW() - sizedLaneW) > 0.5) {
          applyInnerWidth();
          FM.timeline.updatePlayhead();
          return;
        }
        let sL = timelineEl.scrollLeft;
        /* STOP AT THE WALL, IN THIS EVENT (queue 104). Ezra, on PC: "when you swipe left and right on
         * the timeline and it hits the end it glitches a little bit, like it keeps going past the wall
         * but then corrects itself and pulls back."
         * The strip can scroll further than the project is long. This handler clamped the TIME to the
         * duration but left scrollLeft wherever the browser's momentum had carried it, so the view sat
         * out past the end until the 160ms settle timer below fired updatePlayhead, which writes
         * scrollLeft back to time * pps. That late correction IS the pull-back he is describing — the
         * position was always going to be fixed, just visibly and a sixth of a second afterwards.
         * Clamping here makes the end a wall the scroll stops against, with nothing left to correct.
         * lastProgScroll is updated too, so our own write is not read back as another user scroll. */
        const maxSL = Math.max(0, FM.scene.project.duration * pxPerSec());
        if (sL > maxSL + 0.5) {
          sL = maxSL;
          timelineEl.scrollLeft = maxSL;
          lastProgScroll = maxSL;
          stopMomentum();                                               // a flick that reached the end is spent
        }
        if (Math.abs(sL - lastProgScroll) < 1) return;                  // our own playhead-driven write → ignore (no feedback loop)
        lastProgScroll = sL;
        // USER gesture in progress: the finger owns scrollLeft — updatePlayhead must not yank it
        // back to the snapped-frame pixel mid-swipe (at high zoom a frame is many px, so the yank
        // made scrubbing jagged and could pin you against a frame boundary entirely). Time still
        // snaps per frame; the strip settles onto the exact notch when the gesture goes idle.
        userScrollAt = performance.now();
        clearTimeout(scrollSettle);
        scrollSettle = setTimeout(() => { userScrollAt = 0; FM.timeline.updatePlayhead(); }, 160);
        FM.scrubTime(snapT(Math.max(0, Math.min(FM.scene.project.duration, sL / pxPerSec()))));
      }, { passive: true });
      // Grabbing the timeline while it's PLAYING pauses it. Detected on the raw INPUT (touch/
      // mouse down + wheel), not the scroll event — during playback the playhead's own auto-scroll
      // rewrites scrollLeft every frame, so user scrolls get swallowed by the feedback guard above.
      if (timelineEl) {
        // queue 823: `stopScrollMomentum` too — this line killed the horizontal glide only, so putting a
        // finger on a clip or a layer name did not stop the LAYER LIST sliding, and the stab that was meant
        // to stop it landed as a tap on whatever slid under it. Capture phase, so a clip's own
        // stopPropagation cannot hide the grab.
        /* ⚠️ …AND A TOUCH THAT CATCHES A GLIDE IS A CATCH, NOT A TAP (queue 690). Stopping the glide was only half of
           it: the same touch still reached the clip's release as an unmoved tap and selected the clip under it — on the
           phone that collapses the timeline to that one row and brings up the edit sheet, so every catch of a flick
           cost him his view and a tap-off (measured with trusted touches). #timeline is touch-action:none, so the
           browser's own "a touch that stops a moving list is not a tap" never applies here; this is it, by hand. The
           finger is remembered by pointerId, and the clip tap, the bare-lane / ruler deselect and the layer-name tap
           each skip their tap for it. Only a glide still visibly moving counts (GLIDE_CATCH_PX, 50px a second): a
           tap made as the tail creeps to a stop is meant as a tap. Touch and pen only — a mouse click keeps clicking. */
        timelineEl.addEventListener('pointerdown', (e) => {
          const fast = (momentumRAF && Math.abs(momV) * pxPerSec() > GLIDE_CATCH_PX) || (scrollMomRAF && Math.abs(scrollMomV) > GLIDE_CATCH_PX);
          glideCatch = (fast && e.pointerType !== 'mouse') ? e.pointerId : null;
          pausedByPress = FM.playing ? e.pointerId : null;   // #1388 (2): this runs before the clip's own pointerdown, which reads it
          stopMomentum(); stopScrollMomentum(); if (FM.playing) FM.pause();
        }, true);   // any grab kills a glide + pauses
        timelineEl.addEventListener('wheel', (e) => { stopMomentum(); if (!e.ctrlKey && !e.metaKey && FM.playing) FM.pause(); }, { passive: true });
      }
      // two-finger PINCH zoom — tracked on window in CAPTURE phase so clip/ruler stopPropagation can't hide it
      const pdist = () => { const p = [...pointers.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
      const pmidX = () => { const p = [...pointers.values()]; return (p[0].x + p[1].x) / 2; };
      window.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch' || !timelineEl || !(e.target instanceof Node) || !timelineEl.contains(e.target)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        // abortGestures (not raw nulls): restore half-applied clip/trim/kf edits AND clear the
        // orphaned hold timer that could otherwise grab the WRONG clip on a later tap.
        // A ≡ reorder drag OWNS its finger: a second thumb must not convert it into a pinch.
        if (pointers.size === 2 && !reorderActive) { dragging = false; scrub = null; abortGestures(); pinch = { startDist: pdist(), startZoom: effZoom(), anchorTime: timeFromX(pmidX()) }; if (FM.playing) FM.pause(); }
      }, true);
      window.addEventListener('pointermove', (e) => {
        if (!pointers.has(e.pointerId)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && pointers.size === 2) {
          if (e.cancelable) e.preventDefault();
          // rAF-throttle: setZoom triggers a FULL rebuild (ruler + tracks + filmstrips) — running it
          // per pointermove (60-120Hz) froze the pinch on phones. One zoom application per frame;
          // cached strips are stretch-reused mid-pinch and the pinch-end rebuild re-crisps them.
          pinch.targetZ = pinch.startZoom * (pdist() / Math.max(1, pinch.startDist));
          if (!pinch.raf) pinch.raf = requestAnimationFrame(() => { if (pinch) { pinch.raf = 0; FM.timeline.setZoom(pinch.targetZ, pinch.anchorTime); } });
        }
      }, true);
      const endPtr = (e) => {
        if (!pointers.has(e.pointerId)) return;
        pointers.delete(e.pointerId);
        if (pointers.size < 2 && pinch) { if (pinch.raf) cancelAnimationFrame(pinch.raf); pinch = null; FM.timeline.rebuild(); }   // crisp final strips
      };
      window.addEventListener('pointerup', endPtr, true);
      window.addEventListener('pointercancel', endPtr, true);
      snaplineEl = document.createElement('div'); snaplineEl.id = 'tl-snapline'; snaplineEl.className = 'hidden';
      innerEl.appendChild(snaplineEl);
      loopRegionEl = document.createElement('div'); loopRegionEl.id = 'tl-loopregion'; loopRegionEl.className = 'hidden';
      innerEl.appendChild(loopRegionEl);

      // Fixed-centre playhead → scrub is a RELATIVE grab-and-slide for BOTH mouse and touch (the line
      // stays put, the content moves under it). A click without a drag seeks to where it was clicked.
      const onDown = (e, fromLane) => {
        if (pinch) return;   // a pinch's second finger must not spawn a scrub whose release "taps" and deselects
        // baseTime = the playhead time RIGHT NOW. The scrub slides relative to it, so it never depends
        // on timelineEl.scrollLeft (which can decouple from the playhead after a manual horizontal scroll
        // or a resize-clamp — and a tiny tap-jitter then computed (0 - dx)/pps → 0 = jump to START).
        scrub = { startX: e.clientX, startY: e.clientY, baseTime: FM.time, startScrollTop: timelineEl.scrollTop, axis: null, moved: false, downTime: snapT(timeFromX(e.clientX)), fromLane: !!fromLane, caught: caughtGlide(e) };
        beginScrub(e);
      };
      // Grab ANYWHERE the timeline could be — the ruler, the lanes, AND the empty space above/below the
      // clips (the whole scroller) — to scrub on drag / deselect on tap. Clips, trim grips,
      // keyframes, track heads and markers own their own pointers, so let those through untouched.
      timelineEl.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        /* #1330 EE3: a waiting track is a button and, like the add row below, a place a finger may start a pan (touch-action is none,
           so this handler IS the pan, and on a short phone the third track is under the fold). A mouse's press, or a pen's, stays the
           button's: the pan captures the pointer, and their click would go with it. */
        const onWait = e.pointerType === 'touch' && e.target.closest('.tl-wait');
        if (!onWait && e.target.closest('.clip, .clip-grip, .kf-dot, .track-head, .tl-marker, input, button, select, textarea')) return;
        /* ⚠️ A MOUSE PRESS ON THE PHONE-LAYOUT ADD ROW IS THE ROW'S, NOT THE SCRUB'S (queue 895). That row opens the
         * add menu on `click` and nothing else — and at <=700px it is the ONLY way in, #add-fab being hidden there.
         * onDown -> beginScrub captures the pointer on #tl-inner, and for a MOUSE Chrome then retargets mouseup, and
         * so the click, to #tl-inner: the row never hears it and the menu cannot be opened at all (measured: the
         * click landed on DIV#tl-inner, openAdd ran 0 times; neutering only the capture made it 1).
         * MOUSE ONLY, and that is deliberate. #timeline is `touch-action: none` — this handler IS the vertical pan
         * on a phone — so excluding the row for touch would make a swipe that starts on it do nothing, on the one
         * device he uses. A trusted touch is not retargeted, so a real phone never had this bug and keeps its
         * behaviour byte for byte. The PC line (.tl-addrow--line) detects its own tap on window pointerup, which
         * capture cannot steal, so it is left alone too. */
        if (e.pointerType === 'mouse' && e.target.closest('.tl-addrow:not(.tl-addrow--line)')) return;
        /* ⚠️ AND A PRESS ON THE PC ADD LINE IS THE LINE'S, WHATEVER POINTER (queue 924 review). Left to the scrub, a drag of
           the line ALSO started the timeline's vertical grab-pan, which sets scrollTop = start − dy on every move — so
           dragging the line down panned the list up, and each move threw away whatever the line's own edge auto-scroll
           had scrolled (measured: 0 → 38px, then back to 8 on the next move, over and over, the drop stuck a row short).
           The line has its own drag, its own edge scroll and its own tap (window pointerup, which capture cannot steal),
           so the scrub has nothing to add here. */
        if (e.target.closest('.tl-addrow--line')) return;
        onDown(e);
        /* #1383 (3): …BUT IT IS THE BUTTON'S UNTIL THE FINGER HAS REALLY TRAVELLED. A tap that wanders is still a click (an iPhone takes 45 px for one), so a slip of 4 px opened the menu and
           slid the timeline under it, and the lift let that run on: the playhead stood at the project's end and the new layer landed there. */
        if (scrub && e.target.closest('.tl-addrow, .tl-wait')) scrub.onAdd = true;
      });
      // right-click ruler → add / remove a marker
      // Marker menu — ONE builder for desktop right-click AND mobile long-press (parity: both
      // platforms see identical items, incl. Rename which used to be desktop-only via the inline input).
      const rulerMenuItems = (t) => {
        const P = FM.scene.project; if (!P.markers) P.markers = [];
        const near = P.markers.find(m => Math.abs(m.t - t) < 14 / pxPerSec());
        // Removing the thumbnail-frame marker must also UNPIN it — else P.thumbPinned stays true and the
        // card thumbnail freezes forever (auto-regen is gated on !thumbPinned).
        const unpinIf = (was) => { if (was) { P.thumbPinned = false; if (FM.projects && FM.projects.touchCurrent) FM.projects.touchCurrent(true); } };
        const items = [];
        /* ⚠️ NO "Rename marker…" AND NO "Remove marker" — queue 590. Ezra: *"Get rid of the pop up menu
           when holding on a benchmark to rename or delete"*, and asked which he meant, he answered:
           *"The whole thing goes I don't want to name benchmarks."* So both went, not just the menu.
           **Renaming is gone outright** — he does not want named benchmarks, so nothing replaces it.
           ⚠️ **REMOVING IS NOT LOST, AND THAT WAS VERIFIED BEFORE DELETING THIS RATHER THAN ASSUMED.**
           Parking on a marker and tapping the playhead's head removes it (queue 536 — the filled yellow
           disc means "a tap takes this one away"). MEASURED at v13.00: one marker, playhead parked on it,
           head tapped → markers went 1 → 0. **He ruled out NAMING, not deleting**, so it mattered that
           the other route was real before this one was taken away.
           ⚠️ **THE THUMBNAIL PIN KEEPS ITS ENTRY, AND FOR A CHECKED REASON.** I first wrote here that the
           head tap also unpins. **It does not — and it does not need to:** `FM.toggleMarkerAtPlayhead`
           finds with `!m.thumb`, so **the head tap can never remove a thumbnail-frame marker at all.**
           That leaves this menu item as the ONLY route to unpinning one, which is why it survives while
           the other two go — and why removing it would strand `P.thumbPinned` true and freeze the
           project card's thumbnail forever (auto-regen is gated on `!thumbPinned`).
           It is also not what he objected to: it unpins a project-card frame, not a benchmark. */
        if (near && near.thumb) {
          // The one exception, and it is not a marker action: this unpins the project-card frame, which
          // the playhead head cannot express and which is not what he was objecting to.
          items.push({ label: 'Remove thumbnail pin', danger: true, action: () => { P.markers = P.markers.filter(m => m !== near); unpinIf(true); FM.timeline.rebuild(); if (FM.history) FM.history.commit(); } });
        }
        /* NO "ADD MARKER HERE" (queue 337). Ezra: *"Get rid of the feature where holding down somewhere on
           the timeline gives you the option to add a benchmark"*.
           ⚠️ **SUPERSEDED BY queue 590 — nothing is left in this menu now.** Add went here, Clear went at
           queue 499, and Rename/Remove went at 590 when he answered *"The whole thing goes I don't want to
           name benchmarks."* The reasoning below was right at the time and he has since overruled it.
           A benchmark can still be added two other ways, checked before removing this one: tapping the
           timecode chip (js/app.js:3795) and M on a keyboard (js/app.js:4995). Worth knowing for later:
           queue 364 moves that first route onto the playhead's top, so the two changes agree rather than
           leaving the feature unreachable. */
        /* NO "CLEAR ALL MARKERS" EITHER (queue 499). Ezra, 24 Aug: *"Get rid of the feature where holding
           on the timeline gives you an option to get rid of all markers"* — the same objection as queue
           337 above, one item later. Wiping every marker in the project is not something a long-press on
           empty ruler should offer: it is the one action here that destroys work you cannot see from
           where you are pressing, and there is no confirmation step in front of it.
           ⚠️ **AND SINCE queue 590, RENAME AND REMOVE ARE GONE TOO, so this menu is now ALWAYS empty**
           except for the thumbnail-pin case above. He was asked whether he meant the popup or the feature
           and answered *"The whole thing goes I don't want to name benchmarks."*
           **Removing a benchmark survives on the playhead's head** — park on one and tap it — and that
           was MEASURED doing so (markers 1 → 0) before this was taken away, because he ruled out NAMING
           rather than deleting.
           Both callers below already refuse to open an empty menu and skip the buzz with it, so the hold
           gesture now does nothing on a benchmark, which is what he asked for. */
        return items;
      };
      rulerEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!FM.contextMenu) return;
        // With Add gone, an empty stretch of ruler has nothing to offer — and a menu that opens holding
        // nothing is worse than no menu, which is the shape of the thing being removed here.
        const it = rulerMenuItems(timeFromX(e.clientX));
        if (!it.length) return;
        FM.contextMenu.show(e.clientX, e.clientY, it);
      });
      // touch: long-press the ruler for the same marker menu (phones have no right-click)
      let rulerHold = 0, rulerHX = 0, rulerHY = 0;
      rulerEl.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        rulerHX = e.clientX; rulerHY = e.clientY;
        clearTimeout(rulerHold);
        rulerHold = setTimeout(() => {
          if (!FM.contextMenu) return;
          // Same gate as the right-click path (queue 337): nothing to offer, nothing opens — and no buzz
          // either, since a haptic for a menu that never appears is worse than silence.
          const it = rulerMenuItems(timeFromX(rulerHX));
          if (!it.length) return;
          if (navigator.vibrate) { try { navigator.vibrate(10); } catch (_) {} }
          FM.contextMenu.show(rulerHX, rulerHY + 10, it);
        }, 550);
      });
      rulerEl.addEventListener('pointermove', (e) => { if (rulerHold && (Math.abs(e.clientX - rulerHX) > 12 || Math.abs(e.clientY - rulerHY) > 12)) { clearTimeout(rulerHold); rulerHold = 0; } });
      ['pointerup', 'pointercancel'].forEach(ev => rulerEl.addEventListener(ev, () => { clearTimeout(rulerHold); rulerHold = 0; }));
      // (scrub/deselect on the lanes is handled by the #timeline pointerdown above)
      // right-click empty timeline → quick Add menu
      tracksEl.addEventListener('contextmenu', (e) => {
        if (!(e.target.classList.contains('track-lane') || e.target === tracksEl || e.target.classList.contains('tl-empty'))) return;
        e.preventDefault();
        if (!FM.contextMenu) return;
        const menu = [
          { label: 'Add text', action: () => FM.addTextLayer && FM.addTextLayer() },
          { label: 'Add rectangle', action: () => FM.addShapeLayer && FM.addShapeLayer('rect') },
          { label: 'Add ellipse', action: () => FM.addShapeLayer && FM.addShapeLayer('ellipse') },
          { label: 'Add caption track', action: () => FM.addCaptionLayer && FM.addCaptionLayer() },
          { label: 'Add controller (rig control)', action: () => FM.addNullLayer && FM.addNullLayer() },
          { label: 'Add adjustment layer', action: () => FM.addAdjustmentLayer && FM.addAdjustmentLayer() },
          { label: 'Add camera', action: () => FM.addCameraLayer && FM.addCameraLayer() },
          { label: 'Add sample clip', action: () => FM.addSampleClip && FM.addSampleClip() },
        ];
        if (FM.clipboard && FM.clipboard.length) menu.push({ label: 'Paste (' + (FM.clipboard.filter(e => !e.inside).length || FM.clipboard.length) + ')', action: () => FM.pasteClipboard && FM.pasteClipboard() });   // a copied group's members ride along uncounted (queue 914.5)
        if (FM.kfClipboard && FM.kfClipboard.length) menu.push({ label: 'Paste keyframe(s) at playhead', action: () => pasteKfAtPlayhead() });
        menu.push({ sep: true });
        menu.push({ label: 'Import media…', action: () => { FM._wantAudioOnly = false; const fi = document.getElementById('file-input'); if (fi) fi.click(); } });   // ordinary import: say so, or a stale Audio-tab stamp makes this a soundtrack (#686)
        FM.contextMenu.show(e.clientX, e.clientY, menu);
      });
      window.addEventListener('pointermove', (e) => {
        if (pinch) return;   // a 2-finger pinch is in progress → ignore any in-flight 1-finger drag math
        if (foreignPointer(e)) return;   // queue 823: this move belongs to a different finger
        if (cueDrag) {
          const pps = pxPerSec(), f = FM.scene.project.fps || 30;
          let dt = Math.round(((e.clientX - cueDrag.startX) / pps) * f) / f;
          if (!cueDrag.moved && Math.abs(e.clientX - cueDrag.startX) < 3) return;
          cueDrag.moved = true;
          const L = cueDrag.layer, cue = cueDrag.cue;
          const MIN = (FM.captions && FM.captions.MIN_CUE) || 0.1;
          const dur = L.duration > 0 ? L.duration : Infinity;
          if (cueDrag.mode === 'move') {
            const len = cueDrag.e0 - cueDrag.s0;
            let s = cueDrag.s0 + dt;
            if (isFinite(dur)) s = Math.min(s, Math.max(0, dur - len, cueDrag.s0));   // …or where it was: one that reaches past its clip's end moves from there, it does not jump inside
            s = Math.max(Math.min(0, cueDrag.s0), s);
            cue.start = s; cue.end = s + len;
          } else if (cueDrag.mode === 'trimL') {
            const from = cueSeen(L, { start: cueDrag.s0, end: cueDrag.e0 });
            let s = cueDrag.s0 < 0 && dt <= 0 ? cueDrag.s0 : Math.max(0, from.s + dt);
            s = Math.min(s, from.e - MIN);
            cue.start = s;
          } else {
            const from = cueSeen(L, { start: cueDrag.s0, end: cueDrag.e0 });
            let en = cueDrag.e0 > dur && dt >= 0 ? cueDrag.e0 : Math.min(from.e + dt, dur);
            en = Math.max(en, from.s + MIN);
            cue.end = en;
          }
          /* Re-acquire the chip if a rebuild took it (#149). Styling a DETACHED node is silent — it
           * throws nothing and shows nothing — so the drag looked live in the code and was frozen on
           * screen until the release rebuilt everything. Anything that rebuilds the timeline mid-drag
           * orphans it, so this asks the live DOM rather than trusting the reference from pointerdown.
           * data-ci is stamped on every chip when it is built, which is what makes the lookup exact. */
          if (!cueDrag.chip || !cueDrag.chip.isConnected) {
            const liveClip = tracksEl && tracksEl.querySelector('.clip[data-id="' + cueDrag.layer.id + '"]');
            cueDrag.chip = liveClip ? liveClip.querySelector('.cap-cue[data-ci="' + cueDrag.ci + '"]') : null;
          }
          if (cueDrag.chip) {
            const seen = cueSeen(L, cue);
            cueDrag.chip.style.left = (seen.s * pps) + 'px';
            cueDrag.chip.style.width = Math.max(4, (seen.e - seen.s) * pps) + 'px';
          }
          FM.requestRender();
          return;
        }
        if (clipTap) {
          const dx = e.clientX - clipTap.startX, dy = e.clientY - clipTap.startY;
          const adx = Math.abs(dx), ady = Math.abs(dy);
          clipTap.lastMoveAt = performance.now();   // finger is travelling → not a settled hold (see armHold)
          // Tap vs scrub vs hold-to-move. A horizontal-dominant drag past a low threshold is a SCRUB:
          // commit early (and kill the long-press timer) so a slow deliberate "drag the line over the
          // clips" gesture — which can travel <8px in the first 350ms — isn't hijacked into a clip move.
          /* 4px, matching the empty-lane path's own commit threshold as closely as tap discrimination
             allows (it commits at 3). At 6 the first six pixels of a swipe did nothing and then the
             playhead took all six at once — a small jump, but the second half of the same complaint. */
          const scrubIntent = adx > 4 && adx > ady;
          if (!clipTap.moved && !scrubIntent && adx < 8 && ady < 8) return;   // still a potential tap / hold
          clipTap.moved = true;
          if (clipTap.holdTimer) { clearTimeout(clipTap.holdTimer); clipTap.holdTimer = null; }
          /* A VERTICAL drag that STARTED ON A CLIP scrolls the layer list (queue 166). Ezra: "I simply
           * can't swipe up and down on the timeline… actually it's any layer not just free hand drawing
           * layers." Every pixel of movement here used to fall through to the scrub below, whatever
           * direction it went, so the only place a vertical swipe could begin was empty lane — and once
           * you have enough layers there is no empty lane left. Queue 167 removed the thing that was
           * MAKING nine rows out of one drawing, which hid this; it did not fix it.
           * It has to be done by hand: #timeline carries touch-action:none, so the browser will never
           * scroll it natively. Same axis lock the empty-lane path uses 90 lines below — commit at 5px,
           * and horizontal needs only to tie because scrubbing is the primary action here. */
          if (!clipTap.axis && (adx > 5 || ady > 5)) {
            clipTap.axis = (ady > adx + 4) ? 'y' : 'x';
            /* #768 H6: …AND A SIDEWAYS ONE IS A SCRUB, SO IT IS RECORDED LIKE ONE. The lane begins the probe on its
               pointerdown (beginScrub) and lets the release decide; here the press might still be a tap or a hold, so it
               begins at the moment the swipe commits to the x axis, which is also the moment the hold timer above has been
               cleared and the gesture can no longer become a clip move. A vertical pan never begins it. The release
               (pointerup, below) settles it into a report. */
            /* …not while it plays (the refuter's new LOW): the lane's scrub pauses playback (beginScrub) and a clip's does not, so the
               report would time the playback, not the scrub he is asked to paste */
            if (clipTap.axis === 'x' && !FM.playing) scrubProbe.begin(scrubMeta('clip'));
          }
          if (clipTap.axis === 'y') {
            /* …AND SAMPLE ITS VELOCITY, so the release glides (queue 690). Queue 415 gave the vertical pan its glide —
               "Scrolling up and down on timeline should have some glide to it like dragging left and right" — but only
               in the empty-lane branch, so the same flick glided from bare lane and stopped dead the instant his finger
               lifted from a clip (measured with a trusted touch: 147 -> 147px, where bare lane went on 80px). Queue 351
               was exactly this split for the sideways fling. Same smoothing as the lane branch, on purpose. */
            const yNow = e.timeStamp || performance.now(), yDt = yNow - (clipTap.lastTY || yNow);
            if (yDt > 0) { const cvy = (e.clientY - (clipTap.lastY != null ? clipTap.lastY : e.clientY)) / yDt; clipTap.vY = (clipTap.vY || 0) * 0.35 + (-cvy) * 0.65; }
            clipTap.lastY = e.clientY; clipTap.lastTY = yNow;
            if (timelineEl) timelineEl.scrollTop = clipTap.startScrollTop - dy;
            return;
          }
          /* SAMPLE THE VELOCITY, because this gesture has to end the same way the other one does
             (queue 351). Ezra: "Timeline doesn't scrub smoothly when you press on a layer when swiping,
             this is annoying".
             It is not the frame cost — that has been measured repeatedly and is fine. It is that a swipe
             beginning ON A CLIP and the identical swipe beginning on empty lane ran down two different
             paths, and only the empty-lane one sampled a release velocity and flung. So the same flick
             glided or stopped dead depending purely on where your finger happened to land — and on a
             timeline with layers in it there is barely any empty lane, so the version that stops dead is
             the one you almost always get. Same smoothing constants as the path 90 lines below, on
             purpose: two flings that feel different are worse than one that is slightly wrong. */
          const cNow = e.timeStamp || performance.now(), cDt = cNow - (clipTap.lastT || cNow);
          if (cDt > 0) { const cvx = (e.clientX - (clipTap.lastX != null ? clipTap.lastX : e.clientX)) / cDt; clipTap.vTime = (clipTap.vTime || 0) * 0.35 + (-cvx / pxPerSec()) * 0.65; }
          clipTap.lastX = e.clientX; clipTap.lastT = cNow;
          FM.scrubTime(snapT(clipTap.baseTime - (e.clientX - clipTap.startX) / pxPerSec()));   // relative drag-scrub (scrollLeft-independent)
          return;
        }
        if (clipMove) {
          const dx = e.clientX - clipMove.startX;
          if (!clipMove.moved && Math.abs(dx) < 4) return;   // movement threshold: distinguish click from drag
          clipMove.moved = true;
          // dragging a GROUP bar drags its members' time too — the primary's AND any group riding
          // in the multi-selection (a secondary group used to move its bar and abandon its members)
          if (!clipMove._grpInit) {
            clipMove._grpInit = true;
            if (!clipMove.group) clipMove.group = [];
            const have = new Set(clipMove.group.map(g => g.layer.id)); have.add(clipMove.layer.id);
            /* bughunt2 #6: …but never a LOCKED member. The co-drag list built from the selection already drops locked
               clips (queue 823), and FM.moveClipTo leaves a locked member where it is; this expansion did not, so dragging
               a group bar slid a member he had locked, and the release shifted its keyframes with it. */
            const expandGrp = (gid) => (FM.groupDescendants ? FM.groupDescendants(gid) : []).forEach(l => { if (!FM.staysPut(l) && !have.has(l.id)) { have.add(l.id); clipMove.group.push({ layer: l, origStart: l.start }); } });
            if (clipMove.layer.type === 'group') expandGrp(clipMove.layer.id);
            clipMove.group.slice().forEach(g => { if (g.layer.type === 'group') expandGrp(g.layer.id); });
            clipMove._excl = {}; clipMove._excl[clipMove.layer.id] = 1; clipMove.group.forEach(g => { clipMove._excl[g.layer.id] = 1; });
          }
          clipMove.lastX = e.clientX; clipMove.lastShift = !!e.shiftKey;
          applyClipMoveAt(e.clientX, e.shiftKey);
          // Near a viewport edge? Bring the timeline to meet the finger so the drag can keep going
          // past the screen, the same way a trim already does. (queue 115)
          const trect = timelineEl ? timelineEl.getBoundingClientRect() : null;
          const tzone = trect ? trimZonePx(trect) : 0;   // queue 823: the trim path's band, not the raw 46px
          if (trect && !clipScrollRAF &&
              (e.clientX > trect.right - tzone || e.clientX < trect.left + HEAD_W + tzone)) {
            // Reset per edge-hold, not per drag: leaving the edge and coming back is a fresh gesture,
            // and a cap that only ever counted down would stop working part-way through a long edit.
            clipMove._scrollFrames = 0;
            clipScrollRAF = requestAnimationFrame(clipEdgeScroll);
          }
          return;
        }
        if (slipDrag) {
          const dt = (e.clientX - slipDrag.startX) / pxPerSec();
          // drag right → the media slides right → EARLIER source shows (trimStart decreases), like [another app]
          slipDrag.layer.trimStart = Math.max(0, Math.min(slipDrag.max, slipDrag.trim0 - dt * slipDrag.rate));
          renderSlipGhost(slipDrag);   // the film visibly slides under the fixed window
          FM.seekVideosToTime(); FM.requestRender();
          return;
        }
        if (trimDrag) {
          trimDrag.lastX = e.clientX;
          applyTrimAt(e.clientX);
          // Near a viewport edge? Start the auto-scroll loop so the clip can keep extending past the screen.
          const rect = timelineEl.getBoundingClientRect();
          const zone = trimZonePx(rect);
          const inZone = (e.clientX > rect.right - zone || e.clientX < rect.left + HEAD_W + zone);
          /* ⚠️ THE ZONE SCALES WITH THE SCREEN, AND ONLY A FINGER THAT HAS DRAGGED CAN ARM IT — queue 707.
             TRIM_EDGE is 46px: 3.6% of a 1280px desktop, 12% of a 380px phone. On the phone an ordinary
             trim entered it 13px into the drag, the loop scrolled up to 22px a frame, and the scroll-aware
             delta added every scrolled pixel to the trim — MEASURED 2 Sep (tests/_rt707.py, real touch and
             paced synthetic alike): finger +5,+10,+15,+20,+25,+30px; scroll term 0,0,3,13,28,50; clip
             2.07, 2.17, 2.30, 2.50, 2.83, 3.27 — 30px of finger became 1.27s of clip, and tests/_grip.html
             could not see it because its moves all land inside one frame. A first fix ("arm only after
             the finger was seen outside the zone") changed nothing, because this drag WAS outside at 321 and
             travelled in at 336 — the measurement is what showed the rule was aimed at the wrong thing.
             So: the zone is min(TRIM_EDGE, 6% of the viewport) — 23px on a phone, 46px on a desktop — and a
             finger that has not moved 6px since it landed cannot arm it (a grab-and-rest at the very edge
             stays where it is; a grab-and-push extends past the screen, which is the behaviour he has). */
          const dragged = Math.abs(e.clientX - trimDrag.startX) >= 6;
          if (inZone && dragged && !trimScrollRAF) {
            trimDrag._scrollFrames = 0;   // queue 752: a fresh edge-hold gets a fresh brake, as the clip path's does
            trimScrollRAF = requestAnimationFrame(trimEdgeScroll);
          }
          return;
        }
        // Moving BEFORE the hold arms is a scrub past the diamond, not a retime — abandon the
        // retime rather than starting one, so brushing a keyframe can never shift it.
        if (kfDrag && !kfDrag.armed) {
          // Measure how far the finger has MOVED from where it went down — not how far the press
          // landed from the diamond's centre. Comparing against the keyframe's own time meant a
          // press anywhere but dead-centre already exceeded the threshold, and since the diamond
          // carries a deliberate ~35px touch pad around an 11px shape, most legitimate presses
          // aborted on the first speck of finger drift: no arm, no colour, no easing menu.
          const moved = Math.hypot(e.clientX - kfDrag.downX, e.clientY - kfDrag.downY);
          if (moved <= 10) return;
          if (kfDrag.armTimer) clearTimeout(kfDrag.armTimer);
          kfDots(kfDrag).forEach(d => d.classList.remove('kf-dragging'));
          const k = kfDrag;
          kfDrag = null;
          /* ⚠️ …AND THEN THE SWIPE HAS TO GO SOMEWHERE (queue 690). "A scrub past the diamond" was only ever the comment:
             the diamond's pointerdown stops propagation and captures the finger, so neither the clip's scrub nor the
             timeline's own grab heard it, and dropping kfDrag here left the finger driving nothing at all. The keyframe
             he has just set sits under the PLAYHEAD — dead centre of the lane, inside a ~35px touch pad — so the natural
             next swipe landed on it and did nothing: measured with a trusted touch, an 80px swipe from the diamond moved
             the playhead 0.00 s where the same swipe on the clip moved it 1.9 s. Queue 699 was the same dead strip on
             the trim grips. So the finger is handed to the timeline's grab, anchored where it went DOWN, and this same
             move falls through to the scrub below — sideways scrubs, up/down pans the layer list, release glides.
             Touch and pen only: a mouse drag on a clip MOVES the clip on PC, so a mouse brushing past a diamond keeps
             doing nothing, exactly as before. */
          if (k.finger && !pinch && timelineEl) {
            scrub = { startX: k.downX, startY: k.downY, baseTime: FM.time, startScrollTop: timelineEl.scrollTop, axis: null, moved: false, downTime: snapT(timeFromX(k.downX)), fromLane: false };
            beginScrub(e, 'keyframe');
          } else return;
        }
        if (kfDrag) {
          const fps = FM.scene.project.fps || 30;
          /* RELATIVE, and only past the slop (queue 690). `timeFromX(finger)` put the keyframe wherever the finger WAS,
             so a press 8px right of the diamond's centre — well inside its 35px touch pad — jumped it 3.000 s -> 3.133 s
             on the first pixel of drift, and the release wrote that into undo. The keyframe now moves by how far the
             finger has travelled since it landed, and not at all until that is more than KF_DRAG_SLOP: below it the
             gesture is still the hold, and the release opens the menu. */
          if (!kfDrag.moved && Math.hypot(e.clientX - kfDrag.downX, e.clientY - kfDrag.downY) < KF_DRAG_SLOP) return;
          const orig = kfDrag.orig[0];
          let nt = Math.round((orig + (e.clientX - kfDrag.downX) / pxPerSec()) * fps) / fps;
          nt = Math.max(0, Math.min(FM.scene.project.duration, nt));
          kfDrag.moved = true;   // armed and past the slop — every pixel from here retimes
          kfDrag.kfs.forEach(kf => { kf.t = nt; });
          // …and re-sort NOW, not on release. evalProp depends on ascending t, so carrying a keyframe
          // past its neighbour left the preview evaluating a broken curve for the rest of the drag —
          // you were placing it by watching a picture that was wrong. (bug hunt, 21 Aug)
          if (FM.sortKeyframes) FM.sortKeyframes(kfDrag.layer);
          kfDots(kfDrag).forEach(d => { d.style.left = (PAD + nt * pxPerSec()) + 'px'; });   // the whole stack travels (queue 690)
          FM.requestRender();
          return;
        }
        if (dragging && scrub) {
          const dx = e.clientX - scrub.startX, dy = e.clientY - scrub.startY;
          if (scrub.onAdd && !scrub.moved) {   // begun on a button: nothing moves within a tap's reach, and past it the slide begins where the finger is, without a jump
            if (Math.hypot(dx, dy) <= TAP_SLOP) return;
            scrub.axis = (Math.abs(dy) > Math.abs(dx) + 4) ? 'y' : 'x'; scrub.moved = true; scrub.startX = e.clientX; scrub.startY = e.clientY;
            return;
          }
          // lock to an axis once the finger commits: a clearly-vertical drag pans the layer list,
          // otherwise it's a horizontal grab-scrub (the primary action, so it wins ties).
          if (!scrub.axis && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) scrub.axis = (Math.abs(dy) > Math.abs(dx) + 4) ? 'y' : 'x';
          if (scrub.axis === 'y') {
            scrub.moved = true;   // a vertical PAN is not a tap — releasing it must never deselect (it wiped painted multi-selections)
            // sample the release velocity, same smoothing as the horizontal branch below (queue 415)
            {
              const nowY = e.timeStamp || performance.now(), ddy = nowY - (scrub.lastTY || nowY);
              if (ddy > 0) { const vy = (e.clientY - (scrub.lastY != null ? scrub.lastY : e.clientY)) / ddy; scrub.vY = (scrub.vY || 0) * 0.35 + (-vy) * 0.65; }
              scrub.lastY = e.clientY; scrub.lastTY = nowY;
            }
            timelineEl.scrollTop = scrub.startScrollTop - dy;                                  // vertical pan
          } else if (Math.abs(dx) > 3) {
            scrub.moved = true;
            // sample velocity for the release fling (event timeStamp = true input time). time moves
            // at −1/pps per screen-px, so timeVel = −(px/ms)/pps.
            const now = e.timeStamp || performance.now(), ddt = now - (scrub.lastT || now);
            if (ddt > 0) { const vx = (e.clientX - (scrub.lastX != null ? scrub.lastX : e.clientX)) / ddt; scrub.vTime = (scrub.vTime || 0) * 0.35 + (-vx / pxPerSec()) * 0.65; }
            scrub.lastX = e.clientX; scrub.lastT = now;
            FM.scrubTime(snapT(scrub.baseTime - dx / pxPerSec()));                             // horizontal grab-and-slide
          }
        }
      });
      window.addEventListener('pointerup', (e) => {
        if (foreignPointer(e)) return;   // queue 823: a second finger's release must not commit somebody else's drag
        if (trimScrollRAF) { cancelAnimationFrame(trimScrollRAF); trimScrollRAF = 0; }
        endClipEdgeScroll();
        if (cueDrag) {
          const cd = cueDrag; cueDrag = null;
          if (cd.moved) {
            if (FM.captions) FM.captions.normalize(cd.layer);
            FM.timeline.rebuild();
            if (FM.inspector) FM.inspector.refresh();
            if (FM.textEdit && FM.textEdit.cuesChanged) FM.textEdit.cuesChanged();   // #984: the PC captions box sits beside this — its list and n / N follow the drag
            if (FM.history) FM.history.commit();
          } else {
            // a plain tap on a cue puts the playhead on it (so you can see what you're about to edit)
            seekCue(cd.layer, cd.cue);
          }
          FM.requestRender();
          return;
        }
        if (dragging && scrub && !scrub.moved) {
          // A TAP on the timeline (ruler OR empty lane) NEVER seeks — only a horizontal DRAG scrubs.
          // Tapping off any clip just deselects (revealing the Add menu / dropping the phone sheet).
          // …except a touch that only CAUGHT a glide (queue 690): it stopped the timeline, it did not ask to deselect
          if (!scrub.caught && (FM.scene.selectedId || (FM.scene.selectedIds && FM.scene.selectedIds.length))) FM.selectLayer(null);
        } else if (dragging && scrub && scrub.axis === 'y' && scrub.moved) {
          // released a vertical pan → keep gliding, on the same "did the finger stop first" rule as the
          // horizontal fling: a deliberate settle (>90ms since the last move) must not throw the list.
          const upY = (e && e.timeStamp) || performance.now();
          startScrollMomentum(((upY - (scrub.lastTY || 0)) < 90) ? (scrub.vY || 0) : 0);
        } else if (dragging && scrub && scrub.axis === 'x' && scrub.moved && !FM.playing) {
          // released a horizontal grab → keep gliding with the release velocity (momentum), unless the
          // finger had already STOPPED before lifting (last move >90ms ago = a deliberate settle, no fling).
          const upT = (e && e.timeStamp) || performance.now();
          const fresh = (upT - (scrub.lastT || 0)) < 90;
          startMomentum(fresh ? (scrub.vTime || 0) : 0);
        }
        /* queue 768: only a real horizontal scrub is a reading — from the lane, or (#768 H6) from a clip. The clip's half HAS
           to be decided on this line, not in the clipTap branch below where the rest of that gesture's release lives: this
           line runs first, `scrub` is null on a clip scrub, and cancel() empties the samples and drops `live`, so a settle()
           placed down there would find nothing left to settle and the report would still never be written (the refuter's
           catch on the hunt's first version of this fix). */
        if ((scrub && scrub.axis === 'x' && scrub.moved) || (clipTap && clipTap.axis === 'x' && clipTap.moved)) scrubProbe.settle(); else scrubProbe.cancel();
        if (scrub && scrub.onAdd && scrub.moved) shieldClicks(300);   // #1383 (3): a slide that began on the add row opens nothing where it ends
        dragging = false; scrub = null;
        if (clipTap) {
          const ct = clipTap; clipTap = null;
          shieldClicks(300);   // a tap that selects opens the sheet under the finger too (queue 707)
          if (ct.holdTimer) clearTimeout(ct.holdTimer);
          // a deliberate tap selects (opens the property menu); in select-mode it TOGGLES membership
          // like head taps do — the big clip bar collapsing a painted multi-selection was maddening
          /* …unless this touch CAUGHT a glide (queue 690, see glideCatch): stopping the timeline is all it asked for, and
             selecting here collapsed the phone timeline to the one row and raised the edit sheet under his finger. */
          if (!ct.moved) {
            if (ct.caught) { /* a catch, not a tap */ } else if (FM.selectMode && FM.toggleSelect) { FM.toggleSelect(ct.layer.id); FM.refreshAll(); }
            else {
              /* #1388 (2): A FINGER HAS NO DOUBLE-CLICK. The computer's double-click opens the clip's card (the clip's dblclick, above), and
                 dblclick never reaches a finger, so on a phone a selected Text clip opened nothing however it was tapped. A tap on the clip
                 already selected, or a second tap within 350 ms, now does what the double-click does; a text opens its editor inside the tap,
                 as the inspector's own card does, so the keyboard can come up. Not from a trim grip or a caption. (Simple's timeline draws its own clips and takes their taps itself: none comes here.) */
              const id = ct.layer.id, now = performance.now();
              const twice = !!(lastClipTap && lastClipTap.id === id && now - lastClipTap.at < 350);
              /* Its review: a single tap on the selected clip opens only a Text (his words asked for the text); any clip opens on a
                 double-tap, as the computer's double-click; a tap that stopped playback only stops it, and arms no double-tap; a text
                 already being edited is not started again (start() over an open session ends it without its own step). */
              /* …and never into a locked text, nor for a Viewer (the press-and-hold beside it asks the same): those open as any clip
                 does, on a double-tap, as the computer's double-click opens them. */
              const edits = ct.layer.type === 'text' && !ct.layer.locked && !roNow();
              const opens = !ct.onPart && !ct.wasPlaying
                && (twice || (FM.scene.selectedId === id && edits));
              lastClipTap = (ct.onPart || opens || ct.wasPlaying) ? null : { id: id, at: now };
              FM.selectLayer(id);
              if (opens) {
                if (edits && FM.textEdit && FM.textEdit.start) {
                  if (!(FM.textEdit.isActive && FM.textEdit.isActive() && FM.textEdit.layerId && FM.textEdit.layerId() === id)) FM.textEdit.start(id);
                } else if (FM.inspector && FM.inspector.openCategory) FM.inspector.openCategory('element');
              }
            }
          }
          // …and a horizontal one that WAS a scrub keeps gliding, on the same terms as the empty-lane
          // release below: only if the finger was still travelling when it lifted, so a deliberate
          // settle-then-release still lands exactly where you put it. (queue 351)
          else if (ct.axis === 'x' && !FM.playing) {
            const cUp = (e && e.timeStamp) || performance.now();
            startMomentum(((cUp - (ct.lastT || 0)) < 90) ? (ct.vTime || 0) : 0);
          }
          // …and a vertical one keeps the layer list gliding, on the lane's own terms (queue 690)
          else if (ct.axis === 'y') {
            const yUp = (e && e.timeStamp) || performance.now();
            startScrollMomentum(((yUp - (ct.lastTY || 0)) < 90) ? (ct.vY || 0) : 0);
          }
          return;
        }
        if (clipMove) {
          const cm = clipMove; clipMove = null; hideSnap(); unliftClips();
          /* THE GRAB IS OVER, SO THE SUPPRESSION IS OVER (queue 433 clause 2). The note where this is
             stamped has always said "Cleared on pointerup/cancel" and nothing ever cleared it — the
             sheet consumed it instead, and turned it into a latch that shut that layer's panel for the
             rest of the session. Its lifetime is the gesture, and this is where the gesture ends. */
          FM._sheetSuppressFor = null;
          if (cm.moved) {
            // Moving a clip in time carries its whole animation with it: retime every keyframe by the
            // same delta (keyframe times are absolute project time, so they'd otherwise be left behind).
            if (FM.shiftLayerKeyframes) {
              FM.shiftLayerKeyframes(cm.layer, cm.layer.start - cm.origStart);
              (cm.group || []).forEach(g => FM.shiftLayerKeyframes(g.layer, g.layer.start - g.origStart));
            }
            if (FM.autoFitDuration) FM.autoFitDuration();   // fit comp to clips (grows or shrinks)
            adoptEdgeScrolledTime(cm);                        // queue 690: the view stays where he carried the clip
            FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); if (FM.history) FM.history.commit();
          }
          /* A grab that never MOVED was a plain click, so it selects here instead of on pointerdown.
             Doing it on release is what lets a drag leave the selection alone: at press time there is
             no way to know yet which of the two this is. Never seeks or scrolls the timeline. */
          else {
            if (FM.selectMode && FM.toggleSelect) { FM.toggleSelect(cm.layer.id); FM.refreshAll(); }
            else if (FM.scene.selectedId !== cm.layer.id) FM.selectLayer(cm.layer.id);
            else if (rebuildPending) FM.timeline.rebuild();   // already selected: just flush the deferred rebuild
          }
          return;
        }
        if (slipDrag) {
          const changed = Math.abs((slipDrag.layer.trimStart || 0) - slipDrag.trim0) > 1e-4;
          endSlipGhost(slipDrag);
          slipDrag = null;
          FM.timeline.rebuild();   // refresh the filmstrip to the new source window
          if (changed) { if (FM.inspector) FM.inspector.refresh(); if (FM.history) FM.history.commit(); }
          return;
        }
        if (trimDrag) {
          if (e.pointerType !== 'mouse') shieldClicks(300);   // the edit sheet opened under this finger when the trim armed (queue 707)
          if (FM.autoFitDuration) FM.autoFitDuration();   // fit comp to clips after a trim
          /* queue 823: A GRIP TOUCHED AND RELEASED IS NOT AN EDIT. This committed unconditionally, so a
             tap on a trim handle — or a press that armed and never travelled — wrote an undo entry that
             changes nothing: the next undo appeared to do nothing at all, and you had to press it twice to
             take back the edit before it. The slip release two blocks up has compared against its own
             pre-grab value since it was written; trimDrag has carried the same three values all along. */
          const TL = trimDrag.layer, td = trimDrag;
          const changed = Math.abs(TL.start - trimDrag.start) > 1e-4
            || Math.abs(TL.duration - trimDrag.dur) > 1e-4
            || (TL.trimStart != null && Math.abs((TL.trimStart || 0) - (trimDrag.trim || 0)) > 1e-4);
          trimDrag = null; hideSnap(); hideTrimHud();
          adoptEdgeScrolledTime(td);   // queue 690: the view stays where he carried the edge
          // the rebuild and the refresh stay unconditional: the grip's own colour and geometry must settle
          FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh();
          if (changed && FM.history) FM.history.commit();
          return;
        }
        if (kfDrag) {
          if (kfDrag.armTimer) clearTimeout(kfDrag.armTimer);
          const layer = kfDrag.layer, armed = kfDrag.armed, moved = kfDrag.moved, dot = kfDrag.dot;
          const openMenu = kfDrag.openMenu;   // grab it before kfDrag is nulled below
          kfDots(kfDrag).forEach(d => d.classList.remove('kf-dragging'));
          if (moved) {
            // Re-sort every animated prop (transform AND effect params) so evalProp stays correct
            // after a keyframe is dragged past a neighbour in time, dropping any keyframe the drag
            // landed exactly on top of so two don't stack at one time.
            FM.dedupDraggedKfs(layer, kfDrag.kfs);
            kfDrag = null;
            FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh(); if (FM.history) FM.history.commit();
          } else if (armed) {
            // Held long enough to arm, then released without moving → that same hold is the way into
            // the easing menu. This is where the old 450ms touch timer's job went.
            kfDrag = null;
            const r = dot.getBoundingClientRect();
            if (openMenu) openMenu(r.left + r.width / 2, r.top - 8);
          } else {
            // A plain tap. It used to rebuild the timeline and push an empty undo entry every time.
            kfDrag = null;
          }
        }
      });
      window.addEventListener('pointercancel', () => {
        if (trimScrollRAF) { cancelAnimationFrame(trimScrollRAF); trimScrollRAF = 0; }
        endClipEdgeScroll();
        abortGestures();   // RESTORE half-applied clip/trim/kf edits — never leave them in the scene
        /* ⚠️ AND THE SCRUB PROBE, WHICH THIS HANDLER FORGOT (queue 887). Every timeline scrub arms a
         * self-re-arming rAF loop, and the ONLY place that stopped it was the pointerup path. So any
         * touch the OS took away — a notification banner, an edge gesture, or the captured node being
         * replaced by the rebuild an arriving waveform triggers — left `live` true, and tick() went on
         * re-arming requestAnimationFrame at ~60fps FOR THE REST OF THE SESSION, pushing one timestamp
         * into an array per frame. Roughly 216,000 numbers an hour, the tab never idle, on the device
         * he says gets slow fastest. Every other RAF in this handler was already torn down; this was
         * the one that was not.
         * cancel(), not settle(): an interrupted gesture is not a reading, and writing a report for it
         * would pollute the very diagnostic (#768) he is asked to paste. The pointerup path makes the
         * same distinction one line at a time. */
        scrubProbe.cancel();
        dragging = false; scrub = null; pinch = null; pointers.clear(); hideSnap();
      });
      // A LAYOUT switch (classic ⇄ Studio, or drawing mode collapsing the inspector column) moves the
      // panel sideways without firing a window resize, which would leave --tl-panel-left stale and put
      // the playhead back off-centre. Observing the panel catches every one of those. Writing the var
      // can't change the panel's own size, so this cannot feed back into itself.
      const panelEl = document.getElementById('timeline-panel');
      /* ⚠️ …BUT A NEW PAD IS ONLY HALF OF IT (queue 918.5). applyInnerWidth() moves the centre line's
         number and the strip's width; every CLIP was positioned by the last rebuild, at
         HEAD_W + PAD + start × px-per-second, and keeps those numbers until the next one. On PC, opening
         the text editor hides the inspector (queue 519) and the timeline widens across the whole window
         — measured at 1280x900: PAD 229 → 536 and the lane 869 → 1176px, and with no rebuild every
         clip stayed at x=333 under a playhead at 641 reading 00:00:00, so the line crossed each clip a
         third of the way in until ✓ rebuilt it. Nothing else fires: the window did not resize.
         So when the panel's width changes the geometry a clip is drawn with, rebuild — only then, so a
         band-HEIGHT drag (the common case this observer sees) stays the cheap path it was. A hidden
         panel (0 wide) is skipped: laying clips out against a 1px lane is work thrown away the moment
         it comes back, and coming back is itself a resize that lands here. */
      if (panelEl && window.ResizeObserver) {
        let t0 = 0;
        new ResizeObserver(() => {
          clearTimeout(t0);
          t0 = setTimeout(() => {
            applyInnerWidth();
            /* Simple mode #1272 (1 Dec): WITH SIMPLE ON SCREEN, FULL'S GEOMETRY SAYS NOTHING. In Simple, rebuild() returns through
               Simple's branch before builtGeom is set, so the check below compared Full's last build with the hidden Full timeline
               under Simple's layout, and any resize of the panel rebuilt Simple. At 1280 the switch to Simple resizes it (Full wears
               #970's band, Simple does not), and that rebuild, 60 ms later, landed the switch's morph 75 to 90 ms into its 320 ms
               flight. Simple lays its clips out from the panel's left edge and width (a height change it refits itself, in
               js/simple-timeline.js's own observer, which lands nothing), so it is drawn again only when one of those two moved. */
            if (FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.simpleTimeline) {
              const r = panelEl.getBoundingClientRect();
              const movedS = !simpleGeom || (r.width > 0 && (Math.abs(r.left - simpleGeom.left) > 0.5 || Math.abs(r.width - simpleGeom.width) > 0.5));
              if (movedS) FM.timeline.rebuild();
              else FM.timeline.updatePlayhead();
              return;
            }
            const moved = builtGeom && timelineEl && timelineEl.clientWidth > 0 &&
              (Math.abs(PAD - builtGeom.pad) > 0.5 || Math.abs(laneViewW() - builtGeom.lane) > 0.5);
            if (moved) FM.timeline.rebuild();
            else FM.timeline.updatePlayhead();
          }, 60);
        }).observe(panelEl);
      }
      /* The clip-nudge pair beside the playhead (v5.01). Same two actions the inspector used to
         carry — slide the clip to the playhead, or stretch its near edge out to meet it — moved to
         where your hand already is. They straddle #tl-centerline, so the gap between them is the
         playhead itself, and each one's icon points the way the clip will actually travel. */
      const nudge = document.getElementById('tl-nudge');
      if (nudge) {
        const L = document.getElementById('tl-nudge-l'), R = document.getElementById('tl-nudge-r');
        L.addEventListener('click', () => { clipMoveToPlayhead(); });     // queue 765: one body, shared with the A / D keys
        R.addEventListener('click', () => { clipExtendToPlayhead(); });   // …and with S off the clip
      }
      // re-read --head-w on resize so the slimmer phone track-head keeps clip-x / scrub math correct
      let resizeRebuildTimer = 0;
      window.addEventListener('resize', () => {
        HEAD_W = readHeadW();   // cheap, keep synchronous so scrub math stays correct mid-resize
        // iOS fires a resize STORM as the address bar / keyboard slides (dozens of events/sec); each
        // rebuild() re-rasterizes up-to-8192px filmstrips. Collapse the storm to one trailing rebuild.
        clearTimeout(resizeRebuildTimer);
        resizeRebuildTimer = setTimeout(() => FM.timeline.rebuild(), 150);
      });
    },

    rebuild() {
      if (!tracksEl) return;
      syncWaiting(false);   // #1330 EE3: either editor starts from the phone's own head column (see syncWaiting)
      /* SIMPLE MODE P1 (DESIGN.md §8.1, §14.3): ONE DISPATCH, so the ~90 callers of rebuild() need no change. The project
         that just opened gets its own editor first; in Simple the derived writers still run exactly as below, and
         Simple draws instead of buildTracks. Full's rows are rebuilt when the switch comes back to Full. */
      if (FM.editor && FM.editor.syncProject) FM.editor.syncProject();
      if (FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.simpleTimeline) {
        if (FM.syncAddSwitch) FM.syncAddSwitch();
        FM.timeline.inheritLoopModes();
        if (FM.autoFitDuration) FM.autoFitDuration();
        FM.simpleTimeline.rebuild();
        /* Simple mode #1272: where Simple was laid out, for the panel's ResizeObserver (its left and width: the switch's morph moves
           the panel by translateY only, so neither reads differently in flight) */
        { const p = document.getElementById('timeline-panel'); if (p) { const r = p.getBoundingClientRect(); simpleGeom = { left: r.left, width: r.width }; } }
        /* the empty-start class follows the scene here too (DESIGN §7.3: the playhead shows once any layer exists). buildTracks
           is its only other writer and Simple never runs it, so the class Full set on an empty project stayed on after Simple's
           first clips and hid the playhead line until a reload (queue 980, first-user audit item 1). */
        { const tlPanel = document.getElementById('timeline-panel'); if (tlPanel) tlPanel.classList.toggle('tl-empty-start', isEmptyStart()); }
        fireRebuilt();
        return;
      }
      // A rebuild mid-gesture rips the DOM out from under an active drag (frozen kf-dot, wiped
      // marker-rename input) — an async filmstrip/waveform arrival or resize can fire one at any
      // moment. Defer it; the gesture's own release path (or the marker's commit) flushes it.
      if (clipMove || trimDrag || kfDrag || slipDrag || reorderActive || headPan) {
        /* …UNLESS THE GESTURE IS DEAD (queue 541 — see the note on `gestureStamp`). A drag whose pointer
           was lost leaves its flag set forever, and this refusal is what makes that permanent rather
           than momentary. A live drag touches the stamp on every pointermove — including the ones
           autoscroll generates — so a stamp this old means nobody is holding anything.
           (The marker rename that used to be excepted here — held by keyboard focus — is gone: queue 725 / #590.) */
        const stale = gestureIsStale();   // queue 781: an old stamp with a finger still down is a still hold, not wreckage
        if (!stale) { rebuildPending = true; return; }   // slipDrag too — a mid-slip rebuild tore down the lane holding the ghost
        recoverStuckGesture();
      }
      /* ═══ …AND WHILE HE IS TYPING A LAYER'S NEW NAME (queue 690, sixth hunt) ═══════════════════════════════════════
       * A double-click on a name swaps it for a text box that writes the name on blur or Enter. Rebuilding every row
       * tears the box out of the page WITHOUT a blur, so what he had typed was simply gone, the layer kept its old name,
       * and his next keys went to the app's one-key shortcuts (A, D and S nudge clips). Before live collaboration
       * almost nothing rebuilt the timeline mid-word; in a session every batch from a friend does (collab-bridge.js
       * afterApply → scheduleRebuild), on ANY layer — measured: he had typed "Intro tit" when Sam nudged a different
       * layer, and the box vanished. It waits for the box to let go: its blur handler clears `nameEditing` and then
       * calls rebuild() itself, which is the flush. `isConnected` so a box some other path has already removed can
       * never hold the timeline for ever. */
      if (nameEditing && nameEditing.isConnected && document.activeElement === nameEditing) { rebuildPending = true; return; }
      nameEditing = null;
      rebuildPending = false;
      /* THE SWITCH IS A READOUT OF WHERE THE ADD ROW IS, so it has to be re-read whenever the STACK
         changes — not only when the row MOVES (queue 373 clause 6, reopened by him at v10.20). His
         words: "Toggle switch doesn't update properly when you are adding layers, it should always be
         accurate to where the add layer is." The lean is `addAt / layers.length`, so adding or deleting
         a layer changes it even though addAt itself never moved — and every call site the sync had was
         a MOVE: moveAddMarker, the toggle, the two drag paths and boot. His screenshot showed three
         layers above the row and five below, i.e. 0.375, with the knob still hard up from when the
         project had none.
         Syncing from HERE rather than from each mutation is the structural version of the fix: rebuild()
         is what runs whenever the rows on screen reflect a new stack, so add, delete, duplicate, undo,
         redo, project-open and group enter/exit are all covered by construction instead of by remembering
         to add a call to each. */
      if (FM.syncAddSwitch) FM.syncAddSwitch();
      // Preserve the vertical scroll across the DOM rebuild — buildTracks empties the container, which
      // otherwise snaps the layer list back to the TOP every time you tap a layer (the "jumps to top"
      // glitch). The browser clamps if the content is now shorter (mobile solo / collapsed group).
      const sTop = timelineEl ? timelineEl.scrollTop : 0;
      /* …and hold it across the SOLO view, which the line above cannot do on its own (queue 312). See
         soloLayerId: the one-row view is shorter than the viewport, so the browser clamps scrollTop to
         0 while it is up and every subsequent read is of a position that no longer exists. Captured
         here, on the rebuild that ENTERS solo, while the old full-height list is still on screen and
         the number is still true. */
      const soloNow = !!soloLayerId();
      if (soloNow) { if (preSoloScroll === null) preSoloScroll = sTop; }   // guarded: a rebuild WHILE solo would capture the clamped 0 over the good value
      FM.timeline.inheritLoopModes();   // queue 921 S0: same line, now callable on its own — see inheritLoopModes
      // Recompute the project length from the clips on EVERY rebuild — the timeline is drawn right
      // afterwards, so its length can never be stale no matter which edit triggered the rebuild.
      if (FM.autoFitDuration) FM.autoFitDuration();
      syncWaiting(waitingTracks());   // #1330 EE3: the wider column, for the waiting tracks alone
      /* #1389 (19): the eye that has the keys is drawn anew with its row, at his own press and at a friend's change. It is found again by its layer */
      const eyeAt = allEyes().indexOf(document.activeElement) >= 0 ? document.activeElement.dataset.lid : null;
      // Freeze the lane width for this pass — see laneViewW. try/finally so a throw inside buildTracks
      // cannot leave a stale width latched for the rest of the session.
      _laneFrozen = 1; _laneW = 0;
      try {
        // BEFORE applyInnerWidth, not after — the whole point. See syncGroupClass.
        syncGroupClass();
        applyInnerWidth();
        builtGeom = { pad: PAD, lane: laneViewW() };   // queue 918.5: what every clip below is laid out with
        buildRuler();
        buildTracks();
        this.updateLoopRegion();
        this.updatePlayhead();
      } finally { _laneFrozen = 0; _laneW = 0; }
      /* Coming OUT of solo, the remembered position wins — it is the only copy of where he was. The
         browser clamps it for us if the list is shorter than it was (a layer deleted while selected). */
      let want = sTop;
      if (!soloNow && preSoloScroll !== null) { want = preSoloScroll; preSoloScroll = null; }
      if (timelineEl && timelineEl.scrollTop !== want) timelineEl.scrollTop = want;
      /* its own row alone: with the row gone (a friend deleted the layer, its group closed) the keys go to no other eye, or the next Space hid that layer */
      if (eyeAt) { const again = allEyes().filter(function (e) { return e.dataset.lid === eyeAt; })[0]; if (again) again.focus({ preventScroll: true }); }
      /* queue 921 S0: …and tell whoever is drawing ON TOP of these rows that they are new elements now.
         Presence paints other people's playheads and selections into the timeline, and buildTracks
         above replaced every row it had them on. Last, so a listener sees the finished rows, and only
         on a REAL rebuild — the deferred-during-a-gesture return above never reaches here, which is
         what stops an overlay being placed against rows that are about to be rebuilt anyway. */
      fireRebuilt();
    },

    updateLoopRegion() {
      if (!loopRegionEl) return;
      const P = FM.scene.project, pps = pxPerSec();
      if (P.loopIn != null && P.loopOut != null && P.loopOut > P.loopIn) {
        loopRegionEl.style.left = (HEAD_W + PAD + P.loopIn * pps) + 'px';
        loopRegionEl.style.width = ((P.loopOut - P.loopIn) * pps) + 'px';
        loopRegionEl.classList.remove('hidden');
      } else loopRegionEl.classList.add('hidden');
    },

    clipKey(k) { return clipKeyAction(k); },   // queue 765: A / S / D from the keyboard (js/app.js) — see clipKeyAction
    clipOp(name) { return clipOpAction(name); },   // queue 914.1: the phone's quick row and multi-select row — see clipOpAction
    seen() { return tlSeen(); },   // #1380: is this timeline the one on the screen? (js/app.js pcRowCross)
    /* THE CLIP KEYS (queue 765 + 772). One rail on the seam, three keycaps, the keyboard's own mapping: clipKeyAction decides what
       A / S / D do from where the playhead is, so the letters never change — only the tooltips and which far-side key is dimmed.
       Replaces syncNudge (the move/extend pair) and syncTrim (the trim/split trio), which floated on the playhead. */
    syncKeyRail() {
      const rail = document.getElementById('key-rail');
      if (!rail) return;
      /* #1255 S70 (the logger's check of 7931ee1a, change 2): while a press on the stage holds the inspector's build back (under the
         look, on a computer, over the ADD card), the card is left exactly as it is, its head too: the keys arrive with the layer's
         card at the release, which builds the page and runs this again (js/inspector.js fullRelease, its refresh) */
      const selK = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
      if (FM.inspector && FM.inspector._full && FM.inspector._full.holds && FM.inspector._full.holds(selK)) return;
      const targets = clipToolTargets();
      const n = targets.length;
      /* Hidden while the Effects view or the effects browser is up — queue 803, his second message: "it would be better if they
         just didn't show up at all when you're in the effects menu… But if you still press ASND, it works." The keyboard path
         (app.js KeyA/S/D → clipKey) never looks at this element, so the keys keep working with the row gone. */
      const view = (FM.inspector && FM.inspector.currentView) ? FM.inspector.currentView() : 'home';
      const inBrowser = !!(FM.fxBrowser && FM.fxBrowser.isOpen && FM.fxBrowser.isOpen());
      /* Shown on the clip's main grid (and the multi-select panel, which is that grid's other face); hidden inside every
         sub-panel — the Effects view he named, and the slider lists and the easing editor, whose graph the row would
         otherwise take 51px from (the suite measured it collapsing to 22px). */
      const shown = !!n && view === 'home' && !inBrowser && !(FM.editor && FM.editor.isSimple && FM.editor.isSimple());   // Simple mode P1: Simple has no A/S/D keycaps (✂ is inert until Phase 2)
      rail.classList.toggle('hidden', !shown);
      /* ON THE TITLE LINE, one mode for every band height. A row under the name (46x41 with letters) costs the band
         51px, and the band can be dragged down to 232px where the grid's cards are already at their 40px floor — test 285
         measured 17px of scrolling at 240. So the three keys sit on the title line, right-aligned, 42x34 with a small
         caption: bigger than the 30x28 caps he rejected, out of the grid's way, and the band is told only the 7px the
         title line grows by (`--insp-extra`, which the card arithmetic subtracts). */
      const panel = document.getElementById('inspector-panel');
      if (panel) {
        panel.classList.toggle('keys-on', shown);
        panel.style.setProperty('--insp-extra', shown ? '7px' : '0px');
      }
      /* #1380 (9): the keys take their room from the layer's name beside them, which ends in … before them (styles.css .keys-on; under the look
         tools/look/layout/inspector.css), so while they are up the whole name is in the field's title, and js/app.js's own words for the field
         once they have gone. This runs on every move of the playhead, so it writes only a title that changed. */
      const nameBox = document.getElementById('proj-name-s');
      if (nameBox && (shown || nameBox.title.indexOf('Layer name: ') === 0)) {
        const says = shown ? 'Layer name: ' + nameBox.value : (selK ? 'Layer name' : 'Project name');
        if (nameBox.title !== says) nameBox.title = says;
      }
      if (!shown) return;
      const side = clipToolSide(targets);
      const A = document.getElementById('key-a'), S = document.getElementById('key-s'), D = document.getElementById('key-d');
      if (!A || !S || !D) return;
      const many = n > 1 ? 'all ' + n + ' clips' : 'the clip';
      if (side === 0) {
        A.title = n > 1 ? 'A: trim ' + n + ' clip starts to the playhead' : 'A: trim the start to the playhead (drop everything before it)';
        S.title = n > 1 ? 'S: split all ' + n + ' at the playhead' : 'S: split at the playhead';
        D.title = n > 1 ? 'D: trim ' + n + ' clip ends to the playhead' : 'D: trim the end to the playhead (drop everything after it)';
        A.disabled = false; D.disabled = false;
      } else {
        const right = side > 0;   // playhead is PAST the clip → everything moves/grows rightwards
        A.title = right ? 'A: nothing to do, the playhead is to the right, so D moves ' + many : 'A: move ' + many + ' left to the playhead';
        D.title = right ? 'D: move ' + many + ' right to the playhead' : 'D: nothing to do, the playhead is to the left, so A moves ' + many;
        S.title = n > 1 ? 'S: extend all ' + n + ' clips to the playhead' : (right ? 'S: extend the end of the clip to the playhead' : 'S: extend the start of the clip to the playhead');
        A.disabled = right; D.disabled = !right;
        /* #1380 (6): ON AN EDGE a key has nothing to bring over (the block is there already) or to stretch, so its title says the line a press
           says, and it stays a live button: a dimmed one would say nothing at all */
        if (blockOnEdge(targets)) { A.title = 'A: ' + edgeLine(targets); D.title = 'D: ' + edgeLine(targets); A.disabled = D.disabled = false; }
        if (allOnEdge(targets)) S.title = 'S: ' + edgeLine(targets);
      }
      /* #1385 (20): …but it LOOKS dimmed there, as the key that has nothing to do does, and a press on it still says the line (aria-disabled, which takes the press) */
      const edge = side !== 0 && blockOnEdge(targets), edgeS = side !== 0 && allOnEdge(targets);
      const state = side === 0 ? 'inside' : (side > 0 ? 'right' : 'left');
      [A, S, D].forEach(b => {
        b.setAttribute('aria-label', b.title); b.dataset.state = state;
        const dim = b === S ? edgeS : edge;
        if (dim !== (b.getAttribute('aria-disabled') === 'true')) { if (dim) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
      });
      if (rail.dataset.wired) return;   // handlers are static — bind once
      rail.dataset.wired = '1';
      [A, S, D].forEach(b => b.addEventListener('click', () => { clipKeyAction(b.dataset.key); }));
    },

    updatePlayhead() {
      if (!tracksEl) return;
      FM.timeline.syncKeyRail();   // queue 765 + 772: the rail on the seam replaced the two floating groups
      if (FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.simpleTimeline) { FM.simpleTimeline.updatePlayhead(); return; }   // Simple mode P1
      const pps = pxPerSec();
      // UNIVERSAL fixed-centre (phone + desktop): #tl-centerline is a CSS-pinned static line at 50vw
      // that NEVER moves and JS never touches it — we only scroll the CONTENT so the current time sits
      // under it. (Relative drag-scrub also drives FM.time, which re-enters here to set scrollLeft.)
      const targetScroll = Math.max(0, FM.time * pps);
      /* READ THE GEOMETRY BEFORE WRITING scrollLeft, not after (queue 387).
         This function runs on EVERY animation frame of playback — 60 times a second, twice per drawn
         frame of a 30fps project (measured: 180 calls to 90 renders, tests/_playcost.html). It used to
         write scrollLeft and then read scrollLeft and clientWidth back, and a layout-dependent read
         after a layout-dirtying write forces the browser to flush layout synchronously, there and then,
         inside the frame. Reading first costs nothing — the values are the ones the last painted frame
         left behind — and `sL` after our own write is simply the value we wrote, which we know.
         This is an efficiency fix with a measured size (~0.3ms a frame at 6x CPU throttle with 8 clips),
         NOT the answer to his report: that is still open, and the probe does not reproduce it. */
      const t = FM.time;
      let sL = timelineEl ? timelineEl.scrollLeft : 0;
      const visW = timelineEl ? timelineEl.clientWidth : 0;
      /* CLAMPED THE WAY THE BROWSER WOULD. `scrollLeft = x` silently pins x to the scrollable range, so
         taking the written value on trust overstates sL at the very end of the timeline — and sL is what
         the label's right-hand cap is measured from, which is the IMG_2445 defect the comment below
         exists to fix. scrollWidth is read up here with the others, and a scrollLeft write cannot change
         it, so this stays one read pass. */
      const maxScroll = timelineEl ? Math.max(0, timelineEl.scrollWidth - visW) : 0;
      if (timelineEl && !trimDrag && !clipMove && !kfDrag && (!userScrollAt || performance.now() - userScrollAt > 150)) {
        if (Math.abs(sL - targetScroll) > 0.5) { timelineEl.scrollLeft = targetScroll; sL = Math.min(targetScroll, maxScroll); }
        lastProgScroll = targetScroll;   // remember our own write so the resulting 'scroll' event is ignored
      }
      // Light the live keyframe the playhead is sitting on. Half a frame of tolerance, because a
      // keyframe's time and FM.time are both floats and an exact compare would flicker.
      const kfTol = 0.5 / Math.max(1, (FM.scene.project && FM.scene.project.fps) || 30);
      tracksEl.querySelectorAll('.kf-dot.kf-live').forEach(d => {
        d.classList.toggle('kf-here', Math.abs(parseFloat(d.dataset.t) - t) <= kfTol);
      });
      tracksEl.querySelectorAll('.clip').forEach(clipEl => {
        const l = FM.layerById(FM.scene, clipEl.dataset.id);
        clipEl.classList.toggle('under-playhead', !!l && t >= l.start && t < l.start + l.duration);
        // Light the caption cue that is actually on screen right now — the same "which cue is
        // showing" answer the compositor uses, so the bar never disagrees with the picture.
        if (l && FM.captions && FM.captions.isTrack(l)) {
          const liveI = FM.captions.indexAt(l, t);
          clipEl.querySelectorAll('.cap-cue').forEach(ch => ch.classList.toggle('live', +ch.dataset.ci === liveI));
        }
        /* The clip NAME stays at the clip's START (v6.21). It used to track the clip's VISIBLE left
         * edge as you scrolled, so the name slid along the bar and stayed on screen even once the
         * clip's beginning had gone past the left edge. Ezra: "currently the names of layers follow
         * and stay on screen, I want them to just stay at the start of the layer and not move along
         * with you." He is right about what it cost: a name that moves is a name you cannot use as a
         * landmark — you lose the one fixed mark that tells you where a clip actually begins, and on a
         * timeline of several long clips every label ends up crowded against the same left edge,
         * which is where they all look identical.
         * The RIGHT-hand cap below stays. That half fixed a different, real defect (IMG_2445): the
         * label box is sized off the CLIP, so on a clip wider than the screen a long name had the
         * whole clip to run in, never reached its own ellipsis, and ran out past the ≡ reorder handle
         * off the edge of the view. It still needs a viewport-relative edge to bite on. */
        const label = clipEl.querySelector('.clip-label');
        if (label) {
          const base = clipEl.classList.contains('sel') ? 17 : 9;
          const clipLeft = parseFloat(clipEl.style.left) || 0;
          const lLeft = base;
          label.style.left = lLeft + 'px';
          // …and the mirror of that on the RIGHT. The label box is sized off the CLIP (left:9/right:9),
          // so on a clip wider than the screen a long layer name had the whole clip to run in: it
          // never hit its own ellipsis, it just kept going past the ≡ reorder handle and off the
          // right edge (IMG_2445, "Black hshshsh…"). Cap it at the visible viewport instead, minus the
          // handle's 30px + its 5px inset + 4px of clearance, and text-overflow finally has an edge
          // to bite on. Same coordinate space as the sticky-left above, so it holds at any scroll,
          // any zoom, any head width — and on desktop, where the scroller is narrower than the window.
          if (visW > 0) {
            const vx = HEAD_W + clipLeft + lLeft - sL;                    // label's x within the scroller viewport
            label.style.maxWidth = Math.max(0, visW - 39 - vx) + 'px';
          }
        }
      });
    },

    setZoom(z, anchorTime) {
      // The floor used to be 0.25, which showed 20 seconds across the lane — a two-minute edit could
      // never be seen end to end, so you scrolled blind. 0.02 puts ~250 seconds on screen (Ezra: "you
      // should be able to zoom out of the timeline way more"). Nothing gets more expensive out there:
      // the ruler thins its notches to stay >=5px apart, so a wider view draws FEWER of them.
      zoom = Math.max(0.02, Math.min(maxZoom(), z));   // #860 hunt #7: 12, or less where 12 would pass the layout limit (maxZoom)
      const at = (anchorTime != null) ? anchorTime : FM.time;
      this.rebuild();
      if (timelineEl) timelineEl.scrollLeft = Math.max(0, at * pxPerSec());
      this.updatePlayhead();
      const zl = document.getElementById('tl-zoom-label');
      // 2 decimals below 1x — "0.1x / 0.0x / 0.0x" made every zoomed-out step look identical
      const ez = effZoom();
      if (zl) zl.textContent = (ez < 1 ? (Math.round(ez * 100) / 100) : (Math.round(ez * 10) / 10)) + '×';
    },
    /* From the zoom ON SCREEN (#860 hunt #7): a project that grew past the limit at 12× keeps `zoom` at 12 while it
       draws at less, and a step out from 12 would change nothing on screen until it fell below that. */
    zoomBy(f, anchorTime) { this.setZoom(effZoom() * f, anchorTime); },
    // exposed so the view bar can dim its arrows at the ends of the range (setZoom clamps to 0.02 to maxZoom)
    getZoom() { return effZoom(); },
    /* The deepest zoom THIS project can be laid out at: 12, or less once 12 would pass the browser's layout limit
       (#860 hunt #7). The view bar dims its zoom-in arrow against this, not against a fixed 12. */
    maxZoom() { return maxZoom(); },
    stopMomentum() { stopMomentum(); },
  };
})(window.FM);
