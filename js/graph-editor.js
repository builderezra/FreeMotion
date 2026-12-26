/* #1255, the new light look: the graph is a canvas, so its colours cannot come from CSS. __glC maps each dark-UI
   literal to its light twin when html[data-ui=light]. (When styles.css is rewritten on tokens, these become token reads.) */
var __glM = {"#0c1016": "#f8f3ea", "rgba(255,255,255,.06)": "rgba(43,33,22,.08)", "rgba(255,255,255,.18)": "rgba(43,33,22,.24)", "rgba(41,217,187,.4)": "rgba(198,60,27,.32)", "#29d9bb": "#c63c1b", "#fff": "#1e1a15", "#7d8ca5": "#8c8073", "#c2cee0": "#6c6256", "rgba(255,205,84,.55)": "rgba(176,125,0,.55)", "rgba(255,205,84,.75)": "rgba(176,125,0,.8)", "#ffcd54": "#b07d00", "rgba(10,14,20,.8)": "rgba(255,252,246,.95)"};
/* #1255, the new dark look: the same literal map for the Cutline dark look (warm charcoal, vermilion curve, marker-yellow hold). */
var __glMC = {"#0c1016": "#121110", "rgba(255,255,255,.06)": "rgba(245,240,232,.06)", "rgba(255,255,255,.18)": "rgba(245,240,232,.18)", "rgba(41,217,187,.4)": "rgba(255,90,54,.4)", "#29d9bb": "#ff5a36", "#fff": "#f5f0e8", "#7d8ca5": "#9a9084", "#c2cee0": "#bdb4a8", "rgba(255,205,84,.55)": "rgba(242,193,78,.55)", "rgba(255,205,84,.75)": "rgba(242,193,78,.75)", "#ffcd54": "#f2c14e", "rgba(10,14,20,.8)": "rgba(10,9,8,.8)"};
function __glC(c) { var u = document.documentElement.getAttribute('data-ui'); return u === 'light' && __glM[c] ? __glM[c] : u === 'cutline' && __glMC[c] ? __glMC[c] : c; }
/* FreeMotion — Easing Curve editor ([the reference app]'s graph editor).
 * Rendered INLINE as a sub-view of the Move & Transform panel (same bottom sheet, NOT a separate
 * full-screen screen — [the reference app] doesn't do that). Opened from the panel's left-rail easing button. Edits
 * the easing of the active mode's animated properties at the playhead together: drag the two
 * cubic-bezier handles, pick a preset, set Hold, or loop the property. Writes kf.bez / kf.e /
 * p.loopMode; evalProp uses them immediately.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const MODE_PROPS = {
    move: ['x', 'y', 'z'],
    /* ALL THREE ROTATION CHANNELS. This listed only 'rotation', while the Move & Transform panel's
     * own MT_PROPS.rotate is ['rotation','rotationX','rotationY'] and its ◆ keyframes all three the
     * moment a tilt is in use. So picking an easing preset eased the flat spin and silently left the
     * 3D tilt linear: measured after Ease In-Out, at t=0.25 rotation was 11.25° (eased) while
     * rotationX was 37.5° (linear — it should have been 33.75°). The two halves of one rotation drift
     * apart for the whole segment, in preview and in export, with nothing on screen saying half of it
     * was skipped. The timeline even highlights all three as the keyframes you are editing, because
     * kfFocusProps reads the FULL list. move/scale/skew already matched; rotate was the odd one. */
    rotate: ['rotation', 'rotationX', 'rotationY'],
    scale: ['scale', 'scaleX', 'scaleY'], skew: ['skewX', 'skewY'],
    // anchor keyframes nothing (see MT_PROPS in inspector.js). Present so the `|| MODE_PROPS.all`
    // fallback below can't quietly re-ease every transform channel if this ever gets opened.
    anchor: [],
    all: ['x', 'y', 'z', 'rotation', 'scale', 'scaleX', 'scaleY', 'skewX', 'skewY', 'opacity'],
  };
  // The BEZIER rail carries only the curves a cubic bezier can actually BE — these are exactly the six
  // in FM.EASE_PRESETS. bounce and elastic are sampled functions (they belong to the Bounce family)
  // and 'hold' is a step, not a curve (it belongs to the Steps family), so listing them here made the
  // rail eight tall for the sake of three entries that were lying about what they are.
  const PRESETS = [
    { key: 'linear', label: 'Linear' },
    { key: 'easeIn', label: 'Ease In' },
    { key: 'easeOut', label: 'Ease Out' },
    { key: 'easeInOut', label: 'Ease In-Out' },
    { key: 'overshoot', label: 'Overshoot' },
    { key: 'anticipate', label: 'Anticipate' },
  ];
  // Named eases a keyframe can legitimately still carry that are NOT on the bezier rail: 'hold' is
  // offered by the Steps rail, and bounce/elastic only arrive from an older project, an import, or
  // FM.ai's ops layer. Every one of them must still READ correctly, or an old file looks like it lost
  // its easing the moment you open the graph.
  const LEGACY_LABELS = { hold: 'Hold (step)', bounce: 'Bounce', elastic: 'Elastic' };
  // Non-bezier named eases (bounce/elastic) — drawn by sampling FM.EASES, not as a draggable bezier.
  const CURVE_EASES = ['bounce', 'elastic'];
  let canvas = null, presetWrap = null, hint = null, loopBtn = null, carLabel = null, famWrap = null, overBtn = null, wrapEl = null;
  let copyBtn = null, pasteBtn = null;
  let cur = { layer: null, mode: 'all', keys: [], kfs: [] };   // kfs = end-keyframes to edit together

  function bezOf(kf) { if (kf.bez) return kf.bez.slice(); const p = FM.EASE_PRESETS[kf.e] || FM.EASE_PRESETS.easeInOut; return p.slice(); }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), r3 = v => Math.round(v * 1000) / 1000;
  const look = () => !!(FM.newLook && FM.newLook.on && FM.newLook.on());
  const calm = () => { try { return document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return true; } };

  /* ═══ HOW THE GRAPH IS DRAWN (#1404) ═══════════════════════════════════════════════════════════════
     Ezra, 23 Dec: *"the graphing section is Hella buggy"*. One of the reasons was the picture itself: it was 320 x 320 whatever
     the screen, soft on a phone that packs three dots into a point and on the computer's card. Under the look it is as many
     pixels as it stands on, and its sizes are css px times the screen's density (k); with the look off it is today's 320 x 320.
     One frame, one kind of end and one kind of point for all three kinds of curve, so Bezier, Bounce and Steps read alike. */
  let pts = [];               // where the points he can drag were drawn, in canvas px
  let view = { lo: 0, hi: 1 };   // the heights the graph last showed
  let drag = null;            // the point he holds: { id, i, mouse, x0, y0, at, view, sx, sy, on, cv, kept }
  let hot = -1;               // the point under the mouse
  let caught = null;          // 0 or 1 while a dragged point is held by that line
  let glide = null;           // { t0, from: { bez, lo, hi } } while one curve turns into another
  let shown = null;           // what was drawn last, for a glide to start from
  let pictures = 0;           // how often the graph was drawn, for the suite
  let inkOf = null;           // the look's own colours, read once per sync() and not per picture
  let laid = false;           // the look's page gives the graph a size of its own (sizes)

  function tint(hex, a) { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || ''); return m ? 'rgba(' + [1, 2, 3].map(i => parseInt(m[i], 16)).join(',') + ',' + a + ')' : hex; }
  function readInk() {
    laid = false; if (!look()) { inkOf = null; return; }
    const own = canvas ? getComputedStyle(canvas) : null; laid = !!own && String(own.getPropertyValue('--es-laid')).trim() === '1';
    const cs = getComputedStyle(document.documentElement), light = document.documentElement.getAttribute('data-ui') === 'light', v = (n, d) => { const s = String(cs.getPropertyValue(n) || '').trim(); return /^#[0-9a-f]{6}$/i.test(s) ? s : d; };
    const t1 = v('--n-t1', light ? '#1e1a15' : '#f5f0e8'), s1 = v('--n-s1', light ? '#fffcf6' : '#1b1a18'), acc = v('--n-accent', light ? '#c63c1b' : '#ff5a36');
    inkOf = { ground: null, band: tint(t1, .05), grid: tint(t1, .09), rule: tint(t1, .24), caught: tint(t1, .75), stalk: tint(t1, .5), curve: acc, hold: acc, knob: t1, end: v('--n-key', light ? '#b07d00' : '#f2c14e'), rail: tint(t1, .4), lead: tint(t1, .5),
      ez: t1, ezHeld: t1, ezEdge: null, ring: tint(t1, .4), tag: s1, tagLine: v('--n-line-strong', light ? '#c3b6a2' : '#4a453f'), tagInk: t1, face: (own && own.fontFamily) || 'serif' };
  }
  const TODAY = () => ({ ground: __glC('#0c1016'), band: 'rgba(0,0,0,0)', grid: __glC('rgba(255,255,255,.06)'), rule: __glC('rgba(255,255,255,.18)'), caught: __glC('#7d8ca5'), stalk: __glC('rgba(41,217,187,.4)'), curve: __glC('#29d9bb'), hold: __glC('#7d8ca5'),
    knob: __glC('#fff'), end: __glC('#29d9bb'), rail: __glC('rgba(255,205,84,.55)'), lead: __glC('rgba(255,205,84,.75)'), ez: __glC('#ffcd54'), ezHeld: __glC('#fff'), ezEdge: __glC('rgba(10,14,20,.8)') });
  function sizes() {
    const neu = look(), d = neu ? clamp(window.devicePixelRatio || 1, 1, 4) : 1, w = canvas.clientWidth > 8 ? canvas.clientWidth : 320, h = canvas.clientHeight > 8 ? canvas.clientHeight : 320;
    /* laid: the look's page gives the graph its size (its css says so, --es-laid) and the picture has exactly that many pixels; elsewhere the canvas is laid by its own pixels, so those stay 320 */
    const W = Math.round((laid ? w : 320) * d), H = Math.round((laid ? h : 320) * d), k = neu ? W / w : 1;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    if (neu && !inkOf) readInk();
    return neu ? { neu: neu, W: W, H: H, k: k, pad: Math.round((w < 230 ? 16 : w < 300 ? 20 : 29) * k), r: 6.25 * k, end: 5.75 * k, line: 2.25 * k, stalk: 1.4 * k, hair: Math.max(1, Math.round(k)), c: inkOf }
      : { neu: neu, W: W, H: H, k: 1, pad: 26, r: 9, end: 4, line: 3, stalk: 1.5, hair: 1, c: TODAY() };
  }
  /* The ground, the grid and the two lines a move stands between. Past them is the overshoot's room, a shade away from the move's own. */
  function frame(ctx, M, lo, hi) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo < 1e-6) { lo = 0; hi = 1; }
    const W = M.W, H = M.H, p = M.pad, c = M.c, past = lo < -0.02 || hi > 1.02;
    const gx = x => p + x * (W - 2 * p), gy = y => (H - p) - ((y - lo) / (hi - lo)) * (H - 2 * p), at = v => Math.round(v) + (M.hair % 2 ? .5 : 0);
    const hair = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(at(x0), at(y0)); ctx.lineTo(at(x1), at(y1)); ctx.stroke(); };
    view = { lo: lo, hi: hi }; pts = []; pictures++;
    ctx.clearRect(0, 0, W, H);
    if (c.ground) { ctx.fillStyle = c.ground; ctx.fillRect(0, 0, W, H); }
    if (past) { ctx.fillStyle = c.band; ctx.fillRect(gx(0), gy(1), gx(1) - gx(0), gy(0) - gy(1)); }
    ctx.lineWidth = M.hair; ctx.strokeStyle = c.grid;
    for (let i = 1; i <= 4; i++) { hair(gx(i / 4), gy(lo), gx(i / 4), gy(hi)); if (i < 4) hair(gx(0), gy(i / 4), gx(1), gy(i / 4)); }
    ctx.strokeStyle = c.rule; hair(gx(0), gy(lo), gx(0), gy(hi));
    [0, 1].forEach(v => { ctx.strokeStyle = caught === v ? c.caught : past || !v ? c.rule : c.grid; hair(gx(0), gy(v), gx(1), gy(v)); });
    return { gx: gx, gy: gy, lo: lo, hi: hi };
  }
  function trace(ctx, M, g, fn, n, color) {
    let on = false; ctx.strokeStyle = color; ctx.lineWidth = M.line; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
    for (let i = 0; i <= n; i++) { const y = fn(i / n); if (!Number.isFinite(y)) continue; const px = g.gx(i / n), py = g.gy(y); if (on) ctx.lineTo(px, py); else { ctx.moveTo(px, py); on = true; } }
    ctx.stroke();
  }
  function ends(ctx, M, g, color) {
    ctx.fillStyle = color;
    [[0, 0], [1, 1]].forEach(p => {
      const x = g.gx(p[0]), y = g.gy(p[1]), d = M.end; ctx.beginPath();
      if (M.neu) { ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath(); } else ctx.arc(x, y, d, 0, 7);   // the keyframes themselves: the timeline's diamonds
      ctx.fill();
    });
  }
  function leg(ctx, x0, y0, x1, y1, color, w, dash) { ctx.save(); if (dash) ctx.setLineDash(dash); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore(); }
  function knob(ctx, M, i, x, y, fill, edge) {
    if (M.neu) { ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(x, y, M.r + 2.25 * M.k, 0, 7); ctx.fill(); ctx.restore(); }   // a breath of ground round it, as the board draws it
    ctx.beginPath(); ctx.arc(x, y, M.r, 0, 7); ctx.fillStyle = fill; ctx.fill();
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = 1.5; ctx.stroke(); }
    if (M.neu && (drag ? drag.i === i : hot === i)) { ctx.beginPath(); ctx.arc(x, y, M.r + 4 * M.k, 0, 7); ctx.strokeStyle = M.c.ring; ctx.lineWidth = 1.5 * M.k; ctx.stroke(); }
    pts[i] = { x: x, y: y };
  }
  function tag(ctx, M, x, y, words) {   // a point's two numbers beside it, for the mouse only (IE2 on a computer): a finger would cover them
    const k = M.k, c = M.c; ctx.font = '600 ' + 12 * k + 'px ' + c.face;
    const w = ctx.measureText(words).width + 14 * k, h = 22 * k, m = ctx.measureText('0'), up = (m.actualBoundingBoxAscent || 8 * k) - (m.actualBoundingBoxDescent || 0);
    const l = clamp(x - w - 8 * k, 5 * k, M.W - w - 5 * k), t = y + 12 * k + h > M.H - 5 * k ? y - 12 * k - h : y + 12 * k;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(l, t, w, h, 6 * k); else ctx.rect(l, t, w, h);
    ctx.fillStyle = c.tag; ctx.fill(); ctx.strokeStyle = c.tagLine; ctx.lineWidth = M.hair; ctx.stroke();
    ctx.fillStyle = c.tagInk; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(words, l + 7 * k, t + (h + up) / 2);
  }
  function drawBez(ctx, M, b, v) {
    const g = frame(ctx, M, v.lo, v.hi), gx = g.gx, gy = g.gy, c = M.c;
    leg(ctx, gx(0), gy(0), gx(b[0]), gy(b[1]), c.stalk, M.stalk); leg(ctx, gx(1), gy(1), gx(b[2]), gy(b[3]), c.stalk, M.stalk);
    ctx.strokeStyle = c.curve; ctx.lineWidth = M.line; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(gx(0), gy(0)); ctx.bezierCurveTo(gx(b[0]), gy(b[1]), gx(b[2]), gy(b[3]), gx(1), gy(1)); ctx.stroke();   // the curve itself, not 64 pieces of it
    ends(ctx, M, g, c.end);
    knob(ctx, M, 0, gx(b[0]), gy(b[1]), c.knob); knob(ctx, M, 1, gx(b[2]), gy(b[3]), c.knob);
    const i = drag ? (drag.mouse ? drag.i : -1) : hot;
    if (M.neu && i >= 0) tag(ctx, M, pts[i].x, pts[i].y, b[i * 2].toFixed(2) + ', ' + b[i * 2 + 1].toFixed(2));
  }
  function drawHold(ctx, M) {
    const g = frame(ctx, M, 0, 1), gx = g.gx, gy = g.gy;
    ctx.strokeStyle = M.c.hold; ctx.lineWidth = M.line; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(gx(0), gy(0)); ctx.lineTo(gx(1), gy(0)); ctx.lineTo(gx(1), gy(1)); ctx.stroke();
    ends(ctx, M, g, M.neu ? M.c.end : M.c.knob);
  }
  /* The heights that hold a curve that is worked out and not drawn by hand: 0 to 1, or as far as it and its points go. */
  function fitOf(fn, ys) {
    let lo = 0, hi = 1; const take = y => { if (Number.isFinite(y)) { if (y < lo) lo = y; if (y > hi) hi = y; } };
    for (let i = 0; i <= 160; i++) take(fn(i / 160));
    (ys || []).forEach(take);
    if (lo >= -1e-6 && hi <= 1 + 1e-6) return { lo: 0, hi: 1 };
    const pad = (hi - lo) * 0.08; return { lo: lo - pad, hi: hi + pad };
  }
  function drawNamed(ctx, M, fn) {   // a Bounce or an Elastic of an older project: a curve without points
    const v = fitOf(fn), g = frame(ctx, M, v.lo, v.hi); trace(ctx, M, g, fn, 200, M.c.curve); ends(ctx, M, g, M.c.end);
  }
  /* A Bounce or a Steps preset. Its points stand where the preset says (js/eases.js `at`), so what he sees and what a drag reads can
     never disagree. While he holds one, the heights stay as they were when he took it, only open further when the point needs it and do not close again under the finger;
     when he lets go they settle on the new curve in a short glide. */
  function drawEz(ctx, M, P, prm) {
    const at = (P.points || []).map(pt => pt.at(prm)), fn = x => P.fn(x, prm), fit = fitOf(fn, at.map(a => a.y));
    let v = fit;
    if (drag && at[drag.i]) v = opened(at[drag.i].y, at[drag.i].y);
    else if (glide) { const f = part(); v = { lo: mix(glide.from.lo, fit.lo, f), hi: mix(glide.from.hi, fit.hi, f) }; if (f >= 1) glide = null; }
    const g = frame(ctx, M, v.lo, v.hi), gx = g.gx, gy = g.gy, c = M.c;
    trace(ctx, M, g, fn, Math.max(160, Math.round(M.W / M.k * 1.5)), c.curve);
    ends(ctx, M, g, c.end);
    (P.points || []).forEach((pt, i) => {
      const a = at[i], px = gx(clamp(a.x, 0, 1)), py = gy(a.y);
      if (pt.rail === 'h') leg(ctx, gx(0), py, gx(1), py, c.rail, 1.2 * M.k, [4 * M.k, 4 * M.k]);
      else if (pt.rail) leg(ctx, px, gy(Math.max(v.lo, 0)), px, gy(Math.min(v.hi, 1.3)), c.rail, 1.2 * M.k, [4 * M.k, 4 * M.k]);
      else if (pt.stalk) leg(ctx, px, py, px, gy(P.fn(clamp(a.x, 0, 1), prm)), c.lead, 1.6 * M.k);   // a short leader back to the curve, so a point floating off it still reads as attached
      knob(ctx, M, i, px, py, drag && drag.i === i ? c.ezHeld : c.ez, c.ezEdge);
    });
    shown = { bez: null, lo: v.lo, hi: v.hi };
  }
  function opened(lo, hi) { const w = drag.view; return (drag.view = { lo: Math.min(w.lo, lo), hi: Math.max(w.hi, hi) }); }   // the heights under a held point: wider, never narrower
  const mix = (a, b, f) => a + (b - a) * f;
  function part() { const t = clamp((performance.now() - glide.t0) / 170, 0, 1); return 1 - Math.pow(1 - t, 3); }
  /* One curve turns into the next in a sixth of a second instead of jumping: a named curve picked, a graph pasted, Overshoot on or off. */
  function glideFrom(was) {
    glide = null; if (!was || !canvas || !canvas.isConnected || !look() || calm() || typeof requestAnimationFrame !== 'function') return;
    glide = { t0: performance.now(), from: was }; const step = () => { if (!glide) return; draw(); if (glide) requestAnimationFrame(step); }; requestAnimationFrame(step);
  }
  function draw() {
    if (!canvas || !cur.kfs.length) return;
    const M = sizes(), ctx = canvas.getContext('2d'), P = curPresetDef(), prm = curParams();
    if (P && prm) { drawEz(ctx, M, P, prm); return; }
    if (curIsHold()) { glide = null; shown = null; drawHold(ctx, M); return; }
    if (curIsCurve()) { glide = null; shown = null; drawNamed(ctx, M, FM.EASES[cur.kfs[0].e]); return; }
    let b = bezOf(cur.kfs[0]), v = bezView(b);
    if (drag) v = opened(v.lo, v.hi);
    else if (glide) {
      const f = part(), w = glide.from; v = { lo: mix(w.lo, v.lo, f), hi: mix(w.hi, v.hi, f) };
      if (w.bez) b = b.map((n, i) => mix(w.bez[i], n, f));
      if (f >= 1) glide = null;
    }
    drawBez(ctx, M, b, v); shown = { bez: b, lo: v.lo, hi: v.hi };
  }
  let queued = 0;
  function queueDraw() { if (!queued) queued = requestAnimationFrame(() => { queued = 0; draw(); }); }   // one picture a frame, however many times a finger reports

  /* ═══ OVERSHOOT (#1404) ════════════════════════════════════════════════════════════════════════════
     Ezra: *"there's no way for you to enable overshoot where you can make the graph go over so that when it gets to the end it
     bounces back … It should be something you can easily enable or disable and the layout should enable you to easily be able to
     drag the points to where you need them to be"*. Off: a point stops at the two lines. On: there is room above and under them, the
     same room for every curve, and both points go anywhere in it. It lights by itself for a curve that already goes over. Switched
     off it takes such a curve back between the lines, in one undo step, and switched on again it gives it back. */
  const OVER = { lo: -0.6, hi: 1.6, min: -1.5, max: 2.5 };
  let overOn = false, overAt = '', overMem = null;
  function overKept() { try { return localStorage.getItem('fm.easeOver') === '1'; } catch (e) { return false; } }
  function goesOver(kf) { if (!kf || kf.ez || kf.e === 'hold' || (!kf.bez && CURVE_EASES.indexOf(kf.e) >= 0)) return false; const b = bezOf(kf); return b[1] < -1e-6 || b[1] > 1 + 1e-6 || b[3] < -1e-6 || b[3] > 1 + 1e-6; }
  function canOver() { return !!cur.kfs.length && !curPresetDef() && !curIsHold() && !curIsCurve(); }
  function bezView(b) { return overOn ? { lo: Math.min(OVER.lo, b[1], b[3]), hi: Math.max(OVER.hi, b[1], b[3]) } : { lo: 0, hi: 1 }; }
  function setOver(on) {
    if (noKeys() || !canOver()) return;
    done(); const was = shown; let changed = false;
    if (!on) {
      overMem = cur.kfs.filter(goesOver).map(kf => ({ kf: kf, e: kf.e, bez: kf.bez ? kf.bez.slice() : null, now: null }));
      overMem.forEach(m => { const b = bezOf(m.kf); b[1] = clamp(b[1], 0, 1); b[3] = clamp(b[3], 0, 1); m.kf.bez = b; m.kf.e = 'custom'; m.now = b.join(); changed = true; });
    } else if (overMem && overMem.length && overMem.every(m => cur.kfs.indexOf(m.kf) >= 0 && m.kf.e === 'custom' && m.kf.bez && m.kf.bez.join() === m.now && !m.kf.ez)) {
      overMem.forEach(m => { m.kf.e = m.e; if (m.bez) m.kf.bez = m.bez; else delete m.kf.bez; changed = true; }); overMem = null;
    }
    overOn = on; try { localStorage.setItem('fm.easeOver', on ? '1' : '0'); } catch (e) {}
    if (changed) FM.requestRender();
    redraw(); glideFrom(was);
    if (changed && FM.history) FM.history.commit();
  }

  // Mini preview for a PARAMETERISED preset's button — the same fn the graph uses, at its defaults,
  // so a preset's icon is always a true miniature of what picking it will give you.
  function glyphBox(cv, ink) {   // the canvas made ready: how much bigger than 30 x 22 it is, and where 0 and 1 stand
    const neu = look(), s = neu ? Math.min(4, Math.max(2, Math.ceil(window.devicePixelRatio || 1))) : 1, ctx = cv.getContext('2d');
    if (cv.width !== 30 * s) { cv.width = 30 * s; cv.height = 22 * s; }
    const W = cv.width, H = cv.height, p = 4 * s, gx = x => p + x * (W - 2 * p), gy = y => (H - p) - y * (H - 2 * p);
    ctx.clearRect(0, 0, W, H); ctx.strokeStyle = ink || __glC('#c2cee0'); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (neu) { ctx.save(); ctx.globalAlpha = .28; ctx.lineWidth = s; [0, 1].forEach(v => { ctx.beginPath(); ctx.moveTo(gx(0) - s, gy(v)); ctx.lineTo(gx(1) + s, gy(v)); ctx.stroke(); }); ctx.restore(); }
    ctx.lineWidth = 2 * s; return { ctx: ctx, gx: gx, gy: gy };
  }
  function drawEzGlyph(cv, P, ink) {   // `ink`: a colour to draw in instead of the glyph's own (#1255 IE2, the kinds of curve)
    const g = glyphBox(cv, ink), ctx = g.ctx; ctx.beginPath();
    for (let i = 0; i <= 60; i++) { const x = i / 60, y = clamp(P.fn(x, P.defaults), -0.25, 1.25), px = g.gx(x), py = g.gy(y); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    ctx.stroke();
  }

  // Mini preview for a preset glyph button.
  function drawGlyph(cv, key, ink) {   // `ink`: as drawEzGlyph's
    const g = glyphBox(cv, ink), ctx = g.ctx, gx = g.gx, gy = g.gy; ctx.beginPath();
    if (key === 'hold') { ctx.moveTo(gx(0), gy(0)); ctx.lineTo(gx(1), gy(0)); ctx.lineTo(gx(1), gy(1)); }
    else {
      const b = FM.EASE_PRESETS[key], fn = CURVE_EASES.indexOf(key) >= 0 && FM.EASES && FM.EASES[key] ? FM.EASES[key] : x => FM.bezierAt(b[0], b[1], b[2], b[3], x);
      for (let i = 0; i <= 40; i++) { const x = i / 40, px = gx(x), py = gy(clamp(fn(x), -0.2, 1.2)); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
    }
    ctx.stroke();
  }

  // getProp(k) returns the animatable prop object for key k (layer.transform[k] for transform modes,
  // or e.g. () => layer.volume for the audio panel). Lets this editor drive ANY keyframed prop.
  /* WHICH SEGMENT OF WHICH CHANNEL AN EASING PRESET LANDS ON.
   *
   * One keyframe per animated channel of the mode — the segment the playhead is inside. The catch is
   * the fallback for a playhead that is PAST a channel's last keyframe: it clamps to that channel's
   * final segment. For a single-property editor that is exactly right ("edit the last segment"). This
   * editor edits every channel of a mode TOGETHER, so a channel whose animation finished long before
   * the playhead was having an old, already-played segment rewritten — and the canvas only ever draws
   * kfs[0], so nothing on screen showed it happening.
   * Measured: with x keyed at 0/1/2s and y keyed at 0/0.5s, the playhead at 1.5s and Bounce picked,
   * y's 0→0.5s move became Bounce as well. The layer's vertical motion changed shape in preview and
   * export without being asked for or shown.
   *
   * So a channel that has already ENDED is dropped — unless every channel has, in which case there is
   * no live segment anywhere and "the last one" is the only sensible reading, which is what the
   * single-property case has always relied on. That guard matters more since MODE_PROPS.rotate grew
   * to three channels: more channels means more chances one of them finished early. */
  function pickKfs(getProp, propKeys) {
    const props = propKeys.filter(k => { const p = getProp(k); return FM.isAnimated(p) && p.kf.length >= 2; });
    const t = FM.time, picked = [];
    const eps = FM._halfFrame ? FM._halfFrame() : 1e-3;   // #1197: the key a lit diamond stands on, so an ease picked there bends the move INTO it
    props.forEach(k => {
      const kf = getProp(k).kf;
      let idx = kf.findIndex(x => x.t >= t - eps);
      const ended = idx < 0;                                          // playhead is past this channel's last key
      /* bughunt5 #10: the mirror case. A channel whose FIRST key is still ahead of the playhead has no segment under it
         either: its first segment is a move that has not started, and the canvas draws only kfs[0], so re-easing it is the
         same invisible edit as re-easing a finished one (x keyed 0 to 2 s, y keyed 3 to 4 s, playhead at 1 s: Bounce bent the
         drop at 3 s too). Strict, so a channel whose first key sits AT the playhead is still live. When NO channel is live
         nothing changes: in a gap the channels still ahead are eased (as before), and past everything all of them. */
      const notStarted = !ended && t < kf[0].t - eps;
      if (idx < 1) idx = (t <= kf[0].t + eps) ? 1 : kf.length - 1;   // epsilon on the fallback too — a playhead a hair past kf[0] used to select the LAST segment
      if (idx > kf.length - 1) idx = kf.length - 1;
      picked.push({ k: k, kf: kf[idx], ended: ended, notStarted: notStarted });
    });
    const live = picked.filter(p => !p.ended && !p.notStarted);
    const ahead = picked.filter(p => p.notStarted);
    const use = live.length ? live : ahead.length ? ahead : picked;
    return { keys: use.map(p => p.k), kfs: use.map(p => p.kf) };
  }
  // Suite seams: the mode→channel table and the segment picker are where both of these bugs lived.
  FM._easeModeProps = MODE_PROPS;
  FM._pickEaseKfs = pickKfs;

  /* ---- parameterised families (v5.47) --------------------------------------------------------
   * A keyframe carrying `ez` belongs to the Bounce or Steps family; anything else is the Bezier
   * family, which keeps its two draggable handles exactly as before. The editor knows nothing about
   * any individual preset: it asks the preset where its points SIT and hands a drag straight back to
   * it (see js/eases.js), so adding a preset never touches this file. */
  function curEz() { return cur.kfs.length ? cur.kfs[0].ez : null; }
  function curFamKey() {
    const z = curEz();
    const F = z && FM.easeFamily ? FM.easeFamily(z.fam) : null;
    if (F && !F.bez) return z.fam;
    // A plain kf.e === 'hold' is a STEP. It is not stored as `ez` (and must not be — every older
    // project and evalProp already read the string), but the rail it belongs on is Steps, so that is
    // the family the editor reports for it.
    return curIsHold() ? 'steps' : 'bezier';
  }
  function curPresetDef() { const z = curEz(); return z && FM.easePreset ? FM.easePreset(z.fam, z.preset) : null; }
  function curParams() { const z = curEz(), P = curPresetDef(); return P ? Object.assign({}, P.defaults, z.p || {}) : null; }

  function applyEzPreset(famKey, presetKey) {
    if (noKeys()) return;   // #1385 E1: no keyframes, no curve to change, so no write and no undo step
    const P = FM.easePreset(famKey, presetKey); if (!P) return;
    done(); overMem = null;
    cur.kfs.forEach(kf => {
      kf.ez = { fam: famKey, preset: presetKey, p: Object.assign({}, P.defaults) };
      delete kf.bez;
      // Leave a plain named ease behind as well. A build that predates `ez` — or any reader that
      // ignores it — then gets a sane curve instead of a linear one, rather than the project quietly
      // losing its easing on a round trip.
      kf.e = 'easeInOut';
    });
    glide = null; FM.requestRender(); redraw(); if (FM.history) FM.history.commit();
  }
  function applyFamily(famKey) {
    if (noKeys()) return;   // #1385 E1
    const F = FM.easeFamily(famKey); if (!F) return;
    done();
    if (F.bez) { cur.kfs.forEach(kf => { delete kf.ez; }); applyPreset('easeInOut'); return; }
    applyEzPreset(famKey, F.presets[0].key);
  }
  function setEzParams(np) { cur.kfs.forEach(kf => { if (kf.ez) kf.ez.p = Object.assign({}, np); }); }

  // Fill the inner rail with the ACTIVE family's presets. Rebuilt rather than shown/hidden, because
  // the two families hold different numbers of presets and a stale button would still be clickable.
  let _railFam = null;
  function buildPresetRail(famKey) {
    if (!presetWrap || _railFam === famKey) return;
    _railFam = famKey;
    presetWrap.innerHTML = '';
    const F = FM.easeFamily(famKey);
    if (!F || F.bez) {
      PRESETS.forEach(pr => {
        const b = document.createElement('button'); b.className = 'es-preset'; b._key = pr.key; b.title = pr.label;
        const cv = document.createElement('canvas'); cv.width = 30; cv.height = 22; b.appendChild(cv); drawGlyph(cv, pr.key); b._glyph = ink => drawGlyph(cv, pr.key, ink);
        b.addEventListener('click', () => applyPreset(pr.key));
        presetWrap.appendChild(b);
      });
      return;
    }
    F.presets.forEach(P => {
      const b = document.createElement('button'); b.className = 'es-preset'; b._key = P.key; b.title = P.label;
      const cv = document.createElement('canvas'); cv.width = 30; cv.height = 22; b.appendChild(cv); drawEzGlyph(cv, P); b._glyph = ink => drawEzGlyph(cv, P, ink);
      b.addEventListener('click', () => applyEzPreset(famKey, P.key));
      presetWrap.appendChild(b);
    });
    // HOLD lives at the end of the Steps rail. It is the one step this app had before the families
    // existed, it is still written as the plain string kf.e = 'hold' that every older project uses,
    // and it is the reason the Steps rail is where curFamKey() sends a held keyframe.
    if (famKey === 'steps') {
      const b = document.createElement('button'); b.className = 'es-preset'; b._key = 'hold'; b.title = LEGACY_LABELS.hold;
      const cv = document.createElement('canvas'); cv.width = 30; cv.height = 22; b.appendChild(cv); drawGlyph(cv, 'hold'); b._glyph = ink => drawGlyph(cv, 'hold', ink);
      b.addEventListener('click', () => applyPreset('hold'));
      presetWrap.appendChild(b);
    }
  }

  /* ═══ THE GRAPH CLIPBOARD (queue 623) ═════════════════════════════════════════════════════════
   * One curve, held by value. Its own slot rather than the app's layer clipboard — see the note on the
   * buttons for why. Exported whole so the suite can drive it without the DOM: the CONTRACT here is
   * "a copied graph reproduces itself on any other property", and that is testable without a panel.
   *
   * WHAT A CURVE IS, and why all three fields travel together:
   *   kf.ez  = { fam, preset, p }  a family preset and its parameters (Bounce / Elastic / Steps)
   *   kf.bez = [x1,y1,x2,y2]       hand-dragged cubic handles
   *   kf.e   = 'easeInOut' | 'hold' | 'custom' | …   the named ease, and the legacy Hold
   * Which fields are SET is the mode. Every read site in this file and in evalProp decides what to
   * draw by their presence — `curFamKey` returns 'steps' for a plain kf.e === 'hold', and every
   * "is a preset active?" check tests for the ABSENCE of kf.bez. So a paste that leaves a stale field
   * behind does not merely look wrong, it makes the editor disagree with the renderer. */
  let _clip = null;
  FM.graphClip = {
    // Deep enough that later edits to the source keyframe cannot reach into the clipboard: `p` is a
    // parameter bag the editor mutates in place while you drag a slider.
    read(kf) {
      if (!kf) return null;
      const g = { e: kf.e || null, bez: kf.bez ? kf.bez.slice() : null, ez: null };
      if (kf.ez) g.ez = { fam: kf.ez.fam, preset: kf.ez.preset, p: Object.assign({}, kf.ez.p || {}) };
      // A keyframe with none of the three is a linear default — copying it is legal and pastes linear.
      return g;
    },
    set(g) { _clip = g || null; },
    get() {
      if (!_clip) return null;
      // Hand out a COPY. Pasting the same graph into four properties must not give them one shared
      // parameter bag that they then all mutate together.
      return this.read({ e: _clip.e, bez: _clip.bez, ez: _clip.ez });
    },
    has() { return !!_clip; },
    clear() { _clip = null; },
    /* The whole point: write all three fields deliberately so the destination cannot end up half in
       one mode and half in another. Mirrors applyEzPreset / applyBez / applyPreset exactly. */
    applyTo(kf, g) {
      if (!kf || !g) return false;
      if (g.ez) {
        kf.ez = { fam: g.ez.fam, preset: g.ez.preset, p: Object.assign({}, g.ez.p || {}) };
        delete kf.bez;                       // a family preset and custom handles cannot both be true
        // Same fallback applyEzPreset leaves: a reader that ignores `ez` gets a sane curve, not linear.
        kf.e = g.e && g.e !== 'custom' ? g.e : 'easeInOut';
        return true;
      }
      delete kf.ez;
      if (g.bez) { kf.bez = g.bez.slice(); kf.e = 'custom'; return true; }
      delete kf.bez;
      kf.e = g.e || 'easeInOut';             // covers the named eases AND the legacy 'hold' step
      return true;
    },
  };

  function syncClipUI() {
    if (pasteBtn) pasteBtn.classList.toggle('is-armed', FM.graphClip.has());
  }

  /* `ez` goes, as applyPreset, applyEzPreset and graphClip.applyTo already clear the other mode (#1208): in Move mode X and
     Y keyed at different times share the graph, the canvas draws only kfs[0], and a Bounce left on the other channel's key kept
     bouncing — evalProp reads `ez` first — while the graph showed his Cubic Bezier. */
  function applyBez(bez) { cur.kfs.forEach(kf => { kf.bez = bez.slice(); kf.e = 'custom'; delete kf.ez; }); }
  function applyPreset(key) {
    // Store only the named easing (delete any custom bez). evalProp + bezOf both resolve a named
    // ease from kf.e, and every "is a preset active?" read site checks for the ABSENCE of kf.bez —
    // so writing bez here was what stopped presets highlighting and broke the label/carousel. (#4,#5)
    // `ez` goes too: picking Hold off the Steps rail while a Steps preset is live has to actually
    // land on Hold, and curPresetDef() reads `ez` first — leaving it behind meant the click drew
    // the old parameterised curve back over the step.
    if (noKeys()) return;   // #1385 E1
    done(); overMem = null; const was = shown;
    cur.kfs.forEach(kf => { kf.e = key; delete kf.bez; delete kf.ez; });
    FM.requestRender(); redraw(); glideFrom(was); if (FM.history) FM.history.commit();
  }
  function curIsHold() { return cur.kfs.length && cur.kfs[0].e === 'hold'; }
  function curIsCurve() { return cur.kfs.length && !cur.kfs[0].bez && CURVE_EASES.indexOf(cur.kfs[0].e) >= 0; }

  /* #1255 IE2: under the new look the kinds of curve are chips, and the chosen one is a paper chip in Dark and an ink chip in
     Light, so a drawing in its own fixed light ink would vanish on it. Each kind's curve is drawn in its chip's own word
     colour instead, read from the page, and drawn again whenever that colour changes (the chosen kind moves, the look
     changes). The colour exists only once the editor is in the page; built and drawn before the inspector mounts it, the
     first pass waits a frame. With the look off nothing here runs, and the drawings are today's. */
  let _inkWait = 0;
  function inkFams() {
    if (!famWrap || !(FM.newLook && FM.newLook.on && FM.newLook.on())) return;
    if (!famWrap.isConnected) {
      if (!_inkWait) _inkWait = requestAnimationFrame(() => { _inkWait = 0; if (famWrap && famWrap.isConnected) inkFams(); });
      return;
    }
    [].concat([].slice.call(famWrap.children), presetWrap ? [].slice.call(presetWrap.children) : []).forEach(b => {
      if (!b._glyph) return;
      const ink = getComputedStyle(b.querySelector('.es-fam-lbl') || b).color;
      if (ink && ink !== b._ink) { b._ink = ink; b._glyph(ink); }
    });
  }

  /* #1385 E1: with no keyframes the kinds of curve and the presets have nothing to change, so they read dimmed and say so
     (they already did nothing; the presets alone were faded).
     #1389 (11): and Loop. The words over the graph's empty place say what is missing and where the ◆ is (on the page behind this one), and a press of anything dimmed says it once more. */
  function dimRails(off) {
    dimOne(overBtn, off); if (overBtn) overBtn.style.opacity = off && overBtn.parentNode === famWrap ? '1' : '';   // that row is faded whole
    [famWrap, loopBtn, copyBtn, pasteBtn].forEach(b => { if (b) b.style.opacity = off ? '.4' : ''; });
    [famWrap, presetWrap].forEach(w => { if (w) [].forEach.call(w.children, b => dimOne(b, off)); });
    [loopBtn, copyBtn, pasteBtn].forEach(b => dimOne(b, off));   // Copy and Paste say it in their own words
  }
  function dimOne(b, off) { if (!b) return; b.classList.toggle('dim', off); if (off) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
  function howTo() {
    const one = !!cur.get && (cur._propKeys || []).some(k => FM.isAnimated(cur.get(k)));
    return one ? 'One keyframe so far. Go back, tap ◆ at another moment, then shape the change between the two here.' : 'No keyframes yet. Go back, tap ◆ at two moments, then shape the change between them here.';
  }
  function noKeys() {   // true: nothing to change, and he has been told
    if (cur.kfs.length) return false;
    if (FM.toast) FM.toast(howTo());
    return true;
  }
  /* …and the Full editor says only what is missing (Ezra, 23 Dec: no explanations); the Simple editor keeps its sentence until a release of its own. */
  const howToSentence = howTo;
  howTo = () => { const s = howToSentence(); return !FM.fullEditor() ? s : /^One/.test(s) ? 'Needs a second keyframe' : 'Needs two keyframes'; };
  /* THE NAMED CURVE THIS KEYFRAME IS, WHOEVER WROTE IT (#1404): the timeline's own menu writes a curve's numbers beside its name, and the
     list here lit nothing for it, so one curve had two names in two places. */
  function namedKey(kf) {
    if (!kf || kf.ez) return null;
    if (!kf.bez) return kf.e || 'linear';
    const p = PRESETS.filter(q => FM.EASE_PRESETS[q.key].every((v, i) => Math.abs(v - kf.bez[i]) < 0.005))[0]; return p ? p.key : null;
  }
  const LOOPS = { none: 'Loop: off', cycle: 'Loop: cycle', pingpong: 'Loop: ping-pong' };   // the timeline menu's own words
  function drawn(inner) { return '<svg class="es-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>'; }
  function loopFace(m) { return m === 'pingpong' ? (look() ? drawn('<path d="M4.5 9h15M16 5.5L19.5 9M19.5 15h-15M8 18.500L4.5 15"/>') : '&#8644;') : (look() && FM.REPEAT_ICO ? drawn(FM.REPEAT_ICO) : '&#8635;'); }
  function redraw() { sync(); if (canvas && !cur.kfs.length) { if (overBtn) { overBtn.classList.remove('on'); overBtn.setAttribute('aria-checked', 'false'); } overRoom(false); } draw(); }
  let said = '';   // what sync() last wrote, so a drag and a playing clip do not write it again
  const markOf = () => cur.kfs.map(kf => [kf.e, kf.bez ? kf.bez.join() : '', kf.ez ? JSON.stringify(kf.ez) : ''].join('|')).join('/') + '#' + (cur.get && cur.keys.length ? (cur.get(cur.keys[0]) || {}).loopMode || 'none' : '');
  function sync() {
    if (!canvas) return;
    readInk(); said = markOf();
    if (!cur.kfs.length) { hint.textContent = howTo(); hint.style.display = ''; canvas.style.display = 'none'; presetWrap.style.opacity = '.4'; dimRails(true); if (carLabel) carLabel.textContent = ''; return; }
    hint.style.display = 'none'; canvas.style.display = ''; presetWrap.style.opacity = '1'; dimRails(false);
    if (cur.kfs.some(goesOver)) overOn = true;   // Overshoot and Anticipate need the room, so the switch lights with them; X and Y can share a graph and only one of them go over
    const Pdef = curPresetDef();

    // the two rails: which FAMILY is on, and which of its presets
    const famKey = curFamKey();
    if (famWrap) [].forEach.call(famWrap.children, b => { if (b._key) b.classList.toggle('on', b._key === famKey); });
    buildPresetRail(famKey);
    const activeKey = Pdef ? Pdef.key : (curIsHold() ? 'hold' : namedKey(cur.kfs[0]));
    [].forEach.call(presetWrap.children, b => b.classList.toggle('on', b._key === activeKey));
    inkFams();
    // LEGACY_LABELS before PRESETS: hold/bounce/elastic are no longer on the bezier rail, so without
    // it a keyframe carrying one of those strings read as a curve drawn by hand.
    if (carLabel) carLabel.textContent = Pdef ? Pdef.label : LEGACY_LABELS[activeKey] || (PRESETS.find(p => p.key === activeKey) || {}).label || 'Custom';
    /* #1255 S70 (the logger's check of aae1bdbe, fold-in 10): the curve's name rides on the graph too (data-name), where IE-REC desk
       draws it, inside the graph's top-left; only the look's inspector card shows it there (tools/look/layout/inspector.css) */
    if (carLabel && canvas && canvas.parentNode && canvas.parentNode.dataset) canvas.parentNode.dataset.name = carLabel.textContent;
    if (loopBtn) {
      const fp = cur.get && cur.keys.length ? cur.get(cur.keys[0]) : null, lm = (fp && fp.loopMode) || 'none', t = LOOPS[lm] || LOOPS.none;
      loopBtn.classList.toggle('on', lm !== 'none'); loopBtn.title = t; loopBtn.setAttribute('aria-label', t);
      if (loopBtn._face !== lm) { loopBtn._face = lm; loopBtn.innerHTML = loopFace(lm); }   // there and back has a picture of its own: it looked like Loop pressed twice
    }
    if (overBtn) { const can = canOver(); dimOne(overBtn, !can); overBtn.classList.toggle('on', can && overOn); overBtn.setAttribute('aria-checked', can && overOn ? 'true' : 'false'); }
    overRoom(canOver() && overOn);
  }
  function overRoom(on) {   // the graph stands taller while there is room past its lines (the look's css); a phone's sheet is then laid again
    if (!wrapEl || wrapEl.classList.contains('es-over-on') === on) return;
    wrapEl.classList.toggle('es-over-on', on);
    if (wrapEl.isConnected && FM._hugSeam && FM._hugSeam.redock) FM._hugSeam.redock();
  }

  /* ═══ A POINT IS HELD (#1404) ═════════════════════════════════════════════════════════════════════════
     A press takes the nearest point, from anywhere on the graph, and moves NOTHING; the point then goes as far as the finger goes, and
     from where it stood. (It jumped under the finger, which hid it; a press that shook by a pixel changed the curve.) One finger holds
     one point: a second one neither moves it nor lets it go. While it is held the clip may play on without another pair of keyframes
     coming under the finger. The two lines catch it softly, unless the magnet is off (#620).
     A HOLD ENDS IN ONE OF TWO WAYS. He lets go, or presses something else on the page (done): what he drew stays, one step to undo.
     Or it is taken from him (cancelDrag): a call, an undo, the page left, a layer locked or deleted under it. Then the curve is put back
     as it was and there is no step: a curve half drawn is nobody's. (It stayed as it was at that moment, and after an undo the finger
     that was still down went on writing into the curve that had just come back.) */
  function perPx() { const w = canvas.clientWidth, h = canvas.clientHeight; return { x: w > 0 ? canvas.width / w : 1, y: h > 0 ? canvas.height / h : 1 }; }   // the canvas's pixels to one of the page's
  function nearest(e, reach) {
    const r = canvas.getBoundingClientRect(), s = perPx(), mx = (e.clientX - r.left - (canvas.clientLeft || 0)) * s.x, my = (e.clientY - r.top - (canvas.clientTop || 0)) * s.y;
    let best = -1, bd = reach * Math.max(s.x, s.y);
    pts.forEach((q, i) => { const d = Math.hypot(q.x - mx, q.y - my); if (d <= bd) { bd = d; best = i; } });
    return best;
  }
  function take(e) {
    if (!cur.kfs.length || e.button > 0) return;
    if (drag && drag.cv === canvas && (!e.isPrimary || (e.pointerId !== drag.id && gripped()))) { e.preventDefault(); return; }   // a second finger, or a finger while the mouse holds it
    if (drag) letGo();   // the first finger of a new touch: the old one ended without a word
    glide = null; draw();
    const i = nearest(e, 1e6); if (i < 0) return;   // Hold, and a Bounce of an older project, have no points
    e.preventDefault();
    const M = sizes(), s = perPx(), P = curPresetDef(), b = P ? null : bezOf(cur.kfs[0]), a = P ? P.points[i].at(curParams()) : null;
    drag = { id: e.pointerId, i: i, mouse: e.pointerType === 'mouse', x0: e.clientX, y0: e.clientY, at: P ? { x: a.x, y: a.y } : { x: b[i * 2], y: b[i * 2 + 1] }, view: { lo: view.lo, hi: view.hi },
      sx: s.x / (M.W - 2 * M.pad), sy: (view.hi - view.lo) * s.y / (M.H - 2 * M.pad), on: false, cv: canvas,
      kept: cur.kfs.map(kf => ({ kf: kf, e: kf.e, bez: kf.bez ? kf.bez.slice() : null, ez: kf.ez ? JSON.parse(JSON.stringify(kf.ez)) : null })) };
    try { canvas.setPointerCapture(e.pointerId); } catch (er) {}
    canvas.style.cursor = 'grabbing'; draw();
  }
  function gripped() { try { return canvas.hasPointerCapture(drag.id); } catch (er) { return false; } }
  function live(kf) { return (cur._propKeys || []).some(k => { let p = null; try { p = cur.get(k); } catch (er) {} return !!(p && p.kf && p.kf.indexOf(kf) >= 0); }); }   // still one of the layer's own: an undo or a friend's edit puts others in their place, or takes the whole setting away
  function holds() { return drag.cv === canvas && canvas.isConnected && drag.kept.every(m => cur.kfs.indexOf(m.kf) >= 0 && live(m.kf)); }
  function done() { if (drag) letGo(); }
  function cancelDrag() {
    if (!drag) return;
    const was = drag; drag = null; caught = null; hot = -1; glide = null; if (canvas) canvas.style.cursor = '';
    if (was.on) {
      was.kept.forEach(m => { const kf = m.kf; if (m.e === undefined) delete kf.e; else kf.e = m.e; if (m.bez) kf.bez = m.bez; else delete kf.bez; if (m.ez) kf.ez = m.ez; else delete kf.ez; });
      FM.requestRender();
    }
    if (was.late) pickNow();
    if (canvas && canvas.isConnected) redraw();
  }
  function moveTo(e) {
    if (!drag) { if (canvas && e.target === canvas && e.pointerType === 'mouse' && cur.kfs.length) { const i = nearest(e, 16); if (i !== hot) { hot = i; canvas.style.cursor = i < 0 ? '' : 'grab'; draw(); } } return; }
    if (e.pointerId !== drag.id) return;
    if (!holds()) { cancelDrag(); return; }
    if (drag.mouse && e.buttons === 0) { letGo(); return; }   // let go where this page never heard of it: over another window, in another tab
    let dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.on) {
      const d = Math.hypot(dx, dy), slop = drag.mouse ? 1.5 : 4; if (d < slop) return;
      drag.on = true; overMem = null; drag.x0 += dx / d * slop; drag.y0 += dy / d * slop; dx = e.clientX - drag.x0; dy = e.clientY - drag.y0;
    }
    const x = clamp(drag.at.x + dx * drag.sx, 0, 1); let y = drag.at.y - dy * drag.sy;
    const P = curPresetDef(), prm = curParams();
    if (P && prm) { if (!P.points[drag.i]) { cancelDrag(); return; } setEzParams(Object.assign({}, prm, P.points[drag.i].drag(prm, x, y))); }
    else {
      if (!cur.kfs.length) return;
      y = overOn ? clamp(y, OVER.min, OVER.max) : clamp(y, 0, 1); caught = null;
      if (overOn && (!FM._magnetOn || FM._magnetOn())) [0, 1].forEach(l => { if (Math.abs(y - l) < 5 * drag.sy) { y = l; caught = l; } });
      const b = bezOf(cur.kfs[0]); b[drag.i * 2] = r3(x); b[drag.i * 2 + 1] = r3(y); applyBez(b);
    }
    FM.requestRender(); queueDraw();
    const kf = cur.kfs[0]; if (drag.name !== (drag.name = String(namedKey(kf)))) sync();   // the list and the name beside the graph, only when they change
  }
  function letGo(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    if (!holds()) { cancelDrag(); return; }
    const was = drag; drag = null; caught = null; if (!was.mouse) hot = -1; if (canvas) canvas.style.cursor = hot < 0 ? '' : 'grab';
    if (was.on && FM.history) FM.history.commit();
    const from = shown; if (was.late) pickNow();
    redraw(); if (was.on && from && shown && (Math.abs(from.lo - shown.lo) > 1e-6 || Math.abs(from.hi - shown.hi) > 1e-6)) glideFrom(from);   // the heights settle on the new curve
  }
  window.addEventListener('pointermove', moveTo);
  window.addEventListener('pointerup', letGo);
  window.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) cancelDrag(); });   // an OS-cancelled touch must not leave the NEXT touch silently rewriting the curve

  /* ═══ THE TENTH TOOL §8.7 ASKS FOR (queue 921 S0, review fix) ═════════════════════════════════════
   * FM.cancelGesturesOn lets go of every tool that has a grip on one layer when somebody else takes it
   * away — and the spec's list ends "…touchup, tracker or graph-editor". The graph editor was the one
   * it could not reach: both drags live in module-private variables and nothing here was exported that
   * clears them, so a held easing handle kept writing kf.bez through the window pointermove above, and
   * the release ran history.commit() — which is a diff — for a layer he had just been denied or that
   * had just been deleted.
   * stop() deliberately does NOT commit: the gesture is being taken away, not finished, so the curve goes back (cancelDrag). */
  FM.graphEditor = {
    isActive: function () { return drag !== null; },
    left: function () { if (drag && !(canvas && canvas.isConnected)) cancelDrag(); },   // the page is gone and no finger has moved since: what is half drawn must not ride along in the next step
    layerId: function () { return (cur && cur.layer && cur.layer.id) || null; },
    stop: function () { if (drag) { cancelDrag(); return; } caught = null; hot = -1; glide = null; if (canvas) canvas.style.cursor = ''; redraw(); },
    _state: function () { return { drag: drag && { i: drag.i, on: drag.on }, over: overOn, view: { lo: view.lo, hi: view.hi }, pts: pts.map(p => ({ x: p.x, y: p.y })), hot: hot, caught: caught, gliding: !!glide, pictures: pictures }; },   // for the suite
  };

  let ro = null;
  // Build the editor as an INLINE element (no full-screen overlay) so it sits in the same Move &
  // Transform bottom-sheet, exactly like [the reference app]. The inspector renders this as a sub-view and
  // owns the "‹ Position / Scale" back button.
  function buildEditorDom() {
    /* The page is drawn again while he holds a point (a picture that arrived, a clip that came to its end): the same keyframes go on under the same finger in the new graph; other ones (an undo, another
       layer, another setting) end the hold */
    if (drag) {
      if (drag.kept.every(m => live(m.kf))) { const mine = drag.kept.map(m => m.kf); if (mine.length !== cur.kfs.length || mine.some((kf, i) => kf !== cur.kfs[i])) { cur.kfs = mine; drag.late = true; } }
      else cancelDrag();
    }
    const wrap = wrapEl = document.createElement('div'); wrap.className = 'es-inline';

    const main = document.createElement('div'); main.className = 'es-main';
    const gwrap = document.createElement('div'); gwrap.className = 'es-graph';
    canvas = document.createElement('canvas'); canvas.className = 'es-canvas'; canvas.width = 320; canvas.height = 320; if (drag) { drag.cv = canvas; canvas.style.cursor = 'grabbing'; }
    hint = document.createElement('div'); hint.className = 'es-hint'; hint.style.display = 'none';
    canvas.addEventListener('pointerdown', take);
    canvas.addEventListener('pointerleave', () => { if (!drag && hot >= 0) { hot = -1; canvas.style.cursor = ''; draw(); } });
    hot = -1; glide = null; shown = null;
    if (ro) ro.disconnect(); ro = null;
    if (look() && typeof ResizeObserver === 'function') { const cv = canvas; ro = new ResizeObserver(() => { if (cv === canvas && cv.isConnected) { readInk(); draw(); } }); ro.observe(cv); }   // laid out, turned, or taller for the overshoot: drawn again at its real size
    gwrap.append(canvas, hint);

    presetWrap = document.createElement('div'); presetWrap.className = 'es-presets';
    // _railFam caches which family the rail was last FILLED for, so redraw() doesn't rebuild eight
    // buttons on every pointermove. It has to be cleared here: this is a brand-new, empty presetWrap,
    // and a stale cache made buildPresetRail return early and leave it that way. Measured — any
    // inspector.refresh() with the family unchanged (a keyframe toggle, the mobile sheet re-syncing)
    // came back with NO preset buttons at all.
    _railFam = null;
    // The FAMILY rail sits ABOVE the presets, the way [the reference app] nests them: pick the kind of graph first,
    // then which of its presets.
    famWrap = document.createElement('div'); famWrap.className = 'es-fams';
    (FM.EASE_FAMILIES || []).forEach(F => {
      const b = document.createElement('button'); b.className = 'es-fam'; b._key = F.key; b.title = F.label;
      const cv = document.createElement('canvas'); cv.width = 30; cv.height = 22; b.appendChild(cv);
      b._glyph = ink => { if (F.bez) drawGlyph(cv, 'easeInOut', ink); else drawEzGlyph(cv, F.presets[0], ink); };
      b._glyph();
      b.appendChild(Object.assign(document.createElement('span'), { className: 'es-fam-lbl', textContent: F.label }));
      b.addEventListener('click', () => { if (!cur.kfs.length || curFamKey() !== F.key) applyFamily(F.key); });   // dimmed, each of them says how to make the first keyframe
      famWrap.appendChild(b);
    });
    /* Overshoot: a name to press, lit while it is on. Under the look it stands beside the kinds of curve; with the look off it is their fourth button. */
    overBtn = document.createElement('button'); overBtn.className = 'es-over'; overBtn.textContent = 'Overshoot'; overBtn.title = 'Overshoot'; overBtn.setAttribute('role', 'switch');
    overBtn.addEventListener('click', () => setOver(!overOn));
    // The pager arrows are gone: every preset of the active family is on screen at once now, so a
    // one-at-a-time stepper was a second, slower way to do what the rail already does.
    // The name and the loop toggle sit BESIDE the graph, not in a row under it. Measured: as their own
    // row they cost 37px of panel height, and at Studio 1280x720 — a 231px band — that was more than
    // half of everything the graph had left (31px). Beside it they cost nothing: the graph is square,
    // so on every panel this app has there is spare WIDTH next to it and never spare height.
    const side = document.createElement('div'); side.className = 'es-side';
    carLabel = document.createElement('div'); carLabel.className = 'es-car-label';
    /* #1255 S70 (the logger's check of 2d759f4d, must 2): under the new look the three head buttons are DRAWN, as IE-REC draws them,
       not font characters (copy's character drew nothing at all: an empty square on the card, a gap on the phone). The loop is the
       app's one repeat sign (FM.REPEAT_ICO, js/inspector.js, which the toggles' Loop draws too); copy two overlapping rounded squares;
       paste a clipboard with a small curve on it. Fixed strings only. With the look off: today's characters. */
    const neuLook = !!(FM.newLook && FM.newLook.on && FM.newLook.on());
    const drawn = function (inner) { return '<svg class="es-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>'; };
    loopBtn = document.createElement('button'); loopBtn.className = 'es-loop'; loopBtn.innerHTML = neuLook && FM.REPEAT_ICO ? drawn(FM.REPEAT_ICO) : '&#8635;'; loopBtn.title = 'Loop';
    loopBtn._face = 'none'; loopBtn.innerHTML = loopFace('none'); loopBtn.title = LOOPS.none;
    loopBtn.addEventListener('click', () => {
      // Compute the next loop mode ONCE from the button's source-of-truth (keys[0], which redraw
      // also reads) and apply that same mode to every animated prop, so they stay in lockstep with
      // the highlight instead of drifting apart when they started mismatched. (#18)
      if (noKeys()) return;   // #1385 E1: nothing animated to loop, so no undo step
      done();
      const order = ['none', 'cycle', 'pingpong'];
      const first = cur.get(cur.keys[0]);
      const next = order[(order.indexOf((first && first.loopMode) || 'none') + 1) % order.length];
      cur.keys.forEach(k => { const p = cur.get(k); if (FM.isAnimated(p)) p.loopMode = next; });
      FM.requestRender(); redraw(); if (FM.history) FM.history.commit();
    });
    /* ═══ COPY / PASTE A GRAPH (queue 623) ═══════════════════════════════════════════════════════
     * Ezra: *"Add the ability to copy paste the graphing and be able to past a graph you made into
     * any other graph"*. His word is ANY — across properties, not just within one — so the clipboard
     * holds a curve, not a reference to where it came from.
     *
     * ⚠️ IT CARRIES THE MODE, NOT JUST THE NUMBERS, and that is the whole difficulty. A curve lives in
     * THREE fields and which ones are set IS the mode: `ez` for a family preset (Bounce/Elastic/Steps
     * and its parameters), `bez` for hand-dragged cubic handles, and the plain string `e` for a named
     * ease or a Hold. Copying the handles alone and pasting them onto a Steps graph would leave it
     * reading "Steps" while drawing a bezier — a curve he did not make. So paste writes all three
     * deliberately, clearing the ones that must not survive, exactly as applyEzPreset/applyBez do.
     *
     * ⚠️ ITS OWN CLIPBOARD, DELIBERATELY. The entry asks this to be decided rather than defaulted, and
     * a shared one is the wrong answer: the app's copy/paste surface carries LAYERS, and "paste a
     * graph over a layer" — or a layer into a graph — would be worse than not having the feature. A
     * curve and a layer are not interchangeable, so they do not share a slot. */
    copyBtn = document.createElement('button'); copyBtn.className = 'es-loop es-clip';
    if (neuLook) copyBtn.innerHTML = drawn('<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>');
    else copyBtn.textContent = '⧉';
    copyBtn.title = 'Copy this graph';
    /* the two toasts name the button by its word, and say it without a dash (rule 16), under the new look; today's with it off */
    const saysNew = () => !!(FM.newLook && FM.newLook.on && FM.newLook.on());
    copyBtn.addEventListener('click', () => {
      const g = FM.graphClip.read(cur.kfs[0]);
      if (!g) { if (FM.toast) FM.toast('Nothing to copy from this graph'); return; }
      FM.graphClip.set(g);
      if (FM.fullEditor()) { if (FM.toast) FM.toast('Graph copied'); } else   // the Simple editor's own words below
      if (FM.toast) FM.toast(saysNew() ? 'Graph copied: open another graph and paste' : 'Graph copied — open another one and paste');
      syncClipUI();
    });
    pasteBtn = document.createElement('button'); pasteBtn.className = 'es-loop es-clip';
    if (neuLook) pasteBtn.innerHTML = drawn('<path d="M9 4.5H7A1.5 1.5 0 0 0 5.5 6v13A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 17 4.5h-2"/><rect x="9" y="3" width="6" height="3" rx="1"/><path d="M8.5 16.5c3.5 0 3.5-6 7-6"/>');
    else pasteBtn.textContent = '⇥';
    pasteBtn.title = 'Paste the copied graph';
    pasteBtn.addEventListener('click', () => {
      const g = FM.graphClip.get();
      /* SAYS WHY when there is nothing to paste. An inert button is the silence this repo keeps
         finding at the bottom of "it doesn't work" reports (#603, #618, #619). */
      if (!g && FM.fullEditor()) { if (FM.toast) FM.toast('No graph copied yet'); return; }
      if (!g) { if (FM.toast) FM.toast(saysNew() ? 'No graph copied yet: press Copy on a graph first' : 'No graph copied yet — press ⧉ on a graph first'); return; }
      if (!cur.kfs.length) { if (FM.toast) FM.toast('This property has no keyframes to paste onto'); return; }
      done(); overMem = null; const was = shown;
      cur.kfs.forEach(kf => FM.graphClip.applyTo(kf, g));
      _railFam = null;                       // the family may have changed, so the rail must rebuild
      FM.requestRender(); redraw(); glideFrom(was);
      if (FM.history) FM.history.commit();
      if (FM.toast) FM.toast('Graph pasted');
    });
    /* THE CHIPS WRAP RATHER THAN STACK, and a shipped test is why. `.es-side` is 84px wide and the
       panel is 290px tall on a phone; three 36px chips in a column are 124px and the existing
       "every rail button is really on screen" test caught the third one hanging 7px below the rail.
       Two chips fit across 84px (36+8+36 = 80), so wrapping costs 80px instead of 124 — and the test
       that caught it stays as the guard, since it measures every button in every rail. */
    const sideBtns = document.createElement('div'); sideBtns.className = 'es-side-btns';
    sideBtns.append(loopBtn, copyBtn, pasteBtn);
    side.append(carLabel, sideBtns);
    main.append(gwrap, side);
    // The two rails now sit UNDER the graph as single rows (see .es-fams/.es-presets in styles.css).
    // Beside it they were a 351px-tall column in a panel that is 290px on a phone, which is why every
    // attempt to shrink this editor by trimming buttons ended with one parked below the fold.
    const beside = neuLook && (window.innerWidth <= 700 || FM.fullEditor());   // Simple's pages on a computer keep today's rows
    if (beside) wrap.append(main, famWrap, overBtn, presetWrap); else { famWrap.appendChild(overBtn); wrap.append(main, famWrap, presetWrap); }
    return wrap;
  }

  function pickNow() { const p = pickKfs(cur.get, cur._propKeys); cur.keys = p.keys; cur.kfs = p.kfs; }
  function overFor() { const k = ((cur.layer && cur.layer.id) || '') + '|' + cur.mode + '|' + (cur._propKeys || []).join() + '|' + cur.at; if (k !== overAt) { overAt = k; overOn = overKept(); overMem = null; } }   // the same graph built again keeps its room

  // Returns the inline editor DOM for `layer`'s active transform mode, ready to drop into the inspector.
  FM.buildEasingEditor = function (layer, mode) {
    cur.layer = layer; cur.mode = mode || 'all'; cur.at = '';
    cur.get = k => layer.transform[k];
    cur._propKeys = MODE_PROPS[cur.mode] || MODE_PROPS.all;
    pickNow(); overFor();
    const dom = buildEditorDom();
    redraw();
    return dom;
  };

  // Re-pick the keyframe segment active at the (now moved) playhead and redraw — called when the
  // timeline is scrubbed while the editor is open, so it edits the CURRENT segment, not a stale one.
  FM.refreshEasing = function () {
    if (!canvas || !cur.get || !cur._propKeys || !document.contains(canvas)) return;
    if (drag) { drag.late = true; return; }   // his finger holds a point of THIS pair: a clip that plays on must not put another under it
    const was = cur.kfs; pickNow();
    if (was.length === cur.kfs.length && was.every((kf, i) => kf === cur.kfs[i]) && markOf() === said) return;   // nothing new to say: a playing clip asks sixty times a second
    glide = null; redraw();
  };

  // Generic variant: edit the easing of ANY animatable prop (e.g. layer.volume). getProp(k) returns
  // the prop object for each key in propKeys. `at`: which effect the setting belongs to, for two of them carry settings of one name.
  FM.buildEasingEditorFor = function (layer, getProp, propKeys, label, at) {
    cur.layer = layer; cur.mode = label || 'prop'; cur.at = at == null ? '' : String(at);
    cur.get = getProp;
    cur._propKeys = propKeys;
    pickNow(); overFor();
    const dom = buildEditorDom();
    redraw();
    return dom;
  };

  // Open/close is now just an inspector sub-view flag — no separate screen. The Move & Transform
  // easing button calls openEasingCurve; the inspector renders buildEasingEditor inline in the sheet.
  FM.openEasingCurve = function (layer, mode) { FM._mtEasing = true; if (mode) FM._mtMode = mode; if (FM.inspector) FM.inspector.refresh(); };
  FM.closeEasingCurve = function () { FM._mtEasing = false; if (FM.inspector) FM.inspector.refresh(); };
})(window.FM);
