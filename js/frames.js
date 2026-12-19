/* FreeMotion — Frame cache.
 * Decodes a video clip's frames into an array of ImageBitmaps so we can render any frame
 * synchronously and in any order. This is what makes REVERSE playback smooth (HTML video
 * can't play backward, and per-frame seeking can't keep up at playback speed). It's also
 * the groundwork for frame interpolation / smooth slow-mo later.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  // ONE seek queue per media element. The frame cache and the timeline filmstrip both seek the
  // SAME <video>; on a page reload they ran interleaved, so each 'seeked' could belong to the
  // OTHER build and the cache captured wrong/duplicated frames — smooth slow-mo looked different
  // after every refresh. Serializing every seek-consumer through the element's lock fixes it.
  function seekLock(rec, fn) {
    const prev = rec._seekLock || Promise.resolve();
    const p = prev.then(fn, fn);
    rec._seekLock = p.catch(() => {});
    return p;
  }

  /* HOLD THE ELEMENT FOR AS LONG AS YOU NEED IT, not just for one seek (queue 690). The exporter
   * steps every clip's OWN <video> frame by frame, and took no part in the queue above — so an export
   * started while the timeline was still drawing a clip's filmstrip fought it for the element. The
   * export's frame landed mid-seek (readyState 1, which the compositor skips in an export) and came
   * out BLACK: measured, the first 16-22 frames of a 3 s file, with nothing said. On his phone, with
   * several 4K clips, the strips take seconds to draw after a project opens — about as long as it
   * takes to tap Export and Export MP4.
   * A per-seek lock is not enough: a strip queued behind another clip could start between the
   * export's seek landing and the compositor drawing that frame. So the exporter takes the lock
   * ONCE, before its first frame, and gives it back when the file is done; anything that asks in
   * between (a strip, a preview cache build) simply waits its turn.
   * `ready` resolves when every earlier user has finished; `release` may be called before that too
   * (a Cancel while waiting), in which case the lock is passed straight on the moment it arrives. */
  FM.holdSeekLock = function (rec) {
    let give = null, released = false, onReady = null;
    const ready = new Promise(function (r) { onReady = r; });
    seekLock(rec, function () {
      return new Promise(function (done) {
        if (released) { done(); onReady(); return; }
        give = done; onReady();
      });
    });
    return { ready: ready, release: function () { released = true; if (give) { const g = give; give = null; g(); } } };
  };

  /* SEEK INSIDE THE FRAME, NOT ONTO ITS EDGE (queue 690). A clip's frame k starts at k/fps, and the
   * browser holds that in whole microseconds — a phone's 30 fps clip has frames at 33333, 66667,
   * 100000 µs … — while a seek to 2/30 = 0.0666666… is held as 66666 µs: one microsecond BEFORE
   * frame 2 starts, so the element shows frame 1. Every export frame is taken at exactly f / fps, so
   * it hit that edge on a third of them: the file read 0,1,1,3,4,4,6,7,7 … — source frames 2, 5, 8 …
   * never in it and the one before each played twice. A plain 30 fps phone clip juddered in the
   * export while the preview (which plays the clip natively) was smooth.
   * Half a millisecond is far below one frame at any real rate (4 ms at 240 fps), and lands every
   * seek unambiguously inside the frame that starts at that moment. Measured on a bare element:
   * k/30 showed 1,1,3,4,4,6 …, k/30 + 0.5 ms showed 1,2,3,4,5,6. Clamped short of the clip's end,
   * the same as the old targets were. */
  const INSIDE_FRAME = 0.0005;
  FM.frameSeekTarget = function (time, dur) {
    return Math.min(Math.max(time || 0, 0) + INSIDE_FRAME, Math.max(0, (dur || 0) - 0.001));
  };

  /* #1277: 'seeked' COMES BEFORE THE PICTURE DOES. Like `seeking` and readyState it says where the element stands, not what it shows: another
   * part of the browser puts the new picture up, and on a busy device that is a moment later. A copy taken in between is the last one again. A
   * release's own test run caught it (15 Dec): three frames in a row of a reversed clip, each copied with the element at the right time, not
   * seeking, readyState 4, and all three showed the frame before them. In a file that is a short freeze, and three frames that are nowhere.
   * A VideoFrame made of the element is the very picture a copy would take, and it says which moment that is of and how long it lasts; no pixel
   * is read for it. So that is looked at before a copy, and the picture is waited for only when it cannot be the one that was asked for:
   *   - the moment asked for lies outside it, and it is the picture of the last copy, or further off than it lasts itself. A new one that is a
   *     hair beside the moment is right: a phone's frames do not all last as long as the file says.
   *   - for LATE_MS at most, and waits for nothing take no more than LOST_MS of a clip's job in all: the picture may be right as it is (the last
   *     frame, where the sound runs on). A job is over when nothing has been asked of the clip for five seconds.
   * So the timers here are only those of a late picture (a tab in the background runs them once a second). A browser that does not say how long its
   * picture lasts is asked once a clip, not at every frame, and its copies are taken at once, as they always were. */
  const LATE_MS = 400, LOST_MS = 1000, shownLast = new WeakMap();   // a video element -> { at: the picture of its last copy, used: when that was, lost: ms waited for nothing, mute: it does not say }
  function shownNow(el, s) {   // in microseconds of the clip; null when nothing can be said
    if (s.mute || typeof VideoFrame !== 'function') return null;
    let f = null;
    try {
      f = new VideoFrame(el);
      if (f.duration > 0) return { at: f.timestamp, lasts: f.duration };
      s.mute = true;
    } catch (e) {} finally { if (f) { try { f.close(); } catch (e) {} } }
    return null;
  }
  function isLate(p, us, last) {
    const off = us < p.at ? p.at - us : us - p.at - p.lasts;   // how far outside the picture the moment lies; under 0 when it is inside
    return off >= 0 && (last == null || p.at === last || off > p.lasts);
  }
  // Calls go() once `el` shows its picture of moment t (seconds), or when that has been waited for long enough. stop: as in seekAndPaint.
  FM.whenShown = function (el, t, go, stop) {
    const us = t * 1e6, began = performance.now();
    let s = shownLast.get(el);
    if (!s || began - s.used > 5000) shownLast.set(el, s = { at: null, used: began, lost: 0, mute: false });
    const look = function () {
      const p = shownNow(el, s), now = performance.now(), late = !!p && !(stop && stop()) && isLate(p, us, s.at);
      s.used = now;
      if (late && now - began < Math.min(LATE_MS, LOST_MS - s.lost)) { setTimeout(look, 4); return; }
      if (late) s.lost += now - began;
      s.at = p ? p.at : null;
      go();
    };
    look();
  };

  // Seek to t and capture as soon as the seek completes and its picture is there. (Avoid post-'seeked' timers:
  // backgrounded tabs clamp setTimeout to ~1s, which would make decoding crawl.)
  /* stop (optional, #663): asked before each re-seek. When it says yes the element is no longer ours (Play
     took it), so a miss is not retried: the 'seeked' was Play's, and seeking back would move his clip. */
  function seekAndPaint(el, t, stop) {
    return new Promise(res => {
      let tries = 0, emptied = false;
      const attempt = () => {
        let done = false;
        const fin = () => {
          if (done) return;
          done = true;
          el.removeEventListener('seeked', fin);
          el.removeEventListener('emptied', onEmptied);
          // A stale 'seeked' (another consumer's seek landing) or the 500ms cap can leave the
          // element on the WRONG frame — verify we actually arrived, one re-seek per miss.
          // Not on an element that was just EMPTIED: there is no frame left to arrive at.
          if (!emptied && !(stop && stop()) && Math.abs((el.currentTime || 0) - t) > 0.2 && tries < 2) { tries++; attempt(); return; }
          if (emptied) { res(); return; }
          FM.whenShown(el, t, res, stop);   // #1277
        };
        /* The clip was released under this seek (queue 690, hunt f) — its project was left and its src taken
           away. 'seeked' will never come, so stop now rather than sit out the 500 ms cap (and its re-seeks). */
        const onEmptied = () => { emptied = true; fin(); };
        el.addEventListener('seeked', fin);
        el.addEventListener('emptied', onEmptied);
        try { el.currentTime = t; } catch (e) { fin(); }
        setTimeout(fin, 500); // fallback cap if 'seeked' never fires
      };
      attempt();
    });
  }

  /* Wait for an element to become decodable — but never for one that has been RELEASED (queue 690, hunt f).
   * Both builders below waited up to 3 s for 'loadeddata'. When he leaves a project, js/media.js release()
   * takes the src away and marks the record `_released`; 'loadeddata' can then never fire, and every strip
   * build still queued for that project's clips sat out the full 3 s, one after another, in the app's ONE
   * strip queue — so the clips of the project he had just opened stayed blank bars behind them (measured
   * 0.6 s to a filmstrip opened directly, 9 s after looking into three other projects on the way). Taking
   * the src away fires 'emptied', so a wait already in progress ends then too. */
  function waitDecodable(el) {
    return new Promise(r => {
      let t = 0;
      const on = () => { el.removeEventListener('loadeddata', on); el.removeEventListener('emptied', on); clearTimeout(t); r(); };
      el.addEventListener('loadeddata', on);
      el.addEventListener('emptied', on);
      t = setTimeout(on, 3000);
    });
  }

  /* #1234: THE FRAMES OF A CLIP ARE MADE FOR THE PART OF ITS FILE THAT IS SHOWN. They used to be spread over the whole file, at most 900 of them and
   * no more than the memory allows, so a short cut out of a long video got only the few that fell inside it: 3 s cut from a minute of 1080p and
   * reversed played, and came out of the export, at about 3 frames a second. Now whoever asks says which part it needs (FM.buildFrameCache's
   * from and to, in the file's own seconds), and a cache says which part it has: t0 to t1, its first frame being number `first` of the file's
   * own grid. A cache without them has the whole file.
   *   FM.clipSpan(rec, layers)         the part of the file those layers show, with what a transition shows past their ends; null when that
   *                                    cannot be told, and then the whole file is decoded.
   *   FM.frameCacheAt(fc, local)       where a moment of the file falls among a cache's frames. Every reader picks its frame from this number.
   *   FM.frameCacheHas(fc, local)      was the cache made for that moment? One it was not made for is drawn from the clip itself, sought, as
   *                                    it is while there are no frames at all.
   *   FM.frameCacheCovers(fc, part)    …for all of a part (null: the whole file)?
   *   FM.frameCacheServes(layer)       …for every moment this layer shows? */
  const TINY = 1e-6;
  FM.clipSpan = function (rec, layers) {
    const dur = (rec && rec.duration) || 0;
    let from = Infinity, to = -Infinity;
    const take = v => { if (v != null && isFinite(v)) { from = Math.min(from, v); to = Math.max(to, v); } };
    (layers || []).forEach(l => {
      const start = Number(l.trimStart) || 0, n = FM.layerSourceAdvance(l, l.duration);
      if (!(n > 0)) return;
      take(start); take(start + n);
      // a transition draws the clip past its own end (FM.transitionProxy), so as far as it does
      const past = (at, side, by) => {
        const tr = FM.transitionAt ? FM.transitionAt(FM.scene, at) : null;
        if (tr && tr[side] === l) { const t = tr.cut + by * tr.d; take(FM.layerLocalTime(FM.transitionProxy(l, tr, t), t)); }
      };
      past(l.start, 'inc', -0.5); past(l.start + l.duration, 'out', 0.5);
    });
    if (!(dur > 0) || !(to > from)) return null;
    return { from: Math.max(0, Math.min(from, dur)), to: Math.min(to, dur) };
  };
  /* When a layer is on the picture: its own window, and as far past either end of it as a transition draws it there. */
  FM.drawnWindow = function (scene, l) {
    const past = (at, side) => { const tr = FM.transitionAt ? FM.transitionAt(scene, at) : null; return tr && tr[side] === l ? tr : null; };
    const end = l.start + l.duration, a = past(l.start, 'inc'), b = past(end, 'out');
    return { from: a ? Math.min(l.start, a.cut - a.d / 2) : l.start, to: b ? Math.max(end, b.cut + b.d / 2) : end };
  };
  /* A layer as the renderer draws it at t: in a transition a clip is drawn past its own end, or before its start (FM.transitionProxy). Anything else is itself. */
  FM.drawnLayer = function (scene, l, t) {
    const tr = FM.transitionAt ? FM.transitionAt(scene, t) : null;
    return tr && (tr.out === l || tr.inc === l) ? FM.transitionProxy(l, tr, t) : l;
  };
  /* WHICH LAYERS ARE SEEN, AND THROUGH WHOM (#1236, #1237, #1379). A layer is on the picture itself, or it is there through an effect of ANOTHER one: a Luma Matte, a map, a Match
   * Grade, a cube's face and a card's back each draw the layer picked for them, also one that a solo or Hide other layers leaves out of the picture, and the last two also one
   * whose eye is off. Whoever asks which clips need frames, and for when, asks here.
   * A Map of the layers that are seen: at = when, each { from, to } of the timeline; by = the layers that show it through an effect; own = it is on the picture itself. */
  FM.seenLayers = function (scene) {
    const ls = ((scene && scene.layers) || []).filter(Boolean), solo = ls.some(l => l.solo), seen = new Map();
    const off = l => !!(FM.groupHidden && FM.groupHidden(l));
    const show = (l, w, by) => {
      let s = seen.get(l);
      if (!s) seen.set(l, s = { at: [], by: [], own: false });
      if (!by) s.own = true; else if (s.by.indexOf(by) < 0) s.by.push(by);
      if (s.at.some(o => o.from <= w.from && o.to >= w.to)) return;   // known already: two that show each other end here too
      s.at.push(w);
      FM.eachRefFx(l, (fx, path, box) => {
        if (fx.enabled === false || (box && box.enabled === false)) return;
        FM.eachFxRef(fx, (key, id) => {
          const how = drawsPicked(fx, key), head = how && FM.layerById(scene, id);
          if (head) ls.forEach(q => {
            if (q === l || !(q === head || (head.splitOf && q.splitOf === head.splitOf))) return;   // either half of a split one, as FM.refLayerAt picks it
            if (off(q) || (q.visible === false && how < 2)) return;
            const a = Math.max(w.from, q.start), b = Math.min(w.to, q.start + q.duration);
            if (b > a) show(q, { from: a, to: b }, l);
          });
        });
      });
    };
    ls.forEach(l => {
      if (l.visible !== false && !(solo && !l.solo) && !off(l)) show(l, l.type === 'group' ? { from: -Infinity, to: Infinity } : FM.drawnWindow(scene, l));   // a group: whenever a piece of it is there
    });
    return seen;
  };
  // how an effect draws the layer picked as `key`: 0 not at all (Squish asks only where it is, the Music Visualiser listens to it), 1 as it stands, 2 also with its eye off
  function drawsPicked(fx, key) {
    if (fx.type === 'cube3d') return 2;
    if (fx.type === 'fliplayer') { const b = fx.params.back; return (b && typeof b === 'object') || Math.round(Number(b)) === 3 ? 2 : 0; }   // 3: Another layer
    const ps = FM.fxRegistry && FM.fxRegistry.paramsOf ? FM.fxRegistry.paramsOf(fx.type) : [];
    return fx.type === 'squish' || ps.some(p => p.key === key && p.audio) ? 0 : 1;
  }
  FM.frameCacheAt = function (fc, local) { return local * (fc.effFps || fc.fps) - (fc.first || 0); };
  FM.frameCacheHas = function (fc, local) { return !!fc && !(fc.t0 > 0 && local < fc.t0 - TINY) && !(fc.t1 < Infinity && local > fc.t1 + TINY); };
  FM.frameCacheCovers = function (fc, part) {
    if (!part) return !!fc && !(fc.t0 > 0) && !(fc.t1 < Infinity);
    return FM.frameCacheHas(fc, part.from) && FM.frameCacheHas(fc, part.to);
  };
  FM.frameCacheServes = function (layer) {
    const m = layer && FM.media && FM.media.get(layer.id), fc = m && m.frameCache;
    return !!(fc && fc.count) && FM.frameCacheCovers(fc, FM.clipSpan(m, [layer]));
  };
  /* WHICH FRAMES A CACHE TAKES, AND HOW LARGE THEY ARE. The file has a grid of frames at the asked rate, spread so that the last of them ends with
   * the file. A cache of part of it takes the grid's own frames, from one before the part to one after it (the two that frame blending mixes in at
   * its ends), so a moment is drawn from the very frame a cache of the whole file would have for it were there no limit. More frames than 900, or
   * than maxBytes holds, are spread evenly over what the cache takes, as ever.
   * maxDim: the longest side, when the clip's is longer (the preview; an export gives none and gets every pixel).
   * spare: up to that many seconds more at each end, as far as they fit at the full rate, so that a clip pulled out a little goes on playing from
   * the frames it has. The preview's alone, and the first to go when another clip needs the room (FM.previewFrameShare). */
  FM.frameCachePlan = function (rec, fps, opts) {
    opts = opts || {};
    const el = rec.el, dur = rec.duration || 0;
    const sw = (el && (el.videoWidth || el.naturalWidth)) || 0, sh = (el && (el.videoHeight || el.naturalHeight)) || 0;
    const k = opts.maxDim > 0 && sw > 0 && sh > 0 ? Math.min(1, opts.maxDim / Math.max(sw, sh)) : 1;
    const w = k < 1 ? Math.max(1, Math.round(sw * k)) : sw, h = k < 1 ? Math.max(1, Math.round(sh * k)) : sh, per = w * h * 4;
    const most = Math.min(900, opts.maxBytes > 0 && per > 0 ? Math.max(1, Math.floor(opts.maxBytes / per)) : 900);
    const all = Math.max(1, Math.round(dur * fps)), step = dur / all;
    let a = 0, b = all;
    if (opts.from != null && opts.to != null && step > 0) {
      a = Math.max(0, Math.min(all, Math.floor(opts.from / step)) - 1);
      b = Math.min(all, Math.ceil(opts.to / step) + 1);
      const more = opts.spare > 0 ? Math.min(Math.round(opts.spare / step), Math.floor((most - (b - a)) / 2)) : 0;
      if (more > 0) { a = Math.max(0, a - more); b = Math.min(all, b + more); }
    }
    const full = b - a, count = Math.min(most, full), span = full === all ? dur : full * step, t0 = a > 0 ? a * step : 0;
    const effFps = count === full ? all / Math.max(1e-6, dur) : count / Math.max(1e-6, span);
    return { w: w, h: h, per: per, resize: k < 1, count: count, full: full, t0: t0, t1: b === all ? Infinity : b * step, span: span, effFps: effFps, first: count === full ? a : t0 * effFps };
  };

  /* #1239: ONE SET OF PREVIEW FRAMES IS MADE AT A TIME. What a set may take is asked when its turn comes (FM.previewFrameShare), so every other is there to be counted and
   * thinned. Two made side by side each saw only what the other had asked for: a clip reversed while another's frames were made kept 18 of them, two pictures a second.
   * First come, first served: each waits for the one that asked before it, so one that makes way and asks again is behind those it made way for. Where none is being made
   * nothing is put off: `make` runs in the same step. */
  let lastTurn = null;
  FM.frameTurn = async function (make) {
    const before = lastTurn; let done = null;
    const mine = lastTurn = new Promise(r => { done = r; });
    if (before) await before;
    try { return await make(); } finally { if (lastTurn === mine) lastTurn = null; done(); }
  };
  /* #1239: the frames of a cache that a finer one can go on with: at = each in the place of `plan` nearest its own moment, which is never more than half a step away;
     left = how many find no place. */
  function framesKept(fc, plan) {
    const out = { at: new Array(plan.count), left: 0 }, step = plan.span / plan.count;
    fc.frames.forEach(b => {
      const i = b ? Math.round((b._at - plan.t0) / step) : -1;
      if (i >= 0 && i < plan.count && !out.at[i]) out.at[i] = b; else if (b) out.left++;
    });
    return out;
  }
  const closeFrame = b => { if (b && b.close) { try { b.close(); } catch (e) {} } };

  /* Decode the clip at `fps` into ImageBitmaps. Capped so very long clips stay bounded.
   * De-duplicated: concurrent calls for the same clip share one in-flight build, so rapidly
   * toggling reverse on/off can't kick off competing decodes (the source of the glitching). */
  // opts: { maxDim } downscales the longest side at decode so each cached ImageBitmap is bytes-bounded (the preview
  // only: an export gives none and gets full source resolution), { maxBytes } caps the total size by deriving the
  // frame count from a byte budget, { from, to } is the part of the file it is for (#1234, above; none = all of it).
  let makeMs = 0;
  FM.frameMakeMs = function () { return makeMs || 60; };   // #1237: how long a frame of the preview takes to make on this device; 60 ms until one clip has been made
  FM.buildFrameCache = function (rec, fps, onProgress, opts) {
    opts = opts || {};
    var scaled = opts.maxDim > 0;
    var part = opts.from != null && opts.to != null ? { from: opts.from, to: opts.to } : null;
    // Reuse only a cache of the SAME fps AND scaled-ness, so a downscaled preview cache is never silently
    // reused for a full-res export (exporter.js force-clears a scaled cache before exporting). #1234: …that has the part asked for.
    // fresh (#1239): make it finer. The frames it has stay in use until the new set is there, and go on in it (framesKept), so only the places between them are decoded and
    // no more is held at any moment than maxBytes.
    if (!opts.fresh && rec.frameCache && rec.frameCache.fps === fps && !!rec.frameCache.scaled === scaled && FM.frameCacheCovers(rec.frameCache, part)) return Promise.resolve(rec.frameCache);
    /* The IN-FLIGHT dedupe has to be key-aware too, and this is the whole bug. The reuse check above
     * correctly compares fps AND scaled-ness — but the next line used to hand back ANY running build.
     * prepareCaches exists precisely to guarantee a full-resolution export cache: it force-clears a
     * `scaled` one, then calls here with no maxDim. While a PREVIEW build is still running,
     * rec.frameCache is still null (it is only assigned when the build finishes), so that clear is a
     * no-op and the export was handed the preview promise instead.
     *
     * What that delivered: a reversed or frame-blend clip encoded from 640px (mobile) or 960px
     * (desktop) bitmaps upscaled to the layer's full frame box, so it is visibly soft and blocky in
     * the MP4/GIF/PNG sequence while every other layer is sharp — and at the preview cache's fps cap
     * of 24 inside a 30 or 60 fps export. The trigger is the ordinary one: open a project with a
     * reversed clip, which fires ensureReverseCache on load, and press Export while "Preparing
     * frames…" is still showing. No warning; re-exporting a minute later silently gives a different,
     * sharper file. */
    var key = fps + '|' + scaled;
    if (rec._building) {
      const its = rec._buildPart;   // #1234: the part of the file the running build is for (null: all of it)
      if (rec._buildKey === key && (!its || (part && its.from <= part.from + TINY && its.to >= part.to - TINY))) return rec._building;
      // A build of the WRONG shape is running. Wait it out (a rejection is not ours to handle), then
      // build the one that was actually asked for.
      return rec._building.catch(function () {}).then(function () { return FM.buildFrameCache(rec, fps, onProgress, opts); });
    }
    rec._buildKey = key; rec._buildPart = part;
    rec._building = seekLock(rec, async function () {
      try {
      const el = rec.el, dur = rec.duration || 0;
      // metadata alone isn't decodable frames — on a fresh reload the blob may still be warming up
      if (el && el.readyState < 2 && !rec._released) await waitDecodable(el);
      // A full 1080x1920 bitmap is ~8MB; a reversed/slow clip can need hundreds of frames → multiple GB,
      // which OOM-kills mobile Safari. On the preview path, downscale the longest side to maxDim and cap
      // the frame COUNT by a byte budget. The compositor draws frames scaled to display size anyway, so a
      // softer preview cache is invisible; export (no maxDim) stays pixel-exact.
      // Spread the (capped) frames across ALL it is for, and store the EFFECTIVE fps. The compositor maps
      // source time → frame via this effFps (FM.frameCacheAt), so a clip longer than the cap no longer
      // freezes the picture while the (uncapped) audio keeps running — it just loses temporal resolution.
      // #1234: what it is for is the part of the file that is shown, when the caller says which (FM.frameCachePlan, above).
      let plan = FM.frameCachePlan(rec, fps, opts), kept = null;
      const had = opts.fresh && rec.frameCache && rec.frameCache.w === plan.w && rec.frameCache.h === plan.h ? rec.frameCache : null;
      if (had) {
        if (part) cutFrameCache(had, part);
        for (let room = opts.maxBytes; ; room -= plan.per) {   // one that finds no place is there until the end, so the new set is that much smaller
          plan = FM.frameCachePlan(rec, fps, Object.assign({}, opts, { maxBytes: Math.max(1, room) }));
          kept = framesKept(had, plan);
          if (plan.count < 2 || (plan.count + kept.left) * plan.per <= opts.maxBytes) break;
        }
        if (!(plan.effFps > had.effFps)) return had;
      }
      const count = plan.count, at = i => plan.t0 + (i * plan.span) / count, momentOf = i => FM.frameSeekTarget(at(i), dur);
      const frames = kept ? kept.at : new Array(count), old = new Set(frames.filter(Boolean));
      const wasMuted = el.muted, wasTime = el.currentTime, began = performance.now();
      el.muted = true; try { el.pause(); } catch (e) {}
      let ok = 0;
      /* ABORTABLE, PER FRAME — opt-in, so nothing that does not pass a signal changes behaviour.
       *
       * This loop is up to 900 sequential seek-and-capture operations and it had no cancellation hook
       * of any kind. The exporter checked its cancel flag only BETWEEN layers, so Cancel pressed during
       * "Decoding frames… 12%" set a flag nothing read: the app went on seeking and decoding for the
       * whole remaining clip — tens of seconds at 1080p, minutes at 4K, since seekAndPaint waits up to
       * 500ms a frame — while allocating up to 1.5GB of ImageBitmaps the user had just said they did
       * not want. On a phone that is an unresponsive app and a real out-of-memory risk, and Cancel was
       * simply a dead button for that whole stretch.
       * On abort the partial frames are CLOSED and no cache is stored: a half-length cache is worse
       * than none, because the compositor would then play the clip from it as though it were complete. */
      const shouldAbort = (opts && typeof opts.shouldAbort === 'function') ? opts.shouldAbort : null;
      const giveUp = () => {
        frames.forEach(b => { if (!old.has(b)) closeFrame(b); });
        el.muted = wasMuted;
        try { el.currentTime = wasTime; } catch (e) {}
        return null;
      };
      for (let i = 0; i < count; i++) {
        if (frames[i]) { ok++; continue; }   // one it has already
        // A released clip (its project was left — see waitDecodable) is abandoned like a cancelled one.
        if ((shouldAbort && shouldAbort()) || rec._released) return giveUp();
        // inside frame i, not on its edge — on the edge a third of a 30 fps clip's cache held the
        // frame BEFORE, so a reversed or frame-blend clip repeated one and skipped the next (see FM.frameSeekTarget)
        await seekAndPaint(el, momentOf(i));
        try {
          frames[i] = plan.resize
            ? await createImageBitmap(el, { resizeWidth: plan.w, resizeHeight: plan.h, resizeQuality: 'medium' })
            : await createImageBitmap(el);
          ok++;
          if (frames[i]) frames[i]._at = at(i);   // the moment it is of, for a finer set (framesKept)
        } catch (e) { frames[i] = null; }
        /* #1277 (4 Dec): a suite seam, inert unless a test sets it. It is told about each capture as it is made (the slot, the time
           asked, and the element as it stands: its currentTime, seeking and readyState), so a stale frame in an export can say
           where it came from instead of only that it is there. */
        if (typeof FM._frameCacheTrace === 'function') { try { FM._frameCacheTrace(i, momentOf(i), el); } catch (e) {} }
        if (onProgress) onProgress((i + 1) / count);
        if (had && rec.frameCache !== had) return giveUp();   // #1239: the frames it was to go on with are gone
      }
      el.muted = wasMuted;
      try { el.currentTime = wasTime; } catch (e) {}
      // account: made under the preview frame account (#860 hunt #6, FM.previewFrameShare below), so the account may thin or give it back
      // ask: the maxBytes it was built under, so the export can tell a shared preview cache from a full one (#860 hunt #6, F4)
      // full: every frame of the grid in what it took (#1234), so that fewer than that says it was thinned
      const made = count - old.size;
      if (scaled && made > 3) { const ms = (performance.now() - began) / made; makeMs = makeMs ? (makeMs + ms) / 2 : ms; }   // #1237
      if (had) had.frames = had.frames.filter(b => !old.has(b));
      FM.clearFrameCache(rec);   // #1234: one of another kind, or of another part of the file, is closed here, not left for the browser to find
      rec.frameCache = { fps, effFps: plan.effFps, frames, count, decoded: ok, duration: dur, scaled: scaled, w: plan.w, h: plan.h, account: !!opts.account, ask: opts.maxBytes || 0,
        t0: plan.t0, t1: plan.t1, span: plan.span, first: plan.first, full: plan.full };
      return rec.frameCache;
      } finally { rec._building = null; }   // clear on THROW too — a mid-build media swap left this a permanently-rejected promise, so reverse/slow-mo never got a cache again
    });
    return rec._building;
  };

  /* IS A BUILD CURRENTLY DRIVING THIS ELEMENT'S SEEKS?
   *
   * buildFrameCache and the filmstrip builder both step the clip's OWN <video> — not a clone — capturing
   * whatever frame it happens to be sitting on. Meanwhile the PREVIEW writes `el.currentTime` on that
   * same element from three places, every animation frame. Nothing connected the two, so scrubbing (or
   * simply leaving playback running) while a reversed or frame-blended clip built its cache baked the
   * PLAYHEAD's frames into the cache instead of the grid's: the clip then plays back showing the wrong
   * pictures, permanently, with nothing to say so. seekAndPaint only tolerates 0.2s of disagreement and
   * retries twice, so a 60Hz stream of competing seeks burns both retries and resolves anyway.
   * Exported so the preview can stand down for the second or two a build takes. Both flags are cleared
   * in `finally` blocks (below, and in the strip builder), so a throwing build cannot wedge the preview
   * into never seeking again — which is the one way this guard could do harm. */
  FM.seekBusy = function (rec) { return !!(rec && (rec._building || rec._stripBuilding || rec._stillSeek)); };

  /* #1202: A FEW FRAMES OF A CLIP AT ITS OWN SIZE, for a still picture (FM.exporter.stillClipFrames). It waits its turn in the clip's
     seek queue, so a cache or a filmstrip being made is neither disturbed nor mistaken for it, and puts the clip back where it stood.
     `times` are moments of the clip, in seconds. Gives back one bitmap for each (null where none could be read), or null when the clip
     was let go of meanwhile. */
  FM.captureFramesAt = function (rec, times) {
    return seekLock(rec, async function () {
      const el = rec.el, dur = rec.duration || 0, out = [];
      if (!el || rec._released) return null;
      if (el.readyState < 2) await waitDecodable(el);
      const wasMuted = el.muted, wasTime = el.currentTime;
      rec._stillSeek = true;
      try {
        el.muted = true; try { el.pause(); } catch (e) {}
        for (const t of times) {
          if (rec._released) break;
          await seekAndPaint(el, FM.frameSeekTarget(t, dur));
          try { out.push(await createImageBitmap(el)); } catch (e) { out.push(null); }
        }
      } finally {
        el.muted = wasMuted;
        try { el.currentTime = wasTime; } catch (e) {}
        rec._stillSeek = false;
      }
      if (!rec._released) return out;
      out.forEach(b => { if (b && b.close) { try { b.close(); } catch (e) {} } });
      return null;
    });
  };

  FM.clearFrameCache = function (rec) {
    if (rec && rec.frameCache) {
      rec.frameCache.frames.forEach(f => { if (f && f.close) try { f.close(); } catch (e) {} });
      rec.frameCache = null;
    }
  };

  /* #860 hunt #6: ONE BYTE ACCOUNT FOR EVERY PREVIEW FRAME CACHE (Reverse, frame-blend slow motion, a Match Grade or Time Echo reference). Each clip used to be handed
   * the whole of FM.frameCacheLimits().maxBytes, so five reversed clips held five times it, about 1.9 GB on his PC, and gave none of it back until the project was left.
   * There is one TOTAL for all of them (FM.previewFrameTotal: four of the per-clip figure on a desktop with the full 384 MB, the same as the export keeps, js/exporter.js
   * EXPORT_BYTES; the per-clip figure itself everywhere else, a phone above all, where a page that runs out of memory is closed), and no one cache takes more than the
   * per-clip figure. FM.ensureReverseCache (js/app.js) asks here how much a cache may take. So on his PC one to four reversed clips each get what they always did, and only
   * a fifth starts the sharing. The export is not in it: it makes its own full-size copies under its own total (prepareCaches there) and frees them when the file is done.
   *
   * THE RULE. The total is not passed at any moment: one set is made at a time (FM.frameTurn) and asks here when its turn comes, with all the others there to be counted.
   *   1. The space is split between what is alive: every record the open scene needs a cache for (FM.playsFromFrames, or measured at other moments,
   *      FM.matchGradeFrameLayers), every record holding one that cannot be given back (2a says which can), and the asker. fair = its part of an even split, never more than
   *      the per-clip figure; one that needs less than its part leaves the rest to the others (evenSplit). What 2a may give back takes no share: it is nobody's (an undone
   *      Reverse or a Match Grade turned off leaves one).
   *      #1237: …and where the total cannot give every clip of the scene a third of what it could use, only those the playhead comes to first need one (FM.framesInTurn).
   *      Eight reversed clips along a timeline had an eighth of a phone's total each, 1.8 pictures a second, the one on screen too. A clip further on has no share until its
   *      turn comes, and one that is not seen (FM.seenLayers) has none at all.
   *   2. A new cache takes fair. When the room left is short of that:
   *      a. first those the scene does not need are given back, the least recently DRAWN first (rec._fcDrawnAt, stamped by the compositor each time it draws from one, and by a
   *         build), never one drawn in the last STALE_MS; then (#1237) those of the clips out of their turn, the one the playhead comes to last going first, never the one it is
   *         on. Only as many as it takes to reach fair;
   *      b. then those that hold more than their own part are THINNED to it, in place: first (#1234) the frames past what the clip shows go, and only if that is not enough every
   *         n-th is kept and the rest are closed. effFps is spread again over the clip, which goes on playing with fewer frames.
   *   3. Room nobody else is about to take is LENT: the ask gets the room left divided between itself and the clips that need a cache and have none yet, when that is more than
   *      fair, still never more than the per-clip figure. A 10 s clip beside a 2 s one is not held to half because the short one cannot use its half.
   *   4. #1239: a clip that has much less than it could have by now is made finer in the background (FM.makeFrames, js/app.js): up to fair, as far as there is room once 2a has
   *      given back what it may. Only for one with less than half of fair are the others thinned to theirs. It is drawn from the frames it has meanwhile, and the new set goes on
   *      with those, so the two together are never more than the one will be (FM.buildFrameCache).
   *   Only caches the account made itself (fc.account) are ever thinned or given back. A motion track's (js/tracker.js) asks for its part here like any other (#1379) and is then counted
   *   and never touched: the tracker reads it frame by frame while it runs. A preview cache that a track goes on with is the track's for as long (account off).
   *
   * WHY IT CANNOT THRASH. Nothing the scene still needs is ever given back, so no clip's frames are made again because another asked. If one were, FM.requestPlay, which makes every
   * missing cache before it plays, would make the one given back last time and so give back the next one, every Play, for ever. A clip past what the total holds makes all of them a
   * little choppier instead, once. One out of its turn is made again when the playhead comes to it, and a turn is a matter of where the playhead is, not of who asked last. A set is
   * made finer only for half as many frames again and never past fair, and whoever is thinned for it keeps fair as well, so two clips cannot go on taking from each other. All of
   * this happens when a set is asked for, never per frame.
   * Returns the byte budget for FM.buildFrameCache's maxBytes: never 0, which that function reads as no limit. */
  const STALE_MS = 5000, NEAR = 0.98, LEAST = 1 / 3;   // NEAR (#1237): a frame or two short of a fair part is near enough, nothing is given back or thinned for it
  // LEAST (#1237): of what a clip could use, all its frames or the per-clip figure: under 8 pictures a second it is better to take turns
  function fcBytes(fc) { return (fc && fc.w > 0 && fc.h > 0 && fc.count > 0) ? fc.w * fc.h * 4 * fc.count : 0; }
  /* #1379: WHAT IS ONLY SOUND HAS NO FRAMES: a song (a file without a picture), and the sound taken out of a clip, which is a copy of it at opacity 0 (FM.extractAudio), as long as
     nobody turns that up. Reversed, it had its frames made all the same: Play waited for a picture nobody sees, and it took half the room of the clip it came from. */
  FM.noPicture = function (l) {
    if (l.audioOnly === true && l.transform && l.transform.opacity === 0) return true;
    const m = FM.media.get(l.id), el = m && m.el;
    return !!m && !(m.width > 0) && !(el && el.videoWidth > 0);
  };
  function needsFrameCache(l) {
    if (!l || l.type !== 'video' || FM.noPicture(l)) return false;
    if (l.reversed) return true;
    if (!l.frameBlend) return false;
    const ramped = (typeof FM.isAnimated === 'function') ? FM.isAnimated(l.speed) : !!(l.speed && typeof l.speed === 'object');   // an object: (obj || 1) < 1 is never true
    return ramped || (l.speed || 1) < 1;
  }
  FM.playsFromFrames = needsFrameCache;   // #1237: the one place that says which clips do
  FM.previewFrameFps = function () { return Math.min((FM.scene && FM.scene.project && FM.scene.project.fps) || 30, 24); };
  /* #1237: THE CLIPS THAT PLAY FROM FRAMES, IN THE ORDER THE PLAYHEAD COMES TO THEM. On screen at t, then those ahead, then round from the start,
   * where a loop or the next Play goes (a loop region: round from its start, and what is outside it last). One that is not seen, by itself or through
   * another layer (FM.seenLayers), needs no frames and is not in the list.
   * wait: seconds of the timeline until it is seen. own: it is on the picture itself, and so heard too. need: the bytes of every frame it could use, and has: of those it has,
   * of what it shows. room: whether the total holds a third of what it needs for it and for each of those that come before it. frames: how many it would be given.
   * sound (#1379): a reversed one that is only sound, or whose picture the browser cannot decode, is in the list too, because its sound is read before it can be heard; it needs
   * none of this. */
  FM.framesInTurn = function (t, limits) {
    const out = [], P = (FM.scene && FM.scene.project) || {}, end = P.duration || 0;
    const layers = ((FM.scene && FM.scene.layers) || []).filter(l => l && l.type === 'video' && (l.reversed || needsFrameCache(l)));
    if (!layers.length) return out;
    const seen = FM.seenLayers(FM.scene);
    const loop = !!(FM.loop && FM.hasLoopRegion && FM.hasLoopRegion() && t < P.loopOut), a = loop ? P.loopIn : 0, b = loop ? P.loopOut : end;
    const until = w => t >= w.from && t < w.to ? 0 : w.from > t && w.from < b ? w.from - t
      : w.to > a && w.from < b ? Math.max(0, b - t) + Math.max(0, w.from - a) : 2 * end + Math.abs(w.from - t);
    layers.forEach(l => {
      const s = seen.get(l), rec = s && FM.media.get(l.id);
      if (!rec || rec._released) return;
      out.push({ layer: l, rec: rec, wait: Math.min.apply(null, s.at.map(until)), own: s.own, need: 0, room: true, sound: !needsFrameCache(l) || !!rec.undecodable });
    });
    out.sort((x, y) => x.wait - y.wait);
    const lim = limits || FM.frameCacheLimits(), per = lim.maxBytes || 0, total = FM.previewFrameTotal(lim), first = new Map();
    let sum = 0;
    out.forEach(f => {
      if (f.sound) { f.room = false; return; }
      const was = first.get(f.rec);   // another layer of the same clip: one cache serves both
      if (was) { f.need = was.need; f.has = was.has; f.room = was.room; return; }
      const plan = f.plan = FM.frameCachePlan(f.rec, FM.previewFrameFps(), Object.assign({ maxDim: lim.maxDim }, FM.previewFramePart(f.rec, f.layer)));
      f.need = plan.per > 0 ? plan.per * Math.min(900, plan.full) : Infinity;
      f.has = f.rec.frameCache ? f.rec.frameCache.effFps * plan.span * plan.per : 0;
      sum += Math.min(f.need, per) * LEAST;
      f.room = !(per > 0) || sum <= total + 1;
      first.set(f.rec, f);
    });
    const part = evenSplit(total, Array.from(first.values()).filter(f => f.room).map(f => f.need));
    first.forEach(f => { f.frames = Math.min(900, f.plan.full, per > 0 && f.plan.per > 0 ? Math.max(1, Math.floor(Math.min(per, part(f.need)) / f.plan.per)) : 900); });
    return out;
  };
  /* An even split of `room` between these needs: one that needs less than its part leaves the rest to the others, and where all of them have what they
     need they share what is over. Gives back the function that says what a need gets. */
  function evenSplit(room, needs) {
    const s = needs.slice().sort((x, y) => x - y);
    let left = room;
    for (let i = 0; i < s.length; i++) { const each = left / (s.length - i); if (s[i] > each) return n => Math.min(n, each); left -= s[i]; }
    return n => n + left / Math.max(1, s.length);
  }
  /* #1234: the layers of the open scene that read a clip's frames (it plays from them, or a Match Grade or a Time Echo reads it at other moments), and
     the part of its file they show between them, with the one that asks */
  function frameUsers(rec, mg) { return ((FM.scene && FM.scene.layers) || []).filter(l => l && l.type === 'video' && FM.media.get(l.id) === rec && (needsFrameCache(l) || !!(mg && mg[l.id]))); }
  function frameReaders() { try { return FM.matchGradeFrameLayers ? FM.matchGradeFrameLayers(FM.scene) : null; } catch (e) { return null; } }
  FM.framesRead = function (rec) { return frameUsers(rec, frameReaders()).length > 0; };   // #1239: does any layer of the open scene read them?
  FM.previewFramePart = function (rec, layer) {
    const users = frameUsers(rec, frameReaders());
    return FM.clipSpan(rec, users.indexOf(layer) < 0 ? users.concat(layer) : users);
  };
  // #1234: close the frames outside `part` and keep the rest as they are
  function cutFrameCache(fc, part) {
    const n = fc.count, fps = fc.effFps || fc.fps, first = fc.first || 0;
    const a = Math.max(0, Math.min(n - 1, Math.floor(FM.frameCacheAt(fc, part.from)) - 1)), b = Math.max(a + 1, Math.min(n, Math.ceil(FM.frameCacheAt(fc, part.to)) + 1));
    if (b - a >= n) return;
    (fc.frames || []).forEach((f, i) => { if ((i < a || i >= b) && f && f.close) { try { f.close(); } catch (e) {} } });
    fc.frames = (fc.frames || []).slice(a, b);
    fc.decoded = fc.frames.filter(Boolean).length;
    if (a > 0) fc.t0 = (first + a) / fps;
    if (b < n) fc.t1 = (first + b) / fps;
    fc.first = first + a; fc.span = (b - a) / fps; fc.full = Math.round((fc.full || n) * (b - a) / n); fc.count = b - a;
  }
  // Keep `keep` of the cache's frames, evenly over the clip, and close the others. Frame j of the result is the source frame
  // nearest j / keep of the way through, the same place a fresh build of `keep` frames would have taken it from.
  // part (#1234): what the clip shows of its file; the frames outside it are the first to go.
  function thinFrameCache(fc, maxBytes, part) {
    const per = fc.w * fc.h * 4;
    if (!(per > 0) || !(fc.count > 1)) return;
    if (part) cutFrameCache(fc, part);
    const n = fc.count, keep = Math.max(1, Math.floor(maxBytes / per));
    if (keep >= n) return;
    const old = fc.frames || [], next = new Array(keep), kept = new Uint8Array(n);
    let ok = 0;
    for (let j = 0; j < keep; j++) {
      const i = Math.min(n - 1, Math.round(j * n / keep));
      next[j] = old[i] || null;
      kept[i] = 1;
      if (next[j]) ok++;
    }
    for (let i = 0; i < n; i++) { const b = old[i]; if (!kept[i] && b && b.close) { try { b.close(); } catch (e) {} } }
    fc.frames = next;
    fc.count = keep;
    fc.decoded = ok;
    fc.effFps = keep / Math.max(1e-6, fc.span || fc.duration || 0);
    fc.first = (fc.t0 || 0) * fc.effFps;
    fc.thinned = true;
  }
  FM._thinFrameCache = thinFrameCache;   // suite seam (#860 hunt #6)
  // The one total (rule above): four of the per-clip figure on a fine-pointer machine with the full 384 MB, the figure itself elsewhere.
  FM.previewFrameTotal = function (limits) {
    const per = (limits && limits.maxBytes) || 0;
    const fine = !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    return (fine && per >= 384 * 1024 * 1024) ? per * 4 : per;
  };
  /* most (#1239): the bytes a finer set, or a motion track's, is to have, and what is given back or thinned is for no more than that. 'look' asks how many those could be and touches nothing: its
     fair share, as far as there is room for it once 2a has given back what it may, and, for a clip with less than half of its share, once the others are down to theirs (2b). */
  FM.previewFrameShare = function (rec, limits, most) {
    const per = (limits && limits.maxBytes) || 0;
    const total = FM.previewFrameTotal(limits);
    if (!(per > 0) || !FM.media || typeof FM.media.all !== 'function') return per;
    const store = FM.media.all() || {};
    const now = performance.now();
    const layers = (FM.scene && FM.scene.layers) || [], t = FM.time;
    const mg = frameReaders();
    const needed = new Set([rec]), atHead = new Set(), needs = new Map(), later = new Map();   // later (#1237): the clips out of their turn, and how late each comes
    const turns = FM.framesInTurn(t, limits).filter(f => !f.sound), look = most === 'look';
    turns.forEach(f => {
      needs.set(f.rec, f.need);
      if (!(f.wait > 0)) atHead.add(f.rec);
      if (f.room) needed.add(f.rec);
      else if (f.wait > 0 && !later.has(f.rec)) later.set(f.rec, f.wait);
    });
    for (const l of layers) {
      if (!l || l.type !== 'video') continue;
      const m = FM.media.get(l.id);
      if (!m || m._released) continue;
      if (mg && mg[l.id]) { needed.add(m); needs.delete(m); }   // how much of it is measured is not known here
    }
    const holders = new Set();
    for (const k in store) {
      const m = store[k];
      if (!m || m === rec || m._released) continue;
      if ((m.frameCache && m.frameCache.scaled) || (!m.frameCache && m._fcAsk > 0)) holders.add(m);
    }
    const bytesOf = m => Math.max(fcBytes(m.frameCache), m._fcAsk || 0);   // both while one is made anew (#1239)
    const spareOk = m => m.frameCache && m.frameCache.account && !needed.has(m) && !atHead.has(m) && !m._building && (later.has(m) || now - (m._fcDrawnAt || 0) >= STALE_MS);
    const live = new Set(needed);
    holders.forEach(m => { if (!spareOk(m)) live.add(m); });   // 1: a spare that may be given back takes no share
    let held = 0;
    holders.forEach(m => { if (!(look && spareOk(m))) held += bytesOf(m); });   // what 2a would give back is room to a look
    const needOf = m => (needed.has(m) && needs.get(m)) || Infinity;   // of one that is only held, or measured, how much is not known: it counts for a whole part
    const split = evenSplit(total, Array.from(live, needOf)), partFor = m => Math.min(per, Math.floor(split(needOf(m)))), fair = partFor(rec);
    const aim = most > 0 ? Math.min(fair, most) : fair, short = () => total - held < aim * NEAR;
    const mayThin = m => m.frameCache && m.frameCache.scaled && m.frameCache.account && !m._building;
    if (look) {
      const me = turns.find(f => f.rec === rec);
      if (me && me.has * 2 < fair) holders.forEach(m => { if (mayThin(m) && !spareOk(m)) held -= Math.max(0, fcBytes(m.frameCache) - partFor(m)); });
      return Math.max(0, Math.min(fair, total - held));
    }
    if (short()) {
      const spare = Array.from(holders).filter(spareOk).sort((a, b) => (later.has(a) - later.has(b)) || (later.has(a) ? later.get(b) - later.get(a) : (a._fcDrawnAt || 0) - (b._fcDrawnAt || 0)));
      for (const m of spare) {
        if (!short()) break;
        held -= bytesOf(m);
        FM.clearFrameCache(m);
        holders.delete(m);
      }
    }
    if (short()) {
      holders.forEach(m => {
        const fc = m.frameCache, its = partFor(m);
        if (!mayThin(m) || fcBytes(fc) * NEAR <= its) return;
        held -= fcBytes(fc);
        thinFrameCache(fc, its, FM.clipSpan(m, frameUsers(m, mg)));
        held += fcBytes(fc);
      });
    }
    // 3: lend the room the other clips still waiting for a cache will not take
    const pending = [];
    needed.forEach(m => { if (m === rec || (!m.frameCache && !m._building && !(m._fcAsk > 0))) pending.push(needOf(m)); });
    const room = total - held;
    const share = Math.min(per, Math.max(fair, Math.floor(evenSplit(Math.max(0, room), pending)(needOf(rec)))));
    return Math.max(1, Math.min(most > 0 ? most : share, share, room));
  };

  // Small filmstrip of DISTINCT frames for a clip's timeline bar. Cheap + cached on the
  // media record (m.stripFrames). Video: seek to `count` evenly-spaced times. Image: a single frame.
  // SERIALIZED through one global queue so a project with many video clips doesn't seek N <video>s at
  // once (that storm spikes CPU/memory + fights the preview compositor for each element).
  let _stripQueue = Promise.resolve();
  /* #663 (the hunt's finding 1 and its refuter): A FILMSTRIP NEVER TAKES THE ELEMENT OF A CLIP THAT IS PLAYING.
     The strip steps the clip's OWN <video> eight times, and while it does FM.seekBusy is true, so every tick of playback
     pauses and mutes that element and stands down. The rows only ASK for a strip while paused, but a strip asked for then
     ran whenever its turn in the one queue came, Play or no Play: split a clip, press Play to check the cut, and the new
     tail half (a fresh record, no strip yet) went silent for the second or so its strip took, then restarted cold.
     So a strip waits for the pause in the queue, BEFORE it takes the element's seek lock (waiting inside the lock would
     hold up a reversed clip's frame cache for the whole of playback), and one already under way when Play is pressed
     stops after the frame in hand: its partial frames are closed, muted is put back, the element's time is left to the
     transport, nothing is stored, and it starts again from the first frame at the next pause. So the promise a row holds
     settles only on a finished strip (or a released clip), and no caller has to ask twice. An image has nothing to seek
     and never waits. */
  const STRIP_ABORTED = {};
  const STRIP_PLAY_POLL_MS = 250;
  // #663: the one question every guard below asks — may playback be driving this clip's element right now?
  function stripMustWait(m) { return m.kind !== 'image' && !!FM.playing && !m._released; }
  /* #663: each stand-down is counted once for Your last playback's routed line; the wait after a stop is part of that stop */
  function stripWaitsForPause(m, counted) {
    if (!stripMustWait(m)) return null;
    if (FM.playbackStats && !counted) FM.playbackStats.filmstripStandDowns++;
    return new Promise(function (go) {
      (function poll() { if (!stripMustWait(m)) go(); else setTimeout(poll, STRIP_PLAY_POLL_MS); })();
    });
  }
  function stripRun(m, count, counted) {
    return Promise.resolve(stripWaitsForPause(m, counted))
      .then(function () { return seekLock(m, function () { return _extractStrip(m, count); }); })
      .then(function (r) {
        if (r !== STRIP_ABORTED) return r;
        if (FM.playbackStats) FM.playbackStats.filmstripStandDowns++;
        // never straight round again: the next try is a timer away, so no slip in the waits can spin the page
        return new Promise(function (go) { setTimeout(go, STRIP_PLAY_POLL_MS); }).then(function () { return stripRun(m, count, true); });
      });
  }
  FM.buildClipStrip = function (m, count) {
    if (!m || !m.el || m._stripBuilding || m.stripFrames !== undefined) return Promise.resolve(m && m.stripFrames);
    // global queue (one strip at a time across clips) + the per-element seek lock (never interleave
    // with a frame-cache build seeking the same <video> — that corrupted reload-time caches)
    const p = _stripQueue.then(function () { return stripRun(m, count); });
    _stripQueue = p.catch(function () {});   // keep the chain alive even if one build throws
    return p;
  };

  // Decode strip frames at FILMSTRIP size, not source size. Every consumer of m.stripFrames draws
  // into a 32px-tall canvas (drawFilmstrip and the slip ghost, both H = 32), so a full-resolution
  // decode was throwing away ~99.9% of the pixels it paid for: 8 frames of 1080p is ~66MB of native
  // ImageBitmap surface per clip, ~265MB for 4K. 64px is 2x the tile, so the downscale into 32px is
  // still supersampled. Falls back to an uncapped decode if the element has not reported its size.
  const STRIP_H = 64;
  function stripSize(el, m) {
    const w = el.videoWidth || el.naturalWidth || m.width || 0;
    const h = el.videoHeight || el.naturalHeight || m.height || 0;
    if (!w || !h || h <= STRIP_H) return null;
    return { resizeHeight: STRIP_H, resizeWidth: Math.max(1, Math.round(w * STRIP_H / h)), resizeQuality: 'medium' };
  }

  /* WHERE THE STRIP PUTS THE ELEMENT BACK (#202 H3, the 22 Oct hunt's refuter). A scrub that arrived while the strip held this element
     was dropped (FM.seekBusy), so the time it had before the strip is stale: the paused preview then showed the strip's last frame, or
     an old one, until the next scrub. Put it where the playhead now wants it, as the preview's own seek would (FM.frameSeekTarget),
     and only this element, inside its own seek lock, so an export (which holds the lock for the whole file) cannot be touched. While
     playing, or with no layer of this clip under the playhead, the old time stands.
     #202 S1 (the pre-ship review and its refuter, 22 Oct): where the playhead now wants it is FM.playheadSeekTarget (js/app.js), the
     ONE answer the cold-clip prime's put-back reads too, so the two cannot drift apart. It used to be worked out here a second time:
     from the first layer of this record whether or not that layer was under the playhead, and with the element's own duration as a
     fallback the preview's seek never uses. Asked only if it exists, so this file never depends on app.js having loaded. */
  function stripRestoreTarget(m, wasTime) {
    if (FM.playing || typeof FM.playheadSeekTarget !== 'function') return wasTime;
    const t = FM.playheadSeekTarget(m);
    return t == null ? wasTime : t;
  }

  async function _extractStrip(m, count) {
    if (!m || !m.el || m._stripBuilding || m.stripFrames !== undefined) return m && m.stripFrames;
    // Released while it waited in the queue — nobody can draw it now, so hand the queue straight on (queue 690).
    if (m._released) return undefined;
    count = count || 8;
    /* #202 N1 (the 22 Oct hunt's refuter): the flag that makes FM.seekBusy true is set when the strip starts DRIVING the element,
       not while it only waits for a clip to become decodable (up to 3 s on a slow phone): every scrub in that time was dropped,
       and if a seek is what loads an iPhone clip, nothing could load it. Re-entry stays shut by the queue, the element's seek lock
       and stripFrames. */
    if (m.kind === 'image') m._stripBuilding = true;
    try {
      if (m.kind === 'image') {
        const opt = stripSize(m.el, m);
        try { m.stripFrames = [opt ? await createImageBitmap(m.el, opt) : await createImageBitmap(m.el)]; } catch (e) { m.stripFrames = []; }
      } else {
        const el = m.el;
        // #663: Play may have started while this waited for the element's seek lock — back to the queue's wait for the pause
        if (stripMustWait(m)) return STRIP_ABORTED;
        if (el.readyState < 2) await waitDecodable(el);   // wait for it to become decodable (don't spin / retry forever)
        // #663: …or while it waited for the clip to decode (on an iPhone it may be Play's own seek that decodes it)
        if (stripMustWait(m)) return STRIP_ABORTED;
        m._stripBuilding = true;   // #202 N1: from here the strip drives the element's seeks
        const frames = [];
        let played = false;
        if (el.readyState >= 2 && !m._released) {
          const dur = (isFinite(m.duration) && m.duration > 0) ? m.duration : (el.duration || 1);
          const wasTime = el.currentTime, wasMuted = el.muted; el.muted = true;
          const opt = stripSize(el, m);
          for (let i = 0; i < count; i++) {
            if (m._released) break;   // released mid-strip (queue 690): every seek left would wait on nothing
            if (stripMustWait(m)) { played = true; break; }   // #663: Play was pressed — the element is playback's now
            await seekAndPaint(el, Math.min((i + 0.5) * dur / count, Math.max(0, dur - 0.001)), () => stripMustWait(m));
            if (stripMustWait(m)) { played = true; break; }   // #663: Play came during the seek, so no bitmap for a strip being thrown away
            try { frames.push(opt ? await createImageBitmap(el, opt) : await createImageBitmap(el)); } catch (e) {}
          }
          // #663: never write the time of an element that is playing — the transport owns it, and the old time is stale
          if (!m._released && !FM.playing) { try { el.currentTime = stripRestoreTarget(m, wasTime); } catch (e) {} }
          el.muted = wasMuted;
        }
        if (m._released || played) {   // a strip of a clip nobody can see any more, or one Play cut short — give its bitmaps straight back
          frames.forEach(f => { if (f && f.close) try { f.close(); } catch (e) {} });
          return m._released ? undefined : STRIP_ABORTED;   // #663: cut short, nothing is stored, so it is built again whole after the pause
        }
        m.stripFrames = frames;   // ALWAYS set (even [] on failure) so the timeline never retries forever
      }
    } finally { m._stripBuilding = false; }
    return m.stripFrames;
  };

  FM.clearClipStrip = function (m) {
    if (!m || !m.stripFrames) return;
    m.stripFrames.forEach(f => { if (f && f.close) try { f.close(); } catch (e) {} });
    // UNDEFINED, not null. Both the build guard above and the timeline's own "should I build?" test
    // are `stripFrames === undefined` — the sentinel for "never built" — while null means "built and
    // came back empty, do not retry". Deleting a clip keeps its media record alive for undo, so
    // parking it at null would release the bitmaps and then permanently refuse to rebuild them: the
    // restored clip would show a blank bar forever. undefined releases the memory AND allows a rebuild.
    delete m.stripFrames;
  };
})(window.FM);
