/* FreeMotion — Free Crop tool (not in [the reference app]).
 * Tap "Free crop" in Edit Shape, then drag a box right on the playback area — iPhone-photo style.
 * While open, the layer shows its WHOLE frame (compositor honours layer._cropEditing) and this overlay
 * dims everything outside the crop box. Drag a corner/edge handle to resize, drag inside to move, or
 * drag on empty space to draw a fresh box. Done writes layer.crop (source-pixel rect); Cancel restores.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let active = null;              // { layerId }
  let overlay = null, bar = null, raf = 0;
  let rect = null;                // crop rect in SOURCE px { x, y, w, h }
  let rect0 = null;               // the rect the tool opened with — changed() reads it (Simple mode P1, DESIGN §6.4; read-only)
  let MW = 0, MH = 0;
  let drag = null;                // { mode, startSp, startRect }

  const preview = () => document.getElementById('preview');
  function layer() { return active ? FM.scene.layers.find(l => l.id === active.layerId) : null; }
  function media() { const l = layer(); return l && FM.media ? FM.media.get(l.id) : null; }

  // Same transform math as the point editor, but the content box is the full media (MW×MH).
  /* THE SHARED PLACEMENT MAP, not a third hand-rolled copy (BUG-HUNT).
   * These used to rebuild the matrix as T·R·S·K and never read flipH/flipV or the parent chain, while
   * the compositor draws through T·R·S·K·F. With a flip on, the dim mask, thirds grid and handles all
   * drew mirrored, and the rect written to layer.crop was the mirror of the box you dragged — stored
   * in SOURCE pixels, so the export kept the wrong half of the frame too. point-edit.js hit the exact
   * same bug and was fixed in v6.53; this file never was. Both go through one helper now, which runs
   * the compositor's own applyLayerTransform, so neither can drift from it again. */
  function toCanvas(l, u, v) { return FM.layerUVToCanvas(l, u, v, MW || 1, MH || 1); }
  function toLocal(l, cx, cy) { return FM.layerCanvasToUV(l, cx, cy, MW || 1, MH || 1); }
  // Project units, via the one shared conversion — toCanvas() is misnamed: the matrix is built from
  // tr.x/tr.y, so it returns PROJECT px, and the pointer has to be in the same space.
  function dispScale() { return FM.previewDispScale ? FM.previewDispScale() : 1; }
  function evtToCanvas(e) { return FM.eventToProject(e); }
  // source px → overlay display px (via canvas px × dispScale)
  // through the crop origin (queue 561): a zoomed preview's (0,0) is project (__fmOX, __fmOY), and the hit test already agrees
  function srcDisp(sx, sy) { const l = layer(); const q = toCanvas(l, sx / MW, sy / MH); return FM.projectToOverlay(preview(), q.x, q.y); }
  // pointer → source px
  function evtSrc(e) { const l = layer(), p = evtToCanvas(e), loc = toLocal(l, p.x, p.y); return { x: loc.u * MW, y: loc.v * MH }; }

  const HANDLES = [['nw', 0, 0], ['n', .5, 0], ['ne', 1, 0], ['e', 1, .5], ['se', 1, 1], ['s', .5, 1], ['sw', 0, 1], ['w', 0, .5]];
  function handleSrc(id) { const h = HANDLES.find(x => x[0] === id); return { x: rect.x + h[1] * rect.w, y: rect.y + h[2] * rect.h }; }

  function draw() {
    const l = layer(), cv = preview();
    if (!l || !overlay || !cv) { FM.cropTool.stop(); return; }
    /* Placed through the shared helper (queue 561) — this overlay is a child of the zoomed wrap, and
       writing a SCREEN measurement into its CSS box applied the zoom twice. Measured here before the
       fix: ratio 1.00 / 2.00 / 4.00 with offsets 0,0 / 0,89 / 720,1200. See FM.placeOverlayOnCanvas. */
    const r = FM.placeOverlayOnCanvas(overlay, cv);
    const dpr = window.devicePixelRatio || 1, W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    const g = overlay.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    // corners of the crop quad in display px
    const c = {
      nw: srcDisp(rect.x, rect.y), ne: srcDisp(rect.x + rect.w, rect.y),
      se: srcDisp(rect.x + rect.w, rect.y + rect.h), sw: srcDisp(rect.x, rect.y + rect.h),
    };
    if (tc2 && tc2Marks(g, r, c)) { tc2Size(); return; }   // #1255 TL1: under TC2, the board's box
    // dim everything, then punch a hole where the crop is (reveals the full frame beneath)
    g.fillStyle = 'rgba(6,9,14,.62)'; g.fillRect(0, 0, r.width, r.height);
    g.save(); g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(c.nw.x, c.nw.y); g.lineTo(c.ne.x, c.ne.y); g.lineTo(c.se.x, c.se.y); g.lineTo(c.sw.x, c.sw.y); g.closePath(); g.fill();
    g.restore();
    // rule-of-thirds grid inside the crop
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1;
    for (let i = 1; i <= 2; i++) {
      const a = srcDisp(rect.x + rect.w * i / 3, rect.y), b = srcDisp(rect.x + rect.w * i / 3, rect.y + rect.h);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      const d = srcDisp(rect.x, rect.y + rect.h * i / 3), e = srcDisp(rect.x + rect.w, rect.y + rect.h * i / 3);
      g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(e.x, e.y); g.stroke();
    }
    // outline
    g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(c.nw.x, c.nw.y); g.lineTo(c.ne.x, c.ne.y); g.lineTo(c.se.x, c.se.y); g.lineTo(c.sw.x, c.sw.y); g.closePath(); g.stroke();
    // handles
    g.fillStyle = '#fff';
    HANDLES.forEach(h => { const p = srcDisp(rect.x + h[1] * rect.w, rect.y + h[2] * rect.h); const rr = (h[0].length === 2) ? 6 : 5; g.beginPath(); g.arc(p.x, p.y, rr, 0, 6.2832); g.fill(); });
    tc2Size();   // #1255 TL1: the TC2 panel's size follows the box
  }
  function redraw() { if (raf) cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { raf = 0; draw(); }); }

  function hitHandle(e) {
    const p = evtToCanvas(e), k = dispScale(), thr = 16;
    let best = null, bd = thr;
    HANDLES.forEach(h => { const s = handleSrc(h[0]), q = toCanvas(layer(), s.x / MW, s.y / MH); const d = Math.hypot(q.x * k - p.x * k, q.y * k - p.y * k); if (d < bd) { bd = d; best = h[0]; } });
    return best;
  }
  function insideRect(sp) { return sp.x >= rect.x && sp.x <= rect.x + rect.w && sp.y >= rect.y && sp.y <= rect.y + rect.h; }
  function isFull() { return rect.w >= MW - 1 && rect.h >= MH - 1; }

  /* ⚠️ A TAP IS NOT A DRAG (queue 690, fourth hunt). Every press starts a drag — on a handle it resizes, inside the
     box it moves it, anywhere else it draws a fresh box — and onMove used to act on the very first move. A real
     fingertip always trembles a pixel while it is down, and the browser reports that as a move, so a TAP on the
     dimmed photo outside the box he had set replaced it with a 16 px square at his fingertip (the fresh box's
     minimum), and a tap just inside a corner's 16 px pad jumped that corner to where the finger landed. Done then
     kept it. Measured with a trusted touch: a 700 x 1200 crop became 16 x 16, and a tap 10 px in from the
     bottom-right corner made it 640 x 1135.
     The same grab the point editors were given in the v16.95 hunt (point-edit, mask-tool, motion-path — this tool
     was not among them): nothing happens until the finger has travelled GRAB_SLOP px, and a HANDLE then moves its
     edge by how far the finger has travelled from where it went down, never to where the finger is. A mouse does
     not tremble, so it keeps every pixel. */
  const GRAB_SLOP = 6;
  /* ⚠️ ONE FINGER DRIVES THE BOX (queue 690, real input). A second finger that landed while the first was moving the box
     started a grab of its own: the box then moved by the first finger's distance from the SECOND finger's press, so it
     leapt by the gap between his fingers, and lifting the second finger ended the drag under the first. While the first
     finger's capture is live (a real touch only: a synthetic pointer cannot be captured), every other finger is ignored. */
  function otherFinger(e) {
    return !!(drag && drag.kind === 'touch' && e.pointerType === 'touch' && e.pointerId !== drag.pid && overlay && overlay.hasPointerCapture && overlay.hasPointerCapture(drag.pid));
  }
  function onDown(e) {
    if (!active) return;
    e.preventDefault(); e.stopPropagation();
    if (otherFinger(e)) return;
    const id = hitHandle(e), sp = evtSrc(e);
    const grab = { sx: e.clientX, sy: e.clientY, slop: e.pointerType === 'mouse' ? 0 : GRAB_SLOP, moved: false,
                   startSp: sp, startRect: Object.assign({}, rect), pid: e.pointerId, kind: e.pointerType };
    // On a handle → resize. Inside an existing (partial) crop → move it. Otherwise (uncropped frame,
    // or a press outside the box) → DRAW a fresh box from here, iPhone-style.
    if (id) drag = Object.assign(grab, { mode: id });
    else if (!isFull() && insideRect(sp)) drag = Object.assign(grab, { mode: 'move' });
    else drag = Object.assign(grab, { mode: 'new', startSp: { x: clamp(sp.x, 0, MW), y: clamp(sp.y, 0, MH) } });
    try { overlay.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function onMove(e) {
    if (!active || !drag) return;
    if (otherFinger(e)) return;
    e.preventDefault();
    // queue 690: nothing until the finger really travels — see GRAB_SLOP above
    if (!drag.moved && drag.slop && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < drag.slop) return;
    drag.moved = true;
    const raw = evtSrc(e), sp = { x: clamp(raw.x, 0, MW), y: clamp(raw.y, 0, MH) };
    const MIN = 16;
    if (drag.mode === 'move') {
      let nx = drag.startRect.x + (sp.x - drag.startSp.x), ny = drag.startRect.y + (sp.y - drag.startSp.y);
      rect.x = clamp(nx, 0, MW - rect.w); rect.y = clamp(ny, 0, MH - rect.h);
    } else if (drag.mode === 'new') {
      const s = drag.startSp;
      rect.w = Math.max(MIN, Math.abs(sp.x - s.x)); rect.h = Math.max(MIN, Math.abs(sp.y - s.y));
      // begun at an edge of the picture, or past it, and drawn outwards, the smallest box still stands inside the picture
      rect.x = clamp(Math.min(s.x, sp.x), 0, MW - rect.w); rect.y = clamp(Math.min(s.y, sp.y), 0, MH - rect.h);
    } else {
      // the edge the handle holds moves BY the finger's travel from where it went down (queue 690), clamped to the photo
      const R = drag.startRect, dx = raw.x - drag.startSp.x, dy = raw.y - drag.startSp.y;
      let l = R.x, t = R.y, rgt = R.x + R.w, bot = R.y + R.h;
      if (drag.mode.indexOf('w') >= 0) l = clamp(R.x + dx, 0, rgt - MIN);
      if (drag.mode.indexOf('e') >= 0) rgt = clamp(R.x + R.w + dx, l + MIN, MW);
      if (drag.mode.indexOf('n') >= 0) t = clamp(R.y + dy, 0, bot - MIN);
      if (drag.mode.indexOf('s') >= 0) bot = clamp(R.y + R.h + dy, t + MIN, MH);
      rect.x = l; rect.y = t; rect.w = rgt - l; rect.h = bot - t;
    }
    if (shape !== 'free') tc2Keep();   // #1255 TL1: a shape chosen in the TC2 panel holds the box to it
    redraw();
  }
  function onUp(e) { if (drag && !otherFinger(e)) { drag = null; try { overlay.releasePointerCapture(e.pointerId); } catch (_) {} } }

  function commit() {
    const l = layer(); if (!l) return;
    l._cropEditing = false;
    /* WRITE THROUGH FM.setProp, DO NOT REPLACE THE OBJECT (BUG-HUNT).
     * layer.crop.x/y/w/h are animatable CONTAINERS — FM.cropOf evaluates each with FM.evalProp, and
     * the Edit Shape panel gives them a ◆ and an easing curve. Assigning a fresh object of four plain
     * numbers here threw every `{kf:[…]}` away, so building an animated crop reveal and then touching
     * Free crop collapsed the whole animation to one static rect — and commit() goes straight on to
     * FM.history.commit(), which snapshots the flattened crop and autosaves it, so the loss was
     * persisted with no warning and no way back through the UI.
     * FM.setProp upserts into an animated container and plain-assigns a static one, so a normal crop
     * behaves exactly as before and an animated one gains a keyframe at the playhead instead of
     * losing all of them. */
    if (!l.crop) l.crop = { x: 0, y: 0, w: MW, h: MH };
    const at = FM.time;
    [['x', clamp(rect.x, 0, MW)], ['y', clamp(rect.y, 0, MH)],
     ['w', clamp(rect.w, 1, MW)], ['h', clamp(rect.h, 1, MH)]]
      .forEach(pair => FM.setProp(l.crop, pair[0], Math.round(pair[1]), at));
    teardown();
    FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.inspector) FM.inspector.refresh(); if (FM.history) FM.history.commit();
    if (FM.toast) FM.toast('Cropped');
  }
  function cancel() { const l = layer(); if (l) l._cropEditing = false; teardown(); FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.inspector) FM.inspector.refresh(); }
  function teardown() {
    active = null; drag = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    if (overlay && overlay.parentElement) overlay.parentElement.removeChild(overlay); overlay = null;
    if (bar && bar.parentElement) bar.parentElement.removeChild(bar); bar = null;
    document.body.classList.remove('cropping');
    document.body.classList.remove('n-tc2'); tc2 = null; shape = 'free';   // #1255 TL1: the TC2 panel goes with the tool
    window.removeEventListener('resize', onResize);
    const wrap = document.getElementById('canvas-wrap'); if (wrap) wrap.removeEventListener('fm-viewport', onResize);
  }
  function onResize() { if (active) redraw(); }

  /* ═══ #1255 TL1 · TC2, THE CROP PANEL WITH SHAPES (1255-PICKS.md line 209, his pick "TC2."; boards editor2/TC2-dark-phone and
     editor2/TC-REC-{light-phone,dark-desk,light-desk}). Under the new look, in the Full editor (FM._fullLook), the crop's bar is
     the board's panel: on a phone it rises in the inspector's place (the inspector sheet is hidden under it, the picture keeps its
     place); on a computer it is the card in the inspector card's place. Its head is Crop (and the layer's name on a computer) with
     Cancel and Done; the shapes are six tiles, Free, Original, 1:1, 4:5, 9:16 and 16:9, the chosen one the paper chip (Dark) or
     the ink chip (Light); Reset and the crop's size in pixels (on a computer W and H in two fields) close it.
     A SHAPE HOLDS THE BOX: choosing one fits the largest box of that shape inside the picture, about the box's middle, and every
     drag after keeps it (a corner by its opposite corner, an edge about its middle, a new box from where the press began). The
     shape is the box as it SHOWS (a picture stretched wider than tall is allowed for), Original the picture's own. Free and Reset
     let it go. Today's three buttons keep their handlers; the new parts carry `hidden` and only the look's rules
     (tools/look/layout/sketch-crop-mask.css, under body.n-tc2) show them, so with the look off, or in the Simple editor's Crop,
     nothing here is on screen and the box is free as before. ═══ */
  const TC2_SHAPES = [['free', 'Free', 0, 18, 18], ['orig', 'Original', -1, 20, 16], ['1:1', '1:1', 1, 18, 18], ['4:5', '4:5', 4 / 5, 16, 20], ['9:16', '9:16', 9 / 16, 13, 22], ['16:9', '16:9', 16 / 9, 24, 14]];
  let shape = 'free';   // the chosen shape's key; 'free' with the look off, always
  let tc2 = null;       // the panel's own parts, made with each bar
  function tc2Ico(s) {   // a box of the shape, the icon set's 1.6 stroke; Free's dashed; Original's a picture (as a bare box it was the drawing of 4:5 over again)
    const w = s[3], h = s[4], x = (26 - w) / 2, y = (24 - h) / 2;
    return '<svg viewBox="0 0 26 24" width="26" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2"' + (s[0] === 'free' ? ' stroke-dasharray="3 2.4"' : '') + '/>' +
      (s[0] === 'orig' ? '<circle cx="8.8" cy="9.2" r="1.7" fill="currentColor" stroke="none"/><path d="M3.6 17l5-4.4 3.6 3 4.4-4.6 5.8 5.4"/>' : '') + '</svg>';
  }
  function tc2Arm(l) {
    shape = 'free'; tc2 = null;
    const on = !!(FM._fullLook && FM._fullLook());
    document.body.classList.toggle('n-tc2', on);
    if (!on || !bar) return;
    const mk = function (tag, cls, html) { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; e.hidden = true; bar.appendChild(e); return e; };   // fixed strings only
    tc2 = {};
    tc2.title = mk('div', 'n-tc-t', '<b>Crop</b><span class="n-tc-n"></span>');
    tc2.title.querySelector('.n-tc-n').textContent = (l && l.name) || '';   // his layer's name: text, never markup
    tc2.b1 = mk('i', 'n-tc-b1');
    tc2.l1 = mk('span', 'n-tc-l n-tc-l1', 'Shape');
    tc2.sh = mk('div', 'n-tc-sh', TC2_SHAPES.map(function (s) {
      return '<button type="button" role="radio" data-s="' + s[0] + '" aria-label="' + s[1] + '">' + tc2Ico(s) + '<span>' + s[1] + '</span></button>';
    }).join(''));
    tc2.sh.setAttribute('role', 'radiogroup'); tc2.sh.setAttribute('aria-label', 'Shape of the crop');
    tc2.b2 = mk('i', 'n-tc-b2');
    tc2.l2 = mk('span', 'n-tc-l n-tc-l2', 'Size');
    tc2.sz = mk('div', 'n-tc-sz', '<span class="n-tc-szp"></span><span class="n-tc-f"><b>W</b><span class="n-tc-w"></span></span><span class="n-tc-f"><b>H</b><span class="n-tc-h"></span></span>');
    tc2.b3 = mk('i', 'n-tc-b3');
    tc2.sh.addEventListener('click', function (e) { const b = e.target.closest('button[data-s]'); if (!b) return; shape = b.getAttribute('data-s'); tc2Fit(); });
    bar.querySelector('.cb-reset').addEventListener('click', function () { shape = 'free'; tc2Sync(); });   // after today's Reset, which gives back the whole picture
    tc2Sync(); tc2Size(); tc2Place();
    if (!tc2Placed) { tc2Placed = true; window.addEventListener('resize', function () { if (active && tc2) tc2Place(); }); }
  }
  /* a phone: the panel never covers the stage (the picture and its box keep their place); past the stage's foot it scrolls */
  let tc2Placed = false;
  function tc2Place() {
    if (!tc2 || !bar) return;
    const st = document.getElementById('stage'), desk = !!(window.matchMedia && window.matchMedia('(min-width: 701px)').matches);
    if (desk || !st) { bar.style.removeProperty('--n-tc-max'); return; }
    bar.style.setProperty('--n-tc-max', Math.max(120, Math.round(window.innerHeight - st.getBoundingClientRect().bottom)) + 'px');
  }
  /* the shape's width over its height in SOURCE pixels (0 for Free): the box as it shows, through the layer's own stretch */
  function tc2Ratio() {
    const s = TC2_SHAPES.filter(function (x) { return x[0] === shape; })[0];
    if (!s || !s[2]) return 0;
    if (s[2] < 0) return (MW || 1) / (MH || 1);   // Original: the picture's own
    const l = layer(); if (!l) return s[2];
    const o = toCanvas(l, 0, 0), ax = toCanvas(l, 1, 0), ay = toCanvas(l, 0, 1);
    const kx = Math.hypot(ax.x - o.x, ax.y - o.y) / (MW || 1), ky = Math.hypot(ay.x - o.x, ay.y - o.y) / (MH || 1);
    return (kx > 0 && ky > 0 && isFinite(kx / ky)) ? s[2] * ky / kx : s[2];
  }
  function tc2Fit() {
    const r = tc2Ratio();
    if (r) {
      const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
      let w = MW, h = MW / r;
      if (h > MH) { h = MH; w = MH * r; }
      rect = { x: clamp(cx - w / 2, 0, MW - w), y: clamp(cy - h / 2, 0, MH - h), w: w, h: h };
    }
    redraw(); tc2Sync();
  }
  /* after a drag has placed the box, hold it to the shape: what stays put is the corner opposite the handle, an edge's opposite
     side about its middle, or where a new box began; the box then fits the picture from there */
  function tc2Keep() {
    const r = tc2Ratio();
    if (!r || !drag || drag.mode === 'move') return;
    const MIN = 16;
    if (drag.mode === 'new') {
      const s = drag.startSp, left = rect.x < s.x - 1e-6, up = rect.y < s.y - 1e-6;
      let w = Math.max(MIN, rect.w), h = Math.max(MIN, rect.h);
      if (w / h > r) w = h * r; else h = w / r;
      const mw = left ? s.x : MW - s.x, mh = up ? s.y : MH - s.y;
      if (w > mw) { w = mw; h = w / r; }
      if (h > mh) { h = mh; w = h * r; }
      const least = Math.min(MIN * Math.max(1, r), MW, MH * r);   // no room on that side: the smallest box of this shape, inside the picture
      if (w < least) { w = least; h = w / r; }
      rect = { x: clamp(left ? s.x - w : s.x, 0, MW - w), y: clamp(up ? s.y - h : s.y, 0, MH - h), w: w, h: h };
      return;
    }
    const R = drag.startRect, m = drag.mode;
    const sx = m.indexOf('w') >= 0 ? -1 : (m.indexOf('e') >= 0 ? 1 : 0), sy = m.indexOf('n') >= 0 ? -1 : (m.indexOf('s') >= 0 ? 1 : 0);
    let w = rect.w, h = rect.h;
    if (sx && sy) { if (w / h > r) w = h * r; else h = w / r; }
    else if (sx) h = w / r;
    else w = h * r;
    const ax = sx < 0 ? R.x + R.w : (sx > 0 ? R.x : R.x + R.w / 2), ay = sy < 0 ? R.y + R.h : (sy > 0 ? R.y : R.y + R.h / 2);
    const room = function (a, side, max) { return side < 0 ? a : (side > 0 ? max - a : 2 * Math.min(a, max - a)); };
    const mw = room(ax, sx, MW), mh = room(ay, sy, MH);
    if (w > mw) { w = mw; h = w / r; }
    if (h > mh) { h = mh; w = h * r; }
    rect = { x: sx < 0 ? ax - w : (sx > 0 ? ax : ax - w / 2), y: sy < 0 ? ay - h : (sy > 0 ? ay : ay - h / 2), w: w, h: h };
  }
  function tc2Sync() {
    if (!tc2) return;
    tc2.sh.querySelectorAll('button[data-s]').forEach(function (b) {
      const on = b.getAttribute('data-s') === shape; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  /* the board's box on the picture (it sits on footage, so white in both looks): the dim the look's (warm, .62 in Dark and .58 in
     Light), the thirds in white at 40 in 100, the edge a 1.5 px white line, and at each corner a white bracket 18 px along both
     sides and at each side's middle a white bar 20 px long, 3 px thick; the handles are where they always were */
  function tc2Marks(g, r, c) {
    const light = document.documentElement.getAttribute('data-ui') === 'light';
    const quad = function () { g.beginPath(); g.moveTo(c.nw.x, c.nw.y); g.lineTo(c.ne.x, c.ne.y); g.lineTo(c.se.x, c.se.y); g.lineTo(c.sw.x, c.sw.y); g.closePath(); };
    g.save();
    g.fillStyle = light ? 'rgba(8,7,6,.58)' : 'rgba(8,7,6,.62)'; g.fillRect(0, 0, r.width, r.height);
    g.globalCompositeOperation = 'destination-out'; quad(); g.fill();
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1;
    for (let i = 1; i <= 2; i++) {
      const a = srcDisp(rect.x + rect.w * i / 3, rect.y), b = srcDisp(rect.x + rect.w * i / 3, rect.y + rect.h);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      const d = srcDisp(rect.x, rect.y + rect.h * i / 3), e = srcDisp(rect.x + rect.w, rect.y + rect.h * i / 3);
      g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(e.x, e.y); g.stroke();
    }
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; quad(); g.stroke();
    const along = function (a, b, d) { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, k = Math.min(d, L / 2) / L; return { x: a.x + dx * k, y: a.y + dy * k }; };
    g.lineWidth = 3; g.lineCap = 'butt'; g.lineJoin = 'miter';
    [['nw', 'ne', 'sw'], ['ne', 'nw', 'se'], ['se', 'ne', 'sw'], ['sw', 'nw', 'se']].forEach(function (t) {
      const o = c[t[0]], a = along(o, c[t[1]], 18), b = along(o, c[t[2]], 18);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(o.x, o.y); g.lineTo(b.x, b.y); g.stroke();
    });
    [['nw', 'ne'], ['ne', 'se'], ['se', 'sw'], ['sw', 'nw']].forEach(function (t) {
      const a = c[t[0]], b = c[t[1]], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, u = along(m, b, 10), v = along(m, a, 10);
      g.beginPath(); g.moveTo(v.x, v.y); g.lineTo(u.x, u.y); g.stroke();
    });
    g.restore();
    return true;
  }
  function tc2Size() {
    if (!tc2 || !rect) return;
    const w = String(Math.round(rect.w)), h = String(Math.round(rect.h));
    tc2.sz.querySelector('.n-tc-szp').textContent = w + ' × ' + h + ' px';
    tc2.sz.querySelector('.n-tc-w').textContent = w;
    tc2.sz.querySelector('.n-tc-h').textContent = h;
  }

  FM.cropTool = {
    isActive() { return !!active; },
    /* Simple mode P1 (DESIGN §6.4): has the box moved since the tool opened? Read-only — the editor switch asks before it
       closes a crop he has changed, and an untouched one never warns. */
    changed() { return !!(active && rect && rect0) && ['x', 'y', 'w', 'h'].some(k => Math.abs(rect[k] - rect0[k]) > 1e-6); },
    layerId() { return active ? active.layerId : null; },
    start(layerId) {
      if (active) this.stop();   // re-entry guard (like text-edit/point-edit/touch-up) — reopening crop used to orphan the old overlay + leave the old layer's _cropEditing stuck true
      // No viewport reset here any more (queue 837): this overlay has been placed by FM.placeOverlayOnCanvas and drawn through
      // FM.projectToOverlay for a long time, both zoom-aware, and the pointer comes in through FM.eventToProject — so the reason
      // the old line gave ("a zoomed viewport double-scales it") stopped being true. queue 742 removed the byte-identical line
      // from the mask tool for the same reason; this is the sibling it missed. Zoom in, open this, and the zoom he set stays.
      // (js/touchup-tool.js kept its reset until its box could follow the zoom, queue 561.)
      const l = FM.scene.layers.find(x => x.id === layerId);
      const m = l && FM.media ? FM.media.get(l.id) : null;
      if (!l || !m || !m.width || !m.height) { if (FM.toast) FM.toast('Nothing to crop'); return; }
      if (FM.selectLayer) FM.selectLayer(l.id);
      MW = m.width; MH = m.height;
      // seed from the existing crop (before _cropEditing flips the frame to full)
      const cur = FM.cropOf ? FM.cropOf(l, FM.time) : null;
      rect = (cur && !cur.full) ? { x: cur.x, y: cur.y, w: cur.w, h: cur.h } : { x: 0, y: 0, w: MW, h: MH };
      rect0 = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
      active = { layerId };
      l._cropEditing = true; FM.requestRender();
      const wrap = document.getElementById('canvas-wrap');
      overlay = document.createElement('canvas'); overlay.id = 'crop-overlay';
      wrap.appendChild(overlay);
      overlay.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);   // OS-cancelled crop-box drag ends the drag cleanly
      window.addEventListener('resize', onResize);
      wrap.addEventListener('fm-viewport', onResize);   // +, − and Fit while it is open: the box was left where it stood in the old crop until a handle was pulled (queue 561)
      bar = document.createElement('div'); bar.id = 'crop-bar';
      /* its three buttons and nothing else (his words, 23 Nov: "There shouldn't be any explanations like that. We have tutorials for a
         reason"): the bar said "Drag to crop" all the while the tool was open, and every start raised "Drag a crop box on the video" */
      bar.innerHTML = '<button class="cb-reset" type="button">Reset</button><button class="cb-cancel" type="button">Cancel</button><button class="cb-done" type="button">Done</button>';
      document.body.appendChild(bar);
      bar.querySelector('.cb-reset').addEventListener('click', () => { rect = { x: 0, y: 0, w: MW, h: MH }; redraw(); });
      bar.querySelector('.cb-cancel').addEventListener('click', cancel);
      bar.querySelector('.cb-done').addEventListener('click', commit);
      tc2Arm(l);   // #1255 TL1: under the look, in Full, the bar is the TC2 panel
      document.body.classList.add('cropping');
      draw();
    },
    stop() { if (active) cancel(); },
    redraw() { if (active) redraw(); },
  };
  // #1255 TL1 suite seams: the box in source pixels, and the TC2 panel's parts (null with the look off or in Simple)
  FM.cropTool._rect = function () { return rect && active ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h } : null; };
  FM.cropTool._tc2 = function () { return tc2; };
})(window.FM);
