/* FreeMotion — Motion path: on-canvas trajectory editor for position keyframes.
 * Draws the layer's REAL evaluated (x,y) trajectory (evalProp sampled over the union keyframe span,
 * so spatial-tangent curves show live), a draggable dot at each keyframe time in the UNION of the
 * x/y keyframe times, and — for the selected dot — its bezier tangent handles.
 * Tangent convention (must match scene.js evalProp + smoothPathTangents): k.ti / k.to are ×3 Hermite
 * tangents — the VELOCITY at the keyframe, /3. Bezier↔Hermite (m = 3(c1−c0) at the start, 3(c3−c2) at
 * the end) puts the outgoing control point at P1 = v + to but the incoming one at P2 = v − ti, so the
 * in-handle draws/drags at v − ti (a smooth keyframe, ti === to, then shows its two handles COLLINEAR
 * on opposite sides of the dot, as it must). A zero-length handle sits under its dot and is NOT
 * hit-testable (the dot wins, so a fresh path is still draggable) — "Smooth path" is the entry point
 * that pulls tangents out for adjusting.
 * Unparented layers only: their x/y are project px, the same space the preview canvas draws in, so
 * screen<->project mapping is just the display scale (a parented layer's x/y live in parent space).
 * The overlay is placed over the PREVIEW CANVAS (FM.placeOverlayOnCanvas, queue 770) — above 1.35x that canvas is a
 * crop of the comp, and positions go through FM.projectToOverlay, which knows the crop origin. A keyframe positioned
 * outside what is on screen is off-overlay and not grabbable; move it via Move & Transform instead.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const EPS = 1e-3;           // keyframe-time tolerance — same as scene.js upsert/hasKeyframeAt
  let activeId = null;        // layer id being edited
  let overlay = null, bar = null, raf = 0;
  let selT = null;            // selected dot's keyframe TIME (identity survives external kf edits)
  let drag = null;            // { kind: 'dot'|'in'|'out', t, did }

  const preview = () => document.getElementById('preview');
  function layer() { return activeId ? FM.scene.layers.find(l => l.id === activeId) : null; }

  // CSS px per PROJECT px — the SIZE of things drawn on the overlay scales by this; POSITIONS go through
  // FM.projectToOverlay, which also subtracts the crop origin once the preview is zoomed past 1.35x (queue 770).
  function dispScale() { return FM.previewDispScale ? FM.previewDispScale() : 1; }   // CSS px per PROJECT px
  function evtToProj(e) {
    return FM.eventToProject(e);   // shared conversion: honours the preview's render scale and crop origin
  }
  function clampN(v) { v = +v; return isFinite(v) ? Math.max(-32768, Math.min(32768, v)) : 0; }
  function r2(v) { return Math.round(v * 100) / 100; }

  function axisKf(l, key) { const p = l.transform[key]; return (FM.isAnimated(p) && p.kf.length) ? p.kf : null; }
  function unionTimes(l) {
    const out = [];
    ['x', 'y'].forEach(key => {
      const kf = axisKf(l, key);
      if (kf) kf.forEach(k => { const t = +k.t; if (isFinite(t) && !out.some(u => Math.abs(u - t) < EPS)) out.push(t); });
    });
    return out.sort((a, b) => a - b);
  }
  function kfAt(l, key, t) { const kf = axisKf(l, key); return kf ? kf.find(k => Math.abs(k.t - t) < EPS) : null; }
  function posAt(l, t) { return { x: clampN(FM.evalProp(l.transform.x, t)), y: clampN(FM.evalProp(l.transform.y, t)) }; }
  function tanAt(l, t) {
    // Number.isFinite semantics, same as evalProp's guard — the coercing global isFinite accepted a
    // crafted string tangent ("500"), so the editor drew a handle the renderer ignores.
    const kx = kfAt(l, 'x', t), ky = kfAt(l, 'y', t), n = v => (typeof v === 'number' && isFinite(v)) ? v : 0;
    return { ix: n(kx && kx.ti), iy: n(ky && ky.ti), ox: n(kx && kx.to), oy: n(ky && ky.to) };
  }

  // A tangent needs a keyframe to live on. Animated axis missing a kf at this union time → upsert its
  // current evaluated value (setProp). Fully static axis → seed a single-kf animated prop with the
  // static value (identical render; a lone kf evaluates to a constant).
  function ensureKf(l, key, t) {
    const tr = l.transform, p = tr[key];
    if (FM.isAnimated(p)) {
      let k = kfAt(l, key, t);
      if (!k) { FM.setProp(tr, key, clampN(FM.evalProp(p, t)), t); k = kfAt(l, key, t); }
      return k;
    }
    /* ⚠️ queue 834 (u10): SEED A KEYFRAME AT EVERY DOT, not one at this time. A lone keyframe evaluates to
       a constant, so with x still static and y keyframed, every dot shared the SAME x — dragging one dot
       sideways slid the whole path as one, and the axis quietly became a single constant keyframe. Each
       dot needs its own keyframe on that axis before it can be moved independently, which is the point of
       a path editor. The value is the static one at every time, so the render is identical until he
       actually drags something. */
    const v0 = (typeof p === 'number' && isFinite(p)) ? p : 0;
    const at = unionTimes(l);
    const times = (at && at.length) ? at.slice() : [t];
    if (times.indexOf(t) < 0) { times.push(t); times.sort((a, b) => a - b); }
    tr[key] = { kf: times.map(tt => ({ t: tt, v: v0, e: 'linear' })) };
    if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
    return kfAt(l, key, t) || tr[key].kf[0];
  }

  /* #1385 E1: a press that would change nothing reads dimmed (class dim, aria-disabled, as the view bar's limits do): Smooth path
     below three points on both axes, Straighten when no point has a handle. The old bar and the look's row alike. Written only
     when it changes, since draw() runs every frame.
     #1389 (1): and it says why, as its title and, pressed, in a toast (pathAct): it can still be pointed at and reached with Tab. */
  const WHY_NOT = { smooth: 'Smooth path needs 3 points', straight: 'Straighten needs a curved path' };
  function dimBtn(b, off, why) {
    if (!b || b.classList.contains('dim') === off) return;
    b.classList.toggle('dim', off);
    if (off) { b.setAttribute('aria-disabled', 'true'); b.title = why; } else { b.removeAttribute('aria-disabled'); b.removeAttribute('title'); }
    b.style.opacity = off ? '.38' : '';
  }
  function syncPathBtns(l) {
    const n = key => (axisKf(l, key) || []).length;
    const noSmooth = n('x') < 3 && n('y') < 3;
    const noStraight = !['x', 'y'].some(key => (axisKf(l, key) || []).some(k => k.ti !== undefined || k.to !== undefined));
    if (bar) { dimBtn(bar.querySelector('.mp-smooth'), noSmooth, WHY_NOT.smooth); dimBtn(bar.querySelector('.mp-straight'), noStraight, WHY_NOT.straight); }
    if (MP.sm && MP.sm.isConnected) dimBtn(MP.sm, noSmooth, WHY_NOT.smooth);
    if (MP.st && MP.st.isConnected) dimBtn(MP.st, noStraight, WHY_NOT.straight);
  }

  /* ---------- drawing ---------- */
  function draw() {
    const l = layer(), cv = preview();
    if (!l || l.parent || !cv || !overlay) { FM.motionPath.stop(); return; }
    const times = unionTimes(l);
    if (!times.length) { FM.motionPath.stop(); return; }
    syncPathBtns(l);   // #1385 E1
    /* PLACED AND MAPPED BY THE SHARED PAIR (queue 770, hunt MEDIUM #43 — the queue 561 bug in a third place). This overlay
       covered the wrapper and mapped points with its own offset and scale; above 1.35x the preview is a CROP whose (0,0)
       is project (__fmOX, __fmOY), so every dot and handle sat off the layer once you zoomed in. FM.placeOverlayOnCanvas
       puts the overlay over the preview's box and FM.projectToOverlay knows the crop origin — the same two the point
       editor, the mask editor and the crop tool use since v15.04. */
    const r = FM.placeOverlayOnCanvas(overlay, cv);   // wrapper-space box, screen-space rect back
    const dpr = window.devicePixelRatio || 1, W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    const g = overlay.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    const map = p => { const o = FM.projectToOverlay(cv, p.x, p.y); return [o.x, o.y]; };
    if (FM.toolRow && FM.toolRow.on()) { drawLook(g, l, times, map); mpSync(l, times); return; }   // #1255 TL2: TP2's drawing (below)
    // #1255, the new light look: under the light UI the path takes the vermilion cut, not the old teal.
    const LT = document.documentElement.getAttribute('data-ui') === 'light';
    const CT = document.documentElement.getAttribute('data-ui') === 'cutline';   // #1255 (the design review's L7)
    const AC = LT ? '#d9411f' : CT ? '#ffb29f' : '#29d9bb', RIM = LT ? '#3a1408' : CT ? '#2a0d06' : '#06231d';
    // trajectory — sample the REAL evaluated path so Hermite curves (and eases) show live
    const t0 = times[0], t1 = times[times.length - 1], span = t1 - t0;
    if (span > 0) {
      const N = Math.max(48, Math.min(240, Math.round(span * 90)));
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const q = map(posAt(l, t0 + span * i / N));
        if (i === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]);
      }
      /* #1386 MP1: under the look (Dark's cutline, Light) the path is the look's accent over a dark halo, read over white text and black
         alike; Dark's pale rgba(255,178,159) vanished over white. With the look off, today's teal alone */
      if (LT || CT) { g.strokeStyle = N_HALO; g.lineWidth = 4; g.stroke(); }
      g.strokeStyle = (LT || CT) ? trowAccent() : 'rgba(41,217,187,.95)'; g.lineWidth = 1.5; g.stroke();
    }
    // tangent handles for the selected dot (under the dots so dots stay tappable)
    const selLive = selT != null && times.some(t => Math.abs(t - selT) < EPS);
    if (!selLive) selT = null;
    if (selT != null) {
      const p = posAt(l, selT), tn = tanAt(l, selT), q = map(p);
      const hi = map({ x: p.x - tn.ix, y: p.y - tn.iy });   // incoming control point is v − ti (see header)
      const ho = map({ x: p.x + tn.ox, y: p.y + tn.oy });
      g.strokeStyle = 'rgba(224,145,63,.9)'; g.lineWidth = 1.25;
      g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(hi[0], hi[1]); g.moveTo(q[0], q[1]); g.lineTo(ho[0], ho[1]); g.stroke();
      g.beginPath(); g.arc(ho[0], ho[1], 5, 0, 6.2832); g.fillStyle = '#e0913f'; g.fill(); g.strokeStyle = '#3a2408'; g.stroke();   // out = filled
      g.beginPath(); g.arc(hi[0], hi[1], 5, 0, 6.2832); g.fillStyle = 'rgba(10,14,20,.85)'; g.fill(); g.strokeStyle = '#e0913f'; g.stroke();   // in = hollow
    }
    // keyframe dots — the one at the playhead gets a ring
    const now = FM.time || 0;
    times.forEach(t => {
      const q = map(posAt(l, t)), isSel = selT != null && Math.abs(t - selT) < EPS;
      g.beginPath(); g.arc(q[0], q[1], isSel ? 7 : 6, 0, 6.2832);
      g.fillStyle = isSel ? AC : (LT ? '#fffcf6' : '#c7d2e2'); g.fill();
      g.strokeStyle = RIM; g.lineWidth = 1.5; g.stroke();
      if (Math.abs(t - now) < EPS) { g.beginPath(); g.arc(q[0], q[1], 10.5, 0, 6.2832); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5; g.stroke(); }
    });
  }
  function loop() { if (!activeId) return; draw(); raf = requestAnimationFrame(loop); }
  FM._motionPathDraw = draw;   // suite seam (queue 770)

  /* ---------- hit testing (project px; nearest of dots + the selected dot's handles wins) ---------- */
  function pick(pp) {
    const l = layer(), k = dispScale(), times = unionTimes(l);
    let best = null, bd = 20 / k;   // 20 CSS px radius = a 40px effective touch target
    times.forEach(t => { const p = posAt(l, t), d = Math.hypot(p.x - pp.x, p.y - pp.y); if (d < bd) { bd = d; best = { kind: 'dot', t: t }; } });
    if (selT != null && times.some(t => Math.abs(t - selT) < EPS)) {
      const p = posAt(l, selT), tn = tanAt(l, selT), thr = 20 / k, minOff = 8 / k;
      [['out', p.x + tn.ox, p.y + tn.oy, Math.hypot(tn.ox, tn.oy)],
       ['in', p.x - tn.ix, p.y - tn.iy, Math.hypot(tn.ix, tn.iy)]].forEach(h => {
        if (h[3] < minOff) return;   // zero-length handle hides under its dot — the dot must stay draggable
        const d = Math.hypot(h[1] - pp.x, h[2] - pp.y);
        if (d < thr && d < bd) { bd = d; best = { kind: h[0], t: selT }; }
      });
    }
    return best;
  }

  /* ---------- pointer ---------- */
  /* ⚠️ A TAP ON A DOT IS NOT A DRAG (queue 690). The toast tells him to "tap a dot for its handles", and a dot's hit
     radius is a deliberate 20px — but onMove set the keyframe to the FINGER on every move, with no slop, and a real
     finger always trembles a pixel while it is down. So that tap moved the keyframe to wherever the fingertip had landed:
     measured with a trusted touch 12px off the dot, 11 screen px, 73 project px, committed to undo on release.
     A dot now records where the finger went down and where the keyframe WAS, ignores a touch until it has travelled
     GRAB_SLOP px (the keyframe diamonds' KF_DRAG_SLOP, v16.94), and then moves by how far the finger has travelled.
     A mouse does not tremble, so it keeps every pixel. */
  const GRAB_SLOP = 6;
  /* ⚠️ ONE FINGER AT A TIME (queue 690, real input, round two). A second finger that landed while the first held a dot
     took the drag over when it hit another dot (that dot then moved by the first finger's distance from the second
     press), and wherever it landed its moves still reached onMove — a window listener — and dragged the held dot after
     it. While the first finger's capture is live (a real touch only: a synthetic pointer cannot be captured, so no
     synthetic path changes), every other finger's press, moves and lift are ignored — the mask pen's gate. */
  function otherFinger(e) {
    return !!(e && drag && drag.ptype === 'touch' && e.pointerType === 'touch' && e.pointerId !== drag.pid && overlay && overlay.hasPointerCapture && overlay.hasPointerCapture(drag.pid));
  }
  function onDown(e) {
    if (!activeId) return;
    e.preventDefault(); e.stopPropagation();
    if (otherFinger(e)) return;
    const l = layer(); if (!l) return;
    const pp = evtToProj(e);
    const hit = pick(pp);
    if (!hit) { if (selT != null) { selT = null; draw(); } return; }
    if (hit.kind === 'dot') selT = hit.t;
    drag = { kind: hit.kind, t: hit.t, did: false, pid: e.pointerId, ptype: e.pointerType };
    if (hit.kind === 'dot') {
      const o = posAt(l, hit.t);
      Object.assign(drag, { sx: e.clientX, sy: e.clientY, px: pp.x, py: pp.y, ox: o.x, oy: o.y, slop: e.pointerType === 'mouse' ? 0 : GRAB_SLOP });
    }
    draw();
    try { overlay.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function onMove(e) {
    if (!activeId || !drag) return;
    if (otherFinger(e)) return;
    e.preventDefault();
    const l = layer(); if (!l) return;
    const pp = evtToProj(e), px = clampN(pp.x), py = clampN(pp.y);
    if (drag.kind === 'dot') {
      // queue 690: nothing until the finger really travels, then by how far it has — see GRAB_SLOP above
      if (!drag.did && drag.slop && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < drag.slop) return;
      const nx = clampN(drag.ox + (pp.x - drag.px)), ny = clampN(drag.oy + (pp.y - drag.py));   // where the keyframe goes
      // moves the keyframes, never the playhead — FM.time is untouched by design.
      // ensureKf first: on an axis that is still a STATIC number, setProp would overwrite the static
      // value — every dot would move together on that axis. Seeding it as animated gives each dot its
      // own keyframe, which is the whole point of a path editor.
      ensureKf(l, 'x', drag.t); ensureKf(l, 'y', drag.t);
      FM.setProp(l.transform, 'x', Math.round(nx), drag.t);
      FM.setProp(l.transform, 'y', Math.round(ny), drag.t);
    } else {
      const kx = ensureKf(l, 'x', drag.t), ky = ensureKf(l, 'y', drag.t);
      if (!kx || !ky) return;
      if (drag.kind === 'out') { kx.to = r2(clampN(px - kx.v)); ky.to = r2(clampN(py - ky.v)); }
      else { kx.ti = r2(clampN(kx.v - px)); ky.ti = r2(clampN(ky.v - py)); }   // handle sits at v − ti
    }
    drag.did = true;
    FM.requestRender();
  }
  function onUp(e) {
    if (!drag || otherFinger(e)) return;
    const did = drag.did; drag = null;
    if (did && FM.history) FM.history.commit();
    try { if (overlay) overlay.releasePointerCapture(e.pointerId); } catch (_) {}
  }
  function onResize() { if (activeId) draw(); }

  /* ---------- bottom bar ---------- */
  function mkBtn(label, cls) {
    const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label;
    b.style.cssText = 'min-height:40px;min-width:40px;flex:0 0 auto;white-space:nowrap;border:1px solid var(--line);background:var(--panel-2);color:var(--text);border-radius:999px;padding:8px 16px;font-size:13px;cursor:pointer;';
    return b;
  }
  function pathAct(b, act, why) {   // #1385 E1: a step only when it changed something
    const l = layer(); if (!l) return;
    if (act(l)) { if (FM.history) FM.history.commit(); } else if (b.classList.contains('dim') && FM.toast) FM.toast(why);
    FM.requestRender(); draw();
  }
  function buildBar() {
    if (!bar) return;
    bar.innerHTML = '';
    if (FM.smoothPathTangents) {
      const sm = mkBtn('Smooth path', 'mp-smooth');
      sm.addEventListener('click', () => pathAct(sm, FM.smoothPathTangents, WHY_NOT.smooth));
      bar.appendChild(sm);
    }
    if (FM.clearPathTangents) {
      const st = mkBtn('Straighten', 'mp-straight');
      st.addEventListener('click', () => pathAct(st, FM.clearPathTangents, WHY_NOT.straight));
      bar.appendChild(st);
    }
    const done = mkBtn('Done', 'mp-done');
    done.style.cssText += 'background:var(--accent);border-color:var(--accent);color:#06231d;font-weight:700;';
    done.addEventListener('click', () => FM.motionPath.stop());
    bar.appendChild(done);
  }

  function teardown() {
    activeId = null; drag = null; selT = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    window.removeEventListener('resize', onResize);
    if (overlay && overlay.parentElement) overlay.parentElement.removeChild(overlay); overlay = null;
    if (bar && bar.parentElement) bar.parentElement.removeChild(bar); bar = null;
    if (FM.toolRow) FM.toolRow.close('path');   // #1255 TL2: the row or card that stood in for the bar
    document.querySelectorAll('#tl-tracks .kf-dot.n-kf-pick').forEach(d => d.classList.remove('n-kf-pick'));   // #1255 TL2: and the ring on the chosen point's diamond
    const fab = document.getElementById('add-fab');
    if (fab && fab._mpDisp !== undefined) { fab.style.display = fab._mpDisp; delete fab._mpDisp; }
  }

  FM.motionPath = {
    _ensureKf: ensureKf,   // queue 834 (u10) suite seam: the seeding rule itself, which is where the bug was
    isActive() { return !!activeId; },
    layerId() { return activeId; },   // queue 921 S0: which layer this is aimed at, for FM.cancelGesturesOn
    open(layerId) {
      if (activeId) this.stop();
      // No viewport reset (queue 770): the overlay is placed and mapped zoom-aware now, so the zoom he set to work on a small path stays.
      // (was: reset when not default — the overlay used to lay out in screen px, and a zoomed viewport double-scaled it.)
      const l = FM.scene.layers.find(x => x.id === layerId);
      if (!l) { if (FM.toast) FM.toast('Layer not found'); return; }
      if (l.parent) { if (FM.toast) FM.toast('Motion path works on unparented layers'); return; }
      if (!(FM.isAnimated(l.transform.x) || FM.isAnimated(l.transform.y))) { if (FM.toast) FM.toast('Add position keyframes first'); return; }
      if (FM.playing && FM.pause) FM.pause();
      if (FM.selectLayer) FM.selectLayer(l.id);
      activeId = layerId; selT = null; drag = null;
      const wrap = document.getElementById('canvas-wrap');
      overlay = document.createElement('canvas'); overlay.id = 'mpath-overlay';
      overlay.style.cssText = 'position:absolute;z-index:44;touch-action:none;cursor:crosshair;';
      wrap.appendChild(overlay);
      overlay.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
      window.addEventListener('resize', onResize);
      bar = document.createElement('div'); bar.id = 'mpath-bar';
      bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:max(18px,env(safe-area-inset-bottom));z-index:60;display:flex;align-items:center;gap:8px;background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:8px 10px;box-shadow:0 6px 24px rgba(0,0,0,.5);max-width:94vw;';
      document.body.appendChild(bar);
      // The green add-FAB shares the bottom strip and overlapped the Done pill at 380px — park it while
      // the editor owns the bottom of the screen (adding a layer mid-path-edit is not a flow anyway).
      const fab = document.getElementById('add-fab');
      if (fab) { fab._mpDisp = fab.style.display; fab.style.display = 'none'; }
      buildBar();
      mpRow();   // #1255 TL2: under the new look the bar's buttons stand in the add row's place (a phone) or on the card (a computer)
      loop();
      FM.requestRender();
      // The overlay draws the KEYFRAME path (raw x/y). Behaviors, Z-depth and a camera all offset the
      // rendered layer on top of it — say so up front rather than let the dots look misaligned.
      const hasPosBehavior = (l.behaviors || []).some(b => b && b.enabled !== false && (b.prop === 'x' || b.prop === 'y'));
      const zOff = l.transform.z != null && Math.abs(FM.evalProp(l.transform.z, FM.time) || 0) > 1e-6;
      const camOn = FM.scene.layers.some(c => c.type === 'camera' && c.visible !== false);
      if (FM.toolRow && FM.toolRow.on()) return;   // #1255 TL2: under the new look no line at all (rule 14; Ezra, 23 Dec)
      if (FM.toast) {
        if (hasPosBehavior || zOff || camOn) FM.toast('Editing the keyframe path. Behaviours, Z-depth and the camera move the layer on top of it', 3000);
        else FM.toast('Drag dots to move keyframes · tap a dot for its handles', 2200);
      }
    },
    stop() {
      if (!activeId) return;
      teardown();
      FM.requestRender();
      if (FM.inspector && FM.inspector.refresh) FM.inspector.refresh();   // flips the rail button's active state off
    },
    redraw() { if (activeId) draw(); },
  };

  /* ═══ #1255 TL2: A TOOL TAKES THE ADD ROW'S PLACE (TP2, TR2 and TU2, "In the add row"; his words, 24 Nov about 13:38 and 13:39:
     "it's probably fine, so just go with TP2", "TR2 is good.", "tu2"). Boards: editor2/T{P,R,U}2-dark-phone and
     editor2/T{P,R,U}-REC-{light-phone,dark-desk,light-desk}. Under the new look, in the Full editor only (FM._fullLook):
     . A PHONE: the tool's buttons stand in the add-layer row's own box (the 52 px row), so nothing on the screen moves. While they are
       up the docked sheet steps aside and the timeline shows its whole list (js/timeline.js soloLayerId asks list()), as the boards
       draw it; the row is laid over the add row every frame, and held inside the list's band when the add row is scrolled away.
     . A COMPUTER: the tool's card takes the inspector card's place (the Add panel's place in the boards' band): the tool's name small
       in capitals, the layer's name in the display face with the head's buttons at its right, then the tool's own rows.
     Today's floating bar is still built, and hidden (tools/look/layout/tool-rows.css): the row's buttons press its buttons, so every
     path that reaches the bar (the editor switch keeps a changed touch-up box through its Done) is what it was. Choosing another layer
     leaves the tool by its own way out. The look off, or the other editor: nothing here runs, and the bar is today's. */
  const TROW = { el: null, kind: '', phone: false, sel0: null, build: null, leave: null, tick: null, raf: 0, key: '', scroll: null };
  const TROW_NAME = { path: 'Motion path', track: 'Motion track', touchup: 'Touch-up' };
  const TROW_IC = {   // the boards' drawings: 24 grid, round ends (the icon set's grammar)
    smooth: '<path d="M3.5 17.5C8.5 17.5 8 6.5 13 6.5c3.2 0 4.6 3 7.5 3"/><circle class="n-dot" cx="3.5" cy="17.5" r="2"/><circle class="n-dot" cx="13" cy="6.5" r="2"/><circle class="n-dot" cx="20.5" cy="9.5" r="2"/>',
    straight: '<path d="M3.5 17.5 13 6.5l7.5 3"/><circle class="n-dot" cx="3.5" cy="17.5" r="2"/><circle class="n-dot" cx="13" cy="6.5" r="2"/><circle class="n-dot" cx="20.5" cy="9.5" r="2"/>',
    done: '<path d="m5.5 12.5 4.2 4.2 8.8-9.4"/>',
    track: '<circle cx="12" cy="12" r="6"/><circle class="n-dot" cx="12" cy="12" r="1.6"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
    box: '<rect x="5" y="6" width="14" height="12" rx="1.5"/>',
    oval: '<ellipse cx="12" cy="12" rx="7.5" ry="6"/>',
  };
  const N_PAPER = '#fffaf2', N_HALO = 'rgba(10,8,6,.55)', N_AC = {};   // the overlays' paper ink and its dark halo, read on any footage
  function trowOn() { return !!(FM._fullLook && FM._fullLook()); }
  function trowPhone() { return !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches); }
  function trowRead(name, fallback) {   // a name the look defines on the page (its vermilion, its face), read once a look
    const ui = document.documentElement.getAttribute('data-ui') || '', key = ui + name;
    if (!(key in N_AC)) {
      let v = '';
      try { v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (e) {}
      N_AC[key] = v || fallback;
    }
    return N_AC[key];
  }
  function trowAccent() { return trowRead('--n-accent', document.documentElement.getAttribute('data-ui') === 'light' ? '#c63c1b' : '#ff5a36'); }
  function trowSvg(name) { return '<svg class="n-ic" viewBox="0 0 24 24" aria-hidden="true">' + (TROW_IC[name] || '') + '</svg>'; }
  /* a button of the boards' three kinds: 'tb' its drawing then its name, 'q' a quiet one (its name), 'dn' the primary, the cut corner
     of the Export family. The name goes in as text, never as markup. */
  function trowBtn(kind, label, icon, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = kind === 'dn' ? 'n-dn' : kind === 'q' ? 'n-tb n-tb-q' : 'n-tb';
    const s = document.createElement('span');
    s.className = kind === 'dn' ? 'n-dn-in' : 'n-tb-in';
    if (icon) s.innerHTML = trowSvg(icon);
    const w = document.createElement('span');
    w.className = 'n-w'; w.textContent = label;
    s.appendChild(w); b.appendChild(s);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function trowHead(host, name, btns) {   // a computer: the tool's name, the layer's name, the head's buttons at its right
    const h = document.createElement('div'), k = document.createElement('span'), n = document.createElement('span');
    h.className = 'n-tool-h'; k.className = 'n-tool-k'; n.className = 'n-tool-n';
    k.textContent = TROW_NAME[TROW.kind] || ''; n.textContent = name || '';
    h.append(k, n);
    (btns || []).forEach(b => { if (b) h.appendChild(b); });
    host.appendChild(h);
    return h;
  }
  function trowList() { return !!(TROW.el && TROW.phone); }
  function trowMount() {
    const phone = trowPhone(), el = document.createElement('div'), inner = document.createElement('div');
    el.id = 'n-tool';
    el.className = 'n-tool n-tool-' + TROW.kind + (phone ? ' n-tool-row' : ' n-tool-card');
    el.setAttribute('role', phone ? 'toolbar' : 'region');
    el.setAttribute('aria-label', TROW_NAME[TROW.kind] || '');
    inner.className = 'n-tool-in';
    el.appendChild(inner);
    TROW.el = el; TROW.phone = phone; TROW.key = '';
    try { TROW.build(inner, phone); } catch (e) { TROW.el = null; document.body.classList.remove('n-tool-on'); console.error(e); return false; }   // the bar stays, as today
    document.body.classList.add('n-tool-on');
    if (phone) {
      document.body.appendChild(el);
      if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();   // the whole list, with its add row
      /* …from its top, as the boards draw it. The docked sheet still docks while it is hidden (js/mobile.js), and it reads the list's
         top as the chosen layer's row: a list scrolled away from its top would grow the picture while the row is up. Where it was
         scrolled is put back when the row goes (trowUnmount), before the list folds to the one row again. */
      const tl = document.getElementById('timeline');
      if (tl) { TROW.scroll = tl.scrollTop; tl.scrollTop = 0; }
      trowPlace();
    } else {
      const card = document.getElementById('inspector-panel');
      if (card && document.body.classList.contains('insp-full-open')) card.appendChild(el);
      else { el.classList.add('n-tool-float'); document.body.appendChild(el); }
    }
    return true;
  }
  function trowUnmount() {
    const el = TROW.el, list = !!(el && TROW.phone);
    TROW.el = null; TROW.key = '';
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (list && TROW.scroll != null) { const tl = document.getElementById('timeline'); if (tl) tl.scrollTop = TROW.scroll; }
    TROW.scroll = null;
    return list;
  }
  function trowSettle() {   // a phone: the list back to the chosen layer's one row, and the sheet docked under it
    if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
    if (FM._dockSheet) requestAnimationFrame(FM._dockSheet);
  }
  /* the add row's box: its top and height as the timeline lays it, across the timeline's width on screen; when the add row is scrolled
     out of the list's band (or there is none, inside a group) the nearest edge of that band */
  function trowPlace() {
    const el = TROW.el; if (!el) return;
    const tl = document.getElementById('timeline'), tracks = document.getElementById('tl-tracks');
    if (!tl || !tracks) return;
    const v = tl.getBoundingClientRect(), rr = document.getElementById('tl-rulerrow');
    const ar = tracks.querySelector('.tl-addrow'), a = ar ? ar.getBoundingClientRect() : null, has = !!(a && a.height > 0);
    const h = has ? a.height : 52;
    const lo = Math.max(v.top, rr ? rr.getBoundingClientRect().bottom : v.top), hi = Math.min(v.bottom, window.innerHeight) - h;
    const top = Math.max(lo, Math.min(hi, has ? a.top : lo));
    const left = Math.max(0, v.left), width = Math.max(0, Math.min(v.right, window.innerWidth) - left);
    const key = [left, top, width, h].map(n => n.toFixed(1)).join(',');
    if (key === TROW.key) return;
    TROW.key = key;
    el.style.left = left + 'px'; el.style.top = top + 'px'; el.style.width = width + 'px'; el.style.height = h + 'px';
  }
  function trowTick() {
    TROW.raf = 0;
    if (!TROW.el) return;
    if (!trowOn()) { trowClose(); return; }   // the look turned off: today's bar shows again, the tool stays open
    if ((FM.scene ? FM.scene.selectedId : null) !== TROW.sel0 && TROW.leave) {   // another layer chosen: the tool's own way out
      const kind = TROW.kind, lv = TROW.leave;
      lv();
      if (TROW.el && TROW.kind === kind) trowClose();
      return;
    }
    if (trowPhone() !== TROW.phone) { const was = trowUnmount(); trowMount(); if (was && !trowList()) trowSettle(); }
    else if (!TROW.phone && TROW.el.classList.contains('n-tool-float') && document.body.classList.contains('insp-full-open')) { trowUnmount(); trowMount(); }   // the inspector card came: the tool's card goes onto it
    if (TROW.phone) trowPlace();
    if (TROW.tick) { try { TROW.tick(TROW.phone); } catch (e) {} }
    if (TROW.el) TROW.raf = requestAnimationFrame(trowTick);
  }
  function trowClose(kind) {
    if (kind && TROW.kind && kind !== TROW.kind) return;   // another tool's row: not this one's to close
    if (TROW.raf) { cancelAnimationFrame(TROW.raf); TROW.raf = 0; }
    const list = trowUnmount();
    TROW.kind = ''; TROW.build = null; TROW.leave = null; TROW.tick = null; TROW.sel0 = null;
    document.body.classList.remove('n-tool-on');
    if (list) trowSettle();
  }
  function trowOpen(kind, o) {
    if (TROW.el) trowClose();
    if (!trowOn() || !o || typeof o.build !== 'function') return null;
    TROW.kind = kind; TROW.build = o.build; TROW.leave = o.leave || null; TROW.tick = o.tick || null;
    TROW.sel0 = FM.scene ? FM.scene.selectedId : null;
    if (!trowMount()) { TROW.kind = ''; TROW.build = null; TROW.leave = null; TROW.tick = null; return null; }
    TROW.raf = requestAnimationFrame(trowTick);
    return TROW.el;
  }
  FM.toolRow = {
    on: trowOn, phone: trowPhone, list: trowList, open: trowOpen, close: trowClose,
    btn: trowBtn, head: trowHead, accent: trowAccent, paper: N_PAPER, halo: N_HALO,
    el: () => TROW.el, kind: () => TROW.kind, place: trowPlace,
  };

  /* ---- TP2's drawing on the picture: the path an accent line on a dark halo (#1386 MP1: paper vanished over white text), the chosen point vermilion with its two handles (the
     in-handle hollow, the out-handle filled), every other point a paper dot, the one at the playhead ringed; on a computer each point
     carries its number, as the card's list does. The same in Dark and Light: it is drawn on the footage. ---- */
  /* …and in the timeline, the chosen point's keyframe diamond on its layer's row ringed, a hairline in the clip's own ink kept 2 px
     off it (the boards' kf.pick), never a line under it */
  function mpPickDot(l) {
    const tracks = document.getElementById('tl-tracks'); if (!tracks) return;
    const want = selT == null ? null : Math.round(selT * 1000) / 1000;
    const eye = want == null ? null : tracks.querySelector('[data-lid="' + (window.CSS && CSS.escape ? CSS.escape(l.id) : l.id) + '"]');
    const row = eye && eye.closest('.track-row');
    tracks.querySelectorAll('.kf-dot.n-kf-pick').forEach(d => { if (!row || !row.contains(d) || +d.dataset.t !== want) d.classList.remove('n-kf-pick'); });
    if (row) row.querySelectorAll('.kf-dot').forEach(d => { if (+d.dataset.t === want) d.classList.add('n-kf-pick'); });
  }
  function drawLook(g, l, times, map) {
    const AC = trowAccent();
    if (selT != null && !times.some(t => Math.abs(t - selT) < EPS)) selT = null;   // its keyframe gone: nothing chosen, as draw() does
    mpPickDot(l);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const t0 = times[0], t1 = times[times.length - 1], span = t1 - t0;
    if (span > 0) {
      const N = Math.max(48, Math.min(240, Math.round(span * 90)));
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const q = map(posAt(l, t0 + span * i / N));
        if (i === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]);
      }
      g.strokeStyle = N_HALO; g.lineWidth = 4; g.stroke();
      g.strokeStyle = AC; g.lineWidth = 1.6; g.stroke();   // #1386 MP1: the accent over the halo (paper vanished over white text)
    }
    if (selT != null) {
      const p = posAt(l, selT), tn = tanAt(l, selT), q = map(p);
      const hi = map({ x: p.x - tn.ix, y: p.y - tn.iy }), ho = map({ x: p.x + tn.ox, y: p.y + tn.oy });   // in at v − ti (see header)
      [hi, ho].forEach(h => {
        g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(h[0], h[1]);
        g.strokeStyle = N_HALO; g.lineWidth = 3.4; g.stroke();
        g.strokeStyle = AC; g.lineWidth = 1.4; g.stroke();
      });
      g.beginPath(); g.arc(hi[0], hi[1], 5, 0, 6.2832); g.fillStyle = 'rgba(18,17,16,.9)'; g.fill(); g.strokeStyle = AC; g.lineWidth = 1.6; g.stroke();
      g.beginPath(); g.arc(ho[0], ho[1], 5, 0, 6.2832); g.fillStyle = AC; g.fill(); g.strokeStyle = N_PAPER; g.lineWidth = 1.4; g.stroke();
    }
    const now = FM.time || 0, nums = !!(TROW.el && !TROW.phone && TROW.kind === 'path');
    times.forEach((t, i) => {
      const q = map(posAt(l, t)), isSel = selT != null && Math.abs(t - selT) < EPS;
      if (nums && MP.hov != null && Math.abs(t - MP.hov) < EPS) { g.beginPath(); g.arc(q[0], q[1], 12, 0, 6.2832); g.fillStyle = 'rgba(255,250,242,.22)'; g.fill(); }   // under the pointer (rule 9)
      if (Math.abs(t - now) < EPS) {
        g.beginPath(); g.arc(q[0], q[1], 11, 0, 6.2832);
        g.strokeStyle = N_HALO; g.lineWidth = 3.5; g.stroke();
        g.strokeStyle = N_PAPER; g.lineWidth = 1.5; g.stroke();
      }
      g.beginPath(); g.arc(q[0], q[1], isSel ? 7.5 : 6, 0, 6.2832);
      g.fillStyle = isSel ? AC : N_PAPER; g.fill();
      g.strokeStyle = isSel ? N_PAPER : N_HALO; g.lineWidth = isSel ? 2 : 1.6; g.stroke();
      if (nums) {
        g.font = '600 12px ' + trowRead('--font-ui', 'Georgia, serif'); g.textAlign = 'right'; g.textBaseline = 'alphabetic';   // the look's one face
        const x = q[0] - (isSel ? 12 : 10), y = q[1] - (isSel ? 9 : 8);
        g.strokeStyle = N_HALO; g.lineWidth = 3; g.strokeText(String(i + 1), x, y);
        g.fillStyle = N_PAPER; g.fillText(String(i + 1), x, y);
      }
    });
  }

  /* ---- TP2's row (a phone): Smooth path and Straighten, then Done. Its card (a computer): Done in the head, each point by its number,
     its time and where it is (X and Y in the project's pixels), the chosen one marked, the one at the playhead flagged; a press on a
     point chooses it, as a tap on its dot does; Smooth path and Straighten under the list. Each presses the bar's own button. ---- */
  const MP = { list: null, sig: '', hov: null };
  function mpPress(cls) { return () => { const b = bar && bar.querySelector('.' + cls); if (b) b.click(); }; }
  /* a computer: the point under the pointer, on the picture or in the list, wears the same soft change in both (the boards' hover on
     point 1); a pointer that is dragging never changes it */
  function mpHover(e) {
    if (!e || e.pointerType !== 'mouse' || drag || !activeId) return;
    const l = layer(); if (!l) return;
    const hit = pick(evtToProj(e));
    MP.hov = hit && hit.kind === 'dot' ? hit.t : null;
  }
  function mpTC(t) {   // the pill's own mm:ss:ff
    const f = (FM.scene && FM.scene.project && FM.scene.project.fps) || 30, tot = Math.round(t * f), s = Math.floor(tot / f);
    const p2 = n => (n < 10 ? '0' : '') + n;
    return p2(Math.floor(s / 60)) + ':' + p2(s % 60) + ':' + p2(tot % f);
  }
  function mpRow() {
    MP.list = null; MP.sig = ''; MP.hov = null;
    if (!trowOn()) return;
    if (overlay) {
      overlay.addEventListener('pointermove', mpHover);
      overlay.addEventListener('pointerleave', () => { MP.hov = null; });
    }
    trowOpen('path', {
      build: (host, phone) => {
        MP.list = null; MP.sig = '';
        const has = cls => !!(bar && bar.querySelector('.' + cls));
        const smooth = has('mp-smooth') ? trowBtn('tb', 'Smooth path', 'smooth', mpPress('mp-smooth')) : null;
        const straight = has('mp-straight') ? trowBtn('tb', 'Straighten', 'straight', mpPress('mp-straight')) : null;
        MP.sm = smooth; MP.st = straight;   // #1385 E1: dimmed with the bar's own (syncPathBtns)
        const done = trowBtn('dn', 'Done', 'done', mpPress('mp-done'));
        if (phone) {
          [smooth, straight].forEach(b => { if (b) host.appendChild(b); });
          const sp = document.createElement('span'); sp.className = 'n-sp';
          host.append(sp, done);
          return;
        }
        const l = layer();
        trowHead(host, l ? (l.name || '') : '', [done]);
        MP.list = document.createElement('div'); MP.list.className = 'n-pl';
        MP.list.setAttribute('role', 'group'); MP.list.setAttribute('aria-label', 'Points');
        host.appendChild(MP.list);
        if (smooth || straight) {
          const acts = document.createElement('div'); acts.className = 'n-acts';
          [smooth, straight].forEach(b => { if (b) acts.appendChild(b); });
          host.appendChild(acts);
        }
        if (l) mpSync(l, unionTimes(l));
      },
      leave: () => FM.motionPath.stop(),
    });
  }
  function mpSync(l, times) {
    const box = MP.list; if (!box || !box.isConnected) return;
    const now = FM.time || 0, rows = times.map(t => { const p = posAt(l, t); return [t, Math.round(p.x), Math.round(p.y)]; });
    const sig = rows.map(r => r.join(',')).join(';') + '|' + (selT == null ? '' : selT) + '|' + times.findIndex(t => Math.abs(t - now) < EPS) + '|' + (MP.hov == null ? '' : MP.hov);
    if (sig === MP.sig) return;
    MP.sig = sig;
    box.textContent = '';
    rows.forEach((r, i) => {
      const t = r[0], on = selT != null && Math.abs(t - selT) < EPS, hov = MP.hov != null && Math.abs(t - MP.hov) < EPS;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'n-plr' + (on ? ' on' : '') + (hov ? ' is-hover' : '');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', 'Point ' + (i + 1) + ', ' + mpTC(t));
      const no = document.createElement('span'), tm = document.createElement('span'), ph = document.createElement('i');
      no.className = 'n-no'; no.textContent = String(i + 1);
      tm.className = 'n-tm'; tm.textContent = mpTC(t);
      ph.className = Math.abs(t - now) < EPS ? 'n-atph' : 'n-noph';
      const xy = (k, v) => { const s = document.createElement('span'), em = document.createElement('em'); s.className = 'n-xy'; em.textContent = k; s.append(em, document.createTextNode(String(v))); return s; };
      b.append(no, tm, xy('X', r[1]), xy('Y', r[2]), ph);
      b.addEventListener('click', () => { selT = t; draw(); });
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') MP.hov = t; });
      b.addEventListener('pointerleave', () => { if (MP.hov === t) MP.hov = null; });
      box.appendChild(b);
    });
  }
  FM._mpLook = { sync: () => { const l = layer(); if (l && MP.list) { MP.sig = ''; mpSync(l, unionTimes(l)); } }, list: () => MP.list };   // suite seam (#1255 TL2)
})(window.FM);
