/* FreeMotion — Pen masks (model + compositing + path interpolation).
 * A NEW, SEPARATE system from the legacy single layer.mask: layer.masks is an OPTIONAL array of vector
 * reveal regions applied to a layer's RASTERIZED plate in FRAME space. Absent/empty => the render is
 * byte-for-byte the old one (buildMaskAlpha returns null, so the compositor skips the whole branch).
 *
 * COORDINATE SPACE (v1, deliberate): mask points live in PROJECT/CANVAS pixel space (0..W, 0..H) — the
 * pen draws where you see, NOT in the layer's local transform space, so the coordinate math stays trivial.
 * A mask.path is EITHER a static pts array ([[x,y] | [x,y,1(smooth)], ...]) OR an animated prop
 * ({ kf:[{ t, v:ptsArray, e }] }) so the WHOLE path can be keyframed (a moving reveal / roto). */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  // Own-property lookups ONLY (a bare TABLE[userStr] walks the prototype chain, so a hostile mode of
  // 'constructor' could resolve to a function — a real, recurring class of bug in this codebase).
  const hasOwn = function (o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); };
  const num = function (v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; };
  const clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  function isAnimated(p) { return p && typeof p === 'object' && Array.isArray(p.kf); }   // byte-identical to scene.js

  // Mask mode -> canvas composite op used when STAMPING a mask onto the alpha buffer: add UNIONS,
  // subtract PUNCHES OUT, intersect KEEPS-ONLY-OVERLAP. Whitelisted by own-property everywhere it is read.
  const COMPOP = { add: 'source-over', subtract: 'destination-out', intersect: 'destination-in' };
  function maskMode(m) { const md = m && m.mode; return hasOwn(COMPOP, md) ? md : 'add'; }

  // Random suffix (like scene.js uid): counter + performance.now() alone can collide across reloads.
  let _idc = 1;
  function maskId() {
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return 'mask_' + (_idc++).toString(36) + Math.floor(now).toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  const masks = {};
  // A new mask: defaults + a fresh id + an EMPTY, closed path (the pen tool fills it in canvas space).
  masks.make = function (mode) {
    return {
      id: maskId(),
      enabled: true,
      mode: hasOwn(COMPOP, mode) ? mode : 'add',
      feather: 0,
      opacity: 1,
      invert: false,
      closed: true,
      path: []
    };
  };
  FM.masks = masks;

  // Resolve a keyframe's easing to an eased progress f — mirrors scene.js evalProp (a parameterised ez, then a
  // custom bez, then a named EASES fn, then a named EASE_PRESETS bezier) so a keyframed PATH eases like every other prop.
  function easeF(kf, f) {
    /* hunt5 later C: a key eased from the graph editor's Bounce or Steps rail carries `ez` ({ fam, preset, p }, js/eases.js),
       and evalProp resolves it ahead of everything else. This read `bez` and `e` only, so a roto mask set to Steps glided and one
       set to Bounce slid in with no bounce while the layer it cuts out stepped and bounced; since bughunt5 #9 the sanitiser keeps
       `ez` on a mask key, so it reaches here. The same call evalProp makes, FM.easeApply, which answers null for an absent or
       unknown `ez`, so every other key falls through to the chain below exactly as before. */
    const ez = FM.easeApply ? FM.easeApply(kf.ez, f) : null;
    if (ez != null) return ez;
    if (kf.bez && FM.bezierAt) return FM.bezierAt(kf.bez[0], kf.bez[1], kf.bez[2], kf.bez[3], f);
    if (FM.EASES && hasOwn(FM.EASES, kf.e)) return FM.EASES[kf.e](f);
    if (FM.EASE_PRESETS && hasOwn(FM.EASE_PRESETS, kf.e) && FM.bezierAt) { const z = FM.EASE_PRESETS[kf.e]; return FM.bezierAt(z[0], z[1], z[2], z[3], f); }
    return f;
  }
  function kfPts(kf) { return (kf && Array.isArray(kf.v)) ? kf.v : []; }   // a kf.v could be absent/non-array

  /* evalMaskPath(mask, t) -> pts array in canvas space.
   * Static path (plain array): returned as-is (live reference — the editor writes back into it). Animated
   * path: [another app]-style SAME-VERTEX-COUNT rule — interpolate vertex-by-vertex ONLY when the two surrounding
   * keyframes have matching vertex counts (lerp each [x,y], carry the smooth flag from the EARLIER kf); if
   * the counts differ, SNAP to the keyframe at/just-before t (no morph across a topology change). Empty/
   * 1-point paths are returned verbatim. */
  FM.evalMaskPath = function (mask, t) {
    const path = mask && mask.path;
    if (!path) return [];
    if (Array.isArray(path)) return path;            // static
    if (!isAnimated(path)) return [];
    const kf = path.kf;
    if (!kf.length) return [];
    /* bughunt5 #13: Loop. The keyframe menu's Loop writes loopMode on every animated prop of the layer, this path included, and
       only evalProp read it, so a roto mask froze on its last key while the layer it cuts out kept looping. The same wrap as
       evalProp's, from the one copy in js/scene.js. */
    if (FM.loopKfTime) t = FM.loopKfTime(path, t);
    if (t <= kf[0].t) return kfPts(kf[0]);
    const last = kf[kf.length - 1];
    if (t >= last.t) return kfPts(last);
    for (let i = 0; i < kf.length - 1; i++) {
      const a = kf[i], b = kf[i + 1];
      if (t >= a.t && t <= b.t) {
        const av = kfPts(a), bv = kfPts(b);
        /* AT the later keyframe the step has happened (queue 720, hunt HIGH #3): the loop matches `t <= b.t`, so at
           t === b.t this returned the EARLIER verts — the same off-by-one scene.js:91 fixed for evalProp. Snap to a
           hold or vertex-count-changing mask keyframe and the canvas showed the shape before it; open the editor,
           move one point, and the keyframe was silently overwritten with the old shape. */
        if (b.e === 'hold') return (t >= b.t) ? bv : av;                          // step: hold the earlier verts UNTIL b, then b
        if (!av.length || av.length !== bv.length) return (t >= b.t) ? bv : av;   // topology change (or empty) -> SNAP, and at b it IS b
        const span = b.t - a.t;
        let f = span <= 0 ? 1 : (t - a.t) / span;
        f = easeF(b, f);
        const out = new Array(av.length);
        for (let k = 0; k < av.length; k++) {
          const pa = av[k], pb = bv[k];
          const x = pa[0] + (pb[0] - pa[0]) * f;
          const y = pa[1] + (pb[1] - pa[1]) * f;
          out[k] = (pa[2] === 1) ? [x, y, 1] : [x, y];          // smooth flag carried from the earlier kf
        }
        return out;
      }
    }
    return kfPts(last);
  };

  /* Scratch canvases, reused across frames AND across layers. `_tmpCv` is safe as a singleton: it is
   * built and consumed WITHIN one buildMaskAlpha call, which never re-enters the compositor.
   * `_bufCv` is NOT, and was the bug: the RESULT canvas is handed back live, and drawPenMaskLayer
   * holds that reference across a nested drawLayer (its step 1). A Luma Matte / Compound Blur /
   * Displacement Map / Match Grade renders its SOURCE layer from inside that nested draw, keeping
   * `mLayer.masks`, so the inner build repainted `_bufCv` with the SOURCE layer's mask and the outer
   * layer was then stencilled through it. Hence the `out` parameter below — a caller that can nest
   * hands in a buffer IT owns, so there is no shared result to repaint. */
  let _bufCv = null, _tmpCv = null;
  function sized(cv, W, H) { if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } return cv; }

  /* buildMaskAlpha(layer, t, W, H, out) -> a W×H mask <canvas>: WHITE (opaque) where the layer should show,
   * transparent where hidden — the compositor uses it as a destination-in stencil on the layer's plate.
   * Returns null when there is no enabled mask, OR when no enabled mask contributes any fillable geometry
   * (both mean "render the layer normally"), so an enabled-but-still-empty mask never blanks the layer.
   *
   * Ordered compositing: SEED the buffer FULL WHITE iff the first enabled mask is subtract/intersect (so a
   * lone subtract/intersect still reveals something — [another app]-practical), else EMPTY. Then STAMP each enabled
   * mask's filled path (blurred by feather; inverted within-frame if set; at its opacity) onto the buffer
   * by its mode (add=source-over, subtract=destination-out, intersect=destination-in).
   *
   * `out` (optional) — a canvas the CALLER owns, rendered into instead of the module scratch. Pass one
   * whenever the result has to stay valid across anything that can re-enter the compositor.
   *
   * `s` (optional, default 1) — project pixels per canvas pixel, for a REDUCED PREVIEW plate. Mask
   * paths are stored in project coordinates, so a W×H buffer that is not project-sized has to draw
   * them through a matching scale or the stencil lands in the wrong place. Defaulted to 1 so every
   * existing caller — and every export, which is always 1:1 — is byte-for-byte unchanged.
   *
   * `ox`, `oy` (optional, default 0) — the PROJECT point that buffer pixel (0,0) stands for (queue 690, HUNT-d). A plate
   * padded past the frame — Motion Blur's, Squish's — starts left of and above the comp (its __fmOX/__fmOY are negative),
   * and the compositor stamps this buffer at that origin. Traced from project (0,0) regardless, a mask added from
   * Effects → Mask (a marker, applied INSIDE that padded plate) landed up and left of where he drew it by the padding —
   * 17 px left and 18 px up on a brisk move — for exactly as long as the layer moved, then snapped back. Defaulted to 0,
   * so every caller whose buffer starts at the comp's corner is untouched. */
  FM.buildMaskAlpha = function (layer, t, W, H, out, s, ox, oy) {
    if (!(W > 0) || !(H > 0)) return null;
    s = (s > 0 && isFinite(s)) ? s : 1;
    ox = isFinite(ox) ? +ox : 0; oy = isFinite(oy) ? +oy : 0;
    const mapped = s !== 1 || ox !== 0 || oy !== 0;
    const list = layer && layer.masks;
    if (!Array.isArray(list) || !list.length) return null;
    const enabled = [];
    for (let i = 0; i < list.length; i++) { if (list[i] && list[i].enabled) enabled.push(list[i]); }
    if (!enabled.length) return null;

    if (!out || typeof out.getContext !== 'function') {
      if (!_bufCv) _bufCv = document.createElement('canvas');
      out = _bufCv;
    }
    if (!_tmpCv) _tmpCv = document.createElement('canvas');
    const buf = sized(out, W, H), tmp = sized(_tmpCv, W, H);
    const bctx = buf.getContext('2d'), tctx = tmp.getContext('2d');

    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.globalAlpha = 1; bctx.globalCompositeOperation = 'source-over'; bctx.filter = 'none';
    bctx.clearRect(0, 0, W, H);
    // Evaluate each mask's path ONCE, and seed the buffer off the first mask that actually encloses an
    // area — not merely enabled[0]. An empty (just-added, undrawn) subtract/intersect placed first would
    // otherwise flip the whole buffer to white and neutralise every following add mask.
    const evald = enabled.map(m => FM.evalMaskPath(m, t));
    const seedIdx = evald.findIndex(p => p && p.length >= 3);
    if (seedIdx < 0) return null;   // nothing draws anything -> render the layer unmasked
    const seedMode = maskMode(enabled[seedIdx]);
    if (seedMode === 'subtract' || seedMode === 'intersect') { bctx.fillStyle = '#fff'; bctx.fillRect(0, 0, W, H); }

    let drew = false;
    for (let i = 0; i < enabled.length; i++) {
      const m = enabled[i];
      const pts = evald[i];
      if (!pts || pts.length < 3) continue;   // <3 verts cannot enclose a fillable area -> contributes nothing
      const feather = clamp(num(m.feather, 0), 0, 500);
      const opacity = clamp(num(m.opacity, 1), 0, 1);

      // 1) render THIS mask's coverage into the temp: a white fill of its path, blurred by feather.
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.globalAlpha = 1; tctx.globalCompositeOperation = 'source-over';
      /* WHERE ctx.filter DOES NOTHING (his class of phone) the feather was a hard edge — MEASURED, the whole feather's
         look gone on a shape and on a photo at every preview size (#986 batch 2 review). The path goes down sharp
         and is blurred by the compositor's no-filter blur at the same device-pixel radius instead. A healthy device
         never takes this branch. */
      const noFilt = feather > 0 && FM.ctxFilterOK && !FM.ctxFilterOK() && typeof FM._drawBlurredDrawNoFilter === 'function';
      // feather is PROJECT px and ctx.filter is DEVICE px on this buffer, so it follows `s` too.
      tctx.filter = feather > 0 && !noFilt ? ('blur(' + (feather * s) + 'px)') : 'none';
      tctx.clearRect(0, 0, W, H);
      tctx.fillStyle = '#fff';
      if (mapped) tctx.setTransform(s, 0, 0, s, -ox * s, -oy * s);   // pts are project coordinates — see `s` and `ox` above
      const fillPath = (g) => {
        g.beginPath();
        FM.buildSubPath(g, pts, m.closed !== false, null);   // identity map: pts already in canvas space
        g.fill();
      };
      if (noFilt) FM._drawBlurredDrawNoFilter(tctx, feather * s, g => { g.fillStyle = '#fff'; fillPath(g); });
      else fillPath(tctx);
      if (mapped) tctx.setTransform(1, 0, 0, 1, 0, 0);   // back to buffer pixels — the rect below must cover ALL of it
      // 2) invert WITHIN the frame if asked: source-out draws white only where the shape did NOT cover,
      //    so temp alpha becomes 1 - coverage (the feather edge reverses). No blur on the full-frame rect.
      if (m.invert) {
        tctx.filter = 'none';
        tctx.globalCompositeOperation = 'source-out';
        tctx.fillRect(0, 0, W, H);
      }
      tctx.filter = 'none'; tctx.globalCompositeOperation = 'source-over';
      // 3) stamp the temp onto the buffer by mode, at the mask's opacity (globalAlpha modulates coverage).
      bctx.globalCompositeOperation = COMPOP[maskMode(m)];
      bctx.globalAlpha = opacity;
      bctx.filter = 'none';
      bctx.drawImage(tmp, 0, 0);
      drew = true;
    }
    if (!drew) return null;   // nothing enclosed area (incl. an empty subtract/intersect) == no mask -> render normally
    return buf;
  };

})(window.FM);
