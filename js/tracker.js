/* FreeMotion — Motion / Head tracker.
 * The user taps the head (or any feature) on the canvas; we template-match that patch across every
 * frame of the clip (no ML, works offline on iOS), then write x/y keyframes so the layer FOLLOWS it
 * — keeping the tapped point pinned where it started. The keyframes are ordinary keyframes, so you
 * can drag/adjust them afterwards for touch-ups. It won't always be perfect, hence the seed tap +
 * editable result. Runs on a downscaled frame cache; block-match is coarse→fine with a template
 * that adapts slowly and a velocity fallback when the match gets weak (occlusion / motion blur).
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  let overlay = null, bar = null, seedBox = null, picking = null;

  const preview = () => document.getElementById('preview');

  // ---- geometry: canvas/project ↔ layer-content(media px) (ignores skew/Z — fine for a point seed) ----
  function geom(layer, t) {
    const tr = layer.transform, sc = FM.evalProp(tr.scale, t) || 1e-6;
    const sz = FM.layerSize(layer);
    /* bughunt5 #7: THE FLIP, folded into the scale. The renderer mirrors a flipped layer innermost (compositor.js
       applyLayerTransform: `ctx.scale(layer.flipH ? -1 : 1, layer.flipV ? -1 : 1)` after the scale, and FM.layerUVToCanvas the
       same), and with no skew a mirror and a scale are both diagonal, so they commute: a sign on scX / scY is that exact map.
       Without it a tap on a flipped clip seeded the mirror spot about the anchor (the seed box drawn through the same wrong
       inverse, so it sat under his finger) and the keys moved the layer the wrong way. Every use below reads scX / scY. */
    return {
      x: FM.evalProp(tr.x, t), y: FM.evalProp(tr.y, t),
      scX: ((sc * (tr.scaleX != null ? FM.evalProp(tr.scaleX, t) : 1)) || 1e-6) * (layer.flipH ? -1 : 1),
      scY: ((sc * (tr.scaleY != null ? FM.evalProp(tr.scaleY, t) : 1)) || 1e-6) * (layer.flipV ? -1 : 1),
      rot: (FM.evalProp(tr.rotation, t) || 0) * Math.PI / 180,
      ax: (typeof tr.anchorX === 'number') ? tr.anchorX : 0.5,
      ay: (typeof tr.anchorY === 'number') ? tr.anchorY : 0.5,
      w: sz.w, h: sz.h,
    };
  }
  function projToContent(layer, t, px, py) {   // project px → content(media) px
    const g = geom(layer, t), dx = px - g.x, dy = py - g.y, c = Math.cos(-g.rot), s = Math.sin(-g.rot);
    const rx = (dx * c - dy * s) / g.scX, ry = (dx * s + dy * c) / g.scY;
    return { x: rx + g.w * g.ax, y: ry + g.h * g.ay };
  }
  function contentToProj(layer, t, cx, cy) {   // content px → project px
    const g = geom(layer, t), lx = g.scX * (cx - g.w * g.ax), ly = g.scY * (cy - g.h * g.ay);
    const c = Math.cos(g.rot), s = Math.sin(g.rot);
    return { x: g.x + lx * c - ly * s, y: g.y + lx * s + ly * c };
  }
  function evtToProject(e) {
    return FM.eventToProject(e);   // shared conversion: honours the preview's render scale and crop origin
  }

  // ---- grayscale frame extraction (cached per source-frame index) ----
  function grayFrom(bmp, gw, gh, scratch) {
    const c = scratch.getContext('2d', { willReadFrequently: true });
    c.clearRect(0, 0, gw, gh);
    try { c.drawImage(bmp, 0, 0, gw, gh); } catch (e) { return null; }
    let d; try { d = c.getImageData(0, 0, gw, gh).data; } catch (e) { return null; }
    const g = new Float32Array(gw * gh);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return g;
  }

  // SAD of a template (Float32 tw×th) against gray (gw×gh) placed with top-left (ox,oy).
  function sad(tpl, tw, th, gray, gw, gh, ox, oy, best) {
    let s = 0;
    for (let y = 0; y < th; y++) {
      const gy = oy + y; if (gy < 0 || gy >= gh) { s += tw * 60; if (s >= best) return s; continue; }
      const gRow = gy * gw, tRow = y * tw;
      for (let x = 0; x < tw; x++) {
        const gx = ox + x;
        s += (gx < 0 || gx >= gw) ? 60 : Math.abs(tpl[tRow + x] - gray[gRow + gx]);
      }
      if (s >= best) return s;   // early out
    }
    return s;
  }

  // Find the template's best (sub-pixel) position near (cx,cy) in the gray frame. Returns {x,y,conf}.
  function matchAt(tpl, tw, th, gray, gw, gh, cx, cy) {
    const half = tw / 2, halfV = th / 2;
    let bx = Math.round(cx - half), by = Math.round(cy - halfV);
    // coarse ±24 step 3, then fine ±2 step 1
    let best = Infinity, second = Infinity, bestX = bx, bestY = by;
    const scan = (x0, y0, R, step) => {
      for (let dy = -R; dy <= R; dy += step) for (let dx = -R; dx <= R; dx += step) {
        const s = sad(tpl, tw, th, gray, gw, gh, x0 + dx, y0 + dy, best === Infinity ? Infinity : best * 1.4);
        if (s < best) { second = best; best = s; bestX = x0 + dx; bestY = y0 + dy; }
        else if (s < second) second = s;
      }
    };
    scan(bx, by, 24, 3);
    scan(bestX, bestY, 2, 1);
    // sub-pixel: parabola in x and y around the best using neighbour SADs
    const sC = sad(tpl, tw, th, gray, gw, gh, bestX, bestY, Infinity);
    const sL = sad(tpl, tw, th, gray, gw, gh, bestX - 1, bestY, Infinity);
    const sR = sad(tpl, tw, th, gray, gw, gh, bestX + 1, bestY, Infinity);
    const sU = sad(tpl, tw, th, gray, gw, gh, bestX, bestY - 1, Infinity);
    const sD = sad(tpl, tw, th, gray, gw, gh, bestX, bestY + 1, Infinity);
    const denomX = (sL - 2 * sC + sR), denomY = (sU - 2 * sC + sD);
    const ddx = denomX > 1e-3 ? 0.5 * (sL - sR) / denomX : 0;
    const ddy = denomY > 1e-3 ? 0.5 * (sU - sD) / denomY : 0;
    const conf = second > 0 ? Math.max(0, (second - best) / second) : 0;
    return { x: bestX + half + Math.max(-1, Math.min(1, ddx)), y: bestY + halfV + Math.max(-1, Math.min(1, ddy)), sad: best, conf: conf, area: tw * th };
  }

  // ---- Ramer–Douglas–Peucker on one channel: which indices to KEEP as keyframes ----
  function rdpKeep(times, vals, keep, lo, hi, tol) {   // iterative (explicit stack) — no overflow on long tracks
    const stack = [[lo, hi]];
    while (stack.length) {
      const seg = stack.pop(), a = seg[0], b = seg[1];
      if (b <= a + 1) continue;
      const t0 = times[a], v0 = vals[a], t1 = times[b], v1 = vals[b], dt = (t1 - t0) || 1e-6;
      let worst = -1, wd = tol;
      for (let i = a + 1; i < b; i++) {
        const pred = v0 + (v1 - v0) * (times[i] - t0) / dt;
        const d = Math.abs(vals[i] - pred);
        if (d > wd) { wd = d; worst = i; }
      }
      if (worst >= 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
    }
  }

  // ================= run the track =================
  /* CONTENT PIXELS ⇄ CACHE PIXELS, in one place and exported (BUG-HUNT: the crop origin was missing).
   * A cropped layer's content coordinates start at (crop.x, crop.y) in the source, while the frame
   * cache is scaled from the FULL source — so the origin has to be added going in and taken off coming
   * out. These two are each other's inverse by construction, which is exactly the property that was
   * broken before: the seed box on screen was drawn through one transform and the template grabbed
   * through another, so the tracker locked onto a feature 600px away and nothing looked wrong.
   * A factory rather than inline arithmetic so the suite can check it without building a frame cache
   * and running a real track over it. */
  /* HOW MANY BYTES A TRACK MAY CACHE, exported so the suite can hold it to the device limit without
   * running a track. It used to floor at 96MB and ceiling at 360MB on EVERY device, ignoring
   * `FM.frameCacheLimits()` — which exists because of the v4.70 OOM fix and caps a 2GB phone at 128MB.
   * A 60s 1080x1920 clip therefore budgeted 360MB of ImageBitmaps on a phone, and the grayscale map
   * that used to sit beside it doubled that. */
  function trkBudget(clipFrames) {
    const lim = FM.frameCacheLimits ? FM.frameCacheLimits() : null;
    const cap = (lim && lim.maxBytes) ? lim.maxBytes : 96 * 1024 * 1024;
    return Math.min(cap, Math.max(48 * 1024 * 1024, clipFrames * 400 * 225 * 4));
  }
  FM._trkBudget = trkBudget;

  function trkMap(cr, rx, ry) {
    const ox = (cr && cr.x) || 0, oy = (cr && cr.y) || 0;
    return {
      toCache: function (p) { return { x: (ox + p.x) * rx, y: (oy + p.y) * ry }; },
      toContent: function (p) { return { x: p.x / rx - ox, y: p.y / ry - oy }; },
    };
  }
  FM._trkMap = trkMap;

  /* Yield the main thread WITHOUT being background-throttled.
   *
   * requestAnimationFrame would be the obvious choice and is the wrong one: a hidden tab stops firing
   * it, so switching apps mid-track would park the tracker indefinitely. setTimeout(0) is floored to a
   * second or more in a backgrounded tab. exporter.js learned both of these the hard way (its own note
   * records a 2-second GIF export turning into minutes) and settled on MessageChannel, which is not
   * timer-throttled. Same trick, same reason. */
  const _tickCh = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
  let _tickQ = [];
  if (_tickCh) _tickCh.port1.onmessage = () => { const q = _tickQ; _tickQ = []; q.forEach(r => r()); };
  function nextTick() {
    if (!_tickCh) return new Promise(r => setTimeout(r, 0));
    return new Promise(r => { _tickQ.push(r); _tickCh.port2.postMessage(0); });
  }

  let tracking = null;   // #1379: what the next track waits for (track)
  FM.tracker = {
    isPicking() { return !!picking; },
    layerId() { return picking && picking.layer ? picking.layer.id : null; },   // queue 921 S0: for FM.cancelGesturesOn

    // Enter pick mode: overlay captures ONE tap → seed point + adjustable box, then Track/Cancel.
    pick(layer) {
      // No viewport reset (queue 770): the overlay is placed and mapped zoom-aware below.
      if (!layer || layer.type !== 'video') { if (FM.toast) FM.toast('Motion tracking works on a video/clip layer'); return; }
      if (layer.parent && FM.toolRow && FM.toolRow.on()) { if (FM.toast) FM.toast('Unlink its parent first: tracking cannot follow a parent’s motion', 3500); return; }   // #1255 TL2: no dash (rule 16)
      if (layer.parent) { if (FM.toast) FM.toast('Un-parent this layer first. Tracking can’t account for a parent’s motion', 3500); return; }
      const m = FM.media.get(layer.id);
      if (!m || !m.el || !m.width) { if (FM.toast) FM.toast('This layer has no trackable footage'); return; }
      this.cancel();
      picking = { layer: layer, seed: null };
      const wrap = document.getElementById('canvas-wrap');
      overlay = document.createElement('canvas'); overlay.id = 'trk-overlay';
      wrap.appendChild(overlay);
      const paint = () => {
        const cv = preview();
        const r = FM.placeOverlayOnCanvas(overlay, cv);   // queue 770: the shared placement — a zoomed preview is a crop, and this knows it
        const dpr = window.devicePixelRatio || 1;
        overlay.width = Math.round(r.width * dpr); overlay.height = Math.round(r.height * dpr);
        const g = overlay.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
        if (picking && picking.seed) {
          const k = FM.previewDispScale ? FM.previewDispScale() : (r.width / cv.width);   // CSS px per PROJECT px — the box's SIZE still scales by this
          const sp = contentToProj(layer, FM.time, picking.seed.x, picking.seed.y);
          const o = FM.projectToOverlay(cv, sp.x, sp.y);   // queue 770: the crop origin, not origin 0
          const bx = o.x, by = o.y, hw = (picking.boxPx || 60) * k / 2;
          if (trkLook(g, bx, by, hw, sp)) return;   // #1255 TL2: TR2's corners and centre dot, and the row's magnifier (below)
          const ac = document.documentElement.getAttribute('data-ui') === 'light' ? '#d9411f' : document.documentElement.getAttribute('data-ui') === 'cutline' ? '#ffb29f' : '#29d9bb';   // #1255 (the design review's L7)   // #1255, the new light look
          g.strokeStyle = ac; g.lineWidth = 2; g.strokeRect(bx - hw, by - hw, hw * 2, hw * 2);
          g.fillStyle = ac; g.beginPath(); g.arc(bx, by, 3, 0, 6.2832); g.fill();
        }
      };
      picking._paint = paint; paint();
      FM._trackerPaint = paint;   // suite seam (queue 770)
      overlay.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const pj = evtToProject(e);
        picking.seed = projToContent(layer, FM.time, pj.x, pj.y);
        picking.seedT = FM.time;
        picking.boxPx = Math.round(Math.max(40, Math.min(m.width, m.height) * 0.16));
        paint(); showBar();
      });
      showBar();
      trkRow(layer);   // #1255 TL2: under the new look the bar's buttons stand in the add row's place (a phone) or on the card (a computer)
      window.addEventListener('resize', paint);
      picking._onResize = paint;
      wrap.addEventListener('fm-viewport', paint);   // queue 790: Fit / + / − / a pinch while picking re-place the box for the new crop
      picking._onViewport = paint;
    },

    cancel() {
      if (overlay) { overlay.remove(); overlay = null; }
      if (bar) { bar.remove(); bar = null; }
      if (FM.toolRow) FM.toolRow.close('track');   // #1255 TL2: the row or card that stood in for the bar
      if (picking && picking._onResize) window.removeEventListener('resize', picking._onResize);
      if (picking && picking._onViewport) { const w = document.getElementById('canvas-wrap'); if (w) w.removeEventListener('fm-viewport', picking._onViewport); }
      picking = null;
    },

    // Track the seeded point across the clip and write x/y keyframes.
    /* #860 hunt #6 (review G4): the body takes a reused preview cache over (account off) while it reads it; this hands it back to the
       account when the track is over, however it ends, so a reversed clip's cache can be shared and thinned again afterwards. */
    async track(layer, seed, seedT, boxContentPx, onProgress) {
      /* #1379: ONE AT A TIME. The editor is live while a clip is tracked, so another track can be asked for meanwhile, of the same clip too. It waits for the first: it would
         hold a second set of frames beside that one's, or have those made anew while they are read. */
      const before = tracking; let over = null;
      const mine = tracking = new Promise(r => { over = r; });
      if (before) await before;
      const m0 = layer ? FM.media.get(layer.id) : null;
      try { return await FM.tracker._trackBody(layer, seed, seedT, boxContentPx, onProgress); }
      /* #1234: …and one the track made itself, which stays with a reversed or frame-blended clip, is the preview's from here on as well: it is of the part the
         clip showed, so FM.ensureReverseCache has to be able to put new frames in its place when the clip is pulled out past it. */
      finally {
        const fc = m0 && m0.frameCache; if (fc && (fc._trackTook || (fc.scaled && !fc.account))) { fc.account = true; delete fc._trackTook; }
        if (tracking === mine) tracking = null;
        over();
        if (FM.makeFramesSoon) FM.makeFramesSoon();   // #1379: the other clips get back what they gave up for it
      }
    },
    async _trackBody(layer, seed, seedT, boxContentPx, onProgress) {
      const m = FM.media.get(layer.id);
      if (!m || !m.el) return false;
      const P = FM.scene.project, fps = P.fps || 30;
      // downscaled frame cache to run the matcher on (fast, offline)
      const trkFps = Math.min(fps, 30);
      // budget the cache so we keep ~1 unique frame per tracked frame (up to a sane cap), not a fixed 194
      const clipFrames = Math.ceil(layer.duration * trkFps);
      /* THROUGH THE DEVICE LIMIT (BUG-HUNT: "Tracker retains a full-frame Float32Array for every cached
         frame, doubling an already over-budget cache"). This floored at 96MB and ceilinged at 360MB on
         every device, ignoring `FM.frameCacheLimits()` — which exists because of the v4.70 OOM fix and
         caps a 2GB phone at 128MB. A 60s 1080x1920 clip budgeted 360MB of ImageBitmaps here. */
      const budget = trkBudget(clipFrames), part = FM.clipSpan(m, [layer]);   // #1234: …of the part it shows, or a cut from a long video was followed through a few frames of it
      /* #1379: …AND OUT OF THE ONE TOTAL FOR EVERY PREVIEW FRAME (FM.previewFrameShare, js/frames.js), in its turn. They were made on top of all that the preview held: 230 MB where an
         iPhone has room for 128, and it closes the page. What the clip has of its own goes first, unless this goes on with it. Only the making has a turn, not the matching, or a
         Play pressed meanwhile would wait for all of it. */
      const waits = {}, gone = () => m._released || FM.layerById(FM.scene, layer.id) !== layer;
      FM.framesAsked.push(waits);   // he waits for it, so what is made in the background makes way (js/app.js)
      const fc = await FM.frameTurn(async () => {
        try {
          if (gone()) return null;
          const had = m.frameCache, opts = Object.assign({ maxDim: 440, shouldAbort: gone }, part);
          if (!(had && had.fps === trkFps && had.scaled && FM.frameCacheCovers(had, part))) {
            if (had && had.account) FM.clearFrameCache(m);
            opts.maxBytes = FM.previewFrameShare(m, FM.frameCacheLimits(), budget);
            if (FM.frameCachePlan(m, trkFps, opts).count < 2) return null;   // no room: another clip is being tracked. Nothing can be followed through one frame
          }
          await FM.buildFrameCache(m, trkFps, null, opts);
          /* #860 hunt #6 (review F5): at 24 fps or less buildFrameCache hands back the PREVIEW's own cache, which the preview frame
             account may thin or give back while this reads it across awaits. A cache the tracker is reading is the tracker's: with
             account off the account counts it and never touches it. */
          if (m.frameCache && m.frameCache.account) { m.frameCache.account = false; m.frameCache._trackTook = true; }   // track() hands it back when the track is over
          return m.frameCache;
        } finally { FM.framesAsked.splice(FM.framesAsked.indexOf(waits), 1); }
      });
      if (!fc || !fc.count) return false;
      // cache frames are stored at (fc.w × fc.h); content(media) px → cache px by this ratio
      const cw = fc.w || (m.width), ch = fc.h || (m.height);
      const rx = cw / m.width, ry = ch / m.height;
      /* THE CROP ORIGIN (BUG-HUNT: "Motion tracker ignores layer.crop and builds its template from the
         wrong source pixels"). `geom()` sizes the layer with `FM.layerSize`, which for a cropped clip
         returns the CROP BOX — so the seed arriving here is in crop-box space, where local (0,0) is
         source pixel (crop.x, crop.y). But rx/ry above are cache-over-FULL-SOURCE, so without adding the
         origin the template is grabbed from the wrong part of the picture entirely: the entry's example
         is a 1080x1920 clip cropped to y=600, where tapping the centre templates source (540,540)
         instead of (540,1140) — 600px away, locking onto a different feature and writing keyframes that
         follow it. It fails silently, because the seed box is drawn through the exact inverse transform
         and lands correctly on the tapped feature.
         Only the ORIGIN needs adding: a crop does not scale, so rx/ry remain right for converting
         sizes, which is all `boxContentPx` is used for. */
      const cr = (FM.cropOf ? FM.cropOf(layer, seedT) : null) || { x: 0, y: 0 };
      const { toCache, toContent } = trkMap(cr, rx, ry);
      const scratch = document.createElement('canvas'); scratch.width = cw; scratch.height = ch;
      /* ONE SLOT, not a map. This memoised every frame index it touched and never evicted, and each
         entry is a Float32Array of cw*ch — the same byte count as the ImageBitmap it came from — so
         peak memory was ~2x the frame-cache budget: measured at ~720MB for a 60s clip on a device whose
         real budget is 96-128MB, which is a mobile Safari OOM-kill mid-track.
         It bought nothing, either: `walk(1)` and `walk(-1)` visit disjoint, monotonically ordered
         ranges, so the only repeat read is the immediately-previous index — which one slot serves. */
      let _gIdx = -1, _gVal = null;
      const grayAt = (idx) => {
        if (idx === _gIdx) return _gVal;
        const bmp = fc.frames[idx]; if (!bmp) return null;
        _gIdx = idx; _gVal = grayFrom(bmp, cw, ch, scratch);
        return _gVal;
      };
      const idxForTime = (t) => {
        const local = FM.layerLocalTime(layer, t); if (local == null) return -1;
        const i = Math.round(FM.frameCacheAt(fc, local)); return i < 0 ? 0 : i >= fc.count ? fc.count - 1 : i;
      };

      // build the timeline-frame list across the clip
      const t0 = layer.start, t1 = layer.start + layer.duration - 1e-6, frames = [];
      const MAXTRK = 2400;   // frame budget — beyond this, sample every Nth timeline frame
      const stepFr = Math.max(1, Math.ceil((layer.duration * fps) / MAXTRK));
      for (let t = t0; t <= t1; t += stepFr / fps) frames.push(FM.snapFrame(t));
      const sT = FM.snapFrame(seedT);
      let seedIdxInList = 0, seedBest = Infinity;
      for (let i = 0; i < frames.length; i++) { const d = Math.abs(frames[i] - sT); if (d < seedBest) { seedBest = d; seedIdxInList = i; } }

      // seed template (cache px)
      const tw = Math.max(16, Math.round(boxContentPx * rx) | 1), th = tw;
      const seedGray = grayAt(idxForTime(frames[seedIdxInList]));
      if (!seedGray) return false;
      let template = new Float32Array(tw * th);
      const _sc = toCache(seed); const scx = _sc.x, scy = _sc.y;
      (function seedTpl() {
        const ox = Math.round(scx - tw / 2), oy = Math.round(scy - th / 2);
        for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
          const gx = ox + x, gy = oy + y;
          template[y * tw + x] = (gx >= 0 && gx < cw && gy >= 0 && gy < ch) ? seedGray[gy * cw + gx] : 0;
        }
      })();
      const seedTemplate = template.slice();

      // walk outward from the seed in both directions
      const pos = new Array(frames.length);   // {cx,cy} content px per frame
      pos[seedIdxInList] = { cx: seed.x, cy: seed.y };
      /* ASYNC, and it yields. Everything after buildFrameCache used to run as one uninterrupted
       * synchronous block — both match passes, the template adaptation, the simplification and the
       * keyframe write. So the browser could not repaint until the whole thing returned: the app froze
       * solid, and the "Tracking… 40%" toast the code goes to the trouble of computing was written to
       * the DOM and never once appeared on screen. On a phone a multi-second main-thread block also
       * risks the OS killing the tab. Every 8th frame it stands aside and lets the page draw. */
      const walk = async (dir) => {
        let last = { x: scx, y: scy }, vel = { x: 0, y: 0 }, tpl = seedTemplate.slice();
        for (let k = seedIdxInList + dir; k >= 0 && k < frames.length; k += dir) {
          const gray = grayAt(idxForTime(frames[k]));
          if (!gray) { pos[k] = pos[k - dir] || pos[seedIdxInList]; continue; }
          const guess = { x: last.x + vel.x, y: last.y + vel.y };
          const r = matchAt(tpl, tw, th, gray, cw, ch, guess.x, guess.y);
          const good = r.conf > 0.06 && r.sad / r.area < 46;
          const nx = good ? r.x : guess.x, ny = good ? r.y : guess.y;
          vel = { x: (nx - last.x) * 0.6 + vel.x * 0.4, y: (ny - last.y) * 0.6 + vel.y * 0.4 };
          last = { x: nx, y: ny };
          const _pc = toContent({ x: nx, y: ny });
          pos[k] = { cx: _pc.x, cy: _pc.y };   // …and back off on the way out
          if (good) {   // adapt the template slowly toward the current patch (appearance drift)
            const ox = Math.round(nx - tw / 2), oy = Math.round(ny - th / 2), a = 0.12;
            for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
              const gx = ox + x, gy = oy + y;
              if (gx >= 0 && gx < cw && gy >= 0 && gy < ch) { const i = y * tw + x; tpl[i] = tpl[i] * (1 - a) + gray[gy * cw + gx] * a; }
            }
          }
          if (onProgress) onProgress();
          if (((k - seedIdxInList) & 7) === 0) {
            await nextTick();
            // Yielding is what makes the editor live again, and a live editor can delete this clip or
            // undo it out from under us. Stop the moment that happens rather than spending the rest of
            // the clip matching frames for a layer nobody can see. (See the liveness check at the write.)
            if (!FM.layerById || FM.layerById(FM.scene, layer.id) !== layer) return false;
          }
        }
        return true;
      };
      if (!(await walk(1)) || !(await walk(-1))) return false;
      for (let k = 0; k < frames.length; k++) if (!pos[k]) pos[k] = pos[seedIdxInList];

      // convert tracked content points → layer x/y so the seed point stays pinned where it started
      const target = contentToProj(layer, seedT, seed.x, seed.y);
      const times = [], xs = [], ys = [];
      for (let k = 0; k < frames.length; k++) {
        const t = frames[k], g = geom(layer, t), p = pos[k];
        const lx = g.scX * (p.cx - g.w * g.ax), ly = g.scY * (p.cy - g.h * g.ay);
        const c = Math.cos(g.rot), s = Math.sin(g.rot);
        times.push(t); xs.push(Math.round(target.x - (lx * c - ly * s))); ys.push(Math.round(target.y - (lx * s + ly * c)));
      }
      // simplify jointly (union of x & y RDP keeps) → sparse, EDITABLE keyframes
      const keep = new Array(frames.length).fill(0);
      keep[0] = keep[frames.length - 1] = 1;
      rdpKeep(times, xs, keep, 0, frames.length - 1, 1.6);
      rdpKeep(times, ys, keep, 0, frames.length - 1, 1.6);
      /* bughunt5 #6: LINEAR, because the thinning above is. rdpKeep drops every frame within 1.6 px of the STRAIGHT line between
         two kept frames, so the keys only reproduce the track if the layer moves in a straight line between them. Ease In-Out ran
         each segment on 2f² instead: up to 12.5 % of its travel off the tracked point at its quarter points, and a dead stop at
         every key. Audio → keyframes thins with its own copy of this RDP (audio-react.js) and writes 'linear' for the same reason. */
      const kfX = [], kfY = [];
      for (let k = 0; k < frames.length; k++) if (keep[k]) {
        kfX.push({ t: times[k], v: xs[k], e: 'linear' });
        kfY.push({ t: times[k], v: ys[k], e: 'linear' });
      }
      if (kfX.length < 2) return false;
      /* THE LAYER MUST STILL BE THE ONE IN THE SCENE. This function captures `layer` before awaiting
       * buildFrameCache — tens of seconds on a normal clip — and now yields all the way through the
       * match as well, so the editor is live for the whole of it. FM.history.restore replaces
       * FM.scene.layers wholesale with freshly parsed objects, so one undo during a track detaches the
       * object we are holding; deleting the clip removes it outright. Writing to that orphan threw the
       * keyframes away silently and STILL reported "Tracked — 47 keyframes added", so the user was told
       * a minute of work had succeeded and found nothing on the clip and nothing to undo. Returning
       * false puts the caller on its existing "could not track" branch, which is the truth.
       * FM.splitLayer has carried exactly this guard since it hit the same race. */
      if (!FM.layerById || FM.layerById(FM.scene, layer.id) !== layer) return false;
      layer.transform.x = { kf: kfX };
      layer.transform.y = { kf: kfY };
      /* GIVE THE CACHE BACK. Nothing cleared it, so a track left its frames resident for the rest of
         the session — and `FM.ensureReverseCache` then short-circuits on a cache built for tracking at
         a tracking resolution. Kept only where the layer genuinely uses one: a reversed or
         frame-blended clip plays from it. */
      if (!layer.reversed && !layer.frameBlend && FM.clearFrameCache) {
        try { FM.clearFrameCache(m); } catch (e) {}
      }
      if (FM.history) FM.history.commit();
      FM.requestRender(); if (FM.canvasEdit) FM.canvasEdit.update(); if (FM.timeline) FM.timeline.rebuild(); if (FM.inspector) FM.inspector.refresh();
      return kfX.length;
    },
  };

  function showBar() {
    if (bar) bar.remove();
    bar = document.createElement('div'); bar.id = 'trk-bar';
    const msg = document.createElement('span');
    /* #1255 (his words, 23 Nov: "There shouldn't be any explanations like that"): the bar says what IS, a point set or not yet, and not how
       to use the tool. It read "Tap the head (or any feature) to track" and "Tracking point set — Track to follow it, or tap again to
       move it". */
    msg.textContent = picking && picking.seed ? 'Point set' : 'No point yet';
    bar.appendChild(msg);
    if (picking && picking.seed) {
      const go = document.createElement('button'); go.className = 'btn btn-accent'; go.textContent = 'Track';
      go.addEventListener('click', async () => {
        const L = picking.layer, seed = picking.seed, seedT = picking.seedT, box = picking.boxPx;
        FM.tracker.cancel();
        if (FM.toast) FM.toast('Tracking…', 0);
        let done = 0; const total = Math.max(1, Math.round((L.duration) * (FM.scene.project.fps || 30)));
        try {
          const n = await FM.tracker.track(L, seed, seedT, box, () => { done++; if (done % 8 === 0 && FM.toast) FM.toast('Tracking… ' + Math.min(99, Math.round(done / total * 100)) + '%', 0); });
          if (FM.hideToast) FM.hideToast();
          if (FM.toolRow && FM.toolRow.on()) { if (FM.toast) FM.toast(n ? (n + ' keyframes added') : 'Could not track this point', 3500); return; }   // #1255 TL2: the result in plain words, no dash and no how-to (rules 16 and 14)
          if (FM.toast) FM.toast(n ? ('Tracked: ' + n + ' keyframes added, drag them to touch up') : 'Could not track. Try a more distinct point', 3500);
        } catch (e) { if (FM.hideToast) FM.hideToast(); if (FM.toast) FM.toast('Tracking failed', 2500); }
      });
      bar.appendChild(go);
    }
    const cancel = document.createElement('button'); cancel.className = 'btn'; cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => FM.tracker.cancel());
    bar.appendChild(cancel);
    document.body.appendChild(bar);
    trkSync();   // #1255 TL2: the row's Track follows the bar's
  }

  /* ═══ #1255 TL2: TR2, THE TRACKER'S PICK IN THE ADD ROW (his words, 24 Nov about 13:38: "TR2 is good."; boards editor2/TR2-dark-phone
     and TR-REC-{light-phone,dark-desk,light-desk}). Under the new look, in the Full editor (FM.toolRow, js/motion-path.js): on a phone a
     magnifier of the picked point, Cancel and Track in the add row's place; on a computer the card's head (the tool's name, the clip's
     name) over a large magnifier beside Track and Cancel. Track waits, greyed, until a point is picked (the bar showed no Track until
     then). Each presses the bar's own button. On the picture: the box's four corners and its centre in vermilion, paper ink on a dark
     halo, the same in Dark and Light. ---- */
  const TRK = { lp: null, go: null, mag: 2.4, t: null, n: 0 };
  function trkPress(sel) { return () => { const b = bar && bar.querySelector(sel); if (b) b.click(); }; }
  /* the playhead moved under an open pick (a scrub on a computer): the box and the magnifier follow the point, painted again over the
     next three frames so the one that holds the new picture is among them */
  function trkTick() {
    if (!picking || !picking._paint) return;
    if (TRK.t !== FM.time) { TRK.t = FM.time; TRK.n = 3; }
    if (TRK.n > 0) { TRK.n--; picking._paint(); }
  }
  function trkSeedProj() {   // where the picked point is, in the project's pixels, at the playhead
    if (!picking || !picking.seed || !picking.layer) return null;
    return contentToProj(picking.layer, FM.time, picking.seed.x, picking.seed.y);
  }
  function trkRow(layer) {
    TRK.lp = null; TRK.go = null; TRK.t = FM.time; TRK.n = 0;
    if (!(FM.toolRow && FM.toolRow.on())) return;
    const T = FM.toolRow;
    T.open('track', {
      build: (host, phone) => {
        TRK.mag = phone ? 2.4 : 4;
        const lp = document.createElement('span'), cnv = document.createElement('canvas'), xh = document.createElement('span'), cd = document.createElement('span');
        lp.className = 'n-lp'; xh.className = 'n-xh'; cd.className = 'n-cd';
        lp.setAttribute('role', 'img');
        lp.append(cnv, xh, cd);
        const cancel = T.btn('q', 'Cancel', null, trkPress('button.btn:not(.btn-accent)'));
        const go = T.btn('dn', 'Track', 'track', trkPress('.btn-accent'));
        TRK.lp = lp; TRK.go = go;
        if (phone) {
          const sp = document.createElement('span'); sp.className = 'n-sp';
          host.append(lp, sp, cancel, go);
        } else {
          T.head(host, layer ? (layer.name || '') : '', []);
          const row = document.createElement('div'), col = document.createElement('div');
          row.className = 'n-trkd'; col.className = 'n-col';
          col.append(go, cancel);
          row.append(lp, col);
          host.appendChild(row);
        }
        trkSync();
        requestAnimationFrame(() => trkSync());   // a row or card made again (a phone turned computer) draws its magnifier once it is on the screen
      },
      leave: () => FM.tracker.cancel(),
      tick: () => trkTick(),
    });
    trkSync();   // once it is on the screen, so the magnifier has its size
  }
  function trkSync() {   // Track live only once a point is picked; the magnifier says which
    const has = !!(picking && picking.seed);
    if (TRK.go) { TRK.go.disabled = !has; TRK.go.setAttribute('aria-disabled', has ? 'false' : 'true'); }
    if (TRK.lp) { TRK.lp.setAttribute('aria-label', has ? 'Point set' : 'No point yet'); trkLoupe(has ? trkSeedProj() : null); }
  }
  /* the magnifier: what is under the picked point on the picture, drawn from the preview itself, 2.4 times on a phone (40 px) and 4
     times on a computer (150 px), the cross and the vermilion centre over it */
  function trkLoupe(sp) {
    const lp = TRK.lp, cv = preview();
    if (!lp || !lp.isConnected || !cv) return;
    const cnv = lp.querySelector('canvas'); if (!cnv) return;
    const L = lp.clientWidth || 40, dpr = window.devicePixelRatio || 1, W = Math.max(1, Math.round(L * dpr));
    if (cnv.width !== W || cnv.height !== W) { cnv.width = W; cnv.height = W; }
    const g = cnv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, W, W);
    lp.classList.toggle('n-lp-on', !!sp);
    if (!sp) return;
    const RS = cv.__fmRS || 1, ds = (FM.previewDispScale ? FM.previewDispScale() : 1) || 1;
    const sx = (sp.x - (cv.__fmOX || 0)) * RS, sy = (sp.y - (cv.__fmOY || 0)) * RS, sw = L / TRK.mag * RS / ds;
    try { g.drawImage(cv, sx - sw / 2, sy - sw / 2, sw, sw, 0, 0, W, W); } catch (e) {}
  }
  function trkLook(g, bx, by, hw, sp) {
    if (!(FM.toolRow && FM.toolRow.on())) return false;
    const T = FM.toolRow, leg = hw * 0.45, C = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const corners = () => { g.beginPath(); C.forEach(c => { const x = bx + c[0] * hw, y = by + c[1] * hw; g.moveTo(x - c[0] * leg, y); g.lineTo(x, y); g.lineTo(x, y - c[1] * leg); }); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    corners(); g.strokeStyle = T.halo; g.lineWidth = 4.4; g.stroke();
    corners(); g.strokeStyle = T.paper; g.lineWidth = 2; g.stroke();
    g.beginPath(); g.arc(bx, by, 4.2, 0, 6.2832); g.fillStyle = T.accent(); g.fill(); g.strokeStyle = T.paper; g.lineWidth = 1.6; g.stroke();
    trkLoupe(sp);
    return true;
  }
  FM._trkLook = { loupe: () => TRK.lp, track: () => TRK.go };   // suite seam (#1255 TL2)
})(window.FM);
