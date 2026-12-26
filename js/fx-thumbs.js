/* FreeMotion — Add-Effect browser thumbnails, LIVE-rendered (no image assets).
 * Each tile's canvas gets the REAL effect applied to a tiny module-private sample scene via
 * FM.renderScene (the compositor is scene-agnostic — same trick as the test harness). Static
 * effects cache one frame; effects that move (shake, wipes, glowscan…) are auto-detected
 * by diffing two probe frames and cache a 10-frame strip looped by ONE shared ticker.
 * Every effect names the SUBJECT that demonstrates it (see SUBJECT_OF) rather than sharing one
 * generic sample — a single subject cannot show 177 different things.
 * Contract with fx-browser.js: FM.fxThumbs.mount(canvasEl, effectType) + FM.fxThumbs.stopAll().
 * The SCENE is 96 units; the RASTER is 2x that since v6.16 (see R) because the tiles are displayed
 * at up to 154 CSS px on a DPR-2 screen. Cache is lazy and kept for the whole session — about 23MB
 * after a realistic browse of ~60 effects, ~72MB if you open every one of the 195. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const SIZE = 96, FRAMES = 10, TICK_MS = 90;   // 10 frames @ ~11fps ≈ 0.9s loop
  const PROJ = { width: SIZE, height: SIZE, fps: 30, duration: 2, background: '#151a24' };
  /* RENDER SCALE (v6.16). Ezra: "the quality of the effect previews need to be better, rn it looks
   * shitty." They were being drawn at 96² and then blown up — measured live: a tile's thumb box is
   * 77 CSS px on a 375px phone and 154 on PC, a featured card's is 148, so on a DPR-2 screen a 96px
   * bitmap was upscaled between 1.6x and 3.2x.
   *
   * SIZE is the SCENE — 96 project units — and it must NOT change. Every demo-only value in OVERRIDES
   * below is a length measured against a 96-unit frame, so moving SIZE would silently re-tune all 195
   * thumbnails at once. R is how many DEVICE pixels each of those units gets. The scene is identical
   * at any R; only the raster is finer. Nothing has to be passed anywhere: renderScene derives the
   * scale itself from canvas.width / project.width and stamps it as __fmRS.
   *
   * R = 2 and not 3: at 288² the all-effects worst case is ~163MB of cached canvas, which is not a
   * thing to do to a phone. At 2 it is ~72MB for all 195 and ~23MB for a realistic browse, against
   * ~6MB before — and the cache is lazy, so nothing is paid for an effect you never scroll past.
   * Cost measured over 40 effects x 3 renders: 1.72 → 1.78 ms/effect, about 3%. The per-pixel kernels
   * still run on plate-sized buffers (plateScale stays capped at 1), which is why it is nearly free.
   *
   * This only became possible once compositor.js grew renderScale(): with the old code every
   * ctx.filter length was divided by __fmRS, so simply enlarging the canvas made blur 38% weaker and
   * glow 33% weaker than the effect really is. */
  const R = 2, PX = SIZE * R;

  /* ---- Ezra's photographs --------------------------------------------------------------------
   * Fourteen of his own shots (fx-art/*.jpg, 320² each — tiles are 96 and cards 150, so 2x on both).
   * A real photograph shows what an effect DOES in a way drawn art cannot: a grade needs a real
   * tonal range, a blur needs real detail to destroy, a warp needs real straight lines to bend.
   *
   * The parametric art below is NOT removed and is not dead: it is what a tile paints until the JPEG
   * has decoded, and what it keeps painting if the file never arrives (a PWA opened offline before
   * fx-art/ was ever fetched). So the browser is never blank and never depends on an asset.
   * -------------------------------------------------------------------------------------------- */
  const PHOTOS = {};
  function photo(key) {
    let im = PHOTOS[key];
    if (im) return im;
    im = PHOTOS[key] = new Image();
    im.decoding = 'async';
    im.addEventListener('load', photosChanged);
    im.src = 'fx-art/' + key + '.jpg?v=2';
    return im;
  }
  /* A PICTURE PAINTED WITHOUT ITS PHOTOGRAPH IS NEVER KEPT (queue 359). The drawn art is the stand-in
   * for the moment before a JPEG decodes — but `sampleFor` BAKES whatever it painted into a canvas and
   * keeps it, so a tile built during that moment showed the stand-in for the rest of the session. There
   * is an invalidation for this (`photosChanged` clears the samples and re-mounts) and it does work,
   * which is why this was invisible for so long: the tile heals a fraction of a second later, unless it
   * is a canvas the app is not tracking. Watching the grid re-render, the victim moved — Cross Process
   * one run, CRT Monitor the next — which is the signature of a race rather than a broken table.
   * Healing after the fact is weaker than not being wrong: the flag below marks any paint that had to
   * fall back, and nothing marked is stored — not the sample, not the frame. The next paint, once the
   * photograph is in, is the real one and is kept. Cost is a few re-renders in the first second of a
   * session and none after it. */
  let artFellBack = false;
  function photoArt(key, fallback) {
    return function (g, S) {
      const im = photo(key);
      if (im.complete && im.naturalWidth > 0) { g.drawImage(im, 0, 0, S, S); return; }
      artFellBack = true;
      fallback(g, S);
    };
  }
  // Every photo, requested the moment the browser opens. Without this a photo is only fetched when
  // the first tile that needs it is built — which is always AFTER that tile has already painted its
  // fallback, so every tile visibly flashed drawn art and then swapped. 243 KB for the set. (#66)
  /* WHICH PHOTOGRAPHS TO FETCH UP FRONT — DERIVED, NEVER HAND-KEPT (queue 359). This was a literal
   * array of fourteen names sitting three hundred lines above the tables that name the photographs, and
   * it had fallen four behind them: every car Ezra shot for the Filters tab was referenced by a tile and
   * missing from the preload, so a car tile started its own fetch mid-generation and baked the drawn
   * fallback into the sample while it waited. Nothing announced the omission — the tile just quietly
   * showed the wrong picture.
   * A second list of the same names is exactly the kind of thing that goes stale silently, so there is
   * no longer a second list: the set is computed from the three tables that actually reference art, and
   * adding a photograph to any of them preloads it by construction. `photoKeys()` is deferred to first
   * call because those tables are declared below this point. */
  function photoKeys() {
    const set = Object.create(null);
    Object.keys(PHOTO_OF).forEach(k => { set[k] = 1; });                       // per-effect subjects
    Object.keys(FILTER_SUBJECT).forEach(k => { set[FILTER_SUBJECT[k]] = 1; }); // per-filter subjects
    Object.keys(SECTION_PHOTO).forEach(k => { set[SECTION_PHOTO[k]] = 1; });   // per-section defaults
    return Object.keys(set);
  }
  let preloaded = false;
  function preloadArt() { if (preloaded) return; preloaded = true; photoKeys().forEach(photo); }

  // A decoded photo makes every tile that used it stale — the sample scene baked the fallback art
  // into a canvas, and the frame cache baked that. Coalesced, because fourteen files land at once.
  let photoSettle = 0;
  function photosChanged() {
    if (photoSettle) return;
    photoSettle = setTimeout(function () {
      photoSettle = 0;
      if (samples) Object.keys(samples).forEach(k => { if (k.indexOf(':') >= 0) delete samples[k]; });
      // Re-mount through the shared path, which remembers what each key IS. Re-mounting with a bare
      // key used to drop a preset tile's preset — see the note on `meta` — and paint the fallback.
      FM.fxThumbs.remountLive();
    }, 80);
  }

  // ---- render surface (one shared offscreen canvas) ----
  const work = document.createElement('canvas');
  work.width = PX; work.height = PX;   // the RASTER is R x the scene — see R above
  const wctx = work.getContext('2d', { willReadFrequently: true });
  function renderFrame(scene, t) { wctx.setTransform(1, 0, 0, 1, 0, 0); FM.renderScene(wctx, scene, t); }
  function snap() {   // copy the work canvas into a fresh cacheable frame
    const c = document.createElement('canvas'); c.width = PX; c.height = PX;
    c.getContext('2d').drawImage(work, 0, 0);
    return c;
  }

  /* ---- SUBJECTS ------------------------------------------------------------------------------
   * A thumbnail is only worth showing if you can tell WHAT THE EFFECT DOES from the tile alone.
   * One generic subject cannot do that for 193 effects: a flat teal ball has no tonal range (so
   * Brightness, Contrast and Saturation all render the identical ball), no straight lines (so every
   * warp is just a slightly different ball) and no texture (so the 3D solids are all one blob).
   *
   * So the subject is chosen per SECTION: every category of the Add-Effect browser gets ONE piece
   * of art built to demonstrate that family, and a section reads as one worked example (see
   * SECTION_ART). SUBJECT_OF then names every effect whose own behaviour disagrees with its section.
   * Two FORMS of each section's art:
   *   full:<cat>  the art filling the 96px frame — anything tonal, geometric or full-frame.
   *   card:<cat>  the same art at 64px on the backdrop — content AND a hard rectangular edge, for
   *               effects that act on the layer's BORDER (stroke, shadow, corners, repeat, 3D) or
   *               that need somewhere outside the layer to throw glows, shadows and ghosts.
   * Fixed subjects that no section default can replace:
   *   ball     flat teal ellipse + orange dot on the backdrop. Clean silhouette, no interior — right
   *            only when the effect is about the layer's ALPHA/outline or about MOVING a small object.
   *   text     a text layer. Only the six effects that rewrite/space a string.
   *   keyshot  half chroma-green, half gradient, white circle across the seam. Keying only.
   *   backdrop a plain shape over the landscape, for the two effects that read the layers BELOW.
   * -------------------------------------------------------------------------------------------- */

  // A mini landscape, drawn parametrically so it stays crisp at any tile size (u = size/96).
  function paintPhoto(g, S) {
    const u = S / 96;
    const HZ = 58 * u;                                   // horizon line
    let sky = g.createLinearGradient(0, 0, 0, HZ);
    sky.addColorStop(0, '#0b1030'); sky.addColorStop(0.45, '#3b3f8f'); sky.addColorStop(0.82, '#e2653f'); sky.addColorStop(1, '#ffc178');
    g.fillStyle = sky; g.fillRect(0, 0, S, HZ);
    // stars — 1px specks give sharpen / unsharp / grain something real to bite on
    g.fillStyle = 'rgba(220,228,255,0.85)';
    [[10, 8], [22, 15], [38, 6], [52, 17], [72, 9], [86, 20], [30, 25], [62, 13]].forEach(function (p) {
      g.fillRect(Math.round(p[0] * u), Math.round(p[1] * u), Math.max(1, u), Math.max(1, u));
    });
    // sun: a hard disc inside a soft halo — a circle for the warps, a highlight for the glows
    const sx = 66 * u, sy = 27 * u;
    const halo = g.createRadialGradient(sx, sy, 0, sx, sy, 24 * u);
    halo.addColorStop(0, 'rgba(255,232,170,0.95)'); halo.addColorStop(0.4, 'rgba(255,180,90,0.35)'); halo.addColorStop(1, 'rgba(255,150,70,0)');
    g.fillStyle = halo; g.beginPath(); g.arc(sx, sy, 24 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff4cf'; g.beginPath(); g.arc(sx, sy, 8.5 * u, 0, Math.PI * 2); g.fill();
    // sea
    let sea = g.createLinearGradient(0, HZ, 0, S);
    sea.addColorStop(0, '#26406e'); sea.addColorStop(1, '#060a18');
    g.fillStyle = sea; g.fillRect(0, HZ, S, S - HZ);
    // sun's reflection column
    const col = g.createLinearGradient(0, HZ, 0, S);
    col.addColorStop(0, 'rgba(255,214,150,0.75)'); col.addColorStop(1, 'rgba(255,160,80,0)');
    g.fillStyle = col; g.fillRect(60 * u, HZ, 13 * u, S - HZ);
    // ridge — the near-black end of the luma range
    g.fillStyle = '#05070f';
    g.beginPath();
    g.moveTo(0, HZ); g.lineTo(0, 46 * u); g.lineTo(14 * u, 33 * u); g.lineTo(27 * u, 45 * u);
    g.lineTo(40 * u, 38 * u); g.lineTo(52 * u, HZ);
    g.closePath(); g.fill();
    // horizon — the near-white end, and a dead-straight line for the warps to bend
    g.fillStyle = '#fff6e2'; g.fillRect(0, HZ - 1 * u, S, Math.max(1, 1.6 * u));
    // crimson sail: one fully saturated red, off to the left so nothing here is symmetric
    g.fillStyle = '#e42a3a';
    g.beginPath(); g.moveTo(30 * u, 40 * u); g.lineTo(38 * u, HZ - 1 * u); g.lineTo(22 * u, HZ - 1 * u); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.fillRect(29 * u, 40 * u, Math.max(1, 1.4 * u), 17 * u);
  }

  // A lattice: straight rules + rings + one diagonal. Any bend, twist or tile shows immediately.
  function paintGrid(g, S) {
    const u = S / 96;
    g.fillStyle = '#101a34'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#1d2c55';
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if ((x + y) % 2) g.fillRect(x * 16 * u, y * 16 * u, 16 * u, 16 * u);
    g.strokeStyle = '#2fd0b5'; g.lineWidth = Math.max(1, 1.2 * u);
    for (let i = 1; i < 6; i++) {
      const p = Math.round(i * 16 * u) + 0.5;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(S, p); g.stroke();
    }
    g.strokeStyle = '#ffb86c'; g.lineWidth = Math.max(1, 1.6 * u);
    [16, 30, 44].forEach(function (r) { g.beginPath(); g.arc(48 * u, 48 * u, r * u, 0, Math.PI * 2); g.stroke(); });
    g.strokeStyle = '#ff3d7f'; g.lineWidth = Math.max(1.5, 3 * u); g.lineCap = 'round';
    g.beginPath(); g.moveTo(4 * u, 92 * u); g.lineTo(92 * u, 4 * u); g.stroke();
    g.fillStyle = '#ffffff'; g.fillRect(8 * u, 8 * u, 11 * u, 11 * u);   // a landmark: which tile went where
  }

  /* --- one piece of art per section ---------------------------------------------------------- */

  // BLUR. A blur is only visible if there was detail to lose, and the landscape is all smooth
  // gradients — Sharpen and Unsharp Mask measured 12% and 20% of pixels moved on it, i.e. nothing.
  // A resolution star + a 1px comb are the two things that make "how much detail survived" legible.
  function paintDetail(g, S) {
    const u = S / 96;
    g.fillStyle = '#0b101c'; g.fillRect(0, 0, S, S);
    const cx = 42 * u, cy = 40 * u;
    g.fillStyle = '#eef2fa';
    for (let i = 0; i < 24; i += 2) {                       // 12 wedges converging to a point
      g.beginPath(); g.moveTo(cx, cy);
      g.arc(cx, cy, 40 * u, i * Math.PI / 12, (i + 1) * Math.PI / 12); g.closePath(); g.fill();
    }
    g.fillStyle = '#0b101c'; g.fillRect(0, 76 * u, S, S - 76 * u);
    g.fillStyle = '#9fe8ff';                                // the highest frequency a 96px tile holds
    for (let x = 0; x < 96; x += 2) g.fillRect(Math.round(x * u), 79 * u, Math.max(1, u), 10 * u);
    // specular points: a lens blur turns these into aperture discs, the streak blurs into trails
    [[80, 14, '#fff6d0'], [88, 30, '#ff5ea8'], [12, 88, '#8dff9f']].forEach(function (p) {
      g.fillStyle = p[2]; g.beginPath(); g.arc(p[0] * u, p[1] * u, 2.6 * u, 0, Math.PI * 2); g.fill();
    });
    g.fillStyle = '#ff8b3d'; g.fillRect(68 * u, 60 * u, 24 * u, 12 * u);   // an edge for a smear to drag
  }

  // PROCEDURAL. Everything in this section PAINTS its own pattern over the layer, and a busy picture
  // underneath fights it. A quiet plate with one ring and one block is enough to tell plate from
  // pattern, and dark enough that clouds, rays, lightning and starfields read as added light.
  function paintPlate(g, S) {
    const u = S / 96;
    // Quiet, but with the FULL luma range corner to corner: Posterize, Threshold, Dither and Noise
    // all measure their strength against the range they are given, and a uniformly dark plate makes
    // every one of them look like it did nothing.
    const lg = g.createLinearGradient(0, 0, S, S);
    lg.addColorStop(0, '#cfe0f2'); lg.addColorStop(0.4, '#2f6a86'); lg.addColorStop(1, '#04060b');
    g.fillStyle = lg; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1, 1.4 * u);
    g.beginPath(); g.arc(44 * u, 46 * u, 26 * u, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#ffb347'; g.fillRect(10 * u, 10 * u, 12 * u, 12 * u);
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, 68 * u, S, S - 68 * u);
  }

  // STYLIZE. A broadcast test card, because that is literally what these looks were built against:
  // hard vertical edges and flat colour for glitch / VHS / CRT / scanlines to tear, and a smooth
  // ramp plus a step wedge for dither, posterise and compression to band.
  function paintBars(g, S) {
    const u = S / 96;
    const cols = ['#e6e9ef', '#e8d44d', '#3ec9d8', '#3fb75c', '#c94bb8', '#d94141', '#3a53c4'];
    const w = S / cols.length;
    cols.forEach(function (c, i) { g.fillStyle = c; g.fillRect(i * w, 0, w + 1, 56 * u); });
    const r = g.createLinearGradient(0, 0, S, 0);
    r.addColorStop(0, '#050505'); r.addColorStop(1, '#fbfbfb');
    g.fillStyle = r; g.fillRect(0, 56 * u, S, 20 * u);
    for (let i = 0; i < 8; i++) {
      const v = Math.round(255 * i / 7);
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(i * S / 8, 76 * u, S / 8 + 1, 12 * u);
    }
    g.fillStyle = '#0a0a0a'; g.fillRect(0, 88 * u, S, S - 88 * u);
    g.fillStyle = '#ff3d7f'; g.fillRect(6 * u, 90 * u, 26 * u, 4 * u);
  }

  // DRAWING & EDGE. One clean closed contour and one filled shape with a tonal interior: exactly
  // what an edge pass traces, what a bevel/stroke rides, and what a halftone or hatch screen needs.
  function paintEmblem(g, S) {
    const u = S / 96;
    const bgg = g.createLinearGradient(0, 0, 0, S);
    bgg.addColorStop(0, '#121a2c'); bgg.addColorStop(1, '#080b12');
    g.fillStyle = bgg; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#4ad7c4'; g.lineWidth = Math.max(1.5, 4 * u);
    g.beginPath(); g.arc(46 * u, 44 * u, 32 * u, 0, Math.PI * 2); g.stroke();
    const fill = g.createLinearGradient(0, 20 * u, 0, 70 * u);
    fill.addColorStop(0, '#fff2d8'); fill.addColorStop(1, '#7d5fbe');
    g.fillStyle = fill;
    g.beginPath(); g.moveTo(34 * u, 24 * u); g.lineTo(70 * u, 45 * u); g.lineTo(34 * u, 66 * u); g.closePath(); g.fill();
    g.fillStyle = '#ff8b3d'; g.fillRect(8 * u, 76 * u, 20 * u, 14 * u);
    g.fillStyle = '#e6e9ef'; g.fillRect(68 * u, 78 * u, 20 * u, 5 * u);
  }

  // MOVE / TRANSFORM. An arrow on a disc: a rotated circle is the same circle, so Spin, Swing and
  // Pulse can only be read off something that points somewhere and has a right way up.
  function paintToken(g, S) {
    const u = S / 96;
    g.fillStyle = '#12203a'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#2fd0b5'; g.beginPath(); g.arc(48 * u, 48 * u, 44 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0b1220';
    g.beginPath(); g.moveTo(48 * u, 12 * u); g.lineTo(74 * u, 62 * u); g.lineTo(48 * u, 50 * u); g.lineTo(22 * u, 62 * u); g.closePath(); g.fill();
    g.fillStyle = '#ffb347'; g.fillRect(40 * u, 72 * u, 16 * u, 8 * u);
  }

  // REPEAT. The transform-demo "F": asymmetric in BOTH axes, so a copy that has been mirrored,
  // flipped or turned is obvious the moment it lands beside the original.
  function paintMotif(g, S) {
    const u = S / 96;
    g.fillStyle = '#101827'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#f2f5fb';
    g.fillRect(28 * u, 14 * u, 12 * u, 68 * u);
    g.fillRect(28 * u, 14 * u, 42 * u, 12 * u);
    g.fillRect(28 * u, 42 * u, 30 * u, 11 * u);
    g.fillStyle = '#ff3d7f'; g.fillRect(6 * u, 6 * u, 10 * u, 10 * u);
    g.fillStyle = '#ffb347';
    g.beginPath(); g.moveTo(S, S); g.lineTo(S - 22 * u, S); g.lineTo(S, S - 22 * u); g.closePath(); g.fill();
  }

  // MATTE / MASK / KEY. A clear foreground/background split — head and shoulders, bright, against a
  // dark two-plane field — so a key, a wipe, a choke or a fill reads as "this came away from that".
  function paintSplit(g, S) {
    const u = S / 96;
    const sky = g.createLinearGradient(0, 0, 0, S);
    sky.addColorStop(0, '#1b2b4a'); sky.addColorStop(1, '#070a12');
    g.fillStyle = sky; g.fillRect(0, 0, S, S);
    g.fillStyle = '#0e1522'; g.fillRect(0, 70 * u, S, S - 70 * u);
    g.fillStyle = '#ff8f5c';
    g.beginPath(); g.arc(40 * u, 32 * u, 15 * u, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(16 * u, 92 * u); g.quadraticCurveTo(40 * u, 42 * u, 64 * u, 92 * u); g.closePath(); g.fill();
    g.fillStyle = '#ffe0c8'; g.beginPath(); g.arc(36 * u, 28 * u, 5 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3ec9d8'; g.fillRect(76 * u, 46 * u, 14 * u, 44 * u);
  }

  // OPACITY / VISIBILITY. FLAT and saturated on purpose: at 60% a photograph just looks like a
  // slightly different photograph, but a flat block visibly lets the backdrop through.
  function paintChip(g, S) {
    const u = S / 96;
    g.fillStyle = '#ff2e63'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#08d9d6'; g.beginPath(); g.arc(58 * u, 38 * u, 30 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f7f7f7'; g.fillRect(8 * u, 66 * u, 60 * u, 12 * u);
    g.fillStyle = '#252a34'; g.fillRect(8 * u, 8 * u, 22 * u, 22 * u);
  }

  // 3D. A UV checker: flat it is a checker, wrapped on a solid its squares curve — the only thing
  // that says "this is a form" rather than "this is a silhouette". The stripe and the corner block
  // keep it asymmetric, so Flip Layer is a flip rather than the same texture again.
  function paintFacet(g, S) {
    const u = S / 96, n = 4, c = S / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = ((x + y) % 2) ? '#1d2a4d' : '#f0e6d2';
      g.fillRect(x * c, y * c, c + 1, c + 1);
    }
    g.strokeStyle = '#ff3d7f'; g.lineWidth = Math.max(1.5, 3.5 * u);
    g.beginPath(); g.moveTo(2 * u, 94 * u); g.lineTo(94 * u, 2 * u); g.stroke();
    g.fillStyle = '#2fd0b5'; g.fillRect(4 * u, 4 * u, 18 * u, 18 * u);
  }

  // Category key -> the art its tiles are built from. Colouring keeps the landscape; every
  // other section gets art built for what that family actually does.
  /* Five sections now lead with a photograph, each chosen for what its family needs to show, with
   * the drawn art kept behind it as the pre-decode fallback:
   *   color   city   — a golden CBD sunset: crushed silhouettes, a blown sun, warm/cool separation
   *   blur    dusk   — a dense dusk cityscape: high-frequency detail a blur can visibly destroy
   *   distort towers — an aerial grid of hard straight lines, the only thing that reads as a warp
   *   stylize dog    — a real subject, so posterise/halftone happen to something recognisable
   *   other   ramp   — the cleanest colour ramp of the set
   * The other eight sections keep their drawn art on purpose: opacity needs a FLAT block (a photo at
   * 60% is just a slightly different photo), move/repeat/threed need a small asymmetric token with
   * room to travel, matte needs a defined light/dark split, and proc/drawing get drawn ON. (#66) */
  // The photograph each section defaults to, kept as DATA so the preload set can be derived from it
  // rather than restated by hand — see photoKeys().
  const SECTION_PHOTO = { color: 'city', other: 'ramp', blur: 'dusk', distort: 'towers', stylize: 'dog', tuff: 'revuelto' };
  Object.setPrototypeOf(SECTION_PHOTO, null);
  const SECTION_ART = {
    color: photoArt(SECTION_PHOTO.color, paintPhoto), other: photoArt(SECTION_PHOTO.other, paintPhoto), text: paintPhoto,
    blur: photoArt(SECTION_PHOTO.blur, paintDetail), distort: photoArt(SECTION_PHOTO.distort, paintGrid), proc: paintPlate,
    stylize: photoArt(SECTION_PHOTO.stylize, paintBars),
    drawing: paintEmblem, move: paintToken, repeat: paintMotif, matte: paintSplit,
    opacity: paintChip, threed: paintFacet,
  };

  /* The remaining nine photographs, wired to the individual effects they demonstrate better than
   * their section's default. Applied ON TOP of SUBJECT_OF so the FORM already reasoned out below is
   * preserved — an effect that needs a card keeps its card, it just gets a photograph on it. (#66) */
  /* Reassigned across Colouring so neighbouring tiles do not share a picture (queue 110). Ezra:
   * "you can tell the effects don't work because all the images don't show any change in the effects
   * menu." Most of the section had no photo of its own and fell through to the SAME section default,
   * so forty tiles were one photograph with a succession of quiet grades on it — which reads exactly
   * like nothing happening, whatever the compositor is doing underneath.
   * Each move below is to a picture that gives that specific effect something to bite on, and the
   * reasoning is recorded next to it because "why this photo" is the part that would otherwise be lost. */
  const PHOTO_OF = {
    sunpath: ['glow', 'darkglow', 'edgeglow', 'lensflare', 'rays', 'lightleak'],
    bush:    ['filmgrain', 'noise', 'blocknoise', 'bumpmap'],           // bumpmap needs real texture to raise
    shore:   ['saturate', 'hue', 'duotone', 'gradientmap', 'tint',
              'spotcolor'],                                            // shore is the only photo with a vivid band near hue 0 for Spot Colour to keep
    bay:     ['gradientoverlay', 'iridescence', 'vibrance'],            // Vibrance peaks on MID-saturation; shore was already too vivid for it to do anything
    run:     ['motionblur', 'motionflow', 'sepia'],                     // sepia reads best on a picture that started with several hues
    clouds:  ['vignette', 'lightning',
              'hslmixer',                                               // #966 B20: its default deepens blue, aqua and green — this sky, water and trees
              'bwmixer'],                                               // #966 B33: a blue sky over water and trees is the picture a black-and-white mix is for — its default darkens the sky against the land
    figures: ['threshold', 'posterize', 'halation'],                    // the darkest surround of the 14, so halation's red bleed escapes into black rather than washing a sunset
    cat:     ['pixelate', 'mosaic', 'halftone', 'halftonelines',
              'tealorange',                                             // a split-tone cancels out on a photo that is ALREADY teal and orange; cat is near-colourless
              'colorwheels',                                            // #966 B18, the same reason: its default is teal shadows and warm highlights
              // #966 B31 Cartoon: one clear animal with a clean outline on flat ground — and not the dog its Stylize neighbours (Film Damage, Oil Paint) fall back to
              'cartoon'],
    pair:    ['lumamatte', 'matchgrade', 'levels'],
    dusk:    ['lightglow', 'starglow'],                                 // discrete lamps on a dark street: a hard-keyed bloom shows as separate blooms, not a wash — and Star Shine (#966 B6) puts a star on each lamp
    towers:  ['softglow', 'clarity'],                                   // a pale detail-packed aerial, so a wide diffusion visibly dissolves detail — and Clarity & Dehaze (#966 B26) has that detail and the haze of distance to bring out
    // grayscale: strongest tonal structure of the 14 — B&W reads as a photograph, not a grey wash. splittone (#966 B49): a split
    // tone needs big dark AND big light areas to land on, and cat already carries the other two split tones (Teal & Orange, Colour Wheels)
    dog:     ['grayscale', 'splittone'],
    ramp:    ['highlightsshadows',                                      // 14% crushed and 1% blown, so both halves of the effect's name have something to recover
              'tonecurve'],                                             // #966 B19: the full range from crushed to blown, so its S-curve bends something at both ends
    /* HIS CARS, ON THE SHAKE SECTION (queue 332 clause 1). Ezra sent four photographs and settled where
     * they go himself: *"All just for the shake section"*. Four across seven effects rather than one
     * repeated, because a category whose tiles are all the same picture tells you nothing about which
     * effect is which — the exact fault queue 359 was about. Ordered so no two ADJACENT tiles in the
     * category (wiggle, shake, swing, spin, pulse, drift, orbit) share a car.
     * This works without touching the subject machinery because the move category already uses the CARD
     * form — a photo inset in the frame with room to travel — which is what makes a shake visible at
     * all; a full-frame subject that shakes just swings its own edges through the tile. */
    huracan:  ['shake', 'pulse'],
    mclaren:  ['wiggle', 'drift'],
    revuelto: ['swing', 'orbit'],
    tesla:    ['spin'],
  };
  const PHOTO_SUBJECT = {};
  Object.keys(PHOTO_OF).forEach(k => PHOTO_OF[k].forEach(t => { PHOTO_SUBJECT[t] = k; }));

  /* WHICH PHOTOGRAPH EACH FILTER IS DEMONSTRATED ON (queue 359). Ezra: *"Why did you change all the
   * filters images to shit photos instead of the good ones they were before? Change it back man come
   * on, and also I still need the tuff filters like I discussed with the car photos"*.
   *
   * Nothing had been changed and nothing was broken — the tiles were, and had always been, real
   * photographs with the grade correctly applied. The fault was that a filter had no subject of its
   * own: it borrowed the one belonging to its FIRST CHILD EFFECT, and eleven of the sixteen filters
   * open on `contrast` or `saturate`, which live in the colour section and resolve to city.jpg. So the
   * Filters tab was the same Perth sunset fourteen times, and not one of the four cars he shot for it.
   * A wall of near-identical thumbnails is worth less than no thumbnail — you cannot tell the looks
   * apart, which is the only thing the grid is for.
   *
   * The subject is a taste call, so each of these was picked by LOOKING at all eighteen photographs
   * beside all sixteen tiles, not by reasoning from filenames. Each one is chosen so the filter has
   * something to visibly act ON: the split-tone gets a yellow car on grey pavement so both anchors are
   * present, the bleach bypass gets orange paint to drain to silver, cross process gets big flat black
   * panels for its cyan to land in, thermal gets a warm animal because that is what a thermal camera is
   * for, and the two line-art filters get cars because a car outlines cleanly and a skyline turns to
   * mush. An id missing here simply keeps the old child-effect behaviour. */
  /* NO CARS HERE (queue 371). Five of these had one, and none of that was asked for: the four car
   * photographs were sent for the SHAKE section — *"All just for the shake section"* (queue 332) — and
   * I read them as general art once the files existed. His correction: *"I didn't want the car images
   * as the main images for any of the groups but the tuff group"*. The cars are reserved for the tuff
   * filters (queue 349), which do not exist yet. */
  const FILTER_SUBJECT = {
    tealorange: 'bay',     bleach: 'run',     crossproc: 'ramp',   faded: 'city',
    vhs:        'city',    crt:  'towers',    super8:    'bush',   oldfilm: 'dog',
    dreamy:     'shore',   goldenhour: 'sunpath', leak:  'pair',   neonnight: 'dusk',
    comic:      'dog',     poster: 'clouds',  thermal:   'cat',    nightvis: 'figures',
    /* THE CARS, AT LAST, AND ONLY HERE (queue 349). His correction in v9.82 pulled them off every
       ordinary filter — *"I didn't want the car images as the main images for any of the groups but the
       tuff group… And when you eventually make tuff filters use the cars"* — so they were held back for
       exactly these seven. Four cars over seven filters, and the pairing is by LOOK rather than by
       rotation: the darkest shot (mclaren) carries the two monochrome-ish grades, the red car at night
       carries the two warm ones, and the bright daylight yellow carries the two that need something
       bright to visibly dirty. Checked for repeats at BOTH grid widths — no two cars touch, across or
       down, at four columns or at two. */
    blackout:   'mclaren', coldsteel: 'tesla',   bloodline: 'revuelto', static: 'huracan',
    nightdrive: 'revuelto', overdrive: 'huracan', ash:     'mclaren',
    /* The eighth Tuff filter (queue 444). Whiteout is the only one that blows the picture OUT, so it
       gets `tesla` — the one car shot with real bright surfaces to lose — rather than another dark
       frame where an overexposure has nothing to overexpose. Still no two cars touching at four
       columns or at two: the section reads mclaren · tesla · revuelto · huracan · revuelto · huracan ·
       mclaren · tesla. */
    whiteout:   'tesla',
    /* THE TWO NEW CATEGORIES (queue 444, clause 2), and the cars are deliberately NOT used — his
       correction in v9.82 was "I didn't want the car images as the main images for any of the groups
       but the tuff group", and that still holds for anything added later.
       Chosen for what each grade needs something to bite on:
       · a black-and-white treatment needs COLOUR to remove, and a range of tones to redistribute;
       · a punchy grade needs mid-saturation to push — a photo that is already vivid shows nothing. */
    silver:     'pair',    noir:   'figures',  newsprint: 'dog',
    /* THE THREE ADDED FOR queue 579, under the same two rules as the line above: no cars outside the
       tuff group (his v9.82 correction), and a black-and-white grade needs COLOUR to remove plus a range
       of tones to redistribute. Each is picked for what that particular look needs to bite on, and the
       section now reads pair · figures · shore · towers · bay · dog — no subject repeated, at four
       columns or at two.
       · platinum is HIGH-KEY, so it wants a bright, open scene rather than a dark one — 'shore'.
       · ink is nearly graphic, so it wants hard shapes that survive being crushed to black and white
         — 'towers'.
       · fog is haze, so it wants depth for the flattening to act on — 'bay'. */
    platinum:   'shore',   ink:    'towers',   fog:       'bay',
    poppy:      'bay',     candy:  'shore',    sunbaked:  'city',
    /* THE FIVE ADDED FOR queue 675, under the same two standing rules: **no cars outside the tuff
       group** (his v9.82 correction, still binding), and each subject picked for what that grade needs
       to bite on rather than by rotation.
       · midnight is the ninth TUFF look, so it does take a car — `tesla`, the one shot with bright
         surfaces, because a look whose whole idea is pulling the picture down needs something lit to
         pull. Checked against the adjacency rule the section has always followed: at four columns it
         sits under `revuelto` and at two under `mclaren`, so tesla touches neither.
       · ultraviolet pushes colour past believable, so it wants hard shapes and real colour to push —
         `towers`. NOT `dusk`, which Neon Night already uses: the two looks are cousins and sharing a
         photograph would make them look more alike than they are.
       · matte flattens, so it needs a range of tones to flatten — `shore`.
       · ember is warm and dark with the highlights burning, so it wants something with warmth already
         in it and dark to sink into — `bush`.
       · copperplate is a two-tone print, and prints are of people — `pair`.
       No subject repeats inside any of their sections. */
    midnight:   'tesla',   ultraviolet: 'towers', matte: 'shore',
    ember:      'bush',    copperplate: 'pair',
    /* THE EIGHT ADDED 1 Sep (queue 690, "adding more filters"), under the same two standing rules:
       **no cars outside the tuff group** (his v9.82 correction, still binding) and each subject picked
       for what that particular grade needs to bite on, never by rotation.
       · blueprint reduces the picture to line work, so it needs HARD MAN-MADE EDGES to find — 'city'.
       · riso is two-ink zine printing, and printing is of people — 'pair'.
       · infrared is a false-colour FOLIAGE response, so it needs foliage — 'bush'. That is the whole
         point of the look and no other subject shows it.
       · xerox crushes to toner, so it needs strong tonal separation rather than colour — 'ramp'.
       · acidwash flattens colour into bands, so it needs mid-saturation to push — 'dusk'.
       · moonlight is day-for-night, so it needs an open DAYLIT scene to convert — 'sunpath'.
       · lowkey sinks most of the frame away, so it needs warmth already in it and dark to sink into — 'bush'.
       · datamosh is the tenth TUFF look, so it DOES take a car, and 'revuelto' is the one that keeps
         the section's no-two-cars-touching rule at four columns and at two: it sits under overdrive
         (huracan) and beside midnight (tesla), touching neither. */
    blueprint:  'city',    riso:   'pair',     infrared:  'bush',   xerox: 'ramp',
    /* lowkey was 'bush' until #966 B8: Autumn turns foliage to orange and gold, and bush is the only fx-art photo with real
       foliage — so Autumn takes it and Low Key moves to 'cat', which is exactly what its line above asks for (warmth already
       in it — an orange cat — and dark to sink into — the soil), keeping test 778's no-photo-twice-in-a-section rule. */
    acidwash:   'dusk',    moonlight: 'sunpath', lowkey:  'cat',    datamosh: 'revuelto',
    /* THE TEN ADDED FOR queue 778 (clause 5, "add filters") and 690 (clause 4), 6 Sep, under the same two standing
       rules: no cars outside the tuff group, and no subject repeated inside a section. Each was judged on this exact
       photograph in tests/_filters-sheet.html beside every filter its section already had, and he was shown the sheet.
       · tropic pushes greens and blues, so it wants foliage and sky — 'bush'.   · popsicle is a pink-and-cool palette
       for people — 'pair'.   · hivis needs mid-saturation to push — 'run'.   · polaroid is an instant print, prints are
       of people — 'figures'.   · kodachrome is famous for reds against blue water — 'bay'.   · technicolor wants real
       colour to overdrive — 'dusk'.   · halo needs bright lights to bleed — 'city'.   · moonbeam cools an open sky —
       'clouds'.   · arctic wants pale open tones to chill — 'clouds' (a different section from moonbeam).   · desert
       wants warmth and skin against shadow — 'figures' (a different section from polaroid). */
    tropic: 'bush',    popsicle: 'pair',    hivis: 'run',    polaroid: 'figures',    kodachrome: 'bay',    technicolor: 'dusk',    halo: 'city',    moonbeam: 'clouds',    arctic: 'clouds',    desert: 'figures',
    /* THE TWELVE OF #966 B8, each on the photograph it was judged on in the 13 Oct sheet (tools/design/plans/new-effects), under
       the same two standing rules: a car only in Tuff (Darkroom, the one Tuff look, takes mclaren — at four columns it sits
       beside datamosh's revuelto and under whiteout's tesla, at two under midnight's tesla, touching neither), and no photo
       twice in a section — Stylised now uses all fourteen, so Etching takes the last one free there, 'ramp'. */
    handheld: 'run',   xray: 'bay',   pencil: 'towers',   stainedglass: 'sunpath',   watercolour: 'shore',   etching: 'ramp',
    autumn: 'bush',    greencode: 'dusk',    skygrad: 'pair',    solarised: 'city',    ledwall: 'bay',    darkroom: 'mclaren',
    /* THE TEN OF #912 (clause 1, "add some more filters"; js/filters.js says why all ten are kept), under the same two
       standing rules: no cars outside Tuff, and no photograph twice in a section. The branch's picks (22 Sep) stand wherever
       #966 B8 had not taken them since:
       · sepia needs colour to turn brown and open tones for the fade — 'shore'.   · digicam clips and sharpens, so it wants a
       bright sky and a hard horizon — 'run'.   · portra is soft warm film, and needs pastel highlights to be kind to —
       'clouds'.   · tungsten needs bright lights to halo — 'run' (a different section from digicam).   · airy lifts and
       softens, so it wants an open daylit scene — 'dog'.   · hdr needs a sun and a dark foreground at once — 'sunpath'.
       MOVED, because B8 took the branch's photograph or the whole section:
       · moody sank the greens of 'dusk', which Green Code holds now; Cinematic has only 'towers' and 'dog' left, and towers
       has the trees and the teal-green water for it to sink.   · cyberpunk so takes 'dog' — an orange sky and orange sand, the
       very colours its recipe turns hot pink.   · cyanotype (Retro now) needs a full tonal range to print — 'ramp', crushed to
       blown.   · splash (Punchy now) keeps the reds — 'clouds', salmon-red cloud over grey-blue sky and green trees: of the
       photographs Punchy has free, the nearest to red (Candy holds 'shore', Poppy 'bay').
       ⚠️ The moved four were chosen by reading the photographs, not by rendering the tiles (16 Oct, code only) — look at
       them before they ship. */
    sepia: 'shore',    digicam: 'run',    portra: 'clouds',    cyanotype: 'ramp',
    moody: 'towers',   cyberpunk: 'dog',  tungsten: 'run',     airy: 'dog',     splash: 'clouds',    hdr: 'sunpath',
  };
  Object.setPrototypeOf(FILTER_SUBJECT, null);   // an id like 'constructor' must miss, not inherit

  /* Four effects act on PIXEL-LEVEL detail, and a photograph resampled down to a 96px tile has none
   * left to act on — which is exactly why the drawn art carries 1px specks. This is not a guess:
   * with a photo subject the suite's "no tile is indistinguishable from its subject" check failed
   * for all of them (sharpen scored mean 7.80 against a threshold of 9, unsharpmask 5.42,
   * temporaldenoise 8.41). They keep the drawn detail plate. (#66)
   * Pixel Sort belongs with them but wants the BARS, not the detail plate — it sorts along runs of
   * colour, and it scored 0.24 on the detail plate against 1.54 on a photo. */
  const DETAIL_BOUND = ['sharpen', 'unsharpmask', 'temporaldenoise'];

  // A neutral-grey displacement map with three soft blobs — mid-grey pushes nothing, the blobs push
  // in opposite directions, so Displacement Map has something to actually displace BY.
  function paintMap(g, S) {
    const u = S / 96;
    g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
    [[28, 30, 34, '255,255,255'], [68, 70, 34, '0,0,0'], [70, 24, 26, '255,64,0']].forEach(function (b) {
      const r = g.createRadialGradient(b[0] * u, b[1] * u, 0, b[0] * u, b[1] * u, b[2] * u);
      r.addColorStop(0, 'rgba(' + b[3] + ',1)'); r.addColorStop(1, 'rgba(' + b[3] + ',0)');
      g.fillStyle = r; g.beginPath(); g.arc(b[0] * u, b[1] * u, b[2] * u, 0, Math.PI * 2); g.fill();
    });
  }

  // The surface every card sits on. It used to be a flat rect plus a big grey ellipse (there to give
  // the glows some luma to work with) — but at card size that ellipse reads as a stray grey slab
  // crossing the tile. A quiet gradient does the same job without looking like a bug.
  function paintBackdrop(g, S) {
    const lg = g.createLinearGradient(0, 0, S, S);
    lg.addColorStop(0, '#2b3852'); lg.addColorStop(0.55, '#1d2638'); lg.addColorStop(1, '#11161f');
    g.fillStyle = lg; g.fillRect(0, 0, S, S);
    const hl = g.createRadialGradient(S * 0.3, S * 0.22, 0, S * 0.3, S * 0.22, S * 0.7);
    hl.addColorStop(0, 'rgba(120,150,200,0.18)'); hl.addColorStop(1, 'rgba(120,150,200,0)');
    g.fillStyle = hl; g.fillRect(0, 0, S, S);
  }

  // A matte: black hides, white keeps. A hard soft-edged disc so Luma Matte's tile reads as a CUT.
  function paintMatte(g, S) {
    g.fillStyle = '#000000'; g.fillRect(0, 0, S, S);
    const r = g.createRadialGradient(S * 0.46, S * 0.46, S * 0.12, S * 0.46, S * 0.46, S * 0.42);
    r.addColorStop(0, '#ffffff'); r.addColorStop(0.72, '#ffffff'); r.addColorStop(1, '#000000');
    g.fillStyle = r; g.fillRect(0, 0, S, S);
  }

  function paintKeyshot(g, S) {
    g.fillStyle = '#18c454'; g.fillRect(0, 0, S / 2, S);
    const gr = g.createLinearGradient(S / 2, 0, S, S);
    gr.addColorStop(0, '#8fa3c7'); gr.addColorStop(1, '#26314a');
    g.fillStyle = gr; g.fillRect(S / 2, 0, S / 2, S);
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.18, 0, Math.PI * 2); g.fill();
  }

  // ---- sample scenes (built lazily once; module-private — never touch FM.scene/storage) ----
  // Content is deliberately OFF-CENTRE and asymmetric: centred symmetric content makes
  // mirror/kaleidoscope no-ops, and pure-dark/pure-white kills the glows and grades.
  let samples = null;
  function mkShape(props) { return FM.makeLayer('shape', Object.assign({ start: 0, duration: 2 }, props)); }
  // An image layer backed by a canvas we paint ourselves. FM.media is keyed by LAYER ID and holds
  // only live objects (nothing enumerates it, nothing serializes it), so these '_fxthumb*' entries
  // sit alongside real media without ever reaching storage or export.
  function mkArt(id, painter, S, x, y) {
    /* The bitmap is R x the art's PROJECT size, but the media entry keeps declaring S — the
     * compositor lays this out from m.width/m.height and never looks at el.width, so it is still an
     * S x S layer in the scene. Without this the art would be a 96px picture stretched over a 192px
     * frame and the extra raster would buy nothing. Every painter here is parametric in S (u = S/96)
     * and the photographs are 320² sources, so both get genuinely sharper rather than interpolated. */
    const c = document.createElement('canvas'); c.width = S * R; c.height = S * R;
    painter(c.getContext('2d'), S * R);
    FM.media.set(id, { kind: 'image', el: c, width: S, height: S, duration: 0 });
    FM.media.pin(id);   // these back a PRIVATE sample scene, not FM.scene — the media GC must not sweep them
    const l = FM.makeLayer('image', { x: x, y: y, start: 0, duration: 2 });
    l.id = id;
    return l;
  }
  /* #966 B11: the Music Visualiser's tile needs something to listen to. Two seconds of a made-up beat — a kick every half
     second, a seeded-noise hat between them, a chord that swells — already "decoded", on a clip with no picture (a song is a
     0x0 'video' layer). Built once; hashed noise, never Math.random, so every strip draws the same bars. */
  let _thumbSongRec = null;
  function thumbSong() {
    if (!_thumbSongRec) {
      const sr = 24000, n = sr * 2, d = new Float32Array(n);
      let seed = 12345;
      for (let i = 0; i < n; i++) {
        const t = i / sr, beat = t % 0.5, off = (t + 0.25) % 0.5;
        const kick = 0.9 * Math.exp(-beat * 18) * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-beat * 30)) * beat);
        seed = (Math.imul(seed, 1103515245) + 12345) | 0;
        const hat = 0.25 * ((seed >>> 8) / 8388608 - 1) * Math.exp(-off * 60);
        const chord = 0.08 * (0.5 - 0.5 * Math.cos(Math.PI * t)) * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t) + 0.5 * Math.sin(2 * Math.PI * 1760 * t));
        d[i] = kick + hat + chord;
      }
      const buf = { sampleRate: sr, length: n, duration: 2, numberOfChannels: 1, getChannelData: function () { return d; } };
      _thumbSongRec = { kind: 'video', width: 0, height: 0, duration: 2, audioBuffer: buf };
    }
    if (FM.media.get('_fxthumbSong') !== _thumbSongRec) FM.media.set('_fxthumbSong', _thumbSongRec);
    FM.media.pin('_fxthumbSong');   // backs a PRIVATE sample scene, like the art above
    const l = FM.makeLayer('video', { name: 'beat', start: 0, duration: 2 });
    l.id = '_fxthumbSong'; l.start = 0; l.duration = 2; l.trimStart = 0;
    return l;
  }
  // Layer arrays are TOP-first (renderScene draws from the end of the array up), so bg goes last.
  function bg() { return mkArt('_fxthumbBack', paintBackdrop, SIZE, 48, 48); }
  function ensureSamples() {
    if (samples) return;
    const hero = mkShape({ shape: 'ellipse', shapeW: 46, shapeH: 46, fill: '#2fd0b5', x: 44, y: 44 });
    const dot  = mkShape({ shape: 'ellipse', shapeW: 12, shapeH: 12, fill: '#ffb86c', x: 74, y: 28 });          // makes warps/displacement legible
    const txt  = FM.makeLayer('text', { text: 'Abc', fontSize: 40, color: '#e8ecf4', x: 48, y: 48, start: 0, duration: 2 });
    samples = {
      ball:     { layers: [dot, hero, bg()], heroIdx: 1 },
      text:     { layers: [txt, bg()], heroIdx: 0 },
      keyshot:  { layers: [mkArt('_fxthumb', paintKeyshot, SIZE, 48, 48), bg()], heroIdx: 0 },
      // A plain shape over the landscape: for Copy Background, whose whole job is to pull the
      // layers UNDERNEATH into the layer, so the tile has to have something worth pulling in.
      backdrop: { layers: [mkShape({ shape: 'rect', shapeW: 54, shapeH: 54, fill: '#2fd0b5', x: 46, y: 44 }), mkArt('_fxthumbPhoto', paintPhoto, SIZE, 48, 48)], heroIdx: 0 },
      // For DETAIL_BOUND — see above; a photo tile has no pixel-level detail left to sharpen.
      detail:   { layers: [mkArt('_fxthumbDetail', paintDetail, SIZE, 48, 48), bg()], heroIdx: 0 },
      bars:     { layers: [mkArt('_fxthumbBars', paintBars, SIZE, 48, 48), bg()], heroIdx: 0 },
    };
  }
  // 'full:<cat>' / 'card:<cat>' built on first use and kept for the session (24 small canvases).
  // CARD offset: 64px art centred at 46,44 leaves a 14-16px margin all round, so a stroke, a drop
  // shadow or a 3D rotation still has somewhere to land inside the tile.
  function sampleFor(key) {
    if (samples[key]) return samples[key];
    artFellBack = false;          // see photoArt — a sample painted without its photograph is provisional
    const cut = key.indexOf(':');
    if (cut < 0) return samples.ball;
    const form = key.slice(0, cut), cat = key.slice(cut + 1);
    // 'photo:<key>' / 'photocard:<key>' name one of Ezra's photographs directly rather than a
    // section. Same two forms, same geometry — only the art differs. (#66)
    if (form === 'photo' || form === 'photocard') {
      const pa = photoArt(cat, paintPhoto);
      const ps = (form === 'photocard')
        ? { layers: [mkArt('_fxthumbPC_' + cat, pa, 64, 46, 44), bg()], heroIdx: 0 }
        : { layers: [mkArt('_fxthumbPF_' + cat, pa, SIZE, 48, 48), bg()], heroIdx: 0 };
      if (!artFellBack) samples[key] = ps;
      return ps;
    }
    const art = SECTION_ART[cat] || paintPhoto;
    const s = (form === 'card')
      ? { layers: [mkArt('_fxthumbC_' + cat, art, 64, 46, 44), bg()], heroIdx: 0 }
      : { layers: [mkArt('_fxthumbF_' + cat, art, SIZE, 48, 48), bg()], heroIdx: 0 };
    if (!artFellBack) samples[key] = s;
    return s;
  }

  /* Which FORM of its section's art demonstrates each effect. The section default gets most of them
   * right, and SUBJECT_OF names every effect whose own behaviour disagrees with its section. */
  const SUBJECT_BY_CATEGORY = {
    color: 'full', blur: 'full', proc: 'full', stylize: 'full', drawing: 'full', other: 'full',
    distort: 'full',
    // Fading needs something to fade AGAINST: on a full-frame subject a blink is just a blank tile.
    opacity: 'card',
    // Move and 3D both need an ASYMMETRIC subject with an edge and room to travel, so both use the
    // card: a full-frame subject that spins or drifts just swings its own edges through the tile.
    move: 'card', threed: 'card',
    repeat: 'card', matte: 'card', text: 'text',
  };
  const SUBJECT_OF = {
    // Edge/alpha work: the effect happens at the layer's BORDER, so the tile has to show a border
    // and some backdrop outside it. A full-frame subject would push the whole thing off-tile.
    glow: 'card', softglow: 'card', darkglow: 'card', lightglow: 'card',
    innerglow: 'card', stroke: 'card', dropshadow: 'card', longshadow: 'card',
    // Radial Shadow moves OFF the card: the card leaves 12-20px of margin and this effect projects
    // the silhouette outward, so on a card it could only ever render as a rim — which is what made
    // it a twin of Long Shadow. The ball has ~50px of open backdrop, so the plume can widen AND
    // fade inside the tile, which is the effect's actual claim.
    radialshadow: 'ball',
    // Edge Glow's headline is that it works on SHAPES and text — a tile showing a photograph would
    // say the opposite, because a photograph is the one subject the old luminance-only version
    // already handled. 'ball' is a flat-filled ellipse with clear backdrop all round it: no interior
    // luminance for Media to find, so everything in the tile comes from the layer's own outline.
    edgeglow: 'ball',
    smoothedges: 'card', roughenedges: 'card', smoothbevel: 'card', roundcorners: 'card', electricedges: 'card',
    // Particles stream OUT of the emitter, so a small compact emitter reads; a full-frame one just
    // sprays from everywhere at once.
    particles: 'ball',
    liquidglass: 'card', mattefringe: 'card',
    // Matte Choker eats or grows the alpha. On a rectangle that is just a slightly different
    // rectangle; on letters you can watch the shape thicken, which is the whole point.
    mattechoker: 'text',
    // Remove Object needs something worth removing: a rectangle punched out of the picture and
    // filled from its surroundings.
    touchup: 'full',
    // Copy Background is the one effect whose subject must be BLANK: the point is that the layer
    // fills with whatever is underneath, so the backdrop has to be the interesting half.
    // Light Wrap reads the layers UNDERNEATH, so like Copy Background its tile needs a plain shape
    // over something worth wrapping.
    copybg: 'backdrop', lightwrap: 'backdrop', magnifybg: 'backdrop',
    // Fill Behind is the exact opposite requirement to those three: it paints the space the layer is
    // NOT filling, so its tile needs a subject that stops short of the edges. The card does that —
    // and its category's art is a PHOTO, which is what reads as a blurred wash rather than as an
    // abstract pattern. (It sat in 'other' until queue 289 dissolved that category; it is in Blur now,
    // whose art is also a photo, so the requirement is unchanged.)
    fillbehind: 'card',
    // Framing effects: these draw ON an edge, so the subject must reach the tile's own edges or the
    // tile shows a frame floating in the middle of nothing. Letterbox and Border Frame draw on the
    // LAYER's edge now rather than the comp's (v6.35 — before that they painted the whole frame and
    // erased what was under them); a full-frame subject's box IS the frame, so both tiles are
    // byte-identical to what they always rendered.
    letterbox: 'full', border: 'full', vignette: 'full', tiltshift: 'full',
    // Halation blooms OUT of the blown highlight, so the halo needs somewhere to land.
    halation: 'card',
    // Dispersion blows the layer AWAY, so it needs an edge to blow away from and space to go.
    dispersion: 'card',
    // Frame Stutter is shown by an orbit stepping instead of gliding, and an orbiting full-frame
    // subject just swings its own edges through the tile.
    framestutter: 'card',
    // Keying removes a colour/brightness that has to actually be in the picture.
    chromakey: 'keyshot', lumakey: 'keyshot', chromakeypro: 'keyshot',
    // #966 B54: Spill Suppressor needs the screen green in the picture too — its default takes the green half to a dark teal
    spillsuppressor: 'keyshot',
    lumamatte: 'full', compoundblur: 'full', matchgrade: 'full',
    // The scan bar has to have somewhere to sweep, and the frozen half only reads against a live
    // half — a full-frame subject with internal motion is the only thing that shows both.
    timewarp: 'full',
    // These two throw ghosts/streaks OUTSIDE the layer, which only shows if there is an outside.
    rgbsplit: 'card', innerblur: 'card', motionblur: 'card',
    // Squish needs something that can HANG OVER an edge, and its category default ('grid') is a
    // full-frame lattice touching all four edges with nothing over any of them — the tile would show
    // an untouched picture. The ball is also the effect's own pitch: drop it on the floor and watch
    // it squash. (See the OVERRIDE, which supplies the drop.)
    squish: 'ball',
    // The Music Visualiser draws in the layer's BOX, so its tile needs a box with backdrop round it — the card (#966 B11).
    audiospectrum: 'card',
    // Title Warp (#966 B40) bends the layer inside its own box, so a full-frame picture would show the frame bent, not a title — the word is the point.
    titlewarp: 'text',
  };
  DETAIL_BOUND.forEach(t => { SUBJECT_OF[t] = 'detail'; });
  SUBJECT_OF.pixelsort = 'bars';   // the stylize section's own drawn art, kept now that the section leads with a photo

  function subjectFor(type, reg) {
    // appliesTo is a hard gate, not a preference: a text effect on an image layer renders nothing.
    if (reg && reg.appliesTo === 'text') return 'text';
    if (reg && reg.appliesTo === 'media') return 'keyshot';
    const want = SUBJECT_OF[type] || SUBJECT_BY_CATEGORY[(reg && reg.category) || ''] || 'full';
    // A named photograph beats the section default for these — but only where the subject is a FORM.
    // A fixed subject (keyshot, backdrop, text) was chosen because nothing else works at all. (#66)
    const pk = PHOTO_SUBJECT[type];
    if (pk && (want === 'full' || want === 'card')) return (want === 'card' ? 'photocard:' : 'photo:') + pk;
    // 'full'/'card' are FORMS — they resolve against the section the effect lives in.
    if (want === 'full' || want === 'card') return want + ':' + ((reg && SECTION_ART[reg.category]) ? reg.category : 'color');
    return want;
  }

  // Per-type sample/param overrides (extensible). Receives (layers, hero) of the fresh clone.
  // Progress-driven effects (wipes/dissolves/counter) default to a STATIC midpoint param — keyframe
  // it 0→1 so the thumbnail sweeps instead of freezing half-wiped (effect params are evalProp'd).
  function kf01(key) {
    return function (layers, hero) { hero.effects[0].params[key] = { kf: [{ t: 0, v: 0, e: 'linear' }, { t: 1.65, v: 1, e: 'linear' }] }; };
  }
  // Tilt the hero — see the Copy Background note below for why the backdrop effects need it.
  function tilted16(layers, hero) { hero.transform = Object.assign({}, hero.transform, { rotation: 16 }); }
  const OVERRIDES = {
    // Footage blur reads motion INSIDE the clip and deliberately ignores the layer's own transform —
    // so keyframing the hero across the frame proves nothing. Put a Drift UNDERNEATH it in the stack
    // instead: drift moves the content within the plate, which is exactly what this blur smears.
    // (Strips render in ascending t, which its two-slot plate cache requires.)
    motionflow: function (layers, hero) {
      // Orbit rather than Drift: drift is unbounded (at a speed big enough to smear, the content is
      // off-frame before the strip ends), an orbit keeps moving without ever leaving the tile.
      const mv = FM.fxRegistry.makeInstance('orbit');
      if (mv) { mv.params.radius = 15; mv.params.speed = 3; hero.effects.unshift(mv); }
    },
    // Frame Stutter has nothing to hold unless something is moving, and it only reads as STEPPY
    // next to motion that would otherwise be smooth. Same inner-orbit trick as the footage blur.
    framestutter: function (layers, hero) {
      const mv = FM.fxRegistry.makeInstance('orbit');
      if (mv) { mv.params.radius = 17; mv.params.speed = 1.4; hero.effects.unshift(mv); }
      hero.effects[hero.effects.length - 1].params.rate = 4;
    },
    // Same reason: a frozen half of a STILL picture looks exactly like the live half, so all you
    // would see is a bar travelling. Put motion under it and the freeze becomes the point.
    // Temporal denoise only shows itself against MOTION — it is defined by what it leaves sharp.
    // …and it is defined by what it does NOT change, so the tile also has to run it flat out.
    temporaldenoise: function (layers, hero) {
      const mv = FM.fxRegistry.makeInstance('orbit');
      if (mv) { mv.params.radius = 14; mv.params.speed = 1.2; hero.effects.unshift(mv); }
      const p = hero.effects[hero.effects.length - 1].params;
      p.strength = 1; p.threshold = 0.5; p.spatial = 6;
    },
    // Datamosh Bloom (#966 B17) drags the first frame along whatever moves, so a still tile has nothing to drag: the same inner
    // orbit, and the smear left to build (full Amount, no Heal, bigger squares) so the strip reads as moshed, not as a photo moving
    moshbloom: function (layers, hero) {
      const mv = FM.fxRegistry.makeInstance('orbit');
      if (mv) { mv.params.radius = 18; mv.params.speed = 1.6; hero.effects.unshift(mv); }
      const p = hero.effects[hero.effects.length - 1].params;
      p.amount = 1; p.decay = 0; p.block = 24;
    },
    /* Deflicker (#966 B53) shows itself only against FLICKER, and a still tile has none: an Exposure under it whose Stops step
       between 0 and −0.7 on every tile frame (generate() draws them 0.15 s apart, in order, after a warm-up at 0), so the tile
       without it pulses and with it holds steady. Smoothing 1 s, because ten frames 0.15 s apart give a 0.5 s smoother too little to
       average over. Keys every 0.15 s from 0, so each tile frame lands on (or a float's width from) its own key. */
    deflicker: function (layers, hero) {
      const ex = FM.fxRegistry.makeInstance('exposure');
      if (ex) {
        const kf = [];
        for (let i = 0; i <= 14; i++) kf.push({ t: i * 0.15, v: (i % 2) ? -0.7 : 0, e: 'linear' });
        ex.params.stops = { kf: kf };
        hero.effects.unshift(ex);
      }
      hero.effects[hero.effects.length - 1].params.smooth = 1;
    },
    timewarp: function (layers, hero) {
      const mv = FM.fxRegistry.makeInstance('orbit');
      if (mv) { mv.params.radius = 16; mv.params.speed = 1.6; hero.effects.unshift(mv); }
      const fx = hero.effects[hero.effects.length - 1];
      fx.params.duration = 1.5; fx.params.loop = 1; fx.params.barwidth = 4;
    },
    // Time Echo (#966 B3) draws the layer's own PAST, so a still tile has none to show: the same inner orbit, and the echoes
    // follow it round as a fading tail (each echo re-renders the orbit at its own moment).
    timeecho: function (layers, hero) {
      const mv = FM.fxRegistry.makeInstance('orbit');
      if (mv) { mv.params.radius = 16; mv.params.speed = 1.6; hero.effects.unshift(mv); }
      hero.effects[hero.effects.length - 1].params.count = 5;
    },
    // Copy Background aligns the copied backdrop to the COMP, so a straight rectangle sitting on
    // that backdrop is invisible — the tile just looks like the untouched picture. Rotating the
    // layer rotates the copy with it, which is what makes "this shape now holds what's behind it"
    // readable in one frame.
    // Magnify Background gets the same treatment for the same reason (its window has to read as a
    // window), and the tilt also separates the blown-up copy from the picture around it.
    copybg: tilted16, magnifybg: tilted16,
    /* Squish only does anything when the layer is OVER an edge, so a static tile is just a ball.
     * Drive it into the floor and back: round in the air, flat and wide on the floor, which IS the
     * pitch. The cycle is 0.9s against the strip's 10 frames at 0.15s, so four of them land on or
     * near the impact whatever phase the shared ticker is in — a one-shot Bounce ease is over in
     * ~0.08s and the strip would step straight past it. Floor only: a ball squashing on the ceiling
     * on the way down reads as a glitch. */
    squish: function (layers, hero) {
      hero.transform = Object.assign({}, hero.transform, {
        y: { kf: [{ t: 0, v: 30, e: 'easeIn', bez: [0.5, 0, 1, 1] },
                  { t: 0.45, v: 86, e: 'easeOut', bez: [0, 0, 0.5, 1] },
                  { t: 0.9, v: 30, e: 'easeIn', bez: [0.5, 0, 1, 1] },
                  { t: 1.35, v: 86, e: 'easeOut', bez: [0, 0, 0.5, 1] },
                  { t: 1.8, v: 30, e: 'linear' }] },
      });
      hero.effects[0].params.walls = 1;
    },
    wipe: kf01('progress'), radialwipe: kf01('progress'), dissolve: kf01('amount'), blockdissolve: kf01('amount'),
    shapewipe: kf01('progress'),   // #966 B15: the iris opening across the strip, like its two siblings
    blinds: kf01('progress'),      // #966 B27: the slats opening across the strip, like the wipes
    gradientwipe: kf01('progress'),   // #966 B39: with no map picked it wipes by the picture's own brightness — the bright parts open first across the strip
    /* #966 B2: at its defaults (2 Hz, a quarter of each beat) the three probe moments 0.2 / 0.7 / 1.2 s all fall in the dark
       three quarters of the same beat, so the tile froze as the bare card. A slower, longer, hard flash lights the still and
       changes between the probes; the effect's real defaults are untouched. */
    colorflash: function (layers, hero) { const p = hero.effects[0].params; p.rate = 1.25; p.duty = 50; p.curve = 0; },
    counter: kf01('progress'), textprogress: kf01('progress'),
    // #966 B9: the sample is ONE word ("Abc"), which a Word Highlight would light for the whole clip — light it letter by letter
    wordhighlight: function (layers, hero) { hero.effects[0].params.unit = 1; },
    /* #966 B41: the sample "Abc" has no number, so Keep makes the counter the whole text. Its defaults (0 to 100 over four digits,
       Progress 0) are a still 0000 that overflows the tile at the sample's 40px — two digits counting 0 → 25 across the strip
       turn the wheels at every probe moment and fit. The effect's real defaults are untouched. */
    odometer: function (layers, hero) { kf01('progress')(layers, hero); const p = hero.effects[0].params; p.digits = 2; p.to = 25; },
    // Defaults tuned for a 1080p comp fling the hero clean off a 96px frame (drift 120px/s, orbit
    // radius 80) — every probe/strip frame showed empty background, so both cached as static no-ops.
    // Scale the motion to the thumb: a visible drift / a tight on-screen orbit.
    // Same 1080p-vs-96px problem as drift/orbit below: a 60px blur on a 96px comp smears the fill
    // into one flat colour, so the tile would show a grey border, not a blurred copy of the picture.
    fillbehind: function (layers, hero) { hero.effects[0].params.blur = 9; hero.effects[0].params.zoom = 1.3; },
    drift: function (layers, hero) { hero.effects[0].params.x = 26; hero.effects[0].params.y = 14; },
    orbit: function (layers, hero) { hero.effects[0].params.radius = 14; hero.effects[0].params.speed = 0.7; },
    // Same 1080p-vs-96px problem, same fix: shake's 120px throw hurls the subject clean out of the
    // tile, mirror tile's 140px cell is larger than the whole frame (so it never tiles), and the
    // particle defaults (320px/s, 400 gravity) empty the frame before the strip's second frame.
    shake: function (layers, hero) { hero.effects[0].params.amount = 13; },
    wiggle: function (layers, hero) { hero.effects[0].params.amount = 12; },
    mirrortile: function (layers, hero) { hero.effects[0].params.size = 26; },
    rasterextrude: function (layers, hero) { const p = hero.effects[0].params; p.depth = 34; p.darken = 0.9; },
    particles: function (layers, hero) {
      const p = hero.effects[0].params;
      p.speed = 52; p.gravity = 60; p.sizeStart = 7; p.sizeEnd = 2; p.rate = 90; p.lifetime = 1.6;
    },
    /* Spatial-frequency defaults are set for a real comp, and a 96px tile is a tenth of one. Left
     * alone these do not render "a small version of the effect" — they render NOTHING: a 120px tile
     * grid has a single tile so Tile Shift / Tile Rotate are exact no-ops, and a 38px wavelength is
     * a 239px period, so Wave shows less than half of one hump. Shorten the period, keep the look. */
    wave: function (l, h) { h.effects[0].params.wavelength = 14; h.effects[0].params.amount = 6; },
    ripple: function (l, h) { h.effects[0].params.wavelength = 6; h.effects[0].params.amount = 6; },
    curl: function (l, h) { h.effects[0].params.wavelength = 8; h.effects[0].params.amount = 1; },
    tileshift: function (l, h) { h.effects[0].params.size = 24; },
    tilerotate: function (l, h) { h.effects[0].params.size = 24; },
    turbulentdisplace: function (l, h) { h.effects[0].params.amount = 10; h.effects[0].params.scale = 22; },
    /* Scale is the usual 1080p-vs-96px correction: a 48px lattice is two cells across this frame.
     * Amount and Sharpness are the same argument one step on — measured off-vs-on against the tile's
     * own sample scene at the tile's own geometry (96 units, 192px raster), the rework's default
     * Gradient palette read 38.1 where the old grey read 41.6, because a navy-to-amber ramp sits
     * closer to the art than pure white does. 0.9 + 1.4 puts it at 49.8, above where it was, and
     * lifts the strip's own t=0.15 -> 1.5 difference from 13.5 to 22.8 so the churn is visible in a
     * 1.35s loop. Colour mode and Bands are left at their panel defaults on purpose: a tile that
     * advertises a look the effect does not open on is a lie, however good it looks. */
    fractalridges: function (l, h) { const p = h.effects[0].params; p.scale = 20; p.amount = 0.9; p.sharpness = 1.4; },
    /* #966 B38: Scale is project px, and the default 100 is sized for a 1080 frame — on the tile's 96 units it is one soft blob. 24
       puts about as many shapes across the tile as the default puts across his frame; everything else is the panel's defaults, so
       Evolution's drift is what moves the strip. */
    fractalnoise: function (l, h) { h.effects[0].params.scale = 24; },
    glass: function (l, h) { h.effects[0].params.amount = 4; },
    // A horizontal flip of a picture you have never seen is not a flip — it is just a picture.
    // Vertical is the same effect and reads instantly, because the diagonal changes hands.
    fliplayer: function (l, h) { h.effects[0].params.mode = 1; },
    glowscan: function (l, h) { h.effects[0].params.width = 26; },
    linstreaks: function (l, h) { h.effects[0].params.length = 16; },
    grid: function (l, h) { h.effects[0].params.size = 16; },
    // Tiles defaults to Extend, which keeps the clip full size and fills OUTWARD — on a 64px card in
    // a 96px frame there is barely any outward left, so the tile looks like an untouched picture.
    // Grid is the layout that says "repeated" at a glance; the panel still opens on Extend.
    tiles: function (l, h) { const p = h.effects[0].params; p.mode = 1; p.count = 3; p.gap = 4; },
    // Both of these work on the alpha edge, and their defaults are a 4px feather / a 6px bevel —
    // real values on a real comp, invisible on a 64px card. Show the shape of what they do.
    smoothedges: function (l, h) { h.effects[0].params.radius = 20; },
    smoothbevel: function (l, h) { h.effects[0].params.depth = 17; h.effects[0].params.strength = 2; },
    // Both displacement effects fall back to self-displacing when no Map layer is chosen, which
    // reads as "smeared" rather than "displaced BY something". Give them a real map — mid-grey
    // (no push) with three soft blobs — and dial the throw down to the tile.
    // Luma Matte does nothing until a matte layer is picked — which is correct, and useless in a
    // tile. Give it one: a white disc on black, so the tile shows the picture cut to a circle.
    lumamatte: function (layers, hero) {
      layers.push(mkArt('_fxthumbMatte', paintMatte, SIZE, 48, 48));
      hero.effects[0].params.source = '_fxthumbMatte';
    },
    // Same for the other two layer-pickers: no source means no effect, which is honest and useless
    // in a tile. The matte disc doubles as a blur map (white blurs, black stays sharp).
    compoundblur: function (layers, hero) {
      layers.push(mkArt('_fxthumbMatte', paintMatte, SIZE, 48, 48));
      const p = hero.effects[0].params;
      p.source = '_fxthumbMatte'; p.invert = 1; p.radius = 9;   // sharp in the middle, soft at the edge
    },
    matchgrade: function (layers, hero) {
      layers.push(mkArt('_fxthumbGrid', paintGrid, SIZE, 48, 48));   // a cool, high-contrast reference
      hero.effects[0].params.source = '_fxthumbGrid';
    },
    displacemap: function (layers, hero) {
      layers.push(mkArt('_fxthumbMap', paintMap, SIZE, 48, 48));
      hero.effects[0].params.source = '_fxthumbMap'; hero.effects[0].params.amount = 14;
    },
    polardisplace: function (layers, hero) {
      layers.push(mkArt('_fxthumbMap', paintMap, SIZE, 48, 48));
      hero.effects[0].params.source = '_fxthumbMap'; hero.effects[0].params.radius = 12;
    },
    // The Music Visualiser with nothing to hear rests flat — honest, and a row of stubs. Give the tile a song (thumbSong); the
    // effect stays at its own defaults, listening to the whole soundtrack (#966 B11).
    audiospectrum: function (layers) { layers.push(thumbSong()); },
    // Legibility twins: solidmatte(white) was pixel-identical to threshold(0.5) — both a white
    // silhouette. A pink matte reads as "solid fill"; threshold keeps its honest white/black split.
    solidmatte: function (layers, hero) { hero.effects[0].params.color = '#ff3d7f'; },
    // colorbalance's default warm push landed on the same pixels as temperature(+40). Cool it instead —
    // still representative (it's a per-channel balance) and the two thumbs stop being twins.
    colorbalance: function (layers, hero) { const p = hero.effects[0].params; p.red = -100; p.green = 40; p.blue = 100; },
    // Same twins problem: Duotone (#241a52→#ff9e5e) and Gradient Map (#241a52→#ffb86c) run identical
    // luma-ramp maths from near-identical colours, so their tiles collide. Give the map a cold-to-warm
    // ramp of its own; Duotone keeps the defaults, since ITS name is the one about two colours.
    gradientmap: function (l, h) { h.effects[0].params.color = '#07263f'; h.effects[0].params.color2 = '#8df5a0'; },
    // A -4px choke on a 64px rectangle is a 64px rectangle. Letters are the shape whose alpha you can
    // watch fatten, so the choke is shown spreading text rather than nudging an edge.
    mattechoker: function (l, h) { h.effects[0].params.choke = 7; },
    // Both of these overflow a 96px tile at the sample's 40px font: 'Abc' + 24px tracking is ~141px
    // wide, and MM:SS:FF is eight glyphs at ~155px. Shorter tracking, shorter clock.
    textspacing: function (l, h) { h.effects[0].params.spacing = 9; },
    timecode: function (l, h) { h.effects[0].params.mode = 2; },
    // Remove Object's default rectangle lands on empty background, so nothing looks removed. Put it
    // over the head of the matte section's figure — the one thing you notice is missing.
    touchup: function (l, h) {
      const p = h.effects[0].params;
      p.x = 26; p.y = 16; p.w = 30; p.h = 32; p.feather = 5;
    },

    /* ---- DEMO STRENGTH (thumbnail only — the real defaults are untouched) --------------------
     * 26 tiles measured as indistinguishable from their un-effected subject at 96px: either nothing
     * moved anywhere (mean < 8/255 with no pixel past 100/255), or the whole frame shifted by so
     * little that it read as the same picture (nothing past 35/255). Fixed here, along with four
     * more that were only just above the line (brightness, crosshatch, stretchseg, starfield).
     * Two causes, and both are about the tile rather than the effect:
     *   • a PIXEL length set for a real comp — Soft Glow's 100px radius is wider than this whole
     *     96px frame, so its bloom is spread too thin to see; same for Light Glow and Light Wrap.
     *   • a THRESHOLD that a small dark tile never crosses — Halation waits for 0.68 luma, Luma Key
     *     for 0.25, so on this subject they simply never fire.
     * Everything here stays inside the control's own range and stays honest about what the effect
     * does; it is the same picture the effect makes, taken far enough to see at 96 pixels. */
    // tightness 0 made rCore 30% of rWide, i.e. two radii merged into one ordinary glow — the exact
    // thing this effect's own comment says it exists NOT to be. 0.9 gives a hot near-sharp core
    // inside the wide wash, which is what halation actually looks like.
    halation: function (l, h) { const p = h.effects[0].params; p.threshold = 0.1; p.spread = 20; p.amount = 2; p.tightness = 0.9; p.knee = 1; },
    // radius here is RAW PLATE PIXELS on the 96px thumbnail plate, so 20 meant a 41px-wide box over
    // a 96px frame — the keyed light got averaged into a veil. And threshold 18 keyed almost every
    // pixel of a sunset, so the hard key stopped selecting anything.
    lightglow: function (l, h) { const p = h.effects[0].params; p.radius = 10; p.threshold = 30; p.amount = 1; },
    /* radius is a PERCENT, resolved as round(min(W,H)/40 * radius/100). On the 96px thumbnail plate
     * that is round(2.4 * 0.28) = ONE PIXEL — so this tile had no diffusion in it whatsoever and was
     * simply an exposure lift, which is why it was indistinguishable from Light Glow. 400 is the
     * control's own maximum and resolves to a 10px radius here; on a 1080p comp the same formula
     * gives 27px at 100%, so this is the 96px correction, not a cranked slider. */
    softglow: function (l, h) { const p = h.effects[0].params; p.radius = 400; p.threshold = 22; p.amount = 1; },
    bumpmap: function (l, h) { h.effects[0].params.amount = 2.4; },   // amount drives the relief AND a flat multiply, so max washes the tile out
    levels: function (l, h) { const p = h.effects[0].params; p.inblack = 80; p.inwhite = 185; p.gamma = 1.7; },
    hslbands: function (l, h) { const p = h.effects[0].params; p.sat = 100; p.lum = 34; p.range = 3; },
    tealorange: function (l, h) { h.effects[0].params.amount = 1; },
    crossprocess: function (l, h) { h.effects[0].params.amount = 1; },
    faded: function (l, h) { h.effects[0].params.amount = 1; },
    temperature: function (l, h) { h.effects[0].params.amount = 100; },
    // The three Ezra named: at their defaults all three tiles were the same landscape again.
    saturate: function (l, h) { h.effects[0].params.amount = 3; },
    contrast: function (l, h) { h.effects[0].params.amount = 2.6; },
    brightness: function (l, h) { h.effects[0].params.amount = 2.1; },
    roughenedges: function (l, h) { const p = h.effects[0].params; p.amount = 20; p.scale = 7; },
    // A 7px hatch pitch is 13 lines across the whole tile — tighten it so the screen reads as a
    // screen, and stretch a band deep enough that Stretch Segment is a stretch and not a nudge.
    crosshatch: function (l, h) { h.effects[0].params.spacing = 4; },
    stretchseg: function (l, h) { const p = h.effects[0].params; p.amount = 0.95; p.height = 44; },
    electricedges: function (l, h) { h.effects[0].params.amount = 1; },
    lumakey: function (l, h) { h.effects[0].params.threshold = 0.58; },
    // Reach/radius are comp-scale pixels: past ~45 on a 96px tile the wrap spreads so wide it fades
    // out again (measured 11.22 mean at 44/34, 6.19 at 72/60), so this is the peak, not the maximum.
    lightwrap: function (l, h) { const p = h.effects[0].params; p.intensity = 2; p.reach = 44; p.radius = 34; },
    starfield: function (l, h) { h.effects[0].params.amount = 1; },
    /* Snow & Rain (queue 913). Size is in absolute px, so the default 5 made each flake about a tenth of the 96-unit
       tile — a handful of big soft balls that read as bokeh, not snow, beside Starfield. Rendered side by side at the
       phone's 77px tile: size 1 is specks too faint to see, 2 reads as snow, and 450 flakes put back the density the
       smaller flakes lose. Demo-only, like everything in this table; the effect's own defaults are untouched. */
    weather: function (l, h) { const p = h.effects[0].params; p.size = 2; p.amount = 450; },
    /* Radio Waves (#966 B28): Speed and Width are project px set for a phone-sized frame, and the tile is 96 — at 200 px/s every
       ring has left the tile within a third of a second and a 10 px ring is a tenth of it. Scaled to the tile, the same look: four
       or five rings across it at every moment (First frame Already full, its default). Demo-only; the real defaults are untouched. */
    radiowaves: function (l, h) { const p = h.effects[0].params; p.speed = 30; p.width = 3; p.rate = 1.2; },
    /* Lens Magnifier (#966 B29): a lens standing still in the middle reads as a sticker at 77 px. Sweeping Centre X across the
       strip shows what it is — the picture swelling under the glass as it passes. Demo-only; the real defaults are untouched. */
    lensmag: function (l, h) { h.effects[0].params.x = { kf: [{ t: 0, v: 28, e: 'linear' }, { t: 1.65, v: 72, e: 'linear' }] }; },
    /* Circle Array (#966 B30): the card is 64 px of a 96 px tile, so six whole-card copies on a ring 29 px out (Radius 30 % of the
       tile) pile into one blob. At a third of its size each copy is ~22 px and the ring reads as a ring, and a slow Spin turns it
       across the strip. Demo-only; the effect's own defaults are untouched. */
    circlearray: function (l, h) { h.transform = Object.assign({}, h.transform, { scale: 0.34 }); h.effects[h.effects.length - 1].params.spin = 60; },
    /* Laser Beam (#966 B37): Width is project px set for a phone-sized frame, so on the 96-unit tile the default 6 is a bar a sixteenth
       of it with a glow a third of it. Width 2 is the same look scaled to the tile; corner to corner so it reads as a beam, not a
       stripe; and two thirds of a beat a second, so the tile's 1.5 s loop holds one whole beat. Demo-only; the real defaults stand. */
    laserbeam: function (l, h) { const p = h.effects[0].params; p.width = 2; p.x1 = 14; p.y1 = 78; p.x2 = 86; p.y2 = 22; p.pulse = 2 / 3; },
    /* Bokeh Lights (#966 B10, ported by #1175): Smallest and Largest are project px set for a phone-sized frame, so on the 96-unit tile
       the default 24–80 px lights are a quarter to most of the tile, and forty of them cover it. A third of the size and two thirds of
       the count is the same look scaled to the tile, drifting a tile's width in the strip. Demo-only; the real defaults are untouched. */
    bokeh: function (l, h) { const p = h.effects[0].params; p.sizemin = 8; p.sizemax = 26; p.count = 26; p.drift = 12; },
    /* ASCII Art (#966, ported by #1175): Character size is project px, so on the 96-unit tile the default 12 px is eight characters
       across — blocks, not text. 8 px is twelve across, still two plate pixels a dot after the tile's up-then-down trip (the cell-sized
       effects' rule below). Demo-only; the real defaults are untouched. */
    asciiart: function (l, h) { h.effects[0].params.cell = 8; },
    contourstrips: function (l, h) { h.effects[0].params.levels = 11; },
    /* Dispersion (#1246 clause 7): Travel and Grain are project px set for a phone-sized frame, and the tile is 96: a 9 px piece is a tenth
       of it and 360 px is out of it before the piece has shrunk. The same look scaled to the tile. Demo-only; the real defaults stand. */
    dispersion: function (l, h) { kf01('progress')(l, h); const p = h.effects[0].params; p.distance = 48; p.scale = 3; },   // its Progress swept, as every dissolve's tile
    filmgrain: function (l, h) { const p = h.effects[0].params; p.amount = 100; p.size = 3; p.color = 60; p.shadows = 100; p.highlights = 100; },
    // A black shadow on a dark backdrop is a shadow you cannot see. Keep it black (that IS the
    // default look) but pull it in close and hard so it reads as an offset edge.
    dropshadow: function (l, h) { const p = h.effects[0].params; p.distance = 26; p.softness = 10; },
    /* ---- the CELL-SIZED effects (v6.16) ---------------------------------------------------------
     * These are the only effects the 2x raster made WORSE, and it is worth writing down why, because
     * the reason is not obvious and the same trap is waiting for the next pattern effect.
     * plateScale is still capped at 1, so a per-pixel kernel runs on a 96-unit plate and that plate
     * is then scaled up to the 192px canvas. A one-pixel dither cell therefore gets bilinearly
     * stretched into a soft two-pixel blob, and when the tile is finally drawn at its display size the
     * pattern averages back towards flat. Measured: dither -56%, noise -20%, halftone -16% against
     * the same tile at 96. Everything else was untouched (blur, glow, scanlines, pixelate all 0%),
     * because they either go through ctx.filter — which renderScale now sizes correctly — or already
     * work in plate units.
     * The fix is to make the cell two plate-pixels instead of one, so it survives the up-then-down
     * trip. These are demo-only values, which is exactly what this table is for; the effect's real
     * defaults are untouched.
     * Halftone is deliberately NOT in this list. Bigger dots read as LESS effect, not more — measured
     * 16px at -46% against the old tile where the untouched 8px default is -16% — because a coarser
     * screen puts fewer, flatter dots on the same frame. Its own default is the best it gets, and a
     * 16% softening is not worth making the tile lie about what the effect looks like.
     * Dither takes scale 2 rather than 4 or 6, which measure stronger still (-27%, -23%): past two
     * plate-pixels the cell stops reading as error diffusion and starts reading as mosaic, and a
     * thumbnail that overstates the effect is the same failure as one that understates it. */
    dither: function (l, h) { h.effects[0].params.scale = 2; },
    /* SIZE 2, NOT 4 (queue 319). Ezra: *"For the noise preview make the noise smaller so it doesn't
       look shit"*. He is right, and the rule that says so is already written three paragraphs up, about
       DITHER: two plate-pixels is what survives the up-then-down trip, and "past two plate-pixels the
       cell stops reading as error diffusion and starts reading as mosaic, and a thumbnail that
       overstates the effect is the same failure as one that understates it." Noise was set to 4 in the
       same pass that reasoned dither down to 2, and nobody applied the second half of the sentence to
       it — so the tile advertised Noise as chunky mosaic when the effect's own default is fine speckle.
       Amount and colour stay where they are: the complaint was the size of the grain, not its loudness. */
    noise: function (l, h) { const p = h.effects[0].params; p.amount = 100; p.size = 2; p.color = 45; },
    posterize: function (l, h) { h.effects[0].params.levels = 3; },
    // Vibrance protects already-saturated pixels, so at its default it moved this photo by ~6%.
    // Top of its range is all the headroom there is (Protect-highlights measured WORSE, 12.98 vs
    // 14.36) — the tile is as strong as the control allows.
    vibrance: function (l, h) { h.effects[0].params.amount = 2; },
    /* Added for queue 110 — each of these rendered at a strength that showed nothing at 84px. */
    spotcolor: function (l, h) { h.effects[0].params.tolerance = 0.32; },      // keep-window is tolerance*120 degrees; 0.2 only half-caught shore's band
    vignette: function (l, h) { const p = h.effects[0].params; p.amount = 1; p.size = 20; },  // size is the UNTOUCHED inner radius: 35 left the darkening in the corners only
    bleachbypass: function (l, h) { h.effects[0].params.amount = 1; },         // amount is a straight opacity on the whole look; 0.7 was showing a partly-unprocessed photo
    longshadow: function (l, h) { h.effects[0].params.length = 16; },          // beyond 16 the throw is clipped by the plate, so bigger values paint an identical corner fill
    radialshadow: function (l, h) { const p = h.effects[0].params; p.reach = 70; p.x = 82; p.y = 88; },   // light OUTSIDE the silhouette, throwing up-left — the default 50/35 sat inside it and could only make a rim
    /* Auto Grade (#966 B51) shows itself only on a picture that NEEDS it, and every tile photo is already well exposed (on one it
       rightly moves almost nothing). So the tile gives it the footage it is for: a Levels under it fades the photo (output black 50,
       white 185) and a Colour Temperature warms it, and with Auto Grade on top the photo comes back. Without it: flat and orange. */
    autograde: function (layers, hero) {
      const lv = FM.fxRegistry.makeInstance('levels'), wm = FM.fxRegistry.makeInstance('temperature');
      if (wm) { wm.params.amount = 60; hero.effects.unshift(wm); }
      if (lv) { Object.assign(lv.params, { channel: 0, inblack: 0, inwhite: 255, gamma: 1, outblack: 50, outwhite: 185 }); hero.effects.unshift(lv); }
    },
  };

  // Fresh scene per type: shallow-clone the layer list (plain objects) and give the TARGET layer
  // its own effects array — never share an effects array between types.
  // `inst` (optional) = a ready effect instance (preset previews); `span` extends layer/project
  // duration when a preset's keyframes run past the default 2s sample.
  function sceneFor(type, inst, span, subject) {
    const reg = FM.fxRegistry.get(type);
    // `subject` names the sample outright — a filter chooses its own (FILTER_SUBJECT) rather than
    // inheriting whatever its first child effect happens to demonstrate on.
    const base = sampleFor(subject || subjectFor(type, reg));
    const layers = base.layers.map(l => Object.assign({}, l));
    if (span && span > 2) layers.forEach(l => { l.duration = span + 0.5; });
    const target = layers[base.heroIdx];
    const made = inst || FM.fxRegistry.makeInstance(type);
    target.effects = made ? [made] : [];
    if (!inst) { const ov = OVERRIDES[type]; if (ov) ov(layers, target); }
    const proj = (span && span > 2) ? Object.assign({}, PROJ, { duration: span + 0.5 }) : PROJ;
    return { project: proj, layers: layers };
  }

  // ---- generation ----
  const cache = new Map();    // type -> { kind:'static', frame } | { kind:'anim', frames[] }
  const warned = {};
  let fallbackEntry = null;   // plain sample frame, painted when an effect throws

  function probeDiffers(scene, base, t) {
    renderFrame(scene, t);
    const d = wctx.getImageData(0, 0, PX, PX).data;
    // stride scales with the raster so the probe still reads the same NUMBER of samples as it did
    // at 96² — a fixed stride over 4x the pixels would make the still/animated test 4x dearer.
    for (let i = 0; i < base.length; i += 16 * R * R) { if (Math.abs(base[i] - d[i]) > 3) return true; }
    return false;
  }
  function fallback() {
    if (!fallbackEntry) {
      try { renderFrame({ project: PROJ, layers: samples.ball.layers }, 0.2); fallbackEntry = { kind: 'static', frame: snap() }; }
      catch (e) {
        const c = document.createElement('canvas'); c.width = PX; c.height = PX;
        const x = c.getContext('2d'); x.fillStyle = PROJ.background; x.fillRect(0, 0, PX, PX);
        fallbackEntry = { kind: 'static', frame: c };
      }
    }
    return fallbackEntry;
  }
  function generate(type) {
    try {
      const scene = sceneFor(type);
      // Animated auto-detect: probe frames in ASCENDING t (temporal effects keep state). Two probes
      // 0.5s apart PLUS one 1s apart, so 1Hz/2Hz periodic effects (blink, pulse) can't alias to "static".
      renderFrame(scene, 0.2);
      const d0 = wctx.getImageData(0, 0, PX, PX).data;
      const still = snap();
      if (!probeDiffers(scene, d0, 0.7) && !probeDiffers(scene, d0, 1.2)) return { kind: 'static', frame: still };
      renderFrame(scene, 0);   // warm-up so temporal effects (motionflow) enter the strip with state
      const frames = [];
      for (let i = 0; i < FRAMES; i++) { renderFrame(scene, 0.15 + i * (1.5 / FRAMES)); frames.push(snap()); }
      return { kind: 'anim', frames: frames };
    } catch (e) {
      // A broken effect must never break the browser — show the plain sample instead.
      if (!warned[type]) { warned[type] = 1; console.warn('fx-thumbs: preview failed for "' + type + '"', e); }
      return fallback();
    }
  }
  /* THE STOCK STRIP, SLICED (queue 712). generate() above renders the still, two probes, a warm-up and a ten-frame strip
   * in ONE call — fine on a GPU (a cold Back from Distort measured 3ms of main thread in the pane), 30 seconds in headless
   * software GL, and unmeasured on a weak phone. layerStep 300 lines down already slices a LAYER strip across animation
   * frames under an 8ms budget and lets pump() paint the first frame early; this is the same shape for the stock tiles
   * pump() builds. One render per loop turn, so a 0ms budget (the suite's seam) is exactly one frame per tick. generate()
   * stays for the one synchronous caller (the inspector's own thumbnail at ~1322). */
  function stockStep(type) {
    let j = jobs.get(type);
    try {
      if (!j) { j = { scene: sceneFor(type), stage: 0, frames: [], i: 0, shown: 0, still: null, d0: null }; jobs.set(type, j); }
      const t0 = now();
      do {
        if (j.stage === 0) {                       // the still, and the reference for the probes
          renderFrame(j.scene, 0.2); j.d0 = wctx.getImageData(0, 0, PX, PX).data; j.still = snap(); j.stage = 1;
        } else if (j.stage === 1) {                // probe 1: 0.5s later
          if (probeDiffers(j.scene, j.d0, 0.7)) j.stage = 3; else j.stage = 2;
        } else if (j.stage === 2) {                // probe 2: 1s later (1Hz/2Hz effects must not alias to "static")
          if (!probeDiffers(j.scene, j.d0, 1.2)) { jobs.delete(type); return { kind: 'static', frame: j.still }; }
          j.stage = 3;
        } else if (j.stage === 3) {                // warm-up so temporal effects (motionflow) enter the strip with state
          renderFrame(j.scene, 0); j.stage = 4;
        } else {                                   // the strip, one frame per turn
          renderFrame(j.scene, 0.15 + j.i * (1.5 / FRAMES)); j.frames.push(snap()); j.i++;
          if (j.i >= FRAMES) { jobs.delete(type); return { kind: 'anim', frames: j.frames }; }
        }
      } while (now() - t0 < sliceMs());
      return null;   // not done — pump() keeps it at the head of the queue and shows the still meanwhile
    } catch (e) {
      jobs.delete(type);
      if (!warned[type]) { warned[type] = 1; console.warn('fx-thumbs: preview failed for "' + type + '"', e); }
      return fallback();
    }
  }
  // Preset previews always render an animated strip spanning the preset's own duration (its
  // keyframes replay anchored at 0, exactly like applying it to a clip that starts at 0).
  function generatePreset(preset) {
    try {
      const span = Math.min(3, Math.max(0.9, preset.dur || 0));
      const inst = FM.effectPresets ? FM.effectPresets.makeInstance(preset, 0) : null;
      if (!inst) return fallback();
      // Presets carry project-scale px values (a 700px slam) — on a 96px sample the hero would just
      // vanish off-frame. Scale px-unit params to the thumb; everything else (°, %, 0-1) is scale-free.
      const reg = FM.fxRegistry.get(preset.fx);
      (reg ? reg.params : []).forEach(function (p) {
        if (p.unit !== 'px') return;
        const v = inst.params[p.key];
        if (typeof v === 'number') inst.params[p.key] = v * 0.2;
        else if (v && Array.isArray(v.kf)) v.kf.forEach(function (k) { k.v = (k.v || 0) * 0.2; });
      });
      const scene = sceneFor(preset.fx, inst, span);
      renderFrame(scene, 0);   // warm-up for temporal effects
      const frames = [];
      for (let i = 0; i < FRAMES; i++) { renderFrame(scene, 0.001 + i * (span / FRAMES)); frames.push(snap()); }
      return { kind: 'anim', frames: frames };
    } catch (e) {
      if (!warned['p:' + preset.id]) { warned['p:' + preset.id] = 1; console.warn('fx-thumbs: preset preview failed for "' + preset.id + '"', e); }
      return fallback();
    }
  }

  /* ---- LAYER PREVIEWS — the tile shows YOUR layer, not a sample ------------------------------
   * Ezra: "the presets menu should show a preview of what the layer will look like when you add the
   * effects." Everything above renders a module-private SAMPLE scene, which answers "what does this
   * preset DO" but never "what does it do to THIS". A layer preview renders the LIVE scene with the
   * selected layer's effect stack extended by the preset — the same instance addEffect would push,
   * anchored the same way (playhead if it is inside the clip, else the clip start) — so choosing a
   * preset is choosing a picture of your own footage.
   *
   * THE WHOLE SCENE, not the layer on its own. Three reasons, all measured rather than assumed:
   *   • a GROUP renders nothing by itself — its members are separate top-level layers that the
   *     compositor finds through scene.layers, so a one-layer mini scene shows an empty frame;
   *   • an ADJUSTMENT layer has no pixels of its own and only changes what is UNDER it, so its
   *     honest preview is the frame, not the layer;
   *   • in context is nearly free at tile size (the whole 8-layer scene 4.3ms vs 3.7ms for the
   *     layer alone), because the tile is 65x116 device pixels and plateScale follows it down.
   * The one layer that is CLONED is the target: it is the only one whose document we change.
   *
   * FM._mfGhost is set for every preview render, for exactly the reason the onion skin sets it
   * (js/app.js): Motion Blur (Footage), Frame Stutter, Time Warp and Temporal Denoise each keep a
   * per-LAYER-ID frame record, and a preview strip walks that record over its own ten timestamps.
   * The clone must KEEP the real id (FM.media is keyed by layer id, so a renamed clone loses its
   * footage), so the flag those four already honour is the only way a preview cannot corrupt the
   * live render's history. The cost is that a preview of one of those four passes the frame through.
   * ------------------------------------------------------------------------------------------- */

  /* The .fxp-thumb box is 76x58 CSS (styles.css) and .fxb-thumb-cv is object-fit:cover, so a raster
   * of exactly that shape — at the same 2x used everywhere else in this file — crops NOTHING. The
   * project frame is then LETTERBOXED inside it: a 9:16 comp stretched to fill a 4:3 box is either
   * squashed or loses 57% of its height, and half a preview is worse than no preview. */
  /* THE FILTER TILES FOLLOW THE SCREEN NOW (queue 400). Ezra: "The filters could use a quality bump,
     currently they're very low res and I think that makes them look un appealing."
     He is right and it is a DPR mismatch, not a design problem: these were rasterised at a fixed 2×, and
     his phone is 3×, so every tile was drawn at two thirds of the resolution it is displayed at and
     upscaled by the browser. **R itself stays at 2 deliberately** — the note at the top of this file
     measured the all-effects worst case at ~163MB of cached canvas at 288², and 3× would take that past
     360MB. These tiles are 76×58, not 288², so the same change costs 2.25× of something small: about
     35k pixels per tile becoming 79k.
     Floor of 2 so nothing gets WORSE than it is today on a 1× screen, cap of 3 so a 4× display does not
     quietly quadruple the queue. Written as a function of dpr rather than read inline, so the rule is
     testable without a 3× screen to test it on. */
  function tileScaleFor(dpr) { return Math.max(2, Math.min(3, Math.round(dpr || 1))); }
  const TSCALE = tileScaleFor(window.devicePixelRatio);
  const TW = 76 * TSCALE, TH = 58 * TSCALE, MAT = '#0a0d13';
  const SLICE_MS = 8;   // main-thread budget per rAF for a layer strip — see layerStep — and, since queue 712, a stock strip too
  let sliceOverride = null;   // suite seam: FM.fxThumbs._sliceMs(0) makes every tick render exactly one frame
  function sliceMs() { return sliceOverride == null ? SLICE_MS : sliceOverride; }

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function strHash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + '_' + s.length.toString(36);   // length too: a free second opinion
  }

  let lwork = null, lctx = null;      // project-aspect work surface (one, shared, like `work` above)
  function rasterFor(P) {
    const k = Math.min(TW / Math.max(1, P.width || 1), TH / Math.max(1, P.height || 1));
    return { w: Math.max(2, Math.round((P.width || 1) * k)), h: Math.max(2, Math.round((P.height || 1) * k)) };
  }
  function lrender(scene, t, r) {
    if (!lwork) { lwork = document.createElement('canvas'); lctx = null; }
    if (lwork.width !== r.w || lwork.height !== r.h) { lwork.width = r.w; lwork.height = r.h; }
    if (!lctx) lctx = lwork.getContext('2d', { willReadFrequently: true });
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, r.w, r.h);
    const g0 = FM._mfGhost;
    FM._mfGhost = 1;
    try { FM.renderScene(lctx, scene, t); } finally { FM._mfGhost = g0; }
  }
  function lsnap(r) {   // one cacheable tile-shaped frame: mat + the letterboxed project frame
    const c = document.createElement('canvas'); c.width = TW; c.height = TH;
    const g = c.getContext('2d');
    g.fillStyle = MAT; g.fillRect(0, 0, TW, TH);
    g.drawImage(lwork, Math.round((TW - r.w) / 2), Math.round((TH - r.h) / 2));
    return c;
  }

  // The target and everything parented under it. Used to take the layer OUT of the scene: hiding a
  // group clone would not hide its members, because isLayerVisibleAt resolves group ancestors
  // through the LIVE FM.scene, not through the list it was handed.
  function descendants(id) {
    const out = {}; out[id] = 1;
    for (let pass = 0, grew = true; grew && pass < 32; pass++) {
      grew = false;
      FM.scene.layers.forEach(function (l) { if (l.parent && out[l.parent] && !out[l.id]) { out[l.id] = 1; grew = true; } });
    }
    return out;
  }
  // The live scene with ONE layer replaced by a clone whose effect stack has `inst` appended.
  // The clone comes from JSON so nothing mutable is shared with the real document — the compositor
  // stashes caches on layer objects (_wrapCache) and on effect instances, and a preview must never
  // be able to write into the thing being previewed. jsonReplacer drops those '_' keys on the way.
  function sceneWith(target, inst) {
    const doc = JSON.parse(JSON.stringify(target, FM.jsonReplacer));
    doc.effects = (doc.effects || []).concat(inst ? [inst] : []);
    return { project: FM.scene.project, layers: FM.scene.layers.map(function (l) { return l.id === target.id ? doc : l; }) };
  }
  /* A scene in which the target layer has been put through whatever APPLYING a preset does. The
   * caller hands in the mutation rather than a description of it, so the tile is rendered by the same
   * code the Apply button runs — which is the only way a "what will this look like" preview can be
   * trusted not to drift from what you actually get. The clone is what gets mutated; the rest of the
   * scene is the live objects, because previewing in context is the point. */
  function sceneApplied(target, applyFn) {
    const doc = JSON.parse(JSON.stringify(target, FM.jsonReplacer));
    try { applyFn(doc); } catch (e) { return null; }
    return { project: FM.scene.project, layers: FM.scene.layers.map(function (l) { return l.id === target.id ? doc : l; }) };
  }
  function sceneWithout(target) {
    const drop = descendants(target.id);
    return { project: FM.scene.project, layers: FM.scene.layers.filter(function (l) { return !drop[l.id]; }) };
  }

  /* WHEN the strip is rendered. The anchor is addEffect's own rule verbatim (fx-browser.js) — the
   * preview has to be of the effect you are about to get, and that one lands at the playhead when
   * the playhead is inside the clip. The window is then clamped to the clip: past its end the layer
   * stops existing and the strip would fade to an empty frame, which reads as a broken tile. */
  function windowFor(layer, preset) {
    const st = layer.start || 0, du = Math.max(0, layer.duration || 0), end = st + du;
    const ph = (typeof FM.time === 'number') ? FM.time : st;
    const anchor = (ph >= st && ph < end - 0.01) ? ph : st;
    const span = Math.min(3, Math.max(0.9, (preset && preset.dur) || 0));
    const t1 = Math.min(anchor + span, Math.max(anchor, end - 0.001));
    return { t0: anchor, t1: t1, anchor: anchor, n: (t1 - anchor < 0.15) ? 1 : FRAMES };
  }

  /* WHEN AN EFFECT SHOWS MOST, inside a tile's window. A hit does nothing at its first instant (#1263), and that instant was the first frame of every strip: on a phone too slow for more
     than one frame Earthquake's and Rumble Build's tiles were his clip, untouched. So a strip draws this moment first (the still shown while the rest is drawn, too) and the others round it. */
  function showsAt(inst, w) {
    const keyed = Object.values((inst && inst.params) || {}).filter(function (p) { return p && Array.isArray(p.kf) && p.kf.length && p.kf.every(function (k) { return typeof k.v === 'number'; }); });
    let best = w.t0, top = 0;
    if (!keyed.length) return best;
    const most = keyed.map(function (p) { return Math.max.apply(null, p.kf.map(function (k) { return Math.abs(k.v); })) || 1; });
    const times = [w.t0, w.t1];
    keyed.forEach(function (p) { p.kf.forEach(function (k) { if (k.t > w.t0 && k.t < w.t1) times.push(k.t); }); });
    times.sort(function (a, b) { return a - b; }).forEach(function (t) {
      const v = keyed.reduce(function (s, p, i) { return s + Math.abs(FM.evalProp(p, t)) / most[i]; }, 0);
      if (v > top + 1e-6) { top = v; best = t; }
    });
    return best;
  }

  /* One signature over everything a layer preview READS. Content-based on purpose: undo/redo
   * rebuilds layer objects with the SAME ids, so object identity — or a _rev counter on the layer —
   * hands back the pre-undo picture, which is the exact "stale preview of something else" defect
   * this feature would otherwise introduce. Media is in here too: swapping a file, or a photo that
   * has only just decoded, changes the picture without changing one byte of the document.
   * Memoised for the current task only. A sheet builds all of its rows synchronously, so this is ONE
   * hash per sheet open; the next open re-reads the scene rather than trusting a stamp. */
  let _rev = null;
  function sceneRev() {
    if (_rev != null) return _rev;
    const P = FM.scene.project;
    let s = P.width + 'x' + P.height + ':' + (P.background || '-') + ':' + (P.fps || 0) + ':' + Math.round((FM.time || 0) * 30);
    /* bughunt3 #1: the layers as DRAWN (jsonReplacerLive), so a thumbnail drawn while an export holds a solo is not reused after it. */
    s += JSON.stringify(FM.scene.layers, FM.jsonReplacerLive || FM.jsonReplacer);
    FM.scene.layers.forEach(function (l) {
      const m = FM.media && FM.media.get(l.id);
      if (!m) return;
      const el = m.el || {};
      s += '|' + l.id + ':' + (m.kind || '') + ':' + (el.readyState || 0) + ':' +
           (el.naturalWidth || el.videoWidth || 0) + ':' + Math.round((el.currentTime || 0) * 1000);
    });
    _rev = strHash(s);
    Promise.resolve().then(function () { _rev = null; });
    return _rev;
  }

  /* Can this layer be previewed at all? Type first (a null/camera has no pixels, and an effect that
   * cannot apply renders the layer untouched), then MEASURED: render the frame with the layer in it
   * and again with it and its descendants taken out, and compare. Measurement rather than type is
   * what catches an empty group, a layer at opacity 0, one scrolled off-frame, one hidden behind
   * another, and a video whose first frame has not decoded — every one of which otherwise renders a
   * column of identical dark rectangles. All four channels are compared, never alpha alone: the
   * project background paints alpha 255 everywhere, so an alpha test says "identical" for all of
   * them. Memoised per layer+scene signature, so a sheet pays for it once. */
  const contribCk = new Map();
  function contributes(layer) {
    const r = rasterFor(FM.scene.project), w = windowFor(layer, null);
    lrender(sceneWith(layer, null), w.anchor, r);
    const on = lctx.getImageData(0, 0, r.w, r.h).data;
    lrender(sceneWithout(layer), w.anchor, r);
    const off = lctx.getImageData(0, 0, r.w, r.h).data;
    for (let i = 0; i < on.length; i++) if (Math.abs(on[i] - off[i]) > 2) return true;
    return false;
  }
  /* DOES THIS ONE EFFECT CHANGE ANYTHING, ON THIS LAYER, AT ITS OWN SETTINGS? (queue 477, v11.81)
   * Ezra reported effects "doing nothing" three times (#460). All 43 Colouring effects work; what he
   * could not know is that his SUBJECT could not show some of them — Channel Remap swaps red and blue,
   * and in his magenta both are 204. Correct behaviour, identical to a broken button.
   *
   * WHY FULL PROJECT RESOLUTION, WHICH LOOKS WASTEFUL AND IS NOT NEGOTIABLE. v11.79 did this at the tile
   * raster and was WITHDRAWN. Enabling an effect routes the layer through an offscreen plate, and at any
   * reduced size the layer's boundary lands on a fraction of a pixel, so the plate path and the direct
   * path disagree on the boundary rows. Measured at 74x132: **50 px of noise** — against **vignette at
   * 115** and **longshadow / radialshadow / dropshadow at exactly 50**. No threshold separates those.
   * At full resolution the boundary falls on integers and the measured noise is **exactly zero**, so the
   * comparison can be plain equality with no fudge factor at all.
   *
   * THE TIME BUDGET is what makes that affordable. Two full-resolution renders of a cheap effect is a few
   * ms; of the dearest it is a third of a second, and he has complained about lag for weeks. So the first
   * render is TIMED, and if it alone blows the budget the check is abandoned and reports "unknown"
   * (null) rather than freezing the panel. A hint that is absent on the heaviest effects is a fair price;
   * a stutter is not. */
  const NOOP_BUDGET_MS = 45;
  let noopCv = null, noopCx = null;
  function sceneWithFxOff(target, idx) {
    const doc = JSON.parse(JSON.stringify(target, FM.jsonReplacer));
    if (doc.effects && doc.effects[idx]) doc.effects[idx].enabled = false;
    return { project: FM.scene.project, layers: FM.scene.layers.map(function (l) { return l.id === target.id ? doc : l; }) };
  }
  function sceneAsIs(target) {
    const doc = JSON.parse(JSON.stringify(target, FM.jsonReplacer));
    return { project: FM.scene.project, layers: FM.scene.layers.map(function (l) { return l.id === target.id ? doc : l; }) };
  }
  /* null = could not tell (too slow, or it threw). true/false = measured. The caller must treat null as
     "say nothing", never as "it works" — an absent answer is not a negative one. */
  /* THE PROBE RENDERS UNDER FM._mfGhost (queue 759) SO A TEMPORAL EFFECT DOES NOT ADVANCE ITS HISTORY — and these four
     kernels answer that flag by passing the picture straight through. "Effect on" then equals "effect off" byte for byte
     and the probe would call them dead on every layer (queue 794, found by the #778 audit of v15.54). A probe that cannot
     see an effect says nothing about it. */
  // …and Datamosh Bloom (#966 B17), the fifth kernel with history, answers the flag the same way
  // …and Deflicker (#966 B53), a PIXEL_FX kernel with history, which answers the same flag the same way
  const GHOST_GATED = { temporaldenoise: 1, timewarp: 1, framestutter: 1, motionflow: 1, moshbloom: 1, deflicker: 1 };
  /* ═══ ACROSS THE CLIP, NOT AT ONE INSTANT (queue 690, sixth hunt, 26 Sep) ═══════════════════════════════════════
   * This measured ONE frame — the one under the playhead — and the playhead sits on a layer's FIRST frame whenever he
   * adds an effect to a layer he has just made (new layers start at FM.time). Every effect that works by moving over
   * time is exactly at rest there: Spin, Swing, Pulse, Drift, Blink, Breathe, Glow Scan, Particles all measured "on ==
   * off" at the start of a box, so a Spin he had just added said "This is on, but it changes nothing" while the box
   * visibly turned a second later — the complaint #460/#477 exist to answer, made by the answer.
   * So "changes nothing" now has to hold at SEVERAL moments of the clip: the playhead (when it is inside the clip — a
   * layer the playhead is not on is not drawn at all, so that frame alone would call every effect dead), then points
   * spread through the clip. The spread is a golden-ratio sequence, not an even grid, because an even grid can land on
   * the same phase of a periodic effect every time (a 1 Hz Blink sampled once a second is always on or always off) —
   * this one never repeats a phase, and it avoids whole seconds, where a Pulse or a Swing on a default-length clip is
   * back at rest. Measured on his case, a 360 px box on a 1080x1920 canvas with the playhead on its first frame, clips
   * of 1 to 10 s (56 cases): Spin, Swing, Pulse, Drift, Breathe and Particles are found working at the second moment
   * every time; Blink and Glow Scan, which act only part of the time, always within the eight (worst: Blink on a 5 s
   * clip, at the seventh).
   * A working effect stops the walk the moment it shows — the first or second moment for nearly all of them — so it
   * costs about what it always did. Only a truly dead one pays for every moment (eight pairs of full-resolution
   * renders, measured 208 ms in one go on a 1080x1920 project), which is why the inspector asks for them one per timer
   * slice (scheduleNoopCheck) and never all at once on the main thread. */
  const NOOP_SPREAD = [0.618, 0.236, 0.854, 0.472, 0.09, 0.708, 0.326];   // frac(k·0.618…), k = 1..7: clip coverage without a fixed stride
  function noopTimes(layer) {
    const s = +layer.start || 0, d = +layer.duration;
    const now = FM.time;
    const out = [];
    const inClip = t => typeof t === 'number' && isFinite(t) && t >= s && t < s + d;   // FM.layerLocalTime's half-open window
    if (inClip(now)) out.push(now);
    if (isFinite(d) && d > 0) NOOP_SPREAD.forEach(f => { const t = s + d * f; if (inClip(t) && out.indexOf(t) < 0) out.push(t); });
    // …and the moments an effect that rests says it is busy (a Glow Scan that waits, or sweeps Once — #482 polish 6.7)
    if (FM.fxNoopMoments) { try { FM.fxNoopMoments(layer).forEach(t => { if (inClip(t) && out.indexOf(t) < 0) out.push(t); }); } catch (e) {} }
    if (!out.length) out.push(typeof now === 'number' && isFinite(now) ? now : s);   // a clip with no length: the old single frame
    return out;
  }
  /* One instant. true = on and off are the same frame, false = they differ, null = could not tell (too slow, or threw). */
  function noopAt(layer, idx, t) {
    const P = FM.scene.project;
    const w = Math.max(2, P.width | 0), h = Math.max(2, P.height | 0);
    try {
      if (!noopCv) { noopCv = document.createElement('canvas'); noopCx = null; }
      if (noopCv.width !== w || noopCv.height !== h) { noopCv.width = w; noopCv.height = h; noopCx = null; }
      if (!noopCx) noopCx = noopCv.getContext('2d', { willReadFrequently: true });
      const t0 = performance.now();
      const g0 = FM._mfGhost; FM._mfGhost = 1;   // queue 759: a probe render is a preview render — the same flag lrender sets, so temporal effects do not advance their history
      let on, off;
      try {
        noopCx.setTransform(1, 0, 0, 1, 0, 0); noopCx.clearRect(0, 0, w, h);
        FM.renderScene(noopCx, sceneAsIs(layer), t);
        if (performance.now() - t0 > NOOP_BUDGET_MS) return null;   // too dear to ask — stay quiet
        on = noopCx.getImageData(0, 0, w, h).data;
        noopCx.setTransform(1, 0, 0, 1, 0, 0); noopCx.clearRect(0, 0, w, h);
        FM.renderScene(noopCx, sceneWithFxOff(layer, idx), t);
        off = noopCx.getImageData(0, 0, w, h).data;
      } finally { FM._mfGhost = g0; }
      /* Four bytes at a time: equal words are equal bytes, so this is the same plain equality in a quarter of the
         steps — measured 12–20 ms down to 2–5 ms on a 1080x1920 frame, which pays for the extra samples above. */
      const a = new Uint32Array(on.buffer, on.byteOffset, on.length >> 2), b = new Uint32Array(off.buffer, off.byteOffset, off.length >> 2);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      for (let i = a.length << 2; i < on.length; i++) if (on[i] !== off[i]) return false;
      return true;
    } catch (e) { return null; }
  }
  /* `t` given: that one instant (the inspector's slices). `t` omitted: every moment noopTimes names, stopping at the
     first one where the effect shows — the whole verdict in one call, for anything that is not on the panel's clock. */
  function effectDoesNothing(layer, idx, t) {
    if (!layer || !FM.scene || !FM.renderScene) return null;
    const fx = layer.effects && layer.effects[idx];
    if (!fx || fx.enabled === false) return null;   // switched off is doing nothing ON PURPOSE
    if (GHOST_GATED[fx.type]) return null;          // queue 794: the ghost render is a passthrough for these — no verdict possible
    if (typeof t === 'number') return noopAt(layer, idx, t);
    const times = noopTimes(layer);
    for (let k = 0; k < times.length; k++) {
      const v = noopAt(layer, idx, times[k]);
      if (v !== true) return v;                     // it shows here (false), or this moment could not be told (null — say nothing)
    }
    return true;
  }

  function canPreview(layer, fxType) {
    if (!layer || !FM.scene || !FM.renderScene) return false;
    if (fxType && FM.fxRegistry.supportsLayer && !FM.fxRegistry.supportsLayer(fxType, layer)) return false;
    const key = layer.id + '#' + sceneRev();
    if (contribCk.has(key)) return contribCk.get(key);
    let ok = false;
    try { ok = contributes(layer); } catch (e) { ok = false; }
    if (contribCk.size > 32) contribCk.clear();
    contribCk.set(key, ok);
    return ok;
  }

  // What this row shows when the layer cannot be previewed (or its render threw): today's sample
  // tile, unchanged — the Default row keeps its demo OVERRIDES, a preset keeps its scaled sample.
  function syntheticFor(m) {
    if (m.filter) return cache.get('f:' + m.filter) || generateFilter(m.filter);   // #482 15.4: a filter's own stock tile
    return m.preset ? (cache.get('p:' + m.preset.id) || generatePreset(m.preset))
                    : (cache.get(m.fx) || generate(m.fx));
  }
  /* ═══ A FILTER TILE ON HIS OWN CLIP (#482 15.4) ═════════════════════════════════════════════════════════════════════
   * The Filters tab shows every look on a stock photograph. With "On my clip" on (FM.filtersOnClip — the switch itself is
   * held for his pick of how it looks, #545), a tile is the selected clip at the playhead with that filter added the way Add
   * adds it (FM.filters.makeInstance, fitted to the clip) — the same layer-preview machinery the effect presets use: one
   * rAF slice at a time through the generation queue, cached under the filter, the clip and sceneRev (the scene's content
   * and the playhead's frame — the time bucket), byte-capped with the other layer previews. A shape or a text clip keeps the
   * stock photograph (a flat colour or a word shows a look badly), and so does a clip the filter cannot apply to or that has
   * nothing on screen at the playhead. null = use the stock tile. */
  function filterLayerMeta(id, layer) {
    if (!id || !layer || layer.type === 'shape' || layer.type === 'text') return null;
    if (!FM.filters || !FM.filters.makeInstance || !FM.fxRegistry.fitToLayer) return null;
    const probe = FM.filters.makeInstance(id, layer.start || 0);
    if (!probe || !FM.fxRegistry.fitToLayer(probe, layer)) return null;
    if (!canPreview(layer, null)) return null;
    // on the clip's own clock, as the Filters tab's preview and Add land it (#1210)
    return { layerId: layer.id, rev: sceneRev(), filter: id, still: true, fx: null,
      apply: function (doc) { const b = FM.filters.makeInstance(id, doc.start || 0), f = b && FM.fxRegistry.fitToLayer(b, doc); if (!f) throw new Error('the filter no longer fits'); doc.effects = (doc.effects || []).concat([f]); } };
  }

  /* One SLICE of a layer strip. Cheap presets finish in a single rAF (a 10-frame shake strip on a
   * 1080x1920 layer measured 3.8ms); the dear ones do not, and cannot be made to: nine kernels in
   * compositor.js allocate and loop at P.width x P.height whatever the target size, so RGB Split
   * measured 8.4ms PER FRAME at 1080p and 43ms at 4K — one frame of it already overruns a 16ms
   * slice on its own. So the budget is per rAF and the strip resumes where it left off, which is
   * the difference between a tile that streams in and a panel that freezes for half a second. */
  const jobs = new Map();
  function layerStep(key, m) {
    let j = jobs.get(key);
    if (!j) {
      const layer = FM.scene.layers.find(function (l) { return l.id === m.layerId; });
      if (!layer) return syntheticFor(m);
      const w0 = windowFor(layer, m.preset);
      // a filter tile on his clip is ONE still at the playhead, like the stock filter tile (#482 15.4) — never a strip
      const w = m.still ? { t0: w0.anchor, t1: w0.anchor, anchor: w0.anchor, n: 1 } : w0;
      let scn = null, peak = w.t0;
      if (m.apply) {
        scn = sceneApplied(layer, m.apply);
        if (!scn) return syntheticFor(m);
      } else {
        let inst = null;
        try {
          inst = m.preset ? (FM.effectPresets ? FM.effectPresets.makeInstance(m.preset, w.anchor) : null)
                          : FM.fxRegistry.makeInstance(m.fx);
        } catch (e) { inst = null; }
        if (!inst) return syntheticFor(m);
        scn = sceneWith(layer, inst);
        if (m.preset) peak = showsAt(inst, w);
      }
      j = { scene: scn, w: w, r: rasterFor(FM.scene.project), frames: [], i: 0, shown: 0, peak: peak, p: 0 };
      jobs.set(key, j);
    }
    const t0 = now();
    do {
      const at = now();
      try {
        /* the first frame drawn is the strongest one (showsAt), slot p of the strip once its length is known; the others fill the slots round it */
        const t = j.i ? j.w.t0 + ((j.i <= j.p ? j.i - 1 : j.i) / j.w.n) * (j.w.t1 - j.w.t0) : j.peak;
        lrender(j.scene, t, j.r);
        const shot = lsnap(j.r); shot._at = t; j.frames.push(shot);
        /* ADAPTIVE STRIP LENGTH, decided by the first frame's measured cost. The nine kernels above
         * cannot be sliced any finer than one frame, and at 3840x2160 one RGB Split frame measured
         * 86ms — a ten-frame strip is ten dropped frames in a row, which is the panel stuttering
         * rather than a tile animating. So a dear effect gets a SHORTER strip, and a very dear one
         * gets a single frame: a still of your own layer beats a stutter, and it still beats the
         * stock ball it replaces. Cheap effects (the overwhelming majority — a shake strip on a 4K
         * 12-layer scene measured 2.2ms/frame) are untouched. */
        if (j.i === 0) {
          const c = now() - at; j.w.n = (c <= 4) ? j.w.n : (c <= 20 ? Math.min(j.w.n, 4) : 1);
          j.p = Math.min(j.w.n - 1, Math.round((j.peak - j.w.t0) / Math.max(1e-6, j.w.t1 - j.w.t0) * j.w.n));
        }
      } catch (e) {
        // A broken effect must never break the sheet — same contract as generate() above.
        jobs.delete(key);
        if (!warned[key]) { warned[key] = 1; console.warn('fx-thumbs: layer preview failed for "' + key + '"', e); }
        return syntheticFor(m);
      }
      j.i++;
    } while (j.i < j.w.n && now() - t0 < sliceMs());
    if (j.i < j.w.n) return null;   // not done — pump() keeps it at the head of the queue
    jobs.delete(key);
    if (j.p) j.frames.splice(j.p, 0, j.frames.shift());
    return j.frames.length > 1 ? { kind: 'anim', frames: j.frames } : { kind: 'static', frame: j.frames[0] };
  }

  /* Eviction, which this cache has never had. A sample tile is keyed by effect type and there are
   * 195 of those; a layer preview is keyed by preset AND layer AND scene signature, so every edit
   * and every layer you look at mints a new one. One 10-frame strip is 10 x 152 x 116 x 4 = 705KB,
   * so an unbounded cache is a phone's memory in an afternoon. Byte-capped LRU over the LAYER
   * entries only: the sample tiles keep the documented session-long behaviour. */
  const layerKeys = [];
  let layerBytes = 0;
  const LAYER_CACHE_MAX = 10 * 1024 * 1024;
  function bytesOf(e) {
    const f = e.kind === 'anim' ? e.frames[0] : e.frame;
    return (e.kind === 'anim' ? e.frames.length : 1) * (f ? f.width * f.height * 4 : 0);
  }
  function remember(key, entry) {
    const i = layerKeys.indexOf(key);
    if (i >= 0) layerKeys.splice(i, 1); else layerBytes += bytesOf(entry);
    layerKeys.push(key);
    while (layerBytes > LAYER_CACHE_MAX && layerKeys.length > 1) {
      const old = layerKeys.shift();
      const e = cache.get(old);
      if (e) layerBytes -= bytesOf(e);
      cache.delete(old); meta.delete(old);
    }
  }
  function touch(key) { const i = layerKeys.indexOf(key); if (i >= 0) { layerKeys.splice(i, 1); layerKeys.push(key); } }

  // ---- shared animation ticker (one interval repaints every live animated tile) ----
  const live = new Map();     // canvasEl -> frames[] (dropped once the canvas leaves the DOM)
  let ticker = 0, frameIdx = 0;
  function tick() {
    frameIdx++;
    live.forEach(function (frames, cv) {
      if (!cv.isConnected) { live.delete(cv); return; }
      cv.getContext('2d').drawImage(frames[frameIdx % frames.length], 0, 0);
    });
    if (!live.size) { clearInterval(ticker); ticker = 0; }
  }
  function paint(cv, entry) {
    if (cv._fxPic) return;   // #1253: this tile shows its drawn picture now; a live frame landing late must not cover it
    cv._fltBox = entry.box || null;
    /* Entries no longer all have one shape: a sample tile is a 192² square, a layer preview is the
     * .fxp-thumb box at the project's aspect. Sizing the canvas FROM THE ENTRY is what stops a
     * fallback tile being blitted 1:1 into the corner of a canvas that was sized for the other one. */
    const f0 = (entry.kind === 'anim') ? entry.frames[0] : entry.frame;
    if (f0 && (cv.width !== f0.width || cv.height !== f0.height)) { cv.width = f0.width; cv.height = f0.height; }
    if (entry.kind === 'anim') {
      live.set(cv, entry.frames);
      cv.getContext('2d').drawImage(entry.frames[frameIdx % entry.frames.length], 0, 0);
      if (!ticker) ticker = setInterval(tick, TICK_MS);
    } else {
      live.delete(cv);   // a recycled tile may previously have shown an animated type
      cv.getContext('2d').drawImage(entry.frame, 0, 0);
    }
    cv.classList.add('ready');
  }

  // ---- generation queue: at most ONE effect per rAF slice (a full strip counts as one), so
  // ~20 visible tiles stream in without ever janking the browser UI ----
  const pendingQ = new Map();   // cacheKey -> [canvasEl,…] waiting (dedup: many tiles, one generation)
  /* What each key needs in order to be (re)generated: { preset } for a sample preset tile, plus
   * { layerId, rev, fx } for a layer preview. It used to be a preset-only map that was DELETED the
   * moment the tile was generated, and that is a bug with pixels: when the fx-art photographs land,
   * photosChanged() clears the cache and re-mounts every live tile — with no preset to re-mount
   * WITH. generate() then looked 'p:s-beatslam' up in the effect registry, threw, and cached the
   * generic fallback ball under the preset's key for the rest of the session. Measured on the build
   * before this one: open the first preset sheet within ~1s of the browser opening and every tile
   * mounted in that window is the same grey ball, permanently. The recipe outlives the entry. */
  const meta = new Map();
  let queue = [], raf = 0;
  /* A LOOK'S PICTURE NEVER STANDS IN A FINGER'S WAY (#1406). It is the dearest single thing in this queue now that it is drawn at the size it is shown: 60 to 100 ms on a phone four
   * times slower than this laptop, and 78 of them, one a frame, held the Filters page at a dozen frames a second for nine seconds. Ezra, the same night: an effect "should never
   * completely lag out a thing". So of the looks that wait the nearest to the screen is next, and one he cannot see yet waits as long as the one before it took, so whatever else
   * moves has every second frame. While the page they stand on is scrolled, and for a breath after a touch, only what is on the screen is drawn; and where one picture costs more
   * than two frames (a slow phone) none is, so the list moves with the finger and the pictures come when it rests.
   * A tile that is not laid out (the sections while a search shows its matches) waits until it is, and fltEye wakes the queue then: it was drawn at once, one a frame, for nobody. */
  let fltMoved = -1e9, fltCost = 0, fltDone = 0, fltNap = 0, fltSay = null, fltBytes = 0, fltMax = 24 * 1024 * 1024;
  const isLook = function (key) { const m = meta.get(key); return !!m && !m.layerId && !!(m.filter || m.stack); };
  function fltTurn() {   // which look is drawn now: its place in the queue, or -1, and then a timer comes back for it
    const cost = fltSay == null ? fltCost : fltSay, moves = 160 - (now() - fltMoved), rest = Math.min(120, cost) - (now() - fltDone); let at = -1, best = Infinity;
    if (moves <= 1 || cost < 34) {   // 1, not 0: the nap below may end a hair early, and the first look in line was drawn then, laid out or not
      const W = window.innerWidth, H = window.innerHeight;
      for (let i = 0; i < queue.length && best > 0; i++) if (isLook(queue[i])) (pendingQ.get(queue[i]) || []).forEach(function (cv) {
        const r = cv.isConnected ? cv.getBoundingClientRect() : null, d = r && r.width > 0 ? Math.max(0, r.top - H, -r.bottom, r.left - W, -r.right) : Infinity;   // sideways too: with the look off, and in Simple, the looks lie in a row
        if (d < best) { best = d; at = i; }
      });
      if (at < 0 && fltEye && document.documentElement.getBoundingClientRect().width > 0) return -1;   // none of them is laid out
    }
    const wait = moves > 0 ? (best > 0 ? moves : rest) : best > 0 && best < Infinity ? rest : 0;
    if (wait > 1) { if (!fltNap) fltNap = setTimeout(function () { fltNap = 0; schedule(); }, wait); return -1; }
    return at < 0 ? queue.findIndex(function (k) { return isLook(k) && onPage(k); }) : at;
  }
  /* NOBODY CAN SEE THIS TILE (queue 712). Back only removes the category view; the 41 keys it queued kept rendering one per frame into canvases that had left the page. A key whose waiters are all off
     the page is passed over where it stands, and when nothing in the queue is on the page the ticker RESTS: mountKey's schedule() wakes it the moment a tile is mounted again. Passed over, not dropped:
     a tile mounted a moment before its section is inserted (remountLive's race) must still get painted. (Each of them went to the back of the queue, a frame apiece: coming from Filters to the effects
     that was seventy-eight frames before the first effect's picture. One that has been gone for five seconds is dropped: it held its whole old page in memory.) */
  function onPage(key) { const ws = pendingQ.get(key) || []; return !ws.length || ws.some(function (cv) { return cv.isConnected; }); }
  function turn() {   // whose picture is drawn now: the first in line that somebody can see. A look that has to wait lets the others by
    let first = -1, other = -1, young = false; const t = now();
    for (let i = 0; i < queue.length; i++) {
      const key = queue[i];
      if (!onPage(key)) {
        const age = Math.min.apply(null, pendingQ.get(key).map(function (cv) { return t - (cv._fxAt || t); }));
        if (age > 5000) { pendingQ.delete(key); jobs.delete(key); queue.splice(i--, 1); } else if (age < 500) young = true;   // young: its section may be put in a frame from now
        continue;
      }
      if (first < 0) first = i;
      if (!isLook(key)) { other = i; break; }
    }
    if (first < 0) { if (young) schedule(); return -1; }
    if (first === other) return first;
    const at = fltTurn(); return at < 0 ? other : at;
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('scroll', function (e) { const t = e.target; if (queue.length && t && t.contains && queue.some(function (k) { return isLook(k) && (pendingQ.get(k) || []).some(function (cv) { return t.contains(cv); }); })) fltMoved = now(); }, { capture: true, passive: true });
    document.addEventListener('pointerdown', function () { if (queue.some(isLook)) fltMoved = now(); }, { capture: true, passive: true });
  }
  function schedule() { if (!raf && queue.length) raf = requestAnimationFrame(pump); }
  function pump() {
    raf = 0;
    const next = turn(); if (next < 0) return;
    if (next) queue.unshift(queue.splice(next, 1)[0]);
    const key = queue[0];
    if (key != null) {
      const m = meta.get(key);
      let entry = cache.get(key);
      const began = now();
      artFellBack = false;
      if (!entry) entry = (m && m.layerId) ? layerStep(key, m)
                        : (m && m.filter) ? generateFilter(m.filter, pendingQ.get(key))
                        : (m && m.stack) ? generateStack(key, m)
                        : (m && m.preset) ? generatePreset(m.preset)
                        : stockStep(key);   // queue 712: sliced, like layerStep — generate() is the one-call form
      /* A frame rendered while a photograph was still decoding is provisional — see photoArt. It is
         still PAINTED, so a tile is never blank; it is simply not remembered, and the next mount builds
         the real one. */
      const provisional = artFellBack;
      if (isLook(key)) { fltDone = now(); fltCost = fltCost ? (2 * fltCost + fltDone - began) / 3 : fltDone - began; }
      if (entry) {
        queue.shift();
        if (!provisional && fltKeep(key, entry)) cache.set(key, entry);
        if (m && m.layerId) remember(key, entry);
        const ws = pendingQ.get(key) || [];
        pendingQ.delete(key);
        ws.forEach(function (cv) { if (cv._fxType === key) paint(cv, entry); });   // skip tiles re-mounted to another key meanwhile
      } else {
        // A strip too dear to finish in one slice: show its first frame now rather than an empty
        // box, and carry on next rAF. The finished strip replaces it.
        const j = jobs.get(key);
        const first = j && (j.frames[0] || j.still);   // a stock job has its still before its strip (queue 712)
        if (j && first && !j.shown) {
          j.shown = 1;
          (pendingQ.get(key) || []).forEach(function (cv) { if (cv._fxType === key) paint(cv, { kind: 'static', frame: first }); });
        }
      }
    }
    schedule();
  }
  /* ═══ A FILTER'S PICTURE IS DRAWN AT THE SIZE IT IS SHOWN (#1406) ═══════════════════════════════════════════════════════
   * Ezra, 23 Dec: "I think the images just come across as too low quality and it just looks kind of shitty". A filter's tile was
   * drawn on the effects' own scene, 96 units on 192 px, and shown on his phone at 390: stretched to twice its size, and a look's
   * grain, lines, dots, blur and glow, which are lengths of his 1080 project, came out some eleven times too coarse.
   * Now the tile's own box says both: as many pixels as the screen gives that box, and four project units to each of its css
   * pixels, about what a 1080 project has on his canvas, so a look is seen in its tile as it lies on his clip. The photograph
   * fills the box from its middle. Drawn once the tile is on the page (pump), and again when its box is another one (fltFit). */
  const FLT_UNITS = 4, FLT_PHONE = { w: 130, h: 87 };   // FLT_PHONE: his phone's tile, for one that is not laid out
  function fltBox(cvs) {
    let b = null;
    (cvs || []).forEach(function (cv) {
      if (cv.isConnected && cv.clientWidth > 8 && cv.clientHeight > 8 && (!b || cv.clientWidth > b.w)) b = { w: cv.clientWidth, h: cv.clientHeight };
    });
    return b || FLT_PHONE;
  }
  // what a look with no line in FILTER_SUBJECT stands on, one he saved himself: its first ingredient's own photograph or its section's, never a car (queue 371)
  function fltPhoto(type) {
    const reg = FM.fxRegistry.get(type), k = PHOTO_SUBJECT[type] || SECTION_PHOTO[(reg && reg.category) || ''] || 'city';
    return /^(huracan|mclaren|revuelto|tesla)$/.test(k) ? 'city' : k;
  }
  /* HOW MANY ARE KEPT. A look's picture at the size it is shown is about 400 KB, so all of them were 32 MB on his phone and four times that on a large screen, held for as long as the page lives. The first
     24 MB stay, and since the nearest to the screen are drawn first those are the ones he meets when he opens the page; the rest are drawn again when they are wanted. What stands on the page keeps its own. */
  function fltDrop(key) { const e = cache.get(key); if (e && e.box) fltBytes -= bytesOf(e); cache.delete(key); }
  function fltKeep(key, e) { if (!e.box) return true; fltDrop(key); const n = bytesOf(e); if (fltBytes + n > fltMax) return false; fltBytes += n; return true; }
  let fltWork = null, fltCtx = null;
  function fltDraw(key, fx, cvs) {
    const b = fltBox(cvs), k = tileScaleFor(window.devicePixelRatio), w = Math.min(800, Math.round(b.w * k)), h = Math.max(1, Math.round(w * b.h / b.w));
    const W = b.w * FLT_UNITS, H = b.h * FLT_UNITS, S = Math.max(w, h), art = document.createElement('canvas'); art.width = w; art.height = h;
    const g = art.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.translate((w - S) / 2, (h - S) / 2); photoArt(key, paintPhoto)(g, S);
    const id = '_fxfilter_' + key, L = FM.makeLayer('image', { x: W / 2, y: H / 2, start: 0, duration: 2 }); L.id = id; L.effects = fx;
    FM.media.set(id, { kind: 'image', el: art, width: W, height: H, duration: 0 });
    try {
      if (!fltWork) { fltWork = document.createElement('canvas'); fltCtx = fltWork.getContext('2d', { willReadFrequently: true }); }
      fltWork.width = w; fltWork.height = h;   // which clears it
      FM.renderScene(fltCtx, { project: Object.assign({}, PROJ, { width: W, height: H }), layers: [L] }, 0.001);
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(fltWork, 0, 0);
      return { kind: 'static', frame: c, box: b, units: W };
    } finally { FM.media.remove(id); }
  }
  /* A tile of another shape (Simple's square one after Full's), a wider one (the phone turned), or one drawn before it was laid
   * out, shows a picture made for another box: it is drawn anew for its own. One picture serves every tile of its look (a starred
   * filter stands among the favourites and in its section), so all of them on the page wait for the new one. */
  const fltEye = typeof ResizeObserver === 'function' ? new ResizeObserver(function (all) { all.forEach(function (x) { if (x.target.isConnected) fltFit(x.target); else fltEye.unobserve(x.target); }); schedule(); }) : null;
  function fltFit(cv) {
    const key = cv._fxType, m = key && meta.get(key), e = key && cache.get(key), b = cv._fltBox, w = cv.clientWidth, h = cv.clientHeight;   // _fltBox: the box the picture it wears was drawn for
    const off = function (b) { return w > b.w * 1.08 || Math.abs(w / h - b.w / b.h) > 0.06; };
    if (!b || !m || !(m.filter || m.stack) || !cv.isConnected || w < 9 || h < 9) return;
    if (off(b)) {
      if (e && e.box && !off(e.box)) { paint(cv, e); return; }
      fltDrop(key); queueFor(key, cv);
      mounted.forEach(function (r) { const o = r.deref(); if (o && o !== cv && o.isConnected && o._fxType === key) queueFor(key, o); });
    }
  }
  /* A FILTER's tile (queue 220). Cheaper than an effect's in the one way that matters: a filter's
   * settings are already chosen by whoever authored it, so none of the ~60 per-effect demo tweaks
   * apply.
   * STATIC, not animated. Only the grain/noise ingredients in the library vary with time, and paying
   * an animated strip for 16 tiles on a phone buys a shimmer nobody is choosing a look by. */
  function generateFilter(id, cvs) {
    try {
      const box = FM.filters && FM.filters.makeInstance(id);
      if (!box || !box.effects || !box.effects.length) return fallback();
      return fltDraw(FILTER_SUBJECT[id] || fltPhoto(box.effects[0].type), [box], cvs);
    } catch (e) {
      if (!warned['f:' + id]) { warned['f:' + id] = 1; console.warn('fx-thumbs: filter preview failed for "' + id + '"', e); }
      return fallback();
    }
  }

  /* A WHOLE STACK's tile (#1243 S18: one of his saved looks in Simple, which is a filter AND the Adjust box, two boxes a filter's
   * tile cannot hold). The photograph and the rules are a filter's tile's: static, the subject the look's filter demonstrates on
   * (FILTER_SUBJECT, else the leading ingredient's), no demo tuning. `m.stack()` hands back fresh instances for each generation:
   * they are rendered here and never kept. */
  function generateStack(key, m) {
    try {
      const fx = typeof m.stack === 'function' ? m.stack() : null;
      if (!Array.isArray(fx) || !fx.length || !fx[0]) return fallback();
      const lead = (Array.isArray(fx[0].effects) && fx[0].effects[0]) || fx[0];
      const pk = m.subject ? FILTER_SUBJECT[m.subject] : null;
      const scene = sceneFor(lead.type, fx[0], 0, pk ? 'photo:' + pk : null);
      const hero = scene.layers.filter(function (l) { return Array.isArray(l.effects) && l.effects[0] === fx[0]; })[0];
      if (!hero) return fallback();
      hero.effects = fx;
      renderFrame(scene, 0.001);
      return { kind: 'static', frame: snap() };
    } catch (e) {
      if (!warned[key]) { warned[key] = 1; console.warn('fx-thumbs: stack preview failed for "' + key + '"', e); }
      return fallback();
    }
  }

  /* EVERY CANVAS A TILE HAS BEEN PAINTED INTO (queue 359). `remountLive` used to find its tiles with
   * querySelectorAll('canvas.fxb-thumb-cv') — the effects browser's class. The Filters tab is built by
   * the inspector and its tiles wear `flt-thumb-cv`, so the sweep could not see a single one of them:
   * when the photographs finished decoding and every other tile in the app was repainted, the sixteen
   * filter tiles kept the drawn stand-in they had been born with, for the rest of the session. That is
   * precisely what Ezra reported and precisely why it looked like the Filters tab alone had been
   * vandalised — *"Why did you change all the filters images to shit photos"*.
   * Naming the second class would fix today and rot the same way the moment a third surface mounts a
   * tile. So the sweep no longer guesses from markup: a canvas is registered here when it is mounted,
   * and being findable is a consequence of having been painted rather than of wearing the right class.
   *
   * HELD WEAKLY (queue 690, hunt f). This was a Set of the canvases themselves, and the only thing that
   * ever pruned it was remountLive(), which runs when the photographs finish decoding — about once a
   * session. Every other tile ever mounted stayed in it, and a canvas holds its parents: each rebuild of
   * the Filters tab (56 tiles, and the inspector rebuilds its whole panel on every edit) and each open
   * of the effects browser stranded every old tile AND the whole old panel with it. Measured: after six
   * looks and five browses, 384 of the 413 tiles he had seen were still alive after a full garbage
   * collection — 56.6 MB of picture memory and 3,500 page elements — so on his iPhone the app got
   * heavier with every look he tried, until Safari reloaded it and took his unsaved edits with it.
   * Pruning disconnected canvases on each mount would reopen the window remountLive's note describes: a
   * tile mounted from the CACHE while its section is still detached is not in pendingQ, so a sweep would
   * drop it and the photographs landing a moment later would miss it. A WeakRef has no such window —
   * whatever is alive for any other reason (on the page, waiting in pendingQ, in the caller's hands
   * before it appends) stays findable, and a tile nothing else wants is simply collected. The refs of
   * collected tiles are swept out as the set grows, so the set itself stays the size of what is alive. */
  const mounted = new Set();   // WeakRef per canvas (cv._fxRef), never the canvas itself
  let mountedSweepAt = 256;
  function trackMounted(cv) {
    // Where WeakRef is missing (Safari before 14.1) the ref holds strongly — the old behaviour, no worse.
    const ref = cv._fxRef || (cv._fxRef = (typeof WeakRef === 'function') ? new WeakRef(cv) : { deref: function () { return cv; } });
    mounted.add(ref);
    if (mounted.size > mountedSweepAt) {
      mounted.forEach(function (r) { if (!r.deref()) mounted.delete(r); });
      mountedSweepAt = Math.max(256, mounted.size * 2);
    }
  }

  // Shared mount plumbing: size the canvas, paint from cache or join the generation queue.
  function mountKey(cv, key, m) {
    /* #1274: an audio picture's key (a re-mount by remountLive, or picBreak's fallback) goes back to its own mount: there is no
       live render for a sound, and the generation queue would paint the fallback ball over the tile's own drawing */
    if (!m && typeof key === 'string' && key.indexOf('aud:') === 0) { mountAudioPic(cv, key.slice(4)); return; }
    if (!FM.renderScene || !FM.fxRegistry || !FM.makeLayer) {   // compositor/registry not loaded — nothing to render with
      if (!warned._init) { warned._init = 1; console.warn('fx-thumbs: FM.renderScene/fxRegistry missing'); }
      return;
    }
    /* #1253: a stock tile (no recipe: mount(), a layer-less mountLayerFx, a re-mount of either) for an effect with a drawn
       picture shows the picture; the first one asks for the pictures, and until they arrive it is the live tile below. */
    if (cv._fxPic) picUnbind(cv);
    if (!m && pic.enabled) {
      const P = pic.byType.get(key);
      if (P && !P.broken && picMount(cv, key, P)) return;
      /* a failed load (offline, a file missing) is tried again by the next tile mounted a little later — Simple's strips
         never call stopAll, so this is their retry as well as Full's */
      if (FM.fxRegistry.get(key) && (pic.state === 'idle' || (pic.state === 'failed' && now() - pic.failedAt >= PIC_RETRY_MS))) {
        if (pic.state === 'failed') { pic.state = 'idle'; pic.loadP = null; }
        picLoad();
      }
    }
    preloadArt();          // kick every JPEG off on the first tile, not one at a time as tiles build
    ensureSamples();
    const w = (m && m.layerId) ? TW : PX, h = (m && m.layerId) ? TH : PX;
    if (cv.width !== w) cv.width = w;
    if (cv.height !== h) cv.height = h;
    cv._fxType = key;
    trackMounted(cv);       // see remountLive — the re-mount sweep must not depend on a CSS class
    if (m) meta.set(key, m);
    const hit = cache.get(key);
    if (fltEye && m && (m.filter || m.stack) && !m.layerId) fltEye.observe(cv);
    if (hit) { paint(cv, hit); if (m && m.layerId) touch(key); return; }
    queueFor(key, cv);
  }
  function queueFor(key, cv) {
    let ws = pendingQ.get(key);
    if (!ws) { pendingQ.set(key, ws = []); queue.push(key); }
    if (ws.indexOf(cv) < 0) ws.push(cv);
    cv._fxAt = now();
    schedule();
  }
  // A layer preview's key and recipe, or null when this layer cannot honestly be previewed (in which
  // case the caller mounts the sample tile, exactly as before this feature existed).
  function layerMeta(layer, fxType, preset) {
    if (!layer || !canPreview(layer, fxType)) return null;
    return { layerId: layer.id, rev: sceneRev(), preset: preset || null, fx: fxType };
  }

  /* ═══ #1253 · THE DRAWN EFFECT PICTURES ════════════════════════════════════════════════════════════════════════════
   * His words (16 Nov, REQUESTS.md #1253): "why aren't the new icons in yet? … Just add all the effects in now. If there's
   * any I don't like I'll tell you about them."
   * The "icons" are the hand-drawn, animated pictures of tools/design/effect-pictures/ (#1243 FX1). They ship as their own
   * drawing code (plan C's option B, the logger's recommendation for #1253): fx-pics/ holds kit.js and every tiles-*.js
   * byte for byte, and fx-pics/manifest.json lists them in the picture page's order (a later file wins an id). A tile is
   * {id, name, section, still, make(px) → draw(ctx, tSeconds)}, drawn in 0..100 units (HARNESS.md).
   *  · LOADED ON FIRST USE. Nothing is fetched at start-up. The first stock tile an effects menu mounts (Full's browser,
   *    Simple's strip, anything that calls mount) fetches the manifest under its own key, which index.html gives
   *    (<meta name="fm-pics">), then kit.js and the tiles (side by side, run in order), each under its OWN key, the first ten
   *    hex of its sha256, which the manifest gives (#1253 clause 5, tools/fx-pics-stamp.py writes both): a release fetches only
   *    the files it redrew, and sw.js keeps every copy this release's manifest still keys for offline (and drops the rest),
   *    and answers one it cannot fetch with an older copy. Until they arrive, and whenever they cannot (offline before the
   *    first load), every tile is the live render exactly as before, nothing is said, and a tile mounted a couple of seconds
   *    later tries again. A tile file that cannot be had at all leaves only its own effects live.
   *  · BUILT ONLY ON SCREEN. A picture's make() (half a second for the heaviest) runs when a tile showing it comes on screen,
   *    never for the rows below the fold. A picture that hands back draw.step (a staged build, HARNESS.md) is built a slice
   *    per frame; its tiles keep the live frame they show until it is done.
   *  · ONLY STOCK TILES. mount(cv, type), and mountLayerFx without a layer, show the picture for an effect that has one.
   *    Layer previews, presets, filters and applied tiles keep the live render, as does an effect with no picture.
   *  · ONE CLOCK, ONLY WHAT IS ON SCREEN. One requestAnimationFrame loop draws each visible picture once per frame into its
   *    own 192² canvas (the live tiles' raster: SIZE × R) and copies it to every tile showing it. With more than 10 on screen
   *    each one draws every 2nd frame, above 24 every 3rd (the picture page's stride, which he has run on his phone). Off
   *    screen (IntersectionObserver), with the menu closed (stopAll) or the tab hidden, nothing draws, and nothing under an
   *    open category, the favourites or a presets sheet once it has faded in (picCovered, #1253 clause 5), which moves again
   *    once it is shown.
   *  · STILL. Under prefers-reduced-motion, and under _picsStill(true) (the suite's and any screenshot comparison's switch:
   *    the live tiles have none, they run on a wall-clock interval), a picture is drawn once at its `still` and never moves.
   *  · A PICTURE THAT THROWS is not shown: its effect falls back to the live tile and the id is listed in _pics().broken.
   * ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
  /* A picture whose id is not its effect's registry type (HARNESS.md: "Tiles bolts and cube are effect types lightning and cube3d"). */
  const PIC_ALIAS = { bolts: 'lightning', cube: 'cube3d' };
  /* #1274 (1255-PICKS row 174, his 21 Nov words: "audio menus should be the same as visual effects just with the new icons u
     designed"): the 52 AUDIO pictures (fx-pics/tiles-aud-1.js to tiles-aud-3.js, the 36 audio effects and the 16 voices) are drawn by
     this same kit, on this same clock, from this same folder. An audio picture's id is an audio effect's type or a shipped voice's id,
     never a visual effect's (none collide; a visual effect's id stays the visual effect's), so it is kept under a key of its own,
     'aud:' and its id, which no stock tile can reach: an audio tile asks for it by mountAudio (js/audio-fx-browser.js). Null for an
     id that is neither, which stays unmapped as before. */
  function audioPicKey(id) {
    const s = String(id);
    if (FM.fxRegistry && FM.fxRegistry.get(s)) return null;
    const fx = !!(FM.audioFxRegistry && FM.audioFxRegistry.get && FM.audioFxRegistry.get(s));
    const voice = !fx && !/^my-/.test(s) && !!(FM.audioVoices && FM.audioVoices.get && FM.audioVoices.get(s));
    return (fx || voice) ? 'aud:' + s : null;
  }
  /* Pictures that do not ship, and why: the effect keeps its live tile. #1246 clause 2 (a hard gate): "his real number plates
     are blanked in every tile that uses a car photo" — a picture where a plate still reads stays here until it is redrawn. */
  const PIC_HELD = {};
  const PIC_KEEP = 64;   // drawn pictures kept made at once (each holds a 192² canvas plus whatever its make() prepared)
  const PIC_RETRY_MS = 2000;   // a failed load is tried again by a tile mounted at least this long after it failed
  const pic = { state: 'idle', error: '', base: 'fx-pics/', enabled: true, still: false, loadP: null, gen: 0, failedAt: 0,
    byType: new Map(), unmapped: [], held: [], broken: {}, failedFiles: [], made: 0 };
  const picVis = new Set();          // tiles showing a picture that are on screen now
  let picIO = null, picRaf = 0, picT0 = 0, picFrameN = 0, picRot = 0, picMakeQ = [], picMakeRaf = 0, picUse = 0;
  /* What picture work cost per frame (the _picsWork seam): picMakePump and picFrame add their ms under the frame's rAF
     timestamp, so two callbacks in one frame count as one frame. max is the largest frame since the last reset; staged is
     the largest frame of building the pictures that hand back draw.step (make, its steps and its first draw). */
  const picWorkStat = { ts: -1, acc: 0, sacc: 0, max: 0, smax: 0, frames: 0 };
  let picStagedMs = 0;
  function picWork(ts, ms, staged) {
    if (ts === picWorkStat.ts) { picWorkStat.acc += ms; picWorkStat.sacc += staged; }
    else { picWorkStat.ts = ts; picWorkStat.acc = ms; picWorkStat.sacc = staged; picWorkStat.frames++; }
    if (picWorkStat.acc > picWorkStat.max) picWorkStat.max = picWorkStat.acc;
    if (picWorkStat.sacc > picWorkStat.smax) picWorkStat.smax = picWorkStat.sacc;
  }

  function picBuildTag() {
    const m = document.querySelector('meta[name="fm-build"]');
    return (m && String(m.getAttribute('content') || '').trim().replace(/^v/, '')) || '0';
  }
  /* #1253 clause 5: the manifest's own key, the first ten hex of its sha256 written as a thirteen-digit number (the shape of a
     buster's number, so the release tools take a re-stamp for a re-numbering), from index.html's
     <meta name="fm-pics" content="fx-pics/manifest.json?v=KEY"> (tools/fx-pics-stamp.py writes it). Under the build it was one
     address for a whole release, so a stale copy of it, from a CDN or from another window's release, pinned the old keys until
     the next one. A page that gives no key of that shape fetches it under the build, as before. sw.js's clean-up and the stamp
     read the same line, and the suite holds the three to one key. */
  function picManifestKey() {
    const m = document.querySelector('meta[name="fm-pics"]');
    const k = /\?v=(\d{13})$/.exec(m ? String(m.getAttribute('content') || '').trim() : '');
    return k ? k[1] : picBuildTag();
  }
  function picReduced() { try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  function picStill() { return pic.still || picReduced(); }
  function picScript(src) {
    return new Promise(function (ok, bad) {
      const s = document.createElement('script');
      s.async = false; s.src = src;
      s.onload = function () { ok(); };
      s.onerror = function () { bad(new Error('could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  /* Every tile file at once with async=false: the browser fetches them side by side and still RUNS them in the list's order
     (a later file wins an id), firing each one's load before the next one runs. onEach(i, ok) is called in that order. */
  function picScripts(srcs, onEach) {
    return Promise.all(srcs.map(function (src, i) {
      return new Promise(function (ok) {
        const s = document.createElement('script');
        s.async = false; s.src = src;
        s.onload = function () { onEach(i, true); ok(); };
        s.onerror = function () { onEach(i, false); ok(); };
        document.head.appendChild(s);
      });
    }));
  }
  /* kit.js loads his photographs from photos/<key>.jpg beside the picture page. The app's copies are fx-art/<key>.jpg (the
     same eighteen, the URL the live tiles already use, so the browser and sw.js hold one copy). kit.js stays byte-identical
     to its source: its three photo functions are replaced on the loaded kit BEFORE any tile file runs, and every tile reads
     them from window.FXK as it loads. photoCover is kit.js's own, reading this map. */
  function picPatchKit(K) {
    const PH = {};
    K.photo = function (k) { return PH[k]; };
    K.photoCover = function (k, px) {
      const C = document.createElement('canvas'); C.width = C.height = px;
      const x = C.getContext('2d'), im = PH[k];
      if (im) { const s = Math.max(px / im.naturalWidth, px / im.naturalHeight), w = im.naturalWidth * s, h = im.naturalHeight * s; x.drawImage(im, (px - w) / 2, (px - h) / 2, w, h); }
      x.setTransform(px / 100, 0, 0, px / 100, 0, 0);
      return [C, x];
    };
    K._preload = function () {
      return Promise.all((K.PHOTO_KEYS || []).map(function (k) {
        return new Promise(function (res) {
          const im = new Image();
          im.onload = function () { PH[k] = im; res(); };
          im.onerror = function () { res(); };
          im.src = 'fx-art/' + encodeURIComponent(k) + '.jpg?v=2';
        });
      }));
    };
  }
  function picLoad() {
    if (pic.loadP) return pic.loadP;
    const gen = ++pic.gen, base = pic.base, v = encodeURIComponent(picBuildTag());
    pic.state = 'loading'; pic.error = ''; pic.failedFiles = [];
    let tiles = null;
    const fileOf = new Map();
    pic.loadP = fetch(base + 'manifest.json?v=' + encodeURIComponent(picManifestKey()))
      .then(function (r) { if (!r.ok) throw new Error('manifest: HTTP ' + r.status); return r.json(); })
      .then(async function (man) {
        /* only plain tile names: the manifest is read, never trusted to name a path */
        const files = (man && Array.isArray(man.files) ? man.files : []).filter(function (f) { return /^tiles-[a-z0-9-]+\.js$/.test(String(f)); });
        if (!files.length) throw new Error('the manifest names no tile files');
        /* #1253 CLAUSE 5: EACH FILE UNDER ITS OWN KEY. The build as every file's ?v= made each release fetch all ~1.6 MB again,
           redrawn or not (and sw.js dropped every copy an older build had fetched). kit.js and each tile file are fetched under
           the key the manifest gives them, the first ten hex of the file's sha256 (tools/fx-pics-stamp.py writes them, and the
           test '1253 · clause 5 · each effect picture file' fails while one is stale), so a release fetches only what it
           redrew and keeps the rest. Only a key of that shape is used: a file given none keeps the build, as before. */
        const keys = (man && man.v && typeof man.v === 'object') ? man.v : {};
        const key = function (f) { const k = Object.prototype.hasOwnProperty.call(keys, f) ? String(keys[f]) : ''; return /^[0-9a-f]{10}$/.test(k) ? k : v; };
        window.FX_TILES = [];
        await picScript(base + 'kit.js?v=' + key('kit.js'));
        const K = window.FXK;
        if (!K || typeof K.photoCover !== 'function') throw new Error('kit.js did not set up FXK');
        picPatchKit(K);
        let n0 = window.FX_TILES.length;
        await picScripts(files.map(function (f) { return base + f + '?v=' + key(f); }), function (i, ok) {
          if (!ok) { pic.failedFiles.push(files[i]); return; }
          window.FX_TILES.slice(n0).forEach(function (T) { fileOf.set(T, files[i]); });
          n0 = window.FX_TILES.length;
        });
        /* #1253 clause 5 (round 3, 11 Dec): A FILE THAT CANNOT BE HAD NO LONGER FAILS THE SET. It used to, so that a tile a
           later file redrew would never show the drawing he replaced, and offline one missing file then cost every picture
           (0 of 290 shown, with all the others in the cache). sw.js answers a file it cannot fetch with the copy an older
           release fetched (its old drawing) only when that copy was drawn for this same kit.js (round 4: never an older kit.js
           under newer tile files, or the reverse; offline with this release's kit.js not held, it hands this page an older
           manifest whole instead); with none, that file's effects keep their live tiles and every other picture shows, until
           the next launch tries that file again. Its one cost: while a later file is missing, an effect it redrew shows the
           earlier file's drawing (the cube of tiles-g4.js when tiles-h10.js is lost). _pics().failedFiles names them. */
        tiles = window.FX_TILES.slice();
        await K._preload();
      })
      .then(function () {
        if (gen !== pic.gen) return;   // reset while loading: this load is not the current one
        const byId = new Map();   // later files replace earlier tiles with the same id (as the picture page does)
        tiles.forEach(function (T) { if (T && T.id && typeof T.make === 'function') byId.set(String(T.id), T); });
        byId.forEach(function (T, id) {
          if (PIC_HELD[id]) { pic.held.push(id); return; }
          const type = PIC_ALIAS[id] || id;
          const ak = audioPicKey(id);   // #1274: an audio effect's or a voice's picture, under its own key (audioPicKey above)
          if (ak) {
            pic.byType.set(ak, { id: id, type: ak, T: T, file: fileOf.get(T) || '', draw: null, M: null, mctx: null,
              stillT: Number(T.still) || 0, lastT: null, wait: [], queued: false, broken: false, used: 0, building: false, steps: 0 });
            return;
          }
          if (!FM.fxRegistry.get(type)) { pic.unmapped.push(id); return; }
          pic.byType.set(type, { id: id, type: type, T: T, file: fileOf.get(T) || '', draw: null, M: null, mctx: null,
            stillT: Number(T.still) || 0, lastT: null, wait: [], queued: false, broken: false, used: 0, building: false, steps: 0 });
        });
        if (pic.byType.size) { pic.state = 'ready'; picUpgrade(); return; }
        /* none to show (every file missing): a failed load, tried again a little later like any other */
        pic.state = 'failed'; pic.failedAt = now();
        pic.error = pic.failedFiles.length ? 'tile files did not load: ' + pic.failedFiles.join(', ') : 'no picture to show';
      })
      .catch(function (e) {
        if (gen !== pic.gen) return;
        pic.state = 'failed'; pic.failedAt = now(); pic.error = String((e && e.message) || e);   // the live tiles carry on; nothing is said
      });
    return pic.loadP;
  }
  /* The pictures have arrived: every stock tile mounted live meanwhile, still on the page or waiting to be put there,
     becomes its picture (the same weak list remountLive walks). */
  function picUpgrade() {
    if (!pic.enabled) return;   // switched off while the load was in flight: those tiles stay live
    mounted.forEach(function (ref) {
      const cv = ref.deref();
      if (!cv || cv._fxPic) return;
      const k = cv._fxType;
      if (!k || meta.has(k)) return;   // a recipe means a layer, preset, filter or applied tile: those stay live
      const P = pic.byType.get(k);
      if (P && !P.broken) picMount(cv, k, P);
    });
  }
  function picObserve(cv) {
    if (typeof IntersectionObserver !== 'function') { picVis.add(cv); return; }
    if (!picIO) {
      /* a picture is BUILT only once a tile showing it comes on screen (make() can take half a second for a few), and
         this is where that happens — picFrame never runs while the pictures are still */
      const cb = function (es) {
        es.forEach(function (e) {
          const cv = e.target;
          if (!e.isIntersecting) { picVis.delete(cv); return; }
          picVis.add(cv);
          const P = cv._fxPic ? pic.byType.get(cv._fxPic) : null;
          if (P && !P.broken && !picReady(P)) picQueueMake(P, cv);
          /* #1274: held still (reduce motion) no frame loop paints a tile that arrives, and an audio tile has no live frame to show
             meanwhile: one let go while off screen, its picture built since through another tile, is painted here, not left on its glyph */
          if (P && !P.broken && picReady(P) && picStill() && cv._fxPic.indexOf('aud:') === 0) picShow(cv, P);
        });
        picKick();
      };
      /* root: the document, so "on screen" means this page's own viewport (the suite hosts the app in a frame far off the
         top page); where a document root is refused (older Safari), the default root, which is the same thing for the app */
      try { picIO = new IntersectionObserver(cb, { root: document, rootMargin: '120px' }); }
      catch (e) { picIO = new IntersectionObserver(cb, { rootMargin: '120px' }); }
    }
    picIO.observe(cv);
  }
  function picUnbind(cv) {
    cv._fxPic = null;
    picVis.delete(cv);
    if (picIO) picIO.unobserve(cv);
  }
  function picMount(cv, type, P) {
    if (P.broken) return false;
    if (cv.width !== PX) cv.width = PX;
    if (cv.height !== PX) cv.height = PX;
    cv._fxType = type; cv._fxPic = type;
    trackMounted(cv);
    live.delete(cv);   // it may have been a live tile until now
    const ws = pendingQ.get(type);
    if (ws) {
      const i = ws.indexOf(cv); if (i >= 0) ws.splice(i, 1);
      if (!ws.length) { pendingQ.delete(type); const qi = queue.indexOf(type); if (qi >= 0) queue.splice(qi, 1); }
    }
    picObserve(cv);
    P.used = ++picUse;
    if (picReady(P)) picShow(cv, P); else picQueueMake(P, cv);   // picMakePump builds it only once this tile is on screen
    picKick();
    return true;
  }
  /* #1274: an AUDIO tile's picture (audioPicKey above), mounted like a stock tile's. Audio has no live render to fall back on: until
     the pictures arrive, and if they cannot, the canvas is left unpainted (no .ready), so the tile shows what its caller drew under
     it. The first one asks for the pictures, as a stock tile does, and a failed load is tried again by one mounted a little later;
     picUpgrade mounts the waiting ones when the pictures land. True once its picture is mounted or on its way. A picture that
     throws (picBreak re-mounts its tiles through mountKey, which hands them back here) is not shown: its tile is its glyph again. */
  function mountAudioPic(cv, id) {
    if (!cv || !id) return false;
    const key = 'aud:' + id;
    if (cv._fxPic) picUnbind(cv);
    cv._fxType = key;
    trackMounted(cv);
    if (!pic.enabled) return false;
    const P = pic.byType.get(key);
    if (P && P.broken) { cv.classList.remove('ready'); return false; }
    if (P) return picMount(cv, key, P);
    if (pic.state === 'idle' || (pic.state === 'failed' && now() - pic.failedAt >= PIC_RETRY_MS)) {
      if (pic.state === 'failed') { pic.state = 'idle'; pic.loadP = null; }
      picLoad();
    }
    return pic.state !== 'failed' && pic.state !== 'ready';   // 'ready' with no such picture: it has none
  }
  function picCopy(cv, P) {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(P.M, 0, 0, cv.width, cv.height);
    cv.classList.add('ready');
  }
  function picDraw(P, t) {
    try { P.draw(P.mctx, t); P.lastT = t; return true; }
    catch (e) { picBreak(P, e); return false; }
  }
  /* built and drawable: a picture still building (draw.step, below) is treated as one with no draw yet */
  function picReady(P) { return !!P.draw && !P.building; }
  function picShow(cv, P) {
    if (!picReady(P)) return;   // still building: the tile keeps the live frame it shows
    if (picStill() && P.lastT !== P.stillT && !picDraw(P, P.stillT)) return;
    picCopy(cv, P);
  }
  /* STAGED BUILDS (HARNESS.md, 17 Nov). A picture that prepares a lot (Soften Skin, Sharpen, Temporal Denoise, Lens Blur:
     0.3 to 0.6 s on the laptop) hands back draw.step(ms): one more piece of its build, a few ms at a time, true once done
     (step(0) runs exactly one piece). make() itself then costs under a millisecond, and picMakePump runs the rest a slice per
     frame. A draw before the build is done would finish it on the spot, so nothing on the menu's frame path draws a picture
     while it is building; picFinish (for callers that need it NOW, like _picsBench) runs it to the end at once. */
  function picStep(P, ms) {
    P.steps++;
    try { return !!P.draw.step(ms); }
    catch (e) { picBreak(P, e); return false; }
  }
  function picBuilt(P) {
    P.building = false;
    pic.made++;
    picDraw(P, P.stillT);
  }
  function picFinish(P) {
    if (P.building && !P.broken && picStep(P, Infinity)) picBuilt(P);
  }
  function picMake(P) {
    const m0 = now();
    P.staged = false;
    try {
      const M = document.createElement('canvas'); M.width = M.height = PX;
      P.M = M; P.mctx = M.getContext('2d');
      P.draw = P.T.make(PX); P.building = false; P.steps = 0;
      if (typeof P.draw !== 'function') throw new Error('make() returned no draw function');
      P.staged = typeof P.draw.step === 'function';   // its build is counted as staged work (_picsWork) whichever way it runs
      if (P.staged) {
        P.building = true;
        if (!picStep(P, 0)) return;   // more to build (picMakePump carries on with it, a slice per frame), or it threw
      }
      picBuilt(P);
    } catch (e) { picBreak(P, e); }
    finally { if (P.staged) picStagedMs += now() - m0; }
  }
  /* A picture that throws is not shown: its tiles go back to the live render, and it is listed (_pics().broken). */
  function picBreak(P, e) {
    if (P.broken) return;
    P.broken = true;
    if (picReady(P)) pic.made--;
    P.draw = null; P.M = null; P.mctx = null; P.building = false;
    pic.broken[P.id] = String((e && e.message) || e);
    if (!warned['pic:' + P.id]) { warned['pic:' + P.id] = 1; console.warn('fx-thumbs: the picture for "' + P.id + '" failed, showing the live tile', e); }
    mounted.forEach(function (ref) {
      const cv = ref.deref();
      if (cv && cv._fxPic === P.type) { picUnbind(cv); mountKey(cv, P.type, null); }
    });
  }
  function picQueueMake(P, cv) {
    if (P.wait.indexOf(cv) < 0) P.wait.push(cv);
    if (!P.queued) { P.queued = true; picMakeQ.push(P); }
    picMakeAsk();
  }
  /* #1257 REPAIR (24 Nov). v18.51's ship was refused in its first full pass by the 1257 test: "1 of 130 frames ran a build step
     of two pictures or more (softskin+sharpen)"; alone and in slices it passed, and 72 rounds made slow on purpose (CPU throttle,
     busy loops beside the browser and inside the page) never doubled once. A step only runs inside picMakePump, one per call, so
     the builder was handed one frame's time twice: one callback delivered twice, or a later frame carrying the last one's time.
     Both are closed here, each in ONE place:
       · picMakeAsk keeps exactly one frame request out, and a callback that is not that request (a second delivery of it, or one
         a reset or a stop has let go) does nothing: it cannot run the builder a second time in a frame;
       · picStepTs is the frame time that has had its build step; picMakePump, handed that time again, takes none this frame and
         asks for the next one. The 1257 tests place every step by the builder's own calls and the time each was handed (the
         page's clock, document.timeline, read the same as that time in every one of 34,000 builder frames). */
  let picStepTs = null;
  function picMakeAsk() {
    if (picMakeRaf) return;
    const id = requestAnimationFrame(function picMakeFrame(ts) {
      if (picMakeRaf !== id) return;
      picMakeRaf = 0;
      picMakePump(ts);
    });
    picMakeRaf = id;
  }
  /* make() can prepare a lot (a photograph run through a kernel, a sprite sheet), so a menu's worth of them is spread over
     frames on the live tiles' budget rather than built inside one: at least one per frame.
     ONE BUILD STEP A FRAME (#1257, 24 Nov; the loop's finding, not his words: "if two pictures can take a step in the same
     frame, make it one step a frame"). A staged picture's step runs until its slice is spent plus one more piece, so when
     the first picture's step ended early (its build finished, or a fresh make() ran one piece) the next one in the queue
     used to take a step of its own in the same frame: measured at 380 opening the Blur effects, 2 to 3 such frames a run at
     every speed (1x, 2x and 4x throttle). None of those double frames was the worst frame of its run, though: every run's
     worst was ONE picture's step (the slice plus its last piece), so this closes a path to a slow frame, it does not make a
     single step cheaper, and the 67 ms that refused v18.49 was not reproduced. A single step is set by where the pictures'
     own generators yield (fx-pics/tiles-*.js, byte copies of the design folder): at 4x a Sharpen or Lens Blur step reached
     40 to 47 ms. Now the first staged step of a frame ends that frame's building; the rest wait their turn (the queue
     goes round, so each building picture gets its frame in order). His rule for the fix: no retry shortcuts, and the
     test's number is not loosened. */
  function picMakePump(ts) {
    /* this frame has had its one build step (#1257 repair, above): none now, the next frame carries on */
    if (ts === picStepTs) { if (picMakeQ.length) picMakeAsk(); return; }
    const t0 = now(), later = [];
    picStagedMs = 0;
    while (picMakeQ.length) {
      const P = picMakeQ.shift();
      P.queued = false;
      const ws = P.wait; P.wait = [];
      /* scrolled away before its turn: not built now (a half-built one keeps what it has); the observer queues it again
         when it comes back */
      if (!picReady(P) && !ws.some(function (cv) { return cv._fxPic === P.type && picVis.has(cv); })) continue;
      /* this picture takes this frame's one build step (#1257): a build carried on below, or a staged make() (one piece) */
      let stepped = !!P.draw && !!P.building && !P.broken;
      if (!P.draw && !P.broken) { picMake(P); stepped = !!P.staged; }
      else if (P.building && !P.broken) {
        /* what is left of this frame's slice (at least one piece: step(0) runs exactly one) */
        const s0 = now();
        if (picStep(P, Math.max(0, sliceMs() - (now() - t0)))) picBuilt(P);
        picStagedMs += now() - s0;
      }
      if (P.building && !P.broken) {
        /* not built yet: its tiles keep their live frame and wait with it for the next frame */
        ws.forEach(function (cv) { if (P.wait.indexOf(cv) < 0) P.wait.push(cv); });
        if (!P.queued) { P.queued = true; later.push(P); }
      } else ws.forEach(function (cv) { if (cv._fxPic === P.type && picReady(P)) picShow(cv, P); });
      if (stepped) picStepTs = ts;
      if (stepped || now() - t0 >= sliceMs()) break;
    }
    if (later.length) picMakeQ = picMakeQ.concat(later);
    if (picMakeQ.length) picMakeAsk();
    picWork(ts, now() - t0, picStagedMs);
    picTrim();
    picKick();
  }
  /* At most PIC_KEEP pictures stay made: the least recently used one that is not on screen gives its canvas back, and is
     made again if it comes back into view. */
  function picTrim() {
    if (pic.made <= PIC_KEEP) return;
    const onScreen = new Set();
    picVis.forEach(function (cv) { if (cv._fxPic) onScreen.add(cv._fxPic); });
    const old = [];
    pic.byType.forEach(function (P) { if (P.draw && !onScreen.has(P.type) && !P.queued) old.push(P); });
    old.sort(function (a, b) { return a.used - b.used; });
    /* a half-built one off screen may go too (it does not count as made, so dropping it frees memory but not a place) */
    for (let i = 0; i < old.length && pic.made > PIC_KEEP; i++) {
      const P = old[i];
      if (picReady(P)) pic.made--;
      P.draw = null; P.M = null; P.mctx = null; P.lastT = null; P.building = false;
    }
  }
  function picKick() {
    if (picRaf || !picVis.size || picStill() || document.hidden) return;
    picRaf = requestAnimationFrame(picFrame);
  }
  /* #1253 CLAUSE 5: A PICTURE UNDER AN OPEN VIEW IS NOT DRAWN. The effects browsers (js/fx-browser.js, js/audio-fx-browser.js)
     open a category, the favourites and a presets sheet as a .fxb-catview APPENDED to the browser, opaque over everything before
     it: on a computer a panel over the whole list, on the phone's sheet the sheet itself. The observer cannot see that (it says
     what is inside the viewport, not what is on top), so the list's pictures under the view went on moving every frame for
     nobody. A tile is covered when, at some level of its ancestry, its parent ends with such views, one after another, and one
     of them that comes after the branch the tile is in has come in: a view opened over the view it sits in covers it too, and
     the view on top covers nothing. COME IN means its own animations have all finished: a view fades in over 0.2 to 0.24 s
     (styles.css, fxb-fav-in and its kin) and the list shows through it until then, so it goes on moving there, and under
     favourites still fading in, the category under them still covers the list. An element after the views that is not one (a
     card over them) ends the run, and nothing at that level is covered. A few node reads a tile and no layout; a view's
     animations are read once a frame (ins), only while one is open. Only drawing stops: a covered picture stays built (it is on
     screen to picTrim), so Back shows it moving at once, and what is built is still the observer's rule, the same on the phone. */
  let picCoveredN = 0;   // tiles on screen that the last frame left alone because a view covers them (_pics().covered)
  function picCovered(cv, ins) {
    for (let a = cv; a.parentNode; a = a.parentNode) {
      for (let v = a.parentNode.lastElementChild; v && v !== a && v.classList.contains('fxb-catview'); v = v.previousElementSibling) {
        let isIn = ins.get(v);
        if (isIn === undefined) ins.set(v, isIn = picCameIn(v));
        if (isIn) return true;
      }
    }
    return false;
  }
  function picCameIn(v) {
    return !v.getAnimations || v.getAnimations().every(function (an) { return an.playState === 'finished'; });
  }
  function picFrame(ts) {
    picRaf = 0;
    if (picStill() || document.hidden) return;
    const w0 = now();
    const groups = new Map(), ins = new Map();   // ins: each open view this frame, and whether it has come in (picCovered)
    let covered = 0;
    picVis.forEach(function (cv) {
      if (!cv.isConnected || !cv._fxPic || cv._fxPic !== cv._fxType) { picVis.delete(cv); if (picIO) picIO.unobserve(cv); return; }
      const P = pic.byType.get(cv._fxPic);
      if (!P || P.broken) return;
      if (!picReady(P)) { picQueueMake(P, cv); return; }   // not built, or still building: picMakePump's job, never this frame's
      if (picCovered(cv, ins)) { covered++; return; }   // under an open view: nobody can see it move (#1253 clause 5)
      let g = groups.get(P); if (!g) groups.set(P, g = []);
      g.push(cv);
    });
    picCoveredN = covered;
    /* rest: a mount, a finished make() or the observer wakes it. Not while a covered tile waits: the view going away is none of
       those, so the loop keeps looking (a few node reads a tile, nothing drawn) until that tile is shown and moves again */
    if (!groups.size) { if (covered) picRaf = requestAnimationFrame(picFrame); return; }
    if (!picT0) picT0 = ts;
    const t = (ts - picT0) / 1000 + 0.001, n = groups.size, stride = n > 24 ? 3 : n > 10 ? 2 : 1;
    picFrameN++;
    /* on the live tiles' per-frame budget: past it the rest wait for the next frame, which starts where this one stopped */
    const list = []; groups.forEach(function (cvs, P) { list.push([P, cvs]); });
    const t0 = now(), start = picRot % n;
    picRot = 0;
    for (let k = 0; k < n; k++) {
      const j = (start + k) % n, P = list[j][0];
      if ((j + picFrameN) % stride !== 0) continue;
      P.used = ++picUse;
      if (picDraw(P, t)) list[j][1].forEach(function (cv) { picCopy(cv, P); });
      if (now() - t0 >= sliceMs() && k < n - 1) { picRot = j + 1; break; }
    }
    picWork(ts, now() - w0, 0);
    picRaf = requestAnimationFrame(picFrame);
  }
  /* switched to still while some were moving: put every one on its still now */
  function picRepaintStill() {
    if (picRaf) { cancelAnimationFrame(picRaf); picRaf = 0; }
    mounted.forEach(function (ref) {
      const cv = ref.deref(); if (!cv || !cv._fxPic) return;
      const P = pic.byType.get(cv._fxPic); if (P && picReady(P)) picShow(cv, P);   // a building one gets its still when built
    });
  }
  function picStop(over) {   // over(cv): only these, the ones of a menu that closes. What stands elsewhere goes on moving, and a picture still waited for there is made
    if (over) {
      let others = false;
      mounted.forEach(function (ref) { const cv = ref.deref(); if (!cv || !cv._fxPic) return; if (over(cv)) { picVis.delete(cv); if (picIO) picIO.unobserve(cv); } else others = true; });
      picMakeQ = picMakeQ.filter(function (P) { P.wait = P.wait.filter(function (cv) { return !over(cv); }); if (!P.wait.length) P.queued = false; return P.queued; });
      if (others) { if (pic.state === 'failed') { pic.state = 'idle'; pic.loadP = null; } return; }
    }
    if (picRaf) { cancelAnimationFrame(picRaf); picRaf = 0; }
    if (picMakeRaf) { cancelAnimationFrame(picMakeRaf); picMakeRaf = 0; }
    picMakeQ.forEach(function (P) { P.queued = false; P.wait = []; });
    picMakeQ = [];
    picVis.clear(); picCoveredN = 0;
    if (picIO) { picIO.disconnect(); picIO = null; }
    if (pic.state === 'failed') { pic.state = 'idle'; pic.loadP = null; }   // offline last time: the next menu tries again
  }
  function picReset(opts) {
    picStop();
    mounted.forEach(function (ref) { const cv = ref.deref(); if (cv && cv._fxPic) cv._fxPic = null; });
    pic.gen++;
    pic.state = 'idle'; pic.error = ''; pic.loadP = null; pic.made = 0;
    pic.byType = new Map(); pic.unmapped = []; pic.held = []; pic.broken = {}; pic.failedFiles = [];
    if (typeof opts.base === 'string') pic.base = opts.base;
    if (typeof opts.enabled === 'boolean') pic.enabled = opts.enabled;
  }
  function picInfo() {
    const ids = [];
    pic.byType.forEach(function (P) { ids.push({ id: P.id, type: P.type, file: P.file, made: picReady(P), building: !!P.building, steps: P.steps }); });
    return { state: pic.state, error: pic.error, base: pic.base, count: pic.byType.size, ids: ids, unmapped: pic.unmapped.slice(),
      held: pic.held.slice(), heldWhy: Object.assign({}, PIC_HELD), broken: Object.assign({}, pic.broken), failedFiles: pic.failedFiles.slice(),
      made: pic.made, visible: picVis.size, covered: picCoveredN, animating: !!picRaf, still: picStill(), frames: picFrameN };
  }
  function picBench(n) {
    const out = {};
    pic.byType.forEach(function (P) {
      if (P.broken) { out[P.id] = { broken: pic.broken[P.id] }; return; }
      const m0 = now();
      if (!P.draw) picMake(P);
      picFinish(P);   // the bench needs it now: a staged build runs to the end here (never on the menu's frame path)
      const mk = now() - m0;
      if (!P.draw) { out[P.id] = { broken: pic.broken[P.id] }; return; }
      const t0 = now();
      for (let i = 0; i < n && P.draw; i++) picDraw(P, 0.37 + i * 0.13);
      out[P.id] = P.draw ? { draw: +((now() - t0) / n).toFixed(2), make: +mk.toFixed(1) } : { broken: pic.broken[P.id] };
    });
    picTrim();
    return out;
  }
  document.addEventListener('visibilitychange', picKick);

  FM.fxThumbs = {
    /* Seam for the suite (queue 319). The demo-only tuning in OVERRIDES is the thing he judges a tile
       by — it is what makes Noise look chunky or fine — and it is unreachable from outside, so nothing
       could hold it to the rule the file states for itself. Read-only: it hands back the function, and
       the caller supplies its own throwaway layer to run it on. */
    _override: function (type) { return OVERRIDES[type] || null; },
    // queue 477: does one effect change anything on this layer? null = could not tell.
    effectDoesNothing: function (layer, idx, t) { return effectDoesNothing(layer, idx, t); },
    // queue 690 (sixth hunt): the moments of the clip the verdict is taken over — the inspector walks them one per slice.
    noopTimes: function (layer) { return noopTimes(layer); },
    // queue 400: the tile raster follows the screen. Exposed so the rule can be checked without a 3×
    // display, and so the measured cost of changing it can be re-derived rather than taken on trust.
    _tileScaleFor: function (dpr) { return tileScaleFor(dpr); },
    _tileSize: function () { return { w: TW, h: TH, scale: TSCALE }; },
    // Read-only seams so the suite can check the derivation itself — that every photograph a table
    // names is in the preload set — rather than checking a copy of the list (queue 359).
    _photoKeys: function () { return photoKeys().slice(); },
    _filterSubject: function (id) { return FILTER_SUBJECT[id] || null; },
    // The subject an EFFECT resolves to ('photocard:huracan', 'full:color', 'keyshot', …). Read-only,
    // so a test can check which picture a category actually demonstrates on (queue 332).
    _subjectOf: function (type) { return subjectFor(type, FM.fxRegistry.get(type)); },
    /* Take ownership of a tile canvas: size its backing store, paint (now if cached, else queued),
     * add class 'ready' on first paint, and keep repainting animated types until it leaves the DOM. */
    mount: function (cv, type) { mountKey(cv, type, null); },
    /* A FILTER's tile, keyed by library id — the stock photograph, drawn for the box the tile stands in (fltDraw). With `layer`
     * (only when the Filters tab's "On my clip" is on, #482 15.4) it is that clip with the filter instead; see filterLayerMeta. */
    mountFilter: function (cv, id, layer) {
      if (!id) return;
      const m = layer ? filterLayerMeta(id, layer) : null;   // #482 15.4: on his clip when the Filters tab asks for it
      if (m) mountKey(cv, 'f:' + id + '@' + m.layerId + '#' + m.rev, m);
      else mountKey(cv, 'f:' + id, { filter: id });
    },
    /* #1243 S18: A WHOLE STACK's tile: one of his saved looks in Simple (a filter and Adjust), on the photograph a filter's tile
       uses. `stack()` hands back fresh effect instances each time the tile is generated, `key` names the look (a saved look's
       values never change, so its picture is kept under that name), `subject` is its filter's id or null. False when it was
       not given what it needs. See generateStack. */
    mountStack: function (cv, key, stack, subject) {
      if (!cv || !key || typeof stack !== 'function') return false;
      mountKey(cv, 's:' + key, { stack: stack, subject: subject || null });
      return true;
    },
    /* Suite seam (#1243 S18): the frame mountStack would paint, generated now rather than on the rAF queue. */
    _stackTile: function (key, stack, subject) {
      preloadArt(); ensureSamples();
      const e = generateStack('s:' + key, { stack: stack, subject: subject || null });
      return { key: 's:' + key, frame: e && (e.frame || (e.frames && e.frames[0])), fellBack: e === fallbackEntry };
    },
    /* Suite seam (#482 15.4): the tile mountFilter would paint, generated now rather than on the rAF queue — its cache key,
       whether it is his clip, and the frame. */
    _lookCost: function (ms) { fltSay = ms == null ? null : ms; },   // suite seam: how long a look's picture is taken to need, whatever machine the suite runs on
    _filterTile: function (id, layer) {
      preloadArt(); ensureSamples();   // what mountKey does before any tile
      const m = layer ? filterLayerMeta(id, layer) : null;
      if (!m) { const e = generateFilter(id); return { key: 'f:' + id, onClip: false, frame: e && (e.frame || (e.frames && e.frames[0])), box: e && e.box, units: e && e.units }; }
      const key = 'f:' + id + '@' + m.layerId + '#' + m.rev;
      let e = null;
      for (let i = 0; i < 64 && !e; i++) e = layerStep(key, m);
      return { key: key, onClip: true, frame: e && (e.frame || (e.frames && e.frames[0])), frames: e && e.frames ? e.frames.length : 1 };
    },
    /* Suite seam (#1263): the strip mountPreset would draw of this layer, generated now: the moment each of its frames stands at, in the strip's order. */
    _presetTimes: function (preset, layer) {
      preloadArt(); ensureSamples();
      const key = 'suite:' + preset.id, m = { layerId: layer.id, rev: 0, preset: preset, fx: preset.fx };
      let e = null; jobs.delete(key);
      for (let i = 0; i < 64 && !e; i++) e = layerStep(key, m);
      return (e.frames || [e.frame]).map(function (c) { return c && c._at; });
    },
    /* A PRESET's live preview. With `layer`, the tile is THAT LAYER in its scene with the preset
     * appended to its effect stack — the picture you are about to get. Without one (or when the
     * layer has nothing to show) it is the sample tile, cache-keyed by preset id as before. */
    mountPreset: function (cv, preset, layer) {
      if (!preset || !preset.id) return;
      const m = layerMeta(layer, preset.fx, preset);
      // The no-layer path STILL carries the preset in its recipe. Passing null here instead cost a
      // full session of grey balls once already: pump() would find no recipe for 'p:<id>', hand the
      // key to generate(), which looks it up in the effect registry, misses, throws, and caches the
      // fallback. That is the same failure the `meta` note above describes, by a second route.
      mountKey(cv, m ? 'p:' + preset.id + '@' + m.layerId + '#' + m.rev : 'p:' + preset.id, m || { preset: preset });
    },
    /* Same, for an effect at its plain defaults — the sheet's "Default" row. Falls back to the
     * ordinary sample tile, which keeps that effect's demo-only OVERRIDES (a preset instance skips
     * them, so routing this through mountPreset would quietly weaken 30 tiles). */
    mountLayerFx: function (cv, type, layer) {
      if (!type) return;
      const m = layerMeta(layer, type, null);
      mountKey(cv, m ? 'd:' + type + '@' + m.layerId + '#' + m.rev : type, m);
    },
    /* A tile of THIS LAYER with a saved preset applied to it — the inspector's Presets card. The
     * caller passes the mutation (see sceneApplied), so the picture is produced by the same code the
     * Apply button runs. `key` must change when the preset's CONTENTS change, or a re-saved preset of
     * the same name would serve the old tile out of the cache.
     * Returns false when this layer cannot honestly be previewed — nothing of it is on screen at the
     * playhead, say — so the caller can fall back to a plain row instead of showing a sample tile of
     * some unrelated subject, which would be worse than no picture at all. */
    mountApplied: function (cv, key, layer, applyFn) {
      if (!cv || !key || !layer || typeof applyFn !== 'function') return false;
      if (!canPreview(layer, null)) return false;
      mountKey(cv, 'a:' + key + '@' + layer.id + '#' + sceneRev(), { layerId: layer.id, rev: sceneRev(), apply: applyFn, fx: null });
      return true;
    },
    /* Is a live preview of this layer meaningful (see canPreview)? Public so a sheet can say WHY it
     * is showing a sample instead of guessing, and so the suite can assert the fallback. */
    canPreviewLayer: function (layer, fxType) { try { return canPreview(layer, fxType); } catch (e) { return false; } },
    /* The exact scene a tile is rendered from — the subject, the effect instance and any demo-only
     * parameter overrides. Exposed so the suite can MEASURE a tile (render it, render it again with
     * the effect stripped out, diff) instead of taking "it looks right" on trust. Read-only: it
     * hands back a fresh clone each call, so mutating it cannot affect a real thumbnail. */
    previewScene: function (type) { preloadArt(); ensureSamples(); return sceneFor(type); },
    /* The same, for a LAYER preview: the scene, the window and the raster a tile would use. Only the
     * TARGET layer is a clone — the rest are the live objects, because rendering in context is the
     * point. Returns null when this layer cannot be previewed, which is itself the assertion a test
     * wants for a null/camera/empty layer. `frames` is the strip's FULL length; a real tile may
     * render fewer, because layerStep shortens the strip when the first frame measures dear. */
    previewLayerScene: function (layer, preset, fxType) {
      const type = preset ? preset.fx : fxType;
      if (!layerMeta(layer, type, preset)) return null;
      const w = windowFor(layer, preset);
      const inst = preset ? FM.effectPresets.makeInstance(preset, w.anchor) : FM.fxRegistry.makeInstance(type);
      if (!inst) return null;
      const r = rasterFor(FM.scene.project);
      return { scene: sceneWith(layer, inst), plain: sceneWith(layer, null), t0: w.t0, t1: w.t1, anchor: w.anchor, frames: w.n, w: r.w, h: r.h, tw: TW, th: TH };
    },
    /* Re-mount every tile currently on screen against a cleared cache. This is what runs when the
     * fx-art photographs decode, and it is exposed so the suite can prove that a preset tile comes
     * back as its preset rather than as the fallback ball. */
    remountLive: function () {
      const els = [];
      mounted.forEach(function (ref) {
        const cv = ref.deref();
        // A canvas that has left the document is not coming back — the inspector rebuilds its tiles
        // from scratch on every refresh — so drop it here rather than letting the set grow forever.
        // (One already collected has nothing to re-mount — see trackMounted.)
        if (!cv || !cv.isConnected) { mounted.delete(ref); return; }
        if (cv._fxType) els.push(cv);
      });
      /* IN-FLIGHT TILES ARE CARRIED ACROSS, not just the ones the DOM can see (queue 110).
       * This used to re-mount purely from that querySelectorAll, and stopAll() below wipes the queue —
       * so any tile that was queued but NOT YET IN THE DOCUMENT was dropped on the floor with nothing
       * left to re-queue it. Permanently blank, no retry, no error.
       * That window is real and the browser sits right in it: fx-browser.js's thumb() mounts the canvas
       * while its tile is still detached and hands the tile back for the caller to append, so every
       * tile in a section is un-connected for the moment between being mounted and being inserted. The
       * photographs decode ~80ms after the first tile asks for them, which is the same moment a
       * category is being built. Land there and the whole section stays blank — which is exactly what
       * he reported: "all the images don't show any change in the effects menu".
       * Waiters are captured BEFORE stopAll() clears them, and de-duplicated against the DOM sweep,
       * so the normal case behaves exactly as it did. */
      const inflight = [];
      pendingQ.forEach(function (cvs) {
        cvs.forEach(function (cv) { if (cv && cv._fxType) inflight.push(cv); });
      });
      FM.fxThumbs.stopAll();
      cache.clear(); layerKeys.length = 0; layerBytes = 0; fltBytes = 0;
      const seen = new Set();
      els.concat(inflight).forEach(function (cv) {
        if (seen.has(cv)) return;
        seen.add(cv);
        mountKey(cv, cv._fxType, meta.get(cv._fxType) || null);
      });
      return seen.size;
    },
    /* What the layer-preview cache is holding. Exposed because "it is capped at 10MB" is a claim,
     * and a claim about memory that nothing can read is a claim nobody will ever check. */
    stats: function () { return { layerEntries: layerKeys.length, layerBytes: layerBytes, cap: LAYER_CACHE_MAX, keys: cache.size, lookBytes: fltBytes, lookCap: fltMax }; },
    _lookMax: function (n) { fltMax = n == null ? 24 * 1024 * 1024 : n; },   // suite seam
    /* The GENERATION side of the same argument (queue 110). Mounting a whole category at once left
       most tiles blank, and working out why took five probes precisely because none of this was
       readable from outside: whether the queue still held the keys, whether anything was waiting on
       them, whether the rAF loop was alive. It is readable now. */
    queueState: function () {
      return { queued: queue.length, pending: pendingQ.size, cached: cache.size, jobs: jobs.size, rafArmed: !!raf || !!fltNap, head: queue[0] || null };
    },
    /* Halt the ticker + pending generation (cache retained) — call when the browser closes. */
    /* Suite seams (queue 712): a per-tick budget, and a way to make one key cold again. */
    _sliceMs: function (v) { if (v !== undefined) sliceOverride = v; return sliceMs(); },
    _uncache: function (key) { fltDrop(key); jobs.delete(key); },
    /* `within`: the menu that closes. What stands outside it goes on: the layer's own card keeps its tiles, and those still waiting for a picture get theirs (they stayed blank) */
    stopAll: function (within) {
      const over = function (cv) { return !within || !cv.isConnected || within.contains(cv); };
      queue = queue.filter(function (key) { const ws = (pendingQ.get(key) || []).filter(function (cv) { return !over(cv); }); if (ws.length) { pendingQ.set(key, ws); return true; } pendingQ.delete(key); jobs.delete(key); return false; });
      if (!queue.length) { pendingQ.clear(); jobs.clear(); if (raf) { cancelAnimationFrame(raf); raf = 0; } if (fltNap) { clearTimeout(fltNap); fltNap = 0; } }
      live.forEach(function (frames, cv) { if (over(cv)) live.delete(cv); });
      if (live.size) { picStop(within && over); return; }
      if (ticker) { clearInterval(ticker); ticker = 0; }
      live.clear();
      picStop(within && over);
    },
    /* #1253 seams (read-only except _picsStill / _picsReset, which the suite puts back): what the pictures are doing. */
    _pics: function () { return picInfo(); },
    _picsLoad: function () { return picLoad(); },
    _picsManifestKey: function () { return picManifestKey(); },   // the key the next load fetches the manifest under
    _picTypeOf: function (id) { return PIC_ALIAS[id] || id; },
    /* The switch that holds every picture on its `still` frame (prefers-reduced-motion does the same): a measurement that
       compares pictures gets the same one every run. Returns the previous setting. */
    _picsStill: function (on) { const was = pic.still; if (on !== undefined) { pic.still = !!on; if (!pic.still) picKick(); else picRepaintStill(); } return was; },
    /* Forget the loaded pictures (and optionally load from another folder) so a test can make the load fail and succeed. */
    _picsReset: function (opts) { picReset(opts || {}); },
    /* Mount live tiles even for pictured effects (the suite's tests of the live engine itself); returns the previous setting. */
    _picsEnabled: function (on) { const was = pic.enabled; if (on !== undefined) pic.enabled = !!on; return was; },
    /* Hold one picture out (as PIC_HELD does) from the next load, or with no reason let it back: the suite's way to have an
       effect with no picture while every effect has one. */
    _picsHold: function (id, why) { if (why) PIC_HELD[String(id)] = String(why); else delete PIC_HELD[String(id)]; },
    /* The picture page's __fxBench, in the app: ms per draw at the tile's real size, and what make() cost. */
    _picsBench: function (n) { return picBench(n || 20); },
    /* One picture's state, cheap enough to read inside a draw: built, still building, and how many build steps it took. */
    _picOf: function (type) {
      const P = pic.byType.get(type);
      return P ? { made: picReady(P), building: !!P.building, steps: P.steps, broken: !!P.broken } : null;
    },
    /* What picture work (building in picMakePump, drawing in picFrame) cost per frame since the last reset: the largest frame
       in ms (max), the largest frame of staged building alone (staged: the pictures with draw.step: make, steps, first draw)
       and how many frames did any. _picsWork(true) reads, then resets. */
    _picsWork: function (reset) {
      const r = { max: +picWorkStat.max.toFixed(2), staged: +picWorkStat.smax.toFixed(2), frames: picWorkStat.frames };
      if (reset) { picWorkStat.ts = -1; picWorkStat.acc = 0; picWorkStat.sacc = 0; picWorkStat.max = 0; picWorkStat.smax = 0; picWorkStat.frames = 0; }
      return r;
    },
    /* #1274 (row 174): an AUDIO tile's drawn picture, for an audio effect's type or a shipped voice's id (mountAudioPic above).
       True once it is mounted or on its way; false when there is none, and then the tile keeps what its caller drew. */
    mountAudio: function (cv, id) { return mountAudioPic(cv, id); },
    /* Suite seams (#1274): the key an audio picture's id is kept under (null for one that is not an audio effect's or a voice's),
       and one picture drawn NOW at time t (its still when t is left out) on its own 192² canvas, which is handed back: a test can
       read what the drawing wrote without waiting for the menu's frame loop. Null when there is no such picture or it threw. */
    _picAudioKey: function (id) { return audioPicKey(id); },
    _picDrawNow: function (key, t) {
      const P = pic.byType.get(key);
      if (!P || P.broken) return null;
      if (!P.draw) picMake(P);
      picFinish(P);
      if (!P.draw || !picDraw(P, t == null ? P.stillT : t)) return null;
      return P.M;
    },
  };
})(window.FM);
