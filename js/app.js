/* FreeMotion — App wiring: global state, render loop, import, playback, panels, events. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  FM.scene = FM.newScene();
  FM.time = 0;
  FM.playing = false;
  FM.loop = false;

  let canvas, ctx, readoutEl, dropHint;
  let renderQueued = false;
  let layerDragIdx = null;
  let rafId = null;
  /* Every FM.pause() bumps this, and requestPlay captures it before it awaits. A reversed or
   * frame-blend clip's decode takes SECONDS, and every navigation path (home.js, storage.js) only
   * calls FM.pause() — nothing cancelled the in-flight request, so the awaited continuation woke up
   * and called FM.play() for a screen that was no longer on. Verified live: at t=800ms Home is open
   * and playing is false; at t=3400ms, decode done, playing is true with Home still open, FM.time
   * advancing, #btn-play showing PAUSE, the clip's audio coming out of the project browser with no
   * transport in sight, and the rAF tick + full render loop running behind the overlay. With loop on
   * it never stopped by itself. Opening a DIFFERENT project was worse: the continuation started that
   * one playing on its own, and FM.media.get() on the dropped recs can throw on the way. */
  let _playGen = 0;
  let _framesAwaited = 0;   // #1237: Play is waiting for frames (FM.requestPlay)
  const _framesAsked = FM.framesAsked = [];   // #1239: the clips whose frames he waits for (FM.ensureReverseCache; js/tracker.js has a place in it too); what is made in the background makes way for them
  let _lastDrawnFrame = -1;   // the project frame the canvas currently shows (see tick's frame-drop)

  /* ---------- rendering ---------- */
  let ghostC = null;
  /* #768 H7 (the 22 Oct hunt and its refuter): ONION SKIN STEPS ASIDE WHILE THE TIMELINE IS SCRUBBED, AND COMES BACK WHEN IT STOPS.
     The ghosts are two more renders of the selected layer, with all its effects, at t ± 0.2 s, on every frame: on a scrub with
     onion skin on that is three renders a frame where the rest of the app does one, under his thumb on the phone. So while
     the timeline is being scrubbed they are held back, and drawn again on the frame the scrub settles on.
     WHAT COUNTS AS A SCRUB is FM.scrubTime, the coalesced path every finger scrub uses (the lane, the clip, the ruler, the
     fling's glide, the scroll-scrub), and only from its SECOND step inside MOTION_GAP of the one before: a one-off
     jump to a caption cue (also FM.scrubTime) is not a scrub, and draws its ghosts at once as before. Not body.fm-moving or
     _inMotion: both are set by ANY run of renders (the effect browser's preview, a slider, a project opening), so onion skin
     would blink off for whatever followed them, and a picture taken within 700 ms of an ordinary render would lose its ghosts.
     WHEN IT STOPS: FM.setTime (a deliberate place, the fling's settle among them) ends the hold and draws them at once; and the
     motion idle timer in noteMotion, which already repaints sharp when a drag stops, ends it too and draws them if they were
     held. At rest nothing has changed: no scrub, no hold, the same two ghosts on every frame. */
  let _scrubHeld = false, _scrubLast = 0, _ghostsHeld = false;
  // Onion skin: faint tinted ghosts of the selected animated layer at t±Δ (past=cyan, future=red).
  function drawOnionSkin(hold) {
    if (!hold) _ghostsHeld = false;
    const sel = FM.selectedLayer(FM.scene);
    if (!sel) return;
    // Walk the parent chain so a layer driven by an animated parent/null also gets ghosts, and so
    // applyParentChain can resolve the parents (they're included as invisible clones below).
    const chain = []; const seen = new Set([sel.id]); let pid = sel.parent;
    while (pid && !seen.has(pid)) { seen.add(pid); const pl = FM.scene.layers.find(l => l.id === pid); if (!pl) break; chain.push(pl); pid = pl.parent; }
    const animated = l => Object.keys(l.transform).some(k => FM.isAnimated(l.transform[k]));
    if (!animated(sel) && !chain.some(animated)) return;  // nothing moving (self or rig) → skip
    if (hold) { _ghostsHeld = true; return; }   // #768 H7: mid-scrub; noteMotion's idle timer draws them when it stops
    const P = FM.scene.project;
    if (!ghostC) ghostC = document.createElement('canvas');
    /* The ghost plate belongs on the TARGET's pixel grid, like every plate in the compositor (v9.26).
     * It was project-sized AND reassigned every frame — and assigning width/height reallocates the
     * backing store, which the compositor's own guards exist to avoid. On the 12.2-megapixel project
     * from queue 202 that is a 48 MB allocation thrown away twice per frame while onion skin is on.
     * renderScene derives __fmRS from the canvas it is handed, so sizing it here is all that is
     * needed for the ghost render itself to follow. */
    const gps = Math.min(1, ctx.canvas.__fmRS || 1);
    const gw = Math.max(1, Math.round(P.width * gps)), gh = Math.max(1, Math.round(P.height * gps));
    if (ghostC.width !== gw || ghostC.height !== gh) { ghostC.width = gw; ghostC.height = gh; }
    const gctx = ghostC.getContext('2d');
    // Parents included as invisible clones: resolvable by applyParentChain but never drawn; only `sel` renders.
    const mini = { project: Object.assign({}, P, { background: null }), layers: chain.map(pl => Object.assign({}, pl, { visible: false })).concat([sel]) };
    // These ghost renders jump the clock +/-0.2s on the SAME layer object, which walks Motion Blur
    // (Footage)'s per-layer time record backwards and forwards and leaves it resetting on every
    // paint — with onion skin on, the effect never blurred at all. The flag tells it to pass the
    // frame through untouched for the ghosts; cleared in the finally so a thrown render can't leave
    // it stuck on.
    FM._mfGhost = 1;
    try {
    [-0.2, 0.2].forEach(dt => {
      const tt = FM.time + dt;
      if (tt < sel.start || tt > sel.start + sel.duration) return;
      gctx.clearRect(0, 0, P.width, P.height);
      FM.renderScene(gctx, mini, tt);
      gctx.save();
      gctx.globalCompositeOperation = 'source-atop';
      gctx.fillStyle = dt < 0 ? 'rgba(80,200,255,0.55)' : 'rgba(255,110,110,0.55)';
      gctx.fillRect(0, 0, P.width, P.height);
      gctx.restore();
      // project coords → preview pixels (zoomed previews are supersampled and cropped)
      ctx.save(); if (FM.applyPreviewTransform) FM.applyPreviewTransform(ctx);
      ctx.globalAlpha = 0.4; ctx.drawImage(ghostC, 0, 0, P.width, P.height); ctx.restore();   // plate is target px, ctx is project units
    });
    } finally { FM._mfGhost = 0; }
  }
  FM._onionGhostSize = () => (ghostC ? [ghostC.width, ghostC.height] : null);   // suite seam: the plate is a SIZE claim
  // Rule-of-thirds grid + title-safe margin guides (preview only, never exported).
  function drawGuides() {
    const P = FM.scene.project, w = P.width, h = P.height, lw = Math.max(1, w / 960);
    ctx.save();
    if (FM.applyPreviewTransform) FM.applyPreviewTransform(ctx);   // same project→preview mapping renderScene uses
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(255,255,255,.22)';
    for (let i = 1; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(w * i / 3, 0); ctx.lineTo(w * i / 3, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, h * i / 3); ctx.lineTo(w, h * i / 3); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(41,217,187,.65)'; ctx.lineWidth = lw * 1.5;
    const mx = w * 0.05, my = h * 0.05;
    ctx.strokeRect(mx, my, w - 2 * mx, h - 2 * my);   // title-safe 90%
    ctx.restore();
  }
  let _frameSig = '';   // FM.adjNeedsFrame's answer at the last render ('' = nothing needs the whole frame)
  function render() {
    if (!ctx) return;
    /* A TIER STEP IS APPLIED BY THE NEXT FRAME (the unnumbered Editing lags entry, (b), 6 Nov). The ladder used to resize
       the canvas AND repaint it from inside notePlaybackCost, straight after the frame it had just judged, so every step
       drew the heaviest frame of the run twice in one display interval: on a layer with five effects at a 4x throttle,
       that is the hitch you feel each time the preview softens or sharpens. The ladder now only asks, and this frame
       sizes the new backing store and paints it once. The frame after a step is still the one _skipCost leaves out. */
    if (_resizePending) { sizeCanvas(); syncDrawOverlay(); }
    /* THE PREVIEW ONLY (queue 549). Ezra: "when you go to the end of a layer you can't see it anymore…
       even if it wasn't the last thing it should still be visible when you're at the end of it".
       A layer's window is half-open, which is the right convention — and the EXPORTER must keep it, or a
       2s clip lands 61 frames long (an existing test caught exactly that when this nudge lived inside
       renderScene). But the playhead can be PARKED on an exact boundary, and there the alternative is
       staring at an empty canvas. So the nudge is here, on the preview path, and the file is untouched.
       `_endInstantTime` returns t unchanged unless nothing is live at t and something ends exactly
       there — so a cut still shows the incoming clip. */
    /* THE CAPTION HE IS TYPING IS DRAWN AS IT LOOKS ONCE IT IS IN (queue 690, seventh hunt) — THE PREVIEW ONLY, and
       only while the playhead is standing still. v16.98 gave every caption its own entrance, and the caption editor
       parks the playhead 0.05 s into the caption it opens (it has to be inside it, and before any later caption that
       overlaps it, or the editor binds the wrong one) — the first frame of that entrance. With Fade in or Pop that
       frame is empty and with Typewriter it is one letter, so on his phone he tapped › and typed every caption blind:
       the field had his words and the canvas above the keyboard had none of them. Moving the playhead cannot cure it,
       because the entrance grows with every letter he types (the stagger) and a caption from Detect speech starts
       empty. So the one caption bound to the editor holds its settled look here, the way the reference apps show text
       while the keyboard is up — every other caption, and this one the moment he presses play, animates exactly as
       it exports. `_typingCue` lives for this one call: the exporter, thumbnails and the onion skin never see it. */
    FM._typingCue = (!FM.playing && FM.textEdit && FM.textEdit.typingCue) ? FM.textEdit.typingCue() : null;
    /* THE CROP DEPENDS ON THE SCENE TOO (#482 5.1 review): previewCrop / previewScale ask FM.adjNeedsFrame, and nothing
       re-measures the canvas when an effect changes — only a zoom, a pan or a resize did. So giving an adjustment layer a
       Local radius while zoomed in would have kept the slice until he next panned. When the answer changes, re-measure
       (debounced, and a no-op when the canvas box comes out the same). */
    if (FM.adjNeedsFrame && FM.refreshPreviewScale) {
      const fr = FM.adjNeedsFrame(FM.scene), sig = fr ? 'f' + fr.maxScale : '';
      if (sig !== _frameSig) { _frameSig = sig; FM.refreshPreviewScale(); }
    }
    canvas.__fmDraft = draftBudget();   // #1392: how long this frame may work on its pixel effects, 0 = as long as they take
    try { FM.renderScene(ctx, FM.scene, FM._endInstantTime ? FM._endInstantTime(FM.scene, FM.time) : FM.time); }
    finally { FM._typingCue = null; }
    if (FM.onionSkin && !FM.playing) drawOnionSkin(_scrubHeld);   // #768 H7: held back while the timeline is scrubbed
    if (FM.showGuides) drawGuides();
    if (FM.canvasEdit) {
      const pS = FM.playing ? FM._framePhaseSink : null, e0 = pS ? performance.now() : 0;   // #202 G6: only while What's slow measures
      FM.canvasEdit.update();
      if (pS) { pS.editMs += performance.now() - e0; pS.editN++; }
    }
    /* queue 921 S0: the other people's cursors, selections and playheads are drawn AFTER the frame and
       the selection box, on their own layer — never by re-rendering the scene (the judge's finding: a
       presence repaint must not cost a full render). A stub hook today; the body arrives at S5. */
    if (FM.collab && FM.collab.active && FM.collab.presence) FM.collab.presence.onRender();
  }
  FM.requestRender = function () {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      const _t0 = performance.now();
      _asked = true; try { render(); } finally { _asked = false; }
      const ms = performance.now() - _t0;
      _queuedMs += ms;
      noteMotion(ms);
    });
  };
  /* The time queued repaints have taken, in total (the unnumbered Editing lags entry, (c), the review of 6 Nov). The effects
     sheet's preview leaves the phone as long as each frame took, and on a video layer a frame's seek lands as a `seeked`
     repaint INSIDE that wait: this lets the sheet count it as time the phone was busy, not free. */
  let _queuedMs = 0;
  FM._queuedRenderMs = () => _queuedMs;

  // How many canvas pixels to keep per project pixel, so vector edges rasterise at the real screen
  // resolution instead of being a stretched bitmap. Zooming to 4x on a phone spreads a 1080px comp
  // across ~4600 device pixels — without this every shape edge is a 4px smear (the thing Ezra
  // photographed next to [the reference app]). Capped by a pixel budget: a 4K comp at 3x zoom on a 3x
  // screen would otherwise ask for a 100-megapixel canvas.
  const MAX_PREVIEW_PX = 12e6;   // ~12MP — comfortably above any phone screen, far below a GPU limit

  /* ---------- adaptive playback quality --------------------------------------------------------
   * Smoothness beats detail WHILE PLAYING, and detail beats everything when you stop to look. So
   * the preview drops resolution during playback and snaps back to full the moment you pause —
   * which is why other editors look softer in motion and sharpen on the last frame.
   *
   * It's adaptive rather than a fixed setting because the whole point is that the same build has to
   * be smooth on a phone AND use the headroom of a fast desktop. We measure how long a frame
   * actually takes to render and move a tier at a time, with hysteresis so it settles instead of
   * oscillating. A slow machine sinks to a tier it can hold; a fast one climbs back to 1.0 and
   * effectively never leaves it.
   */
  const PLAY_TIERS = [1, 0.8, 0.62, 0.48, 0.36, 0.28];
  let _playTier = 0, _renderAvg = 0, _tierCooldown = 0, _resizePending = false;   // _resizePending: a tier step the next frame applies
  let _coolMin = Infinity, _coolFrames = 0, _coolBudget = 0;   // a step's settle measured in time as well as frames (Editing lags (a))
  const COOL_MIN_FRAMES = 3;
  /* A read-only window onto the adaptive ladder, for probes and the suite (queue 130). Ezra reports
   * "it also still doesn't compress the quality in the canvas playback" — a claim about this state
   * that was, until now, impossible to check from outside without reading the source and guessing.
   * Snapshot, not live refs: nothing outside may steer the ladder. */
  FM._perfState = function () {
    return { tier: _playTier, tiers: PLAY_TIERS.length, factor: PLAY_TIERS[Math.min(PLAY_TIERS.length - 1, _playTier)],
             renderAvg: _renderAvg, gapAvg: _gapAvg, locked: !!_locked, lockAt: _lockAt, dropFrom: _dropFrom,
             climbFrom: _climbFrom, climbLockAt: _climbLockAt, bandHits: _bandHits,
             cooldown: _tierCooldown, ctx: _costCtx, inMotion: !!_inMotion || !!(canvas && canvas.__fmDraft),   // #1392: a small picture stands
             canvasPx: (typeof canvas !== 'undefined' && canvas) ? canvas.width * canvas.height : 0 };
  };
  /* A NEW PROJECT STARTS THE LADDER AGAIN (queue 690, hunt f). Everything the ladder has learned — the
   * tier, the costs, both latches — describes the scene it was learned on, and none of it says anything
   * about a different project: a tier earned in a heavy one used to carry into a plain one opened after
   * it, which then played soft from its first frame. A fresh project is judged the way a fresh session
   * is. Called by FM.projects.open, which has already paused, so nothing is resized here. */
  FM._resetPlayQuality = function () {
    _playTier = 0; _renderAvg = 0; _gapAvg = 0; _tierCooldown = 0; _coolBudget = 0; _skipCost = 0; _costCtx = '';
    _dropFrom = 0; _locked = 0; _lockAt = 0; _noLowerPx = 0;
    _climbFrom = 0; _climbLockAt = 0; _bandHits = 0;
  };
  // A tier drop has to EARN its place — see the payoff test in notePlaybackCost.
  const DROP_PAYOFF = 0.85;   // a drop must cut the average by 15%+ to be worth the softer picture
  const LOCK_ESCAPE = 1.35;   // once locked, only a cost this much higher re-opens the question
  // How late a frame INTERVAL has to be before it counts as evidence at all: 2.5 display intervals,
  // i.e. a sustained rate under ~24fps. Below that it is jitter, and reacting to jitter softens the
  // preview on machines that are keeping up perfectly well. (queue 125)
  const LATE_FACTOR = 2.5;
  let _dropFrom = 0, _dropPx = 0, _locked = 0, _lockAt = 0, _skipCost = 0, _costCtx = '';
  /* THE MIRROR OF THE PAYOFF TEST: A CLIMB HAS TO BE TRIED (queue 690, hunt f). The ladder climbed only
   * when a frame cost under 30% of the budget, and nothing ever asked whether the tier ABOVE would fit.
   * So once a heavy stretch had pushed it down, any scene whose cost sits between the two lines — a
   * plain video, whose cost the note on the payoff test measures as mostly NOT resolution — stayed at
   * the low tier for the rest of the session, in every project: never slow enough to drop, never cheap
   * enough to climb. Measured: one heavy stretch took playback to 48%, and thirty seconds of 10 ms
   * frames (60% of a 60 fps frame, the same at any size) left it at 48%, while the same scene in a fresh
   * session plays at 100%. So a tier that has sat comfortably inside the budget for CLIMB_SETTLE
   * decisions TRIES the tier above, and keeps it unless that pushes the cost over the drop line — then
   * it goes back, and latches, exactly as a drop that did not pay does. */
  const CLIMB_SETTLE_PLAY = 120, CLIMB_SETTLE_DRAG = 40;   // ~2-4 s of playback; a drag finds its level faster, as it drops faster
  let _climbFrom = 0, _climbPx = 0, _climbBack = 0, _climbLockAt = 0, _climbLockTier = 0, _bandHits = 0;
  // The frame INTERVAL average, alongside the JS-time one. See the note in notePlaybackCost: it is
  // the only one of the two that can see GPU filter work or video decode. (queue 125)
  let _gapAvg = 0;
  /* Last playback repaint, for the frame interval above. Cleared on stop so resuming after a pause
     cannot hand the estimator the length of the pause as if it were a frame. */
  let _lastPlayPaint = 0;
  FM._resetPlayPaint = function () { _lastPlayPaint = 0; };
  let _noLowerPx = 0;   // backing store at which we already learned no lower tier changes a pixel — see nextUsefulTier

  /* Playback is not the only time the picture is MOVING. Dragging the playhead, a layer on the
   * canvas, or a slider re-renders continuously too, and the same trade applies there: shed pixels
   * while it moves, snap back to full detail the moment it stops.
   * This is inferred from the render funnel rather than wired into each drag handler — there are
   * dozens of those across the timeline, canvas, trackpad and inspector, and one missed call site
   * would be an invisible hole. A burst of frames in one short window IS a drag, whatever caused it. */
  /* CONSECUTIVE renders, each within MOTION_GAP of the last — deliberately NOT "N frames inside a
   * fixed window". The old rule (5 frames in 250ms) was a RATE test in disguise: it required a frame
   * gap under 62.5ms, which a heavy scene structurally cannot reach, so the window reset before the
   * 5th frame every time. The quality relief was therefore available exactly when it was not needed
   * and unavailable exactly when it was. Measured on a 4-layer/4-effect scene at 390x844 dpr3:
   * scrub frame gap 108.3ms, _inMotion false for 100/100 frames, canvas stayed at 810x1440. With
   * glow off the same gesture ran at 35.4ms, _inMotion was true 91% of the time and the canvas
   * dropped a rung. MOTION_IDLE has to outlast ONE slow frame too — a 216ms frame was measured, and
   * at 200ms the idle timer fired mid-drag and snapped back to full resolution. (#123) */
  const MOTION_FRAMES = 3, MOTION_GAP = 500, MOTION_IDLE = 700;
  let _inMotion = false, _mFrames = 0, _mLast = 0, _mIdle = null, _movingCls = false;   // _movingCls: #768 H1, body.fm-moving
  let _pacedFrom = 0, _pacedUntil = 0;   // the wait the effects sheet's preview chose, see noteMotion
  /* #1392: WHILE THE PICTURE MOVES A FRAME MAY GIVE ITS PIXEL EFFECTS THIS MANY MILLISECONDS TOGETHER (js/compositor.js draftFrame gives
     the heavy ones a smaller plate until they fit); 0 = it stands still, and every effect is worked out whole. Half of what a frame may
     take while it plays; less under a finger, which should be answered at once; more in the effects sheet's preview, which waits
     between its frames anyway. The second frame of a drag counts already when the first one took long: three whole ones, as
     MOTION_FRAMES asks for, are seconds on a phone. "Detail" under Playback quality keeps every pixel, as it always did. */
  let _mSlow = false, _asked = false;   // _asked: this frame comes from requestRender; one that is drawn at once is read at once, maybe
  function draftBudget() {
    const now = performance.now();
    if (!FM.playing && !_inMotion && !(_asked && _mSlow && _mFrames > 0 && now - _mLast < MOTION_GAP)) return 0;
    if (((FM.settings && FM.settings.get('playbackQuality')) || 'auto') === 'detail') return 0;
    return FM.playing ? costBudgetMs() / 2 : now - _pacedUntil < MOTION_GAP ? 40 : 12;
  }
  /* js/fx-browser.js says how long it is about to wait before its next preview frame. A wait that continues one which has
     just ended (the sheet waiting again for a repaint that landed in it) extends that window rather than starting one. */
  FM._pacedWait = function (ms) {
    const n = performance.now();
    if (!(n - _pacedUntil < 20)) _pacedFrom = n;
    _pacedUntil = n + Math.max(0, ms || 0);
  };
  function noteMotion(ms) {
    if (FM.playing) return;                       // playback has its own measurement below
    /* #768 (the 22 Oct hunt's refuter, H1): body.fm-moving while anything re-renders. styles.css pauses the category cards' two
       infinite animations under it (and under fm-playing): on a phone they repaint every frame, the work it sheds under load, and
       with a layer selected the grid is up for the whole scrub. The idle timeout below clears it, so it cannot stick. */
    if (!_movingCls) { _movingCls = true; document.body.classList.add('fm-moving'); }
    const now = performance.now();
    /* A WAIT THE EFFECTS SHEET CHOSE IS NOT A FRAME'S COST (the unnumbered Editing lags entry, (c), the review of 6 Nov). The
       sheet's preview waits between its frames on purpose (FM._pacedWait). Left in, that wait read as lateness: a cheap
       frame's 41 ms cadence sits on the drag ladder's late line, so it dropped a tier for nothing and latched; and a heavy
       frame's wait reset the motion count, so the ladder never saw the scene that needed it. So the part of the interval
       that the sheet chose to wait is taken out of both. */
    const waited = _mLast ? Math.max(0, Math.min(now - ms, _pacedUntil) - Math.max(_mLast, _pacedFrom)) : 0;
    const gap = _mLast ? (now - _mLast - waited) : 0;
    /* #1131 (the lag hunt's refuter, R2, 21 Oct): what resets the count is the IDLE time before this render began, not the gap from
       the last render's end to this one's end, which contains this render. A frame dearer than MOTION_GAP never counted as motion,
       so the heavy scene, the one that needs relief, was scrubbed and dragged at full size and the ladder was never asked. */
    if (now - ms - _mLast - waited > MOTION_GAP) _mFrames = 0;
    _mLast = now; _mSlow = ms > 40;
    _mFrames++;
    if (!_inMotion && _mFrames >= MOTION_FRAMES) { _inMotion = true; resizeCanvas(); }
    /* The gap between CONSECUTIVE renders is a real frame interval and is handed to the ladder as the
     * one signal that can see GPU filter cost — see the long note in notePlaybackCost. Only when the
     * two renders were genuinely back to back: a gap wider than MOTION_GAP means the user paused, and
     * feeding idle time to a cost estimator would read a still hand as a struggling machine. (queue 125) */
    if (_inMotion) notePlaybackCost(ms, (gap > 0 && gap <= MOTION_GAP) ? gap : 0);
    clearTimeout(_mIdle);
    _mIdle = setTimeout(() => {
      _mFrames = 0;
      if (_movingCls) { _movingCls = false; document.body.classList.remove('fm-moving'); }   // #768 H1: the cards run again
      _scrubHeld = false; _scrubLast = 0;                    // #768 H7: the scrub has stopped
      if (_inMotion || (canvas.__fmDraft && !FM.playing)) { _inMotion = false; resizeCanvas(); }   // stopped → repaint sharp
      if (_ghostsHeld && !FM.playing) render();               // #768 H7: …with the onion-skin ghosts the scrub held back (resizeCanvas's own render may already have)
    }, MOTION_IDLE);
  }

  function playQualityFactor() {
    if (!FM.playing && !_inMotion) return 1;
    const mode = (FM.settings && FM.settings.get('playbackQuality')) || 'auto';
    if (mode === 'detail') return 1;                                   // never trade sharpness — for fast machines
    if (mode === 'smooth') return PLAY_TIERS[Math.max(2, _playTier)];   // start low and stay low
    return PLAY_TIERS[Math.min(PLAY_TIERS.length - 1, _playTier)];
  }
  /* The lowest tier BELOW the current one that would actually produce a different backing store, or
   * the current tier when there is none. previewScale() clamps (0.25 floor, MAX_PREVIEW_PX budget,
   * 'smooth' mode's tier-2 floor), so several PLAY_TIERS values routinely resolve to the same canvas
   * — walking those one rung at a time buys nothing and costs a resizeCanvas() plus a wiped cost
   * average each time. Asked only when a drop is about to happen (a few times per playback), and the
   * "nothing lower exists" answer is remembered against the backing store it was learned at, so a
   * struggling frame does not re-run this sweep every frame. */
  function nextUsefulTier() {
    const px = canvas.width * canvas.height;
    if (_noLowerPx === px) return _playTier;
    const save = _playTier, cur = previewScale();
    let found = _playTier;
    try {
      for (let k = _playTier + 1; k < PLAY_TIERS.length; k++) {
        _playTier = k;
        if (previewScale() !== cur) { found = k; break; }
      }
    } finally { _playTier = save; }
    _noLowerPx = (found === _playTier) ? px : 0;
    return found;
  }
  /* The same question going UP, for the climb probe (queue 690): the nearest tier above the current one
   * that actually gives pixels back, or the current tier when none does ('smooth' mode floors every tier
   * above 2 into the same canvas, and so do previewScale()'s clamps). Asked once per settle period, not
   * per frame, so it needs no cache. */
  function prevUsefulTier() {
    const save = _playTier, cur = previewScale();
    let found = _playTier;
    try {
      for (let k = _playTier - 1; k >= 0; k--) {
        _playTier = k;
        if (previewScale() !== cur) { found = k; break; }
      }
    } finally { _playTier = save; }
    return found;
  }
  // Called once per rendered frame with the measured cost of that frame.
  /* How long a frame is ALLOWED to take, in the regime we are currently in. Extracted so the suite
     can read the real value instead of re-deriving it — an assertion that recomputes the formula
     agrees with itself no matter what the app does, which is how the first version of this test
     passed against a deliberately broken budget. */
  function costBudgetMs() {
    const projFps = (FM.scene && FM.scene.project && FM.scene.project.fps) || 30;
    return FM.playing ? (1000 / Math.max(1, Math.min(120, projFps))) : (1000 / 60);
  }
  FM._costBudgetMs = costBudgetMs;
  /* The ladder's own input, exposed so the suite can drive it directly (queue 202). Every existing
     test of this ladder checks the BUDGET — what counts as a late frame — and none checks the thing
     Ezra's sample actually questioned: whether it ever STEPS DOWN. Driving real playback to find out
     is slow and flaky (the note on 'playback feeds the ladder a frame interval at all' says so), and
     the production render loop already calls this on every frame, so it is a real seam rather than a
     decoration. */
  FM._notePlaybackCost = notePlaybackCost;

  function notePlaybackCost(ms, gapMs) {
    /* A step asked for and not yet applied by a frame. In the app a render always comes between two calls, so this never
       fires there; the suite drives this seam with no frames in between, and gets the old resize-and-paint, so the judging
       below reads the canvas the step made. */
    if (_resizePending) resizeCanvas();
    if (!FM.playing && !_inMotion) return;
    const mode = (FM.settings && FM.settings.get('playbackQuality')) || 'auto';
    // 'detail' never trades sharpness, so the ladder controls nothing at all. Park it at the top
    // rather than let it walk down a ladder that changes no pixels — a tier abandoned down there
    // would bite the moment the mode went back to 'auto'.
    if (mode === 'detail') { _playTier = 0; _dropFrom = 0; _locked = 0; _climbFrom = 0; _bandHits = 0; return; }
    // Playing and dragging are different cost regimes: a drag repaints a still frame with no video
    // decode, so it is materially cheaper. What was learned in one must never be used to judge the
    // other — a cost-to-beat carried out of a drag made playback undo a drop that was helping, then
    // locked adaptation out while it stuttered. The bookkeeping starts fresh when the regime changes.
    const ctx = FM.playing ? 'play' : 'drag';
    if (ctx !== _costCtx) { _costCtx = ctx; _renderAvg = 0; _gapAvg = 0; _dropFrom = 0; _locked = 0; _lockAt = 0; _noLowerPx = 0; _climbFrom = 0; _climbLockAt = 0; _bandHits = 0; }
    // The frame straight after a tier change repaints into a freshly allocated backing store and is
    // the dearest one in the run. Letting it seed the average makes every drop look like it made
    // things worse — which is exactly the judgement the payoff test below has to get right.
    if (_skipCost) { _skipCost = 0; return; }
    _renderAvg = _renderAvg ? (_renderAvg * 0.8 + ms * 0.2) : ms;
    if (gapMs > 0) _gapAvg = _gapAvg ? (_gapAvg * 0.8 + gapMs * 0.2) : gapMs;
    /* A STEP'S SETTLE IS FRAMES OR TIME, WHICHEVER COMES FIRST (the unnumbered Editing lags entry, (a), 6 Nov). The settle
       after a step was a frame count only: 24 frames in playback, 8 in a drag. Frames at budget make that 0.8 s of a 30 fps
       comp; frames of a heavy stack at 200 ms make it 4.8 s, so the ladder that exists to rescue exactly that scene took
       about 15 s to walk three rungs, stuttering the whole way. Now the settle also ends once the frames it has waited
       through have measured the same TIME the count was meant to buy, after at least COOL_MIN_FRAMES of them, so the cost
       average it judges by has something in it. Frames at or under budget never reach that time first, so for them
       nothing changes. play()'s own opening settle of 8 frames ends the same way.
       The time is the CHEAPEST frame of the settle times the frames so far, not their sum: one hitch (a GC, a clip starting
       at a cut, a finger resting on a drag) must not end the settle by itself, because the verdict that follows would then
       read that hitch, still large in the averages, as the new tier's cost, undo a good step and latch it (the review of
       6 Nov). Only frames that are ALL slow end it early.
       A playback frame with no interval (the first after every Play: FM.pause() clears the last paint) is left out of it:
       its own time is the JavaScript part only, which on a scene the GPU or the video decode holds up is a few ms, and as
       the minimum it would keep Play's opening settle at its full 8 frames for exactly the scenes the interval sees. */
    if (_tierCooldown > 0) {
      _tierCooldown--;
      if (_coolBudget && (gapMs > 0 || !FM.playing)) {
        _coolMin = Math.min(_coolMin, Math.max(ms, gapMs > 0 ? gapMs : 0));
        if (++_coolFrames >= COOL_MIN_FRAMES && _coolMin * _coolFrames >= _coolBudget) _tierCooldown = 0;
      }
      return;
    }
    /* THE BUDGET DEPENDS ON WHICH REGIME WE ARE IN (queue 202/125, from his first on-device sample).
     * A scrub should repaint every display interval, so 1000/60 is right for it. PLAYBACK should not:
     * a 30fps comp on a 60Hz screen renders every OTHER rAF by design, so a perfectly healthy
     * playback has a 33ms gap between renders. Judging that against the display interval would call
     * flawless playback permanently late — which is exactly why the playback path used to send no
     * gap at all, and why the note there said measuring against the PROJECT frame time was "a
     * separate change and is not this one". This is that change.
     * His measurement is what made it necessary: p95 38ms, worst 494ms, 14 late frames of 446 — and
     * the app's own `avgGapMs` reading ZERO, because playback never fed one. So the ladder sat on
     * tier 0 of 6 in *smooth* mode through half-second freezes, which is the "nothing much ever gets
     * resolved" of #125 with a number attached. */
    const budget = costBudgetMs();
    const before = _playTier;
    /* WHAT A FRAME REALLY COST US — and the reason queue 125 ("major lag with barely any layers")
     * survived three profiling passes that all came back clean.
     *
     * `ms` is the time our JavaScript spent inside render(). It is blind to the two costs most likely
     * to be behind the lag: canvas `filter` effects, which are done by the GPU after we return, and
     * video decode, which happens off-thread. MEASURED: six Gaussian blurs plus six glows on a
     * 1080x1920 comp at 6x CPU throttle reported **1.1 ms a frame**, so `_renderAvg` sat at a tenth of
     * budget, no rung was ever shed, and the app cheerfully reported itself healthy while stuttering.
     * The adaptive quality ladder was inert on exactly the scenes it exists for.
     *
     * The FRAME INTERVAL sees all of it, because a frame that the GPU cannot finish delays the next
     * rAF. But the raw interval is not a cost: a perfectly healthy 60fps frame is 16.7ms apart, almost
     * all of it idle waiting for the display. Subtracting one display interval turns it into "how far
     * we OVERRAN" — zero while we are keeping up, and growing precisely when we are not.
     *
     * Taking the max means every existing behaviour is untouched whenever frames arrive on time, and
     * the payoff test below now judges a drop by the same signal that asked for it. That matters: a
     * GPU-bound drop judged on the JS clock would always read "no improvement" and be undone, which
     * would have made this fix do nothing at all.
     *
     * THE THRESHOLD IS THE WHOLE DIFFICULTY, and the first cut got it wrong in the dangerous
     * direction. Simply taking `gap - budget` as the overrun means a 28.7ms frame — ONE dropped frame,
     * which is ordinary jitter on any machine — already reads as 12ms of overrun and trips the drop.
     * Measured: a single small shape with no effects and no throttle walked down two rungs. An app
     * that softens its own preview for no reason is a worse bug than the lag this is here to fix.
     * So the interval is only admitted as evidence once it is UNAMBIGUOUS: a sustained average below
     * about 24fps, which no amount of vsync jitter produces and which is squarely what "major lag"
     * means. Under that bar the ladder behaves exactly as it always did, on the JS clock alone. */
    const late = _gapAvg > budget * LATE_FACTOR ? Math.max(0, _gapAvg - budget) : 0;
    const cost = Math.max(_renderAvg, late);
    /* DID THE LAST DROP ACTUALLY HELP? Only part of a frame's cost is the pixels we control.
     * Decoding a video frame and handing it to the GPU costs the same whether it lands in a
     * 1.2-megapixel canvas or a 0.09-megapixel one: measured on one plain 2048x2048 clip with no
     * effects, thirteen times fewer pixels bought only 32% less time (12.2ms → 8.3ms) and the
     * tier-to-tier steps were noise. Left alone the ladder reads "still slow", sheds again, and walks
     * all the way to the bottom tier having achieved nothing but a soft preview — Ezra's "its having
     * to lower the quality when i do something as simple as just have one simple video".
     * So a drop has to pay for itself. If it didn't, put the tier back and stop probing for a while;
     * climbing stays allowed throughout, so nothing gets stuck low. */
    // The lock is a LATCH, not a timer. It records "at this cost, resolution is not the bottleneck",
    // so the question only re-opens when the scene gets materially heavier (a blur added, a second
    // clip). An expiring lock re-probed forever — it softened the preview for a moment every ten
    // seconds on exactly the plain video this was written to fix.
    if (_locked && cost > _lockAt * LOCK_ESCAPE) _locked = 0;
    /* A probe that did not actually change the rendered resolution proves nothing, so don't judge it
     * — just carry on down the ladder. Ask the CANVAS rather than the tier, because there are two
     * separate ways a tier step can move no pixels at all:
     *   - 'smooth' mode floors the factor at tier 2, so stepping 0→1→2 changes nothing (judging that
     *     read "no gain", undid it, and dead-ended the ladder before it ever reached tier 3);
     *   - previewScale()'s 0.25 floor and MAX_PREVIEW_PX budget can clamp two different factors to
     *     the same backing store on a big comp (a 2048² project clamps every tier below 0.735).
     * The backing-store size is the one thing that is true in both cases. */
    if (_dropFrom && canvas.width * canvas.height === _dropPx) _dropFrom = 0;
    /* DID THE LAST CLIMB FIT? (queue 690 — see CLIMB_SETTLE_PLAY.) Judged on the first decision after its
     * cooldown, like a drop. Over the drop line means the sharper picture costs more than this machine
     * can hold here: go straight back — not through the drop branch, whose payoff test would then judge
     * a "drop" that is really an undo — and latch, so the probe is not repeated at this cost. A climb that
     * moved no pixels proves nothing either way and is simply forgotten. */
    let climbMiss = false;
    if (_climbFrom) {
      climbMiss = canvas.width * canvas.height !== _climbPx && cost > budget * 0.72;
      if (climbMiss) { _climbLockAt = _climbFrom; _climbLockTier = _climbBack; }
      _climbFrom = 0;
    }
    // The latch belongs to the tier it was learned at, and lifts when the scene there gets materially
    // LIGHTER — the mirror of LOCK_ESCAPE.
    if (_climbLockAt && _playTier === _climbLockTier && cost * LOCK_ESCAPE < _climbLockAt) _climbLockAt = 0;
    if (climbMiss) {
      _playTier = _climbBack; _dropFrom = 0;                          // the climb did not fit — back to the tier that did
    } else if (_dropFrom && cost > _dropFrom * DROP_PAYOFF) {
      _playTier--; _locked = 1; _lockAt = _dropFrom; _dropFrom = 0;   // didn't pay — undo, and remember the cost at the tier we came BACK to
    } else if (cost > budget * 0.72 && _playTier < PLAY_TIERS.length - 1 && !_locked) {
      /* Step to the next tier that actually MOVES PIXELS, not merely the next tier. The guard above
       * stops a no-op probe being JUDGED; nothing stopped one being MADE, and on a dpr-1 PC
       * previewScale()'s 0.25 floor collapses the bottom of the ladder into one backing store.
       * Measured on a 13-layer 1080×1920 comp at 1280×900 dpr1: tiers 2, 3, 4 and 5 all produced
       * exactly 129,600 px, and the ladder still walked rungs 3/4/5 one at a time — three full
       * resizeCanvas() calls (forced reflow + re-render) and three wipes of the cost average, over
       * 3.1s→6.9s, for zero pixel change. */
      const nt = nextUsefulTier();
      if (nt > _playTier) { _dropFrom = cost; _dropPx = canvas.width * canvas.height; _playTier = nt; }   // struggling → shed pixels, remembering the cost AND the backing store to beat
    } else if (cost < budget * 0.30 && _playTier > 0) {
      _dropFrom = 0; _playTier--;                                     // lots of headroom → give detail back
    } else if (cost <= budget * 0.72) {
      _dropFrom = 0;                                                  // inside budget: the last drop did its job, stop judging it
      /* Settled inside the budget below full detail: try the tier above (queue 690). Not while latched —
         that tier was already tried at this cost and did not fit. */
      if (_playTier > 0 && !(_climbLockAt && _playTier === _climbLockTier) && ++_bandHits >= (FM.playing ? CLIMB_SETTLE_PLAY : CLIMB_SETTLE_DRAG)) {
        _bandHits = 0;
        const up = prevUsefulTier();
        if (up < _playTier) { _climbFrom = cost; _climbPx = canvas.width * canvas.height; _climbBack = _playTier; _playTier = up; }
      }
    }
    // Only an unbroken run inside the budget counts towards a climb — any drop, climb or late frame starts it again.
    if (_playTier !== before || cost > budget * 0.72) _bandHits = 0;
    // Playback wants a LONG settle — resolution pumping mid-shot is uglier than being one tier low.
    // A drag is short and you're watching position, not detail, so it may find its level quickly.
    if (_playTier !== before) {
      _tierCooldown = FM.playing ? 24 : 8; _renderAvg = 0; _gapAvg = 0; _skipCost = 1;
      _coolMin = Infinity; _coolFrames = 0; _coolBudget = _tierCooldown * budget;   // the settle's time, see the top of the cooldown
      _resizePending = true;   // applied by the next frame (top of render())
    }
    // `spent` is computed HERE, where the ladder's own state lives, and passed in — so the offer's
    // rule ("the ladder is out of moves and we are still late") can be driven by a test without
    // reaching into module-private tier bookkeeping.
    maybeOfferPerfProbe(cost, budget, _playTier >= PLAY_TIERS.length - 1 || !!_locked);
  }

  /* ═══ OFFER THE MEASUREMENT AT THE MOMENT IT IS TRUE (queue 95, 125, 202, and the unnumbered
   * "editing lags" item — FOUR entries, all stalled on the same missing sentence: "needs a number
   * from HIS phone").
   *
   * `js/perf-probe.js` has existed for a while and is the right tool. Nobody ever ran it, and the
   * reason is plain once you count the taps: it lives inside App settings, which on a phone is the
   * cog → the canvas dialog → "App settings…" → scroll. He would have to go looking for a feature
   * he has no reason to know exists, at a moment when what he actually wants is for the lag to stop.
   * So the discovery problem was never going to be solved by him remembering. The app already knows
   * when it is failing — that is what the quality ladder above is for — so it can ask.
   *
   * THE BAR IS DELIBERATELY HIGH, because a prompt that cries wolf gets dismissed forever after and
   * takes the feature with it (the exporter's own note says the same about its diagnostics):
   *   · PLAYING only. Playback is what he reports; a drag has a different cost regime entirely.
   *   · The ladder must be SPENT — bottom rung, or latched off because it proved resolution is not
   *     the bottleneck. While it still has moves left, the honest answer is "it is handling it".
   *   · Still over budget after that, for ~120 consecutive decisions (a couple of seconds, not a
   *     stutter). One bad frame is jitter; this is the sustained kind he means by "laggy".
   *   · ONCE per page load, ever. */
  const STRUGGLE_HITS = 120;
  let _struggleHits = 0, _perfOffered = 0;
  FM._perfOfferState = function () { return { hits: _struggleHits, offered: !!_perfOffered }; };
  FM._resetPerfOffer = function () { _struggleHits = 0; _perfOffered = 0; };

  function maybeOfferPerfProbe(cost, budget, spent) {
    if (_perfOffered) return;
    /* ⚠️ NOT PLAYING MEANS THE RUN IS BROKEN (queue 492). This used to return WITHOUT clearing the
       count, so "~120 consecutive decisions" was really a running total across separate playbacks,
       drags and pauses. One late frame after an unrelated pause could tip a counter that had been
       sitting at 119 since earlier — the "one bad frame is jitter" case the note above says must not
       trigger it. And because the offer is one-shot per page load, that false alarm spends the only
       one he ever gets. This function is still CALLED while he drags (notePlaybackCost runs for
       motion as well as playback), which is exactly where the stale count used to survive. */
    if (!FM.playing || FM._exporting) { _struggleHits = 0; return; }
    if (!FM.perfProbe || !FM.perfProbe.run || FM.perfProbe.running) return;
    // "the ladder has played every card it has, and it is STILL late"
    if (!(spent && cost > budget)) { _struggleHits = 0; return; }
    if (++_struggleHits < STRUGGLE_HITS) return;
    _perfOffered = 1;
    FM.toast('Playback is struggling. Tap to measure what\u2019s slow', 7000, FM.startPerfMeasure);
  }
  FM._maybeOfferPerfProbe = maybeOfferPerfProbe;

  /* Shared by the offer above and by the Measure button in App settings, so there is one definition
   * of what measuring does. It samples while he keeps USING the app — stopping to watch a progress
   * bar would measure the wrong thing. */
  FM.startPerfMeasure = function (ms) {
    if (!FM.perfProbe || !FM.perfProbe.run || FM.perfProbe.running) return false;
    FM.toast('Measuring for ten seconds. Keep using the app', 3200);
    return FM.perfProbe.run(ms || 10000, (report) => {
      try { localStorage.setItem('fm.lastPerfReport', report); } catch (e) {}
      /* THE LAST STEP USED TO BE FOUR TAPS, and the reasoning that put it there was half right.
       * It said: copying needs a user gesture and this lands ten seconds after the tap, so an
       * automatic write would fail on iOS exactly when it mattered — true, and why it pointed at the
       * Copy button in App settings instead. But that is cog → canvas dialog → App settings → scroll →
       * Copy, on a phone, for a report the app just asked him to produce, and FIVE entries (95, 125,
       * 148, 202, 387) are waiting on him sending it.
       * **A TAPPABLE toast supplies the gesture.** The tap IS the user activation the clipboard wants,
       * so the write is allowed — and if it is still refused, the old four-tap route is named as the
       * fallback rather than leaving him with a failure. */
      if (FM.toast) FM.toast('Measurement ready. Tap to copy it', 9000, () => {
        const say = (m) => { if (FM.toast) FM.toast(m, 4000); };
        try {
          navigator.clipboard.writeText(report).then(
            () => say('Copied. Paste it to me'),
            () => say('Could not copy here: Settings ▸ App settings ▸ What\u2019s slow ▸ Copy'));
        } catch (e) {
          say('Could not copy here: Settings ▸ App settings ▸ What\u2019s slow ▸ Copy');
        }
      });
    });
  };
  FM.playbackQualityInfo = function () {
    // `factor` is the tier's own value; `effective` is what previewScale() actually applies — the two
    // differ in 'smooth' (floored at tier 2) and 'detail' (always 1), and it was reading the tier
    // instead of the effective factor that hid a dead-ended ladder in smooth mode.
    return { tier: _playTier, factor: PLAY_TIERS[_playTier], effective: playQualityFactor(),
      avgFrameMs: +_renderAvg.toFixed(2), avgGapMs: +_gapAvg.toFixed(2), inMotion: _inMotion, mode: (FM.settings && FM.settings.get('playbackQuality')) || 'auto',
      // the payoff test's working: what the last drop had to beat, and whether probing is latched off
      dropFrom: +_dropFrom.toFixed(2), locked: !!_locked, lockAt: +_lockAt.toFixed(2), costCtx: _costCtx };
  };

  /* The comp is almost always DISPLAYED smaller than its own pixel size — a 1080×1920 project sits
   * in a stage a few hundred pixels wide, and on a phone in one barely 300 device pixels across.
   * The old floor ("never render BELOW project res") meant painting ~2.1 megapixels to show ~0.1,
   * and every pixel effect paid for all of them. Render a bit ABOVE display size instead and let
   * the browser do the last short step: PREVIEW_SS is the supersample margin that keeps shape and
   * text edges clean, and it never pushes past 1 (above that the canvas is already denser than the
   * screen, so extra pixels buy nothing and cost real time).
   * 'detail' playback quality keeps the old never-below-project floor for anyone who wants it. */
  /* 1.5 -> 1.25 (27 Aug). MEASURED, and shown to Ezra as a picture before it moved — the standing rule
   * for a visual change. The margin costs the SQUARE of itself in pixels, so 1.5 was rendering 2.23x the
   * pixels the screen can show and every one of the 198 effects paid for all of them. On the real
   * phone-width layout (wrap 249 CSS px, dpr 2, a 1080x1350 project) one kaleidoscope pass measured:
   *     1.5  -> 747x934  29.0 ms          1.25 -> 598x747  16.5 ms          1.0 -> 498x623  11.7 ms
   * ⚠️ Those are KERNEL-ONLY figures and they overstate it. Through the REAL render path, interleaved and
   * warmed, the canvas went 745x931 -> 626x783 (scale 0.69 -> 0.58) and kaleidoscope 57.6 -> 38.6 ms:
   * **1.49x, not 1.76x.** It tracks the pixel ratio of 1.42 almost exactly, which is what makes it
   * believable. Quote 1.49x. (Control drifted to 0.886 on that run — the win clears it comfortably, but
   * it is not a clean 1.000.)
   * 1.0 was rendered side by side at real size and at 2x and REJECTED — visibly rougher strokes with
   * colour fringing on fine text. At 1.25 the difference is not findable at real viewing size.
   * ⚠️ This is a QUALITY TRADE, not a free win: it is preview only (export is untouched), and anyone who
   * wants the old never-below-project sharpness still has playbackQuality 'detail'. If a future report
   * says the preview looks soft, THIS IS THE FIRST THING TO PUT BACK. */
  const PREVIEW_SS = 1.25;
  const MIN_PREVIEW_SCALE = 0.34;
  function previewScale() {
    const P = FM.scene.project;
    const dpr = window.devicePixelRatio || 1;
    const zoom = (FM.viewport && FM.viewport.scale) || FM.canvasZoom || 1;
    const wrap = document.getElementById('canvas-wrap');
    const cssW = wrap ? wrap.clientWidth : 0;
    if (!cssW || !P.width) return 1;
    const detail = ((FM.settings && FM.settings.get('playbackQuality')) || 'auto') === 'detail';
    // device pixels the comp actually occupies on screen, expressed per project pixel
    let s = (cssW * dpr * zoom) / P.width;
    if (!detail && s < 1) s = Math.min(1, s * PREVIEW_SS);   // downscaling → keep a little headroom for edges
    const floor = detail ? 1 : MIN_PREVIEW_SCALE;            // a floor at all, so a tiny window is still legible
    s = Math.max(floor, Math.min(4, s));                     // never above 4x
    const budget = Math.sqrt(MAX_PREVIEW_PX / (P.width * P.height));
    if (s > budget) s = Math.max(floor, budget);
    // An adjustment layer's Local radius is exact only up to a scale (compositor FM.adjNeedsFrame, #482 5.1 review)
    const fr = FM.adjNeedsFrame ? FM.adjNeedsFrame(FM.scene) : null;
    if (fr && s > fr.maxScale) s = fr.maxScale;
    // While playing, the adaptive tier may take it BELOW project resolution — that's the trade, and
    // it's what keeps the playhead moving evenly on a phone.
    const q = playQualityFactor();
    if (q < 1) s = Math.max(0.25, s * q);
    return Math.round(s * 100) / 100;
  }
  // VIEWPORT CROP. Zoomed in, most of the comp is off-screen — so paint only the part you can
  // actually see, at full device resolution. At 4x zoom roughly a sixteenth of the comp is visible,
  // which is why this buys real sharpness for LESS memory than rendering the whole comp coarsely.
  // The canvas element is repositioned inside the wrap to cover exactly that region; the wrap keeps
  // its comp-sized box, so selection handles and hit-testing (which work in comp space) are
  // untouched. Returns null whenever cropping isn't worth it or can't be measured — then we render
  // the whole comp exactly as before.
  const CROP_MARGIN = 0.18;        // render a bit past the edges so a small pan doesn't expose blank
  function previewCrop() {
    const P = FM.scene.project;
    const wrap = document.getElementById('canvas-wrap');
    const stage = document.getElementById('stage');
    const zoom = (FM.viewport && FM.viewport.scale) || 1;
    if (!wrap || !stage || zoom < 1.35) return null;          // at low zoom the whole comp fits — no point
    /* …and never while a shown adjustment layer carries Local radius or Dither (#482 5.1 review): graded on a slice, they
       read surroundings the slice does not have and differ from the export (compositor FM.adjNeedsFrame says why). */
    if (FM.adjNeedsFrame && FM.adjNeedsFrame(FM.scene)) return null;
    const wr = wrap.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    if (!(wr.width > 0 && wr.height > 0 && sr.width > 0 && sr.height > 0)) return null;   // not laid out — never guess
    // getBoundingClientRect already includes the wrap's zoom/pan transform, so the visible slice is
    // just the overlap, expressed as a fraction of the wrap.
    let u0 = (Math.max(sr.left, wr.left) - wr.left) / wr.width;
    let u1 = (Math.min(sr.right, wr.right) - wr.left) / wr.width;
    let v0 = (Math.max(sr.top, wr.top) - wr.top) / wr.height;
    let v1 = (Math.min(sr.bottom, wr.bottom) - wr.top) / wr.height;
    if (!(u1 > u0 && v1 > v0)) return null;                   // scrolled fully out of view
    const mu = (u1 - u0) * CROP_MARGIN, mv = (v1 - v0) * CROP_MARGIN;
    u0 = Math.max(0, u0 - mu); u1 = Math.min(1, u1 + mu);
    v0 = Math.max(0, v0 - mv); v1 = Math.min(1, v1 + mv);
    if ((u1 - u0) > 0.92 && (v1 - v0) > 0.92) return null;    // basically the whole comp — not worth the special case
    return { x: u0 * P.width, y: v0 * P.height, w: (u1 - u0) * P.width, h: (v1 - v0) * P.height, u0: u0, v0: v0, u1: u1, v1: v1 };
  }

  function resizeCanvas() {
    sizeCanvas();
    render();
    syncDrawOverlay();
  }
  // The drawing overlay is sized and positioned off this canvas, so it has to be told. Not just on
  // window resize: the adaptive quality tier re-allocates the canvas mid-drag, which is precisely
  // when a stroke is in progress.
  function syncDrawOverlay() { if (FM.drawTool && FM.drawTool.sync) FM.drawTool.sync(); }
  // The canvas's size and place for the current zoom, crop and quality tier, without painting it: resizeCanvas paints
  // straight after, and a tier step leaves the painting to the frame that applies it (see the top of render()).
  function sizeCanvas() {
    _resizePending = false;
    _noLowerPx = 0;   // the ladder's "nothing lower changes a pixel" answer is only valid for one canvas geometry
    const P = FM.scene.project;
    const wrapEl = document.getElementById('canvas-wrap');
    // ALWAYS measure from an uncropped layout. The crop branch below lifts the canvas out of normal
    // flow, and #canvas-wrap is sized BY that canvas — so a wrap left over from a previous crop
    // measures 0 high, previewCrop bails on that ("not laid out — never guess"), the canvas drops
    // back into flow, the wrap re-inflates, and the next call crops again. The preview flip-flopped
    // between sharp-cropped and full-comp on every other resize, and while the wrap was collapsed
    // the selection box and handles — which are positioned against it — collapsed with it.
    // Resetting first costs one forced reflow per resize (not per frame) and makes the decision stable.
    if (wrapEl && (canvas.style.position === 'absolute' || wrapEl.style.height)) {
      canvas.style.position = ''; canvas.style.left = ''; canvas.style.top = '';
      canvas.style.width = ''; canvas.style.height = '';
      wrapEl.style.width = ''; wrapEl.style.height = '';
      void wrapEl.offsetHeight;
    }
    const crop = previewCrop();
    const dpr = window.devicePixelRatio || 1;
    const zoom = (FM.viewport && FM.viewport.scale) || 1;
    let w, h;
    if (crop) {
      // one device pixel per screen pixel over the visible slice, capped by the same pixel budget
      let s = ((wrapEl.getBoundingClientRect().width / P.width) * dpr);
      s = Math.max(1, Math.min(6, s));
      const q = playQualityFactor();
      if (q < 1) s = Math.max(0.25, s * q);   // playing: shed pixels here too, same trade as the full-comp path
      const px = crop.w * crop.h * s * s;
      if (px > MAX_PREVIEW_PX) s = Math.max(1, s * Math.sqrt(MAX_PREVIEW_PX / px));
      w = Math.max(1, Math.round(crop.w * s)); h = Math.max(1, Math.round(crop.h * s));
      canvas.__fmCrop = true; canvas.__fmRS = s; canvas.__fmOX = crop.x; canvas.__fmOY = crop.y;
      // Hold the wrap's box open at the size it has RIGHT NOW, while the canvas is still in flow —
      // everything positioned against the wrap (selection box, handles, overlays, hit-testing) works
      // in comp space and must keep its full comp-sized rectangle once the canvas leaves.
      const kw = wrapEl.offsetWidth, kh = wrapEl.offsetHeight;
      if (kw > 0 && kh > 0) { wrapEl.style.width = kw + 'px'; wrapEl.style.height = kh + 'px'; }
      canvas.style.position = 'absolute';
      canvas.style.left = (crop.u0 * 100) + '%';
      canvas.style.top = (crop.v0 * 100) + '%';
      canvas.style.width = ((crop.u1 - crop.u0) * 100) + '%';
      canvas.style.height = ((crop.v1 - crop.v0) * 100) + '%';
    } else {
      const s = previewScale();
      w = Math.max(1, Math.round(P.width * s)); h = Math.max(1, Math.round(P.height * s));
      canvas.__fmCrop = false; canvas.__fmRS = s; canvas.__fmOX = 0; canvas.__fmOY = 0;
      canvas.style.position = ''; canvas.style.left = ''; canvas.style.top = '';
      canvas.style.width = ''; canvas.style.height = '';
    }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }   // assigning re-allocates the backing store, so only on a real change
    document.documentElement.style.setProperty('--comp-ar', P.width + ' / ' + P.height);   // canvas-wrap holds this aspect → preview always contains in the stage
  }
  /* ---- ONE pointer→comp conversion for every on-canvas tool -----------------------------------
   * The preview canvas is NOT 1:1 with the comp. It is supersampled when the comp is displayed
   * larger than its own pixels, reduced when displayed smaller, and may hold only the visible crop.
   * The project extent it covers is canvas.width / __fmRS starting at __fmOX.
   * Six tools each rolled their own (canvas.width / rect.width) version of this, and every one was
   * wrong the moment the scale left exactly 1 — points landed hundreds of pixels from the touch.
   * New on-canvas tools MUST use these rather than writing it a seventh time.
   * (canvas-edit.js keeps its own identical copy plus a viewport-scale variant; it was the one that
   *  already had it right, and is left alone deliberately.) */
  FM.previewSpan = function () { return (canvas.width / (canvas.__fmRS || 1)) || FM.scene.project.width || 1; };
  /* #1255 S70 A (the logger's check of 2d8f15d0): while the phone sheet's move draws the preview from one box to another, the scale an
     overlay's marks are drawn at is the canvas's LAYOUT box's (FM._hugSeam.canvasRect, js/mobile.js), the one the overlay is laid in
     (FM.placeOverlayOnCanvas); the move's own transform then scales both together. No move in flight, a computer, the look off: null. */
  FM.previewDispScale = function () { const r = (FM._hugSeam && FM._hugSeam.canvasRect && FM._hugSeam.canvasRect()) || canvas.getBoundingClientRect(); return (r.width / FM.previewSpan()) || 1; };   // CSS px per PROJECT px
  FM.eventToProject = function (e) {
    const r = canvas.getBoundingClientRect(), sc = canvas.__fmRS || 1;
    return {
      x: (canvas.__fmOX || 0) + ((e.clientX - r.left) / r.width) * (canvas.width / sc),
      y: (canvas.__fmOY || 0) + ((e.clientY - r.top) / r.height) * (canvas.height / sc),
    };
  };

  FM.previewCropInfo = function () { const c = previewCrop(); return c ? { crop: c, backing: canvas.width + '×' + canvas.height, scale: canvas.__fmRS } : null; };
  FM.resizeCanvas = resizeCanvas;
  FM.sizeCanvas = function () { sizeCanvas(); syncDrawOverlay(); };   // #508: the same without the picture, for one who draws it next (js/storage.js load)
  // Zoom changed → the comp now covers a different number of device pixels, so re-rasterise for it.
  // Debounced: a pinch fires continuously, and reallocating a multi-megapixel backing store on every
  // move would stutter. The CSS transform keeps the view live in between.
  let _rsTimer = null, _lastKey = '';
  FM.refreshPreviewScale = function () {
    clearTimeout(_rsTimer);
    _rsTimer = setTimeout(() => {
      // PAN changes the visible slice too, not just zoom — so the key includes the crop rect.
      const c = previewCrop();
      /* THE STAGE'S OWN SIZE IS PART OF THE KEY (BUG-HUNT: "Zoomed preview renders stretched/wrong-aspect
         after any stage resize"). Without it a pure resize — drag the timeline splitter, rotate the
         phone — produces the same crop rect and the same zoom, so this early-returns and the canvas keeps
         the box it was measured into. In the zoomed branch the wrap is pinned to hard pixels, which
         overrides its `aspect-ratio`, so it cannot self-correct either: a 1:1 circle was measured
         rendering as a 2.13x-wide ellipse. */
      const st = document.getElementById('stage');
      const sr = st ? st.getBoundingClientRect() : null;
      const stageKey = sr ? ('|' + Math.round(sr.width) + 'x' + Math.round(sr.height)) : '';
      const key = (c ? ('c' + c.u0.toFixed(3) + ',' + c.v0.toFixed(3) + ',' + c.u1.toFixed(3) + ',' + c.v1.toFixed(3)) : ('f' + previewScale().toFixed(2))) + stageKey;
      if (key === _lastKey) return;
      _lastKey = key;
      resizeCanvas();
      /* ONE HOOK FOR EVERY OVERLAY (queue 790). Above 1.35x the preview canvas is a CROP of the comp, so an overlay placed
         over it by FM.placeOverlayOnCanvas must be re-placed after every zoom or pan that changed the box — not only on a
         window resize. The tracker's pick overlay listened to resize alone, so Fit or − while picking left its box drawn
         for the old crop. Fired HERE, after resizeCanvas, because viewport.apply() runs 120ms before the canvas moves. */
      const w = document.getElementById('canvas-wrap');
      if (w) { try { w.dispatchEvent(new CustomEvent('fm-viewport', { detail: { crop: c } })); } catch (e) {} }
    }, 120);
  };

  function updateReadout() {
    // Timecode: MM:SS:FF for the current playhead time.
    const f = FM.scene.project.fps || 30;
    const tot = Math.round(FM.time * f), ff = tot % f, s = Math.floor(tot / f), m = Math.floor(s / 60), sec = s % 60;
    const p2 = n => (n < 10 ? '0' : '') + n;
    /* Simple mode 2.7 (SU1 #14, his "2A" 14 Oct): in Simple the pill reads the time over the whole length, "0:03 / 0:12", the way a
       beginner's editor does; frames mean nothing there. Full's pill is exactly today's mm:ss:ff. */
    const smClock = FM.editor && FM.editor.isSimple && FM.editor.isSimple() && FM.spineWords && FM.spineWords.clock;
    const rdTxt = smClock ? FM.spineWords.clock(FM.time, FM.scene.project.duration) : p2(m) + ':' + p2(sec) + ':' + p2(ff);
    /* #202 (measured 10 Nov: Chrome's own trace of five seconds of playback at a 6x slowdown). textContent throws the text node away and
       puts in a new one, and a child going in or out makes the browser re-check every :has() rule hung on <body> and <html>. This line runs
       on every drawn frame, so that re-check was about half of the style work in playback, in BOTH editors: about 12,800 element updates
       across the trace against 6,100 with the rules taken out, and dropped frames went from 11 to 3. Changing the digits of the node already there is not a child going in or
       out. Anything else in the pill (empty at boot, the type-a-time field) still goes through textContent. */
    const rdNode = readoutEl.firstChild;
    if (rdNode && rdNode.nodeType === 3 && !rdNode.nextSibling) { if (rdNode.data !== rdTxt) rdNode.data = rdTxt; }
    else readoutEl.textContent = rdTxt;
    const ds = Math.round(FM.scene.project.duration), mm = Math.floor(ds / 60), ss = ds % 60;   // round to whole seconds FIRST, else 119.7s → 1:60 instead of 2:00
    /* …and KEEP the gesture hint on it (queue 536 clause 1). This line runs on every readout update and
       was silently overwriting the title set at init, so the pill's own tooltip advertised the project
       stats and nothing else — the tap, the double-click and the hold were all undiscoverable from the
       control that carries them. Measured: after one refresh the title read "1 layer · total 0:06".
       The stats stay (they are useful and he can see them nowhere else); the gestures are appended. */
    readoutEl.title = FM.scene.layers.length + (FM.scene.layers.length === 1 ? ' layer · ' : ' layers · ') + 'total ' + mm + ':' + String(ss).padStart(2, '0')
      + '\nTap: play / pause · double-click: type a time · hold: loop playback on/off';
    { const _how = document.getElementById('time-readout-how'); if (_how && _how.textContent !== readoutEl.title) _how.textContent = readoutEl.title; }   // #1389 (21), its review: the read description keeps the title's layer count and total
    // Parked on a benchmark? Light the timecode chip in marker yellow. A phone has no hover, so
    // this is the half that actually reports "you are ON a marker" on device. (#61)
    /* ⚠️ THE THUMBNAIL PIN IS NOT A BENCHMARK, AND THE YELLOW WAS LYING ABOUT IT (queue 658).
     * Ezra: "When hovering over the benchmark that's for setting the thumbnail make it so that it turns
     * the playhead fully blue instead of [yellow]".
     * He asked for a colour, and the colour turns out to be a correctness fix. This test had NO
     * `!mk.thumb` filter, so parking on the thumbnail pin lit the playhead marker-yellow — and yellow
     * is the app's own affordance for "a tap here will REMOVE this benchmark". But the toggle that runs
     * on that tap finds with `!m.thumb` (see FM.toggleMarker), so it finds nothing and ADDS a new
     * benchmark instead. The screen promised remove and the tap did add.
     * ⚠️ `&& !onMark` IS LOAD-BEARING. A benchmark and the thumbnail pin can share a frame — the
     * comment on that find says so explicitly — and on a shared frame the tap DOES remove the
     * benchmark. So yellow has to win there, or the fix would introduce the same lie pointing the
     * other way. */
    const mks = FM.scene.project.markers || [], halfF = 0.5 / f;
    const onMark = mks.some(mk => !mk.thumb && Math.abs(mk.t - FM.time) <= halfF);
    const onThumb = mks.some(mk => mk.thumb && Math.abs(mk.t - FM.time) <= halfF) && !onMark;
    readoutEl.classList.toggle('on-mark', onMark);
    readoutEl.classList.toggle('on-thumb', onThumb);
    /* …and the PLAYHEAD's head goes yellow with it (queue 364, towards clause 2). The head is where you
       tap to add or remove a bookmark now, so it has to say which of the two your tap will do. */
    const _cl = document.getElementById('tl-centerline');
    if (_cl) { _cl.classList.toggle('on-mark', onMark); _cl.classList.toggle('on-thumb', onThumb); }
    /* #1389 (6): …and the head's own name says what a press on it does here ("Add a benchmark at 0:03", "Remove the benchmark at 0:03";
       parked on a comment it opens that, as its click does). Its click, a tap or Enter, goes to FM.toggleMarkerAtPlayhead, whose toast
       says it was done. The attribute is written only when the words change, about once a second while it plays. */
    const _ht = document.getElementById('tl-headtap');
    if (_ht && !FM.playing) {   // its review: not while it plays (a screen reader reads each change of a focused name); the stopped readout names it
      const _cm = FM.collab && FM.collab.comments, _onCm = !!(_cm && _cm.installed && _cm.installed() && _cm.atHead && _cm.atHead());
      const _hn = (_onCm ? 'Open the comment at ' : onMark ? 'Remove the benchmark at ' : 'Add a benchmark at ') + m + ':' + p2(sec);
      if (_ht.getAttribute('aria-label') !== _hn) _ht.setAttribute('aria-label', _hn);
    }
    /* queue 921 S7 review: …and wears the comment it is parked on, whose mark it covers (collab-comments.js). */
    if (FM.collab && FM.collab.comments && FM.collab.comments.installed && FM.collab.comments.installed()) FM.collab.comments.syncHead();
    // Keep the open Move & Transform readouts (value boxes, dial, scale strip) in step with the
    // playhead for animated props — every time-change path passes through here. (#2)
    if (FM.inspector && FM.inspector.syncTransform) FM.inspector.syncTransform();
    if (FM.inspector && FM.inspector.syncKeyframeNames) FM.inspector.syncKeyframeNames();
    // The clip-action row swaps trim/split for move/extend when the playhead leaves the clip — this is
    // the one place every time-change passes through, and syncPlayhead only acts on the crossing.
    if (FM.inspector && FM.inspector.syncPlayhead) FM.inspector.syncPlayhead();
    if (FM.refreshEasing) FM.refreshEasing();   // re-pick the easing editor's segment when scrubbing past a keyframe

  }

  // Global preview playback speed (preview only — export is unaffected). 0.5×, 1×, 2×…
  FM.previewRate = 1;
  /* ═══ EVERY DISPLAY OF THE RATE FOLLOWS THE WRITER (queue 622) ═══════════════════════════════════
   * Ezra: *"When you use these buttons to change the speed by holding on the jump buttons to change
   * them, it doesn't live update the view settings tab to reflect what speed u have it at"*.
   * He was looking at a rail reading 1× while he changed the speed with the transport.
   * THE CAUSE IS NOT A MATHS BUG AND NOT A MISSING CALL — it is that there are THREE displays of one
   * value (`#rate-chip`, `#preview-rate`, `#vb-ratelabel`) and TWO writers, and each writer hand-patched
   * a DIFFERENT SUBSET of them: the transport's stepRate refreshed the chip and the select and never
   * the view rail; the view bar's stepViewRate patched the chip inline. Fixing the one wiring he
   * noticed would have left the next writer free to forget again — and a third display, or a third
   * writer, is one feature away.
   * So the WRITER notifies. Anything that paints the rate subscribes once and can never fall behind,
   * whoever changed it and from where. This is the "make it structural, not remembered" rule applied
   * to a UI binding: there is now no way to change the rate without every display hearing about it. */
  FM._rateWatchers = [];
  FM.onPreviewRate = function (fn) {
    if (typeof fn === 'function' && FM._rateWatchers.indexOf(fn) < 0) FM._rateWatchers.push(fn);
  };
  FM.setPreviewRate = function (r) {
    FM.previewRate = r || 1;
    // The transport clock multiplies real seconds by the rate, so a mid-play change has to re-origin
    // it at the current scene time — otherwise the new rate would be applied retroactively to the
    // whole pass and the playhead would jump.
    if (FM.playing && FM.reanchorClock) FM.reanchorClock();
    FM.scene.layers.forEach(layer => {
      if (layer.type !== 'video') return;
      const m = FM.media.get(layer.id);
      if (m && m.el && !layer.reversed) {
        const r = Math.min(16, Math.max(0.0625, (FM.evalProp(layer.speed, FM.time) || 1) * FM.previewRate));
        if (FM.pitchFollowsSpeed) FM.pitchFollowsSpeed(m.el);   // queue 916: the pitch rides the rate, like the export
        if (FM.pitchForRate) FM.pitchForRate(m.el, r);          // …except at 1x, where a rate change is only a sync trim (queue 690)
        try { m.el.playbackRate = r; } catch (e) {}
      }
    });
    /* The <select> is a display like any other, so it is driven from here rather than patched by each
       caller — two of them were already doing it by hand, which is the same duplication in miniature. */
    const _prSel = document.getElementById('preview-rate');
    if (_prSel && _prSel.value !== String(FM.previewRate)) _prSel.value = String(FM.previewRate);
    /* One bad subscriber must not stop the others repainting — a half-updated UI is the bug this
       whole mechanism exists to remove. */
    for (let i = 0; i < FM._rateWatchers.length; i++) {
      try { FM._rateWatchers[i](FM.previewRate); } catch (e) { console.warn('rate watcher failed', e); }
    }
    // reversed clips play synthesized Web Audio (not the <video>); re-anchor it to the current playhead so
    // a mid-play rate change re-syncs at the new speed (start() rebuilds nodes with playbackRate=previewRate).
    if (FM.playing && FM.audioPlay && FM.scene.layers.some(l => l.type === 'video' && l.reversed && l.visible !== false)) FM.audioPlay.start();
  };

  function updateDropHint() {
    dropHint.classList.toggle('hidden', FM.scene.layers.length > 0);
    hintWords();
  }
  /* #957 (his words: "get rid of the text"; and on 23 Dec: no explanations anywhere). In the full editor the empty project says nothing on a computer either: the clapper stands alone, as on a phone. */
  function hintWords() {
    const pc = dropHint && dropHint.querySelector('.dh-pc'); if (pc) pc.classList.toggle('hidden', FM.fullEditor());
  }

  /* ═══ THE CLAPPER'S OPTIONS, ALL LIVE, ONE AT RANDOM (queue 974) ═══════════════════════════════════════════════
     Ezra, 28 Sep: *"make them all happen in the app but it's just random which one so I can decide which is best over
     use time"*. #957's clapper had two open picks — its timing (A: open, then every 6 s · B: once · C: non-stop) and
     its impact lines (cyan · grey). Both now play, chosen by FM.variant (js/variant.js):
       · the TIMING once per empty-project open — each time #drop-hint comes on screen, which is exactly when its CSS
         animation restarts: a layer removed, Home closed, the app opened into an empty project. The class lands in the
         same task (a MutationObserver microtask), before the first frame, so the clap starts in the chosen timing.
       · the LINE COLOUR on every clap — once as it opens, and again at each lap of the stick (animationiteration, at
         the open pose, where the lines are invisible, so a colour never changes mid-hit). B claps once, so its first
         pick is its only one.
     The keyframes and the custom properties that choose between them are in styles.css (THE CLAP). Nothing is picked
     under reduced motion: nothing plays there. When he picks, the chosen class becomes the CSS default and this goes. */
  const CLAP_TIMINGS = ['A', 'B', 'C'], CLAP_LINES = ['cyan', 'grey'];
  function clapReduced() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function clapLines() {
    if (!FM.variant || clapReduced()) return;
    dropHint.classList.toggle('dh-grey', FM.variant('clapper.lines', CLAP_LINES) === 'grey');
  }
  function watchClapper() {
    if (!dropHint || dropHint._clapWatch || !window.MutationObserver) return;
    dropHint._clapWatch = true;
    let shown = false;
    const check = function () {
      const on = !dropHint.classList.contains('hidden') && !document.body.classList.contains('home-open');
      if (on && !shown && FM.variant && !clapReduced()) {
        const t = String(FM.variant('clapper.timing', CLAP_TIMINGS) || 'A').toLowerCase();
        dropHint.classList.remove('dh-t-a', 'dh-t-b', 'dh-t-c');
        dropHint.classList.add('dh-t-' + t);
        clapLines();
      }
      shown = on;
    };
    dropHint.addEventListener('animationiteration', function (e) { if (/^dh-clap/.test(e.animationName || '')) clapLines(); });
    const mo = new MutationObserver(check);
    mo.observe(dropHint, { attributes: true, attributeFilter: ['class'] });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    check();
  }

  // Keep the composition EXACTLY as long as its clips — grows when a clip extends past the end,
  // shrinks when the furthest clip ends earlier. Runs on every refresh so the timeline never has
  // trailing empty space. Empty project keeps its configured length.
  /* ═══ A GROUP FOLLOWS ITS CONTENTS WHEN THEY ARE RE-TIMED (queue 626) ════════════════════════════
   * Ezra: *"even tho every clip ends at the end and I sped them up the same amount so they all end at
   * the same time, the end of the clip is blank. Makes no sense unless something in the ground
   * mechanics is broken."* He was right that it is mechanical.
   * MEASURED (tests/_626group.html): two clips in a group, both set to 1.7x. The children shrink
   * 2.000 → 1.176 and **the group stays at 2.000**, leaving an 0.824s empty tail INSIDE it. Bright
   * pixels went 5184 at t=0.20 to **0 at t=1.95** — black, exactly as he photographed. The project
   * stays long because `autoFitDuration` measures the GROUP's end, not its contents'.
   * A group's span IS its members' span — `groupSelection` defines it that way at creation
   * (start = min member start, duration = end − start). It was simply never recomputed afterwards.
   *
   * ⚠️ WHY THIS IS NOT DONE INSIDE autoFitDuration, tempting as that was. That runs on EVERY rebuild,
   * and a group can be TRIMMED like any other clip — the grips carry no type guard. Refitting on every
   * rebuild would silently undo a deliberate trim, which is a worse bug than the one being fixed and
   * would be very hard to attribute. So it is called from the RE-TIME sites only: the contents changing
   * under you is the one moment the group's length is stale through no choice of yours.
   * ⚠️ START IS LEFT ALONE. Speeding up shortens from the END; moving `start` would shift the group and
   * everything parented to it, for no reason this entry asked for. */
  FM.refitGroupsFor = function (layer) {
    if (!layer || !FM.scene || !FM.scene.layers) return;
    const L = FM.scene.layers;
    const byId = new Map(L.map(l => [l.id, l]));
    // Walk UP from the changed layer, innermost group first, so a nested group settles before its
    // parent measures it.
    let pid = layer.parent, hops = 0;
    while (pid && hops++ < 64) {
      const g = byId.get(pid);
      if (!g) break;
      if (g.type === 'group') {
        const kids = L.filter(k => k.parent === g.id);
        // An EMPTY group keeps whatever span it has — collapsing it to nothing would make a row he can
        // still see disappear, which is not what a re-time asked for.
        if (kids.length) {
          const end = Math.max.apply(null, kids.map(k => (k.start || 0) + (k.duration || 0)));
          const nd = Math.max(0.1, Math.round((end - (g.start || 0)) * 1000) / 1000);
          if (Math.abs((g.duration || 0) - nd) > 1e-4) g.duration = nd;
        }
      }
      pid = g.parent;
    }
  };

  FM.autoFitDuration = function () {
    // SINGLE SOURCE OF TRUTH for project length: the timeline is only ever as long as its clips —
    // the furthest clip end, or exactly 0 when there are no clips. No minimum/floor, so a 1s clip
    // makes a 1s timeline and an empty project is a true 0s timeline.
    // The CAMERA is not content — it is how the content is viewed — so it neither extends the
    // timeline nor gets measured for it. Counting it did two bad things: a camera could hold the
    // timeline open past the end of the real footage, and (much worse) its clip length was frozen at
    // whatever the comp happened to be when it was created, so adding a longer clip afterwards grew
    // the comp past the camera's end and the framing SNAPPED BACK mid-timeline with no warning —
    // measured as an 80px jump on a 320px frame plus a 2x size change between two adjacent frames.
    let end = 0;
    FM.scene.layers.forEach(l => { if (l.type === 'camera') return; const e = (l.start || 0) + (l.duration || 0); if (e > end) end = e; });
    end = Math.max(0, Math.round(end * 1000) / 1000);
    if (FM.scene.project.duration !== end) FM.scene.project.duration = end;
    // …and the camera SPANS whatever the comp turned out to be. Its clip length was frozen at
    // creation time, so any clip added afterwards grew the comp past the camera's end and the
    // framing snapped back to no-camera partway through.
    FM.scene.layers.forEach(l => { if (l.type === 'camera' && (l.start || 0) === 0 && l.duration !== end) l.duration = end; });
    if (FM.time > end) {   // never leave the playhead past the (possibly shorter) end
      FM.time = end;
      /* #1383 (15): …and everything that shows the playhead follows it. The line is redrawn by the rebuild that runs this, but
         the counter kept the old time after a speed change shortened the project, and the videos stayed seeked to it. What
         putPlayhead (js/spine-edit.js) does. Not while playing: the play loop owns the seek and the counter then. */
      if (!FM.playing) {
        if (FM.seekVideosToTime) FM.seekVideosToTime();
        if (readoutEl) updateReadout();
      }
    }
    // Clamp/clear a now-stale loop region: a loopIn past the new end made the playback tick wrap to a
    // point beyond the timeline every frame → a frozen infinite-wrap loop (100% CPU, no progress).
    const P = FM.scene.project;
    if (P.loopOut != null && P.loopOut > end) P.loopOut = end;
    if (P.loopIn != null && P.loopIn >= end - 0.01) { P.loopIn = null; P.loopOut = null; }
  };

  function refreshAll() {
    if (FM.autoFitDuration) FM.autoFitDuration();   // timeline length always tracks the clips
    /* SECOND CHOKE POINT FOR QUEUE 523, and it is needed: `FM.selectLayer` is the named API, but every
       layer CREATOR (addCamera, addAdjustmentLayer and a dozen more) writes `FM.scene.selectedId`
       directly and then calls this. Hooking only selectLayer would leave the editor stranded whenever a
       new layer was made while it was open. No argument here — the assignment has already happened, so
       it reads the live selection. */
    if (FM.textEdit && FM.textEdit.syncToSelection) FM.textEdit.syncToSelection();
    FM.inspector.refresh();
    /* …and re-dock the phone's option sheet (queue 531). Same reasoning as the line above, and the same
       root cause: every layer CREATOR writes scene.selectedId directly and lands here, never going
       through FM.selectLayer where the dock used to be wired — so a freshly added layer opened its panel
       at whatever top the previous dock left and never re-measured. rAF because the row it measures has
       to be laid out first; the dock self-guards on phone + m-editing. */
    if (FM._dockSheet) requestAnimationFrame(FM._dockSheet);
    FM.timeline.rebuild();
    updateDropHint();
    updateReadout();
    render();
    syncTopBar();
    /* THE NOTES DOT TELLS THE TRUTH ABOUT THE PROJECT ON SCREEN (queue 690). It was only ever repainted from
       inside notepad.js — ticking, typing, closing the pad — so nothing lit it when a project was OPENED:
       reopen the app over a project whose reminder is waiting and the dot was dark (the one moment it exists
       for), move to a project with no notes and it kept the last one's dot. Every project load, boot
       restore and undo lands here, so repainting here covers all of them. It is two class toggles. */
    if (FM.notepad && FM.notepad.sync) FM.notepad.sync();
    FM.syncSelectionChrome();
    // PC: build the one-row transport once, then keep its selection-dependent buttons honest (queue 168)
    if (FM.pcTransportLayout) { FM.pcTransportLayout(); FM.pcTransportSync(); }
  }
  FM.refreshAll = refreshAll;

  // The multi-select chrome, DERIVED from the live selection. It used to be computed only inside
  // refreshAll — but selectLayer(null) (tap the background, Esc, the phone's back arrow) doesn't call
  // refreshAll, so deselecting a multi-selection left `sel-multi` stuck on the body. That class shows
  // the Group button and HIDES ⋯, settings and the project menu, which is why the fix for it was "I
  // couldn't get rid of the group options and I couldn't do anything" (Ezra). The timeline set both
  // classes by hand in two more places for the same reason. One function, called from every path that
  // can change the selection, and it recounts rather than trusting whoever called it.
  // v5.71: this also owns `m-editing`, and with it the WHOLE phone top bar. It used to own two of the
  // three classes while mobile.js owned the third from its own count, and the state nobody covered was
  // ONE layer selected in select mode — the first frame of every long-press (timeline.js
  // beginPaintSelect). Measured at 380x780 driving the real gesture: that frame kept the PROJECT header
  // (name · ⋯ · cog · Export at 334..372), and the very next frame — second row painted in, finger
  // still down — swapped it for the multi header and put the DELETE bin on 330..372, i.e. over 100% of
  // the pixels Export had held one frame earlier. Muscle-memory Export became Delete mid-gesture.
  // So: three states, decided here, from the live selection, and NOTHING else writes these classes or
  // a display style on those buttons — the stylesheet reads the classes and does the rest.
  //   (none)      nothing selected            → project header
  //   m-editing   exactly 1, not selecting    → clip header
  //   sel-mode    long-press select mode, OR any 2+ selection (shift-click, Select All) → selection header
  /* ═══ THE WHITE-CHROME LOOK, AND ITS OFF SWITCH (queue 501 + 503).
     Ezra asked for the add-row switch to be white at rest (501) and for the play button to lose its blue
     fill and wear a white outline (503) — in his words, "to hopefully make that row of buttons look more
     coherent". He also said, in the same breath: "But I may want to undo this so make sure you have a
     way to quickly un do if I decide to."
     So both changes are gated on ONE body class, set from the single constant below. Every rule for the
     new look is written under `body.white-chrome` in styles.css and nothing else changes behaviour —
     flip this to `false` and the row is exactly what it was, in one line and one release. */
  const WHITE_CHROME = true;
  try { document.body.classList.toggle('white-chrome', WHITE_CHROME); } catch (e) {}
  FM._whiteChrome = WHITE_CHROME;   // read by the suite

  FM.syncSelectionChrome = function () {
    const n = FM.selectionIds ? FM.selectionIds().length : 0;
    hintWords();   // #957: a switch between the editors comes through here, whichever of the two it goes to
    if (FM._syncViewRail) FM._syncViewRail();   // the Layers button's greyed state follows the selection (queue 926)
    if (n === 0 && FM.selectMode) FM.selectMode = false;   // select-mode ends when the selection empties
    const selOwns = !!FM.selectMode || n >= 2;             // the SELECTION owns the bar, not the project
    // m-editing is phone-only: it drives --head-w and the docked sheet, and the rules that read it are
    // all inside (max-width: 700px). Off at desktop width, which is what mobile.js's resize did by hand.
    const phone = !window.matchMedia || window.matchMedia('(max-width: 700px)').matches;
    /* SIMPLE MODE P1 (DESIGN.md §8.2): Simple sets none of Full's three — its timeline never goes solo and the phone's top
       bar keeps the project name — and `sm-has-sel` instead, which hides ✎ by VISIBILITY (#171) so nothing slides. */
    const simple = !!(FM.editor && FM.editor.isSimple && FM.editor.isSimple());
    document.body.classList.toggle('sel-multi', !simple && n >= 2);
    document.body.classList.toggle('sel-mode', !simple && selOwns);
    document.body.classList.toggle('m-editing', !simple && phone && n === 1 && !selOwns);
    document.body.classList.toggle('sm-has-sel', simple && n >= 1);
    if (simple && FM.simpleTools && FM.simpleTools.sync) FM.simpleTools.sync();   // Simple mode P2.2: the tray shows the selection's tools
    /* ⚠️ AND THE BACK BUTTON MUST SAY WHAT IT ACTUALLY DOES (queue 654, v14.40). `#m-back` carries a
       fixed `aria-label="Projects / file"` in index.html — but js/mobile.js branches on these very
       classes and, in BOTH `sel-mode` and `m-editing`, that button does not go to Projects at all: it
       deselects, which is to say it CLOSES THE PANEL. So the one control that gets you out of the
       audio edit menu announces itself as the control that leaves the project.
       This entry is the first report in the file from someone who is not Ezra — a stranger could not
       find the way out — and "the exit is present but reads as something else" is the most common
       shape of that complaint. A screen reader was being told the wrong thing outright.
       Set from here because this is where the state is already decided; anywhere else would be a
       second copy of the same three-way branch, which is the #116 failure. */
    const mb = document.getElementById('m-back');
    if (mb) {
      mb.setAttribute('aria-label',
        selOwns ? 'Done selecting'
        : (phone && n === 1 && !simple) ? 'Close clip options'   // S4c: Simple sets no m-editing, so ‹ goes Home there and must say so
        : 'Projects');
    }
    // JS supplies the NUMBER; the stylesheet decides whether the label is on screen.
    const cnt = document.getElementById('m-selcount');
    /* "4 selected", not "4 layers selected", and it is a measurement rather than a style preference
       (queue 436). The phone header is a flex row where this label is the only `flex: 1` item, so it
       pays for every button beside it. Adding the masking-group twin he asked for costs 46px, and at
       380px that leaves this ~88px — "4 layers selected" measured 136.5px and would have truncated
       mid-word. The desktop is untouched: it has room, and the longer phrase reads better there. */
    if (cnt) cnt.textContent = phone ? (n + ' selected') : (n + (n === 1 ? ' layer selected' : ' layers selected'));
  };

  // Desktop top bar: the name field shows the SELECTED LAYER's name (rename it there) and
  // reverts to the project name when nothing is selected; the delete button appears only with a
  // selection. Called from refreshAll AND selectLayer so it tracks every selection change.
  // ===== Layer actions (top-bar ⋯ menu when a clip is selected) =====
  /* ═══ ONE LOCK RULE (#1388 (8), #1389 (17); #1387 (1) had the menu's Flip, Fit and Reset). His words: "locked layer still shows scale/rotate handles, Delete live, side cards
     edit it (Width 929.4 to 600); lock only stops canvas/timeline drag". ═══ No road changes a locked layer until he unlocks it, and a press that would have says so, once.
     Every road asks here: true = refused, and he has been told. What only looks at a layer or names it stays open: its card (read, not changed: js/inspector.js lockPage),
     a copy of it, its eye, its name, its colour tag and its place in a group.
     Simple is not asked: it says "That clip is locked" and offers to do it anyway (js/spine-edit.js). */
  FM.heldByLock = function (layer) { return !!(layer && layer.locked) && FM.fullEditor(); };
  FM.lockedNo = function (layer, more) {
    if (!FM.heldByLock(layer)) return false;
    if (FM.toast) FM.toast('Layer is locked' + (more || ''), 1600);
    return true;
  };
  /* A LOCKED GROUP HOLDS WHAT IS IN IT: it is not opened (FM.enterGroup), no layer in it is chosen by itself (FM.selectLayer), and a road that reaches layers he has not picked one by one
     (all of them, all clips, the assistant) asks here and leaves them out. Gives the layer whose lock holds this one, or null: itself, or the outermost locked group around it, the one he can reach.
     A layer that follows another one is in that one's group (FM.groupHidden reads it so), but a lock on the one it follows holds that one alone. */
  FM.heldAround = function (layer) {
    const seen = new Set(); let held = null;
    for (let l = layer; l && !seen.has(l.id);) {
      if ((l === layer || l.type === 'group') && FM.heldByLock(l)) held = l;
      seen.add(l.id); l = l.parent ? FM.layerById(FM.scene, l.parent) : null;
    }
    return held;
  };
  /* …and the first locked layer in an open group, which keeps the whole group where it is (FM.deleteRefused, the row's grip) */
  FM.lockedInside = l => (l && l.type === 'group' ? FM.scene.layers.find(m => FM.heldByLock(m) && FM.isAncestor(FM.scene, l.id, m.id)) : null) || null;
  /* …for a road that takes a group's layers along: this one stays where it is, locked itself or in a locked group of its own */
  FM.staysPut = l => !!l && (!!l.locked || !!FM.heldAround(l));
  /* …and may a layer be hung on this one? On a locked layer, yes, which is not changed by it; into a locked group, no */
  FM.maySteer = l => { const h = FM.heldAround(l); return !h || (h === l && l.type !== 'group'); };
  /* Lock and Unlock, from the layer's menu and from its card. What is open on it ends first, its work kept (its crop box, its words, the browser that adds to it) */
  FM.setLocked = function (layer, on) {
    if (!layer || !!layer.locked === !!on) return;
    if (on) {
      if (FM.endLayerTools) FM.endLayerTools();
      if (!(FM.fxSheetExit && FM.fxSheetExit()) && FM.fxBrowser && FM.fxBrowser.close) FM.fxBrowser.close();
      if (FM.audioFxBrowser && FM.audioFxBrowser.close) FM.audioFxBrowser.close();
    }
    layer.locked = !!on;
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.inspector) FM.inspector.refresh();
    if (FM.canvasEdit) FM.canvasEdit.update();
    if (FM.history) FM.history.commit();
  };
  /* A LOCK CAN COME BY ANOTHER ROAD than his own press: an undo, a friend in a live session, Ask & edit. Then what is open on a layer it holds ends, as on that press, the group he is in is left, and a layer
     chosen in a group gives way to the group that holds it, as a press on it does (FM.selectLayer). For once the new layers are in: the words' editor reads them first, so that its last word changes nothing. */
  FM.yieldToLock = function () {
    const by = id => { const l = id ? FM.layerById(FM.scene, id) : null; return l ? FM.heldAround(l) : null; };
    const T = FM.textEdit; if (T && T.isActive && T.isActive() && by(T.layerId()) && T.resync) T.resync();
    FM.scene.layers.filter(l => by(l.id)).forEach(l => FM.cancelGesturesOn(l.id));
    if (FM.groupContext && by(FM.groupContext) && FM.exitGroup) FM.exitGroup(true);
    const ids = FM.selectionIds(), to = [];
    ids.forEach(id => { const h = by(id), x = h ? h.id : id; if (to.indexOf(x) < 0) to.push(x); });
    if (to.join() === ids.join()) return;
    const h = by(FM.scene.selectedId); if (h) FM.scene.selectedId = h.id;
    FM.scene.selectedIds = to;
  };
  /* Before the Delete key or a bin deletes: true = nothing may go, and he has been told. Of several chosen the locked ones are let go and the rest may go; a group with a locked layer
     in it stays whole, and so does a layer that a locked one follows: it would be hung anew. FM.deleteSelected and FM.deleteLayer ask nothing themselves: the tools, a friend's change and Simple's own delete call them. */
  FM.deleteRefused = function () {
    const ids = FM.selectionIds(), at = id => FM.layerById(FM.scene, id);
    const inside = FM.lockedInside, tail = l => (l && l.type !== 'group' ? FM.scene.layers.find(m => m.parent === l.id && FM.heldByLock(m)) : null) || null;
    const stay = ids.filter(id => FM.heldAround(at(id)) || inside(at(id)) || tail(at(id)));
    if (!stay.length) return false;
    const go = ids.filter(id => stay.indexOf(id) < 0), say = (m, ms) => { if (FM.toast) FM.toast(m, ms); };
    if (go.length) {
      FM.scene.selectedIds = go; FM.scene.selectedId = go[0];
      const t = stay.length === 1 && !FM.heldAround(at(stay[0])) && tail(at(stay[0]));
      say(t ? '“' + (at(stay[0]).name || 'A layer') + '” stayed: a locked layer follows it' : stay.length > 1 ? stay.length + ' locked layers stayed' : 'The locked layer stayed', 2200);
      return false;
    }
    const one = stay.length === 1 && at(stay[0]), m = one && !FM.heldByLock(one) && inside(one), f = one && !FM.heldAround(one) && tail(one);
    say(f ? '“' + (f.name || 'A layer') + '” follows this layer and is locked: unlock it first' : m ? 'A layer in this group is locked: unlock ' + (m.name || 'it') + ' first' : one ? 'Layer is locked: unlock it first' : 'These layers are locked: unlock them first', 2200);
    return true;
  };
  FM.fitLayer = function (layer, mode) {   // 'fit' | 'fill' | 'stretch' to the composition area
    if (FM.lockedNo(layer)) return;   // #1387 (1): …and leaves no undo step
    const P = FM.scene.project;
    const sz = FM.layerSize ? FM.layerSize(layer) : { w: 100, h: 100 };
    if (!sz.w || !sz.h) return;
    const t = FM.time;
    FM.setTransform(layer, 'x', Math.round(P.width / 2), t);
    FM.setTransform(layer, 'y', Math.round(P.height / 2), t);
    layer.transform.anchorX = 0.5; layer.transform.anchorY = 0.5;
    if (mode === 'stretch') {
      FM.setTransform(layer, 'scale', 1, t);
      layer.transform.scaleX = Math.round(P.width / sz.w * 1000) / 1000;
      layer.transform.scaleY = Math.round(P.height / sz.h * 1000) / 1000;
    } else {
      const s = (mode === 'fill' ? Math.max : Math.min)(P.width / sz.w, P.height / sz.h);
      FM.setTransform(layer, 'scale', Math.round(s * 1000) / 1000, t);
      layer.transform.scaleX = 1; layer.transform.scaleY = 1;
    }
    FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.inspector) FM.inspector.refresh();
    if (FM.history) FM.history.commit();
  };
  FM.flipLayer = function (layer, axis) {   // mirror without touching scale keyframes
    if (FM.lockedNo(layer)) return;   // #1387 (1)
    // bughunt4 #1: a group mirrors its members about its pivot now, so the pivot is pinned first, as for a scale or a turn
    if (layer && layer.type === 'group' && FM.settleGroupPivot) FM.settleGroupPivot(layer, FM.scene, FM.time);
    if (axis === 'h') layer.flipH = !layer.flipH; else layer.flipV = !layer.flipV;
    FM.requestRender(); if (FM.history) FM.history.commit();
  };
  FM.extractAudio = async function (layer) {   // audio-only twin of a video clip
    /* ⚠️ queue 914.9: ONE PRESS, ONE UNDO. duplicateLayer commits history itself, so Extract Audio left TWO
       steps, and the first Undo landed on a state he never made: two identical visible, UNMUTED clips, the
       sound playing twice (#912 audit). Muted like duplicateSelection and clipSplit, released in a finally so a
       throw cannot leave history muted for the session; the single commit is the one at the end. */
    const hist = FM.history;
    if (hist && hist.mute) hist.mute();
    let dupId;
    try { dupId = await FM.duplicateLayer(layer.id, true); }
    finally { if (hist && hist.unmute) hist.unmute(); }
    /* bughunt5 #8: THE TWIN IS THE ID duplicateLayer RETURNED, not the first id missing from a list taken before its load. An Undo
       inside that load brought back a layer the list never had (one deleted just before), which was renamed "(audio)" and hidden,
       while `layer`, no longer in the scene, took the mute. duplicateLayer now abandons when its source was replaced and returns
       nothing, and so does this: nothing named, hidden, muted or committed. */
    const dup = dupId ? FM.layerById(FM.scene, dupId) : null;
    if (!dup) return;
    dup.name = (layer.name || 'Clip') + ' (audio)';
    dup.transform.opacity = 0;      // picture invisible; the tick still plays its sound
    /* AND IT HAS TO LOOK LIKE AUDIO (queue 70). Ezra: "it doesn't show it like an audio file, with the
     * bumps to volume or whatever it's called" — i.e. a waveform.
     * The twin is a copy of the VIDEO layer, so the timeline saw a video that has a picture and drew it
     * a filmstrip: a strip of invisible frames, identical to the original it was extracted from, with
     * nothing to say it is the sound. The waveform path already exists and is thorough (it honours
     * trim, speed and reverse) — it was simply only reachable by a video that has no picture at all.
     * This flag says "treat me as audio", which is what the layer actually is. */
    dup.audioOnly = true;
    layer.muted = true;             // the original keeps the picture, the twin keeps the voice
    FM.refreshAll(); if (FM.history) FM.history.commit();
    if (FM.toast) FM.toast('Audio extracted to its own layer — original muted');
  };
  FM.mediaInfoToast = function (layer) {
    const m = FM.media.get(layer.id);
    const parts = [];
    if (m) {
      if (m.width || m.height) parts.push(m.width + '×' + m.height);
      if (m.duration) parts.push(m.duration.toFixed(2) + 's');
      if (m.file && m.file.size) parts.push((m.file.size / 1048576).toFixed(1) + ' MB');
      if (m.file && m.file.name) parts.push(m.file.name);
    } else if (layer.type === 'shape') parts.push('Shape ' + (layer.shape || 'rect'), (layer.shapeW || 0) + '×' + (layer.shapeH || 0));
    parts.push('clip ' + (layer.duration || 0).toFixed(2) + 's @ ' + (FM.scene.project.fps || 30) + 'fps');
    if (FM.toast) FM.toast(parts.join('  ·  '), 5000);
  };
  FM.convertToOutline = function (layer) {   // shape → editable path drawn as a stroke
    if (layer.type !== 'shape') return;
    const cv = FM.shapeToPoints(layer);
    layer.shape = 'path'; layer.subs = cv.subs; delete layer.points; layer.closed = cv.closed;
    layer.fillMode = 'none';
    if (!layer.stroke) layer.stroke = { enabled: true, width: 6, color: '#ffffff' };
    layer.stroke.enabled = true; if (!layer.stroke.width) layer.stroke.width = 6;
    FM.requestRender(); if (FM.inspector) FM.inspector.refresh(); if (FM.history) FM.history.commit();
    // Follows the label (queue 368): this names the feature in prose, so leaving it as "Edit points"
    // would send you looking for a button that no longer exists under that name.
    if (FM.toast) FM.toast('Converted to outline. Customise Points to reshape it');
  };
  /* ═══ #1385 CM1: A CLIPPING MASK NEEDS SOMETHING BELOW IT TO CLIP ════════════════════════════════════════════════
     'mask-include' draws as destination-in (js/compositor.js): it keeps only what is already drawn under the layer's shape and
     never paints the layer itself. On the only layer his text simply vanished while the toast said "Clipping mask ON". Below
     is a higher index (the stack is drawn from its last index): a layer that draws pixels, is not hidden, and is on screen
     at some moment this one is. Both doors ask this before turning it on (the layer menu's Create Clipping Mask here,
     Blend > Cutout > Stencil in js/inspector.js); turning it off is always allowed. A layer this cannot place is not refused. */
  const CLIP_NO_PIXELS = { null: 1, camera: 1, adjustment: 1, group: 1, audio: 1 };
  FM.CLIP_NOTHING_BELOW = 'Nothing below this layer to clip. Add a layer under it first.';
  FM.clipHasBelow = function (layer, scene) {
    const ls = ((scene || FM.scene) || {}).layers || [];
    const i = ls.indexOf(layer);
    if (!layer || i < 0) return true;
    const span = l => { const s0 = Number(l.start) || 0, d = Number(l.duration); return [s0, d > 0 ? s0 + d : Infinity]; };
    const a = span(layer);
    for (let k = i + 1; k < ls.length; k++) {
      const l = ls[k];
      if (!l || CLIP_NO_PIXELS[l.type] === 1 || l.visible === false) continue;
      const b = span(l);
      if (b[0] < a[1] && a[0] < b[1]) return true;
    }
    return false;
  };
  FM.toggleClippingMask = function (layer) {   // this layer clips everything below to its silhouette
    if (FM.lockedNo(layer)) return;
    const on = layer.blendMode !== 'mask-include';
    if (on && !FM.clipHasBelow(layer)) { if (FM.toast) FM.toast(FM.CLIP_NOTHING_BELOW); return; }   // #1385 CM1: stays off, no step
    layer.blendMode = on ? 'mask-include' : 'normal';
    FM.requestRender(); if (FM.inspector) FM.inspector.refresh(); if (FM.history) FM.history.commit();
    if (FM.toast) FM.toast(layer.blendMode === 'mask-include' ? 'Clipping mask on' : 'Clipping mask off');
  };
  FM.setLayerLabel = function (layer, hex) {   // ⋯ menu swatch strip: a colour TAG on the layer header (not the fill). null clears it.
    if (hex == null) delete layer.labelColor; else layer.labelColor = hex;
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();
    if (FM.toast) FM.toast(hex ? 'Layer tagged' : 'Tag cleared', 900);
  };
  // Each candidate shows its own THUMBNAIL, the same preview the timeline row carries, so you pick
  // the layer you can see rather than one of three things called "Copy Copy 2" — which is exactly
  // what [the reference app]'s panel does in the screenshot Ezra sent.
  FM.openParentPicker = function (layer, x, y, at) {
    if (FM.lockedNo(FM.heldAround(layer))) return;   // linked or unlinked, it would move with something else
    const mkThumb = (L) => { const cv = document.createElement('canvas'); cv.className = 'ctx-thumb'; cv.width = 38; cv.height = 24; if (FM.renderThumb) { try { FM.renderThumb(L, cv); } catch (e) {} } return cv; };
    const mkGlyph = (g, name) => { const s = document.createElement('span'); s.className = 'ctx-thumb ctx-thumb-glyph'; const d = name && FM.drawnIcon ? FM.drawnIcon(name) : null; if (d) { s.appendChild(d); s.setAttribute('data-em', name); } else s.textContent = g; return s; };   // #1255 EM2: the EM sheet's drawing where one is named
    const cands = FM.scene.layers.filter(l => l.id !== layer.id && l.type !== 'camera' && FM.maySteer(l) && !(FM.isAncestor && FM.isAncestor(FM.scene, layer.id, l.id)));
    // Through FM.relinkParent (queue 690, third hunt): linking and unlinking keep the layer where he sees it.
    const link = (id, said, ms) => { const note = FM.relinkParent(layer, id); FM.refreshAll(); if (FM.history) FM.history.commit(); if (FM.toast) FM.toast(note ? said + '. ' + note : said, note ? 5000 : ms); };
    const items = [{ label: 'None', checked: !layer.parent, iconEl: mkGlyph('⊘', 'none'), action: () => link(null, 'Parent removed', 1200) }, { sep: true }];   // #1255 EM2: the drawn tick and None's drawn mark
    if (!cands.length) items.push({ label: 'No other layers to attach to', disabled: true });
    cands.forEach(c => items.push({ label: (c.name || c.type), checked: layer.parent === c.id, iconEl: mkThumb(c), action: () => link(c.id, 'Parented to ' + (c.name || c.type), 1300) }));
    if (FM.contextMenu) FM.contextMenu.show(Math.max(8, x), y, items, at);   // #1255 D1: at = { from, opener } hangs it from its button under the new look
  };

  /* is there a layer the chosen one could follow (the picker's own candidates: no camera), or does it follow one already? */
  function canParent() {
    const s = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
    return !!s && (!!s.parent || FM.scene.layers.some(l => l.id !== s.id && l.type !== 'camera' && FM.maySteer(l) && !(FM.isAncestor && FM.isAncestor(FM.scene, s.id, l.id))));
  }
  FM.canParent = canParent;
  function syncTopBar() {
    const sel = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
    const pn = document.getElementById('proj-name');
    if (pn && document.activeElement !== pn) { pn.value = sel ? (sel.name || '') : ((FM.scene.project.name || '').trim() || 'Untitled'); pn.title = sel ? 'Layer name' : 'Project name'; }
    /* Queue 146 — Ezra: "on pc get rid of the project name editor thats at the top, its already at the
     * bottom." He is right that it is a duplicate, and it is worth being precise about WHEN, because
     * this field is dual-purpose: with a layer selected it renames THAT LAYER, and only with nothing
     * selected does it show the project name. So it duplicates #proj-name-s exactly in the
     * nothing-selected case, and in the other case it is the only rename control in the top strip.
     * Hiding it outright would have quietly taken away layer renaming from the PC top bar, which he
     * did not ask for — so it hides only while it would be the second copy of the same project name.
     * Studio only: the classic layout has no #proj-name-s, so there the field is not duplicating
     * anything. Flagged in REQUESTS.md in case he did mean "remove it in both states". */
    if (pn) pn.classList.toggle('is-dupe', !sel);
    // The panel-header copy (v6.13) is ALWAYS the project name. #proj-name above is dual-purpose — it
    // renames the selected layer when there is one — and a second field that silently changed meaning
    // depending on the selection would be a trap, especially where it sits: directly above a panel that
    // is all about the selected layer.
    /* THE ONE NAME FIELD ON DESKTOP (v7.80, queue 231). Ezra: "when you click on a layer, it goes from
     * showing the name of the project to showing the name of the layer, and you can then edit the
     * layers name. I think that'd be a lot cleaner and make a lot more sense."
     * The note this replaces argued the opposite — that a field which silently changed meaning with the
     * selection would be a trap, "especially where it sits: directly above a panel that is all about the
     * selected layer". He has looked at both and disagreed, and on reflection the panel below is the
     * argument FOR it rather than against: everything under this header is already about the selected
     * layer, so its name belongs at the top of that, and the label says which it is. */
    /* #1255 S70 B (the logger's check of aae1bdbe, must-fix 6): while a press on the stage holds the inspector's build back, the panel
       is left exactly as it is, its header row too; the release syncs this again and builds the page (js/inspector.js fullRelease) */
    const held = !!(FM.inspector && FM.inspector._full && FM.inspector._full.holds && FM.inspector._full.holds(sel));
    const pns = document.getElementById('proj-name-s');
    if (pns && !held && document.activeElement !== pns) {
      pns.value = sel ? (sel.name || '') : ((FM.scene.project.name || '').trim() || 'Untitled');
      pns.title = sel ? 'Layer name' : 'Project name';
      pns.setAttribute('aria-label', pns.title);
    }
    const pnsLbl = document.querySelector('#inspector-panel .panel-title-label');
    if (pnsLbl && !held) pnsLbl.textContent = sel ? 'Layer' : 'Inspector';
    /* queue 759: on PC pcTransportSync owns Delete / Parent (its rule hides Parent with fewer than two layers); this wrote both
       with a looser rule and was only right because it ran first. It defers where the PC transport exists. */
    const pcOwns = !!document.getElementById('t-sel');
    const delBtn = document.getElementById('btn-del-layer');
    if (delBtn && !pcOwns) delBtn.style.display = sel ? '' : 'none';
    const parBtn = document.getElementById('btn-parent');
    /* #1388 (9), #1387 (18): Parent is there only when there is something to hang the layer on (or it hangs already), on a phone as on a computer, and it is pressed
       while the layer has a parent, which it then names */
    const mPar = document.getElementById('m-dup'), up = sel && sel.parent ? FM.layerById(FM.scene, sel.parent) : null;
    if (parBtn && !pcOwns) parBtn.style.display = canParent() ? '' : 'none';
    if (mPar) mPar.style.display = !sel || canParent() ? '' : 'none';   // with nothing chosen the stylesheet hides it
    [parBtn, mPar].forEach(b => {
      if (!b) return;
      b.classList.toggle('active', !!up); b.setAttribute('aria-pressed', up ? 'true' : 'false');
      b.title = up ? 'Parent: this layer follows ' + (up.name || up.type) : 'Parent: link this layer to another layer';
      if (b === mPar) b.setAttribute('aria-label', up ? 'Parent: this layer follows ' + (up.name || up.type) : 'Parent this layer to another');
    });
    // Group appears at 2+, not at 1 — FM.groupSelection needs two members, and an always-visible
    // button that does nothing most of the time is how a control stops being believed. The phone's
    // #m-group holds its slot with `visibility` instead, because there the bin sits beside it and must
    // not move mid-gesture (see the note in styles.css); nothing here shifts under a thumb, so plain
    // display is right. (queue 53)
    const grpBtn = document.getElementById('btn-group');
    const nSel = (FM.selectionIds ? FM.selectionIds().length : 0);
    if (grpBtn) grpBtn.style.display = nSel >= 2 ? '' : 'none';
    /* …and its new twin travels with it (queue 376). ONE writer for both, here, because this function is
       already the single owner of the group button's visibility — the note above says so, and a second
       writer is how two authorities end up disagreeing about whether a control is on screen. */
    const mgBtn = document.getElementById('btn-maskgroup');
    if (mgBtn) mgBtn.style.display = nSel >= 2 ? '' : 'none';
    // …and the two that moved into the transport row beside it (queue 168). Here rather than only in
    // refreshAll, because this is the function that runs whenever the selection chrome changes — and
    // BUILD from here too (it is idempotent), so the row is assembled by the first chrome sync rather
    // than waiting for a full refreshAll that some paths never make.
    if (FM.pcTransportLayout) FM.pcTransportLayout();
    if (FM.pcTransportSync) FM.pcTransportSync();
  }
  FM.syncTopBar = syncTopBar;

  // A media rec being DESTROYED (not deleted-with-undo) can't use audioFxLive.release(): that hands the
  // element through to the speakers on purpose, so a restored layer isn't silent. Nothing restores this
  // rec, so the chain — and the LFOs its modulated effects are running — must go with it.
  // Full teardown for a media rec that is being DESTROYED (project switch / reset / media replace) —
  // unlike audioFxLive.release(), which leaves _mes passing through because a deleted layer's rec
  // survives for undo. Exported: storage.open() drops the outgoing project's recs the same way, and
  // without this their LFOs keep running on the one shared AudioContext forever.
  function dropAudioGraph(m) {
    if (!m || !FM.audioFxLive) return;
    if (m._afxChain) { try { m._afxChain.dispose(); } catch (e) {} m._afxChain = null; }
    if (m._mes) { try { m._mes.disconnect(); } catch (e) {} m._mes = null; }
    m._afxSig = '';
  }
  FM.dropAudioGraph = dropAudioGraph;

  // Wipe the project back to a blank composition (drops all layers, media, markers, history).
  // Destructive + not undoable, so call sites confirm first.

  // ===== Canvas (preview) zoom — view-only, never affects export. FM.viewport (canvas-edit.js) is
  // the single owner of the #canvas-wrap transform (zoom + pan); this is just the stepped-zoom API
  // the view-bar buttons use. Writing the transform here too would clobber the viewport's pan. =====
  FM.canvasZoom = 1;   // mirror of FM.viewport.scale, kept in step by viewport.apply()
  const CZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
  FM.setCanvasZoom = function (z) {
    z = Math.max(0.25, Math.min(8, z));
    if (FM.viewport) { FM.viewport.scale = z; FM.viewport.apply(); }
    else FM.canvasZoom = z;
  };
  FM.zoomCanvasStep = function (dir) {
    let i = CZOOMS.findIndex(v => v >= FM.canvasZoom - 1e-3);
    if (i < 0) i = CZOOMS.length - 1;
    const z = CZOOMS[Math.max(0, Math.min(CZOOMS.length - 1, i + dir))];
    // #1385 P1: under 25 % (a pinch or the wheel goes to 20 %) Zoom out is dimmed and stays put; it jumped IN to 25 %
    if (dir < 0 && z > FM.canvasZoom) return;
    FM.setCanvasZoom(z);
  };
  /* #1385 P1: a button at its limit looks dimmed and says so (class dim, aria-disabled), as the timeline's own zoom pair does;
     its press still runs and still changes nothing */
  function limitDim(b, off) {
    if (!b) return;
    b.classList.toggle('dim', !!off);
    if (off) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
  }

  /* ---------- time / scrubbing ---------- */
  /* HOW LONG THE SOURCE REALLY IS, and whether a given moment is past it — ONE answer, two readers.
   *
   * A clip can outlive the file behind it: a speed ramp, a trim, or simply a layer longer than its
   * media leaves an overhang where the timeline still has clip but the source has run out. Playing an
   * element that has already ended does not sit still — it REWINDS and plays from the beginning, which
   * is the "the audio restarts from the start" report.
   * syncMediaToClock has refused to resume past this point for a while. FM.play() never did: it seeks
   * and calls play() unconditionally, so pressing Play inside the overhang restarted the sound, and the
   * tick could not correct it afterwards because the element was then playing rather than paused.
   * That is one rule written down in one place and missing from the other — the same shape as the
   * timeline-origin bug that had to be fixed twice. So it lives here now and both paths read it.
   *
   * TAKE WHICHEVER LENGTH IS LONGER. The element believes its container header, which routinely
   * undersells the file — a song claiming 11.21s that really runs 26.38s had everything past 11.21s
   * treated as "off the end", and even a well-formed control disagreed by 60ms, giving every import a
   * small dead tail. The decoded figure wins where we have one; the header is only a fallback. */
  FM.sourceEnd = function (m) {
    const elEnd = (m && m.el && isFinite(m.el.duration) && m.el.duration > 0) ? m.el.duration : 0;
    const decEnd = (m && isFinite(m.duration) && m.duration > 0) ? m.duration : 0;
    return Math.max(elEnd, decEnd) || Infinity;
  };
  FM.pastSourceEnd = function (m, local) { return local != null && local >= FM.sourceEnd(m); };

  /* #202 H1, THE iPHONE HALF (the PM, 22 Oct: cover both cases rather than ask him to test which). On an iPhone, WebKit loads only
     metadata until something plays an element, and whether a SEEK alone loads it is not known here. So about 700 ms after the paused
     seek in FM.seekVideosToTime below, an element that still has no frame is primed ONCE: muted play(), then pause(), then the seek
     again. Never while playing or exporting, never on an element a build holds (FM.seekBusy), never for a clip that has left the
     project, once per element (a new load, 'emptied', allows one more), and muted and volume are put back exactly as they were.
     The pre-ship review of it and that review's refuter (22 Oct, #202 S1-S3; the refuter's corrections won) found three ways the
     first cut could leave the wrong thing behind, each answered where it happens below: the frame it puts the clip back on (S1), a
     seek that never completes (S2), and the Hear button playing the same element (S3). */
  const PRIME_AFTER_MS = 700;

  /* WHERE THE PREVIEW'S OWN SEEK WOULD PUT THIS CLIP'S ELEMENT FOR THE PLAYHEAD AS IT IS NOW (#202 S1, the review's fix as its refuter
     made it precise). Two things borrow an element and then put it back: the prime below, and the filmstrip (js/frames.js
     stripRestoreTarget). The prime used to write the target captured when it was ARMED. Every later call inside the 700 ms returns
     early while the timer is pending, and back() only runs when play() settles, which on an iPhone is the minute after an import, when
     he scrubs to look. So a scrub, a quick Play then Pause (FM.pause's exact seek: its el.pause() rejects the prime's play() straight
     into back(), after that seek) or a transition's seek made in that time was overwritten with the frame the clip was imported on,
     and the paused picture sat there until the next scrub.
     So both now ask this, at the moment they write: the first video layer of this record under the playhead, the same
     FM.layerLocalTime, and the same target as FM.seekVideosToTime (seekTargetFor, one expression for the two). null when no layer of
     it is under the playhead, and then the prime writes nothing: a clip the scrub has left, or one seen only through a transition
     outside its own window, keeps what the seek that owns it last wrote. Not FM.seekVideosToTime({exact:true}) itself (the refuter):
     that re-seeks every layer and arms more primes. */
  function seekTargetFor(m, local) {
    return FM.frameSeekTarget ? FM.frameSeekTarget(local, m.duration)
                              : Math.min(Math.max(local, 0), Math.max(0, (m.duration || 0) - 0.001));
  }
  /* THE FRAME THE RESTING PICTURE IS OF: on the end of a clip with nothing after it, that clip's last one (FM._endInstantTime, queue 549). The picture is drawn a hair
     before the end, but a film has to be sought for the last FRAME before it: sought by the playhead, which there is past the clip, it was not sought at all, so a jump to
     the end showed, and saved, whatever frame it happened to stand on (queue 631); and a hair before the end is already the first frame that is cut away (FM.frameSeekTarget). */
  function gridFrame(t) { const fps = (FM.scene.project && FM.scene.project.fps) || 30, k = Math.floor(t * fps + Math.min(1e-3, fps * 5e-5)) / fps; return Math.abs(t - k) < 1e-6 ? t : k; }
  function restingFrame(t) { const at = FM._endInstantTime ? FM._endInstantTime(FM.scene, t) : t; return at < t ? gridFrame(at) : t; }
  FM.playheadSeekTarget = function (m) {
    if (!m || !FM.scene || !FM.media || !FM.layerLocalTime) return null;
    const layers = FM.scene.layers || [];
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      if (!l || l.type !== 'video' || FM.media.get(l.id) !== m) continue;
      const local = FM.layerLocalTime(l, FM.playing ? FM.time : restingFrame(FM.time));
      if (local != null) return seekTargetFor(m, local);
    }
    return null;
  };

  /* IS THIS CLIP BEING HEARD RIGHT NOW (#202 S3)? The Hear button (js/audio-fx-live.js audition) plays the clip's OWN element, unmuted,
     while FM.playing stays false, so nothing kept the prime off it: a prime that fired during Hear muted the element and back() then
     paused it, and Hear tapped while the prime's play() was settling was paused by back(). Either way Hear went silent with Stop still
     showing. Asked PER CLIP, never as auditioning() with no argument: that is true while ANY clip is heard (the refuter's warning),
     and back() standing down for another clip's Hear would leave this element playing, muted, for good, the one outcome this prime
     must never have. auditioning(layer) reads the module's own state and is called through its object, as everything else calls it. */
  function heardNow(m) {
    const A = FM.audioFxLive;
    if (!A || typeof A.auditioning !== 'function' || !FM.scene) return false;
    return (FM.scene.layers || []).some(function (l) { return !!l && FM.media.get(l.id) === m && A.auditioning(l); });
  }

  function primeIfStillCold(m) {
    const el = m.el;
    if (!el || el._fmPrimed || el._fmPrimeT || typeof el.play !== 'function') return;
    el._fmPrimeT = setTimeout(function () {
      el._fmPrimeT = 0;
      /* #202 S2 (the refuter's version of the review's fix). The timer used to give up on an element still SEEKING, and the guard in
         FM.seekVideosToTime never re-arms one that is seeking (a re-seek would cancel its own decode), so a seek that never completes,
         one of the two likely shapes of a WebKit seek on a clip it holds at metadata, disarmed the prime for good in exactly the case
         it exists for. Dropping the bail outright would also prime every first seek that is merely slower than 700 ms (a 4K clip, a
         hot laptop mid-suite), so a seeking element gets ONE more wait and is then primed anyway, if it still has no frame: a stuck
         seek at about 1.4 s, an ordinary slow one never. The flag lives for that one re-arm only, read and cleared here, so a chain
         that ended for another reason (Play pressed during the second wait) cannot leave the next one without its extra wait. */
      const waited = !!el._fmPrimeWaited;
      el._fmPrimeWaited = false;
      if (m.el !== el || el._fmPrimed) return;
      if (FM.playing || FM._exporting || (FM.seekBusy && FM.seekBusy(m))) return;
      if (!el.paused || heardNow(m)) return;   // #202 S3: something else is playing it (Hear, or anything), or Hear has this clip
      if (!FM.scene || !(FM.scene.layers || []).some(function (l) { return FM.media.get(l.id) === m; })) return;
      if (!(el.readyState < 2)) return;   // it loaded on the seek: nothing to prime
      if (el.seeking && !waited) { el._fmPrimeWaited = true; primeIfStillCold(m); return; }   // #202 S2: one more wait, then prime
      el._fmPrimed = true;
      try { el.addEventListener('emptied', function () { el._fmPrimed = false; }, { once: true }); } catch (e) {}
      const wasMuted = el.muted, wasVol = el.volume;
      try { el.muted = true; } catch (e) {}
      const back = function () {
        /* He pressed Play meanwhile (the transport owns the element now), or Hear started on THIS clip while play() settled (#202 S3:
           Hear unmuted it and is playing it, and its stopAudition puts muted, time and volume back). Another clip's Hear is no reason. */
        if (FM.playing || heardNow(m)) return;
        try { el.pause(); } catch (e) {}
        try { el.muted = wasMuted; } catch (e) {}
        try { el.volume = wasVol; } catch (e) {}
        if (FM._exporting || (FM.seekBusy && FM.seekBusy(m))) return;
        const t = FM.playheadSeekTarget(m);   // #202 S1: the playhead's frame NOW, not the one it was armed with
        if (t != null) { try { el.currentTime = t; } catch (e) {} }
      };
      let p = null;
      try { p = el.play(); } catch (e) { p = null; }
      if (p && typeof p.then === 'function') p.then(back, back); else back();
    }, PRIME_AFTER_MS);
  }
  FM._primeAfterMs = PRIME_AFTER_MS;   // suite seam (#202)

  /* `opts.exact` (queue 690, fifth hunt) is for the ONE caller whose element can sit anywhere inside a frame:
     FM.pause, stopping a clip that was PLAYING. Every other caller moves between frames on the grid, where
     the half-frame guard below is exact; a playing element stops wherever its own clock was, so an element
     10 ms short of the target would pass that guard while still showing the frame before it. */
  FM.seekVideosToTime = function (opts) {
    const exact = !!(opts && opts.exact), at = FM.playing ? FM.time : restingFrame(FM.time);
    FM.scene.layers.forEach(layer => {
      if (layer.type !== 'video') return;
      const m = FM.media.get(layer.id);
      /* `m.el`, NOT JUST `m`. A record can outlive its element — js/media.js's release() drops the
         element while another layer still shares the record, and an import has a record before it has
         a decoded video — and `m.el.currentTime` below then throws. It threw INSIDE a forEach, so it
         did not just skip one layer: it took the whole seek pass down and the `render()` after it never
         ran, freezing the canvas. Found when queue 303 turned the effects sheet's 24fps preview loop on
         at desktop widths and every setTime went through here; the same crash was reachable before that
         and stopPreview already carries a comment about it happening. */
      if (!m || !m.el) return;
      if (FM.seekBusy && FM.seekBusy(m)) return;   // a frame-cache build owns this element's seeks (see FM.seekBusy)
      const local = FM.layerLocalTime(layer, at);
      if (local == null) return;
      if (layer.reversed && FM.frameCacheHas(m.frameCache, local)) return; // the cache renders this synchronously (#1234: if it was made for this moment)
      /* INSIDE THE FRAME, NOT ONTO ITS EDGE (queue 690, fifth hunt). HUNT-d gave the export and the frame
       * cache FM.frameSeekTarget (js/frames.js) because a seek to exactly k/30 is held as one microsecond
       * BEFORE frame k starts, so the element shows frame k-1 at every k whose start rounds up — 2, 5, 8 …
       * This seek, which every paused frame he looks at goes through (the . and , keys, a timeline scrub,
       * every parked playhead), was never changed: stepping with . read 0,1,1,3,4,4,6,7,7 …, frames 2, 5,
       * 8 … never appeared and the one before each showed twice, and the frame he parked on and cut at
       * was not the frame that exports there. Same target as the export now, so the two agree. */
      const target = seekTargetFor(m, local);   // the one expression FM.playheadSeekTarget shares (#202 S1)
      /* DON'T RE-SEEK TO WHERE WE ALREADY ARE (queue 125). This write was unconditional, and writing
       * currentTime restarts the element's seek algorithm — which means CANCELLING a decode that was
       * already in flight. It matters because scrubTime snaps to the frame grid first, so a slow
       * finger produces many animation frames that all resolve to the SAME time, and every one of them
       * re-issued an identical seek. The decoder was therefore being interrupted and restarted for a
       * frame it was already fetching, over and over, for no picture change at all: a no-op seek emits
       * no 'seeked' either (js/media.js:125), so it does not even repaint.
       * The exporter has had exactly this guard since #15 (js/exporter.js) — the preview never did.
       * Half a frame at 30fps, so a genuine step to the next frame always passes. */
      const cur = m.el.currentTime || 0;
      /* …UNLESS NOTHING HAS EVER ASKED THIS ELEMENT FOR A FRAME (#202, the 22 Oct hunt's refuter, H1). A clip lands at local 0 and
         its element sits at 0, so the guard skipped the one seek that would load it: readyState 1, the compositor draws nothing, the
         filmstrip gives up at 3 s and the 15 s toast blames a good file. The exporter's guard (js/exporter.js seekVideo) already
         requires a frame. A seek in flight is left alone (re-seeking would cancel its own decode), and `undefined < 2` is false, so a
         stand-in with no readyState still counts as warm. */
      const noFrame = m.el.readyState < 2 && !m.el.seeking;
      if (!noFrame && Math.abs(cur - target) < (exact ? 0.001 : (0.5 / (FM.scene.project.fps || 30)))) return;
      try { m.el.currentTime = target; } catch (e) {}
      if (noFrame) primeIfStillCold(m);   // #202: …and if a seek does not load it, one muted play() will
    });
    /* Simple 2.7 (#1122, DESIGN §12.1): …and the picture of a clip in a transition, outside its own window. The exporter reads the same
       list (FM.transitionSeeks, js/spine.js), so the two cannot disagree. It is [] on every project without a transition. */
    if (FM.transitionSeeks) FM.transitionSeeks(FM.scene, FM.time).forEach(s => {
      const m = FM.media.get(s.layer.id);
      if (!m || !m.el || (FM.seekBusy && FM.seekBusy(m))) return;
      const target = FM.frameSeekTarget ? FM.frameSeekTarget(s.local, m.duration) : Math.min(Math.max(s.local, 0), Math.max(0, (m.duration || 0) - 0.001));
      if (Math.abs((m.el.currentTime || 0) - target) < (exact ? 0.001 : (0.5 / (FM.scene.project.fps || 30)))) return;
      try { m.el.pause(); m.el.muted = true; m.el.currentTime = target; } catch (e) {}
    });
  };

  // Small status toast. AUTO-HIDES by default (omitting ms used to mean sticky — which left every
  // duration-less caller, e.g. "Grouped 3 layers", on screen forever). Pass ms=0 for a sticky
  // progress toast paired with FM.hideToast(). The seq guard stops an old timer from hiding a newer toast.
  let toastSeq = 0;
  /* ---------- "you are looking at an old build, and here is why" (queue 306) --------------------
   * His report, for weeks: *"an older version of our project shows up when you refresh"*, *"The glitch
   * that shows the old version of FreeMotion that has a more [the reference app] look STILL shows up when I
   * press refresh… it's such a big issue, PLEASE"*. It has never been reproduced on this machine, and
   * the one path that fits the WHOLE description is the service worker answering a failed navigation
   * from cache: the stale index.html names old `?v=` script urls, which the worker then serves
   * cache-first, so you get a complete older build rather than a slightly-off page.
   *
   * The reason it has survived this long is that it is SILENT. So sw.js now leaves a note when it does
   * it, and this reads the note. One look at his own phone then settles what no amount of guessing here
   * has: if this message appears, that was the cause; if the glitch happens and this never appears, the
   * service worker is exonerated and the search moves on. Either answer is worth more than another
   * theory.
   *
   * Split from the reading so the wording is testable without a live service worker — installing one in
   * the suite is exactly the thing the last two sessions could not get to work, and a warning nobody
   * can test is a warning that will be broken on the day it is needed. `null` in, `null` out: no note,
   * no message, and the caller does nothing.
   */
  /* ⚠️ queue 690 (HUNT-d): THE NOTE SAYS THE WORKER ANSWERED FROM ITS COPY — NOT THAT THE COPY IS OLD.
   * sw.js leaves it on every navigation it could not fetch, and a launch with NO SIGNAL is exactly that: a train,
   * or Wi-Fi that does not reach the internet (navigator.onLine still true). The copy it serves is the last good
   * load, which is nearly always the build he is running — so every offline launch said "that is why it looks old.
   * Tap the version chip", about a build that was not old, and sent him to the one tap that deletes the offline
   * copy (the chip, index.html — it now refuses to with no signal as well). It also meant the #306 diagnostic
   * ("if this message appears, that was the cause") fired on every offline launch and blamed the worker falsely.
   * Only the network can say whether the copy is old, so the network is ASKED before anything is said:
   *   `net` absent        — the caller could not ask (the unit test): the #306 wording, as before.
   *   `net.latest` null   — still no signal: say THAT, and nothing about old builds or the chip.
   *   `net.latest` = ver  — the network is back and this IS the latest build: nothing is old, say nothing.
   *   another version     — the network names a different build: the copy really is old, and the chip fixes it.
   *   '' (a page naming no build) — it cannot be told, and "old" is never said without knowing: nothing. */
  FM.staleShellNotice = function (ver, net) {
    if (!ver) return null;
    const which = (/^v\d/.test(ver)) ? ver : 'an older build';
    if (net && net.latest === null) {
      return 'No signal. FreeMotion opened from its offline copy' + (/^v\d/.test(ver) ? ' (' + ver + ')' : '') +
             '. Everything still saves on this phone.';
    }
    if (net && !(/^v\d/.test(net.latest || '') && net.latest !== ver)) return null;
    return 'Your connection dropped on refresh, so FreeMotion loaded ' + which +
           ' from its offline copy. That is why it looks old. Tap the version chip to get the latest.';
  };
  /* Which build the server has NOW: its version label ('v17.01'), '' when it answered with a page that names none (or an error),
     or null when it cannot be reached at all — no signal, a network that goes nowhere, or no answer in 8 s (one bar
     can leave a request hanging far longer than anyone waits on a toast). `no-store` because GitHub Pages lets the
     browser keep index.html for ten minutes (the #306 note in sw.js), and a cached copy would answer for a server
     that is not there. Not a navigation and carries no `?v=`, so sw.js hands it straight to the network. */
  FM.latestBuild = function () {
    if (navigator.onLine === false) return Promise.resolve(null);
    const url = location.href.split('?')[0].split('#')[0];
    return new Promise(res => {
      const ctl = window.AbortController ? new AbortController() : null;
      const t = setTimeout(() => { try { if (ctl) ctl.abort(); } catch (_) {} res(null); }, 8000);
      const done = v => { clearTimeout(t); res(v); };
      try {
        fetch(url, ctl ? { cache: 'no-store', signal: ctl.signal } : { cache: 'no-store' })
          .then(r => (r && r.ok ? r.text().then(html => { const m = html.match(/>\s*(v\d+\.\d+)\s*<\/span>/); done(m ? m[1] : ''); }) : done('')))   // an error page is an answer: reachable, naming no build
          .catch(() => done(null));
      } catch (_) { done(null); }
    });
  };
  FM.checkStaleShell = function () {
    if (!window.caches || !navigator.serviceWorker) return Promise.resolve(null);
    return caches.open('freemotion-v1')
      .then(c => c.match('served-stale-shell').then(r => r ? r.text().then(t => ({ c: c, v: t })) : null))
      .then(hit => {
        if (!hit) return null;
        // Clear it first: the note describes THIS load, and one left behind would cry wolf on the next.
        try { hit.c.delete('served-stale-shell'); } catch (_) {}
        // queue 690 (HUNT-d): ask the network before calling the copy old — see staleShellNotice.
        return FM.latestBuild().then(latest => {
          const msg = FM.staleShellNotice(hit.v, { latest: latest });
          if (msg && FM.toast) FM.toast(msg, 9000);
          return msg;
        });
      })
      .catch(() => null);
  };

  /* #1380 (3), his words: "Export number boxes don't snap … Canvas Custom 1x50000 shows but applies 16x7680". A NUMBER BOX SAYS WHAT WILL BE MADE:
     his own while he types in it, and when he leaves it or presses Enter, the number that will be used. `says` reads it exactly as the button that uses
     it does. For Canvas settings and New project; the Export card does its own (js/export-card.js settleSize), where a GIF ties its two sides together. */
  FM.boxSays = function (box, says) {
    if (!box) return;
    const put = () => { const s = String(says()); if (box.value !== s) box.value = s; };
    box.addEventListener('change', put);
    box.addEventListener('blur', put);
    box.addEventListener('keydown', e => { if (e.key === 'Enter') put(); });
  };

  // One modal session owns focus and restores the exact inert attributes it found on the way in.
  let modalSession = null;
  FM.modalFocus = function (dialog, opener) {
    if (opener === null) {
      if (modalSession && modalSession.dialog === dialog) modalSession.close();
      return;
    }
    if (modalSession && modalSession.dialog === dialog && !dialog.classList.contains('hidden')) return;
    if (modalSession) modalSession.close();
    const back = opener || document.activeElement, saved = [];
    /* #983: EVERY LIFTED BUTTON STAYS LIVE, not only an opener that is one. On a PC the Canvas pair hangs off the cog whichever door
       opened it (the people chip, LIVE, a box-less person+), and a pair a phone opened is hung there again when the window widens —
       after this ran. An inert cog drops out of hit testing, so it sat under the blur and its second click (#944) never landed. */
    let lifted = [];
    const isolate = () => {
      const live = new Set();
      lifted = Array.from(document.querySelectorAll('.pop-src'));
      [dialog].concat(lifted).forEach(n => {   // an opener that is lifted is in `lifted`
        for (; n && n !== document.body; n = n.parentElement) live.add(n);
      });
      live.forEach(branch => {
        Array.from(branch.parentElement.children).forEach(n => {
          // These body-level surfaces belong to controls inside the dialog too.
          if (live.has(n) || ['toast', 'fm-ask', 'ctx-menu'].indexOf(n.id) >= 0 || n.matches('[role=status],[role=alert],[aria-live]:not([aria-live=off])') || saved.some(s => s[0] === n)) return;
          /* #1255 clause 4, his words: "some fade overlapping the buttons is still there". The top-edge tabs (index.html edge-css)
             are what iOS reads the strip under the clock from, and an inert box drops out of the hit test that reads it, so under
             this dialog the dimmed tab was never found and the undimmed colour faded down over it. They take no touch and no
             focus (pointer-events none, aria-hidden), so leaving them out of the isolation changes nothing else. */
          if (n.classList.contains('fm-edge')) return;
          saved.push([n, n.getAttribute('inert')]);
          n.inert = true;
        });
      });
    };
    const restore = () => {
      saved.forEach(([n, value]) => { if (n.inert) { if (value === null) n.removeAttribute('inert'); else n.setAttribute('inert', value); } });
      saved.length = 0;
    };
    isolate();
    // …and taken again when a button is lifted or let down while the dialog is open
    const lifts = new MutationObserver(() => {
      const now = Array.from(document.querySelectorAll('.pop-src'));
      if (now.length === lifted.length && now.every((n, i) => n === lifted[i])) return;
      restore(); isolate();
    });
    const shown = id => { const n = document.getElementById(id); return n && !n.classList.contains('hidden') ? n : null; };
    const controls = () => [dialog, shown('ctx-menu')].filter(Boolean).reduce((all, scope) => all.concat(Array.from(scope.querySelectorAll('button, input, select, textarea, a[href], [tabindex]'))), []).filter(n =>
      !n.disabled && n.tabIndex >= 0 && !n.closest('[inert]') && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
    const focusFirst = () => {
      if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
      dialog.focus({ preventScroll: true });
    };
    const trap = e => {
      if (e.key !== 'Tab' || shown('fm-ask')) return;
      const active = document.activeElement, menu = shown('ctx-menu');
      if (active !== document.body && !dialog.contains(active) && !(menu && menu.contains(active))) return;
      const list = controls(), at = list.indexOf(document.activeElement);
      if (!list.length) { e.preventDefault(); return; }
      if (at < 0 || (e.shiftKey ? at === 0 : at === list.length - 1)) {
        e.preventDefault(); list[e.shiftKey ? list.length - 1 : 0].focus({ preventScroll: true });
      }
    };
    const watch = new MutationObserver(() => { if (dialog.classList.contains('hidden')) close(); });
    function close() {
      watch.disconnect(); lifts.disconnect();
      document.removeEventListener('keydown', trap, true);
      restore();
      modalSession = null;
      if (back && back.isConnected && back.getClientRects().length && !back.closest('[inert]')) back.focus({ preventScroll: true });
    }
    modalSession = { dialog, close, back };
    watch.observe(dialog, { attributes: true, attributeFilter: ['class'] });
    lifts.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('keydown', trap, true);
    focusFirst();
  };
  FM.modalFocus.held = () => modalSession && { dialog: modalSession.dialog, back: modalSession.back };   // the dialog that has the keyboard, for a card that comes up over it and gives it back

  let toastFrame = 0, toastSpoken = '', toastSpokenAt = 0;
  /* The optional THIRD argument makes a toast tappable. Added for the "playback is struggling"
   * offer (queue 95/125/202): the app knows the moment it is failing, and that is the only moment
   * asking him to measure is any use — a minute later he has moved on. Strictly additive, because
   * 244 call sites pass two arguments and none of them may change behaviour. */
  /* #1233: neither store takes the project (js/storage.js saveAlarm): this stays over the picture until one does. A tap saves the project to a
     file, the one way out that needs neither of them. */
  FM.saveAlarm = function (on) {
    const was = document.getElementById('save-alarm'), stage = document.getElementById('stage');
    if (!on) { if (was) was.remove(); return; }
    if (was || !stage) return;
    const b = document.createElement('button');
    b.id = 'save-alarm'; b.type = 'button'; b.textContent = 'Not being saved. Tap to save a file';
    b.addEventListener('pointerdown', e => e.stopPropagation());   // a press on it is not a press on the picture
    b.addEventListener('click', e => { e.stopPropagation(); if (FM.storage && FM.storage.exportProjectFile) FM.storage.exportProjectFile(null); });
    stage.appendChild(b);
  };
  FM.toast = function (msg, ms, onTap) {
    const t = document.getElementById('toast'); if (!t) return;
    const wasHidden = t.classList.contains('hidden'), now = performance.now();
    if (FM.lineInto) FM.lineInto(t, msg); else t.textContent = msg;   // #1255: a line may name the cog by its drawing (FM.IC.cog, js/drawn-x.js); any other line is set as text, as before
    const sr = document.getElementById('toast-sr'), text = FM.lineWords ? FM.lineWords(String(msg)) : String(msg);
    // Only a progress relabel (the same words, new numbers) waits a second; any other line is spoken at once.
    const relabel = text.replace(/\d+/g, '') === toastSpoken.replace(/\d+/g, '');
    if (sr && (wasHidden || !relabel || (text !== toastSpoken && now - toastSpokenAt >= 1000))) {
      toastSpoken = text; toastSpokenAt = now;
      cancelAnimationFrame(toastFrame); sr.textContent = '';
      toastFrame = requestAnimationFrame(() => { sr.textContent = FM.lineWords ? FM.lineWords(msg) : msg; });   // spoken in words: the cog is read as Settings
    }
    t.onclick = null; t.onkeydown = null; t.classList.remove('toast-tap'); t.removeAttribute('role'); t.removeAttribute('tabindex');
    if (typeof onTap === 'function') {
      t.classList.add('toast-tap');
      t.setAttribute('role', 'button'); t.setAttribute('tabindex', '0');
      const fire = function () { FM.hideToast(); try { onTap(); } catch (e) {} };
      t.onclick = fire;
      /* ⚠️ role="button" DOES NOT MAKE ENTER AND SPACE WORK (queue 496). Only a real <button> gets that
         for free; this is a div, so it announced itself as a button, accepted focus, and then did
         nothing at all when pressed. The offers it carries are the two most valuable taps in the app —
         "tap to measure what's slow" and "tap to fix the lag" — so on a keyboard or a switch they were
         simply unreachable. Space is prevented as well as handled, or the page scrolls underneath. */
      t.onkeydown = function (e) {
        const k = e.key;
        if (k === 'Enter' || k === ' ' || k === 'Spacebar') { e.preventDefault(); fire(); }
        else if (k === 'Escape' || k === 'Esc') { e.preventDefault(); FM.hideToast(); }
      };
    }
    /* IT RISES IN (#912 clause 4), but only when it was NOT already up. A toast relabelled while showing
       ('Preparing frames… 45%', 'Tracking… 12%' — many times a second) must not replay, or it would sit
       permanently mid-fade. The class comes off again once it has landed, so a resting toast declares no
       animation at all — exactly as it did before (the push's "does anything lifted travel?" sweep reads
       animation-name, and a toast that has arrived must not look like one that is moving). */
    if (t.classList.contains('hidden')) {
      if (!t._fmToastIn) {
        t._fmToastIn = true;
        const landed = function (e) { if (e.target === t) t.classList.remove('toast-in'); };
        t.addEventListener('animationend', landed);
        t.addEventListener('animationcancel', landed);
      }
      t.classList.add('toast-in');
    }
    t.classList.remove('hidden');
    const my = ++toastSeq;
    if (ms === undefined) ms = 2200;
    /* …and it must not vanish out from under someone who is on their way to pressing it. Nine seconds
       is generous for a tap and short for a switch device, so while the toast HAS FOCUS the countdown
       waits. Escape (above) and Tab are the ways out. */
    if (ms) {
      const expire = function () {
        if (my !== toastSeq) return;
        if (t.getAttribute('role') === 'button' && document.activeElement === t) { setTimeout(expire, 1000); return; }
        FM.hideToast();
      };
      setTimeout(expire, ms);
    }
  };
  /* ═══ A SENTENCE FOR HIM, THE DETAIL FOR ME (queue 674) ═══════════════════════════════════════
   * The QA pass put it well: the SPECIFIC messages in this file are genuinely good, and the catch-alls
   * undo them. Until today a failed export on his phone read **"Export failed: blit is not defined"** —
   * a variable name, on a phone, with no way to copy it and nothing he could do about it.
   * Two things are needed and they pull in opposite directions: he needs a sentence that tells him what
   * to try, and I need the technical detail or the next report is "it just didn't work" again. So the
   * sentence goes on screen and the detail goes where the other two reports already live — Settings,
   * with a Copy button — which is a habit he already has rather than a new one.
   * Written on EVERY failure, including ones that alert something specific, because the useful half of
   * a report is the stack and the device, and those never reached him at all before. */
  /* `slot` (queue 921 S0 review): which localStorage key the report lands in, default the one Settings
     reads. There is exactly ONE 'fm.lastError' and it is what he is told to Copy and send, so a report
     that is diagnostic-for-me rather than a failure-he-saw must not be allowed to land on top of it —
     see the job watchdog below, which writes to its own slot for precisely that reason. */
  FM.reportError = function (where, err, human, slot) {
    try {
      const e = err || {};
      const rep = [
        'FreeMotion error report',
        'when       ' + new Date().toISOString(),
        'while      ' + where,
        'message    ' + (e.message || String(e)),
        'name       ' + (e.name || '-'),
        'device     ' + (navigator.userAgent || '').slice(0, 140),
        'app        ' + ((document.querySelector('#ver, .ver, #ver-m') || {}).textContent || '').trim(),
        '',
        (e.stack || '(no stack)'),
      ].join('\n');
      localStorage.setItem(slot || 'fm.lastError', rep);
    } catch (_) {}
    try { console.error(where, err); } catch (_) {}
    if (human) alert(human + '\n\nIf this keeps happening: Settings \u2192 “Last error” \u2192 Copy, and send it to me.');
  };

  /* THE GLOBAL HANDLER THAT THE #674 ENTRY SAID "ALREADY POINTS AT SETTINGS → LAST ERROR" (queue 674, 5 Sep). It did not exist:
     no window.onerror, no unhandledrejection listener anywhere, and FM.reportError had exactly three callers (import, export,
     sample clip). An uncaught error anywhere else vanished into the console he cannot see. Both are saved now — silently,
     no alert — so "Settings → Last error → Copy" is true for every uncaught error, not three. Throttled: one storm of
     rAF errors must not rewrite the report sixty times a second and hide the first one. */
  (function () {
    let last = 0;
    function save(where, err) {
      const now = Date.now(); if (now - last < 2000) return; last = now;
      try { FM.reportError(where, err || new Error('(no error object)')); } catch (_) {}
    }
    window.addEventListener('error', function (e) {
      if (e && e.target && e.target !== window && !(e.error)) return;   // a resource (img/script/video) load error, not a script error — those have their own reports
      if (e && !e.error && /^ResizeObserver loop /.test(e.message || '')) return;   // the browser's own note that a box is measured again in the next frame: nothing went wrong, and it stood where his last real error should
      save('an uncaught error at ' + ((e && e.filename) || '?').replace(/^.*\//, '') + ':' + ((e && e.lineno) || '?'), (e && e.error) || new Error((e && e.message) || 'unknown'));
    });
    window.addEventListener('unhandledrejection', function (e) {
      const r = e && e.reason;
      save('an unhandled promise rejection', (r instanceof Error) ? r : new Error(String(r)));
    });
  })();

  /* ═══ "SOMETHING BIG IS HALF-DONE — DO NOT LOOK YET" (queue 921 S0, spec §8.9) ═════════════════════
   * A handful of actions rebuild the scene in several steps with awaits between them: duplicate, paste,
   * split, replace media, insert a template or an element, apply an AI turn. Between those steps the
   * document is genuinely inconsistent — splitLayer has written half a clip and not yet the other half,
   * paste has layers in the array whose media is still loading — and every one of those windows is real
   * today; they are simply invisible, because only this page ever looks.
   * A collab session looks constantly. A diff taken mid-paste sends layers nobody else can resolve, and
   * a remote edit applied mid-split lands in a document that is about to be overwritten by the second
   * half. So the jobs say when they are in flight and collab stands down (`FM.jobDepth() > 0`).
   * A COUNTER, not a flag, for the reason queue 826 spells out about muting: two of these can overlap
   * (duplicateSelection calls duplicateLayer), and an unbalanced flag can be lost forever, whereas an
   * unbalanced counter can only ever end stuck ON — which the watchdog below reports and clears.
   * Solo behaviour is untouched: with no session running, nothing reads the number. */
  let _jobWatch = 0;
  const _jobOpen = [];   // the depth IS this array's length — see jobEnd for why there is no second counter
  FM.JOB_WATCHDOG_MS = 20000;   // …and the suite can shorten it, because a 20s test is not a test
  /* ⚠️ THE WATCHDOG MEASURES SILENCE, NOT THE LENGTH OF THE BATCH (queue 921 S0, review fix)
   * The first version armed ONE timer at the outermost jobBegin and cleared it only at depth 0, so a
   * whole nested batch shared a single 20-second budget. duplicateSelection is exactly that shape — one
   * bracket held open while it awaits duplicateLayer, and a media reload, once per selected layer — and
   * FM.loadVideoFile's own patience for ONE file is 20000ms (js/media.js). So eight video layers and a
   * tap on Duplicate tripped a watchdog meant for a job that had HUNG, on a duplicate that was working
   * perfectly, and the force-clear then announced "idle" in the middle of it.
   * The clock now restarts on every begin and every end: while jobs keep opening and closing the batch
   * is visibly making progress, and only real silence — nothing started and nothing finished for the
   * whole budget — force-clears. */
  function jobRearm() {
    if (_jobWatch) { clearTimeout(_jobWatch); _jobWatch = 0; }
    if (_jobOpen.length) _jobWatch = setTimeout(jobWatchdogFired, FM.JOB_WATCHDOG_MS);
  }
  function jobWatchdogFired() {
    _jobWatch = 0;
    const now = performance.now(), stuck = [];
    // Only the entries whose OWN age has run out, and what is left stays open: clearing a live job's
    // bracket because a sibling hung is the same half-state this counter exists to hide, reported as idle.
    for (let i = _jobOpen.length - 1; i >= 0; i--) {
      if (now - _jobOpen[i].at >= FM.JOB_WATCHDOG_MS) stuck.unshift(_jobOpen.splice(i, 1)[0]);
    }
    jobRearm();
    if (!stuck.length) return;
    /* Its OWN slot, never 'fm.lastError' (review fix). That key holds the one report he is told to copy
       out of Settings and send, it is rendered only when it is non-empty, and this note is about an
       internal bracket rather than anything he saw go wrong — so writing it there both invented a
       failure on a healthy install and displaced a real report he was mid-way through sending. */
    try {
      FM.reportError('a background job did not finish within ' + FM.JOB_WATCHDOG_MS + 'ms and was force-cleared: ' +
        stuck.map(function (j) { return j.label + ' (' + Math.round(now - j.at) + 'ms)'; }).join(', '),
        new Error('job watchdog'), null, 'fm.lastJobWarning');
    } catch (e) {}
  }
  /* Returns a TOKEN, which jobEnd has to be handed back. Bare "close the newest one" is right only for
     strictly nested jobs, and two of these genuinely interleave — a split still awaiting its media write
     when a tap starts a paste — so the pop closed the wrong entry and the watchdog's report, which is its
     entire output, then named the wrong function and the wrong elapsed time. The token also means a job
     the watchdog has already force-cleared cannot come back later and close a LATER job's bracket. */
  FM.jobBegin = function (label) {
    const job = { label: label || 'job', at: performance.now() };
    _jobOpen.push(job);
    jobRearm();
    return job;
  };
  FM.jobEnd = function (job) {
    const i = job ? _jobOpen.lastIndexOf(job) : _jobOpen.length - 1;
    if (i < 0) return _jobOpen.length;   // already force-cleared, or never opened: decrementing here would close somebody else's bracket
    _jobOpen.splice(i, 1);
    jobRearm();
    return _jobOpen.length;
  };
  FM.jobDepth = function () { return _jobOpen.length; };
  /* Wrap a function so every exit — return, throw, or a returned promise settling — closes its job.
     Used at the definition site (`FM.x = FM.jobWrapped('x', async function … )`) so the body below it
     is untouched and this stays a seam rather than a re-indent of 500 lines. */
  FM.jobWrapped = function (label, fn) {
    return function () {
      const job = FM.jobBegin(label);   // the token travels with the call, so an overlapping job closes its OWN bracket
      let r;
      try { r = fn.apply(this, arguments); }
      catch (e) { FM.jobEnd(job); throw e; }
      if (r && typeof r.then === 'function') return r.then(v => { FM.jobEnd(job); return v; }, e => { FM.jobEnd(job); throw e; });
      FM.jobEnd(job);
      return r;
    };
  };

  FM.hideToast = function () {
    cancelAnimationFrame(toastFrame); toastFrame = 0;
    const sr = document.getElementById('toast-sr');
    if (sr) sr.textContent = '';
    const t = document.getElementById('toast');
    if (t) { t.classList.add('hidden'); t.onclick = null; t.onkeydown = null; t.classList.remove('toast-tap', 'toast-in'); }
  };

  // Benchmarks = timeline markers. Tap the timecode to drop one at the playhead (tap again to remove it).
  // The skip buttons jump between these (and the selected clip's edges).
  /* Exposed for the timeline's own "Add marker here" (context menu), which adds to the same array from
     another module and had the identical omission (queue 243). */
  FM.updateReadout = () => updateReadout();
  /* `at` (queue 690): the moment to mark, when that is not the playhead NOW — the head's tap passes the time
     the finger touched down while the song plays, because the click that calls this fires on the lift, a tap's
     length later. Only a number counts, so a stray event object passed by a listener can never become a time. */
  FM.toggleMarkerAtPlayhead = function (at) {
    const P = FM.scene.project; if (!P.markers) P.markers = [];
    const t = (typeof at === 'number' && isFinite(at)) ? at : FM.time;
    // "already here?" = SAME FRAME only (was 0.12s ≈ 3-4 frames — adding a benchmark on the very
    // next frame used to delete the previous one instead)
    const near = P.markers.find(m => !m.thumb && Math.abs(m.t - t) < 0.5 / (P.fps || 30));   // never let a benchmark tap eat the thumbnail-frame marker (they can share a frame)
    if (near) { P.markers = P.markers.filter(m => m !== near); if (FM.toast) FM.toast('Benchmark removed', 1000); }
    else { P.markers.push({ t: FM.snapFrame(t), label: 'Benchmark' }); if (FM.toast) FM.toast('Benchmark added', 1000); }   // markers live on exact frames
    if (FM.timeline) FM.timeline.rebuild();
    /* RE-DERIVE THE CHIP (queue 243). Ezra: "when you add a benchmark it doesnt show up as yellow,
     * youve made it so if you add a bench mark, go away from it then go back itll show the timer as
     * yellow but it should also show up straight away."
     * He read the behaviour exactly right. `on-mark` is decided inside updateReadout, which runs on
     * TIME changes — and adding a benchmark does not change the time, it changes the markers. So the
     * state was correct and simply never recomputed: you were already standing on the thing that should
     * have lit, and scrubbing away and back was the only way to make the app look again.
     * Marker changes are a second input to that class, so they have to poke it too. */
    updateReadout();
    if (FM.history) FM.history.commit();
  };

  // Hold the timecode → pin the CURRENT frame as the project's card thumbnail (captured now, while the
  // video is correctly seeked here), and drop a distinct smaller "thumbnail" marker. Persisted + pinned
  // so the periodic autosave thumbnail no longer overwrites it with a random frame.
  FM.setThumbnailFrame = function () {
    if (FM.playing) FM.pause();
    if (!FM.projects || !FM.projects.pinThumbnail) { if (FM.toast) FM.toast('Thumbnail not available here'); return; }
    const P = FM.scene.project; if (!P.markers) P.markers = [];
    const t = FM.snapFrame(FM.time);
    // Hold again ON the already-pinned frame → UNPIN (back to the automatic thumbnail).
    const existing = P.markers.find(m => m.thumb);
    if (existing && Math.abs(existing.t - t) < 0.5 / (P.fps || 30)) {
      P.markers = P.markers.filter(m => !m.thumb);
      P.thumbPinned = false;
      if (FM.projects.touchCurrent) FM.projects.touchCurrent(true);   // regenerate an auto thumbnail now
      if (FM.timeline) FM.timeline.rebuild();
      if (FM.history) FM.history.commit();
      if (FM.toast) FM.toast('Thumbnail unpinned, back to automatic', 1500);
      return;
    }
    if (!FM.projects.pinThumbnail()) { if (FM.toast) FM.toast('Could not capture this frame'); return; }
    P.markers = P.markers.filter(m => !m.thumb);   // only one thumbnail marker at a time
    P.markers.push({ t: t, label: 'Thumbnail', thumb: true });
    updateReadout();   // same reason as the benchmark toggle above (queue 243)
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
    if (FM.toast) FM.toast('★ This frame is now the project thumbnail', 1600);
  };

  // Ordered snap points the skip buttons step between: project start/end, every benchmark, and — when a
  // layer is selected — that clip's start & end edges. (So skip-left from past a clip lands on its right
  // edge; skip-right from before it lands on its start.)
  FM.timelineSnapPoints = function () {
    const P = FM.scene.project;
    const pts = [0, P.duration];
    (P.markers || []).forEach(m => { if (!m.thumb && m.t >= 0 && m.t <= P.duration) pts.push(m.t); });   // the thumbnail-frame pin is not a benchmark — skip buttons never land on it
    const sel = FM.scene.selectedId ? FM.layerById(FM.scene, FM.scene.selectedId) : null;
    if (sel) {
      pts.push(Math.max(0, sel.start)); pts.push(Math.min(P.duration, sel.start + sel.duration));
      // Playhead ON the selected clip → its KEYFRAMES join the skip stops (off the clip they don't).
      // …but only the ones you are ACTUALLY EDITING. Ezra: "make sure when you press the jump buttons,
      // they don't jump to key frames that you aren't currently editing." This used to take every
      // animated property on the layer, so a clip with position, scale, opacity and three effect
      // params turned the skip buttons into a crawl through diamonds you had no reason to visit.
      // FM.kfFocusProps is the same answer the TIMELINE already uses to decide which diamonds are
      // solid and draggable versus hollow and inert (js/timeline.js) — reusing it means the buttons
      // stop exactly where the live diamonds are, and a keyframe you cannot grab is never a stop.
      // null means nothing is armed, and that deliberately contributes NO keyframes: the clip edges,
      // benchmarks and project start/end still make the buttons useful with nothing focused.
      if (FM.time >= sel.start - 1e-6 && FM.time <= sel.start + sel.duration + 1e-6 && FM.animatedProps) {
        const focus = FM.kfFocusProps ? FM.kfFocusProps(sel) : null;
        if (focus && focus.length) {
          FM.animatedProps(sel).forEach(pr => {
            if (focus.indexOf(pr) < 0) return;
            pr.kf.forEach(k => { if (k.t >= 0 && k.t <= P.duration) pts.push(k.t); });
          });
        }
      }
    }
    return pts.sort((a, b) => a - b);
  };

  /* How many bytes of decoded frames we will hold, and at what resolution.
   * The old flat 384MB was written to stop a long reversed clip OOM-killing mobile Safari — but
   * 384MB of ImageBitmaps IS the thing that kills it. The two failure modes are not symmetric: a
   * budget that is too small only shortens the span that reverses smoothly, while one that is too
   * big loses the whole tab and the user's unsaved work. So phones get a fraction and desktops keep
   * exactly what they had.
   * navigator.deviceMemory is in GB and Chromium-only — Safari, the browser that actually does the
   * killing, never reports it — so fall back to the same fine-pointer test home.js uses for "this
   * machine has a keyboard". 48MB per GB puts an 8GB machine at the old 384MB and a 2GB phone at 96MB.
   * Export is unaffected: it passes no opts at all and gets full source resolution. */
  FM.frameCacheLimits = function () {
    const gb = navigator.deviceMemory;                       // 0.25 … 8, Chromium only
    const fine = !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    let mb = gb ? Math.max(64, Math.min(384, Math.round(gb * 48))) : (fine ? 384 : 128);
    // A touch OS reclaims memory from a background tab far more readily than a desktop one, and
    // deviceMemory reports the DEVICE CLASS rather than what is actually free — so a tablet that
    // reports 8GB still gets a mobile-sized ceiling instead of the desktop budget.
    if (!fine) mb = Math.min(mb, 160);
    // A phone's preview canvas is a few hundred device pixels wide, so 960 spends memory on detail it
    // cannot show. 640 buys ~2.25x more CACHED FRAMES for the same bytes, and the frame COUNT is what
    // decides how much of a reversed clip plays smoothly.
    const maxDim = (!fine || mb <= 160) ? 640 : 960;
    return { maxDim: maxDim, maxBytes: mb * 1024 * 1024 };
  };

  // Decode a clip's frames once so reverse / frame-blend slow-mo plays + scrubs smoothly.
  /* how (#1237, for FM.makeFrames below): quiet = in the background, no "Preparing frames…" unless he is waiting for it; stop = asked before each frame, yes
     gives the build up; finer (#1239) = the bytes to make it anew with, more frames than it has. */
  FM.ensureReverseCache = async function (layer, how) {
    if (!layer || layer.type !== 'video' || FM.noPicture(layer)) return;
    const m = FM.media.get(layer.id);
    if (!m || m.undecodable) return;   // …which would wait half a second for each frame, and the other clips for it
    how = how || {};
    /* #1234: the frames are made for the part of the file the clip shows (js/frames.js), so a clip pulled out past them since, slid along its file or made to run
       through more of it gets new ones here: FM.requestPlay asks before the picture moves, and until then such a moment is drawn from the clip itself. Only frames
       made here are ever let go of: an export's, or those a motion track is reading, are theirs. */
    const has = () => !!m.frameCache && (!m.frameCache.account || (!how.finer && FM.frameCacheServes(layer)));
    if (has()) return;
    const fps = FM.previewFrameFps(), read = FM.framesRead(m), unread = () => read && !FM.framesRead(m);   // #1239: un-reversed or deleted since, so nobody would draw from them
    // The sticky message is of the frames he waits for, hidden by the finally below. What is made in the background speaks only when that is this clip, and never takes it down (#1379).
    const say = words => { if (!how.quiet || _framesAsked.indexOf(m) >= 0) FM.toast(words, 0); };
    say('Preparing frames…');
    if (!how.quiet) _framesAsked.push(m);
    // Preview: downscale + byte-cap so a long reversed/slow clip can't OOM-kill mobile Safari.
    /* #860 hunt #6: the byte cap is this clip's SHARE of one total for every preview frame cache (FM.previewFrameShare, js/frames.js,
       which holds the rule). One clip alone still gets all of frameCacheLimits().maxBytes. _fcAsk tells who looks while this one is made
       how much it is about to spend. Inside the try, so a throw there cannot leave the sticky toast up. */
    try {
      await FM.frameTurn(async () => {
        try {
          const stop = () => unread() || !!(how.stop && how.stop());
          if (has() || m._released || FM.media.get(layer.id) !== m || stop()) return;   // …by now
          const lim = FM.frameCacheLimits();
          const opts = Object.assign({ maxDim: lim.maxDim, maxBytes: FM.previewFrameShare(m, lim, how.finer), account: true, spare: 1, fresh: !!how.finer, shouldAbort: stop }, FM.previewFramePart(m, layer));
          /* (review G3) …and reserves only what this clip can use: every frame of it at its cache size, the count FM.buildFrameCache takes. */
          const plan = FM.frameCachePlan(m, fps, opts), need = plan.per * Math.min(900, plan.full);
          if (plan.count < 2 && plan.full > 1) return;   // #1379: no room while a clip is tracked: from one frame the clip would stand still, so it is drawn from itself until then
          /* #1379: what it has goes now, and not when it was asked for: a set that was being made then has come in since, and the two would be held at once. Only a finer
             set goes on with what there is, unless that is of another size (a motion track's). */
          if (m.frameCache && !(how.finer && m.frameCache.w === plan.w)) FM.clearFrameCache(m);
          m._fcAsk = need > 0 ? Math.min(opts.maxBytes, need) : opts.maxBytes;
          await FM.buildFrameCache(m, fps, p => say('Preparing frames… ' + Math.round(p * 100) + '%'), opts);
        } finally { m._fcAsk = 0; if (!how.quiet) _framesAsked.splice(_framesAsked.indexOf(m), 1); }
      });
    } finally { if (!how.quiet) FM.hideToast(); }
    if (m.frameCache) m._fcDrawnAt = performance.now();   // a cache just built counts as just drawn, so the next ask cannot give it back
    if (unread()) FM.makeFramesSoon();   // #1239: the room it was to have is another's
    render();
  };

  /* MATCH GRADE MEASURES OTHER MOMENTS (#482 15.6). Hold at time and Smoothing read a clip at moments other than the one on
     screen, and a video's element only holds the one on screen — so the compositor asks for the clip's decoded frames, the
     same preview cache Reverse builds (ensureReverseCache: downscaled, byte-capped, its own "Preparing frames…" toast), and
     measures the frame on screen until they arrive. Asked once per clip per session; the export decodes its own copy first
     (exporter prepareCaches). */
  FM.wantFrameCache = function (layerId) {
    const L = FM.layerById ? FM.layerById(FM.scene, layerId) : null;
    if (L && L.type === 'video' && FM.ensureReverseCache) FM.ensureReverseCache(L).catch(function () {});
  };

  // Quantize to the project frame grid — EVERYTHING user-placed (playhead, keyframes, markers,
  // splits) lives on an exact frame. Playback itself stays smooth (tick bypasses setTime).
  FM.snapFrame = function (t) { const f = FM.scene.project.fps || 30; return Math.round(t * f) / f; };
  /* #1110: a time that is not a number leaves the playhead where it is: Math.max(0, Math.min(duration, NaN)) is NaN, and every render after it read that.
     Infinity is a number and goes to the end, as before */
  function finiteTime(t) {
    const n = typeof t === 'number' || (typeof t === 'string' && t.trim()) ? +t : NaN;   // an empty text, false and an empty list count as 0, and took it to the start
    return isNaN(n) ? (isFinite(FM.time) ? FM.time : 0) : n;
  }
  FM.setTime = function (t, noSnap) {
    t = finiteTime(t);
    if (!FM.playing && !noSnap) t = FM.snapFrame(t);   // momentum glide passes noSnap for a smooth ride; it snaps on settle
    FM.time = Math.max(0, Math.min(FM.scene.project.duration, t));
    if (!FM.playing) FM.seekVideosToTime();
    else clockAnchor(FM.time);                         // moving the playhead mid-play re-origins the clock, or the next tick would drag it straight back
    /* ⚠️ MEASURED, not just drawn (queue 125) — and this file has already learned this lesson once.
     * The note on the `seeked` listeners a thousand lines below says it outright: *"FM.requestRender
     * times the render and feeds noteMotion, while a bare render() is invisible to it — so roughly half
     * of a video scrub's real cost never reached the adaptive quality ladder at all."* That fix was
     * applied to four listeners. **This call site was missed, and it is not a quiet one:** the effects
     * browser previews a layer by calling `FM.setTime` on a `setInterval` at **24 a second**
     * (js/fx-browser.js), and `FM.scrubTime` above already routes through `requestRender` for exactly
     * this reason. So while the effects sheet is open — a full-comp preview, on a phone, with the
     * effect under consideration applied — every frame was invisible to the ladder, `_inMotion` never
     * latched, and the quality never dropped no matter how badly it was struggling.
     * ⚠️ It stays a SYNCHRONOUS render rather than becoming `requestRender()`. Eleven callers in this
     * file alone rely on the picture being on the canvas by the time setTime returns, and deferring it
     * to a rAF would change all of them to chase one measurement. Timing it costs nothing and changes
     * nothing. */
    _scrubHeld = false; _scrubLast = 0;   // #768 H7: a deliberate place ends a scrub, and this frame draws the onion-skin ghosts
    const _t0 = performance.now();
    render();
    noteMotion(performance.now() - _t0);
    FM.timeline.updatePlayhead();
    updateReadout();
  };
  // Scrub variant of setTime for high-frequency pointer drags (timeline grab-scrub, scroll-scrub,
  // momentum). A finger fires pointermove at 60–120Hz; setTime's synchronous render() + video seek
  // per event is the main scrub lag. Here the heavy work is COALESCED to ≤1 per animation frame:
  // requestRender() already de-dupes compositor renders, and the video seek is rAF-throttled. Both
  // read the LATEST FM.time when they fire, so the final frame is always correct. Playhead + readout
  // stay synchronous (cheap DOM) so the line tracks the finger. Same pattern as the inspector sliders.
  let videoSeekQueued = false;
  FM.scrubTime = function (t, noSnap) {
    t = finiteTime(t);
    if (!FM.playing && !noSnap) t = FM.snapFrame(t);
    FM.time = Math.max(0, Math.min(FM.scene.project.duration, t));
    /* #768 H7: the second step of a run (inside MOTION_GAP of the last) makes this a scrub, and onion skin holds its ghosts */
    if (!FM.playing) { const now = performance.now(); if (_scrubLast && now - _scrubLast <= MOTION_GAP) _scrubHeld = true; _scrubLast = now; }
    if (!FM.playing && !videoSeekQueued) {
      videoSeekQueued = true;
      requestAnimationFrame(() => { videoSeekQueued = false; if (!FM.playing) FM.seekVideosToTime(); });
    }
    if (FM.playing) clockAnchor(FM.time);              // same as setTime: a scrub during playback wins over the clock
    FM.requestRender();
    FM.timeline.updatePlayhead();
    updateReadout();
  };

  /* ---------- playback ---------- */

  /* ===== the transport clock =====================================================================
   * Playback used to advance the playhead by ACCUMULATING requestAnimationFrame deltas, which made
   * the main thread the transport clock. Sound does not run on the main thread: a <video> element's
   * audio and a Web Audio graph both play from their own threads and keep going while the
   * compositor is stuck on a heavy frame. So a slow render opened a gap between the playhead and
   * the sound, and the resync below closed that gap by ASSIGNING currentTime — a hard seek, which
   * on a playing element tears the waveform mid-slope and drops tens of ms of samples. The seek
   * then stalled the element, which guaranteed the next frame's gap was at least as big, which
   * fired another seek. Measured on a 24 s clip with a 300 ms busy-loop in the render path: 63
   * seeks in 63 frames, 45% of the timeline replaced by digital silence, 186 of 409 tone bursts
   * never emitted, 35+ hard discontinuities. Below ~150 ms of frame time the audio was perfect;
   * above it, roughly half of it disappeared. That cliff is the frame gap crossing the 0.15
   * threshold, not a tuning problem.
   *
   * So the clock is now READ, never accumulated, from whichever monotonic clock the sound is
   * actually played on:
   *   • AudioContext.currentTime when a context exists — it advances on the audio rendering thread
   *     and cannot be stalled by the main thread at all, and it is the clock audio-play.js already
   *     schedules reversed clips against.
   *   • performance.now() otherwise. We do NOT create a context just to read its clock: iOS caps
   *     live AudioContexts (~4) and audio-fx.js owns THE one, so a project with no effects and no
   *     reversed audio must not spend a slot just by pressing play (same line audioFxLive.resume()
   *     holds). Both clocks are continuous and can be evaluated at ANY instant, which is the part
   *     that matters — the playhead no longer only exists at frame boundaries.
   * ============================================================================================= */
  const CLK = { on: false, src: 'raf', t0: 0, a0: 0, w0: 0, rate: 1, wdA: 0, wdW: 0, bad: false };
  const CLK_WD_WIN = 0.35;   // watchdog window, seconds — see clockNow
  function wallNow() { return performance.now() / 1000; }
  function runningCtx() {
    const c = FM.audioCtxIfAny ? FM.audioCtxIfAny() : null;   // never CREATES one — see above
    return (c && c.state === 'running' && typeof c.currentTime === 'number') ? c : null;
  }
  // Anchor the clock at scene time t: play, every loop wrap, and anything that moves the playhead
  // or the preview rate underneath a running transport.
  function clockAnchor(t) {
    CLK.on = true;
    CLK.t0 = t;
    CLK.w0 = wallNow();
    CLK.rate = FM.previewRate || 1;
    const c = runningCtx();
    CLK.src = c ? 'audio' : 'raf';
    CLK.a0 = c ? c.currentTime : 0;
    CLK.wdA = 0; CLK.wdW = 0; CLK.bad = false;
    _lastDrawnFrame = -1;
  }
  // Move to the wall clock WITHOUT a jump — whatever the audio clock produced so far is kept — and
  // latch the context as unusable for the rest of this pass. Without the latch, clockAdopt below
  // takes the same dead context straight back on the next frame and the transport sawtooths between
  // the two clocks, advancing a few ms per watchdog cycle: measured, with a deliberately frozen
  // context, at 0.335 s of scene time in 1.6 s of playback. A fresh anchor (play, seek, loop wrap)
  // is what re-opens the question.
  function clockDemote(elapsed) {
    CLK.t0 = CLK.t0 + elapsed * CLK.rate;
    CLK.w0 = wallNow();
    CLK.src = 'raf';
    CLK.bad = true;
  }
  // A context that appears mid-play (an audio effect added, a reversed clip started) is adopted
  // at the CURRENT scene time, so upgrading the clock never shifts the playhead.
  function clockAdopt() {
    if (!CLK.on || CLK.src === 'audio' || CLK.bad) return;
    const c = runningCtx(); if (!c) return;
    CLK.t0 = FM.clockNow(); CLK.a0 = c.currentTime; CLK.w0 = wallNow(); CLK.src = 'audio';
  }
  // Scene time NOW — continuous, answered at the moment of the call rather than once per frame.
  FM.clockNow = function () {
    if (!CLK.on) return FM.time;
    const wall = wallNow() - CLK.w0;
    if (CLK.src === 'audio') {
      const c = runningCtx();
      if (c) {
        const a = c.currentTime - CLK.a0;
        // An interrupted context stops advancing (iOS phone call, a route change, a policy
        // suspend). Freezing the transport because the SPEAKER stopped would be worse than the bug
        // this replaces, so demote and carry on from exactly where the audio clock left off. The
        // comparison is against a TRAILING window, not against the whole pass: a stall two minutes
        // in has to be caught in a fraction of a second, not after it has swamped a two-minute
        // average. An audio clock that is alive tracks the wall clock to within crystal drift, so a
        // window that saw less than a quarter of the elapsed time is unambiguously stopped.
        if (wall - CLK.wdW > CLK_WD_WIN) {
          if (a - CLK.wdA < (wall - CLK.wdW) * 0.25) clockDemote(a);
          else { CLK.wdA = a; CLK.wdW = wall; return CLK.t0 + a * CLK.rate; }
        } else {
          return CLK.t0 + a * CLK.rate;
        }
      } else {
        clockDemote(wall);   // context closed, or never actually ran
      }
    }
    return CLK.t0 + (wallNow() - CLK.w0) * CLK.rate;
  };
  // Which clock the transport is on right now: 'audio', 'raf', or 'stopped'. Exposed for tests.
  FM.clockSource = function () { return CLK.on ? CLK.src : 'stopped'; };
  // Re-origin the running clock at the scene time it currently reads (setPreviewRate, which is
  // declared above this block, and anything else that changes the rate underneath playback).
  FM.reanchorClock = function () { if (CLK.on) clockAnchor(FM.clockNow()); };

  /* ===== keeping a free-running <video> element with the transport ===============================
   * A forward clip plays its own element audio, so the element and the transport are two clocks
   * that have to be held together. The old rule was "more than 150 ms apart → assign currentTime".
   * A hard seek is the one correction a listener can always hear, so it is now the LAST resort:
   *
   *   SYNC_DEAD 0.045 s  do nothing below this. An element's currentTime is quantised to its
   *     decoded frame — up to 41.7 ms at 24 fps — so a tighter band would chase quantisation noise
   *     and modulate the rate forever. It also sits under the ~100 ms at which A/V slip is noticed.
   *   SYNC_TRIM 0.10 / SYNC_TAU 1 s  the correction is a playbackRate trim of err/SYNC_TAU capped
   *     at ±10%: the element is asked to run slightly fast or slow and pull itself level over about
   *     a second. Nothing is cut, so there is nothing to hear but a brief, slight pitch shift.
   *   SYNC_HARD 0.35 s  above this a nudge is not a correction, it is a promise — at ±10% it needs
   *     3.5 s to close, and the picture would be visibly out of step for all of it. An error that
   *     large is not drift anyway (the element stalled on a decode, the playhead was moved, the
   *     clip was re-entered), so seek — but no more often than
   *   SEEK_MIN_GAP 400 ms, because the seek itself stalls the element for tens of ms and
   *     back-to-back seeks are precisely the storm being replaced. A suppressed seek still gets the
   *     full ±10% trim, so the element is always being pulled the right way.
   * ============================================================================================= */
  const SYNC_DEAD = 0.045, SYNC_TAU = 1.0, SYNC_TRIM = 0.10, SYNC_HARD = 0.35, SEEK_MIN_GAP = 400;
  /* Both added for queue 148 — see the long note at the sync call site for the measurement.
   * ERR_BIAS_ALPHA 0.01 is ~1.7s at 60fps: long enough that real drift (which accumulates) outruns
   * it and still gets corrected, short enough to learn a fresh output latency within a couple of
   * seconds of pressing play.
   * RATE_WRITE_GAP 250ms: a ±10% trim needs a full second to close 100ms of error, so four
   * re-decisions per second is already finer than the correction can act on. It was 55. */
  /* SYNC_WARMUP 0.25s of the element's OWN time before the latency estimate is seeded (queue 148).
   * An element that has just been told to play has not reached its steady output latency yet, and the
   * bias was seeded from the first sample regardless. Measured on a real import: the seed lands at
   * 48ms while the true settled latency is ~87ms, and the ~1.7s EMA only creeps to 51.6ms by 850ms —
   * so the controller sees a phantom ~37ms of error, decides the sound is running late, and leans on
   * the throttle. That is the "+9.6% over four audible steps at the start" this entry recorded as
   * noted-but-not-fixed: EVERY press of play began roughly a semitone sharp and slid back.
   * Measured settling from ~230ms, so a quarter-second of the element's own progress is the gate.
   * It is the element's clock, not the wall clock, deliberately: a stalled element must not warm up
   * on time it never played. */
  const SYNC_WARMUP = 0.25;
  const ERR_BIAS_ALPHA = 0.01, RATE_WRITE_GAP = 250;
  FM.syncTuning = { dead: SYNC_DEAD, tau: SYNC_TAU, trim: SYNC_TRIM, hard: SYNC_HARD, seekGapMs: SEEK_MIN_GAP, biasAlpha: ERR_BIAS_ALPHA, rateWriteGapMs: RATE_WRITE_GAP };
  // The whole decision, as a pure function, so it can be tested without a media element:
  //   err        = local - element.currentTime  (positive → the element is BEHIND the playhead)
  //   base       = the rate the clip should play at (speed × previewRate)
  //   sinceSeek  = ms since this element was last hard-seeked (Infinity if never)
  FM.mediaSyncPlan = function (err, base, sinceSeek) {
    const a = Math.abs(err);
    if (a > SYNC_HARD && !(sinceSeek < SEEK_MIN_GAP)) return { action: 'seek', rate: base };
    if (a > SYNC_DEAD) {
      const trim = Math.max(-SYNC_TRIM, Math.min(SYNC_TRIM, err / SYNC_TAU));
      return { action: 'trim', rate: Math.min(16, Math.max(0.0625, base * (1 + trim))) };
    }
    return { action: 'hold', rate: base };
  };
  // Playback instrumentation — what the picture gave up so the sound could keep going.
  /* DE-CLICK THE EDGES (queue 148) -----------------------------------------------------------------
   * Ezra: "the audio i import is making a realy scratchy popping noise that hurts my ears."
   * Measured (tests/_pops.html) that the sync controller is NOT the cause — under real load it makes
   * zero seeks and zero trims. What it did not test, because six seconds of continuous playback never
   * crosses one, is a clip BOUNDARY: the element was paused and resumed with no ramp at all, cutting
   * the waveform dead at whatever sample it happened to be on. That is the textbook way to make a
   * click, and a loop crosses one every lap.
   *
   * ANTICIPATORY, not a fade-on-pause. Easing down only once the boundary has arrived would bleed the
   * source audio past the end of the clip — which is exactly what #1/#8 fixed and what the comment on
   * the pause line defends. So the envelope is computed from the transport clock and reaches zero AT
   * the boundary, not after it.
   *
   * 45ms because it has to survive coarse sampling: this is evaluated once per sync tick, and under
   * the load in that same measurement the ticks were 100ms apart. A 5ms ramp — enough in a sample-
   * accurate graph — would be stepped straight over and do nothing at all on exactly the struggling
   * machine that needs it. 45ms is inaudible as a fade and cannot be skipped.
   *
   * It MULTIPLIES the user's own fades rather than replacing them, so a clip that already fades out
   * over a second is unaffected: it is at zero long before this envelope starts. */
  const DECLICK_S = 0.045;
  /* …EXCEPT AT A SEAM (bug hunt, 21 Aug). The two halves of a split are the same continuous audio butted
   * together, so there is no discontinuity to protect against — but each half applied its own 45ms ramp
   * to its own new edge, and the two met as a V-shaped duck to COMPLETE SILENCE about 90ms wide, right at
   * the cut. Measured (tests/_splitdeclick.html): a flat 1.00 across the same window before the split,
   * and 1.00 → 0.00 → 1.00 after it. (The export builds this same envelope since queue 690 — see
   * FM.declickSeamAt below — so the file and the edit agree at a seam as well as at every other edge.)
   * Only an edge that actually TOUCHES a sibling half is exempt, so dragging the halves apart brings the
   * de-click straight back. Gated on `splitOf`: a clip that was never split never scans.
   * `layers` is the list to look in — the exporter passes the scene it is mixing; the preview's is FM.scene.
   * …AND ONLY WHILE THE OTHER HALF IS SOUNDING THERE (queue 690, audio hunt). The exemption is right because the
   * sound carries straight on across the cut. If the other half is hidden, muted, at zero, silenced by a solo or
   * faded to nothing at the cut, the sound does NOT carry on: this edge is where it really starts or stops, and a
   * waveform cut dead there is the click #148 is about. This used to be masked for a clip START in the preview —
   * the half after a cut was always opened from silence, which is the drop-out queue 690 removed — so without
   * this the preview would have gained that click, and the export (which now builds this envelope too) had it. */
  function soundingAt(l, t, ls) {
    if (l.visible === false || (FM.groupHidden && FM.groupHidden(l))) return false;
    if (!l.solo && ls.some(x => x.solo)) return false;
    const into = Math.min(Math.max(0, t - (l.start || 0)), l.duration || 0);
    return (FM.layerVolume ? FM.layerVolume(l, t) : 1) * (FM.fadeMul ? FM.fadeMul(l, into, l.duration) : 1) > 0;
  }
  function seamAt(layer, edgeT, layers) {
    const ls = layers || (FM.scene && FM.scene.layers);
    if (!layer.splitOf || !ls) return false;
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i];
      if (l === layer || l.splitOf !== layer.splitOf) continue;
      const touches = Math.abs((l.start || 0) - edgeT) < 1e-3                          // a sibling starts here
                   || Math.abs((l.start || 0) + (l.duration || 0) - edgeT) < 1e-3;     // …or ends here
      if (touches && soundingAt(l, edgeT, ls) && simpleCutContinuous(layer, l)) return true;
    }
    return false;
  }
  /* SIMPLE MODE P2 (DESIGN.md §12.1, §0.4 B6). Simple's trims, deletes and reorders can butt two halves of one split together
     where the footage JUMPS, which the seam rule above would leave un-ramped — a pop (#148). Simple's runner marks the later
     half of such a pair `sm.cut`; only for a marked pair is continuity required (same media and rev, same direction, the
     first half's source out-point equal to the second's in-point within one sample). Unmarked pairs — every pair Full ever
     makes — keep today's rule exactly, so a Full-made project sounds as it does today. */
  function simpleCutContinuous(a, b) {
    const first = (a.start || 0) <= (b.start || 0) ? a : b, later = first === a ? b : a;
    if (!(later.sm && later.sm.cut === true)) return true;
    return !!(FM.spine && FM.spine.continuous && FM.spine.continuous(first, later));
  }
  function declickGain(layer, t, m, now) {
    let k = 1;
    const into = t - layer.start;
    const left = (layer.start + layer.duration) - t;
    if (into < DECLICK_S && !seamAt(layer, layer.start)) k = Math.min(k, Math.max(0, into) / DECLICK_S);
    if (left < DECLICK_S && !seamAt(layer, layer.start + layer.duration)) k = Math.min(k, Math.max(0, left) / DECLICK_S);
    /* …and the same courtesy when playback STARTS mid-clip, which the clip-relative terms above cannot
     * see. Scrubbing into the middle of a song and pressing play used to open the element at full
     * volume on an arbitrary sample — the same click, in the one place you notice it most. */
    if (m && m._resumedAt) {
      const since = (now - m._resumedAt) / 1000;
      if (since < DECLICK_S) k = Math.min(k, Math.max(0, since) / DECLICK_S);
      else m._resumedAt = 0;
    }
    return Math.max(0, Math.min(1, k));
  }
  FM._declickGain = declickGain;   // exposed for the suite
  /* THE EXPORT FADES THE SAME EDGES (queue 690, audio hunt). js/exporter.js buildAudioMix builds this envelope
     for the file — the same 45 ms, the same seam rule — so a trim that is smooth in the preview is smooth in
     the file. One number and one rule, read from here, so the two cannot drift apart. */
  FM.DECLICK_S = DECLICK_S;
  FM.declickSeamAt = seamAt;

  /* ═══ A SPLIT IS INAUDIBLE WHEN HE PLAYS ACROSS IT, NOT ONLY ON PAPER (queue 690, audio hunt) ═══════════
   * His words for the hunt: "go re audit, find some bugs coz theres a shit load".
   * The seam rule above stopped the two halves ramping their OWN edges at a cut — and the 21 Aug test
   * proved it by calling declickGain with no element. declickGain has a third term, `_resumedAt`, which
   * the sync tick arms whenever it starts a PAUSED element, and the second half's element is paused until
   * the playhead reaches it. So at every cut the first half played to its end at full level, and the
   * second opened at volume 0 and climbed over 45 ms — on top of however long the element took to start
   * making sound at all. MEASURED at the speakers: playing across a split song, the level fell to 0
   * percent right at the cut, where the same song unsplit held 98 percent and the exported file 97.
   * Two parts, because either alone leaves a gap:
   *   1. PRE-ROLL. For the last PREROLL_S before a split half begins, its element is already playing,
   *      MUTED, from just far enough before its first sample to arrive there on the cut — the same
   *      recording runs on before the cut, so there is always something to play. FM.play waits up to
   *      START_WAIT_MS for an element to start making sound (queue 95, ~200 ms measured); this is that
   *      wait, taken before the cut instead of at it. At the cut the tick finds it playing and simply
   *      unmutes it, and the first half stops on the same tick.
   *   2. NO RESUME FADE ACROSS A SEAM. If the pre-roll could not happen (a refused play(), a tick that
   *      jumped the whole window) the element is still started at the cut — but at the level the first
   *      half was playing at, not from silence, when the playhead has just RUN ACROSS the seam. Only
   *      then: pressing play with the playhead parked on a cut (where a split leaves it) or a loop
   *      wrapping onto one still opens from silence, because nothing was sounding a moment before. That
   *      is why this lives in the sync tick, which knows where the playhead was last tick, and not in
   *      declickGain, which cannot tell those apart. */
  const PREROLL_S = 0.4;       // = START_WAIT_MS: the start-up FM.play is prepared to wait for
  const SEAM_CROSS_S = 0.25;   // how far past a cut a tick may land and still be the one that crossed it (ticks have been measured 100 ms apart under load)
  let _syncPrevT = null;       // FM.time at the previous sync tick of THIS pass — null after play and after a wrap, where nothing was crossed
  /* #663 (the 23 Oct hunt's finding 3 and its refuter). PREROLL_S was sized on desktop, for an element that had played before. The tail
     half of a split is a FRESH element (reloadMediaTo), and a cold element on a phone can take much longer than 0.4 s to make a sound:
     FM.play waits up to START_WAIT_COLD_MS for one (#202 H2). Nothing waited here, so the cut opened on a tail still silent, and its
     first warm sample then learned the start-up as output latency: that half played late for its whole length.
     So a COLD tail (readyState below 3 or a seek in flight, the test FM.play uses; never one already judged undecodable, never while
     exporting) gets the same muted pre-roll up to START_WAIT_COLD_MS before its cut. Started playing, not just sought: an iPhone does
     not load a paused element for playback (the refuter). Once it has played (its play() resolved and its clock moved) it is warm, and
     while the cut is still more than PREROLL_S away the tick pauses it again, muted, so the ordinary pre-roll restarts it at PREROLL_S
     from the right sample: the start it was late by never reaches the cut. A warm tail keeps PREROLL_S exactly. A strip never holds a
     primed tail: the tick stands down for a busy element first, and a strip waits while playing (js/frames.js stripMustWait). */
  function seamCold(m) {
    const el = m.el;
    if (!el || el._fmSeamWarm || m.undecodable || FM._exporting) return false;
    if (el._fmSeamPriming) return true;   // primed early and not yet seen to run: it keeps the long window until it does
    return el.readyState < 3 || el.seeking === true;
  }
  function prerollAtSeam(layer, m, now) {
    if (!FM.playing || !layer.splitOf || layer.reversed) return false;
    const lead = (layer.start || 0) - FM.time;
    const el = m.el;
    if (el._fmSeamPriming && el._fmSeamRan && !el.paused && (el.currentTime || 0) > (el._fmSeamFrom || 0) + 0.008) {
      el._fmSeamPriming = false; el._fmSeamWarm = true;   // #663: it has played, so from here on it is a warm tail
      try { el.addEventListener('emptied', function () { el._fmSeamWarm = false; }, { once: true }); } catch (e) {}
    }
    /* #663 review S3 and its refuter: the long window only for the cut immediately ahead (the half that ends at it has started), so a
       chain of short split pieces primes one tail at a time beside the audible clip, not every tail within 2 s; and only for an element
       this pre-roll primed or a paused one, so a tail already playing for another reason (a loop wrap) is parked by the fall-through. */
    const longOk = seamCold(m) && (el.paused || el._fmSeamPriming) && lead > PREROLL_S && lead <= START_WAIT_COLD_MS / 1000
      && FM.scene.layers.some(l => l !== layer && l.splitOf === layer.splitOf && Math.abs((l.start || 0) + (l.duration || 0) - (layer.start || 0)) < 1e-3 && FM.time >= (l.start || 0));
    if (!(lead > 0 && lead <= (longOk ? START_WAIT_COLD_MS / 1000 : PREROLL_S))) return false;
    if (!seamAt(layer, layer.start)) return false;                 // halves pulled apart: an ordinary clip start, faded as ever
    const first = FM.layerLocalTime(layer, layer.start);
    if (first == null) return false;
    const rate = Math.min(16, Math.max(0.0625, (FM.evalProp(layer.speed, layer.start) || 1) * (FM.previewRate || 1)));
    const from = first - lead * rate;                               // where it has to be NOW to reach its first sample on the cut
    if (!(from >= 0)) return false;
    try {
      m.el.muted = true;                                            // heard from the cut on, never before it
      /* …and where the level lives in a Web Audio stage (an iPhone), that goes to 0 as well — the same guard the
         mute path keeps, in case an engine lets a routed element's audio past el.muted. The tick lifts it at the cut. */
      if (m._boost && FM.audioFxLive && FM.audioFxLive.volumeLocked && FM.audioFxLive.volumeLocked(m)) FM.audioFxLive.setBoost(layer, 0);
      if (m.el.paused) {
        if (m._playRefusedAt && now - m._playRefusedAt < 500) return true;
        if (FM.pitchFollowsSpeed) FM.pitchFollowsSpeed(m.el);
        if (FM.pitchForRate) FM.pitchForRate(m.el, rate);
        m.el.playbackRate = rate;
        m.el.currentTime = from; m._syncAt = now;
        const early = lead > PREROLL_S;   // #663: a cold tail primed before the ordinary pre-roll is watched until it plays (seamCold)
        if (early) { if (!el._fmSeamPriming) FM.playbackStats.seamPrimes++; el._fmSeamPriming = true; el._fmSeamRan = false; el._fmSeamFrom = from; }   // a retry after a refusal is the same seam
        // a fresh pass for the drift controller, exactly as FM.play starts one — it learns this element from the cut on
        m._errBias = null; m._rateAt = 0; m._baseRate = null; m._warmCt = null; m._resumedAt = 0;
        m.el.play().then(() => { m._playRefusedAt = 0; if (early) el._fmSeamRan = true; }, e => { m._playRefusedAt = now; try { if (FM.audioHealth) FM.audioHealth.refused(m, e); } catch (_) {} });
      }
    } catch (e) {}
    return true;
  }

  /* `rateWrites` and `errs` are what queue 148 turned on, and they are not the same as `trims`.
   * A trim is a DECISION; a write is what the element actually hears, and `preservesPitch` makes a
   * write a PITCH change — 85 writes in four seconds is the scratchy warble he reported, and the
   * decision count did not show it. `errs` holds |sync error| samples so the report can give a
   * median rather than a worst case, which is the number that says whether sync is the problem at
   * all. Both are read by js/perf-probe.js, so his own device can answer the question this entry
   * has been asking his ears. */
  const routedRecords = new Set();
  FM.playbackStats = { syncs: 0, renders: 0, drops: 0, seeks: 0, trims: 0, rateWrites: 0, routedClips: 0, routedSeeks: 0, plainSeeks: 0, adoptions: 0, filmstripStandDowns: 0, seamPrimes: 0, resumeSeeks: 0, errs: [], errT: [] };
  let routedStats = FM.playbackStats;
  /* THE COLLECTOR ITSELF, as a function rather than three lines inside the sync tick (queue 491) — so
     the suite can drive the real thing. A test that pushes into the array with its own copy of this
     logic proves only that its own copy works: the first version of the 491 test did exactly that, and
     a mutation restoring the old first-600 cap sailed through it. */
  const ERR_KEEP = 600;
  /* One step of the sync loop's bias tracking, as a function so the suite can drive the real thing
     across a seek (queue 493). `fresh` says the bias was just learned from this very sample, which
     makes the de-biased error exactly zero — a fact about the arithmetic, not about the audio. */
  /* ⚠️ A HARD SEEK IS A SPIN-UP, AND A SPIN-UP SAMPLE MUST NOT BECOME THE BIAS (queue 848).
   * SYNC_WARMUP exists because the first quarter-second of an element's playback reads as the sound
   * being LATE — the element has not settled, so an error sampled there is not drift. Its own comment
   * says seeding the controller from that sample "teaches a latency that is too small, and everything
   * after it reads as the sound being late".
   * A hard seek re-creates exactly that condition mid-clip, and it also throws the learned bias away
   * (it belonged to the old position). But the warm-up guard was armed ONCE per element, off
   * `_warmCt`, so by then it was long expired: the very next tick learned a fresh bias from the
   * post-seek spin-up sample. The controller then chased an offset that was never there, trimmed
   * every tick to close it, drifted past SYNC_HARD, seeked again, and re-poisoned the bias — a loop
   * that sustains itself.
   * That is the shape of the numbers on HIS phone (#844): 94 trims, 4 seeks, a median |err| of 158ms
   * that never closes, and a worst of 357ms sitting just past SYNC_HARD (0.35s).
   * ⚠️ AND TWO OF THE THREE SEEK SITES ALREADY GOT THIS RIGHT, which is what makes it a defect rather
   * than a design choice: `FM.play()` and the loop-wrap both clear `_warmCt` AND `_errBias` together,
   * the wrap one under a queue-823 comment saying the bias "describes a position that no longer
   * exists". The drift seek is the third site, it cleared only the bias — and it is the only one of
   * the three that fires over and over while he is listening.
   * So a seek re-arms the warm-up, exactly as entering a clip does. The cost is that no correction is
   * made for a quarter-second of element time after a seek, which is the same trade already accepted
   * at every clip start, and cheaper than a correction aimed at a number that is not real. */
  FM._noteSyncSeek = function (m) {
    if (!m) return;
    m._errBias = null;   // the offset we learned belonged to the old position
    m._warmCt = null;    // …and the next sample is a spin-up, so do not learn from it either
  };
  /* The warm-up decision as one function, so the suite drives what ships rather than a copy of it. */
  FM._syncShouldLearn = function (m, ct) {
    if (!m) return false;
    if (m._warmCt == null) return false;   // the tick seeds it on this same tick, so a null only reaches here from a direct caller: not yet warm is the safe answer
    return (ct - m._warmCt) >= SYNC_WARMUP;
  };
  FM._SYNC_WARMUP = SYNC_WARMUP;   // suite seam: the test states the number it is asserting about

  /* `learn` (queue 690) says whether this sample may teach the bias at all. Omitted, it always does — the
     step on its own is only arithmetic. The sync tick passes FM._syncMayLearn, below, and that is where the
     decision lives. */
  FM._syncBiasStep = function (m, rawErr, learn) {
    const fresh = (m._errBias == null || !isFinite(m._errBias));
    if (fresh) m._errBias = rawErr;
    else if (learn !== false) m._errBias += (rawErr - m._errBias) * ERR_BIAS_ALPHA;
    return { deBiased: rawErr - m._errBias, fresh: fresh };
  };
  /* ═══ A STALL IS NOT LATENCY — DO NOT LEARN IT (queue 690, audio hunt) ═══════════════════════════════
   * His words for the hunt: "go re audit, find some bugs coz theres a shit load".
   * The bias above exists to soak up ONE thing: the constant output latency between el.currentTime and
   * what is actually coming out of the speaker. Its comment argues real drift outruns it because drift
   * accumulates. That is true of drift and false of a STALL, which is a one-off step: the element falls
   * 200 ms behind in one go and then plays on normally. While the trim closes that step the EMA was still
   * learning, so the two met in the middle — the de-biased error read zero with only ~40% of the step
   * closed, the trim stopped, and the song stayed ~135 ms behind the picture and every other layer until
   * the next press of play (measured: 132-152 ms left, 4.5 s after a 200 ms stall, 0 seeks). A second
   * stall added to it rather than triggering the hard seek, because the seek is judged AFTER the bias is
   * taken off. His phone falls behind often — his 10 Sep report (before queue 848) measured the clock a
   * median 158 ms out.
   * The trade, stated: the latency is now taken from the warm-up's seed and what the hold band lets it
   * learn after that, so an error over 45 ms is always treated as lag. That is what SYNC_WARMUP exists to
   * make safe — the seed is taken once the element has settled.
   * So a sample only teaches the bias while it sits inside the dead band, i.e. while the controller is
   * HOLDING. An error big enough to act on is corrected, not learned; once the trim has pulled it back
   * inside the band, learning resumes and absorbs what is left, which is at most the band itself. A fresh
   * bias (play, a wrap, a seek) is still seeded from the first warm sample exactly as before. */
  FM._syncMayLearn = function (m, rawErr) {
    if (!m || m._errBias == null || !isFinite(m._errBias)) return true;   // seeding: the step takes it whole anyway
    return Math.abs(rawErr - m._errBias) <= SYNC_DEAD;
  };
  /* ═══ #1270: A FIRST SAMPLE BIGGER THAN SYNC_HARD IS A STALL, NOT A DELAY — never seed the bias from it ═══════════════
   * His first outside tester, on an iPad in Safari: a song kept cutting out while the clock ran on, three silences of several
   * seconds in the first ~10 s, then it settled. Driven through this tick with a fake element of that shape (the 1270 probe):
   * the bias is seeded WHOLE from the first warm sample after a play or a seek (FM._syncBiasStep), and after a stall that sample
   * was the stall itself. A 0.4 s burst between two stalls taught it a 6.8 s "delay", the controller then held the song as if
   * it were in step, the next stall's seek jumped it 7.2 s, and the 1.15 s that seek cost was learned the same way: the song
   * played 1.15 s late for the rest of the clip, with nothing in any counter saying so.
   * An output latency is tens of milliseconds (#148 measured ~87 ms). Anything over SYNC_HARD — the size at which this
   * controller stops trimming and seeks — is not a latency, so it is not learned: that sample is acted on with no bias at
   * all (a seek to the playhead, at most every SEEK_MIN_GAP), and the bias is seeded from the first warm sample after it that
   * IS a plausible latency. FM._syncBiasStep and FM._syncMayLearn are untouched (queues 493, 690 and 916 pin them). */
  FM._syncMaySeed = function (rawErr) { return Math.abs(rawErr) <= SYNC_HARD; };
  /* ═══ #1270: DO NOT NUDGE OR SEEK AN ELEMENT THAT IS STILL LOADING OR SEEKING — hold, as the start wait does ═══════════
   * The same probe: an error over SYNC_HARD seeks the element to the playhead with SEEK_MIN_GAP since the last seek, and the
   * 45-350 ms band rewrites its playbackRate every RATE_WRITE_GAP, both while the element is still loading (readyState below
   * HAVE_FUTURE_DATA) or still answering the last seek. Each seek of a loading element starts its loading again — on the iPad
   * one cost 3.15 s and the next 1.15 s — and a rate write to it corrects nothing (it is not playing). So while it cannot play,
   * the controller holds: no seek, no rate write, no sample learned or recorded. When it can play again the normal plan
   * resumes from whatever the error is then. Like the start wait (START_WAIT_COLD_MS), the hold has a deadline: an element
   * that has not become playable in LOAD_HOLD_MS is corrected again, so a stuck one is still pushed. A clip already judged
   * undecodable is never held (it never becomes playable). */
  const LOAD_HOLD_MS = 2000;   // = START_WAIT_COLD_MS, the start wait's deadline for a cold element
  /* #1270: how long a play() that has neither started nor been refused is left alone before the tick asks once more (the paused
     branch of syncMediaToClock). Twice the cold start wait: WebKit holds a play() through an interruption and starts it by itself
     when the interruption ends, so asking again sooner only adds a seek; asking never would leave an element whose play() the
     engine dropped without an answer silent for good. */
  const PLAY_PENDING_RETRY_MS = 4000;
  FM._syncLoadHold = function (m, now) {
    const el = m && m.el;
    if (!el) return false;
    const loading = !m.undecodable && (el.readyState < 3 || el.seeking === true);
    if (!loading) {
      if (m._loadHoldAt) { m._loadHoldAt = 0; if (FM.audioHealth && FM.audioHealth.log) FM.audioHealth.log(m, now, 'can play (readyState ' + el.readyState + '): the sync plan resumes'); }
      return false;
    }
    if (!m._loadHoldAt) { m._loadHoldAt = now; if (FM.audioHealth && FM.audioHealth.log) FM.audioHealth.log(m, now, 'loading (readyState ' + el.readyState + (el.seeking === true ? ', seeking' : '') + '): sync holds'); }
    return now - m._loadHoldAt <= LOAD_HOLD_MS;
  };
  /* ═══ A ROUTED SEEK THAT DID NOT FIX IT IS NOT REPEATED (#663, finding 2 of the 23 Oct hunt, as its refuter corrected it) ═══
   * His words: "audio still cuts in and out on mobile".
   * A routed clip (m._mes) is never rate-trimmed, so since v17.93 an error over 0.1 s, or one out of the dead band for a second,
   * is corrected by a seek. A seek throws the bias away and re-seeds it from the first warm sample (FM._noteSyncSeek). If the
   * element's latency is still settling when that sample is taken, the seed is short by the part still to come; that part then
   * reads as lag, it is never learned (out of the band, queue 690) and never trimmed (routed), so it is seeked again, the seek
   * re-seeds short again, and so on: a seek about every 1–2 s for as long as the clip plays, and on WebKit every seek on a routed
   * element is a gap while its tap refills. The element was never late at all: each seek put it exactly where it already was.
   * So the SAME error coming back after a routed seek is taken as latency and adopted into the bias, not seeked again:
   *   · only within MES_REPEAT_MS of a routed seek, and only while that seek is still what last seated the element (any other seek, FM.play, a loop wrap, a seam pre-roll or a restart all stamp m._syncAt and close the window), and only in the same direction;
   *   · each adoption no bigger than the error that seek was for, to within the dead band — a bigger fault is a new one, seeked;
   *   · in all, no more than SYNC_HARD since that seek.
   * What it keeps: a one-off stall is still pulled back by ONE seek (B2, test 845), because after that seek the re-seed matches
   * the steady state and the error never comes back. A second stall the same size and direction inside the window was kept as
   * latency by this rule alone (the probe: 268 / 371 ms late); since the redesign below only an error that RAMPED IN is adopted.
   * _syncMayLearn is untouched (queue 690 and 916 pin it). */
  const MES_REPEAT_MS = 5000;
  /* ═══ …AND ONLY AN ERROR THAT RAMPED IN, NEVER A STEP (#663 finding 2, the PM's redesign, 24 Oct) ═══
   * The rule above, measured by its own probe ('663 measure routed seek loop', &measure663=1), was held: for a latency that settles
   * late after a seek it cut 3-9 seeks to 1, but a REAL stall of 0.12 s or 0.17 s coming back inside the window passed every test
   * above (same direction, same size) and was adopted too, leaving the clip 268 / 371 ms behind the playhead (29 ms without it).
   * The two have different shapes. A latency that settles RAMPS IN: at the re-seed after the seek the error is zero by construction
   * and it grows a little at each look. A stall is a STEP: the element stops (in the probe's fake, is pulled back) while the playhead
   * runs, so while the stop lasts the error grows as fast as the playhead moves, or faster.
   * So from each re-seed the RAW error (local - el.currentTime: no bias in it, so neither the EMA nor an adoption moves it) is
   * followed against the clip's own time, in spans of at least MES_RAMP_SPAN; one span whose error moved more than MES_RAMP_SLOPE per
   * second of clip time marks a step (m._mesJump), and until the next re-seed a repeat is seeked exactly as before, never adopted.
   * The numbers, from the probe's own fakes (tests.js seekLatEl663 and settlesLate663; q148Run looks about every 80 ms):
   *   · settling d later over a 0.6 s ramp: a slope of d/0.6, 0.08-0.25 for d = 0.05-0.15 and 0.40 at d = 0.24, the steepest;
   *     the 2 s ramp from half: 0.06;
   *   · a real stall of 0.12 / 0.17 s inside one ~0.08 s look: 1.5 / 2.1; on a phone, an element whose clock has stopped: exactly 1;
   *   · MES_RAMP_SLOPE 0.6 lies between: 1.5x the steepest settling fake, under a stopped clock. MEASURE: computed from the fakes,
   *     not yet run; confirm with the probe.
   *   · whatever the slope, a rise past the dead band (SYNC_DEAD) within one span is a step. The slope bound grows with the look, so
   *     without that cap a stop inside ONE slow look passed as a ramp (anything up to 0.6 of the look) and, over 0.1 s, was adopted
   *     on that tick; his phone has such looks (16 Aug: a worst frame gap of 494 ms). A ramp seen through a look that slow is
   *     seeked instead, the v17.93 cost.
   * WHAT IT STILL MISSES, stated: a stop split across two spans adds only part of itself to each, so one of up to about 0.06-0.07 s
   * at 30-60 fps, and up to two dead bands (0.09 s) at any slower rate, can read as a ramp and, once out of the band for a second, be
   * adopted; and an element that loses 30 ms or less at a time, again and again, has a ramp's slope and is adopted like one, within
   * the size and SYNC_HARD limits above. F3's counters on his phone are what would show either.
   * A slope and not a per-tick step, because the app looks every animation frame (16 ms at 60 fps): there a stopped element moves the
   * error 16 ms a look, which a step bound sized from the probe's 80 ms looks would pass as a ramp. A span shorter than MES_RAMP_SPAN
   * (0.05 s of clip time) is judged as if it were that long, so a one-frame jump still counts (0.12 > 0.6 x 0.05) while up to 30 ms
   * of jitter between two frames does not. Jitter worse than that costs a seek (the v17.93 rule), never a kept lag. MEASURE as well:
   * MES_RAMP_SPAN is 60 fps arithmetic, not a phone reading; F3's counters on his phone are what would show it. */
  const MES_RAMP_SLOPE = 0.6, MES_RAMP_SPAN = 0.05;
  FM._mesRampNote = function (m, rawErr, local, fresh) {
    if (!m) return;
    if (fresh) m._mesJump = false;   // the re-seed (after a seek, play, a wrap, a seam): the error starts from zero here
    const dl = local - m._mesRampAt;
    if (fresh || m._mesRampAt == null || !(dl >= 0) || !isFinite(rawErr) || !isFinite(m._mesRampErr)) { m._mesRampAt = local; m._mesRampErr = rawErr; return; }
    if (Math.abs(rawErr - m._mesRampErr) > Math.min(SYNC_DEAD, MES_RAMP_SLOPE * Math.max(dl, MES_RAMP_SPAN))) m._mesJump = true;   // past the dead band inside one span is a step at any look length
    if (dl >= MES_RAMP_SPAN) { m._mesRampAt = local; m._mesRampErr = rawErr; }
  };
  FM._mesRepeatIsLatency = function (m, err, now) {
    if (!m || !m._mesSeekAt || m._syncAt !== m._mesSeekAt || !(now - m._mesSeekAt < MES_REPEAT_MS)) return false;
    if (m._mesJump) return false;   // the error since the re-seed stepped in: a stall, seeked (FM._mesRampNote)
    const was = m._mesSeekErr;
    if (!(isFinite(was) && isFinite(err) && err * was > 0)) return false;
    if (Math.abs(err) > Math.abs(was) + SYNC_DEAD) return false;
    return Math.abs((m._mesAdopted || 0) + err) <= SYNC_HARD;
  };
  FM._noteSyncError = function (v, now) {
    const p = FM.playbackStats; if (!p) return;
    const es = p.errs || (p.errs = []), et = p.errT || (p.errT = []);
    es.push(v); et.push(now);
    if (es.length > ERR_KEEP) { es.shift(); et.shift(); }
  };

  // Jump the playhead to t and resync video/audio (used by loop + loop-region wrap).
  function wrapTo(t) {
    FM.time = t;
    const now = performance.now();
    if (FM.audioHealth && FM.audioHealth.log) FM.audioHealth.log(null, now, 'transport: loop wrap to ' + (+t || 0).toFixed(3));   // #1270
    FM.scene.layers.forEach(layer => {
      if (layer.type !== 'video') return;
      const m = FM.media.get(layer.id); if (!m) return;
      const local = FM.layerLocalTime(layer, t);
      if (!layer.reversed && local != null && !(FM.seekBusy && FM.seekBusy(m))) {
        try {
          if (FM.refreshHold) FM.refreshHold(m);   // #202 H5: the frame the wrap's dip holds is the one from just before it
          m.el.currentTime = local; m._syncAt = now;
          /* ═══ A LOOP WRAP IS A HARD SEEK ON A WAVEFORM THAT IS ALREADY PLAYING (queue 148) ════════
           * `FM.play()` three hundred lines below opens an element at volume 0 and lets `declickGain`
           * lift it over 45ms, with the comment *"pressing PLAY is the other place a waveform gets
           * opened at an arbitrary sample"*. **A wrap is a third place, and it was missed** — so every
           * lap of a loop cut the sound off mid-cycle and restarted it mid-cycle at full volume, which
           * is two clicks a lap for as long as you leave it running.
           * ⚠️ THE TEMPTING REASON TO THINK THIS IS ALREADY HANDLED, AND WHY IT IS NOT: the sync tick's
           * resume branch does set `_resumedAt` and `volume = 0` — but it is gated on the element being
           * PAUSED, and on a mid-timeline loop-region wrap the element is playing, so it never fires.
           * `declickGain` has no transport or loop term of its own; its only mid-clip fade is
           * `_resumedAt`, so without these two lines the envelope is flat 1.0 straight through the cut.
           * Same three lines as play(), for the same reason, in the third place that needed them. */
          m._resumedAt = now;
          /* queue 823: …AND THE DRIFT CONTROLLER RE-WARMS, exactly as it does on play(). A wrap is the same
             discontinuity the line below calls it: the element has just been re-seeked, so the bias learned
             at the old position describes a position that no longer exists. Left alone, `_warmCt` stayed set
             from the first lap and the controller sat frozen for every lap after it. */
          m._warmCt = null; m._errBias = null; m._rateAt = 0; m._baseRate = null;
          m.el.volume = 0;
        } catch (e) {}
      }
    });
    _syncPrevT = null;                         // a wrap lands on a time, it does not run across one (queue 690)
    clockAnchor(t);                            // the wrap is a real discontinuity — re-origin the clock…
    if (FM.audioPlay) FM.audioPlay.start();
    clockAdopt();                              // …and adopt the context if that call just created one
    render(); FM.timeline.updatePlayhead(); updateReadout();
  }
  // Is there an active loop in/out region?
  FM.hasLoopRegion = function () { const P = FM.scene.project; return P.loopIn != null && P.loopOut != null && P.loopOut > P.loopIn + 0.01; };

  // Reconcile every media element with the playhead. Runs BEFORE the render in tick, so an
  // overrunning frame delays the picture and never the sound.
  /* Exposed for the suite (queue 96): the resume gate is the thing under test, and driving it through
     a real play() would now be defeated by the start-wait added in queue 95 — a fake element that never
     advances is exactly what that wait is for, so the tick would never reach here. */
  FM._syncMediaToClock = function () { return syncMediaToClock(); };
  /* Suite seam for queue 148 — a loop wrap is only reachable from inside the rAF tick otherwise,
     and the thing under test is what `wrapTo` does to a PLAYING element, not the tick's timing. */
  FM._wrapTo = function (t) { return wrapTo(t); };
  function syncMediaToClock() {
    if (routedStats !== FM.playbackStats) { routedRecords.clear(); routedStats = FM.playbackStats; }
    FM.playbackStats.syncs++;
    const now = performance.now();
    // Reversed clips with a frame cache render from it (smooth). Without a cache, fall
    // back to per-frame seeking (works, just choppy).
    FM.scene.layers.forEach(layer => {
      if (layer.type !== 'video') return;
      const m = FM.media.get(layer.id);
      if (!m || !m.el) return;
      if (m._mes) { routedRecords.add(layer.id); FM.playbackStats.routedClips = routedRecords.size; }   // by layer: a replaced record is the same clip
      /* STAND DOWN WHILE A BUILD OWNS THE ELEMENT. This runs every animation frame and writes
         currentTime on three paths below (the reversed seek, the forward resume that also calls
         play(), and the drift correction) — all of them on the very element buildFrameCache is
         stepping. Pausing and muting matches what the builder itself does, so nothing is left
         audible; the picture holds on the build's frames for the second or two it takes. */
      if (FM.seekBusy && FM.seekBusy(m)) { try { if (!m.el.paused) m.el.pause(); m.el.muted = true; } catch (e) {} return; }
      if (layer.reversed) {
        /* Silence the element HERE, every tick, instead of trusting that it was never started. That
         * invariant is set at FM.play() time and neither reverse toggle re-established it, so ticking
         * "Reverse" mid-playback left the element emitting the clip's FORWARD audio at full level
         * over a backwards picture — and because this branch also skips the volume/fade/solo
         * reconcile below, that stray audio then ignored every later volume, fade or mute change
         * until you paused and played again. Enforcing it where it is READ costs one check a tick
         * and cannot be forgotten by a future caller. */
        try { if (!m.el.paused) m.el.pause(); m.el.muted = true; } catch (e) {}
        const local = FM.layerLocalTime(layer, FM.time);
        if (local != null && !FM.frameCacheHas(m.frameCache, local)) { try { m.el.currentTime = local; } catch (e) {} }
      } else {
        // Forward clips free-run their own <video> audio. Pause + mute the element the moment the
        // playhead leaves the clip window OR the layer is hidden, so a clip trimmed shorter than its
        // source (or hidden mid-play) stops dead instead of bleeding its source audio on. (#1,#8)
        const local = FM.layerLocalTime(layer, FM.time);
        /* ⚠️ queue 821: A HIDDEN GROUP SILENCES WHAT IS INSIDE IT. This gate asked only about the layer's
           own eye, so hiding a GROUP took the picture away and left the sound playing at full volume —
           and the export silences it, so what he heard while editing was not what came out of the file.
           The reversed-clip preview has checked both since it was written (js/audio-play.js `audible`),
           which is what makes this an oversight rather than a decision. Same two helpers, same order. */
        const hiddenHere = layer.visible === false
          || (FM.groupHidden && FM.groupHidden(layer))
          || (FM.soloSilenced && FM.soloSilenced(layer));
        if (local == null || hiddenHere) {
          if (local == null && !hiddenHere && prerollAtSeam(layer, m, now)) return;   // the next half of a split, starting early and muted (queue 690)
          /* Simple 2.7 (#1122, DESIGN §12.1): a clip OUTSIDE its own window but inside a transition's overhang is silent (sound is
             picture-only, it hard-cuts at the cut as ever) and seeked for its picture the way a scrub is, from the same list the paused
             preview and the exporter read. No transition, no entry: the line below runs as it always did. */
          if (local == null && !hiddenHere && FM.transitionSeeks) {
            const sk = FM.transitionSeeks(FM.scene, FM.time).find(x => x.layer === layer);
            if (sk && !(FM.seekBusy && FM.seekBusy(m))) {
              try { if (!m.el.paused) m.el.pause(); m.el.muted = true; } catch (e) {}
              const tg = FM.frameSeekTarget ? FM.frameSeekTarget(sk.local, m.duration) : Math.min(Math.max(sk.local, 0), Math.max(0, (m.duration || 0) - 0.001));
              if (Math.abs((m.el.currentTime || 0) - tg) >= 0.5 / (FM.scene.project.fps || 30)) { try { m.el.currentTime = tg; } catch (e) {} }
              return;
            }
          }
          try { if (!m.el.paused) m.el.pause(); m.el.muted = true; } catch (e) {} return;
        }
        try {
          if (m.el.paused) {
            /* queue 820: a play() the browser just refused is not retried on the very next frame. Without
               this the branch re-fired ~60x a second — re-seeking and re-rejecting — which is what made
               one refusal into a storm of diagnostic writes. Half a second of quiet, then try again. */
            if (m._playRefusedAt && now - m._playRefusedAt < 500) return;
            /* ═══ #1270: …AND A play() STILL PENDING IS NOT ASKED AGAIN EITHER ═══════════════════════════════════════════
               The refusal above waits; a play() that has neither started nor been refused did not. WebKit leaves the element
               paused while a play() waits out an interruption (the 1270 probe, his tester's iPad), so this branch re-ran every
               frame: a seek to the playhead and another play() 60 times a second — 182 pending plays in 3 s — and none of those
               seeks was counted anywhere. Now one seek and one play() per pending play(); the next waits until that one settles
               (started: the tick finds it playing; refused: the 500 ms wait above), or PLAY_PENDING_RETRY_MS has passed with no
               answer at all. Every seek this branch makes is counted (playbackStats.resumeSeeks) and logged. */
            if (m._playPendingAt && now - m._playPendingAt < PLAY_PENDING_RETRY_MS) return;
            /* PAST THE END OF THE ACTUAL MEDIA = HOLD SILENT, NEVER RESUME.
             * DEFENSIVE, NOT A VERIFIED FIX FOR A SEEN BUG — stated plainly so nobody inherits a false
             * claim. The reasoning that stands on its own: if the transport is asking for a time at or
             * past the end of the source there is nothing left to play, so calling play() here can
             * only be wrong. The spec also permits play() on an ENDED element to seek back to the
             * earliest position first, which would restart the song from zero.
             * WHAT I COULD NOT REPRODUCE: tests/_restartloop.html drives that exact sequence on a real
             * element and Chrome does NOT rewind — play() resolves (rejected=false) and currentTime
             * stays at the duration. So the rewind is a real spec allowance and a real risk on other
             * engines (Ezra is on a phone), but it is NOT the explanation for the restarts observed in
             * the app. Those logged currentTime landing on 0.055, and assigning a past-the-end `local`
             * would clamp to the duration, not to 0.055 — so `local` itself was small, which points at
             * the speed-ramp integral in layerSourceAdvance, not at this line. See BUG-HUNT.
             * Gated on `paused` and on being genuinely at/past the end, so an ordinary resume — the
             * playhead re-entering the clip window — is untouched (measured in the same probe), and no
             * epsilon shaves the real final moments off a clip that simply ends. */
            /* THE SOURCE'S REAL LENGTH, NOT THE ELEMENT'S CLAIM (queue 96). Ezra: "adding a SONG is
             * really buggy and sometimes will not play at all, as the only clip."
             * FM.loadVideoFile deliberately trusts a decode over the container header (js/media.js,
             * from queue 72), because plenty of files lie about their length — so `m.duration` is the
             * song's TRUE length and the layer is built from it. But this gate asked the ELEMENT, which
             * still believes the header. For a file claiming 11.21s that really runs 26.38s, everything
             * past 11.21s was treated as "off the end of the source": the element was muted and left
             * paused for the rest of the clip while the playhead ran on. The song stopped and the
             * transport carried on without it — measured, exactly that file plays only its first 11s.
             * It is not only broken files, either: a well-formed control still disagreed by 60ms
             * (26.383625 decoded against 26.323125 claimed), so EVERY song import had a small dead tail
             * at the end. The mechanism is general; only its size varies.
             * Take whichever is longer. The element's figure is only trusted when we have nothing
             * better, and a source is never cut short by a container that undersold it. */
            if (FM.pastSourceEnd(m, local)) { try { m.el.muted = true; } catch (e) {} return; }   // see FM.sourceEnd
            // Open SILENT and let declickGain bring it up: play() on an arbitrary sample at full volume
            // is the same click as pausing on one, and this is the path a loop takes every lap. (#148)
            /* …unless the playhead has just RUN ACROSS a split: the half before this one was sounding right
               up to the cut, so the sound continues rather than opens (queue 690 — see prerollAtSeam). */
            const crossedSeam = _syncPrevT != null && _syncPrevT < layer.start && FM.time - layer.start < SEAM_CROSS_S && seamAt(layer, layer.start);
            if (crossedSeam) m._resumedAt = 0;
            else {
              try { m.el.volume = 0; } catch (e) {}
              m._resumedAt = now;
            }
            /* THE SOUND STOPPED AND WE ARE STARTING IT AGAIN. This branch runs both when the playhead
               ENTERS a clip (ordinary) and when an element that was already playing has stopped on
               its own (a fault, and on iOS the likeliest shape of "it cuts in and out"). The watcher
               tells the two apart itself from what it can see — see noteRestart — rather than being
               told, because the transport pauses elements in four different places and a flag that
               all four must remember to set is a safeguard held shut by remembering. */
            if (FM.audioHealth) FM.audioHealth.noteRestart(m, now, local);
            /* queue 820: AND DO NOT ASK AGAIN NEXT FRAME. A refused play() leaves the element paused, so
               without this the branch re-fires every frame — re-seeking the element and re-rejecting —
               which is what turned one refusal into sixty diagnostic writes a second. Half a second of
               quiet between attempts; a play that succeeds clears the mark by leaving this branch. */
            if (FM.refreshHold) FM.refreshHold(m);   // #202 H5: a clip that stopped by itself holds the frame it stopped on through this seek's dip
            const fromCt = m.el.currentTime || 0;
            m.el.currentTime = local; m._syncAt = now;
            FM.playbackStats.resumeSeeks = (FM.playbackStats.resumeSeeks || 0) + 1;   // #1270: counted, so the report can say
            const pend = now; m._playPendingAt = pend;   // #1270: one play() at a time (above)
            const aLog = FM.audioHealth && FM.audioHealth.log;
            if (aLog) FM.audioHealth.log(m, now, 'play() from ' + local.toFixed(3) + ' (seek from ' + fromCt.toFixed(3) + ', readyState ' + m.el.readyState + ')');
            m.el.play().then(() => {
              if (m._playPendingAt === pend) m._playPendingAt = 0;
              m._playRefusedAt = 0;
              const waited = performance.now() - pend;
              if (aLog) FM.audioHealth.log(m, null, 'play() started after ' + Math.round(waited) + 'ms');
              if (waited > 100 && m._resumedAt) m._resumedAt = performance.now();   // #1270: a late start opens silent again, from when it really starts
            }, e => {
              if (m._playPendingAt === pend) m._playPendingAt = 0;
              m._playRefusedAt = now;
              if (aLog) FM.audioHealth.log(m, null, 'play() refused: ' + ((e && e.name) || 'error'));
              try { if (FM.audioHealth) FM.audioHealth.refused(m, e); } catch (_) {}
            });   // re-entered the window → resume; a refusal is recorded, not swallowed (queue 786)
          }
          else {
            // speed RAMP: follow the keyframed curve live; the trim rides on top of it.
            const base = Math.min(16, Math.max(0.0625, (FM.evalProp(layer.speed, FM.time) || 1) * (FM.previewRate || 1)));
            /* A 1x clip keeps its pitch while the trim below nudges its rate; a sped-up one resamples, as queue 916
               asked. Every frame, because a speed ramp or a preview-rate change can carry a clip across 1x
               mid-play; it only writes when the answer changes (queue 690 — see FM.pitchForRate). */
            if (FM.pitchForRate) FM.pitchForRate(m.el, base);
            /* ============ THE SCRATCHY-AUDIO FIX (queue 148) ============
             * Ezra: "the audio i import is making a realy scratchy popping noise that hurts my ears
             * when im trying to play back stuff, this is related to the long on going lag issues."
             * MEASURED in a real browser (tests/_ratechurn.html), four seconds of playing ONE plain
             * audio clip — no effects, speed 1, nothing else in the project:
             *     208 of 240 sync decisions were a trim
             *     playbackRate was rewritten 221 times — FIFTY-FIVE TIMES A SECOND
             *     the rate wandered across the full ±10% band and sat pinned at the ceiling
             *     |err| had a median of 60ms and never converged
             * `preservesPitch` defaults to true, so a media element answers a rate change with a
             * TIME-STRETCHER, not a resample. Re-priming a WSOLA stretcher 55 times a second is
             * audible, and what it sounds like is scratchy. No sample is ever dropped, so none of
             * this showed up in the seek counter or as a hole in the waveform — which is why five
             * separate readings of this file found nothing.
             * (Since queue 916 preservesPitch is OFF on a sped-up clip — his rule is that a sped-up clip
             * sounds sped up, as the export always did — so there a write is a plain resample and a trim
             * is a pitch bend. A 1x clip keeps its pitch again since queue 690, because a +10% trim
             * resampled is 1.65 semitones sharp. Rate-limiting the writes matters as much.)
             *
             * WHY IT NEVER CONVERGED, which is the actual defect. `el.currentTime` is not the
             * instantaneous audible position: it is latched to the last block the element handed the
             * audio device, so it sits a constant OUTPUT LATENCY behind — tens of ms, more on a busy
             * machine, which is exactly the link he drew to the lag. That constant is not drift, and
             * a proportional controller cannot remove a constant: it just leans on the throttle
             * forever. So the loop asked for +10% permanently and re-decided it every frame.
             *
             * Two changes, and neither weakens real drift correction:
             *   1. Learn the constant and subtract it. A slow EMA (~1.7s) absorbs a fixed offset
             *      completely, while genuine drift — which accumulates — outruns it and still leaves
             *      a residual for the trim to work on.
             *   2. Rate-limit the trim WRITES. Closing a 100ms error at 10% takes a full second, so
             *      re-deciding it 55 times inside that second buys nothing and costs a stretcher
             *      re-prime each time. A change in `base` (a speed ramp, a preview-rate change) is
             *      the user asking for a rate and is still honoured on the very next frame.
             * ============================================================================ */
            const rawErr = local - (m.el.currentTime || 0);
            /* DON'T LEARN THE LATENCY UNTIL THE ELEMENT IS ACTUALLY RUNNING (queue 148). See
               SYNC_WARMUP: seeding from a spin-up sample teaches the controller a latency that is too
               small, and everything after it reads as the sound being late. Skipping the correction
               for a quarter-second of the element's own playback costs nothing — real drift needs far
               longer than that to become audible — and removes a pitch ramp on every single play. */
            const ct = m.el.currentTime || 0;
            /* #1270: still loading or seeking: hold (FM._syncLoadHold). The warm-up starts when it can play, not before. */
            const loadHeld = FM._syncLoadHold(m, now);
            if (!loadHeld && m._warmCt == null) m._warmCt = ct;
            if (loadHeld) {
              /* correct nothing and learn nothing; the volume/fade reconcile below still runs */
            } else if (!FM._syncShouldLearn(m, ct)) {
              /* Note the base but correct NOTHING. Deliberately not a `return`: the volume/fade
                 reconcile below runs every tick, and skipping it here would freeze a fade for the
                 first quarter-second of every clip — trading an audible pitch ramp for an audible
                 volume one. */
              m._baseRate = base;
            } else {
            /* ⚠️ TAKE THE DE-BIASED ERROR BEFORE A SEEK THROWS THE BIAS AWAY (queue 493). The recorded
               sample used to be computed at the BOTTOM of this block as `rawErr - m._errBias` — and on
               a seek tick the seek has already set `_errBias = null` a few lines below, so that
               subtraction is `rawErr - 0` and what got stored was the RAW error, output latency and
               all. That is the very constant v11.70 identified and removed, put straight back into the
               "worst" figure the report prints. Computed once, here, from the bias the controller is
               actually acting on. */
            /* #1270: a first sample over SYNC_HARD is a stall, not a latency: it is acted on with no bias, never seeded (FM._syncMaySeed) */
            const seedRefused = (m._errBias == null || !isFinite(m._errBias)) && !FM._syncMaySeed(rawErr);
            const step = seedRefused ? { deBiased: rawErr, fresh: false }
              : FM._syncBiasStep(m, rawErr, FM._syncMayLearn(m, rawErr));   // a stall is corrected, not learned (queue 690)
            if (m._mes) FM._mesRampNote(m, rawErr, local, step.fresh);   // #663: since the re-seed, did the error ramp in or step?
            let plan = FM.mediaSyncPlan(step.deBiased, base, m._syncAt == null ? Infinity : now - m._syncAt);
            /* #845 (the pre-ship review's B2 and its refuter, 22 Oct): a routed clip is never rate-trimmed (below), so the trim band
               would be a place its sound stays late for good — a 200 ms stall left it 200 ms behind until the clip ended. There, a lag
               over 0.1 s, or one that has stayed out of the dead band for a second, is corrected by the (de-clicked) seek instead, no
               more often than SEEK_MIN_GAP. In-band jitter never seeks. */
            let mesRule = false;
            if (m._mes && plan.action === 'trim') {
              if (!m._mesOutAt) m._mesOutAt = now;
              if ((Math.abs(step.deBiased) > 0.1 || now - m._mesOutAt >= 1000) && !(m._syncAt != null && now - m._syncAt < SEEK_MIN_GAP)) { plan = { action: 'seek', rate: base }; mesRule = true; }
              /* #663 (finding 2 of the 23 Oct hunt, as its refuter corrected it): a routed seek that did not fix it is not repeated.
                 See FM._mesRepeatIsLatency: the same error back after the re-seed is latency the seed missed, so it joins the bias. */
              if (mesRule && FM._mesRepeatIsLatency(m, step.deBiased, now)) {
                m._errBias += step.deBiased; m._mesAdopted = (m._mesAdopted || 0) + step.deBiased; m._mesAdopts = (m._mesAdopts || 0) + 1;
                FM.playbackStats.adoptions++;
                m._mesOutAt = 0; plan = { action: 'hold', rate: base }; mesRule = false;
              }
            } else if (m._mesOutAt) m._mesOutAt = 0;
            if (plan.action === 'seek') {
              if (FM.refreshHold) FM.refreshHold(m);   // #202 H5: the dip this seek makes holds the frame from just before it
              FM._noteSyncSeek(m);
              if (FM.audioHealth && FM.audioHealth.log) FM.audioHealth.log(m, now, 'seek ' + (m.el.currentTime || 0).toFixed(3) + ' -> ' + local.toFixed(3) + ' (error ' + Math.round(step.deBiased * 1000) + 'ms' + (seedRefused ? ', not a latency' : '') + ')');   // #1270
              m.el.currentTime = local; m._syncAt = now; FM.playbackStats.seeks++;
              if (m._mes) FM.playbackStats.routedSeeks++; else FM.playbackStats.plainSeeks++;
              /* #663: remember what a routed seek was meant to fix, for FM._mesRepeatIsLatency; any other seek closes that window */
              if (mesRule) { m._mesSeekAt = now; m._mesSeekErr = step.deBiased; m._mesAdopted = 0; } else m._mesSeekAt = 0;
              /* #845 (the audio hunt's refuter, N1): a drift seek jumps a waveform that is PLAYING to an arbitrary sample, the click
                 play() and wrapTo() de-click, missed here since v6.05. The restart fades in over 45 ms (declickGain) through el.volume;
                 on an iPhone, where el.volume cannot be set, only a clip with a level stage (m._boost) fades, and an effect-only clip
                 at 100 % has none, so there the restart is not softened (the review's N6: a hard zero first would be its own click). */
              m._resumedAt = now; m._mesOutAt = 0; try { m.el.volume = 0; } catch (e) {}
            } else if (plan.action === 'trim' && !m._mes) FM.playbackStats.trims++;
            /* #845 (#663, his iPhone): an element routed into Web Audio (m._mes: an effect, a boost, or an iPhone level) is never
               rate-trimmed. WebKit mishandles every rate write on one: older builds keep reading the element's sound at its own rate
               into a one-second buffer drained at 1x, so it runs dry or overflows (bug 240405, "choppy"); newer ones tear the tap down
               and rebuild it on each write, a gap every time, and the pitch-kept path is still choppy (bug 311000, reopened June
               2026). So a routed clip holds its base rate exactly, and drift past the seek threshold is corrected by the seek alone,
               de-clicked above. A clip that is not routed is trimmed exactly as before. */
            const want = m._mes ? base : plan.rate;
            const baseMoved = Math.abs((m._baseRate == null ? base : m._baseRate) - base) > 1e-4;
            m._baseRate = base;
            if (Math.abs((m.el.playbackRate || 1) - want) > 1e-4 &&
                (baseMoved || plan.action === 'seek' || now - (m._rateAt || 0) >= RATE_WRITE_GAP)) {
              m.el.playbackRate = want; m._rateAt = now; FM.playbackStats.rateWrites++;
              if (FM.audioHealth && FM.audioHealth.log) FM.audioHealth.log(m, now, 'rate ' + want.toFixed(3) + ' (error ' + Math.round(step.deBiased * 1000) + 'ms)');   // #1270
            }
            /* The error the controller actually acted on, bias removed. Rolling window, not a
               first-600 cap (queue 491) — see FM._noteSyncError.
               NOTHING IS RECORDED ON THE TICK THAT LEARNS THE BIAS (queue 493): the bias is set to the
               raw error itself there, so the de-biased value is exactly 0 by construction. Storing it
               dropped a guaranteed zero into the list after every seek and at the start of every clip,
               pulling the median toward a number that describes the arithmetic rather than the audio. */
            if (!step.fresh) FM._noteSyncError(Math.abs(step.deBiased), now);
            }
          }
          // Reconcile volume/mute every tick (fadeMul = 1 when there are no fades) so a volume/fade
          // edit mid-playback takes effect immediately instead of sticking.
          const lvl = FM.layerVolume(layer, FM.time) * FM.fadeMul(layer, FM.time - layer.start, layer.duration);
          const vol = lvl * declickGain(layer, FM.time, m, now);   // keyframed volume animates on forward clips; the last term is the edge de-click (#148)
          // A soloed layer silences the others' AUDIO too, matching the picture (compositor) and the
          // exported soundtrack (exporter buildAudioMix). Mute rather than pause so un-soloing resumes
          // instantly without a re-seek.
          /* ⚠️ …AND A LEVEL OF ZERO IS el.muted, NOT el.volume = 0 (queue 690, audio hunt). The mute button,
             a volume of 0 and a fade at its silent end all used to reach the element as `muted = false;
             volume = 0` — and on an iPhone a page cannot set el.volume at all (it always reads 1), so the
             muted clip played at FULL level while he edited. Extract Audio and Remove Vocals both mute the
             original, so on the phone he heard the sound twice, or the vocals stayed in. el.muted IS
             settable on iOS. `lvl` leaves out the de-click, whose zero lasts one tick and is not a mute. The
             level stage, if the element has one, goes to 0 too, in case an engine lets a routed element's
             audio past el.muted. */
          if (FM.soloSilenced(layer) || !(lvl > 0)) {
            m.el.muted = true;
            if (m._boost && FM.audioFxLive && FM.audioFxLive.setBoost) FM.audioFxLive.setBoost(layer, 0);
          }
          else {
            m.el.muted = false;
            /* SPLIT AT UNITY (queue 195). `el.volume` cannot go above 1 — assigning 2 throws
             * IndexSizeError and the value stays 1 — so everything up to unity stays here, where
             * fades, solo, mute and the de-click already live and keep working untouched, and only
             * the part ABOVE unity is handed to the Web Audio boost stage. The two multiply, so the
             * result is the volume asked for without reimplementing any of the above. A layer at or
             * below 100% never reaches setBoost and is never routed into Web Audio at all. */
            m.el.volume = Math.max(0, Math.min(1, vol));
            /* ⚠️ THE BOOST MUST BE WRITTEN ON EVERY TICK, NOT ONLY WHEN THE LEVEL IS ABOVE UNITY
             * (queue 886). The split above is right: el.volume carries everything up to 1 and the
             * boost node carries the rest, and the two multiply. But guarding the WRITE on `vol > 1`
             * meant that as soon as a fade took the combined level to or below unity, the boost node
             * simply KEPT whatever it last held — and setBoost floors at 1 by design, because
             * attenuation is el.volume's job. So a 300% clip with a 2s fade-in started at full boost
             * (sync() seeds it from the RAW layer volume, with no fade applied), and at half a second
             * in the audible gain was 0.75 x 3.0 = 2.25 where it should have been 0.75 — about 9.5dB
             * too loud — until the level crossed 1.0, at which point setBoost finally ran and dropped
             * it from 3.0 to ~1.0 in one step. Loud, then a lurch, then a climb.
             * The exporter never had this: it schedules one gain of layerVolume x fadeMul across the
             * whole range (js/exporter.js), so the file and the preview disagreed — and the FILE was
             * right, which is the worse way round for judging a mix.
             * Gated on m._boost rather than on the level, so only layers that actually own a boost
             * stage pay for it — and those were already paying it on every tick above unity. */
            if (m._boost && FM.audioFxLive && FM.audioFxLive.setBoost) FM.audioFxLive.setBoost(layer, vol);
          }
          /* DID IT ACTUALLY MAKE A SOUND? (queues 95, 96, 663 — all three end on "this needs a number
             from HIS phone".) Everything above measures how well the sound is SYNCHRONISED; nothing
             measured whether it was playing at all. A stalled element leaves no trace in any counter
             here — no seek, no trim, no dropped frame — and "it cuts in and out" is what that sounds
             like. js/audio-health.js does the judging; this line only reports the app's own view of
             whether this element ought to be audible right now. */
          if (FM.audioHealth) FM.audioHealth.note(m, now, !m.el.muted && vol > 0, layer.id);   // the id, so the report can say WHICH clip (queue 849)
        } catch (e) {}
      }
    });
    _syncPrevT = FM.time;   // the next tick can tell whether it ran across a seam (queue 690)
  }

  /* How long the transport will wait for sound before giving up and starting anyway (queue 95).
   * 400ms comfortably covers the ~200ms measured start-up while staying short enough that a silent
   * or blocked clip does not feel stuck. */
  const START_WAIT_MS = 400;
  /* …and how long for an element that was COLD at the press (#202 H2: readyState below 3, or a seek in flight, sampled before
     Play's own seek). Only while it has not advanced, and never once its play() is refused, so a blocked clip still starts at once. */
  const START_WAIT_COLD_MS = 2000;
  let _startWait = null;
  FM._startWaitHeld = function () { return !!_startWait; };   // #202 VIDEO line: the probe leaves the start hold out of its clocks

  function tick() {
    if (!FM.playing) return;
    const P = FM.scene.project;
    clockAdopt();                 // free unless a context appeared since the last frame
    /* Still waiting for the audio to actually begin? Re-anchor to the CURRENT frame each pass, so no
     * time elapses and the sync controller has nothing to correct — rather than letting the playhead
     * run ahead of the sound and then dragging the sound up to it by playbackRate. */
    if (_startWait) {
      const W = _startWait, nowW = performance.now();
      const started = W.els.some(w => (w.el.currentTime || 0) > w.from + 0.008);
      /* #202 H2: held while any element is inside its own deadline and was not refused */
      const holding = W.els.some(w => !(W.refused && W.refused.has(w.el)) && nowW <= w.until);
      if (started || !holding) {
        _startWait = null;
        /* #202 N2: the reversed clips' voices leave with the transport, the way FM.play() starts them when nothing holds the
           start. Whenever the project has a reversed clip, not only when the press found one due: one shown during the hold
           was started there, and is put back in step here. They leave from where the clock IS (the held frame plus the
           frame that saw the release): anchoring at the held frame itself threw that frame's time away, 0.2 s of transport
           against the wall clock on a 200 ms comp (v18.22's first ship, 'a comp that costs 200 ms a frame …'). A project
           with no reversed clip is not touched at all. */
        if (FM.audioPlay && FM.scene.layers.some(l => l.type === 'video' && l.reversed)) {
          FM.time = FM.clockNow(); clockAnchor(FM.time); FM.audioPlay.start(); clockAdopt();
        }
      } else {
        clockAnchor(FM.time);
        render(); FM.timeline.updatePlayhead(); updateReadout();
        rafId = requestAnimationFrame(tick);
        return;
      }
    }
    let nt = FM.clockNow();       // READ the clock; never accumulate into it
    // loop-region wrap (takes priority over end-of-timeline when looping). Guard the wrap TARGET:
    // a stale loopIn at/after the end would re-fire this branch every frame with no progress (hang).
    if (FM.loop && FM.hasLoopRegion() && nt >= P.loopOut && P.loopIn < P.duration) {
      wrapTo(P.loopIn); rafId = requestAnimationFrame(tick); return;
    }
    if (nt >= P.duration) {
      if (FM.loop && P.duration > 0) {   // an empty timeline (duration 0) must fall through to pause, else the wrap spins forever at 100% CPU
        wrapTo(FM.hasLoopRegion() ? P.loopIn : 0);
        rafId = requestAnimationFrame(tick);
        return;
      }
      FM.time = P.duration;
      render(); FM.timeline.updatePlayhead(); updateReadout();
      FM.pause();
      return;
    }
    FM.time = nt;
    /* #202 G6 (his "the simple editor isn't lagging, but the complex editor is"): where a playing frame's time goes, by phase. The sink
       exists only while What's slow is measuring (js/perf-probe.js, the FRAME line), so outside a Measure this is one property read. */
    const pS = FM._framePhaseSink, s0 = pS ? performance.now() : 0;
    if (performance.now() - _framesLook > 500) { _framesLook = performance.now(); FM.makeFrames(); }   // #1237: the clips it comes to next
    syncMediaToClock();                                   // sound first…
    if (FM.audioFxLive) FM.audioFxLive.applyAt(FM.time);   // keyframed audio-effect params follow the playhead
    if (pS) pS.syncMs += performance.now() - s0;
    // …picture second, and best-effort. Draw at most one canvas frame per PROJECT frame: whatever
    // the clock has already moved past is simply never drawn. Dropping frames is the correct
    // response to a comp that costs more than its frame budget — the alternative is to slow the
    // clock down to whatever the compositor can manage, which is the thing that used to shred the
    // audio. It also stops repainting an identical frame twice on a 60 Hz screen showing 30 fps.
    const fno = Math.floor(FM.time * (P.fps || 30) + 1e-6);
    if (fno !== _lastDrawnFrame) {
      if (_lastDrawnFrame >= 0 && fno > _lastDrawnFrame + 1) FM.playbackStats.drops += fno - _lastDrawnFrame - 1;
      _lastDrawnFrame = fno;
      FM.playbackStats.renders++;
      const _t0 = performance.now();
      render();
      /* THE FRAME INTERVAL, now that the estimator judges playback against the PROJECT frame time
       * rather than the display interval (see notePlaybackCost). Withholding it was right while the
       * budget was 1000/60 — a 30fps comp renders every other rAF by design, so a healthy playback
       * would have read as permanently late — but it left the ladder watching only main-thread render
       * time during playback, which is the one thing that cannot see GPU or decode cost.
       * His first on-device sample is the proof: real gaps of p95 38ms and worst 494ms, 14 late frames
       * of 446, and the app's own avgGapMs reporting 0. Blind, on tier 0 of 6, in smooth mode.
       * Only CONSECUTIVE renders count — a gap spanning a pause, a seek or a tab switch is not a
       * frame interval, and feeding one would read a still hand as a struggling machine. */
      const _now = performance.now();
      if (pS) { pS.renderMs += _now - _t0; pS.renders++; }
      const _gap = (_lastPlayPaint && _now - _lastPlayPaint < 2000) ? (_now - _lastPlayPaint) : 0;
      _lastPlayPaint = _now;
      notePlaybackCost(_now - _t0, _gap);
    }
    if (pS) {
      const a = performance.now();
      FM.timeline.updatePlayhead();
      const b = performance.now();
      updateReadout();
      pS.playheadMs += b - a; pS.readoutMs += performance.now() - b; pS.ticks++;
      if (b - a > pS.playheadWorst) pS.playheadWorst = b - a;
    } else {
      FM.timeline.updatePlayhead();
      updateReadout();
    }
    rafId = requestAnimationFrame(tick);
  }

  FM.play = function () {
    if (FM.playing) return;
    if (FM._panelGlowOff) FM._panelGlowOff();   // the cursor glow stands down for playback (queue 286)
    if (FM.timeline && FM.timeline.stopMomentum) FM.timeline.stopMomentum();   // don't fight a timeline glide
    if (FM.time >= FM.scene.project.duration - 1e-3) FM.time = 0;
    FM.playing = true;
    _struggleHits = 0;      // a fresh run of frames — never inherit a count from the last one (queue 492)
    _framesLook = performance.now() + 500;   // #1237: the first second has the decoder to itself, then the frames of the clips ahead are made beside it
    _syncPrevT = null;      // pressing play crosses no seam: a clip opened here opens from silence (queue 690)
    /* `rateWrites` and `errs` are what queue 148 turned on, and they are not the same as `trims`.
   * A trim is a DECISION; a write is what the element actually hears, and `preservesPitch` makes a
   * write a PITCH change — 85 writes in four seconds is the scratchy warble he reported, and the
   * decision count did not show it. `errs` holds |sync error| samples so the report can give a
   * median rather than a worst case, which is the number that says whether sync is the problem at
   * all. Both are read by js/perf-probe.js, so his own device can answer the question this entry
   * has been asking his ears. */
  routedRecords.clear();
  FM.playbackStats = { syncs: 0, renders: 0, drops: 0, seeks: 0, trims: 0, rateWrites: 0, routedClips: 0, routedSeeks: 0, plainSeeks: 0, adoptions: 0, filmstripStandDowns: 0, seamPrimes: 0, resumeSeeks: 0, errs: [], errT: [] };
    /* The health watcher resets HERE with the sync counters (queue 849). It never did: reset() had no
       caller outside the suite, so played / with sound / CUT OUT / RESTARTED / events accumulated for the
       whole session while the sync and frame numbers beside them described only the last play. One report,
       two different windows, nothing saying so — and his 10 Sep paste is exactly that report. */
    if (FM.audioHealth && FM.audioHealth.reset) FM.audioHealth.reset();
    if (FM.audioHealth && FM.audioHealth.log) FM.audioHealth.log(null, performance.now(), 'transport: play at ' + (+FM.time || 0).toFixed(3));   // #1270
    _renderAvg = 0; _tierCooldown = 8; _dropFrom = 0; _climbFrom = 0; _bandHits = 0;   // let the first few frames settle before judging the machine, with no verdict pending from before
    /* …ended early the same way a step's settle is (Editing lags (a)): measured on his phone's shape (dpr 3, a 4x throttle,
       five warps on a video) eight frames of 350 ms were three seconds of stutter before the first judgement. */
    _coolMin = Infinity; _coolFrames = 0; _coolBudget = _tierCooldown * costBudgetMs();
    resizeCanvas();                                     // …and re-size the canvas into playback quality
    // Play is the user gesture that unlocks the AudioContext; route the effected clips before they start.
    if (FM.audioFxLive) { FM.audioFxLive.resume(); FM.audioFxLive.syncAll(); }
    /* #202 H2: the elements that were COLD when Play was pressed, and the ones whose play() this pass was refused. Both are read by
       the start wait below, and both belong to this pass only, so a late refusal from an earlier Play cannot end a later one's wait. */
    const coldEls = new Set(), refusedEls = new Set();
    FM.scene.layers.forEach(layer => {
      if (layer.type !== 'video') return;
      const m = FM.media.get(layer.id);
      if (!m) return;
      if (m.el) { m.el._fmSeamWarm = false; m.el._fmSeamPriming = false; }   // #663: warm or primed is per play pass
      m._playPendingAt = 0; m._loadHoldAt = 0;   // #1270: a pending play() or a load hold from an earlier pass does not hold this one
      const local = FM.layerLocalTime(layer, FM.time);
      if (local == null) { try { m.el.pause(); } catch (e) {} return; }
      // Forward clips play natively; reversed clips are drawn from the frame cache by tick.
      if (!layer.reversed) {
        /* THE OVERHANG. Past the source's real end there is nothing left to play, and calling play()
           on an ended element rewinds it to zero — which is the bug this guard exists for. Leave it
           paused and silent; the tick applies the same rule every frame from here. */
        if (FM.pastSourceEnd(m, local)) { try { m.el.pause(); m.el.muted = true; } catch (e) {} return; }
        /* NOT A SEEK ON EVERY PLAY (#202 H4). This wrote the raw edge `local` unconditionally, while a paused element sits on
           seekTargetFor(m, local), half a millisecond INSIDE the frame (FM.seekVideosToTime, FM.pause). The two differ by 0.5 ms, so
           neither Chrome's nor WebKit's same-time shortcut applied: every press of Play was a real decoder seek, a stall at the very
           moment the sound has to start. Now the same target as the paused seek, and the same guard at its exact width (an element
           trailing by under half a frame would otherwise start that far off, and the first warm sync sample keeps it as bias). An
           element with no frame yet is still sought, the guard's noFrame term. The sync clock is stamped either way. */
        try {
          /* #202 H2: COLD = nothing buffered ahead of the playhead yet, or a seek still in flight. Asked BEFORE this pass's own seek,
             which leaves every real element reading as seeking, so asked after it every element would be cold. `undefined < 3` is
             false, so a stand-in with no readyState counts as warm. A clip already judged undecodable (queue 129's blank clip) is
             never cold: it never starts and its play() never settles, so the long wait would freeze every press of Play for 2 s. */
          if (!m.undecodable && (m.el.readyState < 3 || m.el.seeking === true)) coldEls.add(m.el);
          const target = seekTargetFor(m, local);
          const noFrame = m.el.readyState < 2 && !m.el.seeking;
          if (noFrame || !(Math.abs((m.el.currentTime || 0) - target) < 0.001)) m.el.currentTime = target;
          m._syncAt = performance.now();
        } catch (e) {}
        // A new pass learns its own output latency from scratch (queue 148) — the offset from the
        // last one belongs to a different position, and on a phone often to a different device state.
        m._errBias = null; m._rateAt = 0; m._baseRate = null; m._warmCt = null;
        /* A sped-up clip sounds sped up (queue 916) — set on the element when it is made (js/media.js),
           and asserted again here so an element that reached the scene by any other route still does. */
        const base0 = Math.min(16, Math.max(0.0625, (FM.evalProp(layer.speed, FM.time) || 1) * (FM.previewRate || 1)));
        if (FM.pitchFollowsSpeed) FM.pitchFollowsSpeed(m.el);
        if (FM.pitchForRate) FM.pitchForRate(m.el, base0);   // a 1x clip keeps its pitch through the sync trims (queue 690)
        try { m.el.playbackRate = base0; } catch (e) {}
        /* Solo silences the others' audio, not just their picture — and a muted layer starts MUTED (queue 690):
           on an iPhone the el.volume = 0 below is ignored, so a muted clip used to open at full level. Its
           volume only, not its fade: the start wait below skips a muted element, and a clip fading in from
           silence must still hold the transport until its sound has begun. */
        m.el.muted = FM.soloSilenced(layer) || !(FM.layerVolume(layer, FM.time) > 0);
        // Pressing PLAY is the other place a waveform gets opened at an arbitrary sample — and the one
        // you hear most often. Start at zero; the sync tick's declickGain lifts it over 45ms. (#148)
        m._resumedAt = performance.now();
        m.el.volume = 0;
        // …and where el.volume is read-only (an iPhone) the level stage is what opens silent (queue 690).
        if (m._boost && FM.audioFxLive && FM.audioFxLive.volumeLocked && FM.audioFxLive.volumeLocked(m)) FM.audioFxLive.setBoost(layer, 0);
        /* A REFUSED play() IS THE REPORT (queue 786). On iOS the likeliest shape of "the song will not play at all" is
           play() rejecting — NotAllowedError without a gesture, NotSupportedError for a codec, AbortError when the
           element was torn down — and this catch used to swallow every one. "Your last playback" can only say what it
           was told, so it is told. */
        const played = m.el;
        m.el.play().catch(e => {
          /* #202 H2: an element whose play() was refused will never advance, so it stops holding the start at once */
          refusedEls.add(played);
          try { if (FM.audioHealth) FM.audioHealth.refused(m, e); } catch (_) {}
        });
      }
    });
    /* WAIT FOR THE SOUND BEFORE THE CLOCK RUNS (queue 95).
     * Measured: every press of Play started the transport immediately while the element carrying the
     * audio took ~200ms to produce any. el.currentTime sat at 0.000 for the first ~120ms and had
     * reached only 0.028s at t=222ms, with the playhead already at 0.220s — a gap peaking at 183ms.
     * That is UNDER the hard-seek threshold (350ms), so nothing ever seeked; instead the sync
     * controller pinned playbackRate at its +10% ceiling for 55 consecutive decisions, which is a
     * pitched-up catch-up at the start of every single play. That is the "audio does not play
     * smoothly" in this entry.
     * So the clock is held at the current frame until an element that is SUPPOSED to make sound
     * actually advances. The picture holds for those ~200ms instead of the sound being resampled —
     * the same trade every editor makes, and the one #69 already makes everywhere else.
     * The deadline is not optional: autoplay can be blocked, a device can be missing, a file can carry
     * no audio at all. If nothing has advanced by then the transport starts regardless, so this can
     * never hang playback. */
    _startWait = null;
    try {
      const waiters = [];
      FM.scene.layers.forEach(l => {
        const m = FM.media.get(l.id);
        if (!m || !m.el || m.el.muted) return;
        /* ⚠️ queue 823: ONLY SOMETHING THAT CAN REPORT PROGRESS MAY HOLD UP THE START. This wait watches
           each element's currentTime advance before letting the transport go, so sound and picture start
           together. An IMAGE's record has an element that never advances, so it could never satisfy the
           wait — and every press of play on a project made of photos, text and shapes sat still for the
           full timeout before anything moved. Measured as 0.4s, on every press. */
        if (typeof m.el.currentTime !== 'number' || !('play' in m.el)) return;
        if (m.kind && m.kind !== 'video' && m.kind !== 'audio') return;
        if (!FM.isLayerVisibleAt(l, FM.time)) return;
        if (!(FM.layerVolume(l, FM.time) > 0)) return;
        /* #202 H2: each element holds the start for its OWN time. A cold one gets START_WAIT_COLD_MS: when it outlasted the 400 ms,
           the clock ran on without it, the first warm sync sample learned the whole stall as output latency, and the clip played
           that far behind the playhead until the next Play. A warm one keeps the 400 ms. */
        waiters.push({ el: m.el, from: m.el.currentTime || 0, until: performance.now() + (coldEls.has(m.el) ? START_WAIT_COLD_MS : START_WAIT_MS) });
      });
      if (waiters.length) _startWait = { els: waiters, refused: refusedEls };
    } catch (e) { _startWait = null; }
    // Start the clock here, alongside the audio it has to agree with: audioPlay.start() anchors
    // reversed buffers to audioCtx.currentTime, so both take their origin from the same reading.
    // If that call is what CREATED the context, adopt it immediately after, at the same scene time.
    clockAnchor(FM.time);
    /* #202 N2 (the 21-22 Oct hunt): reversed clips play synthesized reversed audio, started off the audio context's own clock,
       and the start wait above holds only the transport. Started here while a cold clip held the start (up to
       START_WAIT_COLD_MS), the reversed sound ran on while the picture and every forward clip waited, and stayed that far
       ahead for the rest of the play. So while a wait is armed its voices are started by the tick that releases it, and
       the press only primes them: that is the tap iOS needs to start or resume the audio context, which the release
       frame is not (the review of 6 Nov). */
    if (_startWait) { if (FM.audioPlay && FM.audioPlay.prime) FM.audioPlay.prime(); }
    else if (FM.audioPlay) FM.audioPlay.start();
    clockAdopt();
    document.getElementById('btn-play').innerHTML = '<svg viewBox="0 0 24 24" class="tco" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';   // pause icon
    document.body.classList.add('fm-playing');      // the pill is the play control now (queue 364) — it has to be able to say it is playing
    rafId = requestAnimationFrame(tick);
  };

  /* ═══ #1237: FRAMES ARE MADE FOR THE CLIPS THE PLAYHEAD COMES TO FIRST ═════════════════════════════════════════════════════════════════════
   * Opening a project used to start the frames of every reversed and slow frame-blended clip at once, and Play waited for the last of them wherever
   * the playhead stood. Now they are made one clip at a time in the order of FM.framesInTurn (js/frames.js, which also says how many the memory
   * holds at once): when the project opens, when Play is pressed for those it would reach before they could be made, and for the next ones while it
   * plays. A clip the playhead reaches without its frames is played from the clip itself, sought frame by frame, as it always was when it had none;
   * one whose frames were still being made then gives that up, because the build has the clip's element and holds its sound. */
  const framesMissing = f => f.room && f.rec._fcMissed !== _playGen && !(f.rec.frameCache && !f.rec.frameCache.account) && !FM.frameCacheServes(f.layer);
  const framesTake = f => (f.frames || 1) * FM.frameMakeMs() / 1000 * (FM.previewRate || 1);   // seconds of the timeline that pass while they are made
  const soundMissing = f => f.own && f.layer.reversed && f.rec.audioBuffer === undefined && !!f.rec.file;   // own: one seen only through another layer is not heard
  // from t, the first clip that has no frames yet, when it or one after it would be on screen before its own were made, one after another (half as much again for the playing beside it)
  function framesToAwait(t) {
    const missing = FM.framesInTurn(t).filter(framesMissing);
    let work = 0;
    return missing.some(f => { work += framesTake(f) * 1.5; return work > f.wait; }) ? missing[0] : null;
  }
  const SOUND_AHEAD = 10;   // seconds: Play waits for the sound of a reversed clip that comes sooner than this, a later one's is read while it plays
  async function readSound(f) { f.rec.audioBuffer = await FM.decodeAudio(f.rec.file); }

  // Make what is about to be on screen, then play.
  FM.requestPlay = async function () {
    const gen = ++_playGen;   // any pause (i.e. any navigation) invalidates this request — see _playGen
    if (FM.audioCtx && FM.framesInTurn(FM.time).some(soundMissing)) { try { FM.audioCtx(); } catch (e) {} }   // the sound of these starts later than this tap, and iOS opens a context only inside one
    _framesAwaited++;
    try {
      for (let f; (f = framesToAwait(FM.time));) {
        await FM.ensureReverseCache(f.layer);                       // frames for video (#1234: of every moment the clip shows)
        if (gen !== _playGen) return;                               // …checked after EVERY await, not just the last
        if (!FM.frameCacheServes(f.layer)) f.rec._fcMissed = gen;   // none could be made: it plays from the clip itself
      }
      for (const f of FM.framesInTurn(FM.time)) {
        if (f.wait >= SOUND_AHEAD || !soundMissing(f)) continue;
        await readSound(f);                                         // audio for reverse
        if (gen !== _playGen) return;
      }
    } finally { _framesAwaited--; if (gen !== _playGen) FM.makeFramesSoon(); }   // given up: what was being made in the background made way for it (#1239)
    if (gen !== _playGen) return;
    FM.play();
  };

  let _makingFrames = null, _framesOpening = false, _framesLook = 0, _framesSoon = 0;
  function frameJob(finerDone) {
    if (_framesAwaited || FM._exporting || !FM.scene) return null;   // Play's own come first, and an export needs the memory
    const turns = FM.framesInTurn(FM.time);
    for (const f of turns) {
      if (FM.playing && soundMissing(f)) return { f: f, sound: true };
      if (!framesMissing(f) || f.rec._building) continue;
      if (FM.playing ? f.wait > framesTake(f) : f.wait > 0 || _framesOpening) return { f: f };   // playing: not one it would reach first. Paused: its own element is the picture, and a build moves it
    }
    if (FM.playing) return null;
    // #1239: one that has fewer frames than it could have by now, of what it shows, gets the others: the clip it gave them up to is gone, or it was cut shorter itself.
    for (const f of turns) {
      const fc = f.rec.frameCache;
      if (!f.plan || !f.room || !fc || !fc.account || f.rec._building || finerDone.has(f.rec)) continue;
      if (f.wait === 0 && !(f.layer.reversed && fc.w === f.plan.w)) continue;   // on the picture: only one that is drawn from nothing but its frames, and from these while the finer ones are made
      const could = FM.previewFrameShare(f.rec, FM.frameCacheLimits(), 'look');
      if (Math.min(could, f.need) >= f.has * 1.5) { finerDone.add(f.rec); return { f: f, finer: could }; }
    }
    return null;
  }
  // opening: the project has just come up, so the clip under the playhead is made too, first of all
  FM.makeFrames = function (opening) {
    if (opening) _framesOpening = true;
    if (_makingFrames) return _makingFrames;
    const finerDone = new Set();
    let job = frameJob(finerDone);
    if (!job) { _framesOpening = false; return Promise.resolve(); }
    return _makingFrames = (async function () {
      try {
        for (; job; job = frameJob(finerDone)) {
          const f = job.f, m = f.rec;
          if (job.sound) { await readSound(f); if (FM.playing && !_startWait && FM.audioPlay && FM.audioPlay.join) FM.audioPlay.join(); continue; }
          const was = m.frameCache, onScreen = () => { let on = false; FM.seenLayers(FM.scene).forEach((s, l) => { if (FM.media.get(l.id) === m && s.at.some(w => FM.time > w.from - 0.2 && FM.time < w.to)) on = true; }); return on; };
          /* Given up when the playhead gets to it: while it plays, and while he is paused too unless it was on screen when it began (an opening) or is drawn from the
             frames it has (finer): the picture is the clip's own, and the build is moving that. Not when he waits for this very clip, though: Play needs the frames he would
             give up. And when he waits for another's it is made after that one. */
          const still = f.wait === 0; let after = false;
          const stop = () => (after = _framesAsked.some(x => x !== m)) || !!FM._exporting || ((FM.playing || !(still || m.frameCache)) && _framesAsked.indexOf(m) < 0 && onScreen());
          try { await FM.ensureReverseCache(f.layer, { quiet: true, finer: job.finer, stop: stop }); } catch (e) {}
          if (after) finerDone.delete(m);   // asked for again at once, behind that one
          else if (job.finer ? m.frameCache !== was : FM.frameCacheServes(f.layer)) continue;
          else m._fcMissed = _playGen;   // given up, or none could be made: not again before the next Play or pause
          if (!FM.playing && !FM._exporting && FM.seekVideosToTime) FM.seekVideosToTime();   // and the clip back to where the playhead is
        }
      } finally { _makingFrames = null; _framesOpening = false; }
    })();
  };
  // …and a moment after a stop, or after a clip that had frames has gone (what it held may be another's), if nothing has changed by then
  FM.makeFramesSoon = function () {
    const scene = FM.scene, clips = () => FM.scene.layers.filter(FM.playsFromFrames).map(l => l.id).join(), was = clips();
    clearTimeout(_framesSoon);
    if (was) _framesSoon = setTimeout(() => { if (FM.scene === scene && clips() === was && !FM.playing && !(FM.home && FM.home.isOpen && FM.home.isOpen())) FM.makeFrames(); }, 1500);
  };

  FM.pause = function (o) {
    const wasPlaying = FM.playing;   // read before it is cleared: only a stop from PLAYBACK has to move the picture (below)
    _lastPlayPaint = 0;   // a resume must not read the pause as a frame interval (queue 202)
    _startWait = null;            // never let a stale wait outlive the pass that created it
    FM.playing = false;
    _playGen++;                 // cancels any requestPlay still waiting on a decode (see _playGen)
    CLK.on = false;                                             // the transport clock stops with the transport
    if (rafId) cancelAnimationFrame(rafId);
    FM.time = FM.snapFrame ? Math.min(FM.snapFrame(FM.time), Math.max(FM.time, FM.scene.project.duration || 0)) : FM.time;   // land ON a frame, never between two, and never past the end (a clip at 1.4 times ends between two)
    if (FM.inspector && FM.inspector.syncKeyframeNames) FM.inspector.syncKeyframeNames();
    if (FM.audioPlay) FM.audioPlay.stop();
    if (wasPlaying) FM.makeFramesSoon();   // #1237: what the next Play would wait for
    FM.scene.layers.forEach(layer => {
      const m = FM.media.get(layer.id);
      if (m && m.el && m.el.pause) { try { m.el.pause(); m.el.muted = true; } catch (e) {} }
    });
    // Written on STOP, never per frame: a localStorage write inside the tick would be the very
    // main-thread stall this is here to detect.
    if (wasPlaying && FM.audioHealth && FM.audioHealth.log) FM.audioHealth.log(null, performance.now(), 'transport: stop at ' + (+FM.time || 0).toFixed(3));   // #1270
    if (FM.audioHealth) FM.audioHealth.save();
    document.getElementById('btn-play').innerHTML = '<svg viewBox="0 0 24 24" class="tco" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>';   // play icon
    document.body.classList.remove('fm-playing');
    // Stopped = you're looking at a frame, so put every pixel back. This is the visible "it sharpens
    // when you pause" moment, and it's the whole reason dropping quality during motion is acceptable.
    if (wasPlaying || !(o && o.unseen)) resizeCanvas();   // #508, `unseen`: this project is being left, and its picture is not drawn whole once more for nobody to see
    // Review play: any stop (button, space, end-of-timeline) returns the playhead to where review
    // started, so previewing never loses your working position.
    if (FM._reviewing) {
      FM._reviewing = false;
      const back = FM._reviewFrom; FM._reviewFrom = null;
      if (back != null && FM.setTime) FM.setTime(back);
    }
    /* ═══ THE PICTURE STOPS WHERE THE PLAYHEAD STOPS (queue 690, fifth hunt) ═══════════════════════════════
     * His brief: "go re audit, find some bugs coz theres a shit load". A clip with sound runs BEHIND the
     * transport while it plays, and on purpose: the sync controller learns that offset as the element's
     * output latency and keeps it (_syncBiasStep, SYNC_WARMUP — queue 148 measured ~87 ms on a real import,
     * his phone a 158 ms median). Pausing snapped the playhead to a frame above and then paused every
     * element WHERE IT WAS, with no seek — so the picture he stopped on was 2 to 9 frames before the
     * playhead (measured: stopped at frame 39, the preview showed 30). Shapes, text, the timecode, a split,
     * a keyframe, a bookmark and the export all use the playhead, so what he chose a cut by was not where
     * the cut went, and the next press of . jumped several frames at once.
     * So a stop from playback seeks every clip onto the playhead's frame; the 'seeked' listener repaints
     * it. EXACT, because the element stops anywhere inside a frame and the ordinary half-frame guard would
     * let one 10 ms short of the target keep showing the frame before it. What he sees: on pause the video
     * catches up the few frames it was trailing by, onto the frame the timecode already says.
     * Not while exporting — the exporter owns every element's seeks then (#47). Only after playing: a
     * pause on a paused transport is how a dozen callers say "make sure it is stopped", and their elements
     * are already where setTime put them. */
    if (wasPlaying && !FM._exporting && FM.seekVideosToTime) FM.seekVideosToTime({ exact: true });
    if (FM.syncReviewButton) FM.syncReviewButton();   // revert the far-right button from ■ Stop back to the view icon
  };

  FM.togglePlay = function () { FM.playing ? FM.pause() : FM.requestPlay(); };

  /* ═══ LEAVING THE APP STOPS PLAYBACK (queue 690, fifth hunt) ═══════════════════════════════════════════════
   * Nothing listened for the page going to the background while playing. The browser stops calling
   * requestAnimationFrame, so tick() stopped — but FM.playing stayed true and FM.clockNow() kept counting
   * wall time, so he checked a message and came back to a playhead that had leapt on by however long he
   * was away (or run off the end and stopped), his place gone. On the PC the other half was audible: the
   * rule that stops a clip at its cut lives in syncMediaToClock, which only tick() calls, so a background
   * tab played a trimmed clip's sound on past its cut until its source ran out (measured: cut at 1.50 s,
   * still sounding at 3.40 s). js/audio-health.js already assumed the opposite — "Playback is torn down
   * without the stop button ever being pressed" — and voice recording stops on the same two events
   * (js/voice-rec.js bgStop). A hidden visibilitychange and pagehide are the two iOS Safari actually
   * delivers on the way out. An ordinary stop, so review play returns to where it started, as it does for
   * every other stop. #1379: and a Play that is still waiting for frames is given up, or it would start while he is away. */
  document.addEventListener('visibilitychange', () => { if (document.hidden && (FM.playing || _framesAwaited)) FM.pause(); });
  window.addEventListener('pagehide', () => { if (FM.playing || _framesAwaited) FM.pause(); });

  /* ⚠️ TAP THE CANVAS WHILE THE EFFECTS MENU IS OPEN → PAUSE (queue 538). Ezra: *"Make it so if you tap
     the canvas when in the effects menu it pauses the playback, make it have a nice pause animation and
     a little pause button appears briefly before fading away"*.
     SCOPED, exactly as he wrote it — *"when in the effects menu"*. This is NOT a blanket tap-to-pause on
     the canvas: outside that menu a canvas tap selects and drags layers, and turning every one of those
     into a pause would break the editor.
     ⚠️ ONE TAP DOES ONE THING. Since queue 401 a tap outside the menu shuts it (deselectOnEmptyTap, below), and
     this ran beside that: a tap while the transport played paused AND shut the menu, and a tap while the menu
     played the layer by its own loop, which is what it does from the moment it opens, only shut it, so the
     pause he asked for was never seen. Now that one place asks here first: something plays → it stops, the
     glyph blooms and the menu stays; nothing plays, or nothing in the picture can move → the tap shuts the
     menu, as he asked in queue 401.
     ⚠️ Only while PLAYING. A tap on a paused canvas that bloomed a pause glyph would be a lie. */
  (function () {
    /* ⚠️ ASKED FROM THE DOCUMENT'S LISTENER, NOT FROM ONE ON THE CANVAS OR ITS WRAPPER — and this cost two wrong
       attempts, so it is worth writing down: something on the way into the menu rebuilds the canvas area, so a
       listener held on a node from load time is on a corpse by the time this is used. The `closest` check keeps
       the scope exactly where he put it: taps on the canvas area, not on the sheet below it. */
    const fx = document.getElementById('pause-fx');
    /* Re-tapping mid-fade has to RESTART the bloom, not be swallowed by the animation still running —
       "it cannot be left stuck on screen if you tap again mid-fade". Removing the class and forcing a
       reflow before re-adding is what makes the browser start the keyframes over. */
    FM.flashPause = function () {
      if (!fx) return;
      fx.classList.remove('on');
      void fx.offsetWidth;          // reflow: without this the re-added class is a no-op mid-animation
      fx.classList.add('on');
    };
    const fxMenuOpen = () => {
      if (FM.fxSheetOpen && FM.fxSheetOpen()) return true;   // either browser: the audio effects' is a menu too (queue 810)
      const root = document.getElementById('fx-browser');
      if (!root) return false;
      if (root.classList.contains('hidden')) return false;
      return getComputedStyle(root).display !== 'none';
    };
    FM._fxMenuOpen = fxMenuOpen;    // suite seam: the real condition, not a copy of it
    /* a press at T while a menu is open: true when it stopped something, and the menu then stays */
    FM.fxTapPause = function (t) {
      if (!t || !t.closest || !t.closest('#canvas-wrap') || !fxMenuOpen()) return false;   // the canvas area only — not the sheet
      const ran = FM.playing; if (ran) FM.pause();   // …and the menu's own loop with it: a Play that was still waiting for its frames when the menu opened runs beside it
      if (!(FM.fxBrowser && FM.fxBrowser.pauseLoop && FM.fxBrowser.pauseLoop()) && !ran) return false;
      FM.flashPause();
      return true;
    };
  })();

  // Review play (▶ at the far right of the transport): preview from the current frame, then snap back
  // to it when you stop — "play without moving the playhead". A second press stops + restores.
  FM.reviewPlay = function () {
    if (FM.playing) { FM.pause(); return; }
    FM._reviewFrom = FM.snapFrame ? FM.snapFrame(FM.time) : FM.time;
    FM._reviewing = true;
    // if playback never actually starts (a cache decode rejects), clear the flags so a later unrelated
    // pause() can't apply this stale review-origin and yank the playhead.
    Promise.resolve(FM.requestPlay()).catch(() => { FM._reviewing = false; FM._reviewFrom = null; });
  };

  // Re-anchor live audio to the current scene state mid-playback. Forward clips reconcile every frame
  // in tick(); reversed clips synthesize their audio once in audioPlay.start(), so a volume / mute /
  // fade / visibility / delete change needs that rebuilt to be heard. No-op unless something is playing
  // AND a reversed clip exists (so the common forward-only case stays free). (#6,#7,#8)
  FM.reconcileAudio = function () {
    // Routing follows the scene whether or not anything is playing, and whether or not a reversed clip
    // exists — so it runs ahead of both guards below. It self-skips layers with no audio effects.
    if (FM.audioFxLive) FM.audioFxLive.syncAll();
    if (!FM.playing || !FM.audioPlay) return;
    // No reversed clips left → STOP, don't just return. Un-reversing the last one used to leave its
    // AudioBufferSourceNode running to the end of the buffer, so the backwards audio played on top of
    // the element's forward audio that tick had meanwhile resumed.
    if (!FM.scene.layers.some(l => l.type === 'video' && l.reversed)) { FM.audioPlay.stop(); return; }
    FM.audioPlay.start();
  };

  /* THE FADE STRIPS' OWN RECONCILE (queue 894). A fade changes the envelope on a clip's gain and nothing else —
   * not which buffer plays, not where it is, not the effect routing — but the strips used to call
   * reconcileAudio() on every pointermove, and while playing that restarts EVERY reversed clip: its source cut
   * mid-sample and re-spliced, its effect chain (a reverb's Convolver and impulse response included) thrown away
   * and rebuilt, ~60 times a second. Heard as a buzz, un-reversed clips being clean. So a fade only retunes the
   * live voices. Forward clips need nothing here: the playback tick re-reads fadeMul every frame. */
  FM.reconcileFades = function () {
    if (FM.audioFxLive) FM.audioFxLive.syncAll();   // cheap and a no-op for a fade (queue 885) — kept so routing never lags
    if (FM.playing && FM.audioPlay && FM.audioPlay.retune) FM.audioPlay.retune();
  };

  /* ---------- layers ---------- */
  // Default length for a layer with no length of its own (photo, text, shape, drawing). Video keeps
  // its own duration. Settings owns the value; this clamps it so a hand-edited pref can't spawn a
  // zero-length or absurd layer.
  FM.defaultLayerDuration = function () {
    const v = FM.settings ? +FM.settings.get('layerDuration') : 5;
    return (isFinite(v) && v > 0) ? Math.min(60, v) : 5;
  };
  /* THE single place a new layer enters the scene. It exists because eight creators each did
   * `FM.scene.layers.unshift(layer)` by hand and only two of them — addEmptyGroup and groupSelection
   * — remembered to nest into the open group. Everything else (text, shapes, paths, camera, null,
   * adjustment, captions, imported media) landed with parent null, and the timeline's Edit Group view
   * filters on `inSubtree(layer, gctx)`, so a parentless layer is in NO subtree and never got a row.
   *
   * Measured in the running app: layers went 3 → 4 → 5 while the timeline stayed at 2 rows, with no
   * empty-state message either. The layer was selected and visibly drawn on the canvas but had no
   * clip — it could not be trimmed, moved in time, split, reordered or keyframed from the timeline,
   * and it was not really in the group, so animating the group afterwards left it behind. On a phone
   * the timeline IS the layer list, so it was unreachable until you happened to back out.
   *
   * A helper rather than eight more copies of the line, precisely so the ninth creator cannot forget
   * it. `!layer.parent` is deliberate: a caller that has already chosen a parent keeps it. */
  /* WHERE the Add row is sitting (queue 294, clause 5). An index into scene.layers: 0 puts it above
   * everything, layers.length puts it at the bottom. This is the whole of "the actual cool
   * functionality part" of his idea — "you can drag that first and then add stuff and when you do add
   * something it'll just go below the add one" — because the row draws at this index and new layers
   * land at it, which leaves the row sitting directly above whatever you just made.
   * It lives here rather than in the timeline because the timeline is a VIEW: the add path has to know
   * the number even when the timeline has not been built (a fresh project, an AI op, an import). */
  FM.addAt = 0;
  /* Moves the marker and shows it moving. A shortcut whose only feedback is a line jumping somewhere
     off-screen is a shortcut nobody trusts, so it scrolls the marker into view after the rebuild. */
  function moveAddMarker(to) {
    if (FM.groupContext) return;
    FM.addAt = to;
    FM.clampAddAt();
    if (FM.syncAddSwitch) FM.syncAddSwitch();   // the switch shows WHERE the row is, so it follows every move (queue 373)
    if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
    else if (FM.refreshAll) FM.refreshAll();
    const el = document.querySelector('.tl-addrow');
    if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (_) {} }
  }
  FM.moveAddMarker = moveAddMarker;   // exposed so the suite drives the same path the key does

  /* THE ADD-ROW SWITCH (queue 373, clauses 4-7). His words: "if the switch is facing up it's at the top,
     if it's facing down it's at the bottom, if it's anywhere in the middle the switch will gradually move
     closer from the top to the bottom depending on how far down you've moved the add row button, and
     press it while it's mid way just forces it in the direction it's furthest from, so if it's close to
     the top you press the switch and it goes to the bottom."
     The proportion is real and needed nothing invented: FM.addAt is a boundary index clamped
     0..layers.length, and the add row is already draggable to any boundary. So the knob's offset is
     literally addAt / layers.length — 0 at the top, 1 at the bottom, and every drag position in between
     lands where it should without a special case.
     "The direction it's furthest from" is why this is `p < 0.5 ? bottom : top` rather than a flip: at 0.4
     the far end is the BOTTOM, so it goes down; a plain toggle would send it up. */
  function addSwitchProportion() {
    const n = (FM.scene && FM.scene.layers) ? FM.scene.layers.length : 0;
    if (!n) return 0;                                   // nothing to sit between — it is at the top
    /* MID-DRAG, THE LIVE INDEX WINS (queue 438). A layer reorder is deferred — nothing is committed
       until the drop — so `FM.addAt` is stale for the whole gesture while the add row is visibly
       sliding on screen. js/timeline.js publishes where the row currently SITS as `FM.dragAddAt`, on
       the same lifetime as `FM.dragLayerId`, and this prefers it while it exists. Reading it rather
       than writing addAt is what keeps a cancelled drag from leaving a half-applied index behind. */
    /* ⚠️ WITH A LAYER IN HAND, THE SWITCH IS THAT LAYER'S LEVEL (queue 924 — his fifth report). Ezra: "When you
       drag any layer, it should, the level of where the switch is should resemble where that layer is in the
       project. And also it should update live." Everything above this comment made the switch follow the ADD
       ROW during a layer drag, and the add row only moves when the layer crosses it — so for most of a drag the
       switch sat still, and each "fix" measured the add row honestly and missed what he meant. The held layer's
       level (js/timeline.js publishes the carried block's top as the drop would leave it, on every pointermove) over the
       places a block that size can sit: top of the project 0, bottom 1, stepping a slot at a time. */
    if (FM.dragLayerId && typeof FM.dragLayerAt === 'number' && FM.dragLayerAt >= 0) {
      const slots = n - Math.max(1, FM.dragLayerSpan | 0);   // a block of k layers can sit in n − k + 1 places
      return slots > 0 ? Math.max(0, Math.min(1, FM.dragLayerAt / slots)) : 0;
    }
    const live = (typeof FM.dragAddAt === 'number') ? FM.dragAddAt
               : (FM.clampAddAt ? FM.clampAddAt() : FM.addAt);
    return Math.max(0, Math.min(1, live / n));
  }
  FM._addSwitchProportion = addSwitchProportion;        // for the suite
  function syncAddSwitch() {
    const b = document.getElementById('btn-addside');
    if (!b) return;
    const p = addSwitchProportion();
    b.style.setProperty('--sw', String(p));
    /* WHILE YOU ARE DRAGGING A LAYER, THE SWITCH WEARS ITS COLOUR (queue 416). Ezra: "Genius idea, make it
       so when you're dragging a layer the toggle button will change colour to the colour of that layer
       then when you press the toggle button while dragging a layer it will jump that layer to the top or
       bottom."
       The colour comes from the timeline's own `clipColorOf`, not a second copy of that expression — the
       switch and the clip must agree about which layer you are holding, and two copies is how they stop
       agreeing. Cleared the moment the drag ends. */
    const dragId = FM.dragLayerId;
    const dragged = dragId && FM.layerById ? FM.layerById(FM.scene, dragId) : null;
    if (dragged && FM._clipColorOf) {
      b.classList.add('sw-dragging');
      b.style.setProperty('--sw-colour', FM._clipColorOf(dragged));
    } else {
      b.classList.remove('sw-dragging');
      b.style.removeProperty('--sw-colour');
    }
    b.title = dragged ? (p <= 0.001 ? 'The layer you are holding is at the TOP. Tap to throw it to the bottom'
                         : p >= 0.999 ? 'The layer you are holding is at the BOTTOM. Tap to throw it to the top'
                         : 'The layer you are holding is ' + Math.round(p * 100) + '% down. Tap to throw it to the far end')
            : p <= 0.001 ? 'Add row is at the TOP. Tap to send it to the bottom'
            : p >= 0.999 ? 'Add row is at the BOTTOM. Tap to send it to the top'
            : 'Add row is ' + Math.round(p * 100) + '% down. Tap to send it to the far end';
  }
  FM.syncAddSwitch = syncAddSwitch;
  FM.toggleAddSide = function () {
    const n = (FM.scene && FM.scene.layers) ? FM.scene.layers.length : 0;
    /* PRESSED MID-DRAG, IT THROWS THE LAYER INSTEAD OF THE ADD ROW (queue 416 clause 2). Same rule as the
       add row's own (queue 373 clause 7): to the end it is FURTHEST from, so a layer near the top goes to
       the bottom. Answering clause 3 by reusing that rule rather than inventing a second one — the switch
       should mean one thing whatever it is holding. */
    const dragId = FM.dragLayerId;
    const layers = (FM.scene && FM.scene.layers) || [];
    const i = dragId ? layers.findIndex(l => l.id === dragId) : -1;
    if (i >= 0) {
      /* Decided from what the switch SHOWS — the held block's live level (queue 924) — not from where it started: a
         layer carried from the top to the bottom and then thrown goes back up, the way the knob says.
         ⚠️ AND THE THROW ENDS THE DRAG (queue 924 review). It used to leave the ≡ gesture running, so its release re-applied
         the finger's slot and put the layer straight back, and until then the rows, the canvas and the knob all described
         the finger. Now the gesture is abandoned first (no drop), then the whole carried block — a multi-selection, a
         group and its members — goes to the far end, and the switch returns to the add row. */
      const ids = (FM.dragLayerIds && FM.dragLayerIds.length) ? FM.dragLayerIds.slice() : [dragId];
      const set = {}; ids.forEach(id => { set[id] = 1; });
      const rest = layers.filter(l => !set[l.id]);
      if (!rest.length) return;                          // nothing to throw it past (one layer, or the whole project held)
      // what the switch shows while a live drag has published a level; the layer's own index otherwise
      const p = (typeof FM.dragLayerAt === 'number') ? addSwitchProportion() : i / Math.max(1, n - 1);
      const toTop = p >= 0.5;                            // nearer the bottom → throw it to the top
      if (FM.timeline && FM.timeline.abandonReorder) FM.timeline.abandonReorder();
      if (FM.moveLayers) FM.moveLayers(ids, toTop ? rest[0].id : null);   // beforeId null = the very end
      if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
      if (FM.history) FM.history.commit();
      syncAddSwitch();
      return;
    }
    const p = addSwitchProportion();
    moveAddMarker(p < 0.5 ? n : 0);                     // to the end it is FURTHEST from
    syncAddSwitch();
  };

  FM.clampAddAt = function () {
    const n = (FM.scene && FM.scene.layers) ? FM.scene.layers.length : 0;
    FM.addAt = Math.max(0, Math.min(typeof FM.addAt === 'number' ? FM.addAt : 0, n));
    return FM.addAt;
  };
  FM.insertLayer = function (layer) {
    if (FM.groupContext && !layer.parent) layer.parent = FM.groupContext;
    /* INSIDE EDIT GROUP the flat index means nothing — the rows on screen are one group's subtree, not
       scene.layers — so that path keeps the old top-insert until the Add row understands subtrees.
       Getting this wrong would put a layer you added while editing a group somewhere outside it, which
       is the exact failure this helper was written for in the first place. */
    const at = FM.groupContext ? 0 : FM.clampAddAt();
    FM.scene.layers.splice(at, 0, layer);   // the ONE insert — every creator routes through here
    return layer;
  };

  /* THE BIGGEST PROJECT THE APP MAY CHOOSE FOR YOU.
   *
   * Its own Canvas settings picker tops out at 2160p — for a portrait comp that is 2160x3840 — and
   * nothing should be able to silently create a project bigger than the largest size the UI offers.
   * Until now the first import did exactly that: addMediaLayer took the file's pixel dimensions
   * verbatim, so dropping a photo straight off a phone (3024x4032 is a stock iPhone still) into an
   * empty project produced a **12.2-MEGAPIXEL** composition. That is the project in his own
   * measurement in queue 202 — 8 layers, 2 effects, 4 cores, half-second frame stalls — and it is a
   * photograph's shape, not a video's. No export target is a 12 MP still-shaped video.
   *
   * The short side stops at 2160, the picker's "2160p" bound. The long side must also stop at 7680:
   * storage caps each side there, so a wider panorama would change shape when reopened. Aspect is
   * preserved and both sides come out even, which H.264 requires.
   */
  const MAX_AUTO_SHORT = 2160;
  const MAX_AUTO_LONG = 7680;

  /* ═══ TELL HIM HIS PROJECT IS THE PROBLEM, ON THE DEVICE (queue 202 Finding 1, and 125 / 95).
   *
   * Finding 1 of his own on-device report is a **12.2-megapixel project** — 3024x4032, a photograph's
   * dimensions, inherited from the first image he imported, on a four-core phone. Every frame
   * composites 12.2M pixels. It is still described in queue 202 as *"the biggest number in that
   * report"*, and both halves of the answer already shipped: v9.27 capped the import so it cannot
   * happen again, and v9.28 added **Scale the layers to fit** so an existing one can be brought down
   * with the work intact.
   *
   * What never shipped is anyone TELLING HIM. The instruction lives in REQUESTS.md — *"open the big
   * project, Canvas settings, pick a smaller resolution, Apply"* — which is a file he does not read,
   * about a project the app can identify by itself in one comparison. Same failure as queue 129's
   * console.warn: the app knows and does not say.
   *
   * The bar: a project BIGGER THAN THE APP WILL AUTO-CREATE, which is exactly the condition
   * fitProjectSize() refuses to create. It can be an older auto-sized project or a deliberate
   * custom size; either way, offer the size remedy once per project per session. */
  let _oversizeTold = '';
  FM.projectIsOversize = function (P) {
    P = P || (FM.scene && FM.scene.project);
    if (!P || !P.width || !P.height) return false;
    return Math.min(P.width, P.height) > MAX_AUTO_SHORT || Math.max(P.width, P.height) > MAX_AUTO_LONG;
  };
  FM.warnOversizeProject = function () {
    const P = FM.scene && FM.scene.project;
    /* ⚠️ A GUEST MUST NOT BE OFFERED THE RESCALE (queue 921 S0, judge finding J2 #4). The toast's tap
       opens Canvas settings, whose "Scale the layers to fit" rewrites the canvas size and every layer
       in it — for EVERYONE in the session, from a device that is only visiting. The owner still gets
       the warning on the same project; a guest is simply not the person who decides this. */
    if (FM.collab && FM.collab.isGuest && FM.collab.isGuest()) return false;
    if (!P || FM._exporting || !FM.projectIsOversize(P)) return false;
    const key = (P.name || '') + ':' + P.width + 'x' + P.height;
    if (_oversizeTold === key) return false;          // already said, this project, this session
    _oversizeTold = key;
    const mp = (P.width * P.height / 1e6).toFixed(1);
    if (FM.toast) FM.toast('This project is ' + mp + ' megapixels. Tap to fix the lag', 9000, () => {
      /* NO SECOND TOAST (queue 490). This used to explain what to do in an 11-second toast and then
         open the dialog over the top of it 400ms later, which covered it completely. The explanation
         now lives inside the dialog itself (see cvUpdate), where it is readable for as long as he is
         choosing rather than for four tenths of a second. */
      if (FM.openCanvasDialog) { FM.openCanvasDialog(); return; }   // queue 762: OPEN, never toggle — the dialog may already be up
      const cv = document.getElementById('btn-canvas');
      if (cv) cv.click();
    });
    return true;
  };
  FM._resetOversizeWarning = function () { _oversizeTold = ''; };
  /* Split out so the boot path's decision is testable without reloading the page (queue 487). The
     landing is read from where he ENDED UP rather than re-deriving it from `fm.view`, so this cannot
     drift out of step with the home-screen rule above it. */
  FM._warnOversizeAfterLanding = function (restored) {
    const onHome = !!(FM.home && FM.home.isOpen && FM.home.isOpen());
    if (!restored || onHome) return false;
    return !!(FM.warnOversizeProject && FM.warnOversizeProject());
  };
  const evenDim = v => Math.max(2, Math.round(v / 2) * 2);
  FM.fitProjectSize = function (w, h) {
    w = Math.max(2, Math.round(w || 0)); h = Math.max(2, Math.round(h || 0));
    const short = Math.min(w, h), long = Math.max(w, h);
    const k = Math.min(1, MAX_AUTO_SHORT / short, MAX_AUTO_LONG / long);
    if (k >= 1) return { w: evenDim(w), h: evenDim(h), capped: false };
    return { w: evenDim(w * k), h: evenDim(h * k), capped: true };
  };

  FM.addMediaLayer = function (rec, opts) {   // opts (Simple mode P1): { at: seconds, pick: {b, i} } — Simple's + lays a pick end to end
    // A just-added clip cannot draw until its decoder produces a frame — measured at ~0.5s here and far
    // longer on a phone — so say so rather than showing an empty canvas (queue 201).
    setTimeout(function () { if (FM.loadingDot) FM.loadingDot.check(); }, 0);
    const scene = FM.scene, P = scene.project;
    const first = scene.layers.length === 0;
    /* ⚠️ queue 690 (HUNT-a): ONLY A SIZE NOBODY CHOSE. A project made from a New project tile other than Custom
       carries `sizePicked` (js/home.js createFromDialog) — he named its shape and size, so his first clip is
       fitted INTO that canvas below like any later clip, instead of silently replacing it. Every other empty
       project (Custom, which says Auto adjusts, and the ones the app makes itself) still takes the file's size. */
    /* New project opens on Custom (his 25 Dec words), so this is what most projects do now, and many begin with the song: a sound has no shape,
       so the first PICTURE sets the size, with nothing there but sounds. */
    if (rec.width && rec.height && !P.sizePicked && !scene.layers.some(l => !(FM.soundOnly && FM.soundOnly(l)))) {
      const fit = FM.fitProjectSize(rec.width, rec.height);
      P.width = fit.w; P.height = fit.h;
      if (fit.capped && FM.toast) { FM.toast('Canvas set to ' + fit.w + ' × ' + fit.h); fit.capped = false; }   // a file larger than 4K: the size it was given, and no more (every phone photo comes this way now). So the sentence below is never said; its line goes with the next release of the Simple editor
      if (fit.capped && FM.toast) FM.toast('Project set to ' + fit.w + '\u00d7' + fit.h + ' — ' + rec.width + '\u00d7' + rec.height + ' is bigger than any preset. Change it in ' + (FM.cogMark ? FM.cogMark() : 'Settings') + ' → Canvas.', 4600);   // #1255 S71b: the drawn cog under the look
      resizeCanvas();
    }
    // Use the clip's FULL length — never cap it to the existing composition. A still has no length
    // of its own, so it takes the default from Settings.
    const dur = rec.kind === 'video' ? Math.max(0.1, rec.duration || 5) : FM.defaultLayerDuration();
    // Import AT THE PLAYHEAD (the first clip anchors at 0) — but never PAST THE END of the
    // composition. A playhead parked beyond everything (scrub to the end, then add) used to drop the
    // clip out there and grow the comp over the hole, so the import produced a silent gap of nothing
    // in front of it: measured 12.828s of comp, playhead at 16.828s, new clip at 16.828s, comp end
    // 29.656s — four seconds of black the user never asked for, with the clip they just added
    // stranded behind it. Clamped to the comp end it butts straight onto the existing work instead.
    const at = (opts && typeof opts.at === 'number' && isFinite(opts.at)) ? Math.max(0, opts.at) : null;
    const start = at != null ? at : (first ? 0 : Math.min(FM.time, P.duration || 0));   // an explicit `at` is where the clip goes, even past the end (the next one of a pick)
    const layer = FM.makeLayer(rec.kind, {
      name: rec.file ? rec.file.name.replace(/\.[^.]+$/, '') : rec.kind,
      x: P.width / 2, y: P.height / 2, start: start, duration: dur,
    });
    const fit = Math.min(P.width / rec.width, P.height / rec.height);
    layer.transform.scale = (isFinite(fit) && fit > 0) ? fit : 1;
    /* SIMPLE MODE P1 (DESIGN.md §2.2): what the clip IS, written where it is known — its native size and the mediaRev that
       size describes, so a device (or a guest) with no media record still knows a picture. A Replace bumps mediaRev, so a
       stale size is never read (FM.spine checks srcRev). `audioOnly` is NOT written here in Phase 1: Full treats it as
       final (timeline.js hasPicture, inspector isAudioOnly), so without DESIGN's matching write on every Replace route a
       song replaced with a video would keep a waveform in Full. It lands in Phase 2 with those routes (BUILD-PLAN §11). */
    if (rec.width > 0 && rec.height > 0 && rec.width <= 16384 && rec.height <= 16384) { layer.srcW = rec.width; layer.srcH = rec.height; layer.srcRev = layer.mediaRev || 0; }
    if (opts && opts.pick && typeof opts.pick.b === 'string') layer.pick = { b: opts.pick.b.slice(0, 32), i: Math.max(0, Math.min(9999, opts.pick.i | 0)) };
    FM.media.set(layer.id, rec);
    if (rec.kind === 'video') {
      // Always re-render when a seek completes — including during playback, so reversed
      // clips (which we drive by seeking each frame) actually update while playing.
      /* requestRender, NOT the bare synchronous render() this used to call (queue 125). Two reasons,
       * and the second is the one that mattered. It COALESCES: a scrub lands a 'seeked' per frame and
       * each one was forcing a whole extra out-of-band render on top of the scrub's own, so a scrub of
       * a video layer was paying for two full renders a frame. And it is MEASURED: FM.requestRender
       * times the render and feeds noteMotion, while a bare render() is invisible to it — so roughly
       * half of a video scrub's real cost never reached the adaptive quality ladder at all, which is a
       * direct part of why "measure the render path" kept coming back clean.
       * (js/storage.js already wired its three copies of this listener the right way; these four were
       * the odd ones out.) */
      rec.el.addEventListener('seeked', () => { if (FM._exporting || FM.playing) return; FM.requestRender(); });   // never repaint the PREVIEW mid-export: the exporter seeks every video every frame (#47)
      FM.wireVideoRepaint(rec);   // …and when the FIRST FRAME finally decodes, which no seek announces
    }
    /* The playhead follows the import, so you are looking AT the clip you just added rather than at
     * the empty time you happened to be parked in. Untouched in the normal case, where the clip
     * already starts exactly at the playhead.
     *
     * The FIRST clip used to be excluded from this, and that is half of "I just tried adding a song
     * and it won't even play at all sometimes, and it's the only thing in the timeline" (queue 96).
     * The first clip lands at 0 and sets the composition length — but the playhead keeps whatever
     * value it was left at by whatever was in the project before. Land somewhere inside the song and
     * it plays from the middle for no visible reason; land PAST the new (possibly short) duration and
     * pressing play does nothing at all, because there is nothing left to play. Both read as broken.
     * The first clip in an empty project should start you at its beginning. */
    if (start !== FM.time) FM.time = start;
    /* THROUGH THE ONE INSERT (queue 298). This unshifted straight to the top, so every imported clip —
     * video, image, audio, a sound effect, the sample clip — ignored the Add-layer marker and landed
     * above everything, which is his report word for word: "the tap to add layer button doesn't actually
     * make layers land below it, they just go to the top still".
     * The comment on insertLayer already LISTS "imported media" among the creators it was written to
     * cover; this one was simply missed when that refactor happened, so the note has been describing a
     * fix that was never applied here. Imported media is also the most common thing anyone adds, which
     * is why the marker looked broken rather than partly working. */
    FM.insertLayer(layer);
    scene.selectedId = layer.id;
    scene.selectedIds = [layer.id];
    // Composition grows to fit: the first clip sets the length; later clips extend it.
    if (first) P.duration = layer.start + layer.duration;
    else P.duration = Math.max(P.duration, layer.start + layer.duration);
    refreshAll();
    FM.seekVideosToTime();
    if (FM.history) FM.history.commit();
    if (FM.storage && FM.storage.save && !(opts && opts.noSave)) FM.storage.save();   // write the new media blob to IDB now, not on the 600ms debounce → survives a quick tab background/close (Simple mode P2: {noSave} — its runner's one commit saves)
    // Remember it in the Media library so it's one tap away next time — no picker, no Photos app.
    if (FM.mediaLib && rec.file) FM.mediaLib.add(rec, layer.id);
    // A clip the browser can OPEN but can't give a picture for (videoWidth/Height 0) renders as an
    // audio clip: the compositor's `cw = cr.w || w` becomes 0 and drawImage paints a zero-wide box.
    // That is right for an .m4a and is exactly the "it's like invisible" report when the file the
    // user picked was a VIDEO — measured with a 0-sized rec on v5.79: preview ink 0.00% at import,
    // 0.00% after 8.4s, 0.00% after a scrub, and not one alert, toast or console line. A layer that
    // can never show a picture has to SAY so; keyed on what the user picked (mediaKind), so importing
    // an actual song stays silent.
    if (rec.kind === 'video' && (!rec.width || !rec.height) && rec.file && FM.mediaKind && FM.mediaKind(rec.file) === 'video') {
      const nm = String(rec.file.name || 'that clip');
      // #toast shrink-fits inside the 50vw its left:50% containing block leaves it — ~190px at 380px.
      // Measured wrap of the full name + "added as audio only": 4 lines at 380px. This wording holds
      // 2 lines at 390px and 3 at 320px; the console line below keeps the untruncated name.
      const shortNm = nm.length > 16 ? nm.slice(0, 15) + '…' : nm;
      if (FM.toast) FM.toast('No picture in “' + shortNm + '”: audio only', 6000);
      try { console.warn('FreeMotion: “' + nm + '” reported 0×0: this browser can read the file but not decode its video track, so the layer has sound and no picture.'); } catch (e) {}
    }
    return layer;   // Simple mode P1: the layer that landed — handleFiles' {at} advances by it; every other caller ignores it
  }

  FM.addTextLayer = function () {
    const P = FM.scene.project;
    /* Sized off the SHORTER side, not the height (queue 134). Ezra: "Text is broken: 180pt renders
     * tiny." It was not broken — the size was reaching the renderer correctly, verified by measuring
     * the drawn ink at 40/160/180/400pt and finding it perfectly linear. The default was just wrong
     * for his frame: P.height/12 on his 4:3 2160p project gives exactly the 180 in his screenshot,
     * and 180 on a 2880-wide frame is 11.5% of the width where the same formula on 1080x1920 gives
     * 30%. Scaling by HEIGHT is only consistent while the height is the short side, i.e. portrait;
     * on anything landscape or square the word arrives about half the size it should be.
     * min(w,h)/6.75 is the same ratio expressed against whichever side is shorter — it returns 160 on
     * 1080x1920 exactly as before, so portrait projects are untouched, and 320 on 2880x2160 instead
     * of 180. */
    const layer = FM.makeLayer('text', { name: 'Text', x: P.width / 2, y: P.height / 2, fontSize: FM.defaultTextSize(), start: FM.time, duration: FM.defaultLayerDuration() });
    layer._newSize = layer.fontSize;   // #1228: the size it came with: its first ✓ fits that to the frame (text-edit.js fitNewTitle); '_' keeps it out of saves and history
    FM.insertLayer(layer);
    FM.scene.selectedId = layer.id;
    FM.scene.selectedIds = [layer.id];
    refreshAll();
    if (FM.history) FM.history.commit();
    // Jump straight into the focused text editor with the placeholder pre-selected, so the
    // first keystroke replaces it (matches [the reference app]: add text → keyboard up → type).
    if (FM.textEdit) FM.textEdit.start(layer.id, { selectAll: true });
  };

  // Null object: an invisible transform controller. Parent real layers to it and animate the
  // null to drive the whole rig. Drawn as nothing; selectable via the timeline/canvas.
  FM.addNullLayer = function () {
    const P = FM.scene.project;
    const layer = FM.makeLayer('null', { name: 'Controller', x: P.width / 2, y: P.height / 2, duration: P.duration || 5 });   // empty project (dur 0) → a usable 5s so the layer actually renders. TYPE stays 'null' (queue 363): the rename is user-facing only, so saved projects keep working.
    FM.insertLayer(layer);
    FM.scene.selectedId = layer.id;
    FM.scene.selectedIds = [layer.id];
    refreshAll();
    if (FM.history) FM.history.commit();
  };

  /* WHERE A NEW LAYER OF ITS KIND STANDS (#381, 25 Dec), for the hold on the Position / Scale card and for Reset Transform in the layer's menu. Each had numbers of its own: the card put every layer but a
     group into the top left corner; the menu threw a group half a frame aside and a caption track into the middle; and both blew a photo up to its own pixels. The middle of the picture as he sees it (a
     layer that hangs on another counts in that one's space, by the chain the renderer draws it with), a caption track low, a photo or a clip fitted in; a group is made at 0, 0, about its members. */
  FM.newPlace = function (layer) {
    if (layer.type === 'group') return { x: 0, y: 0, scale: 1 };
    const P = FM.scene.project, M = layer.parent && FM.parentChainMatrix ? FM.parentChainMatrix(layer, FM.time) : null, det = M ? M.a * M.d - M.b * M.c : 0;
    const pic = /^(image|video)$/.test(layer.type) ? FM.media.get(layer.id) : null, fit = pic && pic.width > 0 && pic.height > 0 ? Math.min(P.width / pic.width, P.height / pic.height) : 1;   // as FM.addMediaLayer fits it
    let x = P.width / 2, y = Array.isArray(layer.captions) ? Math.round(P.height * 0.82) : P.height / 2;
    if (Math.abs(det) > 1e-12) { const dx = x - M.e, dy = y - M.f; x = (M.d * dx - M.c * dy) / det; y = (M.a * dy - M.b * dx) / det; }
    return { x: x, y: y, scale: fit };
  };

  // Vector shape layer (any FM.traceShapePath kind, fill + stroke) — first-class graphics.
  // opts: { name, extra } — extra props (e.g. { sides: 6 } for a hexagon) land on the layer.
  // Natural default aspect (w×h multipliers) per shape kind — a Rectangle spawns landscape, an
  // arrow/line elongated, a semicircle as half a CIRCLE… instead of everything being an identical square.
  /* EXPOSED (queue 159) because the add-menu icon has to draw at the same proportions the shape will
     actually spawn at. js/addmenu.js used to map every shape's unit box into a SQUARE, so anything with
     a non-square aspect here — banner, arrow, trapezoid, parallelogram, cloud, crown, eye, envelope,
     key… — was advertised at proportions the app would never give you. Measured before the fix with
     tests/_shapedrift.html: banner's icon ink was 1.84:1 against the real 4.08:1.
     One table, read by both, so the two can no longer disagree. */
  const SHAPE_ASPECT = FM.SHAPE_ASPECT = {
    rect: [1.5, 1], line: [1.6, 0.4], arrow: [1.6, 0.8], semicircle: [1.3, 0.65],
    trapezoid: [1.4, 0.9], parallelogram: [1.5, 0.9],
    banner: [1.6, 0.7], ribbon: [1.6, 0.7], cloud: [1.4, 0.95], boat: [1.1, 1.1],   // ribbon: queue 484, the banner's proportions
    // these six come from traced references, so their aspect IS the reference's aspect
    check: [1.11, 0.9], thumbsup: [1.04, 0.96], pointhand: [0.94, 1.07],
    envelope: [1.33, 0.75], key: [0.7, 1.44],
    // CAR IS NOT ONE OF THEM ANY MORE — it must stay SQUARE. The v5.33 redraw stopped being a trace:
    // it is a landmark polyline carrying its OWN proportion inside the unit box (ink measures
    // 0.9576 x 0.5200 of it, i.e. 1.841:1) and it draws both tyres as true circles there. The box only
    // SCALES that drawing, so anything but 1:1 turns every wheel into an ellipse by exactly the box
    // ratio. The stale 1.76 x 0.57 left from the v3.96 trace is 3.093:1, which stretched the car to
    // 5.695:1 of ink and the wheels to 3.1:1 — Ezra: "really wide and streched out".
    // (Queue 973: v17.07 swapped this car for a traced one; his 28 Sep pick was "keep the original and
    // add the head on", so this is the v5.33 car again and the front view is `carfront` below.)
    // To draw a BIGGER car, scale both numbers together (e.g. [1.4, 1.4]); never one of them.
    car: [1, 1],
    // The FRONT-view car (queue 973), square for the same reason: the AIGA sign's drawing sits at its own
    // 1.207:1 inside the unit box (ink 0.9600 x 0.7952) with round headlights, so any other box squashes them.
    carfront: [1, 1],
    // added shapes
    // A squircle is an app-icon shape — it's only itself when it's square. (Was 1.35:1, which made
    // the "Apple corners" pair at the top of the Shape tab spawn as a squashed rounded rectangle.)
    squircle: [1, 1], crown: [1.3, 0.85], eye: [1.5, 0.9], pin: [0.82, 1.1],
    lock: [0.88, 1], note: [0.9, 1],
  };
  FM.addShapeLayer = function (shape, opts) {
    opts = opts || {};
    const P = FM.scene.project;
    // Base size off the SHORTER project side so a shape is IDENTICAL in every format (9:16 / 16:9 /
    // 1:1 — never stretched by the canvas aspect), then apply the shape's own natural aspect so it
    // actually looks like what it's called (a circle stays a circle, a rectangle isn't a square).
    const d = Math.round(Math.min(P.width, P.height) / 3);
    // opts.aspect overrides the kind's natural one — how "Square" and "Rectangle" can both be `rect`.
    const asp = opts.aspect || SHAPE_ASPECT[shape || 'rect'] || [1, 1];
    const layer = FM.makeLayer('shape', {
      name: opts.name || (shape ? shape.charAt(0).toUpperCase() + shape.slice(1) : 'Shape'),
      shape: shape || 'rect', x: P.width / 2, y: P.height / 2,
      shapeW: Math.round(d * asp[0]), shapeH: Math.round(d * asp[1]),
      start: FM.time, duration: FM.defaultLayerDuration(),   // add AT THE PLAYHEAD (was start 0); a fixed 5s clip that extends the comp
      extra: opts.extra,
    });
    FM.insertLayer(layer);
    FM.scene.selectedId = layer.id;
    FM.scene.selectedIds = [layer.id];
    refreshAll();
    if (FM.history) FM.history.commit();
  };

  /* ═══ WHERE A DRAWING'S BOX IS ON THE CANVAS HE IS DRAWING ON (queue 690, fifth hunt) ═══════════════════════════
   * The pencil works in the frame he sees — `toProject` in js/draw-tool.js turns his finger into project pixels of the
   * preview — and a drawing is stored as points in [0,1] of its own box, placed by its whole transform: its x/y, scale,
   * rotation, skew, flip and anchor, every parent above it, and the camera. The old arithmetic (`x - shapeW/2 +
   * u * shapeW`) is only true of a drawing at 100%, unturned, anchored in the middle, with no parent and no camera.
   * Draw more on a drawing he had pinched to 1.6x put its strokes back with that arithmetic and re-fitted the box
   * without the scale, so the scale was applied a second time about a new centre: the moment his new stroke landed,
   * the whole sketch jumped (0% of his first line stayed where it was) and the new line was nowhere near his finger.
   * A new sketch started while editing inside a moved or scaled group was placed the same wrong way.
   * This is the map between the two, read off FM.layerUVToCanvas — the one placement map every on-canvas editor
   * already shares with the compositor, camera included — at three corners, which is exact because the whole
   * chain is affine. `box` px are the drawing's own unscaled pixels, measured from its box's top-left.
   *   toBox([x, y])   a point on the canvas → box px        toFrame([bx, by])   and back
   *   unit            canvas px per box px (so a brush of 16 on a drawing at 1.6x is 10 of its own)
   *   plain           the old arithmetic is exactly right; then it IS the old arithmetic, to the last bit, so every
   *                   drawing that was never resized, turned, parented or filmed behaves exactly as it always has
   *                   (and so does one squashed to nothing, which has no inside to map a finger into). */
  const anchorOf = v => ((typeof v === 'number' && isFinite(v)) ? v : 0.5);   // the compositor's own reading of an anchor
  FM.pathLayerSpace = function (layer) {
    const t = FM.time || 0, tr = layer.transform || {};
    const w = layer.shapeW || 1, h = layer.shapeH || 1;
    const xv = FM.evalProp(tr.x, t) || 0, yv = FM.evalProp(tr.y, t) || 0;
    const plainO = { x: xv - w / 2, y: yv - h / 2 };
    const at = (u, v) => (FM.layerUVToCanvas ? FM.layerUVToCanvas(layer, u, v, w, h) : { x: plainO.x + u * w, y: plainO.y + v * h });
    const o = at(0, 0), ex = at(1, 0), ey = at(0, 1);
    const A = { a: (ex.x - o.x) / w, b: (ex.y - o.y) / w, c: (ey.x - o.x) / h, d: (ey.y - o.y) / h };
    const det = A.a * A.d - A.b * A.c;
    const plain = !(Math.abs(det) > 1e-12) || (Math.abs(A.a - 1) < 1e-9 && Math.abs(A.b) < 1e-9 && Math.abs(A.c) < 1e-9 && Math.abs(A.d - 1) < 1e-9
      && Math.abs(o.x - plainO.x) < 1e-6 && Math.abs(o.y - plainO.y) < 1e-6);
    if (plain) return { plain: true, unit: 1, w: w, h: h,
      toBox: P => [P[0] - plainO.x, P[1] - plainO.y], toFrame: B => [plainO.x + B[0], plainO.y + B[1]] };
    return { plain: false, unit: Math.sqrt(Math.abs(det)), w: w, h: h,
      toBox: P => { const dx = P[0] - o.x, dy = P[1] - o.y; return [(A.d * dx - A.c * dy) / det, (-A.b * dx + A.a * dy) / det]; },
      toFrame: B => [o.x + A.a * B[0] + A.c * B[1], o.y + A.b * B[0] + A.d * B[1]],
      // Where the layer's own x/y must go for its anchor to land on canvas point Q — the one thing a re-fit changes.
      // Probed rather than derived, so a parent, depth or a camera zoom is in the answer by construction.
      posFor: Q => {
        const ax = anchorOf(tr.anchorX), ay = anchorOf(tr.anchorY);
        const F = at(ax, ay);
        const moved = (dx, dy) => { const L2 = Object.assign({}, layer, { transform: Object.assign({}, tr, { x: xv + dx, y: yv + dy }) }); return FM.layerUVToCanvas(L2, ax, ay, w, h); };
        const Fx = moved(1, 0), Fy = moved(0, 1);
        const j = { a: Fx.x - F.x, b: Fx.y - F.y, c: Fy.x - F.x, d: Fy.y - F.y }, jd = j.a * j.d - j.b * j.c;
        if (!(Math.abs(jd) > 1e-12)) return null;
        const dx = Q[0] - F.x, dy = Q[1] - F.y;
        return [xv + (j.d * dx - j.c * dy) / jd, yv + (-j.b * dx + j.a * dy) / jd];
      } };
  };


  // Path shape layer from drawn points (freehand brush stroke / vector polygon). projPts are in
  // project pixels; stored normalized [0,1] inside a box fitted to their bounds so they scale/rotate
  // like any shape. opt: { closed, name, color, fill, stroke }.
  /* Re-fit an existing path layer around a NEW set of sub-strokes, in project pixels (queue 167).
   * Ezra: "when you draw with free hand drawing it creates multiple layers, it should all be inside
   * the one drawing you just made not keep creating more."
   * Every stroke used to become its own layer — nine strokes, nine timeline rows — which is also why
   * he could not scroll the timeline (#166). A drawing session is ONE layer now, and each new stroke
   * re-fits it: the box grows to the union of every stroke, and all of them are re-normalised into
   * that box, because subs are stored in [0,1] of the layer's own box and a stroke drawn outside the
   * old box would otherwise land outside the drawing.
   * The layer keeps its id, its place in the stack and its selection — this only moves geometry.
   * `styles` (queue 690, fifth hunt): one entry per stroke for layer.subStyles — see FM.pathBrushRuns. Left alone
   * when not given. */
  FM.refitPathLayer = function (layer, projSubs, styles) {
    if (!layer || !projSubs || !projSubs.length) return layer;
    if (styles !== undefined) {
      if (Array.isArray(styles) && styles.some(Boolean)) layer.subStyles = styles.map(s => (s ? { c: s.c, w: s.w } : null));
      else delete layer.subStyles;
    }
    const sp = FM.pathLayerSpace ? FM.pathLayerSpace(layer) : { plain: true };
    if (!sp.plain) return refitPlaced(layer, projSubs, sp);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    projSubs.forEach(sub => sub.forEach(p => {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    }));
    if (!isFinite(minX)) return layer;
    const w = Math.max(4, maxX - minX), h = Math.max(4, maxY - minY);
    const flat = projSubs.map(sub => sub.map(p => (p.length > 2
      ? [(p[0] - minX) / w, (p[1] - minY) / h, p[2]]
      : [(p[0] - minX) / w, (p[1] - minY) / h])));
    /* ⚠️ queue 833: "DRAW MORE" MUST NOT FLATTEN AN ANIMATION. This used to plain-assign over
       `layer.subs` and over `transform.x`/`y`, so adding one stroke to a sketch he had already animated
       silently deleted every position keyframe AND a keyframed shape path from Edit Points — and
       commitStroke then committed and autosaved the flattened layer. On a phone the transport is hidden
       while drawing, so there was not even an undo button on screen at the moment it happened.
       A keyframed path takes the new shape at the PLAYHEAD, where he is drawing, and the other keyframes
       are left alone; a keyframed position is SHIFTED by the same delta the flat assignment would have
       applied, which is what FM.shiftTransform exists for and what every other mover on the canvas does. */
    /* bughunt5 #5: the new box's corner in the OLD box's own px, so writePathSubs can carry the other keyframes across. */
    const o0 = (sp && sp.toBox) ? sp.toBox([minX, minY]) : null;
    writePathSubs(layer, flat, o0 ? { oldW: sp.w, oldH: sp.h, minX: o0[0], minY: o0[1], w: w, h: h, W: Math.round(w), H: Math.round(h) } : null);
    layer.points = null;                       // subs win in traceShapePath; don't leave a stale single path
    layer.shapeW = Math.round(w); layer.shapeH = Math.round(h);
    const nx = minX + w / 2, ny = minY + h / 2;
    if (FM.shiftTransform) { FM.shiftTransform(layer, 'x', nx, FM.time); FM.shiftTransform(layer, 'y', ny, FM.time); }
    else { layer.transform.x = nx; layer.transform.y = ny; }
    return layer;
  };
  /* The re-fit for a drawing that is NOT at 100%, unturned and unparented (queue 690, fifth hunt — see
     FM.pathLayerSpace). Every stroke is taken into the drawing's own box px through the placement it has right now,
     the box is re-fitted THERE, and then only the layer's x/y moves — by exactly what keeps the old strokes where they
     were on the canvas. Its scale, rotation, skew, flip, anchor and parent are never touched: he resized it, and it
     stays resized. Keyframed paths and positions take the same care as the plain re-fit above (#833). */
  function refitPlaced(layer, projSubs, sp) {
    const boxSubs = projSubs.map(sub => sub.map(p => { const b = sp.toBox(p); return p.length > 2 ? [b[0], b[1], p[2]] : b; }));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    boxSubs.forEach(sub => sub.forEach(p => {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    }));
    if (!isFinite(minX)) return layer;
    const w = Math.max(4, maxX - minX), h = Math.max(4, maxY - minY);
    const W = Math.round(w), H = Math.round(h);
    // Where the new box's middle is on the canvas now — it must still be there afterwards.
    const Q = sp.toFrame([minX + w / 2, minY + h / 2]);
    const tr = layer.transform || {};
    const ax = anchorOf(tr.anchorX), ay = anchorOf(tr.anchorY);
    // …and the anchor sits (anchor - 0.5) of the NEW box away from that middle, along the drawing's own axes. The map
    // is affine, so the difference of two of its points is that offset turned and scaled exactly as the drawing is.
    const mid = sp.toFrame([W / 2, H / 2]), anc = sp.toFrame([ax * W, ay * H]);
    const pos = sp.posFor ? sp.posFor([Q[0] + anc[0] - mid[0], Q[1] + anc[1] - mid[1]]) : null;
    if (!pos) return layer;   // a drawing squashed to nothing has no inside to draw into — leave it exactly as it was
    const flat = boxSubs.map(sub => sub.map(p => (p.length > 2
      ? [(p[0] - minX) / w, (p[1] - minY) / h, p[2]]
      : [(p[0] - minX) / w, (p[1] - minY) / h])));
    writePathSubs(layer, flat, { oldW: sp.w, oldH: sp.h, minX: minX, minY: minY, w: w, h: h, W: W, H: H });   // bughunt5 #5: minX/minY are already box px here
    layer.points = null;
    layer.shapeW = W; layer.shapeH = H;
    if (FM.shiftTransform) { FM.shiftTransform(layer, 'x', pos[0], FM.time); FM.shiftTransform(layer, 'y', pos[1], FM.time); }
    else { layer.transform.x = pos[0]; layer.transform.y = pos[1]; }
    return layer;
  }
  // The new point set goes in at the PLAYHEAD on a keyframed path and replaces a still one — queue 833, above.
  /* bughunt5 #5 — THE OTHER KEYFRAMES FOLLOW THE NEW BOX. The re-fit writes shapeW / shapeH and moves x / y for the WHOLE layer,
     but only the playhead's key was re-normalised into the new box; every other key stayed in [0,1] of the OLD box, so Draw more
     or the eraser at 2 s stretched and shifted the 0 s shape by the new box (a stroke outside it scaled the 0 s shape up, a
     shrinking morph squashed it). `box` is the re-fit in the old box's own px (minX / minY, w × h, drawn as W × H = the rounded
     shapeW / shapeH). Every other key is carried from the box as it was drawn (oldW × oldH) to the box as it will be drawn, whose
     corner is at minX + (w − W) / 2: u' = (u·oldW − minX − (w − W) / 2) / W, and the same for v. That is the playhead strokes'
     own map, (u·oldW − minX) / w, read through the rounding the renderer applies, so what a key drew before the re-fit it draws
     after, exactly. (Without the rounding term every re-fit would pull the other keys W / w towards the box's middle, and the
     eraser re-fits on every move of a rub.) Points are [u, v], [u, v, 1] (smooth) or [u, v, 1, hx, hy] (a manual handle, an
     offset in u/v — FM.pointCtrl): the offset scales and does not move, anything else on a point is kept. No box, or a still
     path: exactly as before. */
  function reboxKeySubs(v, box) {
    const ox = box.minX + (box.w - box.W) / 2, oy = box.minY + (box.h - box.H) / 2;
    const sx = box.oldW / box.W, sy = box.oldH / box.H;
    const pt = p => {
      if (!Array.isArray(p)) return p;
      const q = p.slice();
      q[0] = (p[0] * box.oldW - ox) / box.W;
      q[1] = (p[1] * box.oldH - oy) / box.H;
      if (q.length >= 5 && typeof p[3] === 'number' && typeof p[4] === 'number') { q[3] = p[3] * sx; q[4] = p[4] * sy; }
      return q;
    };
    return v.map(sub => (Array.isArray(sub) ? sub.map(pt) : sub));
  }
  function writePathSubs(layer, flat, box) {
    if (layer.subs && !Array.isArray(layer.subs) && Array.isArray(layer.subs.kf) && layer.subs.kf.length) {
      const t = FM.time || 0;
      let hit = null, best = Infinity;
      layer.subs.kf.forEach(k => { const d = Math.abs((+k.t || 0) - t); if (d < best) { best = d; hit = k; } });
      const okBox = !!(box && box.W > 0 && box.H > 0 && [box.oldW, box.oldH, box.minX, box.minY, box.w, box.h, box.W, box.H].every(n => typeof n === 'number' && isFinite(n)));
      const own = (hit && best < FM._halfFrame()) ? hit : null;   // #1197: the key the lit diamond is about, also when it stands a few milliseconds off the frame. With 1 ms the stroke made a twin beside it and was gone one frame later in playback
      if (okBox) layer.subs.kf.forEach(k => { if (k && k !== own && Array.isArray(k.v)) k.v = reboxKeySubs(k.v, box); });
      if (own) own.v = flat;
      else { layer.subs.kf.push({ t: t, v: flat, e: 'linear' }); layer.subs.kf.sort((a, b) => (+a.t) - (+b.t)); }
    } else {
      layer.subs = flat;
    }
  }

  FM.addPathLayer = function (projPts, opt) {
    opt = opt || {};
    if (!projPts || projPts.length < 2) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    projPts.forEach(p => { if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; });
    const w = Math.max(4, maxX - minX), h = Math.max(4, maxY - minY);
    // Keep the third element: [u,v,1] means "curve through this point" (see traceShapePath /
    // buildSubPath). Dropping it here is what forced every freehand stroke to render as a hard
    // polyline through its raw samples.
    const pts = projPts.map(p => (p.length > 2 ? [(p[0] - minX) / w, (p[1] - minY) / h, p[2]]
                                              : [(p[0] - minX) / w, (p[1] - minY) / h]));
    const P = FM.scene.project;
    const layer = FM.makeLayer('shape', {
      name: opt.name || 'Custom shape', shape: 'path',
      x: minX + w / 2, y: minY + h / 2,
      shapeW: Math.round(w), shapeH: Math.round(h),
      start: FM.time, duration: FM.defaultLayerDuration(),   // appears at the playhead
      extra: { points: pts, closed: !!opt.closed },
    });
    if (opt.closed) {
      layer.fill = opt.fill || '#3a7bd5';
      layer.stroke = { enabled: false, width: 8, color: '#ffffff' };
    } else {
      layer.fill = opt.color || '#ffffff';   // open path is stroked with fill-as-colour (matches 'line')
      /* The border is OFF (queue 164). Ezra: "When I do freehand drawing and finish a stroke it will for
       * some reason make the stroke thicker when I let go of drawing."
       * Exactly double, and here is why. An open path is drawn twice by the compositor: a border
       * under-stroke at `lw * 2` — so half of it shows on each side of the line — and then the line
       * itself at `lw` in layer.fill. This used to hand it a border that was ENABLED and the SAME
       * COLOUR as the line, so the "outline" was invisible as an outline and simply made the mark
       * 2×lw wide. The live preview strokes at lw, so the stroke doubled at the instant of release.
       * The width still comes from here — the compositor reads stk.width whether or not the border is
       * enabled — so this only removes the doubling. Turning the border ON in Border & Shadow now does
       * what it says: an outline around the line, in whatever colour you pick. */
      layer.stroke = { enabled: false, width: opt.stroke || 6, color: opt.color || '#ffffff' };
    }
    FM.insertLayer(layer);
    /* The points are where his finger was ON THE CANVAS, and the box above assumed that is where the layer's own x/y
       live. Inside a group he is editing (insertLayer hangs the layer under it) or under a moved camera they do not,
       and the drawing landed wherever the group's or the camera's transform threw it (queue 690, fifth hunt — see
       FM.pathLayerSpace). Re-placed through the same map, before anything is drawn or saved. A drawing on the plain
       canvas is untouched. */
    const sp = FM.pathLayerSpace ? FM.pathLayerSpace(layer) : { plain: true };
    if (!sp.plain) {
      refitPlaced(layer, [projPts], sp);
      if (!opt.closed && sp.unit > 0) layer.stroke.width = (opt.stroke || 6) / sp.unit;   // the brush he saw, not the brush times the group's scale
    }
    FM.scene.selectedId = layer.id;
    FM.scene.selectedIds = [layer.id];
    refreshAll();
    if (FM.history) FM.history.commit();
    return layer;
  };

  // ---- multi-layer align & distribute (relative to the canvas; treats transform.x/y as centre) ----
  function alignTargets() {
    const ids = FM.selectionIds ? FM.selectionIds() : (FM.scene.selectedId ? [FM.scene.selectedId] : []);
    return FM.scene.layers.filter(l => ids.includes(l.id) && !l.locked);
  }
  function setAxis(layer, axis, val) {
    if (typeof layer.transform[axis] === 'number') layer.transform[axis] = val;
    else FM.setTransform(layer, axis, val, FM.time);   // animated → drop a keyframe at the playhead
  }
  FM.alignLayers = function (mode) {
    const P = FM.scene.project, layers = alignTargets();
    if (!layers.length) { FM.lockedNo(FM.selectedLayer(FM.scene)); return; }
    layers.forEach(layer => {
      const sz = FM.layerSize(layer), sc = FM.evalProp(layer.transform.scale, FM.time) || 1;
      const hw = sz.w * sc / 2, hh = sz.h * sc / 2;
      if (mode === 'left') setAxis(layer, 'x', Math.round(hw));
      else if (mode === 'hcenter') setAxis(layer, 'x', Math.round(P.width / 2));
      else if (mode === 'right') setAxis(layer, 'x', Math.round(P.width - hw));
      else if (mode === 'top') setAxis(layer, 'y', Math.round(hh));
      else if (mode === 'vcenter') setAxis(layer, 'y', Math.round(P.height / 2));
      else if (mode === 'bottom') setAxis(layer, 'y', Math.round(P.height - hh));
    });
    refreshAll(); FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.history) FM.history.commit();
  };
  FM.distributeLayers = function (axis) {
    const key = axis === 'h' ? 'x' : 'y', layers = alignTargets();
    if (layers.length < 3) { FM.selectionIds().some(id => FM.lockedNo(FM.layerById(FM.scene, id))); return; }   // …too few that may move
    const items = layers.map(l => ({ l, p: FM.evalProp(l.transform[key], FM.time) })).sort((a, b) => a.p - b.p);
    const first = items[0].p, last = items[items.length - 1].p, step = (last - first) / (items.length - 1);
    items.forEach((it, i) => { if (i === 0 || i === items.length - 1) return; setAxis(it.l, key, Math.round(first + step * i)); });
    refreshAll(); FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.history) FM.history.commit();
  };

  // Camera: a 2D camera the whole scene is viewed through — pan (x/y), zoom (scale), rotate.
  // Neutral by default (centred, zoom 1) so adding one doesn't change the frame until animated.
  FM.addCameraLayer = function () {
    const P = FM.scene.project;
    if (FM.scene.layers.some(l => l.type === 'camera')) { if (FM.toast) FM.toast('Scene already has a camera'); return; }
    const layer = FM.makeLayer('camera', { name: 'Camera', x: P.width / 2, y: P.height / 2, duration: P.duration || 5 });
    FM.insertLayer(layer);
    FM.scene.selectedId = layer.id;
    FM.scene.selectedIds = [layer.id];
    refreshAll();
    if (FM.history) FM.history.commit();
    /* #1387 clause 9, his words: "after Add a camera, View options card stays open and covers timeline row". On a phone under the look View options is a card hanging over the timeline's top:
       a camera made from it comes like any new layer, its row in view and its panel up, so the card goes. (The look off, and a computer: a rail beside the picture, which covers no row.) */
    if (FM.setSideBar && FM._fullLook && FM._fullLook() && matchMedia('(max-width: 700px)').matches) FM.setSideBar(document.getElementById('view-bar'), document.getElementById('btn-amfit'), false);
  };

  // Adjustment layer: an effect layer that grades/filters everything beneath it.
  FM.addAdjustmentLayer = function () {
    const P = FM.scene.project;
    const layer = FM.makeLayer('adjustment', { name: 'Adjustment', x: P.width / 2, y: P.height / 2, duration: P.duration || 5 });
    layer.effects = [{ type: 'brightness', enabled: true, params: { amount: 1.15 } }, { type: 'saturate', enabled: true, params: { amount: 1.35 } }];
    FM.insertLayer(layer);
    FM.scene.selectedId = layer.id;
    FM.scene.selectedIds = [layer.id];
    refreshAll();
    if (FM.history) FM.history.commit();
  };

  FM.addCaptionLayer = function () {
    const P = FM.scene.project;
    const dur = P.duration || 5;   // empty project → a usable 5s track (was duration 0 = invisible)
    const layer = FM.makeLayer('text', { name: 'Captions', x: P.width / 2, y: Math.round(P.height * 0.82), fontSize: Math.round(P.height / 22), duration: dur });
    const seg = Math.max(0.5, Math.min(2.5, dur / 2));
    layer.captions = [{ start: 0, end: Math.min(seg, dur), text: 'First caption' }];
    if (dur > seg + 0.3) layer.captions.push({ start: seg, end: Math.min(dur, seg * 2), text: 'Second caption' });   // only if there's room (no zero-length segment on tiny projects)
    layer.text = '';
    layer.captionBg = true;
    if (FM.captions && FM.captions.giveWrap) FM.captions.giveWrap(layer);   // a spoken sentence wraps inside the frame (queue 690, seventh hunt)
    FM.insertLayer(layer);
    FM.scene.selectedId = layer.id;
    FM.scene.selectedIds = [layer.id];
    refreshAll();
    if (FM.history) FM.history.commit();
    /* …and open the editor on the FIRST cue, exactly as addTextLayer does for a text layer. Without
     * this, adding a caption track dropped two placeholder cues on the timeline and left you looking
     * at them with no way in that you would find — the cue buttons are inside the Aa sheet, several
     * taps away. The scrub is what makes the editor bind to cue 0 rather than to wherever the
     * playhead happened to be: text-edit's bindCue asks captions.indexAt(layer, FM.time), and if the
     * playhead is past the seeded cues that call ADDS a third, empty one. Landing on the cue and
     * pre-selecting it means the first keystroke replaces "First caption" — the same "add → keyboard
     * up → type" run a text layer gives you. Mirrors the cue button in captions.js. */
    const c0 = layer.captions[0];
    if (c0 && FM.scrubTime) FM.scrubTime((layer.start || 0) + c0.start + Math.min(0.05, (c0.end - c0.start) / 2));
    if (FM.textEdit) FM.textEdit.start(layer.id, { selectAll: true });
  };

  /* Is the Full editor the one on screen? One place for what is Full's alone to ask (#1388 (8)). */
  FM.fullEditor = function () { return !(FM.editor && FM.editor.isSimple && FM.editor.isSimple()); };

  // The current selection set (primary = FM.scene.selectedId, used by inspector/canvas-edit).
  FM.selectionIds = function () {
    const ids = FM.scene.selectedIds;
    if (ids && ids.length) return ids.filter(id => FM.layerById(FM.scene, id));
    return FM.scene.selectedId ? [FM.scene.selectedId] : [];
  };

  FM.selectLayer = function (id) {
    const kept = id ? FM.heldAround(FM.layerById(FM.scene, id)) : null;
    if (kept) id = kept.id;   // #1389 (17): for a layer in a locked group (a comment's pin, the assistant) its group is chosen
    FM.selectMode = false;   // single-select anywhere (canvas/clip/head) exits multi-select mode (#r8)
    // Selecting a DIFFERENT layer must close the crop tool — it has no rAF loop and never self-closes,
    // so it stayed bound to the old layer (composited uncropped) while the inspector showed the new one.
    if (FM.cropTool && FM.cropTool.isActive() && FM.cropTool.layerId && FM.cropTool.layerId() !== id) FM.cropTool.stop();
    // Isolate is scoped to the layer it was armed on — selecting anything else drops it, so you can
    // never be left looking at a filtered scene and wondering why the others vanished.
    if (FM.isolate && FM.isolate.id !== id && FM.setIsolate) FM.setIsolate(0);
    // …and the text editor, for the same reason the crop tool is stopped two lines up: it is bound to
    // ONE layer and never self-closes, so deselecting left the whole editing surface up, still asking
    // for the blue tick (queue 523). Passed the INCOMING id, because selectedId has not been written
    // yet at this point.
    if (FM.textEdit && FM.textEdit.syncToSelection) FM.textEdit.syncToSelection(id);
    /* WHAT HE WAS WORKING ON A MOMENT AGO (queue 690). A few recent selections, newest first, so a tool
       opened from one clip can aim at the one he had before it. The case that needed it: Audio →
       keyframes is only reachable from the SONG's own Volume card, so by the time the sheet opens the
       song is the selection and the Logo he was just working on is not — and a song has no picture to
       drive. Ids only, never saved (it lives on FM, not the scene); a stale id simply fails to resolve. */
    if (id) { const r = FM._recentSel || (FM._recentSel = []); const at = r.indexOf(id); if (at >= 0) r.splice(at, 1); r.unshift(id); if (r.length > 8) r.length = 8; }
    FM.scene.selectedId = id;
    FM.scene.selectedIds = id ? [id] : [];
    FM.syncSelectionChrome();   // BEFORE the rebuild — sel-mode/sel-multi change what it renders
    /* ONE rebuild, not two. FM.layersPanel.refresh() is a compatibility shim whose whole body is
     * FM.timeline.rebuild() (see the alias below), so calling it here and rebuild() four lines later
     * rebuilt the ENTIRE timeline twice on the most common interaction in the app — autoFitDuration
     * over every layer, up to ~1,900 ruler divs through innerHTML, a row per clip, twice.
     * Measured (12 taps, 1440px, unthrottled): median tap 2.2 ms at 5 layers, 7.4 at 20, 17.0 at 40,
     * 32.8 ms at 80, with a constant 2.0 rebuilds per tap. */
    FM.inspector.refresh();
    FM.timeline.rebuild();
    if (FM.syncTopBar) FM.syncTopBar();   // name field ↔ layer name + delete button
    if (FM.canvasEdit) FM.canvasEdit.update();
  };

  // Scoped to the open group (Edit Group), not the whole project. Selecting layers you cannot even
  // see was wrong twice over: "Select All → Group Selection" swept the group you were INSIDE into its
  // own new child and bricked the project (a parent cycle — see FM.groupSelection), and "Select All →
  // Delete" inside a group deleted every layer in the document rather than the group's contents.
  FM.selectAll = function () {
    const pool = FM.groupContext ? FM.groupDescendants(FM.groupContext) : FM.scene.layers;
    const ids = pool.filter(l => { const h = FM.heldAround(l); return !h || h === l; }).map(l => l.id);   // #1389 (17): a locked group is chosen, not what is in it
    FM.scene.selectedIds = ids;
    FM.scene.selectedId = ids.length ? ids[0] : null;
    FM.refreshAll();   // FM.* so the multi-select chrome (Group button, sel-multi class, top bar) syncs
  };

  // Shift/Cmd-click: add or remove a layer from the selection set.
  FM.toggleSelect = function (id, silent) {
    let ids = FM.selectionIds().slice();
    const kept = FM.heldAround(FM.layerById(FM.scene, id)); if (kept) id = kept.id;   // as FM.selectLayer: for a layer in a locked group, its group
    if (ids.includes(id)) { ids = ids.filter(x => x !== id); FM.scene.selectedId = ids.length ? ids[ids.length - 1] : null; }
    else { ids.push(id); FM.scene.selectedId = id; }
    FM.scene.selectedIds = ids;
    if (silent) return;   // paint-select updates mid-gesture — a rebuild here would detach the pointer's target
    FM.refreshAll();   // sync the multi-select chrome (was inspector+timeline only → Group button/sel-multi never appeared)
  };

  // Delete every layer in the selection set (one history step).
  // Leave the Edit Group view if the group it is scoped to no longer exists. Shared by deleteSelected
  // (and, until queue 177 removed it, resetProject); deleteLayer and history.restore already had their own equivalent.
  function exitDeadGroupContext() {
    if (!FM.groupContext) return;
    if (FM.scene.layers.some(l => l.id === FM.groupContext)) return;
    if (FM.exitGroup) FM.exitGroup(true); else FM.groupContext = null;
  }

  /* ═══ DELETING A LAYER OTHERS FOLLOW LEAVES THEM WHERE THEY ARE (queue 914.13) ═══════════════════════════
   * Only a GROUP took its children with it. Any other parent — a Null above all — was filtered out and its
   * children kept a `parent` pointing at an id that no longer exists: applyParentChain stops at the missing link,
   * so they drew at their raw LOCAL numbers and jumped (the #912 audit: a square from the middle of the canvas to
   * its top-left corner), and the dead id was saved into the file — the corruption the orphan-parent sweep exists
   * to catch. His answer, 22 Sep: *"Stay exactly where they are"*.
   * So each surviving child is re-hung on the first ancestor that survives the delete (the project if none), with
   * the deleted chain's placement baked in by planParentBake — the bake grouping does (queue 914.4), read off the
   * renderer's own matrices. ALL plans are made BEFORE anything is removed or re-hung: the frames need the dead
   * parent still there to be read. One exception: a surviving half of a split parent that is on screen at the
   * playhead — the child was already following THAT half, so it keeps following it instead of freezing.
   * What cannot be kept is SAID, in grouping's words: a parent that moved is matched at the playhead only, and a
   * path that cannot be turned exactly drops into its new frame unbaked. One commit, so one undo puts every
   * child's numbers and link back exactly. Returns the toast text, or '' when nothing needed saying. */
  function rehomeOrphans(gone) {
    const t = FM.time;
    const covers = l => t >= (l.start || 0) - 1e-9 && t <= (l.start || 0) + (l.duration || 0) + 1e-9;
    const lift = pid => {
      const seen = new Set();
      while (pid && gone.has(pid) && !seen.has(pid)) { seen.add(pid); const pl = FM.layerById(FM.scene, pid); pid = pl ? pl.parent : null; }
      return (pid && FM.layerById(FM.scene, pid)) ? pid : null;
    };
    const todo = [];
    FM.scene.layers.forEach(l => {
      if (gone.has(l.id) || !l.parent || !gone.has(l.parent)) return;
      const p = FM.layerById(FM.scene, l.parent);
      const half = (p && p.splitOf) ? FM.scene.layers.find(s => s !== p && !gone.has(s.id) && s.splitOf === p.splitOf && covers(s)) : null;
      const to = half ? half.id : lift(l.parent);
      todo.push({ l: l, to: to, half: !!half, plan: planParentBake(l, to, t) });
    });
    const moved = [], unbaked = [];
    todo.forEach(o => {
      if (o.plan) { o.plan.apply(); if (o.plan.moving && !o.half) moved.push(o.l); }
      else if (o.l.transform) unbaked.push(o.l);   // no transform = nothing on screen to keep
      o.l.parent = o.to;
    });
    const names = ls => '“' + (ls[0].name || 'Layer') + '”' + (ls.length > 1 ? ' and ' + (ls.length - 1) + ' more' : '');
    const notes = [];
    if (moved.length) notes.push(names(moved) + ' followed a layer that moves. Kept where ' + (moved.length > 1 ? 'they are' : 'it is') + ' now, without that motion');
    if (unbaked.length) notes.push(names(unbaked) + ' could not keep ' + (unbaked.length > 1 ? 'their' : 'its') + ' place. A keyframed path cannot be turned onto the layer above without changing it');
    return notes.join('. ');
  }

  /* ═══ STOP ONE LAYER MAKING NOISE AND HOLDING PICTURES (queue 921 S0) ═════════════════════════════
   * Lifted out of deleteLayer / deleteSelected, which carried the same line twice. It deliberately does
   * NOT destroy the media registry entry or its IndexedDB blob — undo restores the layer's JSON only,
   * so freeing the media here is what made an undone delete come back permanently BLANK. This is the
   * playback half: silence it, hand back the decoded caches, release its audio effects.
   * Collab needs it for the same moment from the other side: a layer somebody ELSE deleted has to stop
   * playing on this device too, and it arrives as an op rather than as a call to deleteLayer. */
  FM.teardownLayerPlayback = function (id) {
    const m = FM.media.get(id);
    if (!m) return false;
    if (m.el) { try { m.el.pause(); m.el.muted = true; } catch (e) {} }
    if (m.frameCache) setTimeout(FM.makeFramesSoon, 0);   // #1239: the room it leaves, once the clip is out of the project
    FM.clearFrameCache(m);
    if (FM.clearClipStrip) FM.clearClipStrip(m);
    if (FM.audioFxLive) FM.audioFxLive.release(id);
    return true;
  };
  /* A deleted clip's synthesized (reversed) audio plays from a flat node list that is not keyed by
     layer, so it keeps sounding after the clip has gone — the only way to stop it is to rebuild the
     active nodes from the current layer set. Same reason, same call, three sites now (queue 921 S0:
     the third is a remote delete arriving during playback). */
  FM.restartAudioIfPlaying = function () {
    if (FM.playing && FM.audioPlay) { FM.audioPlay.stop(); FM.audioPlay.start(); return true; }
    return false;
  };

  /* ═══ SOMEBODY ELSE JUST TOOK THE LAYER YOU WERE HOLDING (queue 921 S0, spec §8.7) ════════════════
   * Everything that has a grip on ONE layer, let go of it: the on-canvas tools, a canvas drag, and any
   * timeline gesture. Without this, the finger that is still down finishes its gesture against a layer
   * that no longer exists — the pointerup writes a start time or a transform onto a dead object, the
   * next diff sends it, and on a phone the sheet stays up over nothing.
   * The tool list is the one `projects.open` already tears down for the same reason (storage.js), plus
   * the three that arrived after it. Every stop is matched on the tool's OWN layer id, so a tool
   * pointed at a different layer is left alone.
   * Returns true if anything was actually holding it. */
  FM.cancelGesturesOn = function (layerId) {
    if (!layerId) return false;
    let hit = false;
    const stopIf = (tool, live, idOf, stop) => {
      if (!tool || !live()) return;
      let id = null;
      try { id = idOf(); } catch (e) { id = null; }
      if (id !== layerId) return;
      try { stop(); hit = true; } catch (e) {}
    };
    const T = FM;
    stopIf(T.textEdit, () => T.textEdit.isActive(), () => T.textEdit.layerId(), () => T.textEdit.stop());
    stopIf(T.maskTool, () => T.maskTool.isActive(), () => T.maskTool.layerId(), () => T.maskTool.stop());
    stopIf(T.pointEdit, () => T.pointEdit.isActive(), () => T.pointEdit.layerId(), () => T.pointEdit.stop());
    stopIf(T.cropTool, () => T.cropTool.isActive(), () => T.cropTool.layerId(), () => T.cropTool.stop());
    stopIf(T.fillDrag, () => T.fillDrag.isActive(), () => T.fillDrag.layerId(), () => T.fillDrag.stop());
    stopIf(T.motionPath, () => T.motionPath.isActive(), () => T.motionPath.layerId(), () => T.motionPath.stop());
    stopIf(T.touchupTool, () => T.touchupTool.isOpen(), () => T.touchupTool.layerId(), () => T.touchupTool.close());
    stopIf(T.tracker, () => T.tracker.isPicking(), () => T.tracker.layerId(), () => T.tracker.cancel());
    stopIf(T.drawTools, () => !!(T.drawTool && T.drawTool.active), () => T.drawTools.layerId(), () => T.drawTools.stop());
    // …and the graph editor, the tenth name in §8.7's list: an easing handle held in Move & Transform
    // writes kf.bez on every pointermove and commits a history step on release (review fix).
    stopIf(T.graphEditor, () => T.graphEditor.isActive(), () => T.graphEditor.layerId(), () => T.graphEditor.stop());
    /* …and the effects browser, which is not a gesture but is a full panel aimed at this layer (the
       queue-905 reasoning: a sheet that looks live over a layer that is gone). close(), never the
       ordinary exit — that one means Done and would commit picks to nothing. */
    if (FM.fxBrowser && FM.fxBrowser.isOpen && FM.fxBrowser.isOpen()
        && FM.fxBrowser.layerId && FM.fxBrowser.layerId() === layerId && FM.fxBrowser.close) { try { FM.fxBrowser.close(); hit = true; } catch (e) {} }
    const same = id => id === layerId;
    if (FM.canvasEdit && FM.canvasEdit.cancelDrag && FM.canvasEdit.cancelDrag(same)) hit = true;
    if (FM.timeline && FM.timeline.abortGestures && FM.timeline.abortGestures(same)) hit = true;
    if (FM.simpleTimeline && FM.simpleTimeline.abortGestures && FM.simpleTimeline.abortGestures(same)) hit = true;   // 2.5: inert in Full (no gesture is ever live there)
    // The 629 rule: if the layer he was on has gone, select nothing rather than something he did not pick.
    if (FM.scene && FM.scene.selectedId === layerId && !FM.layerById(FM.scene, layerId)) {
      FM.scene.selectedId = null;
      FM.scene.selectedIds = (FM.scene.selectedIds || []).filter(sid => FM.layerById(FM.scene, sid));
    }
    return hit;
  };

  FM.deleteSelected = function () {
    const sel = FM.selectionIds(); if (!sel.length) return;
    // Tear down any open overlay tool first (deleteLayer already does) — Delete during crop/point-edit
    // otherwise orphaned the overlay and left its "Done" button dead over a deleted layer.
    if (FM.cropTool && FM.cropTool.isActive && FM.cropTool.isActive()) FM.cropTool.stop();
    if (FM.pointEdit && FM.pointEdit.isActive && FM.pointEdit.isActive()) FM.pointEdit.stop();
    if (FM.fillDrag && FM.fillDrag.isActive && FM.fillDrag.isActive()) FM.fillDrag.stop();
    if (FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive()) FM.textEdit.stop();
    if (FM.touchupTool && FM.touchupTool.isOpen && FM.touchupTool.isOpen()) FM.touchupTool.close();
    if (FM.tracker && FM.tracker.isPicking && FM.tracker.isPicking()) FM.tracker.cancel();   // …as deleteLayer does: Auto-track's box and bar stayed over a clip that was gone
    /* …and what else can stand over one of them: on a computer the look's three columns leave the bin live beside the effects browser, which stayed up over nothing */
    [FM.maskTool, FM.motionPath, FM.graphEditor].forEach(T => { if (T && T.isActive && T.isActive() && T.layerId && sel.indexOf(T.layerId()) >= 0) T.stop(); });
    if (FM.fxBrowser && FM.fxBrowser.isOpen && FM.fxBrowser.isOpen() && FM.fxBrowser.layerId && sel.indexOf(FM.fxBrowser.layerId()) >= 0) FM.fxBrowser.close();
    // Cascade groups → their members (mirror deleteLayer) — deleting a group row must not leave its
    // members behind pointing at a dead parent id.
    const set = new Set(sel);
    sel.forEach(id => { const l = FM.layerById(FM.scene, id); if (l && l.type === 'group' && FM.groupDescendants) FM.groupDescendants(id).forEach(m => set.add(m.id)); });
    // Stop native/synth audio + drop the (rebuildable) frame cache — but DON'T destroy the media
    // registry entry or its IDB blob: undo restores the layer JSON, and a wiped blob = permanently
    // blank clip + lost footage (same fix as deleteLayer). Orphans are reaped by the boot sweep.
    set.forEach(id => FM.teardownLayerPlayback(id));
    const rehomed = rehomeOrphans(set);   // queue 914.13: BEFORE the filter — the bake reads the dead parents' frames
    FM.scene.layers = FM.scene.layers.filter(l => !set.has(l.id));
    /* …and if the group you were INSIDE was in that set, leave it. deleteLayer already validates this
     * and so does history.restore on undo; deleteSelected did not, and Select All inside a group
     * routinely includes the group itself (FM.selectAll takes every layer in the project, not just
     * the ones in scope). Left dangling, FM.groupContext still named the dead group: the crumb stayed
     * on screen with its name, body.group-editing stayed set, the timeline rendered ZERO rows with no
     * empty state, and any group created afterwards was written with `parent` pointing at a deleted
     * id — then autosaved. */
    exitDeadGroupContext();
    /* ⚠️ DELETING SELECTS NOTHING (queue 556). Ezra: *"When deleting a layer it shouldn't select the
       last layer selected but just close every layer and leave you in the timeline"*.
       It was falling back to `layers[0]`, which on a phone immediately re-opens THAT layer's option
       sheet over the timeline he was trying to get back to — so a delete ended with a panel up for a
       layer he never chose. Nothing selected is also the honest state: he deleted the thing he was
       working on. */
    FM.scene.selectedId = null;
    FM.scene.selectedIds = [];
    // Keyboard Delete/Backspace routes here; mirror deleteLayer's reversed-audio rebuild so a deleted
    // reversed clip's synthesized audio stops (forward elements were just paused above). (#6)
    FM.restartAudioIfPlaying();
    FM.refreshAll();   // FM.* (not the local) so the mobile wrapper runs → deleting the last layer drops the sheet (#13)
    if (FM.history) FM.history.commit();
    if (rehomed && FM.toast) FM.toast('Deleted. ' + rehomed, 5000);
  };

  FM.deleteLayer = function (id, _nested) {
    if (FM.tracker && FM.tracker.isPicking && FM.tracker.isPicking()) FM.tracker.cancel();   // don't leave a dead tracking overlay
    if (FM.pointEdit && FM.pointEdit.isActive && FM.pointEdit.isActive()) FM.pointEdit.stop();
    if (FM.cropTool && FM.cropTool.isActive && FM.cropTool.isActive()) FM.cropTool.stop();
    if (FM.fillDrag && FM.fillDrag.isActive && FM.fillDrag.isActive()) FM.fillDrag.stop();
    if (FM.graphEditor && FM.graphEditor.isActive && FM.graphEditor.isActive() && FM.graphEditor.layerId() === id) FM.graphEditor.stop();   // a point of its curve in the hand: Undo brings the layer back with the curve it had
    if (FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive() && FM.textEdit.layerId() === id) FM.textEdit.stop();   // don't leave a dead text editor over a deleted layer
    /* …AND THE EFFECTS BROWSER, for exactly the same reason (queue 905, found by hammering under #860).
     * Every tool above is stopped when the layer under it disappears; this one was the sixth to arrive
     * and was never added, so deleting a layer with the effects browser open left a full panel of tiles
     * sitting over a layer that no longer existed. Measured: the sheet stays up, the selection goes to
     * null, and tapping a tile does nothing at all — no wrong-layer damage, but a screen that looks live
     * and is inert, which is his "a bit broken and foggy" in as many words.
     * ⚠️ close(), NOT the usual exit. Queue 389 made every ordinary exit mean Done and COMMIT the picks,
     * which is right when you are leaving a layer and wrong when the layer has been deleted — there is
     * nothing left to commit them to. */
    if (FM.fxBrowser && FM.fxBrowser.isOpen && FM.fxBrowser.isOpen()
        && FM.fxBrowser.layerId && FM.fxBrowser.layerId() === id && FM.fxBrowser.close) FM.fxBrowser.close();
    if (FM.groupContext === id && FM.exitGroup) FM.exitGroup(true);   // deleting the group you're inside
    // Deleting a GROUP deletes its members too. Recurse first so nested groups cascade and
    // each member's media/audio teardown runs through this same path — but refresh/undo commit
    // only once, at the outermost call (one Ctrl+Z restores the whole group). (#r7)
    const target = FM.scene.layers.find(l => l.id === id);
    /* queue 914.13: the children of anything this delete removes keep their place — see rehomeOrphans. Once, at
       the outermost call and before the cascade: the set is the layer plus a group's whole subtree, exactly what
       the cascade below removes. */
    let rehomed = '';
    if (!_nested) {
      const gone = new Set([id]);
      if (target && target.type === 'group' && FM.groupDescendants) FM.groupDescendants(id).forEach(d => gone.add(d.id));
      rehomed = rehomeOrphans(gone);
    }
    const seen = _nested || new Set();   // #1296: the groups this delete is inside of. Two that are each other's parent walked down one another until the app gave up
    seen.add(id);
    if (target && target.type === 'group') {
      FM.scene.layers.filter(l => l.parent === id && !seen.has(l.id)).forEach(child => FM.deleteLayer(child.id, seen));
    }
    FM.teardownLayerPlayback(id);   // stop a deleted forward clip's native audio (#6)
    FM.scene.layers = FM.scene.layers.filter(l => l.id !== id);
    // Deliberately KEEP the media registry entry and its IndexedDB blob: undo restores the layer's
    // JSON only, so destroying media here made an undone delete come back permanently BLANK (the
    // worst kind of data loss). Truly orphaned blobs are reaped by the boot-time pruneOrphans sweep.
    if (_nested) return;   // outermost call finishes the teardown below exactly once (#r7)
    // A deleted clip's synthesized (reversed) audio plays from a flat node list not keyed by layer, so
    // it keeps sounding after the clip is gone. Rebuild the active nodes from the post-delete layer set.
    FM.restartAudioIfPlaying();
    // VALIDATE, don't just compare to id: deleting a group cascades to its members, so selectedId may
    // point at a now-deleted DESCENDANT (not id itself) — a phone zombie edit-mode on a dead layer.
    // …and the same on this path (queue 556) — see the note in deleteSelected. Still VALIDATED rather
    // than blindly cleared: deleting a group cascades to its members, so a selection that survived the
    // delete is a selection he still has, and only a dead one becomes "nothing".
    if (!FM.layerById(FM.scene, FM.scene.selectedId)) FM.scene.selectedId = null;
    FM.scene.selectedIds = (FM.scene.selectedIds || []).filter(sid => FM.layerById(FM.scene, sid));
    if (!FM.scene.selectedIds.length && FM.scene.selectedId) FM.scene.selectedIds = [FM.scene.selectedId];
    FM.refreshAll();   // FM.* (not the local) so the mobile wrapper runs → deleting the last layer drops the sheet (#13)
    if (FM.history) FM.history.commit();
    if (rehomed && FM.toast) FM.toast('Deleted. ' + rehomed, 5000);
  };

  // An EMPTY group (Add → Elements). Grouping otherwise requires selecting two layers first, so there
  // was no way to make the container and then fill it — which is the order you actually work in when
  // you know a section is coming. A childless group draws nothing and is never pruned, so it simply
  // waits; parent layers to it, or drag them under it, and it starts behaving like any other group.
  FM.addEmptyGroup = function () {
    const P = FM.scene.project;
    const g = FM.makeLayer('group', { name: 'Group', x: 0, y: 0, start: 0, duration: P.duration || 5 });
    // Same insert as everything else (queue 298) — it honours the Add-layer marker, and it does the
    // group-context parenting this line used to do by hand, so the two cannot disagree.
    /* #1109: the text editor closes BEFORE the group exists. selectLayer below closes it too, and its step then held the group with the old layer still
       chosen: two steps for one tap, and the first Undo did nothing he could see */
    if (FM.textEdit && FM.textEdit.syncToSelection) FM.textEdit.syncToSelection(g.id);
    FM.insertLayer(g);
    FM.selectLayer(g.id);
    // …and the toast says the same words as the tile that made it (queue 412).
    if (FM.toast) FM.toast('New group', 1600);
    if (FM.history) FM.history.commit();
    return g;
  };

  /* ═══ A LAYER THAT FOLLOWS SOMETHING ELSE KEEPS ITS PLACE WHEN IT CHANGES PARENT (queue 914.4) ═══════════
   * A layer has ONE parent. Grouping re-parents every top-level member to the new group, so a member hung on
   * a Null (or on any layer left out of the selection) lost that link — its x/y had been LOCAL to the Null,
   * and they now landed in the group's identity frame. The #912 audit watched a square jump from the middle
   * of the canvas into its top-left corner. His answer, 22 Sep: *"Stay exactly where they are"*. So the old
   * parent's placement is BAKED into the layer before it moves — bakeGroupTransform's algebra, on the way in.
   * The two frames are read from the RENDERER (FM._layerCTM on a bare probe hung where the layer hangs), not
   * re-derived: applyParentChain resolves split halves, behaviors and a group's pivot, and a second copy of
   * that walk is how the canvas overlay and the picture came to disagree (queue 832). A parent chain only
   * translates, rotates and scales uniformly, so old-against-new is one similarity — an offset, a turn and a
   * factor — which folds exactly into x/y, rotation and scale, keyframes included.
   * Returns null when that cannot be done without changing his animation: a keyframed position that has to
   * be TURNED needs x and y keyed at the same moments with the same easing, and anything else would be a
   * silent approximation of his motion path. The caller leaves such a layer where it is and says so.
   * Not carried: jitter the renderer adds in the parent's frame (Wiggle) keeps its own numbers. */
  function frameAt(pid, t) {
    if (!FM._layerCTM) return null;
    return FM._layerCTM({ id: '__frame_probe', parent: pid || null, transform: { x: 0, y: 0, rotation: 0, scale: 1 } }, t, FM.scene);
  }
  // Degrees, UNWRAPPED, summed exactly as applyParentChain sums them — a weighted child keeps a FRACTION of
  // this, so 370° and 10° are different answers there even though the matrix cannot tell them apart.
  function chainTurn(pid, t) {
    let deg = 0; const seen = new Set(), turns = [];
    while (pid && !seen.has(pid)) {
      seen.add(pid);
      const pl = FM.clipAt(FM.scene, pid, t); if (!pl) break;
      const v = FM.evalProp((pl.transform || {}).rotation, t);
      const r = (FM.behaviorValue ? FM.behaviorValue(pl, 'rotation', v, t) : v) || 0;
      deg += r;
      turns.push({ r: r, keep: pl.parent ? linkKeeps(pl) : 1 });
      pid = pl.parent;
    }
    /* bughunt4 #1: applyParentChain now applies each parent's OWN link mode, so a 'locked' / 'weighted' parent keeps only part
       of what it inherits and hands down that net turn. With every link 'normal' (keep 1) the sum above is the very same
       number, added in the same order as before. */
    if (turns.every(o => o.keep === 1)) return deg;
    let net = 0;
    for (let i = turns.length - 1; i >= 0; i--) net = net * turns[i].keep + turns[i].r;
    return net;
  }
  // The share of its inherited turn a parented layer keeps — applyParentRotMode's own rule (compositor.js), as a factor.
  function linkKeeps(pl) {
    const mode = pl.parentMode || 'normal';
    if (mode === 'normal') return 1;
    if (mode !== 'weighted') return 0;
    const w = pl.parentWeight != null ? pl.parentWeight : 0.5;
    return w < 0 ? 0 : w > 1 ? 1 : w;
  }
  // Does anything between the old parent and the new frame move over time? Then the bake is exact at the
  // playhead only — where he is looking when he groups — and the layer stops following that motion.
  function chainMoves(fromId, toId) {
    // bughunt4 #1: a parent's keyed Width / Height, skew and depth move its children too now (applyParentChain)
    const moving = pl => ['x', 'y', 'rotation', 'scale', 'scaleX', 'scaleY', 'skewX', 'skewY', 'z'].some(k => FM.isAnimated((pl.transform || {})[k]))
      || !!pl.splitOf || (Array.isArray(pl.behaviors) && pl.behaviors.some(b => b && b.enabled !== false && ['x', 'y', 'rotation', 'scale'].indexOf(b.prop) >= 0));
    const walk = (pid, stop) => {
      const seen = new Set();
      while (pid && pid !== stop && !seen.has(pid)) {
        seen.add(pid);
        const pl = FM.layerById(FM.scene, pid); if (!pl) break;
        if (moving(pl)) return { moves: true, reached: false };
        pid = pl.parent;
      }
      return { moves: false, reached: pid === stop };
    };
    const up = walk(fromId, toId || null);
    return up.moves || (!up.reached && !!toId && walk(toId, null).moves);
  }
  function sameKeying(p, q) {
    if (p.kf.length !== q.kf.length || (p.loopMode || 'none') !== (q.loopMode || 'none')) return false;
    return p.kf.every((a, i) => {
      const b = q.kf[i];
      return Math.abs(a.t - b.t) < 1e-9 && (a.e || '') === (b.e || '')
        && JSON.stringify(a.bez || null) === JSON.stringify(b.bez || null) && JSON.stringify(a.ez || null) === JSON.stringify(b.ez || null)
        && (a.to == null) === (b.to == null) && (a.ti == null) === (b.ti == null);
    });
  }
  function planParentBake(l, toId, t) {
    const tr = l && l.transform;
    if (!tr) return null;
    const Mo = frameAt(l.parent, t), Mn = frameAt(toId, t);
    if (!Mo || !Mn) return null;
    const R = Mn.inverse().multiply(Mo);                     // local-to-old-parent → local-to-new-frame
    const s = Math.hypot(R.a, R.b);
    if (!(s > 0) || !isFinite(s) || ![R.c, R.d, R.e, R.f].every(isFinite)) return null;
    const turned = Math.abs(R.b) > 1e-9 * s || R.a < 0;
    const anim = FM.isAnimated, ax = anim(tr.x), ay = anim(tr.y);
    const x0 = ax ? 0 : (FM.evalProp(tr.x, t) || 0), y0 = ay ? 0 : (FM.evalProp(tr.y, t) || 0);
    // Rebuild a keyframed prop on `src`'s keying: value and tangents from the i-th keyframe of the source(s).
    const rekey = (src, val, tan) => {
      const out = JSON.parse(JSON.stringify(src));
      out.kf.forEach((k, i) => {
        k.v = val(i);
        if (k.to != null) k.to = tan(i, 'to');
        if (k.ti != null) k.ti = tan(i, 'ti');
      });
      return out;
    };
    const num = v => (typeof v === 'number' && isFinite(v)) ? v : 0;
    let nx, ny;
    if (!ax && !ay) { nx = R.e + R.a * x0 + R.c * y0; ny = R.f + R.b * x0 + R.d * y0; }
    else if (!turned) {                                        // no turn: each axis maps on its own, exactly
      nx = ax ? rekey(tr.x, i => R.e + R.a * num(tr.x.kf[i].v), (i, k) => R.a * num(tr.x.kf[i][k])) : R.e + R.a * x0;
      ny = ay ? rekey(tr.y, i => R.f + R.d * num(tr.y.kf[i].v), (i, k) => R.d * num(tr.y.kf[i][k])) : R.f + R.d * y0;
    } else if (ax && !ay) {                                    // x moves, y is still: both follow x's keying
      nx = rekey(tr.x, i => R.e + R.a * num(tr.x.kf[i].v) + R.c * y0, (i, k) => R.a * num(tr.x.kf[i][k]));
      ny = rekey(tr.x, i => R.f + R.b * num(tr.x.kf[i].v) + R.d * y0, (i, k) => R.b * num(tr.x.kf[i][k]));
    } else if (!ax && ay) {
      nx = rekey(tr.y, i => R.e + R.a * x0 + R.c * num(tr.y.kf[i].v), (i, k) => R.c * num(tr.y.kf[i][k]));
      ny = rekey(tr.y, i => R.f + R.b * x0 + R.d * num(tr.y.kf[i].v), (i, k) => R.d * num(tr.y.kf[i][k]));
    } else if (sameKeying(tr.x, tr.y)) {
      const X = tr.x.kf, Y = tr.y.kf;
      nx = rekey(tr.x, i => R.e + R.a * num(X[i].v) + R.c * num(Y[i].v), (i, k) => R.a * num(X[i][k]) + R.c * num(Y[i][k]));
      ny = rekey(tr.x, i => R.f + R.b * num(X[i].v) + R.d * num(Y[i].v), (i, k) => R.b * num(X[i][k]) + R.d * num(Y[i][k]));
    } else return null;
    // The turn the layer's own ANGLE inherits: all of it normally, none when 'locked', a fraction when
    // 'weighted' — exactly what applyParentRotMode takes back off it in the renderer.
    const mode = l.parentMode || 'normal';
    const w = mode === 'locked' ? 0 : mode === 'weighted' ? Math.max(0, Math.min(1, l.parentWeight != null ? +l.parentWeight || 0 : 0.5)) : 1;
    const turn = (chainTurn(l.parent, t) - chainTurn(toId, t)) * w;
    return {
      moving: chainMoves(l.parent, toId),
      apply() {
        tr.x = nx; tr.y = ny;
        if (turn) {
          if (anim(tr.rotation)) tr.rotation.kf.forEach(k => { k.v = num(k.v) + turn; });
          else tr.rotation = num(FM.evalProp(tr.rotation, t)) + turn;
        }
        if (Math.abs(s - 1) > 1e-12 && tr.scale != null) {
          if (anim(tr.scale)) tr.scale.kf.forEach(k => { k.v = num(k.v) * s; if (k.to != null) k.to = num(k.to) * s; if (k.ti != null) k.ti = num(k.ti) * s; });
          else tr.scale = num(FM.evalProp(tr.scale, t)) * s;
        }
      },
    };
  }
  FM._planParentBake = planParentBake;   // suite seam (queue 914.4)

  /* ═══ LINKING A LAYER TO A PARENT, OR UNLINKING IT, LEAVES IT WHERE IT IS (queue 690, third hunt) ═════════════
   * The link button (#btn-parent on PC, #m-dup on the phone) and the Parent row in Move & Transform only wrote
   * `layer.parent = id`. The renderer reads a child's x/y as an offset FROM its parent (applyParentChain
   * translates to the parent's x/y first), so the layer was drawn at parent + its own numbers: add a shape and a
   * Controller — both land in the middle — and link them, exactly as the Controller's own toast says to, and the
   * shape jumped to the bottom-right corner with three quarters of it off the canvas. Picking None threw a linked
   * layer the other way. For deleting a parent and for grouping he already chose *"Stay exactly where they are"*
   * (#914 clauses 4 and 13), and planParentBake is that maths; this is the one door both pickers now go through.
   * The groups whose families change are pinned first (FM.settleGroupPivotsAbove), so a layer joining or leaving
   * a scaled group does not drag the pivot its neighbours turn about. What cannot be kept — a keyframed path that
   * would have to be TURNED into the new frame with x and y keyed at different moments — is still linked (he
   * asked for the link) and SAID, in the words deleting a parent uses. Returns that note, or ''. */
  function relinkParent(layer, toId) {
    toId = toId || null;
    const from = layer.parent || null;
    if (from === toId) return '';
    if (FM.settleGroupPivotsAbove) { FM.settleGroupPivotsAbove(from); FM.settleGroupPivotsAbove(toId); }
    const plan = planParentBake(layer, toId, FM.time);
    if (plan) plan.apply();
    layer.parent = toId;
    if (toId && !layer.parentMode) layer.parentMode = 'normal';
    return (plan || !layer.transform) ? '' : '“' + (layer.name || 'Layer') + '” could not keep its place. A keyframed path cannot be turned into its new parent without changing it';
  }
  FM.relinkParent = relinkParent;

  // ---- Grouping: a 'group' layer is an invisible transform parent; members follow it
  // via the existing parent chain. Timeline shows the group as a collapsible row.
  // opts.mask → MASKING group: the top member clips the rest (composited as one unit in renderScene).
  FM.groupSelection = function (opts) {
    opts = opts || {};
    const ids = FM.selectionIds();
    // A group can never contain something it lives INSIDE. FM.selectAll used to hand back every layer
    // in the project, so "Select All → Group Selection" while editing a group made the open group a
    // member of its own new child: G.parent === G2 while G2.parent === G. The first parent walk after
    // that threw, and because the cycle lives in FM.scene.layers the autosave persisted it — the
    // project could not be opened or deleted again. selectAll is scoped now; this is the second lock
    // on the same door, because ANY future path that offers an ancestor as a member is the same brick.
    const ancestors = new Set();
    for (let a = FM.groupContext, hops = 0; a && hops < 64; hops++) {
      ancestors.add(a);
      const up = FM.scene.layers.find(l => l.id === a);
      a = up && up.parent;
    }
    let members = FM.scene.layers.filter(l => ids.includes(l.id) && l.type !== 'camera' && !ancestors.has(l.id));
    /* queue 914.4: A MEMBER HUNG ON SOMETHING OUTSIDE THE SELECTION STAYS WHERE IT IS. The group starts at
       identity, so a member lands in the group's PARENT's frame — the open group, or the project. Every member
       whose parent is neither another member nor that frame gets the old parent's placement baked in before it
       is re-parented (see planParentBake). One that cannot be baked without changing its animation stays out of
       the group, on its old parent; a member hung on THAT one then needs a bake of its own, hence the loop —
       it always ends, because every pass that goes round again has removed a member. */
    const frameId = FM.groupContext || null;
    const plans = new Map(), leftOut = [];
    for (;;) {
      const inSet = new Set(members.map(l => l.id)), out = [];
      plans.clear();
      members.forEach(l => {
        if (l.parent && inSet.has(l.parent)) return;          // follows another member: that link is kept
        if ((l.parent || null) === frameId) return;            // already hangs in the frame it lands in
        const plan = planParentBake(l, frameId, FM.time);
        if (plan) plans.set(l.id, plan); else out.push(l);
      });
      if (!out.length) break;
      members = members.filter(l => out.indexOf(l) < 0);
      out.forEach(l => leftOut.push(l));
    }
    const nameList = ls => '“' + (ls[0].name || 'Layer') + '”' + (ls.length > 1 ? ' and ' + (ls.length - 1) + ' more' : '');
    const leftMsg = leftOut.length ? nameList(leftOut) + ' stayed outside: ' + (leftOut.length > 1 ? 'their' : 'its') + ' keyframed path follows another layer and cannot be turned into the group without changing it' : '';
    if (members.length < 2) { if (leftMsg && FM.toast) FM.toast(leftMsg, 5000); return; }
    const start = Math.min.apply(null, members.map(l => l.start));
    const end = Math.max.apply(null, members.map(l => l.start + l.duration));
    // NEUTRAL transform (0,0) — the group becomes the members' PARENT, so any x/y here would
    // instantly displace every member by that amount the moment they're grouped.
    /* A NEW GROUP STARTS CLOSED (queue 192/193). Ezra: "when I group stuff I want the layers grouped to
     * move inside the group not be duplicated and left outside the group", and "groups inside groups
     * should show up on the original timeline, only when you go inside the group".
     * Nothing was ever duplicated — groupSelection re-inserts the very same layer objects and the scene
     * grows by exactly one row, the group itself. What he was seeing is that a new group opened
     * EXPANDED, so its members stayed listed on the top-level timeline underneath it, which looks
     * exactly like copies left outside; and with nested groups, every level was listed at once (his
     * screenshot: four Group rows stacked, then the two shapes). Starting closed makes grouping do
     * visually what it does structurally — the layers go in — and the chevron, or entering the group,
     * is how you look inside. */
    const g = FM.makeLayer('group', { name: opts.mask ? 'Mask Group' : 'Group', x: 0, y: 0, start: start, duration: end - start });
    g.collapsed = true;
    if (opts.mask) g.maskGroup = true;
    if (FM.groupContext) g.parent = FM.groupContext;   // grouping while editing a group nests inside it
    // Re-parent only top-level members — a child whose parent is also being grouped keeps it.
    // Tested against MEMBERS, not the raw selection: a layer can be selected and still be refused as
    // a member (a camera, or an ancestor caught by the guard above), and if its children checked the
    // selection they would keep pointing at a non-member and the new group would come out empty.
    const memberIds = new Set(members.map(l => l.id));
    /* A MEMBER THAT IS ITSELF A GROUP BRINGS ITS WHOLE SUBTREE (bug hunt, 21 Aug). Only the selected
     * members were pulled contiguous under the new row; a member group's CHILDREN are not in the
     * selection, so they stayed where they were in the array while their group row moved — and the
     * layer array IS the stacking order, so the picture silently re-stacked.
     * Measured (tests/_groupstack.html): group two shapes, then group THAT group with a layer sitting
     * below them, and the overlap pixel went from red to blue — a layer that was behind came to the
     * front, from a structural edit that draws nothing.
     * Computed BEFORE the re-parent below: after it, a top-level member's parent is `g`, which is not
     * in scene.layers yet, so FM.isAncestor's walk would break at the first hop and find nothing. */
    const movingIds = new Set();
    FM.scene.layers.forEach(l => {
      if (memberIds.has(l.id)) { movingIds.add(l.id); return; }
      for (let i = 0; i < members.length; i++) {
        if (members[i].type === 'group' && FM.isAncestor(FM.scene, members[i].id, l.id)) { movingIds.add(l.id); return; }
      }
    });
    const moving = FM.scene.layers.filter(l => movingIds.has(l.id));   // current array order = current stacking
    members.forEach(l => {
      if (l.parent && memberIds.has(l.parent)) return;
      const plan = plans.get(l.id);
      if (plan) plan.apply();                                   // queue 914.4: BEFORE the link changes — see above
      l.parent = g.id;
    });
    // Pull them contiguous directly under the group row (top-most mover's slot).
    const topIdx = FM.scene.layers.findIndex(l => movingIds.has(l.id));
    FM.scene.layers = FM.scene.layers.filter(l => !movingIds.has(l.id));
    FM.scene.layers.splice(Math.max(0, Math.min(topIdx, FM.scene.layers.length)), 0, g);
    Array.prototype.splice.apply(FM.scene.layers, [FM.scene.layers.indexOf(g) + 1, 0].concat(moving));
    FM.selectMode = false;
    FM.selectLayer(g.id);
    /* …and what the bake could not keep is SAID: a parent that moves over time can be matched at the playhead
       only, and after that the layer no longer follows it. */
    const followed = members.filter(l => plans.has(l.id) && plans.get(l.id).moving);
    const notes = [];
    if (followed.length) notes.push(nameList(followed) + ' followed a layer that moves. Kept where ' + (followed.length > 1 ? 'they are' : 'it is') + ' now, without that motion');
    if (leftMsg) notes.push(leftMsg);
    if (FM.toast) FM.toast((opts.mask ? 'Masking group: its top layer clips the rest' : 'Grouped ' + members.length + ' layers') + (notes.length ? '. ' + notes.join('. ') : ''), notes.length ? 5000 : undefined);
    if (FM.history) FM.history.commit();
  };
  /* BAKE THE GROUP'S TRANSFORM INTO ITS MEMBERS ON THE WAY OUT (bug hunt, 21 Aug).
   * `groupSelection` is careful on the way IN — the group is created with a neutral (0,0) transform,
   * because "any x/y here would instantly displace every member the moment they're grouped". Ungroup
   * did not have the matching care on the way OUT: it re-parented the members and deleted the group,
   * transform and all. So if you had MOVED the group, every layer snapped back.
   * Measured by rendering (tests/_groupxform.html): three shapes at ink box 44,89..155,199, grouped and
   * the group moved to 74,54..185,194, then ungrouped — **back to 44,89..155,199**, exactly where they
   * were before the move. A positioning decision silently thrown away.
   * The maths is the same composition `applyParentChain` does: the parent's rotate/scale act on the
   * child's local position, its rotation adds, its scale multiplies.
   * ⚠️ ANIMATED group transforms are NOT baked, and that is deliberate rather than an oversight: a
   * keyframed group position cannot be folded into a child without resampling the child's own curve,
   * and a silent approximation of someone's animation is worse than saying so. Those keep the old
   * behaviour and SAY it, which is the one thing the old behaviour never did. */
  function bakeGroupTransform(g) {
    const gt = g.transform || {};
    // bughunt4 #1: a group's depth reaches its members now and is a uniform scale (a similarity), so it is baked like the rest
    const anim = ['x', 'y', 'rotation', 'scale', 'z'].some(k => FM.isAnimated && FM.isAnimated(gt[k]));
    const gx = FM.evalProp(gt.x, 0) || 0, gy = FM.evalProp(gt.y, 0) || 0;
    const grot = FM.evalProp(gt.rotation, 0) || 0, gsc = FM.evalProp(gt.scale, 0);
    const sc = (typeof gsc === 'number' && isFinite(gsc) && gsc !== 0) ? gsc : 1;
    const gz = gt.z != null ? (FM.evalProp(gt.z, 0) || 0) : 0;
    // …and so does its own link mode ('locked' / 'weighted' under a parent), which is a turn: baked too
    const linked = !!g.parent && (g.parentMode || 'normal') !== 'normal';
    const identity = !gx && !gy && !grot && sc === 1 && !gz && !linked;
    // ANIMATED FIRST (queue 739, hunt MEDIUM #22): identity is judged at t = 0, so a group keyed at rest and then moving
    // read as identity, returned 0, and its keyframes were dropped without a word.
    if (anim) return { baked: 0, skipped: -1 };            // -1 = "there was something, and it is animated"
    if (identity) return { baked: 0, skipped: 0 };
    /* ═══ THE BAKE MUST USE THE SAME PIVOT THE RENDERER DOES (queue 630) ═════════════════════════════
     * This function is the algebra of `applyParentChain` written out longhand, so the two are a matched
     * pair: whatever the renderer does to place a member, this must reproduce exactly, or ungrouping
     * moves everything you had positioned. When #630 taught the renderer to rotate/scale a group about
     * its ANCHOR instead of the origin, this still baked about the origin — and the shipped test
     * "ungrouping leaves the layers where the group put them" caught it immediately, reporting members
     * jumping from 59,22..148,159 to 41,64..103,159.
     * ═══ …AND A MEMBER WITH ITS OWN MOTION PATH KEEPS ITS PLACE TOO (queue 690, third hunt) ═════════════
     * This used to skip any member whose own x or y was keyframed — "cannot be shifted by editing one
     * number" — and say nothing. So after he dragged a group into place and tapped Ungroup, the still layers
     * stayed where the group put them and every layer with a move animation (the ones that make it a motion
     * graphic) snapped back to where it was before the move: measured 224 px, from 700,500 to 500,600 at 2 s.
     * A keyframed path CAN be re-expressed exactly — a move shifts every key, a scale multiplies them, a turn
     * needs x and y keyed together — and planParentBake (queue 914.4) already does precisely that, reading
     * both frames off the renderer's own matrices (so the pivot, split halves and a child's rotation mode come
     * with it by construction). Every member now goes through it, still and animated alike, so the two kinds
     * cannot come out of one group by two different sums. What it cannot carry — a path keyed on x and y at
     * different moments inside a TURNED group — is named by the caller, never dropped quietly.
     * ALL plans are made before ANY is applied, and the pivots above are pinned first: moving one member
     * changes the box a group without a stored pivot measures, and the next member's frame would then be
     * read off a different pivot than the one it was drawn with. */
    const to = g.parent || null;
    if (FM.settleGroupPivotsAbove) { FM.settleGroupPivotsAbove(g.id); }
    const plans = [], unbaked = [];
    FM.scene.layers.forEach(l => {
      if (l.parent !== g.id || !l.transform) return;
      const plan = planParentBake(l, to, FM.time);
      if (plan) plans.push(plan); else unbaked.push(l);
    });
    plans.forEach(p => p.apply());
    return { baked: plans.length, skipped: 0, unbaked: unbaked };
  }

  /* WHAT ELSE THE GROUP WAS CARRYING (bug hunt, 21 Aug). bakeGroupTransform above settles WHERE the
   * members end up; this settles how they LOOK, and ungroup was dropping both of these outright.
   * Measured by rendering (tests/_ungroupkeeps.html), with a plain group as the control:
   *   · a group at 35% opacity → its members snapped to full brightness (mean 89 → 255)
   *   · a HIDDEN group → everything inside it reappeared (ink 0 → 1800)
   * Both fold exactly onto the members: opacity multiplies, hidden is inherited. Kept OUT of
   * bakeGroupTransform on purpose — that one returns early when the transform is identity, and a group
   * can easily be faded or hidden without ever having been moved.
   * The group's EFFECTS are deliberately NOT baked, because they do not fold: a group effect runs once
   * over the composited group, and running it again on each member is a different picture, not the same
   * one. Same for a blend mode, and for an ANIMATED group opacity. Those are named out loud instead of
   * disappearing quietly — the same discipline as the animated-position toast below. */
  function bakeGroupLook(g) {
    const gt = g.transform || {};
    const animOp = !!(FM.isAnimated && FM.isAnimated(gt.opacity));
    let gop = 1;
    if (!animOp) { const v = FM.evalProp(gt.opacity, 0); gop = (typeof v === 'number' && isFinite(v)) ? v : 1; }
    const hidden = g.visible === false;
    const lost = [];
    if (animOp) lost.push('its fading');
    if (Array.isArray(g.effects) && g.effects.some(e => e && e.enabled !== false)) lost.push('its effects');
    if (g.blendMode && g.blendMode !== 'normal') lost.push('its blend mode');
    FM.scene.layers.forEach(l => {
      if (l.parent !== g.id) return;
      if (hidden) l.visible = false;
      const t = l.transform; if (!t) return;
      if (gop !== 1 && !(FM.isAnimated && FM.isAnimated(t.opacity))) {
        const lo = FM.evalProp(t.opacity, 0);
        t.opacity = ((typeof lo === 'number' && isFinite(lo)) ? lo : 1) * gop;
      }
    });
    return lost;
  }

  /* bughunt4 #1: WHAT A GROUP CARRIES THAT DOES NOT FOLD ONTO ITS LAYERS. Its Flip, unlinked Width / Height and Skew reach the
     members now (compositor.js applyParentChain), but none of them folds into a member's own numbers the way a move, a turn, a
     size and a depth do — planParentBake carries a similarity — and its X / Y tilt leans the group's picture as one plate. So,
     like its effects, they are NAMED rather than half-kept: the flip, stretch and skew come off the group BEFORE the bake plans,
     so the bake carries exactly the rest (a mirrored arrangement of un-mirrored layers would be neither the picture before nor
     the one he asked for). One undo brings the group back with all of them. */
  function dropUnfoldable(g) {
    const gt = g.transform || {}, lost = [];
    const off = (k, d) => gt[k] != null && (!!(FM.isAnimated && FM.isAnimated(gt[k])) || FM.evalProp(gt[k], 0) !== d);
    if (g.flipH || g.flipV) { lost.push('its flip'); g.flipH = false; g.flipV = false; }
    if (off('scaleX', 1) || off('scaleY', 1)) { lost.push('its stretch'); gt.scaleX = 1; gt.scaleY = 1; }
    if (off('skewX', 0) || off('skewY', 0)) { lost.push('its skew'); gt.skewX = 0; gt.skewY = 0; }
    if (off('rotationX', 0) || off('rotationY', 0)) lost.push('its tilt');
    return lost;
  }

  FM.ungroup = function (id) {
    const g = FM.scene.layers.find(l => l.id === id);
    if (!g || g.type !== 'group' || FM.lockedNo(FM.heldAround(g))) return;
    const kept = FM.lockedInside(g);   // on the way out its layers get their places anew: a locked one keeps the group together, as it keeps it from being deleted
    if (kept) { if (FM.toast) FM.toast('A layer in this group is locked: unlock ' + (kept.name || 'it') + ' first', 2200); return; }
    if (FM.groupContext === id) FM.exitGroup(true);
    const dropped = dropUnfoldable(g);                      // bughunt4 #1: BEFORE the bake plans, so it carries exactly the rest
    const bake = bakeGroupTransform(g);                     // BEFORE the members are re-parented
    const lost = dropped.concat(bakeGroupLook(g));          // …and so is everything that is not position
    // BOTH losses are said (queue 739): the animated-position note used to hide the effects/look note behind an else.
    const animMsg = 'This group’s position is animated. Ungrouping cannot carry that onto the layers, so they go back to their own positions';
    const lostMsg = lost.length ? 'Ungrouped, but ' + lost.join(' and ') + ' belonged to the group itself and cannot be carried onto the layers individually' : '';
    // …and a member whose keyframed path could not be carried out of the group is NAMED (queue 690, third hunt):
    // it drops into the group's parent with its own numbers, which moves it, and a silent move is the bug.
    const ub = bake.unbaked || [];
    const ubMsg = ub.length ? '“' + (ub[0].name || 'Layer') + '”' + (ub.length > 1 ? ' and ' + (ub.length - 1) + ' more' : '') + ' could not keep ' + (ub.length > 1 ? 'their' : 'its') + ' place. A keyframed path cannot be turned out of the group without changing it' : '';
    const msgs = [bake.skipped === -1 ? animMsg : '', lostMsg, ubMsg].filter(Boolean);
    if (FM.toast && msgs.length) FM.toast(msgs.join('. '), msgs.length > 1 ? 7000 : 6000);
    FM.scene.layers.forEach(l => { if (l.parent === id) l.parent = g.parent || null; });   // members lift into the parent context
    FM.scene.layers = FM.scene.layers.filter(l => l !== g);
    FM.selectLayer(null);
    FM.refreshAll();
    if (FM.history) FM.history.commit();
  };

  // ---- Edit Group: open a group in its own timeline view — only its members show, edit them
  // individually, then back out (‹ back / the crumb pill). Purely a view scope; time stays global.
  FM.groupContext = null;
  /* The floating "‹ Editing group  Group" pill is GONE (queue 190). Ezra: "Get rid of the editing group
     go back button pop up, the top left back button works fine." He is right — both back buttons already
     leave the group before they leave the project (#btn-back here, #m-back in js/mobile.js, deliberately
     the same ladder), so the pill was a second door to the same place parked across the bottom of the
     inspector. Checked that the remaining door works on BOTH before removing it, which is the lesson of
     queue 53, where Group's action survived and every way to reach it did not.
     What SURVIVES is `body.group-editing`: other rules key off it (the + FAB hides inside a group,
     because adding happens at project level), so this still runs — it just has no pill to update. */
  function updateGroupCrumb() {
    document.body.classList.toggle('group-editing', !!FM.groupContext);
    /* #1388 (6): inside a group the ‹ leaves the group (the click handler's first rung), so it says so; out of one it goes home. */
    const say = FM.groupContext ? 'Leave group' : 'Back to projects';
    const bb = document.getElementById('btn-back');
    if (bb) { bb.title = say; bb.setAttribute('aria-label', say); }
    const cb = document.getElementById('btn-back-corner');
    if (cb) cb.setAttribute('aria-label', say);
  }
  FM.enterGroup = function (id) {
    const g = FM.scene.layers.find(l => l.id === id && l.type === 'group');
    if (!g || FM.lockedNo(FM.heldAround(g))) return;   // #1389 (17): what is in a locked group is changed only from inside it
    FM.selectMode = false;
    FM.groupContext = id;
    FM.selectLayer(null);
    updateGroupCrumb();
    FM.refreshAll();
  };
  FM.exitGroup = function (silent) {
    const id = FM.groupContext;
    FM.groupContext = null;
    updateGroupCrumb();
    if (!silent && id && FM.scene.layers.some(l => l.id === id)) FM.selectLayer(id);
    else FM.refreshAll();
  };
  FM.groupDescendants = function (id) {
    const out = [], seen = new Set();
    const walk = gid => {
      if (seen.has(gid)) return;   // a parent cycle would recurse until the stack blew
      seen.add(gid);
      FM.scene.layers.forEach(l => { if (l.parent === gid) { out.push(l); if (l.type === 'group') walk(l.id); } });
    };
    walk(id);
    return out;
  };

  /* ═══ WHICH INSTANT A SAVED FRAME IS TAKEN AT (queue 631) ═══════════════════════════════════════
   * Ezra: *"I did save Frame as pnj on the last frame and I got a black image"*.
   * 📐 MEASURED on a 4-second project at 30fps, lit pixels at each instant:
   *     end - 2 frames 40,000 · end - 1 frame 40,000 · **end 0** · end + 1 frame 0
   * A clip occupies `[start, start+duration)`, so at EXACTLY the end nothing is on screen. That is the
   * correct rule for the renderer and the wrong answer for a person: "the last frame" to him is the
   * last frame that has a picture in it.
   * 🚨 AND IT IS NOT A CORNER HE HAD TO HUNT FOR. `FM.setTime(3.999)` snaps FORWARD to 4.000 — the
   * final fraction of a second rounds INTO the blank instant — so simply dragging the playhead to the
   * end lands exactly there. This is the same boundary that produced #626 and #627; those were fixed
   * where the app JUMPS, and this is the other half the entry named: where it EXPORTS an end.
   * A frame past the end is clamped back to the last real one, and on a clip's end before a gap, where the
   * picture shows that clip's last frame (queue 549), that frame is saved: the file was black. Anything else is
   * untouched, so a genuinely empty moment mid-timeline still saves as empty — which is the truth about that moment. */
  FM.frameExportTime = function (t) {
    const P = FM.scene.project, fps = P.fps || 30;
    if (!(t >= P.duration)) {
      /* Simple hands over the picture's own instant, a hair before that end (1e-4, FM._endInstantTime): asked again at the end itself it gives the same frame. Any other moment is saved as it is, between two frames too */
      const r = restingFrame(t), e = t + 1e-4;
      return r < t || !(FM._endInstantTime && FM._endInstantTime(FM.scene, e) < e) ? r : restingFrame(e);
    }
    return Math.max(0, P.duration - 1 / fps);
  };

  // Export the current frame as a PNG (clean render, no onion/overlays).
  /* ⚠️ IT HONOURS THE EXPORT DIALOG'S CHOICES NOW (queue 705). "This frame (PNG)" is a format INSIDE the
   * export dialog, so the Resolution rung and "Export just this layer" sit right above it — and both were
   * ignored, because `runExport` returns at the frame branch before either is read and this built its
   * canvas at the project size unconditionally. Measured: a 2160x3840 project with Resolution set to
   * "720p" saved a 2160x3840 PNG — four times the area he asked for, with the control that said otherwise
   * still on screen.
   * `opts` is optional so the toolbar's own snapshot button keeps behaving exactly as it did.
   * The scale is applied by rendering at full size and drawing down, rather than rendering into a
   * smaller canvas: `renderScene` reads the project's dimensions in several places, and a still is not
   * worth the risk of teaching it a second meaning for them. */
  /* bughunt3 #2: A STILL TAKEN STRAIGHT AFTER COMING BACK FROM HOME waits for the clips Home let go of, like every other export
     (js/exporter.js mediaBack says why). With nothing re-loading it runs at once, synchronously, exactly as before; while a
     re-load is in flight it toasts "Loading clips…" and renders when the clips are back (or the wait gives up). */
  FM.snapshotPNG = function (opts) {
    /* 1176 leftover (bughunt7 #2's doors): THE TOOLBAR'S STILL ASKS THE EXPORT GATE'S QUESTION TOO. The export dialog's own This
       frame (PNG) is refused with the rest of Export, and the camera button beside the transport (#btn-snapshot, Save current
       frame as PNG) renders the same frame to a file and asked nothing, so a watch-only copy could still be taken away a frame
       at a time. Refused here with the export notice, before anything is rendered; every caller reaches it through this. */
    if (exportTurnedOff()) return sayExportTurnedOff();
    const back = (FM.exporter && FM.exporter.mediaBack) ? FM.exporter.mediaBack(FM.scene, s => { if (FM.toast) FM.toast(s, 2500); }) : null;
    // (fold review R2) the wait for the clips is the still's too, so an export tapped during it waits its turn like any other
    return snapshotNow(opts, back);
  };
  /* #860 hunt #6 (review G5): A GIF THE PREVIEW HOLDS SMALLER GOES INTO THE STILL AT ITS FULL SIZE. The video exports decode their
     own full-size copy of such a GIF (js/exporter.js prepareCaches); this still rendered the preview's squeezed copy and said
     nothing. Now, when a GIF this one frame draws is held smaller than its own size, the still first asks the exporter for full-size
     copies under the same rules as every export (FM.exporter.stillGifCopies: the one export total, the phone ceiling), draws them
     for its one render, and closes them on every path, a throw included. Where a GIF still cannot fit, the toast after the save
     says so in the ready card's words. With no such GIF on screen nothing changes: the still renders at once, synchronously, as before. */
  /* (review F1, F2) ONE STILL AT A TIME, AND NEVER BESIDE AN EXPORT. A still that waits on that decode outlasts the tap that started
     it, so `stillRun` holds the one in flight (a promise), or null. A still tapped meanwhile queues behind it: it saves its own PNG, as
     before, but never decodes beside the first under a second export total and a second phone ceiling. runExport waits for it before
     an export prepares, so the two never share the GIF records, the solo or the seek. Nothing in flight and nothing to decode: the
     still is synchronous, exactly as before. */
  /* (fold review R2) …and that includes the wait for the clips Home let go of (`wait`, mediaBack's promise): a still waiting on it is
     in flight as much as one decoding, so it holds `stillRun` too. */
  let stillRun = null;
  function snapshotNow(opts, wait) {
    const o = opts || {};
    // (review F4) the project and the instant tapped on, held for a still that has to wait
    const pid = stillProject(), t = FM.frameExportTime(FM.time);
    const before = (stillRun && wait) ? Promise.all([stillRun.then(null, () => {}), wait]) : (stillRun || wait);
    if (before) return stillTrack(before.then(() => stillGo(o, pid, t), () => stillGo(o, pid, t)));
    const r = stillGo(o, pid, t);
    return (r && typeof r.then === 'function') ? stillTrack(r) : r;
  }
  /* (fold review R3) WHICH PROJECT IS OPEN, ASKED OF STORAGE. Opening another project changes FM.scene IN PLACE (storage.js load,
     the import, a template's adopt all assign FM.scene.project and .layers), so comparing FM.scene itself never saw a change; and the
     project object is replaced by an undo as well, which is not another project. The open project's id is the answer. It is read from
     the shared key, so a second window opening a project in the same few seconds also stops this still: it then says so, rather than
     saving nothing in silence. */
  function stillProject() { return (FM.projects && typeof FM.projects.currentId === 'function') ? FM.projects.currentId() : null; }
  function stillGone() { if (FM.toast) FM.toast('The frame was not saved: another project was opened while it waited', 3500); }
  function stillTrack(p) {
    stillRun = p;
    const done = () => { if (stillRun === p) stillRun = null; };
    p.then(done, done);
    return p;
  }
  function stillGo(o, pid, t) {
    if (stillProject() !== pid) return stillGone();   // (review F4) a queued still whose project was closed while it waited: nothing drawn, nothing saved
    const X = FM.exporter || {};
    let gifIds = null, clips = [];
    const what = () => {
      gifIds = typeof X.stillGifCopies === 'function' ? stillGifLayers(t, o.soloId) : null;
      clips = typeof X.stillClipFrames === 'function' ? stillClipLayers(t, o.soloId) : [];   // #1202
    };
    what();
    if (!gifIds && !clips.length) return drawStill(o, t, null, null);
    return (async function () {
      let prep = null, taken = null;
      const letGo = () => { if (prep) FM.exporter.closeGifCopies(prep.copies); if (taken) taken.close(); prep = taken = null; };
      const asItIs = () => JSON.stringify(FM.scene.layers.filter(l => l && (l.type === 'image' || l.type === 'video')), FM.jsonReplacer);
      try {
        /* #1238: A LAYER MOVED WHILE ITS FRAMES ARE DECODED SHOWS OTHER ONES, and the saved frame drew those from the preview's smaller copy with
           nothing said. When a picture or a clip is not as it was, they are taken once more; moved again by then, the note after the save names it. */
        for (let more = true; ; more = false) {
          const was = asItIs();
          // (#860 hunt #6 GIF F3) `t`: the copies keep only the frames shown at the still's instant, costed at their full size
          if (gifIds) prep = await FM.exporter.stillGifCopies(FM.scene, l => gifIds.has(l.id), s => { if (FM.toast) FM.toast(s, 2500); }, t);
          if (clips.length) {
            // #1202: a seek or two, no time to speak of; but a clip whose own frames are still being made is waited for, and that is said
            const say = setTimeout(() => { if (FM.toast) FM.toast('Taking the frame at full size…', 2500); }, 600);
            try { taken = await FM.exporter.stillClipFrames(FM.scene, clips, t); } finally { clearTimeout(say); }
          }
          if (stillProject() !== pid) return stillGone();   // (review F4) another project opened during the decode: nothing drawn or saved; the copies are freed below
          if (!more || asItIs() === was) break;
          letGo(); what();
        }
        if (prep) FM.exporter.stillGifMoved(FM.scene, prep.copies, t).forEach(c => c.recs.forEach(r => { if (r.anim) prep.thinned.push({ name: (r.file && r.file.name) || 'GIF', gif: true, w: r.anim.width, h: r.anim.height }); }));
        drawStill(o, t, prep, taken);
      } finally { letGo(); }
    })();
  }
  /* Does the still at t draw it? #1379: also one whose eye is off, or that the solo leaves out, where another layer's effect draws it (FM.seenLayers). */
  function stillSees(t) {
    const seen = FM.seenLayers(FM.scene);
    return l => { const s = l && seen.get(l); return !!s && s.at.some(w => t >= w.from && t < w.to); };
  }
  /* The animated GIF layers the still at `t` draws (the export's own rules: visible, inside the solo the dialog asked for, not in a
     hidden group, on screen at t), or null when none of them is held smaller than its own size, so there is nothing to decode. */
  function stillGifLayers(t, soloId) {
    const soloTarget = soloId ? FM.layerById(FM.scene, soloId) : null;
    const soloRestore = soloTarget ? exportSoloPrep(soloTarget) : null;
    try {
      const sees = stillSees(t);
      const ids = new Set();
      let small = false;
      FM.scene.layers.forEach(l => {
        if (!sees(l)) return;
        const q = FM.drawnLayer(FM.scene, l, t);   // #1202: in a transition also past its own end
        if (!(q.start <= t && t < q.start + q.duration)) return;
        const m = FM.media.get(l.id);
        if (!m || m._released || !m.anim || !m.anim.frames || m.anim.frames.length < 2) return;
        ids.add(l.id);
        if ((m.width > 0 && m.anim.width < m.width) || (m.height > 0 && m.anim.height < m.height)) small = true;
      });
      return small ? ids : null;
    } finally { exportSoloRestore(soloRestore); }
  }
  /* #1202: the clips the still at `t` draws from frames decoded beforehand (reversed, or frame blended in slow motion), by the same rules,
     save those whose frames are already what an export would decode. */
  function stillClipLayers(t, soloId) {
    const soloTarget = soloId ? FM.layerById(FM.scene, soloId) : null;
    const soloRestore = soloTarget ? exportSoloPrep(soloTarget) : null;
    try {
      const sees = stillSees(t), fps = FM.scene.project.fps || 30;
      return FM.scene.layers.filter(l => {
        if (!l || l.type !== 'video' || !sees(l)) return false;
        const q = FM.drawnLayer(FM.scene, l, t);
        if (!(q.start <= t && t < q.start + q.duration)) return false;
        if (!l.reversed && !(l.frameBlend && (FM.speedAt ? FM.speedAt(q, t) : (l.speed || 1)) < 1)) return false;
        const m = FM.media.get(l.id), fc = m && m.frameCache;
        return !!(m && m.kind === 'video' && m.el && !m._released) && !(fc && fc.count && !fc.scaled && fc.fps === fps && FM.frameCacheHas(fc, FM.layerLocalTime(q, t)));
      });
    } finally { exportSoloRestore(soloRestore); }
  }
  function drawStill(o, t, prep, taken) {
    const P = FM.scene.project;
    /* ⚠️ NOT CLAMPED TO 1. Every rung the dialog builds today is a DOWNSCALE, so a `Math.min(1, …)`
       would be invisible — and would silently ignore an upscale rung the moment one was added, which is
       the exact bug this change exists to fix. Clamped against an impossible ALLOCATION instead: 64
       megapixels is far past any rung and still well inside what a canvas will give you, where a 4x of a
       4K project would be ~530 MB and a brick. */
    let sc = (typeof o.scale === 'number' && isFinite(o.scale) && o.scale > 0) ? o.scale : 1;
    const MAXPX = 64e6;
    if (P.width * P.height * sc * sc > MAXPX) sc = Math.sqrt(MAXPX / (P.width * P.height));
    const full = document.createElement('canvas'); full.width = P.width; full.height = P.height;
    /* Isolate through `exportSoloPrep`, the SAME function the video export uses, rather than setting
       `solo` flags here. Written by hand first and it was already wrong: soloing a GROUP has to solo its
       descendants too, which that function does and a one-liner does not. One definition of "isolate a
       layer for export", used by both. */
    const soloTarget = o.soloId ? FM.layerById(FM.scene, o.soloId) : null;
    const soloRestore = soloTarget ? exportSoloPrep(soloTarget) : null;
    /* THE VIEW MENU'S ISOLATE IS THE PREVIEW'S, NOT THE FILE'S (queue 690, HUNT-d). The video exporters are covered by the
       compositor ignoring FM.isolate under FM._exporting; this still renders without that flag, so it holds the isolate
       aside for its one render and puts it straight back — the preview he is looking at does not change. The Free-Crop
       tool's show-the-whole-frame flag is the same kind of view state and is held aside the same way. (Not by setting
       FM._exporting here: that flag also switches off the preview's hold-frame substitution for video, which is a
       bigger change to what this still draws than this fix is about.) */
    const isoWas = FM.isolate; FM.isolate = null;
    const cropHeld = FM.scene.layers.filter(l => l && l._cropEditing);
    cropHeld.forEach(l => { l._cropEditing = false; });
    /* bughunt8 #7: …and the effects sheet's previewed stack (FM._fxPreview) and the held ◐ (FM._fxCompare), the same kind of view
       state, which the compositor drops only under FM._exporting: a still saved while the sheet previewed an effect held it. */
    const pvWas = FM._fxPreview, cmpWas = FM._fxCompare;
    FM._fxPreview = null; FM._fxCompare = null;
    // (review G5) the still's full-size GIF copies sit on their records for this one render only, drawn under FM._drawingStill
    const stillCopies = (prep && prep.copies) || [];
    const animWas = [];   // (review F1) what each record held before the still's copy went on, put back after: an export's own copy is never taken off
    try {
      // #1238: a moment a copy was not made for comes from the preview's frames as they are now, not as they were when it was decoded
      stillCopies.forEach(c => { if (c.anim.kept) c.anim.rest = (c.recs.find(r => r && !r._released && r.anim && !r.anim.gone) || {}).anim || null; });
      stillCopies.forEach(c => c.recs.forEach(r => {
        if (!r || r._released || !r.anim) return;
        animWas.push({ r: r, had: Object.prototype.hasOwnProperty.call(r, '_exportAnim'), a: r._exportAnim });
        r._exportAnim = c.anim;
      }));
      if (taken) taken.recs.forEach((sc, r) => { r._stillCache = sc; });   // #1202: the clips' own frames, for this one render too
      if (stillCopies.length || taken) FM._drawingStill = true;
      FM.renderScene(full.getContext('2d'), FM.scene, t);
    }
    finally {
      FM._drawingStill = false;
      if (taken) taken.recs.forEach((sc, r) => { delete r._stillCache; });
      for (let i = animWas.length - 1; i >= 0; i--) { const w = animWas[i]; if (w.had) w.r._exportAnim = w.a; else delete w.r._exportAnim; }
      FM.isolate = isoWas; cropHeld.forEach(l => { l._cropEditing = true; });
      FM._fxPreview = pvWas; FM._fxCompare = cmpWas;
      exportSoloRestore(soloRestore);
    }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(P.width * sc));
    c.height = Math.max(1, Math.round(P.height * sc));
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(full, 0, 0, c.width, c.height);
    const base = FM.storage._safeFileName(P.name, 'frame');   // #1221: the project file's own rule, so a name in another alphabet keeps its letters
    c.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      // the filename names the instant that was actually RENDERED, not the one the playhead sat on
      const a = document.createElement('a'); a.href = url; a.download = base + '-' + t.toFixed(2) + 's.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      // (review G5) a GIF the export total or the phone ceiling still could not hold at full size: said, in the ready card's words
      const lost = memoryLossWords(prep && prep.thinned);
      if (lost) sayStillLoss(lost);
    }, 'image/png');
  }
  /* #1240: SAID WHERE IT CAN BE SEEN. An export waits for the still in flight and goes on the moment it is drawn, so these words came up under the
     export's own screens, which lie over every toast, and their 8 seconds could be over before the screens went. While one is up, or another
     toast is, they wait. */
  function sayStillLoss(lost, waited) {
    const up = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); };
    if (['export-dialog', 'export-overlay', 'export-ready'].some(up) || (waited && up('toast'))) { setTimeout(() => sayStillLoss(lost, true), 400); return; }
    if (FM.toast) FM.toast((waited ? 'The frame you saved' : 'Frame saved') + lost, 8000);
  }

  // Trim (or grow) the project duration to end exactly at the last clip.
  FM.fitToContent = function () {
    if (!FM.scene.layers.length) return;
    const end = Math.max(0.5, ...FM.scene.layers.map(l => l.start + l.duration));
    FM.scene.project.duration = Math.round(end * 1000) / 1000;
    if (FM.time > FM.scene.project.duration) FM.setTime(FM.scene.project.duration);
    refreshAll();
    if (FM.history) FM.history.commit();
  };

  // Release a clip's decoded frame cache when neither reverse nor frame-blend-slow needs it anymore.
  FM.maybeClearCache = function (layer) {
    const m = FM.media.get(layer.id);
    if (!m || FM.playsFromFrames(layer)) return;   // a ramped frame-blend clip still needs it (its speed is an object)
    if (m.frameCache && m.frameCache.scaled && !m.frameCache.account) return;   // #1379: a motion track is reading them, and lets go of them itself
    if (m.frameCache) FM.makeFramesSoon();         // #1239: the room it leaves
    FM.clearFrameCache(m);
  };

  /* queue 915 phase B: A COPY OF A CLIP CARRIES WHERE ITS FILE IS STORED. `ref` makes a split, duplicate or
     paste of a clip reused from Add → Media save as a few-byte pointer at the same shared copy instead of the
     whole file again (storage.js save); `fileKey` names the record its bytes were read out of, so no deleter
     takes that record while this copy still plays from it (storage.js heldByAnother). */
  function carryStoredFile(from, to) {
    if (!from || !to) return to;
    if (typeof from.ref === 'string' && from.ref.indexOf('lib:') === 0) to.ref = from.ref;
    if (typeof from.fileKey === 'string' && from.fileKey) to.fileKey = from.fileKey;
    return to;
  }
  FM._carryStoredFile = carryStoredFile;   // queue 915 suite seam
  // Give a cloned layer its OWN fresh media element (never alias the source's — a shared <video>
  // would double-seek). Shared by duplicate / split.
  async function reloadMediaTo(srcId, dstId) {
    const rec = FM.media.get(srcId);
    if (!rec || !rec.file || (rec.kind !== 'video' && rec.kind !== 'image')) return;
    let nrec = null;
    /* 1176 leftover (after handleFiles and Replace media): A NEW BUILD WAITS WHILE A COPY OPENS ITS FILE. Split has already cut the
       clip to its head half when it opens the file here for the tail half, and Duplicate (Extract audio through it) opens it before
       the copy goes in. A build landing meanwhile saved the cut clip and reloaded, so the tail half, every second after the cut, was
       gone; a Duplicate's copy never landed, and one of several clips stopped part way with its links still on the originals.
       Counted in FM._importing, which index.html's fmSwBusy reads, until the finally; the loaders settle on their own (a video gives
       up after 20 s).
       #1238: and in FM._mediaBusy. The copies of a group go in together, after the last of their files is read, and until then a GIF
       among them is not one he deleted: its frames are not the next one's to take (js/media.js gifsHeld). */
    FM._importing = (FM._importing || 0) + 1; FM._mediaBusy = (FM._mediaBusy || 0) + 1;
    try { nrec = rec.kind === 'video' ? await FM.loadVideoFile(rec.file) : await FM.loadImageFile(rec.file); } catch (e) { nrec = null; } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); FM._mediaBusy = Math.max(0, (FM._mediaBusy || 1) - 1); }
    if (nrec && nrec !== rec) {
      carryStoredFile(rec, nrec);
      FM.media.set(dstId, nrec);
      if (nrec.kind === 'video') nrec.el.addEventListener('seeked', () => { if (FM._exporting || FM.playing) return; FM.requestRender(); });   // coalesced AND measured — see the note at the first of these (queue 125)
    }
  }

  FM.reloadMediaTo = reloadMediaTo;   // #1371: js/collab-ui.js, for a layer given an id of its own

  /* EVERY CROSS-LAYER REFERENCE A COPY CARRIES, REMAPPED IN ONE PLACE (bug hunt, 21 Aug).
   * This rule existed twice — inside duplicateLayer for a group's own subtree, and in paste — and a
   * MULTI-LAYER duplicate had neither, because it duplicates one layer at a time and each pass only
   * knows about its own subtree. So selecting two layers that reference each other and pressing
   * Duplicate gave you copies still wired to the ORIGINALS: measured, all four kinds of link failed —
   * a Follow target, an Audio Drive source, a parent link and an effect's source layer
   * (tests/_dupsel.html). Move the original afterwards and the "copy" follows it.
   * Two-way rather than paste's three-way rule on purpose: when duplicating, every original is still in
   * the scene, so there is no dead reference to clear — a ref that is not a batch mate is a deliberate
   * link to a layer that still exists, and both the original and the copy may legitimately use it. */
  FM.remapLayerRefs = function (layer, idMap) {
    if (!layer || !idMap) return;
    if (layer.parent && idMap[layer.parent]) layer.parent = idMap[layer.parent];
    if (Array.isArray(layer.behaviors)) layer.behaviors.forEach(bh => {
      if (!bh || !bh.params) return;
      ['targetId', 'sourceId'].forEach(k => { if (bh.params[k] && idMap[bh.params[k]]) bh.params[k] = idMap[bh.params[k]]; });
    });
    // eachRefFx, not eachFx: a caption cue's own effects hold the same params.source (queue 834 u3).
    if (FM.eachRefFx) FM.eachRefFx(layer, fx => {   // every layer ref, not just `source` (FM.eachFxRef, #1246 U11: Cube's faces)
      FM.eachFxRef(fx, (k, v) => { if (idMap[v]) fx.params[k] = idMap[v]; });
    });
    if (layer.karaokeOf && idMap[layer.karaokeOf]) layer.karaokeOf = idMap[layer.karaokeOf];
  };
  /* queue 914.8: HALVES COPIED TOGETHER STAY HALVES OF EACH OTHER. FM.cloneLayer drops `splitOf`, so a copy can
     never join the ORIGINAL's split — but duplicating or pasting a whole rig (both halves of a split parent and
     the layer hung on it) then left the copied child following only the copied HEAD half, frozen at the cut.
     Copies whose sources shared a lineage get one of their own, named after the first of them; a half copied
     alone gets none, which is exactly an unsplit clip. `pairs` is [{ src, copy }]. */
  FM.relinkSplitCopies = function (pairs) {
    const by = new Map();
    (pairs || []).forEach(p => {
      if (!p || !p.src || !p.src.splitOf || !p.copy) return;
      if (!by.has(p.src.splitOf)) by.set(p.src.splitOf, []);
      by.get(p.src.splitOf).push(p.copy);
    });
    by.forEach(cs => { if (cs.length > 1) cs.forEach(c => { c.splitOf = cs[0].id; }); });
  };

  FM.duplicateLayer = FM.jobWrapped('duplicateLayer', async function (id, inPlace, opts) {   // opts.noSave (Simple mode P2): the runner's one commit saves   // queue 921 S0: a job — media reloads between the copy landing and it being whole
    /* queue 914.14: cleared FIRST, so a refused or failed duplicate cannot hand duplicateSelection the map left
       over from the last one — it used to be merged into the batch and re-pointed an OLD copy's links. */
    FM._lastDupMap = null;
    const src = FM.layerById(FM.scene, id);
    if (!src) return;
    if (src.type === 'camera') { if (FM.toast) FM.toast('Scene already has a camera'); return; }   // single-camera invariant — a 2nd (offset) camera would hijack the view
    // inPlace → a plain copy: same position AND no " copy" suffix or new clip colour. Since queue 156
    // an ordinary duplicate is also positionally exact; inPlace is now purely about the naming/colour.
    const copy = FM.cloneLayer(src, !!inPlace);
    await reloadMediaTo(id, copy.id);
    const inserts = [copy];
    const dupMap = Object.create(null); dupMap[id] = copy.id;
    FM._lastDupMap = dupMap;                 // duplicateSelection stitches these into ONE batch map
    if (src.type === 'group' && FM.groupDescendants) {
      // a group is just a parent link — duplicating ONLY the group row made an empty invisible group.
      // Clone its whole subtree with fresh ids and remap parents through an idMap (like pasteClipboard).
      const idMap = dupMap, pairs = [];
      for (const d of FM.groupDescendants(id)) {
        const dc = FM.cloneLayer(d, true);   // plain copy — the group offset already moved the block
        idMap[d.id] = dc.id;
        await reloadMediaTo(d.id, dc.id);
        inserts.push(dc);
        pairs.push({ src: d, copy: dc });
      }
      FM.relinkSplitCopies(pairs);           // queue 914.8: both halves of a split inside the group stay halves
      inserts.forEach(l => {
        if (l.parent && idMap[l.parent]) l.parent = idMap[l.parent];
        // follow.targetId / audio.sourceId that point INSIDE the duplicated subtree must follow it —
        // otherwise the duplicate's behaviors silently keep driving off the ORIGINAL group's layers.
        if (Array.isArray(l.behaviors)) l.behaviors.forEach(bh => {
          if (!bh || !bh.params) return;
          ['targetId', 'sourceId'].forEach(k => { if (bh.params[k] && idMap[bh.params[k]]) bh.params[k] = idMap[bh.params[k]]; });
        });
        // Same rule for an effect's layer ref (Luma Matte / Compound Blur / Match Grade /
        // Displacement Map): a source INSIDE the duplicated subtree must follow the copy. A source
        // outside it is deliberately left alone — that layer is still in the scene, and both the
        // original and the copy legitimately matte off it.
        FM.eachRefFx(l, fx => {   // …including a caption cue's own stack (queue 834 u3), and every layer ref it holds (#1246 U11)
          FM.eachFxRef(fx, (k, v) => { if (idMap[v]) fx.params[k] = idMap[v]; });
        });
        if (l.karaokeOf && idMap[l.karaokeOf]) l.karaokeOf = idMap[l.karaokeOf];
      });
    }
    /* bughunt5 #8: THE SOURCE MUST STILL BE THE OBJECT THE COPY WAS CLONED FROM, the test bughunt2 #1 gave Split. An Undo in the
       load above (seconds for a song on a phone) swaps in fresh layers: the copy carried the edit just undone and its commit threw
       ↷ away, or, with the source undone away (idx −1), an undone clip came back on top as "copy". Abandoned instead: nothing
       inserted, committed or saved, the records minted for the copies' fresh ids given back, undefined returned as for a refusal. */
    if (FM.layerById(FM.scene, id) !== src) {
      inserts.forEach(c => { if (FM.media.get(c.id)) FM.media.remove(c.id); });
      FM._lastDupMap = null;
      return;
    }
    if (FM.spine && FM.spine.onCopy) FM.spine.onCopy(inserts, 'duplicate');   // Simple mode P1: a copy is not a second main clip
    const idx = FM.scene.layers.findIndex(l => l.id === id);
    FM.scene.layers.splice(Math.max(0, idx), 0, ...inserts);
    FM.scene.selectedId = copy.id;
    FM.scene.selectedIds = [copy.id];   // keep the selection SET in sync — a stale selectedIds made Delete hit the original
    FM.refreshAll();
    FM.seekVideosToTime();
    if (FM.history) FM.history.commit();
    if (FM.storage && FM.storage.save && !(opts && opts.noSave)) FM.storage.save();   // persist the duplicated layer's media blob immediately
    return copy.id;   // queue 914.14: what was MADE — undefined when refused, so a caller cannot count a refusal as a copy
  });

  // Duplicate EVERY selected layer, not just the primary (Ezra: "when I selected multiple stuff I
  // can't duplicate all the stuff I have selected, I have to manually duplicate each thing"). Runs
  // them one at a time because duplicateLayer awaits a media reload per layer, and a group already
  // brings its whole subtree — so a descendant that is ALSO selected is skipped rather than copied
  // twice. One undo step for the lot, and the copies end up selected so the next move applies to them.
  FM.duplicateSelection = FM.jobWrapped('duplicateSelection', async function (inPlace) {   // queue 921 S0
    const ids = FM.selectionIds ? FM.selectionIds() : (FM.scene.selectedId ? [FM.scene.selectedId] : []);
    if (!ids.length) return;
    if (ids.length === 1) { await FM.duplicateLayer(ids[0], inPlace); return; }
    const inside = {};
    ids.forEach(id => {
      const l = FM.layerById(FM.scene, id);
      if (l && l.type === 'group' && FM.groupDescendants) FM.groupDescendants(id).forEach(d => { inside[d.id] = 1; });
    });
    const todo = ids.filter(id => !inside[id]);
    const made = [], batch = Object.create(null);
    // duplicateLayer commits history itself, so the loop would leave one undo entry PER layer and
    // reversing a single button press would take three presses of undo. Muted for the run, then one
    // commit at the end — the whole duplication is one action, so it is one step back.
    /* queue 826: FM.history.mute(), not a swapped-out commit. Two of these can overlap — each awaits real
       work — and the old form had the second capture the first's no-op as "the real commit" and restore
       THAT, leaving history and autosave dead for the rest of the session. A depth counter cannot be lost. */
    const hist = FM.history;
    /* bughunt5 #8: AN UNDO OR REDO DURING THE BATCH ENDS IT, as clipSplit's (bughunt2 #1). While muted only an undo, redo or reset
       can move the stack, so a change in its position or length means one happened: copy nothing more, commit nothing. */
    const steps = () => (hist && hist._steps) ? hist._steps() : null;
    const at = steps();
    const moved = () => { const s = steps(); return !!(at && s && (s.index !== at.index || s.len !== at.len)); };
    if (hist && hist.mute) hist.mute();
    try {
      for (const id of todo) {
        if (moved()) break;
        /* ⚠️ queue 914.14: COUNT WHAT WAS MADE, NOT WHAT IS SELECTED. A camera is refused (one per scene) and
           leaves the selection alone — and Select All puts the camera first, so the selection it left was the
           CAMERA ITSELF. It was pushed as a "copy": the toast said 3 for 2, and the original camera stayed in
           the new selection, so his next move or delete took it too (#912 audit). */
        const made1 = await FM.duplicateLayer(id, inPlace);
        if (!made1) continue;
        Object.assign(batch, FM._lastDupMap || {});
        made.push(made1);
      }
    } finally { if (hist && hist.unmute) hist.unmute(); }
    /* bughunt5 #8: the copies made before it went with the scene the undo replaced; the records minted for them are given back. */
    if (moved()) {
      Object.keys(batch).forEach(k => { const c = batch[k]; if (!FM.layerById(FM.scene, c) && FM.media.get(c)) FM.media.remove(c); });
      return;
    }
    /* THE WHOLE BATCH AT ONCE, once every copy exists. A per-layer pass cannot do this: when layer A is
     * duplicated, layer B's copy does not exist yet, so a link from A to B has nothing to point at.
     * Idempotent over the per-subtree remap duplicateLayer already did — those refs are copy ids now,
     * and a copy id is never a key in the batch map. */
    const copyIds = new Set(Object.keys(batch).map(k => batch[k]));
    FM.scene.layers.forEach(l => { if (copyIds.has(l.id)) FM.remapLayerRefs(l, batch); });
    FM.relinkSplitCopies(Object.keys(batch).map(k => ({ src: FM.layerById(FM.scene, k), copy: FM.layerById(FM.scene, batch[k]) })));   // queue 914.8
    if (made.length) { FM.scene.selectedIds = made; FM.scene.selectedId = made[made.length - 1]; }
    FM.refreshAll();
    if (FM.history) FM.history.commit();
    if (FM.toast && made.length) FM.toast('Duplicated ' + made.length + (made.length === 1 ? ' layer' : ' layers'), 1600);
  });

  // ---- copy / paste layers (the clipboard is in memory; the last copy is kept beside it and comes back with the app: storage.js keepClip, #1412) ----
  FM.clipboard = [];
  FM.copySelection = function (opts) {
    const ids = FM.selectionIds ? FM.selectionIds() : (FM.scene.selectedId ? [FM.scene.selectedId] : []);
    if (!ids.length) return 0;
    /* bughunt7 #2 (#1091's doors): a copy whose owner turned exporting off is not copied — the clipboard would carry every clip
       and its file into a project of his own, where it exports, and a clipboard entry holding a clip's stored file keeps that
       record on the device through Leave (storage.js heldByAnother). Refused and said in the export gate's words; the
       clipboard keeps whatever it held. */
    if (exportTurnedOff()) { sayExportTurnedOff(); return 0; }
    /* ⚠️ queue 914.5: A GROUP BRINGS ITS LAYERS. A group row is only a parent link — its members are not in the
       selection — so copying one snapshotted the empty row and Paste made a "Group copy" with nothing inside it
       (#912 audit). FM.duplicateLayer walks FM.groupDescendants for exactly this reason; paste already remaps
       parents through its idMap, so the members re-attach to the pasted group by themselves. They are marked
       `inside` so paste selects the GROUP, as Duplicate does, and not the group plus everything in it. */
    const want = new Set(ids), inside = new Set();
    ids.forEach(id => {
      const l = FM.layerById(FM.scene, id);
      if (l && l.type === 'group' && FM.groupDescendants) FM.groupDescendants(id).forEach(d => { if (!want.has(d.id)) { want.add(d.id); inside.add(d.id); } });
    });
    // Preserve array order so a copied parent/child keep their relative stacking.
    const ordered = FM.scene.layers.filter(l => want.has(l.id));
    FM.clipboard = ordered.map(layer => {
      const rec = FM.media.get(layer.id);
      const entry = { snapshot: JSON.parse(JSON.stringify(layer)), file: (rec && rec.file) ? rec.file : null, kind: rec ? rec.kind : null };
      if (rec && rec.file) { carryStoredFile(rec, entry); entry.stored = layer.id; }   // queue 915 phase B: the paste stays a pointer, and the record stays while the clipboard holds its file. #1412: `stored` is the layer's OWN record, by which the copy finds the file on the next visit; fileKey may name a template's pack, or the clip this one was duplicated from
      if (inside.has(layer.id)) entry.inside = true;
      return entry;
    });
    /* #1412: and it is still there when the app opens again. Not a guest's copy out of a friend's project: that is for this visit, as it always was, and what was kept before goes, so nothing older than the
       last copy ever comes back. */
    if (FM.storage && FM.storage.keepClip) FM.storage.keepClip(FM.collab && FM.collab.isGuest && FM.collab.isGuest() ? null : FM.clipboard);
    /* #1388 (10): Copy said nothing, so he could not tell it had worked. Counted as Paste counts them (a group's members ride
       along uncounted); clips when ⌘C came from the timeline, layers anywhere else. #1394: the Simple editor says clips throughout. */
    const n = FM.clipboard.filter(e => !e.inside).length || FM.clipboard.length;
    const clips = (opts && opts.clips) || !!(FM.editor && FM.editor.isSimple && FM.editor.isSimple());
    const noun = clips ? (n === 1 ? ' clip' : ' clips') : (n === 1 ? ' layer' : ' layers');
    if (FM.toast) FM.toast('Copied ' + n + noun);
    return FM.clipboard.length;
  };
  /* #1388 (10): where the last press landed, so ⌘C can name what it copied. Read only, never stops the press. */
  let copyFromTimeline = false;
  document.addEventListener('pointerdown', e => { const t = e.target; copyFromTimeline = !!(t && t.closest && t.closest('#timeline-panel')); }, true);
  // insertIndex: z-position to drop the pasted layers at (0 = top, layers.length = bottom).
  // Omitted → wherever the Add row is sitting (queue 294 clause 11), which is also where a plain add
  // goes, so paste and add agree. The ⧉ Paste-Layer split-button's arrow still passes a chosen index.
  FM.pasteClipboard = FM.jobWrapped('pasteClipboard', async function (insertIndex) {   // queue 921 S0: layers land, then their media — see FM.jobBegin
    if (!FM.clipboard || !FM.clipboard.length) return;
    const idMap = Object.create(null);   // null-proto: a crafted parent/target id of 'constructor' must not "remap" to a prototype function
    const copies = FM.clipboard.map(entry => {
      // fresh id + " copy". No positional offset any more (queue 156) — a paste lands exactly on the
      // source's position, which matches the behaviour this function already follows for TIME
      // (it re-times to the playhead just below).
      const copy = FM.cloneLayer(entry.snapshot);
      idMap[entry.snapshot.id] = copy.id;
      return { copy, entry };
    });
    FM.relinkSplitCopies(copies.map(c => ({ src: c.entry.snapshot, copy: c.copy })));   // queue 914.8
    if (FM.spine && FM.spine.onCopy) FM.spine.onCopy(copies.map(c => c.copy), 'paste');   // Simple mode P1 (§12.2)
    // Paste at the PLAYHEAD instead of back on the source clip's original time.
    // Anchor the earliest copied clip to the playhead and keep the relative offsets between
    // clips that were copied together. autoFitDuration (via refreshAll) grows the timeline if
    // a pasted clip now runs past the end.
    const base = (typeof FM.snapFrame === 'function') ? FM.snapFrame(FM.time) : FM.time;
    const minStart = FM.clipboard.reduce((m, e) => Math.min(m, e.snapshot.start || 0), Infinity);
    const anchor = isFinite(minStart) ? minStart : 0;
    copies.forEach(({ copy, entry }) => {
      const orig = entry.snapshot.start || 0;
      copy.start = Math.max(0, base + (orig - anchor));
      if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(copy, copy.start - orig);   // keyframes are absolute time — pasted animation must ride to the playhead
    });
    /* Default: WHERE THE ADD ROW IS (queue 294, clause 11 — "when you copy and paste stuff it could go
       there like I would go to wear that liners"). An explicit index still wins, which is what the ⧉
       Paste-Layer split-button's arrow passes, so choosing a position by hand is unaffected. Inside
       Edit Group the flat index means nothing — same reason `insertLayer` skips it there — so paste
       falls back to the top. */
    const _dflt = FM.groupContext ? 0 : (FM.clampAddAt ? FM.clampAddAt() : 0);
    let insertAt = (typeof insertIndex === 'number' && insertIndex >= 0) ? Math.min(insertIndex, FM.scene.layers.length) : _dflt;
    const batchIds = new Set(copies.map(c => c.copy.id));
    let gone = 0;   // #1412: files of a copy from an earlier visit that are no longer on the device
    const scene0 = FM.scene, project0 = FM.scene.project;   // bughunt5 #8: what an Undo replaces (see the check after the load below)
    for (const { copy, entry } of copies) {
      // Remap parent: a parent copied in the same batch → its new clone; else keep if still present, else drop.
      if (copy.parent) {
        if (idMap[copy.parent]) copy.parent = idMap[copy.parent];
        else if (!FM.layerById(FM.scene, copy.parent)) copy.parent = null;
      }
      /* ⚠️ queue 914.6: INSIDE EDIT GROUP, WHAT YOU PASTE GOES IN THE GROUP. FM.insertLayer gives every add the
         open group as its parent; paste never did, so the pasted layer landed at the top level — and on the
         phone, where the timeline shows only the open group's rows AND solos the selection, it drew no rows at
         all (#912 audit). Same rule as insertLayer for a layer with no parent. One hung on a layer OUTSIDE the
         open group would be just as invisible, so it moves into the group too — with its old parent's
         placement baked in, the answer he gave for grouping (queue 914.4), so it still lands exactly on the
         source. A batch-mate's link is kept: its root is the one that goes in. */
      const gctx = FM.groupContext;
      if (gctx && !(copy.parent && batchIds.has(copy.parent)) && copy.parent !== gctx && !(copy.parent && FM.isAncestor(FM.scene, gctx, copy.parent))) {
        const plan = copy.parent ? planParentBake(copy, gctx, FM.time) : null;
        if (plan) plan.apply();
        if (plan || !copy.parent) copy.parent = gctx;   // no plan = a path that cannot be carried; it keeps its parent
      }
      // Behaviors carry CROSS-LAYER id refs too (follow.targetId / audio.sourceId) — same rule as
      // parent, mirroring storage.js reIdLayers: batch-mate → its clone; a live outside layer keeps;
      // a dead ref is cleared so the behavior no-ops instead of silently pointing at the old original.
      if (Array.isArray(copy.behaviors)) copy.behaviors.forEach(bh => {
        if (!bh || !bh.params) return;
        ['targetId', 'sourceId'].forEach(k => {
          const id0 = bh.params[k];
          if (!id0) return;
          if (idMap[id0]) bh.params[k] = idMap[id0];
          else if (!FM.layerById(FM.scene, id0)) bh.params[k] = '';
        });
      });
      // …and an effect's layer ref, by the same three-way rule.
      FM.eachRefFx(copy, fx => {   // …including a caption cue's own stack (queue 834 u3), and every layer ref it holds (#1246 U11)
        FM.eachFxRef(fx, (k, v) => {
          if (idMap[v]) fx.params[k] = idMap[v];
          else if (!FM.layerById(FM.scene, v)) fx.params[k] = '';
        });
      });
      if (copy.karaokeOf) {
        if (idMap[copy.karaokeOf]) copy.karaokeOf = idMap[copy.karaokeOf];
        else if (!FM.layerById(FM.scene, copy.karaokeOf)) copy.karaokeOf = null;
      }
      if ((entry.file || entry.stored) && entry.kind && entry.kind !== 'text') {
        let nrec = null;
        /* 1176 leftover: A NEW BUILD WAITS WHILE A PASTED COPY OPENS ITS FILE. Each copy goes in after its own load, so a build landing
           in one saved the copies already in and reloaded: the rest never arrived, and the clipboard lives in memory only, so there was
           nothing left to paste them from. Counted in FM._importing, which index.html's fmSwBusy reads, until the finally. */
        FM._importing = (FM._importing || 0) + 1;
        try {
          if (!entry.file) { const had = await FM.storage.clipFile(entry); if (had) { entry.file = had.file; entry.fileKey = had.key; } else gone++; }   // #1412: a copy from an earlier visit reads its file now
          if (!entry.file) nrec = null;
          else if (entry.kind === 'video') nrec = await FM.loadVideoFile(entry.file);
          else if (entry.kind === 'image') nrec = await FM.loadImageFile(entry.file);
        } catch (e) { nrec = null; } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
        if (nrec) {
          carryStoredFile(entry, nrec);   // queue 915 phase B
          FM.media.set(copy.id, nrec);
          if (nrec.kind === 'video') nrec.el.addEventListener('seeked', () => { if (FM._exporting || FM.playing) return; FM.requestRender(); });   // coalesced AND measured — see the note at the first of these (queue 125)
        }
      }
      /* bughunt5 #8: AN UNDO DURING THAT LOAD ENDS THE PASTE, as bughunt2 #1 ended Split. Spliced into the restored scene, the copy
         landed on a state he had just stepped back to and its commit threw ↷ away. Nothing more lands, nothing is committed or
         saved, and the records minted for this paste's copies (those already in went with the old scene) are given back. The
         PROJECT object is watched, not the layers array: restore() installs a fresh one of each, but a Delete or a reorder also
         refilters the array, and a paste must not stop because he deleted another layer meanwhile. */
      if (FM.scene !== scene0 || FM.scene.project !== project0) {
        copies.forEach(c => { if (!FM.layerById(FM.scene, c.copy.id) && FM.media.get(c.copy.id)) FM.media.remove(c.copy.id); });
        return;
      }
      // Single-camera invariant. FM.duplicateLayer enforces it; paste did not, so Cmd-C then Cmd-V
      // on the camera made a SECOND one, and the composite takes the first it finds — the view was
      // then driven by a camera that was not the one being edited.
      if (copy.type === 'camera' && FM.scene.layers.some(l => l.type === 'camera')) {
        if (FM.toast) FM.toast('Scene already has a camera');
        continue;
      }
      FM.scene.layers.splice(insertAt++, 0, copy);
    }
    const newIds = copies.filter(c => !c.entry.inside).map(c => c.copy.id);   // queue 914.5: a pasted group is selected as the group
    FM.scene.selectedIds = newIds;
    FM.scene.selectedId = newIds[newIds.length - 1] || null;
    refreshAll();
    FM.seekVideosToTime();
    if (FM.history) FM.history.commit();
    if (FM.storage && FM.storage.save) FM.storage.save();   // persist pasted layers' media blobs immediately
    if (gone && FM.toast) FM.toast(gone === 1 ? 'The file of one clip is gone' : 'The files of ' + gone + ' clips are gone');
  });

  // ---- replace a layer's media, keeping its transform / keyframes / timing / effects ----
  /* queue 829: put a stashed file back when undo takes the layer's mediaRev backwards. History only ever
     swaps layer JSON — deliberately, so an undo does not re-decode every video — so the media had to be
     asked separately. Called from history.restore; silent and async, because the layer is already correct
     and this only brings the picture back into agreement with it. */
  /* ⚠️ queue 690 (hunt f): BOTH DIRECTIONS, ONE AT A TIME, AND NEVER ON A LAYER THAT MOVED ON. This only ever
     handled an undo ("the picture is AHEAD of the layer") and only from one kept file, so: replace twice, undo
     twice, and the second undo found the slot holding the first replacement at the wrong revision and did
     nothing — the settings went back, the clip kept his second pick, the next save wrote it over his original.
     Redo never swapped anything at all. Now every revision has its own kept file (storage.js stashPrevMedia),
     and a clip whose picture is not the revision its layer names is swapped to the one that is — after the
     file going away is itself kept under ITS revision, which is what lets the next redo or undo bring it back.
     Runs are queued: two quick undos used to run side by side, and the slower one could land last with the
     wrong file. And after every await the layer is looked up again — an undo replaces the layer objects, and a
     layer that has moved on since (another undo, a replace, a project switch) is left for the run that follows. */
  let _restoreRun = Promise.resolve(0);
  FM.restoreReplacedMedia = function () {
    const run = _restoreRun.then(restoreReplacedOnce, restoreReplacedOnce);
    _restoreRun = run.catch(() => 0);
    return run;
  };
  async function restoreReplacedOnce() {
    if (!FM.storage || !FM.storage.takePrevMedia) return 0;
    const carries = l => !!l && l.type !== 'text' && l.type !== 'shape' && l.type !== 'null';
    let back = 0;
    for (const id of (FM.scene.layers || []).filter(carries).map(l => l.id)) {
      const layer = FM.layerById(FM.scene, id);
      if (!carries(layer)) continue;
      const want = layer.mediaRev || 0;
      const live = FM.media.get(id);
      if (!live || (live.rev || 0) === want) continue;       // the picture already is the revision the layer names
      if (FM.storage.hasPrevMedia && !FM.storage.hasPrevMedia(id, want)) continue;   // nothing kept for it — no read on every undo
      const unchanged = () => { const L = FM.layerById(FM.scene, id); return !!L && (L.mediaRev || 0) === want && FM.media.get(id) === live; };
      /* 1176 leftover: A NEW BUILD WAITS WHILE AN UNDO PUTS BACK THE FILE A REPLACE SWAPPED OUT. From the read below to the swap, the
         layer is already back at the old revision while it still shows the replacement: a build landing then saved exactly that and
         reloaded, and the boot sweep deleted the kept copy, his original, for good. Counted in FM._importing, which index.html's
         fmSwBusy reads, until the finally; every wait inside is one IndexedDB call or one loader. The try is not re-indented, so the
         lines it wraps keep their history. */
      FM._importing = (FM._importing || 0) + 1;
      try {
      const prev = await FM.storage.takePrevMedia(id, want);
      if (!prev || !prev.file || (prev.rev || 0) !== want) continue;
      let rec = null;
      try { rec = /^video/.test(prev.kind || '') ? await FM.loadVideoFile(prev.file) : await FM.loadImageFile(prev.file, { gifSkip: live }); } catch (e) { rec = null; }
      if (!rec) continue;
      // keep the file going away, under its own revision, BEFORE it leaves — the redo (or the next undo) asks for it
      if (unchanged() && live.file && FM.storage.stashPrevMedia) { try { await FM.storage.stashPrevMedia(id, live, live.rev || 0); } catch (e) {} }
      if (!unchanged()) { try { if (rec.url) URL.revokeObjectURL(rec.url); } catch (e) {} continue; }
      rec.rev = want;
      FM.replaceMediaWith(id, rec);
      back++;
      } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
    }
    /* a save, not just markDirty: the undo's own save may already have run while this was fetching, and after
       it nothing else would write the restored file to disk until his next edit.
       1192 (hunt LOW): and a save NOW, not the 600 ms autosave. A switch to another app inside those 600 ms runs
       flushSync (pagehide / a hidden visibilitychange), which cancels the pending save and writes the document only,
       so the record kept the file he had undone and the next launch showed it, with its boot sweep deleting the kept
       original. Every other path that changes a clip's file already saves at once (import, duplicate, paste, replace,
       split — see the note at split's save). */
    if (back) { FM.refreshAll(); FM.requestRender(); if (FM.storage) { FM.storage.markDirty(); if (FM.storage.save) FM.storage.save(); } }
    return back;
  }

  FM.replaceMediaWith = FM.jobWrapped('replaceMediaWith', function (id, nrec) {   // queue 921 S0
    const layer = FM.layerById(FM.scene, id);
    if (!layer || !nrec) return false;
    const old = FM.media.get(id);
    if (old && FM.clearFrameCache) FM.clearFrameCache(old);
    if (old && FM.clearClipStrip) FM.clearClipStrip(old);
    dropAudioGraph(old);   // the new rec brings a new element, so the old source node has nothing left to feed
    FM.media.set(id, nrec);
    layer.type = nrec.kind;                          // video ↔ image as needed
    // coalesced AND measured — see the note at the first of these (queue 125)
    if (nrec.kind === 'video' && nrec.el) { nrec.el.addEventListener('seeked', () => { if (FM._exporting || FM.playing) return; FM.requestRender(); }); FM.wireVideoRepaint(nrec); }
    // Re-clamp timing to the NEW source so a long clip doesn't freeze on the last frame (and audio
    // length doesn't diverge from the visible duration). Keeps transform/keyframes/effects/masks.
    if (nrec.kind === 'video' && nrec.duration) {
      layer.trimStart = Math.max(0, Math.min(layer.trimStart || 0, nrec.duration - 0.05));
      // FM.maxDurForSource, not raw division: an animated speed prop is an object (÷object = NaN)
      const avail = FM.maxDurForSource ? FM.maxDurForSource(layer, nrec.duration - layer.trimStart) : (nrec.duration - layer.trimStart) / (layer.speed || 1);
      layer.duration = Math.max(0.1, Math.min(layer.duration, avail));
    }
    return true;
  });
  /* ⚠️ queue 690 (HUNT-a): THE NEW FILE TAKES THE OLD ONE'S PLACE, NOT ITS PIXEL SCALE. A media layer's size on the
     canvas is the FILE's pixel size times transform.scale (FM.layerSize), and the scale was chosen on import to fit
     THAT file. Kept as it was, a 4K clip swapped in for a 1080p one of the same shape came in twice as wide and twice
     as tall — only its middle quarter showed — a 12 MP photo nearly four times, and a small file tiny. So the scale
     (every keyframe of it) is multiplied by what makes the new file fit the box the old one drew, the same `min` the
     importer uses to fit a file into the canvas. A crop is in SOURCE pixels, so it is moved onto the new file as the
     same fraction of the frame. Called only from the swap HE makes (below) — never from replaceMediaWith, which an
     undo also calls with the layer's own scale already put back by history. Song ↔ song (no picture) is untouched. */
  function mulProp(obj, key, f) {
    const p = obj && obj[key];
    if (FM.isAnimated(p)) p.kf.forEach(k => {
      if (typeof k.v === 'number' && isFinite(k.v)) k.v *= f;
      if (Number.isFinite(k.to)) k.to *= f;   // a tangent is in the value's own units, so it scales with it
      if (Number.isFinite(k.ti)) k.ti *= f;
    });
    else if (typeof p === 'number' && isFinite(p)) obj[key] = p * f;
  }
  /* 1188 N1 (the PM, 27 Oct): THE STORED ORIGINAL'S SIZE, READ BOUNDED AND LIGHT. A replace must never wait for ever on a
     bad stored file, so this is not the full loader: a video reads its metadata only (loadedmetadata), an image its header
     (onload), each raced against a deadline that has no progress to wait on, since a header that has not answered in that
     time is not coming. Any error or timeout answers null, which fits nothing, as before 1188 N1. The element and the URL
     are let go either way. */
  const STORED_SIZE_MS = 8000;   // MEASURE: pending (a local blob's header answers in well under a second on his phone)
  function storedSize(file, kind) {
    return new Promise(res => {
      let url = null, el = null, done = false, timer = 0;
      const end = wh => {
        if (done) return;
        done = true; clearTimeout(timer);
        if (el) { el.onload = el.onerror = el.onloadedmetadata = null; if (kind === 'video') { try { el.removeAttribute('src'); el.load(); } catch (e) {} } }
        if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
        res(wh);
      };
      timer = setTimeout(() => end(null), FM._storedSizeMs || STORED_SIZE_MS);
      try {
        if (kind !== 'video' && kind !== 'image') { end(null); return; }   // a sound has no size to fit
        url = URL.createObjectURL(file);
        if (kind === 'video') {
          el = document.createElement('video'); el.preload = 'metadata'; el.muted = true;
          el.onloadedmetadata = () => end(el.videoWidth > 0 && el.videoHeight > 0 ? { width: el.videoWidth, height: el.videoHeight } : null);
        } else {
          el = new Image();
          el.onload = () => end(el.naturalWidth > 0 && el.naturalHeight > 0 ? { width: el.naturalWidth, height: el.naturalHeight } : null);
        }
        el.onerror = () => end(null);
        el.src = url;
      } catch (e) { end(null); }
    });
  }
  FM._storedSize = storedSize;   // suite seam (1188 N1)
  function fitReplacedMedia(layer, old, nrec) {
    const ow = old && old.width, oh = old && old.height, nw = nrec && nrec.width, nh = nrec && nrec.height;
    if (!layer || !layer.transform || !(ow > 0 && oh > 0 && nw > 0 && nh > 0)) return;
    if (layer.crop) {
      const kx = nw / ow, ky = nh / oh;
      mulProp(layer.crop, 'x', kx); mulProp(layer.crop, 'w', kx);
      mulProp(layer.crop, 'y', ky); mulProp(layer.crop, 'h', ky);
    }
    const k = Math.min(ow / nw, oh / nh);
    if (isFinite(k) && k > 0 && Math.abs(k - 1) > 1e-9) mulProp(layer.transform, 'scale', k);
  }
  FM._fitReplacedMedia = fitReplacedMedia;   // suite seam (queue 690)

  /* RETURNS A PROMISE THAT SETTLES WHEN THE SWAP HAS LANDED (queue 690, HUNT-e) — true once the new file is in
     the layer, false if he cancelled or it would not load. The layer ⋯ menu ignores it, as it always has. The
     Insert your Media screen needs it: it used to guess when to redraw (on window focus, and on a 1.2 s timer),
     and both guesses land BEFORE the swap does — the focus comes back while his photo is still decoding and the
     timer fires while he is still choosing — so the slot kept the template's picture and the swap looked like
     it had done nothing. A picker that is dismissed in a browser without the `cancel` event never settles; a
     caller that waits on it simply never hears back, which is exactly what happened before. */
  /* queue 980 (release 2.3, DESIGN §3.6 Replace): FM.replaceMedia is SPLIT at its decode so Simple can run the swap inside its
     runner without ever waiting on a picker in there (a dismissed picker can leave a promise pending, and that would leave
     FM.spine.running true and history muted for good). pickReplacement is the picker plus the decode, and it ALWAYS settles —
     the loaded record, or null when he cancels or the file will not load. swapInMedia is everything after the decode. Full's
     ⋯ Replace is exactly today's: replaceMedia = pickReplacement, then swapInMedia. */
  FM.pickReplacement = function (id) {
    const layer = FM.layerById(FM.scene, id);
    if (!layer || layer.type === 'text' || layer.type === 'shape' || layer.type === 'null') return Promise.resolve(null);
    /* B1 (#1069, ChatGPT's 5e8337da), carried across 2.3's split as the land list asks: a pick or a decode that outlives
       the project it began in, or the layer it was for, is dropped instead of landing in whatever is on screen now. */
    const projectId = FM.projects && FM.projects.currentId ? FM.projects.currentId() : null;
    const stillCurrent = () => (!FM.projects || FM.projects.currentId() === projectId) && FM.layerById(FM.scene, id) === layer;
    /* ⚠️ queue 690 (HUNT-a): A SONG IS REPLACED BY A SONG. A song is a video layer with no picture, so the ⋯ menu offers
       it Replace media… like any clip (and a template's Insert your Media lists it as a slot) — but this picker asked
       for video/*,image/* only, which on his iPhone greys out every song in Files, and a song that reached it anyway
       was loaded as a PHOTO, failed, and the toast said Could not load that file. So a song opens the same picker
       Add ▸ Audio does (the extensions are what iOS matches — see ACCEPT_AUDIO in js/addmenu.js), and the file is
       sorted by FM.mediaKind exactly as an import is: audio rides the pictureless-video path, and a VIDEO picked
       for a song gives up its sound, as it does under Add ▸ Audio (queue 448), so the layer stays a song. */
    const cur = FM.media.get(id);
    const isSong = layer.type === 'video' && !!cur && !(cur.width > 0 && cur.height > 0);
    let settle = null;
    const picked = new Promise(res => { settle = res; });
    const input = document.createElement('input');
    input.type = 'file'; input.accept = (isSong && FM._audioAccept) ? FM._audioAccept() : 'video/*,image/*'; input.style.display = 'none';
    const load = async () => {
      const file = input.files && input.files[0]; input.remove();
      if (!file) return null;
      if (!stillCurrent()) { if (FM.toast) FM.toast('Media was not replaced — the project changed while the picker was open'); return null; }
      const kind = mediaKind(file);
      let nrec = null;
      /* 1176 leftover (the doors handleFiles does not cover): A NEW BUILD WAITS WHILE THE PICKED FILE OPENS. The decode below
         takes seconds (a phone video, a song's sound taken out of a video) and nothing showed busy, so a build landing then
         reloaded the app and the file he had just picked never arrived. Counted in FM._importing, which index.html's fmSwBusy
         reads, from after the pick to the finally below: never while the picker is open, because a dismissed one may never
         answer. The swap's own write is counted where it waits (stashPrevMedia, below). */
      FM._importing = (FM._importing || 0) + 1;
      try {
        if (isSong && kind === 'video') {
          const wav = await audioFromVideo(file);
          if (!wav) { if (FM.toast) FM.toast('No sound could be read from “' + (file.name || 'that clip') + '” — the song is unchanged', 4200); return null; }
          nrec = await FM.loadVideoFile(wav);
        } else if (kind === 'video' || kind === 'audio') nrec = await FM.loadVideoFile(file);
        else nrec = await FM.loadImageFile(file, { gifSkip: cur });   // an image, or a name nothing recognises (the old fall-through); a GIF does not count the one it replaces (#860 #6)
      } catch (e) { nrec = null; } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
      if (!nrec) { if (FM.toast) FM.toast('Could not load that file'); return null; }
      // Decoding a phone video or photo can outlive the project it was picked in (5e8337da): never apply it to another.
      if (!stillCurrent()) { if (FM._releaseMediaRecord) FM._releaseMediaRecord(nrec); if (FM.toast) FM.toast('Media was not replaced — the project changed while it was opening'); return null; }
      return nrec;
    };
    input.addEventListener('cancel', () => { input.remove(); settle(null); });
    // a throw still surfaces as the unhandled rejection it always was — the caller just hears "nothing picked" first
    input.addEventListener('change', () => { load().then(settle, e => { settle(null); throw e; }); });
    document.body.appendChild(input);
    input.click();
    return picked;
  };
  /* The swap itself. `o.noSave` leaves the file write to the caller (Simple's runner saves after its commit), `o.noLib` keeps a
     sound twin out of the Media library, `o.simple` writes Simple's own sound-only fact from the new record (§0.4 B8). */
  FM.swapInMedia = async function (id, nrec, o) {
    o = o || {};
    const layer = FM.layerById(FM.scene, id);
    if (!layer || !nrec) return false;
    // 5e8337da across the split: the swap awaits stashPrevMedia, and the project can change during it
    const projectId = FM.projects && FM.projects.currentId ? FM.projects.currentId() : null;
    const stillCurrent = () => (!FM.projects || FM.projects.currentId() === projectId) && FM.layerById(FM.scene, id) === layer;
    const stale = () => { if (FM._releaseMediaRecord) FM._releaseMediaRecord(nrec); if (FM.toast) FM.toast('Media was not replaced — the project changed while it was opening'); return false; };
    {
      /* queue 829: keep the outgoing file BEFORE anything replaces it. The next save writes the new blob
         over the same key, so without this the original is gone from the registry, from IndexedDB and
         from the media library at once — and undo cannot reach it, because history only swaps layer JSON. */
      const outgoing = FM.media.get(id);
      /* 1188: UNDO CAN ONLY BRING BACK WHAT WAS KEPT, SO A REPLACE THAT CANNOT KEEP THE ORIGINAL ASKS FIRST.
         (a) A clip with no copy in memory (back from Home before its reload reached it, or a reload that failed and left it
             blank) kept nothing, and the save below writes the new file over the one on disk: that stored record, when it is
             the revision the layer names, is what is kept. No record at all means nothing is lost.
         (b) The keep can be refused (a nearly full phone: the big original does not fit and the smaller new file does), and
             its answer was thrown away — Undo then put the settings back over the new file, for good, with nothing said. So
             he is asked, and Keep it leaves the clip exactly as it was. Not inside Simple's runner (o.simple): its plan
             goes on after this step whatever it answers, and it would hold the runner open on a question. */
      let keep = (outgoing && outgoing.file) ? outgoing : null, kept = true;
      /* 1188: where he is asked below, the question says what a refused keep means, so the keep is quiet: warnStore's 'Not
         enough storage to save that media' sat dimmed behind the question and was still up after Keep it, untrue. Simple is
         not asked, so there the storage toast stays — it is the only word he gets. */
      const asksFirst = !o.simple && !!FM.ask;
      if (FM.storage && FM.storage.stashPrevMedia) {
        /* 1176 leftover: the new file is decoded but not in the clip until this write is done, so a new build waits for it
           (FM._importing, as the decode above it). */
        FM._importing = (FM._importing || 0) + 1;
        try {
          if (!keep && FM.storage.readMedia) {
            const stored = await FM.storage.readMedia(id);
            if (stored && stored.file && (stored.rev || 0) === (layer.mediaRev || 0)) keep = stored;
          }
          if (keep) kept = (await FM.storage.stashPrevMedia(id, keep, layer.mediaRev || 0, { quiet: asksFirst })) !== false;
        } catch (e) { kept = false; } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
      }
      if (!stillCurrent()) return stale();
      if (!kept && asksFirst) {
        const what = layer.name ? '“' + layer.name + '”' : 'the original';
        const go = await FM.ask({ title: 'Not enough storage to keep the original', message: 'If you replace it now, Undo cannot bring ' + what + ' back.', ok: 'Replace anyway', cancel: 'Keep it', danger: true });
        if (!go) { if (FM._releaseMediaRecord) FM._releaseMediaRecord(nrec); return false; }
        if (!stillCurrent()) return stale();
      }
      /* 1188 N1: HOME CAN HAVE RELEASED THE OLD RECORD, so the size the new file is fitted to comes from, in order: the record
         that was in memory when he picked; else the one a return-from-Home reload put back during the awaits above
         (stillCurrent has passed, so it is the clip on screen); else the stored original's size, read here. `keep` was
         read from disk above and checked against the layer's revision, so its file IS the clip on screen, and storedSize
         reads the same width and height the full loader would have given the record in memory. That read is the whole
         cost: only on this path (nothing of the clip in memory, and a new file with a picture to fit), counted in
         FM._importing like the read above, and bounded (storedSize above: a video's metadata, an image's header, never the
         full loader, and never a GIF's frames). A read that fails or times out fits nothing, as before. Chosen before the swap. */
      let fitSource = outgoing || FM.media.get(id);
      if (!fitSource && keep && keep.file && nrec && nrec.width > 0 && nrec.height > 0) {
        let wh = null;
        FM._importing = (FM._importing || 0) + 1;
        try { wh = await (FM._storedSize || storedSize)(keep.file, keep.kind === 'video' ? 'video' : (keep.kind === 'audio' ? 'audio' : 'image')); } catch (e) { wh = null; } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
        if (wh) fitSource = wh;
        if (!stillCurrent()) return stale();
      }
      if (!FM.replaceMediaWith(id, nrec)) return stale();
      fitReplacedMedia(FM.layerById(FM.scene, id), fitSource, nrec);   // queue 690 (HUNT-a): same place, same size — before the commit, so undo puts the old scale back
      /* The outgoing blob is NOT deleted any more, and the layer gets a serialisable marker.
       *
       * A replace only changes out-of-history state — the media registry and the IDB blob. On an
       * image→image swap (or a video whose duration clamp is a no-op) NOTHING in the layer's JSON
       * changed, so history.commit hit its "identical state" guard and added no undo step. The next
       * Ctrl+Z therefore landed on a previous, unrelated action while the media stayed replaced.
       * Verified in the report: after one Ctrl+Z an unrelated rectangle was deleted, the replaced
       * image stayed replaced, and further undos kept unwinding edits the user never meant to touch —
       * with the original footage already gone from both the registry and IndexedDB, unrecoverable.
       *
       * `mediaRev` puts the replace INSIDE the history snapshot, so the commit is a real step. Not
       * deleting the blob is the half that matters most: an undo step is no use if the file it would
       * come back to has been erased. Orphans are reaped by the boot sweep, which is the same rule
       * deleteLayer already follows for exactly this reason. */
      layer.mediaRev = (layer.mediaRev || 0) + 1;
      { const r = FM.media.get(id); if (r) r.rev = layer.mediaRev; }   // queue 829: the record knows which rev it is, so undo can tell it is ahead
      if (o.simple && FM.spine && FM.spine.setFlag) {   // §0.4 B8: a sound-only record is a sound in Simple's eyes; a picture one is not
        const soundOnly = nrec.kind !== 'image' && !(nrec.width > 0 && nrec.height > 0);
        if (soundOnly) FM.spine.setFlag(layer, 'snd', true); else if (layer.sm && layer.sm.snd) FM.spine.setFlag(layer, 'snd', false);
        if (nrec.width > 0 && nrec.height > 0 && nrec.width <= 16384 && nrec.height <= 16384) { layer.srcW = nrec.width; layer.srcH = nrec.height; layer.srcRev = layer.mediaRev; }
      }
      refreshAll(); FM.seekVideosToTime();
      if (FM.history) FM.history.commit();
      if (!o.noSave && FM.storage && FM.storage.save) FM.storage.save();
      // The blob under this key is a DIFFERENT file now. Any library tile still anchored here would
      // show the old name and hand back the new footage — forget it (that also clears its cached
      // thumbnail), then register the replacement so it gets an honest tile of its own.
      if (FM.mediaLib && !o.noLib) {
        FM.mediaLib.list().filter(e => e.key === id).forEach(e => FM.mediaLib.remove(e.mid));
        FM.mediaLib.add(nrec, id);
      }
      // The swap is already saved before this potentially long frame build. A project switch
      // during it can no longer leave the replacement half-committed.
      if (layer.reversed && FM.ensureReverseCache && stillCurrent()) { try { await FM.ensureReverseCache(layer); } catch (e) {} }
      return true;
    }
  };
  FM.replaceMedia = function (id) {
    return FM.pickReplacement(id).then(nrec => nrec ? FM.swapInMedia(id, nrec) : false);
  };

  // ===== Playhead-is-outside-the-clip actions ([the reference app] parity) =====
  // Trim-start / split / trim-end all need the playhead INSIDE the clip. Parked outside, they are three
  // dead buttons, so [the reference app] swaps them for the two that do make sense out there: slide the clip to the
  // playhead, or stretch its near edge out to meet it.
  //  -1 = playhead sits before the clip · 0 = inside it (the trim/split set applies) · 1 = after it
  FM.clipPlayheadSide = function (layer, t) {
    if (!layer) return 0;
    if (t == null) t = FM.time;
    if (t <= layer.start + 1e-4) return -1;
    if (t >= layer.start + layer.duration - 1e-4) return 1;
    return 0;
  };

  // MOVE: the clip slides until the edge NEAREST the playhead meets it — the same rule EXTEND below
  // already follows. Playhead parked BEFORE the clip, its start travels back to meet it; parked
  // AFTER, its END travels forward. (Ezra: "if you do it from the right side it just makes the clip
  // start from the playhead but it should just bring the end of the clip to the playhead.") Snapping
  // the start to the playhead from the right threw the clip forward by its own length.
  // Length, trim and speed are untouched — only when it plays changes. Keyframe times are absolute,
  // so they ride along or the animation detaches from the picture (the rule a clip drag follows too).
  FM.moveClipTo = function (layer, t) {
    if (!layer) return false;
    if (t == null) t = FM.time;
    const anchor = FM.clipPlayheadSide(layer, t) > 0 ? layer.start + layer.duration : layer.start;
    const d = t - anchor;
    if (Math.abs(d) < 1e-6) return false;
    /* A GROUP BAR CARRIES ITS MEMBERS (bug hunt, 21 Aug). FM.moveLayerToPlayhead below already knew
     * this — its own comment says "a group bar carries its members" — and this one did not, which is the
     * same shape of fault as the caption rule in FM.extendClipTo: a second mover of the same thing that
     * had lost half the rule. Measured (tests/_movegroup.html): the bar went 1..4 -> 3..6 while both
     * layers inside stayed at 1..4, so the picture never moved at all and the group's window no longer
     * contained its own contents.
     * Members' keyframes are in absolute project time, so they shift with their clip exactly the way
     * moveLayerToPlayhead shifts them. */
    const movers = [layer];
    if (layer.type === 'group' && FM.groupDescendants) FM.groupDescendants(layer.id).forEach(m => { if (m && !FM.staysPut(m)) movers.push(m); });
    movers.forEach(l => {
      l.start = l.start + d;
      if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(l, d);
    });
    return true;
  };

  // EXTEND: the edge NEAREST the playhead stretches out to meet it; the far edge stays put. This is a
  // trim in reverse and obeys exactly the clamps the trim grips do — a video can only grow as far as it
  // has source (both directions), a ramped speed goes through the integral rather than a raw multiply
  // (an animated speed prop is an OBJECT, and ÷object is NaN), and a clip can never start before 0.
  // Keyframes deliberately do NOT ride along here: extending the head reveals earlier source while every
  // frame that was already on screen keeps the moment it played at.
  FM.extendClipTo = function (layer, t) {
    if (!layer) return false;
    if (t == null) t = FM.time;
    const side = FM.clipPlayheadSide(layer, t);
    if (!side) return false;                                   // inside the clip — extending is meaningless
    const m = layer.type === 'video' && FM.media.get ? FM.media.get(layer.id) : null;
    const srcDur = (m && m.duration) ? m.duration : Infinity;
    const ramped = FM.isAnimated(layer.speed), sp = ramped ? 1 : FM.speedAt(layer, layer.start);   // speedAt for the static case (queue 451)
    const s0 = layer.start, d0 = layer.duration, tr0 = layer.trimStart;
    /* Same reversed branch as the timeline's trim grips (BUG-HUNT names both sites): a reversed clip's
       head is the source window's END and its tail is the window's START, so without this the button
       edits the opposite end from the one it says it does. */
    const rev = layer.type === 'video' && !!layer.reversed;
    if (side > 0) {                                            // stretch the TAIL out to the playhead
      let nd = Math.max(0.1, t - layer.start);
      if (rev) {
        // the tail is the window START: eat source below trimStart — through the ramp's INTEGRAL, not a
        // flat multiply (which used sp = 1 for a ramp and threw the whole clip a full second out).
        /* Cap the growth against the source that is actually THERE, solved on the real curve: the old
         * `d0 + tr0 / sp` used a flat rate (1x for any ramp), so the source consumed did not equal the
         * source given up and the whole clip slid by the difference. */
        if (FM.speedAdvanceSolve) nd = Math.max(0.1, FM.speedAdvanceSolve(layer, d0, nd, tr0 || 0));
        let extra = FM.speedAdvanceOver ? FM.speedAdvanceOver(layer, d0, nd) : (nd - d0) * sp;
        let nt = (tr0 || 0) - extra;
        if (nt < 0) { nt = 0; }
        layer.trimStart = nt;
        layer.duration = nd;
      } else {
        if (layer.type === 'video' && isFinite(srcDur)) nd = Math.min(nd, FM.maxDurForSource(layer, srcDur - (layer.trimStart || 0), nd));
        layer.duration = nd;
      }
    } else {                                                   // stretch the HEAD back to the playhead
      let delta = t - layer.start;                             // negative: the head travels left
      if (layer.start + delta < 0) delta = -layer.start;
      if (layer.duration - delta < 0.1) delta = layer.duration - 0.1;
      if (rev) {
        /* The head is the window END: only duration moves. How far it may grow is solved on the speed curve (#1107, AU1-2):
           the flat `(srcDur - trimStart) / sp` used sp = 1 for any ramp and let a ramped clip read past the end of its file. */
        if (isFinite(srcDur) && FM.revHeadGrowLimit) delta = FM.revHeadGrowLimit(layer, delta, srcDur, tr0);
        layer.start = layer.start + delta;
        layer.duration = layer.duration - delta;
      } else {
        // Source consumed by the head movement, through the ramp's integral (see FM.headSourceDelta).
        const spL = ramped ? FM.speedAt(layer, layer.start + delta) : sp;   // still needed to re-solve a clamped delta
        let srcD = FM.headSourceDelta ? FM.headSourceDelta(layer, delta) : delta * spL;
        if (layer.type === 'video' && (layer.trimStart || 0) + srcD < 0) {
          /* bughunt8 #6: RE-SOLVED ON THE CURVE, as the left grip does (timeline.js). This divided by the speed AT the head he asked
             for, which is not the speed over the span the head really travels: with ramp keys at 10 s (0.5x) and 20 s (4x), a clip
             10..20 trimmed in to 15 and extended to a playhead at 2 used 0.5x for source played at up to 2.25x, landed its head at
             1.25 s and wrote trimStart -4.375 (a frozen head, and the next Undo of anything clamped it to 0 and moved every frame).
             The source consumed only grows as the head goes back, so bisect for the head that uses exactly what is left before
             trimStart; a flat speed keeps the exact division. And trimStart is never written below 0, as the grip writes it. */
          const tr = layer.trimStart || 0;
          if (!ramped || !FM.speedAdvanceOver) delta = -tr / spL;
          else {
            let lo = delta, hi = 0;
            for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (FM.speedAdvanceOver(layer, mid, 0) > tr) lo = mid; else hi = mid; }
            delta = hi;
          }
          srcD = FM.headSourceDelta ? FM.headSourceDelta(layer, delta) : delta * spL;
        }
        layer.start = layer.start + delta;
        layer.duration = layer.duration - delta;
        if (layer.type === 'video') layer.trimStart = Math.max(0, (layer.trimStart || 0) + srcD);
      }
    }
    // belt-and-braces: a non-finite number must NEVER reach the scene — it cascades into every layout
    if (!isFinite(layer.duration) || layer.duration < 0.1) layer.duration = d0;
    if (!isFinite(layer.start)) layer.start = s0;
    if (layer.trimStart != null && !isFinite(layer.trimStart)) layer.trimStart = tr0;
    /* Captions are stored in time LOCAL to the clip, so any head movement has to be taken back out of
     * them or every cue slides across the timeline with the edge — the same rule FM.trimLayerHead
     * applies, now shared rather than re-written (bug hunt, 21 Aug: this branch had lost it, and one
     * press of Extend dragged every caption a full second early).
     * Driven off what ACTUALLY landed rather than the intended delta, so a clamp above — or the
     * belt-and-braces reset just above this — leaves the cues alone by construction. */
    const applied = layer.start - s0;
    if (applied && FM.shiftLayerCues) FM.shiftLayerCues(layer, applied);
    if (applied && FM.shiftLayerFxClock) FM.shiftLayerFxClock(layer, applied);   // queue 823: the effect clock rides with the head
    return layer.start !== s0 || layer.duration !== d0;
  };

  // Split a clip into two at the current playhead time.
  FM.splitLayer = FM.jobWrapped('splitLayer', async function (id) {   // queue 921 S0: half a clip exists between the two writes
    const layer = FM.layerById(FM.scene, id);
    if (!layer) return;
    if (['video', 'image', 'text', 'shape'].indexOf(layer.type) < 0) { if (FM.toast) FM.toast('Only video/image/text/shape clips can be split', 1600); return; }   // a camera/group/null/adjustment split would spawn a phantom duplicate
    const t = FM.time, end = layer.start + layer.duration;
    /* bughunt2 #7: HALF A FRAME, NOT 0.02 s. 0.02 s is more than a whole frame at 60 fps (1/60 = 0.0167), so a split on a
       clip's second frame, or one frame before its end, was refused — while the rail, the S key and the quick row offer
       Split anywhere 1e-4 inside (timeline.js clipCutTargets), and the toast told him to park the playhead inside a clip it
       was already inside. Within half a frame of an edge there is no frame to make a half of, so that is still refused, and
       the toast now says which it is. FM._halfFrame is upsertKeyframe's own "same frame" width (1e-3 without a usable fps). */
    const edge = FM._halfFrame ? FM._halfFrame() : 0.02;
    if (t <= layer.start + edge || t >= end - edge) {   // a silent return here felt like a dead button
      const inside = t > layer.start && t < end;
      if (FM.toast) FM.toast(inside ? 'Move the playhead at least a frame from the clip’s edge to split it' : 'Park the playhead inside the clip to split it', 1800);
      return;
    }
    const into = t - layer.start;
    const origTrim = layer.trimStart, origDur = layer.duration;
    // trimStart is SOURCE time — advance through the (possibly RAMPED) speed curve, not a flat multiply
    const advInto = FM.layerSourceAdvance ? FM.layerSourceAdvance(layer, into) : into * (layer.speed || 1);
    const advTotal = FM.layerSourceAdvance ? FM.layerSourceAdvance(layer, origDur) : origDur * (layer.speed || 1);
    const B = FM.cloneLayer(layer, true);                       // identical copy (new id)
    B.start = t;
    B.duration = end - t;
    /* ⚠️ bughunt3 #9: …EXCEPT ON A SHAPE, WHICH HAS NO SOURCE. On an open path `trimStart` is Draw from, a PERCENT (FM.trimSubs,
       js/compositor.js, and the inspector's Draw-on rows), and every shape starts with 0 (FM.makeLayer). Adding the seconds the head
       played made the tail of a drawing cut N s in draw from N % further on, so a piece of the line vanished at the cut, and a
       keyframed Draw from became the string "[object Object]N", which FM.animatedProps does not see and so is never divided. B is a
       deep clone, so it keeps the original's Draw from, and a keyframed one is divided at the cut below like every other track. */
    if (layer.type === 'shape') {
      /* nothing to advance: see above */
    } else if (layer.reversed) {
      // reversed plays source end→start: A keeps the END span, B keeps the START span
      B.trimStart = origTrim;
      layer.trimStart = origTrim + (advTotal - advInto);
    } else {
      B.trimStart = origTrim + advInto;                          // B resumes where A left off in the source (ramp-aware)
    }
    layer.duration = into;                                      // A = first half
    /* FADES BELONG TO THE OUTER EDGES ONLY (bug hunt, 21 Aug). `FM.fadeMul` measures from each clip's
     * OWN start and end, so leaving both halves holding both fades makes the cut fade the picture to
     * black and the sound to silence and back — measured at a full 1.0 deviation right at the split
     * (tests/_splitfade.html). A split is meant to be invisible. The head half keeps the fade-IN, the
     * tail half keeps the fade-OUT, and the two together reproduce the original curve exactly.
     * Unconditional on `reversed`: reversal swaps which part of the SOURCE each half plays, but the
     * fades are timeline-local, and A is still the half at the head of the timeline. */
    B.fadeIn = 0; layer.fadeOut = 0;
    /* bughunt3 #3: …EXACTLY ONLY FOR A CUT OUTSIDE BOTH FADES. Inside one, FM.fadeWindows squeezed the head's fade-in into the
       head's own length and the tail half had none, so a 3 s fade-in cut at 1 s read 1.0 at the cut where it read 0.333 (and the
       mirror at a fade-out): the split was HEARD. So a cut inside a fade carries the fade across it. Each half keeps the original's
       span (js/scene.js, FM.fadeWindows): the head's `fadeOutTail` reaches on to the original's end and the tail's `fadeInLead`
       back to its start, so FM.fadeMul gives every moment the number it gave before the cut, and a half cut again adds to both.
       The fade a half no longer reaches is dropped, as above, and each half keeps the fades' effective length (already squeezed
       when the two overlapped), because a half's own squeeze would differ. A cut outside both fades writes exactly what the line
       above always wrote, and no new field. Read off the ORIGINAL clip: FM.fadeWindows reads no duration but the one it is given. */
    {
      /* …read off the ORIGINAL fades: the line above has already zeroed the head's fade-out (and the tail's fade-in), so the head
         alone read a fade-out of 0 and the tail lost its own (slice-caught 19 Oct, the bughunt3 #3 test). The clone still holds the
         original fade-out; the head still holds the original fade-in and both spans. */
      const fw = FM.fadeWindows ? FM.fadeWindows(Object.assign({}, layer, { fadeOut: B.fadeOut }), origDur) : null;
      const fLead = fw ? (fw.lead || 0) : 0, fTail = fw ? (fw.tail || 0) : 0;
      const vCut = into + fLead, vEnd = origDur + fLead + fTail;
      const inFadeIn = !!fw && fw.fi > 0 && vCut < fw.fi - 1e-9;
      const inFadeOut = !!fw && fw.fo > 0 && vCut > vEnd - fw.fo + 1e-9;
      if (inFadeIn || inFadeOut) {
        layer.fadeIn = fw.fi; layer.fadeOut = inFadeOut ? fw.fo : 0;
        layer.fadeOutTail = fTail + (origDur - into);
        B.fadeIn = inFadeIn ? fw.fi : 0; B.fadeOut = fw.fo;
        B.fadeInLead = fLead + into;
      } else {
        /* A span is meaningless beside a fade of 0, and it would still change how the other fade is squeezed. */
        delete B.fadeInLead; delete layer.fadeOutTail;
      }
    }
    /* A text layer's in/out animation is timed the SAME edge-anchored way (`t - layer.start` and
     * `layer.start + layer.duration - t` in drawAnimatedText), so it divides for the same reason —
     * and it is the louder of the two: measured, the title VANISHED for 1.2s across the cut, not
     * merely dimmed. `stagger` goes with durIn because with durIn 0 the units still pop in one at a
     * time; `durIn` cannot simply be deleted either, since it defaults to 0.6 when absent. */
    /* Time-driven canvas effects run on "seconds since this clip began" (FM.fxLocalTime), so without
     * this the tail half restarts them at the cut — Drift jumped 211px of a 320px canvas. Chains, so
     * splitting an already-split half stays correct. */
    B.fxTimeOffset = (parseFloat(layer.fxTimeOffset) || 0) + into;
    /* Children resolve their parent at any absolute time, so without a shared lineage they keep
     * following the HEAD half — which has just had its keyframes truncated at the cut and therefore
     * stops moving. Both halves are stamped, so `!p.splitOf` stays the cheap gate in FM.parentAt. */
    { const lineage = layer.splitOf || layer.id; layer.splitOf = lineage; B.splitOf = lineage; }
    if (FM.spine && FM.spine.onSplit) FM.spine.onSplit(layer, B);   // Simple mode §12.2: a split keeps `sm`, except that the head no longer ends with the video
    /* A CAPTION TRACK IS THE EXCEPTION (queue 690, fourth hunt). Its animation runs per CUE (FM.captions.animSpan),
       so clearing the whole layer's durIn / durOut would take the entrance off every caption after the cut and the
       exit off every caption before it. Only the ONE cue on screen across the cut must not leave or re-enter
       there — that is marked on the cue itself below, and every other caption keeps its animation. */
    const capTrack = Array.isArray(layer.captions) && layer.captions.length > 0;
    if (!capTrack) {
      if (layer.textAnim) layer.textAnim.durOut = 0;
      if (B.textAnim) { B.textAnim.durIn = 0; B.textAnim.stagger = 0; }
    }
    if (Array.isArray(layer.captions)) {
      // captions use LOCAL time (t − layer.start): re-base B's segments to its new start and trim A's to its new length
      const orig = layer.captions;
      /* ⚠️ queue 914.12: DEEP copies. `{ ...c }` copied the cue and SHARED everything nested in it — a cue's own
         effects (queue 834 u3) above all — so the cue that spans the cut had ONE effects array in both halves:
         retuning the tail's blur retuned the head's, and "Apply to the whole track" emptied both (#912 audit).
         B is already a deep clone, but its captions are rebuilt from the ORIGINAL cues here, so it needs its own. */
      const own = c => JSON.parse(JSON.stringify(c, FM.jsonReplacer));   // the same copy cloneLayer and undo make
      /* Where each cue's animation REALLY runs, asked of the ORIGINAL clip (origDur — `layer.duration` is already the
         head half's). Each half then records only what its own edges would get wrong: the cue cut in two gets
         `animFrom` on the tail half (it began before the cut) and `animTo` on the head half (it ends after it); an
         older mark is carried across, shifted into the tail half's time; every other cue carries none. */
      const span = orig.map(c => (FM.captions && FM.captions.animSpan) ? FM.captions.animSpan(c, origDur) : { from: Math.max(0, c.start), to: Math.min(origDur, c.end) });
      const mark = (o, sp, shift, D) => {
        delete o.animFrom; delete o.animTo;
        const f = sp.from - shift, e = sp.to - shift;
        if (Math.abs(f - Math.max(0, o.start)) > 1e-3) o.animFrom = f;
        if (Math.abs(e - Math.min(D, o.end)) > 1e-3) o.animTo = e;
        return o;
      };
      B.captions = orig.map((c, i) => ({ c: { ...own(c), start: c.start - into, end: c.end - into }, i: i })).filter(o => o.c.end > 0.01)
        .map(o => mark({ ...o.c, start: orig[o.i].start < 0 ? o.c.start : Math.max(0, o.c.start) }, span[o.i], into, B.duration));   // #1206: one a trim had already left before the clip's head keeps where it began, or its words' light ran late
      layer.captions = orig.map((c, i) => ({ c: c, i: i })).filter(o => o.c.start < into - 0.01)
        .map(o => mark({ ...own(o.c), end: o.c.end > origDur ? o.c.end : Math.min(o.c.end, into) }, span[o.i], 0, into));   // …and one that ran past its tail keeps where it ends
    }
    // DIVIDE keyframes at the split (times are absolute): A keeps t ≤ split, B keeps t ≥ split, each
    // getting a boundary keyframe holding the interpolated value so the ENDPOINT value is seamless.
    // Without this both halves owned the FULL set → stray diamonds drawn outside each clip's window.
    /* ⚠️ queue 690: …AND THE CURVE BETWEEN THEM IS DIVIDED TOO, NOT COPIED. This used to hand BOTH halves the cut
       segment's whole ease and call the result "a close approximation". It is not one: an Ease In-Out over 0–2 s
       split at 1 s became two complete Ease In-Outs, each arriving at rest and leaving from rest, so a layer gliding
       through the cut at full speed (46 px in two frames) slowed to a dead stop there (2 px) and started again, and
       the head half ran 97 px ahead of the move he made — a hitch at a cut that is meant to be invisible, in the
       preview and the export alike. A split is meant to be invisible (the fade note above says so).
       A cubic-bezier timing curve divides EXACTLY (de Casteljau): the part before the cut and the part after it are
       each a cubic bezier of their own, rescaled to 0..1, so each half plays precisely its own stretch of the
       original curve. That covers every curve the keyframe menu and the graph editor's handles write (`bez`), the
       menu's named presets (EASE_PRESETS), and Ease In / Ease Out, which are quadratics and so beziers exactly.
       NOT covered, and left as they were: a parameterised `ez` (Bounce / Elastic / Steps), the named Ease In-Out,
       Bounce and Elastic functions (piecewise — no single bezier is them), and a motion-path segment with spatial
       tangents. Hold needs nothing: copying it is already exact. */
    const EASE_AS_BEZ = { easeIn: [1 / 3, 0, 2 / 3, 1 / 3], easeOut: [1 / 3, 2 / 3, 2 / 3, 1] };   // t² and 1-(1-t)² as cubics, exactly
    const easeBezOf = (b) => {   // the cubic-bezier evalProp would ease this segment by, or null if it is not one
      if (b.ez && FM.easeApply && FM.easeApply(b.ez, 0.5) != null) return null;   // ez resolves first (scene.js)
      if (Array.isArray(b.bez) && b.bez.length === 4 && b.bez.every(Number.isFinite)) return b.bez;
      if (b.e && Object.prototype.hasOwnProperty.call(FM.EASES, b.e)) return EASE_AS_BEZ[b.e] || null;   // linear / hold / piecewise → the old path
      if (b.e && Object.prototype.hasOwnProperty.call(FM.EASE_PRESETS, b.e)) return FM.EASE_PRESETS[b.e];
      return null;   // no ease at all is linear, which the old path already divides exactly
    };
    // Divide the timing curve at time-fraction u. Returns each half's own curve rescaled to 0..1, or null for a half
    // that cannot be written as one (its value span is zero — an Anticipate cut exactly where it crosses back).
    const splitBez = (z, u) => {
      const bx = s => { const m = 1 - s; return 3 * m * m * s * z[0] + 3 * m * s * s * z[2] + s * s * s; };
      let lo = 0, hi = 1, s = u;
      for (let i = 0; i < 60; i++) { s = (lo + hi) / 2; if (bx(s) < u) lo = s; else hi = s; }   // x(s) is monotonic for a timing curve
      const L = (p, q) => [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s];
      const P0 = [0, 0], P1 = [z[0], z[1]], P2 = [z[2], z[3]], P3 = [1, 1];
      const A = L(P0, P1), Bm = L(P1, P2), C = L(P2, P3), D = L(A, Bm), E = L(Bm, C), M = L(D, E);
      const ok = n => Math.abs(n) > 1e-6;
      const head = (ok(M[0]) && ok(M[1])) ? [A[0] / M[0], A[1] / M[1], D[0] / M[0], D[1] / M[1]] : null;
      const tx = x => (x - M[0]) / (1 - M[0]), ty = y => (y - M[1]) / (1 - M[1]);
      const tail = (ok(1 - M[0]) && ok(1 - M[1])) ? [tx(E[0]), ty(E[1]), tx(C[0]), ty(C[1])] : null;
      const fin = q => q && q.every(Number.isFinite) ? q.map(n => Math.round(n * 1e9) / 1e9) : null;
      return { head: fin(head), tail: fin(tail), my: M[1] };   // my: how far along the value the cut lands (0..1 unless it overshoots)
    };
    const splitAnimated = (lyr, keepLeft) => {
      FM.animatedProps(lyr).forEach(p => {
        // A looping prop (cycle/ping-pong) intentionally keeps its keyframes in a short span and
        // repeats them across the whole clip — dividing it kills the loop. Leave looping props whole.
        if (p.loopMode && p.loopMode !== 'none' && p.kf.length >= 2) return;
        // ARRAY-valued keyframes (an animated mask PATH — kf.v is a points array): evalProp's numeric
        // lerp on an array coerces to a garbage STRING ("100,100…NaN") which then autosaves and kills
        // the mask on both halves. Snap the boundary to a DEEP COPY of the kf at/just before the split
        // instead of interpolating.
        const arrKf = p.kf.some(k => Array.isArray(k.v));
        const before = arrKf ? [...p.kf].reverse().find(k => k.t <= t + 1e-9) : null;
        /* queue 914.7: an animated POINT SET has its own evaluator, which morphs between two keys of the same
           shape — so its seam takes the shape AT the cut, not the key before it, or the tail half would snap
           back to that key and morph again. (Before 914.7 the halves kept the whole list, so nothing snapped.) */
        /* #1205: …and so has an animated MASK PATH (FM.evalMaskPath). Seamed on the key before the cut, a mask that follows somebody
           stood still for the stretch before the cut, jumped back at it, and then raced to catch up. Across a change in the number of
           points that evaluator steps, so such a seam is the key before, as it was. */
        const mk = (arrKf && FM.evalMaskPath && Array.isArray(lyr.masks)) ? lyr.masks.find(m => m && m.path === p) : null;
        const v = (p === lyr.subs && FM.evalShapeSubs)
          ? JSON.parse(JSON.stringify(FM.evalShapeSubs(lyr, t)))
          : mk
          ? JSON.parse(JSON.stringify(FM.evalMaskPath(mk, t)))
          : arrKf
          ? JSON.parse(JSON.stringify((before || p.kf[0]).v))
          : FM.evalProp(p, t);
        const b = p.kf.find(k => k.t >= t - 1e-9);   // segment-END keyframe bracketing the split: its ease governs the segment we're cutting
        const a = [...p.kf].reverse().find(k => k.t < t - 1e-9);   // …and the one it starts from
        // queue 690: the cut segment's curve, divided — only for a plain value (a number, or a colour) with no spatial tangents
        const plain = x => typeof x === 'number' || typeof x === 'string';
        const z = (a && b && !arrKf && p !== lyr.subs && plain(a.v) && plain(b.v) && b.t - a.t > 1e-9
                   && !Number.isFinite(a.to) && !Number.isFinite(b.ti)) ? easeBezOf(b) : null;
        let cut = z ? splitBez(z, (t - a.t) / (b.t - a.t)) : null;
        // A COLOUR clamps each channel to 0–255, so a cut where an Overshoot has carried it past its end (or an
        // Anticipate before its start) stores a clamped seam colour the halves cannot rescale from — the old path then.
        if (cut && typeof a.v === 'string' && !(cut.my >= -1e-9 && cut.my <= 1 + 1e-9)) cut = null;
        p.kf = p.kf.filter(k => keepLeft ? k.t <= t + 1e-4 : k.t >= t - 1e-4);
        /* #1222: a SPEED key is the seam only when the cut is on it, by the filter's own 0.1 ms. A hold key up to 1 ms after the cut stood
           in for the seam, so the tail lost what the clip played up to it: at 100x half a millisecond is 50 ms of footage. */
        if (!p.kf.some(k => Math.abs(k.t - t) < (p === lyr.speed ? 1.01e-4 : 1e-3))) {
          // `split: 1` marks this as a SEAM keyframe rather than one the user placed. A Bounce behavior
          // rings off the jump between consecutive keyframes, and an unmarked seam masks the real
          // transition that triggered the ring — see bounceDelta in js/behaviors.js (bug hunt, 21 Aug).
          const nk = { t: t, v: v, e: (b && b.e) || 'linear', split: 1 };   // inherit the cut segment's easing, not hardcoded linear
          if (b && b.bez) nk.bez = b.bez.slice();
          /* queue 818: …and `ez` with it. It is resolved BEFORE `bez` and `e`, so a segment eased from the
             Bounce / Elastic / Steps rail lost its curve at the seam while the two fields copied above
             said it had been kept. Cloned rather than shared, so retuning one half cannot reach the other. */
          if (b && b.ez) nk.ez = JSON.parse(JSON.stringify(b.ez));
          /* queue 690: a curve that divides exactly gets ITS half of the curve. The head's seam ENDS the head's last
             segment, so its ease is the part before the cut; in the tail the seam is the first key (its ease shapes
             nothing) and the segment after it is eased by `b` — the tail's own copy — so b takes the part after. */
          const mine = cut && (keepLeft ? cut.head : cut.tail);
          if (mine) {
            nk.bez = mine.slice();
            if (!keepLeft) b.bez = mine.slice();   // B is a deep clone, so this is the tail's own keyframe; the head never sees it
          }
          p.kf.push(nk);
        }
        p.kf.sort((k1, k2) => k1.t - k2.t);
      });
    };
    splitAnimated(layer, true); splitAnimated(B, false);
    if (layer.type !== 'text') await reloadMediaTo(id, B.id);
    /* bughunt2 #1: THE HEAD HALF MUST STILL BE THE OBJECT THIS SPLIT CUT. Everything above has already been written
       into `layer` — its duration, fades, captions and keyframes are the head half's — and the media load just
       awaited is a real wait on a phone. An Undo pressed inside it (nothing blocks one: history.undo only queues
       behind Simple's runner) swaps FM.scene.layers for fresh objects parsed from the snapshot, so `layer` is no
       longer in the scene. Looking A up again BY ID found the restored, UNSPLIT copy, spliced the tail half in
       beside it and committed: the clip played twice over the cut and that commit threw the redo tail away.
       The same test swapInMedia makes after its own await: if the scene no longer holds the object we mutated,
       the split is abandoned — nothing inserted, nothing committed, nothing saved — and the record just minted
       for the tail half's fresh id, which nothing can ever reference, is given back. */
    if (FM.layerById(FM.scene, id) !== layer) {
      if (FM.media.get(B.id)) FM.media.remove(B.id);
      return;
    }
    const idx = FM.scene.layers.findIndex(l => l.id === id);
    if (idx < 0) return;   // A was deleted/undone during the await — never insert an orphaned half
    FM.scene.layers.splice(idx + 1, 0, B);
    FM.scene.selectedId = B.id;
    FM.scene.selectedIds = [B.id];
    FM.refreshAll();
    FM.seekVideosToTime();
    /* ⚠️ WRITE THE TAIL HALF'S MEDIA NOW, NOT ON THE 600ms DEBOUNCE (queue 681).
     * `reloadMediaTo` mints a media record under the tail's FRESH layer id, and nothing has that id in
     * IndexedDB yet — so the only thing that can persist it is the debounced autosave. Every other path
     * that mints a record under a new id already closes that window on purpose: import says so in as
     * many words ("survives a quick tab background/close"), and duplicate, paste and replace-media do
     * the same. Split was the one that was missed.
     * The flush on the way out makes it worse rather than better: pagehide/visibilitychange CANCEL the
     * pending save and write the scene document only — so the layer would be recorded and its footage
     * would not, and the tail half comes back empty. */
    if (FM.storage && FM.storage.save) FM.storage.save();
    if (FM.history) FM.history.commit();
  });

  // Move a clip so it STARTS at the playhead (Ezra: park the playhead, jump the clip to it).
  // Same semantics as dragging the clip there: keyframes ride along (times are absolute project
  // time), a multi-selection keeps its relative offsets (the pressed clip lands ON the playhead),
  // and a group bar carries its members.
  FM.moveLayerToPlayhead = function (id) {
    const layer = FM.layerById(FM.scene, id);
    if (!layer) return;
    if (layer.locked) { if (!FM.lockedNo(layer) && FM.toast) FM.toast('Clip is locked', 1400); return; }
    const t = FM.time || 0;
    const selIds = FM.selectionIds ? FM.selectionIds() : [];
    const primaries = (selIds.length > 1 && selIds.indexOf(layer.id) >= 0)
      ? selIds.map(lid => FM.layerById(FM.scene, lid)).filter(Boolean)
      : [layer];
    const set = new Map();
    const addWithMembers = (l) => {
      if (set.has(l.id)) return;
      set.set(l.id, l);
      if (l.type === 'group' && FM.groupDescendants) FM.groupDescendants(l.id).forEach(addWithMembers);
    };
    primaries.forEach(addWithMembers);
    const delta = t - layer.start;
    if (Math.abs(delta) < 1e-6) { if (FM.toast) FM.toast('Clip already starts at the playhead', 1400); return; }
    set.forEach(l => {
      if (l.locked) return;
      const floor = -(l.duration - 0.1);   // same floor as dragging: a sliver must stay at/after 0
      const ns = Math.max(floor, l.start + delta);
      if (FM.shiftLayerKeyframes) FM.shiftLayerKeyframes(l, ns - l.start);
      l.start = ns;
    });
    if (FM.autoFitDuration) FM.autoFitDuration();
    FM.refreshAll();
    FM.seekVideosToTime();
    if (FM.history) FM.history.commit();
    if (FM.toast) FM.toast(set.size > 1 ? 'Moved ' + set.size + ' clips to the playhead' : 'Moved to playhead', 1300);
  };

  /* ---- "Improve quality" (queue 203) ----------------------------------------------------------
   * His words: "so if your video or photo is low quality then you can add pixels or whatever to
   * enhance it."
   *
   * BE STRAIGHT ABOUT WHAT THIS IS. Nothing in a browser invents detail that is not in the file —
   * there is no film-and-TV "enhance", and a button that implied there was would read as broken the
   * first time it did not rescue a genuinely soft clip. What DOES help, and helps visibly, is
   * sharpening the detail that IS there once the picture is being stretched over more pixels than it
   * has. So the action is named for what it does, it tells you the real numbers, and it says plainly
   * that it is not adding detail.
   *
   * The amount is tuned to how far the clip is actually being stretched rather than being a fixed
   * dose: a 4x upscale needs a wider radius than a 1.2x one, and applying the 4x settings to a clip
   * that barely needs it produces the crunchy halo that makes "enhanced" footage look worse than the
   * original. Capped at both ends for the same reason. */
  FM.improveQuality = function (layer) {
    if (!layer || (layer.type !== 'video' && layer.type !== 'image')) return null;
    const m = FM.media.get(layer.id);
    const P = (FM.scene && FM.scene.project) || { width: 1080, height: 1920 };
    const sw = (m && m.width) || 0, sh = (m && m.height) || 0;
    if (!sw || !sh) {
      if (FM.toast) FM.toast('That clip has not reported its size yet. Try again once it has loaded', 3000);
      return null;
    }
    // How far the source is stretched to fill the canvas. Compared against the PROJECT raster, which
    // is what actually gets exported — not the on-screen preview, which is a scaled-down view of it.
    const stretch = Math.max(P.width / sw, P.height / sh);
    layer.effects = layer.effects || [];
    const already = layer.effects.find(e => e && e.type === 'unsharpmask' && e.iq === 1);
    if (already) {
      /* Toggle, not stack. Pressing it twice used to be the obvious way to "improve it more", and two
       * unsharp masks on one clip is a halo, not detail. */
      layer.effects.splice(layer.effects.indexOf(already), 1);
      if (FM.timeline) FM.timeline.rebuild();
      if (FM.inspector) FM.inspector.refresh();
      FM.requestRender(); if (FM.history) FM.history.commit();
      if (FM.toast) FM.toast('Sharpening removed', 2000);
      return { applied: false, stretch: stretch };
    }
    const inst = FM.fxRegistry.makeInstance('unsharpmask');
    if (!inst) return null;
    /* Radius follows the stretch — a softer, wider halo for a picture spread over more pixels — and
     * amount rises with it but far more gently, because overshoot is what reads as "over-sharpened".
     * Both clamped: below 1x there is nothing to recover, and past ~4x extra sharpening only
     * amplifies the compression blocks. */
    const k = Math.max(1, Math.min(4, stretch));
    inst.params = { amount: +(0.5 + 0.35 * (k - 1)).toFixed(2), radius: Math.max(1, Math.min(6, Math.round(k * 1.5))) };
    /* So the toggle above can find the one WE added. A SAVED key, kept by storage.js's effect whitelist (#1209):
       it was `_iq`, and snap(), save and clone all strip a leading underscore, so after any undo, redo, duplicate or
       reload the menu offered Sharpen again and a second press stacked a second Unsharp Mask. */
    inst.iq = 1;
    layer.effects.push(inst);
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.inspector) FM.inspector.refresh();
    FM.requestRender(); if (FM.history) FM.history.commit();
    if (FM.toast) {
      /* The honest sentence. It names the real ratio, and it says what this is NOT — because "improve
       * quality" invites exactly the expectation the web cannot meet, and being told up front beats
       * discovering it on a clip you were counting on. */
      const msg = stretch > 1.05
        ? 'Sharpened for a ' + (Math.round(stretch * 10) / 10) + '× stretch (' + sw + '×' + sh + ' into ' + P.width + '×' + P.height + '). This sharpens the detail that is there. It cannot add detail the file never had.'
        : 'This clip is already at or above the canvas resolution (' + sw + '×' + sh + '), so there is nothing to recover. Light sharpening added anyway. Undo if it looks worse.';
      FM.toast(msg, 5200);
    }
    return { applied: true, stretch: stretch, params: inst.params };
  };

  FM.layerMenuItems = function (layer) {
    // DECLARED FIRST, and it must stay that way. It used to be declared 36 lines further down beside
    // the grouping entries, and a const read before its declaration throws ReferenceError — which
    // killed the WHOLE menu: nothing on right-click, nothing from ⋯ with a layer selected. (Ezra:
    // "the three dots don't work when a layer selected.") The Duplicate labels that first exposed
    // that are gone as of v5.91, but the grouping entries below still read it, so the hazard is real.
    const selCount = FM.selectionIds ? FM.selectionIds().length : 0;
    /* v5.91. Ezra circled the first six entries and said "Remove the circled options in this menu":
       Duplicate, Duplicate in place, Copy, Paste Style…, Split at playhead, Move to playhead.
       Every one of them already has a door somewhere the hand actually is — ⧉ in the top bar carries
       Duplicate / Copy / Paste Style (js/app.js ~2486, and it is the surface [the reference app] uses for them), and
       Split sits beside the playhead in the transport row where it was moved deliberately in v5.x.
       This menu had become the place where a second copy of everything accumulated, which is the same
       complaint as queue 35 about the project ⋯ menu. The ACTIONS are untouched — FM.duplicateSelection,
       FM.copySelection, FM.openPasteStyle, FM.splitLayer and FM.moveLayerToPlayhead all still exist and
       are still called from their real homes and from the keyboard — only this duplicate listing goes.
       `selCount` is no longer read here; it stays declared because the grouping entries below use it,
       and the comment above it records why its POSITION is load-bearing. */
    /* #1384 (7): EVERY ENTRY OF THIS MENU IN TITLE CASE. His words: "layer ⋯ menu mixed case". Most of it already was (Flip
       Horizontally, Create Clipping Mask, Media Info); the entries that read as a sentence (Reset transform, Save selection as
       element…, Ask & edit…, Layer colour tag and the rest) now read the same way: each word a capital, and a short joining word
       (to, as, at) small after the first. The suite reads every entry for it. */
    const items = [], lk = !!layer.locked;   // greyed below: whatever would change it (one lock rule, above)
    // cross-layer keyframe paste: the keyframe menu needs an existing diamond to long-press, so a
    // layer with NO keyframes had no touch path — this gives every platform the same entry
    if (FM.kfClipboard && FM.kfClipboard.length && FM.pasteKfAtPlayhead) items.push({ label: 'Paste Keyframes at Playhead', disabled: lk, action: () => FM.pasteKfAtPlayhead() });
    /* #1249, HIS WORDS (10 Nov): "in the three dot menu, you have a button for replace media, get rid of that. And then also
       there's a button sharpen for upscale. Which we don't need that as well, because sharpen is an effect… the onion skin
       thing in the three dot menu is not necessary as well, because we have that in the three dot the view options menu…
       Just let's clear up the three dot menu when you have a layer selected a little bit, just so it's a bit more consistent."
       So three entries left this menu, each to the home he named:
         · Replace media…        → the Colouring & Media section (js/inspector.js), "the section where you go to replace media"
         · Sharpen for upscaling → the Sharpen and Unsharp Mask effects in Effects (FM.improveQuality stays, with no door)
         · Onion skin            → the View options rail (#vb-onion). Queue 122 had moved it HERE from there; his newer
                                    words put it back, and he knows it as a view option.
       What stays is about the layer itself: Lock, Reset transform, Reverse and Reset speed, then grouping and saves. */
    items.push(...[
      { label: layer.locked ? 'Unlock' : 'Lock', action: () => FM.setLocked(layer, !layer.locked) },   // one rebuild — layersPanel.refresh() IS rebuild() (see FM.layersPanel)
      /* #1387 (1, 2): greyed and refused on a locked layer; it puts back the whole transform (Stretch's own X and Y scales and a
         flip too) and leaves opacity alone, which has its own card. */
      { label: 'Reset Transform', pic: true, disabled: lk, action: () => {
        if (FM.lockedNo(layer)) return;
        const tr = Object.assign(layer.transform, FM.newPlace(layer)); tr.rotation = 0;
        if (tr.scaleX != null) tr.scaleX = 1;
        if (tr.scaleY != null) tr.scaleY = 1;
        // #1387 (2), its review: depth, tilt, skew and the anchor go back too (the inspector's own defaults), only where the layer has them
        for (const [k, v] of [['z', 0], ['rotationX', 0], ['rotationY', 0], ['skewX', 0], ['skewY', 0], ['anchorX', 0.5], ['anchorY', 0.5]]) if (tr[k] != null) tr[k] = v;
        if (layer.flipH) layer.flipH = false;
        if (layer.flipV) layer.flipV = false;
        FM.requestRender(); if (FM.inspector) FM.inspector.refresh(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.history) FM.history.commit(); } },
    ].filter(it => !it.pic || !(FM.soundOnly && FM.soundOnly(layer))));   // #1380 (1): a sound has no place or size to put back, and the opacity of 1 it wrote brought back the hidden picture of one made by Extract Audio
    if (layer.type === 'video') {
      items.push({ label: layer.reversed ? 'Un-reverse' : 'Reverse', disabled: lk, action: async () => {
        layer.reversed = !layer.reversed;
        /* ⚠️ ITS OWN STEP BEFORE THE LONG FRAME BUILD (#1211), as the Speed panel's checkbox and swapInMedia commit.
           The commit used to come AFTER the await, so an Undo pressed while "Preparing frames… N%" was up found no Reverse on
           the stack and took back his previous, unrelated edit instead — and anything he did during the build was merged
           into the same step as the Reverse. */
        if (FM.history) FM.history.commit();   // the Reverse, before the build
        if (layer.reversed) { if (FM.ensureReverseCache) await FM.ensureReverseCache(layer); } else if (FM.maybeClearCache) FM.maybeClearCache(layer);
        if (FM.layerById(FM.scene, layer.id) !== layer) return;   // an undo replaced it meanwhile: restore has already redrawn
        FM.timeline.rebuild(); FM.requestRender(); FM.seekVideosToTime();
        if (FM.reconcileAudio) FM.reconcileAudio();   // same reason as the Speed panel's checkbox — see there
      } });
      if (FM.isAnimated(layer.speed) || Math.abs((layer.speed || 1) - 1) > 1e-3) {   // ramped speed is an object — offer reset for it too
        items.push({ label: 'Reset Speed (1×)', disabled: lk, action: () => {
          /* THE ONE-TAP WAY BACK MUST DO WHAT THE SLIDER DOES (queue 690, fourth hunt). This set speed 1 and the new
             length and nothing else — older than queue 68 and missed when #68 taught the Speed slider and the two
             speed-to-playhead buttons to carry the animation with the clip ("changing all the key frames
             automatically to slow or speed with the layer instead of manually doing it"). So a 2x clip with an
             ordinary fade in and out doubled in length and kept its keyframes where they were: the fade-out ended
             halfway through and the clip was invisible for its whole second half. Now the same three steps as the
             slider (js/inspector.js, the Speed % row): clamp to the source that is really left, scale the
             keyframes by the durations that actually resulted, and refit any group around it (queue 626).
             speedAt, not `|| 1` (queue 451): a malformed prop is an object and the span would be NaN. */
          FM.resetClipSpeed(layer);   // #1200: those steps, moved to js/inspector.js beside the slider's, so the Speed card's own reset takes them too
          FM.seekVideosToTime(); FM.timeline.rebuild(); FM.requestRender(); if (FM.inspector) FM.inspector.refresh();
          if (FM.history) FM.history.commit();
        } });
      }
    }
    // (Save audio as WAV / Remove vocals moved into the Volume section — discoverable there, and the
    //  ⋯ menu path was easy to miss on PC.)
    // grouping + reusable saves (selCount is declared at the top of this function)
    items.push({ sep: true });
    if (layer.type === 'group') {
      items.push({ label: 'Edit Group', disabled: lk, action: () => FM.enterGroup(layer.id) });
      items.push({ label: layer.maskGroup ? 'Masking: ON. Make Normal Group' : 'Use as Masking Group', disabled: lk, action: () => { layer.maskGroup = !layer.maskGroup; FM.requestRender(); if (FM.inspector) FM.inspector.refresh(); if (FM.history) FM.history.commit(); } });
      items.push({ label: 'Ungroup', disabled: lk, action: () => FM.ungroup(layer.id) });
    }
    if (selCount >= 2) {
      items.push({ label: 'Group Selection', action: () => FM.groupSelection() });
      items.push({ label: 'Masking Group', action: () => FM.groupSelection({ mask: true }) });
    }
    /* NO PRESET SAVE IN THIS MENU (queue 994, closing #406 clause 1). This menu used to carry "Save whole
       look as preset…" — the fill, outline, shadow, blend, colour grade, corner radius AND the transform's
       animation, as well as the effects (the label was queue 182's, corrected at 406). His words, 19 Aug:
       *"Get rid of saving presets from this menu … if you realise we just have two buttons for the same
       thing just get rid of the one isn't just saving as effects"*, and on 1 Sep, via #454: *"Actually u are
       right to keep both options to save effect presets and full layer preseets i change my mind"*.
       So BOTH KINDS stay, and each keeps ONE door, on the card that lists what it makes:
         · the whole look + animations — the layer's Presets card → "Save look + animations…"
         · the effects only            — the layer's Presets card → "Save effects only as preset"
                                         (the same button also sits under the Effects stack, beside Copy
                                         and Paste — he circled that one at queue 583, so it stays)
         · ONE effect's settings       — an effect row's ⋯ (a third, smaller kind)
       This row and the ⧉ menu's "Save look as preset" were both extra doors to FM.savePresetPrompt — the
       exact function the Presets card button calls — so both went. Nothing is lost: the card is one tap
       from any layer that can use a look preset (camera and audio-only layers have no Presets card, and a
       look saved from one could not be applied to one either). */
    /* ✎ DRAW MORE, REACHABLE WITHOUT ENTERING POINT EDITING (queue 552). His words: *"being able to
     * continue the drawing INSTEAD OF the current edit points system"* — and the button that does it
     * was put INSIDE that system. It lives in the Edit Points panel (js/inspector.js), and opening that
     * panel auto-starts point editing and throws an overlay over the canvas, so the one route back into
     * a drawing is behind the exact thing he asked to be free of.
     * The panel keeps it — this is a second door, not a move. Open paths only, same condition as the
     * panel's, because trimming or extending a CLOSED path is not what "draw more" means. */
    if (layer.type === 'shape' && layer.shape === 'path' && !layer.closed && FM.startDraw) {
      items.push({ label: '✎  Draw More', disabled: lk, action: () => FM.startDraw('freehand', { layerId: layer.id }) });
    }
    items.push({ label: 'Save Selection as Element…', action: () => FM.saveElementPrompt && FM.saveElementPrompt() });
    // the layer extras (Flip/Fit/Clipping Mask/Outline/Extract Audio/Media Info/colour tag) used to
    // live ONLY in the desktop top-bar ⋯ — merged here so every surface shows one identical menu
    if (FM.layerMoreItems) { items.push({ sep: true }); FM.layerMoreItems(layer).forEach(it => items.push(it)); }
    /* NO Delete here (queue 221). His words, with a screenshot of this menu: "Get rid of the delete
       button in this menu." The bin icon sits in the top bar two inches away, so this was a second door
       to the most destructive action in the app — at the END of a long scrolling list, under the colour
       swatches, where a mis-tap lands. Nothing else in this menu is irreversible; that is the point. */
    return items;
  };

  // Save the selected layer's LOOK + ANIMATIONS as a reusable preset (see inspector.js FM.layerPresets).
  FM.savePresetPrompt = function (layer) {
    layer = layer || FM.selectedLayer(FM.scene);
    if (!layer) { if (FM.toast) FM.toast('Select a layer first'); return; }
    const name = prompt('Preset name:', layer.name + ' look');
    if (!name || !name.trim()) return;
    if (FM.layerPresets.save(name.trim(), layer) && FM.toast) FM.toast('Preset saved');
  };
  // Save the current selection as a reusable ELEMENT (insertable from Add → Object/Element).
  FM.saveElementPrompt = async function () {
    /* bughunt8 #1 (#1091's doors): SAVE AS ELEMENT ASKS THE EXPORT GATE'S QUESTION TOO. An element pack carries every selected clip's
       file (storage.js packLayers), lives under its own elem: key that Leave never touches, and Elements → Export file writes it out,
       so a watch-only copy could be walked away as an element. The ⧉ menu's Save as element…, the layer ⋯ menu's (and its right-click
       twin's) Save selection as element… and the Elements browser's empty-state button all come here: refused with the export notice
       before anything is asked or packed. FM.elements.save refuses on its own as well, for any caller this misses. */
    if (exportTurnedOff()) return sayExportTurnedOff();
    const ids = FM.selectionIds();
    const layers = FM.scene.layers.filter(l => ids.includes(l.id));
    if (!layers.length) { if (FM.toast) FM.toast('Select the layers to save first'); return; }
    const name = prompt('Element name:', layers.length === 1 ? layers[0].name : layers.length + ' layers');
    if (!name || !name.trim()) return;
    const ok = await FM.elements.save(name.trim(), layers);
    if (FM.toast) FM.toast(ok ? 'Element saved' : 'Could not save element');
  };

  /* ---------- layers live in the timeline now; this is a thin alias ---------- */
  FM.layersPanel = { refresh() { if (FM.timeline) FM.timeline.rebuild(); } };
  // (the old index-based FM.reorderLayer is gone — FM.moveLayers below is the one reorder entry
  // point: id-based, group-aware, no-op-guarded, used by the ≡ drag and the multi-select bar)

  // Alignment snap targets for one axis, shared by canvas dragging AND the Move & Transform scrubbers:
  // the composition centre + both edges, PLUS every value this layer already holds at its OTHER
  // keyframes — so you can re-align it to a position it was at earlier. De-duped.
  FM.alignTargets = function (layer, axis) {
    const P = FM.scene.project;
    const out = axis === 'x' ? [P.width / 2, 0, P.width] : [P.height / 2, 0, P.height];
    const p = layer && layer.transform && layer.transform[axis];
    if (p && p.kf) p.kf.forEach(k => { if (out.indexOf(k.v) < 0) out.push(k.v); });
    return out;
  };
  // Snap a value to the nearest align target within `thr` (project px). Returns {v,hit,target}.
  FM.snapAxis = function (layer, axis, v, thr) {
    const targets = FM.alignTargets(layer, axis);
    let best = null, bd = (thr == null ? 8 : thr);
    for (let i = 0; i < targets.length; i++) { const d = Math.abs(v - targets[i]); if (d <= bd) { bd = d; best = targets[i]; } }
    return best == null ? { v: v, hit: false } : { v: best, hit: true, target: best };
  };

  // Move one OR several layers (by id) so they sit, as a contiguous block in their existing top-to-
  // bottom order, immediately BEFORE beforeId (or at the very bottom when beforeId is null). Used by
  // the timeline reorder drag — handles single- and multi-layer drags through one path.
  FM.moveLayers = function (ids, beforeId) {
    const arr = FM.scene.layers;
    // A missing list is not an empty one — `null.forEach` throws, and this is a public entry point with
    // two callers today and no reason to think there will not be a third (bug hunt, 21 Aug: swept over
    // all 441 subset×target combinations, every one correct; this was the only input that threw, and it
    // is not reachable from either caller — both pass a real array).
    if (!Array.isArray(ids) || !ids.length) return;
    const set = {}; ids.forEach(id => { set[id] = 1; });
    const moving = arr.filter(l => set[l.id]);          // preserves current order
    if (!moving.length) return;
    let rest = arr.filter(l => !set[l.id]);
    // if the drop target is itself a moving layer, slide down to the next layer that's staying put
    let at = rest.length;
    if (beforeId && !set[beforeId]) { const i = rest.findIndex(l => l.id === beforeId); if (i >= 0) at = i; }
    else if (beforeId && set[beforeId]) {
      const origIdx = arr.findIndex(l => l.id === beforeId);
      for (let j = origIdx; j < arr.length; j++) { if (!set[arr[j].id]) { const i = rest.findIndex(l => l.id === arr[j].id); if (i >= 0) { at = i; } break; } }
    }
    const result = rest.slice(0, at).concat(moving, rest.slice(at));
    if (result.length !== arr.length) return;           // safety: never drop/duplicate a layer
    if (result.every((l, i) => l === arr[i])) return;   // dropped back where it was → no-op, no undo entry
    arr.length = 0; Array.prototype.push.apply(arr, result);
    refreshAll();
    if (FM.history) FM.history.commit();
  };

  /* ---------- import ---------- */
  // What KIND of media is this? file.type is not trustworthy on a phone: picking a song out of the
  // iOS/Android Files app very often hands back an EMPTY type (.m4a, .flac, .opus and friends), and
  // the old three-way startsWith() chain then matched nothing and dropped the file on the floor with
  // no error — "import audio does nothing". Fall back to the extension, the same way the drop handler
  // (FM.loadDropped, ~line 1542) and the font importer already do.
  const RE_VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|3gp|ogv)$/i;
  const RE_AUDIO = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|aif|aiff|caf|wma|amr|mp4a)$/i;
  const RE_IMAGE = /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif|svg|tiff?)$/i;
  function mediaKind(file) {
    const t = (file.type || '').toLowerCase(), n = file.name || '';
    if (t.startsWith('video')) return 'video';
    if (t.startsWith('image')) return 'image';
    if (t.startsWith('audio')) return 'audio';
    if (RE_VIDEO.test(n)) return 'video';
    if (RE_AUDIO.test(n)) return 'audio';
    if (RE_IMAGE.test(n)) return 'image';
    return '';
  }
  FM.mediaKind = mediaKind;

  /* TAKE THE SOUND OUT OF A VIDEO (queue 448). Ezra: "When you press import audio then choose from
   * camera role it should auto extract the audio from the video and make it like an audio layer."
   * Nothing new is needed to do it: FM.decodeAudio already turns any file the browser can read into an
   * AudioBuffer, FM.audioBufferToWav already writes one back out as a File (js/audio-tools.js does this
   * exact round trip for "remove vocals"), and addMediaLayer takes it from there. So it is
   * decode → WAV → import, with no new dependency.
   *
   * THREE HONEST FAILURES rather than one silent one, because each is a different thing to tell him:
   *   · the clip has NO audio track — adding a silent layer would look like the feature working;
   *   · the browser cannot decode that audio — #215's lesson, say which file and why;
   *   · the decode threw part-way.
   * In every case the video is imported AS A VIDEO instead, which is the nearest useful thing to what
   * he asked for and better than an import that does nothing.
   * ⚠️ WAV is uncompressed — roughly 10MB a minute in IndexedDB. Named in queue 448 against #430's
   * storage work; if that turns out to matter, FM.exporter.encodeM4A (v10.72) is now a real alternative. */
  /* ⚠️ queue 834 (u9): A CEILING, because this decodes the WHOLE track into memory at the device rate and
     then makes a WAV of it — roughly 10MB a minute of PCM, doubled while the WAV is built. Picking a long
     video from the camera roll under Add ▸ Audio (which accepts video on purpose, queue 448 — "choose from
     camera roll") therefore asked a phone for a gigabyte or more: best case a minute-long freeze with no
     progress, worst case the tab dies and the import is lost. The same ceiling the waveform and the vocal
     paths already use (WAVE_MAX_BYTES in js/media.js), read from there rather than copied, so there is one
     number. Over it, refuse honestly and say why instead of trying and dying. */
  const AUDIO_IMPORT_MAX = (FM.media && FM.media.WAVE_MAX_BYTES) || 300 * 1024 * 1024;
  async function audioFromVideo(file) {
    if (file && file.size > AUDIO_IMPORT_MAX && (!FM.soundTooBig || await FM.soundTooBig(file))) {   // #1087: a big video whose sound can be read by itself is fine
      if (FM.toast) FM.toast('That video is too big to pull the sound out of on this device. Add it as a clip and mute the picture instead', 3200);
      return null;
    }
    let buf = null;
    try { buf = await FM.decodeAudio(file); }
    catch (e) { console.warn('[import] could not decode the audio of ' + file.name, e); buf = null; }
    if (!buf || !buf.length) return null;
    const base = String(file.name || 'clip').replace(/\.[^.]+$/, '');
    return new File([FM.audioBufferToWav(buf)], base + ' (audio).wav', { type: 'audio/wav' });
  }

  // Seams for the suite (queue 448): the import decision and the extraction itself. Without them the
  // only way to test this is a real file picker, which no test can drive.
  FM._handleFiles = function (files, opts) { return handleFiles(files, opts); };
  FM.importFiles = function (files, opts) { return handleFiles(files, opts); };   // Simple mode P1: the + on Simple's clip row (opts.at)
  FM._audioFromVideo = function (file) { return audioFromVideo(file); };

  /* ═══ A SLOW ADD LANDS IN THE PROJECT IT WAS STARTED IN, OR NOWHERE (queue 690, hunt 5) ════════════════
   * Every add below awaits a loader first, and a loader can take seconds: a song is decoded end to end for its
   * true length (js/media.js), a GIF frame by frame, and Add ▸ Audio takes the sound out of a whole video. The
   * add then went into whatever project was open BY THEN — so a song picked in one project, with him gone
   * back Home and into another while the phone read it, landed in the other one, which he never added it to,
   * and the project he picked it in never got it. Add ▸ Media tiles already refuse exactly this (915.5B: "a
   * reused clip never lands in a project he did not tap in"); the picker, the drop and Remove vocals did not.
   * The project is taken when the work STARTS and asked again when it is done; left → the file is let go
   * (its decoded element and blob URL, which nothing else will ever free) and he is told, in 915.5B's words. */
  FM.stillIn = function (pid) { return !(FM.storage && FM.storage.openProjectId) || FM.storage.openProjectId() === pid; };
  FM.startedIn = function () { return FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null; };
  FM.letGoMedia = function (rec) { if (rec && FM._releaseMediaRecord) { try { FM._releaseMediaRecord(rec); } catch (e) {} } };

  async function handleFiles(files, opts) {
    // Consumed here, once, for THIS batch — see audioImport in js/addmenu.js.
    const wantAudio = !!FM._wantAudioOnly; FM._wantAudioOnly = false;
    /* 1176 leftover (bughunt6 #14's first gap): FROM THE PICK TO THE ADD, A NEW BUILD WAITS. The loaders below take seconds (a
       song is decoded end to end, a GIF frame by frame, Add ▸ Audio takes the sound out of a whole video) and nothing showed
       busy, so a build landing then reloaded the app and the files he had picked never arrived. FM._importing counts the
       batches still opening, and index.html's fmSwBusy reads it; once a clip is in the scene, the hold's own awaited save
       covers its file (fmSwTry saves first whenever the clips changed). The try is not re-indented, so the lines it wraps
       keep their history. */
    FM._importing = (FM._importing || 0) + 1;
    try {
    const pickedIn = FM.startedIn(), notAdded = [];   // queue 690 (hunt 5): see FM.stillIn above
    /* 1043: SEVERAL FILES PICKED OR DROPPED TOGETHER ARE ONE UNDO STEP. Each one used to land through addMediaLayer's own
       commit, so three photos picked at once took three Undos to take back (measured: the stack grew by 3). With more than
       one file, each is OPENED in turn below as before, but held in `later` until the batch is read, and then they all land
       together, muted, under one commit. Nothing of the batch is in the scene while the rest are opening, so an edit he
       makes meanwhile stays a step of its own, and an Undo he presses meanwhile cannot strand a clip no snapshot holds.
       One file is never held: it lands the moment it is open, with its own commit, exactly as before.
       Held files show nothing until the last one is open (several songs are seconds each), so a batch still opening after
       600 ms says so, once; a quick pair of photos lands before the timer and says nothing. Cleared at the drain. */
    let later = files.length > 1 ? [] : null;
    const slow = (later && FM.toast) ? setTimeout(function () { FM.toast('Opening ' + files.length + ' files…', 2400); }, 600) : 0;
    /* SIMPLE MODE P1 (DESIGN.md §15.1, §5.2 import stacks). Every layer of one pick carries `pick: {b, i}`, so the Simple
       view can tell "four clips picked together" from a stacked take. With `opts.at` (Simple's +) the files are laid END
       TO END from there, each at the end of the one before; without it nothing about placement changes. */
    const pickB = 'pk' + Date.now().toString(36).slice(-6) + Math.floor(Math.random() * 1296).toString(36);
    let pickI = 0, at = (opts && typeof opts.at === 'number' && isFinite(opts.at)) ? Math.max(0, opts.at) : null;
    const add = function (rec, file, said) {
      if (later) { later.push([rec, file, said]); return false; }   // 1043: lands with the rest of its batch, after the loop
      /* #1080: A SONG PICKED WITH THE PLAYHEAD AT THE END STARTS AT THE START. Butting onto the end is right for a clip, which comes next. A song is laid UNDER the work, and
         someone who had just watched their video to the end got the song after it, playing over nothing. Half a frame, so a playhead the last frame left there counts. Only
         with no place given (Simple's + gives one), and the playhead moves rather than the placement changing: the import follows the clip there anyway. */
      if (at == null && rec.kind === 'video' && !(rec.width > 0 && rec.height > 0) && FM.scene.layers.length && FM.time >= (FM.scene.project.duration || 0) - 0.5 / (FM.scene.project.fps || 30)) FM.time = 0;
      if (!FM.stillIn(pickedIn)) { FM.letGoMedia(rec); notAdded.push(file); return false; }
      const got = FM.addMediaLayer(rec, { at: at, pick: files.length > 1 ? { b: pickB, i: pickI++ } : null });
      if (at != null && got) at = got.start + got.duration;
      if (said) said();   // 1043: what is said about a file is said once it is in, not while it waits for its batch
      return true;
    };
    for (const file of files) {
      if (!FM.stillIn(pickedIn)) { notAdded.push(file); continue; }   // the rest of the batch was picked for that project too
      try {
        const kind = mediaKind(file);
        if (wantAudio && kind === 'video') {
          if (FM.loadingDot) FM.loadingDot.check();
          if (FM.toast) FM.toast('Taking the audio out of “' + (file.name || 'that clip') + '”…', 2200);
          const wav = await audioFromVideo(file);
          if (!FM.stillIn(pickedIn)) { notAdded.push(file); continue; }
          if (wav) {
            add(await FM.loadVideoFile(wav), file, function () { if (FM.toast) FM.toast('Added the audio from “' + (file.name || 'that clip') + '”'); });
          } else {
            // Say what happened and still do the useful thing, rather than importing nothing.
            if (FM.toast) FM.toast('No sound could be read from “' + (file.name || 'that clip') + '”. Added it as a video instead', 5200);
            add(await FM.loadVideoFile(file), file);
          }
          continue;
        }
        if (kind === 'video') add(await FM.loadVideoFile(file), file);
        else if (kind === 'image') add(await FM.loadImageFile(file), file);
        // Audio rides the pictureless-video path: a <video> element plays mp3/m4a/wav fine, and a
        // 0×0-picture clip already gets the waveform lane, live mix, keyframed volume and export mix.
        else if (kind === 'audio') add(await FM.loadVideoFile(file), file);
        // Never fail silently: an unusable file used to vanish without a word, which reads as the
        // importer being broken rather than the file being unsupported.
        else alert('Can’t use “' + file.name + '”. FreeMotion takes video, images and audio.');
      } catch (e) { FM.reportError('importing “' + (file && file.name || 'a file') + '”', e, 'FreeMotion could not open “' + (file && file.name || 'that file') + '”.\n\nIf it plays elsewhere on this device it is usually the format. Try exporting it as MP4 (video) or WAV/M4A (audio) and importing that.'); }
    }
    /* 1043: the batch lands here, in the order it was picked, as ONE step — see `later` above. Muted around the adds and
       unmuted in a finally, so a throw cannot leave history (and autosave with it) off; one commit, only if something landed. */
    if (later) {
      clearTimeout(slow);
      const batch = later, H = FM.history;
      let landed = false;
      later = null;
      /* What is still pending lands as its own step first, the way history.undo() does it: a debounced camera zoom, or
         words typed in the open text editor (an add moves the selection, which closes the editor, and its commit would
         be muted here), so one Undo of the batch never takes his words back with the photos. */
      if (FM.flushPendingCommit) FM.flushPendingCommit();
      if (FM.textEdit && FM.textEdit.flush) FM.textEdit.flush();
      if (H && H.mute) H.mute();
      try {
        for (const job of batch) {
          try {
            if (add(job[0], job[1], job[2])) {
              landed = true;
              /* A video held while the rest of its batch opened may have had its decoder refuse it meanwhile, and its
                 error fired with nobody listening: loadVideoFile's own listener is spent once metadata settles, and
                 wireVideoRepaint's (queue 129) is attached only by the add above. The element keeps the error, so it
                 is raised again now that the listener is there, which also clears the decode timer the add started.
                 A record let go by a project switch is never added, so it is never wired and never says anything. */
              const el = job[0] && job[0].el;
              if (el && el.error && el.dispatchEvent) el.dispatchEvent(new Event('error'));
            }
          } catch (e) { FM.reportError('importing “' + (job[1] && job[1].name || 'a file') + '”', e, 'FreeMotion could not open “' + (job[1] && job[1].name || 'that file') + '”.\n\nIf it plays elsewhere on this device it is usually the format. Try exporting it as MP4 (video) or WAV/M4A (audio) and importing that.'); }
        }
      } finally { if (H && H.unmute) H.unmute(); }
      if (landed && H && H.commit) H.commit();
    }
    if (notAdded.length && FM.toast) {
      FM.toast(notAdded.length === 1
        ? 'Not added. You switched projects while “' + (notAdded[0] && notAdded[0].name || 'that file') + '” was opening'
        : 'Not added. You switched projects while ' + notAdded.length + ' files were opening', 5000);
    }
    } finally { FM._importing = Math.max(0, (FM._importing || 1) - 1); }
  }

  /* ---------- export ---------- */
  // The export settings are yours, not the project's (Ezra: "make it so whatever quality settings you
  // last used are remembered for when you make a new project"). They lived only in the DOM, so they
  // survived reopening the dialog and nothing else — a new project, a reload or a second device put
  // you back on the defaults and you re-picked 4K and 60fps every time.
  //
  // RESOLUTION is stored as the target SHORT SIDE, not as the scale factor the exporter uses: the
  // scale only means anything relative to one project's size, so 0.5 remembered from a 4K project
  // would silently mean 540p in a 1080p one. The short side survives the change of comp.
  const EXP_PREFS = 'fm.exportPrefs';
  /* PREFS SCHEMA 2 (queue 173). Ezra: "Quality should default on high."
   * Changing the <option selected> alone would have been a fix that only worked on a device that had
   * never exported: since queue 121 the quality IS remembered, so his own browser would have restored
   * the Medium it saved months ago and he would have reported the same thing again. So prefs written
   * before this change drop their remembered quality exactly once, which lets the new default win, and
   * the next save stamps v:2 so a quality chosen from here on is kept. */
  const EXP_PREFS_V = 2;
  function expPrefsRead() {
    let p; try { p = JSON.parse(localStorage.getItem(EXP_PREFS)) || {}; } catch (e) { return {}; }
    if (p.v !== EXP_PREFS_V) delete p.quality;
    return p;
  }
  /* WHAT EXPORT REMEMBERS, AND WHAT IT INHERITS (queue 121).
   * Ezra: "the settings menu and export menu should replicate each other, so if I change a setting in
   * the cog it should go to the export section as that" — and then the half that decides the design:
   * "But if you change a setting in the export menu it shouldn't change the cog menu."
   * So the cog is the SOURCE OF TRUTH and export inherits from it. A naive two-way binding is exactly
   * what he ruled out — but so is what this used to do, which was subtler and had the same effect:
   * export REMEMBERED its frame rate and resolution and restored them on the next open, so a choice
   * made once outranked the cog forever. Set the project to 48fps in Canvas settings and the dialog
   * still opened on the 60 you picked last week. The cog was not the source of truth; the memory was.
   * The split is by OWNERSHIP, which also keeps the earlier "remember my export quality" request
   * intact:
   *   · fps and resolution are the COG's — they inherit every time, and an export-time change is a
   *     one-off for that export;
   *   · format and quality belong to nothing else, so they are remembered as before. */
  function expPrefsSave() {
    const g = id => document.getElementById(id);
    try {
      localStorage.setItem(EXP_PREFS, JSON.stringify({
        v: EXP_PREFS_V,
        format: (g('exp-format') || {}).value || 'mp4',
        quality: (g('exp-quality') || {}).value || '',
      }));
    } catch (e) {}
  }
  FM._expPrefsSave = expPrefsSave;   // the suite writes the memory directly, to prove it is not consulted for fps/res
  function expPrefsApply() {
    const p = expPrefsRead(), g = id => document.getElementById(id);
    const set = (id, v) => { const el = g(id); if (el && v != null && v !== '' && [].some.call(el.options, o => o.value === String(v))) el.value = String(v); };
    set('exp-format', p.format); set('exp-quality', p.quality);
    // Deliberately NOT restoring fps or resolution — see above. They come from the project every time.
  }
  /* THE REMINDER GATE (queue 139). Ezra: "so anytime you press export it'll give you a pop up first
   * showing the reminder."
   * It lives HERE rather than on the buttons because showExportDialog is the one funnel every export
   * route already goes through — the top-bar button, the phone bar, and home's ⋯ → Export video all
   * call it — so gating it once covers all of them and cannot drift when a fourth route appears.
   * It resolves immediately when nothing is ticked, so an ordinary export is not made slower by a
   * feature that has nothing to say. */
  /* THE EXPORT GATE'S QUESTION AND ITS NOTICE, in one place (bughunt7 #2). Export asks it, and so does every other door that would
     take a watch-only copy away: Copy (⌘C and the ⧉ menu's Copy selected, FM.copySelection: the clipboard carries every clip's
     file into a project of his own), Save audio as WAV (js/audio-tools.js FM.downloadLayerAudio) and, with the copy's own id,
     Save my version (js/collab-bridge.js saveVersion). True while a live session's role may not export, or the open copy is
     watch-only by its card (FM.collab.watchOnly, which reads the open project when given no id). */
  function exportTurnedOff() {
    const C = FM.collab;
    if (!C) return false;
    if (C.active && C.canExport && !C.canExport()) return true;
    /* bughunt8 #2: THIS TAB's project (FM.storage.openProjectId), not the shared fm.currentProject, which a second tab moves
       whenever it opens a project: read from that pointer, a watch-only copy here exported once another tab opened a project of
       their own, and his own project here was refused while a watch-only copy was open in another tab. */
    const pid = (FM.storage && FM.storage.openProjectId) ? FM.storage.openProjectId() : null;
    return !!(C.watchOnly && C.watchOnly(pid));
  }
  function sayExportTurnedOff() {
    if (!FM.ask) return Promise.resolve();
    return FM.ask({ title: 'Exporting is turned off', ok: 'OK', single: true,
      message: 'The owner of this project has turned off exporting for viewers and commenters. You can still watch it here. Ask them if you need a copy.' });
  }
  FM.exportTurnedOff = exportTurnedOff;
  FM.sayExportTurnedOff = sayExportTurnedOff;
  /* Simple mode 2.7 (SU1 #20, his "2A" 14 Oct): `sx` is Simple's one-tap Export — { fmSimple: true, scale, fps, quality, from, to }, built by
     js/simple-tools.js. It goes through every gate below (pause, the owner's export switch, the notepad, clips still arriving) and then
     straight to runExport with those fixed settings, never the dialog. Every other caller passes nothing, so Full's dialog is today's. */
  async function showExportDialog(sx) {
    const opener = document.activeElement;
    exportOpener = opener;
    /* STOP THE TRANSPORT FIRST (queue 247). Ezra: "when you open the export menu playback should pause."
     * Before the notepad confirm on purpose — that is itself a modal, so leaving the transport running
     * through it would keep the very thing he is complaining about, just behind one more sheet. And
     * before the dialog builds, because the resolution presets are read off the project while the
     * playhead may still be moving.
     * Guarded on FM.playing so it cannot disturb a paused transport or bump the play generation for
     * nothing — every FM.pause() invalidates an in-flight requestPlay (see the note at the top of this
     * file), and calling it unconditionally on a dialog open is exactly the kind of thing that causes a
     * later "I pressed play and nothing happened". */
    if (FM.playing) FM.pause();
    /* queue 921 S7 (D11, §16.1): the owner can turn exporting off for viewers and commenters. It is his
       request, honoured by this device — the Share panel tells him in so many words that it cannot stop a
       screen recording — and it is said, never silently ignored. One comparison with no session. */
    /* #1091: …and a WATCH-ONLY copy (FM.collab.watchOnly) stays unexportable with no session too — offline, reopened, or
       after the owner ended it — which is what makes “Viewer: can only watch” true. One read of the card when not live. */
    if (exportTurnedOff()) { await sayExportTurnedOff(); return; }
    if (FM.notepad && FM.notepad.confirmExport) {
      const go = await FM.notepad.confirmExport();
      if (!go) return;
    }
    /* queue 921 S4 (spec §15.8): in a live session, clips may still be arriving. Exporting now leaves
       them out of the video, so he is told how far along it is and given the two real answers — Wait,
       or Export anyway. Inert outside a session: `FM.collab.active` is false and this is one
       comparison. It sits AFTER the notepad confirm on purpose — a reminder he wrote for himself is a
       question about whether to export at all, and this is a question about what the export will
       contain. */
    if (FM.collab && FM.collab.active && FM.collab.media) {
      const ok = await FM.collab.media.exportGate();
      if (!ok) return;
    }
    if (sx && sx.fmSimple) return runExport(sx);   // Simple mode 2.7 (SU1 #20): Simple's one-tap Export passes the same gates, then skips the dialog
    return showExportDialogNow(opener);
  }
  function showExportDialogNow(opener) {
    /* #1255 (12 Dec): on a computer under the look this panel takes its width from the app at the right, as Ask & edit and the sound
       pads take theirs at the left. Both at once left the app running under this one by the other's width (560 px at 1440), so they
       are put away first, as their own close buttons put them away */
    if (document.body.classList.contains('n-aic-left') && FM.aiChat) FM.aiChat.hide();
    /* …and so does whichever browser stands at the left: the shapes, the effects, the audio effects. The sound pads go on a phone too: there they are a sheet
       over everything from the stage's foot down, this one with it, and Export opened out of sight under them. A phone's other sheets wait under this one and
       come back (export.css) */
    const left = document.body.classList.contains('fxb-b4r-open') ? [FM.elementsBrowser, FM.fxBrowser, FM.audioFxBrowser] : [];
    left.concat(FM.sfx).forEach(b => { if (b && b.close && (!b.isOpen || b.isOpen())) b.close(); });
    // Build resolution presets from THIS project's size. "p" = the shorter side (1080p portrait =
    // 1080 wide); value stays a SCALE factor so the exporter math is unchanged. Full first, then
    // each standard rung below the native short side (downscale only — no blurry upscales), each
    // labelled with its exact output pixels.
    const P = FM.scene.project, W = P.width, H = P.height, shortSide = Math.min(W, H);
    /* Queue 141: name the project's OWN frame rate on the "Same as project" option, and make it the
       selection whenever the project's rate is not one of the fixed rungs — which is the whole defect
       he reported ("if you made a custom fps or other things etc there's no way to export at that").
       Built here rather than in the markup for the same reason the resolution list is: it depends on
       the project. */
    const fpsSel = document.getElementById('exp-fps');
    if (fpsSel) {
      const pf = Math.round((P.fps || 30) * 100) / 100;
      const same = fpsSel.querySelector('option[value="project"]');
      if (same) same.textContent = 'Same as project: ' + pf + ' fps';
      /* RESET TO THE PROJECT ON EVERY OPEN (queue 121, fixed 22 Aug). This used to reset only when the
         project's rate was OFF the ladder — `if (!onLadder)` — which meant that for almost every real
         project (15/25/30/50/60/120 all being rungs) a rate picked once stayed selected for the rest of
         the session. Measured: project at 25, pick 60 for one export, change the project to 50 in the
         cog, reopen Export → it still read 60. That is the exact thing #121 asked for the opposite of —
         *"Settings ↔ Export should mirror ONE WAY"*, the cog being the source of truth — and the comment
         on expPrefsApply already claimed it ("They come from the project every time"). The prose was
         right and the code was not, same shape as the stray `selected` in #471 and the stale FPS mirror
         in #118. The "project" rung is labelled with the real rate, so it always reads correctly. */
      fpsSel.value = 'project';
      /* The Custom row (queue 141), wired exactly like the resolution's syncCustom below. Seeded from the
         project so it opens on something valid rather than empty, and the listener is guarded so repeated
         opens do not stack handlers. Not persisted: #121 makes the cog the source of truth, so a custom
         export rate is a one-off override for this render. */
      const fpsCf = document.getElementById('exp-custom-fps');
      const fpsNum = document.getElementById('exp-fps-num');
      /* bughunt6 #11: THIS PROJECT'S RATE, ON EVERY OPEN. The listener below is wired once a session, and it used to BE the
         first open's closure, so every later Exact fps… seeded the first project's rate; and once the box held a number
         nothing put it back, so a rate typed for one project followed him into the next. The box now starts from this
         project's rate on every open (a typed rate is a one-off for that export, as the note above says), and the one
         listener runs whichever open's closure is current. */
      if (fpsNum) fpsNum.value = pf;
      const syncCustomFps = () => {
        const on = fpsSel.value === 'custom';
        if (fpsCf) fpsCf.classList.toggle('hidden', !on);
        if (on && fpsNum && !fpsNum.value) fpsNum.value = pf;
      };
      fpsSel._syncCustomFps = syncCustomFps;
      if (!fpsSel._customWired) { fpsSel._customWired = 1; fpsSel.addEventListener('change', () => fpsSel._syncCustomFps()); }
      syncCustomFps();
    }
    const sel = document.getElementById('exp-res');
    if (sel) {
      /* NO CARRY-OVER OF THE PREVIOUS PICK (queue 121). See the fps note above — and this half was worse,
         because the value stored here is a SCALE, not a size. Measured: pick 720p on a 1080×1920 project
         (scale 0.667), resize the canvas to 2160×3840 in the cog, reopen Export → the same 0.667 re-applied
         and now read "1440p — 1440×2560". A resolution chosen for one project silently followed into a
         different one as a size he never picked. The list is rebuilt with "Same as project" first, so
         dropping the restore lands there naturally. */
      sel.innerHTML = '';
      const add = (val, label) => { const o = document.createElement('option'); o.value = val; o.textContent = label; sel.appendChild(o); };
      /* "SAME AS PROJECT", not "Full" (queue 172). Ezra: "Resolution should have a same as project
         option as well" — and it always did; this top rung IS the project's own size. The word was the
         problem. The frame-rate list right above it says "Same as project — 30 fps", so a list that
         answered the same question with a different word read as a list that did not answer it. */
      add(1, 'Same as project: ' + W + '×' + H);
      [2160, 1440, 1080, 720, 480, 360].forEach(t => {
        if (t < shortSide - 1) { const s = t / shortSide; add(s, t + 'p: ' + Math.round(W * s) + '×' + Math.round(H * s)); }
      });
      /* CUSTOM SIZE, last (queue 141). Ezra: "there's no way to do custom export ratios, or fps."
         Every rung above is a uniform SCALE of the project, so the list could only ever offer the
         project's own aspect. This one hands width and height to the exporter directly. */
      add('custom', 'Custom size…');
      // …and it opens on the project's own size, every time (queue 121).
      const cf = document.getElementById('exp-custom-field');
      const cw = document.getElementById('exp-cw'), ch = document.getElementById('exp-ch');
      /* bughunt6 #11: …and so it really does. The boxes start from THIS project's size on every open, and the listener
         (wired once a session) runs this open's closure, not the first one's: Exact size… on a 1920×1080 project after
         exporting a 1080×1920 one filled in 1080×1920, and a size typed once stayed in the boxes for every project after. */
      if (cw) cw.value = W;
      if (ch) ch.value = H;
      const syncCustom = () => {
        const on = sel.value === 'custom';
        if (cf) cf.classList.toggle('hidden', !on);
        // Seeded from the project, so a box he emptied opens on something valid rather than empty.
        if (on && cw && !cw.value) cw.value = W;
        if (on && ch && !ch.value) ch.value = H;
      };
      sel._syncCustom = syncCustom;
      if (!sel._customWired) { sel._customWired = 1; sel.addEventListener('change', () => sel._syncCustom()); }
      syncCustom();
    }
    // 'Selected clip only' and the solo checkbox need a selection — grey them out otherwise
    const selLayer = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
    const rangeSel = document.getElementById('exp-range');
    if (rangeSel) {
      const clipOpt = [].find.call(rangeSel.options, o => o.value === 'clip');
      if (clipOpt) clipOpt.disabled = !selLayer;
      if (!selLayer && rangeSel.value === 'clip') rangeSel.value = 'whole';
    }
    /* The layer picker (queue 174). It opens on "All layers" every time rather than remembering a
     * choice: soloing one layer is a deliberate, one-off thing to do to an export, and an export that
     * silently repeats last week's solo would produce a file with most of the project missing and no
     * clue why. Deliberately NOT in the remembered prefs for the same reason. */
    expSoloId = null;
    bindSoloBtn();   // the dialog's markup exists from the start, but bind lazily so this is the only entry point
    syncSoloBtn();
    expPrefsApply();   // after the resolution list is rebuilt for THIS project, so the match can land
    syncExportFormat();
    document.getElementById('export-dialog').classList.remove('hidden');
    /* POP OUT OF THE ⬆️ BUTTON (queue 548). It opened dead centre at 555,249 with no animation.
       After the class is removed, because popFrom measures the card and a hidden card has no size. */
    if (FM.popFrom) {
      if (FM._expPop) { FM._expPop(); FM._expPop = null; }
      const card = document.querySelector('#export-dialog .export-card');
      FM._expPop = FM.popFrom(card, document.getElementById('btn-export'));
    }
    checkExportAudioSupport();
    if (FM.exportCard) FM.exportCard.opened();   // queue 985: the card opens on what you'll get, its lists and More options shut
    FM.modalFocus(document.getElementById('export-dialog'), opener);
  }

  /* ═══ SAY THE EXPORT WILL BE SILENT BEFORE HE RENDERS IT, NOT AFTER (queue 215).
   *
   * His report is *"I just exported and got no audio even tho the video had audio."* v7.91 found the
   * cause and made it speak — the browser refusing to encode AAC — but it speaks DURING the export,
   * after he has already waited out a render. The entry itself records the crucial property: **AAC
   * support belongs to the BROWSER, not to the project or the settings.** So it is knowable the
   * moment the dialog opens, before he has committed anything to it.
   *
   * A block in the card rather than a toast, deliberately: a toast about a render he has not started
   * yet would be gone by the time he pressed Export.
   *
   * TWO CONDITIONS, and the second is what stops this being noise: the browser must actually refuse
   * AAC, AND the project must actually have sound to lose. Warning "this will be silent" on a project
   * with no audio in it is a false alarm on every silent animation he ever exports. */
  let _aacOK = null;
  FM.canEncodeAAC = async function () {
    if (_aacOK !== null) return _aacOK;
    if (typeof AudioEncoder === 'undefined') { _aacOK = false; return false; }
    try {
      const s = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 });
      _aacOK = !!(s && s.supported);
    } catch (e) { _aacOK = false; }
    return _aacOK;
  };
  FM._resetAacProbe = function () { _aacOK = null; };

  /* Does this project have anything to lose? Audio rides the 'video' layer type (an mp3 becomes a
   * 0x0 'video' layer — see the compositor), so the test is "a layer with a media record that is not
   * silenced", not "a layer of type audio". */
  FM.projectHasAudio = function () {
    const ls = (FM.scene && FM.scene.layers) || [];
    return ls.some(l => {
      if (l.type !== 'video' || l.muted) return false;
      const m = FM.media && FM.media.get && FM.media.get(l.id);
      return !!m;
    });
  };

  /* WHICH FORMATS CAN ACTUALLY BE SILENCED BY A MISSING AAC ENCODER (queue 495). Only the two that
     encode AAC. WAV comes out of OfflineAudioContext as raw samples and needs no codec at all — which
     is the stated reason it is the first audio option — and GIF / PNG frames have no soundtrack to
     lose. The check used to run once when the dialog opened and never again, so picking WAV left the
     biggest, loudest thing in the dialog telling him the export would be silent, about the one option
     that cannot fail for want of a codec. */
  const AAC_FORMATS = { mp4: 1, audiom4a: 1 };
  let _audioWarnSeq = 0;
  async function checkExportAudioSupport() {
    const seq = ++_audioWarnSeq;
    const box = document.getElementById('exp-noaudio-warn');
    if (!box) return false;
    box.classList.add('hidden'); box.textContent = '';
    if (!FM.projectHasAudio()) return false;
    const fmt = (document.getElementById('exp-format') || {}).value || 'mp4';
    if (!AAC_FORMATS[fmt]) return false;
    if (await FM.canEncodeAAC()) return false;
    /* …and the answer above is awaited, so a fast switch from MP4 to WAV could otherwise let THIS
       call finish afterwards and put the warning back on a format it does not apply to. */
    if (seq !== _audioWarnSeq) return false;
    box.textContent = '';
    const b = document.createElement('b');
    b.textContent = 'This export will have no sound. ';
    box.appendChild(b);
    box.appendChild(document.createTextNode(
      'This browser cannot encode AAC audio. The picture will be fine. To keep the sound, open FreeMotion in Safari and export there.'));
    box.classList.remove('hidden');
    return true;
  }
  FM._checkExportAudioSupport = checkExportAudioSupport;
  /* WHICH layer the export should isolate — null means all of them (queue 174). Held here rather than
   * read off the selection, because the whole point of the change is that you can pick a layer without
   * first selecting it. The hidden #exp-solo-clip mirrors it so the export path below, and anything
   * else that reads that field, keeps one thing to look at. */
  let expSoloId = null, exportOpener = null;
  // Read by the suite: which layer the export will isolate, null for all of them. Exposed because the
  // solo itself happens deep inside run(), so without this the picker's EFFECT is untestable and only
  // its label gets guarded — which is how a control that looks right but does nothing ships.
  FM._exportSoloId = () => expSoloId;
  /* SETTER seam (queue 884). The getter alone could only ever confirm what the picker says, not
     drive the export that ignored it — and the bug WAS the export, not the picker. A test that
     cannot choose a layer cannot reach this fault at all, which is why it lived through every
     release until a hunt read the source. */
  FM._setExportSoloId = (id) => { expSoloId = id || null; if (typeof syncSoloBtn === 'function') { try { syncSoloBtn(); } catch (e) {} } };
  FM._runExport = () => runExport();   // suite seam: the real entry the Export button calls
  function syncSoloBtn() {
    const btn = document.getElementById('exp-solo-btn');
    const L = expSoloId ? FM.layerById(FM.scene, expSoloId) : null;
    if (!L) expSoloId = null;
    if (!btn) return;
    btn.textContent = L ? (L.name || L.type || 'Layer') : 'All layers';
    btn.classList.toggle('btn-accent', !!L);
    btn.title = L ? 'Exporting only "' + (L.name || L.type) + '". Press to change' : 'Export every layer. Press to isolate one';
    if (FM.exportCard) FM.exportCard.sync();   // queue 985: the card's amber "Only the … layer" and More options' "1 on"
  }
  function bindSoloBtn() {
    const btn = document.getElementById('exp-solo-btn');
    if (!btn || btn._bound) return;
    btn._bound = 1;
    btn.addEventListener('click', () => {
      if (!FM.contextMenu) return;
      const r = btn.getBoundingClientRect();
      const items = [{ label: 'All layers', action: () => { expSoloId = null; syncSoloBtn(); } }, { sep: true }];
      // Top-down, the order they read on the timeline, so the list matches what he is looking at.
      FM.scene.layers.slice().reverse().forEach(l => {
        items.push({ label: (l.name || l.type || 'Layer'), action: () => { expSoloId = l.id; syncSoloBtn(); } });
      });
      if (items.length <= 2) { if (FM.toast) FM.toast('This project has no layers to isolate', 1800); return; }
      FM.contextMenu.show(Math.max(8, r.right - 230), r.bottom + 6, items, { from: r, opener: btn });   // #1255 D1
    });
  }
  /* THE ONE PLACE THE EXPORT FRAME RATE IS DECIDED — and it is exposed on purpose (queue 141).
   * The suite must drive THIS, not a copy of it. The first test written for the Custom rung
   * reimplemented these three branches inside the test file, so deleting the custom branch from the app
   * left every assertion green: it was checking its own arithmetic, not the app's. A helper both sides
   * call is the only version of that test that can fail.
   *  · 'project' → the project's own rate, custom values included.
   *  · 'custom'  → whatever is typed, clamped to the same 1-120 the canvas dialog allows, falling back to
   *                the project's rate when the box is empty, zero or unreadable.
   *  · anything else → the rung's own value. */
  FM._exportFps = function () {
    const sel = document.getElementById('exp-fps');
    const raw = sel ? sel.value : 'project';
    const proj = (FM.scene && FM.scene.project && FM.scene.project.fps) || 30;
    if (raw === 'project') return proj;
    if (raw === 'custom') {
      const el = document.getElementById('exp-fps-num');
      const typed = Math.round(parseFloat(el && el.value));
      return Math.max(1, Math.min(120, typed || proj));
    }
    return parseFloat(raw) || 30;
  };

  function hideExportDialog() {
    if (FM._expPop) { FM._expPop(); FM._expPop = null; }   // or the card keeps `position: fixed` and the button stays lifted
    document.getElementById('export-dialog').classList.add('hidden');
    FM.modalFocus(document.getElementById('export-dialog'), null);
    FM._exportHome();
    if (FM.exportCard) FM.exportCard.closed();   // queue 985: its open list and More options fold away
  }
  /* The keyboard back on Export. The close gives it to the button that opened it; with the phone turned in between, that button is not on screen any more (the computer's layout has its own), so it goes to the
     one that is. Not while anything still covers the editor (one of Export's own, Home, Settings): the button is under it. */
  FM._exportHome = function () {
    if (['export-dialog', 'export-overlay', 'export-ready'].some(id => { const n = document.getElementById(id); return n && !n.classList.contains('hidden'); })) return;
    if (FM.overlayOwnsScreen && FM.overlayOwnsScreen()) return;
    const a = document.activeElement;
    if (a && a !== document.body && a.getClientRects().length) return;
    const b = ['btn-export', 'm-export'].map(id => document.getElementById(id)).filter(n => n && n.getClientRects().length && !n.closest('[inert]'))[0];
    if (b) b.focus({ preventScroll: true });
  };

  // Format picker → button label + transparent toggle + GIF note. MP4 can't carry alpha, so the
  // transparent checkbox is only available (and only shown) for GIF / PNG frames.
  function syncExportFormat() {
    const fmt = (document.getElementById('exp-format') || {}).value || 'mp4';
    const alphaOk = fmt === 'gif' || fmt === 'frames';
    const tField = document.getElementById('exp-transparent-field');
    const tCb = document.getElementById('exp-transparent');
    if (tField) tField.classList.toggle('hidden', !alphaOk);
    if (tCb) { tCb.disabled = !alphaOk; if (!alphaOk) tCb.checked = false; }
    const note = document.getElementById('exp-gif-note');
    if (note) note.classList.toggle('hidden', fmt !== 'gif');
    // Quality maps to H.264 bitrate — meaningless for a palette GIF and actively misleading for
    // lossless PNG frames (it implied the frames were compressed). MP4-only.
    const qEl = document.getElementById('exp-quality');
    const qField = qEl && (qEl.closest('.field') || qEl.parentElement);
    if (qField) qField.classList.toggle('hidden', fmt !== 'mp4');
    /* AUDIO ONLY hides everything about the PICTURE (queue 216). The entry asks for exactly this —
       "the export dialog's resolution/fps controls should hide themselves when it is chosen, rather
       than sitting there meaning nothing". A control that cannot affect the output is worse than no
       control: it invites you to set it and then quietly ignores you. */
    const audioOnly = fmt === 'audio' || fmt === 'audiom4a';
    ['exp-res', 'exp-fps', 'exp-custom-field', 'exp-custom-fps', 'exp-transparent-field'].forEach(function (id) {
      const n = document.getElementById(id);
      const f = n && (n.classList.contains('field') ? n : (n.closest('.field') || n.parentElement));
      if (!f) return;
      if (audioOnly) { f.dataset.audioHid = '1'; f.classList.add('hidden'); }
      else if (f.dataset.audioHid) { delete f.dataset.audioHid; if (id !== 'exp-custom-field' && id !== 'exp-custom-fps' && id !== 'exp-transparent-field') f.classList.remove('hidden'); }
    });
    const go = document.getElementById('exp-go');
    if (go) go.textContent = fmt === 'gif' ? 'Export GIF' : (fmt === 'frames' ? 'Export frames'
      : (audioOnly ? 'Export audio' : (fmt === 'frame' ? 'Save frame' : 'Export MP4')));
    /* queue 985: the Export card redraws from the format just set — its rows, its summary and the button, which then reads
       "Export video · about 34 MB" over the plain label above (kept so a card that failed to load still says something). */
    if (FM.exportCard) FM.exportCard.sync();
    /* The silent-export warning belongs to the FORMAT, so it is re-asked whenever the format changes
       (queue 495). Deliberately not awaited: this runs on every change of the dropdown, and the answer
       is cached — the sequence guard inside is what keeps a slow first answer from landing late. */
    checkExportAudioSupport();
  }

  // Seam: the dialog's own format sync. Without it the M4A option can only be checked as MARKUP, and a
  // format that is listed but not wired into audioOnly would ship looking correct — the same "a control
  // that looks right but does nothing" trap FM._exportSoloId exists for.
  FM._syncExportFormat = syncExportFormat;

  /* WHICH RANGE IS BEING EXPORTED — one definition, read by the video path and the audio-only path
   * (queue 216). Pulled out of runExport rather than copied, because two copies of "whole project /
   * this clip / the loop region" is exactly how an audio export ends up covering a different span
   * from the video it is supposed to accompany. Returns nulls for "the whole project", which is what
   * the exporter already treats as its default. */
  function exportRange() {
    const rangeEl = document.getElementById('exp-range');
    return exportSpan(rangeEl ? rangeEl.value : 'whole', true);
  }
  /* …and the same answer for ANY Part, quietly when asked (queue 985). The Export card shows each Part's length before
     he picks it ("Between your marks · 0:06"), so it has to ask how long the marks or the clip are without the toasts
     below firing on every redraw. Still ONE definition: exportRange is this with `speak` on, so the length on the card
     and the span the render covers cannot disagree. */
  function exportSpan(v, speak) {
    const P = FM.scene.project;
    const say = (m, ms) => { if (speak && FM.toast) FM.toast(m, ms); };
    const selLayer = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
    if (v === 'clip') {
      if (!selLayer) { say('Select a clip first, then export', 2200); return { stop: true }; }
      const f = Math.max(0, selLayer.start), t = Math.min(P.duration, selLayer.start + selLayer.duration);
      if (!(t > f)) { say('That clip sits outside the project. Nothing to export', 2200); return { stop: true }; }
      return { from: f, to: t };
    }
    if (v === 'loop') {
      /* CLAMPED, exactly like the clip branch above — the two were not equally careful, and the loop
         one returned `{ from: P.loopIn, to: P.loopOut }` RAW (bug hunt, 21 Aug).
         `autoFitDuration` does tidy a stale region, so a loopOut past the end is corrected by the next
         refreshAll and a reopen comes back clamped — measured (tests/_looprange.html): loopOut 999 with
         a 4s project came back as 4. But it only ever looks UPWARD (`loopOut > end`), so a NEGATIVE
         loopIn reaches here untouched: measured `{from: -5, to: 3}`, which would start the render
         before the project does.
         Reaching that needs a document the UI did not write — `markRegionIn` stores `FM.time`, which is
         never negative — so this is hardening of the same class as the load-path sanitisers, not
         something he can hit today. It costs one line and removes the asymmetry that made it possible. */
      if (FM.hasLoopRegion && FM.hasLoopRegion()) {
        const lf = Math.max(0, Math.min(P.duration, +P.loopIn));
        const lt = Math.max(0, Math.min(P.duration, +P.loopOut));
        if (isFinite(lf) && isFinite(lt) && lt > lf) return { from: lf, to: lt };
        // Fall through to the whole project rather than export a nonsense span.
      }
      say('No region marked: exporting the whole project', 2600);
    }
    return { from: null, to: null };
  }
  FM.exportRange = exportRange;
  FM.exportSpan = function (v) { return exportSpan(v, false); };   // queue 985: the Export card's Part lengths, never a toast

  /* The soundtrack, on its own, as a WAV (queue 216). WAV rather than m4a on purpose: the mix comes
   * out of OfflineAudioContext as raw samples and WAV needs no codec, which matters because #215
   * established that a browser can simply refuse to encode AAC. An audio export that cannot fail for
   * want of a codec is worth more than a smaller one that sometimes hands you silence. */
  /* bughunt7 #6: AN AUDIO-ONLY EXPORT COUNTS AS AN EXPORT TO THE UPDATE HOLD. index.html's fmSwBusy (bughunt6 #14) holds a new
     build's reload while an export runs, and read only FM._exporting and the export overlay or Save card, none of which this
     path has: a new build landing while Export sound built the mix (minutes on a phone for a long project) saved and reloaded
     mid-mix, and the export was lost. FM._exportingAudio counts the ones running, from the start of the mix until the file is
     handed over or the export gives up, and fmSwBusy reads it. Its own flag, not FM._exporting, which the compositor reads as
     "draw for the encoder". */
  async function runAudioOnlyExport(opts) {
    FM._exportingAudio = (FM._exportingAudio || 0) + 1;
    try { return await runAudioOnlyExportNow(opts); }
    finally { FM._exportingAudio = Math.max(0, (FM._exportingAudio || 1) - 1); }
  }
  async function runAudioOnlyExportNow(opts) {
    const wantM4A = opts && opts.m4a !== undefined
      ? !!opts.m4a
      : ((document.getElementById('exp-format') || {}).value) === 'audiom4a';
    const P = FM.scene.project;
    const range = exportRange();
    if (range.stop) return;
    const from = range.from == null ? 0 : range.from;
    const to = range.to == null ? (P.duration || 0) : range.to;
    if (!(to > from)) { if (FM.toast) FM.toast('Nothing to export: the range is empty'); return; }
    if (FM.toast) FM.toast('Mixing audio…', 1500);
    let mix = null;
    /* bughunt3 #2: the mixer waits for clips still loading back from Home, and this path has no overlay to say so, so it toasts. */
    const sayWait = s => { if (FM.toast) FM.toast(s, 2500); };
    try { mix = await FM.exporter.buildAudioMix(FM.scene, from, to, sayWait); }
    catch (e) {
      /* #1235: a mixer that THREW is not a range with no sound in it. An hour of mix is 1.4 GB in one piece, and a browser that cannot
         give it throws here; the line below then told him there was nothing to hear. */
      console.warn('audio-only mix failed', e);
      if (FM.toast) FM.toast('The soundtrack could not be built, so no sound file was made. Try a shorter range', 6000);
      return;
    }
    if (!mix) {
      // buildAudioMix already toasts WHY when it drops clips (v7.90); this covers "there was no audio
      // at all", which is otherwise an export that silently produces a file of silence.
      if (FM.toast) FM.toast('No audio to export: nothing in this range makes a sound', 3500);
      return;
    }
    /* buildAudioMix returns { audioBuffer, sampleRate, channels }, NOT a bare AudioBuffer — handing
       the wrapper straight to encodeWav produced no file at all, silently. Caught by running the
       export for real against a synthesised tone rather than trusting the shape. */
    const abuf = mix.audioBuffer || mix;
    /* M4A IS AN OPT-IN THAT FALLS BACK, NEVER A SILENT FAILURE (queue 395, and queue 215's lesson).
       AAC is a property of the BROWSER, not of the project — the same file exports with sound in one and
       without it in another — so the format he picked is attempted, and if this browser cannot do it the
       export SAYS WHY and writes the WAV rather than producing nothing or, worse, an empty track that
       plays silently in one player and is refused by another. */
    let blob = null, ext = 'wav', fellBack = '';
    if (wantM4A && FM.exporter && FM.exporter.encodeM4A) {
      let r = null;
      try { r = await FM.exporter.encodeM4A(mix); }
      catch (e) { console.warn('m4a export failed', e); r = null; }
      if (r && r.blob) { blob = r.blob; ext = 'm4a'; }
      else fellBack = (r && r.reason) || 'failed';
    }
    if (!blob) {
      try { blob = FM.sfx && FM.sfx.encodeWav ? FM.sfx.encodeWav(abuf) : null; }
      catch (e) { console.warn('wav encode failed', e); blob = null; }
      ext = 'wav';
    }
    if (!blob) { if (FM.toast) FM.toast('Could not write the audio file'); return; }
    FM._lastAudioExport = { ext: ext, fellBack: fellBack, bytes: blob.size };   // read by the suite
    const name = FM.storage._safeFileName(P.name, 'project');   // #1221, as the picture's
    const fileName = name + '.' + ext;
    /* #1088: THE SOUND FILE LEAVES THROUGH THE SAVE CARD, LIKE EVERY OTHER EXPORT. It was clicked onto an <a download> the moment the
       mix finished, with no fresh tap (a long mix outlives the one that started it, and an iPhone needs one to show the file), its
       address was let go after 1 s, and the toast said Audio exported whatever had happened. Now the card says what was made, Save
       is the fresh tap, and deliver() shares on a phone and downloads on a PC (#1081). The M4A fallback is said on the card too: a
       toast is painted behind it. `opts.onReady` stands in for the card, as exporter.run's does. */
    const card = { blob: blob, name: fileName, poster: null, width: 0, height: 0, fps: 0, seconds: to - from,
      audioOnly: ext === 'm4a' ? 'M4A' : 'WAV', fellBack: fellBack, hasAudio: true, audioMissing: (FM._lastAudioDrops || []).slice(),
      save: () => FM.exporter.deliver(blob, fileName) };
    const ready = (opts && typeof opts.onReady === 'function') ? opts.onReady : FM._showExportReady;
    if (ready) await ready(card);
    else await card.save();
  }
  FM._runAudioOnlyExport = runAudioOnlyExport;   // read by the suite

  /* ⚠️ "EXPORT ONLY THIS LAYER" HAD TO CLEAR THE OTHER SOLOS, AND DID NOT (queue 670b).
   * It snapshotted every layer's solo, set the target's, and left the rest alone — but `solo` is
   * SERIALISED into the project, so one switched on in an earlier session is still on now. "Export
   * only this layer" therefore quietly included whatever else happened to be soloed, and nothing on
   * screen said otherwise: the dialog talks about one layer. The snapshot was already being taken for
   * exactly this, so clearing costs nothing and the restore in `finally` puts every one of them back,
   * including the ones cleared here.
   * PULLED OUT OF runExport SO IT CAN BE ASSERTED. runExport is a local closure behind a click
   * handler, so the invariant — "after prep, exactly the target and its descendants are soloed" — was
   * not reachable from a test. Exposing the seam is this file's own idiom (FM._tlHeadW, FM._exportSay)
   * and is cheaper than a source-text assertion, which could only ever check that a line is present
   * rather than that it works.
   * ⚠️ bughunt3 #1: THE SOLO SET HERE WAS SAVED. These are the LIVE layers and `solo` is a saved key, and the restore runs only when
   * the export is over (for an MP4, after the Export ready card is closed). flushSync (pagehide, an app switch) and the autosave had
   * no export check, so a kill or a reload in that window reopened the project showing one layer, with nothing in the app able to
   * clear solo; on the audio-only path, whose editor stays live, any edit saved it and put it in the undo stack. So each layer's
   * ORIGINAL solo is held in FM._exportSoloHeld until exportSoloRestore, and FM.jsonReplacer (js/scene.js) writes the held value:
   * saves, undo snapshots and copies see the project as it was, while the render reads the live flag. Counted per layer, so an
   * export started while another holds (a still, or a WAV while the editor is live) keeps the outer one's originals and does not
   * lift its hold. */
  function exportSoloPrep(target) {
    const restore = FM.scene.layers.map(l => [l, l.solo]);
    const held = FM._exportSoloHeld || (FM._exportSoloHeld = new Map());
    restore.forEach(([l, v]) => { const h = held.get(l); if (h) h.n++; else held.set(l, { solo: v, n: 1 }); });
    FM.scene.layers.forEach(l => { l.solo = false; });
    target.solo = true;
    if (target.type === 'group' && FM.groupDescendants) FM.groupDescendants(target.id).forEach(l => { l.solo = true; });
    return restore;
  }
  FM._exportSoloPrep = exportSoloPrep;   // suite seam
  /* The ONE way back from exportSoloPrep, for every caller (the still, the audio-only export and runExport's finally, which a
     finished file, a Cancel and a failure all reach): put each solo back and let go of that layer's hold. */
  function exportSoloRestore(restore) {
    if (!restore) return;
    const held = FM._exportSoloHeld;
    restore.forEach(([l, v]) => {
      l.solo = v;
      const h = held && held.get(l);
      if (h && --h.n <= 0) held.delete(l);
    });
    if (held && !held.size && FM._exportSoloHeld === held) FM._exportSoloHeld = null;
  }

  /* ⚠️ THE SCREEN STAYS ON WHILE AN EXPORT RENDERS (queue 690). An export renders frame by frame, and on
   * his iPhone a long one takes minutes. He waits without touching the screen, so iOS auto-lock (30 s in
   * Low Power Mode) turned the screen off part-way through: the page is suspended, the render stops where
   * it is until he unlocks, and under memory pressure the page is killed. Nothing in the export path held
   * a wake lock — the only one in the app was for hosting a live session (js/collab-ui.js), whose comment
   * names exactly this exposure. His standing answer on export safety: "if there's a thing to make
   * exporting safer then do it" (21 Aug).
   * Same shape as the collab lock, on purpose. The OS lets the lock go whenever the page is hidden, so it
   * is taken again on every return to the screen while a render still wants it; a browser without the
   * API, or one that refuses, simply renders as it always did.
   * Let go when the Export ready card comes up, not only at the end: the render is over by then, and a
   * finished card waiting for his tap must not keep his screen lit for as long as he is away. */
  let expWake = null;          // the held lock, or a { pending } marker while the request is in flight
  let expWakeFor = 0;          // how many exports want it, each from its start until its file is ready: a sound can still be mixed while a video is made
  function expWakeTake() {
    if (!expWakeFor || expWake || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    let p;
    try { p = navigator.wakeLock.request('screen'); } catch (e) { return; }
    const mark = { pending: true };
    expWake = mark;
    Promise.resolve(p).then(function (l) {
      // Let go (or replaced) while the request was in flight — hand this one straight back.
      if (expWake !== mark || !expWakeFor) { if (expWake === mark) expWake = null; try { l.release(); } catch (e) {} return; }
      expWake = l;
      try { l.addEventListener('release', function () { if (expWake === l) expWake = null; }); } catch (e) {}
    }, function () { if (expWake === mark) expWake = null; });
  }
  /* held for one export; what it returns says that one is over, and the last one lets the screen sleep again (a video that ended let it go for a sound still being mixed, the logger's review of #1348, 23 Dec) */
  function expWakeHold() {
    let mine = true;
    expWakeFor++; expWakeTake();
    return function () {
      if (!mine) return;
      mine = false;
      if (--expWakeFor > 0) return;
      const l = expWake;
      expWake = null;
      if (l && typeof l.release === 'function') { try { l.release(); } catch (e) {} }
    };
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') expWakeTake(); });

  /* `sx` (Simple mode 2.7): Simple's fixed settings — an MP4 of [from, to] at that scale, fps and quality, nothing soloed, and NOT saved as
     the dialog's defaults. The dialog's own Export button passes a click event, which is not one, so Full reads its controls as before. */
  async function runExport(sx) {
    sx = (sx && sx.fmSimple === true) ? sx : null;
    if (!sx) expPrefsSave();   // whatever you just chose becomes the default everywhere, including a new project
    const opener = exportOpener || document.activeElement;
    let wakeOff = () => {};   // this export's hold on the screen: over when its file is ready (a card waiting for his tap must not keep it on, queue 690), or when it ends without one
    const readyCard = out => { wakeOff(); return FM._showExportReady(out, opener); };   // #1022: whatever was made, its card gives the focus back to what opened Export
    hideExportDialog();
    /* An audio-effect audition is not the transport, so the FM.pause() below never reaches it — stop it
       here, for EVERY format (queue 916, clause 2). The exporter's own entry points do the same; this one
       also covers the WAV/M4A and single-frame branches, which return before them. */
    if (FM.audioFxLive && FM.audioFxLive.stopAudition) { try { FM.audioFxLive.stopAudition(); } catch (e) {} }
    if (!FM.scene.layers.length) { alert('Add some media first.'); return; }
    /* "This frame (PNG)" is an export of one frame, so it lives on the format list — but it shares
       nothing else with the encoders: no range, no fps, no bitrate, no progress overlay to show for
       an operation that finishes instantly. Handled and returned right here, before any of that is
       computed, rather than threaded through the encoder branch as a special case that has to be
       skipped at five later points. (Ezra: "The button to save a frame as a PNG should just be inside
       of the export menu when you press the export button.") */
    if (!sx && ((document.getElementById('exp-format') || {}).value) === 'frame') {
      /* Read the two controls that are on screen above this one, instead of returning past them
         (queue 705). Custom sizes are a containment problem rather than a scale, so a still takes the
         project's own size there — the rungs are what this is for. */
      const _rv = (document.getElementById('exp-res') || {}).value;
      const _sc = (_rv && _rv !== 'custom') ? (parseFloat(_rv) || 1) : 1;
      if (FM.snapshotPNG) FM.snapshotPNG({ scale: _sc, soloId: expSoloId });
      else if (FM.toast) FM.toast('Frame capture unavailable');
      return;
    }
    /* AUDIO ONLY (queue 216) — handled here for the same reason the single frame is: it shares almost
       nothing with the video encoders. No renderer, no bitrate, no frame loop, no resume; just the
       mix the exporter already builds, written straight out.
       It reuses buildAudioMix, which is the SAME mixer the MP4 path uses, so this cannot drift into
       a second definition of "the soundtrack" that disagrees with the video — and it inherits the
       drop reporting added in v7.90 for free, so a clip the mixer cannot read still says so. */
    const _fmt = sx ? 'mp4' : ((document.getElementById('exp-format') || {}).value);
    if (_fmt === 'audio' || _fmt === 'audiom4a') {
      /* ⚠️ "EXPORT JUST THIS LAYER" WAS SILENTLY IGNORED HERE (queue 884). This branch returns BEFORE
       * the solo prep further down, and runAudioOnlyExport hands FM.exporter.buildAudioMix the
       * UNMODIFIED scene — so picking "Voiceover" and exporting a WAV wrote Music and Voiceover mixed
       * together, with nothing on screen saying the picker had been dropped. Every other format
       * honours it, including the single-frame PNG (snapshotPNG takes soloId), so audio was the one
       * path out of step.
       * Fixed with exportSoloPrep, which is the SAME function the video and PNG paths use, rather
       * than a second way of saying "just this layer" that could drift from them — buildAudioMix
       * already mirrors the compositor's solo gate (js/exporter.js:332), so nothing new was needed.
       * try/finally because an export that throws must not leave his layers soloed: solo survives a
       * save, and there is no per-layer control left in the UI to clear it. */
      const _soloT = expSoloId ? FM.layerById(FM.scene, expSoloId) : null;
      const _soloR = _soloT ? exportSoloPrep(_soloT) : null;
      wakeOff = expWakeHold();   // the mix of a long project is minutes of work on a phone too (queue 690)
      try { await runAudioOnlyExport({ onReady: readyCard }); }
      finally { wakeOff(); if (_soloR) { exportSoloRestore(_soloR); FM.requestRender(); } }
      return;
    }
    /* Custom size hands the exporter explicit dimensions; every other rung is a uniform scale of the
       project (queue 141). The frame is CONTAINED in whatever is typed — see FM.exportFitRect. */
    const resVal = sx ? String(sx.scale) : document.getElementById('exp-res').value;
    const isCustom = resVal === 'custom';
    const scale = isCustom ? 1 : (parseFloat(resVal) || 1);
    const cwEl = document.getElementById('exp-cw'), chEl = document.getElementById('exp-ch');
    const clampDim = (v, fallback) => {
      const n = Math.round(parseFloat(v));
      return (isFinite(n) && n >= 16) ? Math.min(7680, n) : fallback;
    };
    const outW = isCustom ? clampDim(cwEl && cwEl.value, FM.scene.project.width) : 0;
    const outH = isCustom ? clampDim(chEl && chEl.value, FM.scene.project.height) : 0;
    // 'project' resolves to the project's own rate, custom values included (queue 141).
    const fps = sx ? sx.fps : FM._exportFps();
    const qEl = document.getElementById('exp-quality');
    const qf = sx ? sx.quality : ((qEl && parseFloat(qEl.value)) || 0.1);
    const P = FM.scene.project;
    // Sized off the REAL output, which is not P*scale once a custom size is in play (queue 141) —
    // otherwise a large custom render would be encoded at the project's bitrate and look starved.
    const bpW = outW || (P.width * scale), bpH = outH || (P.height * scale);
    const bitrate = Math.min(80e6, Math.round(bpW * bpH * fps * qf));
    // Resolve the range BEFORE showing the overlay so early exits can bounce back to the dialog.
    const rr = sx ? { from: sx.from, to: sx.to } : exportRange();
    if (rr.stop) { showExportDialog(); return; }
    let from = rr.from, to = rr.to;
    const overlay = document.getElementById('export-overlay');
    const bar = document.getElementById('export-bar');
    const status = document.getElementById('export-status-visual');
    const spoken = document.getElementById('export-status');
    let milestone = -1, lastStage = '', lastSpoken = 0;
    const exportStatus = (text, p, stage) => {
      status.textContent = text;
      const pct = Math.max(0, Math.min(100, Math.round((p || 0) * 100)));
      bar.setAttribute('aria-valuenow', String(pct));
      const step = Math.floor(pct / 10), now = performance.now();
      if (stage === undefined || pct === 100 || ((step !== milestone || stage !== lastStage) && now - lastSpoken >= 1000)) {
        if (spoken.textContent !== text) spoken.textContent = text;
        milestone = step; lastStage = stage; lastSpoken = now;
      }
    };
    exportStatus('Preparing…', 0);
    overlay.classList.remove('hidden');
    /* A sound's card that waits for its answer keeps the keyboard: the progress of a retry comes up under it, and the card hands the keyboard down as it closes (finish, below). Taken here, the card on top went
       dead and neither of the two ever ended. */
    const waits = document.getElementById('export-ready');
    if (!waits || waits.classList.contains('hidden')) FM.modalFocus(overlay, opener);
    const away = () => { overlay.classList.add('hidden'); FM.modalFocus(overlay, null); FM._exportHome(); };
    // Taken here, still inside the tap on Export, and let go in the finally below (queue 690) — see expWakeTake.
    wakeOff = expWakeHold();
    if (FM.playing) FM.pause();
    /* #860 hunt #6 (review F1): A STILL STILL DECODING ITS GIF COPIES (snapshotNow) FINISHES FIRST, before this export solos a layer or
       prepares its own copies, so the two never draw over each other's. The overlay's Cancel, tapped while it waits, ends this export
       there (the exporters clear the flag when they start, so it would otherwise be lost). Nothing in flight: no wait, exactly as before. */
    /* (fold review R1) The wait is a 100 ms poll, like holdVideoElements', so Cancel ends it at once even while the still's decode
       runs on (that decode has no clock of its own: bounded by its work, not by a total). */
    if (stillRun) {
      FM._exportCancel = false;
      bar.style.width = '0%'; exportStatus('Saving the frame first…', 0);
      while (stillRun && !FM._exportCancel) await Promise.race([stillRun.then(null, () => {}), new Promise(r => setTimeout(r, 100))]);
      if (FM._exportCancel) { away(); wakeOff(); return; }
    }
    // 'Hide other layers' — temporarily solo the selected clip (solo already isolates picture AND
    // audio at render/export/preview). Restored in finally even on error/cancel; no history commit.
    // Solo the layer the PICKER chose (queue 174). One source of truth — the old checkbox is gone, so
    // there is no second way to ask for this and nothing to keep in step.
    const soloTarget = (!sx && expSoloId) ? FM.layerById(FM.scene, expSoloId) : null;
    let soloRestore = soloTarget ? exportSoloPrep(soloTarget) : null;
    const fmt = sx ? 'mp4' : ((document.getElementById('exp-format') || {}).value || 'mp4');
    const tCb = document.getElementById('exp-transparent');
    const transparent = !!(tCb && tCb.checked && (fmt === 'gif' || fmt === 'frames'));
    let tooBig = null;   // bughunt6 #3: an MP4 frame the encoder refused, answered once this export has been put away
    try {
      const expName = FM.storage._safeFileName(FM.scene.project.name, 'freemotion-export');   // #1221: only what a file name cannot hold is taken out. A film called Привет came out as freemotion-export
      /* ⚠️ `verbatim` EXISTS BECAUSE THIS LINE HAS BEEN MANGLING WHOLE SENTENCES (queue 47, v14.34).
         `what` carries two different kinds of thing and this treated them as one. Some are NOUNS to
         slot in — 'video', 'audio + video', 'gif' — and some are complete sentences: prepareCaches
         sends 'Decoding frames… 42%', and the crash-resume path sends 'picking up where the last
         render stopped'. Wrapping the second kind produced, on screen:
             "Encoding Decoding frames… 42%… 0%"       ← EVERY export with a video layer
             "Encoding picking up where the last render stopped… 60%"
         The second is the only message that says crash-resume fired, and it was both garbled and
         overwritten one frame later. Four releases built that feature and this is one of two reasons
         nobody could ever see it work. */
      const onProgress = (p, what, verbatim) => {
        bar.style.width = Math.round(p * 100) + '%';
        exportStatus(verbatim ? what : 'Encoding ' + what + '… ' + Math.round(p * 100) + '%', p, verbatim ? 'preparing' : what);
      };
      /* THE OTHER REASON: the message was a toast, and #toast is z-index 60 under #export-overlay's
         100 plus its 65% black backdrop — so it was painted behind the screen it is about. This note
         lives inside the card, where the stacking order cannot reach it, and it PERSISTS rather than
         being overwritten by the next frame's percentage. Same fix v13.92 made for the five export
         audio warnings; this message was missed in that sweep. */
      const noteEl = document.getElementById('export-note');
      if (noteEl) { noteEl.textContent = ''; noteEl.classList.add('hidden'); }
      /* ⚠️ APPEND, NEVER REPLACE (queue 891). This used to assign textContent outright, and the audio-loss
         warnings live in the SAME node (exportSay, js/exporter.js) — written earlier in run() than the resume
         sentence that arrives here. So a resumed export of a project with an unreadable clip showed only
         "Picking up an interrupted export…", in amber, and the reason the file had no sound was gone. Both
         writers now live side by side in exporter.js with one rule. */
      const onNote = (text) => { if (FM._exportInfo) FM._exportInfo(text); };
      /* outW/outH go to ALL THREE (queue 690). They used to reach the MP4 only, so a Custom size typed
         for a GIF or PNG frames — boxes on screen, no warning — came out at the project size. */
      if (fmt === 'gif') {
        await FM.exporter.runGif({ scale, fps, from, to, name: expName, transparent, dither: true, outW, outH, onProgress, onReady: readyCard });
      } else if (fmt === 'frames') {
        await FM.exporter.runFrames({ scale, fps, from, to, name: expName, transparent, format: 'png', outW, outH, onProgress, onReady: readyCard });
      } else {
        await FM.exporter.run({ scale, fps, bitrate, name: expName, from, to, outW, outH, onProgress, onNote,
                                onReady: readyCard });
      }
      // Every format ends on its ready card, which says what was made and where memory kept anything back.
      away();
    } catch (e) {
      away();
      if (e.message === 'NO_WEBCODECS') alert('Export needs the WebCodecs video encoder. Please open FreeMotion in Google Chrome.');
      /* queue 671: the encoder exists but supports none of the H.264 profiles we can write. Named
         rather than left to throw at configure(), where the message named the symptom and not this. */
      else if (e.message === 'NO_VIDEO_CODEC') alert('This browser\u2019s video encoder does not support any of the H.264 settings FreeMotion can write, so an MP4 cannot be made here.\n\nChrome, Edge and Safari all work. If you are on Firefox or an older Android browser, try one of those, or export a GIF or a PNG sequence instead, which do not need the video encoder.');
      /* bughunt6 #3: the encoder takes H.264, only not a frame this big. Said after the finally (offerSmallerMp4). */
      else if (e.message === 'VIDEO_TOO_BIG' && e.fmSize) tooBig = e.fmSize;
      /* (hunt HIGH, 24 Oct) the video encoder stopped answering (js/exporter.js encWait): the same offer of the next size down,
         in its own words, never a quiet downsize. With no smaller size to offer, it says what happened and what to try. */
      else if (e.message === 'ENCODER_STALLED' && e.fmSize && e.fmSize.fitW > 0) tooBig = e.fmSize;
      else if (e.message === 'ENCODER_STALLED') alert('The video encoder on this device stopped answering during the export, so the file was not made.\n\nTry a smaller size, or close other tabs and export again.');
      else if (e.message === 'CANCELLED') { /* silent */ }
      /* bughunt6 #12: said by WHICH limit (js/exporter.js runFrames marks it). Over the frame count a lower resolution is
         no help, so it is not offered; over the memory budget all three still are, in the words below. */
      else if (e.message === 'FRAMES_TOO_BIG' && e.fmOver === 'frames') alert('That PNG sequence would be ' + e.fmFrames + ' frames, and a PNG sequence holds at most ' + e.fmMax + '. Shorten the range or lower the frame rate and try again.');
      else if (e.message === 'FRAMES_TOO_BIG') alert('That PNG sequence is too large to build in memory. Shorten the range, lower the frame rate, or drop the resolution and try again.');
      else if (e.message === 'NO_ZIP_WRITER') alert('The frame-sequence exporter failed to load. Please hard-refresh and try again.');
      /* queue 674: was `alert('Export failed: ' + e.message)`, which on his phone read "Export failed:
         blit is not defined" — a variable name he can do nothing with and cannot copy. */
      else FM.reportError('exporting a video', e, 'The export stopped before it finished, and the file was not made.\n\nWorth trying: a shorter range, a lower resolution, or closing other tabs. Most export failures are the browser running out of memory.');
    } finally {
      wakeOff();   // on a finished file, a Cancel and a failure alike — a lock that outlived the export would keep his screen on for nothing
      if (soloRestore) { exportSoloRestore(soloRestore); FM.requestRender(); }
      bar.style.width = '0%';
      FM.seekVideosToTime();
    }
    if (tooBig) await offerSmallerMp4(tooBig, sx);
  }

  /* bughunt6 #3: AN MP4 TOO BIG FOR THIS DEVICE NAMES ITS SIZE AND OFFERS THE LARGEST THAT WORKS. js/exporter.js refuses the
   * frame before it decodes or mixes anything, with the largest same-shape rung the encoder took (VIDEO_TOO_BIG). Asked after
   * runExport's finally, so the solo and the wake lock are already put back. Yes sets the size list to that rung (or Exact size
   * to those numbers, for an exact size or a rung the list does not hold) and exports again, the same way the Export button
   * does; Not now changes nothing. The one-tap export (`sx`) has no size list here, so it is told the size only. */
  async function offerSmallerMp4(t, sx) {
    const was = t.w + '×' + t.h, fits = t.fitW + '×' + t.fitH;
    /* t.stalled (hunt HIGH, 24 Oct): the encoder TOOK this size and then stopped answering partway through, so it is not "too big"
       by the encoder's own answer; the next size down is the one to try. */
    const say = t.stalled
      ? 'The video encoder on this device stopped answering during the ' + was + ' export, so the file was not made. The next size down is ' + fits + ' (same shape).'
      : was + ' is too big for an MP4 on this device. The largest it can make is ' + fits + ' (same shape).';
    if (sx || !FM.ask) { alert(say + '\n\nPick a smaller size and export again.'); return; }
    const go = await FM.ask({ title: t.stalled ? 'The export stopped' : 'Too big for an MP4', message: say + ' Export at that size?', ok: 'Export at ' + fits, cancel: 'Not now' });
    if (go !== true) return;
    const P = FM.scene.project, sel = document.getElementById('exp-res');
    const cw = document.getElementById('exp-cw'), ch = document.getElementById('exp-ch');
    const sized = v => Math.max(2, Math.round(v / 2) * 2);
    const rung = (sel && !t.custom) ? [].find.call(sel.options, o => {
      const s = parseFloat(o.value);
      return o.value !== 'custom' && s > 0 && sized(P.width * s) === t.fitW && sized(P.height * s) === t.fitH;
    }) : null;
    if (rung) sel.value = rung.value;
    else if (sel && cw && ch && [].some.call(sel.options, o => o.value === 'custom')) { sel.value = 'custom'; cw.value = t.fitW; ch.value = t.fitH; }
    else { alert(say + '\n\nPick a smaller size and export again.'); return; }
    /* the choices say the size it goes out at now: on a computer they stay in sight beside the export (#1348). One turn for what redraws
       after the card (its chips, the line under the frame), while the settings are still up: the export puts them away again */
    if (FM.exportCard) { FM.exportCard.sync(); if (FM.exportCard.retry) FM.exportCard.retry(); await null; }
    return runExport();
  }

  /* #860 (1) and #860 hunt #6: WHAT AN EXPORT'S MEMORY KEPT BACK, IN ONE SET OF WORDS for every place that says it: the MP4's ready
     card below, the GIF and PNG-sequence ready cards (review G6) and the still's toast (review G5). A
     reversed or frame-blend clip given fewer frames than its length needs plays choppier, said with each clip's real frame rate; a GIF
     sent out smaller than its own size is named with the size it went out at. Two different losses, so two different phrases. '' when
     nothing was kept back. */
  function memoryLossWords(thinned) {
    const list = (thinned || []).filter(Boolean);
    const clips = list.filter(t => !t.gif), gifs = list.filter(t => t.gif);
    let s = '';
    if (clips.length) s += ' · fewer frames to fit memory: ' + clips.map(t => t.name + ' ' + t.effFps + ' fps').join(', ');
    if (gifs.length) s += ' · smaller to fit memory: ' + gifs.map(t => t.name + ' ' + t.w + '×' + t.h).join(', ');
    return s;
  }

  /* "Export ready" — our card in front of the OS save sheet (queue 141 part 4).
   *
   * Ezra: "Maybe instead of the apple pop up we should have our own pop up so it looks finished and
   * good." The sheet itself is not ours to replace: navigator.share only opens from a real user
   * gesture, and nothing on the web writes to a camera roll without it. What WAS ours — and what made
   * it feel unfinished — is that the sheet arrived unannounced the instant the render stopped, with no
   * sight of what had been made. Now the render ends on this, and the sheet opens because Save was
   * pressed.
   *
   * It also fixes a real defect rather than just dressing one up. exporter.js's deliver() has always
   * had to fall back to a plain download when a long render outlived the tap that started it, because
   * share() needs transient activation and a five-minute export has none left. Save is a fresh tap, so
   * the sheet can actually open — the fallback stops being the common case on exactly the long exports
   * where landing the file in Photos matters most.
   *
   * Returns a promise the exporter awaits, so `finally` (which frees the export frame caches and drops
   * the crash-resume data) does not run until the file has been handed over or deliberately discarded.
   *
   * ONE FILE AT A TIME (the logger's review of #1348, 23 Dec). A sound is made with the editor open, so a video he starts beside it can be ready while the sound's card still waits for its answer. The video then
   * wrote its own name and its own two buttons onto that card: Discard threw both files away, and Save opened two share sheets at once, of which an iPhone refuses the second; with the first dismissed the card was
   * gone and one export never ended. The second file waits, its own progress reading Ready under the card, and its card comes in the moment the first is answered. */
  const readyNext = [];   // the finished files that wait for the card
  let readyUnder = null;   // the dialog the first card came up over, and what opened that: it has the keyboard again once the last card is answered
  function showExportReady(out, opener) {
    return new Promise(function (resolve) {
      const overlay = document.getElementById('export-ready');
      const prog = document.getElementById('export-overlay');
      if (!overlay) { out.save().then(resolve, resolve); return; }   // no card in this document — behave as before
      if (!overlay.classList.contains('hidden')) {
        readyNext.push(function () { showExportReady(out, opener).then(resolve); });
        const said = document.getElementById('export-status-visual');
        if (said && !out.audioOnly) said.textContent = 'Ready';
        return;
      }
      if (prog && !out.audioOnly) prog.classList.add('hidden');   // a sound has no progress of its own: one that is up is a video's, started while the sound was being made

      const poster = document.getElementById('xr-poster');
      if (poster && out.poster) {
        poster.width = out.poster.width; poster.height = out.poster.height;
        poster.getContext('2d').drawImage(out.poster, 0, 0);
        poster.classList.remove('hidden');
      } else if (poster) { poster.classList.add('hidden'); }
      /* #1088: a sound file has no picture, so the card has no picture box (it showed an empty one); every other export keeps it */
      const pv = poster && poster.parentElement;
      if (pv && pv.classList.contains('xr-preview')) pv.classList.toggle('hidden', !!out.audioOnly);

      document.getElementById('xr-name').textContent = out.name;
      // Size, length and shape — the three things you would check before saving, and the three the OS
      // sheet does not tell you. MB to one decimal: a file is not interesting to the byte.
      // DECIMAL MB and KB (10⁶ / 10³, #985, 16 Oct): what his iPhone's Files and Photos show, and what the Export card's
      // "about N MB" counts — the same file used to read 34 MB on the card and 32.0 MB here.
      const mb = (out.blob.size / 1e6);
      const secs = Math.round(out.seconds || 0);
      const mmss = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
      /* ⚠️ AND WHETHER IT HAS SOUND (queue 215). This line listed size, length, dimensions and frame
       * rate — everything except the one thing he has reported going wrong four times. The five audio
       * warnings that exist all speak through `#toast`, which is z-index 60 against the export
       * overlay's 100 (full-screen, dimmed, blurred) — so every one of them has been painted BEHIND
       * the export the whole time, which is why *"I don't think I got a message saying no audio"*.
       * Here it cannot be missed and cannot time out. The reason is named when there is one, because
       * "NO SOUND" on its own is what he already knew. */
      const AUDIO_WHY = {
        'all-suppressed': 'every audio layer is hidden or muted by solo',
        'mix-silent': 'every audio clip is muted or at zero volume',
        'mix-failed': 'the soundtrack could not be built',
        'aac-unavailable': 'this browser cannot encode AAC',
        'encode-failed': 'the audio encoder failed',
        'encode-empty': 'the audio encoder produced no sound at all',
        // v14.35, #215: this reason had NO flag at all, so an export whose entire soundtrack failed to
        // decode fell through to 'no soundtrack' — the same words a project with no audio gets.
        'all-unreadable': 'none of the audio clips could be read',
        // #215: the finished file was read back and its audio track is one no player can decode (exporter.js fileAacCheck)
        'track-undecodable': 'the audio track in the file cannot be played',
      };
      /* #1086: one clip's sound failing still made a file with sound, so this said Sound ✓ with that clip missing from it */
      const missing = out.audioMissing ? out.audioMissing.length : 0;
      const sound = out.audioDropped ? ('NO SOUND: ' + (AUDIO_WHY[out.audioDropped] || out.audioDropped))
                  : (out.hasAudio && missing) ? ('Sound: ' + missing + ' clip' + (missing === 1 ? '' : 's') + ' missing')
                  : out.hasAudio ? 'Sound ✓'
                  : 'no soundtrack';
      /* #1088: a sound-only file has no picture, so its kind (WAV or M4A, and why a WAV when M4A was asked for) takes the size and rate's place */
      const shape = out.audioOnly
        ? out.audioOnly + (out.fellBack ? (out.fellBack === 'aac-unavailable' || out.fellBack === 'no-muxer' ? ', as this browser cannot encode M4A' : ', as the M4A encode failed') : '')
        : out.width + '×' + out.height + ' · ' + Math.round(out.fps) + ' fps';
      document.getElementById('xr-meta').textContent =
        (mb < 0.1 ? (Math.round(out.blob.size / 1000) + ' KB') : (mb.toFixed(1) + ' MB')) +
        ' · ' + mmss + ' · ' + shape +
        ' · ' + sound;
      const xrm = document.getElementById('xr-meta');
      if (xrm) xrm.classList.toggle('xr-nosound', !!out.audioDropped || (!!out.hasAudio && missing > 0));
      /* …AND SAY IT SURVIVED (queue 47, v14.34). This card is the last thing on screen, and until now
         a resumed export looked exactly like an ordinary one from here. Four releases built
         crash-resume and nothing has ever told him it worked — which is why the entry cannot be closed
         even though the mechanism is done. It is one clause on a line he already reads. */
      /* #860 (1): a reversed or frame-blend clip the export's memory budget gave fewer frames than its length needs plays
         choppier in the file. Said once, here, with each clip's real frame rate. */
      /* #860 hunt #6 F3: …and a GIF the export total could not hold at its full size, drawn smaller (its preview copy), named with the
         size it went out at. The two are different losses, so they are said in different words. */
      if (xrm) xrm.textContent += memoryLossWords(out.thinned);
      if (xrm && out.resumedPct > 0) {
        xrm.textContent += ' · picked up from ' + out.resumedPct + '%';
      }
      /* #1255 EM2 (the EM lane's list, the logger on 5 Dec: the finished card's typed tick goes with the EM lane): in the Full editor
         under the look the tick after Sound is the EM sheet's drawing, and the typed tick stays beside it for a screen reader only, so
         the line's text is unchanged. The card is Simple's too, so the one mode test this release may use decides (FM._fullLook): with
         the look off, or in Simple, the line is today's. Last, after every word is on the line. */
      if (xrm && FM._fullLook && FM._fullLook() && FM.drawSignIn) FM.drawSignIn(xrm, '✓', 'check', 'fm-ic-sign xr-tick');

      const saveBtn = document.getElementById('xr-save');
      const discardBtn = document.getElementById('xr-discard');
      let done = false;
      function finish() {
        if (done) return; done = true;
        saveBtn.removeEventListener('click', onSave);
        discardBtn.removeEventListener('click', onDiscard);
        overlay.classList.add('hidden');
        FM.modalFocus(overlay, null);
        /* what he opened while a sound was being made is still up under this card (the settings, or a video's progress), and one card at a time owns the keyboard: it goes back to that one, not to
           the editor behind it (the logger's review of #1348) */
        const was = readyUnder, there = was && was.dialog.isConnected && !was.dialog.classList.contains('hidden') && was.dialog.getClientRects().length ? was.dialog : null;
        const under = ['export-overlay', 'export-dialog'].map(id => document.getElementById(id)).filter(n => n && !n.classList.contains('hidden'))[0] || there;
        if (!readyNext.length) {
          readyUnder = null;
          if (under) FM.modalFocus(under, (under === there ? was.back : opener) || undefined);
          else FM._exportHome();
        }
        resolve();
        const next = readyNext.shift();
        if (next) Promise.resolve().then(next);   // a turn later: what dresses the card (js/export-card.js) has to see this one go, or the next came up with this one's line about a WAV, and in the video's frame
      }
      function onSave() {
        // Disabled while the sheet is up: a second tap would open a second share sheet for the same
        // file, and on iOS that is a sheet that never closes.
        saveBtn.disabled = true;
        /* ⚠️ A DISMISSED SHEET IS NOT A SAVE (queue 690). This used to finish() on ANY answer, so swiping
           the share sheet away — or tapping outside it, or backing out of Save to Files — closed this card
           too, and run() took that as delivered: its finally freed the file and cleared the crash-resume
           parts, and the render he had just waited minutes for was gone with no second Save. deliver()
           already tells that case apart ('cancelled': "the user saw the sheet and dismissed it"), so the
           card now stays up with Save live again. Only a real hand-over or Discard puts it away — the
           two ways #141 part 4 says the file leaves: "Save opens the sheet; Discard throws the file away".
           A save that THROWS keeps the card too: nothing was handed over, and a second tap costs nothing. */
        out.save().then(function (how) {
          if (how === 'cancelled') { saveBtn.disabled = false; return; }
          finish();
        }, function () { saveBtn.disabled = false; });
      }
      function onDiscard() { finish(); }
      saveBtn.disabled = false;
      saveBtn.addEventListener('click', onSave);
      discardBtn.addEventListener('click', onDiscard);
      const held = FM.modalFocus.held ? FM.modalFocus.held() : null;
      if (held && !readyUnder && !held.dialog.classList.contains('hidden')) readyUnder = held;
      /* a sound can be ready while he is on Home or in Settings: he goes back to what he was on, not to the editor's Export button underneath */
      const on = out.audioOnly && FM.overlayOwnsScreen && FM.overlayOwnsScreen() ? document.activeElement : null;
      overlay.classList.remove('hidden');
      FM.modalFocus(overlay, on || opener || document.activeElement);
      saveBtn.focus();
    });
  }
  FM._showExportReady = showExportReady;   // exposed for the suite; nothing in the app calls it by name

  /* ---------- init ---------- */
  // Desktop timeline resizer: drag the top edge of #timeline-panel to trade height between the stage
  // and the timeline. Writes --tl-h on <html> (inline wins over the responsive stylesheet default),
  // clamped so neither the stage nor the timeline can collapse, and persisted across sessions.
  function setupTimelineResizer() {
    const rez = document.getElementById('tl-resizer');
    if (!rez) return;
    const root = document.documentElement;
    const isPhone = () => window.matchMedia('(max-width: 700px)').matches;
    /* The ceiling used to be a flat 72% of the viewport height, which is reasonable on a desktop and
     * ruinous on a phone held sideways. 844x390 is over 700px wide so it takes the Studio layout, and
     * a height you once dragged on a big screen is REMEMBERED — measured, a stored 270px band left a
     * 390px-tall viewport a 120px stage, worse than the default it replaced. So on a short viewport
     * the ceiling becomes the same responsive band the stylesheet falls back to (46vh). At 504px tall
     * and above this is exactly the old ceiling, so every desktop and tablet — and any height dragged
     * on one — is untouched; it only bites where 72% of the screen was never a sane timeline.
     * The window `resize` handler below re-clamps, so this also fixes the case that actually happens:
     * turning the phone sideways with a height stored from somewhere roomier. */
    /* THE SELECTION OUTLINE HAS TO BE TOLD (queue 284). Ezra: "when you drag the timeline up and down
       while having a layer selected the layers outline starts moving somewhere else, when you press
       back on a layer it goes back to normal but this shouldnt be happening."
       The gizmo is laid out in SCREEN pixels against the preview's box, and dragging either resizer
       changes that box without the WINDOW resizing — so canvas-edit's `resize` listener never hears
       about it and the outline keeps the geometry it had. Measured before the fix at 1280x800: the
       canvas went 197px wide to 300 and the outline stayed put, landing at 0.33 across the frame
       instead of dead centre on the layer.
       Called explicitly rather than observed: a ResizeObserver on #preview logs zero callbacks in the
       browser this is developed and tested against, which is why the same fix was written and reverted
       once already. */
    const stageResized = () => {
      if (FM.canvasEdit && FM.canvasEdit.stageResized) FM.canvasEdit.stageResized();
      /* …AND THE PREVIEW ITSELF (BUG-HUNT, the entry queue 284 named as "the same root cause, so fix
         both together rather than twice"). Nothing re-ran resizeCanvas when the stage changed size —
         there is no window resize hook for it anywhere in the codebase — so a zoomed preview kept a
         pinned wrap box and rendered stretched, and even unzoomed the backing store stayed at a stale
         resolution (measured: 961x1709 painted every frame where 367x653 was correct, 6.8x the pixels).
         It goes through the SAME door as the selection gizmo for the same reason that door exists: the
         ResizeObserver this was originally written around fires in neither browser available here, which
         is why the fix was attempted and reverted once already. `refreshPreviewScale` debounces 120ms,
         so a drag re-measures once at the end rather than reallocating per frame. */
      if (FM.refreshPreviewScale) FM.refreshPreviewScale();
    };

    const clampH = (h) => {
      const vh = window.innerHeight;
      const ceil = vh >= 504 ? Math.round(vh * 0.72) : Math.max(150, Math.round(vh * 0.46));
      return Math.max(150, Math.min(ceil, h));
    };
    FM.clampTimelineH = clampH;   // exposed so the suite tests the clamp that actually runs, not a copy of it
    /* ⚠️ queue 808: `--tl-h` CANNOT BE READ BACK WITH getComputedStyle. A custom property is not resolved
       unless it has been registered, so getPropertyValue hands back the token stream the stylesheet wrote
       — measured on a fresh profile at 1280x800: "clamp(232px, 30vh, 300px)" — and parseInt of that is
       NaN. All four readers below then fell to their fallback of 232 while the real band was 240 (300 on
       a 1080p window; 40 more wherever the transport hangs its band under the row, queue 801/970). Measured
       consequences, all three from this one line-pattern: a 10px drag DOWN on the add menu's handle
       detached the panel at 232px inside a 240px row and opened an 8px strip of bare background above it;
       a CLICK on the timeline divider persisted 232, so the next load opened with a shorter band than the
       one he left; and the window-resize re-clamp never ran at all, because `if (cur)` is false for NaN.
       The band's grid ROW is the honest source and #timeline-panel fills it in every PC layout — including
       while the inspector floats out of it, which is exactly when the floor is needed. The inline value is
       trusted first because it is the record that a drag set this height on purpose. */
    const bandH = () => {
      const inline = parseInt(root.style.getPropertyValue('--tl-h'), 10);
      if (inline) return inline;
      const tp = document.getElementById('timeline-panel');
      const h = tp ? Math.round(tp.getBoundingClientRect().height) : 0;
      return h || 232;
    };
    FM._bandH = bandH;            // suite seam: the tests read the height the app reads
    let saved = 0;
    try { saved = parseInt(localStorage.getItem('fm_tl_h') || '', 10) || 0; } catch (_) {}
    if (saved && !isPhone()) root.style.setProperty('--tl-h', clampH(saved) + 'px');
    /* SHARED BY BOTH RESIZERS (queue 244). The snap belongs to the LINE between the two, not to one
       handle: "if you start dragging it back down and hit the level of the timeline it should pause and
       snap for a second, showing a little blue flash… and also dragging the timeline brings the add menu
       with it… until you reach to where the add menu is at then it will do the same thing but the other
       way around by snapping them back together." One flag, one flash, so a gesture from either side
       cannot fire it twice or leave the other side unable to. */
    const STICK244 = 9;
    let snapFlashed = false;
    const flashDivider = () => {
      if (snapFlashed) return;
      snapFlashed = true;
      const p = document.getElementById('inspector-panel');
      if (!p) return;
      p.classList.remove('am-snap'); void p.offsetWidth; p.classList.add('am-snap');
      setTimeout(() => p.classList.remove('am-snap'), 420);
    };
    const amHeightNow = () => parseInt(getComputedStyle(root).getPropertyValue('--am-h'), 10) || 0;
    /* queue 805: the Effects/Filters/Audio browser is a fixed overlay pinned to the panel's rect ONCE at
       open and re-placed only on a canvas or window resize — a float causes neither, so every write that
       moves the panel tells the sheet to follow.
       ⚠️ AND IT IS A FAMILY, NOT ONE ELEMENT — queue 866, which is queue 811 a second time in a second
       menu. Ezra: *"The timeline options menu on PC is kind of glitchy because if you move the timeline
       up and down while it's active it doesn't move with it. The view options menu moves with it and it's
       great but the timeline view options doesn't get altered and it just kinda end up going on top of
       other stuff and really buggy."*
       He names the working case himself, and the reason it works is that the view RAIL is laid out in CSS
       against the stage, so it follows the band for free. The ⚙ pop-up (`#opt-bar`) does NOT: its height
       and its ceiling are MEASURED in `FM.fitBarsTogether` from the panel's own rect and the stage's top,
       and that function only ran on a bar opening/closing and on `window resize`. Dragging the divider is
       neither — the band moves, `--tl-h` is rewritten, and the pop-up keeps the geometry it was given
       when it opened. That is "it just kinda ends up going on top of other stuff".
       🔑 SO THIS IS ONE HELPER FOR EVERYTHING PINNED TO THE BAND, rather than a second one-liner beside
       the first. The recurring defect in this codebase is a family rule that misses a member (#647, #864,
       #883, and now this) — and the shape that causes it is exactly a list of individual follow-up calls
       that a later feature forgets to join. Anything that measures itself against the timeline band goes
       in HERE, and then every writer of `--tl-h` gets it without knowing it exists. */
    const bandMoved = () => {
      try { if (FM.fxSheetReplace) FM.fxSheetReplace(); } catch (_) {}       // queue 805/811 — the fx browser sheet
      try { if (FM.fitBarsTogether) FM.fitBarsTogether(); } catch (_) {}     // queue 866 — the ⚙ timeline-options pop-up
      /* queue 970 review K1: the cards that pop out of the far run's buttons (? · notes · the cog · Export). They are placed on
         their own open and on a window resize, and #970's band drops those buttons a frame AFTER the resize (or with no resize
         at all): 40px on a dragged timeline height, which the panel does not grow by. So an open card stayed hung off the row
         the button had left. The cog's pair is placed by its own code,
         so it has its own door; the other three, and the cog's tail, re-run the placement popfrom.js keeps on the card. */
      try { if (FM.canvasPairFollow) FM.canvasPairFollow(); } catch (_) {}
      document.querySelectorAll('.pop-card').forEach(c => { try { if (c._popPlace && c.getClientRects().length) c._popPlace(); } catch (_) {} });
    };
    const amSheetFollow = bandMoved;   // the old name, kept so every existing call site still reads right
    /* …AND ONE DOOR FOR A BAND THAT CHANGES HEIGHT ON ITS OWN (queue 970 review). Above 1226px pcTransportRoom hangs the far
       run in #801's band by MEASURING, so `.t-band` (and the 40px of --tl-h it carries) can arrive a frame after every
       window resize listener has run, or with no resize at all: switching editor, a Viewer's role, the first open. That
       moves the stage and the band exactly as a divider drag does, so it gets what a drag gets: the stage's own follow-ups
       (the selection outline, the preview's scale) and everything pinned to the band (the fx browser sheet, the ⚙ pop-up).
       One door, so a later member of either family joins it without anyone remembering this caller. */
    FM.tlBandResized = () => {
      /* K2: a raised add menu's floor is the band's height, which just changed; the window resize that re-clamps it ran first */
      try { if (document.body.classList.contains('am-floating') && FM.clampAddMenuH) { const h = amHeightNow(), c = FM.clampAddMenuH(h); if (c !== h) root.style.setProperty('--am-h', c + 'px'); } } catch (_) {}
      try { stageResized(); } catch (_) {}
      bandMoved();
    };

    let dragging = false, startY = 0, startH = 0;
    rez.addEventListener('pointerdown', (e) => {
      if (isPhone()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragging = true; startY = e.clientY; snapFlashed = false;
      const panel = document.getElementById('timeline-panel');
      startH = panel ? panel.getBoundingClientRect().height : 232;
      document.body.classList.add('tl-resizing');
      try { rez.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    rez.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      // Same lost-pointer hole as the add-menu resizer above — see the note there. (queue 511)
      if (e.pointerType === 'mouse' && e.buttons === 0) { end(); return; }
      const want = clampH(startH + (startY - e.clientY));   // drag UP → taller timeline
      /* THE OTHER DIRECTION (queue 244, the clause that was left unbuilt at v8.30): "dragging the
         timeline brings the add menu with it unless they arent connected, until you reach to where the
         add menu is at then it will do the same thing but the other way around by snapping them back
         together."
         While they are connected — the add menu is not floating — this needs nothing at all: they are
         one grid row, so the timeline's height IS the add menu's. The case to build is the raised one.
         Coming UP into a floating menu, the timeline holds at the menu's height and flashes the same
         divider, and only once the pointer has travelled the same 9px past it do the two re-couple:
         the float drops and from there one height moves both. Mirrors the add menu's own rule with the
         roles swapped, which is exactly how he described it. */
      const amH = document.body.classList.contains('am-floating') ? amHeightNow() : 0;
      if (amH && want >= amH) {
        flashDivider();
        if (want <= amH + STICK244) { root.style.setProperty('--tl-h', amH + 'px'); return; }
        if (FM.dropAddMenuFloat) FM.dropAddMenuFloat();     // snapped back together
      }
      root.style.setProperty('--tl-h', want + 'px');       // pure CSS-grid resize — no timeline reflow needed (height doesn't touch clip-x / pps math)
      stageResized();
      /* queue 811: …AND THE OPEN EFFECTS MENU COMES WITH IT. v15.89 stopped a press here from closing
         the browser and taught the ADD MENU's drag to re-place the sheet, but not this one. The sheet
         is a fixed overlay pinned to the panel's rect at open, and its only other trigger is a canvas
         resize — which a band-height change does NOT cause when the canvas is width-bound, so it stayed
         where it was while the band moved out from under it. */
      amSheetFollow();
    });
    const end = () => {
      if (!dragging) return;
      dragging = false; document.body.classList.remove('tl-resizing');
      /* queue 808: the INLINE value, not the computed one — it is set only when a drag (or the startup
         restore) actually chose a height, so a press-and-release that moved nothing now persists nothing
         instead of writing the 232 that parseInt produced from the stylesheet's clamp(). */
      const cur = parseInt(root.style.getPropertyValue('--tl-h'), 10);
      try { if (cur) localStorage.setItem('fm_tl_h', cur); } catch (_) {}
      amSheetFollow();                                   // queue 811: and once more where the drag lands
    };
    rez.addEventListener('pointerup', end);
    rez.addEventListener('pointercancel', end);

    /* ---- The ADD MENU drags independently, over the canvas (queue 244) -------------------------
     * His words: "Make it so you can seperatly drag up and down the add menu, on pc, but you cant
     * drag lower than what the timeline is dragged too… if you keep dragging down it drags the
     * timeline down with it… when dragging the add menu seperatly it shouldnt push the canvas to be
     * smaller but just go over the canvas."
     *
     * THAT LAST CLAUSE IS A STRUCTURAL REQUIREMENT, NOT A PREFERENCE, and measuring is what showed
     * it: in the Studio layout the inspector band and the timeline are not two things with two
     * heights — they are THE SAME GRID ROW (measured at 1280x800: both at top 616, both 264 tall,
     * 0px apart in either). So "raise the add menu while the timeline stays put" is impossible
     * inside the grid. The only way it can work at all is for the menu to leave the grid and float
     * above the stage, which is exactly what he asked for.
     * So: while dragged above the floor the panel is absolutely positioned against #app and its grid
     * slot keeps the undragged height, so nothing reflows and the canvas never shrinks. The floor is
     * the CURRENT --tl-h, read rather than re-measured — one source of truth. Pushed back down onto
     * that floor it sticks for a beat and flashes the divider; pushed past the sticky threshold it
     * writes --tl-h instead, and the timeline follows.
     * Built with the effects browser in mind, which he says is coming: "the add menu is going to
     * become a tall, resizable browser that must never cover the canvas". */
    const amRez = document.getElementById('am-resizer');
    if (amRez) {
      const STICK = STICK244;             // px of travel past the floor before the two couple (draw-tool's snapCursor uses the same idea)
      const amFloor = () => bandH();          // queue 808: measured, never parsed out of the custom property
      const amClamp = (h) => {
        const vh = window.innerHeight;
        /* queue 958 — UP TO THE TOP OF THE WINDOW, WHEREVER THE TIMELINE IS. Ezra, 26 Sep: *"You should be able to drag it
           like up to like the top of the screen, honestly. So it covers up the whole side of the screen. But you know, it, no
           matter where the timeline is."*
           The ceiling this replaces was max(0.62·vh, the TIMELINE's own ceiling): queue 512 tied the two together so the
           menu could never stop lower alone than it could with the timeline, and that tie is his "still bound to how high the
           timeline is" — measured with the real drag, the menu stopped at 576 of an 800px window (top at y=224) at 900 and
           1280 wide, and at 778 of 1080 (y=302) at 1920, identically with the timeline at its min, its default and its max.
           Nothing above it needs protecting on PC: #topbar is display:none there, and Back / ? / notes / settings / Export
           live in the transport row, inside the band the menu rises out of. So it may rise until its HANDLE — which hangs
           above the panel's top edge — reaches the window's top; any higher and the handle is off screen and the menu could
           never be pulled back down. --am-bottom is the gap the band leaves under it (0 in every PC layout measured; read so
           a band that ever sits higher still stops right). Queue 512's rule holds by construction: this is never below the
           timeline's own ceiling (0.72·vh at most). */
        const below = parseInt(root.style.getPropertyValue('--am-bottom'), 10) || 0;
        const ceil = Math.max(200, vh - below - (amRez.offsetHeight || 9));
        return Math.max(amFloor(), Math.min(ceil, h));
      };
      FM.clampAddMenuH = amClamp;         // exposed so the suite tests the clamp that runs, not a copy
      /* No layout test any more (queue 293): there is one desktop layout, so "not a phone and the band
         is showing the add menu" is the whole condition. */
      /* ⚠️ queue 804 REVERSED queue 511 clause 1. `studioAdd()` used to gate the handle, the resize drop
         and the selection drop on "the panel is showing the ADD MENU", so tapping a layer or opening the
         Effects browser snapped a raised band straight back into the grid. Ezra, 6 Sep: "whenever I open
         it, it forces the timeline and the ad menu or, like, inspector menu to be connected. It doesn't
         let them stay detached, so fix that." 511's reason for dropping it was real — the handle was
         `display: none` outside the add menu, so a raised inspector was stuck tall with no way down — and
         that is what changed: `#am-resizer` is now shown on the band's inspector column in EVERY state
         (styles.css, "queue 804"), so the float can persist and always be pulled back down. The only
         thing that still drops it is the phone layout, where the float does not exist. */
      let amDrag = false, amStartY = 0, amStartH = 0, amStuck = 0;
      /* PIN THE SLOT BEFORE LEAVING IT. The panel floats while it is raised, and a floating box needs
         to be told where its other three edges are or it resolves against the page — which is what it
         did, spanning the whole window and covering the timeline. Measured here, while the panel is
         still IN the grid, so these are its real column: only the top edge is left free to move.
         Re-read on every pointerdown rather than cached, because the column moves when the window is
         resized or the inspector is widened. */
      const amPinSlot = () => {
        const p = document.getElementById('inspector-panel');
        if (!p) return;
        const r = p.getBoundingClientRect();
        /* queue 814: A HIDDEN PANEL MEASURES ZERO. While the text editor or the drawing tool is up the PC
           rules set `#inspector-panel { display: none !important }`, so every edge of this rect is 0 — and
           a window resize during either one re-pinned a raised band to left:0, width:0, i.e. nowhere.
           Keeping the last good pin is right: the panel is not on screen to need a new one, and it comes
           back to the column it left. */
        if (!r.width || !r.height) return;
        root.style.setProperty('--am-left', Math.round(r.left) + 'px');
        root.style.setProperty('--am-width', Math.round(r.width) + 'px');
        root.style.setProperty('--am-bottom', Math.round(window.innerHeight - r.bottom) + 'px');
      };
      /* ═══ AND RE-PIN WHEN THE WINDOW CHANGES SIZE (queue 478).
       * Ezra: *"Just had a glitch where a black bar appeared between the add menu and the timeline"*.
       * Reproduced at 1440x900: raise the panel, widen the window to 1800, and the panel is still
       * `position: fixed` at the column it measured on POINTERDOWN — 346px wide — while the grid's
       * column has moved out to 400. The 54px between them is bare `#app` with a transparent
       * background, which paints as a black bar exactly where he says. Narrowing does the mirror
       * image and the panel OVERLAPS the timeline by 46px instead.
       * The pin comment three lines up already knew the column moves on resize; the answer it reached
       * was to re-read on every pointerdown, which covers picking the drag up again and not the window
       * changing under a panel that is ALREADY raised.
       * Measuring has to happen with the panel back in the grid — while it floats, its rect IS the
       * stale pin, so re-reading it would just re-pin the wrong numbers. Dropping the class, forcing
       * layout and restoring it happens inside one frame, so nothing paints in between. */
      const amRepin = () => {
        if (!document.body.classList.contains('am-floating')) return;
        const p = document.getElementById('inspector-panel');
        if (!p) return;
        document.body.classList.remove('am-floating');
        amPinSlot();                        // its getBoundingClientRect forces the grid layout for us
        document.body.classList.add('am-floating');
      };
      FM._amRepin = amRepin;                // suite seam: the defect is geometry after a resize
      window.addEventListener('resize', amRepin);

      amRez.addEventListener('pointerdown', (e) => {
        if (isPhone()) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        amDrag = true; amStartY = e.clientY; amStuck = 0; snapFlashed = false;
        const p = document.getElementById('inspector-panel');
        amStartH = p ? p.getBoundingClientRect().height : amFloor();
        amPinSlot();                        // measured in the grid, before anything floats
        document.body.classList.add('am-resizing');
        try { amRez.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
      });
      amRez.addEventListener('pointermove', (e) => {
        if (!amDrag) return;
        /* ⚠️ THE BUTTON CAME UP AND WE NEVER HEARD (queue 511 clause 2, same shape as queue 541).
           If the pointer is lost without a `pointerup` or `pointercancel` — a browser-stolen pointer, an
           OS window switch, a right-click — `amDrag` stays true forever. Measured: after that, EVERY
           ordinary mouse move went on resizing the panel with no button held, 432 → 492 → 232px, and it
           dragged the timeline down to 150 on the way. The panel simply follows the mouse around the
           screen. That is his "really weird and inconsistent and random" as literally as it gets.
           Scoped to a MOUSE on purpose. For a mouse, `buttons === 0` mid-drag is impossible unless the
           release was missed, so it is proof rather than a guess. A touch reports 1 while the finger is
           down and delivers no moves after it lifts, so this can never cut a real touch drag short —
           which is the failure mode queue 541 hit when a blanket `buttons === 0` test reddened two trim
           tests, and the reason that one settled on the softer signal instead. */
        if (e.pointerType === 'mouse' && e.buttons === 0) { amEnd(); return; }
        const want = amStartH + (amStartY - e.clientY);       // drag UP → taller menu
        const floor = amFloor();
        if (want >= floor) {
          /* Above the floor: float, and leave the grid alone. amStuck resets so coming back down has
             to earn the coupling again — otherwise one deep drag would leave the two permanently
             joined and the menu could never be raised a second time. */
          amStuck = 0;
          root.style.setProperty('--am-h', amClamp(want) + 'px');
          document.body.classList.add('am-floating');
          stageResized();
          amSheetFollow();
        } else {
          // At or below the floor. Hold here until the pointer has travelled STICK past it.
          amStuck = floor - want;
          root.style.setProperty('--am-h', floor + 'px');
          flashDivider();
          if (amStuck > STICK) {
            document.body.classList.remove('am-floating');
            root.style.setProperty('--tl-h', clampH(floor - (amStuck - STICK)) + 'px');
            stageResized();
          }
          amSheetFollow();
        }
      });
      const amEnd = () => {
        if (!amDrag) return;
        amDrag = false;
        document.body.classList.remove('am-resizing');
        /* ⚠️ THE PANEL'S OWN HEIGHT IS NOT PERSISTED, AND THAT IS NOW DELIBERATE (queue 511).
           It used to be written to `fm_am_h` here on every drag — and **nothing in the app has ever read
           that key**. A dead write is worth removing on its own, but there is a stronger reason now: the
           raised state is TRANSIENT by design, dropped the moment the panel stops showing the add menu
           (see FM.syncAddMenuFloat). Restoring a height across a reload would put the panel back up
           while contradicting the rule that just took it down, which is more of the inconsistency this
           queue item is about, not less.
           The TIMELINE's height is persisted and always has been — that one is read back at startup. If
           he wants the panel to remember its height too, that is a real feature and a decision for him,
           not something to resurrect by leaving a write nobody reads. */
        try { const tl = parseInt(root.style.getPropertyValue('--tl-h'), 10); if (tl) localStorage.setItem('fm_tl_h', tl); } catch (_) {}   // queue 808: inline only — see bandH
      };
      amRez.addEventListener('pointerup', amEnd);
      amRez.addEventListener('pointercancel', amEnd);
      /* The menu must never be left floating over a canvas it is no longer showing — closing the add
         menu, or switching layout, drops it back into the band. */
      FM.dropAddMenuFloat = function () {
        document.body.classList.remove('am-floating');
        root.style.removeProperty('--am-h');
        ['--am-left', '--am-width', '--am-bottom'].forEach(v => root.style.removeProperty(v));
        amSheetFollow();
      };
      /* queue 807: a window that shrinks under a raised panel used to leave --am-h where the drag put it,
         so the handle could end up above the screen with no way to reach it; re-clamped by amClamp — the
         same rule the drag obeys (queue 958: up to the window's top, handle on screen) — and the sheet
         told to follow. */
      window.addEventListener('resize', () => {
        if (isPhone()) { FM.dropAddMenuFloat(); return; }
        if (!document.body.classList.contains('am-floating')) return;
        const h = amHeightNow(), c = amClamp(h);
        if (c !== h) root.style.setProperty('--am-h', c + 'px');
        amSheetFollow();
      });
      /* ⚠️ …AND A SELECTION CHANGE IS THE CASE THAT WAS MISSING (queue 511 clause 1).
         The comment above `dropAddMenuFloat` states the rule plainly — "the menu must never be left
         floating over a canvas it is no longer showing" — and it was enforced for a window resize and a
         layout switch, but NOT for the one thing that happens constantly: selecting a layer. The panel
         only shows the add menu while NOTHING is selected, so tapping any layer swaps its contents.
         Measured: raise the add menu to 582px, then select a layer. The panel stays floating at 582px
         over the canvas while showing the layer's category list instead of the add menu — and
         `#am-resizer` is `display: none` in that state, because it only appears alongside the add menu.
         **So the panel is stuck tall over the canvas with no handle to pull it back down.** Deselecting
         does not clear it either; nothing does, short of a window resize.
         That is his *"very inconsistent and bugs a lot depending on what order you do stuff"* — the same
         two taps in the other order behave completely differently.
         Checked on the one path every selection change already runs through, rather than at each of the
         dozen call sites that can change what is selected. */
      FM.syncAddMenuFloat = function () {
        if (!document.body.classList.contains('am-floating')) return;
        if (!isPhone()) return;             // queue 804: a raised band stays raised whatever it shows — the handle is always there now
        FM.dropAddMenuFloat();
        stageResized();
      };
    }
    /* A WINDOW RESIZE OR A PHONE ROTATION IS A STAGE RESIZE TOO, and it is the case the BUG-HUNT entry
       leads with ("rotate the phone / resize the window / open the on-screen keyboard"). Kept separate
       from the clamp below, which is desktop-only — this half matters most on a phone. */
    window.addEventListener('resize', () => { stageResized(); });
    // window shrank below a stored height → re-clamp so the timeline can't exceed the viewport
    window.addEventListener('resize', () => {
      if (isPhone()) return;
      const cur = bandH();        // queue 808: was NaN for a stylesheet band, so this never ran at all
      if (cur) { const c = clampH(cur); if (c !== cur) root.style.setProperty('--tl-h', c + 'px'); }
    });
  }

  function init() {
    if (FM.settings) FM.settings.init();   // preferences first — layer durations and demo mode read them straight away
    canvas = document.getElementById('preview');
    canvas.__fmKeep = true;   // #1392: it draws the same moment again and again, so a picture that stands still is worked out once (js/compositor.js, stillLine)
    ctx = canvas.getContext('2d');
    readoutEl = document.getElementById('time-readout');
    dropHint = document.getElementById('drop-hint');
    watchClapper();   // queue 974: the clapper's timing and line colour, one at random
    setupTimelineResizer();
    /* TAP THE TIMECODE → PLAY / PAUSE (queue 364 clause 1). Ezra drew an arrow from the ▶ down to the
       pill: "Make it so that the play button is now the project time pill and when you press on it it
       pauses and plays the project."
       The benchmark gesture this tap used to carry has MOVED to the top of the playhead (clause 3), which
       had to happen in the same release — it was the only way to add one on a phone.
       Double-click (type a time) and hold (pin the thumbnail) are unchanged: neither collides with a tap,
       and both are already how you reach them. */
    readoutEl.style.cursor = 'pointer';
    readoutEl.title = 'Tap: play / pause · double-click: type a time · hold: loop playback on/off';
    /* #1389 (21): its name stays the time; what a tap, a double-click and a hold do is its description, a hidden line a screen reader
       reads after the name ("00:00:05, button, Tap: play / pause…"), where the title alone is not read everywhere */
    if (!document.getElementById('time-readout-how')) {
      const how = document.createElement('span');
      how.id = 'time-readout-how'; how.hidden = true;
      how.textContent = 'Tap: play / pause · double-click: type a time · hold: loop playback on/off';
      document.body.appendChild(how);
    }
    readoutEl.setAttribute('aria-describedby', 'time-readout-how');
    let tcTapTimer = null;
    // HOLD the timecode → pin the current frame as the project thumbnail (suppresses the trailing tap so
    // it doesn't also drop a benchmark).
    let tcLp = null, tcLpFired = false, tcDown = null;
    readoutEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      tcDown = { x: e.clientX, y: e.clientY }; tcLpFired = false;
      clearTimeout(tcLp);
      /* ⚠️ HOLD = LOOP, NOT THUMBNAIL (queue 536 clause 1). Ezra: *"The play button now sets the projects
         thumbnail but it should function like it used to where it would activate looped playback"*.
         Queue 364 made this pill the play button and moved the benchmark gesture off it, but the
         thumbnail hold was left behind — so the control that IS the play button had a hold that did
         something unrelated to playing. The thumbnail hold is not lost: it moves to the bookmark button
         on the playhead (clause 2), which is where he asked for it.
         `syncLoopUI` rather than just flipping the flag — there are two loop buttons on screen
         (#btn-loop and #vb-loop) and a `loop-on` class on the play control, and a hold that changed the
         behaviour without lighting them would be a state you cannot see. */
      tcLp = setTimeout(() => {
        tcLp = null; tcLpFired = true;
        if (tcTapTimer) { clearTimeout(tcTapTimer); tcTapTimer = null; }
        FM.loop = !FM.loop;
        if (typeof syncLoopUI === 'function') syncLoopUI();
        if (FM.toast) FM.toast(FM.loop ? 'Looped playback ON' : 'Looped playback off', 1400);
      }, 550);
    });
    readoutEl.addEventListener('pointermove', (e) => { if (tcDown && Math.hypot(e.clientX - tcDown.x, e.clientY - tcDown.y) > 8) { clearTimeout(tcLp); tcLp = null; } });
    const tcLpEnd = () => { clearTimeout(tcLp); tcLp = null; tcDown = null; };
    readoutEl.addEventListener('pointerup', tcLpEnd);
    readoutEl.addEventListener('pointercancel', tcLpEnd);
    readoutEl.addEventListener('click', () => {
      if (tcLpFired) { tcLpFired = false; return; }   // the hold already handled this press
      if (tcTapTimer) return;                       // second click of a double-tap → ignore here
      /* A STOP LANDS ON THE TAP (queue 690, fifth hunt). The wait below applied to stopping as well, so every
         tap that stopped playback let it run on 240 ms — about 7 frames — past the moment he tapped: on the
         phone this pill is the only play button, so he could never stop on a beat. The wait is only there so
         a double-click cannot START playback; a double-click that pauses is what the dblclick handler does
         anyway. So a stop happens now, and the same 240 ms window is still held open, doing nothing, so the
         second tap of a double-tap is ignored exactly as before rather than starting it again. */
      if (FM.playing) {
        FM.pause();
        tcTapTimer = setTimeout(() => { tcTapTimer = null; }, 240);
        return;
      }
      // …and the 240ms wait stays for STARTING, because a double-click must not also start playback on its way past.
      tcTapTimer = setTimeout(() => { tcTapTimer = null; if (FM.togglePlay) FM.togglePlay(); }, 240);
    });
    /* THE PLAYHEAD'S TOP IS WHERE BOOKMARKS LIVE NOW (queue 364 clause 3). Its own element, because
       #tl-centerline is pointer-events:none and its triangle is a ::before that cannot take events.
       Wired here rather than in timeline.js so it sits beside the gesture it replaced — one place to
       read if "how do I add a bookmark" is ever asked again. */
    const headTap = document.getElementById('tl-headtap');
    if (headTap) {
      /* HOLD IT → PIN THE THUMBNAIL FRAME (queue 536 clause 2). Ezra: *"make the book mark button that
         now exists as the playhead actually be holdable to set thumbnail"*. Clause 1 freed that gesture
         off the play pill, and this is where he asked for it — which makes sense: both things this
         button does are about marking the frame you are parked on.
         Same shape as the pill's hold so the two feel identical: 550ms, cancelled by an 8px drag, and it
         suppresses the trailing click so a hold never also drops a bookmark. */
      let hLp = null, hFired = false, hDown = null, hPressT = null;
      const hEnd = () => { clearTimeout(hLp); hLp = null; hDown = null; };
      headTap.addEventListener('pointerdown', (e) => {
        e.stopPropagation();   // must not start a scrub, or the line jumps out from under the finger
        hPressT = null;        // a press that never became a click must not leave its time for the next one
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        hDown = { x: e.clientX, y: e.clientY }; hFired = false;
        /* A BEAT IS MARKED WHERE THE FINGER LANDS (queue 690). Marking a song is: press play, tap this on
           every beat. The bookmark is dropped by the CLICK below, which fires when the finger LIFTS — so
           while the song played every mark landed a tap's length late (the hunt measured 4-5 frames), a cut
           on it trailed the music, and the same beat marked with M on PC (keydown, the press itself) landed
           somewhere else. The time is taken here, at the press, and used only while playing: parked, the
           playhead has not moved between press and lift, so there is nothing to correct. */
        hPressT = FM.playing ? FM.time : null;
        clearTimeout(hLp);
        hLp = setTimeout(() => { hLp = null; hFired = true; if (FM.setThumbnailFrame) FM.setThumbnailFrame(); }, 550);
      });
      headTap.addEventListener('pointermove', (e) => { if (hDown && Math.hypot(e.clientX - hDown.x, e.clientY - hDown.y) > 8) { clearTimeout(hLp); hLp = null; } });
      headTap.addEventListener('pointerup', hEnd);
      headTap.addEventListener('pointercancel', hEnd);
      headTap.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();          // never let it fall through to a scrub
        const pressT = hPressT; hPressT = null;            // one press, one use — a keyboard click has no press and marks NOW
        if (hFired) { hFired = false; return; }            // the hold already handled this press
        /* queue 921 S7 review: parked on a comment, the head IS that comment's mark (it covers it), so the
           tap opens it — it used to drop a bookmark on top of it instead. */
        const CMx = FM.collab && FM.collab.comments;
        const cmAt = CMx && CMx.installed && CMx.installed() && CMx.atHead ? CMx.atHead() : null;
        if (cmAt) { CMx.open({ at: cmAt }); return; }
        if (FM.toggleMarkerAtPlayhead) FM.toggleMarkerAtPlayhead(pressT);
      });
      headTap.title = 'Tap: add or remove a bookmark here · hold: set this frame as the project thumbnail';
    }
    // double-click the time readout to type an exact playhead time
    readoutEl.addEventListener('dblclick', () => {
      if (tcTapTimer) { clearTimeout(tcTapTimer); tcTapTimer = null; }   // cancel the pending play/pause tap
      const input = document.createElement('input');
      input.className = 'time-edit'; input.type = 'text'; input.value = FM.time.toFixed(2);
      readoutEl.style.display = 'none'; readoutEl.parentNode.insertBefore(input, readoutEl);
      const done = () => { if (!input.parentNode) return; const v = parseFloat(input.value); if (!isNaN(v)) { FM.pause(); FM.setTime(Math.max(0, Math.min(FM.scene.project.duration, v))); } input.remove(); readoutEl.style.display = ''; updateReadout(); };
      input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(); else if (ev.key === 'Escape') { input.remove(); readoutEl.style.display = ''; } });
      input.addEventListener('blur', done);
      input.focus(); input.select();
    });

    resizeCanvas();
    FM.timeline.init();
    FM.inspector.init();
    FM.canvasEdit.init();
    if (FM.drawTools) FM.drawTools.init();   // freehand / vector drawing overlay + toolbar
    refreshAll();
    if (FM.history) FM.history.reset();
    if (FM.storage && FM.storage.clipBack) FM.storage.clipBack();   // #1412: what he copied the last time is there to paste, whether his last project opens or not
    if (FM.storage) FM.storage.load().then(restored => {
      if (restored && FM.history) FM.history.reset();
      if (FM.home) {
        FM.home.init();
        // Land on the home screen ONLY if that's where the user last was. A refresh (or the
        // version-label force-update, which reloads on a fresh URL) drops them straight back into
        // the project they were editing — home.js writes 'fm.view' on every open/close. The
        // restored-project guard keeps a deleted/first-boot project from opening an empty editor.
        let lastView = null; try { lastView = localStorage.getItem('fm.view'); } catch (e) {}
        /* queue 942: …but NOT when the app has just been opened. His words: "every time you load into the app for the first
           time like in the loading screen plays it puts you in the home menu not in your project". A reload inside the same
           session (the version chip's update, a pull-to-refresh) still drops him back where he was. Since #1180 the intro
           plays once more on a NEW build in the same session (fm.splashed holds the build), but that is not a first load:
           FM_FIRST_LOAD reads fm.session, so the update chip's reload plays the intro over his project, never over Home.
           The project stays loaded behind Home, marked OPEN, one tap away. */
        const firstLoad = window.FM_FIRST_LOAD !== false;
        if (firstLoad || !(restored && lastView === 'editor')) FM.home.open();
        /* #1233: a reload inside a project that another window has open now: the card about it, over Home. At a first start
           nothing is asked: he is on Home anyway, and the project's card asks when he taps it. */
        const wanted = FM.storage.wanted ? FM.storage.wanted() : null;
        if (wanted && !firstLoad && !restored && lastView === 'editor') FM.home._openProject(wanted);
        if (FM.storage.sayLost) FM.storage.sayLost();
      }
      window.FM_LANDED = true;   // #1223: the splash holds its finished logo until here, so it never uncovers a half-booted page (index.html)
      /* ⚠️ WARN ABOUT THE PROJECT HE IS ACTUALLY IN (queue 487). `warnOversizeProject` had exactly one
         caller — `projects.open()` — and a refresh does not go through it: the boot above restores the
         last document and drops him straight back into the editor. So the one case the warning exists
         for, his 12.2-megapixel project resumed on his phone, was the one case it stayed silent for.
         He could only ever see it by opening a DIFFERENT project and coming back to this one.
         Only when he has actually landed in the editor — on Home there is no project to be too big,
         and `projects.open()` still covers what he opens from there. */
      FM._warnOversizeAfterLanding(restored);
      /* queue 921 S6 (§14.2 step 3): an invite link that opened the app was stashed by collab-core.js at
         parse time; it is picked up here, once Home exists to fall back to. A no-op with no invite. */
      if (FM.collab && FM.collab.ui && FM.collab.ui.afterBoot) { try { FM.collab.ui.afterBoot(); } catch (e) {} }
      // Seed the Media library from media already sitting in existing projects, THEN sweep — the
      // sweep's keep-set reads the library, so seeding first is what stops it eating those blobs.
      if (FM.mediaLib) { FM.mediaLib.backfill(); FM.mediaLib.repairBackfilled(); FM.mediaLib.repairMisfiledVideos(); }   // heal indexes poisoned before the fix
      if (FM.projects) FM.projects.pruneOrphans();   // boot sweep of orphaned media blobs
    }).catch(err => {
      // ONE unopenable document must never cost the user every OTHER project. FM.home.init() lives
      // inside the .then() above, so anything load() throws used to skip it entirely: the editor sat
      // over a document it could not draw, with no way back to the project browser — measured on both
      // v5.05 and v5.72 with a parent-cycled project (home.open() ran but the screen never appeared,
      // because init() had never built it). Whatever the cause, land on Home and say so.
      try { console.error('FreeMotion: project load failed', err); } catch (e) {}
      if (FM.home) { try { FM.home.init(); FM.home.open(); } catch (e) {} }
      window.FM_LANDED = true;
      /* #967: the boot has landed (on Home) — live collaboration holds every resume until it is told so. */
      if (FM.collab && FM.collab.ui && FM.collab.ui.markBooted) { try { FM.collab.ui.markBooted(); } catch (e) {} }
      // …and only SAY they are back at their projects if they actually are. init()/open() can throw
      // in their own right (a load that dies before FM.scene is usable takes home.init() with it),
      // and a toast that claims the screen is there when it is not sends someone hunting for a way
      // back that does not exist. Ask the DOM rather than trusting the two calls above.
      if (FM.toast) setTimeout(() => {
        const hs = document.getElementById('home-screen');
        const up = !!hs && !hs.classList.contains('hidden') && getComputedStyle(hs).display !== 'none';
        FM.toast(up ? 'That project could not be opened. You are back at your projects'
                    : 'That project could not be opened. Reload the app to get back to your projects.', 6000);
      }, 600);
      if (FM.mediaLib) { try { FM.mediaLib.backfill(); FM.mediaLib.repairBackfilled(); FM.mediaLib.repairMisfiledVideos(); } catch (e) {} }
    });
    else window.FM_LANDED = true;
    // ‹ crumb pill exits the Edit Group view

    // desktop: clicking the brand goes Home (mobile uses the ‹ back arrow)
    const brandEl = document.querySelector('#topbar .brand');
    if (brandEl) brandEl.addEventListener('click', (e) => { if (e.target.classList.contains('ver')) return; if (FM.home) FM.home.open(); });
    // The desktop back button (v6.13). Same ladder as the phone's #m-back, in the same order: a live
    // selection and an open group are things you are INSIDE, and back should leave the innermost one
    // first. Without this, pressing Back with a clip selected would jump you all the way out of the
    // project — which is the bug v5.71 fixed on the phone, and this button would have re-introduced.
    const backBtn = document.getElementById('btn-back');
    if (backBtn) backBtn.addEventListener('click', () => {
      if (FM.groupContext && FM.exitGroup) { FM.exitGroup(); return; }
      if (FM.home) FM.home.open();
    });
    /* THE CORNER DOOR (#1083, his pick B). A glass "‹ Projects" pill at the stage's top-left that shows while the mouse is
       in that corner, and presses the real back button, so it leaves a group first exactly as that does. No element sits
       over the corner while it is hidden: a transparent hover zone would eat clicks meant for a layer up there, so the
       reveal is read from the stage's own mousemove. Never while a button is held (a drag passing through), and only for
       a real mouse (styles.css hides it on touch and on phones). The real back button above is untouched. */
    const cornerBtn = document.getElementById('btn-back-corner'), stageEl = document.getElementById('stage');
    if (cornerBtn && stageEl && backBtn) {
      /* NOT HIS DOOR WHILE SOMETHING ELSE HAS THE SCREEN (#1083 audit). While a dialog or a sheet is up, while a tool owns
         the picture, or while anything is full screen, the pill does not light and a click on it presses nothing. Every
         question here is one the app already answers: the body classes its sheets and modes set, the dialogs' and
         browsers' own `hidden`, FM.fxSheetOpen() (which effects browser is open), FM.toolOwnsCanvas(), and
         FM.overlayOwnsScreen() (any full-screen surface, asked by geometry, so one added later is covered the day it is
         written). styles.css hides the pill under the same classes and dialogs, so a pill that was already lit goes the
         moment one of them arrives. And whatever the stylesheet hides it under is off too, so a screen that hides the
         pill from its own stylesheet block needs no name in this list. */
      const CORNER_OFF_BODY = ['home-open', 'set-open', 'add-open', 'cc-open', 'collab-card-open', 'text-editing', 'drawing'];
      const CORNER_OFF_IDS = ['export-dialog', 'export-overlay', 'canvas-dialog', 'fx-browser', 'afx-browser', 'el-browser'];
      const cornerOff = () => {
        const b = document.body.classList;
        if (CORNER_OFF_BODY.some(c => b.contains(c))) return true;
        if (CORNER_OFF_IDS.some(id => { const d = document.getElementById(id); return !!d && !d.classList.contains('hidden'); })) return true;
        if (document.fullscreenElement) return true;
        if (getComputedStyle(cornerBtn).display === 'none') return true;
        if (FM.fxSheetOpen && FM.fxSheetOpen()) return true;
        if (FM.toolOwnsCanvas && FM.toolOwnsCanvas()) return true;
        return !!(FM.overlayOwnsScreen && FM.overlayOwnsScreen());
      };
      cornerBtn.addEventListener('click', () => { if (!cornerOff()) backBtn.click(); });
      const fine = window.matchMedia('(min-width: 701px) and (hover: hover) and (pointer: fine)');
      let lit = false;
      /* …and a live session's people strip (.collab-people, the same corner, above the pill) steps right of the lit pill:
         the stage carries cb-lit and the pill's right edge, read from its layout box (offsets), not its sliding transform. */
      const light = (v) => {
        if (v === lit) return;
        lit = v; cornerBtn.classList.toggle('is-on', v);
        if (v) stageEl.style.setProperty('--cb-right', (cornerBtn.offsetLeft + cornerBtn.offsetWidth) + 'px');
        stageEl.classList.toggle('cb-lit', v);
      };
      stageEl.addEventListener('mousemove', (e) => {
        if (!fine.matches || (e.buttons && !lit)) { light(false); return; }
        const r = stageEl.getBoundingClientRect();
        const inCorner = e.clientX - r.left < 180 && e.clientY - r.top < 120;
        /* the gate is asked only inside the corner: overlayOwnsScreen hit-tests the screen, which is not for every move */
        light(inCorner && !cornerOff());
      }, { passive: true });
      stageEl.addEventListener('mouseleave', () => light(false));
      /* suite seam */
      FM._cornerBack = { lit: () => lit, off: cornerOff };
    }

    // top bar
    const fileInput = document.getElementById('file-input');
    document.getElementById('btn-import').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => { handleFiles(Array.from(fileInput.files)); fileInput.value = ''; });
    /* DISMISSING THE PICKER MUST UNSTAMP THE BATCH (#686). FM._wantAudioOnly says "this batch was asked
       for from the Audio tab", and it was consumed only by handleFiles — which never runs if the picker
       is cancelled. The stamp then sat there until the NEXT import, which arrived as a soundtrack with
       no picture. This covers every route rather than just the Add menu's: the timeline's own "Import
       media…" clicks this input directly, so a fix confined to pickFiles would have missed it. */
    fileInput.addEventListener('cancel', () => { FM._wantAudioOnly = false; });
    const txtBtn = document.getElementById('btn-add-text');   // removed from the toolbar (dup of the Add menu) — guard it
    if (txtBtn) txtBtn.addEventListener('click', () => FM.addTextLayer());
    const addBtn = document.getElementById('btn-add-layer');
    if (addBtn) addBtn.addEventListener('click', () => {
      const r = addBtn.getBoundingClientRect();
      const items = [
        { label: 'Rectangle', action: () => FM.addShapeLayer && FM.addShapeLayer('rect') },
        { label: 'Ellipse', action: () => FM.addShapeLayer && FM.addShapeLayer('ellipse') },
        { label: 'Camera', action: () => FM.addCameraLayer && FM.addCameraLayer() },
        { label: 'Adjustment layer', action: () => FM.addAdjustmentLayer && FM.addAdjustmentLayer() },
        { label: 'Controller (rig control)', action: () => FM.addNullLayer && FM.addNullLayer() },
      ];
      if (FM.contextMenu) FM.contextMenu.show(r.left, r.bottom + 4, items);
    });
    const capBtn = document.getElementById('btn-captions');
    if (capBtn) capBtn.addEventListener('click', () => FM.addCaptionLayer());
    /* THE BUTTON OPENS AND CLOSES IT (queue 925). Ezra, on PC: "the export menu doesn't go away when you click on it
       again it just keeps reopening like the button for it should make it close and open not just open". The card pops
       out of the button and `popFrom` lifts the button above the dialog's scrim so the two read as one object — which
       also means the second click reaches the BUTTON, not the scrim, and it only ever knew how to open. Same rule as the
       notepad's button (queue 762: tap again to close). */
    document.getElementById('btn-export').addEventListener('click', () => {
      const dlg = document.getElementById('export-dialog');
      if (dlg && !dlg.classList.contains('hidden')) { hideExportDialog(); return; }
      showExportDialog();
    });
    ['btn-notes', 'm-notes'].forEach(id => {   // the desktop bar's and the phone's (queue 171) — same panel, same handler
      const b = document.getElementById(id);
      if (b) b.addEventListener('click', () => { if (FM.notepad) (FM.notepad.toggle || FM.notepad.open)(); });   // queue 762: tap again to close
    });
    // Home's project ⋯ opens this same dialog, so it can't stay private to this module.
    FM.showExportDialog = showExportDialog;
    FM.exportSimple = function (o) { return showExportDialog(Object.assign({}, o, { fmSimple: true })); };   // Simple mode 2.7: Simple's Export list (js/simple-tools.js)
    /* Both "?" buttons open the same overlay — the desktop one and the phone one added in queue 248.
       One handler over both, rather than a second copy that could drift. */
    document.querySelectorAll('#btn-help, #m-help').forEach((b) => {
      b.addEventListener('click', () => { if (FM.shortcuts) FM.shortcuts.toggle(); });
    });
    const fitBtn = document.getElementById('btn-fit');
    if (fitBtn) fitBtn.addEventListener('click', () => FM.fitToContent());
    const onionBtn = document.getElementById('btn-onion');
    /* SAY WHAT HAPPENED (queue 111). Ezra: "when you press the snapping and onion skin buttons it
     * actually tells you on screen what happened." He picked exactly the right two toggles: guides and
     * loop show their result the instant you press them, but onion skin changes NOTHING unless there
     * is a neighbouring frame to ghost, and snapping changes nothing until you next drag something —
     * so on a still frame both look like a dead button. The message says the resulting STATE rather
     * than the action ("Onion skin on", not "Toggled onion skin"), because the question being asked is
     * "is it on now?".
     * It lives on the OWNER of the toggle, not on the view-rail button, so every route to it — the
     * rail, the settings panel, the keyboard — reports identically. Same one-writer rule the rail
     * itself follows. */
    if (onionBtn) onionBtn.addEventListener('click', () => {
      FM.onionSkin = !FM.onionSkin; onionBtn.classList.toggle('active', FM.onionSkin); render();
      if (FM.toast) FM.toast(FM.onionSkin ? 'Onion skin on' : 'Onion skin off', 1500);
    });
    const snapBtn = document.getElementById('btn-snapshot');
    if (snapBtn) snapBtn.addEventListener('click', () => FM.snapshotPNG());
    const saveProjBtn = document.getElementById('btn-save-proj');
    if (saveProjBtn) saveProjBtn.addEventListener('click', () => { if (FM.storage && FM.storage.exportFile) FM.storage.exportFile(); });
    const openProjBtn = document.getElementById('btn-open-proj');
    if (openProjBtn) openProjBtn.addEventListener('click', () => { if (FM.storage && FM.storage.importFile) FM.storage.importFile(); });
    const parentBtn = document.getElementById('btn-parent');
    if (parentBtn) parentBtn.addEventListener('click', () => {
      const sel = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null; if (!sel) return;
      const r = parentBtn.getBoundingClientRect();
      FM.openParentPicker(sel, Math.max(8, r.right - 220), r.bottom + 4, { from: r, opener: parentBtn });   // #1255 D1
    });
    // Mark / clear the export-loop region at the playhead — shared by the [ ] \ keys, the ⛶ view
    // bar's vb-markin/out/clear, and the phone's ⋯ (no bracket keys there, and the phone view bar's
    // lower half sits under the timeline, so the menu is its only touch path).
    /* #1385 X1: a mark that can make no range is refused and says why, leaving the marks and the history as they were: an end at
       0:00 was stored, lit the clear button and added a step, yet the timeline drew nothing and export ignored it (FM.hasLoopRegion
       needs the marks 0.01 s apart). The same 0.01 s at the project's end for a start. */
    const markRegionIn = () => { const P = FM.scene.project; if (FM.time >= (P.duration || 0) - 0.01) { if (FM.toast) FM.toast('Move the playhead back from the end first.'); return; } P.loopIn = FM.time; if (P.loopOut != null && P.loopOut <= P.loopIn) P.loopOut = null; FM.timeline.rebuild(); if (FM.history) FM.history.commit(); };
    const markRegionOut = () => { const P = FM.scene.project; if (FM.time <= 0.01) { if (FM.toast) FM.toast('Move the playhead past the start first.'); return; } P.loopOut = FM.time; if (P.loopIn != null && P.loopIn >= P.loopOut) P.loopIn = null; FM.timeline.rebuild(); if (FM.history) FM.history.commit(); };
    /* #1385 X1: clearing is its own undo step (it committed nothing, so Undo took back the mark before it, and the clear was folded
       into whatever committed next and was not saved until then). Nothing marked: nothing to do and no step. */
    const clearRegion = () => { const P = FM.scene.project; if (P.loopIn == null && P.loopOut == null) return; P.loopIn = null; P.loopOut = null; FM.timeline.rebuild(); if (FM.history) FM.history.commit(); };
    // ---- SHARED menu builders (Ezra: mobile and PC must show the SAME menus in the same places).
    // One source of truth: the layer extras feed FM.layerMenuItems, so right-clicking a clip, right-
    // clicking its row head and the phone's ≡ are all identical lists. (The project menu below now
    // has a single caller — the phone's ⋯ — because the PC top bar's ⋯ is gone.)
    FM.layerMoreItems = function (sel) {
      const items = [];
      /* queue 856 — FIRST, and this placement is the load-bearing part. The Assistant's other door is
         in the ADD menu, which only exists when NOTHING is selected; but "make this bigger" is a
         sentence you say WITH a layer selected, so without an entry here the feature is unreachable in
         the exact situation it was built for. Opening from a layer also means "this" already has a
         referent, which is what stops the first thing he types being answered with "which one?". */
      items.push({ label: 'Ask & Edit…', action: () => FM.aiChat && FM.aiChat.askAbout(sel.id) });   // #1243 F2: its new name; #1384 (7): in this menu's Title Case
      items.push({ sep: true });
      /* #1380 (1): A SOUND IS OFFERED NOTHING THAT IS A PICTURE'S. His words: "on a sound layer, Layer options > Extract Audio makes an "(audio)" copy and
         mutes the original. The menu also offers Flip, Fit/Fill/Stretch, Reset transform and Clipping Mask, which don't apply to sound." A song rides the
         video path with no picture, and what Extract Audio makes is a copy of the clip with its picture hidden, so both passed for a clip here. The app's
         own question is asked (FM.soundOnly, js/canvas-edit.js, which says whether a layer gets a box on the picture): a clip with a picture keeps them all. */
      const snd = !!(FM.soundOnly && FM.soundOnly(sel));
      const lk = !!sel.locked;   // #1387 (1): greyed on a locked layer; flipLayer and fitLayer refuse it too
      if (!snd) {
        items.push({ label: 'Flip Horizontally', checked: !!sel.flipH, disabled: lk, action: () => FM.flipLayer(sel, 'h') });   // #1255 EM2: checked draws the tick
        items.push({ label: 'Flip Vertically', checked: !!sel.flipV, disabled: lk, action: () => FM.flipLayer(sel, 'v') });
        if (sel.type !== 'group' && sel.type !== 'null') {
          items.push({ label: 'Fit Composition Area', disabled: lk, action: () => FM.fitLayer(sel, 'fit') });
          items.push({ label: 'Fill Composition Area', disabled: lk, action: () => FM.fitLayer(sel, 'fill') });
          items.push({ label: 'Stretch to Composition Area', disabled: lk, action: () => FM.fitLayer(sel, 'stretch') });
        }
      }
      // …on a sound only while one made a mask before this is still one, so it can be taken off
      if (!snd || sel.blendMode === 'mask-include') items.push({ label: 'Create Clipping Mask', checked: sel.blendMode === 'mask-include', disabled: lk, action: () => FM.toggleClippingMask(sel) });
      /* ⚠️ "COMING SOON", AND REWORDED, ON HIS INSTRUCTION (queue 534). Ezra explained what [the reference app]
         's own button actually does, and it is not what ours does: *"in [the reference app] every shape has
         very thought out edit points you can grab and change before even pressing the edit points
         button… the convert to outline button just gets rid of those points and just makes it one
         outline that hugs the shape"*. So it FLATTENS a shape's editable points into a single outline —
         and the thing it removes is a feature we do not have yet (*"we havent yet put the effort to add
         those practical points yet"*).
         Ours did something else entirely: it turned the shape into a stroked path with no fill. That is
         a perfectly good LOOK, and it belongs in the effects menu where looks live — which is his second
         clause and is already served by the **Outline** effect ("Draws an outline around the layer's own
         shape"). So the menu item stops doing it and says what it is waiting for.
         Kept visible rather than deleted: he asked for "coming soon", not for it to vanish, and a name
         that disappears is a feature nobody can find when it arrives. Renamed because the old label
         described something we are not doing. */
      if (sel.type === 'shape' && sel.shape !== 'path') {
        items.push({ label: 'Flatten to One Outline: Coming Soon', action: () => {
          if (FM.toast) FM.toast('Coming soon', 1600);
        } });
      }
      if (sel.type === 'video' && !snd) items.push({ label: 'Extract Audio', disabled: lk, action: () => FM.extractAudio(sel) });   // #1380 (1): a sound is its own already
      /* #1384 (7): MEDIA INFO ONLY FOR A LAYER THAT HAS MEDIA. His words: ""Media Info" on text is near-empty." A text (and a shape) has no
         file, so all it could say was the clip's length; a video, a picture, a GIF and a sound have a record with their size, length and file */
      if (FM.media && FM.media.get && FM.media.get(sel.id)) items.push({ label: 'Media Info', action: () => FM.mediaInfoToast(sel) });
      items.push({ swatchLabel: 'Layer Colour Tag', swatches: ['#ff2d1e', '#e0245e', '#ff8b3d', '#ffd93d', '#2bd9c7', '#3d7bff', '#9b5cff'], current: sel.labelColor || null, onPick: (hex) => FM.setLayerLabel(sel, hex) });   // current: #1255 S3's loupe starts on it
      return items;
    };
    // FM.projectMoreItems lived here — the list behind the phone's project ⋯. Both the button and
    // this function are gone as of v6.13, which finishes queue 35: the PC top bar's ⋯ went first, and
    // the phone's followed once the canvas dialog gained an "App settings…" button, because that was
    // the thing standing in the way — FM.settings was reachable from the home screen only, so on a
    // phone the menu really had been the single door to snapping, onion skin, guides, trim and
    // save/reset. index.html records where every entry went.

    // The desktop cog (v6.13). It used to open FM.settings — the APP preferences panel — while the
    // phone's identical gear (#m-settings) opened Canvas settings. Ezra, twice: "settings cog on pc in
    // projects STILL opens up wrong settings menu." It wasn't that the panel was empty of project rows
    // (v5.x had already put Canvas / Loop / Onion / Snapping at the top of it); it was that the SAME
    // icon in the SAME place meant two different things depending on which device he was holding.
    // So the two agree now: inside a project, the cog is Canvas settings on every platform, and the
    // app-wide preferences are one clearly-labelled bar away inside it (#cv-app-bar, #1132).
    // On the HOME screen the cog is still FM.settings — there is no canvas there to configure.
    /* The quarter turn, for EVERY cog (queue 946). Ezra: "the settings cog does a little rotate animation like it
       does on PC but on mobile" — the phone's cog (#m-settings) and Home's cog never turned, because the turn was
       written inline in this one button's handler. So it is one helper now, and each cog calls it on its own press. */
    FM.cogTurn = function (btn) {
      const ic = btn && btn.querySelector('svg');
      if (!ic) return;
      if (ic.getAnimations) { ic.getAnimations().forEach(a => { try { a.cancel(); } catch (e) {} }); }
      ic.classList.remove('cog-turn');
      void btn.offsetWidth;                      // NOT ic.offsetWidth — see the note in the handler below
      ic.classList.add('cog-turn');
      /* ⚠️ AND THE CLASS COMES OFF WHEN THE TURN IS OVER. A CSS animation replays whenever its element comes back from
         display:none, and the phone hides its cog in Select and while editing text (body.sel-mode / body.m-editing) —
         so a class left on made the cog spin again every time the bar came back. The suite caught it mid-turn: the
         phone bar's spacing test measured a cog rotated 45°.
         Watched through THIS turn's own Animation object, not animationend/animationcancel events: an event names only
         the keyframes, and the cancel of the PREVIOUS turn (cancelled just above) can be delivered late — measured in the
         suite, where an off-screen frame paints nothing, it landed 90 ms into the new turn and stripped its class. */
      const tok = ic._cogTok = (ic._cogTok || 0) + 1;
      const off = function () { if (ic._cogTok === tok) ic.classList.remove('cog-turn'); };
      const mine = ic.getAnimations ? ic.getAnimations().filter(a => a.animationName === 'cog-turn') : [];
      if (!mine.length) { off(); return; }   // not rendered (or reduced motion): nothing turns, so nothing to replay later
      mine.forEach(a => a.finished.then(off, off));
    };
    const setBtn = document.getElementById('btn-settings');
    if (setBtn) setBtn.addEventListener('click', () => {
      /* A quarter turn on press (queue 241). Ezra: "Make the cog do a little turn animation when you
       * click it." Restarted by hand — remove, force a reflow, add — because a class that is already
       * present does not replay its animation, so a second click would do nothing at all. */
      /* RESTARTING THIS IS FIDDLIER THAN IT LOOKS (queue 255). Ezra: "the setttings cog rotates once
         but never again until you refresh." The remove/reflow/add trick was right in shape and broken
         in detail: `ic` is an <svg>, and `offsetWidth` is an HTMLElement property that is UNDEFINED on
         SVGElement — so the read forced no layout, the browser coalesced the remove and the add into
         no change, and the animation ran exactly once, ever.
         So the reflow is forced on the BUTTON, which is a real HTMLElement, and any in-flight run is
         cancelled first so a fast double-press restarts instead of being swallowed. */
      FM.cogTurn(setBtn);
      /* ⚠️ A SECOND TAP CLOSES WHAT THE FIRST OPENED (queue 762). Ezra: "when u tap on something like the
         notes button and settings button and tap it again it should close it not open it again". On Home
         this button opens the settings panel; in a project it opens the canvas dialog. Whichever is up,
         the tap that finds it up puts it away — through the dialog's own Cancel, which also unpins its
         anchor and clears the body classes it set. */
      if (FM.settings && FM.settings.isOpen && FM.settings.isOpen()) { FM.settings.close(); return; }
      {
        const dlgUp = document.getElementById('canvas-dialog');
        if (dlgUp && !dlgUp.classList.contains('hidden')) { const c = document.getElementById('cv-cancel'); if (c) c.click(); else dlgUp.classList.add('hidden'); return; }
      }
      const inProject = !(FM.home && FM.home.isOpen && FM.home.isOpen());
      const cv = document.getElementById('btn-canvas');
      if (inProject && cv) {
        // Remember which control opened the canvas dialog, so it can anchor to it (queue 241).
        FM.settings = FM.settings || {};
        FM.settings.lastCanvasOpener = setBtn;
        cv.click();
        return;
      }
      if (FM.settings && FM.settings.open) FM.settings.open();
      else if (FM.toast) FM.toast('Settings unavailable');
    });
    /* THE APP SETTINGS BAR (#1132, his words 11 Oct: "move the app settings button to be its own button like how friends and
       simple edit are"). It replaced both doors it grew out of: the dialog's own "App settings…" (v6.13) and the copy on the
       Canvas bar (#967 batch 2, J3-9), which existed because the first was set aside whenever Friends was big. The bar is there
       in every state, so one door does both their jobs. */
    const appBar = document.getElementById('cv-app-bar');
    if (appBar) appBar.addEventListener('click', () => {
      const dlg = document.getElementById('canvas-dialog');
      /* #1243 ST5 ("all the others have like an animation when you open them, except for app settings. It kind of just boots you
         out of it"): Settings opens OVER the cog with its dim already there (fromCog), and the cog's blocks leave under it before
         the cog is put away (FM._cvLeave) — it used to vanish in one frame, under an undimmed editor, before Settings had begun. Its
         one close still runs (queue 945), which also unpins the PC anchor. */
      if (FM.settings && FM.settings.open) FM.settings.open({ fromCog: true });
      if (FM._cvLeave) FM._cvLeave(); else if (FM.closeCanvasDialog) FM.closeCanvasDialog(); else if (dlg) dlg.classList.add('hidden');
    });
    // The PC top bar's ⋯ (#btn-more) used to live here, opening FM.projectMoreItems with nothing
    // selected and FM.layerMenuItems with a clip selected. Both halves were duplicates by the end:
    // the layer half is exactly what right-clicking the clip or its row head already shows, and the
    // project half's last three homeless entries (Trim to last clip / Save a project file / Reset
    // project) are now rows in the settings cog next to Canvas. Removed rather than moved — queue 35
    // is about there being ONE door, so a relocated second copy would have missed the point.
    const prateEl = document.getElementById('preview-rate');
    if (prateEl) prateEl.addEventListener('change', () => FM.setPreviewRate(parseFloat(prateEl.value) || 1));
    const guidesBtn = document.getElementById('btn-guides');
    if (guidesBtn) guidesBtn.addEventListener('click', () => { FM.showGuides = !FM.showGuides; guidesBtn.classList.toggle('active', FM.showGuides); render(); });
    // Group / Masking Group on PC (queue 53) — the same two-item menu mobile.js hangs off #m-group,
    // so grouping means one thing on both. Deliberately NOT a third implementation: both entries call
    // FM.groupSelection, which is also what the ⧉ menu and the timeline right-click already call.
    /* ONE TAP EACH, NO MENU (queue 376). Ezra: "When group together, instead of one button with a drop
       down, make it two buttons with one function each."
       The common action was costing two taps and a read, for a choice most groupings never make. Both
       still call the SAME `FM.groupSelection` — the whole reason the menu existed was to pass one flag,
       and a second button passes it just as well without a menu to open, aim at and dismiss. */
    const groupBtn = document.getElementById('btn-group');
    if (groupBtn) groupBtn.addEventListener('click', () => { if (FM.groupSelection) FM.groupSelection(); });
    const maskGrpBtn = document.getElementById('btn-maskgroup');
    if (maskGrpBtn) maskGrpBtn.addEventListener('click', () => { if (FM.groupSelection) FM.groupSelection({ mask: true }); });
    const undoBtn = document.getElementById('btn-undo'), redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.addEventListener('click', () => { if (FM.history) FM.history.undo(); });
    if (redoBtn) redoBtn.addEventListener('click', () => { if (FM.history) FM.history.redo(); });
    /* ⋯ Layer OPTIONS (queue 233) — the full clip menu, which on desktop had no button at all and was
     * reachable only by right-clicking a clip. Opens exactly FM.layerMenuItems, the same set the phone's
     * ⋯ opens and the same set the right-click opens, so this is a second DOOR to one menu rather than a
     * second menu to keep in sync. Anchored under the button and right-aligned, like the phone's. */
    const moreLayerBtn = document.getElementById('btn-more-layer');
    if (moreLayerBtn) moreLayerBtn.addEventListener('click', () => {
      const L = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
      if (!L || !FM.contextMenu || !FM.layerMenuItems) return;
      const r = moreLayerBtn.getBoundingClientRect();
      FM.contextMenu.show(Math.max(8, r.right - 230), r.bottom + 6, FM.layerMenuItems(L), { from: r, opener: moreLayerBtn });   // #1255 D1
    });
    // ⧉ Layer-actions menu. Re-ordered and re-worded away from [the reference app]'s list at queue 437 — see the note
    // on the item array below for the rule his two examples imply.
    const layerMenuBtn = document.getElementById('btn-layermenu');
    if (layerMenuBtn) layerMenuBtn.addEventListener('click', () => {
      if (!FM.contextMenu) return;
      const r = layerMenuBtn.getBoundingClientRect();
      const hasSel = !!FM.scene.selectedId;
      const hasClip = !!(FM.clipboard && FM.clipboard.length);
      const hasStyle = !!(FM.clipboard && FM.clipboard[0] && FM.clipboard[0].snapshot);
      const selN = FM.selectionIds ? FM.selectionIds().length : 0;
      // The ▸ arrow on "Paste on timeline" opens a position picker so you can drop the copy ABOVE a chosen
      // layer (or top / bottom) instead of always on top. (Ezra)
      const openPastePos = () => {
        const mkThumb = (L) => { const cv = document.createElement('canvas'); cv.className = 'ctx-thumb'; cv.width = 38; cv.height = 24; if (FM.renderThumb) { try { FM.renderThumb(L, cv); } catch (e) {} } return cv; };
        const mkGlyph = (g, name) => { const s = document.createElement('span'); s.className = 'ctx-thumb ctx-thumb-glyph'; const d = name && FM.drawnIcon ? FM.drawnIcon(name) : null; if (d) { s.appendChild(d); s.setAttribute('data-em', name); } else s.textContent = g; return s; };   // #1255 EM2: the EM sheet's drawing where one is named
        const items = [{ label: 'On top', iconEl: mkGlyph('⤒', 'top'), action: () => FM.pasteClipboard(0) }];
        // each layer shows its own thumbnail (same preview as the timeline row's far-left), so you can
        // SEE which layer you're pasting above, not just read a name
        FM.scene.layers.forEach((L, i) => items.push({ label: 'Above: ' + (L.name || L.type || 'layer'), iconEl: mkThumb(L), action: () => FM.pasteClipboard(i) }));
        items.push({ label: 'At the bottom', iconEl: mkGlyph('⤓', 'bottom'), action: () => FM.pasteClipboard(FM.scene.layers.length) });
        FM.contextMenu.show(Math.max(8, r.right - 240), r.bottom + 4, items, { right: r.right, above: r.top, from: r, opener: layerMenuBtn });   // queue 918.10: under its button; #1255 D1
      };
      /* ---- OUR OWN MENU, NOT [THE REFERENCE APP]'S (queue 437) --------------------------------------
       * Ezra, unprompted: "With this drop down menu also re order the buttons in it because it's the
       * same layout and wording as [the reference app], if you can come up with different wording as well,
       * like instead of paste layer just paste on timeline. And copy selected instead of copy layer."
       * This is BEFORE-PUBLISHING.md work arriving early — that file records that the UI is modelled
       * on [the reference app] and has to be made ours before any public release — and it is worth taking his two
       * examples as the rule rather than as two one-off edits.
       *
       * THE RULE HIS EXAMPLES IMPLY: name the OBJECT the way the app talks about it, and say WHERE a
       * thing lands. [the reference app]'s list says "Layer" five times about a selection that is often several layers;
       * "selected" is what the rest of this app already calls it (the top bar says "4 selected"). And
       * "Paste Layer" does not say where the paste goes, while "Paste on timeline" does — which also
       * distinguishes it from Paste look, the other paste in the same menu.
       *
       * THE ORDER IS BY JOB, not [the reference app]'s interleave. Selection first, then the clipboard trio in the
       * order you actually use it (copy → duplicate → paste), then the SAVE-for-later entry, which is
       * a different kind of act and sits after the pastes instead of splitting them.
       * Separators carry that grouping so it reads as three families rather than seven rows.
       *
       * "Paste look…" rather than "Paste Style…" — "look" is the word the Presets card uses for the
       * same idea ("Save look + animations…"), where [the reference app] had two words.
       * ⚠️ NO "Save look as preset" HERE ANY MORE (queue 994). It called FM.savePresetPrompt, exactly
       * what the Presets card's "Save look + animations…" calls, so it was a second door to one save —
       * and his rule for that (#406, 19 Aug) was *"if you realise we just have two buttons for the same
       * thing just get rid of the one"*. The card keeps it, beside the effects-only save, under headings
       * that say what each one keeps. See the note in FM.layerMenuItems. */
      // queue 918.10: the menu's right edge goes under the button's (it is ~152px wide, not the 200 guessed here)
      FM.contextMenu.show(Math.max(8, r.right - 200), r.bottom + 4, [
        { label: 'Select all layers', action: () => { if (FM.selectAll) FM.selectAll(); } },
        { sep: true },
        /* GROUPING IS NOT IN THIS MENU ANY MORE (queue 436). Ezra, with "Group Selection" circled:
           "Remove the group selection button from this menu, and also I wanted the ability to group
           every layer selected in the top right with an icon for the two options." Both entries go,
           not just the one he circled: leaving Masking Group behind would keep a half-family in a menu
           whose other half had moved, which is the sort of split that gets reported later as "why is
           this here". Both are buttons in the top bar now — #m-group / #m-maskgroup on a phone,
           #btn-group / #btn-maskgroup on desktop — so nothing has lost a door. */
        { label: 'Copy selected', disabled: !hasSel, action: () => { if (FM.copySelection) FM.copySelection(); } },
        { label: (selN > 1 ? 'Duplicate ' + selN + ' layers' : 'Duplicate selected'), disabled: !hasSel, action: () => FM.duplicateSelection() },
        { label: 'Paste on timeline', disabled: !hasClip, action: () => { if (FM.pasteClipboard) FM.pasteClipboard(); }, arrow: hasClip, arrowTitle: 'Choose where to paste', arrowAction: openPastePos },
        { label: 'Paste look…', disabled: !(hasSel && hasStyle), action: () => { if (FM.openPasteStyle) FM.openPasteStyle(); } },
        { sep: true },
        { label: 'Save as element…', disabled: !hasSel, action: () => FM.saveElementPrompt() },
      ], { right: r.right, above: r.top, from: r, opener: layerMenuBtn, up: window.innerWidth > 700 });   // #1255 D1: under the new look it hangs from the ⧉ on a pointer, above it on a computer
    });
    // ⛶ → toggle [the reference app]'s right-side VIEW toolbar (fit · grid · layers · camera · canvas zoom).
    const amFitBtn = document.getElementById('btn-amfit');
    const viewBar = document.getElementById('view-bar');
    if (amFitBtn && viewBar) {
      // TAP = toggle the view popup (grid · camera · zoom %). HOLD = review play (preview from here,
      // playhead snaps back on stop). While review IS running the button becomes a ■ STOP icon and a
      // single TAP stops it (no need to hold again). (Ezra: review play lives on this far-right button.)
      const AMFIT_VIEW_SVG = amFitBtn.innerHTML;
      const AMFIT_STOP_SVG = '<svg viewBox="0 0 24 24" class="tco" fill="currentColor"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/></svg>';
      const setReviewIcon = (active) => {
        if (amFitBtn.classList.contains('reviewing') === !!active) return;   // idempotent: only touch the DOM on a real state change
        amFitBtn.classList.toggle('reviewing', !!active);
        amFitBtn.innerHTML = active ? AMFIT_STOP_SVG : AMFIT_VIEW_SVG;
        amFitBtn.title = active ? 'Stop review play' : 'View options (grid · camera · zoom) · hold to review-play';
      };
      FM.syncReviewButton = () => setReviewIcon(!!FM._reviewing);   // called from FM.pause when review ends (end-of-timeline, spacebar, project switch…)
      let vbLp = null, vbLpFired = false, vbDown = null;
      amFitBtn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        vbDown = { x: e.clientX, y: e.clientY }; vbLpFired = false;
        clearTimeout(vbLp);
        vbLp = setTimeout(() => {
          vbLp = null; vbLpFired = true;
          if (navigator.vibrate) { try { navigator.vibrate(12); } catch (er) {} }
          const wasReviewing = FM._reviewing;
          FM.reviewPlay();                                    // toggles: starts review, or stops if already reviewing
          FM.syncReviewButton();
          if (FM.toast) FM.toast(FM._reviewing ? 'Review play' : (wasReviewing ? 'Review stopped' : ''), 1400);
        }, 550);
      });
      amFitBtn.addEventListener('pointermove', (e) => { if (vbDown && Math.hypot(e.clientX - vbDown.x, e.clientY - vbDown.y) > 8) { clearTimeout(vbLp); vbLp = null; } });
      const vbLpEnd = () => { clearTimeout(vbLp); vbLp = null; vbDown = null; };
      amFitBtn.addEventListener('pointerup', vbLpEnd);
      amFitBtn.addEventListener('pointercancel', vbLpEnd);
      amFitBtn.addEventListener('click', () => {
        if (vbLpFired) { vbLpFired = false; return; }   // the hold already handled it (started/stopped review)
        if (FM._reviewing) { FM.pause(); return; }       // reviewing → a plain TAP stops it (no popup); FM.pause reverts the icon
        const open = !FM.sideBarOpen(viewBar);
        FM.setSideBar(viewBar, amFitBtn, open);          // queue 853: it arrives and leaves with an animation
        if (open && FM.syncViewBar) FM.syncViewBar();    // rate / loop / mark state can all change while it's shut
      });
    }
    /* ⚙ THE TIMELINE-OPTIONS POP-UP (queue 851) — the twin of the ⛶ button above, and deliberately the
       same three lines: tap toggles, the button lights while it is open, and FM.syncViewBar() runs on
       open because the speed, the loop and the export marks can all change while it is shut.
       ⚠️ THEY CAN BOTH BE OPEN (queue 852). v16.11 closed one when the other opened, on my own reasoning
       that two glass bars at once is the "crammed" look v5.29 was about. His answer: *"Make it so both the
       buttons can be on at the same time and they actually dont cover over each other."* So instead of
       one bar at a time, they make ROOM for each other — see FM.fitBarsTogether. */
    const optBtn = document.getElementById('btn-opts');
    const optBar = document.getElementById('opt-bar');
    /* ⚙ BOTH BARS OPEN, NEITHER COVERING THE OTHER (queue 852). His words: "Make it so both the buttons
     * can be on at the same time and they actually dont cover over each other, design it in a smart way
     * that fits on pc and mobile respectively."
     * The SHAPE does most of it, which is why this function is small. Both are 46px columns now, and on
     * the phone they hang off opposite sides — his button at the left end of the transport row, the view
     * rail pinned to the right of the canvas — so they cannot meet however tall either gets.
     * On PC they are on the SAME side, because that is where he asked for the button, so the pop-up has
     * to stand off by however wide the rail actually is. Measured rather than assumed: the rail scrolls,
     * its width can change with a scrollbar, and it is `display: none` when shut — in which case the
     * offset is zero and the pop-up sits at the edge on its own.
     * Anything left over is caught by the last block: if the two boxes still overlap, the pop-up loses
     * height from the top rather than being drawn over. A guard, not the mechanism. */
    /* ⚙ ONE DOOR FOR BOTH PANELS (queue 853). `.hidden` is `display:none`, so a panel that is closed the
     * blunt way vanishes with no exit at all — and he asked for the leaving to be as satisfying as the
     * arriving. So closing means: play `.sb-out`, then hide when it finishes. Opening means: un-hide,
     * then play `.sb-in`, which the CSS staggers across the controls.
     * The timeout is a BACKSTOP, not the mechanism: `animationend` fires per element and the panel's own
     * is the one that matters, but a browser that skips the animation (reduced motion, a background tab)
     * would otherwise leave the panel on screen for ever. Whichever lands first wins, and re-opening
     * mid-exit cancels the pending hide rather than fighting it. */
    const SB_OUT_MS = 150;
    FM.setSideBar = function (el, btn, open) {
      if (!el) return;
      if (el._sbT) { clearTimeout(el._sbT); el._sbT = 0; }
      el.classList.remove('sb-in', 'sb-out');
      if (open) {
        el.classList.remove('hidden');
        void el.offsetWidth;                     // restart the animation even if it was mid-exit
        el.classList.add('sb-in');
        if (btn) btn.classList.add('active');
        if (el.id === 'view-bar') document.body.classList.add('fm-rail-open');   // …only the RAIL owns this flag
      } else {
        if (el.classList.contains('hidden')) { if (btn) btn.classList.remove('active'); return; }
        /* ⚠️ A CLOSE DURING THE ENTRANCE USED TO FLASH (queue 853, measured in review): tap open, tap shut
           100ms later, and the controls that had not arrived yet jumped to full opacity for one frame
           before fading, because the exit keyframe starts from `opacity: 1` whatever the element was
           doing. So each control that is still animating is CONTINUED from its current computed state
           with the Web Animations API, and only the settled ones use the CSS keyframe. */
        const mid = [].slice.call(el.children).filter(k => k.getAnimations && k.getAnimations().some(a => a.playState === 'running'));
        mid.forEach(k => {
          const cs = getComputedStyle(k), from = { opacity: cs.opacity, transform: cs.transform === 'none' ? 'scale(1)' : cs.transform };
          k.getAnimations().forEach(a => a.cancel());
          try { k.animate([from, { opacity: 0, transform: 'scale(.9)' }], { duration: 90, easing: 'ease-in', fill: 'forwards' }); } catch (e) {}
        });
        el.classList.add('sb-out');
        if (btn) btn.classList.remove('active');
        const done = () => {
          if (el._sbEnd) { el.removeEventListener('animationend', el._sbEnd); el._sbEnd = null; }
          if (!el.classList.contains('sb-out')) return;   // re-opened while leaving
          el.classList.add('hidden'); el.classList.remove('sb-out');
          if (el.id === 'view-bar') document.body.classList.remove('fm-rail-open');
          if (FM.fitBarsTogether) FM.fitBarsTogether();
        };
        /* Nothing actually animating — reduced motion, or a background tab — so there is no animationend
           coming and the 150ms backstop would leave the panel sitting there for no reason (queue 853,
           found in review). It also stops a listener being added that can never fire and never unbind. */
        if (!el.getAnimations || !el.getAnimations().length) { done(); return; }
        el._sbT = setTimeout(done, SB_OUT_MS);
        el._sbEnd = function (ev) {
          if (ev.target !== el) return;                    // the CONTROLS finish first; wait for the panel
          if (el._sbT) { clearTimeout(el._sbT); el._sbT = 0; }
          done();
        };
        el.addEventListener('animationend', el._sbEnd);
      }
      if (FM.fitBarsTogether) FM.fitBarsTogether();
    };
    FM.sideBarOpen = (el) => !!(el && !el.classList.contains('hidden') && !el.classList.contains('sb-out'));

    /* Says whether a panel is actually taller than its box, so the CSS can fade the cut edge rather than
       leaving a control sliced in half with nothing to explain it (queue 853, found in review). */
    const markScroll = (el) => {
      if (!el) return;
      requestAnimationFrame(() => { try { el.classList.toggle('sb-scrolls', el.scrollHeight > el.clientHeight + 1); } catch (e) {} });
    };
    FM.fitBarsTogether = function () {
      const rail = document.getElementById('view-bar'), bar = document.getElementById('opt-bar');
      if (!bar && !rail) return;
      markScroll(rail);
      const wide = window.innerWidth > 700;
      /* ⚠️ "OPEN" HERE MEANS "STILL TAKING UP ROOM", NOT "not on its way out" (queue 853, found in review).
         Using FM.sideBarOpen made --fm-rail-w drop to 0 the instant the rail was tapped shut, so on PC the
         pop-up TELEPORTED 40px sideways and sat on top of the rail for the remaining ~120ms of its exit
         animation. A panel that is still painting still occupies its width. */
      const railThere = !!(rail && !rail.classList.contains('hidden'));
      if (rail) document.body.classList.toggle('fm-rail-open', railThere);
      const rw = (wide && railThere && rail) ? Math.round(rail.getBoundingClientRect().width) : 0;
      /* EXACTLY the rail's width, with nothing between them: a gap here would put back the strip of
         background he asked to be rid of, only in the middle instead of at the edge. The rail's own left
         border is the divider, so the pair reads as one piece of glass. */
      document.documentElement.style.setProperty('--fm-rail-w', rw + 'px');
      if (!bar) return;
      /* ⚠️ AND THE SAFE-AREA INSET IS NOT PAID TWICE (queue 853, found in review). The rail's measured
         width already contains its own `env(safe-area-inset-right)` padding, so on a notched phone in
         landscape the pop-up added a second one and opened a 59px band of empty glass between them. It
         only touches the screen edge when the rail is not there. */
      bar.style.paddingRight = (wide && rw) ? '0px' : '';

      bar.style.maxHeight = ''; bar.style.bottom = '';
      if (bar.classList.contains('hidden')) return;
      const b = bar.getBoundingClientRect();

      /* ⚠️ ITS HEIGHT IS THE ROOM IT ACTUALLY HAS, MEASURED — not a constant taken off the viewport
         (queue 853, and this is the one the review caught hardest). `max-height: calc(100dvh - 190px)`
         is a guess about how tall the furniture is, and on a 360x640 phone it was wrong by enough that
         the pop-up grew up UNDER the top bar: elementFromPoint on the speed-down button returned
         `m-back`, so tapping "slower" left the project. On a 320x568 its top was off the screen entirely.
         The room is the distance from the panel's own bottom up to whatever is above it, which is the
         header on a phone and the top of the stage on PC. It scrolls inside that, as the rail does. */
      const head = document.getElementById(wide ? 'topbar' : 'topbar-m');
      const stage = document.getElementById('stage');
      let ceiling = 8;
      if (head) { const hr = head.getBoundingClientRect(); if (hr.height > 0) ceiling = Math.max(ceiling, hr.bottom + 8); }
      if (wide && stage) { const sr = stage.getBoundingClientRect(); if (sr.height > 0) ceiling = Math.max(ceiling, sr.top + 8); }
      const room = Math.max(96, Math.round(b.bottom - ceiling));
      bar.style.maxHeight = room + 'px';
      markScroll(bar);

      /* ⚠️ THE TWO PANELS SHARE ONE BAND, ON EVERY LAYOUT (queue 854 — and a reviewer found the same thing
         on PC under #853, where I fixed it and left the phone alone). His words, with a screenshot from
         his own iPhone: *"the left side pop-up menu doesn't go in the same area that the right side pop-up
         menu does and it kind of is over on top of other buttons and stuff. It's like kinda awkward."*
         The rail is centred on the stage. The pop-up was anchored to its own button, so it started ~110px
         lower and finished ~65px lower, 4px above the transport row it was crowding.
         So the pop-up is centred on the STAGE too — the same rule, measured rather than declared, because
         it lives in a different containing block (#timeline-panel) and cannot use the rail's percentage.
         It still opens upward out of its button; it just lands where its twin lands. */
      const host = bar.offsetParent;
      const sr = stage ? stage.getBoundingClientRect() : null;
      if (host && sr && sr.height > 40) {
        const hr = host.getBoundingClientRect();
        /* The band it is allowed to live in: from whatever is above it down to the row it rises out of.
           ⚠️ THE HEIGHT GIVES WAY, NOT THE POSITION. The first version clamped the panel's bottom to the
           row and then re-clamped its top under the header, and on a 360x640 the second clamp won and put
           it 4px INTO the transport row again — the crowding he reported. Fit the height to the band
           first and the two clamps can no longer disagree. */
        const tr = document.getElementById('transport');
        const floor = tr ? tr.getBoundingClientRect().top - 4 : hr.bottom - 4;
        const band = Math.max(96, floor - ceiling);
        const h = Math.min(bar.getBoundingClientRect().height, band, room);
        let wantBottom = sr.top + sr.height / 2 + h / 2;   // centred on the canvas, exactly like the rail
        wantBottom = Math.min(wantBottom, floor);
        wantBottom = Math.max(wantBottom, ceiling + h);
        bar.style.bottom = Math.round(hr.bottom - wantBottom) + 'px';
        bar.style.maxHeight = Math.round(h) + 'px';
        markScroll(bar);
      }
    };
    const closeOptBar = () => { if (FM.sideBarOpen(optBar)) FM.setSideBar(optBar, optBtn, false); };
    FM.closeOptBar = closeOptBar;   // …so anything that owns the screen can put it away
    if (optBtn && optBar) {
      window.addEventListener('resize', () => { try { FM.fitBarsTogether(); } catch (e) {} });
      optBtn.addEventListener('click', () => {
        const open = !FM.sideBarOpen(optBar);
        FM.setSideBar(optBar, optBtn, open);             // queue 853
        if (open && FM.syncViewBar) FM.syncViewBar();
      });
    }
    const vbFit = document.getElementById('vb-fit');
    if (vbFit) vbFit.addEventListener('click', () => { if (FM.viewport) FM.viewport.reset(); else FM.setCanvasZoom(1); });   // fit = 100% AND re-centred (clears the pan too)
    /* The vb-grid button is gone (Ezra: "you've added the grid button twice in that menu"). It toggled
       FM.showGuides — the same state vb-guides toggles — so the rail carried two controls for one
       thing. This one was also the wrong one to keep: it flipped the flag directly, while the contract
       stated a few lines below is that every rail button PRESSES the control that owns the toggle, so
       the bar and the settings panel can never disagree. vb-guides obeys that; this did not. */
    const vbLayers = document.getElementById('vb-layers');
    /* ISOLATE (v5.27). Ezra: "make the layers button work, the one that weve had for ages that does
       nothing… if you have one clip selected, the first tap will make it so every other layer but
       this one is hidden, then another press makes it so all the other layers are there but this one
       goes on top of them all… and then pressing again sets it back to how it was. make sure you dont
       actually make it move on the timeline at all, this shouldnt change anything but just be its own
       little tool to help you visualise stuff."
       So it is a VIEW state and nothing else: FM.isolate is read by the compositor's layer loop and
       never written into the scene — no layer.visible, no reordering, no history entry, no autosave.
       Close the project or pick a different clip and it is simply gone. */
    FM.isolate = null;
    FM.setIsolate = function (mode) {
      const sel = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
      if (!sel || !mode) { FM.isolate = null; }
      else FM.isolate = { id: sel.id, mode: mode };
      if (vbLayers) {
        vbLayers.classList.toggle('on', !!FM.isolate);
        vbLayers.title = !FM.isolate ? 'Isolate this layer'
          : FM.isolate.mode === 1 ? 'Isolating. Tap again to bring it to the front'
          : 'On top. Tap again to return to normal';
      }
      FM.requestRender();
    };
    /* GREYED WHEN IT CANNOT DO ANYTHING (queue 926). Ezra: "the layers button, should be grayed out when … you don't have a
       layer selected … because it doesn't actually do anything." It isolates ONE clip, so it is live with exactly one
       selected and greyed otherwise. Not `disabled`: a tap on it still says why ("Select a clip first") rather than
       doing nothing at all — the look says it is unavailable, the tap says what would make it available. */
    FM._syncViewRail = function () {
      if (vbLayers) {
        const one = (FM.selectionIds ? FM.selectionIds() : []).length === 1;
        vbLayers.classList.toggle('vb-na', !one);
        vbLayers.setAttribute('aria-disabled', one ? 'false' : 'true');
      }
      if (FM._syncCameraBtn) FM._syncCameraBtn();
    };
    if (vbLayers) vbLayers.addEventListener('click', () => {
      const ids = FM.selectionIds ? FM.selectionIds() : [];
      if (ids.length !== 1) { if (FM.toast) FM.toast(ids.length ? 'Select a single clip to isolate it' : 'Select a clip first', 1600); return; }
      const cur = (FM.isolate && FM.isolate.id === ids[0]) ? FM.isolate.mode : 0;
      FM.setIsolate(cur === 0 ? 1 : cur === 1 ? 2 : 0);
      if (FM.toast) FM.toast(cur === 0 ? 'Only this layer' : cur === 1 ? 'This layer on top' : 'Back to normal', 1200);
    });
    /* THE CAMERA BUTTON IS A STATE MACHINE (queue 365). His words: "the camera button in the view menu
       works like this - tap to add camera, tap again to hide camera, tap again to unhide camera, hold to
       open camera settings."
       Present tense, but it was a spec rather than a description: this handler was one line that called
       addCameraLayer, and addCameraLayer REFUSES when a camera already exists and toasts "Scene already
       has a camera". So the second tap was a dead end with a scolding.
       The single-camera invariant stays and is exactly why hide is the right second action: a second
       camera would hijack the view, so the button had no useful second thing to do. Nothing here ever
       DELETES a camera — hide and unhide are the only states after the first tap. */
    const addSide = document.getElementById('btn-addside');
    if (addSide) {
      addSide.addEventListener('click', () => {
        FM.toggleAddSide();
        /* FLASH BLUE TO SAY IT MOVED (queue 501). Ezra: "if you press it to move the add button then it
           will change to the blue colour for a second or whatever to signify you moved the add button".
           The knob is white at rest now, so the accent colour is free to mean "that press did something"
           — which is the one thing this control could not previously tell you, since the row it moves is
           often scrolled out of sight. Restarted rather than queued, so a second press re-flashes
           instead of being swallowed by the first one still running. */
        addSide.classList.remove('sw-moved');
        void addSide.offsetWidth;                       // reflow, or removing and re-adding in one frame is a no-op
        addSide.classList.add('sw-moved');
        clearTimeout(addSide._swFlash);
        addSide._swFlash = setTimeout(() => addSide.classList.remove('sw-moved'), 900);
      });
      syncAddSwitch();
    }
    const vbCam = document.getElementById('vb-camera');
    if (vbCam) {
      const cam = () => FM.scene.layers.filter(l => l.type === 'camera')[0] || null;
      const syncCam = () => {
        const c = cam();
        vbCam.classList.toggle('on', !!c && c.visible !== false);
        vbCam.classList.toggle('cam-off', !!c && c.visible === false);
        vbCam.title = !c ? 'Add a camera' : (c.visible === false ? 'Camera hidden. Tap to show · hold for its settings' : 'Camera on. Tap to hide · hold for its settings');
      };
      /* ONE STATE, TWO SWITCHES (queue 926). Ezra: "the camera button inside of the view menu it grays out when you turn it
         on and off but as soon as you turn it on and off through the timeline … the little eyeball button on the timeline
         … those two things don't work together … they clash." Both switches already write the same `camera.visible`;
         the clash was that this button only re-read it when IT was pressed. It re-reads on every timeline rebuild now
         (FM._syncViewRail), which every route to a hidden or shown camera ends in — the eye, undo, a remote edit. */
      FM._syncCameraBtn = syncCam;
      syncCam();
      /* Hold opens the settings. A timer rather than a long-press library, and the click that ENDS the
         hold has to be swallowed or the release would also toggle visibility — the same guard the
         timecode's hold uses two hundred lines up. */
      let camLp = null, camLpFired = 0, camDown = null;
      vbCam.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        camDown = { x: e.clientX, y: e.clientY }; camLpFired = 0;
        clearTimeout(camLp);
        camLp = setTimeout(() => {
          camLp = null; camLpFired = (typeof performance !== 'undefined' ? performance.now() : Date.now());
          const c = cam();
          if (!c) { if (FM.toast) FM.toast('No camera yet. Tap to add one'); return; }
          FM.selectLayer(c.id);
          if (FM.inspector && FM.inspector.openCategory) FM.inspector.openCategory('cameraopts');
          else if (FM.inspector) FM.inspector.refresh();
        }, 550);
      });
      vbCam.addEventListener('pointermove', (e) => { if (camDown && Math.hypot(e.clientX - camDown.x, e.clientY - camDown.y) > 8) { clearTimeout(camLp); camLp = null; } });
      const camEnd = () => { clearTimeout(camLp); camLp = null; camDown = null; };
      vbCam.addEventListener('pointerup', camEnd);
      vbCam.addEventListener('pointercancel', camEnd);
      vbCam.addEventListener('click', () => {
        /* The hold already answered THIS press — but only a click that follows it closely is that press (queue 926). A flag
           left standing forever swallowed the next click that came without a pointerdown of its own to reset it — a
           keyboard Enter, or a click after a hold whose release landed off the button. */
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        if (camLpFired && now - camLpFired < 1000) { camLpFired = 0; return; }
        camLpFired = 0;
        const c = cam();
        if (!c) { if (FM.addCameraLayer) FM.addCameraLayer(); }
        else {
          c.visible = c.visible === false;                // hide ⇄ unhide, never delete
          if (FM.toast) FM.toast(c.visible === false ? 'Camera hidden' : 'Camera shown', 1100);
          if (FM.timeline) FM.timeline.rebuild();
          if (FM.requestRender) FM.requestRender();
          if (FM.history) FM.history.commit();
        }
        syncCam();
      });
    }
    /* ---- view bar, second group (v5.03) --------------------------------------------------------
     * Ezra: "add the playback speed buttons in the menu that pops up when you press on the view
     * options button, along side loop playback, mark export start and mark export end, clear export
     * marks, and zoom timeline in buttons… if you hold them in they max zoom or max zoom out."
     * All of these were ⋯ entries; this is the second batch of that menu to find a real home. They
     * are LEFT in the ⋯ menu for now — Ezra asked to empty it gradually, not to cut it over. */
    const vbRateLbl = document.getElementById('vb-ratelabel');
    /* Subscribed below, once it is defined — this is the rail that read 1× while he was changing the
       speed from the transport (queue 622). */
    const syncViewBar = () => {
      if (vbRateLbl) vbRateLbl.textContent = (FM.previewRate || 1) + '×';
      const lb = document.getElementById('vb-loop'); if (lb) lb.classList.toggle('on', !!FM.loop);
      // Read back from where each one really lives — never from a copy. A second copy of "is snapping
      // on" is exactly how the old ⋯ menu used to show the wrong tick.
      const sb = document.getElementById('vb-snap');
      if (sb) sb.classList.toggle('on', !!(FM.timeline && FM.timeline.isSnapping && FM.timeline.isSnapping()));
      const gb = document.getElementById('vb-guides'); if (gb) gb.classList.toggle('on', !!FM.showGuides);
      const ob = document.getElementById('vb-onion'); if (ob) ob.classList.toggle('on', !!FM.onionSkin);   // #1249
      const P = FM.scene && FM.scene.project;
      const marked = !!(P && (P.loopIn != null || P.loopOut != null));
      const mc = document.getElementById('vb-markclear'); if (mc) mc.classList.toggle('dim', !marked);
      const zi = document.getElementById('vb-tlin'), zo = document.getElementById('vb-tlout');
      const z = FM.timeline && FM.timeline.getZoom ? FM.timeline.getZoom() : null;
      /* #860 hunt #7: the deepest zoom is 12 only while the project is short enough to lay out at 12 (FM.timeline.maxZoom),
         so the zoom-in arrow dims against that and does not stay lit at a maximum it cannot pass */
      const zMax = FM.timeline && FM.timeline.maxZoom ? FM.timeline.maxZoom() : 12;
      if (z != null) { if (zi) zi.classList.toggle('dim', z >= zMax - 0.01); if (zo) zo.classList.toggle('dim', z <= 0.0201); }
      // #1385 P1: the speed pair at the ladder's ends (0.1x and 8x) looks dimmed and says so; a press there did nothing silently
      const r = FM.previewRate || 1;
      limitDim(document.getElementById('vb-slower'), r <= 0.1 + 1e-6);
      limitDim(document.getElementById('vb-faster'), r >= 8 - 1e-6);
    };
    /* PC: ONE row, no side rail (queue 168). His words: "on pc we can lokey remove the side bar, put
   * export on the far left of the row with the play buttons…", amended to: back button far left; the
   * refresh chip, settings cog and export at the far right, in that order, with view options outermost.
   *
   * The buttons are MOVED, not duplicated. A second copy would mean two ids, two click handlers and two
   * things to keep in sync, and this app has already paid for that once — the whole point of the rail
   * going away is that there is one door to each action, not two.
   *
   * Play cannot drift as the row fills, which he specifically warned about: the desktop transport is a
   * 1fr/auto/1fr grid, so the flanking columns are equal BY CONSTRUCTION and the centre stays centred
   * however many buttons land on either side.
   *
   * "they only show up when they should, not always there" — delete/bind/group are selection-dependent,
   * so the row grows and shrinks rather than showing three permanently-dimmed buttons. */
  /* ⚠️ THE TEARDOWN DELETES ANYTHING IT DID NOT BORROW, and #btn-share is exactly that (queue 921 S3).
     `pcTransportTeardown` puts back the controls `grab` recorded and then REMOVES the three wrappers —
     so a share button that collab-ui.js inserted into `#t-far` beside Export, after the build had
     already latched, goes with the wrapper. Measured: narrow a desktop window past 701px with Labs on
     and the button is gone until something calls install again, which nothing does. Re-syncing here
     covers both directions with one line: on a teardown it is rebuilt beside Export back in the top
     bar, and on a build it is re-homed beside Export wherever the far list has just put it. Labs off
     makes it a no-op — `syncLabs` builds nothing at all when the switch is off.
     #983: GONE, with the button. His words: "on pc get rid of the button that was originally to invite friends, as we now
     have it built into the settings cog". There is no Share in this row in any state now — the one #btn-share is the phone's
     person+ on the video (collab-ui.js shareHost), which a build or a teardown of this row never touches — so the re-sync
     (pcSyncShare → syncLabs on every build and teardown) had nothing left to do and went too. */

  function pcTransportLayout() {
    const t = document.getElementById('transport');
    if (!t) return;
    const pc = !window.matchMedia || window.matchMedia('(min-width: 701px)').matches;
    if (!pc) { if (t._pcBuilt) pcTransportTeardown(t); return; }   // …and a narrowed window gives them back (queue 405)
    if (t._pcBuilt) return;                // idempotent: refreshAll calls this a lot
    const right = t.querySelector('.t-right');
    const menu = document.getElementById('btn-layermenu');
    /* REMEMBER WHERE EVERY BORROWED CONTROL CAME FROM, so this can be undone (queue 405).
       The build MOVES five controls out of the top bar into this row, and it used to be one-way: `_pcBuilt`
       latched true and nothing put them back. Narrow a desktop window past 701px and the phone got a
       thirteen-control row wrapped onto two lines — a real bug nobody had reported, and the thing that made
       a width sweep impossible to write, because `atPhoneWidth` produces exactly that state and it is an
       artefact of the resize rather than anything a phone renders.
       The home is captured at MOVE time, next-sibling included, so a restore puts each control back in its
       original order rather than appending them all at the end. */
    const homes = (t._pcHomes = []);
    const grab = id => {
      const el = document.getElementById(id);
      if (el && el.parentNode) homes.push({ el: el, parent: el.parentNode, next: el.nextSibling });
      return el;
    };
    if (!right || !menu) return;

    /* far left — leaving a project is where it was on the rail, and nothing else.
     * v7.75 put the name field here too; v7.80 took it back out (queue 231). His words: "on the left
     * side, for some reason, that layers text edit box pops up, and it's really messy. Instead, that
     * layers text edit button that pops up should instead be replacing the projects text edit button."
     * So there is ONE name field on desktop and it lives in the inspector header, where the project
     * name already was — it shows the layer's name while one is selected and the project's otherwise.
     * A field that appears and disappears beside the back button was the "messy" part, and a second
     * copy of the project name was the reason it had to appear and disappear. */
    const home = document.createElement('div'); home.id = 't-home';
    const back = grab('btn-back'); if (back) home.appendChild(back);
    if (home.childNodes.length) t.appendChild(home);

    // …after the duplicate button, the three that depend on what is selected
    /* PARENT first, then delete (v7.81, queue 232). Ezra: "instead of it being the first one to the
     * right of the select layers button… it should be like one over. So the one that's next to the
     * select layers button should be the parenting button." Group is unmentioned and goes last: it only
     * appears at 2+ selected, and putting it third keeps delete exactly "one over" as asked in both the
     * one-layer and the many-layer case. */
    const sel = document.createElement('span'); sel.id = 't-sel';
    /* ON THE RIGHT, AND ALL FOUR IN ONE PILL (queue 425). Ezra, with a desktop screenshot: "THE three
       buttons on pc with trash copy and parent need to be on the right side not left and also the
       background they have is too subtle".
       COPY (#btn-layermenu) DELIBERATELY STAYS ON THE LEFT, and that is a conflict with his own words
       rather than an oversight. Queue 373, one day earlier: "move the copy paste to where they were on
       the left side and on its right put a little switch toggle that moves the add menu button to the
       top of to the bottom of the timeline" — so copy's position on the left is something he asked for
       explicitly, and the add-row switch is placed RELATIVE to it. Moving copy would undo that and leave
       the switch anchored to nothing. Building it either way silently would overwrite one instruction
       with the other, so the layer-action group moves and copy does not, and the entry asks him which he
       meant. One word from him moves it.
       APPENDED to the right side, so the group ends up outermost there exactly as it was outermost on the
       left — a mirror of where it was, not a new arrangement. The pill's own contrast is in styles.css.
       The centring is safe by construction (the flanking tracks are minmax(0,1fr), #373 clause 8) and
       `playhead-play-centre` proves it. */
    ['btn-parent', 'btn-del-layer', 'btn-group', 'btn-maskgroup', 'btn-more-layer'].forEach(id => { const b = grab(id); if (b) sel.appendChild(b); });
    if (sel.childNodes.length) right.appendChild(sel);

    // far right — refresh chip, NOTES, cog, export, then view options OUTERMOST (his amendment)
    /* btn-notes was left behind by v7.52 and he caught it: "you still havent moved all the buttons on
     * the pc version to where they should be, like the notepad button" (queue 229). Everything else in
     * .top-actions came down to this row; notes did not, so it was stranded alone in a 50px header that
     * otherwise held nothing but the wordmark. The order below is the one queue 171 wrote down and the
     * comment beside the button in index.html has claimed ever since — refresh · notes · cog · export
     * — which was true while they all lived in the top bar and quietly stopped being true when the rest
     * of them moved. */
    const far = document.createElement('div'); far.id = 't-far';
    /* …and the version chip goes through the same recorder (queue 405). It is the ONE control this build
       moves by querySelector rather than by id, so the first version of the teardown did not know where it
       came from and deleted it with the wrapper — the suite's "the version on screen matches POLISH-LOG"
       test went red with "no version label in the header", which is exactly the sort of thing a one-way
       build hides until someone tries to undo it. */
    const ver = document.querySelector('.brand .ver');
    if (ver && ver.parentNode) { homes.push({ el: ver, parent: ver.parentNode, next: ver.nextSibling }); far.appendChild(ver); }
    /* "On pc it can go on the play button row along side everything else" (queue 248) — so btn-help
       comes DOWN out of the desktop top bar and rides here, before notes, matching the phone's order.
       Adding it to this list is the whole PC half: #171's order becomes ver · ? · notes · cog ·
       Export · ⛶. The suite's Studio test carries the list, so dropping one in a future migration is
       red rather than shipped — which is exactly how btn-notes went missing in v7.52. */
      /* …and #btn-opts LAST, so on PC it lands beside the view-options button exactly as he asked —
         "on pc it will be on the right side next to where the view options button is" (queue 851). It
         rides this list rather than a resize listener of its own because `grab` records where each
         button came from and the teardown puts it back; on the phone it stays where index.html has it,
         at the left end of the transport row. */
      /* …with #btn-opts BESIDE the view-options button but not OUTSIDE it (queue 851). He asked for it
         "next to where the view options button is", and the Studio layout test has asserted since queue
         171 that ⛶ is the outermost control on the right — so it goes immediately before it. Both things
         are true this way; putting it last made the suite red, correctly. */
      /* …and #btn-share immediately before Export (queue 921 S3, spec §4.2). It only EXISTS while
         Settings → Labs → Live collaboration is on — collab-ui.js builds it and takes it away again —
         so with the switch off `grab` returns null and this row is byte-identical to what it was, which
         is what keeps the Studio layout test green. It has to be in this list rather than only beside
         Export in the top bar: the switch can be turned on after this build has already latched
         `_pcBuilt`, and also before it, and a button that is only correct in one of those two orders is
         a button that is in the wrong place half the time. */
      /* #983: …and it LEFT this list — "on pc get rid of the button that was originally to invite friends, as we now have it
         built into the settings cog". The cog opens Friends beside Canvas settings (#978), so the row is ver · ? · notes ·
         cog · Export · options · ⛶ with the feature on or off, sharing or not. ⚠️ It must NOT come back here as an id: the one
         #btn-share is the person+ on the VIDEO now, and `grab` takes by id wherever a node is — it would lift the phone's
         door off the stage into this row. */
      ['btn-help', 'btn-notes', 'btn-settings', 'btn-export', 'btn-opts', 'btn-amfit'].forEach(id => { const b = grab(id); if (b) far.appendChild(b); });
    if (far.childNodes.length) t.appendChild(far);

    t._pcBuilt = true;
    pcTransportSync();
    pcTransportWatchRoom(t);   // queue 979
  }
  /* "they only show up when they should, not always there."
   *
   * Delete and Bind ONLY. btn-group already has an owner — syncTopBar has set its display since queue
   * 53 — and a second writer for the same button is how two authorities end up disagreeing about
   * whether it is on screen. It cost this change one red test to remember that.
   * These two had no owner because they lived in #topbar-extra, which is display:none on PC: moving
   * them into the row is the first time either has ever been visible here, so the rule is new, not
   * duplicated. The #t-sel wrapper is never hidden itself — flex drops display:none children from
   * layout, so an empty one is already 0 wide and hiding it would be a third thing to keep in sync. */
  function pcTransportSync() {
    if (!document.getElementById('t-sel')) return;
    const n = FM.selectionIds ? FM.selectionIds().length : ((FM.scene && FM.scene.selectedId) ? 1 : 0);
    const total = (FM.scene && FM.scene.layers) ? FM.scene.layers.length : 0;
    const show = (id, on) => { const b = document.getElementById(id); if (b) b.style.display = on ? '' : 'none'; };
    show('btn-del-layer', n >= 1);
    show('btn-parent', n >= 1 && total >= 2 && (!FM.canParent || FM.canParent()));   // #1388 (9): the one rule, syncTopBar's
    show('btn-more-layer', n >= 1);   // queue 233 — the full clip menu had no button on PC at all
    /* The group's own ground (queue 242) has to leave with its buttons: hidden children still leave the
     * wrapper's padding and background behind, which is an empty 10px pill sitting in the row. */
    const selWrap = document.getElementById('t-sel');
    if (selWrap) selWrap.classList.toggle('has-sel', n >= 1);
    /* GREY OUT LAYER ACTIONS WITH NOTHING SELECTED (queue 280). Ezra circled this button: "make this
       button greyed out when a layer isnt selected." It opens the actions for the selected layer, so
       with no selection there is nothing for it to open — it either did nothing or complained, and
       looked exactly as live as every button beside it either way.
       It is DIMMED, not hidden: the ones in #t-sel above disappear entirely because they belong to a
       group that has its own ground, while this one sits in the plain transport row where a hole would
       shuffle the other controls sideways every time you deselected. `is-off` is the app's existing
       word for this — undo and redo already wear it — rather than a second look meaning the same. */
    /* ⚠️ NOT DIMMED ANY MORE (queue 717). Ezra: "Rn the copy paste button is greyd out when u have nothing
       selected but it still works when u have nothing selected so make it always white". He is right on
       both counts: the button opens the clipboard menu, and two of its rows — Select all, Paste on
       timeline — need no selection at all, so a dimmed button was a lie about a working door. The rows
       that DO need a selection (Copy selected, Paste look…) are still greyed inside the menu, one by one,
       which is where that information belongs. The note above this block explains why it was dimmed; it
       is kept as history, and this overrides it on his word. */
    const lm = document.getElementById('btn-layermenu');
    if (lm) {
      lm.classList.remove('is-off');
      lm.setAttribute('aria-disabled', 'false');
    }
  }
  /* ---- THE RIGHT-HAND RUN FITS THE WINDOW (queue 979) ----------------------------------------------------------------
     styles.css now holds the left group inside the row (its track has its content as a floor, and the back button's
     width is reserved), so on a narrow window play slides right — and the right-hand run (skip · undo · redo · the
     layer group) slides with it. Measured with only that in place (every 3px, 701–1012): with two selected ⋯ ran past
     the window's edge from 701 to ~872px (past the row's 14px inset to ~887), with one selected to ~791 (~806). So the
     row steps down, as far as it must and no further:
       1. `.t-snug` closes the gaps (skip → undo keeps its 12px, #420/#763);
       2. `.t-small` takes the row's boxes to 28px — the #405 floor, the glyphs keep their 21px;
       3. `.t-fold` takes Group and Masking group off the row. Only these two, because they are the only ones that are
          ALSO in ⋯: FM.layerMenuItems lists "Group Selection" and "Masking Group" whenever two or more are selected,
          which is exactly when these buttons show. Parent is in no menu and delete was taken out of ⋯ on his word
          (#221), so both stay. Measured: with 1 and 2 in place ⋯ still ended at ~754 in a 701px window with two
          selected — 53px past the edge — and the two buttons are 56px.
     Decided against the WIDEST the layer group can get — every button it holds shown, as with two or more selected —
     so the row never re-flows when a second layer is shift-clicked; the same reason #970 measures its band that way.
     Each step is measured with the ones after it off, in this one task, so nothing is painted part-way and a decision
     cannot flip itself back. The limit is the row's own edge padding (14px), the same inset the far run keeps; on the
     very narrowest windows the last step still ends inside the window rather than inside that inset (at 701, ⋯ is 667–695
     and its group's edge ~698),
     which is the most the row can do without a second band (#970's pick).
     ⚠️ …AND THE SAME MEASUREMENT DECIDES THE BAND (queue 970). Under 1226px the far run hangs in #801's band whatever is
     selected (styles.css' media block). Above it, that line was ONE selected's: with two or more the group is 80px wider
     and the ⋯ sat under the version chip to ~1370 (at 1280 its centre hit `.ver`, and a click there force-updates the
     app). So with the steps decided, the widest group is compared with the far run's left edge, and `.t-band` drops the
     far run into the band wherever the group would come within one far-run gap (8px) of it. Horizontal positions do not
     depend on the band — the far run is absolute at the row's right and the band only moves it down — so the decision
     cannot flip itself back; and against the widest group, so shift-clicking a second layer never moves the row. */
  function pcTransportRoom() {
    const t = document.getElementById('transport');
    if (!t) return;
    /* The PC row outlives a narrowed window until the media query's change tears it down (#405, #1346), a moment after the resize,
       and every rule these classes drive is inside the 701px block — so below it there is nothing to decide, and nothing is measured. */
    const pc = !window.matchMedia || window.matchMedia('(min-width: 701px)').matches;
    if (!t._pcBuilt || !pc) { t.classList.remove('t-snug', 't-small', 't-fold', 't-band'); return; }
    const tr = t.getBoundingClientRect();
    if (tr.width < 2) return;                                   // not laid out (Home in front) — the observer decides when it is
    const right = t.querySelector('.t-right'), sel = document.getElementById('t-sel');
    if (!right) return;
    const kids = sel ? Array.prototype.slice.call(sel.children) : [];
    const was = kids.map(k => k.style.display), had = !!(sel && sel.classList.contains('has-sel'));
    const reach = () => {
      let r = -Infinity;
      Array.prototype.forEach.call(right.children, c => { const b = c.getBoundingClientRect(); if (b.width > 0 && b.height > 0) r = Math.max(r, b.right); });
      return r;
    };
    let band = false;
    try {
      kids.forEach(k => { k.style.display = ''; });
      if (sel) sel.classList.add('has-sel');
      const limit = tr.right - 14;
      t.classList.remove('t-snug', 't-small', 't-fold');
      for (const step of ['t-snug', 't-small', 't-fold']) {
        if (reach() <= limit) break;
        t.classList.add(step);
      }
      // queue 970: the widest group, as stepped, against the far run (8px = #t-far's own gap, the chip's to its neighbours)
      const far = document.getElementById('t-far'), fr = far ? far.getBoundingClientRect() : null;
      band = !!(fr && fr.width > 0 && fr.height > 0 && reach() + 8 > fr.left);
    } finally {
      kids.forEach((k, i) => { k.style.display = was[i]; });
      if (sel && !had) sel.classList.remove('has-sel');
    }
    const wasBand = t.classList.contains('t-band');
    t.classList.toggle('t-band', band);
    /* queue 970 review: the stage just changed height with no window resize of its own, so whatever follows the band
       (the ⚙ pop-up, the fx sheet, the selection outline, the preview's scale) is told here, through the divider's door. */
    if (wasBand !== band && FM.tlBandResized) { try { FM.tlBandResized(); } catch (e) {} }
  }
  /* #1384 (24), #1389 (4) and (20): EVERY FIELD THAT NAMES A LAYER OR THE PROJECT. What he types is the name as he types it, less the spaces at its ends. A field left
     empty, or holding only spaces, names nothing: the name it had when he went in comes back, in the field and on what it names, at Enter and when he leaves, and no undo
     step is made of it. It names what it named when he went in, although another layer is chosen before the field has let go. who(): what the field names now, a layerNamer
     or a projectNamer ({ get, set }); after(): whatever follows what the field shows. */
  function nameField(field, who, after) {
    let own = null, was = '';
    const start = () => { own = who(); was = own ? String(own.get() || '') : ''; };
    const show = () => { if (after) after(); };
    const settle = () => {
      if (!own) return;
      const now = own.get();
      if (now === null) { own = null; return; }   // the layer has gone (an undo, a friend)
      if (!field.value.trim() && was.trim() && now !== was) own.set(was);
      field.value = String(own.get() || '') || own.none; was = String(own.get() || '');
      show();
    };
    field.addEventListener('focus', start);
    field.addEventListener('input', () => {
      if (!own || document.activeElement !== field) start();
      const v = field.value.trim();
      if (own && v && own.get() !== null && own.get() !== v) own.set(v);
      show();
    });
    field.addEventListener('change', () => { settle(); if (document.activeElement !== field) own = null; if (FM.history) FM.history.commit(); });
    field.addEventListener('blur', () => {   // and it shows what it names now: another layer may have been chosen meanwhile
      settle(); own = null;
      const now = field.readOnly ? null : who();
      if (now) field.value = String(now.get() || '') || now.none;
      if (FM.syncTopBar) FM.syncTopBar();
    });
  }
  /* a layer's name, by its id (an undo puts new objects in); null where there is no such layer, and none to begin with where none is chosen */
  function layerNamer(L, after) {
    if (!L) return null;
    const id = L.id, find = () => FM.layerById(FM.scene, id);
    return { none: '', get: () => { const l = find(); return l ? l.name || '' : null; }, set: v => { const l = find(); if (!l) return; l.name = v; if (after) after(); if (FM.timeline) FM.timeline.rebuild(); } };
  }
  /* the project's, said to its other fields; null once another project is open */
  function projectNamer(field) {
    const open = () => (FM.projects && FM.projects.currentId ? FM.projects.currentId() : null), id = open();
    return { none: 'Untitled', get: () => open() === id ? FM.scene.project.name || '' : null, set: v => { if (open() !== id) return; FM.scene.project.name = v; projectNameSay(field); } };
  }
  FM.nameField = nameField; FM.layerNamer = layerNamer; FM.projectNamer = projectNamer;   // the phone's two are js/mobile.js's
  /* the project's name typed in one of its fields, said to the others: the phone's, and the two that hold a layer's name while one is chosen */
  function projectNameSay(from) {
    const v = FM.scene.project.name, sel = FM.selectedLayer ? FM.selectedLayer(FM.scene) : null;
    ['proj-name-m'].concat(sel ? [] : ['proj-name', 'proj-name-s']).forEach(id => {
      const e = document.getElementById(id);
      if (e && e !== from && document.activeElement !== e) e.value = v;
    });
  }
  /* Re-decided on a window resize, and by a ResizeObserver on the row (the panel changes width without one — the PC text
     editor folds the inspector away, #519; measured at 760 with two selected: .t-snug .t-small .t-fold → .t-snug while
     it is open, and back when it closes), on the pill (its width is the font's) and on the layer group (a Viewer's copy hides
     its buttons with !important, which the measuring cannot un-hide, so the widest it can get changes with the role),
     and on the far run (queue 970: its width is the chip's label and whatever it holds, and it sets where the band starts).
     On the next animation frame: a resize's own handlers (timeline.js republishes --tl-panel-left, which sets where
     play sits) run first, and a frame requested from a resize event still runs before that frame is painted; deciding
     inside an observer callback is what #970 measured raising "ResizeObserver loop completed with undelivered
     notifications". */
  let pcRoomQueued = 0, pcRoomResizeHooked = false;
  function pcTransportRoomSoon() {
    if (pcRoomQueued) return;
    pcRoomQueued = requestAnimationFrame(() => { pcRoomQueued = 0; pcTransportRoom(); });
  }
  function pcTransportWatchRoom(t) {
    if (t._roomRO) { try { t._roomRO.disconnect(); } catch (e) {} t._roomRO = null; }
    if (t._roomEdge) { try { t._roomEdge.disconnect(); } catch (e) {} t._roomEdge = null; }
    if (typeof ResizeObserver !== 'undefined') {
      const ro = (t._roomRO = new ResizeObserver(pcTransportRoomSoon));
      [t, document.getElementById('time-readout'), document.getElementById('t-sel'), document.getElementById('t-far')].forEach(el => { if (el) ro.observe(el); });
      /* …AND THE ROW'S OWN EDGE (#1255, 13 Dec). Its right padding follows the panel's left edge as far as the row's width less 90 px (styles.css), so in a narrower
         row what is inside the padding stays 76 px wide whatever the row does, and the watcher above never hears of it: Export opened over the sound pads took the row
         from 691 px to 455, and the far run stayed on the row's line, over the time and the play keys. */
      const edge = (t._roomEdge = new ResizeObserver(pcTransportRoomSoon));
      edge.observe(t, { box: 'border-box' });
    }
    if (!pcRoomResizeHooked) { pcRoomResizeHooked = true; window.addEventListener('resize', pcTransportRoomSoon); }
    pcTransportRoom();
  }
  /* THE UNDO for pcTransportLayout (queue 405). Restores every borrowed control to the exact parent and
     position it was taken from, then removes the three wrappers the build created. Without this the row
     could only ever grow: `_pcBuilt` latched and a window narrowing past 701px kept a desktop row on a
     phone-width screen, wrapped onto two lines. */
  function pcTransportTeardown(t) {
    t = t || document.getElementById('transport');
    if (!t || !t._pcBuilt) return;
    const homes = t._pcHomes || [];
    for (let i = homes.length - 1; i >= 0; i--) {
      const h = homes[i];
      /* ⚠️ A CONTROL THAT IS NO LONGER IN THE PAGE MUST NOT BE PUT BACK (queue 921 S3 review).
         `homes` holds live JS references, and `insertBefore` will happily re-attach a DETACHED node. So
         a #btn-share that this row had borrowed, and that collab-ui removed by id when Ezra turned Labs
         off, came BACK into the top bar the next time a window narrowed past 701px — visible, with its
         original click listener still on it (removeChild does not drop listeners) and `U.share()`
         returning early because Labs is off. A live-looking dead button, and a direct breach of §23's
         "no collaboration DOM at all". `uninstall()` cannot sweep it either: it had already latched
         `installed = false`. One comparison closes it for every borrowed control, not just this one. */
      if (!h || !h.el || !h.parent || h.el.isConnected === false) continue;
      try { h.parent.insertBefore(h.el, h.next && h.next.parentNode === h.parent ? h.next : null); } catch (e) {}
    }
    ['t-home', 't-sel', 't-far'].forEach(id => { const w = document.getElementById(id); if (w && !w.childNodes.length) w.remove(); else if (w) w.remove(); });
    t._pcHomes = null; t._pcBuilt = false;
    if (t._roomRO) { try { t._roomRO.disconnect(); } catch (e) {} t._roomRO = null; }   // queue 979: the fit is the PC row's, and the row is gone
    if (t._roomEdge) { try { t._roomEdge.disconnect(); } catch (e) {} t._roomEdge = null; }
    t.classList.remove('t-snug', 't-small', 't-fold', 't-band');
  }
  FM.pcTransportTeardown = pcTransportTeardown;
  FM.pcTransportLayout = pcTransportLayout;
  FM.pcTransportSync = pcTransportSync;
  /* #980 (1 Dec): the band decided NOW, for a caller that has just changed one of its inputs and measures next. js/editor-mode.js
     apply() calls it as the editor flips, so the morph measures the panel where the band leaves it (the observer above decided it a
     frame or two later, after the morph had measured). */
  FM.pcTransportRoom = pcTransportRoom;
  /* Build it at STARTUP, not on the first refresh. The row is part of the app's chrome, so anything
   * that reads the layout before a render — the suite's layout test does exactly this — must find it
   * already assembled rather than in whatever state the markup shipped in. Idempotent, so the calls
   * from refreshAll and syncTopBar remain harmless. */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pcTransportLayout);
  else pcTransportLayout();
  /* …AND WHENEVER THE WINDOW CROSSES 701px, BOTH WAYS (#1346 item 3). His words: "Opening a project at phone width, then widening to
     computer width without reload: Back, Export and Settings disappear until reload." The stylesheet turns into the computer's the
     moment the window is wide enough, and this row, the only place a computer has those three, came with the next refresh: nothing
     asked for it on a resize. The same for a phone turned sideways past 700px; and a window narrowed to a phone's kept the computer's
     row, wrapped on two lines, until a refresh took it down. So the media query's own change asks. It is added once, here, and
     pcTransportLayout builds only a row that is not built and takes down only one that is, so no crossing makes a second button.
     What hangs off this row (a card out of one of its buttons, the ⚙ pop-up) was placed by the window's resize, which comes before
     this and saw the row as it had been: tlBandResized places all of it again. */
  const pcRowMq = window.matchMedia ? window.matchMedia('(min-width: 701px)') : null;
  const pcRowCross = () => {
    pcTransportLayout();
    if (FM.tlBandResized) { try { FM.tlBandResized(); } catch (e) {} }
    /* …AND WHAT HE HAS CHOSEN GOES ACROSS WITH IT (#1380 clause 5). His words: "Select a clip at computer width, shrink to phone width:
       bottom inspector stays blank until reload." A layer's settings stand in the card beside the picture on a computer and in the sheet at
       the foot on a phone, and the sheet is raised, docked and filled by a refresh (js/mobile.js syncSheet); the window's resize only put
       the card away. So the crossing refreshes once, both ways: the card comes back with the computer's page, not the phone's. Only with
       something chosen, and only while the timeline it is chosen on is the one on the screen (FM.timeline.seen). */
    try { if (FM.selectionIds && FM.selectionIds().length && FM.timeline && FM.timeline.seen && FM.timeline.seen()) FM.refreshAll(); } catch (e) {}
  };
  if (pcRowMq) { if (pcRowMq.addEventListener) pcRowMq.addEventListener('change', pcRowCross); else if (pcRowMq.addListener) pcRowMq.addListener(pcRowCross); }

  /* ---- DO THIS DEVICE'S SCROLLBARS TAKE WIDTH? (#1182) ---------------------------------------------
   * A Windows PC (and real desktop Linux Chrome, or a Mac set to always show scrollbars) draws CLASSIC
   * scrollbars that take 15px of layout; the iPhone and a default Mac overlay theirs and take none. The two
   * phone-width fixes in styles.css (the effects list, the empty timeline) hide the bar only under
   * html.fm-classic-sb, so the iPhone keeps its scroll indicator, the only cue that a list scrolls (the PM,
   * 24 Oct). Measured once on a hidden 100px probe; returns the gutter in px. */
  function detectClassicScrollbars() {
    let gutter = 0;
    try {
      const probe = document.createElement('div'), inner = document.createElement('div');
      probe.style.cssText = 'position:absolute;left:-200px;top:0;width:100px;height:50px;overflow-y:scroll;visibility:hidden;';
      inner.style.height = '200px';
      probe.appendChild(inner);
      document.body.appendChild(probe);
      gutter = probe.offsetWidth - probe.clientWidth;
      probe.remove();
    } catch (e) { gutter = 0; }
    document.documentElement.classList.toggle('fm-classic-sb', gutter > 0.5);
    return gutter;
  }
  FM.detectClassicScrollbars = detectClassicScrollbars;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', detectClassicScrollbars);
  else detectClassicScrollbars();

  /* ---- THE PANEL REACTS TO THE CURSOR (queue 286) ---------------------------------------------
   * Ezra: "on the add menu and layer edit menu on pc a glow should follow ur curser… its not just a
   * simple glow on ur curser but it makes it feel like the area around ur curser knows its there and
   * is reacting to it."
   * That distinction decides the whole implementation. A blob parented to the pointer is one element
   * moving; what he described is the SURFACE responding — so nothing here draws a glow at the cursor.
   * The cards' own borders light on the side the cursor is near, and the panel carries a soft wash
   * under them, so the light belongs to the panel and the cursor is only where it happens to fall.
   * ONE PAIR OF NUMBERS DOES ALL OF IT. The card rings are painted with a gradient at
   * `background-attachment: fixed`, which resolves against the VIEWPORT rather than each element — so
   * every card samples the same screen-space spotlight from the same two variables, and no card needs
   * its own coordinates. Writing per-card positions would have meant a getBoundingClientRect per card
   * per frame, on a panel that can hold seventy of them.
   * Cost, because this app is frame-tight and the quality ladder exists for a reason: pointermove only
   * stores two numbers, one rAF writes two custom properties, and the whole thing stands down while
   * FM.playing — a decoration must never take frames from playback. Off entirely under
   * prefers-reduced-motion, and desktop-only, which is what he asked for. */
  function setupPanelGlow() {
    trackGlow(document.getElementById('inspector-panel'), true);
    /* THE SAME TRACKER ON THE HOME LIST (queue 650). Ezra asked for the project cards to react to the
       cursor "kinda like how in the editing menu it does the same thing when hovering over the add
       menu" — he named the reference, so this is that mechanism pointed at a second surface rather
       than a second mechanism. One writer, two hosts, which is #116's standing warning about what
       happens when two surfaces meant to feel identical each get their own copy of the code.
       No playback guard here: the home screen is not on screen while anything is playing. */
    trackGlow(document.querySelector('#home-screen .hm-scroll'), false);
  }
  function trackGlow(panel, guardPlayback) {
    if (!panel) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    /* COALESCED ON A CLOCK, NOT ON requestAnimationFrame — and that is not a style preference.
       rAF was the obvious throttle and it made the feature impossible to demonstrate: it does not fire
       at all in the browser pane this is developed in, and it did not fire under headless Chrome's
       virtual time either, so both probes reported an unwritten variable and a dead glow for code that
       was fine. An undemonstrable mechanism is the exact thing that got the queue-284 resize hook
       written and reverted once already.
       A 16ms gate costs the same and is observable anywhere: pointermove arrives at most ~120/s, this
       drops it to one write per frame, and the work per write is two custom properties — no layout is
       read, which is where a cursor effect would actually cost frames. */
    let on = false, last = -1e9;
    panel.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;             // a finger has no hover; this is the PC feature
      if (!matchMedia('(min-width: 701px)').matches) return;
      if (guardPlayback && FM.playing) return;           // never spend a playback frame on a decoration
      const now = (window.performance && performance.now) ? performance.now() : Date.now();
      if (now - last < 16) return;
      last = now;
      if (!on) { on = true; panel.classList.add('glow-on'); }
      panel.style.setProperty('--glow-x', Math.round(e.clientX) + 'px');
      panel.style.setProperty('--glow-y', Math.round(e.clientY) + 'px');
    });
    const off = () => { on = false; panel.classList.remove('glow-on'); };
    panel.addEventListener('pointerleave', off);
    /* Playback starting mid-hover would otherwise leave the ring lit at a stale position for as long as
       it ran, which reads as a stuck highlight rather than as something reacting. FM.play calls this;
       there is no play EVENT to listen for, and inventing one would have been a second source of truth
       for something the function already knows. */
    if (guardPlayback) FM._panelGlowOff = off;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupPanelGlow);
  else setupPanelGlow();

  FM.syncViewBar = syncViewBar;
    const bindVb = (id, fn) => { const b = document.getElementById(id); if (b) b.addEventListener('click', () => { fn(); syncViewBar(); }); return b; };
    FM.onPreviewRate(syncViewBar);   // queue 622 — the rail follows the transport, not just its own buttons
    bindVb('vb-slower', () => stepViewRate(-1));
    bindVb('vb-faster', () => stepViewRate(1));
    bindVb('vb-loop', () => { FM.loop = !FM.loop; if (typeof syncLoopUI === 'function') syncLoopUI(); });
    // Each one presses the control that OWNS the toggle rather than flipping a flag here — the same
    // contract the settings panel uses. One writer, so the bar and the panel can never disagree.
    const pressHidden = (id) => { const b = document.getElementById(id); if (b) b.click(); };
    // Onion skin is back in View options (#1249, his words: "we have that in the three dot the view options menu"), and
    // it is the ONE door again: the layer ⋯ menu's entry is gone. It ghosts the selected layer, as it always has.
    bindVb('vb-onion', () => pressHidden('btn-onion'));
    bindVb('vb-snap', () => pressHidden('btn-snap'));
    bindVb('vb-guides', () => pressHidden('btn-guides'));
    bindVb('vb-markin', markRegionIn);
    bindVb('vb-markout', markRegionOut);
    bindVb('vb-markclear', clearRegion);
    // The same ladder the transport's speed mode uses, so the two controls can't disagree.
    function stepViewRate(dir) {
      const R = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8], cur = FM.previewRate || 1;
      let i = 0, best = Infinity;
      R.forEach((v, k) => { const d = Math.abs(v - cur); if (d < best) { best = d; i = k; } });
      if (Math.abs(R[i] - cur) < 1e-6) i += dir; else if (dir > 0 && R[i] < cur) i += 1; else if (dir < 0 && R[i] > cur) i -= 1;
      i = Math.max(0, Math.min(R.length - 1, i));
      FM.setPreviewRate(R[i]);
      const pr = document.getElementById('preview-rate'); if (pr) pr.value = String(R[i]);
      const chip = document.getElementById('rate-chip');
      if (chip) { chip.textContent = R[i] + '×'; chip.classList.toggle('hidden', Math.abs(R[i] - 1) < 1e-6 && !chip.classList.contains('armed')); }
    }
    /* Timeline zoom: TAP steps, HOLD runs to the end of the range. Implemented as hold-to-JUMP rather
     * than hold-to-repeat because the range is 0.02–12 — a repeat fast enough to cross that is too
     * fast to stop on anything useful, and Ezra asked for "max zoom or max zoom out", not "keep
     * going while I hold". */
    /* HOLD A VIEW-RAIL BUTTON TO SEE WHAT IT IS (queue 108). Ezra asked what two of them do, and the
     * note in REQUESTS.md is right that a control needing to be explained is a design problem — but the
     * fix cannot be labels under the icons. He already had this rail fixed once for being "crammed in",
     * and it is 46px wide and scrolls because it is full; captions would roughly double its height.
     * A hold costs no space and teaches on the device where `title` does nothing — a phone.
     * TWO buttons already own the hold gesture (timeline zoom in/out, hold = go all the way), so they
     * are skipped rather than fighting over it. And a hold that showed a label swallows the click that
     * follows, so learning what a control is never also toggles it — the whole point is to ask without
     * committing. */
    (function viewRailHints() {
      /* ⚠️ BOTH BARS (queue 851). This was bound to #view-bar alone, and the four controls he asked to
         move — speed, loop, the magnet, the marks — went with their labels: on a phone, where `title`
         does nothing, holding them taught nothing any more. The suite caught it. The chip is placed to
         the LEFT of a button in the vertical rail; above it in the horizontal pop-up, where "to the
         left" runs off the screen for the first control. */
      const rail = document.getElementById('view-bar');
      const optb = document.getElementById('opt-bar');
      if (!rail && !optb) return;
      const OWNS_HOLD = { 'vb-tlin': 1, 'vb-tlout': 1 };
      let chip = null, timer = 0, shown = false;
      const hide = () => { if (chip) { chip.remove(); chip = null; } if (timer) { clearTimeout(timer); timer = 0; } };
      const onDown = (e) => {
        const b = e.target.closest ? e.target.closest('.vb-btn, .vb-z') : null;
        if (!b || OWNS_HOLD[b.id]) return;
        const label = b.getAttribute('title') || b.getAttribute('aria-label');
        if (!label) return;
        shown = false;
        timer = setTimeout(() => {
          timer = 0; shown = true;
          hideChipOnly();
          chip = document.createElement('div');
          chip.className = 'vb-hint';
          chip.textContent = label.split(/: |\. | · /)[0].split(' · ')[0];   // the name, not the whole explanation
          document.body.appendChild(chip);
          const r = b.getBoundingClientRect(), c = chip.getBoundingClientRect();
          /* ⚠️ THE LABEL GOES ON THE CONTROL'S OPEN SIDE (queue 853, found in review). Both panels are
             columns glued to an edge now, so a label placed to the LEFT of a LEFT-glued panel lands on
             the panel itself — measured, it covered the control below the one being held. Put it on
             whichever side has the screen, and clamp it so it can never leave. */
          const onLeftEdge = r.left < window.innerWidth / 2;
          chip.style.top = Math.round(Math.max(6, Math.min(window.innerHeight - c.height - 6, r.top + r.height / 2 - c.height / 2))) + 'px';
          chip.style.left = Math.round(onLeftEdge ? Math.min(window.innerWidth - c.width - 6, r.right + 10)
                                                  : Math.max(6, r.left - c.width - 10)) + 'px';
          if (navigator.vibrate) { try { navigator.vibrate(6); } catch (_) {} }
        }, 380);
      };
      if (rail) rail.addEventListener('pointerdown', onDown);
      if (optb) optb.addEventListener('pointerdown', onDown);
      function hideChipOnly() { if (chip) { chip.remove(); chip = null; } }
      const swallow = (e) => {
        if (!shown) return;
        shown = false;
        e.stopPropagation(); e.preventDefault();   // asked what it is; did not ask to press it
      };
      [rail, optb].forEach((host) => {
        if (!host) return;
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev =>
          host.addEventListener(ev, () => { if (timer) { clearTimeout(timer); timer = 0; } setTimeout(hideChipOnly, 900); }));
        host.addEventListener('click', swallow, true);
      });
    })();

    [['vb-tlin', 1], ['vb-tlout', -1]].forEach(([id, dir]) => {
      const b = document.getElementById(id);
      if (!b) return;
      let lp = null, fired = false;
      b.addEventListener('pointerdown', () => {
        fired = false;
        lp = setTimeout(() => {
          lp = null; fired = true;
          if (FM.timeline && FM.timeline.setZoom) FM.timeline.setZoom(dir > 0 ? 12 : 0.02, FM.time);
          if (FM.toast) FM.toast(dir > 0 ? 'Timeline zoomed all the way in' : 'Timeline zoomed all the way out', 1200);
          syncViewBar();
        }, 480);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, () => { if (lp) { clearTimeout(lp); lp = null; } }));
      b.addEventListener('click', () => {
        if (fired) { fired = false; return; }
        if (FM.timeline && FM.timeline.zoomBy) FM.timeline.zoomBy(dir > 0 ? 1.35 : 1 / 1.35, FM.time);
        syncViewBar();
      });
    });
    const vbZin = document.getElementById('vb-zoomin');
    if (vbZin) vbZin.addEventListener('click', () => FM.zoomCanvasStep(1));
    const vbZout = document.getElementById('vb-zoomout');
    if (vbZout) vbZout.addEventListener('click', () => FM.zoomCanvasStep(-1));

    // transport
    // Play button: tap = play/pause · HOLD = toggle loop mode (whole-timeline repeat). The long-press
    // sets a flag so the trailing click doesn't also toggle playback.
    const playBtn = document.getElementById('btn-play');
    const syncLoopUI = () => {
      const lb = document.getElementById('btn-loop'); if (lb) lb.classList.toggle('active', !!FM.loop);
      if (playBtn) playBtn.classList.toggle('loop-on', !!FM.loop);
    };
    /* PLAY PLAYS. It used to also carry a 550ms hold that toggled Loop and SWALLOWED the tap, and that
     * is the other half of "I just tried adding a song and it won't even play at all sometimes"
     * (queue 96): hold the button a fraction too long — which on a phone is most presses — and the
     * transport does not start, while a setting you did not ask for silently flips. A control that
     * sometimes does nothing and sometimes does something else is worse than one that does less.
     *
     * Removed rather than retuned, because Loop already has a home and he chose it: "Get rid of loop
     * play back out of the settings menu, it should only be in view options." It is the ⟳ on the view
     * rail, which also names itself on hold (queue 108). A second, invisible door to the same toggle
     * that costs you the press is not worth having. */
    playBtn.addEventListener('click', () => FM.togglePlay());
    // Skip ◀ / ▶| step to the PREVIOUS / NEXT snap point (benchmark or selected-clip edge), falling back
    // to the project start / end when there's nothing closer.
    const toStart = document.getElementById('btn-tostart');
    const toEnd = document.getElementById('btn-toend');
    /* ═══ NEVER LAND ON A BLANK FRAME (queue 627) ══════════════════════════════════════════════════
     * Ezra: *"When you tap the jump button to jump to the end or start of a layer it should show the
     * layer, idk why it doesn't"* — with two screenshots of a Group clip and a BLACK preview.
     * The snap points include clip EDGES, and a clip's right edge is `start + duration`, which is the
     * FIRST INSTANT THE LAYER IS NO LONGER DRAWN. So "jump to the end of this layer" has always landed
     * exactly one frame past its last visible frame. The jump was working; the boundary is exclusive.
     * ⚠️ THE RULE IS DELIBERATELY ABOUT BLANKNESS, NOT ABOUT EDGES. Special-casing "if the target is a
     * clip end, subtract a frame" would move the playhead off a boundary he may have wanted — the exact
     * spot you put it to split or to butt the next clip against. This only steps back when the landing
     * frame shows NOTHING and the frame before it shows something, so a boundary with content on it is
     * left alone and the only journeys it changes are the ones that were going to show him black. */
    const frameOf = () => 1 / ((FM.scene.project && FM.scene.project.fps) || 30);
    const somethingAt = (t) => FM.pictureAt(FM.scene, t);   // …and only what is seen is something: over a song the end of a clip was black again (js/compositor.js)
    const notBlank = (t) => {
      if (!(t > 0) || somethingAt(t)) return t;
      const back = Math.max(0, t - frameOf());
      return somethingAt(back) ? back : t;      // still blank a frame earlier — leave it where it was
    };
    const jumpBack = () => {
      const t = FM.time, eps = 1e-3;
      const before = FM.timelineSnapPoints().filter(p => p < t - eps);
      FM.pause(); FM.setTime(notBlank(before.length ? before[before.length - 1] : 0));
    };
    const jumpFwd = () => {
      const t = FM.time, eps = 1e-3;
      const next = FM.timelineSnapPoints().find(p => notBlank(p) > t + eps);   // where it would LAND: a clip's end before a gap lands a frame inside it, so from there the same end was "next" for ever
      FM.pause(); FM.setTime(notBlank(next != null ? next : FM.scene.project.duration));
    };
    // Seam for the suite: the rule is what matters, and it is testable without the transport buttons.
    FM._jumpNotBlank = notBlank;

    /* ---- SPEED MODE (v5.02) --------------------------------------------------------------------
     * Ezra: "if you hold those down, it'll change the play speed… when you hold down one of the
     * buttons, it switches it to a different button that is, like, a plus indicator… and you can spam
     * tap it to make the speed go up. And then once you hold on it again, it switches it back."
     *
     * So it is a MODE, not a hold-to-repeat: hold either jump button and BOTH morph — left to −,
     * right to + — and stay morphed until you hold again. That is what makes spam-tapping work, and
     * it is why both flip together rather than only the one you held: a + you can tap ten times with
     * no − beside it is a trap.
     *
     * The ladder is deliberately finer than the ⋯ menu's 0.25/0.5/1/2/4. That list was built for a
     * menu where each pick costs a trip through two levels, so big jumps made sense; here each step
     * is one tap, and doubling on every tap overshoots instantly. */
    const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
    let speedMode = false;
    const rateChip = document.getElementById('rate-chip');
    // Captured from the DOM rather than hardcoded: the skip glyphs are a <line>+<polygon> pair in
    // index.html, and a hand-copied duplicate here would silently stop matching the moment either is
    // touched — restoring the button would quietly draw the wrong mark.
    const ICON_BACK = toStart ? (toStart.querySelector('svg') || {}).innerHTML || '' : '';
    const ICON_FWD  = toEnd ? (toEnd.querySelector('svg') || {}).innerHTML || '' : '';
    const ICON_MINUS = '<path d="M5 12h14"/>';
    const ICON_PLUS  = '<path d="M12 5v14M5 12h14"/>';
    function syncRateUI() {
      const r = FM.previewRate || 1;
      if (rateChip) {
        rateChip.textContent = (Number.isInteger(r) ? r : r) + '×';
        rateChip.classList.toggle('hidden', !speedMode && Math.abs(r - 1) < 1e-6);
        rateChip.classList.toggle('armed', speedMode);
      }
      [toStart, toEnd].forEach(b => { if (b) b.classList.toggle('speed-mode', speedMode); });
      // #1385 P1: in speed mode − at 0.1x and + at 8x look dimmed; as skip buttons they never are
      limitDim(toStart, speedMode && r <= 0.1 + 1e-6);
      limitDim(toEnd, speedMode && r >= 8 - 1e-6);
      const paint = (b, d) => { if (b) { const sv = b.querySelector('svg'); if (sv) sv.innerHTML = d; } };
      paint(toStart, speedMode ? ICON_MINUS : ICON_BACK);
      paint(toEnd, speedMode ? ICON_PLUS : ICON_FWD);
      if (toStart) toStart.title = speedMode ? 'Slower. Tap to step down. Hold to go back to skip.' : 'Skip to previous benchmark / clip edge · hold for playback speed';
      if (toEnd) toEnd.title = speedMode ? 'Faster. Tap to step up. Hold to go back to skip.' : 'Skip to next benchmark / clip edge · hold for playback speed';
    }
    function stepRate(dir) {
      const cur = FM.previewRate || 1;
      // nearest rung, then move one — so an odd rate set from the ⋯ menu still lands on the ladder
      let i = 0, best = Infinity;
      RATES.forEach((v, k) => { const d = Math.abs(v - cur); if (d < best) { best = d; i = k; } });
      if (Math.abs(RATES[i] - cur) < 1e-6) i += dir; else if (dir > 0 && RATES[i] < cur) i += 1; else if (dir < 0 && RATES[i] > cur) i -= 1;
      i = Math.max(0, Math.min(RATES.length - 1, i));
      FM.setPreviewRate(RATES[i]);
      const pr = document.getElementById('preview-rate'); if (pr) pr.value = String(RATES[i]);
      syncRateUI();
    }
    FM.toggleSpeedMode = function (on) { speedMode = on == null ? !speedMode : !!on; syncRateUI(); };
    FM.onPreviewRate(syncRateUI);      // queue 622 — repaint whoever changed it
    // Hold on EITHER button toggles the mode. The click handler below checks a flag the hold sets, so
    // the release that ends a hold never also fires the tap action underneath it.
    [toStart, toEnd].forEach(b => {
      if (!b) return;
      let lp = null, fired = false;
      b._lpFired = () => fired;
      b.addEventListener('pointerdown', () => {
        fired = false;
        lp = setTimeout(() => { lp = null; fired = true; FM.toggleSpeedMode(); }, 480);
      });
      const end = () => { if (lp) { clearTimeout(lp); lp = null; } };
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, end));
      b.addEventListener('click', () => {
        if (fired) { fired = false; return; }   // that click was the end of a hold
        if (speedMode) stepRate(b === toEnd ? 1 : -1);
        else (b === toEnd ? jumpFwd : jumpBack)();
      });
    });
    syncRateUI();
    const loopBtn = document.getElementById('btn-loop');
    if (loopBtn) loopBtn.addEventListener('click', () => { FM.loop = !FM.loop; syncLoopUI(); });
    const splitBtn = document.getElementById('btn-split');
    if (splitBtn) splitBtn.addEventListener('click', () => { if (FM.scene.selectedId) FM.splitLayer(FM.scene.selectedId); });
    const pn = document.getElementById('proj-name');
    if (pn) {
      pn.value = FM.scene.project.name || 'Untitled';
      nameField(pn, () => layerNamer(FM.selectedLayer(FM.scene)) || projectNamer(pn));   // typing renames the SELECTED layer, else the project
    }
    /* The inspector/Add panel header field (v6.13), and since v7.80 the ONLY name field on desktop
     * (queue 231). It writes whichever name it is currently SHOWING — the selected layer's, or the
     * project's — and pushes a project rename into the other two copies so none of them can disagree. */
    const pns = document.getElementById('proj-name-s');
    if (pns) {
      pns.value = FM.scene.project.name || 'Untitled';
      nameField(pns, () => layerNamer(FM.selectedLayer(FM.scene)) || projectNamer(pns));
    }
    // Top-bar delete: removes the selected layer(s). Sits next to ⋯ / Export (the inspector's own
    // delete/duplicate/thumbnail header row was removed — those live on the timeline / top bar now).
    const btnDelLayer = document.getElementById('btn-del-layer');
    if (btnDelLayer) btnDelLayer.addEventListener('click', () => {
      if (FM.deleteRefused()) return;
      const ids = FM.selectionIds ? FM.selectionIds() : [];
      if (ids.length > 1 && FM.deleteSelected) FM.deleteSelected();
      else if (FM.scene.selectedId) FM.deleteLayer(FM.scene.selectedId);
    });

    /* ═══ #1243 ST7: WHAT EACH ASPECT RATIO IS FOR. His words: "when choosing like your aspect ratio, it would probably be a good idea
       to like tell people like what it is for … what apps would use what aspect ratio. So like Instagram would use what, TikTok would
       use what … So just like a little TikTok logo or whatever." And his pick, 9 Nov: "just do logos without names for the aspect
       ratios". ONE table, read by both places a ratio is chosen (the cog's Canvas card and Home's New project), so they cannot
       disagree. The marks are OUR OWN simple line drawings in the app's ink — no downloaded brand art, no colours — and the names
       are said only to a screen reader (role="img" + aria-label), never on screen. They are other companies' trademarks:
       BEFORE-PUBLISHING.md lists them to re-check before any store release. 4:3 names no app: its mark is a plain tablet. */
    const PLAT_SVG = {
      tiktok: '<path d="M13 3.5v11a3.6 3.6 0 1 1-3.6-3.6"/><path d="M13 3.5c.5 2.6 2.4 4.3 5.2 4.5"/>',
      instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="3.8"/><circle cx="17.1" cy="6.9" r=".9" fill="currentColor" stroke="none"/>',
      youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10.2 9.3v5.4l4.6-2.7z" fill="currentColor" stroke="none"/>',
      facebook: '<circle cx="12" cy="12" r="9"/><path d="M15 7.6h-1.6a2.4 2.4 0 0 0-2.4 2.4V21M8.8 12.6h5.6"/>',
      tablet: '<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><path d="M11 16.2h2"/>'
    };
    const PLAT_NAME = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', tablet: 'iPad and older TVs' };
    FM.ASPECT_USES = { '9:16': ['tiktok', 'instagram', 'youtube'], '16:9': ['youtube'], '4:5': ['instagram', 'facebook'], '1:1': ['instagram', 'facebook'], '4:3': ['tablet'], custom: [] };
    /* Adds the marks row to every chip under `root` that carries a data-aspect (both dialogs' chips); once per chip. */
    FM.paintAspectUses = (root) => {
      (root || document).querySelectorAll('.aspect-chip[data-aspect], .hm-aspect[data-aspect]').forEach(chip => {
        if (chip.querySelector('.ac-uses')) return;
        const uses = FM.ASPECT_USES[chip.dataset.aspect] || [];
        const row = document.createElement('span'); row.className = 'ac-uses';
        if (uses.length) { row.setAttribute('role', 'img'); row.setAttribute('aria-label', 'For ' + uses.map(k => PLAT_NAME[k]).join(', ')); }
        else row.setAttribute('aria-hidden', 'true');
        uses.forEach(k => {
          const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
          s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
          s.setAttribute('aria-hidden', 'true'); s.dataset.plat = k;
          s.innerHTML = PLAT_SVG[k];   // fixed strings from the table above, never user data
          row.appendChild(s);
        });
        chip.appendChild(row);
      });
    };
    FM.paintAspectUses(document);

    // canvas-size / aspect-ratio dialog
    let cvAspect = '9:16';
    const cvDialog = document.getElementById('canvas-dialog');
    const cvClampDim = v => Math.max(16, Math.min(7680, Math.round((parseInt(v, 10) || 16) / 2) * 2));   // even, sane bounds (matches import clamp)
    const cvClampFps = v => Math.max(1, Math.min(120, parseInt(v, 10) || 30));   // the frame rate Apply writes, the bar names and the box shows
    function cvCompute() {
      if (cvAspect === 'custom') return { w: cvClampDim(document.getElementById('cv-cw').value), h: cvClampDim(document.getElementById('cv-ch').value) };
      const base = parseInt(document.getElementById('cv-res').value, 10) || 1080;
      const pr = cvAspect.split(':').map(Number), a = pr[0], b = pr[1];
      let w, h;
      if (a >= b) { h = base; w = base * a / b; } else { w = base; h = base * b / a; }
      return { w: Math.round(w / 2) * 2, h: Math.round(h / 2) * 2 };
    }
    // Canvas background — 'none' means transparent (the compositor skips the fill). Without this the
    // choice made in the New project dialog was a one-way door: nothing else in the app writes it.
    let cvBg = '#000000';
    function cvBgSync() {
      const inp = document.getElementById('cv-bg');
      if (inp && /^#[0-9a-f]{6}$/i.test(cvBg)) inp.value = cvBg;
      document.querySelectorAll('#canvas-dialog .cv-bg-sw').forEach(b => {
        const on = b.dataset.bg === cvBg;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    function cvUpdate() {
      const custom = cvAspect === 'custom';
      /* THE OVERSIZE INSTRUCTION BELONGS IN THE DIALOG (queue 490). It used to be an 11-second toast
         fired on tapping the warning, after which this dialog opened 400ms later and covered it — so
         he got 0.4s to read ~110 characters, and the guidance he needed WHILE choosing a size spent the
         remaining 10.6s as a blurred ghost behind the card. Here it stays on screen for exactly as long
         as he is deciding, and it shows for anyone who opens this dialog on a too-big project, not only
         for the one person who tapped the toast. */
      const ovr = document.getElementById('cv-oversize');
      if (ovr) {
        const P0 = FM.scene && FM.scene.project;
        const tooBig = !!(P0 && FM.projectIsOversize && FM.projectIsOversize(P0));
        ovr.classList.toggle('hidden', !tooBig);
        /* #1271, his words (30 Nov): the big-canvas box "is very large and ai feeling, make it short and sweet". So it is one quiet
           line where the box was (index.html gives it the page's own quiet note, .export-note), with no figures: the Size row under
           it says the size. It shows on the same condition as before. */
        if (tooBig) ovr.textContent = 'Very large: it may lag';
      }
      // Only offer to move the work when there IS work — on a new project the row is just a question
      // about nothing, and the dialog is already long on a phone.
      const scaleRow = document.getElementById('cv-scale-row');
      if (scaleRow) scaleRow.classList.toggle('hidden', !(FM.scene && FM.scene.layers && FM.scene.layers.length));
      const resRow = document.getElementById('cv-res-row'); if (resRow) resRow.classList.toggle('hidden', custom);
      const csRow = document.getElementById('cv-custom-size'); if (csRow) csRow.classList.toggle('hidden', !custom);
      const s = cvCompute();
      document.getElementById('cv-size').textContent = s.w + ' × ' + s.h;
      document.querySelectorAll('.aspect-chip').forEach(c => c.classList.toggle('on', c.dataset.aspect === cvAspect));
    }
    function cvDetect() {
      // Pick a preset ONLY when it exactly reproduces the current W×H (and sync cv-res to it); otherwise
      // fall back to Custom so reopening + Apply preserves a custom/non-preset size instead of silently
      // snapping the project to a different resolution.
      const W = FM.scene.project.width, H = FM.scene.project.height;
      const resSel = document.getElementById('cv-res');
      const aspects = ['16:9', '9:16', '4:5', '1:1', '4:3'];
      for (const asp of aspects) {
        const pr = asp.split(':').map(Number), a = pr[0], b = pr[1];
        for (const base of [720, 1080, 1440, 2160]) {
          let w, h;
          if (a >= b) { h = base; w = base * a / b; } else { w = base; h = base * b / a; }
          if (Math.round(w / 2) * 2 === W && Math.round(h / 2) * 2 === H) { cvAspect = asp; if (resSel) resSel.value = String(base); return; }
        }
      }
      cvAspect = 'custom';
    }
    const canvasBtn = document.getElementById('btn-canvas');
    if (canvasBtn && cvDialog) {
      const fpsSel = document.getElementById('cv-fps');
      const fpsNum = document.getElementById('cv-fps-num');
      const fpsCustomRow = document.getElementById('cv-custom-fps');
      /* NO HARDCODED COPY OF THE LIST (queue 118, fixed 22 Aug). This used to be
         `['24','25','30','50','60']` — a second source of truth for rows that live in index.html, added
         at v3.28 and never updated when queue 118 rewrote those rows to 15/25/30/50/60/120. Ezra's own
         instruction there was "drop 24, keep 25, add 15 and 120", and the dropdowns did change; this
         mirror did not, so the two disagreed about exactly the rates he had just changed.
         MEASURED CONSEQUENCE, not a tidy-up: a **24 fps project** matched the stale list, so the code took
         the preset branch and set `fpsSel.value = '24'` — a row that no longer exists. The select landed
         on selectedIndex -1 and rendered BLANK, and Apply then read '' → `parseInt('') || 30` and
         rewrote his project from 24 fps to 30. The setting was destroyed by opening the dialog and
         pressing Apply. (15 and 120 merely opened on "Custom…" instead of their own rows — cosmetic, and
         they round-tripped.) The entry itself promised "Custom still reaches 24 either way".
         Asking the CONTROL removes the mirror entirely, so it can never drift from index.html again.
         Same shape js/home.js:2059-2064 already uses for the new-project dialog. */
      const fpsHasRow = (v) => {
        if (!fpsSel) return false;
        for (let i = 0; i < fpsSel.options.length; i++) if (fpsSel.options[i].value === v) return true;
        return false;
      };
      /* ═══ FRIENDS BESIDE CANVAS SETTINGS — the pair, phone and PC (queue 945, queue 978) ═════════════════════════
         His design, picked from drawn options (tools/design/945-options.html, "do everything u recommend"): on a phone the
         dialog opens with a Friends bar above the canvas card; ⤢ swaps them — the one opened becomes the big card, the other
         shrinks to a bar, and the SMALL ONE ALWAYS SITS ON TOP (his words: "the canvas settings are small at the top"). (It
         came back to whichever he had open last, per device, until #1132: the cog now opens ALL CLOSED every time, and a tap on
         the open block's own bar closes it — zero or one block open.)
         A PC HAS IT TOO since #978 — his words: "on pc there isnt a way to access the friends invite menu like there is on
         mobile. - Settings cog then swap between them in a really clean way." There the pair hangs off the cog as the card
         alone did: side by side where there is room (Friends left, Canvas right by the cog, the small one a tile; ⤢ slides the
         line between them — option B, tools/design/plans/2026-09-28-pc-friends-pair), stacked like the phone where there is
         not. What may not reach a PC is the phone's LAYOUT (styles.css keeps it in the phone query), not the pair.
         The Friends content is js/collab-ui.js's (U.renderFriends); opening it never starts sharing. */
      const cvCard = cvDialog.querySelector('.export-card');
      const cvFr = document.getElementById('cv-friends');
      const cvFrBody = document.getElementById('cv-fr-body');
      const cvMini = document.getElementById('cv-mini');
      const cvFrBar = document.getElementById('cv-fr-bar');
      const cvApp = document.getElementById('cv-app');   // #1132: the App settings block — a bar that never grows
      /* THE THIRD BLOCK (Simple mode, his rule of 1 Oct: "the option to switch between the two editors should be in the settings
         cog, making a third section in there … stays small unless you want the explanation"). Small: one switch and a "What should
         you use?" button. Big: the explanation. Same pair rule: one block big, the others small (DESIGN.md §6.1). */
      let cvEd = null, cvEdBar = null, cvEdBody = null;
      const cvEdOn = () => !!(FM.editor && FM.editor.enabled && FM.editor.enabled());
      const ED_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M8 14h5M8 10v9"/></svg>';
      const ED_PIC = { simple: '<svg viewBox="0 0 64 34" aria-hidden="true"><rect x="1" y="13" width="19" height="11" rx="2" fill="currentColor" opacity=".9"/><rect x="22" y="13" width="14" height="11" rx="2" fill="currentColor" opacity=".9"/><rect x="38" y="13" width="25" height="11" rx="2" fill="currentColor" opacity=".9"/><rect x="5" y="4" width="22" height="6" rx="3" fill="currentColor" opacity=".45"/><rect x="1" y="27" width="62" height="5" rx="2.5" fill="currentColor" opacity=".3"/></svg>',
                       full: '<svg viewBox="0 0 64 34" aria-hidden="true"><rect x="16" y="1" width="30" height="6" rx="2" fill="currentColor" opacity=".55"/><rect x="4" y="9" width="24" height="6" rx="2" fill="currentColor" opacity=".9"/><rect x="26" y="17" width="34" height="6" rx="2" fill="currentColor" opacity=".9"/><rect x="10" y="25" width="40" height="6" rx="2" fill="currentColor" opacity=".7"/></svg>' };
      /* the ⤢ every block's bar ends in, and the inward ⤡ the OPEN block's own bar shows (#1132: "you should be able to tap on the
         current open one to close it") */
      const CV_EXP_D = 'M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5', CV_COL_D = 'M4 14h6v6M20 10h-6V4M14 10l6.5-6.5M10 14l-6.5 6.5';
      const CV_EXP_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + CV_EXP_D + '"/></svg>';
      const edEl = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
      const edW = () => (FM.spineWords && FM.spineWords.editor) || {};
      /* #1132, his words: "where it says simple and full to switch when you haven't expanded yet should just have icons so it feels
         less cluttered". The SMALL switch shows the D16 A pair he picked (kit.js 'quick' and 'full': a row of clips against a stack
         of layers) and no ⇄ — the sliding knob already says "switch". The big one inside the block keeps its words. Its
         aria-label and title stay the action's name (cvEdPaint), so a screen reader and a PC hover still get words. */
      const ED_SW_ICON = {
        simple: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7.5" width="6" height="9" rx="1.6"/><rect x="9" y="7.5" width="6" height="9" rx="1.6"/><rect x="16" y="7.5" width="6" height="9" rx="1.6"/></svg>',
        full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="10" height="4" rx="1.3"/><rect x="8" y="10" width="13" height="4" rx="1.3"/><rect x="5" y="16" width="9" height="4" rx="1.3"/></svg>' };
      /* #1255 S71b (EM, rule 17; the set's Swap, text/EM-icons): under the new look the ⇄ between the big switch's words is the drawn
         swap (two arrows, 1.6 stroke), in the switch's own ink; with the look off it is today's character. The block is built once and
         kept, so a switch of the look redraws the mark in place. A fixed string, never user data. */
      const ED_SWAP = '<svg class="ed-x-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h15"/><path d="M15.5 4.5 19 8l-3.5 3.5"/><path d="M20 16H5"/><path d="M8.5 12.5 5 16l3.5 3.5"/></svg>';
      const edSwapMark = x => {
        if (!x) return;
        const on = !!(FM.newLook && FM.newLook.on && FM.newLook.on());
        if (on && !x.querySelector('svg')) { x.textContent = ''; x.insertAdjacentHTML('beforeend', ED_SWAP); }
        else if (!on && x.textContent !== '⇄') x.textContent = '⇄';
      };
      window.addEventListener('fm-look', () => document.querySelectorAll('.ed-sw.big > .ed-x').forEach(edSwapMark));
      const edSwitch = big => {
        const w = edW(), b = edEl('button', 'ed-sw' + (big ? ' big' : ''));
        b.type = 'button';
        if (big) {
          b.append(edEl('span', 'ed-k'), edEl('span', 'ed-l ed-l-s', w.simple || 'Simple'), edEl('span', 'ed-x', '⇄'), edEl('span', 'ed-l ed-l-f', w.full || 'Full'));
          b.querySelector('.ed-x').setAttribute('aria-hidden', 'true');
          edSwapMark(b.querySelector('.ed-x'));   // #1255 S71b: the set's drawn Swap under the look
        } else {
          const s = edEl('span', 'ed-l ed-l-s'), f = edEl('span', 'ed-l ed-l-f');
          s.innerHTML = ED_SW_ICON.simple; f.innerHTML = ED_SW_ICON.full;   // fixed strings
          b.append(edEl('span', 'ed-k'), s, f);
        }
        b.querySelector('.ed-k').setAttribute('aria-hidden', 'true');
        /* A tap on the switch never opens or swaps the block; it asks FM.editor (§6.4). */
        b.addEventListener('click', async e => {
          e.stopPropagation();
          const to = FM.editor.mode() === 'simple' ? 'full' : 'simple';
          if (!(await FM.editor.request(to, { from: 'cog' }))) return;
          cvEdPaint();
          /* #1243 ST3 (BUG) — his words: "when you swap it, it shouldn't boot you out of the settings menu. Because it currently does
             that, it boots you out of it." The cog STAYS OPEN (D23 A's close 260 ms later, never his own pick, is gone; so is its
             reason to read the unapplied picks: nothing is thrown away when nothing closes), and he still sees the editor change:
             pick A, stay open and peek — the dim and the blur ease off for a moment, the blocks go faint, the switch's morph plays
             at once behind them (FM.editor.afterCogClose plays the morph the switch held, now rather than at a close that may never
             come), and the cog comes back. */
          cvPeek();
          if (FM.editor && FM.editor.afterCogClose) { try { FM.editor.afterCogClose(); } catch (e) {} }
        });
        return b;
      };
      /* #1243 ST3: the peek — for the 440 ms the morph plays behind them the cog eases its dim and blur off and its blocks go faint
         (styles.css #canvas-dialog.cv-peek), then eases back (.cv-peek-back, 220 ms). Both are classes of the moment only: at rest the
         cog's style is exactly as before (the lock measures Full's cog at rest). Reduced motion: no peek (the switch lands at once). */
      let cvPeekT = 0;
      const cvPeek = () => {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        clearTimeout(cvPeekT);
        cvDialog.classList.remove('cv-peek-back'); cvDialog.classList.add('cv-peek');
        cvPeekT = setTimeout(() => {
          cvDialog.classList.add('cv-peek-back'); cvDialog.classList.remove('cv-peek');
          cvPeekT = setTimeout(() => cvDialog.classList.remove('cv-peek-back'), 220);
        }, 440);
      };
      /* #1243 ST2 — his words: "with the simple editor and complex editor switcher button, you should make it so that it actually says
         swap editor. Like, it should have text above the swapper button. Like, so you should push the swapper button down a bit, and
         then it should be text that says swap editor. And then you can just press that to swap it." The words sit ABOVE the switch,
         the switch under them (styles.css .ed-swap), and a tap on the words is a tap on the switch. The switch keeps its own name for
         a screen reader (cvEdPaint: "Switch to …"), so the words are aria-hidden — said once, not twice. */
      const edSwap = sw => {
        const wrap = edEl('span', 'ed-swap'), lab = edEl('span', 'ed-swap-l', edW().swap || 'Swap editor');
        lab.setAttribute('aria-hidden', 'true');
        lab.addEventListener('click', e => { e.stopPropagation(); sw.click(); });
        wrap.append(lab, sw);
        return wrap;
      };
      const cvEdBuild = () => {
        if (cvEd) return;
        const w = edW();
        cvEd = edEl('div'); cvEd.id = 'cv-editor'; cvEd.setAttribute('role', 'group'); cvEd.setAttribute('aria-label', w.title || 'Editor');
        cvEdBar = edEl('div', 'cv-mini'); cvEdBar.id = 'cv-ed-bar';
        const ico = edEl('span', 'cv-mini-ico'); ico.setAttribute('aria-hidden', 'true'); ico.innerHTML = ED_ICON;   // fixed string
        /* ONE markup for both widths (DESIGN §21 F11): the block is built once and kept, and a window can cross 700 px while the cog
           is up (cvOnWidth) — a phone-built bar on a PC lost its title, a PC-built one on a phone overflowed 356 px and grew the
           bar, moving Canvas and Friends. The phone query hides `.cv-mini-t` inside #cv-ed-bar instead. */
        { const h = edEl('span', 'ed-head'); h.append(ico, edEl('span', 'cv-mini-t', w.title || 'Editor')); cvEdBar.append(h); }
        /* #1132, his words: "Change the simple edit what should I use? Button to just be the same expand button as the others."
           The id stays (the swap's refocus map, its aria-expanded and every test that finds it); the explanation it opens keeps
           "What should you use?" as its title, and the closed button keeps it as its tooltip (open, cvPairApply says Close). Its NAME is the block's, as the render
           patch has it ("Open Editor" / "Close Editor", cvPairApply) — the same "Open …" every other block's ⤢ says. */
        const what = edEl('button', 'ed-what cv-mini-exp'); what.type = 'button'; what.id = 'cv-ed-what'; what.setAttribute('aria-expanded', 'false');
        what.setAttribute('aria-label', 'Open ' + (w.title || 'Editor')); what.title = w.what || 'What should you use?';
        what.innerHTML = CV_EXP_SVG;   // fixed string
        const why = edEl('div', 'ed-why'); why.id = 'cv-ed-why'; why.setAttribute('role', 'status'); why.setAttribute('aria-live', 'polite');
        cvEdBar.append(edSwap(edSwitch(false)), edEl('span', 'ed-gap'), what);   // #1243 ST2: "Swap editor" above the switch
        cvEdBody = edEl('div'); cvEdBody.id = 'cv-ed-body';
        /* #1243 ST4 — his words: "when you expand it and it has the explanation, get rid of the text that says you're in full or you're in
           simple, because no shit. It's pretty obvious what you're in." The "You're in …" line beside the big switch went; the words
           Swap editor sit over the switch in its place (ST2), and the refusal line sits right under the switch it is about (the words
           made the body taller, and at the foot of the cards a refusal fell below the open block's fold). */
        const now = edEl('div', 'ed-now'); now.append(edSwap(edSwitch(true)));
        cvEdBody.append(edEl('div', 'export-title', w.what || 'What should you use?'), now, why);
        ['simple', 'full'].forEach(k => {
          const o = edEl('div', 'ed-opt'); o.dataset.k = k;
          const pic = edEl('span'); pic.innerHTML = ED_PIC[k];   // fixed string
          const t = edEl('div'); t.append(edEl('b', '', k === 'simple' ? (w.simple || 'Simple') : (w.full || 'Full')), edEl('p', '', k === 'simple' ? w.simpleText : w.fullText));
          o.append(pic.firstChild, t); cvEdBody.append(o);
        });
        cvEdBody.append(edEl('p', 'ed-note', w.note || ''));
        cvEd.append(cvEdBar, cvEdBody);
        cvDialog.insertBefore(cvEd, cvApp || null);   // #1132: before App settings, so Tab meets App settings last, where the column ends
        cvEdBar.addEventListener('click', () => cvPairSwap('editor'));   // the bar away from the switch, and "What should you use?"
        cvEdPaint();
      };
      const cvEdDrop = () => { if (cvEd) { cvEd.remove(); cvEd = cvEdBar = cvEdBody = null; } cvDialog.classList.remove('cv-ed-on', 'cv-ed-big'); };
      const cvEdSync = () => { if (cvEdOn()) { cvEdBuild(); cvDialog.classList.add('cv-ed-on'); } else cvEdDrop(); };
      const cvEdPaint = () => {
        if (!cvEd) return;
        const w = edW(), m = FM.editor.mode(), to = m === 'full' ? (w.toSimple || 'Switch to Simple editor') : (w.toFull || 'Switch to Full editor');
        cvEd.querySelectorAll('.ed-sw').forEach(b => { b.dataset.mode = m; b.setAttribute('aria-label', to); b.title = to; });
        /* #1243 ST4: the current editor's card keeps its accent edge (.ed-opt.here) and loses its "You're here" pill — same "no shit" */
        cvEd.querySelectorAll('.ed-opt').forEach(o => { o.classList.toggle('here', o.dataset.k === m); });
      };
      if (FM.editor && FM.editor.onChange) FM.editor.onChange(cvEdPaint);
      /* A refusal is shown INSIDE the block, never as a toast under the dialog (the #921 S7 lesson, cvRoleNote below) */
      window.addEventListener('fm-editor-refuse', e => {
        if (!cvEd || cvDialog.classList.contains('hidden')) return;
        const why = document.getElementById('cv-ed-why'); if (why) why.textContent = (e.detail && e.detail.text) || '';
        /* The class comes off when the shake ends (or at 600 ms if no animationend comes — reduced motion runs none): left on,
           the switch shook AGAIN every time the cog reopened, because a display:none parent restarts a CSS animation. */
        cvEd.querySelectorAll('.ed-sw').forEach(b => {
          b.classList.remove('ed-shake'); void b.offsetWidth; b.classList.add('ed-shake');
          clearTimeout(b._edShakeT); const off = () => { clearTimeout(b._edShakeT); b.classList.remove('ed-shake'); b.removeEventListener('animationend', off); };
          b.addEventListener('animationend', off); b._edShakeT = setTimeout(off, 600);
        });
      });
      /* (fm.cvPair, the block the cog came back to — queue 945 — is no longer read or written: #1132 opens the cog all closed every
         time. A key left on a device from before is harmless.) */
      const cvPhoneMq = window.matchMedia ? window.matchMedia('(max-width: 700px)') : null;
      let cvFlight = [];
      let cvTailHid = null;   // #1132 (the check's K3): the tail cvPairSwap hid for a flight that moves it to another block
      /* Simple mode P1, D24 B: the small column's tallest state — the Editor tile, the gap, the S2 Canvas tile (DESIGN §6.5) — and
         since #1132 the App settings row (56) and its gap at the column's foot, which a short screen must hold as well. */
      const CV_ED_COL = 159 + 10 + 216 + 10 + 56;
      const CV_BARS_COL = 66 + 10 + 66 + 10 + 66 + 10 + 56;   // #1132: all closed as the one column of rows: three bars, App settings' row and the gaps
      const CV_SIDE_NEED = 546 + 16;   // side by side needs Friends 360 + gap 10 + tile 176 left of the button's right edge, and 16 of margin
      let cvSrc = null;                // the control the pair hangs from on a PC (the cog — the Share button beside Export went with #983)
      /* The block next to the button: stacked it is the big one (the small one sits away; all closed, Canvas). Side by side it is
         Canvas — except, since #1132, with Friends or the Editor open on a cog it hangs ABOVE: the small column then ends in the
         App settings row on the cog's line, as the render he was shown drew it (styles.css "AS THE RENDER HE WAS SHOWN DREW IT"),
         and the tail aims at that foot. */
      const cvAnchorBlock = () => {
        const big = cvPairBig();
        if (cvDialog.classList.contains('cv-side')) return (cvApp && (big === 'friends' || big === 'editor') && document.body.classList.contains('cv-up')) ? cvApp : cvCard;
        return ({ canvas: cvCard, friends: cvFr, editor: cvEd }[big] || cvCard);   // Simple mode P1: three blocks
      };
      /* THE COMIC TAIL FOLLOWS THAT BLOCK (queue 548: decorate, never move). Unpop and pop in one task, so the opener's
         `.pop-src` lift never drops for a frame. No-op when not anchored (a phone). */
      const cvAim = () => {
        if (FM._cvPop) { FM._cvPop(); FM._cvPop = null; }
        if (!document.body.classList.contains('cv-anchored') || !cvSrc || !FM.popFrom) return;
        const b = cvAnchorBlock();
        if (b) FM._cvPop = FM.popFrom(b, cvSrc, { placed: true });
      };
      const cvUi = () => (FM.collab && FM.collab.ui) || null;
      /* #1132: zero or one block open. 'none' is every block as its bar (cv-none) — what the cog opens to every time, his words:
         "when you first open the settings cog to see all of those menus they should all be closed so it isn't overwhelming". */
      const cvPairBig = () => (cvDialog.classList.contains('cv-none') ? 'none' : cvDialog.classList.contains('cv-ed-big') ? 'editor' : cvDialog.classList.contains('cv-fr-big') ? 'friends' : 'canvas');
      /* What the Canvas bar says: the PENDING choice, read the way Apply reads it — which is the project's own until he
         changes something, and his unapplied choice if he swapped to Friends mid-edit. */
      const cvSummary = () => {
        const sz = cvCompute();
        const raw = (fpsSel && fpsSel.value === 'custom') ? (fpsNum ? fpsNum.value : 30) : (fpsSel ? fpsSel.value : 30);
        return (cvAspect === 'custom' ? 'Custom' : cvAspect) + ' · ' + sz.w + ' × ' + sz.h + ' · ' + cvClampFps(raw) + ' fps';
      };
      /* Every value Apply would write, in one string (DESIGN §21 F3) — cvSummary() leaves the background out, so it cannot be the
         judge. It marks the closed Canvas bar's pending dot (#1132); the third block's switch read it too until #1243 ST3, when a
         swap stopped closing the cog. */
      let cvOpenFp = '';
      const cvPendingFp = () => {
        const sz = cvCompute();
        const raw = (fpsSel && fpsSel.value === 'custom') ? (fpsNum ? fpsNum.value : '') : (fpsSel ? fpsSel.value : '');
        const cw = document.getElementById('cv-cw'), ch = document.getElementById('cv-ch');
        return [sz.w, sz.h, raw, cvBg, cvAspect, cw ? cw.value : '', ch ? ch.value : ''].join('|');
      };
      const friendsUnmount = () => { const U = cvUi(); if (U && U.friendsClosed) U.friendsClosed(); else if (cvFrBody) cvFrBody.textContent = ''; };
      /* Put the pair in state `big` ('none' | 'canvas' | 'friends' | 'editor'). Mounts the Friends content when Friends is big; never unmounts
         (a shrinking Friends stays drawn for the flight's cross-fade — the settle unmounts it). */
      const cvPairApply = (big) => {
        cvDialog.classList.toggle('cv-none', big === 'none');
        cvDialog.classList.toggle('cv-fr-big', big === 'friends');
        cvDialog.classList.toggle('cv-ed-big', big === 'editor');
        cvEdPaint();
        const sub = document.getElementById('cv-mini-sub'); if (sub) sub.textContent = cvSummary();
        /* #1132: each block's own end button says what a tap does — ⤢ "Open …" on a bar, ⤡ "Close …" on the open block's bar, which
           stays on screen as its header. aria-expanded follows. */
        [['canvas', 'cv-mini-exp', 'Canvas settings'], ['friends', 'cv-fr-exp', 'Friends'], ['editor', 'cv-ed-what', (edW().title || 'Editor')]].forEach(([k, id, name]) => {
          const b = document.getElementById(id); if (!b) return;
          const open = big === k;
          b.setAttribute('aria-expanded', open ? 'true' : 'false');
          b.setAttribute('aria-label', (open ? 'Close ' : 'Open ') + name);
          const p = b.querySelector('path'); if (p) p.setAttribute('d', open ? CV_COL_D : CV_EXP_D);
          if (k === 'editor') b.title = open ? 'Close ' + name : (edW().what || 'What should you use?');
        });
        cvPendingDot();
        // a short PC screen's Editor pill depends on the state now (none of it while all closed), so it is re-read on every change
        if (cvSrc && document.body.classList.contains('cv-anchored')) cvEdFit(cvSrc.getBoundingClientRect(), document.body.classList.contains('cv-up'));
        const U = cvUi();
        if (U && U.friendsBar) { try { U.friendsBar(); } catch (e) {} }
        if (big === 'friends') {
          if (U && U.renderFriends) U.renderFriends(cvFrBody);
          else if (cvFrBody) cvFrBody.textContent = 'Live sharing is not available here';
        }
      };
      /* #1132 (the PM's bug-safety default): Canvas picks he has not applied SURVIVE closing the Canvas block and opening it again,
         and the Canvas bar carries a small dot while they wait. Closing the whole cog still throws them away, as the backdrop always
         has. The dot is for the CLOSED bar only: with the Canvas block open the picks are in front of him. */
      const cvPendingDot = () => {
        const closed = cvPairBig() !== 'canvas', on = !!cvOpenFp && closed && cvPendingFp() !== cvOpenFp;
        if (cvMini) cvMini.classList.toggle('cv-pending', on);
        /* the dot is drawn in an aria-hidden span, so the ⤢ says it as well; with the block open cvPairApply's "Close …" stands */
        if (closed) { const x = document.getElementById('cv-mini-exp'); if (x) x.setAttribute('aria-label', on ? 'Open Canvas settings, unapplied changes' : 'Open Canvas settings'); }
      };
      /* Land any flight and take off everything it put inline. Called before every swap, at every open (a test or anything
         else may have hidden the dialog with a bare class) and at every close. */
      const cvPairSettle = () => {
        const f = cvFlight; cvFlight = [];
        f.forEach(a => { try { a.cancel(); } catch (e) {} });
        [cvCard, cvFr, cvEd, cvApp].filter(Boolean).forEach(b => { ['position', 'left', 'top', 'width', 'height', 'margin', 'zIndex'].forEach(k => { b.style[k] = ''; }); b.classList.remove('cv-xfade'); });
        if (cvTailHid) { cvTailHid.style.visibility = ''; cvTailHid = null; }
        if (cvMini) cvMini.style.top = '';
        if (cvEdBar) cvEdBar.style.top = '';
        cvDialog.classList.remove('cv-flying');
        if (!cvDialog.classList.contains('cv-fr-big')) friendsUnmount();
      };
      /* THE SWAP, FLIP-style — the motion in the clip he approved (945-A.gif): measure both blocks, change state, measure
         again, then fly each block from its old box to its new one while its bar and its content cross-fade. Both are lifted
         out of the flow for the 460 ms (position: fixed — the dialog is inset:0, so its box IS the viewport), or animating
         one's height would shove the other about mid-air. */
      const cvPairSwap = (to) => {
        if (cvDialog.classList.contains('hidden') || !cvDialog.classList.contains('cv-pair')) return;
        if (cvPairBig() === to) to = 'none';   // #1132: "you should be able to tap on the current open one to close it"
        if (to === 'editor' && !cvEd) return;
        cvPairSettle();
        /* Land the entrance first: a card still swinging on its hinge (rotateX) measures foreshortened. */
        try {
          cvDialog.getAnimations({ subtree: true }).forEach(a => {
            const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
            if (t && isFinite(t.endTime)) a.finish();
          });
        } catch (e) {}
        const from = cvPairBig();
        const ae = document.activeElement;
        const hadExp = !!(ae && cvDialog.contains(ae) && ((ae.classList && ae.classList.contains('cv-mini-exp')) || ae.id === 'cv-ed-what'));
        if (ae && cvDialog.contains(ae) && ae.blur) ae.blur();   // an input left focused keeps iOS's keyboard up under the flight
        /* focus goes to the expand control of the block that just became small (Simple mode P1: three blocks, so by name).
           #1132: from ALL CLOSED nothing became small — the block he opened keeps it, on the button he pressed (its ⤡ now, the
           header's). Without this the blur above left it on <body>, and the keyboard had to start again from the top. */
        const EXP = { canvas: 'cv-mini-exp', friends: 'cv-fr-exp', editor: 'cv-ed-what' };
        const refocus = () => {
          if (!hadExp) return;
          const b = document.getElementById(EXP[from === 'none' ? to : from]);
          if (b && b.focus) { try { b.focus({ preventScroll: true }); } catch (e) {} }
        };
        const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        if (reduce || !cvCard || !cvFr || !cvCard.animate) { cvPairApply(to); cvPairSettle(); cvAim(); refocus(); return; }
        const KEY = new Map([[cvCard, 'canvas'], [cvFr, 'friends']]); if (cvEd) KEY.set(cvEd, 'editor'); if (cvApp) KEY.set(cvApp, 'app');
        const blocks = [cvCard, cvFr, cvEd, cvApp].filter(Boolean);   // App settings never grows, but it moves with the others (#1132)
        const cardShrinks = from === 'canvas';
        const st = cardShrinks ? cvCard.scrollTop : 0;
        const first = blocks.map(b => b.getBoundingClientRect());
        cvPairApply(to);
        /* #1132 (the review of 4 Nov): the state change can START an entrance — leaving a short screen's pill turns the Editor's cv-grow
           back on — and its first frame would be measured as where the block lands: 82 % of its row, and a snap at 460 ms */
        blocks.forEach(b => { try { b.getAnimations().forEach(a => a.finish()); } catch (e) {} });
        const last = blocks.map(b => b.getBoundingClientRect());
        blocks.forEach((b, i) => {
          b.style.position = 'fixed'; b.style.margin = '0';
          b.style.left = last[i].left + 'px'; b.style.width = last[i].width + 'px';
          b.style.top = last[i].top + 'px'; b.style.height = last[i].height + 'px';
          b.style.zIndex = KEY.get(b) === to ? '3' : KEY.get(b) === from ? '2' : '1';   // the one arriving flies above the one leaving
          /* #1132 (the check's K2): only the block opening and the block closing draw their content in flight; every other block
             flies as its bar alone (styles.css "ONLY THE BLOCK THAT OPENS OR CLOSES") */
          if (KEY.get(b) === to || KEY.get(b) === from) b.classList.add('cv-xfade');
        });
        /* #1132 (the check's K3): A FLIGHT THAT MOVES THE TAIL HIDES IT UNTIL IT LANDS, and cvAim hangs it from its new block then.
           On a PC Canvas ⇄ Friends swap it moves between Canvas and App settings: left up, it hung at the cog's line from a Canvas
           card rising off it, with App settings still sliding in under it. A flight that keeps its block keeps it in view. */
        const tailOn = blocks.find(b => b._popTail && b._popTail.isConnected);
        if (tailOn && tailOn !== cvAnchorBlock()) { cvTailHid = tailOn._popTail; cvTailHid.style.visibility = 'hidden'; }
        cvDialog.classList.add('cv-flying');
        /* A card he had scrolled (a short phone, the oversize note) keeps its place while it fades, and its bar is drawn
           in the visible window rather than at the scrolled-away top of the content (critic's finding). */
        if (cardShrinks && st) { cvCard.scrollTop = st; if (cvMini) cvMini.style.top = st + 'px'; }
        const DUR = 460, EASE = 'cubic-bezier(.2,.85,.25,1.06)';
        const anim = (node, frames, o) => { if (node && node.animate) cvFlight.push(node.animate(frames, Object.assign({ duration: DUR, fill: 'both' }, o || {}))); };
        const CONTENT = b => b === cvCard ? Array.prototype.filter.call(cvCard.children, k => k !== cvMini) : b === cvFr ? [cvFrBody] : [cvEdBody];
        blocks.forEach((b, i) => {
          /* `left` and `width` fly too (#978): side by side on a PC the line between the blocks slides, so each block's width
             changes. Where they do not change — the phone, and a PC's stacked fallback — those two keyframes are inert. */
          anim(b, [{ left: first[i].left + 'px', width: first[i].width + 'px', top: first[i].top + 'px', height: first[i].height + 'px' },
                   { left: last[i].left + 'px', width: last[i].width + 'px', top: last[i].top + 'px', height: last[i].height + 'px' }], { easing: EASE });
          const k = KEY.get(b);
          if (k !== to && k !== from) return;   // a small block that stays small only flies: its bar stays, nothing cross-fades
          const growing = k === to;
          /* #1132: a block's bar is on screen in BOTH its states now (the open block's bar is its header, with ⤡), so the bar only
             flies; the content arrives late and leaves early, so it is never read squashed */
          CONTENT(b).forEach(c => anim(c, growing ? [{ opacity: 0 }, { opacity: 0, offset: .15 }, { opacity: 1, offset: .6 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .25 }, { opacity: 0 }]));
        });
        const mine = cvFlight.slice();
        Promise.all(mine.map(a => a.finished)).then(() => { if (cvFlight.length && cvFlight[0] === mine[0]) { cvPairSettle(); cvAim(); } }, () => {});
        refocus();
      };
      if (cvFrBar) cvFrBar.addEventListener('click', () => cvPairSwap('friends'));
      if (cvMini) cvMini.addEventListener('click', () => cvPairSwap('canvas'));
      /* ANCHOR IT TO THE COG on desktop (queue 241 b/c). Ezra: "on pc make the canvas settings row
       * show up next to where the button is instead of the middle and make it kinda of come out of
       * the button… so the settings button wouldnt be blured like everything else."
       * The cog's position is only knowable at runtime — it lives in the transport row, whose x moves
       * with the layout and whose y moves with the timeline's drag height — so the two coordinates go
       * out as CSS variables and the stylesheet does the rest. The button that OPENED the dialog is
       * used rather than #btn-settings by name, because on desktop the cog forwards its click here
       * and on the phone this dialog has other doors; anchoring to whichever control was actually
       * pressed is right in both cases and needs no special-casing.
       * `cv-anchored` is what lifts the cog out of the scrim's blur, and it goes on <body> because
       * the button is not inside the dialog.
       * #978: its own function now, so a window crossing the phone width can hang the pair again (cvOnWidth), and it
       * decides the PC's layout of the pair — side by side (`cv-side`) when there is room left of the button, else stacked.
       * #983: A DOOR WITH NO BOX ON A PC HANGS IT FROM THE COG. The phone's person+ passes itself, and above 700 px it has no
       * box — so a pair it opened on a phone, and a window then widened to a PC's, was left un-anchored in the middle (before
       * #983 the width listener moved the button beside Export and the pair followed it there). The cog is the PC's door. */
      /* D24 B (DESIGN §6.5, his pick 5 Oct): ON A SHORT SCREEN THE SWITCH STAYS ON SCREEN. Side by side, the small column must
         hold the Editor tile + the gap + the tallest small tile (CV_ED_COL); where the room on the cog's open side is less, the
         Editor's small form becomes two controls on the cog's own row (cv-ed-short), placed from these two variables, and
         Canvas and Friends keep their rects exactly. Measured on: 956x440 (his phone sideways), 932x430, 844x390, 1024x600. */
      const cvEdFit = (sr, up) => {
        const room = sr ? (up ? sr.top - 24 : window.innerHeight - sr.bottom - 24) : Infinity;
        const on = !!(sr && cvDialog.classList.contains('cv-ed-on') && cvDialog.classList.contains('cv-side')
          && !cvDialog.classList.contains('cv-none')   /* #1132: all closed has no pill: the Editor is a row like the others */
          && room < CV_ED_COL);
        cvDialog.classList.toggle('cv-ed-short', on);
        /* #1132 (the review of 4 Nov): under 284 px the column cannot fit (his phone sideways: 257 px turned, 188 opened that way), and
           its rows only shrink and overlap, so all closed goes to two rows of two and the small blocks beside an open one to slim rows
           (styles.css "UNDER 284 PX"). It holds in every state, so a block closing lands where the next open starts. */
        cvDialog.classList.toggle('cv-tight', !!sr && cvDialog.classList.contains('cv-side') && room < CV_BARS_COL);
        if (on) {
          cvDialog.style.setProperty('--cv-cog-mid', Math.round((sr.top + sr.bottom) / 2) + 'px');
          cvDialog.style.setProperty('--cv-cog-left', Math.round(window.innerWidth - sr.left) + 'px');
        } else { cvDialog.style.removeProperty('--cv-cog-mid'); cvDialog.style.removeProperty('--cv-cog-left'); }
      };
      const cvPlace = (src) => {
        if (src && !(src.getBoundingClientRect().width > 0) && window.matchMedia('(min-width: 701px)').matches) src = document.getElementById('btn-settings') || src;
        cvSrc = src || null;
        const sr = src && src.getBoundingClientRect();
        if (sr && sr.width > 0 && window.matchMedia('(min-width: 701px)').matches) {
          cvDialog.style.setProperty('--cv-anchor-right', Math.max(8, Math.round(window.innerWidth - sr.right)) + 'px');
          /* WHICHEVER SIDE HAS ROOM (queue 252). He asked for it to open UPWARD, and on his layout
             that is right — the cog sits on the transport row low on the screen, so hanging downward
             gave the card the scraps underneath and made it scroll (measured at 1440x900: 473px of
             content into 206px of space, with 634px sitting empty above).
             But "always upward" is just the old bug mirrored. The cog is not always low: in the other
             desktop layout it rides near the TOP, and anchoring upward there would push the card off
             the screen — which is exactly what the suite caught, with the cog at y=126. So the side is
             chosen by measurement, and upward wins ties because that is the arrangement he asked for. */
          const roomAbove = sr.top - 16, roomBelow = window.innerHeight - sr.bottom - 16;
          const up = roomAbove >= roomBelow;
          document.body.classList.toggle('cv-up', up);
          cvDialog.style.setProperty('--cv-anchor-top', Math.round(sr.bottom + 8) + 'px');
          cvDialog.style.setProperty('--cv-anchor-bottom', Math.max(8, Math.round(window.innerHeight - sr.top + 8)) + 'px');
          document.body.classList.add('cv-anchored');
          cvDialog.classList.toggle('cv-side', sr.right >= CV_SIDE_NEED);                    // room for side by side, else stacked
          cvEdFit(sr, up);
          /* (#983: `cv-share-src`, which put the cog back under the blur while the pair hung off the Share button beside
             Export, went with that button.) */
        } else {
          cvDialog.style.removeProperty('--cv-anchor-right');
          cvDialog.style.removeProperty('--cv-anchor-top');
          cvDialog.style.removeProperty('--cv-anchor-bottom');
          document.body.classList.remove('cv-anchored', 'cv-up');
          cvDialog.classList.remove('cv-side');
          cvEdFit(null);
        }
        /* THE TAIL, and ONLY the tail (queue 548). The cog already pops from its button with its own cv-grow, and suite
           tests pin that placement — so it takes the comic tail the other three have and keeps everything else. cvAim
           unpops first, and is a no-op when not anchored (a phone). */
        cvAim();
      };
      /* A window that crosses the phone breakpoint while the dialog is up (a phone turned to a landscape wider than 700px is
         a PC here, by design): the pair lives at both widths (#978), so a crossing only re-hangs it — off the button on a PC,
         centred on a phone — and keeps whichever block was big. `setTimeout`, not rAF: rAF fires no frames in a tab that is
         not fronted (popfrom.js's RETRY note, LOOP.md rule 11), and the placement must wait for the new width's layout to
         have moved the cog. */
      /* #983 review: THE PC ROW IS BUILT FIRST, or the cog is still in the hidden top bar with no box and the pair a person+
         opened on a phone stays in the middle of the widened window. Measured with a real mouse and real resizes (anchored:false,
         pair's right edge 820 against the cog's 1140). This asked for the row itself until #1346, when the same media query's
         change began to build it and take it down for everyone (pcRowCross, above); both run before this timeout. */
      const cvOnWidth = () => {
        if (cvDialog.classList.contains('hidden')) return;
        cvPairSettle();
        setTimeout(() => {
          if (cvDialog.classList.contains('hidden')) return;
          cvPlace(cvSrc);
        }, 0);
      };
      let cvWidthOn = false;
      const cvWatchWidth = (on) => {
        if (!cvPhoneMq || on === cvWidthOn) return;
        cvWidthOn = on;
        try {
          if (on) { if (cvPhoneMq.addEventListener) cvPhoneMq.addEventListener('change', cvOnWidth); else if (cvPhoneMq.addListener) cvPhoneMq.addListener(cvOnWidth); }
          else { if (cvPhoneMq.removeEventListener) cvPhoneMq.removeEventListener('change', cvOnWidth); else if (cvPhoneMq.removeListener) cvPhoneMq.removeListener(cvOnWidth); }
        } catch (e) {}
      };
      /* THE OPEN PATH ON ITS OWN (queue 762). The button below toggles; the oversize warning's tap (FM.warnOversizeProject)
         calls this directly so it always OPENS — a toggle there closed a dialog that was already up. */
      /* `opts.block`: 'friends' (the person+ / people chip / LIVE / Home's Share live…), 'none' (the cog — all closed, #1132;
         it was 'last', his last block, queue 945), or nothing (Canvas big: the oversize warning's tap is about the canvas size,
         and every bare call opens the canvas).
         `opts.from` (#978): the control to hang the pair off on a PC; else the control that last opened it
         (FM.settings.lastCanvasOpener), else the cog. Since #983 no door on a PC passes one — the Share button beside Export
         was the only one — so on a PC the pair always hangs from the cog. */
      const openCanvasDialog = (opts) => {
        const o = opts || {};
        cvOpenFp = '';   // #1132: no pending dot from the LAST open's snapshot while this one is seeded (set again at the end)
        cvPairSettle();
        cvDetect();
        // seed the custom W/H inputs from the live project so switching to Custom starts sensible
        const cw = document.getElementById('cv-cw'), ch = document.getElementById('cv-ch');
        if (cw) cw.value = FM.scene.project.width; if (ch) ch.value = FM.scene.project.height;
        // sync the fps control to the live project (a non-preset fps opens as Custom)
        const cur = String(FM.scene.project.fps || 30);
        if (fpsSel) {
          if (fpsHasRow(cur)) { fpsSel.value = cur; if (fpsNum) fpsNum.value = cur; if (fpsCustomRow) fpsCustomRow.classList.add('hidden'); }   // #1385 C1: Custom then opens on his rate, not the markup's 30
          else { fpsSel.value = 'custom'; if (fpsNum) fpsNum.value = cur; if (fpsCustomRow) fpsCustomRow.classList.remove('hidden'); }
        }
        const pb = FM.scene.project.background;
        cvBg = /^#[0-9a-f]{6}$/i.test(String(pb || '')) ? pb : 'none';
        cvBgSync();
        cvUpdate();
        /* queue 945 / queue 978: THE PAIR AT EVERY WIDTH, decided before the placement, because the tail is aimed at the block
           next to the button. Anchored to the cog on a PC (cvPlace, above); centred on a phone. */
        cvDialog.classList.add('cv-pair', 'cv-bars');   // #1132: every block keeps its bar (styles.css "THE COG, ALL CLOSED OR ONE OPEN")
        cvEdSync();   // Simple mode P1: the third block (always there under D22 A)
        /* #1132: the cog opens ALL CLOSED, every time ("so it isn't overwhelming"). Every other door keeps its block: the person+,
           the people chip, LIVE and Home's Share live open Friends; the oversize warning and every bare call open Canvas. */
        cvPairApply(o.block === 'friends' ? 'friends' : o.block === 'none' ? 'none' : 'canvas');
        if (!cvDialog.classList.contains('cv-fr-big')) friendsUnmount();
        cvPlace(o.from || (FM.settings && FM.settings.lastCanvasOpener) || document.getElementById('btn-settings'));
        cvWatchWidth(true);
        cvRoleNote();
        cvDialog.classList.remove('cv-leaving');   // #1243 ST5: a cog reopened while it was leaving comes back whole
        cvDialog.classList.remove('hidden');
        cvStagger();     // #1243 ST1: the entrance cascades in the order the blocks stand in
        /* …and the focus goes back to a door ON SCREEN. lastCanvasOpener is the PC cog, remembered from its last click (queue 241, to
           hang the pair from it), and a phone (or a window made narrow since) does not show it: a door off screen takes no focus, so
           the close dropped it to <body> (DESIGN §8.10 item 2; the lock's FU7 round trip at 380, 15 Dec). Off screen, the rule every
           other dialog keeps: what had the focus. The placement above reads it as before. */
        const cvBack = FM.settings && FM.settings.lastCanvasOpener;
        FM.modalFocus(cvDialog, o.from || (cvBack && cvBack.isConnected && cvBack.getClientRects().length ? cvBack : null) || document.activeElement);
        cvOpenFp = cvPendingFp();   // LAST: every control is seeded from the project, so "pending" means his unapplied picks only
        cvPendingDot();
      };
      /* ONE CLOSE for every way out (queue 945) — backdrop, Cancel, Apply, App settings…, and through Cancel the cog's second
         tap, #btn-canvas's and Escape. Each used to do its own three steps; now each also lands a flight, empties the
         Friends block (which starts the room code's half hour, as closing the Share card does) and stops the width watch. */
      const cvClose = () => {
        cvPairSettle();
        /* (§6.3's held switch animation, played as the cog closed, plays at the switch since #1243 ST3: the cog stays open) */
        clearTimeout(cvPeekT); cvDialog.classList.remove('cv-peek', 'cv-peek-back');
        friendsUnmount();
        cvWatchWidth(false);
        cvSrc = null; cvDialog.classList.remove('cv-side');
        cvEdFit(null);
        (FM._cvPop && (FM._cvPop(), FM._cvPop = null), document.body.classList.remove('cv-anchored', 'cv-up'));
        cvDialog.classList.add('hidden');
        FM.modalFocus(cvDialog, null);
      };
      FM.closeCanvasDialog = cvClose;
      /* #1243 ST1: the order of the entrance's cascade (styles.css --cv-i) is the order the blocks STAND in: top to bottom on a phone, and
         on a PC from the cog outward (bottom up when the column grows up from it). Read from their resting offsets (an entrance's
         transform does not move those), right after the dialog is shown and before a frame is drawn, so every swing starts on time. */
      let cvStaggerN = 0;
      const cvStagger = (leaving) => {
        const up = document.body.classList.contains('cv-anchored') && document.body.classList.contains('cv-up');
        [cvEd, cvFr, cvCard, cvApp].filter(b => b && b.getClientRects().length)
          .map(b => ({ b: b, t: b.offsetTop, e: b.offsetTop + b.offsetHeight }))
          .sort((x, y) => up ? y.e - x.e : x.t - y.t)
          .forEach((x, i) => x.b.style.setProperty('--cv-i', String(i)));
        /* The cascade is for the entrance only. Left on, an entrance that starts again while the cog is open (a window crossing the
           phone breakpoint swaps the blocks' fm-hinge-panel for cv-grow) waits its turn again, unseen. So once this open's entrances
           have played (or were cut off), --cv-i goes. The leave sets its own and keeps it; a later open or leave outdates this one. */
        const n = ++cvStaggerN;
        if (leaving) return;
        const kids = Array.from(cvDialog.children);
        const clear = () => { if (n === cvStaggerN && !cvDialog.classList.contains('cv-leaving')) kids.forEach(b => b.style.removeProperty('--cv-i')); };
        Promise.all(kids.reduce((all, b) => all.concat(b.getAnimations ? b.getAnimations() : []), []).map(a => a.finished)).then(clear, clear);
      };
      /* #1243 ST5: the App settings bar's way out. Settings is already opening over the cog (its dim at full strength from the first
         frame); the blocks leave one after another (styles.css cv-leave), and only then is the cog put away. Reduced motion, or a page
         with nothing animating: at once, as before. */
      FM._cvLeave = () => {
        if (cvDialog.classList.contains('hidden')) return;
        const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        cvPairSettle();
        if (reduce || !cvDialog.getAnimations) { cvClose(); return; }
        try { cvDialog.getAnimations({ subtree: true }).forEach(a => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; if (t && isFinite(t.endTime)) a.finish(); }); } catch (e) {}
        cvStagger(true);
        cvDialog.classList.add('cv-leaving');
        const mine = cvDialog.getAnimations({ subtree: true }).filter(a => a.animationName === 'cv-leave' || a.animationName === 'cv-leave-app');
        let done = false;
        const fin = () => { if (done) return; done = true; if (cvDialog.classList.contains('cv-leaving') && !cvDialog.classList.contains('hidden')) cvClose(); cvDialog.classList.remove('cv-leaving'); };
        if (!mine.length) { fin(); return; }
        Promise.all(mine.map(a => a.finished)).then(fin, fin);
        setTimeout(fin, 400);   // a tab with no frames (rAF/animations paused) still puts the cog away
      };
      /* #978 review: THE SWITCH IN THE PAIR MOVES THE BUTTON IT HANGS FROM. On a PC the Friends block holds the only Work
         with friends switch, and flipping it adds or takes away the Share button beside Export — which shifts the cog along
         the transport row. The pair was placed once, at open, so it was left hanging off where its button USED to be: turned
         on, the tail pointed at the new Share button under the blur, 42 px right of the lifted cog; turned off from a pair
         Share had opened, `cv-share-src` kept the cog blurred under a tail now pointing at it. Every flip goes through
         FM.settings.set → apply() → syncLabs and THEN these listeners, so the bar has already moved: re-hang it off the button
         it hangs from while that is still on screen, else the cog. A no-op in effect on a phone (cvPlace centres it, as it is).
         #983: the switch no longer moves anything in the row — Share beside Export is gone in every state — so on a PC this
         re-hangs the pair off the cog where it already is. Kept as the guard for any setting that does move the row. */
      if (FM.settings && FM.settings.onChange) FM.settings.onChange(() => {
        if (cvDialog.classList.contains('hidden')) return;
        const onScreen = !!(cvSrc && cvSrc.isConnected && cvSrc.getBoundingClientRect().width > 0);
        cvPlace(onScreen ? cvSrc : document.getElementById('btn-settings'));
      });
      /* queue 970 review K1: …AND WHEN THE BAND MOVES THE COG. Above 1226px the far run, the cog with it, drops into #801's band
         a frame after a window resize (or with no resize at all), 40px on a dragged timeline height, and the pair is hung only at open and on a phone-width
         crossing: it was left 40px above the cog with its tail pointing at the row the cog had left. bandMoved calls this. */
      FM.canvasPairFollow = () => {
        if (cvDialog.classList.contains('hidden') || !cvSrc) return;
        cvPlace(cvSrc);
      };
      /* queue 921 S7 review: A VIEWER OR COMMENTER IS TOLD IN THE CARD, BEFORE THEY TRY — Apply is off and a
         line says why, in words that fit the role. It was a toast from Apply, and the toast (z 60) sat under
         this dialog's own full-screen backdrop (z 100), which stayed open: pressing Apply did nothing
         visible at all, and a Commenter was told "View only". */
      const cvRoleNote = () => {
        const CL = FM.collab;
        const ro = !!(CL && CL.active && CL.readOnly && CL.readOnly());
        const card = cvDialog.querySelector('.export-card');
        let n = document.getElementById('cv-ro');
        if (ro && !n && card) {
          n = document.createElement('div');
          n.id = 'cv-ro'; n.className = 'cv-oversize cv-ro'; n.setAttribute('role', 'note');
          const t = card.querySelector('.export-title');
          card.insertBefore(n, t ? t.nextSibling : card.firstChild);
        }
        if (n) {
          n.classList.toggle('hidden', !ro);
          n.textContent = ro ? ((CL.myRole && CL.myRole() === 'commenter' ? 'You can comment on this project, not change its canvas' : 'View only')
            + '. The canvas belongs to everyone in it, so only an editor can change it.') : '';
        }
        const go = document.getElementById('cv-go');
        if (go) { go.disabled = ro; go.setAttribute('aria-disabled', ro ? 'true' : 'false'); }
      };
      FM.openCanvasDialog = openCanvasDialog;
      canvasBtn.addEventListener('click', () => {
        if (!cvDialog.classList.contains('hidden')) { const c = document.getElementById('cv-cancel'); if (c) c.click(); else cvDialog.classList.add('hidden'); return; }   // queue 762: the phone cog forwards here — a second tap closes
        openCanvasDialog({ block: 'none' });   // #1132: all closed every time (it came back to his last block, queue 945)
      });
      document.querySelectorAll('#canvas-dialog .cv-bg-sw').forEach(b => b.addEventListener('click', () => { cvBg = b.dataset.bg; cvBgSync(); }));
      { const bgInp = document.getElementById('cv-bg'); if (bgInp) bgInp.addEventListener('input', () => { cvBg = bgInp.value; cvBgSync(); }); }
      document.querySelectorAll('.aspect-chip').forEach(chip => chip.addEventListener('click', () => { cvAspect = chip.dataset.aspect; cvUpdate(); }));
      document.getElementById('cv-res').addEventListener('change', cvUpdate);
      ['cv-cw', 'cv-ch'].forEach(id => { const inp = document.getElementById(id); if (inp) { inp.addEventListener('input', cvUpdate); FM.boxSays(inp, () => cvClampDim(inp.value)); } });
      FM.boxSays(fpsNum, () => cvClampFps(fpsNum.value));   // #1380 (3)
      if (fpsSel) fpsSel.addEventListener('change', () => { if (fpsCustomRow) fpsCustomRow.classList.toggle('hidden', fpsSel.value !== 'custom'); });
      /* #1132 (the review of 4 Nov): the Canvas bar is the open block's header now, right above the Size row, so it reads each pick as he
         makes it. On the card, so it runs after each control's own handler. */
      if (cvCard) ['click', 'input', 'change'].forEach(t => cvCard.addEventListener(t, () => { const s = document.getElementById('cv-mini-sub'); if (s) s.textContent = cvSummary(); }));
      /* Tap anywhere outside to close (queue 252). His words: "make it so you press anywhere on the
         screen out side of it it wil close the menu." It closes WITHOUT applying — the same as Cancel
         — because a stray tap on the backdrop must never silently resize someone's project.
         On the BACKDROP only (`e.target === cvDialog`), so a click that lands on the card itself, or
         on anything inside it, is untouched. The cog itself is excluded on PC — it sits above the scrim
         (v8.10), and without that a click on it would close and immediately reopen the dialog.
         ⚠️ ON CLICK, NOT POINTERDOWN (queue 690), and only when the press BEGAN on the backdrop. This used to
         close on pointerdown, so that a drag starting inside the card and let go outside it would not count
         as an outside click — the start-on-the-backdrop check covers that now. Closing on the way down
         handed the rest of a real tap to whatever was under the backdrop, because its click is hit-tested
         after the dialog has gone: on the phone, where nothing is lifted above the scrim, a second tap on
         the cog shut the dialog and opened it again in one tap — "tap it again it should close it not open
         it again" (#762) — and a tap over the top bar could press the button underneath. js/ask.js wrote
         this rule down for its own scrim first. */
      let cvDownOnScrim = false;
      cvDialog.addEventListener('pointerdown', (e) => { cvDownOnScrim = e.target === cvDialog; });
      cvDialog.addEventListener('click', (e) => {
        const began = cvDownOnScrim; cvDownOnScrim = false;
        if (e.target !== cvDialog || !began) return;
        cvClose();
      });
      document.getElementById('cv-cancel').addEventListener('click', () => cvClose());
      /* queue 921 S7 (D10, §4.2): IN A LIVE SESSION THE CANVAS IS EVERYBODY'S, so a change of size or frame
         rate is asked about first — "Change the canvas for everyone?" — and a Viewer or Commenter is told
         they cannot (the host would refuse it anyway; this says so before anything moves). With no session,
         or nobody else in it, this is one comparison and Apply runs exactly as it always has, synchronously.
         📐 The owner is asked too, not only an Editor: D10 names Editors, but the change reaches everybody
         whoever makes it, and §4.2's own line says "when a session is live". */
      const cvApply = (s) => {
        /* MOVE THE WORK WITH THE FRAME. Changing the size here used to change two numbers and nothing
           else, so every layer kept coordinates that meant something in the OLD frame — resize a
           finished composition and it scattered, silently. It is also what made the v9.27 import cap
           unable to repair an already-oversized project: shrinking it would have wrecked the layout. */
        const P0w = FM.scene.project.width, P0h = FM.scene.project.height;
        const scaleBox = document.getElementById('cv-scale');
        const wantScale = !scaleBox || scaleBox.checked;
        if (wantScale && FM.scene.layers.length && (s.w !== P0w || s.h !== P0h)) {
          const r = FM.rescaleProjectContents(FM.scene.layers, P0w, P0h, s.w, s.h);
          if (r && FM.toast && Math.abs(r.k - 1) > 1e-6) {
            FM.toast('Canvas ' + s.w + '\u00d7' + s.h + ': ' + r.layers + ' layer' + (r.layers === 1 ? '' : 's') + ' scaled to match. Undo puts it back.', 3600);
          }
        }
        FM.scene.project.width = s.w; FM.scene.project.height = s.h;
        if (s.w !== P0w || s.h !== P0h) FM.scene.project.sizePicked = true;   // a size he picks here stands, as one picked in New project does: the first clip no longer replaces it (FM.addMediaLayer)
        FM.scene.project.fps = s.fps;
        FM.scene.project.background = cvBg === 'none' ? null : cvBg;   // null = transparent
        resizeCanvas(); refreshAll();
        if (FM.history) FM.history.commit();
        cvClose();
      };
      document.getElementById('cv-go').addEventListener('click', () => {
        const s = cvCompute();
        const rawFps = (fpsSel && fpsSel.value === 'custom') ? (fpsNum ? fpsNum.value : 30) : (fpsSel ? fpsSel.value : 30);
        s.fps = cvClampFps(rawFps);
        const CL = FM.collab;
        if (CL && CL.active && CL.readOnly && CL.readOnly()) { cvRoleNote(); return; }
        const P0 = FM.scene.project;
        if (CL && CL.othersHere && CL.othersHere() && FM.ask && (s.w !== P0.width || s.h !== P0.height || s.fps !== (P0.fps || 30))) {
          FM.ask({ title: 'Change the canvas for everyone?', ok: 'Change it',
            message: 'This changes the canvas to ' + s.w + ' × ' + s.h + ' at ' + s.fps + ' fps for everyone in this project, not only for you.' })
            .then(yes => { if (yes) cvApply(s); });
          return;
        }
        cvApply(s);
      });
    }
    /* ═══ #1255 FC3 ON A PHONE (1255-PICKS.md line 271): THE COG'S SHORT MENU, AND THE PAGE EACH ROW RAISES ═══════════════════
     * Under the new look, in the Full editor, on a phone (FC3 on a computer is still with him, Q9). The cog's blocks, all closed,
     * are one short menu dropped from the cog: Canvas, the Editor switch, Friends, App settings (D1's pointer, O2's opening). The
     * block he opens rises as a page in the timeline's place with the picture above it; on the Canvas page a dashed frame on the
     * picture shows the size being picked, and Apply is the one Done at the foot (Q13), as the Done of the other pages is. Nothing
     * of the cog's own code changes: this sets one class (fc3) while those three hold, measures the cog and the stage, and adds the
     * Done and the frame only while it is on; tools/look/layout/cog.css draws the rest from the cog's own state (cv-none, and each
     * block's expand button's aria-expanded). The Editor block is styled from its parent, never by its own names. */
    if (cvDialog) {
      const fc3Mq = window.matchMedia ? window.matchMedia('(max-width: 700px)') : null;
      const fc3On = () => !!(fc3Mq && fc3Mq.matches && FM._fullLook && FM._fullLook());
      const fc3Cog = () => ['m-settings', 'btn-settings'].map(id => document.getElementById(id)).find(b => b && b.getClientRects().length) || null;
      const fc3Done = document.createElement('button');
      fc3Done.type = 'button'; fc3Done.id = 'fc3-done'; fc3Done.className = 'btn btn-accent'; fc3Done.textContent = 'Done';
      fc3Done.addEventListener('click', () => { if (FM.closeCanvasDialog) FM.closeCanvasDialog(); });
      const fc3Pv = document.createElement('div'); fc3Pv.id = 'fc3-pv'; fc3Pv.setAttribute('aria-hidden', 'true'); fc3Pv.hidden = true;
      const fc3CanvasUp = () => { const b = document.getElementById('cv-mini-exp'); return !cvDialog.classList.contains('cv-none') && !!(b && b.getAttribute('aria-expanded') === 'true'); };
      const fc3Pend = () => { const m = /(\d+)\s*\D\s*(\d+)/.exec((document.getElementById('cv-size') || {}).textContent || ''); return m ? { w: +m[1], h: +m[2] } : null; };
      /* where the menu hangs (under the cog, its pointer on the cog's middle), where a page starts (the stage's foot, the timeline's
         place: at least 360 tall, and 160 of the picture left above it), the menu's card round its rows (read from layout, so the
         opening's transforms do not move it), and the frame: the size being picked, fitted to the picture's room above the page */
      const fc3Place = () => {
        const cog = fc3Cog(), r = cog ? cog.getBoundingClientRect() : null, vh = window.innerHeight;
        const top = r ? Math.round(r.bottom + 16) : 116;   // the rows: the card's edge 9 under the cog (FC-REC), then its hairline and 6 of padding
        cvDialog.style.setProperty('--fc3-top', top + 'px');
        cvDialog.style.setProperty('--fc3-ptr', Math.round(r ? r.left + r.width / 2 : window.innerWidth - 60) + 'px');
        const st = document.getElementById('stage'), sr = st ? st.getBoundingClientRect() : null, hasSt = !!(sr && sr.height > 0);
        let pt = hasSt ? sr.bottom : vh * .45;
        pt = Math.min(pt, vh - 360);
        if (hasSt) pt = Math.max(pt, sr.top + 160);
        pt = Math.max(top - 16, Math.round(pt));
        cvDialog.style.setProperty('--fc3-page', pt + 'px');
        let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity;
        Array.prototype.forEach.call(cvDialog.classList.contains('cv-flying') ? [] : cvDialog.children, k => {   // mid-flight the rows are not where they land
          if (k === fc3Done || !k.getClientRects().length) return;
          L = Math.min(L, k.offsetLeft); T = Math.min(T, k.offsetTop); R = Math.max(R, k.offsetLeft + k.offsetWidth); B = Math.max(B, k.offsetTop + k.offsetHeight);
        });
        if (R > L) {
          cvDialog.style.setProperty('--fc3-cl', (L - 7) + 'px'); cvDialog.style.setProperty('--fc3-ct', (T - 7) + 'px');
          cvDialog.style.setProperty('--fc3-cw', (R - L + 14) + 'px'); cvDialog.style.setProperty('--fc3-ch', (B - T + 14) + 'px');
        }
        const p = fc3Pend(), P = FM.scene && FM.scene.project;
        const show = !!(p && P && hasSt && fc3CanvasUp() && (p.w !== P.width || p.h !== P.height));
        fc3Pv.hidden = !show;
        if (show) {
          const aw = Math.max(20, sr.width - 24), ah = Math.max(20, pt - sr.top - 24), k = Math.min(aw / p.w, ah / p.h);
          const w = Math.round(p.w * k), h = Math.round(p.h * k);
          fc3Pv.style.left = Math.round(sr.left + 12 + (aw - w) / 2) + 'px'; fc3Pv.style.top = Math.round(sr.top + 12 + (ah - h) / 2) + 'px';
          fc3Pv.style.width = w + 'px'; fc3Pv.style.height = h + 'px';
        }
      };
      const fc3Go = document.getElementById('cv-go');
      /* the Canvas page's Resolution and Frame rate as FC3 draws them: chips that press today's two lists, each pick through the
         list's own change, so the size line, the Canvas row and Apply read it exactly as before. There only while FC3 is on. */
      const fc3Chips = [];
      const fc3ChipPaint = () => fc3Chips.forEach(c => c.row.querySelectorAll('.fc3-chip').forEach(b => { const on = b.dataset.v === c.sel.value; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }));
      const fc3ChipRow = (sel, label) => {
        const row = document.createElement('div'); row.className = 'fc3-chips'; row.dataset.n = String(sel.options.length);
        row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
        Array.prototype.forEach.call(sel.options, o => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'fc3-chip'; b.dataset.v = o.value;
          const t = String(o.textContent).replace(/ fps$/, ''), m = /^(\d+p) \((\w+)\)$/.exec(t);   // 1080p (FHD): the size, its name under it
          if (m) { b.appendChild(document.createTextNode(m[1])); const s = document.createElement('small'); s.textContent = m[2]; b.appendChild(s); } else b.textContent = t;
          b.addEventListener('click', () => { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); fc3ChipPaint(); });
          row.appendChild(b);
        });
        return row;
      };
      const fc3ChipsOn = on => {
        if (on && !fc3Chips.length) {
          [['cv-res', 'Resolution'], ['cv-fps', 'Frame rate']].forEach(p => {
            const sel = document.getElementById(p[0]), field = sel && sel.closest('.field');
            if (!sel || !field || !field.parentNode) return;
            const row = fc3ChipRow(sel, p[1]);
            field.parentNode.insertBefore(row, field.nextSibling);
            fc3Chips.push({ sel: sel, row: row });
          });
        } else if (!on && fc3Chips.length) fc3Chips.splice(0).forEach(c => c.row.remove());
        if (on) fc3ChipPaint();
      };
      /* MO1's rise: a page that opens (from the menu, or the cog opened straight at one) comes up from the foot. Played from here, a
         task after the cog's own swap, because that swap finishes every animation its blocks carry when it changes state. */
      let fc3Was = '';
      const fc3Rise = () => {
        const now = !cvDialog.classList.contains('hidden') && cvDialog.classList.contains('fc3') ? (cvDialog.classList.contains('cv-none') ? 'menu' : 'page') : '';
        if (now === 'page' && fc3Was !== 'page' && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
          /* the page and its foot together: the foot is fixed to the window, and a transform on the page alone would make the page its frame and drop it into place at the end */
          const up = window.innerHeight - (parseFloat(cvDialog.style.getPropertyValue('--fc3-page')) || window.innerHeight * .45);
          if (cvDialog.animate) cvDialog.animate([{ transform: 'translateY(' + Math.max(0, Math.round(up)) + 'px)' }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' });
        }
        fc3Was = now;
      };
      /* #1380 (11): SCALE THE LAYERS TO FIT IS A SWITCH in the Full editor under the look, at every width: the one the Settings page draws (.set-switch),
         standing for the tick box, which still takes the press and the keyboard and is what Apply reads (tools/look/layout/cog.css lays it over the switch,
         unseen). With the look off the row is today's. */
      const fitRow = document.getElementById('cv-scale-row'), fitBox = document.getElementById('cv-scale'), fitSw = document.createElement('span');
      fitSw.className = 'set-switch'; fitSw.setAttribute('aria-hidden', 'true'); fitSw.appendChild(document.createElement('span')).className = 'set-knob';
      const fitSync = () => {
        if (!fitRow || !fitBox) return;
        const sw = !!(FM._fullLook && FM._fullLook());
        fitSw.classList.toggle('on', fitBox.checked);
        if (sw === fitRow.classList.contains('cv-sw')) return;
        fitRow.classList.toggle('cv-sw', sw);
        if (sw) { fitBox.setAttribute('role', 'switch'); fitRow.appendChild(fitSw); } else { fitBox.removeAttribute('role'); fitSw.remove(); }
      };
      if (fitBox) fitBox.addEventListener('change', fitSync);
      /* #1389 (7): THE MENU IS READ IN THE ORDER IT IS DRAWN. FC3 draws the switch's block over Friends (cog.css, `order`), and in the page it stood after
         it, so Tab and a screen reader met Friends first. While FC3 is on it stands before Friends; anywhere else it is put back in front of App settings.
         It is found by its place (a group that is neither Friends nor App settings), and what holds the focus keeps it. */
      const fc3Order = on => {
        const fr = document.getElementById('cv-friends'), app = document.getElementById('cv-app'), at = document.activeElement;
        const ed = Array.prototype.find.call(cvDialog.children, k => k.getAttribute('role') === 'group' && k !== fr && k !== app), next = on ? fr : app;
        if (!ed || !next || ed.nextElementSibling === next) return;
        cvDialog.insertBefore(ed, next);
        if (at && at !== document.activeElement && ed.contains(at)) { try { at.focus({ preventScroll: true }); } catch (e) {} }
      };
      const fc3Sync = () => {
        const open = !cvDialog.classList.contains('hidden'), on = fc3On();
        fitSync(); fc3Order(on);
        cvDialog.classList.toggle('fc3', on);
        document.body.classList.toggle('fc3-up', on && open);
        fc3ChipsOn(on && open);
        if (on && open) {
          if (fc3Done.parentNode !== cvDialog) cvDialog.appendChild(fc3Done);
          if (fc3Pv.parentNode !== document.body) document.body.appendChild(fc3Pv);
          /* Q13: the Canvas page's Apply is its one Done (it applies what the frame shows, then the cog goes) */
          if (fc3Go && !fc3Go.dataset.fc3Was) { fc3Go.dataset.fc3Was = fc3Go.textContent; fc3Go.textContent = 'Done'; }
          fc3Place();
          fc3Rise();   // after the place: how far it rises is the page's own height
        } else {
          fc3Was = '';
          if (fc3Done.parentNode) fc3Done.remove();
          fc3Pv.hidden = true; if (fc3Pv.parentNode) fc3Pv.remove();
          if (fc3Go && fc3Go.dataset.fc3Was) { fc3Go.textContent = fc3Go.dataset.fc3Was; delete fc3Go.dataset.fc3Was; }
        }
      };
      new MutationObserver(fc3Sync).observe(cvDialog, { attributes: true, attributeFilter: ['class'] });
      /* the Simple and Full switch (a class on <body>), the look and the width change what holds, sometimes with the cog up; read
         every time, so a cog opened later never starts from a stale answer */
      new MutationObserver(fc3Sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('fm-look', fc3Sync);
      if (fc3Mq) { if (fc3Mq.addEventListener) fc3Mq.addEventListener('change', fc3Sync); else if (fc3Mq.addListener) fc3Mq.addListener(fc3Sync); }
      window.addEventListener('resize', () => { if (cvDialog.classList.contains('fc3') && !cvDialog.classList.contains('hidden')) fc3Place(); });
      /* a page opening or closing (each block's expand button says so), and each Canvas pick (its Size line changes) */
      ['cv-mini-exp', 'cv-fr-exp'].forEach(id => { const b = document.getElementById(id); if (b) new MutationObserver(fc3Sync).observe(b, { attributes: true, attributeFilter: ['aria-expanded'] }); });
      { const sz = document.getElementById('cv-size'); if (sz) new MutationObserver(() => { if (cvDialog.classList.contains('fc3') && !cvDialog.classList.contains('hidden')) fc3Place(); }).observe(sz, { childList: true, characterData: true, subtree: true }); }
      fc3Sync();
    }

    // export dialog
    document.getElementById('exp-cancel').addEventListener('click', hideExportDialog);
    document.getElementById('exp-go').addEventListener('click', runExport);
    { const ef = document.getElementById('exp-format'); if (ef) ef.addEventListener('change', syncExportFormat); }
    document.getElementById('export-cancel').addEventListener('click', () => { FM._exportCancel = true; });

    // drag + drop — the canvas lights up while a file is over it (the import itself is the window's, below)
    const stage = document.getElementById('stage');
    ['dragenter', 'dragover'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); stage.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); if (ev === 'drop' || e.target === stage) stage.classList.remove('dragover'); }));
    /* ═══ A FILE DROPPED ANYWHERE ON THE EDITOR IS IMPORTED — NOT ONLY ON THE CANVAS (queue 690) ═══════════════
     * The stage above was the ONLY drop target in the app. Everywhere else nothing called preventDefault on
     * dragover, and a drop nobody takes is the BROWSER's: measured with a real drag at 1280x800, a PNG dropped
     * on the timeline — where every desktop editor takes a clip, and at that width the biggest thing on screen
     * after the canvas — imported nothing and Chrome opened file:///…png on its own (Safari replaces the tab).
     * The Add menu, right next to its own Media tab, did the same.
     * So the WINDOW takes a file drag: every drop on the editor goes through the one import the stage used,
     * exactly once (the stage no longer imports by itself, so a drop there cannot be imported twice).
     * Only a drag that carries FILES — text dragged into a field is still the browser's to insert.
     * While a full-screen overlay owns the screen (Home, Settings, the Export dialog…) the drop is refused
     * with the no-entry cursor and nothing imported: the project behind it is loaded, but he cannot see it,
     * and a clip landing in a project he is not looking at is the same silent surprise the keyboard guard
     * (FM.overlayOwnsScreen, below) exists to stop. Refused is still TAKEN, so the file never opens in place
     * of FreeMotion. */
    const carriesFiles = e => { const t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0; };
    window.addEventListener('dragover', e => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = FM.overlayOwnsScreen() ? 'none' : 'copy';
    });
    window.addEventListener('drop', e => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      stage.classList.remove('dragover');
      if (FM.overlayOwnsScreen()) return;
      if (e.dataTransfer.files.length) handleFiles(Array.from(e.dataTransfer.files));
    });

    /* ---- "does a full-screen overlay own the screen?" -------------------------------------------
     * Asked GEOMETRICALLY, never from a list of ids — the list is precisely what went stale. v5.07
     * shipped this guard as `FM.home.isOpen() || FM.settings.isOpen() || querySelector('#fx-browser,
     * #afx-browser, #export-dialog, #canvas-dialog')`. By v5.72 four more full-screen surfaces
     * existed that nobody thought to add to it, and all four were measured letting bare-key editor
     * shortcuts through to the project the user could not see:
     *
     *   #el-browser      Elements browser — shares its entire CSS rule with #fx-browser (styles.css)
     *   #export-overlay  up for the WHOLE export, minutes at a time
     *   .ps-overlay      Paste Style
     *   #shortcuts-overlay   the keyboard-help sheet, of all things
     *
     * Measured on v5.72 at 1280x900: with each of those up, Backspace ran deleteSelected(), Space
     * started playback, S split, M dropped a marker, [ set the loop-in — and the Backspace deletion
     * was written through to localStorage['fm.proj.<id>'] (3 layers in, 2 layers out) because
     * deleteSelected() commits and commit() autosaves. Permanent, silent, invisible.
     *
     * The rule now: hit-test the centre of the viewport and ask whether anything in that stack is
     * position:fixed and as big as the screen. A new full-screen surface answers yes the day it is
     * written — being full-screen IS the definition, so there is nothing to remember to add. A layer
     * you can click THROUGH (pointer-events:none) is skipped by the hit test, which is correct: it
     * is not owning anything.
     *
     * home/settings are kept as an explicit fast path because they are the two that actually lose
     * work, and their own isOpen() is authoritative even mid-transition when geometry is still
     * settling. They are API calls, not selectors: nothing here has to be kept in sync with the DOM.
     * If you add a full-screen overlay, you do NOT need to touch this function. */
    const OVERLAY_COVERS = 0.9;   // a bottom sheet / side panel is nowhere near this; every real overlay is inset:0
    FM.overlayOwnsScreen = function () {
      if (FM.home && FM.home.isOpen && FM.home.isOpen()) return true;
      if (FM.settings && FM.settings.isOpen && FM.settings.isOpen()) return true;
      const vw = window.innerWidth, vh = window.innerHeight;
      if (!vw || !vh || !document.elementsFromPoint) return false;
      const stack = document.elementsFromPoint(vw / 2, vh / 2) || [];
      for (let i = 0; i < stack.length; i++) {
        const el = stack[i];
        if (el === document.body || el === document.documentElement) break;   // reached the page itself: nothing above it covered
        if (getComputedStyle(el).position !== 'fixed') continue;
        const r = el.getBoundingClientRect();
        if (r.width >= vw * OVERLAY_COVERS && r.height >= vh * OVERLAY_COVERS) return true;
      }
      return false;
    };

    // keyboard
    let _nudged = false;
    /* bughunt6 #9: ⌘/CTRL LETTERS ON A NON-LATIN KEYBOARD. The ⌘ shortcuts in the handler below match the letter TYPED
       (e.key), and with a Russian layout on a PC Ctrl+Z types я, Ctrl+A ф, Ctrl+C с, Ctrl+V м: nothing matched, so undo,
       redo, copy, paste and select all did nothing at all, while the plain A / S / D / M beside them (read by e.code) kept
       working. When the key types a letter of ANOTHER script (Cyrillic, Greek, Hebrew, Thai…) this is the Latin letter of
       the key it sits on (e.code KeyZ gives z); for anything else it is '', so a Latin letter always wins (AZERTY's z on
       the W key still undoes, its w on the Z key does not) and a key that types punctuation (Dvorak's ; on the Z key) is
       not read by its position either. ⌘D stays on e.key alone, as Simple's own ⌘D does, so the two editors agree on it. */
    /* The key and the code are read as plain strings (an absent one is ''), never by comparing their type to a word: the
       Full-unchanged lock (980 FU3) reads every key or code compared to a quoted literal in a keydown script as a key name,
       and took the type test's word for a key the probe never presses. */
    const otherScriptLetter = e => {
      const k = String(e.key || ''), c = String(e.code || '');
      return (/^[\p{L}\p{M}]$/u.test(k) && !/\p{Script=Latin}/u.test(k) && /^Key[A-Z]$/.test(c)) ? c.slice(3).toLowerCase() : '';
    };
    /* …and the drawing tool's own ⌘Z / ⌘Y (js/draw-tool.js) asks the same question, so undo works the same wherever he
       presses it. That script loads before this one, so it reads this when a key arrives, never at load. */
    FM._otherScriptLetter = otherScriptLetter;
    /* bughunt6 #7: A FOCUSED SLIDER OR TICK BOX SWALLOWED ⌘Z / ⌘Y. The handler below treats any focused <input> as typing
       (`inEdit`), and on a PC a range or a checkbox keeps the focus after he drags or ticks it (the Opacity slider refreshes
       nothing unless opacity is animated), so Ctrl+Z after moving Opacity did nothing until he clicked somewhere else. A
       slider, a tick box, a colour well or a list has no text undo of its own. This is the drawing tool's rule (its ⌘Z in
       js/draw-tool.js): only a box he TYPES in keeps ⌘Z / ⌘Y for itself. It is asked by those two keys ONLY; every other key
       still treats any focused field as typing, so Space still ticks a focused box and the arrows still move a slider. */
    const typingText = t => !!(t && (t.tagName === 'TEXTAREA' || t.isContentEditable ||
      (t.tagName === 'INPUT' && !/^(range|color|checkbox|radio|button|submit)$/i.test(t.type || ''))));
    window.addEventListener('keydown', e => {
      const mod = e.metaKey || e.ctrlKey;
      // Editable target = native <input>/<select>/<textarea> OR any contentEditable element
      // (the Move & Transform value boxes are contentEditable <div>s). When focused there, let the
      // browser handle the key (text edit / undo / copy) instead of firing app shortcuts — otherwise
      // Backspace deletes the selected LAYER while you're trying to fix a digit. (#1)
      const tgt = e.target;
      const inEdit = !!(tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable));
      // A full-screen overlay owns the screen, but the PROJECT BEHIND IT IS STILL LOADED, still has a
      // selection, and still autosaves. Nothing here checked for that, so every bare-key editor
      // shortcut reached a document the user could not see: on the home/project browser, Backspace —
      // the habitual "go back" key, and where focus lands after the back button — ran deleteSelected(),
      // which commits, and commit() autosaves. The layer was gone next time they opened the project,
      // with no visible cause. Space was as bad in a quieter way: playback started behind an opaque
      // overlay, audio coming from nowhere. The overlay's own buttons are not INPUT/SELECT/TEXTAREA,
      // so `inEdit` above never covered any of this. See FM.overlayOwnsScreen above for why this is a
      // geometry question and not a list of ids.
      // Escape is deliberately still allowed through: it is how several of these overlays close.
      // Both key and code are checked — a synthesised event may carry only one of them.
      const isEscape = e.code === 'Escape' || e.key === 'Escape';
      /* ⚠️ queue 690: THE ? SHEET IS ITSELF A FULL-SCREEN OVERLAY, so the rule below threw away the second ?
         and the sheet could not be put away with the key that opened it — while its own list says
         "? — Show / hide this help". So a ? with the sheet up hides it, first. Not in a text field (a ? typed
         there is a character) and not with ⌘/Ctrl held (that combo is the browser's). */
      if (e.key === '?' && !inEdit && !e.metaKey && !e.ctrlKey && FM.shortcuts && FM.shortcuts.isOpen()) { e.preventDefault(); FM.shortcuts.hide(); return; }
      if (!isEscape && FM.overlayOwnsScreen()) return;
      /* ⚠️ queue 809: AN OPEN BROWSER OWNS THE KEYBOARD, and unlike the rule above that is not a
         geometry question. On PC the effects browser is docked over the INSPECTOR COLUMN, so
         overlayOwnsScreen() correctly answers no — and every bare-key shortcut then drove the project
         underneath it. Measured on v15.89: Escape stepped the inspector back BEHIND the browser and a
         second Escape DESELECTED the layer while it was still open, so Done added the picks to a layer
         nothing was showing ("Added 1 effect", and the panel shows none); Tab selected the next layer;
         Space started playback; Delete deleted the layer. Escape leaves through the browser's own exit
         so picks are applied rather than binned, exactly as a tap-away does (queue 389/401). `inEdit`
         first, because typing in its search box must reach the input. */
      /* S71l (#1289): in the settings beside the browser a list, a tick box, a slider or a colour well keeps the focus once he has used it, and Escape
         did nothing from there. There it asks typingText, as undo and redo do: only a box he types in keeps the key. */
      const boxed = inEdit && !(isEscape && !typingText(tgt) && document.body.classList.contains('fxb-desk3'));
      if (!boxed && FM.fxSheetOpen && FM.fxSheetOpen() && !FM.overlayOwnsScreen()) {   // a full-screen overlay ON TOP of it owns Escape first
        /* S71f (#1289, the review): in M6r desk's three columns the open effect's settings are live beside the browser, so undo and redo
           (⌘/Ctrl Z and Y) take back what he does there, and Escape while he picks a colour from the stage ends the pick, not the browser.
           Both go on to their own lines below; every other key is the browser's as before. */
        const beside = document.body.classList.contains('fxb-desk3');
        const picking = beside && isEscape && FM.eyedropper && FM.eyedropper.isActive && FM.eyedropper.isActive();
        const steps = beside && mod && (/^[zy]$/i.test(String(e.key || '')) || /^[zy]$/.test(otherScriptLetter(e)));
        if (isEscape && !picking) { e.preventDefault(); if (FM.fxSheetExit) FM.fxSheetExit(); }
        if (!picking && !steps) return;
      }
      /* #1306 (a second reading): AND SO DOES EVERY OTHER PANEL OF THE NEW LOOK (FM.fxB4r: Sound effects, Audio react and Elements at a computer's
         left; the first two as a phone's sheets). None covers enough of the window for the geometry rule and none is an effects browser, so
         on a ruler or a pad of Sound effects Delete took the chosen layer away behind it, Space played the project and S split the clip. The
         keys a panel uses it has had by now, a box he types in keeps its own (`inEdit`), and Escape is how each of them shuts. Undo and redo
         still go on, as they did: the project is in sight beside the panel. Not from one of its rulers: that number is no step of the project's. */
      const undoes = mod && !(tgt && tgt.closest && tgt.closest('.fx-v2-hit')) && (/^[zy]$/i.test(String(e.key || '')) || /^[zy]$/.test(otherScriptLetter(e)));
      if (!isEscape && !inEdit && !undoes && ((FM.fxB4r && FM.fxB4r.isOpen() && !FM.fxSheetOpen()) || document.querySelector('#ar-sheet, #msx-sheet'))) return;
      // The focused text editor is a MODE, and the rule above cannot see it. overlayOwnsScreen() asks
      // a GEOMETRY question — "is a fixed element covering the middle of the screen?" — and since
      // v6.17 the desktop editor is a 560x145 card docked at the bottom of the stage, which covers
      // nothing. `inEdit` above does not cover it either: it only asks where FOCUS is, and the whole
      // point of the desktop card is that you can click the canvas to look at what you typed, which
      // takes focus to BODY with the editor still open.
      // Measured on the shipped build, at 1920x1080: type "MY TITLE", click the canvas, press
      // Backspace once — FM.deleteSelected() ran and the text layer went with it (2 layers -> 1). 's'
      // split the clip, Space started playback. A phone cannot reach any of it (no physical Backspace
      // outside the field), which is why it survived three rounds of "text editing is fixed".
      // Escape still passes: it is how the editor is closed.
      if (!isEscape && FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive()) return;
      /* ⚠️ queue 690 (sixth hunt): THE DRAWING TOOL IS A MODE TOO, and nothing here knew it. Its own keys — Enter,
         Escape, and now ⌘Z / ⌘⇧Z / ⌘Y for its stroke undo — are answered first by js/draw-tool.js (capture phase),
         so anything that reaches this line while drawing is a key meant for the editor, aimed at a project he
         cannot see: the timeline is hidden while he draws (body.drawing). Measured with real keys: Tab selected
         a layer — the drawing itself — and Delete then deleted it mid-drawing; Right walked the playhead a frame;
         Space goes to togglePlay by the same road. So they do nothing until Done — but the ones the editor always claims
         stay claimed, so the browser does not act on them instead: Space would press whichever bar button was
         clicked last, Tab would walk focus off the drawing, ⌘D would open the bookmark dialog. A text field
         keeps its keys (`inEdit`, handled below as ever). */
      if (!inEdit && FM.drawTool && FM.drawTool.active) {
        if (mod ? /^[dDaA]$/.test(e.key) : /^(Space|Tab|Backspace|Delete|Home|End|Arrow)/.test(e.code || '')) e.preventDefault();
        return;
      }
      /* SIMPLE MODE P1: in Simple, the arranging keys with no Simple command yet say so rather than do Full's thing to a
         main clip (DESIGN.md §15.1). In Full it answers NOTHING: there is no E key (DESIGN.md §0.4 B14). */
      if (!inEdit && FM.editor && FM.editor.onKey && FM.editor.onKey(e)) return;
      /* ⚠️ #860 (stress hunt): A HELD ⌘Z / ⌘⇧Z / ⌘Y RAN ONE FULL RESTORE PER KEY REPEAT, INCLUDING THE ONES THAT QUEUED UP
         BEHIND THE LAST RESTORE. undo() and redo() restore synchronously (history.js: parse, sanitise, refreshAll, seek) and
         Chrome does not coalesce keydowns, so on a big project every repeat the OS sent while the thread was busy ran once it
         came free: the editor froze for seconds and kept stepping back long after he let go. A repeat is dropped only when it
         is STALE, older than 100 ms by its own timeStamp (the platform's event time), i.e. it waited behind a restore. A first
         press is never dropped, and a repeat that arrives on time still steps, so holding the key on a small project feels as
         it did. Dropped ones are still claimed (preventDefault), so the browser does not act on them instead. */
      const staleRepeat = e.repeat && (performance.now() - e.timeStamp) > 100;
      if (mod && (e.key === 'z' || e.key === 'Z' || otherScriptLetter(e) === 'z')) {
        if (inEdit && typingText(tgt)) return; // let field text-undo (bughunt6 #7: a text box only)
        e.preventDefault();
        if (staleRepeat) return;
        if (e.shiftKey) { if (FM.history) FM.history.redo(); } else { if (FM.history) FM.history.undo(); }
        return;
      }
      if (mod && (e.key === 'y' || e.key === 'Y' || otherScriptLetter(e) === 'y')) { if (inEdit && typingText(tgt)) return; e.preventDefault(); if (staleRepeat) return; if (FM.history) FM.history.redo(); return; }
      if (mod && (e.key === 'd' || e.key === 'D')) {
        if (inEdit) return;
        e.preventDefault();
        if (FM.scene.selectedId) FM.duplicateSelection();
        return;
      }
      if (mod && (e.key === 'c' || e.key === 'C' || otherScriptLetter(e) === 'c')) {
        if (inEdit) return;
        const sel = window.getSelection && window.getSelection();
        if (sel && String(sel).length) return;   // don't hijack a real text-selection copy
        e.preventDefault();
        if (FM.copySelection) FM.copySelection({ clips: copyFromTimeline });   // #1388 (10): the toast names what he pressed on
        return;
      }
      if (mod && (e.key === 'v' || e.key === 'V' || otherScriptLetter(e) === 'v')) {
        if (inEdit) return;
        e.preventDefault();
        if (FM.pasteClipboard) FM.pasteClipboard();
        return;
      }
      if (mod && (e.key === 'a' || e.key === 'A' || otherScriptLetter(e) === 'a')) {
        if (inEdit) return;
        e.preventDefault();
        if (FM.selectAll) FM.selectAll();
        return;
      }
      // Any OTHER modifier combo is the browser's / OS's (⌘S save, ⌘M minimise, ⌘←/→): the handled
      // combos above all return, so reaching here with a modifier held means we must NOT hijack the
      // bare-key chain below (⌘S was silently splitting the clip, ⌘M dropping a marker).
      if (mod) return;
      /* ⚠️ queue 690: ESC WHILE WRITING A NOTE CLOSES NOTES. + Add a note puts the cursor in the new line, so
         after adding one the Escape always comes from inside a text field — and the line below returns for
         every key typed in a field, so it never reached the Escape branch that closes Notes. Only the pad's
         own fields: Escape in any other field is still that field's business. FM.notepad.escape() commits
         the line being typed before the pad goes (see close() in js/notepad.js). */
      if (inEdit && isEscape && tgt.closest && tgt.closest('.np-scrim') && FM.notepad && FM.notepad.escape) {
        if (!e.defaultPrevented && FM.notepad.escape()) e.preventDefault();
        return;
      }
      if (inEdit) return;
      /* bughunt6 #10: A HELD SPACE IS ONE PRESS. The key's auto-repeat flipped play and pause at the repeat rate for as
         long as it was held; M and A / S / D already ignore e.repeat. Still taken from the browser on every repeat, so a
         held Space never presses the button that had the focus. */
      if (e.code === 'Space') { e.preventDefault(); if (e.repeat) return; FM.togglePlay(); }
      else if (e.key === '?') { e.preventDefault(); if (FM.shortcuts) FM.shortcuts.toggle(); }
      else if (e.code.indexOf('Arrow') === 0) {
        /* ⚠️ queue 823: A MEMBER OF A SELECTED GROUP IS ALREADY BEING MOVED BY THAT GROUP. Select All and
           nudge, and anything inside a group travelled TWICE — once because the group carries it and once
           because it is in the selection too — so the layout tore apart one arrow-press at a time.
           FM.duplicateSelection has solved this since it was written (`inside`, js/app.js:3332): drop any
           selected layer that lives under another selected layer. Same map, same reason. */
        const selForNudge = (FM.selectionIds ? FM.selectionIds() : (FM.scene.selectedId ? [FM.scene.selectedId] : []));
        const insideSel = {};
        selForNudge.forEach(id => {
          const l = FM.layerById(FM.scene, id);
          if (l && l.type === 'group' && FM.groupDescendants) FM.groupDescendants(id).forEach(d => { insideSel[d.id] = 1; });
        });
        const nudgeable = selForNudge.filter(id => !insideSel[id])
          .map(id => FM.layerById(FM.scene, id)).filter(l => l && !l.locked);
        if (nudgeable.length) {                                  // nudge all selected layers
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          let dx = 0, dy = 0;
          if (e.code === 'ArrowLeft') dx = -step; else if (e.code === 'ArrowRight') dx = step;
          else if (e.code === 'ArrowUp') dy = -step; else if (e.code === 'ArrowDown') dy = step;
          /* Queue 690 (fourth hunt): WRITE ONLY THE AXIS THAT MOVED. Both axes used to be written on every press,
             the unmoved one as Math.round(its value + 0) — and FM.setTransform on an ANIMATED prop upserts a
             keyframe at the playhead, a linear one that takes over the easing of the segment it lands in. So
             pressing Right on a layer that slides up put a Y diamond at the playhead and bent an eased slide he
             never touched (125 px off at 1.5 s), and a layer sitting on a half pixel was shifted half a pixel on
             the axis he did not press. A canvas drag already follows this rule (FM.shiftTransform, "never to add"). */
          nudgeable.forEach(layer => {
            const tr = layer.transform;
            /* #1110: AN ARROW MOVES THE LAYER ON THE SCREEN. In a group that is turned, sized or flipped it moved along the group's own axes: Right moved
               a member of a quarter-turned group DOWN. A drag on the canvas already carries its move into the group's space, with this same matrix */
            const m = layer.parent && FM.parentChainMatrix ? FM.parentChainMatrix(layer, FM.time, FM.scene) : null, det = m ? m.a * m.d - m.b * m.c : 0;
            if (Math.abs(det) > 1e-9 && Math.hypot(m.a - 1, m.b, m.c, m.d - 1) > 1e-6) {
              if (FM.settleGroupPivotsAbove) FM.settleGroupPivotsAbove(layer.parent);   // a group with no middle of its own turns about its members', which this move would shift
              const fine = v => Math.round(v * 1000) / 1000, lx = (m.d * dx - m.c * dy) / det, ly = (m.a * dy - m.b * dx) / det;
              if (Math.abs(lx) > 1e-9) FM.setTransform(layer, 'x', fine(FM.evalProp(tr.x, FM.time) + lx), FM.time);
              if (Math.abs(ly) > 1e-9) FM.setTransform(layer, 'y', fine(FM.evalProp(tr.y, FM.time) + ly), FM.time);
              return;
            }
            if (dx) FM.setTransform(layer, 'x', Math.round(FM.evalProp(tr.x, FM.time) + dx), FM.time);
            if (dy) FM.setTransform(layer, 'y', Math.round(FM.evalProp(tr.y, FM.time) + dy), FM.time);
          });
          FM.requestRender(); if (FM.inspector) FM.inspector.refresh(); if (FM.canvasEdit) FM.canvasEdit.update();
          _nudged = true;
        } else if (e.code === 'ArrowRight') { e.preventDefault(); FM.pause(); FM.setTime(FM.time + 1 / (FM.scene.project.fps || 30)); }
        else if (e.code === 'ArrowLeft') { e.preventDefault(); FM.pause(); FM.setTime(FM.time - 1 / (FM.scene.project.fps || 30)); }
        else FM.lockedNo(FM.selectedLayer(FM.scene));   // ↑ or ↓
      }
      else if (e.code === 'Comma') { e.preventDefault(); FM.pause(); FM.setTime(FM.time - 1 / (FM.scene.project.fps || 30)); }
      else if (e.code === 'Period') { e.preventDefault(); FM.pause(); FM.setTime(FM.time + 1 / (FM.scene.project.fps || 30)); }
      /* SHIFT+HOME / SHIFT+END send the Add marker to the top or the bottom (queue 294, clause 12):
         "we could add shortcuts on the keyboard to quickly push it up to the top… push it up to the
         bottom so that you don't have to go and find it and then drag it up or down."
         Paired with the plain keys on purpose — Home/End already mean "jump to the start/end" for the
         PLAYHEAD, so the shifted pair means the same thing for the marker and there is one idea to
         remember rather than two arbitrary keys. Nothing else in the app binds a shifted Home or End.
         Not while editing a group, for the same reason the marker is hidden there: the index is
         ignored, so the shortcut would silently do nothing. */
      else if (e.code === 'Home' && e.shiftKey) { e.preventDefault(); moveAddMarker(0); }
      else if (e.code === 'End' && e.shiftKey) { e.preventDefault(); moveAddMarker(FM.scene.layers.length); }
      else if (e.code === 'Home') { e.preventDefault(); FM.pause(); FM.setTime(0); }
      else if (e.code === 'End') { e.preventDefault(); FM.pause(); FM.setTime(FM.scene.project.duration); }
      else if (e.code === 'BracketLeft') { e.preventDefault(); markRegionIn(); }
      else if (e.code === 'BracketRight') { e.preventDefault(); markRegionOut(); }
      else if (e.code === 'Backslash') { e.preventDefault(); clearRegion(); }
      else if (e.code === 'KeyM') { e.preventDefault(); if (e.repeat) return; if (FM.toggleMarkerAtPlayhead) FM.toggleMarkerAtPlayhead(); }   // toggle (dedups within 0.12s) + ignore OS autorepeat → no stacked duplicates / undo spam
      else if (e.code === 'Tab') {
        const active = document.activeElement;
        /* #1017: only while the layer timeline (#timeline) is showing. The editor that hides it runs this same handler, and
           its Tab stays exactly as it was (the Full-unchanged lock); it can take the fix in a release of its own. */
        const rowsTl = document.getElementById('timeline');
        if (rowsTl && getComputedStyle(rowsTl).visibility !== 'hidden' && active && active !== document.body && !rowsTl.contains(active)) return;
        /* #1225: the same in Simple, whose clip strip (#sm-timeline, on screen with body.ed-simple) runs this handler too and kept
           v18.11's Tab: a focused button there moves focus, and a focus inside the strip, or none, still walks the layers. */
        const smTl = document.getElementById('sm-timeline');
        if (smTl && document.body.classList.contains('ed-simple') && active && active !== document.body && !smTl.contains(active)) return;
        e.preventDefault();
        /* bughunt6 #6: TAB WALKS THE ROWS THE TIMELINE SHOWS. It walked every layer in the project, so inside Edit Group,
           or past the members of a collapsed group, it selected a layer with no row on screen, and a Delete after it
           deleted that layer. FM.selectAll is scoped against exactly this; this is its rule with the timeline's own two
           (js/timeline.js, rebuild): inside a group, every member of that group (it is drawn fully open); outside one,
           every layer but the members of a collapsed group. In the project's order, which is the rows' order. */
        const gctx = FM._liveGroupCtx ? FM._liveGroupCtx() : FM.groupContext;
        const inGroup = gctx ? new Set(FM.groupDescendants(gctx).map(l => l.id)) : null;
        const folded = l => {
          let pid = l.parent, hops = 0;
          while (pid && hops++ < 64) { const p = FM.layerById(FM.scene, pid); if (!p) return false; if (p.type === 'group' && p.collapsed) return true; pid = p.parent; }
          return false;
        };
        const held = l => { const h = FM.heldAround(l); return !!h && h !== l; };   // in a locked group: shut, as the timeline has it
        const ls = FM.scene.layers.filter(l => !held(l) && (inGroup ? inGroup.has(l.id) : !folded(l)));
        if (ls.length) { const i = ls.findIndex(l => l.id === FM.scene.selectedId); const n = ((i < 0 ? 0 : i + (e.shiftKey ? -1 : 1)) + ls.length) % ls.length; FM.selectLayer(ls[n].id); }
      }
      else if ((e.code === 'Equal' || e.code === 'NumpadAdd') && FM.timeline.zoomBy) { e.preventDefault(); FM.timeline.zoomBy(1.5); }
      else if ((e.code === 'Minus' || e.code === 'NumpadSubtract') && FM.timeline.zoomBy) { e.preventDefault(); FM.timeline.zoomBy(1 / 1.5); }
      // Number keys. With a layer SELECTED: 1..N open its category cards (Color & Fill, Border,
      // Blending, Move & Transform, …) — the badge on each card shows its key. With NOTHING selected:
      // 1-5 open the Add-menu tabs (Elements · Shape · Media · Audio · Template). Shift+1..4 always add
      // Text / Captions / Sketching / Custom shape. The ? sheet reads both lists from js/addmenu.js (queue 690).
      else if (/^Digit[1-9]$/.test(e.code) && !mod) {
        const n = parseInt(e.code.slice(5), 10);
        if (e.shiftKey) { if (n <= 4 && FM.addMenu && FM.addMenu.instant) { e.preventDefault(); FM.addMenu.instant(n - 1); } }   // 4 rail entries now: Text / Captions / Freehand / Vector
        else if (FM.scene.selectedId && FM.inspector && FM.inspector.openCategoryByIndex) {
          if (FM.inspector.openCategoryByIndex(n)) e.preventDefault();
        }
        else if (n <= 5 && FM.addMenu && FM.addMenu.openTab) { e.preventDefault(); FM.addMenu.openTab(FM.addMenu.TAB_KEYS[n - 1]); }
      }
      // Esc: step BACK a page (effects → grid → deselect), not straight to closed. Also bails out of
      // any modal overlay / point-edit / tracking pick first.
      else if (e.code === 'Escape') {
        /* ═══ ESCAPE GETS HIM OUT OF WHAT IS OPEN — IT NEVER REACHES THROUGH IT TO THE LAYER (queue 690) ═══
         * On a PC Escape is the key everyone presses to back out of a dialog or a menu. This branch knew the
         * shortcuts sheet, the canvas tools and (via #809, above) the Effects browser, and nothing else — so
         * with the Export dialog, Canvas settings, Notes or a right-click menu up, Escape fell all the way
         * down to inspector.back(), which DESELECTED the layer underneath and left the dialog where it was.
         * The right-click menu then still offered Delete and Lock for a layer that was no longer selected.
         * Measured at 1280 and 900, all four (the Export dialog and the right-click menu with a real key too). Two locks:
         *   · a surface that answers Escape ITSELF (Settings, Home's dialog, a toast) calls preventDefault
         *     on it, and its document listener runs before this window one — so an Escape already answered
         *     is not answered AGAIN here. Settings did exactly that: it closed, and then this deselected the
         *     layer behind it. Any new panel that handles its own Escape the ordinary way is covered free;
         *   · the four that never listened for it are closed here, each asked whether it is open — the
         *     same live questions FM.toolOwnsCanvas asks, not a list of ids. The right-click menu first:
         *     it is always the topmost thing on screen. */
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (FM.contextMenu && FM.contextMenu.isOpen && FM.contextMenu.isOpen()) { FM.contextMenu.hide(); return; }
        if (FM.notepad && FM.notepad.escape && FM.notepad.escape()) return;   // Notes, or its "Before you export" card (= Back)
        { const xr = document.getElementById('export-ready'); if (xr && !xr.classList.contains('hidden')) return; }   // a finished file: Save and Discard are its two ways out, and nothing under its card answers for it
        { const xd = document.getElementById('export-dialog'); if (xd && !xd.classList.contains('hidden')) { hideExportDialog(); return; } }
        { const cd = document.getElementById('canvas-dialog'); if (cd && !cd.classList.contains('hidden')) { const c = document.getElementById('cv-cancel'); if (c) c.click(); else cd.classList.add('hidden'); return; } }
        if (FM.shortcuts && FM.shortcuts.isOpen()) { FM.shortcuts.hide(); return; }
        if (FM.eyedropper && FM.eyedropper.isActive && FM.eyedropper.isActive()) { FM.eyedropper.stop(); return; }
        if (FM.cropTool && FM.cropTool.isActive && FM.cropTool.isActive()) { FM.cropTool.stop(); return; }
        if (FM.touchupTool && FM.touchupTool.isOpen && FM.touchupTool.isOpen()) { FM.touchupTool.close(); return; }
        if (FM.textEdit && FM.textEdit.isActive && FM.textEdit.isActive()) { FM.textEdit.stop(); return; }
        // standalone point-edit closes on Esc; EMBEDDED Edit Points is a view — inspector.back()
        // steps out of it (the refresh guard tears the overlay down with the view)
        if (FM.pointEdit && FM.pointEdit.isActive && FM.pointEdit.isActive() && !FM.pointEdit.isEmbedded()) { FM.pointEdit.stop(); return; }
        if (FM.tracker && FM.tracker.isPicking && FM.tracker.isPicking()) { FM.tracker.cancel(); return; }
        /* ⚠️ queue 834 (u13): THE MASK EDITOR TOO. It is already in FM.toolOwnsCanvas below — so a TAP is
           handled — but it was never added here, so Escape fell straight through to inspector.back(),
           which deselected the layer and left the mask overlay drawn over nothing. Same order as the
           owner list, so the two read as one rule rather than two lists that drift. */
        if (FM.maskTool && FM.maskTool.isActive && FM.maskTool.isActive()) { FM.maskTool.stop(); return; }
        /* …and the motion path, for the same reason: its overlay is a canvas edit mode, and Escape used to
           deselect the layer underneath it. */
        if (FM.motionPath && FM.motionPath.isActive && FM.motionPath.isActive() && FM.motionPath.stop) { FM.motionPath.stop(); return; }
        /* #1243 S9: Simple's bar rows (Clips, Sound, Captions, Speed…) and its PC panels go back one level (js/simple-tools.js escape(),
           which answers false whenever Simple is not on screen, so Full goes on to inspector.back() exactly as before) */
        if (FM.simpleTools && FM.simpleTools.escape && FM.simpleTools.escape()) return;
        if (FM.inspector && FM.inspector.back) FM.inspector.back();
      }
      else if (e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
        /* A / S / D on the selected clip (queue 765). S at the playhead inside a clip is the split it always was;
           A and D cut away the left / right part there, and off the clip S extends it to the playhead while A / D
           bring it there from the left / right. One body per action in js/timeline.js, shared with the buttons. */
        e.preventDefault(); if (e.repeat) return;
        if (FM.timeline && FM.timeline.clipKey) FM.timeline.clipKey(e.code === 'KeyA' ? 'a' : e.code === 'KeyS' ? 's' : 'd');
      }
      else if (e.code === 'Backspace' || e.code === 'Delete') { e.preventDefault(); if (!FM.deleteRefused()) FM.deleteSelected(); }
    });
    window.addEventListener('keyup', e => {
      if (_nudged && e.code.indexOf('Arrow') === 0) { _nudged = false; if (FM.history) FM.history.commit(); }
    });

    // Tap ANY empty background (the stage around the comp, the gaps between panels, etc.) → deselect,
    // which reveals the Add menu (PC) / drops the inspector sheet (phone). Tap-vs-drag aware so a
    // scrub/move never deselects. The canvas (#preview) and timeline (#timeline) own their OWN
    // select/deselect (and every clip/head/ruler/lane lives inside #timeline), so the deny-list keeps
    // them plus every interactive control; everything else counts as empty space.
    /* THE canonical answer to "is a modal canvas TOOL driving the screen right now?".
       This list already existed, spelled out inside the Escape handler above, and the tap-to-deselect
       guard below duplicated the same idea as a list of ELEMENT IDS instead — which is why the two
       drifted. Five separate tools have now shipped with their tap being read as an empty-background
       tap because someone added the tool and not its id: the eyedropper, crop, touch-up, fill-drag,
       and now the shape POINT EDITOR (Ezra: "when I am editing a shape and tap on the canvas to select
       an edit point it just closes the editing window").
       Asking the TOOLS rather than naming their overlays is true by construction: a tool that can be
       dismissed with Escape is, by definition, a tool that owns the canvas, so any future tool wired
       into Escape gets tap-protection for free and cannot be forgotten here. */
    FM.toolOwnsCanvas = function () {
      const on = (o, m) => !!(o && typeof o[m] === 'function' && o[m]());
      return on(FM.eyedropper, 'isActive') || on(FM.cropTool, 'isActive') ||
             on(FM.touchupTool, 'isOpen') || on(FM.textEdit, 'isActive') ||
             on(FM.pointEdit, 'isActive') || on(FM.tracker, 'isPicking') ||
             on(FM.fillDrag, 'isActive') || on(FM.maskTool, 'isActive') ||
             /* queue 834 (u12): the MOTION PATH is a canvas edit mode as well — its dots are drawn on an
                overlay over the comp, and tapping one read as an empty-background tap, so the layer was
                deselected and the path was left drawn over nothing. The sixth tool to arrive without
                being added to this list, which is why the list is a set of live questions and not ids. */
             on(FM.motionPath, 'isActive');
    };
    /* #1255 (AI2 beside the tools, 12 Dec): EVERY OPEN TOOL ENDS, ITS WORK KEPT. Under the look Ask & edit opens where a tool's card or
       row stands (a computer's left, a phone's timeline), so it ends the open one first (js/ai-chat.js show()): the same live questions
       as above, each ended by its own way out. A crop or a touch-up he has changed is not in the history yet, so its own Done keeps it;
       the words, a mask and Edit Points keep theirs as they close. Then the ones that own a card and not the canvas: Sketching, Audio
       react and the sound pads. */
    const run = f => { try { f(); } catch (e) {} };
    FM.endLayerTools = function () {   // the first half: the ones that stand on one layer (Lock ends these, FM.setLocked)
      const on = (o, m) => !!(o && typeof o[m] === 'function' && o[m]());
      const done = bar => { const b = document.querySelector(bar); if (b) b.click(); };
      if (on(FM.cropTool, 'isActive')) run(() => (FM.cropTool.changed() ? done('#crop-bar .cb-done') : FM.cropTool.stop()));
      if (on(FM.touchupTool, 'isOpen')) run(() => (FM.touchupTool.changed() ? done('#touchup-bar .cb-done') : FM.touchupTool.close()));
      [[FM.textEdit, 'isActive', 'stop'], [FM.maskTool, 'isActive', 'stop'], [FM.pointEdit, 'isActive', 'stop'], [FM.motionPath, 'isActive', 'stop'],
        [FM.tracker, 'isPicking', 'cancel'], [FM.eyedropper, 'isActive', 'stop'], [FM.fillDrag, 'isActive', 'stop'], [FM.graphEditor, 'isActive', 'stop']].forEach(t => { if (on(t[0], t[1])) run(() => t[0][t[2]]()); });
      if (FM.drawTool && FM.drawTool.active && FM.drawTools) run(() => (FM.drawTool.mode === 'vector' && FM.drawTool.points.length >= 3 ? done('#draw-bar .db-done') : FM.drawTools.stop()));
      run(() => FM.closeAudioReactSheet());
    };
    FM.settleTools = function () {
      FM.endLayerTools();
      run(() => FM.sfx.close());
    };

    (function deselectOnEmptyTap() {
      // #ai-chat (queue 856) belongs here for the same reason as #ai-panel, and MORE so: the whole
      // point of the assistant is that you keep tapping layers on the canvas while it is open, so a
      // tap on the panel itself must not read as an empty-background tap and throw the selection —
      // "this" in the next sentence is that selection.
      const KEEP = '#preview, #select-box, #timeline, #transport, #inspector-panel, #ai-panel, #ai-chat,' +
        ' #ctx-menu, #shortcuts-overlay, #export-overlay, #export-dialog, #canvas-dialog, #add-sheet,' +
        ' #splash,' +   // tap-to-skip on the launch splash must NOT read as an empty-background tap (it deselected the restored layer)
        // #1255 AUD3 (the logger's review, round 3): Audio react and Sound effects in the new look. On a computer each is a panel at the
        // left, too little of the window for the geometry check below, so a press on a blank part of it (the graph, a label, a section's
        // title) cleared the chosen layer; on a phone the pads' sheet is the same. A press there is a press on the panel, never the stage
        ' #ar-sheet, #msx-sheet,' +
        // S71l (#1289): …and the browsers at the left the same: Add Effect's, the audio effects' and Elements'. A press on a blank part of one
        // (a name, the gap between two effects, the ground of the bar that adds the picks) let the layer go, and with it the settings beside it:
        // M6r desk's three columns fell to the browser alone
        ' #fx-browser, #afx-browser, #el-browser,' +
        ' #topbar, #topbar-m, .sb-handle, button, input, select, textarea, label, a, option, [contenteditable],' +
        // full-screen TOOL overlays: the eyedropper's sample tap and the crop/touch-up box drags land on
        // these, and without them here that tap read as "empty background" → deselect → the open colour
        // picker / effect panel vanished mid-pick (the "colour picker closes my menu" bug)
        // #fd-overlay is the fill-drag surface and belongs here for exactly the reason the comment
        // above describes — it was left off when that tool landed, and a verifier measured the same
        // bug returning: a TAP (or any press ending within 6px of its start) anywhere on the comp,
        // INCLUDING on the shape being edited, deselected the layer and closed Colour & Fill. That is
        // strictly worse than before the tool existed, since canvas-edit only ever deselected a
        // stationary tap OFF the layer — and the tool's own hint invites the gesture that breaks it.
        // This listener is on document in the CAPTURE phase, so the overlay's own stopPropagation()
        // cannot reach it; being named here is the only thing that spares a surface.
        ' #ed-overlay, #ed-bar, #crop-overlay, #crop-bar, #touchup-overlay, #touchup-bar, #fd-overlay,' +
        ' #pe-overlay, #pe-bar,' +   // the shape point editor — the fifth tool to be missing from this list
        // Simple's timeline and the line it speaks in (980 Phase 2 review): a tap on the line's text "does nothing" (DESIGN
        // §3.12 rule 2), and pressing the selected clip must not deselect it before its own click. Simple clears the selection
        // itself on a tap of its empty timeline (#sm-inner's click). display:none outside Simple, so Full never matches it.
        // 2.2: Simple's tray and project tools wherever they sit (#sm-bar), and its ⋯ / Sound list (.sm-menu, on body: a tap on
        // its padding between choices deselected the clip). Neither exists or shows outside Simple.
        ' #sm-timeline, #sm-bar, .sm-menu';
      let dx = 0, dy = 0, keepAtDown = false, armed = false;
      document.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) { armed = false; return; }
        // A modal canvas tool is driving: every tap belongs to it, wherever it lands.
        if (FM.toolOwnsCanvas && FM.toolOwnsCanvas()) { armed = false; return; }
        /* THE EFFECTS MENU EATS THE TAP THAT DISMISSES IT (queue 401). Ezra: "Tapping anywhere on the
           screen when you're in the effects menu should close the effects menu but not the layer."
           This has to happen on POINTERDOWN, and the first attempt on pointerup proved why: the timeline
           and the canvas deselect from their OWN handlers, which run long before a document-level
           pointerup — so the menu closed and the layer was gone anyway, which is exactly the half he was
           complaining about. Closing here and stopping the event means the dismissing tap belongs to the
           menu and reaches nothing underneath it.
           The exit goes through the browser's own path so picks are applied rather than binned (queue
           389 — a tap-away is an exit like any other), and `armed = false` stops the pointerup branch
           below from treating the same gesture as a second tap. */
        /* queue 805: A PRESS ON A RESIZE HANDLE IS A DRAG, NEVER A TAP-AWAY. With the band's handle shown
           in every state (queue 804) a press on it while the Effects menu was open landed here first —
           "outside #fx-browser" — so the menu closed and the drag never started: the band could not be
           raised WITH the Effects menu open, which is the one flow #804 was about. */
        if (e.target && e.target.closest && e.target.closest('#am-resizer, #tl-resizer')) { armed = false; keepAtDown = true; return; }
        /* #1289: IN M6r DESK'S THREE COLUMNS THE SETTINGS ARE NOT AWAY. The open effect's settings stand beside the browser (the
           board draws a ruler dragged in them with the browser open), so a press there is the settings' own, never a tap away:
           the browser stays and the press reaches the ruler. Only while body.fxb-desk3 is on (js/fx-browser.js desk3).
           S71f (the review): and so is what the settings open over the page (the effect's More menu, a dialog: all of it outside
           #app), which lost its press to the exit and did nothing; and Undo and Redo, for what he changes in them. */
        if (document.body.classList.contains('fxb-desk3') && e.target && e.target.closest) {
          const t = e.target, up = FM.fxSheetOpen ? FM.fxSheetOpen() : null;
          if (!(up && up.contains(t)) && (t.closest('#inspector-panel, #btn-undo, #btn-redo') || !t.closest('#app'))) { armed = false; keepAtDown = true; return; }
        }
        // queue 810: ASK which browser is open instead of naming one — the audio browser was left out
        // of this exit, so a tap away kept it up over a layer it was no longer editing.
        const fxbOpen = FM.fxSheetOpen ? FM.fxSheetOpen() : null;
        if (fxbOpen && !(e.target && fxbOpen.contains(e.target))) {
          /* queue 538: a tap on the picture stops what plays in the menu, and the menu stays; a second finger beside the first is no tap of its own */
          if (e.isPrimary === false || FM.fxTapPause(e.target)) { armed = false; keepAtDown = true; e.stopPropagation(); return; }
          if (FM.fxSheetExit) FM.fxSheetExit();
          else if (FM.fxBrowser && FM.fxBrowser.close) FM.fxBrowser.close();
          armed = false; keepAtDown = true;
          e.stopPropagation();
          return;                                                                           // …the layer stays selected
        }
        dx = e.clientX; dy = e.clientY; armed = true;
        // Decide NOW, while the target is still attached, whether it's a control / self-managing area.
        // Clicking a clip selects it → that calls timeline.rebuild() which DETACHES the clicked element,
        // so a closest('#timeline') check at pointerup would see a detached node (null) and wrongly
        // deselect. Capturing the decision at pointerdown survives the rebuild.
        keepAtDown = !!(e.target && e.target.closest && e.target.closest(KEEP));
      }, true);
      document.addEventListener('pointerup', (e) => {
        if (!armed) return; armed = false;
        const moved = Math.abs(e.clientX - dx) > 6 || Math.abs(e.clientY - dy) > 6;         // a drag, not a tap
        // The Add sheet behaves like a modal: a tap ANYWHERE outside it closes it and clears the
        // selection, so you never have to find the ✕. At once, with no closing animation (#1328, his words: "if you tap on the
        // screen to close it it does a closing animation … way too slow"). Checked before the KEEP list below, because
        // tapping the canvas or the timeline should dismiss it too — those are exactly the places
        // you tap when you've changed your mind. The FAB is excluded: it already toggles, and
        // closing here as well would cancel out its own tap.
        const sheet = document.getElementById('add-sheet');
        if (!moved && sheet && sheet.classList.contains('open') &&
            !(e.target && e.target.closest && e.target.closest('#add-sheet, #add-fab'))) {
          if (FM.mobile && FM.mobile.closeAddNow) FM.mobile.closeAddNow();
          if (FM.selectLayer) FM.selectLayer(null);
          return;
        }
        if (keepAtDown) return;                                                             // tapped a control / self-managing area
        if (moved) return;
        // The SAME staleness the keyboard guard had, in a second listener. KEEP above is a list of
        // selectors, and full-screen overlays have been added to it one at a time — #export-overlay,
        // #export-dialog, #canvas-dialog, #shortcuts-overlay, #splash are all there, while
        // #home-screen, #fx-browser, #afx-browser, #el-browser, .set-scrim and .ps-overlay never
        // were. Measured on v5.72: a tap on the empty part of the home browser (or the Elements
        // browser) ran FM.selectLayer(null) on the project underneath, so you came back to the editor
        // with your selection gone and nothing to explain it. Asking the geometry instead covers
        // every one of them, and every one added later: you cannot tap the editor's empty background
        // while you cannot see the editor.
        if (FM.overlayOwnsScreen && FM.overlayOwnsScreen()) return;
        if (!FM.scene || (!FM.scene.selectedId && !(FM.scene.selectedIds && FM.scene.selectedIds.length))) return;
        // Clicking anywhere off the inspector CLOSES it — deselect straight back to the Add menu so the
        // panel visibly clears (no matter how deep you were, e.g. the Effects sub-menu). Esc is the
        // gentler step-back (effects → grid → deselect).
        FM.selectLayer(null);
      }, true);
    })();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window.FM);
