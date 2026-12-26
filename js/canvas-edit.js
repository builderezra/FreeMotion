/* FreeMotion — On-canvas direct manipulation ([reference-app]-style).
 * Click a layer to select; drag the body to move, drag a corner handle to scale (uniform,
 * around centre), drag the top knob to rotate. A selection box tracks position/scale/rotation.
 * All edits write to the same scene document the inspector uses, keyframing animated props.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let canvas, wrap, box;
  let drag = null;
  let guideV = null, guideH = null, anchorDot = null;
  let rotKnob = null;   // the rotate knob — placeRotKnob() keeps it where a finger can reach it (queue 690)

  // Snap a value to the nearest target within threshold (canvas centre / edges).
  function snapTo(v, targets, thr) {
    let best = null, bd = thr;
    for (const t of targets) { const d = Math.abs(v - t); if (d <= bd) { bd = d; best = t; } }
    return best == null ? { v: v, hit: false } : { v: best, hit: true, target: best };
  }
  function showGuides(gx, gy) {
    if (!guideV || !guideH) return;
    clearTimeout(_alignHide);   // an M&T auto-hide timer must never blank the guides mid-canvas-drag
    const ds = localScale();
    if (gx == null) { guideV.style.display = 'none'; } else { guideV.style.display = 'block'; guideV.style.left = (gx * ds) + 'px'; }
    if (gy == null) { guideH.style.display = 'none'; } else { guideH.style.display = 'block'; guideH.style.top = (gy * ds) + 'px'; }
  }

  // CSS px per PROJECT px. The preview canvas is no longer 1:1 with the project — it is supersampled
  // when zoomed (sharp vectors) and may hold only the visible crop — so the project-space extent it
  // covers is canvas.width / __fmRS, not canvas.width. Everything downstream works in project units.
  function projSpan() { return (canvas.width / (canvas.__fmRS || 1)) || FM.scene.project.width || 1; }
  let _cvRect = null;   // #768 H4: the preview's on-screen box as dispScale last read it; placeRotKnob keys its memory on it
  /* #1255 S70 A (the logger's check of 2d759f4d, must 1): while the phone sheet's move draws the preview from one box to another
     (js/mobile.js hugDock), its box on screen is the DRAWN one, and a render part way through laid the selection box for it (after a
     move to a shorter page the box rested at its old size and offset). The move hands over the canvas's LAYOUT box for its length, and
     the box is laid by that; the move's own transform draws it riding the picture. No move in flight, a computer, or the look off:
     null, so this is today's reading. */
  function dispScale() {
    const r = (FM._hugSeam && FM._hugSeam.canvasRect && FM._hugSeam.canvasRect()) || canvas.getBoundingClientRect();
    _cvRect = r;
    return r.width / projSpan() || 1;
  }
  // wrap-LOCAL px per project px: the selection box / guides are children of #canvas-wrap, which the
  // viewport CSS-scales — their style.left/width lay out in UNscaled space, so the viewport scale in
  // the bounding rect must be divided back out (using dispScale() raw would double-apply the zoom).
  function localScale() {
    return dispScale() / ((FM.viewport && FM.viewport.scale) || 1);
  }

  // ---- viewport: pan/zoom of the PREVIEW itself ("grab the whole player" when nothing is selected).
  // Pure runtime view state — never written to FM.scene, never in history, never persisted. Reset from
  // the canvas dialog (cv-resetview), the view bar's fit button, Home, and on project switch.
  FM.viewport = {
    x: 0, y: 0, scale: 1,
    apply() {
      const w = wrap || document.getElementById('canvas-wrap');
      if (!w) return;
      w.style.transformOrigin = 'center center';
      w.style.transform = this.isDefault() ? '' : 'translate(' + this.x + 'px,' + this.y + 'px) scale(' + this.scale + ')';
      // counter-scale the selection handles: they're children of the scaled wrap, so at 0.2× zoom a
      // 10px handle (+ its touch pad) shrank to fingertip-impossible; at 8× it covered small layers
      w.style.setProperty('--vz', String(1 / (this.scale || 1)));
      FM.canvasZoom = this.scale;   // keep the legacy zoom readers (vb-zoom +/− steps) in step
      // Zoomed in = the comp covers more device pixels, so re-rasterise the preview at that
      // resolution rather than letting the browser stretch a project-sized bitmap (soft edges).
      if (FM.refreshPreviewScale) FM.refreshPreviewScale();
      /* "FULL", NOT "100%" (queue 362). Ezra: "when it's at 100% make it say 'Full'". Rounded, not exact
         — the scale is a float and a fit can land on 0.99999, which would read as 100% and still print
         the number he asked to be rid of. `cv-zoom` went with it: that id is in no HTML file in the
         repo, so the second line only ever wrote to nothing. */
      const pct = Math.round(this.scale * 100);
      const lbl = document.getElementById('vb-zlabel'); if (lbl) lbl.textContent = pct === 100 ? 'Full' : pct + '%';
      /* #1385 P1: the zoom pair at its limit looks dimmed and says so; every zoom comes through here, the buttons, a pinch, the
         wheel and a reset alike. Zoom in stops at 800 % on every path. Zoom out's real floor is 25 %, the bottom of its ladder
         (FM.setCanvasZoom): it has nothing left to do there, nor below it, where only a pinch or the wheel goes (down to 20 %), and
         a press there stays put (FM.zoomCanvasStep) */
      [['vb-zoomin', this.scale >= 8 - 1e-3], ['vb-zoomout', this.scale <= 0.25 + 1e-3]].forEach(function (z) {
        const b = document.getElementById(z[0]);
        if (!b) return;
        b.classList.toggle('dim', z[1]);
        if (z[1]) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      });
      update();
      /* The `fm-viewport` event overlays listen for (queue 790) is NOT fired here: refreshPreviewScale re-crops the canvas
         120ms later, and an overlay placed now would cover the OLD box. It fires in app.js after resizeCanvas(). */
    },
    reset() { this.x = 0; this.y = 0; this.scale = 1; this.apply(); },
    isDefault() { return !this.x && !this.y && Math.abs(this.scale - 1) < 1e-3; },
  };

  /* ⚠️ ONE PLACE THAT KNOWS AN OVERLAY LIVES INSIDE THE ZOOMED WRAP (queue 561).
   * Every on-canvas overlay (#pe-overlay, #mask-overlay, #crop-overlay, #draw-overlay) is a CHILD of
   * `#canvas-wrap`, which is the element `FM.viewport.apply()` transforms. So an overlay's CSS box is in
   * the WRAPPER's coordinates while `getBoundingClientRect()` answers in SCREEN coordinates, and feeding
   * one into the other applies the zoom a second time.
   * THIS IS THE THIRD TIME THAT BUG HAS BEEN WRITTEN. v8.00 fixed it in the drawing overlay (queue
   * 165.3, "measured at 2x: overlay 984x1501 against a 492x751 canvas, exactly double"), and queue 561
   * found it again in the point editor AND the mask editor, with identical numbers:
   *     1x  ratio 1.00  offset 0,0      2x  ratio 2.00  offset 0,89      4x  ratio 4.00  offset 720,1200
   * Three copies of a rule is how it comes back a fourth time, so it lives here now.
   * Returns the canvas's SCREEN rect, because that is what callers already use for the backing store and
   * for `dispScale()` — the backing store stays at screen resolution (sharp when zoomed), and a CSS box
   * of `r.width / k` renders back to exactly `r.width` on screen, so one unit inside the overlay is
   * still one SCREEN css pixel. `k` is read off the WRAPPER's own rendered-vs-layout width rather than
   * `FM.viewport.scale`, so it cannot drift from a second source of truth. */
  FM.placeOverlayOnCanvas = function (overlay, cv) {
    /* #1255 S70 A (the logger's check of 2d8f15d0): the hand-over dispScale takes above, for every overlay laid over the preview (the
       motion path, the crop, the mask and point editors, the tracker's box). Part way through the phone sheet's move the preview's box
       on screen is the DRAWN one, and an overlay laid by it was moved a second time by the move's own transform on #canvas-wrap's
       children; it is laid by the canvas's LAYOUT box instead, so the move draws it riding the picture. No move in flight, a
       computer, or the look off: null, so this is today's reading. */
    const lay = cv && cv.id === 'preview' && FM._hugSeam && FM._hugSeam.canvasRect ? FM._hugSeam.canvasRect() : null;
    const r = lay || cv.getBoundingClientRect();
    const w = overlay.parentElement;
    if (!w) return r;
    const wr = w.getBoundingClientRect();
    let k = (w.offsetWidth && wr.width) ? (wr.width / w.offsetWidth) : 1;
    if (!(k > 0) || !isFinite(k)) k = 1;
    overlay.style.left = ((r.left - wr.left) / k) + 'px';
    overlay.style.top = ((r.top - wr.top) / k) + 'px';
    overlay.style.width = (r.width / k) + 'px';
    overlay.style.height = (r.height / k) + 'px';
    return r;
  };

  /* PROJECT → OVERLAY PIXELS — THE INVERSE OF eventToProject, AND THE HALF THAT WAS MISSING (queue 561,
   * re-opened 2 Sep). Ezra: "The lines when editing points … STILLLLLLL … don't line up with the actual
   * object when you zoom in the canvas". Above 1.35x the preview canvas is a CROP of the comp (app.js
   * previewCrop): its pixel (0,0) is project (__fmOX, __fmOY), not (0,0). eventToProject below has always
   * ADDED that origin back when reading a touch — so taps landed on the right point — but every overlay
   * DREW its points as `project × dispScale` from origin 0, so the drawing was displaced by the crop origin
   * whenever the zoom made a crop, i.e. exactly when he was zoomed and panned. v12.77 fixed the overlay's
   * BOX (placeOverlayOnCanvas) and missed its CONTENTS. Measured 2 Sep at 200% with a pan: crop origin
   * (331, 652), the point box drawn 105×206 screen px away from the shape, no ink where the corner was.
   * One function, so it cannot be written a third way. */
  FM.projectToOverlay = function (cv, x, y) {
    const c = cv || canvas;
    const ds = FM.previewDispScale ? FM.previewDispScale() : 1;
    return { x: (x - (c.__fmOX || 0)) * ds, y: (y - (c.__fmOY || 0)) * ds };
  };

  /* WHERE IN THE FRAME the pointer is — the picture as it comes out of the camera. */
  function eventToFrame(e) {
    const r = canvas.getBoundingClientRect();
    const sc = canvas.__fmRS || 1;
    // fraction across the canvas -> project units it spans -> plus the crop origin, so this stays
    // true whether the canvas holds the whole comp at 1:1, a supersampled comp, or a zoomed crop.
    return {
      x: (canvas.__fmOX || 0) + ((e.clientX - r.left) / r.width) * (canvas.width / sc),
      y: (canvas.__fmOY || 0) + ((e.clientY - r.top) / r.height) * (canvas.height / sc),
    };
  }
  /* …and WHERE AMONG THE LAYERS that is: back through the camera (queue 690, third hunt). Layers are placed in
     the plate the camera films, so a tap has to be un-zoomed, un-turned and un-panned before it can be tested
     against one or moved as one — see FM.cameraView in compositor.js. With the camera zoomed to 200% the
     editor looked for the layer where it would be without the camera, so a tap ON it deselected it and a drag
     moved it at twice the finger's speed. No camera on at the playhead: the same point as eventToFrame. */
  function frameToScene(p) {
    const v = FM.cameraView ? FM.cameraView(FM.scene, FM.time) : null;
    return v ? FM.frameToScene(p.x, p.y, v) : p;
  }
  function eventToProject(e) { return frameToScene(eventToFrame(e)); }

  // Use the canonical size (handles text / shape / null / media) so shapes get a correct,
  // correctly-sized selection box and hit region instead of a fixed 100×100.
  function layerSize(layer) {
    if (FM.layerSize) return FM.layerSize(layer);
    const m = FM.media.get(layer.id);
    return { w: m ? m.width : 100, h: m ? m.height : 100 };
  }

  /* TEXT ALIGNMENT MOVES THE GLYPHS, AND ONLY THE COMPOSITOR KNEW IT (#686).
   * drawLayer translates by (0.5 - anchorX)*w and then draws with ctx.textAlign, so relative to the
   * anchor the letters span [-w/2, +w/2] on 'center' but [0, +w] on 'left' and [-w, 0] on 'right'.
   * The selection box, its five handles and the tap region all assumed 'center' unconditionally, so
   * on a left- or right-aligned text layer the outline sat HALF A TEXT-WIDTH away from the text it
   * was outlining — and, worse than looking wrong, the tap target went with it: you pressed the
   * letters and selected whatever was behind them. Only text has an align, so everything else is 0.
   * bughunt4 #10: the rule lives in compositor.js now (FM.textAlignShift), because a group's box has to give each member the
   * same span this box gives it alone; one rule, read by both, so the two cannot drift apart. */
  function alignShift(layer, w) {
    return FM.textAlignShift(layer, w);
  }
  /* #1384 (10), #1385 (10), #1387 (21): A CURVED TEXT is boxed, and tapped, round its letters where the curve puts them
     (FM.curvedTextBox: { w, h, ax, ay } from the layout the letters are drawn from), not as the straight line it would be. null for every
     other layer, and the box and the tap then read the layer's size and anchor exactly as before. The curve hangs to one side of the
     layer's x / y, so a flipped text's box goes to the other side with it. */
  function curvedBox(layer, t) {
    const c = FM.curvedTextBox ? FM.curvedTextBox(layer, t, FM.scene) : null;
    return c && { w: c.w, h: c.h, ax: layer.flipH ? 1 - c.ax : c.ax, ay: layer.flipV ? 1 - c.ay : c.ay };
  }

  /* Accumulated PARENT transform of a layer: where its parent space sits in the plate. Without this, a parented layer's hit
     region / selection box / drag mapping all sat at its raw local coords — detached from where the compositor drew it.
     ═══ bughunt4 #1b — IT IS THE RENDERER'S OWN MATRIX NOW, NOT A WALK THAT COPIES IT ═══════════════════════════════════════
     This used to walk the chain itself as world = T + R(rot)·s·(parent-local): each parent's x, y, turn and uniform scale, and
     (queue 832) a group's pivot sandwich, taught to it separately after #630 taught the renderer. bughunt4 #1 then made the
     renderer apply a group's (and a Controller's) Flip, unlinked Width / Height, Skew, Depth and each ancestor's own link mode
     too, and this copy learned none of it. So under a flipped group the box, the five handles and the tap region sat where the
     member is NOT drawn (a tap on it deselected it), a drag to the right moved it LEFT, and the rotate knob turned it against
     the finger. The third time this walk drifted from the renderer is the last: it reads FM.parentChainMatrix
     (compositor.js), which runs applyParentChain itself, so the two cannot disagree.
       x, y        where the parent space's origin lands (e, f)
       a, b, c, d  its linear part — the whole of it: a flip makes det < 0, a stretch or a skew makes it no similarity
       det, sim    its determinant; sim = a turn and a positive uniform scale only, exactly the old walk's world
       rot, s      the turn (radians; the chain's own unwrapped sum, unless the matrix says it is half a turn more, which
                   is what a double flip is) and the scale (the similarity's; the area's root otherwise) — only meaningful
                   as such when sim, and every caller below that needs more than a similarity reads a..d instead.
     No parent, or no matrix to be had: the identity, which is where an unparented layer already lives. */
  function parentXform(layer, t) {
    const out = { x: 0, y: 0, rot: 0, s: 1, a: 1, b: 0, c: 0, d: 1, det: 1, sim: true };
    if (!layer.parent) return out;
    const M = FM.parentChainMatrix ? FM.parentChainMatrix(layer, t, FM.scene) : null;
    if (!M) return out;
    const a = M.a, b = M.b, c = M.c, d = M.d, det = a * d - b * c;
    const sx = Math.hypot(a, b), eps = 1e-9 * Math.max(1, sx, Math.hypot(c, d));
    const sim = det > 0 && Math.abs(a - d) <= eps && Math.abs(b + c) <= eps;
    let rot = M.rot;
    const dr = Math.atan2(b, a) - rot, wr = dr - 2 * Math.PI * Math.round(dr / (2 * Math.PI));
    if (Math.abs(wr) > 1e-9) rot += wr;
    return { x: M.e, y: M.f, rot: rot, s: sim ? sx : Math.sqrt(Math.abs(det)), a: a, b: b, c: c, d: d, det: det, sim: sim };
  }
  // A point in the parent space → the plate, through parentXform's whole matrix (bughunt4 #1b).
  function parentApply(pt, x, y) { return { x: pt.x + pt.a * x + pt.c * y, y: pt.y + pt.b * x + pt.d * y }; }
  /* A plate-space DISTANCE (a finger's delta, a handle's arm) → the parent space: the inverse of the linear part only, no
     translation, so a drag under a horizontally flipped group runs the member's x the other way and it follows the finger.
     null when the parent squashes everything onto a line (the matrix has no inverse): each caller falls back. */
  function parentUnapply(pt, dx, dy) {
    if (!(Math.abs(pt.det) > 1e-12)) return null;
    return { x: (pt.d * dx - pt.c * dy) / pt.det, y: (-pt.b * dx + pt.a * dy) / pt.det };
  }
  /* A handle's arm, from the centre the gesture turns or scales about to the finger, back in the parent's space (bughunt4 #1b;
     see startHandle). No parent, or one with no inverse: the arm as it is on screen, as before. */
  function handleArm(pw, p, cx, cy) {
    const dx = p.x - cx, dy = p.y - cy;
    return (pw && parentUnapply(pw, dx, dy)) || { x: dx, y: dy };
  }
  function worldToParentLocal(pt, px, py) {   // invert parentXform for a point
    // a parent with no inverse draws its children as a line: nothing in it can be tapped (NaN fails every comparison)
    return parentUnapply(pt, px - pt.x, py - pt.y) || { x: NaN, y: NaN };
  }

  function hitTest(layer, px, py, t) {
    const tr = layer.transform;
    if (layer.parent) { const q = worldToParentLocal(parentXform(layer, t), px, py); px = q.x; py = q.y; }
    const cx = FM.evalProp(tr.x, t), cy = FM.evalProp(tr.y, t);
    const sc = FM.evalProp(tr.scale, t) || 1e-6;
    // Invert the compositor's full transform (translate → rotate → non-uniform scale → skew) so a
    // click on a stretched / skewed layer hits its REAL footprint, not the uniform-scale box. (#11,#13)
    const scX = (sc * (tr.scaleX != null ? FM.evalProp(tr.scaleX, t) : 1)) || 1e-6;
    const scY = (sc * (tr.scaleY != null ? FM.evalProp(tr.scaleY, t) : 1)) || 1e-6;
    const tanX = Math.tan((tr.skewX != null ? FM.evalProp(tr.skewX, t) : 0) * Math.PI / 180);
    const tanY = Math.tan((tr.skewY != null ? FM.evalProp(tr.skewY, t) : 0) * Math.PI / 180);
    const rot = -FM.evalProp(tr.rotation, t) * Math.PI / 180;
    const dx = px - cx, dy = py - cy;
    // un-rotate, then un-scale → this is Skew·local
    const sx = (dx * Math.cos(rot) - dy * Math.sin(rot)) / scX;
    const sy = (dx * Math.sin(rot) + dy * Math.cos(rot)) / scY;
    // un-skew: invert [[1,tanX],[tanY,1]]
    const det = (1 - tanX * tanY) || 1e-6;
    const rx = (sx - tanX * sy) / det;
    const ry = (sy - tanY * sx) / det;
    const cb = curvedBox(layer, t);   // #1384 (10)
    const s = cb || layerSize(layer);
    const ax = cb ? cb.ax : (typeof tr.anchorX === 'number') ? tr.anchorX : 0.5;
    const ay = cb ? cb.ay : (typeof tr.anchorY === 'number') ? tr.anchorY : 0.5;
    const shx = cb ? 0 : alignShift(layer, s.w);
    return rx >= -s.w * ax + shx && rx <= s.w * (1 - ax) + shx && ry >= -s.h * ay && ry <= s.h * (1 - ay);
  }

  function topHit(px, py) {
    const t = FM.time;
    for (let i = 0; i < FM.scene.layers.length; i++) {
      const l = FM.scene.layers[i];
      if (l.type === 'camera' || l.type === 'adjustment') continue;   // non-visual — select via the layer list
      /* #1243 S12: Simple's Look layer is a full-frame shape over every clip (Backdrop Clone + its grade): a grade, not a thing to tap, as an
         adjustment layer is. Taken, every tap on the picture picked it and never the clip under it. Only a layer carrying `sm.look` (Simple
         makes it; Full never does), so Full's taps on every other project are exactly today's. */
      if (l.sm && l.sm.look === true) continue;
      if (l.type === 'group') {
        if (FM.groupContext === l.id) continue;   // inside Edit Group, taps pick MEMBERS, not the open group
        if (l.visible && !l.locked && FM.groupBounds) {
          const gb = FM.groupBounds(l, FM.scene, t);
          if (gb && px >= gb.x - gb.w / 2 && px <= gb.x + gb.w / 2 && py >= gb.y - gb.h / 2 && py <= gb.y + gb.h / 2) return l;
        }
        continue;   // a group acts as ONE object on canvas; its members sit below it in z-order
      }
      if (l.visible && !l.locked && FM.isLayerVisibleAt(l, t) && hitTest(l, px, py, t)) return l;
    }
    return null;
  }

  // Does the tap point hit the SELECTED layer (its member bounds if it's a group)? Used only for
  // tap-off-to-deselect — never for picking a different layer.
  function hitSelected(l, px, py) {
    const t = FM.time;
    if (l.type === 'group') {
      if (!FM.groupBounds) return false;
      const gb = FM.groupBounds(l, FM.scene, t);
      return !!gb && px >= gb.x - gb.w / 2 && px <= gb.x + gb.w / 2 && py >= gb.y - gb.h / 2 && py <= gb.y + gb.h / 2;
    }
    if (!l.visible || !FM.isLayerVisibleAt(l, t)) return false;   // not on screen right now → a tap can't be "on" it
    return hitTest(l, px, py, t);
  }

  // ---- drag start ----
  // Two-finger pinch state (phones): pointer cache on #preview, same pattern as the timeline's pinch.
  const vpPtrs = new Map();
  /* Suite seam (queue 857): how many touch pointers the canvas currently thinks are down. A test whose
     drag silently became "the second finger" reads as the bug it was written for, and this is what tells
     the two apart in the failure message. */
  FM._vpPointerCount = () => vpPtrs.size;
  /* …and the way to PUT THEM DOWN, which the timeline has had as _abortGestures for the same reason:
     "one leak poisons every gesture test after it". A test that presses without lifting (queue 538's
     canvas tap does it deliberately — what it measures happens on the press) leaves a finger here for
     the rest of the run, and from then on the first finger of any later two-finger test is read as that
     stale pinch's SECOND finger while its own second is refused as a third. The pinch then silently
     never starts, and the test reports the feature as broken. Counting them was never enough. */
  FM._resetVpPointers = function () { vpPtrs.clear(); vpPinch = null; drag = null; };
  let vpPinch = null;
  /* AU24-1: is a finger dragging a layer, or pinching it, on the canvas right now? The editor switch (js/editor-mode.js busyReason)
     asks this and refuses with a shake while it is true (DESIGN §6.1: "a timeline or canvas drag live"); it read FM.canvasGestureLive,
     which nothing defined, so a second finger could swap the whole editor out from under a drag. Read-only: it changes no Full behaviour. */
  FM.canvasGestureLive = function () { return !!(drag || vpPinch); };
  function finishDrag() {   // commit an in-flight drag (second finger landed / pointer lost)
    if (!drag) return;
    const d = drag; drag = null;
    showGuides(null, null);
    if (!d.moved || d.mode === 'viewpan') return;   // viewport pan is view-only — never in history
    if (FM.inspector) FM.inspector.refresh();
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();
  }

  // Screen position of the wrap's transform-origin ('center center') with NO transform applied:
  // current rect centre minus the current translate. Anchor for finger-fixed pinch/wheel zoom math.
  function vpOriginScreen() {
    const w = wrap || document.getElementById('canvas-wrap');
    const r = w.getBoundingClientRect();
    return { x: r.left + r.width / 2 - FM.viewport.x, y: r.top + r.height / 2 - FM.viewport.y };
  }

  function startPinch() {
    const q = [...vpPtrs.values()];
    vpPinch = {
      dist: Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) || 1,
      midX: (q[0].x + q[1].x) / 2, midY: (q[0].y + q[1].y) / 2,
      scale: FM.viewport.scale, x: FM.viewport.x, y: FM.viewport.y,
      u: vpOriginScreen(),   // transform-origin in screen space → keeps the content UNDER the fingers
      // TWIST (Ezra: "when pinching to zoom you should be able to pitch and twist to change the angle
      // as well"). The angle of the line between the two fingers, so its CHANGE is the rotation.
      // vpPtrs is a Map and iterates in insertion order, so q[0]/q[1] mean the same finger here and
      // in every move — swap them and the angle would flip by 180° mid-gesture.
      ang0: Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x),
      angLast: Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x), turn: 0,   // the running twist, step by step (see the move)
      twisting: false,
    };
    // WITH A LAYER SELECTED the pinch resizes THAT LAYER instead of zooming the view (Ezra: "dragging
    // or pinching on the canvas won't affect the size or position of the canvas but the layer you have
    // selected"). Nothing selected — or a camera, which owns the view by design — keeps the old
    // view-zoom. Snapshot the starting scale once here, exactly as the corner-handle drag does, so
    // every move is an absolute write and the multiplicative shiftTransform converges.
    const sel = FM.selectedLayer(FM.scene);
    if (sel && sel.type !== 'camera' && !sel.locked && !(FM.collab && FM.collab.readOnly && FM.collab.readOnly())) {   // queue 921 S7: a Viewer's pinch zooms the view
      /* ⚠️ queue 914.10: THE CORNER HANDLE'S GUARD, ON THE PINCH TOO (queue 834 u18). The pinch multiplies the
         scale it starts from exactly as the corner drag does, so on a layer scaled to nothing it did the same
         damage: `|| 0.0001` rounded every product to zero, the 0.02 floor caught it, and shiftTransform lifted
         EVERY scale keyframe of a pop-in by 0.02 — nothing moved on screen, the layer never fully vanished
         again, and it was committed (#912 audit). Refused with the handle's own words. The whole pinch is
         dropped rather than turned into a view zoom: with a layer selected he is aiming at the layer, and the
         view jumping instead would read as a second bug. */
      const s0 = FM.evalProp(sel.transform.scale, FM.time);
      if (!(s0 > 0.005)) {
        vpPinch = null;
        // #1386 CH1: the card has been called Position / Scale since #287; the toast names the card he can see.
        if (FM.toast) FM.toast('This layer is scaled to nothing at the playhead. Move to a frame where you can see it, or set Scale in Position / Scale');
        return;
      }
      vpPinch.layer = sel;
      vpPinch.startScale = s0;
      vpPinch.startRot = FM.evalProp(sel.transform.rotation, FM.time) || 0;
      // bughunt4 #1b: under a mirrored parent (a flipped group) a turn of the layer's own shows on screen the other way round,
      // so the twist is applied reversed and the layer turns WITH the fingers
      vpPinch.twistSign = (sel.parent && parentXform(sel, FM.time).det < 0) ? -1 : 1;
      // a group scales about its visible bounds centre, so its members don't fly off-frame —
      // same pivot the corner handle builds in startHandle
      if (sel.type === 'group' && FM.groupBounds) {
        // groupBounds is (layer, scene, t) — passing the id string made group.transform undefined and
        // threw, which left vpPinch live but pivot-less, so a group pinch scaled about the project's
        // top-left and flung it off-frame. It also returns a CENTRE-anchored box, so b.x IS the centre
        // (adding w/2 would land on the right edge) — same convention startHandle already relies on.
        const b = FM.groupBounds(sel, FM.scene, FM.time);
        if (b) vpPinch.pivot = { cx: b.x, cy: b.y,
                                 sandwich: !!(FM.groupPivot && FM.groupPivot(sel, FM.scene, FM.time)),   // queue 831: the renderer pivots for us now
                                 g0x: FM.evalProp(sel.transform.x, FM.time), g0y: FM.evalProp(sel.transform.y, FM.time) };
      }
    }
  }

  /* ═══ A CLICK ON THE CANVAS TAKES THE KEYBOARD BACK (queue 690, sixth hunt) ═══════════════════════════════════════
   * Every press on the canvas and its handles is cancelled (preventDefault) — that is what stops the page selecting text
   * or scrolling under a drag. But cancelling a pointerdown ALSO cancels the browser's own "focus moves to what you
   * clicked", so a box he had just typed into KEPT the keyboard. On PC that meant: type 50 in Opacity, click the layer
   * on the canvas to look at it (as anyone does instead of pressing Enter) — the box said 50 and the layer stayed at
   * 100%, because the box only applies on change, which is on blur. And every key after it went INTO the box: Space
   * typed a space instead of playing, Delete and Backspace ate its digits instead of deleting the layer, the arrows
   * moved its caret, Cmd+Z undid his typing. The layer-name box the same: Space after a canvas click renamed S0 to
   * "S0 ". A click on a timeline clip always moved focus away; the canvas was the one surface that did not.
   * So a press here does what the browser would have done had we not cancelled it: the box lets go, its change fires
   * (the value lands, BEFORE the drag reads the layer), and the editor's shortcuts have the keyboard again.
   * Two things are left alone on purpose:
   *   · the text editor's own field — #857: tapping the canvas while writing is "move the text", not "I'm finished",
   *     and app.js keeps the shortcuts off while it is open anyway;
   *   · touch. The harm needs a physical keyboard, and on a phone letting go of the box drops the on-screen keyboard,
   *     which re-lays the screen under the finger that is starting a drag. A mouse press is the PC case. */
  function releaseTypingFocus(e) {
    if (!e || e.pointerType !== 'mouse') return;
    const a = document.activeElement;
    if (!a || a === document.body || typeof a.blur !== 'function') return;
    const typing = a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable;
    if (!typing && !a.matches('button, [tabindex], a[href]')) return;
    if (a.closest && a.closest('.te-panel, .te-pop')) return;   // the text editor's field keeps the keyboard (#857)
    a.blur();
  }

  function startMove(e) {
    if (e.button !== 0) return;
    releaseTypingFocus(e);   // queue 690: the typed value lands and the keyboard comes back — see releaseTypingFocus
    if (e.pointerType === 'touch') {
      if (vpPtrs.size >= 2 && !vpPtrs.has(e.pointerId)) return;   // a THIRD finger must not join (it froze the pinch and made zoom jump on lift)
      vpPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (vpPtrs.size === 2) {
        // second finger → pinch the VIEWPORT (zoom + pan) and cancel the single-finger drag so the
        // two never fight (a real layer move commits first, so undo still captures it).
        e.preventDefault();
        finishDrag();
        startPinch();
        return;
      }
    }
    if (drag) return;   // a drag from ANOTHER pointer is in flight — a stray finger must not hijack it
    if (FM.playing) FM.pause();   // editing while playing shifted animated layers by their own motion
    const pf = eventToFrame(e), p = frameToScene(pf);   // the frame point, and the layer-space point under it (queue 690)
    const sel = FM.selectedLayer(FM.scene);
    if (sel && sel.type === 'camera') {   // camera selected → dragging anywhere pans the view (grab-the-scene)
      e.preventDefault();
      // FRAME points, not layer-space ones: this drag MOVES the camera, so a point read back through it would
      // chase its own tail — the maths below already un-zooms and un-turns the frame delta itself.
      drag = { mode: 'campan', pointerId: e.pointerId, layer: sel, startP: pf, startF: pf, zoom: FM.evalProp(sel.transform.scale, FM.time) || 1, rot: (FM.evalProp(sel.transform.rotation, FM.time) || 0) * Math.PI / 180, startX: FM.evalProp(sel.transform.x, FM.time), startY: FM.evalProp(sel.transform.y, FM.time) };
      return;
    }
    if (sel) {
      // A layer is selected: the press NEVER re-selects via topHit — wherever the finger lands, a drag
      // moves the SELECTED layer only. A stationary tap resolves on release (onUp): tap OFF the layer
      // deselects; re-tap ON it reopens the phone inspector sheet.
      e.preventDefault();
      // snapshot the align targets at GRAB time: recomputing per move fed the layer's own live-shifting
      // keyframe values back in as targets, so slow drags ratcheted in ~14px steps (self-snap)
      drag = { mode: 'move', pointerId: e.pointerId, layer: sel, startP: p, startF: pf, startX: FM.evalProp(sel.transform.x, FM.time), startY: FM.evalProp(sel.transform.y, FM.time), fromSelected: true,
               tx: FM.alignTargets ? FM.alignTargets(sel, 'x') : [FM.scene.project.width / 2, 0, FM.scene.project.width],
               ty: FM.alignTargets ? FM.alignTargets(sel, 'y') : [FM.scene.project.height / 2, 0, FM.scene.project.height] };
      if (sel.parent) { drag.pxf = parentXform(sel, FM.time); drag.tx = []; drag.ty = []; }   // parented: deltas map through the parent frame; world snap targets don't apply to local coords
      if (sel.type === 'group' && FM.groupBounds) {
        // a group's x/y is an OFFSET, not a position — snap its visible BOUNDS CENTRE to the
        // composition targets instead (offset 0 snapping to "centre 540" was meaningless)
        const gb = FM.groupBounds(sel, FM.scene, FM.time);
        if (gb) {
          drag.boundsOffX = gb.x - drag.startX; drag.boundsOffY = gb.y - drag.startY;
          const P2 = FM.scene.project;
          const kx = (sel.transform.x && sel.transform.x.kf) ? sel.transform.x.kf.map(k => k.v + drag.boundsOffX) : [];
          const ky = (sel.transform.y && sel.transform.y.kf) ? sel.transform.y.kf.map(k => k.v + drag.boundsOffY) : [];
          drag.tx = [P2.width / 2, 0, P2.width].concat(kx);    // kf OFFSETS shifted into bounds-centre space
          drag.ty = [P2.height / 2, 0, P2.height].concat(ky);
        }
      }
      return;
    }
    // NOTHING selected: a tap selects what's under it (resolved on release, so a drag never selects);
    // a DRAG grabs the whole player — pans FM.viewport (view-only; reset via canvas dialog / home).
    e.preventDefault();
    drag = { mode: 'viewpan', pointerId: e.pointerId, startP: p, startF: pf, sx: e.clientX, sy: e.clientY, vx: FM.viewport.x, vy: FM.viewport.y };
  }

  function startHandle(role) {
    return function (e) {
      e.preventDefault(); e.stopPropagation();
      /* ⚠️ queue 834 (u11): ONLY THE PRIMARY BUTTON STARTS A DRAG. A right-click on a corner or the rotate
         knob started one, and the release that would end it never arrives for button 2 — so the layer went
         on following the cursor afterwards, scaling or spinning with every movement until something else
         cleared the drag. The body's own move handler has checked `e.button !== 0` since it was written;
         the handles never did. */
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      releaseTypingFocus(e);   // queue 690: a corner or the rotate knob lets go of a box too — before the layer is read
      if (e.pointerType === 'touch') {
        // register in the pinch pointer cache like body touches — otherwise handle-finger + canvas-finger
        // silently became two independent drags instead of a pinch
        /* #834 clause 18: BEFORE EVERY GUARD BELOW, as startMove does it. `if (drag) return` sat above this, and the first finger on the
           layer has a drag live by the time the second lands, so a second finger on a corner or the knob was never counted: the pinch was
           thrown away and the layer followed the other finger (real fingers at 380, 540,960 to 399,819 with the scale still 1). A locked
           layer or a Viewer's is the same: the view still pinches, and startPinch decides what the pinch moves. */
        if (vpPtrs.size >= 2 && !vpPtrs.has(e.pointerId)) return;
        vpPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (vpPtrs.size === 2) { finishDrag(); startPinch(); return; }
      }
      const layer = FM.selectedLayer(FM.scene);
      if (!layer || layer.locked) return;   // lock means LOCKED — scale/rotate too, not just move
      if (FM.collab && FM.collab.readOnly && FM.collab.readOnly()) return;   // queue 921 S7: a Viewer's handles are a locked layer's
      if (drag) return;                     // another pointer's drag is live — don't overwrite it
      if (FM.playing) FM.pause();   // scale/rotate during playback used a stale centre + drifted keyframes
      const p = eventToProject(e);
      let cx = FM.evalProp(layer.transform.x, FM.time), cy = FM.evalProp(layer.transform.y, FM.time);
      let pivot = null;
      /* Measure the gesture about the layer's WORLD position — and (bughunt4 #1b) measure it IN THE PARENT'S SPACE: every arm
         from that centre to the finger goes back through the parent's linear part (handleArm) before its angle or its length
         is read. Under a turned and uniformly scaled parent that changes nothing (the angle moves by the same amount and the
         ratio of two lengths is the same); under a FLIPPED one it is the difference between the knob turning the layer with
         the finger and against it, because the layer's own clockwise is the screen's anticlockwise there; and under a
         stretched or skewed one the corner and the knob follow the finger in the space the layer's scale and turn act in. */
      const pw = layer.parent ? parentXform(layer, FM.time) : null;
      if (pw) { const q = parentApply(pw, cx, cy); cx = q.x; cy = q.y; }
      if (layer.type === 'group' && FM.groupBounds) {
        // GROUPS: pivot about the visible BOUNDS CENTRE, not the group's transform origin — the
        // origin is (0,0) = the project's top-left corner, so rotating/scaling about it flung the
        // members clear off-frame. Each move compensates x/y so the box turns/scales in place.
        const gb = FM.groupBounds(layer, FM.scene, FM.time);
        if (gb) {
          /* ⚠️ queue 831: THE RENDERER ALREADY PIVOTS, SO DO NOT COMPENSATE ON TOP OF IT. This block was
             written when a group scaled about the project ORIGIN, and it moved x/y each frame to keep the
             box in place. queue 630 then taught the compositor the pivot sandwich — members render at
             G + P + s·(m − P) — so the visible centre is G + P whatever the scale or rotation is, and it
             does not move on its own any more. The old compensation therefore DISPLACED the group by
             (1−k)·P: measured, a 1x→2x drag on members centred at (575,725) wrote x/y = (−575,−725) and
             put the content in the top-left corner, which is the very symptom 630 fixed. With keyframed
             x/y it was worse: shiftTransform moved EVERY position keyframe by that bogus delta, so one
             handle drag rewrote the group's whole animation. `sandwich` records whether the renderer will
             pivot for this group, so if that ever stops being true the old maths comes back with it. */
          pivot = { cx: gb.x, cy: gb.y,
                    sandwich: !!(FM.groupPivot && FM.groupPivot(layer, FM.scene, FM.time)),
                    g0x: FM.evalProp(layer.transform.x, FM.time) || 0,
                    g0y: FM.evalProp(layer.transform.y, FM.time) || 0 };
          cx = gb.x; cy = gb.y;   // finger distance/angle are measured from what the user SEES
        }
      }
      if (role === 'wrap') {
        /* Measured along the layer's WORLD x axis, so the column tracks the finger on a rotated layer
         * — and on a layer inside a GROUP. cx/cy above were already promoted to world coordinates
         * through parentXform; the angle and the scale were not, so the finger distance was measured
         * in world pixels and then divided by the layer's own scale alone. Inside a group at 2x that
         * stored a column twice the width dragged, and inside a rotated group it walked off the axis
         * entirely. Same walk, same numbers — it just was not being asked. (#686)
         * bughunt4 #1b: the finger's arm now comes back into the parent's space first (handleArm), so the axis and the scale
         * here are the layer's OWN — the same answer under a turned, scaled parent (the parent's turn and scale were exactly
         * what was added to them), and the right one under a flipped, stretched or skewed one, which no turn and scale can say. */
        const rad = (FM.evalProp(layer.transform.rotation, FM.time) || 0) * Math.PI / 180;
        const sc0 = ((FM.evalProp(layer.transform.scale, FM.time) || 1) *
                    (layer.transform.scaleX != null ? FM.evalProp(layer.transform.scaleX, FM.time) : 1)) || 1;
        /* WHERE THE BORDER ACTUALLY IS. The old maths halved on the way in and doubled on the way out,
         * which is right only for a centred anchor on centred text. drawLayer puts the column's centre
         * at (0.5 - anchorX)*W from the anchor and then shifts it again by the alignment, so the two
         * borders sit at W*(1 - ax + sgn) and W*(-ax + sgn). Solve for W with the coefficient of the
         * border being dragged. At ax = 0.5 with centred text those are +0.5 and -0.5, i.e. exactly
         * the old x2 — so nothing changes for the common layer, which is the point.
         * A coefficient of ~0 means this border is pinned ON the anchor and cannot size the column
         * (a left-aligned layer's west border): fall back to the opposite border so the drag still
         * does the sensible thing rather than dividing by zero. */
        const east = !!(e.currentTarget && e.currentTarget.classList && e.currentTarget.classList.contains('sb-e'));
        const ax = (typeof layer.transform.anchorX === 'number') ? layer.transform.anchorX : 0.5;
        const sgn = layer.align === 'left' ? 0.5 : layer.align === 'right' ? -0.5 : 0;
        const kE = 1 - ax + sgn, kW = -ax + sgn;
        let k = east ? kE : kW;
        if (Math.abs(k) < 0.08) k = east ? kW : kE;
        if (Math.abs(k) < 0.08) k = 0.5;
        const cur = Number(layer.wrapWidth);
        drag = {
          mode: 'wrap', pointerId: e.pointerId, layer: layer, cx: cx, cy: cy, rad: rad, sc: sc0, k: k, pw: pw
        };
        // The handle already SITS on the border, so the column simply follows the finger — no offset
        // to carry. With no wrap set yet the handle sits at the text's natural width, so the first
        // drag starts from the border you can already see instead of jumping to some default.
        void cur;
      } else if (role === 'scale') {
        /* ⚠️ A LAYER THAT IS SCALED TO NOTHING HERE CANNOT BE RESIZED BY ITS CORNERS (queue 834 u18).
           The drag is PROPORTIONAL — it multiplies the scale you started from — so from 0 there is
           nothing to multiply. What happened instead was worse than nothing: `|| 0.0001` made the base
           a millionth, every product rounded to zero, and the 0.02 floor below caught it — so the box
           never moved however far you dragged, and the 0.02 was still WRITTEN. On a keyframed pop-in
           that is not a local edit: shiftTransform moves EVERY scale keyframe by the difference, so a
           drag that visibly did nothing silently lifted the layer's whole animation off zero and it
           never fully disappeared again.
           So the gesture is refused at the source and says why. The layer is still resizable — at a
           time where it has a size, or through Move & Transform, which sets the value outright rather
           than multiplying it. */
        /* The threshold is 0.005, not the 0.02 floor: at 0.01 a 2x drag already clears the floor and
           the gesture works, so refusing there would take away something that functions. Below 0.005
           the ratio needed is one nobody can reach on a screen — and the box is a pixel wide, so there
           is no handle to aim at either. */
        const s0 = FM.evalProp(layer.transform.scale, FM.time);
        if (!(s0 > 0.005)) {
          // #1386 CH1: named by the card's shown name (Position / Scale), as the pinch's toast above.
          if (FM.toast) FM.toast('This layer is scaled to nothing at the playhead. Move to a frame where you can see it, or set Scale in Position / Scale');
          return;
        }
        const arm = handleArm(pw, p, cx, cy);
        drag = { mode: 'scale', pointerId: e.pointerId, layer: layer, cx: cx, cy: cy, pivot: pivot, pw: pw, startScale: s0, startDist: Math.hypot(arm.x, arm.y) || 1 };
      } else {
        const arm = handleArm(pw, p, cx, cy);
        drag = { mode: 'rotate', pointerId: e.pointerId, layer: layer, cx: cx, cy: cy, pivot: pivot, pw: pw, startRot: FM.evalProp(layer.transform.rotation, FM.time), startAngle: Math.atan2(arm.y, arm.x), angleDelta: 0 };
      }
    };
  }

  // ---- drag move / end ----
  function onMove(e) {
    /* AU25: THE BUTTON CAME UP AND WE NEVER HEARD (same shape as queue 511 / 541 in app.js and timeline.js). A mouse release lost to an
       OS window switch or a right-click mid-drag delivers no pointerup and no pointercancel, so `drag` stayed live: the layer then
       followed the mouse with no button held, and the Simple / Full switch (FM.canvasGestureLive) shook "drag" on every tap. Only a
       MOUSE can prove it (buttons === 0 mid-drag is impossible for one); a touch reports 1 until it lifts, so no real finger is cut short. */
    if (e.pointerType === 'mouse' && e.buttons === 0 && drag && drag.pointerId === e.pointerId) { finishDrag(); return; }
    if (e.pointerType === 'touch' && vpPtrs.has(e.pointerId)) {
      vpPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (vpPinch && vpPtrs.size === 2) {
        if (e.cancelable) e.preventDefault();
        const q = [...vpPtrs.values()];
        const d = Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y);
        const s1 = Math.max(0.2, Math.min(8, vpPinch.scale * (d / vpPinch.dist)));   // #1385 P1: a pinch still reaches 20 % (his words ask for no new floor)
        // FINGER-ANCHORED zoom: keep the scene point that was under the finger midpoint UNDER the
        // midpoint (zooming about the canvas centre made content slide out from under the fingers).
        // screen(Q) = u + t + s·(Q − u)  ⇒  t' = mid − u − (s'/s0)·(mid0 − u − t0)
        if (vpPinch.layer) {
          // LAYER pinch: the finger separation ratio drives the layer's own scale. The view is left
          // completely alone, which also means none of the preview re-rasterising fires.
          const L = vpPinch.layer;
          const ratio = d / vpPinch.dist;
          const sc = Math.max(0.02, Math.round(vpPinch.startScale * ratio * 1000) / 1000);
          if (vpPinch.pivot && !vpPinch.pivot.sandwich) {   // queue 831: only when the renderer is NOT pivoting — see startHandle
            const k = sc / vpPinch.startScale, P = vpPinch.pivot;
            FM.shiftTransform(L, 'x', Math.round(P.cx + (P.g0x - P.cx) * k), FM.time);
            FM.shiftTransform(L, 'y', Math.round(P.cy + (P.g0y - P.cy) * k), FM.time);
          }
          FM.shiftTransform(L, 'scale', sc, FM.time);
          // …and the twist. Fingers always rotate a little while they pinch, so without a dead zone
          // every resize would also skew the layer a few degrees. Past 7° the twist LATCHES and the
          // threshold is subtracted from then on, so the angle starts moving from zero rather than
          // jumping by 7 the moment it engages.
          /* ⚠️ THE TURN IS ADDED UP MOVE BY MOVE, not read from the start angle (its h1048 refuter, 28 Oct): the angle since the
             pinch began was wrapped into ±180°, so a twist carried past half a turn flipped to −180 and the layer jumped by 360 under
             his fingers — the rotate handle's #1063 in the pinch. Each move's own step is small, so wrapping THAT is safe, and the
             running total can go past a full turn. A step that is not a number (a degenerate touch) is ignored, not summed. */
          const ang = Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x);
          const step = ((((ang - vpPinch.angLast) * 180 / Math.PI) + 180) % 360 + 360) % 360 - 180;
          if (isFinite(step)) { vpPinch.turn += step; vpPinch.angLast = ang; }
          let dDeg = vpPinch.turn;
          const DEAD = 7;
          if (!vpPinch.twisting && Math.abs(dDeg) > DEAD) vpPinch.twisting = true;
          if (vpPinch.twisting) {
            const eff = (dDeg - Math.sign(dDeg) * DEAD) * (vpPinch.twistSign || 1);
            FM.shiftTransform(L, 'rotation', Math.round((vpPinch.startRot + eff) * 10) / 10, FM.time);
          }
          vpPinch.moved = true;
          FM.requestRender();
          if (FM.canvasEdit) FM.canvasEdit.update();
          return;
        }
        const midX = (q[0].x + q[1].x) / 2, midY = (q[0].y + q[1].y) / 2, u = vpPinch.u;
        FM.viewport.scale = s1;
        FM.viewport.x = midX - u.x - (s1 / vpPinch.scale) * (vpPinch.midX - u.x - vpPinch.x);
        FM.viewport.y = midY - u.y - (s1 / vpPinch.scale) * (vpPinch.midY - u.y - vpPinch.y);
        FM.viewport.apply();
        return;
      }
    }
    if (!drag) return;
    if (drag.pointerId != null && e.pointerId != null && e.pointerId !== drag.pointerId) return;   // only the OWNING pointer drives a drag
    if (drag.mode === 'viewpan') {   // grab the whole player: screen-px pan (translate sits before scale)
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved) { if (Math.hypot(dx, dy) < 4) return; drag.moved = true; }
      FM.viewport.x = drag.vx + dx; FM.viewport.y = drag.vy + dy;
      FM.viewport.apply();
      return;
    }
    if ((drag.mode === 'move' || drag.mode === 'campan') && drag.layer.locked) {   // locked layer: press may tap-deselect, never move
      /* #1388 (8), his words: "drag fails with no message". Far enough to be a drag, it says why, once, and its lift is not a tap */
      if (!drag.told) {
        const q = eventToFrame(e), ds = dispScale();
        if (Math.hypot((q.x - drag.startF.x) * ds, (q.y - drag.startF.y) * ds) >= 4 && FM.lockedNo) drag.told = FM.lockedNo(drag.layer);
      }
      return;
    }
    /* queue 921 S7 (§16.3): a Viewer's or Commenter's press is a LOCKED press — it may still tap-deselect,
       and the view still pans and pinches, but nothing on the canvas moves. After the selection handling
       on purpose (the tap still resolves in onUp). A courtesy: the host refuses the edit anyway. */
    if (drag.mode !== 'viewpan' && FM.collab && FM.collab.readOnly && FM.collab.readOnly()) return;
    const pf = eventToFrame(e), p = frameToScene(pf);   // queue 690: layer edits read the layer-space point
    const L = drag.layer;
    if (!drag.moved) {
      // ignore sub-threshold jitter so a tap isn't treated as a move (no no-op undo spam).
      // move/campan have startP; scale/rotate (handle grabs) don't and are always intentional.
      // Measured in the FRAME (what is on screen), so a zoomed camera does not change how far a tap may wobble.
      if (drag.startF) {
        const ds = dispScale(), dpx = Math.hypot((pf.x - drag.startF.x) * ds, (pf.y - drag.startF.y) * ds);
        if (dpx < 4) return;
      }
      drag.moved = true;
    }
    if (drag.mode === 'campan') {   // pan the camera so the grabbed scene point follows the cursor
      const p = pf;   // frame points throughout — see startMove
      // UN-ROTATE the finger delta, not just un-zoom it. The composite applies ctx.rotate(rot) to the
      // whole scene, so a screen-space drag has to come back through the camera's inverse rotation
      // before it can be written as camera x/y. Without it the scene moved off by exactly the camera
      // angle: measured with a 281px rightward drag, rot=0 gave (+281, 0) correctly, rot=45 gave
      // (+198, +198), rot=90 sent the scene straight DOWN, and rot=180 sent it BACKWARDS. The
      // parented-layer branch a few lines below already does this correctly; the camera never did.
      let fx = (p.x - drag.startP.x) / drag.zoom, fy = (p.y - drag.startP.y) / drag.zoom;
      if (drag.rot) {
        const c = Math.cos(-drag.rot), si = Math.sin(-drag.rot);
        const rx = fx * c - fy * si, ry = fx * si + fy * c;
        fx = rx; fy = ry;
      }
      const nx = drag.startX - fx;
      const ny = drag.startY - fy;
      FM.shiftTransform(L, 'x', Math.round(nx), FM.time);
      FM.shiftTransform(L, 'y', Math.round(ny), FM.time);
      FM.requestRender(); update(); return;
    }
    if (drag.mode === 'move') {
      let ddx = p.x - drag.startP.x, ddy = p.y - drag.startP.y;
      if (drag.pxf) {
        /* Parented layer: a world-space finger delta lands in the PARENT's frame.
           bughunt4 #1b: through the inverse of the parent's WHOLE linear part (parentUnapply), not just its turn and scale —
           under a flipped group a drag to the right must run the member's x the other way for it to go right on screen, and
           under a stretched or skewed one the member must cover the finger's distance in the frame, not in its own space.
           A parent with no inverse (squashed flat) keeps the raw delta, as an unparented layer would. */
        const q = parentUnapply(drag.pxf, ddx, ddy);
        if (q) { ddx = q.x; ddy = q.y; }
      }
      let nx = drag.startX + ddx;
      let ny = drag.startY + ddy;
      const thr = 14 / dispScale();
      // snap to centre / edges AND this layer's keyframe positions — from the GRAB-time snapshot
      // (live targets tracked the drag itself and ratcheted it in ~14px steps). Groups snap their
      // visible bounds centre (offX/offY translate between the offset and what the user sees).
      // NO SNAPPING ON THE CANVAS (Ezra: "the canvas has snapping when you touch to drag stuff, while
      // the touch pad thing to move stuff does not, it should be the other way around"). A finger drag
      // is the coarse gesture — it should go exactly where you put it. The snap targets this used to
      // apply (centre, edges, and this layer's own earlier keyframe positions) have moved to the Move &
      // Transform trackpad, which is the precision control. drag.tx/ty are still snapshotted at grab
      // time because the trackpad reads the same helper.
      showGuides(null, null);
      // shiftTransform (not setTransform): a canvas drag moves the WHOLE animation, never adds a keyframe
      FM.shiftTransform(L, 'x', Math.round(nx), FM.time);
      FM.shiftTransform(L, 'y', Math.round(ny), FM.time);
    } else if (drag.mode === 'wrap') {
      // Project the finger onto the layer's WORLD x axis, undo the layer's world scale so the number
      // stored is in the same project px the renderer measures in, then divide by the coefficient of
      // the border being dragged (worked out at grab time, above — it is 0.5 for the ordinary centred
      // case, which is the old "double it"). Not a keyframable transform — wrapWidth is layout, so it
      // is set directly and committed on pointer-up like any other one-shot edit.
      const arm = handleArm(drag.pw, p, drag.cx, drag.cy);   // bughunt4 #1b: in the parent's space, so rad / sc are the layer's own
      const local = Math.abs(arm.x * Math.cos(drag.rad) + arm.y * Math.sin(drag.rad)) / (Math.abs(drag.sc) || 1);
      L.wrapWidth = Math.max(20, Math.round(local / Math.abs(drag.k || 0.5)));
    } else if (drag.mode === 'scale') {
      const arm = handleArm(drag.pw, p, drag.cx, drag.cy);   // bughunt4 #1b: the arm's length in the parent's space
      const s = Math.max(0.02, Math.round(drag.startScale * (Math.hypot(arm.x, arm.y) / drag.startDist) * 1000) / 1000);
      if (drag.pivot && !drag.pivot.sandwich) {
        // scale about the bounds centre C: members sit at G + s·m, so G' = C + (s/s0)·(G0 − C)
        // (queue 831: only when the RENDERER is not pivoting — see the note where `pivot` is built)
        const k = s / drag.startScale, pv = drag.pivot;
        FM.shiftTransform(L, 'x', Math.round(pv.cx + k * (pv.g0x - pv.cx)), FM.time);
        FM.shiftTransform(L, 'y', Math.round(pv.cy + k * (pv.g0y - pv.cy)), FM.time);
      }
      FM.shiftTransform(L, 'scale', s, FM.time);
    } else if (drag.mode === 'rotate') {
      const arm = handleArm(drag.pw, p, drag.cx, drag.cy);   // bughunt4 #1b: the angle in the parent's space — mirrored under a flip
      const angle = Math.atan2(arm.y, arm.x);
      let step = (angle - drag.startAngle) * 180 / Math.PI;
      while (step > 180) step -= 360;
      while (step <= -180) step += 360;
      /* #1063 fold: a NaN angle (a zero-width canvas mid-drag) must not poison the running total for the rest of the
         drag or be saved on release; skip that one move and carry on from the last good angle. */
      if (isFinite(step)) { drag.angleDelta += step; drag.startAngle = angle; }
      const deg = drag.startRot + drag.angleDelta;
      if (drag.pivot && !drag.pivot.sandwich) {
        // rotate about the bounds centre C: G' = C + R(Δ)·(G0 − C), so the visible box turns in place
        // (queue 831: only when the RENDERER is not pivoting — see the note where `pivot` is built)
        const d = (deg - drag.startRot) * Math.PI / 180, pv = drag.pivot;
        const c = Math.cos(d), si = Math.sin(d), vx = pv.g0x - pv.cx, vy = pv.g0y - pv.cy;
        FM.shiftTransform(L, 'x', Math.round(pv.cx + c * vx - si * vy), FM.time);
        FM.shiftTransform(L, 'y', Math.round(pv.cy + si * vx + c * vy), FM.time);
      }
      FM.shiftTransform(L, 'rotation', Math.round(deg * 10) / 10, FM.time);
    }
    FM.requestRender();
    update();
    // keep the Move & Transform value boxes tracking the canvas drag LIVE (they used to only catch up
    // on release, so a canvas drag looked like it wasn't touching the M&T numbers). (Ezra)
    if (FM.inspector && FM.inspector.syncTransform) FM.inspector.syncTransform();
  }

  function onUp(e) {
    if (e && vpPtrs.has(e.pointerId)) {
      vpPtrs.delete(e.pointerId);
      if (vpPtrs.size < 2) {
        // A view zoom is runtime-only and deliberately uncommitted; a LAYER pinch changed the scene
        // and has to be undoable like any other transform edit.
        if (vpPinch && vpPinch.layer && vpPinch.moved) {
          if (FM.inspector) FM.inspector.refresh();
          if (FM.timeline) FM.timeline.rebuild();
          if (FM.history) FM.history.commit();
        }
        vpPinch = null;
      }
    }
    if (!drag) return;
    if (drag.pointerId != null && e && e.pointerId != null && e.pointerId !== drag.pointerId) return;   // another finger lifting must not end this drag
    const d = drag;
    drag = null;
    showGuides(null, null);
    if (d.told) return;   // a drag of a locked layer: nothing moved, and it was no tap
    if (!d.moved) {
      // stationary tap (≤ threshold) — resolve the selection intent now that we know it wasn't a drag
      if (d.mode === 'viewpan') {
        // Nothing selected → the canvas NEVER selects (Ezra): it's purely the player surface —
        // tap does nothing, drag pans, pinch/wheel zooms. Layers are picked from the timeline.
      } else if (d.mode === 'move' && d.fromSelected) {
        if (hitSelected(d.layer, d.startP.x, d.startP.y)) {
          // Re-tapping the ALREADY-selected layer must still reopen the phone inspector sheet if it
          // was swiped/grab-closed (selection unchanged, so the mobile open() wrapper never fires).
          if (FM.mobile && FM.mobile.isPhone && FM.mobile.isPhone() && FM.mobile.open) FM.mobile.open();
        } else FM.selectLayer(null);   // tap OFF the selected layer → deselect (nothing moved)
      }
      return;   // no undo snapshot — nothing changed
    }
    if (d.mode === 'viewpan') return;   // view-only — never touches the scene or history
    if (FM.inspector) FM.inspector.refresh();  // sync number fields once, after the drag
    if (FM.timeline) FM.timeline.rebuild();
    if (FM.history) FM.history.commit();
  }

  // Scroll to zoom the camera around the cursor (the scene point under the pointer stays put).
  let wheelCommit = null;
  // history.undo/redo call this first: a camera zoom's trailing 400ms commit hadn't landed yet, so a
  // quick Cmd+Z stepped over BOTH the zoom and the previous edit. Flushing commits the zoom first.
  FM.flushPendingCommit = function () {
    if (FM.settleRulers) FM.settleRulers();   // S71f: a ruler of the inspector that still waits to make its step (under the new look only: no other ruler waits)
    if (wheelCommit) { clearTimeout(wheelCommit); wheelCommit = null; if (FM.history) FM.history.commit(); }
  };
  /* Is there one to flush? The switch between the two editors asks (js/editor-mode.js COMMITS): it counts the step in its warning and makes it first */
  FM.hasPendingCommit = function () { return !!wheelCommit || !!(FM.rulersWait && FM.rulersWait()); };
  function onWheel(e) {
    const sel = FM.selectedLayer(FM.scene);
    /* ⚠️ queue 690 (sixth hunt): BY HOW FAR THE WHEEL MOVED, AND NOT AT ALL SIDEWAYS. Both zooms below used a fixed
       step per event and `deltaY < 0 ? in : out` — so a sideways two-finger swipe on his trackpad (deltaY 0) was a
       zoom OUT, twelve events of it took the view to 0.40×, and with the camera selected it zoomed his CAMERA out and
       saved it; and a pinch, which arrives as dozens of tiny events, raced to the limit. FM.wheelZoomFactor
       (js/timeline.js) sizes each step to the event and caps it at the old step, so a mouse notch is unchanged.
       The event is still cancelled when nothing zooms: a sideways swipe the page is given is the Mac's back-swipe. */
    const wf = function (step) { return FM.wheelZoomFactor ? FM.wheelZoomFactor(e, step) : (e.deltaY < 0 ? step : e.deltaY > 0 ? 1 / step : 1); };
    if (!sel) {
      // nothing selected → the wheel zooms the VIEWPORT about the CURSOR (the point under the pointer
      // stays put — same anchored math as the pinch; view-only, no undo)
      e.preventDefault();
      const v = FM.viewport;
      const s0 = v.scale, s1 = Math.max(0.2, Math.min(8, s0 * wf(1.08)));   // #1385 P1: the wheel still reaches 20 % (his words ask for no new floor)
      if (s1 !== s0) {
        const u = vpOriginScreen();
        v.x = e.clientX - u.x - (s1 / s0) * (e.clientX - u.x - v.x);
        v.y = e.clientY - u.y - (s1 / s0) * (e.clientY - u.y - v.y);
        v.scale = s1;
        v.apply();
      }
      return;
    }
    if (sel.type !== 'camera' || sel.locked) return;   // a layer is selected → only the camera steers (an unlocked one), leave the page alone
    e.preventDefault();
    const P = FM.scene.project, cx = P.width / 2, cy = P.height / 2, pc = eventToFrame(e);   // a FRAME point: the sums below are about where it shows
    const zoom = FM.evalProp(sel.transform.scale, FM.time) || 1;
    // rounded HERE rather than only where it is stored, so a step too small to change the saved scale changes
    // nothing at all — not a keyframe written at the playhead and an undo step for the same number (queue 690)
    const nz = Math.round(Math.max(0.1, Math.min(8, zoom * wf(1.1))) * 1000) / 1000;
    if (nz === zoom) return;
    const camX = FM.evalProp(sel.transform.x, FM.time), camY = FM.evalProp(sel.transform.y, FM.time), k = 1 / zoom - 1 / nz;
    FM.setTransform(sel, 'x', Math.round(camX + (pc.x - cx) * k), FM.time);
    FM.setTransform(sel, 'y', Math.round(camY + (pc.y - cy) * k), FM.time);
    FM.setTransform(sel, 'scale', nz, FM.time);
    FM.requestRender(); update();
    if (FM.inspector) FM.inspector.refresh();
    if (wheelCommit) clearTimeout(wheelCommit);
    wheelCommit = setTimeout(() => { if (FM.history) FM.history.commit(); wheelCommit = null; }, 400);   // one undo step per gesture
  }

  // ---- selection box ----
  /* ═══ A SOUND HAS NO PICTURE, SO IT HAS NO BOX (SU1 #17, refers to #980) ═══════════════════════════════════════════
   * Selecting the music in Simple put #select-box on the middle of the frame: an mp3 rides the video path with a 0×0
   * picture, so layerSize() is 0×0 and the box was its own two 1 px borders — a 2 px square at the song's x/y with all
   * four corner dots and the rotate knob on it (hunt/simple-firstuser, 07m-music-full-length.jpg and x3-music-selected-t2.jpg,
   * 2/2). Those five dots take pointer events (styles.css .sb-handle), so a finger on the knob would turn a song nobody can see
   * (startHandle('rotate') writes its rotation) and leave an undo step for it.
   * boxFor knew two layers with nothing to outline — a camera and one off the clock — and outlined every other as a picture.
   * FULL DREW THE SAME, so this is shared code fixed for both editors (DESIGN §0.4): the same 2 px box for a song, and for
   * Extract Audio's twin — a copy of the video at opacity 0 — a full-frame box around a picture no one can see. Live
   * collaboration outlines a friend's selection with boxFor too, and a friend's song is no more a picture.
   * The three ways the app already says "sound only", none new: `audioOnly` (FM.extractAudio in js/app.js; Simple's music
   * picked from a picture video, spine-edit.js planAddMusic), Simple's own `sm.snd` fact (spine-edit.js addRecs — the mp3
   * case, which has no audioOnly), and a media record with no picture (inspector.js isAudioOnly, spine.js audioOnlyOf). A
   * video whose record has not arrived yet, with neither flag, keeps the box it has always had. */
  function soundOnly(layer) {
    if (!layer || layer.type !== 'video') return false;
    if (layer.audioOnly === true || (layer.sm && layer.sm.snd === true)) return true;
    const m = FM.media && FM.media.get ? FM.media.get(layer.id) : null;
    return !!(m && !(m.width > 0 && m.height > 0));
  }
  FM.soundOnly = soundOnly;   // #1380 (1): the layer menu asks the same question (js/app.js), so a sound is offered nothing that is a picture's
  /* ═══ WHERE THE SELECTION BOX GOES — THE GEOMETRY, WITHOUT THE DOM (queue 921 S0) ═════════════════
   * Lifted out of update() below with no change to a single expression. It exists because a second
   * caller is coming and must not be a second COPY: live collaboration draws an outline around the
   * layers other people have selected, and an outline computed a second way is an outline that is
   * subtly wrong on exactly the layers this one took three queue items to get right — parented (#832),
   * grouped (#630), skewed (#9/#12) and text with an alignment (#686).
   * Everything is in WRAP-LOCAL pixels (`#canvas-wrap`'s own layout space, i.e. before the viewport's
   * CSS zoom — see localScale), which is where #select-box and every other overlay child is placed:
   *   cx, cy      the pivot — the point the box rotates about, and where `transform-origin` lands
   *   w, h        the box's size
   *   ax, ay      the anchor as a fraction of w/h, so the top-left is cx − w·ax, cy − h·ay
   *   rot         degrees; skewX / skewY degrees with scaleX / scaleY, which the shear needs
   *   shift       the text-alignment translate, applied LAST in the CSS chain (see below)
   *   curved      the layer is a text drawn on a curve, boxed round its letters (curvedBox above, #1384 (10))
   *   anchorX/Y  where the pivot DOT goes, and hasPivot says whether there is one to show
   * Returns null when there is nothing to outline (no layer, a camera, a sound — see soundOnly above — or not visible at t). */
  function boxFor(layer, t) {
    if (!layer || layer.type === 'camera' || soundOnly(layer) || !FM.isLayerVisibleAt(layer, t)) return null;   // camera pans globally — no box; a sound has no picture (SU1 #17)
    const tr = layer.transform;
    let sc = FM.evalProp(tr.scale, t);
    let cx = FM.evalProp(tr.x, t), cy = FM.evalProp(tr.y, t);
    let rot = FM.evalProp(tr.rotation, t);
    /* WHERE THE ANCHOR DOT GOES, which for a GROUP is not (x,y) (queue 630, clause 2).
     * Ezra: *"I can't find where the anchor even is."* Half of that was that a group had no pivot at
     * all — #630 gave it one — and half is this: the dot was switched off for groups outright, so even
     * once the pivot became real there was still nothing on the canvas to find.
     * A group's children render at `g + P + R·S·(L − P)`, so the pivot itself (L = P) lands at exactly
     * `g + P` — no rotation, no scale, nothing to undo. That is the whole calculation. */
    /* #768 H8: a group's box and its pivot come from ONE walk of its members. FM.groupBounds hands back, as out.pivot, the very
       pivot FM.groupPivot answers (see the note on it in compositor.js), so the dot no longer measures the members on its own
       before the box measures them again. With no box (an empty group) the dot asks FM.groupPivot as before: a stored pivot
       still shows there. */
    const gOut = layer.type === 'group' ? {} : null;
    const gbox = (gOut && FM.groupBounds) ? FM.groupBounds(layer, FM.scene, t, gOut) : null;
    const gpiv = (layer.type === 'group' && FM.groupPivot) ? (gbox ? gOut.pivot : FM.groupPivot(layer, FM.scene, t)) : null;
    let apx = cx + (gpiv ? gpiv.x : 0), apy = cy + (gpiv ? gpiv.y : 0);
    let general = null;   // bughunt4 #1b: a parent that is no turn-and-scale (see below)
    if (layer.parent) {   // parented: the box must sit where the COMPOSITOR draws the layer (world), not at its raw local coords
      const w = parentXform(layer, t);
      const q = parentApply(w, cx, cy), qa = parentApply(w, apx, apy);
      cx = q.x; cy = q.y; apx = qa.x; apy = qa.y;
      if (w.sim || layer.type === 'group') { rot += w.rot * 180 / Math.PI; sc *= w.s; }
      else general = w;
    }
    const cb = curvedBox(layer, t);   // #1384 (10): a curved text is boxed round its letters; null for every other layer
    const s = cb || layerSize(layer), ds = localScale();
    // Match the compositor's effective non-uniform scale + skew so the box and its corner handles hug
    // the rendered layer (was a uniform-scale, skew-less box that drifted off stretched/skewed layers). (#9,#12)
    let scX = sc * (tr.scaleX != null ? FM.evalProp(tr.scaleX, t) : 1);
    let scY = sc * (tr.scaleY != null ? FM.evalProp(tr.scaleY, t) : 1);
    let skX = tr.skewX != null ? FM.evalProp(tr.skewX, t) : 0;
    let skY = tr.skewY != null ? FM.evalProp(tr.skewY, t) : 0;
    let ax = cb ? cb.ax : (typeof tr.anchorX === 'number') ? tr.anchorX : 0.5;
    let ay = cb ? cb.ay : (typeof tr.anchorY === 'number') ? tr.anchorY : 0.5;
    /* ═══ bughunt4 #1b — A MEMBER OF A FLIPPED, STRETCHED OR SKEWED GROUP IS BOXED WHERE IT IS DRAWN ═══════════════════════
     * Under a parent that only turns and scales, the box is the layer's own turn + the parent's, its own scale × the parent's,
     * its own skew — the lines above, unchanged. A flip, an unlinked Width / Height or a skew on a parent (bughunt4 #1 made
     * them reach the members) is none of those: the box is then the parents' linear part times the layer's own R·S·K, and
     * that whole map is written back in the box's own vocabulary — a turn, a width and a height, an X skew — by the QR
     * split M = R(θ)·[[sx, sx·tan k], [0, sy]] (first column → θ and sx; the rest → sx·tan k and sy), which is exactly
     * what update() and the 921 S0 outline rebuild (rotate, then the shear on the scaled box). A map with a mirror in it
     * (det < 0) is split as M·Fx, Fx the x-mirror: the box is the same rectangle reflected about its anchor, so the anchor
     * fraction and the text-alignment shift go to the other side (ax → 1 − ax, shift → −shift) and a pure ⋯ → Flip
     * Horizontally comes out as no turn at all, rotate knob on top. Groups keep their own box (FM.groupBounds), as before. */
    let mirrored = false;
    if (general) {
      const g = general, r = rot * Math.PI / 180, cr = Math.cos(r), sr = Math.sin(r);
      const tX = Math.tan(skX * Math.PI / 180), tY = Math.tan(skY * Math.PI / 180);
      // the layer's own R·S·K …
      const o11 = cr * scX - sr * scY * tY, o12 = cr * scX * tX - sr * scY;
      const o21 = sr * scX + cr * scY * tY, o22 = sr * scX * tX + cr * scY;
      // … under the parents' linear part
      let m11 = g.a * o11 + g.c * o21, m21 = g.b * o11 + g.d * o21;
      const m12 = g.a * o12 + g.c * o22, m22 = g.b * o12 + g.d * o22;
      if (m11 * m22 - m12 * m21 < 0) { mirrored = true; m11 = -m11; m21 = -m21; ax = 1 - ax; }
      const ux = Math.hypot(m11, m21);
      if (ux > 1e-9) {
        rot = Math.atan2(m21, m11) * 180 / Math.PI;
        scX = ux; scY = (m11 * m22 - m12 * m21) / ux;
        skX = Math.atan((m11 * m12 + m21 * m22) / (ux * ux)) * 180 / Math.PI; skY = 0;
      } else {
        // the layer's own x axis squashed to nothing: no shape to split, so the old turn-and-scale box
        if (mirrored) { mirrored = false; ax = 1 - ax; }
        rot += g.rot * 180 / Math.PI; scX *= g.s; scY *= g.s;
      }
    }
    // GROUPS: box hugs the members' world bounds (bounds already include the group's own offset/scale)
    // instead of a meaningless 100px square at the group's 0,0 origin. Centre-anchored by construction.
    let bw = s.w * scX * ds, bh = s.h * scY * ds, bcx = cx, bcy = cy;
    if (layer.type === 'group' && FM.groupBounds) {
      const gb = gbox;   // #768 H8: measured once, above, with the pivot
      if (gb) { bw = gb.w * ds; bh = gb.h * ds; bcx = gb.x; bcy = gb.y; ax = 0.5; ay = 0.5; }
    }
    /* THROUGH THE CAMERA, LAST (queue 690, third hunt). Everything above is where the layer sits among the
       layers; the renderer then films that through the camera — centre + zoom · turn · (point − camera) — so the
       outline, its handles and the anchor dot go through the very same map (FM.cameraView), and the box grows
       with the zoom and turns with the camera. Measured before: at a 200% camera the box was drawn 48 screen px
       off the layer and half its width. The skew term needs nothing: a uniform zoom cancels out of its ratio. */
    const cam = FM.cameraView ? FM.cameraView(FM.scene, t) : null;
    if (cam) {
      const c = FM.sceneToFrame(bcx, bcy, cam), a = FM.sceneToFrame(apx, apy, cam);
      bcx = c.x; bcy = c.y; apx = a.x; apy = a.y;
      bw *= cam.zoom; bh *= cam.zoom;
      rot += cam.rot * 180 / Math.PI;
    }
    return {
      wrapLocal: true,
      cx: bcx * ds, cy: bcy * ds, w: bw, h: bh, ax: ax, ay: ay,
      rot: rot, skewX: skX, skewY: skY, scaleX: scX, scaleY: scY,
      /* bughunt4 #1b: a mirrored box takes the shift to the other side */
      shift: cb ? 0 : (mirrored ? -1 : 1) * alignShift(layer, bw),
      curved: !!cb,
      anchorX: apx * ds, anchorY: apy * ds, hasPivot: !!gpiv,
    };
  }

  function update() {
    if (!box) return;
    const layer = FM.selectedLayer(FM.scene);
    const t = FM.time;
    // grab cursor = "you're holding the player" (nothing selected → viewport pan; camera → scene pan)
    const cur = (!layer || layer.type === 'camera') ? 'grab' : 'default';
    if (canvas && canvas.style.cursor !== cur) canvas.style.cursor = cur;
    const g = boxFor(layer, t);
    if (!g) { box.style.display = 'none'; if (anchorDot) anchorDot.style.display = 'none'; return; }
    box.style.display = 'block';
    // The wrap handles are text-only — on a shape or a video there is no column for them to set.
    // #1384 (10): nor on a text drawn on a curve, which is one line whatever the column: they would sit on its box and do nothing
    box.classList.toggle('sb-has-wrap', layer.type === 'text' && !g.curved);
    if (layer.type === 'text' && box._wraps !== (+layer.wrapWidth > 0)) {   // #1384 (23): a text on one row has no wrapping to turn off
      box._wraps = +layer.wrapWidth > 0;
      box.querySelectorAll('.sb-wrap').forEach(h => { h.title = 'Drag to set where the text wraps' + (box._wraps ? '. Double-click to turn wrapping off' : ''); });
    }
    /* #1388 (8), #1389 (17): a locked layer keeps its outline and has a small lock where its handles would be: they did nothing (startHandle) */
    box.classList.toggle('sb-locked', !!layer.locked);
    box.classList.toggle('sb-small', g.w < 56 || g.h < 56);
    box.style.width = g.w + 'px';
    box.style.height = g.h + 'px';
    // transform.x/y is the ANCHOR point; the compositor draws content at -w*anchorX / -h*anchorY from it
    // and rotates around the anchor. Mirror that here so the box + handles stay glued to the layer once
    // the anchor is moved off-centre (was hardcoded to a centred 0.5/0.5 anchor).
    box.style.left = (g.cx - g.w * g.ax) + 'px';
    box.style.top = (g.cy - g.h * g.ay) + 'px';
    box.style.transformOrigin = (g.w * g.ax) + 'px ' + (g.h * g.ay) + 'px';
    // rotate, then a shear K' = S·K·S⁻¹ applied to the already-scaled box reproduces the compositor's
    // R·S·K exactly — and because K' has a unit diagonal, the handles shear but don't blow up in size.
    let tf = 'rotate(' + g.rot + 'deg)';
    if (g.skewX || g.skewY) {
      const tanX = Math.tan(g.skewX * Math.PI / 180), tanY = Math.tan(g.skewY * Math.PI / 180);
      const sX = g.scaleX || 1e-6, sY = g.scaleY || 1e-6;
      tf += ' matrix(1,' + (sY * tanY / sX) + ',' + (sX * tanX / sY) + ',1,0,0)';
    }
    // LAST in the chain on purpose. CSS applies a transform list right-to-left, so a trailing
    // translate happens FIRST in element space and is then rotated and sheared by everything before
    // it — which is exactly the compositor's order (it translates after R·S·K). Putting the offset on
    // box.style.left instead would slide the box along the SCREEN axis, so it would only look right
    // while the layer was unrotated.
    if (g.shift) tf += ' translate(' + g.shift + 'px,0)';
    box.style.transform = tf;
    /* THE SECTION THAT OWNS THE CANVAS TAKES THE BOX DOWN (queue 205). Move & Transform shows the
     * anchor instead — the thing everything rotates and scales around, and previously invisible
     * unless you happened to be in the anchor sub-mode — and Edit Points already draws its own
     * handles, so the outline on top of them is pure clutter. One rule, asked once, rather than two
     * conditions that drift apart. Applied AFTER the transform above so the box keeps its position
     * for the moment it comes back. */
    const owns = (FM.inspector && FM.inspector.ownsCanvas) ? FM.inspector.ownsCanvas() : null;
    if (owns) box.style.display = 'none';
    // ANCHOR MODE: show the pivot on the canvas (Ezra: "when placing the anchor for movement it should
    // show you where it is on the canvas"). Placing it blind was the whole problem — you nudged a pad,
    // the layer did not move, and the only way to find out where the pivot had landed was to scale the
    // layer and watch which way it went. transform.x/y IS the anchor, so this is the box's own
    // transform-origin in wrap pixels; nothing new to compute and nothing that can disagree with it.
    if (anchorDot) {
      /* Shown for the WHOLE of Move & Transform now, not just its anchor sub-mode (queue 205) — it
       * replaces the outline he asked to hide, so it has to be there the moment the section opens.
       * ⚠️ GROUPS USED TO OPT OUT — "a group has no pivot of its own to show" — and that was true right
       * up until #630 gave it one. A group now shows its dot like anything else, at `g + P`. It opts
       * out only when there is genuinely nothing to point at: an EMPTY group has no members to measure,
       * so `groupPivot` returns null and a dot at (x,y) would be a confident lie about a pivot that
       * does not exist. (queue 630, clause 2) */
      const showA = (FM._mtMode === 'anchor' || owns === 'transform') &&
                    (layer.type !== 'group' || g.hasPivot);
      anchorDot.style.display = showA ? 'block' : 'none';
      if (showA) { anchorDot.style.left = g.anchorX + 'px'; anchorDot.style.top = g.anchorY + 'px'; }
    }
    placeRotKnob(g);
  }

  /* ⚠️ THE ROTATE KNOB HAS TO BE WHERE A FINGER CAN GET IT (queue 690, fourth hunt). It sits 28 px above the box
     (.sb-rot, top: -28px), and #stage clips everything outside it. On the phone a 9:16 project fills the stage from
     the top bar down, so on any layer that reaches the top of the frame — every portrait photo or video he imports
     is fitted to fill it — the knob was drawn at y 38 while the top bar runs to 52: it could not be seen, and his
     finger on it landed on the bar's help button and turned the layer 0 degrees. On a landscape project the same
     layer's knob sits in the letterbox and works, which is why it hid.
     So after the box is placed, the knob is measured against the stage. Where it is on screen it stays exactly as
     it always was. Where it is not, it goes to the box's BOTTOM edge if that is on screen (a title near the top
     keeps the knob off its text), and otherwise INSIDE the box under the top edge (a layer that fills the frame
     has no room above or below it). The bottom spot is the top spot mirrored through the box's centre — the
     same affine box, so that holds rotated and sheared too — which is why it needs no second measurement.
     The rotate drag measures its angle from where the finger went down, so a knob in either spot turns the layer
     the same way. Not re-placed while it is being turned: jumping away from the finger turning it is worse than
     sitting half off the stage for the length of one drag. */
  /* ═══ #768 H4 (the 22 Oct hunt, the refuter's memo variant): THE KNOB IS PLACED AGAIN ONLY WHEN WHAT PLACES IT CHANGED ═══
     placeRotKnob ran on every render with a layer selected: it took both classes off the knob, read three boxes (the stage,
     the knob and the selection box, so a forced layout straight after update() had written the box's six styles), and put
     a class back whenever the knob is off the stage, which is every layer that reaches the top of his 9:16 frame. So a scrub
     under a layer that does not move paid four getBoundingClientRect calls, a forced layout and two class flips per frame
     for an answer that cannot change. The hunt's own fix (work the knob's spot out from the box's geometry) needs the
     screen transform of #canvas-wrap and a stage box that can go stale on a resize, the keyboard or a zoom; the refuter's
     smaller one is this: remember the inputs of the last real measurement and skip it while they are the same.
     The inputs are everything the answer is made from: the box's own numbers (where it is, its size, anchor, turn, skew,
     scale and alignment shift, in wrap pixels: boxFor's `g`, which already carries the preview's scale), the viewport's pan
     and zoom (the wrap's transform, and --vz, the knob's own counter-scale), the window's size, and the preview's on-screen
     box, which dispScale has just read for boxFor anyway (so it costs nothing): the stage moving or resizing moves or
     resizes the preview inside it, and a crop or a re-fit changes it too. Any change measures afresh, exactly as before.
     Only a real measurement is remembered: a knob not laid out (an early return below), a hidden box and a rotate drag
     all forget, so the next frame measures. Where the inputs are unchanged the classes are already the ones this would
     put back, so nothing on screen differs.
     THE STAGE'S OWN SIZE (the coordinator's gap on the first version): the preview's box does not see every stage change.
     A preview bound by its WIDTH (a landscape project on the phone) sits centred in the stage with room above and below,
     so a stage that grows or shrinks EVENLY about it leaves the preview exactly where it was while the stage's top and
     bottom edges, which the knob is judged against, move. So a change of the stage's size forgets the placement too:
     stageResized() below (the one door every stage resizer already calls, queue 284) clears the key, and the
     ResizeObserver in init() now watches #stage itself as well as the preview and its wrap. That is no read per frame:
     the observer is told after layout, and only when the size really changed. */
  let _knobKey = '';
  /* #1255 S70 A (the logger's check of 2d8f15d0): under the new look the stage changes size under an open overlay (the phone sheet's
     hug, page by page; the computer's full-height panel). The overlays laid every frame (the motion path, the mask and point editors)
     follow by themselves; the two laid only when something asks are laid again for the new stage: the crop box, and the tracker's
     pick (through the hook it already listens to, fm-viewport), both in the frame the new stage is drawn in. With the look off: none. */
  function relayOverlays() {
    if (!(FM.newLook && FM.newLook.on && FM.newLook.on())) return;
    if (FM.cropTool && FM.cropTool.isActive && FM.cropTool.isActive() && FM.cropTool.redraw) FM.cropTool.redraw();
    if (FM.tracker && FM.tracker.isPicking && FM.tracker.isPicking()) {
      requestAnimationFrame(function () { const w = wrap || document.getElementById('canvas-wrap'); if (w) { try { w.dispatchEvent(new CustomEvent('fm-viewport', { detail: { stage: true } })); } catch (e) {} } });
    }
  }
  function stageResized() { _knobKey = ''; update(); relayOverlays(); }   // #768 H4: a stage that changed size re-places the knob
  function placeRotKnob(g) {
    if (!rotKnob || !box || box.style.display === 'none') { _knobKey = ''; return; }
    if (drag && drag.mode === 'rotate') { _knobKey = ''; return; }
    const stage = document.getElementById('stage');
    if (!stage) return;
    const vp = FM.viewport || {}, cr = _cvRect;
    const key = (g && cr) ? [g.cx, g.cy, g.w, g.h, g.ax, g.ay, g.rot, g.skewX, g.skewY, g.scaleX, g.scaleY, g.shift,
      vp.x, vp.y, vp.scale, cr.left, cr.top, cr.width, cr.height, window.innerWidth, window.innerHeight, box.className, document.body.classList.contains('text-editing')].join(',') : '';
    if (key && key === _knobKey) return;
    _knobKey = '';
    rotKnob.classList.remove('sb-rot-below', 'sb-rot-in');
    const wraps = box.querySelectorAll('.sb-wrap'); wraps.forEach(h => { h.style.left = h.style.right = h.style.top = ''; });
    const sr = stage.getBoundingClientRect(), kr = rotKnob.getBoundingClientRect(), br = box.getBoundingClientRect();
    if (!(sr.width > 0) || !(kr.width > 0)) return;
    _knobKey = key;   // #768 H4: measured, so these inputs give this answer again
    const M = 8;   // the dot's own radius plus a little: the whole dot on the stage, not its centre scraping the edge
    const seen = (x, y) => x >= sr.left + M && x <= sr.right - M && y >= sr.top + M && y <= sr.bottom - M;
    if (wraps.length === 2) placeWraps(wraps, br, seen);
    const kx = kr.left + kr.width / 2, ky = kr.top + kr.height / 2;
    if (seen(kx, ky)) return;
    const cx = br.left + br.width / 2, cy = br.top + br.height / 2;
    rotKnob.classList.add(seen(2 * cx - kx, 2 * cy - ky) ? 'sb-rot-below' : 'sb-rot-in');
  }

  /* #1384 (23): THE SAME FOR A TEXT'S TWO WRAP HANDLES. They stand at the box's sides, and a text wider than the picture has its sides off the stage: there was nothing to
     take hold of. A handle past the stage's edge comes in along the box to where the box crosses it (along the box's middle, where the handles' own line is off the stage
     too). The column a drag sets is the finger's distance from the text's middle, so a handle taken there sets the column that ends there. `u`: 0 at the left handle, 1 at
     the right one, the same share of the way on the screen and in the box, however it is turned or skewed. */
  function placeWraps(hs, br, seen) {
    const mid = r => [r.left + r.width / 2, r.top + r.height / 2], a = hs[0].getBoundingClientRect(), b = hs[1].getBoundingClientRect();
    if (!(a.width > 0 && b.width > 0)) return;   // none are drawn: no text, a locked one, or its words are being typed
    const A = mid(a), B = mid(b), C = mid(br);
    if (seen(A[0], A[1]) && seen(B[0], B[1])) return;
    const N = 400, from = [A[0], A[1]], step = [(B[0] - A[0]) / N, (B[1] - A[1]) / N];
    const ends = o => { let lo = -1, hi = -1; for (let i = 0; i <= N; i++) if (seen(o[0] + i * step[0], o[1] + i * step[1])) { if (lo < 0) lo = i; hi = i; } return lo < 0 || hi - lo < 2 ? null : [lo / N, hi / N]; };
    let line = ends(from), down = false;
    if (!line) { line = ends([from[0] + C[0] - (A[0] + B[0]) / 2, from[1] + C[1] - (A[1] + B[1]) / 2]); down = true; }
    if (!line) return;
    const x0 = hs[0].offsetLeft, x1 = hs[1].offsetLeft;
    hs.forEach((h, i) => {
      if (i ? line[1] < 1 : line[0] > 0) { h.style.left = (x0 + line[i] * (x1 - x0)).toFixed(2) + 'px'; h.style.right = 'auto'; }
      if (down) h.style.top = (box.offsetHeight / 2 - h.offsetHeight / 2).toFixed(2) + 'px';
    });
  }

  // Show the alignment guide lines from OUTSIDE a canvas drag (used by Move & Transform when its X/Y
  // scrub snaps to an align target). Auto-hides shortly after the last snap so it never lingers.
  let _alignHide = 0;
  FM.showAlignGuide = function (gx, gy) {
    showGuides(gx, gy);
    clearTimeout(_alignHide);
    if (gx != null || gy != null) _alignHide = setTimeout(() => showGuides(null, null), 650);
  };

  FM.canvasEdit = {
    _parentXform: parentXform,   // queue 832 suite seam: the walk the outline, the handles and the hit test all use
    boxFor: boxFor,              // queue 921 S0: the selection box's geometry, without the DOM — see boxFor
    _hitTest: hitTest,           // #1384 (10) suite seam: is this point, in the frame's own pixels, on the layer at t?
    /* ═══ END A CANVAS DRAG THAT IS NO LONGER ABOUT ANYTHING (queue 921 S0, spec §8.7) ═══════════════
     * When somebody else deletes the layer under your finger, the drag has to stop where it is: left
     * running, its next pointermove writes a transform onto a layer that has gone, and pointerup
     * commits it. Dropped rather than restored, because this drag writes through setTransform as it
     * goes — the undo step for it is the ordinary one, and the layer it belonged to no longer exists.
     * `pred` takes the dragged layer's id (null for a viewport pan). Returns whether one was ended. */
    /* ⚠️ THE PINCH IS A DRAG TOO, AND ON THE PHONE IT IS THE COMMON ONE (review fix). Two fingers on
       the canvas with a layer selected scale and twist THAT LAYER through vpPinch, not `drag` — and
       both entry points run finishDrag() before startPinch(), so `drag` is null for the whole gesture
       and an `if (!drag) return false` here missed every one of them. Left running it keeps writing
       shiftTransform to a layer that has gone, and the second finger lifting commits it to history,
       which is a diff. Nulled rather than restored, for the same reason a drag is: it writes through
       shiftTransform as it goes. vpPtrs is left alone — the guards at onMove/onUp both test vpPinch,
       and the fingers really are still down. */
    cancelDrag: function (pred) {
      const held = [];
      if (drag) held.push({ id: (drag.layer && drag.layer.id) || null, stop: function () { drag = null; showGuides(null, null); } });
      if (vpPinch && vpPinch.layer) held.push({ id: vpPinch.layer.id, stop: function () { vpPinch = null; } });
      const mine = held.filter(function (h) { return typeof pred !== 'function' || pred(h.id); });
      if (!mine.length) return false;
      mine.forEach(function (h) { h.stop(); });
      return true;
    },
    init() {
      canvas = document.getElementById('preview');
      wrap = document.getElementById('canvas-wrap');
      box = document.createElement('div');
      box.id = 'select-box';
      box.style.display = 'none';
      ['nw', 'ne', 'se', 'sw'].forEach(pos => {
        const h = document.createElement('div');
        h.className = 'sb-handle sb-' + pos;
        h.addEventListener('pointerdown', startHandle('scale'));
        box.appendChild(h);
      });
      // TEXT ONLY: the two side handles set where the text wraps (v5.40). Ezra: "you should be able to
      // drag the border of the text to decide when the text wraps and stops going on to the right."
      // Deliberately NOT scale handles — the corners already scale, and a side handle that stretched
      // the glyphs is the thing every editor gets shouted at for.
      ['w', 'e'].forEach(pos => {
        const h = document.createElement('div');
        h.className = 'sb-handle sb-wrap sb-' + pos;
        h.title = 'Drag to set where the text wraps';   // …and, once it wraps, how to stop it (update)
        h.addEventListener('pointerdown', startHandle('wrap'));
        // A wrap you can only ever tighten is a trap: once you have dragged one and made a few more
        // edits, undo is no longer a way back to "no wrapping at all".
        h.addEventListener('dblclick', ev => {
          ev.preventDefault(); ev.stopPropagation();
          const L = FM.selectedLayer(FM.scene);
          if (!L || L.type !== 'text' || L.locked) return;
          L.wrapWidth = 0;
          FM.requestRender();
          if (FM.inspector) FM.inspector.refresh();
          if (FM.history) FM.history.commit();
        });
        box.appendChild(h);
      });
      const rotH = document.createElement('div');
      rotH.className = 'sb-handle sb-rot';
      rotH.addEventListener('pointerdown', startHandle('rotate'));
      box.appendChild(rotH);
      rotKnob = rotH;
      const lockMark = document.createElement('div');
      lockMark.className = 'sb-lock';
      lockMark.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7.7 10.6V7.5a4.3 4.3 0 0 1 8.6 0v3.1" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><rect x="4.4" y="10.6" width="15.2" height="10" rx="2.6" fill="currentColor"/></svg>';
      box.appendChild(lockMark);
      wrap.appendChild(box);
      guideV = document.createElement('div'); guideV.className = 'snap-guide v'; guideV.style.display = 'none';
      guideH = document.createElement('div'); guideH.className = 'snap-guide h'; guideH.style.display = 'none';
      // The pivot marker for Anchor mode. transform.x/y IS the anchor point, so it needs no maths of
      // its own — it goes exactly where the box's transform-origin already is.
      anchorDot = document.createElement('div'); anchorDot.className = 'anchor-dot'; anchorDot.style.display = 'none';
      wrap.appendChild(guideV); wrap.appendChild(guideH); wrap.appendChild(anchorDot);
      canvas.addEventListener('pointerdown', startMove);
      canvas.addEventListener('wheel', onWheel, { passive: false });
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);   // lost touches must release pinch fingers + drags
      window.addEventListener('resize', update);
      /* …AND WHEN THE STAGE RESIZES WITHOUT THE WINDOW DOING (queue 284). Ezra: "when you drag the
         timeline up and down while having a layer selected the layers outline starts moving somewhere
         else, when you press back on a layer it goes back to normal but this shouldnt be happening."
         Measured at 1280x800 before the fix: dragging the timeline up shrank the preview from 179x317
         to 116x207, and the outline kept its OLD screen box — so against the smaller canvas it sat at
         0.77, 0.77 of the way across instead of dead centre on the layer, at 1.53x the width it should
         be. Re-selecting rebuilt it, which is his "press back on a layer".
         The `resize` listener above cannot see this: the WINDOW never changed size. The gizmo is laid
         out in screen pixels against the preview's box, so the thing to watch is that box.
         AND THE OBSERVER IS NOT THE MECHANISM, because it cannot be trusted to be one. This hook was
         written once before and reverted with the note "a ResizeObserver never fires in either browser
         I can drive here", and that is still true — measured again for this fix: an RO attached to
         #preview logged ZERO callbacks, not even the initial one the spec promises, while the canvas
         went from 197px wide to 300. So it is kept as a belt for the browsers where it does work, and
         the BRACES are `FM.stageResized()` below, called by the code that actually changes the stage's
         size. A resize hook that silently does not fire looks exactly like one that works, so the thing
         the suite proves is the explicit call, not the observer. */
      if (window.ResizeObserver) {
        /* Routed through the same entry point the resizers call, not straight at `update`. Two paths to
           one behaviour should have one door: it means a mutation check can actually disable the
           feature (with two independent calls to `update` it could not, and the check duly reported a
           dead test), and it means anything added here later — the zoomed preview's own re-measure is
           the next one — is picked up by both. */
        const ro = new ResizeObserver(() => FM.canvasEdit.stageResized());
        ro.observe(canvas);
        if (wrap) ro.observe(wrap);
        /* #768 H4: and the stage itself, whose edges the rotate knob is judged against: an even stage resize about a
           width-bound preview moves neither the preview nor its wrap (see placeRotKnob) */
        const stageEl = document.getElementById('stage');
        if (stageEl) ro.observe(stageEl);
      }
    },
    update: update,
    /* THE STAGE CHANGED SIZE — re-lay the gizmo (queue 284). Called by whatever resized it rather than
       waiting to be noticed, because nothing here can observe that reliably. One named entry point so
       the next thing that resizes the stage has somewhere obvious to call, instead of every resizer
       growing its own copy of "and also nudge the selection box". */
    stageResized: stageResized,   // #768 H4: update() after forgetting the rotate knob's remembered placement
  };
})(window.FM);
