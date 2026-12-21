/* FreeMotion — Behaviors. Procedural, live modifiers layered on a layer's transform AFTER keyframes:
 * wiggle / oscillate / bounce / follow / audio-drive. One optional array — layer.behaviors — drives it;
 * absent or empty means the render is byte-for-byte the old one (behaviorValue early-outs here). The
 * compositor calls FM.behaviorValue for x/y/scale/rotation and FM.layerOpacity for opacity; storage and
 * the inspector read FM.behaviorRegistry. Params are static numbers/strings in v1 (no keyframes on them). */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  // Own-property lookups ONLY (a bare TABLE[userStr] walks the prototype chain, so a hostile type of
  // 'toString' would resolve to a function — a real class of bug in this codebase).
  const hasOwn = function (o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); };
  const num = function (v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; };
  const clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  // Byte-identical to compositor.js clamp01, so a layer with no behaviors resolves opacity exactly as before.
  const clamp01 = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };

  // Deterministic value-noise basis. compositor.js's wiggle uses an identical function, but that one is
  // file-local (not on FM) so it is duplicated here — a pure sum of incommensurate sines: same time ->
  // same value, so behavior wiggle is flicker-free and exports identically.
  function wnoise(u) { return Math.sin(u * 6.283) * 0.5 + Math.sin(u * 14.77 + 1.3) * 0.3 + Math.sin(u * 28.6 + 2.7) * 0.2; }

  const BANDS = { overall: 1, bass: 1, mid: 1, treble: 1 };   // audio-drive band whitelist

  // ---- registry ---------------------------------------------------------------------------------
  const ALL_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'];
  const DEFAULT_PROP = { wiggle: 'x', oscillate: 'y', bounce: 'y', follow: 'x', audio: 'scale' };

  // Every param carries BOTH `def` and `default` (same value) so a consumer reading either key resolves
  // the default — the behaviors contract says `def`, fxRegistry says `default`, and the UI / import code
  // is authored in parallel; carrying both removes the naming mismatch as a coordination risk.
  function rng(key, label, min, max, step, def, unit) {
    return { key: key, label: label, type: 'range', min: min, max: max, step: step, def: def, 'default': def, unit: unit || '' };
  }
  function seg(key, label, options, def) {
    return { key: key, label: label, type: 'segment', options: options, def: def, 'default': def };
  }
  function layerPick(key, label, filter) {
    return { key: key, label: label, type: 'layer', filter: filter || '', def: '', 'default': '' };
  }

  const DEFS = [
    { type: 'wiggle', label: 'Wiggle', props: ALL_PROPS.slice(), params: [
      rng('amp', 'Amount', 0, 2400, 0.5, 20, ''),
      rng('freq', 'Frequency', 0.1, 40, 0.1, 2, 'Hz'),
      rng('jitter', 'Hardness', 0, 1, 0.02, 0, ''),   // 0 = smooth drift (legacy), 1 = hard stepped slam — def 0 keeps every existing wiggle byte-identical
      rng('seed', 'Seed', 0, 1000, 1, 0, ''),
    ] },
    { type: 'oscillate', label: 'Oscillate', props: ALL_PROPS.slice(), params: [
      rng('amp', 'Amount', 0, 2400, 0.5, 30, ''),
      rng('freq', 'Frequency', 0.05, 10, 0.05, 1, 'Hz'),
      rng('phase', 'Phase', 0, 360, 1, 0, '°'),
    ] },
    { type: 'bounce', label: 'Bounce', props: ALL_PROPS.slice(), params: [
      rng('elastic', 'Bounce', 0, 1, 0.01, 0.5, ''),
      rng('freq', 'Frequency', 0.1, 12, 0.1, 3, 'Hz'),
      rng('decay', 'Decay', 0.1, 20, 0.1, 4, '/s'),
    ] },
    { type: 'follow', label: 'Follow', props: ALL_PROPS.slice(), params: [
      layerPick('targetId', 'Follow layer', ''),
      rng('mult', 'Multiplier', -3, 3, 0.05, 1, '×'),
      rng('offset', 'Offset', -500, 500, 1, 0, ''),
      rng('delay', 'Delay', 0, 2, 0.01, 0, 's'),
    ] },
    { type: 'audio', label: 'Audio Drive', props: ALL_PROPS.slice(), params: [
      layerPick('sourceId', 'Audio from', 'video'),
      seg('band', 'Band', ['overall', 'bass', 'mid', 'treble'], 'overall'),
      rng('gain', 'Sensitivity', 0.5, 4, 0.1, 1, '×'),
      rng('amount', 'Amount', -400, 400, 1, 50, ''),
      rng('smooth', 'Smoothing', 0, 1, 0.01, 0.4, ''),
    ] },
  ];

  const REG = {};
  DEFS.forEach(function (d) { REG[d.type] = d; });

  /* ⚠️ queue 690: AN AMOUNT IS IN THE UNITS OF THE CHANNEL IT DRIVES, AND THE ROW SHOWS SCALE AND OPACITY AS PERCENT.
   * behaviorValue adds the amount straight onto the channel, and every default above is a PIXEL amount (Wiggle 20,
   * Oscillate 30, Audio Drive 50). Scale is a multiplier where 1 is 100% and opacity runs 0–1, so Oscillate switched to
   * Scale swung the layer between -2900% and 3100% — filling the frame, then clamped to nothing, once a second — and
   * Audio Drive, which the inspector puts on Scale as it comes, grew it to about 5000% on the loud parts of his song.
   * The ruler could not rescue it: 0–2400 coarsens to a notch of 10, i.e. 1000% a notch.
   * So the STORED value stays in the channel's own units — every saved project reads exactly as before, including one
   * where he typed 0.3 to get a pulse — and the three places that choose a number convert through CHANNEL_UNIT:
   * makeInstance (a default lands as 30% on Scale, not 3000%), retarget (the channel select keeps the NUMBER he sees:
   * 30 px on Y becomes 30% on Scale, and 30 px again on the way back) and the inspector's row (shows ×100 with a %, on
   * a percent-sized ruler, AMOUNT_PCT_RANGE). Bounce needs none of it — its size is a fraction of the keyframe jump,
   * already in the channel's units — and Follow's Multiplier is a ratio; only its Offset is an amount. */
  const CHANNEL_UNIT = { x: 1, y: 1, rotation: 1, scale: 0.01, opacity: 0.01 };
  const AMOUNT_KEY = { wiggle: 'amp', oscillate: 'amp', audio: 'amount', follow: 'offset' };
  // The ruler on a percent channel, in percent: ±200% is a layer tripling or vanishing, which is past anything a pulse wants,
  // and 400 notches at the params' own step keeps it at 0.5 / 1 per notch instead of 10.
  const AMOUNT_PCT_RANGE = { wiggle: [0, 200], oscillate: [0, 200], audio: [-200, 200], follow: [-200, 200] };
  function unitOf(prop) { return hasOwn(CHANNEL_UNIT, prop) ? CHANNEL_UNIT[prop] : 1; }
  /* #1385 B1: THE AMOUNT A CHANNEL CAN HOLD, in that channel's own units: a percent channel's ruler (AMOUNT_PCT_RANGE) times its
     unit, any other channel the param's own min and max. Wiggle's 2400 px moved to Opacity became 24, shown as "2400.0" on a
     0-200 % ruler and flickering the layer between nothing and full; retarget and the load cleaner (js/storage.js) both fit an
     amount into this. Null for a type with no amount. */
  function amountRange(type, prop) {
    if (!hasOwn(AMOUNT_KEY, type) || !hasOwn(REG, type)) return null;
    const u = unitOf(prop);
    if (u !== 1 && hasOwn(AMOUNT_PCT_RANGE, type)) return [AMOUNT_PCT_RANGE[type][0] * u, AMOUNT_PCT_RANGE[type][1] * u];
    const ak = AMOUNT_KEY[type], pd = REG[type].params.filter(function (p) { return p.key === ak; })[0];
    return pd && isFinite(pd.min) && isFinite(pd.max) ? [pd.min, pd.max] : null;
  }

  FM.behaviorRegistry = {
    all: function () { return DEFS.slice(); },
    get: function (type) { return hasOwn(REG, type) ? REG[type] : null; },
    paramsOf: function (type) { return hasOwn(REG, type) ? REG[type].params.slice() : []; },
    // THE single creation path — one instance targeting `prop` (falls back to a sensible prop per type).
    makeInstance: function (type, prop) {
      if (!hasOwn(REG, type)) return null;
      const d = REG[type];
      const target = (d.props.indexOf(prop) >= 0) ? prop : (DEFAULT_PROP[type] || d.props[0]);
      const params = {};
      d.params.forEach(function (pp) {
        params[pp.key] = (pp.def != null) ? pp.def : (pp['default'] != null ? pp['default'] : 0);
      });
      // A wiggle needs its own phase so two wiggles on one prop don't move in lockstep; chosen once at
      // creation and stored (deterministic thereafter, like FM.randomFill's create-time colour).
      if (hasOwn(params, 'seed')) params.seed = Math.floor(Math.random() * 1000);
      // queue 690: the default amount in the TARGET's units — Audio Drive lands on Scale as 50%, not 5000%
      const ak = hasOwn(AMOUNT_KEY, type) ? AMOUNT_KEY[type] : null;
      if (ak && typeof params[ak] === 'number') params[ak] = Math.round(params[ak] * unitOf(target) * 1e6) / 1e6;
      return { type: type, prop: target, enabled: true, params: params };
    },
    // queue 690 — the amount-per-channel rules above, for the inspector's row
    unitOf: unitOf,
    amountKeyOf: function (type) { return hasOwn(AMOUNT_KEY, type) ? AMOUNT_KEY[type] : null; },
    pctRangeOf: function (type) { return hasOwn(AMOUNT_PCT_RANGE, type) ? AMOUNT_PCT_RANGE[type].slice() : null; },
    amountRange: amountRange,
    // Move a behaviour onto another channel KEEPING THE NUMBER HE SEES: its amount is re-expressed in the new channel's
    // units (30 px on Y → 0.3 = 30% on Scale). Assigning prop alone is what made a switch to Scale mean 3000%.
    retarget: function (beh, prop) {
      if (!beh) return beh;
      const ak = hasOwn(AMOUNT_KEY, beh.type) ? AMOUNT_KEY[beh.type] : null;
      const v = ak && beh.params ? beh.params[ak] : undefined;
      if (typeof v === 'number' && isFinite(v) && prop !== beh.prop) {
        let r = v / unitOf(beh.prop) * unitOf(prop);
        // #1385 B1: …and kept to what the new channel can hold: a number that does not fit lands on its limit (2400 px is 200 % on Opacity)
        const rg = amountRange(beh.type, prop);
        if (rg) r = Math.max(rg[0], Math.min(rg[1], r));
        beh.params[ak] = Math.round(r * 1e6) / 1e6;   // 30 × 0.01 is 0.30000000000000004 — keep what gets saved clean
      }
      beh.prop = prop;
      return beh;
    },
  };

  // ---- per-behavior evaluators (additive delta, except follow which returns a REPLACEMENT value) ----

  function wiggleDelta(params, t) {
    const amp = num(params.amp, 0), freq = num(params.freq, 0), seed = num(params.seed, 0);
    const jit = clamp(num(params.jitter, 0), 0, 1);
    const u = t * freq + seed;
    if (jit <= 0) return amp * wnoise(u);   // exact legacy path — hardness only engages when asked for
    // Hard stepped jitter: a hash-held level per half-cycle (the snappy beat-shake feel), crossfaded
    // against the smooth noise by `jitter`. Deterministic — same t, same value, forever.
    let n = (Math.floor(u * 2) + ((seed * 131) | 0)) | 0;
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    const step = (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
    return amp * ((1 - jit) * wnoise(u) + jit * step);
  }
  function oscillateDelta(params, t) {
    const amp = num(params.amp, 0), freq = num(params.freq, 0), phase = num(params.phase, 0);
    return amp * Math.sin(2 * Math.PI * freq * t + phase * Math.PI / 180);
  }
  // Inertial bounce AFTER each keyframe move: reads the RAW keyframed prop (needs >=2 kf), finds the most
  // recent keyframe at/<= t, and adds a decaying sine scaled by the value JUMP entering that keyframe.
  function bounceDelta(layer, key, params, t) {
    const p = layer.transform && layer.transform[key];
    if (!FM.isAnimated || !FM.isAnimated(p)) return 0;
    let kf = p.kf;
    if (!kf || kf.length < 2) return 0;
    /* ACROSS A SPLIT, the ring has to carry on (bug hunt, 21 Aug). A split gives the tail half a synthetic
     * boundary keyframe at the cut, which becomes kf[0] — and `i <= 0` below then returns 0, so a bounce
     * triggered before the cut fell silent at it. Measured: 8.9px of ring lost at the seam
     * (tests/_splitbounce.html).
     * The lineage's keyframes are read as one list with the SEAM keyframes dropped, because they are not
     * transitions the user made: leaving them in makes `jump` come out 0 (the seam holds the interpolated
     * value on both sides), which masks the real transition just as effectively as having no keyframe.
     * Gated on `splitOf`, so a layer that has never been split does not pay for this at all. */
    if (layer.splitOf && FM.clipAt && FM.scene) {
      const prev = FM.clipAt(FM.scene, layer.id, (layer.start || 0) - 1e-4);
      const pp = prev && prev !== layer && prev.transform && prev.transform[key];
      const pk = pp && pp.kf;
      if (pk && pk.length) {
        const merged = pk.concat(kf).filter(k => k && !k.split);
        if (merged.length >= 2) kf = merged;
      }
    }
    /* SIMPLE 2.4 (DESIGN §0.4 B5): the boundary keys its riders insert carry `sb: 1` (a mark Full never writes), so a pair built at a cut nobody
       made does not make Bounce ring there. Only when at least two UNMARKED keys remain (the guard the lineage path has above); a Full-made
       document has no `sb`, takes neither line, and renders bit for bit as before. */
    if (kf.some(k => k && k.sb)) { const un = kf.filter(k => k && !k.sb); if (un.length >= 2) kf = un; }
    let i = -1;
    for (let j = 0; j < kf.length; j++) { if (kf[j].t <= t) i = j; else break; }
    if (i <= 0) return 0;                       // before the first move, or no prior keyframe to jump from
    const jump = kf[i].v - kf[i - 1].v;
    if (!jump) return 0;                        // no move (also rejects NaN from a non-numeric kf value)
    const dt = t - kf[i].t;
    if (dt < 0) return 0;
    const elastic = num(params.elastic, 0.5), freq = num(params.freq, 3), decay = num(params.decay, 4);
    const d = jump * elastic * Math.exp(-decay * dt) * Math.sin(2 * Math.PI * freq * dt);
    return isFinite(d) ? d : 0;
  }
  // Audio-drive: amount * envelope(t). The SYNC accessor returns null while decoding (or if the source has
  // no audio) -> delta 0, a no-op that starts working once the background decode populates the cache.
  function audioDelta(params, t) {
    const sync = FM.audioEnvelopeSync;
    if (!sync) return 0;
    const scene = FM.scene; if (!scene) return 0;
    const srcId = params.sourceId;
    if (typeof srcId !== 'string' || !srcId) return 0;
    /* THE HALF THAT COVERS t, not merely the id that was stored (bug hunt, 21 Aug). An envelope is
     * gated to its own clip's span, so once the music was SPLIT this kept reading from the head half
     * and returned exactly 0 for everything past the cut — measured end to end against a real decoded
     * fixture: 19/19 samples driven before, 9/9 samples dead after (tests/_splitaudiodrive.html).
     * Same seam the parent chain uses, and free for anything never split. */
    const src = FM.clipAt ? FM.clipAt(scene, srcId, t) : FM.layerById(scene, srcId);
    if (!src) return 0;
    const band = BANDS[params.band] ? params.band : 'overall';
    const gain = num(params.gain, 1);
    const smooth = clamp(num(params.smooth, 0.4), 0, 1);
    const attack = 0.005 + smooth * 0.055, release = 0.03 + smooth * 0.37;   // one slider -> attack/release seconds
    const env = sync(src, { band: band, gain: gain, attack: attack, release: release });
    if (!env) return 0;
    const sampleAt = FM.audioEnvelopeSampleAt || sampleEnvFallback;
    const e = sampleAt(env, t);
    const d = num(params.amount, 0) * (isFinite(e) ? e : 0);
    return isFinite(d) ? d : 0;
  }
  // Linear-interp sampler (0 outside the clip span) used ONLY if audio-react.js hasn't defined
  // FM.audioEnvelopeSampleAt yet — identical semantics, so results match once the real one is present.
  function sampleEnvFallback(env, t) {
    if (!env) return 0;
    const cs = env.clipStart || 0, cd = env.clipDur || 0;
    if (!(t >= cs) || t > cs + cd) return 0;
    const vals = env.values, n = vals ? vals.length : 0;
    if (!n) return 0;
    if (n === 1) return vals[0] > 0 ? vals[0] : 0;
    const fps = env.fps || 30, f = (t - cs) * fps;
    if (f <= 0) return vals[0] > 0 ? vals[0] : 0;
    if (f >= n - 1) return vals[n - 1] > 0 ? vals[n - 1] : 0;
    const i = f | 0, frac = f - i, a = vals[i], b = vals[i + 1], v = a + (b - a) * frac;
    return v > 0 ? v : 0;
  }
  // Follow: REPLACES base with mult * (target's RAW prop at t-delay) + offset. Reads the target's raw
  // evalProp (NOT its own behaviors), so there is no recursion and cycles are structurally impossible; a
  // missing target, a self-reference, or a target already in `seen` falls back to base.
  /* bughunt2 #4: THE HALF OF A SPLIT TARGET THAT HOLDS THE MOMENT BEING READ. A split keeps the head's id and gives the tail
     half a new one (both stamped `splitOf`), and divides the keyframes at the cut — so Follow, which looked the target up by
     id alone, read the HEAD half for ever and froze at its seam value the instant the cut passed, while the tail carried on
     across the screen. Audio Drive (above) and the parent chain already ask FM.clipAt for the half covering the time; Follow
     asks the same at the time it READS (t − delay). Past or before every half — where an unsplit target would simply hold
     its last or first keyframe — the half nearest that moment is the one holding that value: the latest one to have ended,
     else the earliest. A target never split takes the first line and is exactly the old lookup.
     bughunt2 #8: the rule now lives in ONE place, FM.refLayerAt (scene.js), because the mattes and every effect that picks a
     layer had the same gap and read through it too. One change from #4's own copy: exactly ON the cut it now takes the
     tail, the half drawn on that frame, where #4 took the head. The split gives both halves the same seam keyframe there,
     so a Follow reads the same number either way unless one half has been edited since. */
  function followTarget(scene, id, t) {
    return FM.refLayerAt ? FM.refLayerAt(scene, id, t) : FM.layerById(scene, id);
  }
  function followValue(layer, key, base, t, params, seen) {
    const scene = FM.scene;
    if (!scene) return base;
    const targetId = params.targetId;
    if (typeof targetId !== 'string' || !targetId || targetId === layer.id) return base;
    if (seen && seen.has && seen.has(targetId)) return base;
    const mult = num(params.mult, 1), offset = num(params.offset, 0), delay = num(params.delay, 0);
    const target = followTarget(scene, targetId, t - delay);
    if (!target || !target.transform) return base;
    const raw = FM.evalProp(target.transform[key], t - delay);
    const tv = (typeof raw === 'number' && isFinite(raw)) ? raw : 0;
    const v = mult * tv + offset;
    return isFinite(v) ? v : base;
  }

  // ---- the resolver the compositor calls --------------------------------------------------------

  // Apply every enabled behavior targeting `key` to the scalar `base` (already evalProp'd) and return the
  // result. Order within a prop: a follow REPLACES the base, then the additive behaviors (wiggle/oscillate/
  // bounce/audio) sum on top — so a follower can also be wiggled, regardless of array order among them.
  // No behaviors for `key` (or none at all) returns `base` UNCHANGED: the diff-free guarantee. Never NaN.
  FM.behaviorValue = function (layer, key, base, t, seen) {
    const bs = layer && layer.behaviors;
    if (!bs || !bs.length) return base;           // cheap early-out — byte-for-byte the old render
    let replaced = base, add = 0, touched = false;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      if (!b || b.enabled === false || b.prop !== key || !hasOwn(REG, b.type)) continue;
      touched = true;
      const params = b.params || {};
      if (b.type === 'follow') {
        const v = followValue(layer, key, base, t, params, seen);
        if (isFinite(v)) replaced = v;
        continue;
      }
      let d = 0;
      if (b.type === 'wiggle') d = wiggleDelta(params, t);
      else if (b.type === 'oscillate') d = oscillateDelta(params, t);
      else if (b.type === 'bounce') d = bounceDelta(layer, key, params, t);
      else if (b.type === 'audio') d = audioDelta(params, t);
      if (isFinite(d)) add += d;
    }
    if (!touched) return base;                    // behaviors exist but none target this prop -> unchanged
    const out = replaced + add;
    return isFinite(out) ? out : base;            // never emit NaN — fall back to the plain base
  };

  // Opacity resolves through the same pipeline, clamped to [0,1]. Matches the old inline expression
  // clamp01(FM.evalProp(layer.transform.opacity, t)) exactly when the layer has no behaviors.
  FM.layerOpacity = function (layer, t) {
    const a = clamp01(FM.behaviorValue(layer, 'opacity', FM.evalProp(layer.transform.opacity, t), t));
    /* Simple 2.7 (#1122, DESIGN §12.1): the renderer's proxy of a clip in a transition carries its blend as `__trA` (js/spine.js
       FM.transitionProxy). No layer of the document ever has it, so every other layer gets `a` itself, exactly as before. */
    return layer.__trA == null ? a : a * layer.__trA;
  };
})(window.FM);
