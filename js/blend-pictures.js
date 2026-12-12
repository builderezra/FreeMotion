/* FreeMotion — the pictures and the words on the Mixing page under the new look (#1332 and #1333, option MX4).
 *
 * His words: "These icons seem to similar" and "Like I can't tell what they do". Every mode's picture was the same small disc over
 * the same view, blended by the page's own CSS; CSS has no blend for ten of the app's modes, so each of those borrowed another
 * mode's, and nine pictures were exact copies. Now:
 *   - a family mixes ONE layer, and it covers the whole picture and shows what the family does: light on black (Brighten), ink on
 *     white paper (Deepen), stripes on grey (Punch), one flat colour (Tint), a white disc on black (Invert), a slanted window
 *     (Cutout). Normal keeps today's disc, and the view under them all is today's sky, sun and hills;
 *   - every picture is drawn with the blend the app itself draws with: the canvas operation the compositor uses (FM.blendOp), or its
 *     per-pixel function (FM.BLEND_MANUAL, js/blend-modes.js) for the ten modes canvas has none for;
 *   - each family has its rule in plain words, next to its layer in small, and each mode a few words under its name.
 * The drawings are fixed: the same in Dark and in Light, and nothing of his project is in them.
 *
 * DRAWN ONCE. A picture is a canvas kept here by its mode. js/inspector.js builds the page again after every pick and puts the same
 * canvas back in it, so a pick, or opening the page again, draws nothing. They are drawn at the size the stylesheet gives them, in
 * the device's own pixels, and again only when that size changes (a window that crosses from a phone's width to a computer's).
 * They are drawn on animation frames, never inside the tap that opens the page: first what is in view, then outwards, a few
 * milliseconds a frame. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  /* mode: its family (whose layer it mixes in) and the few words under its name */
  const MODES = Object.assign(Object.create(null), {
    normal: ['Basic', 'sits on top'],
    'mask-include': ['Cutout', 'only inside the shape'],
    'mask-exclude': ['Cutout', 'cuts a hole'],
    screen: ['Brighten', 'a soft glow'],
    lighten: ['Brighten', 'lighter bits win'],
    'lighter-color': ['Brighten', 'lighter wins, no mixing'],
    'color-dodge': ['Brighten', 'hot, bright glow'],
    'linear-dodge': ['Brighten', 'adds light, brightest'],
    add: ['Brighten', 'adds light, brightest'],   // the id old projects hold for Add
    multiply: ['Deepen', 'like ink on paper'],
    darken: ['Deepen', 'darker bits win'],
    'darker-color': ['Deepen', 'darker wins, no mixing'],
    'color-burn': ['Deepen', 'deep, rich darks'],
    'linear-burn': ['Deepen', 'darkest of all'],
    overlay: ['Punch', 'punchy, picture first'],
    'soft-light': ['Punch', 'gentle contrast'],
    'hard-light': ['Punch', 'punchy, layer first'],
    'soft-overlay': ['Punch', 'gentle, picture first'],
    'vivid-light': ['Punch', 'intense contrast'],
    'linear-light': ['Punch', 'harsh contrast'],
    'pin-light': ['Punch', 'keeps the extremes'],
    hue: ['Tint', 'shifts the colours'],
    saturation: ['Tint', 'takes its richness'],
    color: ['Tint', 'paints its colour'],
    luminosity: ['Tint', 'takes its brightness'],
    difference: ['Invert', 'flips the colours'],
    exclusion: ['Invert', 'a softer flip'],
    subtract: ['Invert', 'takes away, darker'],
    divide: ['Invert', 'divides, brighter'],
  });
  const familyOf = mode => (MODES[mode] ? MODES[mode][0] : 'Basic');
  /* family: its rule, in two parts. Cutout's first part is dropped on a phone, where its two pictures are too narrow a group for the
     whole sentence (tools/look/layout/inspector.css, .blend-rl). */
  const RULES = Object.assign(Object.create(null), {
    Cutout: ['the layer’s shape is ', 'a window, or a hole'],
    Brighten: ['', 'black disappears, only the light is added'],
    Deepen: ['', 'white disappears, only the dark is added'],
    Punch: ['', 'grey disappears, light and dark add contrast'],
    Tint: ['', 'your picture takes the layer’s colour'],
    Invert: ['', 'flips, takes away or divides the colours under it'],
  });

  /* ---------- the drawings. Places are parts of the width and the height; sizes are parts of the shorter side (a phone's upright
     picture's width), so a disc stays round and a line keeps its weight in the computer's wide one ---------- */
  const GROUND = '#161513';   // what shows through a hole
  const unit = (w, h) => Math.min(w, h);
  function wash(g, x0, y0, x1, y1, stops) { const s = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(p => s.addColorStop(Math.min(1, Math.max(0, p[0])), p[1])); return s; }
  function fill(g, w, h, ink) { g.fillStyle = ink; g.fillRect(0, 0, w, h); }
  function disc(g, x, y, r, ink) { g.fillStyle = ink; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill(); }
  function poly(g, ink, pts) { g.fillStyle = ink; g.beginPath(); pts.forEach((p, i) => { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.closePath(); g.fill(); }
  const bell = (d, r) => Math.exp(-(d / r) * (d / r));
  const grey = v => { const n = Math.round(v * 255); return 'rgb(' + n + ',' + n + ',' + n + ')'; };

  const DRAW = {
    /* the picture under every layer: the sky, the sun and the hills */
    view: function (g, w, h) {
      const u = unit(w, h), top = h * 0.56, hills = h * 0.44;
      fill(g, w, h, wash(g, 0, 0, 0, h, [[0, '#2c3c64'], [0.42, '#7a587a'], [0.72, '#e08a5f'], [1, '#f2b06a']]));
      disc(g, w * 0.47, h * 0.46 + u * 0.17, u * 0.17, '#fcd99c');
      poly(g, '#1b1522', [[0, 0.40], [0.30, 0.06], [0.58, 0.44], [0.82, 0.12], [1, 0.34], [1, 1], [0, 1]].map(p => [p[0] * w, top + p[1] * hills]));
    },
    Basic: function (g, w, h) { const u = unit(w, h); disc(g, w * 0.71, h * 0.18 + u * 0.13, u * 0.13, '#e2509a'); },
    /* the look's slanted cut, large */
    Cutout: function (g, w, h) { poly(g, '#ffffff', [[0.40, 0.08], [0.86, 0.08], [0.60, 0.92], [0.14, 0.92]].map(p => [p[0] * w, p[1] * h])); },
    /* light on black: a streak, warm white in a blue glow, and three sparks */
    Brighten: function (g, w, h) {
      const u = unit(w, h), x0 = w * 0.05, y0 = h * 0.95, dx = w * 0.90, dy = -h * 0.85, len = Math.hypot(dx, dy), reach = u * 0.48, nx = dy / len * reach, ny = -dx / len * reach, stops = [];
      for (let i = -16; i <= 16; i++) {   // closest together at the streak's middle, where it turns fastest
        const d = (i / 16) * Math.abs(i / 16) * reach, core = bell(d, u * 0.035), halo = Math.max(0, bell(d, u * 0.16) - core);
        stops.push([0.5 + d / reach / 2, 'rgb(' + [[255, 63], [246, 184], [230, 255]].map(c => Math.round(core * c[0] + halo * c[1])).join(',') + ')']);
      }
      fill(g, w, h, '#000000');
      fill(g, w, h, wash(g, x0 - nx, y0 - ny, x0 + nx, y0 + ny, stops));
      g.globalCompositeOperation = 'lighter';
      [[0.28, 0.30, 0.05], [0.74, 0.60, 0.04], [0.56, 0.17, 0.03]].forEach(s => {
        const x = s[0] * w, y = s[1] * h, r = s[2] * u * 2.6, a = g.createRadialGradient(x, y, 0, x, y, r);
        for (let i = 0; i <= 10; i++) a.addColorStop(i / 10, 'rgba(255,255,255,' + (i < 10 ? bell(i * 0.26, 1) : 0).toFixed(4) + ')');
        g.fillStyle = a; g.fillRect(x - r, y - r, 2 * r, 2 * r);
      });
      g.globalCompositeOperation = 'source-over';
    },
    /* ink on white paper: one brush stroke, light blue running to light teal, low enough to cross the sun. Colour Burn and Linear Burn
       differ only where the picture under the ink is light: the dark blue stroke this had ran through the dark sky, and the two were the
       same but for a patch of the sun (the logger's drawing, 12 Dec; MX4's stroke was darker and higher) */
    Deepen: function (g, w, h) {
      fill(g, w, h, '#ffffff');
      g.strokeStyle = wash(g, 0, 0, w, 0, [[0, '#5f97bd'], [1, '#8ad6c8']]); g.lineWidth = unit(w, h) * 0.15; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath();
      for (let i = 0; i <= 40; i++) { const x = w * (0.10 + 0.02 * i), y = h * (0.56 - 0.08 * Math.sin(i / 40 * 2.2 * Math.PI + 0.4)); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    },
    /* a texture on neutral grey: light and dark stripes at 60 degrees, each a flat band between two short ramps */
    Punch: function (g, w, h) {
      const u = unit(w, h), step = u * 0.30, n = Math.ceil((0.866 * w + 0.5 * h) / step), stops = [];
      const ONE = [[0.0743, 0.5], [0.1234, 0.8], [0.3766, 0.8], [0.4257, 0.5], [0.5743, 0.5], [0.6234, 0.2], [0.8766, 0.2], [0.9257, 0.5]];
      for (let k = 0; k < n; k++) ONE.forEach(p => stops.push([(k + p[0]) / n, grey(p[1])]));
      fill(g, w, h, wash(g, 0, 0, 0.866 * n * step, 0.5 * n * step, stops));
    },
    Tint: function (g, w, h) { fill(g, w, h, '#1fa39a'); },
    /* a disc on black, white on its left to grey on its right: over pure white, Difference and Exclusion are the same picture */
    Invert: function (g, w, h) {
      const u = unit(w, h), x = w * 0.50, r = u * 0.32;
      fill(g, w, h, '#000000');
      disc(g, x, h * 0.10 + r, r, wash(g, x - r, 0, x + r, 0, [[0, '#ffffff'], [1, '#666666']]));
    },
  };

  const pen = cv => cv.getContext('2d', { willReadFrequently: true });   // ten of the modes read the pixels back
  function plate(name, w, h) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; DRAW[name](pen(cv), w, h); return cv; }

  /* what the pictures of one size are made from, the view and the layers: built as a picture needs them, let go with the last */
  let kit = null;
  function pixels(name) { return kit.px[name] || (kit.px[name] = pen(kit.cv[name]).getImageData(0, 0, kit.w, kit.h)); }

  function paintTile(g, mode) {
    const w = kit.w, h = kit.h, fam = familyOf(mode), own = FM.BLEND_MANUAL && FM.BLEND_MANUAL[mode];
    if (own) {
      const out = g.createImageData(w, h);
      out.data.set(pixels('view').data);
      own(out.data, pixels(fam).data, w, h);
      g.putImageData(out, 0, 0);
      return;
    }
    g.drawImage(kit.cv.view, 0, 0);
    g.globalCompositeOperation = FM.blendOp(mode) || 'source-over';
    g.drawImage(kit.cv[fam], 0, 0);
    g.globalCompositeOperation = 'destination-over';   // the ground behind a hole; behind a whole picture it changes nothing
    fill(g, w, h, GROUND);
    g.globalCompositeOperation = 'source-over';
  }
  function paintMark(g, fam, w, h) { fill(g, w, h, GROUND); DRAW[fam](g, w, h); }

  /* ---------- the pictures kept: key → its canvas, and the size it was last drawn at (0 before) ---------- */
  const kept = Object.create(null);
  function keep(kind, id, cls) {
    const key = kind + ' ' + id;
    if (!kept[key]) {
      const cv = document.createElement('canvas');
      cv.className = cls; cv.setAttribute('aria-hidden', 'true');
      if (kind === 'tile') cv.dataset.m = id;
      kept[key] = { kind: kind, id: id, cv: cv, w: 0, h: 0, to: null, off: 0 };
    }
    return kept[key].cv;
  }

  let strip = null, eye = null, frame = 0;
  const seam = {   // for the tests
    ms: 6,                                                         // what drawing may take out of one frame
    drawn: [],                                                     // every picture drawn, in order
    left: () => (strip && strip.isConnected ? due().length : -1),  // how many the page on screen still needs; -1 before it has asked
    flush: () => run(true),                                        // what is left, now
    forget: () => { Object.keys(kept).forEach(k => { kept[k].w = kept[k].h = 0; }); },   // as before the page was ever opened
  };
  /* the size the stylesheet gives a canvas, in the device's pixels; 0 where it has none (a page that is not shown leaves a picture its
     100%, which is no size) */
  function sizeOf(cv) {
    const s = getComputedStyle(cv), r = Math.min(4, window.devicePixelRatio || 1), px = v => (/px$/.test(v) ? Math.round(parseFloat(v) * r) : 0);
    return { w: px(s.width), h: px(s.height) };
  }
  /* the pictures of the page that are not drawn at their size yet, the ones in view first, then by how far out of view they are */
  function due() {
    const here = Object.keys(kept).map(k => kept[k]).filter(p => strip.contains(p.cv)), size = {};
    ['tile', 'mark'].forEach(kind => {
      const all = here.filter(p => p.kind === kind), at = all.find(p => p.cv.getClientRects().length > 0) || all[0];
      size[kind] = at ? sizeOf(at.cv) : { w: 0, h: 0 };   // one size for all of a kind: a family that is not shown has none of its own
    });
    const list = here.filter(p => { const s = size[p.kind]; return s.w > 0 && s.h > 0 && (p.w !== s.w || p.h !== s.h); });
    if (!list.length) return list;
    const view = strip.getBoundingClientRect();
    list.forEach(p => { const r = p.cv.getBoundingClientRect(); p.to = size[p.kind]; p.off = r.width > 0 ? Math.max(0, r.left - view.right, view.left - r.right) : 1e6; });
    return list.sort((a, b) => a.off - b.off);
  }
  /* one piece of work: the view or a layer the picture still needs, else the picture itself (true when it is done) */
  function step(p) {
    const w = p.to.w, h = p.to.h;
    if (p.kind === 'tile') {
      if (!kit || kit.w !== w || kit.h !== h) kit = { w: w, h: h, cv: {}, px: {} };
      const lacks = ['view', familyOf(p.id)].find(n => !kit.cv[n]);
      if (lacks) { kit.cv[lacks] = plate(lacks, w, h); return false; }
    }
    p.cv.width = w; p.cv.height = h;   // wiped, at its size
    if (p.kind === 'tile') paintTile(pen(p.cv), p.id); else paintMark(pen(p.cv), p.id, w, h);
    p.w = w; p.h = h; seam.drawn.push(p.id);
    return true;
  }
  function soon() { if (!frame) frame = requestAnimationFrame(() => run()); }
  function run(all) {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (!strip || !strip.isConnected) { if (eye) eye.disconnect(); strip = null; kit = null; return; }   // the page is closed: the next opening goes on
    const list = due(), t0 = performance.now();
    while (list.length && (all || performance.now() - t0 < seam.ms)) if (step(list[0])) list.shift();
    if (list.length) soon(); else kit = null;
  }

  FM.blendPictures = {
    family: familyOf,
    words: mode => (MODES[mode] ? MODES[mode][1] : ''),
    rule: fam => RULES[fam] || null,
    tile: mode => keep('tile', mode, 'blend-fp'),
    mark: fam => keep('mark', fam, 'blend-gk'),
    /* the page's strip is on screen and scrolled to where it opens: draw what it still needs, and again if its size changes */
    show: function (node) {
      strip = node;
      if (eye) eye.disconnect(); else if (window.ResizeObserver) eye = new ResizeObserver(soon);
      if (eye) eye.observe(node);
      run();
    },
    plate: plate,
    GROUND: GROUND,
    _seam: seam,
  };
})(window.FM);
