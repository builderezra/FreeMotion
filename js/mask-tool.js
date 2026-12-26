/* FreeMotion — Pen mask editor (draws layer.masks[].path — the new pen-mask system).
 * A mask path is a list of points in PROJECT/CANVAS pixel space (0..P.width, 0..P.height) — the same
 * space the preview canvas draws in — so screen<->project mapping is just the display scale (no layer
 * transform, unlike the point editor which lives in a layer's local space).
 * PEN mode (empty path): tap to drop points in sequence; tap the first point (or Close) to close it.
 * EDIT mode (closed path): drag a point to reshape, tap an edge ring to insert, double-tap a point to
 * delete, select + Smooth to toggle curve/corner. Points are [x,y] corners or [x,y,1] smooth.
 * If the mask's path is animated ({kf}), edits write into the keyframe at the playhead (roto).
 * Overlay lays out in screen px over #preview (viewport reset first); commits via FM.history.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let active = null;          // { layerId, maskId }
  let overlay = null, bar = null, raf = 0;
  let pts = null;             // working point list (project px) — the array we mutate
  let closed = false;         // false → PEN mode (drawing); true → EDIT mode (closed fill)
  let drag = null;            // { pi } index of the point being dragged
  let sel = -1;               // selected point index (drives Delete / Smooth)
  let seedOf = null;          // the mask OBJECT `pts` was seeded from — IDENTITY, not contents. See reseed().
  let seedT = 0;              // the playhead time `pts` was seeded at — an animated path is re-read when it moves. See followPlayhead().
  let seedK = null;           // …and what the path held then: its keyframes can be moved and taken off on the timeline meanwhile (queue 625)
  let dirty = false;          // did anything actually change since open()? gates the flush on Done so
                              // just opening + closing the editor on an ANIMATED path can't inject a
                              // spurious keyframe at the playhead (a no-op roto inspection must not mutate)
  let lastTap = { t: 0, pi: -1 };

  const preview = () => document.getElementById('preview');
  function layer() { return active ? FM.scene.layers.find(l => l.id === active.layerId) : null; }
  function mask() { const l = layer(); return l && l.masks ? l.masks.find(m => m && m.id === active.maskId) : null; }
  function proj() { return (FM.scene && FM.scene.project) || { width: 1920, height: 1080 }; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function clonePts(a) { return a.map(p => p.slice()); }

  // screen px ↔ project(canvas) px. The preview canvas is sized to project px (app.js resizeCanvas),
  // so canvas px === project px and the only mapping is the on-screen display scale.
  function dispScale() { return FM.previewDispScale ? FM.previewDispScale() : 1; }   // CSS px per PROJECT px
  function evtToProj(e) {
    return FM.eventToProject(e);   // shared conversion: honours the preview's render scale and crop origin
  }

  function isAnim() { const m = mask(); return !!(m && FM.isAnimated && FM.isAnimated(m.path)); }

  // Read the path this mask should show at the current playhead (for seeding the editor).
  function seedPts(m) {
    if (!m) return [];
    if (FM.evalMaskPath) { const p = FM.evalMaskPath(m, FM.time); return Array.isArray(p) ? clonePts(p) : []; }
    // Fallback (masks.js not loaded): static array as-is, animated → snap to kf at/just before t.
    if (Array.isArray(m.path)) return m.path;
    if (m.path && Array.isArray(m.path.kf) && m.path.kf.length) {
      const kf = m.path.kf, t = FM.time;
      let v = kf[0].v;
      for (let i = 0; i < kf.length; i++) { if (kf[i].t <= t + 1e-6) v = kf[i].v; }
      return Array.isArray(v) ? clonePts(v) : [];
    }
    return [];
  }

  /* Point the editor at the mask the scene actually holds now.
   *
   * WHY. `pts` is seeded ONCE in open() and every read and write afterwards goes through it. Undo,
   * redo and loading a project all replace FM.scene.layers wholesale with objects freshly parsed from
   * JSON — so the mask this editor is aimed at becomes a DIFFERENT object carrying different
   * coordinates, while `pts` still holds the pre-undo list. Nothing tore the editor down, because it
   * resolves its layer and mask by id and both ids survive the swap. Two things followed: the teal
   * overlay went on drawing the old shape while the rendered layer snapped back, so the handles sat
   * visibly off the mask; and the very next drag ran flush(), which for a static path does
   * `m.path = pts` — writing every pre-undo coordinate back over the restored ones and committing it.
   * The user's step back was silently thrown away by touching a point.
   *
   * `dirty` is cleared too: after a swap nothing the editor holds is an unsaved edit of the user's, so
   * Done must not flush it — on an animated path that would inject a keyframe the undo had removed.
   */
  function reseed(m) {
    drag = null;                       // an in-flight drag indexes the old array
    lastTap = { t: 0, pi: -1 };        // …and a pending double-tap indexes it too
    dirty = false;
    pts = seedPts(m); seedT = FM.time;
    closed = pts.length >= 3 && m.closed !== false;
    if (!isAnim() && !Array.isArray(m.path)) m.path = pts;
    sel = -1; seedOf = m; seedK = keysOf(m);
    updateBar();
  }
  /* what a path holds, by identity: its keyframes' times and shapes, or its one list of points */
  function keysOf(m) { const p = m.path, out = []; if (p && Array.isArray(p.kf)) p.kf.forEach(k => { out.push(k.t, k.v); }); else out.push(p); return out; }

  /* ⚠️ AN ANIMATED PATH IS RE-READ WHEN THE PLAYHEAD MOVES (queue 690). `pts` was seeded once, in open(), from the path
   * at the playhead, and the only reseed was reseed() above, which fires when the mask OBJECT is replaced — never when the
   * TIME changes. So with a roto'd mask (this file's own header: edits write into the keyframe at the playhead) he scrubbed
   * to the next frame he wanted to fix and the teal outline and its handles stayed on the frame he opened it on — measured,
   * 374 project px from the mask on screen — and the first handle he touched ran flush(), which wrote that WHOLE stale
   * outline as the keyframe at the new playhead: that frame snapped back to the old shape with one point moved, and the
   * roto he had there was gone, under an undo entry that looked like an ordinary point drag.
   * Never mid-drag (the drag is writing the keyframe at the time it started, and a tick must not swap the array under the
   * finger). `dirty` is cleared because every edit is flushed the moment it is made, so nothing the editor now holds is
   * unsaved — and Done flushing it anyway would inject a keyframe here that he never made. The selection survives when
   * the point still exists; the bar is only rebuilt when what it shows (the Smooth / Corner label) would change.
   * …AND WHEN WHAT IT HOLDS CHANGES UNDER THE PLAYHEAD: a keyframe moved or taken off on the timeline (queue 625). The outline stayed on the shape that was gone, and the
   * next pull at it wrote that shape back. */
  function followPlayhead(m) {
    if (drag || !m) return;
    const keys = keysOf(m), same = !!seedK && keys.length === seedK.length && keys.every((x, i) => x === seedK[i]);
    if (same && (!isAnim() || Math.abs((FM.time || 0) - seedT) < 1e-6)) return;
    const smoothWas = sel >= 0 && pts[sel] ? pts[sel][2] === 1 : null;
    const n0 = pts.length;
    pts = seedPts(m); seedT = FM.time; seedK = keys;
    dirty = false;
    if (pts.length !== n0) lastTap = { t: 0, pi: -1 };   // a pending double-tap indexes a point that may not exist now
    if (sel >= pts.length) sel = -1;
    const smoothNow = sel >= 0 && pts[sel] ? pts[sel][2] === 1 : null;
    if (smoothNow !== smoothWas) updateBar();
  }

  // Write the working points back into the model. Animated path → upsert the keyframe at the playhead
  // (new roto key when none sits there); static path → the array is already the live reference.
  function flush() {
    const m = mask(); if (!m) return;
    m.closed = closed;
    if (isAnim()) {
      const t = FM.time, p = m.path, v = clonePts(pts);
      const hit = p.kf.find(k => Math.abs(k.t - t) < FM._halfFrame());   // #1197: half a frame, the rule every other key is found by; at 1 ms an off-grid key got a twin
      if (hit) hit.v = v;
      else { p.kf.push({ t: t, v: v, e: 'linear' }); p.kf.sort((a, b) => a.t - b.t); if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild(); }
    } else {
      m.path = pts;
    }
    seedK = keysOf(m);
  }
  function commit() { dirty = true; flush(); if (FM.history) FM.history.commit(); FM.requestRender(); }

  /* ---------- drawing ---------- */
  function draw() {
    const l = layer(), m = mask(), cv = preview();
    if (!l || !m || !cv || !overlay) { FM.maskTool.stop(); return; }
    if (m !== seedOf) reseed(m);   // the scene was replaced under us (undo/redo, project load)
    else followPlayhead(m);         // …or the playhead moved on an animated path (queue 690)
    /* Placed through the shared helper (queue 561) — this overlay is a child of the zoomed wrap, and
       writing a SCREEN measurement into its CSS box applied the zoom twice. Measured here before the
       fix: ratio 1.00 / 2.00 / 4.00 with offsets 0,0 / 0,89 / 720,1200. See FM.placeOverlayOnCanvas. */
    const r = FM.placeOverlayOnCanvas(overlay, cv);
    const dpr = window.devicePixelRatio || 1, W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    const g = overlay.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    const k = dispScale();
    const map = p => { const o = FM.projectToOverlay(cv, p[0], p[1]); return [o.x, o.y]; };   // queue 561: through the crop origin, same as the point editor
    tm2Read();   // #1255 TL1: the TM2 panel's X and Y follow the chosen point
    if (!pts.length) return;
    if (tm2On() && tm2Marks(g, map)) return;   // #1255 TL1: under TM2, the board's marks
    // #1255, the new light look: under the light UI the marks take the vermilion cut, not the old teal.
    const LT = document.documentElement.getAttribute('data-ui') === 'light';
    const CT = document.documentElement.getAttribute('data-ui') === 'cutline';   // #1255 (the design review's L7): Cutline dark marks in its --focus
    const AC = LT ? '#d9411f' : CT ? '#ffb29f' : '#29d9bb', ACR = LT ? '217,65,31' : CT ? '255,178,159' : '41,217,187', RIM = LT ? '#3a1408' : CT ? '#2a0d06' : '#06231d';
    // filled preview of the reveal region (real curve, smooth flags honoured)
    g.beginPath();
    FM.buildSubPath(g, pts, closed, map);
    g.fillStyle = 'rgba(' + ACR + ',.14)';
    if (closed) g.fill();
    g.strokeStyle = 'rgba(' + ACR + ',.95)'; g.lineWidth = 1.5; g.stroke();
    // edge insert rings (edit mode only) — sit ON the curve
    if (closed) {
      g.lineWidth = 1.25;
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const mp = FM.subPathMidpoint(pts, i, true), q = map(mp);
        g.beginPath(); g.arc(q[0], q[1], 3.5, 0, 6.2832);
        g.fillStyle = 'rgba(10,14,20,.85)'; g.fill(); g.stroke();
      }
    }
    // vertices: smooth → round, corner → square; selected → green; in pen mode the first point is a
    // hollow ring you tap to close.
    pts.forEach((p, pi) => {
      const q = map(p), isSel = pi === sel, smooth = p[2] === 1;
      const closeTarget = !closed && pi === 0 && pts.length >= 3;
      g.beginPath();
      if (closeTarget) { g.arc(q[0], q[1], 8, 0, 6.2832); g.fillStyle = 'rgba(10,14,20,.6)'; g.fill(); g.lineWidth = 2; g.strokeStyle = AC; g.stroke(); return; }
      if (smooth) g.arc(q[0], q[1], isSel ? 6 : 5, 0, 6.2832);
      else g.rect(q[0] - (isSel ? 5.5 : 4.5), q[1] - (isSel ? 5.5 : 4.5), isSel ? 11 : 9, isSel ? 11 : 9);
      g.fillStyle = isSel ? AC : (LT ? '#fffcf6' : '#c7d2e2'); g.fill();
      g.strokeStyle = RIM; g.lineWidth = 1.5; g.stroke();
    });
  }
  function loop() { if (!active) return; draw(); raf = requestAnimationFrame(loop); }

  /* ---------- hit testing (project px) ---------- */
  function nearestPoint(pp) {
    const thr = 16 / dispScale(); let best = -1, bd = thr;
    pts.forEach((p, pi) => { const d = Math.hypot(p[0] - pp.x, p[1] - pp.y); if (d < bd) { bd = d; best = pi; } });
    return best;
  }
  function nearestMid(pp) {
    if (!closed) return -1;
    const thr = 16 / dispScale(); let best = -1, bd = thr, n = pts.length;
    for (let i = 0; i < n; i++) {
      const mp = FM.subPathMidpoint(pts, i, true), d = Math.hypot(mp[0] - pp.x, mp[1] - pp.y);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /* ---------- point ops ---------- */
  function delPoint(pi) {
    const min = closed ? 3 : 1;
    if (pts.length <= min) { if (FM.toast) FM.toast(closed ? 'A mask needs at least 3 points' : 'Tap the canvas to start drawing'); return; }
    pts.splice(pi, 1);
    if (sel === pi) sel = Math.max(0, pi - 1); else if (sel > pi) sel--;
    commit(); updateBar();
  }
  function toggleSmooth(pi) {
    const p = pts[pi]; if (!p) return;
    if (p[2] === 1) p.length = 2; else { p[2] = 1; p.length = 3; }
    commit();
  }
  function closePath() {
    if (pts.length < 3) { if (FM.toast) FM.toast('Add at least 3 points first'); return; }
    closed = true; sel = -1; commit(); updateBar();
    if (FM.toast && !tm2On()) FM.toast('Mask closed. Drag points to reshape');   // #1255 TL1 (rule 14): TM2's panel says it, so no how-to
  }

  /* ---------- pointer ---------- */
  /* ⚠️ A TAP TO SELECT A POINT IS NOT A DRAG (queue 690). onMove put the point AT THE FINGER on every move, with no slop,
     and the hit radius is a deliberate 16px — a fingertip never lands dead centre. A real finger always trembles a pixel
     while it is down, and the browser reports that as a move, so a TAP just to select a point (for Smooth / Corner, Delete
     or the nudge pad, which only appear once one is selected) jumped it to wherever the fingertip had landed — measured
     with a trusted touch 12px off the point: 11 screen px, 73 project px — and the release wrote that into undo.
     Now a grab records where the finger went down and where the point WAS, ignores a touch until it has travelled
     GRAB_SLOP px (the keyframe diamonds' own KF_DRAG_SLOP, v16.94 — the same fault, fixed there first), and then moves
     the point by how far the finger has travelled, never to where it is. A mouse does not tremble, so it keeps every
     pixel. A point the PEN has just dropped is the exception: it was placed under the finger on purpose, "let the
     finger fine-tune it", so it still follows the fingertip exactly as before. */
  const GRAB_SLOP = 6;
  function grab(e, pi, pp) {
    const p = pts[pi];
    return { pi: pi, sx: e.clientX, sy: e.clientY, px: pp.x, py: pp.y, ox: p ? p[0] : pp.x, oy: p ? p[1] : pp.y,
             slop: e.pointerType === 'mouse' ? 0 : GRAB_SLOP, moved: false };
  }
  /* ⚠️ ONE FINGER AT A TIME (queue 690, real input). A second finger that landed while the first was still down went
     through the whole press path: in PEN mode it dropped a NEW point where it touched and took the drag over, so both
     fingers then pulled that stray point back and forth and each lift committed it — a pinch to look closer left a
     point on his mask every time (the draw tool had exactly this, #165.3b). While the first finger's capture is live
     (a real touch only: a synthetic pointer cannot be captured, so no synthetic path changes), every other finger's
     press, moves and lift are ignored. That stops the stray point and the takeover; it does not undo the first finger's
     own press, so a pinch still leaves the point the first finger dropped (whether two fingers should take that back,
     as the draw tool's #165.3b does, is a separate call). */
  function otherFinger(e) {
    return !!(drag && drag.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== drag.pid && overlay && overlay.hasPointerCapture && overlay.hasPointerCapture(drag.pid));
  }
  function own(e) { if (drag) { drag.pid = e.pointerId; drag.kind = e.pointerType; } }
  function onDown(e) {
    if (!active) return;
    e.preventDefault(); e.stopPropagation();
    if (otherFinger(e)) return;
    { const m0 = mask(); if (m0 && m0 === seedOf) followPlayhead(m0); }   // a press straight after a scrub, before the next frame
    const pp = evtToProj(e);
    const P = proj(), cp = { x: clamp(pp.x, 0, P.width), y: clamp(pp.y, 0, P.height) };
    if (!closed) {
      // PEN: tap the first point to close, otherwise drop a new point and let the finger fine-tune it.
      if (pts.length >= 3) { const q = pts[0], d = Math.hypot(q[0] - pp.x, q[1] - pp.y); if (d <= 16 / dispScale()) { closePath(); return; } }
      const hit = nearestPoint(pp);
      if (hit >= 0) { drag = grab(e, hit, pp); sel = hit; }
      else { pts.push([cp.x, cp.y]); sel = pts.length - 1; drag = { pi: sel, follow: true }; dirty = true; flush(); FM.requestRender(); updateBar(); }
      draw();
      try { overlay.setPointerCapture(e.pointerId); } catch (_) {}
      own(e);
      return;
    }
    // EDIT
    const hp = nearestPoint(pp);
    if (hp >= 0) {
      const now = performance.now();
      if (now - lastTap.t < 350 && lastTap.pi === hp) { lastTap = { t: 0, pi: -1 }; delPoint(hp); return; }
      lastTap = { t: now, pi: hp };
      sel = hp; drag = grab(e, hp, pp); updateBar(); draw();
      try { overlay.setPointerCapture(e.pointerId); } catch (_) {}
      own(e);
      return;
    }
    const hm = nearestMid(pp);
    if (hm >= 0) {
      const a = pts[hm], b = pts[(hm + 1) % pts.length];
      const mp = FM.subPathMidpoint(pts, hm, true);
      const np = (a[2] === 1 || b[2] === 1) ? [mp[0], mp[1], 1] : [mp[0], mp[1]];
      pts.splice(hm + 1, 0, np); sel = hm + 1; drag = grab(e, sel, pp);   // it sits on the curve, not under the finger
      dirty = true; flush(); FM.requestRender(); updateBar(); draw();
      try { overlay.setPointerCapture(e.pointerId); } catch (_) {}
      own(e);
      return;
    }
    sel = -1; updateBar(); draw();
  }
  function onMove(e) {
    if (!active || !drag) return;
    if (otherFinger(e)) return;
    e.preventDefault();
    const P = proj(), pp = evtToProj(e), p = pts[drag.pi];
    if (!p) return;
    if (drag.follow) { p[0] = clamp(pp.x, 0, P.width); p[1] = clamp(pp.y, 0, P.height); }   // a point the pen just dropped
    else {
      // queue 690: nothing until the finger really travels, then by how far it has — see grab()
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < drag.slop) return;
      drag.moved = true;
      p[0] = clamp(drag.ox + (pp.x - drag.px), 0, P.width); p[1] = clamp(drag.oy + (pp.y - drag.py), 0, P.height);
    }
    dirty = true; flush(); FM.requestRender();
  }
  function onUp(e) {
    if (drag && !otherFinger(e)) { drag = null; if (FM.history) FM.history.commit(); try { overlay.releasePointerCapture(e.pointerId); } catch (_) {} }
  }
  function onResize() { if (active) draw(); }

  /* ---------- bottom bar ---------- */
  function mkBtn(label, cls) {
    const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label;
    b.style.cssText = 'min-height:40px;min-width:40px;border:1px solid var(--line);background:var(--panel-2);color:var(--text);border-radius:999px;padding:8px 16px;font-size:13px;cursor:pointer;';
    return b;
  }
  function updateBar() {
    if (!bar) return;
    bar.innerHTML = '';
    /* (#1255, his words of 23 Nov: "There shouldn't be any explanations like that". The bar began with a line that changed with the mask:
       "Tap to add mask points", "Tap the first point to close", "Drag points · tap an edge to add · double-tap to delete". It holds its
       buttons only now.) */
    if (!closed) {
      if (sel >= 0 && pts.length) { const del = mkBtn('Delete', 'mk-del'); del.addEventListener('click', () => delPoint(sel)); bar.appendChild(del); }
      const close = mkBtn('Close path', 'mk-close');
      if (pts.length < 3) close.disabled = true, close.style.opacity = '.45';
      close.addEventListener('click', closePath); bar.appendChild(close);
    } else {
      if (sel >= 0) {
        const sm = mkBtn(pts[sel] && pts[sel][2] === 1 ? 'Corner' : 'Smooth', 'mk-smooth');
        sm.addEventListener('click', () => { toggleSmooth(sel); updateBar(); });
        const del = mkBtn('Delete', 'mk-del');
        del.addEventListener('click', () => delPoint(sel));
        bar.appendChild(sm); bar.appendChild(del);
      }
    }
    /* THE PRECISION PAD (queue 321, clause 2). Ezra: *"make it when editing the mask and where it
       actually masks, you can use the touch pad thing like when editing points on a shape"*.
       Shown only when a point is SELECTED, because that is the thing it moves — with nothing selected
       there is no "the point" and a pad that silently did nothing would be worse than no pad. Its feel
       comes from FM.nudgePad, the same function the drawing bar's uses, so the two cannot be retuned
       apart. Nudging a point is an ordinary edit: it goes through the same write path a drag does, so
       it keyframes, undoes and saves identically. */
    if (sel >= 0 && pts && pts[sel]) {
      const pad = document.createElement('div');
      pad.className = 'mk-pad';
      pad.title = 'Swipe here to move the selected point precisely';
      pad.style.cssText = 'flex:1 1 90px;min-width:70px;max-width:180px;min-height:40px;border:1px dashed var(--line);border-radius:12px;background:var(--panel-2);display:flex;align-items:center;justify-content:center;text-align:center;touch-action:none;cursor:grab;';
      pad.insertAdjacentHTML('beforeend', FM.PAD_MARK || '');   // #1255: the drawn mark every swipe pad wears, where "Swipe to nudge" stood; its title and its name keep the words
      pad.setAttribute('role', 'group'); pad.setAttribute('aria-label', 'Swipe here to move the selected point precisely');
      bar.appendChild(pad);
      FM.nudgePad(pad, {
        get: () => (pts[sel] ? [pts[sel][0], pts[sel][1]] : null),
        set: (x, y) => {
          const P = FM.scene.project;
          const p2 = pts[sel]; if (!p2) return;
          p2[0] = Math.max(0, Math.min(P.width, x));
          p2[1] = Math.max(0, Math.min(P.height, y));
          dirty = true; flush(); FM.requestRender(); draw();
        },
        // COMMIT ON RELEASE (queue 741, hunt MEDIUM #24): a drag commits on pointerup; the pad only flushed, so an undo after a
        // nudge undid the PREVIOUS edit and the resync threw the nudge away. The same write path now ends the same way.
        end: () => { if (FM.history) FM.history.commit(); },
      });
    }

    const done = mkBtn('Done', 'mk-done');
    done.style.cssText += 'background:var(--accent);border-color:var(--accent);color:#06231d;font-weight:700;';
    done.addEventListener('click', () => FM.maskTool.stop());
    bar.appendChild(done);
    tm2Dress();   // #1255 TL1: under the look, in Full, the bar is the TM2 panel
  }

  /* ═══ #1255 TL1 · TM2, THE MASK PANEL WITH A BIG PAD (1255-PICKS.md line 210, his words: "I guess TM2 is perfect."; boards
     editor2/TM2-dark-phone and editor2/TM-REC-{light-phone,dark-desk,light-desk}). The mask stays a tile in the effects menu;
     this is only the screen that edits it. Under the new look, in the Full editor (FM._fullLook), the bar is the board's panel:
     on a phone it rises in the inspector's place (the inspector sheet hidden under it, the picture in its place); on a computer it
     is the card in the inspector card's place. Its head is Mask and the count of points; the chosen point's type is one row of
     two, Smooth or Corner (the chosen side the paper chip in Dark, the ink chip in Light), with Delete beside it in the rose;
     the pad (FM.nudgePad, today's) is the big one, with the point's X and Y; Done closes it. While a shape is still being drawn,
     Close path stands where Smooth or Corner will be. With no point chosen the row and the pad stay, still, so nothing jumps.
     Today's buttons keep their handlers (the row presses today's Smooth or Corner, which toggles and commits); the bar's own
     inline look is outranked only under the look's rules (tools/look/layout/sketch-crop-mask.css, body.n-tm2), and the new
     parts carry `hidden`. On the picture the marks are the board's: the outline white over a dark edge, the chosen point the
     vermilion (rule 41: the canvas selection). With the look off, or in Simple, nothing here is on screen. ═══ */
  const TM2_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  const TM2_ICO = {
    smooth: TM2_SVG + '<path d="M3.5 18.5C6 10 18 10 20.5 18.5"/><circle cx="12" cy="12.1" r="2.3"/></svg>',
    corner: TM2_SVG + '<path d="M3.5 19 12 8.2 20.5 19"/><rect x="9.7" y="5.9" width="4.6" height="4.6" rx=".7"/></svg>',
  };
  let tm2 = null, tm2Placed = false;
  function tm2On() { return document.body.classList.contains('n-tm2'); }
  function tm2Arm() {
    tm2 = null;
    document.body.classList.toggle('n-tm2', !!(FM._fullLook && FM._fullLook()));
    tm2Place();
    if (!tm2Placed) { tm2Placed = true; window.addEventListener('resize', function () { if (active && tm2On()) tm2Place(); }); }
  }
  /* a phone: the panel never covers the stage (the mask's marks keep their place); past the stage's foot it scrolls */
  function tm2Place() {
    if (!bar) return;
    const st = document.getElementById('stage'), desk = !!(window.matchMedia && window.matchMedia('(min-width: 701px)').matches);
    if (!tm2On() || desk || !st) { bar.style.removeProperty('--n-tm-max'); return; }
    bar.style.setProperty('--n-tm-max', Math.max(120, Math.round(window.innerHeight - st.getBoundingClientRect().bottom)) + 'px');
  }
  function tm2Dress() {
    if (!bar || !tm2On()) { tm2 = null; return; }
    const mk = function (tag, cls, html) { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; e.hidden = true; bar.appendChild(e); return e; };   // fixed strings only
    const n = pts ? pts.length : 0, p = (sel >= 0 && pts && pts[sel]) ? pts[sel] : null;
    tm2 = { x: null, y: null };
    tm2.title = mk('div', 'n-tm-t', '<b>Mask</b><span class="n-tm-n"></span>');
    tm2.title.querySelector('.n-tm-n').textContent = n ? n + ' point' + (n === 1 ? '' : 's') : '';
    mk('i', 'n-tm-b1');
    mk('span', 'n-tm-l n-tm-l1', 'Point');
    if (closed) {
      const seg = mk('div', 'n-tm-seg', '<button type="button" class="n-tm-smooth" role="radio">' + TM2_ICO.smooth + '<span>Smooth</span></button>' +
        '<button type="button" class="n-tm-corner" role="radio">' + TM2_ICO.corner + '<span>Corner</span></button>');
      seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Point type');
      const smooth = !!(p && p[2] === 1);
      [['.n-tm-smooth', !!p && smooth], ['.n-tm-corner', !!p && !smooth]].forEach(function (q) {
        const b = seg.querySelector(q[0]); b.classList.toggle('on', q[1]); b.setAttribute('aria-checked', q[1] ? 'true' : 'false'); b.disabled = !p;
      });
      seg.addEventListener('click', function (e) {
        const b = e.target.closest('button'); if (!b || b.disabled) return;
        const want = b.classList.contains('n-tm-smooth'), now = !!(pts && pts[sel] && pts[sel][2] === 1);
        if (want !== now) { const t = bar.querySelector('.mk-smooth'); if (t) t.click(); }
      });
    }
    if (!bar.querySelector('.mk-del')) { const d0 = mk('button', 'n-tm-del0', 'Delete'); d0.type = 'button'; d0.disabled = true; }
    mk('i', 'n-tm-b2');
    mk('span', 'n-tm-l n-tm-l2', 'Nudge');
    const pad = bar.querySelector('.mk-pad');
    if (pad) {
      pad.removeAttribute('title');   // rule 14: its hover line said how to use it; its name for a screen reader (aria-label) stays
      const rd = document.createElement('span'); rd.className = 'n-tm-rd'; rd.hidden = true;
      rd.innerHTML = '<b>X</b><span class="n-tm-x"></span> <b>Y</b><span class="n-tm-y"></span>';
      pad.appendChild(rd);
    } else mk('div', 'n-tm-pad0', FM.PAD_MARK || '');
    mk('div', 'n-tm-xy', '<span class="n-tm-f"><b>X</b><span class="n-tm-x"></span></span><span class="n-tm-f"><b>Y</b><span class="n-tm-y"></span></span>');
    mk('i', 'n-tm-b3');
    tm2Read();
  }
  function tm2Read() {
    if (!tm2 || !bar) return;
    const p = (sel >= 0 && pts && pts[sel]) ? pts[sel] : null;
    const x = p ? String(Math.round(p[0])) : '', y = p ? String(Math.round(p[1])) : '';
    if (x === tm2.x && y === tm2.y) return;
    tm2.x = x; tm2.y = y;
    bar.querySelectorAll('.n-tm-x').forEach(function (e) { e.textContent = x; });
    bar.querySelectorAll('.n-tm-y').forEach(function (e) { e.textContent = y; });
  }
  /* the board's marks on the picture (they sit on footage, so white in both looks): the outline over a dark edge, a faint fill;
     the insert rings dark with a white edge; a corner a white square, a smooth point a white round; the chosen point the
     vermilion, white edged; while drawing, the first point a ring to close on */
  function tm2Marks(g, map) {
    const acc = document.documentElement.getAttribute('data-ui') === 'light' ? '#c63c1b' : '#ff5a36';
    g.save();
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath(); FM.buildSubPath(g, pts, closed, map);
    g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 3.5; g.stroke();
    if (closed) { g.fillStyle = 'rgba(255,255,255,.08)'; g.fill(); }
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.stroke();
    if (closed) {
      for (let i = 0; i < pts.length; i++) {
        const q = map(FM.subPathMidpoint(pts, i, true));
        g.beginPath(); g.arc(q[0], q[1], 3.5, 0, 6.2832);
        g.fillStyle = 'rgba(10,9,8,.85)'; g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = 1.25; g.stroke();
      }
    }
    pts.forEach(function (p, pi) {
      const q = map(p), isSel = pi === sel, smooth = p[2] === 1;
      g.beginPath();
      if (!closed && pi === 0 && pts.length >= 3) { g.arc(q[0], q[1], 8, 0, 6.2832); g.fillStyle = 'rgba(10,9,8,.6)'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.stroke(); return; }
      const half = isSel ? 5.5 : 4.5;
      if (smooth) g.arc(q[0], q[1], isSel ? 6.5 : 5, 0, 6.2832);
      else g.rect(q[0] - half, q[1] - half, half * 2, half * 2);
      g.fillStyle = isSel ? acc : '#ffffff'; g.fill();
      g.strokeStyle = isSel ? '#ffffff' : 'rgba(10,9,8,.9)'; g.lineWidth = isSel ? 2 : 1.5; g.stroke();
    });
    g.restore();
    return true;
  }

  function teardown() {
    active = null; drag = null; pts = null; sel = -1; seedOf = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    window.removeEventListener('resize', onResize);
    if (overlay && overlay.parentElement) overlay.parentElement.removeChild(overlay); overlay = null;
    if (bar && bar.parentElement) bar.parentElement.removeChild(bar); bar = null;
    document.body.classList.remove('n-tm2'); tm2 = null;   // #1255 TL1: the TM2 panel goes with the editor
    const fab = document.getElementById('add-fab');
    if (fab && fab._mkDisp !== undefined) { fab.style.display = fab._mkDisp; delete fab._mkDisp; }
  }

  FM.maskTool = {
    /* Seams for the suite (queue 321). The precision pad only exists while a point is SELECTED, and
       selection happens by hitting a 12px vertex on a canvas overlay — synthesising that is testing the
       hit-test, not the pad. These reach the same state the finger does and nothing more: one sets the
       selection, the other reads the working points back. */
    _select(i) { sel = (i == null ? -1 : i); updateBar(); draw(); },
    _points() { return pts ? pts.map(p => p.slice()) : []; },
    isActive() { return !!active; },
    layerId() { return active ? active.layerId : null; },
    maskId() { return active ? active.maskId : null; },
    open(layerId, maskId) {
      if (active) this.stop();
      // No viewport reset here any more (queue 742, hunt MEDIUM #25): the overlay has been placed by FM.placeOverlayOnCanvas and drawn
      // through FM.projectToOverlay since queue 561, both zoom-aware, and the hit radius is 16 / dispScale(). draw-tool dropped the
      // same reset in v8.01. Opening the mask editor on a zoomed-in canvas keeps the zoom he set.
      const l = FM.scene.layers.find(x => x.id === layerId);
      const m = l && l.masks ? l.masks.find(mm => mm && mm.id === maskId) : null;
      if (!l || !m) { if (FM.toast) FM.toast('Mask not found'); return; }
      if (FM.playing && FM.pause) FM.pause();
      if (FM.selectLayer) FM.selectLayer(l.id);
      active = { layerId, maskId };
      dirty = false;
      pts = seedPts(m); seedT = FM.time;
      // Empty → PEN. Existing points that the mask marks closed → EDIT. (A lone <3-point path stays pen.)
      closed = pts.length >= 3 && m.closed !== false;
      if (!isAnim() && !Array.isArray(m.path)) m.path = pts;   // seed a static path so pen edits are live
      sel = -1; seedOf = m; seedK = keysOf(m);
      if (isAnim() && FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();   // its keyframes can be taken from now on (js/inspector.js kfScope), and rest again after stop()
      /* A double-tap deletes a point, and `lastTap` is module state that outlived the editor: close
         the editor and reopen it inside 350ms, tap the point that happened to share an index with the
         last one you touched, and it vanished. Nothing about the previous session should carry in. */
      lastTap = { t: 0, pi: -1 };
      const wrap = document.getElementById('canvas-wrap');
      overlay = document.createElement('canvas'); overlay.id = 'mask-overlay';
      overlay.style.cssText = 'position:absolute;z-index:44;touch-action:none;cursor:crosshair;';
      wrap.appendChild(overlay);
      overlay.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
      window.addEventListener('resize', onResize);
      bar = document.createElement('div'); bar.id = 'mask-bar';
      bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:max(18px,env(safe-area-inset-bottom));z-index:60;display:flex;align-items:center;gap:8px;background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:8px 10px;box-shadow:0 6px 24px rgba(0,0,0,.5);max-width:94vw;';   // even padding: the bar holds its buttons only (#1255; the 16 px on the left was the gesture line's)
      document.body.appendChild(bar);
      tm2Arm();   // #1255 TL1: under the look, in Full, the bar is the TM2 panel
      // The green add-FAB shares the bottom strip and sat exactly over the Done pill at 380px — a user
      // finishing a mask hit + and opened the Add sheet mid-edit. Park it while the editor owns the
      // bottom of the screen (same as motion-path.js).
      const fab = document.getElementById('add-fab');
      if (fab) { fab._mkDisp = fab.style.display; fab.style.display = 'none'; }
      updateBar();
      loop();
      FM.requestRender();
      if (FM.toast && !tm2On()) FM.toast(closed ? 'Editing mask path' : 'Tap on the canvas to draw a mask', 2200);   // #1255 TL1 (rule 14): TM2's panel names it
    },
    stop() {
      if (!active) return;
      // Only persist if something actually changed — live edits already flushed + committed as they
      // happened, so an unconditional flush here just re-upserts, and on an untouched animated path it
      // would inject a keyframe at the playhead the user never asked for.
      if (dirty) { flush(); if (FM.history) FM.history.commit(); }
      const keyed = isAnim();
      teardown();
      if (keyed && FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
      FM.requestRender();
      if (FM.canvasEdit && FM.canvasEdit.update) FM.canvasEdit.update();
      if (FM.inspector && FM.inspector.refresh) FM.inspector.refresh();
    },
    redraw() { if (active) draw(); },
    // Called by history.restore() the moment FM.scene.layers is swapped, so the editor follows an undo
    // instead of holding the pre-undo path. draw() checks the same thing every frame, which covers any
    // other route that replaces the scene; this call exists so there is no window at all — a drag
    // starting before the next animation frame would otherwise still write the stale array back.
    // Returns true if it had to do something (used by the suite).
    resync() {
      if (!active) return false;
      const m = mask();
      if (!m) { FM.maskTool.stop(); return true; }     // the layer or the mask did not survive the swap
      if (m === seedOf) return false;
      reseed(m); if (overlay) draw();
      return true;
    },
  };
})(window.FM);
