/* FreeMotion — Audio React.
 * Turn a clip's loudness into motion: sample a normalized 0..1 loudness envelope for the clip
 * (optionally band-split into bass / mid / treble), then BAKE it onto any layer's transform prop as
 * ordinary keyframes you can drag afterwards. The envelope is the reusable primitive (a later live
 * "audio-drive" behavior calls it too); bake + the sheet are the user-facing wrappers.
 *
 * The source->timeline mapping (trim / speed / reverse) MUST match the EXPORTER's makeClipBuffer, or
 * the envelope would line up with something other than what is actually HEARD. So this file mirrors
 * js/exporter.js makeClipBuffer sample-for-sample: static speed reads startSample + i*sp (reversed
 * from the far end of the CLIP, silent where the audio runs out — queue 916), ramped speed resamples
 * along FM.layerSourceAdvance's integral.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const BANDS = { overall: 1, bass: 1, mid: 1, treble: 1 };
  const PROP_OK = { scale: 1, opacity: 1, rotation: 1, x: 1, y: 1 };

  // A bake target is either a transform prop ('scale') or an EFFECT PARAM, encoded 'fx:<index>:<key>'.
  // Index, not id — fxRegistry.makeInstance doesn't stamp ids, so position in layer.effects is the
  // only stable handle, and a bake resolves it immediately.
  function parseFxProp(prop) {
    // Widened for filter containers (queue 113): 'fx:<i>:<key>' still parses, and a child inside a
    // filter is 'fx:<i>:<j>:<key>'. Every saved link is in the short form, so both must resolve.
    const a = FM.fxAddrParse(prop, 'fx', ':');
    return a ? { path: a.path, idx: a.path[0], key: a.key } : null;
  }

  // The registry already normalises every effect's controls; only `range` ones are keyframable, and
  // a colour or a segmented choice cannot be driven by a continuous envelope.
  function fxParamSchema(type, key) {
    const list = (FM.fxRegistry && FM.fxRegistry.paramsOf(type)) || [];
    return list.find(p => p.key === key && p.keyframable && p.type === 'range') || null;
  }

  // ---- audio plumbing ---------------------------------------------------------------------------

  // Decode (once) into the same media-rec slot getWaveform / audio-tools use. null => no audio track.
  async function getBuffer(layer) {
    const m = FM.media && FM.media.get(layer.id);
    if (!m) return null;
    if (m.audioBuffer === undefined) {
      if (!m.file || !FM.decodeAudio) return null;
      m.audioBuffer = await FM.decodeAudio(m.file);
    }
    return m.audioBuffer || null;
  }

  function monoize(buf) {
    const n = buf.length, nc = Math.max(1, buf.numberOfChannels);
    const out = new Float32Array(n);
    for (let c = 0; c < nc; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i]; }
    if (nc > 1) { const inv = 1 / nc; for (let i = 0; i < n; i++) out[i] *= inv; }
    return out;
  }

  // Band-split OFFLINE (iOS caps live AudioContexts — never open one here). overall = raw buffer.
  async function renderBand(ab, band) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return null;
    let octx;
    try { octx = new OAC(ab.numberOfChannels, ab.length, ab.sampleRate); } catch (e) { return null; }
    const src = octx.createBufferSource(); src.buffer = ab;
    const bq = (type, freq) => { const f = octx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.707; return f; };
    let node = src;
    if (band === 'bass') { const lp = bq('lowpass', 200); node.connect(lp); node = lp; }
    else if (band === 'treble') { const hp = bq('highpass', 2000); node.connect(hp); node = hp; }
    else if (band === 'mid') { const hp = bq('highpass', 200), lp = bq('lowpass', 2000); node.connect(hp); hp.connect(lp); node = lp; }
    node.connect(octx.destination);
    src.start(0);
    try { return await octx.startRendering(); } catch (e) { return null; }
  }

  // Filtered, mono loudness source for a band — cached per (band,sampleRate) on the media rec so
  // re-opening the sheet or dragging a slider never re-renders the (slow) offline filter twice.
  // Leading '_' => FM.jsonReplacer keeps it out of save/history.
  async function bandMono(layer, ab, band) {
    const m = FM.media.get(layer.id);
    const sr = ab.sampleRate, key = band + '@' + sr;
    if (!m._audioBandCache) m._audioBandCache = {};
    if (m._audioBandCache[key]) return m._audioBandCache[key];
    let buf = ab;
    if (band !== 'overall') { const r = await renderBand(ab, band); buf = r || ab; }
    const mono = monoize(buf);
    m._audioBandCache[key] = mono;
    return mono;
  }

  // ---- the primitive ----------------------------------------------------------------------------

  // Loudness envelope for a clip, sampled across its TIMELINE span at opts.fps, aligned to what is
  // heard (trim/speed/reverse), values NORMALIZED 0..1. Returns null if the clip has no audio track.
  FM.audioEnvelope = async function (layer, opts) {
    opts = opts || {};
    const ab = await getBuffer(layer);
    if (!ab) return null;

    const P = FM.scene && FM.scene.project;
    const fps = Math.max(1, opts.fps || (P && P.fps) || 30);
    const band = BANDS[opts.band] ? opts.band : 'overall';
    const gain = (opts.gain != null) ? opts.gain : 1;
    const attack = (opts.attack != null) ? opts.attack : 0.02;
    const release = (opts.release != null) ? opts.release : 0.15;
    const floor = Math.max(0, Math.min(0.98, opts.floor || 0));

    const sr = ab.sampleRate;
    const mono = await bandMono(layer, ab, band);
    const len = mono.length;

    // ---- source->timeline mapping, mirroring exporter.js makeClipBuffer ----
    const trimStart = layer.trimStart || 0;
    const startSample = trimStart * sr;
    const availSec = Math.max(0, ab.duration - trimStart);
    const reversed = !!layer.reversed;
    const ramped = FM.isAnimated && FM.isAnimated(layer.speed);
    const totalAdv = ramped ? FM.layerSourceAdvance(layer, layer.duration) : 0;
    // THROUGH speedAt for the static case (queue 451) — a malformed speed prop is an object, and
    // `availSec / spStatic` below would be NaN.
    const spStatic = ramped ? 1 : FM.speedAt(layer, layer.start);
    /* A reversed clip spans the whole clip, as the exporter's clipGeom now does (queue 916, clause 4):
       reading back from the end of the AUDIO put the envelope a full second early on a clip whose audio
       is a second short, which is the same misalignment the sound had. */
    const lenSec = ramped ? 0 : (reversed ? layer.duration : Math.min(layer.duration, availSec / (spStatic || 1)));

    function srcSample(tLocal) {   // float source-sample index for a clip-local time, or -1 (silence)
      if (ramped) {
        const adv = FM.layerSourceAdvance(layer, tLocal);
        const posSec = reversed ? (totalAdv - adv) : adv;
        if (posSec < 0 || posSec > availSec) return -1;
        return startSample + posSec * sr;
      }
      if (tLocal < 0 || tLocal > lenSec) return -1;
      const from = reversed ? (lenSec - tLocal) : tLocal;
      if (reversed && from * spStatic > availSec + 1e-6) return -1;   // past the end of the audio → silence (a forward span already stops there)
      return startSample + from * spStatic * sr;
    }

    const clipStart = layer.start || 0;
    const clipDur = Math.max(0, layer.duration || 0);
    const n = Math.max(1, Math.ceil(clipDur * fps));
    const minWin = Math.max(1, Math.round(sr / fps));   // a slow clip still integrates ~one output frame

    // window-RMS per output frame. The window spans the SOURCE segment actually heard in this frame —
    // i.e. from this frame's source position to the next frame's — so a sped-up clip (speed>1, or the
    // fast part of a ramp) integrates every source sample instead of a fixed 1/fps slice that would skip
    // ~(1 - 1/speed) of the audio and miss transients the export plays. Falls back to minWin at the ends.
    const rms = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const cs = srcSample(i / fps);
      if (cs < 0) { rms[i] = 0; continue; }
      const csAdj = srcSample((i < n ? i + 1 : i - 1) / fps);
      const span = (csAdj < 0) ? minWin : Math.abs(csAdj - cs);
      const win = Math.max(minWin, Math.round(span));
      let s0 = Math.round(cs) - (win >> 1), s1 = s0 + win;
      if (s0 < 0) s0 = 0;
      if (s1 > len) s1 = len;
      if (s1 <= s0) { rms[i] = 0; continue; }
      let acc = 0;
      for (let j = s0; j < s1; j++) { const v = mono[j]; acc += v * v; }
      rms[i] = Math.sqrt(acc / (s1 - s0));
    }

    // one-pole envelope follower: fast attack when rising, slow release when falling
    const aC = Math.exp(-1 / Math.max(1e-4, attack * fps));
    const rC = Math.exp(-1 / Math.max(1e-4, release * fps));
    const env = new Float32Array(n + 1);
    let e = 0;
    for (let i = 0; i <= n; i++) {
      const target = rms[i];
      const c = target > e ? aC : rC;
      e = target + (e - target) * c;
      if (!(e >= 0)) e = 0;   // NaN guard
      env[i] = e;
    }

    // normalize to peak, apply gain (clamp), apply floor as a noise gate + rescale [floor..1]->[0..1]
    let peak = 0;
    for (let i = 0; i <= n; i++) if (env[i] > peak) peak = env[i];
    const scale = peak > 1e-9 ? 1 / peak : 0;
    const invFloor = 1 / Math.max(1e-6, 1 - floor);
    const times = new Array(n + 1), values = new Array(n + 1);
    for (let i = 0; i <= n; i++) {
      let v = env[i] * scale;
      v *= gain;
      if (v > 1) v = 1; else if (!(v > 0)) v = 0;
      if (floor > 0) { v = (v - floor) * invFloor; if (v < 0) v = 0; else if (v > 1) v = 1; }
      values[i] = v;
      times[i] = clipStart + i / fps;
    }
    return { fps: fps, band: band, times: times, values: values, clipStart: clipStart, clipDur: clipDur };
  };

  // ---- synchronous accessor (for the live audio-drive behavior) ---------------------------------

  // A live behavior evaluates per frame and cannot await, so it needs the envelope NOW or not at all.
  // Signature captures every opt that changes the computed envelope (fps/band/gain/attack/release/floor)
  // AND the clip's source→timeline mapping (start/trim/duration/reversed/speed) — the envelope bakes
  // that mapping in, so without it a timeline edit left every audio-drive behavior sampling the clip's
  // OLD timing forever. Two behaviors with the same settings share one cached envelope; a retime changes
  // the key, and the stale entry is now EVICTED rather than merely abandoned — see the note on the LRU
  // above audioEnvelopeSync, which is where that wording turned out to be covering a leak. '_' => never saved.
  function envSig(layer, opts) {
    opts = opts || {};
    const P = FM.scene && FM.scene.project;
    const fps = Math.max(1, opts.fps || (P && P.fps) || 30);
    const band = BANDS[opts.band] ? opts.band : 'overall';
    const gain = (opts.gain != null) ? opts.gain : 1;
    const attack = (opts.attack != null) ? opts.attack : 0.02;
    const release = (opts.release != null) ? opts.release : 0.15;
    const floor = Math.max(0, Math.min(0.98, opts.floor || 0));
    // cheap per-frame speed fingerprint: a ramp is summarized by its kf count + endpoints (any edit
    // to the ramp almost surely moves one of them); a static speed is just the number.
    const sp = layer ? layer.speed : 1;
    const spSig = (sp && typeof sp === 'object' && Array.isArray(sp.kf) && sp.kf.length)
      ? 'r' + sp.kf.length + '@' + sp.kf[0].t + ':' + sp.kf[0].v + '~' + sp.kf[sp.kf.length - 1].t + ':' + sp.kf[sp.kf.length - 1].v
      : String(sp || 1);
    const timing = layer ? ((layer.start || 0) + '|' + (layer.trimStart || 0) + '|' + (layer.duration || 0) + '|' + (layer.reversed ? 1 : 0) + '|' + spSig) : '';
    return fps + '|' + band + '|' + gain + '|' + attack + '|' + release + '|' + floor + '|' + timing;
  }

  // Return the cached envelope object for (layer,opts) if already computed, else return null and kick
  // off FM.audioEnvelope in the background (fire-and-forget) so a later frame gets it. A no-audio clip
  // caches null (via `sig in cache`) so it isn't re-decoded every frame. Allocation-free on the hit path.
  /* THE ENVELOPE CACHE IS BOUNDED, AND A COMPUTE WAITS FOR THE SIGNATURE TO HOLD STILL.
   *
   * Computing one envelope is a synchronous RMS pass over the clip's ENTIRE decoded sample count —
   * roughly 8 million float operations on a three-minute track. The signature that keys it folds in the
   * source clip's start, trim, duration and speed AND the behaviour's gain, attack and release. Every
   * one of those changes CONTINUOUSLY under a gesture: dragging the song along the timeline rewrites
   * `start` on every pointermove, and the Smoothing slider derives attack and release from its position,
   * so each step is a fresh key. audioEnvelopeSync is called per layer per FRAME.
   *
   * So a drag fired roughly sixty full-track passes a second on the main thread — the drag itself
   * stuttered to unusability on a phone — and every one of those results was written into a plain object
   * with no cap and no eviction anywhere in the file. A ten-second drag stranded tens of megabytes that
   * nothing ever freed, and repeated drags ended in a mobile-Safari reload. The comment that used to sit
   * above this said a retime meant "the stale entry is abandoned"; it was abandoned, never deleted.
   *
   * Two changes, and the second is the one that matters:
   *   · the cache is a bounded LRU, so it cannot grow without limit;
   *   · a signature must be seen TWICE before anything is computed. During a gesture every frame
   *     produces a brand-new signature that is never seen again, so nothing is computed at all; the
   *     moment the finger stops, the next two frames share a signature and one compute runs. Counting
   *     sightings rather than comparing against "the previous signature" is deliberate — two behaviours
   *     on different layers reading the same song alternate signatures every frame, and a
   *     previous-value check would starve both of them forever.
   * The export path is untouched: audioEnvelopePrewarm computes explicitly, ahead of the frame loop. */
  const ENV_CACHE_MAX = 6;    // per media record — a handful of settled looks, not a session's worth
  const ENV_SEEN_MAX = 32;
  function lruPut(map, key, val, max) {
    if (map.has(key)) map.delete(key);       // re-insert so the newest is last and the oldest evicts first
    map.set(key, val);
    while (map.size > max) map.delete(map.keys().next().value);
  }
  function envMap(m, k) { if (!(m[k] instanceof Map)) m[k] = new Map(); return m[k]; }
  FM._envCaps = { cache: ENV_CACHE_MAX, seen: ENV_SEEN_MAX };   // suite seam

  FM.audioEnvelopeSync = function (layer, opts) {
    if (!layer) return null;
    const m = FM.media && FM.media.get(layer.id);
    if (!m) return null;
    const sig = envSig(layer, opts);
    const cache = envMap(m, '_audioEnvCache');
    if (cache.has(sig)) { const hit = cache.get(sig); lruPut(cache, sig, hit, ENV_CACHE_MAX); return hit; }
    // Seen once is a gesture in progress; seen twice is a value someone has settled on. See above.
    const seen = envMap(m, '_audioEnvSeen');
    if (!seen.has(sig)) { lruPut(seen, sig, 1, ENV_SEEN_MAX); return null; }
    if (!m._audioEnvPending) m._audioEnvPending = {};
    if (!m._audioEnvPending[sig]) {
      m._audioEnvPending[sig] = 1;
      Promise.resolve().then(function () { return FM.audioEnvelope(layer, opts); }).then(function (env) {
        lruPut(envMap(m, '_audioEnvCache'), sig, env || null, ENV_CACHE_MAX);   // null too — a clip with no audio must not re-decode forever
        delete m._audioEnvPending[sig];
        if (env && FM.requestRender) FM.requestRender();
      }).catch(function () { if (m._audioEnvPending) delete m._audioEnvPending[sig]; });
    }
    return null;
  };

  // Compute an envelope NOW and seed the sync cache — the exporter calls this before its frame loop so
  // an audio-drive behavior renders from frame 0. Without it, audioEnvelopeSync's fire-and-forget decode
  // lands mid-export and the drive "pops in" partway through the file (and two exports of the same range
  // differ depending on cache warmth).
  FM.audioEnvelopePrewarm = async function (layer, opts) {
    if (!layer) return null;
    const m = FM.media && FM.media.get(layer.id);
    if (!m) return null;
    const sig = envSig(layer, opts);
    const cache = envMap(m, '_audioEnvCache');
    if (cache.has(sig)) return cache.get(sig);
    const env = await FM.audioEnvelope(layer, opts).catch(function () { return null; });
    lruPut(cache, sig, env || null, ENV_CACHE_MAX);
    return env;
  };

  // Sample a precomputed envelope object at SCENE time t: linear-interp between frames, 0 outside the
  // clip span. Frames are uniform (times[i] = clipStart + i/fps), so the index is O(1) — no allocation.
  FM.audioEnvelopeSampleAt = function (env, t) {
    if (!env) return 0;
    const cs = env.clipStart || 0, cd = env.clipDur || 0;
    if (!(t >= cs) || t > cs + cd) return 0;
    const vals = env.values;
    const n = vals ? vals.length : 0;
    if (n === 0) return 0;
    if (n === 1) { const v0 = vals[0]; return v0 >= 0 ? v0 : 0; }
    const fps = env.fps || 30;
    const f = (t - cs) * fps;   // fractional frame index
    if (f <= 0) { const v0 = vals[0]; return v0 >= 0 ? v0 : 0; }
    if (f >= n - 1) { const vn = vals[n - 1]; return vn >= 0 ? vn : 0; }
    const i = f | 0, frac = f - i;
    const a = vals[i], b = vals[i + 1];
    const v = a + (b - a) * frac;
    return v >= 0 ? v : 0;
  };

  // ---- RDP (single channel): mark which sample indices to KEEP as keyframes ----------------------
  function rdpKeep(times, vals, keep, tol) {
    const stack = [[0, vals.length - 1]];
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

  // ---- bake -------------------------------------------------------------------------------------

  /* #1381 (4): THE STRETCH WHERE THE SOUND AND THE LAYER ARE BOTH THERE. His words: "Audio to keyframes can target a layer that starts later than
     the sound, so most keyframes land before that layer is on screen". `late` and `early` say that the layer, and not the sound, is what begins
     or ends it. null when the two are never there at once. One answer for the bake, the sheets' line and the Target layer list. */
  function together(layer, target) {
    const s0 = layer.start || 0, s1 = s0 + Math.max(0, layer.duration || 0);
    const t0 = target.start || 0, t1 = t0 + Math.max(0, target.duration || 0);
    const late = t0 > s0 + 1e-3, early = t1 < s1 - 1e-3, from = late ? t0 : s0, to = early ? t1 : s1;
    return to - from > 1e-3 ? { from: from, to: to, late: late, early: early } : null;
  }
  const NOT_THERE = 'not on screen during this sound';
  function secs(v) { return Math.round(v * 100) / 100 + ' s'; }
  // what the sheets say of a target that is there for a part of the sound only: "Star starts at 1.05 s, so its keys run from 1.05 s to 2 s."
  function whenLine(layer, target) {
    const w = together(layer, target);
    if (!w || !(w.late || w.early)) return '';
    const why = [w.late ? 'starts at ' + secs(w.from) : '', w.early ? 'ends at ' + secs(w.to) : ''].filter(Boolean).join(' and ');
    return (target.name || target.type || 'Layer') + ' ' + why + ', so its keys run from ' + secs(w.from) + ' to ' + secs(w.to) + '.';
  }

  FM.closeAudioReactSheet = function (root) { closeSheet(root || document.getElementById('ar-sheet') || document.querySelector('.ar-sheet')); };
  FM.audioReact = {
    // Envelope -> mapped keyframes on target.transform[prop]. Returns keyframes written (0 on failure).
    async bake(layer, opts) {
      opts = opts || {};
      const env = await FM.audioEnvelope(layer, opts);
      if (!env) { if (FM.toast) FM.toast('This clip has no audio'); return 0; }
      const targetId = opts.targetLayerId || layer.id;
      const target = (FM.scene && FM.scene.layers.find(l => l.id === targetId)) || layer;
      const prop = opts.prop;
      const fxT = parseFxProp(prop);
      let fx = null, fxSchema = null;
      if (fxT) {
        fx = FM.fxAt(target, fxT.path);
        fxSchema = fx && fxParamSchema(fx.type, fxT.key);
        if (!fx || !fxSchema) { if (FM.toast) FM.toast('That effect control is no longer there'); return 0; }
      } else if (!PROP_OK[prop] || !target || !target.transform) {
        if (FM.toast) FM.toast('Pick a property to drive'); return 0;
      }

      const outMin = (opts.outMin != null) ? opts.outMin : 0;
      const outMax = (opts.outMax != null) ? opts.outMax : 1;
      const range = outMax - outMin;
      /* #1381 (4): ONLY WHILE THE LAYER IS THERE. The loudness is sampled over the whole sound, and every sample became a key whether the layer was on
         screen or not. What is outside the layer's own time is left out, and a layer that comes in while the sound plays gets a key at its first
         moment with what the sound gives there, so it starts right. */
      const both = together(layer, target);
      if (!both) { if (FM.toast) FM.toast((target.name || 'That layer') + ' is ' + NOT_THERE); return 0; }
      let times = env.times, vals = env.values;
      if (both.late || both.early) {
        const inT = [], inV = [];
        if (both.late) { inT.push(both.from); inV.push(FM.audioEnvelopeSampleAt(env, both.from)); }
        times.forEach((t, i) => { if (!(both.late && t <= both.from + 1e-6) && !(both.early && t > both.to + 1e-6)) { inT.push(t); inV.push(vals[i]); } });
        times = inT; vals = inV;
      }
      const N = vals.length;

      const mapped = new Array(N), lim = propLimits(prop, fxSchema);          // stay inside the control's own domain
      for (let i = 0; i < N; i++) mapped[i] = Math.max(lim[0], Math.min(lim[1], outMin + vals[i] * range));

      // simplify like the tracker: sparse, hand-editable — never one keyframe per frame. Keep first & last.
      const keep = new Array(N).fill(0);
      keep[0] = keep[N - 1] = 1;
      const tol = Math.max(1e-4, Math.abs(range) * 0.02);
      rdpKeep(times, mapped, keep, tol);
      const kf = [];
      for (let i = 0; i < N; i++) if (keep[i]) kf.push({ t: times[i], v: mapped[i], e: 'linear' });
      if (kf.length < 2) { if (FM.toast) FM.toast('Could not build keyframes'); return 0; }

      if (fx) { fx.params = fx.params || {}; fx.params[fxT.key] = { kf: kf }; }
      else target.transform[prop] = { kf: kf };
      if (FM.history) FM.history.commit();
      if (FM.requestRender) FM.requestRender();
      if (FM.timeline) FM.timeline.rebuild();
      if (FM.inspector) FM.inspector.refresh();
      if (FM.canvasEdit) FM.canvasEdit.update();
      // Say WHERE they went — the sheet closes on apply, so without target+prop the user is left
      // staring at a diamond-carpeted clip with no idea what just happened (or that undo removes it).
      const propLabel = fxSchema
        ? (((FM.fxRegistry && FM.fxRegistry.get(fx.type) || {}).label || fx.type) + ' · ' + fxSchema.label)
        : ({ scale: 'Scale', opacity: 'Opacity', rotation: 'Rotation', x: 'Position X', y: 'Position Y' }[prop] || prop);
      if (FM.toast) FM.toast('Baked ' + kf.length + ' keyframes onto ' + (target.name || 'layer') + ' · ' + propLabel + '. Undo to remove', 3200);
      return kf.length;
    },

    openSheet: openSheet,
  };

  // ---- sheet ------------------------------------------------------------------------------------

  const PROP_META = {
    scale:    { label: 'Scale',      unit: '%', def: [100, 140], toStore: v => v / 100 },
    opacity:  { label: 'Opacity',    unit: '%', def: [40, 100],  toStore: v => v / 100 },
    rotation: { label: 'Rotation',   unit: '°', def: [-8, 8], toStore: v => v },
    x:        { label: 'Position X', unit: 'px', def: null,       toStore: v => v },
    y:        { label: 'Position Y', unit: 'px', def: null,       toStore: v => v },
  };

  /* The lowest and the highest value a property can hold, in the units the bake writes: an effect's setting its own min and max,
     opacity 0 to 1, scale from 0, rotation and the position without an end. One place, read by the bake and by the graph's Loud and
     Quiet (ar2Sheet), so what the graph says and what is baked cannot disagree (#1351 item 6: Loud took an opacity of 150%, and the
     bake stopped at 100). */
  function propLimits(prop, sch) {
    if (sch) return [sch.min != null ? sch.min : -Infinity, sch.max != null ? sch.max : Infinity];
    return prop === 'opacity' ? [0, 1] : prop === 'scale' ? [0, Infinity] : [-Infinity, Infinity];
  }
  // ...and the same two ends as the sheets' boxes show them: a percent for what the bake writes as 0 to 1
  function boxLimits(prop, meta) { const k = meta.toStore(1), r = propLimits(prop, meta.schema); return meta.show ? r.map(v => meta.show(v)) : [r[0] / k, r[1] / k]; }
  /* A value as he types it in a box of the range R: the end it stops at once no further digit can bring it back (a number only grows as
     its digits go in, and one with a minus only falls), or null while one can: 1 on the way to 12 where the range starts at 5, 0 on the
     way to 0.7 where it starts at 0.1. */
  function pastEnd(text, r) {
    const v = parseFloat(String(text).replace(/[^0-9.+-]/g, '')), minus = /^[^0-9.]*-/.test(text);
    return minus ? (v < r[0] ? r[0] : null) : (v > r[1] ? r[1] : null);
  }

  function isAudioOnly(l) {
    if (!l || l.type !== 'video') return false;
    if (l.audioOnly) return true;   // an Extract Audio twin: a copy of the video at opacity 0 — a picture no one can see (queue 70)
    const m = FM.media && FM.media.get(l.id);
    return !!(m && (!m.width || !m.height));   // mp3/wav ride the video path with a 0x0 picture
  }

  /* WHICH LAYER THE SHEET AIMS AT WHEN IT OPENS (queue 690). The feature is music → motion, so the
   * default has to be something that MOVES on screen. It used to be the selection, falling back to the
   * clip the sound comes from — and the only way in is the button on that clip's own Volume card, so
   * for a song (an mp3 or a wav: a video with a 0x0 picture) both halves were the song. Apply then
   * baked Scale keyframes onto a layer with no picture: the toast said Baked 77 keyframes onto Song,
   * the song clip filled with diamonds, and nothing on the canvas pulsed at all.
   * So, in order: the selection if it has a picture (a video clip driving itself, as before); else the
   * picture layer he selected most recently before this one — "make the Logo pulse to the song" is
   * select the Logo, then open the song; else the topmost layer with a picture of its own. The song
   * itself only when the project has nothing else.
   * #1381 (4): and in every one of them a layer that is on screen while the song plays, since a layer
   * that never is has no moment for a key (together, above) and the list does not offer it. */
  function defaultTarget(scene, layer, sel) {
    const drawn = l => !!l && l.visible !== false && !isAudioOnly(l) && !!together(layer, l);
    if (sel && drawn(sel)) return sel.id;
    const recent = FM._recentSel || [];
    for (let i = 0; i < recent.length; i++) {
      const l = scene.layers.find(x => x.id === recent[i]);
      if (l && l !== layer && drawn(l)) return l.id;
    }
    // A camera, null or adjustment layer has no picture of its own to pulse, so it is never the guess.
    const own = l => drawn(l) && l !== layer && l.type !== 'camera' && l.type !== 'null' && l.type !== 'adjustment';
    const pick = scene.layers.find(own);   // layers[0] is the top of the stack
    return pick ? pick.id : layer.id;
  }

  /* The Target layer list's rows, for both sheets: every layer by its name, the sounds marked, and one that is never there while this sound plays
     says so and cannot be picked (#1381 clause 4). */
  function targetRows(scene, layer) {
    const rows = scene.layers.map(l => {
      const nm = l.name || l.type || 'Layer';
      // an Extract Audio twin is already NAMED "… (audio)"
      return { layer: l, text: nm + (isAudioOnly(l) && !/\(audio\)\s*$/.test(nm) ? ' (audio)' : ''), off: !together(layer, l), twin: false };
    });
    /* #1381 (5): TWO LAYERS OF ONE NAME ARE TOLD APART. His words: "the Target layer list in Audio to keyframes shows two rows both called "Star",
       with no way to tell them apart." Each of them adds the time it is on the timeline (and its colour tag, ar2Menu), and where that is the same
       too, which of them it is, counted from the top as the timeline has them. */
    const alike = () => { const by = new Map(); rows.forEach(r => by.set(r.text, (by.get(r.text) || []).concat(r))); return Array.from(by.values()).filter(g => g.length > 1); };
    const at = v => (Math.round(v * 100) / 100).toFixed(2);
    alike().forEach(g => g.forEach(r => { const s = r.layer.start || 0; r.twin = true; r.text += ' · ' + at(s) + ' to ' + at(s + (r.layer.duration || 0)) + ' s'; }));
    alike().forEach(g => g.forEach((r, i) => { r.text += ' · ' + (i + 1) + ' of ' + g.length; }));
    return rows;
  }
  function fillTargets(sel, rows, targetId) {
    rows.forEach(r => {
      const o = document.createElement('option');
      o.value = r.layer.id;
      o.textContent = r.text + (r.off ? ' · ' + NOT_THERE : '');
      if (r.twin && r.layer.labelColor) o.dataset.tag = r.layer.labelColor;
      o.disabled = r.off;
      if (r.layer.id === targetId) o.selected = true;
      sel.appendChild(o);
    });
  }

  /* Exposed because closing this sheet is not just removing the node: it also takes back a
     CAPTURE-PHASE keydown listener on `window` that calls stopPropagation on everything. A test
     removed the node directly and left that listener behind, and every key press in the rest of the
     suite was swallowed before it reached anything — which surfaced as "the toast cannot be operated
     from the keyboard" (queue 496) and cost a debugging pass to trace back to here. Anything that
     wants this sheet gone should call this. */
  function closeSheet(root) {
    if (!root) return;
    if (root._ar2Shut) { const s = root._ar2Shut; root._ar2Shut = null; s(); }   // #1255 MAR2: its loop, its panel's place, Export back
    if (root._arKeyHandler) { window.removeEventListener('keydown', root._arKeyHandler, true); root._arKeyHandler = null; }
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  function openSheet(layer) {
    if (!layer) return;
    const scene = FM.scene; if (!scene) return;
    const at = layer.start || 0;

    // ---- initial state ----
    const sel = FM.selectedLayer ? FM.selectedLayer(scene) : null;
    const st = {
      band: 'overall', gain: 1, smoothing: 0.4, floor: 0,
      targetId: defaultTarget(scene, layer, sel),
      prop: 'scale', min: 100, max: 140,
      reqId: 0, debounce: 0,
    };
    function targetLayer() { return scene.layers.find(l => l.id === st.targetId) || layer; }

    // Meta for either kind of target. Effect params describe themselves through the registry, so
    // their unit and domain come from the same schema the inspector's slider uses. (#1346: and an amount is in percent here as it is
    // on its card, FM.fxUnitOf: `show` is the stored number as the sheet says it, `toStore` the sheet's as the bake writes it.)
    function metaOf(prop) {
      const fxT = parseFxProp(prop);
      if (!fxT) return PROP_META[prop] || PROP_META.scale;
      const eff = FM.fxAt(targetLayer(), fxT.path);
      const sch = eff && fxParamSchema(eff.type, fxT.key);
      if (!sch) return PROP_META.scale;
      const U = FM.fxUnitOf(sch);
      return { label: sch.label, unit: U.unit, def: null, toStore: v => v / U.k, show: v => (U.k === 1 ? v : Math.round(v * U.k * 1e6) / 1e6), schema: sch, eff: eff };
    }
    function defRange(prop) {
      const meta = metaOf(prop);
      if (meta.def) return meta.def.slice();
      const t = targetLayer(), fxT = parseFxProp(prop);
      if (fxT && meta.schema) {
        // quiet = where the control sits now, loud = the top of its range: "it stays put, then peaks"
        const sch = meta.schema;
        const cur = FM.evalProp((meta.eff.params || {})[fxT.key], at);
        const lo = cur == null ? sch.min : cur;
        return [meta.show(lo >= sch.max ? sch.min : lo), meta.show(sch.max)];
      }
      const cur = Math.round(FM.evalProp(t.transform[prop], at) || 0);
      return [cur, cur + 80];
    }
    function smoothingTimes() {   // one slider -> attack/release seconds
      return { attack: 0.005 + st.smoothing * 0.055, release: 0.03 + st.smoothing * 0.37 };
    }
    (function initRange() { const r = defRange(st.prop); st.min = r[0]; st.max = r[1]; })();
    if (FM._fullLook && FM._fullLook()) { ar2Sheet(layer, st, targetLayer, metaOf, defRange, smoothingTimes); return; }   // #1255 MAR2, graph first

    // ---- DOM ----
    const root = document.createElement('div');
    root.id = 'ar-sheet';
    const wide = window.innerWidth >= 640;
    root.style.cssText = 'position:fixed;inset:0;z-index:190;display:flex;justify-content:center;align-items:' +
      (wide ? 'center' : 'flex-end') + ';background:rgba(0,0,0,.5);';
    root.addEventListener('pointerdown', e => { if (e.target === root) closeSheet(root); });
    // Swallow global editor shortcuts while the modal is up. app.js binds keydown on window in the BUBBLE
    // phase, so a capture-phase window listener here runs first and stops it — regardless of whether focus
    // sits in the sheet or on <body> (a root-scoped listener would miss the body-focused case, and then
    // Backspace/Delete would delete the layer BEHIND the sheet). Esc closes; the sheet's own inputs get
    // their keystrokes because their handlers already ran before this stops further propagation.
    root._arKeyHandler = e => {
      if (e.key === 'Escape') { closeSheet(root); return; }
      const inSheet = root.contains(e.target);
      const editing = inSheet && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName || '');
      if (!editing) e.stopPropagation();   // let typing in the sheet's own fields through; block everything else from the editor
    };
    window.addEventListener('keydown', root._arKeyHandler, true);

    const sheet = document.createElement('div');
    sheet.className = 'ar-card';   // a hook for its entrance (#912) — every look it has is still the inline style below
    sheet.style.cssText = 'width:100%;max-width:460px;max-height:92vh;overflow:auto;background:var(--panel);' +
      'border:1px solid var(--line);border-radius:' + (wide ? '14px' : '16px 16px 0 0') +
      ';padding:16px 16px calc(16px + env(safe-area-inset-bottom));box-shadow:0 -6px 30px rgba(0,0,0,.5);' +
      '-webkit-user-select:none;user-select:none;';
    sheet.addEventListener('pointerdown', e => e.stopPropagation());
    root.appendChild(sheet);

    // header
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:2px;';
    const h = document.createElement('div');
    h.textContent = 'Audio → keyframes';   // same name as the button that opens it — one concept, one label
    h.style.cssText = 'font-size:16px;font-weight:700;flex:1;';
    const close = document.createElement('button');
    close.setAttribute('aria-label', 'Close');
    close.style.cssText = 'width:40px;height:40px;flex:0 0 40px;display:flex;align-items:center;justify-content:center;background:var(--panel-2);border:1px solid var(--line);border-radius:8px;color:var(--text-dim);cursor:pointer;';
    close.innerHTML = svg('M6 6l12 12M18 6L6 18');
    close.addEventListener('click', () => closeSheet(root));
    head.appendChild(h); head.appendChild(close);
    sheet.appendChild(head);

    const sub = document.createElement('div');
    sub.textContent = 'Drive a property from this clip’s loudness.';
    sub.style.cssText = 'font-size:12px;color:var(--text-dim);margin-bottom:14px;';
    sheet.appendChild(sub);

    // band segmented
    sheet.appendChild(fieldLabel('Band'));
    const bandSeg = document.createElement('div');
    bandSeg.className = 'seg';
    bandSeg.style.cssText = 'margin-bottom:12px;';
    const bandBtns = {};
    ['overall', 'bass', 'mid', 'treble'].forEach(b => {
      const btn = document.createElement('button');
      btn.className = 'seg-btn' + (b === st.band ? ' on' : '');
      btn.style.minHeight = '40px';
      btn.textContent = b[0].toUpperCase() + b.slice(1);
      btn.addEventListener('click', () => {
        st.band = b;
        Object.keys(bandBtns).forEach(k => bandBtns[k].classList.toggle('on', k === b));
        recompute();
      });
      bandBtns[b] = btn; bandSeg.appendChild(btn);
    });
    sheet.appendChild(bandSeg);

    // live preview
    const preWrap = document.createElement('div');
    preWrap.style.cssText = 'position:relative;height:74px;background:var(--panel-2);border:1px solid var(--line);border-radius:8px;overflow:hidden;margin-bottom:14px;';
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;display:block;';
    const preMsg = document.createElement('div');
    preMsg.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11.5px;color:var(--text-faint);pointer-events:none;';
    preWrap.appendChild(canvas); preWrap.appendChild(preMsg);
    sheet.appendChild(preWrap);

    // sliders
    /* THE EXPLANATIONS (queue 325). Written as what the slider DOES to the picture, not as what it does
       to the signal — "attack and release envelope" is true and useless. Each one names the symptom you
       would be trying to fix when you reach for it, because that is how anyone actually finds the right
       slider. */
    const gainRow = slider('Sensitivity', 0.5, 4, 0.1, st.gain, v => '×' + v.toFixed(1), v => { st.gain = v; recompute(); },
      'How hard the sound pushes. Turn it up if the movement is too small to notice, down if it slams to the limit and stays there.');
    const smoothRow = slider('Smoothing', 0, 1, 0.01, st.smoothing, v => Math.round(v * 100) + '%', v => { st.smoothing = v; recompute(); },
      'How quickly it settles back. Low is twitchy and snaps on every beat; high glides and rides the overall loudness.');
    const floorRow = slider('Threshold', 0, 0.8, 0.01, st.floor, v => v <= 0 ? 'off' : Math.round(v * 100) + '%', v => { st.floor = v; recompute(); },
      'How loud a sound has to be before anything moves. Raise it so only the beats count and quiet parts sit still.');
    sheet.appendChild(gainRow.row); sheet.appendChild(smoothRow.row); sheet.appendChild(floorRow.row);

    // target + property selects
    sheet.appendChild(fieldLabel('Target layer'));
    const targetSel = document.createElement('select');
    styleSelect(targetSel);
    fillTargets(targetSel, targetRows(scene, layer), st.targetId);
    targetSel.addEventListener('change', () => { st.targetId = targetSel.value; buildPropOptions(); resetRange(); sayWhen(); });
    sheet.appendChild(targetSel);
    const when = document.createElement('div');   // #1381 (4): which part of the sound the keys cover, when the layer is there for a part of it only
    when.className = 'ar-when'; when.setAttribute('role', 'status');
    when.style.cssText = 'font-size:12px;line-height:1.35;color:var(--text-dim);margin:-4px 0 12px;overflow-wrap:anywhere;';
    function sayWhen() { when.textContent = whenLine(layer, targetLayer()); when.style.display = when.textContent ? '' : 'none'; }
    sayWhen();
    sheet.appendChild(when);

    sheet.appendChild(fieldLabel('Property'));
    const propSel = document.createElement('select');
    styleSelect(propSel);
    // The list depends on the TARGET, so it is rebuilt whenever the target changes: transform props
    // first, then a group per effect on that layer exposing its keyframable controls. This is what
    // makes the whole effect catalogue beat-reactive instead of just move/scale/fade.
    function buildPropOptions() {
      propSel.textContent = '';
      const addOpt = (parent, value, label) => {
        const o = document.createElement('option'); o.value = value; o.textContent = label;
        if (value === st.prop) o.selected = true; parent.appendChild(o);
      };
      const base = document.createElement('optgroup'); base.label = 'Transform';
      Object.keys(PROP_META).forEach(p => addOpt(base, p, PROP_META[p].label));
      propSel.appendChild(base);

      let n = 0;
      FM.eachFx(targetLayer(), (eff, path, parent) => {
        if (eff.enabled === false) return;
        if (parent && parent.enabled === false) return;   // a child of a disabled filter is not drivable either
        const reg = FM.fxRegistry && FM.fxRegistry.get(eff.type);
        const controls = ((reg && reg.params) || []).filter(p => p.keyframable && p.type === 'range' && !p.retired);   // retired (#904): a control with no row is no target either
        if (!controls.length) return;
        const g = document.createElement('optgroup');
        // A child is named under its filter, so two copies of the same effect in different filters
        // are told apart in the list rather than appearing twice with the same label.
        const own = (reg && reg.label) || eff.type;
        const preg = parent && FM.fxRegistry && FM.fxRegistry.get(parent.type);
        g.label = parent ? (((preg && preg.label) || parent.type) + ' \u203a ' + own) : own;
        controls.forEach(c => { addOpt(g, FM.fxAddr(path, c.key, 'fx', ':'), c.label); n++; });
        propSel.appendChild(g);
      });
      // the previously chosen effect param may not exist on the new target — fall back to Scale
      if (parseFxProp(st.prop) && !propSel.querySelector('option[value="' + st.prop + '"]')) {
        st.prop = 'scale';
        const opt = propSel.querySelector('option[value="scale"]'); if (opt) opt.selected = true;
      }
      return n;
    }
    buildPropOptions();
    propSel.addEventListener('change', () => { st.prop = propSel.value; resetRange(); });
    sheet.appendChild(propSel);

    // range Min -> Max
    sheet.appendChild(fieldLabel('Range (quiet → loud)'));
    const rangeRow = document.createElement('div');
    rangeRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:16px;';
    const minIn = rangeField('min');
    const arrow = document.createElement('span'); arrow.textContent = '→'; arrow.style.cssText = 'color:var(--text-dim);flex:0 0 auto;';
    const maxIn = rangeField('max');
    const unit = document.createElement('span'); unit.style.cssText = 'color:var(--text-dim);flex:0 0 auto;min-width:20px;';
    unit.textContent = metaOf(st.prop).unit;
    rangeRow.appendChild(minIn); rangeRow.appendChild(arrow); rangeRow.appendChild(maxIn); rangeRow.appendChild(unit);
    sheet.appendChild(rangeRow);

    /* Quiet and loud stop where the bake stops here too (#1351 item 6; the logger's call of 12 Dec: a box that takes 150 while the bake
       stops at 100 says the same wrong thing in either look). A value past an end stops there as he types it, one that another digit can
       still bring back waits until he leaves the box, and the box then says the value that is used. */
    function rangeField(which) {
      const inp = numField(st[which], v => {
        const r = boxLimits(st.prop, metaOf(st.prop)), end = pastEnd(inp.value, r);
        if (end != null) inp.value = end;
        st[which] = Math.max(r[0], Math.min(r[1], v));
      });
      inp.addEventListener('change', () => { inp.value = st[which]; });
      return inp;
    }
    function resetRange() {
      const d = defRange(st.prop), ends = boxLimits(st.prop, metaOf(st.prop)), r = d.map(v => Math.max(ends[0], Math.min(ends[1], v)));
      st.min = r[0]; st.max = r[1];
      minIn.value = st.min; maxIn.value = st.max;
      unit.textContent = metaOf(st.prop).unit;
    }

    // footer
    const foot = document.createElement('div');
    foot.style.cssText = 'display:flex;gap:10px;';
    const cancel = document.createElement('button');
    cancel.className = 'btn'; cancel.textContent = 'Cancel';
    cancel.style.cssText += ';flex:1;justify-content:center;min-height:44px;';
    cancel.addEventListener('click', () => closeSheet(root));
    const apply = document.createElement('button');
    apply.className = 'btn btn-accent'; apply.textContent = 'Apply';
    apply.style.cssText += ';flex:1;justify-content:center;min-height:44px;';
    apply.addEventListener('click', async () => {
      const meta = metaOf(st.prop);
      apply.disabled = true; apply.textContent = 'Applying…';
      const times = smoothingTimes();
      const n = await FM.audioReact.bake(layer, {
        band: st.band, gain: st.gain, attack: times.attack, release: times.release, floor: st.floor,
        targetLayerId: st.targetId, prop: st.prop,
        outMin: meta.toStore(st.min), outMax: meta.toStore(st.max),
      });
      closeSheet(root);
      if (!n && FM.toast) FM.toast('Nothing baked');
    });
    foot.appendChild(cancel); foot.appendChild(apply);
    sheet.appendChild(foot);

    document.body.appendChild(root);

    // ---- live preview recompute (debounced; band change re-renders the offline filter once) ----
    function draw(values) {
      const dpr = window.devicePixelRatio || 1;
      const w = preWrap.clientWidth, hgt = preWrap.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(hgt * dpr));
      const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, hgt);
      if (!values || !values.length) return;
      const pad = 5, bh = hgt - pad * 2;
      g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, hgt - pad); g.lineTo(w, hgt - pad); g.stroke();
      const xat = i => (values.length < 2) ? 0 : (i / (values.length - 1)) * w;
      const yat = v => (hgt - pad) - v * bh;
      g.beginPath();
      g.moveTo(0, hgt - pad);
      for (let i = 0; i < values.length; i++) g.lineTo(xat(i), yat(values[i]));
      g.lineTo(w, hgt - pad); g.closePath();
      g.fillStyle = 'rgba(41,217,187,.18)'; g.fill();
      g.beginPath();
      for (let i = 0; i < values.length; i++) { const x = xat(i), y = yat(values[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.strokeStyle = (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '#29d9bb').trim();   // canvas can't resolve a CSS var — read the computed value
      g.lineWidth = 1.8; g.stroke();
    }
    function recompute() {
      clearTimeout(st.debounce);
      preMsg.textContent = 'Decoding…';
      const id = ++st.reqId;
      st.debounce = setTimeout(async () => {
        const times = smoothingTimes();
        let env = null;
        try {
          env = await FM.audioEnvelope(layer, { band: st.band, gain: st.gain, attack: times.attack, release: times.release, floor: st.floor });
        } catch (e) { env = null; }
        if (id !== st.reqId || !root.parentNode) return;   // superseded / closed
        if (!env) { preMsg.textContent = 'This clip has no audio'; draw(null); return; }
        preMsg.textContent = '';
        draw(env.values);
      }, 160);
    }
    recompute();   // kick immediately — the 160ms debounce gives the sheet time to lay out before draw() reads its width (rAF gets paused when the pane is backgrounded)
  }

  /* ═══ #1255 MAR2: GRAPH FIRST (1255-PICKS row 177, the recommended by his default rule after "the audio react sheet is kind of like,
     I don't know. It's not the best ... I don't like how the lines on the sliders are invisible" and "the version on computer doesn't
     even look like it was designed for computer", 23 Nov; boards menus2/MAR2-dark-phone and MAR-REC-{light-phone,dark-desk,light-desk})
     ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
     ONLY UNDER THE NEW LOOK IN THE FULL EDITOR (FM._fullLook); openSheet's state (the band, Sensitivity, Smoothing, Threshold, the
     target, the property and its range) and its bake are the ones used here, and today's sheet stays for the look off.
     THE GRAPH IS THE CONTROL. Its curve is the reaction: the clip's loudness in the chosen band (FM.audioEnvelope at Sensitivity 1 and
     no Threshold, the thin line, times Sensitivity) and what moves (the vermilion ink over its soft fill: the same gate and rescale
     audioEnvelope applies, so the curve is what Apply bakes). Under the dashed Threshold line nothing moves; the Threshold key on the
     curve's right edge drags it. On the left edge the range: the loud value at the top and the quiet value at the bottom, each a chip
     to drag up or down or to tap and type. The playhead crosses it where it is in the clip. Under it the three drag rulers with their
     tracks in sight (rule 12), then the target layer and the property, then Cancel and Apply. No line of explanation (rule 14).
     ON A PHONE a sheet from the bottom with its grab line, its height its content's, never over the top bar.
     ON A COMPUTER a wide left panel (B4r's place and one step, FM.fxB4r: the boards' 790 of a 1440 screen) designed for it: the band,
     the sound itself and the reaction on one time axis in the wide column, the rulers, the target and the property in the right one,
     Cancel and Apply at the foot. Export hides while it is open (the desk board). */
  const AR2_ICO = {
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    ud: '<path d="M8.5 9 12 5.5 15.5 9M8.5 15l3.5 3.5 3.5-3.5"/>',
    caret: '<path d="M7 10l5 5 5-5"/>',
    tick: '<path d="M5 12.5l4.3 4.3L19 7.2"/>',
  };
  const AR2_STAGE_MIN = 150;   // a phone's stage under the sheet is never smaller (the board's is 179 at 390 x 844); the sheet then scrolls
  /* the form MAR2 takes: a computer's left panel where B4r's panel can be (701 px and up, the look on, the editor on screen), else a phone's
     sheet. Read when the sheet opens, and again on every resize of the window while it is up (ar2Sheet's reform) */
  function ar2Desk() { return !!(window.matchMedia && window.matchMedia('(min-width: 701px)').matches && FM.fxB4r && FM.fxB4r.wanted && FM.fxB4r.wanted()); }
  /* a list as the app's own menu hung from its box (D1): the options in their groups (each group's name over its items when there are
     two or more), the chosen one ticked; a pick sets the list and sends its change */
  function ar2Menu(box, sel) {
    const items = [], kids = Array.from(sel.children), groups = kids.filter(g => g.tagName === 'OPTGROUP').length;
    const tick = on => { const s = document.createElement('span'); s.className = 'ctx-ic ar2-mtick'; if (on) s.innerHTML = ar2Svg('tick'); return s; };
    // #1381 (5): after the tick, the colour tag of a layer another one shares its name with (fillTargets)
    const lead = o => { const f = document.createDocumentFragment(); f.append(tick(o.value === sel.value)); if (o.dataset.tag) { const d = ar2El('i', 'ar2-mdot'); d.style.backgroundColor = o.dataset.tag; f.append(d); } return f; };
    kids.forEach(g => {
      const opts = g.tagName === 'OPTGROUP' ? Array.from(g.children) : [g];
      if (g.tagName === 'OPTGROUP' && groups > 1) { const h = document.createElement('div'); h.className = 'ar2-mhead'; h.textContent = g.label; items.push({ headEl: h }); }
      opts.forEach(o => items.push({ label: o.textContent, disabled: o.disabled, iconEl: lead(o), action: () => {
        if (sel.value === o.value) return;
        sel.value = o.value; sel.dispatchEvent(new Event('change'));
      } }));
    });
    /* hung from the box he sees: on a computer that is the button itself (its name stands above it), on a phone the whole 54 px box with
       the name inside it, not the button, which there is only the value's line, so the menu opened over the box's own name (the logger's
       review, round 3) */
    const r = (box.closest('#ar-sheet.ar2-desk') ? box : (box.closest('.ar2-ddw') || box)).getBoundingClientRect();
    /* …and exactly as wide as that box, its edges on the box's (the logger's call, 11 Dec: D1's own 212 px stood wider than a phone's
       175 px box); a long name wraps inside it */
    FM.contextMenu.show(r.left, r.bottom + 6, items, { from: r, opener: box, fit: true });
  }
  function ar2Svg(k, cls) { return '<svg class="ar2-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + AR2_ICO[k] + '</svg>'; }
  function ar2El(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function ar2Clock(s) { s = Math.max(0, s || 0); const m = Math.floor(s / 60), r = Math.round(s - m * 60); return r === 60 ? (m + 1) + ':00' : m + ':' + (r < 10 ? '0' : '') + r; }
  /* the time labels under the graph (#1351 item 5): their steps, in seconds, and one label; a sound under 10 s shows its tenths, 0:00.5 */
  const AR2_STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600];
  function ar2Tick(s, tenths) {
    if (!tenths) return ar2Clock(s);
    const d = Math.round(s * 10), m = Math.floor(d / 600), r = d - m * 600;
    return m + ':' + (r < 100 ? '0' : '') + Math.floor(r / 10) + '.' + (r % 10);
  }
  const AR2_NS = 'http://www.w3.org/2000/svg';
  function ar2Path(svg, cls) { const p = document.createElementNS(AR2_NS, cls === 'gt' ? 'rect' : cls === 'gpd' ? 'circle' : 'path'); p.setAttribute('class', cls); svg.appendChild(p); return p; }

  function ar2Sheet(layer, st, targetLayer, metaOf, defRange, smoothingTimes) {
    const scene = FM.scene;
    const desk = ar2Desk();
    const at0 = layer.start || 0, dur = Math.max(0.001, layer.duration || 0);
    let raw = null, sound = null, busy = false, raf = 0, lastT = null, ro = null, fitNeed = -1, natH = 0, roomCss = '';

    const root = ar2El('div', 'ar2' + (desk ? ' ar2-desk' : ''));
    root.id = 'ar-sheet';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Audio to keyframes');
    // a list's menu open over the sheet (D1) has the keys and the tap outside it: they close the menu, not the sheet
    const menuUp = () => { const m = document.getElementById('ctx-menu'); return !!m && !m.classList.contains('hidden'); };
    root.addEventListener('pointerdown', e => { if (e.target === root && !menuUp()) closeSheet(root); });
    // …and once the menu has had them they stop at the document, so the editor's keys stay off while the sheet is up
    const menuKeys = e => { if (menuUp() && document.getElementById('ctx-menu').contains(e.target)) e.stopPropagation(); };
    document.addEventListener('keydown', menuKeys);
    root._arKeyHandler = e => {
      if (menuUp() && document.getElementById('ctx-menu').contains(e.target)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSheet(root); return; }   // #1306 (a second reading): the sheet's alone, as the sound pads'; it went on and stepped the card behind back too
      // the Threshold key's arrows, here: this listener keeps every key from the target below it (the editor's keys stay off)
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.target && e.target.classList && e.target.classList.contains('ar2-thh') && root.contains(e.target)) {
        e.preventDefault(); e.stopPropagation();
        setFloor(Math.round(Math.max(0, Math.min(0.8, st.floor + (e.key === 'ArrowUp' ? 0.01 : -0.01))) * 100) / 100);
        return;
      }
      // #1306 (review): a ruler's hand has keys of its own (the arrows, Page Up and Down, Home and End, Enter to type), and they never reached it
      const own = root.contains(e.target) && (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName || '') || arHand(e));
      if (!own) e.stopPropagation();   // the editor's keys stay off while it is up, as today's sheet keeps them
    };
    const arHand = e => !!(e.target && e.target.closest && e.target.closest('.fx-v2-hit'));
    window.addEventListener('keydown', root._arKeyHandler, true);
    root.addEventListener('keydown', e => { if (arHand(e)) e.stopPropagation(); });   // …and a key it has no use for stops at the sheet
    /* a press inside the card goes on to the document (the root's own handler closes only for a press on the root itself): the app's
       menu (js/contextmenu.js) reads presses there to close a list's menu and to know its box's next tap opens it again */
    const card = ar2El('div', 'ar2-card');
    root.appendChild(card);

    // ---- the header: the title (the button's own name), the clip the sound comes from, close ----
    const head = ar2El('div', 'ar2-head');
    head.appendChild(ar2El('i', 'ar2-grab'));
    head.appendChild(ar2El('span', 'ar2-title', 'Audio → keyframes'));
    const src = ar2El('span', 'ar2-src');
    const srcDot = ar2El('i');
    try { const c = FM._clipColorOf ? FM._clipColorOf(layer) : ''; if (c) srcDot.style.background = c; } catch (e) {}
    src.append(srcDot, ar2El('span', null, layer.name || 'Clip'));
    head.appendChild(src);
    head.appendChild(ar2El('span', 'ar2-sp'));
    const xBtn = ar2El('button', 'ar2-ib ar2-x'); xBtn.type = 'button'; xBtn.setAttribute('aria-label', 'Close'); xBtn.innerHTML = ar2Svg('x');
    xBtn.addEventListener('click', () => closeSheet(root));
    head.appendChild(xBtn);

    // ---- the band ----
    const bandRow = ar2El('div', 'ar2-band');
    bandRow.appendChild(ar2El('span', 'ar2-lbl', 'Band'));
    const seg = ar2El('div', 'ar2-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Band');
    ['overall', 'bass', 'mid', 'treble'].forEach(b => {
      const btn = ar2El('button', b === st.band ? 'on' : '', b[0].toUpperCase() + b.slice(1));
      btn.type = 'button'; btn.dataset.band = b; btn.setAttribute('aria-pressed', b === st.band ? 'true' : 'false');
      btn.addEventListener('click', () => {
        st.band = b;
        Array.from(seg.children).forEach(n => { const on = n.dataset.band === b; n.classList.toggle('on', on); n.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        recompute();
      });
      seg.appendChild(btn);
    });
    bandRow.appendChild(seg);

    // ---- the sound (a computer's wide column): the clip's loudness as bars, on the reaction's time axis ----
    const soundBlk = ar2El('div', 'ar2-blk ar2-sound');
    const sLbl = ar2El('div', 'ar2-lbl', 'Sound');
    sLbl.appendChild(ar2El('b', null, (layer.name || 'Clip') + ' · ' + ar2Clock(dur)));
    const wcard = ar2El('div', 'ar2-wcard');
    const wsvg = document.createElementNS(AR2_NS, 'svg'); wsvg.setAttribute('class', 'ar2-wv'); wsvg.setAttribute('preserveAspectRatio', 'none'); wsvg.setAttribute('aria-hidden', 'true');
    const wph = ar2El('i', 'ar2-wph');
    wcard.append(wsvg, wph);
    soundBlk.append(sLbl, wcard);

    // ---- the reaction: the y axis (the range) and the plot ----
    const graphBlk = ar2El('div', 'ar2-blk ar2-reaction');
    const gLbl = ar2El('div', 'ar2-lbl', 'Reaction'), gWho = ar2El('b');
    gLbl.appendChild(gWho);
    const gcard = ar2El('div', 'ar2-graph');
    const yax = ar2El('div', 'ar2-yax');
    const plot = ar2El('div', 'ar2-plot');
    gcard.append(yax, plot);
    const tax = ar2El('div', 'ar2-tax');
    graphBlk.append(gLbl, gcard, tax);
    const svg = document.createElementNS(AR2_NS, 'svg'); svg.setAttribute('class', 'ar2-gr'); svg.setAttribute('aria-hidden', 'true');
    plot.appendChild(svg);
    const P = {};
    ['gg1', 'gg2', 'gg3'].forEach(k => { P[k] = ar2Path(svg, 'gg'); });
    P.gb = ar2Path(svg, 'gb'); P.graw = ar2Path(svg, 'graw'); P.gt = ar2Path(svg, 'gt'); P.gtl = ar2Path(svg, 'gtl');
    P.ga = ar2Path(svg, 'ga'); P.gl = ar2Path(svg, 'gl'); P.gph = ar2Path(svg, 'gph'); P.gpd = ar2Path(svg, 'gpd');
    const msg = ar2El('div', 'ar2-msg');
    plot.appendChild(msg);

    // the range's two chips on the axis: drag up or down, or tap and type
    function unitOf() { return metaOf(st.prop).unit || ''; }
    function fmtV(v) { const u = unitOf(), n = Math.round(v * 100) / 100; return n + (u === '%' || u === '°' || !u ? u : ' ' + u); }
    // the ends of the property's own range, as the chips show them, and a value held to them
    function limits() { return boxLimits(st.prop, metaOf(st.prop)); }
    function inRange(v) { const r = limits(); return Math.max(r[0], Math.min(r[1], v)); }
    function stepOf() { const m = metaOf(st.prop); if (m.schema && m.schema.step) return m.show(m.schema.step); if (m.schema) return Math.max(0.01, (m.schema.max - m.schema.min) / 200); return 1; }
    function chip(which, label) {
      const box = ar2El('span', 'ar2-chip ar2-chip-' + which);   // not a label: a label's click would hand a drag's end to the field
      box.setAttribute('aria-label', label);
      const inp = ar2El('input', 'ar2-chip-in'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.setAttribute('aria-label', label);
      box.appendChild(inp);
      box.insertAdjacentHTML('beforeend', ar2Svg('ud'));
      const get = () => (which === 'max' ? st.max : st.min), put = v => { v = inRange(v); if (which === 'max') st.max = v; else st.min = v; paintRange(); drawGraph(); };
      const typed = () => parseFloat(String(inp.value).replace(/[^0-9.+-]/g, ''));
      let drag = null;
      box.addEventListener('pointerdown', e => {
        if (document.activeElement === inp) return;   // typing: the field has the pointer
        e.preventDefault();
        drag = { id: e.pointerId, y: e.clientY, v: get(), moved: false };
        try { box.setPointerCapture(e.pointerId); } catch (err) {}
      });
      box.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.id) return;
        const dy = drag.y - e.clientY;
        if (!drag.moved && Math.abs(dy) < 4) return;
        drag.moved = true;
        const s = stepOf();
        put(Math.round((drag.v + Math.round(dy / 3) * s) / s) * s);
      });
      const up = e => {
        if (!drag || e.pointerId !== drag.id) return;
        const tap = !drag.moved && e.type === 'pointerup'; drag = null;
        if (tap) { inp.focus(); inp.select(); }
      };
      box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
      inp.addEventListener('change', () => { const v = typed(); if (isFinite(v)) put(v); else paintRange(); });
      /* as he types, a value past an end of the range stops at that end at once, in the box too (pastEnd above); one that another digit
         can still bring back waits for the change. The number alone, as he types it: its unit is back when he leaves the box */
      inp.addEventListener('input', () => {
        const end = pastEnd(inp.value, limits());
        if (end == null) return;
        put(end); inp.value = String(Math.round(get() * 100) / 100);
      });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); put(get() + (e.key === 'ArrowUp' ? 1 : -1) * stepOf()); }
      });
      inp.addEventListener('blur', paintRange);
      return { box: box, inp: inp };
    }
    const loud = chip('max', 'Range loud'), quiet = chip('min', 'Range quiet');
    /* the range's name on one line, Range (the logger's call, 11 Dec): Loud and Quiet already stand at the axis's two ends, and the
       board's second line, (quiet → loud), wrapped in the 86 px column */
    yax.append(ar2El('span', 'ar2-glab ar2-glab-top', 'Loud'), loud.box, ar2El('span', 'ar2-yl', 'Range'), quiet.box, ar2El('span', 'ar2-glab ar2-glab-bot', 'Quiet'));
    function paintRange() {
      if (document.activeElement !== loud.inp) loud.inp.value = fmtV(st.max);
      if (document.activeElement !== quiet.inp) quiet.inp.value = fmtV(st.min);
      const t = targetLayer(), m = metaOf(st.prop);
      gWho.textContent = (t.name || t.type || 'Layer') + ' · ' + m.label;
    }

    // the Threshold key on the curve's right edge
    const thh = ar2El('span', 'ar2-thh');
    thh.setAttribute('role', 'slider'); thh.tabIndex = 0; thh.setAttribute('aria-label', 'Threshold'); thh.setAttribute('aria-valuemin', '0'); thh.setAttribute('aria-valuemax', '80');
    const thhV = ar2El('b');
    thh.append(document.createTextNode('Threshold '), thhV);
    thh.insertAdjacentHTML('beforeend', ar2Svg('ud', 'ar2-ic-s'));
    plot.appendChild(thh);
    let thDrag = null, thOff = 0;   // thOff: how far from its line he took the key, so a drag starts from the value it has
    thh.addEventListener('pointerdown', e => {
      const r = plot.getBoundingClientRect();
      e.preventDefault(); thDrag = e.pointerId; thOff = e.clientY - r.top - yOf(st.floor, r.height);
      try { thh.setPointerCapture(e.pointerId); } catch (err) {}
    });
    thh.addEventListener('pointermove', e => {
      if (thDrag !== e.pointerId) return;
      const r = plot.getBoundingClientRect(), H = r.height, v = ((H - 10) - (e.clientY - r.top - thOff)) / Math.max(1, H - 20);
      setFloor(Math.round(Math.max(0, Math.min(0.8, v)) * 100) / 100);
    });
    const thUp = e => { if (thDrag === e.pointerId) thDrag = null; };
    thh.addEventListener('pointerup', thUp); thh.addEventListener('pointercancel', thUp);   // its arrow keys: root._arKeyHandler above

    // ---- the three drag rulers (rule 12: their tracks in sight; the app's own M6r control) ----
    const rulers = ar2El('div', 'ar2-rulers');
    function ruler(label, o) {
      const row = ar2El('div', 'ar2-irow');
      row.appendChild(ar2El('span', 'ar2-irl', label));
      const val = ar2El('input', 'ar2-val'); val.type = 'text'; val.setAttribute('aria-label', label); val.value = o.say(o.read());
      let strip;
      if (FM._tickStrip) strip = FM._tickStrip({ min: o.min, max: o.max, step: o.step, unit: o.unit, dflt: o.dflt, q: 0, read: o.read, apply: v => { o.set(v); val.value = o.say(v); }, release: () => {} });
      else {
        strip = ar2El('input', 'ar2-range'); strip.type = 'range'; strip.min = o.min; strip.max = o.max; strip.step = o.step; strip.value = o.read();
        strip.setAttribute('aria-label', label);
        strip.addEventListener('input', () => { const v = parseFloat(strip.value); o.set(v); val.value = o.say(v); });
      }
      strip.classList.add('ar2-strip');
      strip._says = o.say;   // its words for a number, said by the hand too
      if (FM._rulerHand) FM._rulerHand(strip, val, { label: label, unit: '', show: v => { val.value = o.say(v); } });   // #1306: the hand every other ruler has, the box in its own words, each on its own step
      val.addEventListener('change', () => {
        let v = parseFloat(String(val.value).replace(/[^0-9.+-]/g, ''));
        if (!isFinite(v)) v = /off/i.test(val.value) ? o.min : o.read();
        v = Math.max(o.min, Math.min(o.max, Math.round(v / o.step) * o.step));
        o.set(v); val.value = o.say(v);
        if (strip._sync) strip._sync(v); else strip.value = v;
      });
      val.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); val.blur(); } });
      row.append(strip, val);
      rulers.appendChild(row);
      return { row: row, val: val, strip: strip, o: o };
    }
    const rGain = ruler('Sensitivity', { min: 0.5, max: 4, step: 0.1, unit: '', dflt: 1, read: () => st.gain, set: v => { st.gain = Math.round(v * 10) / 10; drawGraph(); }, say: v => '×' + (+v).toFixed(1) });
    const rSmooth = ruler('Smoothing', { min: 0, max: 100, step: 1, unit: '%', dflt: 40, read: () => Math.round(st.smoothing * 100), set: v => { st.smoothing = Math.round(v) / 100; recompute(); }, say: v => Math.round(v) + '%' });
    const rFloor = ruler('Threshold', { min: 0, max: 80, step: 1, unit: '%', dflt: 0, read: () => Math.round(st.floor * 100), set: v => { st.floor = Math.round(v) / 100; drawGraph(); }, say: v => (v <= 0 ? 'Off' : Math.round(v) + '%') });
    function setFloor(v) {
      st.floor = v;
      rFloor.val.value = rFloor.o.say(Math.round(v * 100));
      if (rFloor.strip._sync) rFloor.strip._sync(Math.round(v * 100)); else rFloor.strip.value = Math.round(v * 100);
      drawGraph();
    }

    /* ---- the target layer and the property: today's lists, in a box that names the choice ----
       The box opens the app's own menu, hung from it (D1, FM.contextMenu with the box's rect and the box), not the system's picker
       (the logger's call, round 2): its items are the list's options in their groups, the chosen one ticked with a drawn tick; a pick
       sets the list and sends its change, so today's handlers below do the rest. The list itself is kept, out of sight, as the store. */
    function ddBox(key) {
      const w = ar2El('div', 'ar2-ddw');
      w.appendChild(ar2El('span', 'ar2-k', key));
      const box = ar2El('button', 'ar2-dd'), v = ar2El('span', 'ar2-v'), sel = ar2El('select', 'ar2-sel');
      box.type = 'button'; box.setAttribute('aria-haspopup', 'menu');
      sel.setAttribute('aria-label', key); sel.hidden = true; sel.tabIndex = -1;
      box.append(v);
      box.insertAdjacentHTML('beforeend', ar2Svg('caret'));
      w.append(box, sel);
      box.addEventListener('click', () => { if (FM.contextMenu) ar2Menu(box, sel); });
      return { w: w, v: v, sel: sel, box: box };
    }
    const tgt = ddBox('Target layer'), prop = ddBox('Property'), rows = targetRows(scene, layer);
    fillTargets(tgt.sel, rows, st.targetId);
    const when = ar2El('p', 'ar2-when');   // #1381 (4): which part of the sound the keys cover, when the layer is there for a part of it only
    when.setAttribute('role', 'status');
    function propOptions() {
      const sel = prop.sel;
      sel.textContent = '';
      const addOpt = (parent, value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; if (value === st.prop) o.selected = true; parent.appendChild(o); };
      const base = document.createElement('optgroup'); base.label = 'Transform';
      Object.keys(PROP_META).forEach(p => addOpt(base, p, PROP_META[p].label));
      sel.appendChild(base);
      FM.eachFx(targetLayer(), (eff, path, parent) => {
        if (eff.enabled === false || (parent && parent.enabled === false)) return;
        const reg = FM.fxRegistry && FM.fxRegistry.get(eff.type);
        const controls = ((reg && reg.params) || []).filter(p => p.keyframable && p.type === 'range' && !p.retired);
        if (!controls.length) return;
        const g = document.createElement('optgroup');
        const own = (reg && reg.label) || eff.type, preg = parent && FM.fxRegistry && FM.fxRegistry.get(parent.type);
        g.label = parent ? (((preg && preg.label) || parent.type) + ' › ' + own) : own;
        controls.forEach(c => addOpt(g, FM.fxAddr(path, c.key, 'fx', ':'), c.label));
        sel.appendChild(g);
      });
      if (parseFxProp(st.prop) && !Array.from(sel.options).some(o => o.value === st.prop)) { st.prop = 'scale'; sel.value = 'scale'; }
    }
    function paintDD() {
      const t = targetLayer(), row = rows.find(r => r.twin && r.layer === t);   // #1381 (5): a name two layers share, said and marked as its row in the list is
      const says = row ? row.text : (t.name || t.type || 'Layer');
      tgt.v.textContent = '';
      const dot = ar2El('i', 'ar2-sw');
      try { const c = FM._clipColorOf ? FM._clipColorOf(t) : ''; if (c) dot.style.background = c; } catch (e) {}
      if (row && t.labelColor) dot.style.backgroundColor = t.labelColor;
      tgt.v.append(dot, document.createTextNode(says));
      prop.v.textContent = metaOf(st.prop).label;
      tgt.box.setAttribute('aria-label', 'Target layer: ' + says);
      prop.box.setAttribute('aria-label', 'Property: ' + metaOf(st.prop).label);
      when.textContent = whenLine(layer, t); when.hidden = !when.textContent;
    }
    // (a setting his own keyframes carry past an end at the clip's start opens at that end)
    function resetRange() { const r = defRange(st.prop); st.min = inRange(r[0]); st.max = inRange(r[1]); paintRange(); paintDD(); drawGraph(); }
    propOptions();
    tgt.sel.addEventListener('change', () => { st.targetId = tgt.sel.value; propOptions(); resetRange(); });
    prop.sel.addEventListener('change', () => { st.prop = prop.sel.value; resetRange(); });

    // ---- Cancel and Apply ----
    const foot = ar2El('div', 'ar2-foot');
    const cancel = ar2El('button', 'ar2-btn', 'Cancel'); cancel.type = 'button';
    cancel.addEventListener('click', () => closeSheet(root));
    const apply = ar2El('button', 'ar2-btn ar2-pri', 'Apply'); apply.type = 'button';
    apply.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      const meta = metaOf(st.prop);
      apply.disabled = true; apply.textContent = 'Applying…';
      const times = smoothingTimes();
      const n = await FM.audioReact.bake(layer, {
        band: st.band, gain: st.gain, attack: times.attack, release: times.release, floor: st.floor,
        targetLayerId: st.targetId, prop: st.prop,
        outMin: meta.toStore(st.min), outMax: meta.toStore(st.max),
      });
      closeSheet(root);
      if (!n && FM.toast) FM.toast('Nothing baked');
    });
    foot.append(cancel, apply);

    // ---- laid out: a phone's sheet, or a computer's two columns ----
    card.appendChild(head);
    if (desk) {
      const cols = ar2El('div', 'ar2-cols'), c1 = ar2El('div', 'ar2-col'), c2 = ar2El('div', 'ar2-col ar2-col2');
      c1.append(bandRow, soundBlk, graphBlk);
      c2.append(rulers, ar2El('i', 'ar2-rule'), tgt.w, when, prop.w);
      cols.append(c1, c2);
      card.append(cols, foot);
    } else {
      const body = ar2El('div', 'ar2-body'), targets = ar2El('div', 'ar2-targets');
      targets.append(tgt.w, prop.w);
      body.append(bandRow, graphBlk, rulers, targets, when);
      card.append(body, foot);
    }
    paintRange(); paintDD();
    document.body.appendChild(root);
    window.addEventListener('resize', reform);   // first of this sheet's resize listeners: a sheet built again takes the phone's own off before it runs
    if (desk) { document.body.classList.add('ar2-open'); FM.fxB4r.on(card); }
    else {
      // never over the top bar: the sheet's room is from the top bar's foot down
      const bar = document.getElementById('topbar-m') || document.getElementById('topbar');
      const top = bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0;
      roomCss = 'calc(100% - ' + top + 'px)';
      card.style.setProperty('--ar2-room', roomCss);
      stageFit();
      window.addEventListener('resize', stageReflow);
    }
    /* #1255 MAR2 ON A PHONE, THE PICTURE WHOLE ABOVE THE SHEET (the logger's call, round 2; MAR2-dark-phone draws the stage 179 px
       over its sheet). S70's move belongs to the inspector's docked sheet (js/mobile.js hugDock measures that sheet and lays it), so
       this sheet sets the stage band itself: under body.ar2-hug the second row of #app (#main, the stage) is --ar2-stage-h
       (tools/look/layout/audio-tools.css), the room from the stage's top to this sheet's top with the sheet at its own height, and
       never under AR2_STAGE_MIN (the sheet's body then scrolls); the canvas re-fit in the same task with its pan and zoom put back.
       Only ever smaller: a sheet short enough to leave the stage its own height leaves it alone. It is put back on close, and
       nothing of it is saved: his timeline's height (fm_tl_h, --tl-h, --stage-h) is never written. (natH and fitNeed are declared at
       the top of ar2Sheet: stageFit runs above this point.) */
    function stageFit() {
      if (desk || !root.parentNode) return;
      const app = document.getElementById('app'), main = document.getElementById('main');
      if (!app || !main) return;
      const hugged = document.body.classList.contains('ar2-hug');
      if (!hugged) natH = main.getBoundingClientRect().height;   // the stage's own height, before this sheet set one
      const H = document.documentElement.clientHeight, sTop = Math.round(main.getBoundingClientRect().top);
      const mh = card.style.maxHeight; card.style.maxHeight = 'none';
      const need = Math.ceil(card.getBoundingClientRect().height);
      card.style.maxHeight = mh;
      fitNeed = need;
      let S = Math.floor(H - sTop - need);
      // the sheet's own room, from the top bar's foot down, unless the floor below takes some of it (set again on every fit)
      const room = S < AR2_STAGE_MIN && natH > AR2_STAGE_MIN ? Math.max(120, H - sTop - AR2_STAGE_MIN) + 'px' : roomCss;
      if (card.style.getPropertyValue('--ar2-room') !== room) card.style.setProperty('--ar2-room', room);
      // the picture already stands whole above the sheet, or the stage is already no taller than the floor: it is left as it is
      if (S >= natH - 0.5 || natH <= AR2_STAGE_MIN) { stageUnhug(); return; }
      if (S < AR2_STAGE_MIN) S = AR2_STAGE_MIN;
      if (hugged && app.style.getPropertyValue('--ar2-stage-h') === S + 'px') return;
      const vp = FM.viewport, keep = vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null;
      document.body.classList.add('ar2-hug');
      app.style.setProperty('--ar2-stage-h', S + 'px');
      stageRefit(keep);
    }
    function stageUnhug() {
      if (!document.body.classList.contains('ar2-hug')) return;
      const vp = FM.viewport, keep = vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null, app = document.getElementById('app');
      document.body.classList.remove('ar2-hug');
      if (app) app.style.removeProperty('--ar2-stage-h');
      stageRefit(keep);
    }
    function stageRefit(keep) {
      try { if (FM.resizeCanvas) FM.resizeCanvas(); } catch (e) {}
      const vp = FM.viewport;
      if (vp && keep && (vp.x !== keep.x || vp.y !== keep.y || vp.scale !== keep.scale)) { vp.x = keep.x; vp.y = keep.y; vp.scale = keep.scale; try { vp.apply(); } catch (e) {} }
      try { if (FM.canvasEdit && FM.canvasEdit.stageResized) FM.canvasEdit.stageResized(); } catch (e) {}
    }
    // a new window size gives the stage a new height of its own: read it again with the band off, then fit
    function stageReflow() { stageUnhug(); stageFit(); }
    function stageBack() {
      window.removeEventListener('resize', stageReflow);
      const was = document.body.classList.contains('ar2-hug');
      stageUnhug();
      /* the inspector's docked sheet (the way in: a clip's Volume card) may have been laid against the smaller stage while this sheet
         was up (a refresh or a resize docks it again): with the stage its own height it is docked once more, by its own code */
      if (was && document.body.classList.contains('m-editing') && FM._dockSheet) FM._dockSheet();
    }
    /* #1255 MAR2 ACROSS 701 PX (the logger's review, round 3). The form is chosen when the sheet opens, so a panel whose window then
       crossed to a phone's width (a phone turned upright with it up, a window made narrow) stood 790 px wide at the left of a smaller
       window with Close, Cancel and Apply off the screen, and a phone's sheet that crossed the other way stayed a phone's sheet on a
       computer. On every resize the form is read again, and when it no longer matches the window this sheet is shut as Cancel shuts it
       and built again in the other form from the same settings: st holds every one of them (the band, the three rulers, the target, the
       property and the range), so nothing he set is lost, and building a sheet costs no more than opening one. Not while Apply is
       baking: that sheet closes itself when the bake is done, and its card is never wider than the window meanwhile (audio-tools.css). */
    function reform() {
      if (busy || !root.parentNode || ar2Desk() === desk) return;
      closeSheet(root);
      ar2Sheet(layer, st, targetLayer, metaOf, defRange, smoothingTimes);
    }

    // ---- the graph, drawn from the envelope's numbers ----
    function yOf(v, H) { return (H - 10) - v * (H - 20); }
    function drawGraph() {
      const W = Math.max(1, Math.round(plot.clientWidth)), H = Math.max(1, Math.round(plot.clientHeight));
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      [0.75, 0.5, 0.25].forEach((f, i) => P['gg' + (i + 1)].setAttribute('d', 'M0 ' + yOf(f, H).toFixed(1) + ' H' + W));
      P.gb.setAttribute('d', 'M0 ' + yOf(0, H).toFixed(1) + ' H' + W);
      const fl = st.floor, yt = yOf(fl, H), y0 = yOf(0, H);
      P.gt.setAttribute('x', '0'); P.gt.setAttribute('width', String(W));
      P.gt.setAttribute('y', yt.toFixed(1)); P.gt.setAttribute('height', Math.max(0, y0 - yt).toFixed(1));
      P.gt.style.display = P.gtl.style.display = fl > 0 ? '' : 'none';
      P.gtl.setAttribute('d', 'M0 ' + yt.toFixed(1) + ' H' + W);
      thh.style.top = Math.min(yt, H - 16).toFixed(1) + 'px';   // 24 px tall and centred there: on the lowest line itself (Off) its foot was past the graph
      thhV.textContent = fl > 0 ? Math.round(fl * 100) + '%' : 'Off';
      thh.setAttribute('aria-valuenow', String(Math.round(fl * 100))); thh.setAttribute('aria-valuetext', thhV.textContent);
      if (!raw || !raw.length) { ['graw', 'ga', 'gl'].forEach(k => P[k].setAttribute('d', '')); drawHead(true); return; }
      // one point per pixel at most: the loudest moment in each, so a beat is never lost between two points
      const n = raw.length, cols = Math.min(W, n), pre = new Array(cols);
      for (let c = 0; c < cols; c++) {
        let m = 0;
        for (let i = Math.floor(c * n / cols), z = Math.max(i + 1, Math.floor((c + 1) * n / cols)); i < z && i < n; i++) if (raw[i] > m) m = raw[i];
        pre[c] = Math.min(1, m * st.gain);
      }
      const post = pre.map(v => (fl > 0 ? Math.max(0, Math.min(1, (v - fl) / Math.max(1e-6, 1 - fl))) : v));
      const xOf = c => (cols < 2 ? 0 : c / (cols - 1) * W);
      let dr = '', dl = '';
      for (let c = 0; c < cols; c++) {
        const x = xOf(c).toFixed(1);
        dr += (c ? ' L' : 'M') + x + ' ' + yOf(pre[c], H).toFixed(1);
        dl += (c ? ' L' : 'M') + x + ' ' + yOf(post[c], H).toFixed(1);
      }
      P.graw.setAttribute('d', dr); P.gl.setAttribute('d', dl);
      P.ga.setAttribute('d', 'M0 ' + y0.toFixed(1) + ' L' + dl.slice(1) + ' L' + W + ' ' + y0.toFixed(1) + ' Z');
      P._post = post;
      drawHead(true);
    }
    /* the time labels under the plot: each stands at its own moment, the first at the plot's left end and one at the sound's end at its
       right, and they step by the smallest of AR2_STEPS that leaves 8 px between two of them in the plot's width, a whole second or more
       where the labels are whole seconds, so no two ever read the same (#1351 item 5: the quarters of a 1.8 s sound, in whole seconds,
       read 0:00 0:00 0:01 0:01 0:02) */
    function drawTax() {
      const cs = getComputedStyle(tax), W = tax.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      if (!(W > 0)) return;   // a phone's sheet draws no time axis
      const tenths = dur < 10, one = ar2El('span', null, ar2Tick(dur, tenths));
      tax.textContent = ''; tax.appendChild(one);
      const w = one.offsetWidth, step = AR2_STEPS.find(s => (tenths || s >= 1) && s / dur * (W - w) >= w + 8) || AR2_STEPS[AR2_STEPS.length - 1];
      tax.textContent = '';
      for (let i = 0; i * step <= dur + 1e-6; i++) {
        const p = Math.min(1, i * step / dur) * 100, n = ar2El('span', null, ar2Tick(i * step, tenths));
        n.style.left = p + '%'; n.style.transform = 'translateX(' + -p + '%)';
        tax.appendChild(n);
      }
    }
    // where the playhead is in the clip: the line, and the dot on the curve
    function drawHead(force) {
      const t = FM.time || 0;
      if (!force && t === lastT) return;
      lastT = t;
      const W = Math.max(1, plot.clientWidth), H = Math.max(1, plot.clientHeight), f = (t - at0) / dur, inside = f >= 0 && f <= 1;
      P.gph.style.display = P.gpd.style.display = inside ? '' : 'none';
      wph.style.display = inside ? '' : 'none';
      if (!inside) return;
      const x = (f * W).toFixed(1), post = P._post;
      P.gph.setAttribute('d', 'M' + x + ' 0 V' + H);
      const v = post && post.length ? post[Math.min(post.length - 1, Math.round(f * (post.length - 1)))] : 0;
      P.gpd.setAttribute('cx', x); P.gpd.setAttribute('cy', yOf(v, H).toFixed(1)); P.gpd.setAttribute('r', '4');
      wph.style.left = 'calc(10px + (100% - 20px) * ' + f.toFixed(4) + ')';   // inside the card's 10 px sides, where its bars are
    }
    // the sound's bars (a computer's wide column), from its overall loudness
    function drawSound() {
      if (!desk) return;
      const W = Math.max(1, Math.round(wcard.clientWidth - 20)), H = 64, n = sound ? sound.length : 0, bars = Math.max(1, Math.floor(W / 3.4));
      wsvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      wsvg.textContent = '';
      for (let b = 0; b < bars; b++) {
        let m = 0;
        if (n) for (let i = Math.floor(b * n / bars), z = Math.max(i + 1, Math.floor((b + 1) * n / bars)); i < z && i < n; i++) if (sound[i] > m) m = sound[i];
        const h = Math.max(2, m * (H - 4)), r = document.createElementNS(AR2_NS, 'rect');
        r.setAttribute('x', (b * W / bars).toFixed(1)); r.setAttribute('y', ((H - h) / 2).toFixed(1)); r.setAttribute('width', '2'); r.setAttribute('height', h.toFixed(1)); r.setAttribute('rx', '1');
        wsvg.appendChild(r);
      }
    }
    // the loudness in the band at this Smoothing, at Sensitivity 1 and no Threshold: those two are drawn from it at once
    function recompute() {
      clearTimeout(st.debounce);
      msg.textContent = raw ? '' : 'Decoding…';
      const id = ++st.reqId;
      st.debounce = setTimeout(async () => {
        const times = smoothingTimes();
        let env = null;
        try { env = await FM.audioEnvelope(layer, { band: st.band, gain: 1, attack: times.attack, release: times.release, floor: 0 }); } catch (e) { env = null; }
        if (id !== st.reqId || !root.parentNode) return;
        if (!env) { msg.textContent = 'This clip has no audio'; raw = null; drawGraph(); return; }
        msg.textContent = '';
        raw = env.values;
        drawGraph();
      }, 160);
    }
    if (desk) {
      FM.audioEnvelope(layer, { band: 'overall', gain: 1, attack: 0.005, release: 0.03, floor: 0 }).then(env => {
        if (!root.parentNode || !env) return;
        sound = env.values; drawSound();
      }, () => {});
    }
    if (window.ResizeObserver) {
      // the sheet's height changes with what it holds (a name on a second line): a phone's stage follows it
      ro = new ResizeObserver(() => { drawGraph(); drawSound(); drawTax(); if (!desk && Math.abs(card.getBoundingClientRect().height - fitNeed) > 2) stageFit(); });
      ro.observe(plot); if (desk) ro.observe(wcard); else ro.observe(card);
    }
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!(FM._fullLook && FM._fullLook())) { closeSheet(root); return; }   // the look turned off, or the Simple editor: not this sheet's
      drawHead(false);
    };
    raf = requestAnimationFrame(frame);
    root._ar2Shut = () => {
      if (raf) cancelAnimationFrame(raf); raf = 0;
      clearTimeout(st.debounce); st.reqId++;
      if (ro) ro.disconnect();
      window.removeEventListener('resize', reform);
      document.removeEventListener('keydown', menuKeys);
      if (menuUp() && FM.contextMenu && FM.contextMenu.hide) FM.contextMenu.hide();   // a list's menu goes with its sheet
      if (desk) { document.body.classList.remove('ar2-open'); if (FM.fxB4r && FM.fxB4r.off) FM.fxB4r.off(card); }
      else stageBack();   // the stage its own height again, the canvas re-fit with its pan and zoom kept
    };
    drawGraph();
    drawTax();
    recompute();
  }

  // ---- tiny UI helpers --------------------------------------------------------------------------

  function svg(path) {
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="' + path + '"/></svg>';
  }
  function fieldLabel(text) {
    const d = document.createElement('div');
    d.textContent = text;
    d.style.cssText = 'font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.4px;color:var(--text-faint);margin:0 0 6px;';
    return d;
  }
  function styleSelect(s) {
    s.style.cssText = 'width:100%;min-height:44px;background:var(--panel-2);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:0 10px;font-size:13px;margin-bottom:12px;-webkit-appearance:none;appearance:none;';
  }
  function numField(val, onInput) {
    const inp = document.createElement('input');
    inp.type = 'number'; inp.value = val;
    inp.style.cssText = 'flex:1;min-width:0;min-height:44px;background:var(--panel-2);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:0 10px;font-size:14px;text-align:center;';
    inp.addEventListener('input', () => { const v = parseFloat(inp.value); if (!isNaN(v)) onInput(v); });
    return inp;
  }
  /* `hint` is the last argument and it is the whole of queue 325's remaining work (his words: *"I'm
     confused by the three audio sliders so explain better"*). These three were a bare word each —
     Sensitivity, Smoothing, Threshold — over a track with no explanation anywhere on the sheet, which
     is three pieces of audio jargon and no way in.
     Under the label rather than beside it: the value readout already owns the right-hand end of that
     row, and a description squeezed between them is the thing nobody reads. */
  function slider(label, min, max, step, val, fmt, onInput, hint) {
    const row = document.createElement('div');
    row.style.cssText = 'margin-bottom:12px;';
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px;';
    const lb = document.createElement('span'); lb.textContent = label; lb.style.cssText = 'font-size:12.5px;color:var(--text);';
    const vb = document.createElement('span'); vb.textContent = fmt(val); vb.style.cssText = 'font-size:12px;color:var(--accent);font-variant-numeric:tabular-nums;';
    top.appendChild(lb); top.appendChild(vb);
    row.appendChild(top);
    if (hint) {
      const hn = document.createElement('div');
      hn.className = 'ar-hint';
      hn.textContent = hint;
      hn.style.cssText = 'font-size:11px;line-height:1.35;color:var(--text-faint);margin:-1px 0 5px;';
      row.appendChild(hn);
    }
    const inp = document.createElement('input');
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = val;
    inp.style.cssText = 'width:100%;height:40px;accent-color:var(--accent);';
    inp.addEventListener('input', () => { const v = parseFloat(inp.value); vb.textContent = fmt(v); onInput(v); });
    row.appendChild(inp);
    return { row: row, input: inp };
  }
})(window.FM);
