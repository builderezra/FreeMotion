/* FreeMotion — Point editor ([the reference app]'s "Edit Points").
 * Every point shape (library shapes + drawn paths) is built around this: a point at every bend,
 * smooth points ([u,v,1]) where the curve flows through, corners where it kinks. Drag a point to
 * reshape, tap a hollow ring to ADD a point on the curve, double-tap a point to DELETE it.
 * Tap selects (green) — the Edit Points panel edits the selected point (X/Y, curve/corner, delete).
 * Embedded mode: opened by the inspector's Edit Points panel (no floating Done bar).
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let active = null;        // { layerId, embedded }
  let overlay = null, bar = null, raf = 0;
  let drag = null;          // { si, pi } current dragged point
  let snapU = null, snapV = null;   // local-space lines the dragged point is currently locked to
  let sel = null;           // { si, pi } selected point (green, drives the panel)
  let lastTap = { t: 0, si: -1, pi: -1 };
  const cbs = [];           // change listeners (panel refresh)

  const preview = () => document.getElementById('preview');

  function layer() { return active ? FM.scene.layers.find(l => l.id === active.layerId) : null; }
  function notify(kind) { cbs.forEach(fn => { try { fn(kind); } catch (e) {} }); }

  /* Kept ONLY for the handle-length read further down, which wants the raw scale factors rather than
   * a mapped point. The (u,v) mapping itself no longer goes through here — it uses the shared
   * FM.layerUVToCanvas / FM.layerCanvasToUV, which run the compositor's own matrix and so carry the
   * flips, the parent chain and Z by construction. Do NOT route a coordinate through this again: it
   * composes only T·R·S·K, and every time an overlay has re-derived the matrix by hand it has drifted
   * and tracked the finger while the rendered thing moved elsewhere. */
  function xform(l) {
    const t = FM.time, tr = l.transform;
    const sc = FM.evalProp(tr.scale, t) || 1e-6;
    return {
      x: FM.evalProp(tr.x, t), y: FM.evalProp(tr.y, t),
      sx: (sc * (tr.scaleX != null ? FM.evalProp(tr.scaleX, t) : 1)) || 1e-6,
      sy: (sc * (tr.scaleY != null ? FM.evalProp(tr.scaleY, t) : 1)) || 1e-6,
      rot: FM.evalProp(tr.rotation, t) * Math.PI / 180,
      tanX: Math.tan((tr.skewX != null ? FM.evalProp(tr.skewX, t) : 0) * Math.PI / 180),
      tanY: Math.tan((tr.skewY != null ? FM.evalProp(tr.skewY, t) : 0) * Math.PI / 180),
      ax: (typeof tr.anchorX === 'number') ? tr.anchorX : 0.5,
      ay: (typeof tr.anchorY === 'number') ? tr.anchorY : 0.5,
      /* The FLIPS. applyLayerTransform ends with `ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)`, so the
       * mirror is the INNERMOST step of the compositor's matrix. This function re-derives that matrix
       * by hand and composed only T·R·S·K, leaving the mirror out entirely — so with a flip on, the
       * point markers, insert rings, curve preview and tangent handles were drawn mirrored about the
       * anchor, often on the opposite side of the shape actually on screen. Worse than cosmetic:
       * toLocal is the exact inverse of the same wrong matrix, so the overlay tracked the finger while
       * the RENDERED point moved the other way — drag a handle right, the shape's point goes left. The
       * X/Y readouts reported the mirrored position too. "Flip Horizontally" is on every layer's ⋯
       * menu with no type guard, and Edit Shape auto-enters Edit Points, so this is two taps apart. */
      fx: l.flipH ? -1 : 1,
      fy: l.flipV ? -1 : 1,
      w: l.shapeW || 400, h: l.shapeH || 300,
    };
  }
  /* Both of these are now the SHARED map in compositor.js — the same one crop-tool uses. They were
     duplicated logic before, and crop-tool's copy had drifted (no flips), which is exactly the failure
     mode one helper prevents. */
  function toCanvas(l, u, v) { return FM.layerUVToCanvas(l, u, v, l.shapeW || 400, l.shapeH || 300); }
  function toLocal(l, cx, cy) { return FM.layerCanvasToUV(l, cx, cy, l.shapeW || 400, l.shapeH || 300); }
  // preview-canvas px ↔ overlay display px
  function dispScale() { return FM.previewDispScale ? FM.previewDispScale() : 1; }   // SCREEN CSS px per PROJECT px
  /* ⚠️ The overlay is a CHILD of the zoomed `#canvas-wrap`, so its CSS box is in the wrapper's own
     coordinates while `getBoundingClientRect()` answers in SCREEN coordinates — writing one into the
     other applies the zoom twice. Measured here before the fix: ratio 1.00 / 2.00 / 4.00 at 1x / 2x / 4x,
     with the box 720x1200 out of place at 4x, so the handles landed nowhere near the shape.
     `FM.placeOverlayOnCanvas` (js/canvas-edit.js) owns that rule for every overlay — this was the third
     time it had been written out by hand. */

  function evtToCanvas(e) {
    return FM.eventToProject(e);   // shared conversion: honours the preview's render scale and crop origin
  }

  /* The point arrays the editor works on (queue 254).
   * A STATIC path returns the live array exactly as it always did, so every in-place edit below is
   * untouched. An ANIMATED path ({kf}) evaluates at the playhead, so the overlay draws the same shape
   * the canvas draws instead of frozen frame-0 points.
   * Between keyframes that evaluated array is a FRESH allocation, so writing to it would edit a
   * throwaway and the drag would silently do nothing. Hence ensureKfHere() below: every mutating path
   * calls it first, which turns the snapshot into a real keyframe whose array this then hands back. */
  /* The STORED array for the keyframe sitting at the playhead, or null if none is. This is the whole
   * difference between an edit that sticks and one that vanishes: FM.evalShapeSubs interpolates
   * between the surrounding pair, and at a key that is neither the first nor the last it STILL takes
   * that path (with f landing on 1) — so it hands back a fresh array even when the playhead is exactly
   * on a keyframe. Writing to that edits a throwaway. Caught by the point moving on screen and then
   * snapping back the moment anything re-rendered. */
  function liveKfSubs(l) {
    const kf = l.subs.kf, t = FM.time || 0;
    /* #1197: ONE RULE FOR "THE KEY AT THE PLAYHEAD", half a frame, as every other property has had since queue 683. At 1 ms a key
     * that a Speed or fps change had left off the frame grid was not found here, so the drag made a twin of it 2 ms away: the
     * paused frame looked edited, and in playback the edit flicked on for one frame and the old outline came back. */
    for (let i = 0; i < kf.length; i++) if (Math.abs(kf[i].t - t) < FM._halfFrame() && Array.isArray(kf[i].v)) return kf[i].v;
    return null;
  }
  function subsOf(l) {
    if (l && l.subs && !Array.isArray(l.subs) && Array.isArray(l.subs.kf)) {
      return liveKfSubs(l) || (FM.evalShapeSubs ? FM.evalShapeSubs(l, FM.time || 0) : []);
    }
    return l.subs || (l.points ? [l.points] : []);
  }
  /* Make sure an animated path has a keyframe AT the playhead before it is edited — roto,
   * and the same bargain mask-tool.js's flush() already strikes: editing off-key CREATES the key
   * rather than doing nothing. Idempotent, so calling it on every pointermove of a drag costs one
   * find() after the first. A static path is left alone entirely; nothing here starts animating a
   * shape that the ◆ has not been pressed on. */
  function ensureKfHere(l) {
    if (!l || !l.subs || Array.isArray(l.subs) || !Array.isArray(l.subs.kf) || !l.subs.kf.length) return;
    const t = FM.time || 0, kf = l.subs.kf;
    if (kf.some(k => Math.abs(k.t - t) < FM._halfFrame())) return;   // #1197: the same key liveKfSubs hands back
    const v = (FM.evalShapeSubs(l, t) || []).map(pl => pl.map(p => p.slice()));
    kf.push({ t: t, v: v, e: 'linear' }); kf.sort((a, b) => a.t - b.t);
    if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
  }

  function draw() {
    const l = layer(), cv = preview();
    if (!l) { FM.pointEdit.stop(); return; }   // layer deleted / project switched mid-edit → clean exit
    if (!overlay || !cv) return;
    const r = FM.placeOverlayOnCanvas(overlay, cv);   // wrapper-space box, screen-space rect back
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    const g = overlay.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    /* Unchanged, and that is the point of doing it this way: the backing store is still `r.width * dpr`
       (SCREEN resolution) and a CSS box of `r.width / k` renders back to exactly `r.width` on screen, so
       one unit under the dpr transform is still one SCREEN css pixel — the unit `dispScale()` and every
       hit test in this file already work in. */
    const ds = dispScale();
    /* #1255 Departure 6 (the s70 hunt's LOW e, round 2): through the phone sheet's move the overlay is drawn at the picture's scale. The
       points he grabs (the vertices, the rings that add one, the tangent handles) keep their own size, drawn over the move's scale
       (js/mobile.js markScale); the outline, the snap guides and the lines to the handles ride the picture. With no move it is 1 */
    const ms = (FM._hugSeam && FM._hugSeam.markScale) ? FM._hugSeam.markScale() : 1, u = ms > 0 ? 1 / ms : 1;
    // through the crop origin (queue 561, re-opened): a zoomed preview's (0,0) is not project (0,0)
    const map = p => { const q = toCanvas(l, p[0], p[1]); const o = FM.projectToOverlay(cv, q.x, q.y); return [o.x, o.y]; };
    const subs = subsOf(l);
    g.lineWidth = 1.25; g.strokeStyle = 'rgba(41,217,187,.9)';
    subs.forEach((pts, si) => {
      // the REAL curve (smooth flags honoured), not a straight-line approximation
      g.beginPath();
      FM.buildSubPath(g, pts, l.closed !== false, map);
      g.stroke();
      // midpoint rings ON the curve — drag/tap to insert a point there
      const n = pts.length, last = (l.closed !== false) ? n : n - 1;
      g.lineWidth = 1.25 * u;   // Departure 6: the rings are grabbed and keep their size (the outline above rides)
      for (let i = 0; i < last; i++) {
        const mp = FM.subPathMidpoint(pts, i, l.closed !== false);
        const q = map(mp);
        g.beginPath(); g.arc(q[0], q[1], 3.5 * u, 0, 6.2832);
        g.fillStyle = 'rgba(10,14,20,.85)'; g.fill(); g.stroke();
      }
      // vertices: SMOOTH points draw round, CORNER points draw square; selected = green
      pts.forEach((p, pi) => {
        const q = map(p);
        const isSel = sel && sel.si === si && sel.pi === pi;
        const smooth = p[2] === 1;
        g.beginPath();
        if (smooth) g.arc(q[0], q[1], (isSel ? 6 : 5) * u, 0, 6.2832);
        else g.rect(q[0] - (isSel ? 5.5 : 4.5) * u, q[1] - (isSel ? 5.5 : 4.5) * u, (isSel ? 11 : 9) * u, (isSel ? 11 : 9) * u);
        g.fillStyle = isSel ? '#29d9bb' : '#c7d2e2';
        g.fill();
        g.strokeStyle = '#06231d'; g.lineWidth = 1.5 * u; g.stroke();
        g.strokeStyle = 'rgba(41,217,187,.9)'; g.lineWidth = 1.25;
      });
    });
    // Snap guides. Drawn THROUGH the same local→canvas map as the points, so on a rotated or skewed
    // layer the line lies along the shape's own axis rather than uselessly down the screen. Extended
    // past the shape's box so it reads as a rule and not as another edge of the outline.
    if (snapU != null || snapV != null) {
      g.save();
      g.setLineDash([5, 4]);
      g.strokeStyle = 'rgba(255, 205, 84, .95)';
      g.lineWidth = 1.2;
      const rule = (a, b) => { const A = map(a), B = map(b); g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.stroke(); };
      if (snapU != null) rule([snapU, -0.25], [snapU, 1.25]);
      if (snapV != null) rule([-0.25, snapV], [1.25, snapV]);
      g.restore();
      g.strokeStyle = 'rgba(41,217,187,.9)'; g.lineWidth = 1.25;
    }
    // tangent HANDLES for the selected SMOOTH point — drag either end to shape the curve
    if (sel) {
      const ss = subs[sel.si], sp = ss && ss[sel.pi];
      if (sp && sp[2] === 1) {
        const cc = FM.pointCtrl(ss, sel.pi, l.closed !== false);
        const pP = map(sp), oP = map(cc.out), iP = map(cc.in);
        g.strokeStyle = 'rgba(41,217,187,.75)'; g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(iP[0], iP[1]); g.lineTo(pP[0], pP[1]); g.lineTo(oP[0], oP[1]); g.stroke();
        [oP, iP].forEach(hp => {
          g.beginPath(); g.arc(hp[0], hp[1], 5 * u, 0, 6.2832);
          g.fillStyle = '#0c1016'; g.fill();
          g.strokeStyle = '#29d9bb'; g.lineWidth = 1.6 * u; g.stroke();
        });
      }
    }
  }
  // A tangent handle of the SELECTED smooth point (out/in), if the pointer is on it (and not on the
  // point itself — the point wins when they overlap, so you can still drag short-handle points).
  function nearestHandle(e) {
    if (!sel) return null;
    const l = layer(); if (!l) return null;
    const ss = subsOf(l)[sel.si], sp = ss && ss[sel.pi];
    if (!sp || sp[2] !== 1) return null;
    const pt = evtToCanvas(e), thr = (hitPx(e) - 1) / dispScale();
    const pc = toCanvas(l, sp[0], sp[1]);
    if (Math.hypot(pc.x - pt.x, pc.y - pt.y) < 10 / dispScale()) return null;
    const cc = FM.pointCtrl(ss, sel.pi, l.closed !== false);
    const oC = toCanvas(l, cc.out[0], cc.out[1]), iC = toCanvas(l, cc.in[0], cc.in[1]);
    const dO = Math.hypot(oC.x - pt.x, oC.y - pt.y), dI = Math.hypot(iC.x - pt.x, iC.y - pt.y);
    if (dO <= thr && dO <= dI) return 'out';
    if (dI <= thr) return 'in';
    return null;
  }

  // 14 display px is a mouse-sized target. A fingertip covers ~9mm, so on touch it missed the point
  // far more often than it hit it — and every miss used to close the panel. Give touch a target it
  // can actually land on; a mouse keeps the tight one so dense points stay individually selectable.
  function hitPx(e) { return (e && e.pointerType && e.pointerType !== 'mouse') ? 26 : 14; }

  function nearest(e) {
    const l = layer(); if (!l) return null;
    const pt = evtToCanvas(e);
    const thr = hitPx(e) / dispScale();
    const subs = subsOf(l);
    let best = null, bestD = thr;
    subs.forEach((pts, si) => pts.forEach((p, pi) => {
      const q = toCanvas(l, p[0], p[1]);
      const d = Math.hypot(q.x - pt.x, q.y - pt.y);
      if (d < bestD) { bestD = d; best = { si, pi, kind: 'pt' }; }
    }));
    if (best) return best;
    // midpoints (insert) — on-curve
    bestD = thr;
    subs.forEach((pts, si) => {
      const n = pts.length, last = (l.closed !== false) ? n : n - 1;
      for (let i = 0; i < last; i++) {
        const mp = FM.subPathMidpoint(pts, i, l.closed !== false);
        const q = toCanvas(l, mp[0], mp[1]);
        const d = Math.hypot(q.x - pt.x, q.y - pt.y);
        if (d < bestD) { bestD = d; best = { si, pi: i, kind: 'mid' }; }
      }
    });
    return best;
  }

  function delPoint(si, pi) {
    const l = layer(); if (!l) return false;
    ensureKfHere(l);
    const pts = subsOf(l)[si], min = (l.closed !== false) ? 3 : 2;
    if (!pts || pts.length <= min) { if (FM.toast) FM.toast('A shape needs at least ' + min + ' points'); return false; }
    pts.splice(pi, 1);
    if (sel && sel.si === si) { if (sel.pi === pi) sel.pi = Math.max(0, pi - 1); else if (sel.pi > pi) sel.pi--; }
    FM.requestRender(); draw(); if (FM.history) FM.history.commit();
    notify('points');
    return true;
  }

  /* ⚠️ A TAP TO SELECT A POINT IS NOT A DRAG (queue 690). onMove put the point AT THE FINGER on every move (p = loc),
     with no slop, and hitPx gives a finger a deliberate 26px target because a fingertip never lands dead centre. A real
     finger always trembles a pixel while it is down, and the browser reports that as a move — so a TAP just to select a
     point (to read its X and Y, switch it to a Curve, or use the nudge pad) jumped it to wherever the fingertip had
     landed: measured with a trusted touch 12px off the corner, 11 screen px, 73 project px, written into undo on release.
     So a grab records where the finger went down (in the shape's own units) and where the point WAS, ignores a touch
     until it has travelled GRAB_SLOP px — the keyframe diamonds' KF_DRAG_SLOP (v16.94), the same fault fixed there
     first — and then moves the point by how far the finger has travelled, never to where it is. A mouse does not
     tremble, so it keeps every pixel. Snapping still applies, to the point's new place rather than to the fingertip. */
  const GRAB_SLOP = 6;
  function grab(e, l, si, pi) {
    const pts = subsOf(l)[si], p = pts && pts[pi], at = evtToCanvas(e), loc = toLocal(l, at.x, at.y);
    return { si: si, pi: pi, sx: e.clientX, sy: e.clientY, lu: loc.u, lv: loc.v,
             u0: p ? p[0] : loc.u, v0: p ? p[1] : loc.v, slop: e.pointerType === 'mouse' ? 0 : GRAB_SLOP };
  }
  /* ⚠️ ONE FINGER AT A TIME (queue 690, real input, round two). A second finger that landed while the first was dragging a
     point went through the whole press path: on another point it took the drag over, so the first finger then moved THAT
     point by its distance from the second press, and on empty space its moves still reached onMove and dragged the held
     point after it. While the first finger's capture is live (a real touch only: a synthetic pointer cannot be captured,
     so no synthetic path changes), every other finger's press, moves and lift are ignored — the mask pen's gate. */
  function otherFinger(e) {
    return !!(e && drag && drag.ptype === 'touch' && e.pointerType === 'touch' && e.pointerId !== drag.pid && overlay && overlay.hasPointerCapture && overlay.hasPointerCapture(drag.pid));
  }
  function own(e) { if (drag) { drag.pid = e.pointerId; drag.ptype = e.pointerType; } }
  function onDown(e) {
    const l = layer(); if (!l) return;
    if (otherFinger(e)) { e.preventDefault(); e.stopPropagation(); return; }
    // a tangent handle of the selected point takes priority over selecting another point
    const hnd = nearestHandle(e);
    if (hnd) {
      e.preventDefault(); e.stopPropagation();
      drag = { si: sel.si, pi: sel.pi, handle: hnd };
      try { overlay.setPointerCapture(e.pointerId); } catch (_) {}   // a released/synthetic pointerId throws NotFoundError; every other call site in this app already guards
      own(e);
      return;
    }
    const hit = nearest(e);
    if (!hit) {
      // A MISS still belongs to the point editor. Letting it through put the tap on the canvas
      // handler underneath, which reads a tap on empty space as "deselect" — so a finger that landed
      // a few px off a point closed the whole edit panel (Ezra: "I tap on the canvas to select the
      // point it just closes the edit menu"). While Edit Points is open the canvas is ours; swallow it.
      e.preventDefault(); e.stopPropagation();
      return;
    }
    e.preventDefault(); e.stopPropagation();
    /* bughunt5 #11: only the ring insert edits the points on the press, so only it pins them to a keyframe here. A press on a
       POINT may be a tap just to select it (queue 690's own case: to read its X and Y, switch it to a Curve, or use the nudge
       pad); keying it here wrote a linear key at the playhead on every such tap, which re-timed an eased morph and left an undo
       step he never made. A point drag and a handle drag now key in onMove, once they really move; the panel's setters and the
       double-tap delete key for themselves, as they always have. The mask tool keys only on a real edit for the same reason. */
    if (hit.kind === 'mid') ensureKfHere(l);
    const subs = subsOf(l);
    if (hit.kind === 'mid') {   // insert a vertex ON the curve, then drag it (inherits smoothness)
      const pts = subs[hit.si];
      const mp = FM.subPathMidpoint(pts, hit.pi, l.closed !== false);
      const a = pts[hit.pi], b = pts[(hit.pi + 1) % pts.length];
      const np = (a[2] === 1 || b[2] === 1) ? [mp[0], mp[1], 1] : [mp[0], mp[1]];
      pts.splice(hit.pi + 1, 0, np);
      drag = grab(e, l, hit.si, hit.pi + 1);   // it sits on the curve, not under the finger (queue 690)
      sel = { si: hit.si, pi: hit.pi + 1 };
      notify('points');
    } else {
      // double-tap deletes (min 3 points closed / 2 open)
      const now = performance.now();
      if (now - lastTap.t < 350 && lastTap.si === hit.si && lastTap.pi === hit.pi) {
        delPoint(hit.si, hit.pi);
        lastTap = { t: 0, si: -1, pi: -1 };
        return;
      }
      lastTap = { t: now, si: hit.si, pi: hit.pi };
      drag = grab(e, l, hit.si, hit.pi);
      sel = { si: hit.si, pi: hit.pi };
      notify('sel');
    }
    draw();
    try { overlay.setPointerCapture(e.pointerId); } catch (_) {}   // a released/synthetic pointerId throws NotFoundError; every other call site in this app already guards
    own(e);
  }
  // ---- snapping a dragged point to the OTHER points (v5.44) --------------------------------------
  // Ezra: "the shape editor point editor thing doesn't have grid snapping to the other points."
  // Snapped in the shape's OWN local units, not on screen: aligning two points should mean they share
  // an edge of the shape's geometry, and that has to keep meaning the same thing when the layer is
  // rotated or skewed. The guide is then drawn back through toCanvas, so on a rotated layer it comes
  // out slanted with the shape — which is exactly where the alignment actually is.
  const SNAP_PX = 7;                      // stickiness, in CSS px, converted per-axis below
  function otherPoints(l, si, pi) {
    const out = [];
    subsOf(l).forEach((pts, i) => pts.forEach((p, j) => { if (i !== si || j !== pi) out.push(p); }));
    return out;
  }
  // NOT `nearest` — this file already has a nearest(e) that hit-tests the pointer against the points,
  // and a second function declaration of that name in the same scope silently replaces it.
  function nearestVal(v, vals, thr) {
    let best = null, bd = thr;
    for (let i = 0; i < vals.length; i++) { const d = Math.abs(v - vals[i]); if (d < bd) { bd = d; best = vals[i]; } }
    return best;
  }
  function onMove(e) {
    if (!drag || otherFinger(e)) return;
    const l = layer(); if (!l) return;
    e.preventDefault();
    // queue 690: nothing until the finger really travels, then by how far it has travelled — see grab()
    /* (bughunt5 #11: this gate moved up from below the handle branch, unchanged. A handle drag carries no slop, so it never
       stopped one; a point drag has to pass it BEFORE the keyframe below is made, or a trembling tap would make one.) */
    if (!drag.moved && drag.slop && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < drag.slop) return;
    /* bughunt5 #11: the edit is real now, so pin the points to a keyframe at the playhead before reading them (a no-op on a
       static path, and one find() once the key exists). Between keys subsOf hands back a fresh array, so a drag that reached
       here without a key (a handle drag did, whenever no point had been tapped first) moved a throwaway. */
    ensureKfHere(l);
    const pt = evtToCanvas(e);
    const loc = toLocal(l, pt.x, pt.y);
    const pts = subsOf(l)[drag.si], p = pts && pts[drag.pi];
    if (!p) return;
    if (drag.handle) {   // drag a tangent handle → symmetric manual handle (stored as the OUT offset)
      let hx = loc.u - p[0], hy = loc.v - p[1];
      if (drag.handle === 'in') { hx = -hx; hy = -hy; }
      p[2] = 1; p[3] = hx; p[4] = hy; p.length = 5;
      FM.requestRender(); notify('move'); return;
    }
    const tu = drag.lu == null ? loc.u : drag.u0 + (loc.u - drag.lu), tv = drag.lv == null ? loc.v : drag.v0 + (loc.v - drag.lv);
    // One local unit spans the whole shape, so the threshold is different on each axis and has to be
    // divided back through the layer's own size and scale — a flat number in local units would be
    // hair-fine on a big shape and magnetic on a small one.
    const m = xform(l), k = dispScale() || 1;
    const thrU = SNAP_PX / k / Math.max(1e-6, Math.abs(m.w * m.sx));
    const thrV = SNAP_PX / k / Math.max(1e-6, Math.abs(m.h * m.sy));
    const others = otherPoints(l, drag.si, drag.pi);
    // the magnet governs these too (queue 620: "When you turn off the magnet button it should stop snapping for when you’re moving clips on the canvas too")
    const mag = !FM._magnetOn || FM._magnetOn();   // js/inspector.js: the one answer
    const su = mag ? nearestVal(tu, others.map(q => q[0]), thrU) : null;
    const sv = mag ? nearestVal(tv, others.map(q => q[1]), thrV) : null;
    if ((su != null || sv != null) && (su !== snapU || sv !== snapV) && navigator.vibrate) {
      try { navigator.vibrate(6); } catch (_) {}    // a tick when it CATCHES, not every frame it holds
    }
    snapU = su; snapV = sv;
    p[0] = su == null ? tu : su;
    p[1] = sv == null ? tv : sv;
    drag.moved = true;
    FM.requestRender(); notify('move'); draw();
  }
  function onUp(e) {
    if (!drag || otherFinger(e)) return;
    // A drag CLEARS the double-tap latch. Without this, dragging a point and then grabbing it again
    // within 350ms counts as a double tap and deletes it — two ordinary adjustments in a row, and the
    // point is gone. A double tap should mean two taps, not two drags.
    if (drag.moved) lastTap = { t: 0, si: -1, pi: -1 };
    drag = null; snapU = snapV = null; draw();
    if (FM.history) FM.history.commit();
    notify('sel');
  }

  FM.pointEdit = {
    // Exposed for the suite: these two ARE the mapping a point drag uses, and the flip bug lived in
    // exactly this pair, so a test has to be able to call them rather than a copy of their arithmetic.
    _toCanvas: toCanvas,
    _toLocal: toLocal,
    isActive() { return !!active; },
    // exposed so the touch target can be regression-tested without touching the live scene
    hitRadius(pointerType) { return hitPx({ pointerType: pointerType }); },
    isEmbedded() { return !!(active && active.embedded); },
    layerId() { return active ? active.layerId : null; },
    onChange(fn) { if (cbs.indexOf(fn) < 0) cbs.push(fn); },
    offChange(fn) { const i = cbs.indexOf(fn); if (i >= 0) cbs.splice(i, 1); },

    // ---- selected-point API (drives the Edit Points panel) ----
    getSel() {
      const l = layer(); if (!l || !sel) return null;
      const pts = subsOf(l)[sel.si]; const p = pts && pts[sel.pi];
      if (!p) return null;
      const q = toCanvas(l, p[0], p[1]);
      return { si: sel.si, pi: sel.pi, x: q.x, y: q.y, smooth: p[2] === 1, count: pts.length };
    },
    setSelPos(px, py) {   // project-canvas px
      const l = layer(); if (!l || !sel) return;
      ensureKfHere(l);
      const pts = subsOf(l)[sel.si]; const p = pts && pts[sel.pi]; if (!p) return;
      const loc = toLocal(l, px, py);
      p[0] = loc.u; p[1] = loc.v;
      FM.requestRender(); draw(); notify('move');
    },
    moveSel(dx, dy) {     // delta in project px
      const s = this.getSel(); if (!s) return;
      this.setSelPos(s.x + dx, s.y + dy);
    },
    setSelSmooth(smooth) {
      const l = layer(); if (!l || !sel) return;
      ensureKfHere(l);
      const pts = subsOf(l)[sel.si]; const p = pts && pts[sel.pi]; if (!p) return;
      if (smooth) { p[2] = 1; p.length = 3; } else p.length = 2;   // Curve → smooth (resets any manual handle to auto); Corner → hard
      FM.requestRender(); draw(); if (FM.history) FM.history.commit(); notify('sel');
    },
    delSel() { if (sel) delPoint(sel.si, sel.pi); },
    commit() { if (FM.history) FM.history.commit(); },

    start(layerId, opts) {
      // No viewport reset here any more (queue 837): this overlay has been placed by FM.placeOverlayOnCanvas and drawn through
      // FM.projectToOverlay for a long time, both zoom-aware, and the pointer comes in through FM.eventToProject — so the reason
      // the old line gave ("a zoomed viewport double-scales it") stopped being true. queue 742 removed the byte-identical line
      // from the mask tool for the same reason; this is the sibling it missed. Zoom in, open this, and the zoom he set stays.
      // ⚠️ js/touchup-tool.js keeps ITS reset on purpose — that overlay is not zoom-aware yet.
      if (active && active.layerId === layerId) return;   // already editing this layer
      if (active) this.stop();
      const l = FM.scene.layers.find(x => x.id === layerId);
      if (!l || l.type !== 'shape') return;
      if (l.shape !== 'path') {
        const cv = FM.shapeToPoints(l);
        l.shape = 'path'; l.subs = cv.subs; delete l.points; l.closed = cv.closed;
      } else if (l.points && !l.subs) { l.subs = [l.points]; delete l.points; }
      active = { layerId, embedded: !!(opts && opts.embedded) };
      sel = { si: 0, pi: 0 };   // a point is always selected — the panel edits it
      const wrap = document.getElementById('canvas-wrap');
      overlay = document.createElement('canvas'); overlay.id = 'pe-overlay';
      wrap.appendChild(overlay);
      if (!active.embedded) {
        bar = document.createElement('div'); bar.id = 'pe-bar';
        bar.innerHTML = '<span>Edit points</span>';
        const done = document.createElement('button'); done.className = 'btn btn-accent'; done.textContent = 'Done';
        done.addEventListener('click', () => FM.pointEdit.stop());
        bar.appendChild(done);
        document.body.appendChild(bar);
      }
      overlay.addEventListener('pointerdown', onDown);
      overlay.addEventListener('pointermove', onMove);
      overlay.addEventListener('pointerup', onUp);
      overlay.addEventListener('pointercancel', onUp);
      const loop = () => { if (!active) return; draw(); raf = requestAnimationFrame(loop); };
      loop();
      if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();
      FM.requestRender();
      if (!active.embedded && FM.inspector) FM.inspector.refresh();
    },
    stop() {
      if (!active) return;
      const wasEmbedded = active.embedded;
      active = null; drag = null; sel = null;
      cancelAnimationFrame(raf);
      if (overlay) { overlay.remove(); overlay = null; }
      if (bar) { bar.remove(); bar = null; }
      cbs.length = 0;
      if (FM.history) FM.history.commit();
      if (!wasEmbedded && FM.inspector) FM.inspector.refresh();
      FM.requestRender();
    },
  };
})(window.FM);
