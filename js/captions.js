/* FreeMotion — Captions.
 *
 * A caption TRACK is an ordinary text layer whose visible string comes from a timed list of cues
 * ({start, end, text}, in LAYER-LOCAL seconds) instead of layer.text. The compositor renders the
 * cue live at the playhead through the SAME text path as any other text layer (js/compositor.js →
 * FM.activeCaption), which is why every text control — font, colour, border, shadow, background
 * plate, animation, effects — works on captions for free, and why captions burn into the export
 * rather than being a preview-only overlay.
 *
 * This file owns:
 *   FM.captions.*        — the cue data model (add / move / trim / normalise / cue-at-playhead)
 *   FM.captionsEditor    — the list UI in the inspector + the editor's "Aa" sheet
 *   FM.captions.detect() — offline speech detection (js/captions-vad.js) → an empty cue grid
 *
 * Cue TEXT is edited by the real text editor (js/text-edit.js), not by a bespoke field: open it on
 * a caption track and it binds to the cue at the playhead, with ‹ › to walk the track.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const MIN_CUE = 0.10;          // s — a cue shorter than this is invisible and untrimmable
  const DEFAULT_CUE = 2.0;       // s — length of a cue created by hand

  function num(v, d) { const n = parseFloat(v); return isNaN(n) ? d : n; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  const C = {
    MIN_CUE: MIN_CUE,

    /* Is this layer a caption track? (a text layer that has cues) */
    isTrack(layer) {
      return !!layer && layer.type === 'text' && Array.isArray(layer.captions) && layer.captions.length > 0;
    },
    cues(layer) { return (layer && Array.isArray(layer.captions)) ? layer.captions : []; },

    /* Project time -> layer-local time. Cue times are local, so cues travel with the clip when it is
     * moved or trimmed on the timeline — the same contract keyframes deliberately do NOT have. */
    localTime(layer, t) { return (t == null ? (FM.time || 0) : t) - (layer.start || 0); },

    /* Index of the cue live at project time t, or -1. Ties go to the LATER start, matching
     * FM.activeCaption in js/scene.js — one source of truth for "which cue is showing". */
    indexAt(layer, t) {
      const cues = C.cues(layer), lt = C.localTime(layer, t);
      let hit = -1;
      for (let i = 0; i < cues.length; i++) {
        const c = cues[i];
        if (lt >= c.start && lt < c.end && (hit < 0 || c.start > cues[hit].start)) hit = i;
      }
      return hit;
    },
    cueAt(layer, t) { const i = C.indexAt(layer, t); return i < 0 ? null : C.cues(layer)[i]; },

    /* WHERE A CUE'S ANIMATION RUNS, in layer-local seconds: {from, to} (queue 690, fourth hunt). An Animate preset
     * on a caption track enters as each CUE starts and leaves as it ends — it used to run once, for the whole track,
     * so only the first caption ever animated (js/compositor.js, textClocks). Two things bend the plain start/end:
     *  - never before the clip's own head or after its own tail. A head-trimmed track enters at its new head, and a
     *    cue running to the end leaves with the clip — exactly what an ordinary text layer does.
     *  - a cue the Split button cut in two remembers where it REALLY began (`animFrom`, on the tail half) and ended
     *    (`animTo`, on the head half), so neither half enters or leaves at the cut and the cut stays invisible — the
     *    rule FM.splitLayer has always kept for text ("the title VANISHED for 1.2s across the cut"). Each mark only
     *    counts while the cue still reaches that edge of the clip, or runs past it as a trim leaves it (#1206, hlCueSpan's
     *    rule): drag the cue's own edge inside the clip and it is an ordinary cue again. Asked on the edge exactly, a trimmed
     *    half entered again at its new head, and a second Split of it wrote marks that put its words' light out of step.
     *    And never inside the cue: the half of a TRIMMED clip carries the trim's edge in its mark, and pulled out again past
     *    that its words came in half a second after the cue did, or left half a second before.
     * `dur` is passed rather than read, because the split asks about the ORIGINAL clip after it has shortened it. */
    animSpan(cue, dur) {
      const D = dur > 0 ? dur : Infinity, s = num(cue && cue.start, 0), e = num(cue && cue.end, D);
      const from = (Number.isFinite(cue && cue.animFrom) && s <= 1e-3) ? Math.min(Math.max(0, s), cue.animFrom) : Math.max(0, s);
      const to = (Number.isFinite(cue && cue.animTo) && e >= D - 1e-3) ? Math.max(Math.min(D, e), cue.animTo) : Math.min(D, e);
      return { from: from, to: to };
    },

    /* EACH WORD'S TIME, for Word Highlight (#966 B9). Detect speech finds where talking starts and stops, not single words,
     * and the words are typed afterwards — so a cue's words share its length by their syllables, with a beat after a full
     * stop (FM.captionWordTimes in js/compositor.js, where the renderer reads it; it lives there so the renderer needs
     * nothing from this file). `cue.words` is the STORED, editable form: each word's start in seconds from the cue's real
     * start (a Split's tail half counts from where the cue really began). When its count matches the cue's words it is used
     * instead of the shared-out times; when the text later gains or loses a word it no longer fits and is ignored, never
     * misapplied. Save, undo, Split, a trim and collaboration all carry it inside the cue; storage.js drops a malformed one.
     * wordTimes: [{s, e}] in layer-local seconds. bakeWords: store today's shared-out times on every cue that has words and
     * no `words` that fit (all of them with `force`) — the hook a word-timing editor would start from. Returns how many. */
    wordTimes(layer, cue) { return FM.captionWordTimes ? FM.captionWordTimes(cue, null, layer && layer.duration) : []; },
    bakeWords(layer, force) {
      if (!FM.captionWordStarts) return 0;
      let n = 0;
      C.cues(layer).forEach(c => {
        if (!c) return;
        const words = String(c.text == null ? '' : c.text).match(/\S+/g) || [];
        if (!words.length) return;
        const w = c.words;
        const fits = Array.isArray(w) && w.length === words.length && w.every((v, i) => typeof v === 'number' && isFinite(v) && v >= 0 && (i === 0 || v >= w[i - 1]));
        if (fits && !force) return;
        const bare = Object.assign({}, c); delete bare.words;
        c.words = FM.captionWordStarts(bare, words, layer.duration);
        n++;
      });
      return n;
    },

    /* The cue nearest project time t (used when the playhead sits in a gap). */
    nearestIndex(layer, t) {
      const cues = C.cues(layer), lt = C.localTime(layer, t);
      let best = -1, bd = Infinity;
      for (let i = 0; i < cues.length; i++) {
        const c = cues[i];
        const d = lt < c.start ? c.start - lt : lt > c.end ? lt - c.end : 0;
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    },

    /* Sort by start and keep every cue inside the clip with a usable length. Called after any edit
     * that can reorder or overshoot; it never merges or deletes, so nothing disappears silently.
     *
     * ⚠️ …EXCEPT A CUE A TRIM PUT OUTSIDE THE CLIP, WHICH IS LEFT EXACTLY WHERE IT IS (queue 690, seventh hunt).
     * A head trim leaves the cues it cut away at NEGATIVE local times on purpose (FM.shiftLayerCues — #452: "dragging
     * the head back out restores it exactly"), and a tail trim leaves the ones past the new end where they were. This
     * used to clamp every one of them into the clip — the cut-away head cues to 0:00–0:00.1, the tail ones to the last
     * 0.1 s — and it runs on EVERY caption edit: the text editor's ✓, a cue dragged on the timeline, a Start or End typed
     * in the list. So the moment he typed into any other caption, each caption he had trimmed off came back as a
     * three-frame flash stacked on top of the first real one (#574 draws overlapping cues together), in the preview and
     * burned into the export; and the squash overwrote their times, so pulling the head back out no longer put them
     * where they were said. A cue that pokes out of the clip — wholly, or across an edge — is not broken, it is TRIMMED:
     * only the part inside the window is ever drawn. So its times stay as they are, and only a length under MIN_CUE is
     * repaired, without moving it in.
     * `edited` is the cue whose Start or End he has just TYPED into the list. That one is still pulled inside the clip,
     * as before: a number he typed past the end should land where he can see it, not vanish off the end of the clip.
     * A drag — the list's grip, a chip on the timeline — passes none, on purpose: the drag keeps its own cue inside the
     * clip as it goes, and grabbing one a trim left outside must not pull it back in as a 0.1 s flash. */
    normalize(layer, edited) {
      const cues = C.cues(layer);
      const dur = layer.duration > 0 ? layer.duration : Infinity;
      cues.forEach(c => {
        const s = num(c.start, NaN), e = num(c.end, NaN);
        if (c !== edited && isFinite(s) && (s < 0 || s >= dur || e > dur)) {   // trimmed off, wholly or in part
          c.start = s;
          c.end = isFinite(e) && e >= s + MIN_CUE ? e : s + MIN_CUE;
          if (typeof c.text !== 'string') c.text = String(c.text == null ? '' : c.text);
          return;
        }
        c.start = clamp(num(c.start, 0), 0, isFinite(dur) ? Math.max(0, dur - MIN_CUE) : 1e9);
        c.end = num(c.end, c.start + MIN_CUE);
        if (isFinite(dur)) c.end = Math.min(c.end, dur);
        if (c.end < c.start + MIN_CUE) c.end = Math.min(c.start + MIN_CUE, isFinite(dur) ? dur : c.start + MIN_CUE);
        if (typeof c.text !== 'string') c.text = String(c.text == null ? '' : c.text);
      });
      cues.sort((a, b) => a.start - b.start || a.end - b.end);
      return cues;
    },

    /* Where a new cue at layer-local `at` would go: {start, end}, sized so it does not swallow the next one,
     * or null when it could only go over another cue (#1383 clause 4: a new cue never overlaps one). `overlapOK`: the room
     * anyway, where a new cue always went before #1383 (Simple's caption step, until it asks this itself). */
    cueRoom(layer, at, overlapOK) {
      const dur = layer.duration > 0 ? layer.duration : (at + DEFAULT_CUE);
      let start = clamp(num(at, 0), 0, Math.max(0, dur - MIN_CUE));
      // Landing INSIDE an existing cue would hide it: two overlapping cues resolve to the later
      // start, so the new (empty) one would silently blank the old one's words. Slide past it.
      C.cues(layer).forEach(c => { if (start >= c.start - 1e-6 && start < c.end - 1e-6) start = Math.min(c.end, Math.max(0, dur - MIN_CUE)); });
      let end = Math.min(start + DEFAULT_CUE, dur);
      // don't overlap the next cue that starts after us
      let nextStart = Infinity;
      C.cues(layer).forEach(c => { if (c.start > start + 1e-6 && c.start < nextStart) nextStart = c.start; });
      if (isFinite(nextStart)) end = Math.min(end, Math.max(start + MIN_CUE, nextStart));
      if (end < start + MIN_CUE) end = start + MIN_CUE;
      const s = +start.toFixed(3), e = +end.toFixed(3);
      /* The slide past a cue stops at the clip's last MIN_CUE, and a gap shorter than MIN_CUE still gets a MIN_CUE cue: either
         could lay the new cue over another one's words. That is a refusal, never an overlap. */
      if (!overlapOK && C.cues(layer).some(c => num(c.start, 0) < e - 1e-6 && num(c.end, 0) > s + 1e-6)) return null;
      return { start: s, end: e };
    },
    /* Add a cue at layer-local `at`. Returns its index. With `refuse` (the caption list's and the text editor's own adds, #1383
     * clause 4), -1 when there is no room without covering another cue (cueRoom); without it, where a new cue always went. */
    addCue(layer, at, text, refuse) {
      if (!Array.isArray(layer.captions)) layer.captions = [];
      const r = C.cueRoom(layer, at, !refuse);
      if (!r) return -1;
      const cue = { start: r.start, end: r.end, text: text == null ? '' : String(text) };
      layer.captions.push(cue);
      C.normalize(layer);
      return layer.captions.indexOf(cue);
    },
    /* A NEW CUE AFTER `cue` (#1383 clause 4, the text editor's +). A gap after it of at least MIN_CUE is filled, up to the
     * default length. With no gap, `cue` gives up its second half, each part at least MIN_CUE, so the cues after it keep
     * their times (a Detect speech grid stays in sync). Returns the new cue's index, or -1 when `cue` is too short to share. */
    addAfter(layer, cue, text) {
      const cues = C.cues(layer);
      if (!cue || cues.indexOf(cue) < 0) return -1;
      const dur = layer.duration > 0 ? layer.duration : Infinity;
      const end = num(cue.end, 0);
      let next = dur, covered = false;
      cues.forEach(c => {
        if (c === cue) return;
        const cs = num(c.start, 0), ce = num(c.end, 0);
        if (cs >= end - 1e-6 && cs < next) next = cs;
        if (cs < end - 1e-6 && ce > end + 1e-6) covered = true;   // a cue already over this one's end: no gap there
      });
      if (!covered && next - end >= MIN_CUE - 1e-6) return C.addCue(layer, end, text, true);
      const s = Math.max(0, num(cue.start, 0)), ve = Math.min(end, dur);
      if (!(ve - s >= 2 * MIN_CUE - 1e-6)) return -1;
      const mid = +((s + ve) / 2).toFixed(3);
      if (cues.some(c => c !== cue && num(c.start, 0) < end - 1e-6 && num(c.end, 0) > mid + 1e-6)) return -1;   // the half it gives up is under another cue
      const nc = { start: mid, end: +end.toFixed(3), text: text == null ? '' : String(text) };
      cue.end = mid;
      layer.captions.push(nc);
      C.normalize(layer);
      return layer.captions.indexOf(nc);
    },

    /* Turn a plain text layer into a caption track, carrying its current text into cue 1. */
    makeTrack(layer) {
      const dur = layer.duration > 0 ? layer.duration : DEFAULT_CUE;
      layer.captions = [{ start: 0, end: Math.min(DEFAULT_CUE, dur), text: layer.text || '' }];
      layer.text = '';
      C.settle(layer);   // a caption is a spoken sentence: it stands and wraps inside the frame (#1384 (6); queue 690, seventh hunt)
      return layer.captions;
    },

    /* #1384 (6): A TEXT THAT BECOMES CAPTIONS TAKES A CAPTION'S SIZE AND PLACE, what Add → Captions gives (js/app.js addCaptionLayer). It kept its own, so a
     * title of 460 became captions of 460: "Text" broke into "Tex" and "t", and the longer cues ran off the frame. So: a twenty-second of the frame's height
     * at most, as it is SEEN (a layer drawn at 2x holds half the number); its own size where that is smaller; the middle of the frame, 82 % of the way down. Its
     * font, colour, weight and side stay, and so does a column he set. A place he keyframed stays too (the moves are his work), and so does the place of a
     * layer that moves with another one: that place is its parent's. */
    SIZE_DIV: 22, DOWN: 0.82,
    settle(layer) {
      if (!layer || layer.type !== 'text') return;
      const P = (FM.scene && FM.scene.project) || {}, W = P.width > 0 ? P.width : 1080, H = P.height > 0 ? P.height : 1920;
      const tr = layer.transform || (layer.transform = {}), s = Math.abs(Number(FM.evalProp ? FM.evalProp(tr.scale, FM.time || 0) : tr.scale)) || 1, k = s > 0.05 ? s : 1;
      const most = Math.max(1, Math.round(H / C.SIZE_DIV / k));
      if (!(Number(layer.fontSize) <= most)) layer.fontSize = most;
      const his = v => !!(FM.isAnimated && FM.isAnimated(v));
      if (!layer.parent) { if (!his(tr.x)) tr.x = W / 2; if (!his(tr.y)) tr.y = Math.round(H * C.DOWN); }
      C.giveWrap(layer);
    },

    /* A CAPTION WRAPS INSIDE THE FRAME (queue 690, seventh hunt). A caption track is a text layer, and a text layer only
     * wraps at `wrapWidth` — 0, no wrapping, until someone drags the side handles on the canvas (FM.textLines, v5.40).
     * Every caption track was made with 0, so one ordinary spoken sentence was one line far wider than the picture:
     * "Welcome to this beautiful family home in Perth" at Add → Captions' size is 1788 px on a 1080 px 9:16 frame,
     * centred, so both ends were cut off and he saw only the middle words, in the preview and burned into the export.
     * Anything over about twenty characters did it, including every caption typed after Detect speech.
     * So a layer gets a column the moment it BECOMES a caption track (Add → Captions, Use as caption track, Detect
     * speech on a plain layer, the assistant's addCaptionTrack): 86% of the frame's width, which sits inside the
     * title-safe guide with the caption plate's padding either side. Measured in the layer's own px like the handles
     * are, so a layer that is already scaled still wraps at that width on screen. A column already set — dragged on
     * the canvas, or turned off by double-clicking a handle on an existing track — is his, and is never touched; nor is
     * a track that existed before this, because its wrap cannot be told apart from one he turned off. */
    WRAP_FRAC: 0.86,
    giveWrap(layer) {
      if (!layer || layer.type !== 'text' || Number(layer.wrapWidth) > 0) return;
      const P = FM.scene && FM.scene.project, W = (P && P.width > 0) ? P.width : 1080;
      const tr = layer.transform || {};
      const k = Math.abs(Number(FM.evalProp ? FM.evalProp(tr.scale, FM.time || 0) : tr.scale)) || 1;
      layer.wrapWidth = Math.max(20, Math.round(W * C.WRAP_FRAC / (k > 0.05 ? k : 1)));
    },

    /* Every layer in the project whose media could be analysed for speech. Audio-only imports become
     * 'video' layers with no picture, which is also what the exporter's mixer keys off. */
    audioSources() {
      return (FM.scene ? FM.scene.layers : []).filter(l => {
        if (l.type !== 'video') return false;
        const m = FM.media.get(l.id);
        return !!(m && m.file);
      });
    },

    /* Source-buffer seconds -> caption-layer-local seconds, honouring the source clip's position,
     * trim and speed. Without this the cues land at the wrong place on any trimmed or sped-up clip. */
    sourceToLocal(capLayer, srcLayer, bufT) {
      const trim = srcLayer.trimStart || 0;
      const ramped = FM.isAnimated && FM.isAnimated(srcLayer.speed);
      // A ramped clip's mapping is the integral, not a divide; approximate with its average rate,
      // exactly as the exporter's audio mixer does for the same reason.
      const sp = ramped
        ? (FM.layerSourceAdvance(srcLayer, srcLayer.duration) / Math.max(0.01, srcLayer.duration))
        : FM.speedAt(srcLayer, srcLayer.start);   // THROUGH speedAt (queue 451): a malformed prop is an object, and the divide below would be NaN
      /* A REVERSED clip plays its source backwards (queue 916, clause 7): the picture shows source
         `trimStart + (duration - into) * sp` at `into` seconds in (FM.layerLocalTime), so source time
         maps to the MIRROR of the forward answer. This ignored `reversed`, and speech heard near the
         END of a reversed clip got a cue near its START. */
      const into = srcLayer.reversed
        ? (trim + (srcLayer.duration || 0) * sp - bufT) / Math.max(0.01, sp)
        : (bufT - trim) / Math.max(0.01, sp);
      const projT = (srcLayer.start || 0) + into;
      return projT - (capLayer.start || 0);
    },

    /* THE STRETCH OF SOURCE THE CLIP ACTUALLY PLAYS, in source seconds (queue 916, clause 7). The
     * detector reads the whole file, so a trimmed clip hands back speech from the part that was cut
     * away — and each of those became a cue, at a time before (or after) the clip is even on the
     * timeline. With "whole project" that dragged the caption clip to a negative start. Anything
     * outside this window is not heard in the project, so it gets no cue. */
    sourceWindow(srcLayer) {
      const trim = srcLayer.trimStart || 0;
      const adv = FM.layerSourceAdvance ? FM.layerSourceAdvance(srcLayer, srcLayer.duration || 0)
        : (srcLayer.duration || 0) * FM.speedAt(srcLayer, srcLayer.start);
      return { a: trim, b: trim + (isFinite(adv) ? adv : 0) };
    },

    /* One detected stretch of speech [s, e] (source seconds) → a cue in caption-local time, or null when
     * none of it is heard. Clipped to the played window first, then mapped; a reversed clip swaps the
     * ends, because the later source time is heard first. */
    segmentToLocal(capLayer, srcLayer, s, e) {
      const w = C.sourceWindow(srcLayer);
      const lo = Math.max(s, w.a), hi = Math.min(e, w.b);
      if (!(hi > lo)) return null;
      const x = C.sourceToLocal(capLayer, srcLayer, lo), y = C.sourceToLocal(capLayer, srcLayer, hi);
      return { a: Math.min(x, y), b: Math.max(x, y) };
    },

    /* WHERE THE DETECTED CUES ARE ALLOWED TO LAND (queue 150).
     *
     * Ezra asked for "a choice between only detecting where the captions are added in the project or
     * detecting the whole project or detecting a specific audio layer then let you select it". The
     * first two are this function: the detector always reads the whole source clip, so the choice is
     * about which of its findings survive.
     *   'clip'    — keep only what falls inside the caption clip you already placed. What it has always
     *               done, and right when you have deliberately put the captions over one section.
     *   'project' — keep everything, and MOVE AND GROW the caption clip to cover it. Speech before the
     *               caption clip's start would otherwise be silently thrown away, which is the case
     *               "detect the whole project" exists for.
     * Pure and exported so the arithmetic can be tested without decoding audio — the same reasoning as
     * the exporter's fit rect. Returns the cues in the layer's NEW local time, plus where that layer
     * has to move and how long it has to be. */
    fitCues(capLayer, raw, mode) {
      const out = { cues: [], start: capLayer.start || 0, duration: capLayer.duration || 0 };
      if (!raw || !raw.length) return out;
      if (mode !== 'project') {
        const dur = capLayer.duration > 0 ? capLayer.duration : Infinity;
        raw.forEach(c => {
          let a = c.a, b = c.b;
          if (isFinite(dur)) { a = clamp(a, 0, dur); b = clamp(b, 0, dur); }
          else a = Math.max(0, a);
          if (b - a >= MIN_CUE) out.cues.push({ a: a, b: b, text: c.text });
        });
        return out;
      }
      /* Whole project. A cue at a negative local time means the speech starts BEFORE the caption clip
       * does, so the clip has to move back to meet it — and every cue re-bases by the same shift, or
       * they all slide by however far it moved. */
      let minA = 0, maxB = 0;
      raw.forEach(c => { if (c.a < minA) minA = c.a; if (c.b > maxB) maxB = c.b; });
      /* …BUT NEVER BACK PAST 0:00 (queue 916, clause 7). The timeline starts there; a caption clip moved
         to -3s is a clip whose first cues can never be seen or exported. Anything that would land
         before the start is trimmed to it, and a cue that lies wholly before it is dropped. */
      const capStart = capLayer.start || 0;
      const shift = Math.min(minA < 0 ? -minA : 0, Math.max(0, capStart));
      raw.forEach(c => {
        const a = Math.max(0, c.a + shift), b = c.b + shift;
        if (b - a >= MIN_CUE) out.cues.push({ a: a, b: b, text: c.text });
      });
      out.start = capStart - shift;
      out.duration = Math.max(capLayer.duration || 0, maxB + shift);
      return out;
    },

    /* Run the detector over a source clip's audio and lay down EMPTY cues at every stretch of speech.
     * Existing cue text is carried onto whichever new cue overlaps it most, so re-running the
     * detector after typing does not throw the words away.
     * Returns { count, stats } or throws. */
    async detect(capLayer, srcLayer, onProgress, mode) {
      if (!FM.decodeAudio || !FM.detectSpeech) throw new Error('speech detection unavailable');
      const m = FM.media.get(srcLayer.id);
      if (!m || !m.file) throw new Error('that clip has no media file');
      /* bughunt5 #12: which of the two layers are in the open scene at the press. Only those are re-read after the awaits below
         (a caller may hand in layers of its own that were never in the scene; they are written as before). */
      const live0 = l => !!(l && FM.scene && Array.isArray(FM.scene.layers) && FM.layerById(FM.scene, l.id) === l);
      const capWasLive = live0(capLayer), srcWasLive = live0(srcLayer);
      // 8 kHz: ample for voice activity, and ~6x smaller than a device-rate decode. Full-rate decoding
      // measured 439 MB for 20 minutes (js/media.js) and killed the tab.
      const buf = await FM.decodeAudio(m.file, { rate: 8000 });
      if (!buf) throw new Error('no decodable audio in that clip');
      const res = await FM.detectSpeech(buf, { onProgress: onProgress });
      /* bughunt5 #12: the decode and the detector take seconds on a long clip, and ↶ can land meanwhile. An undo installs FRESH
         layer objects (history.restore), so the two captured here are orphans: the cues were written to a detached object, the
         caller's commit found nothing changed, and the toast still said "N cues". So both are re-read by id (the tracker's guard,
         js/tracker.js): a layer still there is written in its live form, and one the undo took away ends the run with nothing
         written and `gone`, which the caller reports instead of a count. */
      const reread = l => (FM.scene && Array.isArray(FM.scene.layers)) ? FM.layerById(FM.scene, l.id) : null;
      if (capWasLive) { const c = reread(capLayer); if (!c) return { count: 0, gone: true, stats: res.stats }; capLayer = c; }
      if (srcWasLive) { const s = reread(srcLayer); if (!s) return { count: 0, gone: true, stats: res.stats }; srcLayer = s; }

      const dur = capLayer.duration > 0 ? capLayer.duration : Infinity;
      const wasTrack = C.isTrack(capLayer);
      const old = C.cues(capLayer).filter(c => (c.text || '').trim());
      // Detecting on a PLAIN text layer converts it. Its existing string is real user work, so it
      // rides along as a whole-clip pseudo-cue and lands on the first detected cue.
      if (!old.length && (capLayer.text || '').trim()) old.push({ first: true, text: capLayer.text });   // wherever that is: it was typed for no moment, so it has no time to be matched by (#1198)
      // Every finding in the caption layer's local time, before any decision about what to keep —
      // minus what the clip never plays, and the right way round on a reversed clip (queue 916).
      const raw = res.segments.map(s => C.segmentToLocal(capLayer, srcLayer, s.start, s.end)).filter(Boolean);
      const fit = C.fitCues(capLayer, raw, mode);
      /* #1198: 'The whole project' moves the clip's start, and fitCues has put the NEW cues in the moved clip's time. The old ones are
         still in the old one, so each typed caption was matched against speech `moved` seconds away: it landed on the stretch before
         its own, or on none and was gone, under a toast that said it had worked. 0 in clip mode, where the start stays. */
      const moved = (+capLayer.start || 0) - fit.start;
      const used = new Set();
      const cues = [];
      fit.cues.forEach(c => {
        const a = c.a, b = c.b;
        // carry over the best-overlapping old text
        let bestI = -1, bestOv = 0;
        old.forEach((o, i) => {
          if (used.has(i)) return;
          const ov = o.first ? b - a : Math.min(b, o.end + moved) - Math.max(a, o.start + moved);
          if (ov > bestOv) { bestOv = ov; bestI = i; }
        });
        let text = '';
        if (bestI >= 0) { text = old[bestI].text; used.add(bestI); }
        cues.push({ start: +a.toFixed(3), end: +b.toFixed(3), text: text });
      });
      if (!cues.length) return { count: 0, stats: res.stats };
      capLayer.start = fit.start;
      capLayer.duration = fit.duration;
      capLayer.captions = cues;
      capLayer.text = '';
      if (!wasTrack) C.settle(capLayer);   // a plain layer just became a caption track (#1384 (6); queue 690, seventh hunt)
      C.normalize(capLayer);
      return { count: cues.length, stats: res.stats };
    },
  };
  FM.captions = C;

  /* ---------------- the cue list UI ---------------- */

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function commitH() { if (FM.history) FM.history.commit(); }
  function refreshAll(container, layer) {
    FM.captionsEditor.mount(container, layer);
    FM.requestRender();
    if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
    // This list also lives in the text editor's Aa sheet: its Cue n / N label has to follow a delete or a re-sort (queue 690).
    if (FM.textEdit && FM.textEdit.cuesChanged) FM.textEdit.cuesChanged();
  }

  // The inspector and Aa sheet rebuild cue rows often. Keep one capture-phase listener for all
  // current grips; a listener closed over each row would retain every removed row after a redraw.
  let gripDownListening = false;
  function listenForGripDown() {
    if (gripDownListening) return;
    document.addEventListener('pointerdown', ev => {
      const grip = ev.target && ev.target.closest && ev.target.closest('.cap-grip');
      if (grip && grip._capPointerDown) grip._capPointerDown(ev);
    }, true);
    gripDownListening = true;
  }

  FM.captionsEditor = {
    mount(container, layer) {
      container.innerHTML = '';
      /* WHAT THIS LIST WAS DRAWN FROM (#984). Every row holds its caption and its layer by reference, so a list whose
         captions were since replaced (an undo, Detect speech from another copy of this list) looks right and edits
         objects that are no longer in the project. The PC captions box sits beside the timeline and redraws itself
         when this no longer matches — js/text-edit.js capsStale. */
      container._capDrawn = (layer && Array.isArray(layer.captions)) ? { layer: layer, cues: layer.captions.slice() } : null;
      if (!layer || !Array.isArray(layer.captions)) return;
      listenForGripDown();

      // Detection FIRST. It is the reason to use captions at all, and the Aa sheet is a 46vh
      // scroller — parked under a long cue list on a phone it sat below the fold, unfound.
      container.appendChild(FM.captionsEditor.detectRow(layer, () => refreshAll(container, layer)));

      layer.captions.forEach((c) => {
        const row = el('div', 'cap-row');

        // TEXT: a button, not a field. Cue text is typed in the REAL text editor (same font/size/
        // colour controls as any other text, and ‹ › to walk the track) — one text-entry surface,
        // not a second bespoke one that quietly behaves differently.
        const t = el('button', 'cap-text' + ((c.text || '').trim() ? '' : ' cap-empty'));
        t.type = 'button';
        t.textContent = (c.text || '').trim() || 'Empty';   // textContent: cue text is user data, never innerHTML
        t.title = 'Edit this cue’s text';
        t.addEventListener('click', () => {
          if (FM.scrubTime) FM.scrubTime((layer.start || 0) + c.start + Math.min(0.05, (c.end - c.start) / 2));
          if (FM.selectLayer) FM.selectLayer(layer.id);
          if (FM.textEdit) FM.textEdit.start(layer.id, { selectAll: true });
        });

        /* #1386 CP1: a box shows at most 2 decimals (a cue on a frame read 0.41666666666666674), and a typed Start or End lands inside the
           caption layer and at least MIN_CUE from the cue's other end; past either, on that limit, and the redrawn box says where. Only
           the number shown is rounded: the cue keeps its own time until he types one. (The sound a track captions is not known here.) */
        const shown = v => String(+(+v || 0).toFixed(2));
        const room = () => (layer.duration > 0 ? layer.duration : Infinity);
        const s = document.createElement('input');
        s.type = 'number'; s.className = 'cap-time'; s.step = '0.1'; s.value = shown(c.start); s.title = 'Start (s)';
        s.addEventListener('input', () => { c.start = num(s.value, c.start); FM.requestRender(); });
        s.addEventListener('change', () => {
          const hi = Math.max(0, Math.min(num(c.end, Infinity), room()) - MIN_CUE);
          c.start = clamp(num(s.value, c.start), 0, isFinite(hi) ? hi : 1e9);
          C.normalize(layer, c); refreshAll(container, layer); commitH();
        });

        const e = document.createElement('input');
        e.type = 'number'; e.className = 'cap-time'; e.step = '0.1'; e.value = shown(c.end); e.title = 'End (s)';
        e.addEventListener('input', () => { c.end = num(e.value, c.end); FM.requestRender(); });
        e.addEventListener('change', () => {
          const lo = Math.max(0, num(c.start, 0)) + MIN_CUE;
          c.end = clamp(num(e.value, c.end), lo, Math.max(lo, room()));
          C.normalize(layer, c); refreshAll(container, layer); commitH();
        });

        /* ⚠️ DRAG TO EXTEND A CUE — queue 575. Ezra: *"In captions I can't extend the texts inside each
           caption."* MEASURED at v12.90: the row held a text button, TWO `<input type=number>` and a
           delete, and **zero drag handles**. Nothing was refusing to extend a cue — `normalize` happily
           accepts a longer end, including one that runs past the next cue — **there was simply no way to
           DRAG one.** "Extend" is a drag verb; it is the same word he uses for stretching a clip (#577),
           and on a phone a 0.1-step number spinner is not that.
           So: a grip that lengthens or shortens the cue by dragging, with the typed fields left exactly
           as they were for anyone who wants to be precise.
           ⚠️ **IT MOVES THE END, NEVER THE START.** Dragging one handle that silently repositions the
           cue would lose the timing he has already set; he asked to EXTEND, which is one edge.
           ⚠️ **OVERLAPPING THE NEXT CUE IS ALLOWED, AND THAT IS ONLY TRUE SINCE v12.90.** Before queue
           574 two overlapping cues resolved to one and the other's words vanished, so letting him drag
           into the next one would have silently blanked it. Now both render stacked, so the drag has no
           reason to stop at a neighbour — and the old anti-overlap reasoning in `addCue` above is a
           comment about a limitation that no longer exists.
           ⚠️ **ONE history entry per DRAG, not per pixel.** commitH on every move would bury undo under
           hundreds of steps and make one drag impossible to take back. */
        const grip = el('button', 'cap-grip'); grip.type = 'button';
        grip.title = 'Drag to make this caption longer or shorter';
        grip.setAttribute('aria-label', 'Drag to change how long this caption lasts');
        { const mark = FM.drawnIcon && FM.drawnIcon('move'); if (mark) grip.appendChild(mark); }   // #1255: the drawn two-way arrow (a typed one is a colour emoji on an iPhone); the grip keeps its title and its name
        (function () {
          let id = null, x0 = 0, end0 = 0;
          const SEC_PER_PX = 0.02;          // 50px of drag ≈ 1s: fine enough to land on a word, coarse enough to be quick
          /* ⚠️ THE `pointerdown` IS BOUND ON `document` IN THE CAPTURE PHASE, NOT ON THE GRIP — and that
             is not defensiveness, it is the measured reason the first build did nothing. MEASURED at
             v12.91: with listeners attached directly to the grip, a dispatched drag fired `pointermove`
             and `pointerup` and **never fired `pointerdown` at all**. Something above the caption editor
             swallows pointerdown in the CAPTURE phase, so it never reaches the target — which means any
             drag control added anywhere in this panel is dead on arrival, and looks exactly like the bug
             it was meant to fix.
             Capture on `document` runs before every ancestor, so it cannot be intercepted. The move/up
             handlers stay on the grip because those DO arrive. */
          grip._capPointerDown = (ev) => {
            id = ev.pointerId; x0 = ev.clientX; end0 = c.end;
            try { grip.setPointerCapture(id); } catch (_) {}
            ev.preventDefault(); ev.stopPropagation();
          };
          grip.addEventListener('pointermove', (ev) => {
            if (id === null || ev.pointerId !== id) return;
            const dur = layer.duration > 0 ? layer.duration : Infinity;
            let v = end0 + (ev.clientX - x0) * SEC_PER_PX;
            if (isFinite(dur)) v = Math.min(v, dur);        // a caption cannot outlive the layer it is on
            v = Math.max(v, c.start + 0.1);                 // …and cannot collapse past nothing
            c.end = +v.toFixed(3);
            e.value = shown(c.end);                         // the typed field is the same number, live (#1386 CP1: at most 2 decimals)
            FM.requestRender();
            ev.preventDefault();
          });
          const done = (ev) => {
            if (id === null || (ev && ev.pointerId !== id)) return;
            try { grip.releasePointerCapture(id); } catch (_) {}
            id = null;
            C.normalize(layer); refreshAll(container, layer); commitH();   // ONE undo step for the whole drag
          };
          grip.addEventListener('pointerup', done);
          grip.addEventListener('pointercancel', done);
        })();

        /* ✕ REMOVES THIS CAPTION, FOUND BY WHAT IT IS — NOT BY THE PLACE IT HAD WHEN THE ROW WAS DRAWN (queue 690,
           seventh hunt). This was `splice(i, 1)` with `i` fixed at mount. The text editor's caption strip is on screen
           with this list whenever it is in the Aa sheet, and its + (a new caption after this one) sorts one into the middle, while ‹ ›
           drop a blank one the editor made in a gap — both change the list under rows that stay on screen. So after +
           after Alpha, the cross on the row reading Charlie removed Bravo, a caption he never touched, words and all,
           with no warning. The row's text button and time fields already held the caption itself; now the cross does
           too, and a row whose caption has gone (an undo replaced every cue) removes nothing and redraws the list. */
        const del = el('button', 'cap-del', '✕');
        if (FM.drawnX) FM.drawnX(del, 18);   // queue 965: one drawn ✕ for the app (its check reads it within three lines)
        /* #1386 CE1: its name and its tooltip say what it does, Delete caption (a reader read the character; the tooltip said Remove cue).
           Its drawing stays the app's one drawn ✕, look on or off: the look's table (js/drawn-x.js FM.ICON) has no close to draw instead */
        del.type = 'button'; del.title = 'Delete caption'; del.setAttribute('aria-label', 'Delete caption');
        del.addEventListener('click', () => {
          const k = layer.captions.indexOf(c);
          if (k >= 0) layer.captions.splice(k, 1);
          refreshAll(container, layer); commitH();
        });

        const times = el('div', 'cap-times'); times.append(s, e, grip);
        row.append(t, times, del);
        container.appendChild(row);
      });

      const add = el('button', 'btn cap-add', '+ Add cue at playhead');
      /* #1386 CE1: named by its words, so a reader no longer starts on the typed +. Under the look the + is drawn: js/drawn-x.js has no plus,
         so it is Simple's (FM.simpleTools.ICON.plus, a constant drawing, the one its steps draw under the look), sized in simple.css; with the
         look off, or without that table, today's typed + */
      add.type = 'button'; add.setAttribute('aria-label', 'Add cue at playhead');
      { const P = FM.newLook && FM.newLook.on && FM.newLook.on() && FM.simpleTools && FM.simpleTools.ICON && FM.simpleTools.ICON.plus;
        if (P) {
          const tpl = document.createElement('template');
          tpl.innerHTML = '<svg class="cap-add-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + P + '</svg>';
          add.textContent = 'Add cue at playhead'; add.prepend(tpl.content.firstChild);
        } }
      add.addEventListener('click', () => {
        // #1383 (4): addCue refuses rather than lay the new cue over another one; say so instead of doing nothing
        if (C.addCue(layer, Math.max(0, C.localTime(layer, FM.time)), null, true) < 0) { if (FM.toast) FM.toast('No room for a new caption at the playhead', 2400); return; }
        refreshAll(container, layer); commitH();
      });
      container.appendChild(add);
    },

    /* The speech-detection control: a source picker (only when there is a choice) + the button. */
    detectRow(layer, rerender) {
      const wrap = el('div', 'cap-detect');
      const sources = C.audioSources();
      /* THE SCOPE PICKER (queue 150). Ezra: "it should have a choice between only detecting where the
       * captions are added in the project or detecting the whole project or detecting a specific audio
       * layer then let you select it."
       * The third is not a convenience, it is the FIX, and #152's measurement is what says so: the
       * detector holds up against a music bed 18 dB down and collapses once music comes within 12 dB
       * of the voice — 2 of 3 utterances at −12 dB, none at −6. Pointing it at the voice track instead
       * of the finished mix is the difference between three cues and zero. So it is a listed choice
       * rather than a dropdown you have to notice. */
      const scope = document.createElement('select');
      scope.className = 'cap-scope';
      [['clip', 'Just this caption clip'], ['project', 'The whole project'], ['source', 'One audio clip…']]
        .forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; if (v === (FM._capScope || 'clip')) o.selected = true; scope.appendChild(o); });
      wrap.appendChild(scope);

      let sel = null;
      if (sources.length) {
        sel = document.createElement('select');
        sel.className = 'cap-src';
        sources.forEach(l => { const o = document.createElement('option'); o.value = l.id; o.textContent = l.name || 'Clip'; if (l.id === FM._capSrcId) o.selected = true; sel.appendChild(o); });
        sel.addEventListener('change', () => { FM._capSrcId = sel.value; });   // transient: never serialized with the project
        wrap.appendChild(sel);
      }
      // The clip picker belongs to the third choice only — showing it beside the other two would ask
      // you to answer a question those modes do not have.
      const syncScope = () => {
        FM._capScope = scope.value;
        if (sel) sel.classList.toggle('hidden', scope.value !== 'source');
      };
      scope.addEventListener('change', syncScope);
      syncScope();
      /* #1255 (his words, 23 Nov: "The Detect speech button has an emoji on it… no emojis on text or buttons anywhere in the app. Design our
         own icons instead"): the microphone emoji is now the drawn DS3, "Speech bubble": a speech bubble holding a short waveform.
         HIS PICK of the four drawn (24 Nov: "DS3."), over the recommended DS2. A fixed string. The button's words live in a span of their own, so
         "Decoding…" and "Listening… 40%" change the words and leave the drawing. */
      const btn = el('button', 'btn cap-detect-btn');
      btn.innerHTML = '<svg class="cap-detect-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5h-6L7 19.8V16h-.5A2.5 2.5 0 0 1 4 13.5v-7A2.5 2.5 0 0 1 6.5 4z"/><path d="M8.5 9v2M11 7.5v5M13.5 8.5v3M16 9.3v1.4"/></svg>';
      const lab = el('span', 'cap-detect-l', 'Detect speech'); btn.appendChild(lab);
      btn.title = 'Find where someone is talking and lay down empty cues at those times, all on this device';
      if (!sources.length) { btn.disabled = true; btn.title = 'Import a video or audio clip first. Detection reads that clip’s audio'; }
      btn.addEventListener('click', async () => {
        const mode = scope.value;
        const chosen = (mode === 'source' && sel) ? sel.value : (FM._capSrcId || (sources[0] && sources[0].id));
        const src = sources.find(l => l.id === chosen) || sources[0];
        if (!src) return;
        /* WHICH CLIPS TO TRY, and why the order is what it is. On the two whole-scope modes, a clip
         * that turns up nothing is not the end of the answer — the next clip might be the voice track.
         * #150's note asks for the source to "default to the most voice-like", and the honest way to
         * know that is the level distribution the detector already returns... which means decoding.
         * Decoding every clip up front is the expensive half of the whole operation, so instead the
         * fallback is LAZY: try the chosen clip, and only if it finds nothing walk the rest. It costs
         * extra exactly when the user would otherwise be stuck with "no speech found" and no idea that
         * another clip was an option. On 'source' he has named the clip, so his choice is respected
         * and nothing else is touched. */
        const ordered = (mode === 'source') ? [src] : [src].concat(sources.filter(l => l.id !== src.id));
        // A known-silent video can be first in the layer list even when a talking clip follows it.
        // Unknown tracks still get a real decode; a failed decode must not stop the fallback queue.
        const queue = ordered.filter(l => !FM.hasAudioTrack || FM.hasAudioTrack(l) !== false);
        if (!queue.length) {
          if (FM.toast) FM.toast('No sound in “' + (src.name || 'that clip') + '”. Choose a clip with sound', 5000);
          return;
        }
        btn.disabled = true;
        const label = lab.textContent;
        lab.textContent = 'Decoding…';
        try {
          let r = null, used = null, tried = 0, firstError = null;
          for (const cand of queue) {
            tried++;
            const tag = queue.length > 1 ? ' (' + tried + '/' + queue.length + ')' : '';
            try {
              const found = await C.detect(layer, cand, p => { lab.textContent = 'Listening…' + tag + ' ' + Math.round(p * 100) + '%'; }, mode);
              r = found; used = cand;
              if (r.count || r.gone) break;   // bughunt5 #12: an Undo took the caption or its clip away mid-run: stop, below says so
            } catch (err) {
              if (!firstError) firstError = { err: err, clip: cand };
            }
          }
          lab.textContent = label; btn.disabled = false;
          if (!r) {
            if (firstError && FM.reportError) FM.reportError('detecting speech for captions', firstError.err);
            const failed = firstError && firstError.clip;
            const noAudio = firstError && /no decodable audio|no media file/i.test(String(firstError.err && firstError.err.message));
            if (FM.toast) FM.toast((noAudio ? 'No sound in “' : 'Could not detect speech in “') +
              ((failed && failed.name) || 'that clip') + '”: ' +
              (noAudio ? 'choose a clip with sound' : 'see Settings → Last error for details'), 6000);
            return;
          }
          /* bughunt5 #12: the caption layer or the clip it was listening to was taken away (an Undo) while it listened. Nothing
             was written, so nothing is committed, and the toast says that rather than a cue count or "no speech". */
          if (r.gone) {
            if (FM.toast) FM.toast('Nothing added. The captions or their clip changed while it was listening. Try again', 5000);
            return;
          }
          const src2 = used;
          if (!r.count) {
            /* WHY it found nothing, not just that it did (queue 152). Ezra: "im pretty sure the auto
               detect speaking and auto make the captions doesnt work… would be better to not add it
               then add a shit version." Measured against real synthesised speech (tests/_vadreal.html,
               fixtures in tests/_fixtures/vad) the detector is fine — 3/3 utterances on a clean voice
               within ~100 ms, still 3/3 with a music bed 18 dB down. It collapses once the music comes
               within 12 dB of the voice: 2/3 at −12 dB, 0/3 at −6 dB. It does NOT invent cues on music
               with no speech in it, which is the failure that would actually be unforgivable.
               So the feature works and the report is still true from where he is standing: he points it
               at a SONG, gets "no speech found", and reads that as broken. The level distribution says
               exactly which case it is — a voice makes the level swing (clipDbStd 100 on clean speech),
               a music bed does not (0.18 with no voice, 0.95 at −6 dB, against 4.5 at −18 dB where
               detection still worked). Under 3 is music with a wide margin either side. */
            const nm = String(src2.name || 'that clip');
            const shortNm = nm.length > 16 ? nm.slice(0, 15) + '…' : nm;
            const st = r.stats || {};
            const musicLike = typeof st.clipDbStd === 'number' && st.clipDbStd < 3;
            if (FM.toast) {
              FM.toast(musicLike
                ? 'No speech in “' + shortNm + '”. That reads as music, not talking'
                : 'No speech found in “' + shortNm + '”', musicLike ? 5000 : 3000);
            }
            try { console.info('FreeMotion speech detection found nothing in “' + nm + '”:', st); } catch (e) {}
          } else {
            commitH();
            if (FM.toast) FM.toast(r.count + ' cue' + (r.count === 1 ? '' : 's') + ' from “' + (src2.name || 'clip') + '”. Tap one to type');
          }
          if (rerender) rerender(); else FM.requestRender();
          if (FM.timeline && FM.timeline.rebuild) FM.timeline.rebuild();
          if (FM.inspector) FM.inspector.refresh();
          /* The text editor may be open on this layer — Detect speech is in its Aa sheet — and a plain text layer has
             just become a caption track under it: it rebuilds itself as the captions editor (#984 review). */
          if (FM.textEdit && FM.textEdit.cuesChanged) FM.textEdit.cuesChanged();
        } catch (err) {
          lab.textContent = label; btn.disabled = false;
          if (FM.reportError) FM.reportError('detecting speech for captions', err);   // queue 674: the raw message goes to Settings → Last error, not the screen
          if (FM.toast) FM.toast('Speech detection failed. The details are in Settings \u2192 Last error \u2192 Copy', 6000);
        }
      });
      wrap.appendChild(btn);
      return wrap;
    },
  };
})(window.FM);
