/* FreeMotion — AI ops validator + applier (the safety boundary).
 *
 * This is the ONLY code that turns AI output into FM.scene mutations. The AI never touches the
 * scene and never emits code — it emits a closed set of JSON "ops" (see ai-manifest.js OP_NAMES).
 * applyOps() whitelists every op name, clamps every number to the engine's real ranges, snaps
 * every enum against the live registries (FM.EFFECTS / FM.BLEND_MODES / FM.EASE_NAMES /
 * FM.EASE_PRESETS), mints ids ONLY via FM.makeLayer, refuses media creation / a 2nd camera /
 * parenting cycles / media-only effects on non-media, and drops anything unknown with a logged
 * reason. No eval, no Function(), no innerHTML — all AI text lands as plain data drawn by the
 * canvas compositor. applyOps does NOT commit history or refreshAll; the orchestrator owns that.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  var HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  function isHex(s) { return typeof s === 'string' && HEX.test(s.trim()); }
  function hex(s, dflt) { return isHex(s) ? s.trim() : dflt; }
  function num(v, dflt) { var n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : dflt; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function clampNum(v, lo, hi, dflt) { var n = num(v, dflt); return n == null ? null : clamp(n, lo, hi); }
  function bool(v, dflt) { return typeof v === 'boolean' ? v : dflt; }
  // queue 733 (16d): the digest promises "the project duration grows to fit" — createLayer did, setProp start/duration did not
  function growProject(layer) { var P = FM.scene && FM.scene.project; if (P && layer) P.duration = Math.max(P.duration || 0, (layer.start || 0) + (layer.duration || 0)); }
  function str(v, max) { if (typeof v !== 'string') return null; return max ? v.slice(0, max) : v; }
  function snap(v, list, dflt) { return list.indexOf(v) >= 0 ? v : dflt; }
  function nearest(v, opts) { var n = num(v, opts[0]); var best = opts[0], bd = Infinity; opts.forEach(function (o) { var d = Math.abs(o - n); if (d < bd) { bd = d; best = o; } }); return best; }

  function effectDef(type) { for (var i = 0; i < FM.EFFECTS.length; i++) if (FM.EFFECTS[i].type === type) return FM.EFFECTS[i]; return null; }
  var MEDIA_ONLY_FX = { chromakey: 1, lumakey: 1 };   // queue 733: vignette has worked on every layer since v2.86 (fx-registry.js); this is only the fallback when the registry's supportsLayer is absent

  // transform.* sub-keys and their clamp ranges (rotation/z are unbounded). scaleX/scaleY/skewX/skewY/z
  // are first-class animatable channels since the Move & Transform rebuild — the compositor reads them
  // and the inspector writes them, so the AI must be able to see/set/keyframe them too (else its edits
  // can't touch a non-uniformly-scaled/skewed/Z layer and fight the user's transform). (#10)
  var TRANSFORM_RANGE = { x: null, y: null, scale: [0, 10], scaleX: [0, 10], scaleY: [0, 10], skewX: [-80, 80], skewY: [-80, 80], z: null, rotation: null, opacity: [0, 1], anchorX: [0, 1], anchorY: [0, 1] };

  /* ⚠️ AN ANIMATED CHANNEL KEEPS ITS ANIMATION (queue 690, hunt d). Every title the Director builds pops in — keyframed
     scale and opacity — and "make the title bigger", in the Assistant or in the Director's own Refine box, arrives here as
     setProp transform.scale 1.4. This used to assign the number straight over the {kf:[…]} object: the title got bigger
     and its pop-in was simply gone, with nothing to say so ("move it up" did the same to a slide-in, "more see-through" to
     a fade-in). The model could not have avoided it — nothing it is shown said the size was animated.
     A setProp now means what a canvas drag or pinch means, through the SAME function: FM.shiftTransform moves the WHOLE
     animation so it reads `value` at the moment the model was shown — `at`: the playhead for the Assistant, the rendered
     frame for Refine and the critic — timing untouched (scale multiplies, the rest shift). That is Ezra's rule for
     the canvas, "reposition the whole thing, never … drop a stray keyframe at the playhead". To REPLACE the motion the
     model uses addKeyframe, which the digest now says.
     A shifted curve can cross a limit its resting value does not (a fade-in moved down goes below 0 at its start), so
     the keys are held inside the channel's range afterwards — but a SCALE key only at 0, not at the AI's own ceiling of
     10: the app has no ceiling on scale, and a pop-in's overshoot, or a key he made by hand past 10, must not be cut. */
  function clampKeys(p, r) {
    if (r && p && Array.isArray(p.kf)) p.kf.forEach(function (k) { if (typeof k.v === 'number') k.v = clamp(k.v, r[0], r[1]); });
  }
  function setNumericPath(layer, path, value, at) {
    if (path.indexOf('transform.') === 0) {
      var k = path.slice(10);
      if (!Object.prototype.hasOwnProperty.call(TRANSFORM_RANGE, k)) return false;   // hasOwnProperty, not `in`: inherited prototype keys (constructor, __proto__…) must not pass the whitelist
      var r = TRANSFORM_RANGE[k], n = num(value, null);
      if (n == null) return false;
      n = r ? clamp(n, r[0], r[1]) : n;
      var cur = layer.transform[k];
      if (FM.isAnimated && FM.isAnimated(cur) && FM.shiftTransform) {
        FM.shiftTransform(layer, k, n, at);
        clampKeys(cur, (k === 'scale' || k === 'scaleX' || k === 'scaleY') ? [0, Infinity] : r);
      } else layer.transform[k] = n;
      return true;
    }
    return false;
  }
  /* The same for a keyframed VOLUME (a fade drawn with keys): "make it quieter" scales the whole fade, as scale does above,
     instead of flattening it. At ~0 (the playhead on the silent start of a fade-in) a ratio means nothing, so it shifts.
     Its keys are held to the APP's range, 0..10 (FM.LIMITS.volume in js/scene.js, "up to like 1000%"), not to the 0..1 an AI
     value is clamped to — a boost he keyed by hand must not be cut down by an edit to some other part of the fade. */
  function setAnimatedLevel(p, n, r, at) {
    var cur = FM.evalProp(p, at);
    if (typeof cur === 'number' && Math.abs(cur) >= 1e-3) { var ratio = n / cur; if (isFinite(ratio)) p.kf.forEach(function (k) { k.v *= ratio; }); }
    else { var d = n - (Number(cur) || 0); p.kf.forEach(function (k) { k.v += d; }); }
    clampKeys(p, r);
  }

  // setProp path → how to coerce/clamp. Returns true if applied.
  function applySetProp(layer, path, value, at) {
    if (setNumericPath(layer, path, value, at)) return true;
    switch (path) {
      case 'fontSize': { var fs = clampNum(value, 1, 2000); if (fs == null) return false; layer.fontSize = fs; return true; }
      case 'letterSpacing': { var ls = clampNum(value, -200, 400); if (ls == null) return false; layer.letterSpacing = ls; return true; }
      case 'lineHeight': { var lh = clampNum(value, 0.8, 2.5); if (lh == null) return false; layer.lineHeight = lh; return true; }   // queue 733 (16f): the panel's range
      case 'color': { var c = hex(value, null); if (!c) return false; layer.color = c; return true; }
      case 'fill': { var f = hex(value, null); if (!f) return false; layer.fill = f; return true; }
      // clipColorSet marks this as a DELIBERATE choice, so it outranks a shape's own fill on the bar.
      case 'clipColor': { var cc = hex(value, null); if (!cc) return false; layer.clipColor = cc; layer.clipColorSet = true; return true; }
      case 'text': { var t = str(value, 2000); if (t == null) return false; layer.text = t; return true; }
      case 'name': { var nm = str(value, 80); if (nm == null) return false; layer.name = nm; return true; }
      case 'align': { layer.align = snap(value, ['left', 'center', 'right'], layer.align || 'center'); return true; }
      case 'blendMode': { layer.blendMode = snap(value, FM.BLEND_MODES, layer.blendMode || 'normal'); return true; }
      case 'bold': { layer.bold = bool(value, !!layer.bold); return true; }
      case 'italic': { layer.italic = bool(value, !!layer.italic); return true; }
      case 'visible': { layer.visible = bool(value, true); return true; }
      case 'locked': { layer.locked = bool(value, false); return true; }
      /* 'solo' is DELIBERATELY not settable. It is still a live engine flag — the compositor does
       * `if (soloActive && !L.solo) continue;`, the exporter mirrors it for audio, and soloSilenced
       * mutes the rest in preview — but the per-layer toggle that could turn it OFF was removed in
       * v1.75. This case outlived that UI. An AI op could set it from ordinary editor vocabulary
       * ("solo the hero title", "just show the title"), every other layer would vanish from the
       * canvas AND the exported file, non-soloed video would go silent, and because solo lives on the
       * layer object it was autosaved and survived reload — with no control anywhere in the app to
       * clear it. The project just looked permanently gutted. It now falls through to the unknown-path
       * branch and is dropped with a logged reason, like any other path we do not honour. */
      case 'reversed': { if (layer.type === 'video') layer.reversed = bool(value, false); return layer.type === 'video'; }
      case 'frameBlend': { layer.frameBlend = bool(value, false); return true; }
      /* hunt5 later B: the keys' range is FM.LIMITS.volume (js/scene.js), the one the Volume card and the undo sanitiser read,
         read here at the call. It was a literal [0, 10] of its own, which bughunt5 #1 left behind when it gathered the others. */
      case 'volume': { var v = clampNum(value, 0, 1); if (v == null) return false; if (FM.isAnimated && FM.isAnimated(layer.volume)) setAnimatedLevel(layer.volume, v, FM.LIMITS.volume, at); else layer.volume = v; return true; }   // queue 690 (hunt d): a keyed fade survives
      /* bughunt3 #3: a fade set here starts at this clip's own edge, as one set in the volume panel does, so it clears the span a
         split half's fade was measured over (fadeInLead / fadeOutTail, js/scene.js). #1381 (2): and it stops where the other fade begins, the
         volume panel's own rule (FM.fadeRoom). */
      case 'fadeIn': { var fi = clampNum(value, 0, 60); if (fi == null) return false; layer.fadeIn = Math.min(fi, FM.fadeRoom(layer, 'in')); delete layer.fadeInLead; return true; }
      case 'fadeOut': { var fo = clampNum(value, 0, 60); if (fo == null) return false; layer.fadeOut = Math.min(fo, FM.fadeRoom(layer, 'out')); delete layer.fadeOutTail; return true; }
      case 'speed': { var sp = clampNum(value, 0.0625, 16); if (sp == null) return false; layer.speed = sp; return true; }
      case 'trimStart': { var ts = clampNum(value, 0, 600); if (ts == null) return false; layer.trimStart = ts; return true; }
      case 'start': { var st = clampNum(value, 0, 600); if (st == null) return false; layer.start = st; growProject(layer); return true; }
      case 'duration': { var du = clampNum(value, 0.05, 600); if (du == null) return false; layer.duration = du; growProject(layer); return true; }
      default: return false;
    }
  }

  // --------- the applier ---------
  // ops: array of op objects. refMap: shared {ref -> real layer id} across a build.
  // Returns { appliedCount, dropped:[{op,ref,reason}], results:[{op,ref,applied,reason}] }.
  // opts.at: the time the model was LOOKING at (the frame it was shown); a setProp on an animated channel means "this value
  // there" — see setNumericPath. Defaults to the playhead, which is what the Assistant is told it is looking at.
  /* ONE LOCK RULE HERE TOO (#1389 (17)): what the assistant asks for changes no locked layer and nothing in a locked group until it is unlocked, which he can ask for as well. Only deleting was refused. What
     makes a layer, copies or chooses one, and what only names, hides or tags it, goes through, as from the app's own menus. */
  var MAKES = { setProject: 1, addText: 1, addShape: 1, addCaptionTrack: 1, addCamera: 1, addAdjustment: 1, addNull: 1, duplicateLayer: 1, selectLayer: 1, setTime: 1 };
  var LEAVES_IT = { locked: 1, name: 1, visible: 1, clipColor: 1 };
  function heldBack(op, layer) {   // why not, or null
    if (!layer || MAKES[op.op] || (op.op === 'setProp' && LEAVES_IT[op.path] && Object.prototype.hasOwnProperty.call(LEAVES_IT, op.path))) return null;
    if (layer.locked) return 'that layer is locked';
    if (inLocked(layer)) return 'its group is locked';
    if (op.op !== 'deleteLayer') return null;
    var group = layer.type === 'group', kept = FM.scene.layers.some(function (m) { return m.locked && (group ? FM.isAncestor(FM.scene, layer.id, m.id) : m.parent === layer.id); });
    return !kept ? null : group ? 'a layer in that group is locked' : 'a locked layer follows it';
  }
  function inLocked(layer) {   // in a locked group, through whatever it follows there
    for (var l = layer, n = 0; l && l.parent && n < 100; n++) { l = FM.layerById(FM.scene, l.parent); if (l && l.type === 'group' && l.locked) return true; }
    return false;
  }

  function applyOps(ops, refMap, opts) {
    var scene = FM.scene, P = scene.project;
    refMap = refMap || {};
    var at = (opts && typeof opts.at === 'number' && isFinite(opts.at)) ? opts.at : (FM.time || 0);
    var dropped = [], results = [], applied = 0;

    function drop(op, ref, reason) { dropped.push({ op: op, ref: ref, reason: reason }); results.push({ op: op, ref: ref, applied: false, reason: reason }); }
    function ok(op, ref) { applied++; results.push({ op: op, ref: ref, applied: true }); }

    // resolve a ref to a live layer. create=true mints a layer of `type`. mediaOnly: ref must be existing video/image.
    function resolveExisting(ref, mediaOnly) {
      if (ref == null) return null;
      var id = refMap[ref] || ref;            // a build-local handle, or a raw existing id
      var layer = FM.layerById(scene, id);
      if (!layer) return null;
      if (mediaOnly && layer.type !== 'video' && layer.type !== 'image') return null;
      return layer;
    }

    /* ⚠️ NO z MEANS ON TOP (queue 690, hunt d). It used to mean the very BACK — scene.layers.length, and the compositor
       draws index 0 in front — while the app's own Add puts a new layer on top (FM.insertLayer). z is optional in the op
       schema and the digest invited leaving it out, so "put a red box in the middle" over his full-screen clip was added,
       reported as "1 change applied", and hidden under the clip; and a Director plan written background-first built its
       title BEHIND its own background. Index 0 is the front, so a batch with no z stacks each new layer over the last —
       the order a scene is naturally listed in — and the digest says so. An explicit z is untouched. */
    function insertAt(layer, z) {
      var idx = (z == null) ? 0 : clamp(Math.round(z), 0, scene.layers.length);
      scene.layers.splice(idx, 0, layer);
    }

    function createLayer(o, type, extraProps) {
      var props = Object.assign({
        x: o.x != null ? num(o.x, P.width / 2) : P.width / 2,
        y: o.y != null ? num(o.y, P.height / 2) : P.height / 2,
        duration: o.duration != null ? clamp(num(o.duration, 5), 0.05, 600) : Math.min(5, P.duration || 5),
      }, extraProps || {});
      var layer = FM.makeLayer(type, props);
      layer.start = o.start != null ? clamp(num(o.start, 0), 0, 600) : 0;
      if (o.name) layer.name = str(o.name, 80);
      insertAt(layer, o.z);
      if (o.ref != null) refMap[o.ref] = layer.id;
      // grow the composition to fit
      P.duration = Math.max(P.duration || 0, layer.start + layer.duration);
      return layer;
    }

    /* 1046: ONE BATCH IS ONE UNDO STEP, WHOEVER CALLS. deleteLayer goes through FM.deleteLayer, which commits for itself, and
       of this file's callers only the Assistant (js/ai-chat.js applyTurn) muted around it: a Director build, a re-roll and
       Refine (js/ai.js) did not. So a Refine of [change A, remove B, change C] was two steps, and the first Undo gave back C
       alone, with B still gone and A still changed. Muted here around the whole loop, so no caller can forget; the caller's
       own commit closes the step. history.js counts mutes, so this nests inside applyTurn's. Not re-indented, so the loop
       keeps its history. */
    var hist = FM.history;
    if (hist && hist.mute) hist.mute();
    try {
    for (var i = 0; i < (ops || []).length; i++) {
      var o = ops[i];
      if (!o || typeof o !== 'object' || FM.AI_OP_NAMES.indexOf(o.op) < 0) { drop(o && o.op, o && o.ref, 'unknown op'); continue; }
      var ref = o.ref, layer, held = heldBack(o, resolveExisting(ref, false));
      if (held) { drop(o.op, ref, held); continue; }
      try {
        switch (o.op) {

          case 'setProject': {
            var changed = false;
            if (o.width != null || o.height != null) {
              var w = o.width != null ? Math.round(clamp(num(o.width, P.width), 16, 7680) / 2) * 2 : P.width;
              var h = o.height != null ? Math.round(clamp(num(o.height, P.height), 16, 7680) / 2) * 2 : P.height;
              if (w !== P.width || h !== P.height) { P.width = w; P.height = h; P.sizePicked = true; changed = true; }   // asked for, so the first clip leaves it (FM.addMediaLayer)
            }
            if (o.fps != null) P.fps = clamp(Math.round(num(o.fps, P.fps || 30)), 1, 120);   // queue 733 (16c): the UI offers Custom 1..120 (index.html, home.js) — snapping 24 to 25 landed on a rate he never chose   // the rates the UI actually offers (queue 118 dropped 24, added 15 and 120) — the AI should not land on one you cannot then re-pick
            if (o.duration != null) P.duration = clamp(num(o.duration, P.duration), 0.1, 600);
            if (o.background != null) { var bg = hex(o.background, null); if (bg) P.background = bg; }
            /* THE PROJECT'S NAME IS HIS, NOT THE AI'S (queue 932). Ezra: "for some reason when you use the AI director, it
               changes the name of the project to AI scene … That would annoy people who name their projects and then it just
               changes their name." This line wrote whatever `name` the op carried — the Director's scaffold sends "AI Scene",
               a template sends its subject — straight into P.name, which is the name on the Home card (storage re-reads it
               on every save). A name in a setProject op is now ignored, from every caller: renaming is a thing he does. */
            if (changed && FM.resizeCanvas) FM.resizeCanvas();
            ok(o.op, ref); break;
          }

          case 'addText': {
            layer = createLayer(o, 'text', {
              fontSize: o.fontSize != null ? clamp(num(o.fontSize, 96), 1, 2000) : Math.round((P.height || 1920) / 12),
              color: hex(o.color, '#ffffff'),
              fontFamily: str(o.fontFamily, 80) || 'Inter, sans-serif',
            });
            layer.text = str(o.text, 2000) || 'Text';
            if (!o.name && layer.text) layer.name = layer.text.replace(/\s+/g, ' ').trim().slice(0, 24) || 'Text';
            layer.align = snap(o.align, ['left', 'center', 'right'], 'center');
            layer.bold = bool(o.bold, false);
            layer.italic = bool(o.italic, false);
            if (o.letterSpacing != null) layer.letterSpacing = clamp(num(o.letterSpacing, 0), -200, 400);
            if (o.lineHeight != null) layer.lineHeight = clamp(num(o.lineHeight, 1.15), 0.8, 2.5);   // queue 733 (16f)
            ok(o.op, ref); break;
          }

          case 'addShape': {
            var shp = snap(o.shape, ['rect', 'ellipse', 'line', 'arc', 'polygon', 'triangle', 'star', 'heart', 'plus', 'pie', 'semicircle', 'ring', 'arrow', 'chevron', 'trapezoid', 'parallelogram'], 'rect');
            layer = createLayer(o, 'shape', {
              shape: shp,
              shapeW: o.shapeW != null ? clamp(num(o.shapeW, 400), 1, 16000) : Math.round((P.width || 1080) / 3),
              shapeH: o.shapeH != null ? clamp(num(o.shapeH, 300), 1, 16000) : Math.round((P.height || 1920) / 3),
              fill: hex(o.fill, '#3a7bd5'),
            });
            if (o.cornerRadius != null) layer.cornerRadius = clamp(num(o.cornerRadius, 0), 0, 4000);
            if (o.sides != null) layer.sides = Math.round(clamp(num(o.sides, 5), 3, 16));
            ok(o.op, ref); break;
          }

          case 'addCaptionTrack': {
            layer = createLayer(o, 'text', { fontSize: o.fontSize != null ? clamp(num(o.fontSize, 64), 1, 2000) : Math.round((P.height || 1920) / 22), color: hex(o.color, '#ffffff') });
            layer.name = str(o.name, 80) || 'Captions';
            layer.text = '';
            layer.captionBg = bool(o.captionBg, true);
            if (FM.captions && FM.captions.giveWrap) FM.captions.giveWrap(layer);   // wraps inside the frame, like Add → Captions (queue 690, seventh hunt)
            layer.captions = (Array.isArray(o.segments) ? o.segments : []).slice(0, 60).map(function (s) {
              return { start: clamp(num(s && s.start, 0), 0, 600), end: clamp(num(s && s.end, 1), 0, 600), text: str(s && s.text, 300) || '' };
            }).filter(function (s) { return s.end > s.start; });
            // a caption TRACK must span all its segments (createLayer defaulted it to min(5,dur), so a
            // 20s caption run was truncated to a dead 5s box). Cover the furthest segment end / the comp.
            if (o.duration == null) {
              var capEnd = layer.captions.reduce(function (m, s) { return Math.max(m, s.end); }, 0);
              layer.duration = Math.max(layer.duration, capEnd - layer.start, P.duration || 0, 0.05);
              P.duration = Math.max(P.duration || 0, layer.start + layer.duration);
            }
            ok(o.op, ref); break;
          }

          case 'addCamera': {
            if (scene.layers.some(function (l) { return l.type === 'camera'; })) { drop(o.op, ref, 'scene already has a camera'); break; }
            layer = createLayer(o, 'camera', {}); layer.duration = P.duration;
            ok(o.op, ref); break;
          }

          case 'addAdjustment': { layer = createLayer(o, 'adjustment', {}); layer.duration = P.duration; layer.effects = []; ok(o.op, ref); break; }
          case 'addNull': { layer = createLayer(o, 'null', {}); layer.duration = P.duration; ok(o.op, ref); break; }

          case 'setProp': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            if (typeof o.path !== 'string' || !applySetProp(layer, o.path, o.value, at)) { drop(o.op, ref, 'bad path/value: ' + o.path); break; }
            ok(o.op, ref); break;
          }

          case 'setStroke': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            layer.stroke = { enabled: bool(o.enabled, true), width: clamp(num(o.width, 6), 0, 200), color: hex(o.color, (layer.stroke && layer.stroke.color) || '#000000') };
            ok(o.op, ref); break;
          }

          case 'setGradientFill': {
            layer = resolveExisting(ref, false);
            if (!layer || (layer.type !== 'text' && layer.type !== 'shape')) { drop(o.op, ref, 'gradient needs text/shape ref'); break; }
            layer.fillGradient = { enabled: bool(o.enabled, true), type: snap(o.type, ['linear', 'radial'], 'linear'), angle: num(o.angle, 0), c0: hex(o.c0, '#ffffff'), c1: hex(o.c1, '#000000') };
            ok(o.op, ref); break;
          }

          case 'setTextAnim': {
            layer = resolveExisting(ref, false);
            if (!layer || layer.type !== 'text') { drop(o.op, ref, 'textAnim needs text ref'); break; }
            layer.textAnim = {
              preset: snap(o.preset, FM.AI_TEXT_PRESETS, 'fade'),
              unit: snap(o.unit, ['char', 'word', 'line'], 'char'),
              durIn: clamp(num(o.durIn, 0.6), 0, 10), durOut: clamp(num(o.durOut, 0), 0, 3), stagger: clamp(num(o.stagger, 0.04), 0, 2),
            };
            ok(o.op, ref); break;
          }

          case 'setTextCurve': {
            layer = resolveExisting(ref, false);
            if (!layer || layer.type !== 'text') { drop(o.op, ref, 'textCurve needs text ref'); break; }
            layer.textCurve = clamp(num(o.degrees, 0), -180, 180); ok(o.op, ref); break;   // queue 733 (16f): the panel's range
          }

          case 'setColorGrade': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            layer.colorGrade = { hue: num(o.hue, 0), sat: clamp(num(o.sat, 1), 0, 3), lift: clamp(num(o.lift, 0), -0.3, 0.3), gamma: clamp(num(o.gamma, 1), 0.3, 3), gain: clamp(num(o.gain, 1), 0, 3) };
            ok(o.op, ref); break;
          }

          case 'setMask': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            layer.mask = {
              enabled: bool(o.enabled, true), shape: snap(o.shape, ['rect', 'ellipse', 'polygon'], 'rect'),
              x: num(o.x, 0), y: num(o.y, 0), w: clamp(num(o.w, P.width / 2), 1, 32000), h: clamp(num(o.h, P.height / 2), 1, 32000),
              sides: Math.round(clamp(num(o.sides, 6), 3, 16)), feather: clamp(num(o.feather, 0), 0, 200), invert: bool(o.invert, false),
            };
            ok(o.op, ref); break;
          }

          case 'setWiggle': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            layer.wiggle = { enabled: bool(o.enabled, true), amp: clamp(num(o.amp, 12), 0, 200), freq: clamp(num(o.freq, 2), 0.1, 12) };
            ok(o.op, ref); break;
          }

          case 'setMotionBlur': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            layer.motionBlur = { enabled: bool(o.enabled, true), shutter: clamp(num(o.shutter, 0.5), 0.1, 12)   /* 12, not 2 — the AI could not reach the top 83% of a slider it was writing to (queue 695) */, samples: Math.round(clamp(num(o.samples, 8), 2, 32)) };
            ok(o.op, ref); break;
          }

          case 'setShadow': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            layer.shadow = { enabled: bool(o.enabled, true), blur: clamp(num(o.blur, 12), 0, 200), dx: clamp(num(o.dx, 0), -500, 500), dy: clamp(num(o.dy, 6), -500, 500), color: hex(o.color, '#000000') };
            ok(o.op, ref); break;
          }

          case 'setCaptionBg': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            layer.captionBg = bool(o.value != null ? o.value : o.enabled, true); ok(o.op, ref); break;
          }

          case 'addEffect': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            var def = effectDef(o.type);
            if (!def) { drop(o.op, ref, 'unknown effect: ' + o.type); break; }
            // Use the engine's own gate (media-only, text-only, adjustment ADJ_OK) so the AI can't add an
            // effect that renders as a silent no-op on the wrong layer type. (#11)
            if (FM.fxRegistry && FM.fxRegistry.supportsLayer ? !FM.fxRegistry.supportsLayer(def.type, layer)
                : (MEDIA_ONLY_FX[def.type] && !(layer.type === 'video' || layer.type === 'image'))) {
              drop(o.op, ref, def.type + ' not valid on ' + layer.type); break;
            }
            // Build params from the FULL registry schema (not just def.param) so MULTI-param effects
            // (motionblur, colorbalance, dropshadow, …) get correctly-keyed defaults and every AI value
            // lands — the old code stored {undefined: NaN} and discarded them all. (#2)
            var inp = (o.params && typeof o.params === 'object') ? o.params : {};
            var inst = (FM.fxRegistry && FM.fxRegistry.newInstance(def.type, layer)) || { params: {} };   // #1384 (21): a new Type-On plays by itself here too, unless a Progress is asked for
            var params = inst.params || {};
            ((FM.fxRegistry && FM.fxRegistry.paramsOf(def.type)) || []).forEach(function (p) {
              if (!(p.key in inp)) return;   // AI didn't supply this key → keep the registry default
              if (p.type === 'segment') {
                var allowed = p.options.map(function (x) { return x[0]; });
                var raw = inp[p.key], n = num(raw, p.default);
                params[p.key] = allowed.indexOf(raw) >= 0 ? raw : (allowed.indexOf(n) >= 0 ? n : p.default);
              } else if (p.type === 'color') {
                params[p.key] = hex(inp[p.key], p.default);
              } else if (p.type === 'toggle') {
                /* A TOGGLE HAS NO min/max, and clamp(v, undefined, undefined) is
                   Math.max(undefined, Math.min(undefined, v)) === NaN. So this branch used to
                   overwrite the registry's perfectly good default with NaN precisely WHEN the model
                   supplied a value — and NaN is not == null, so every downstream `fparam(p,'style',0,t)`
                   fallback sailed past it and the feature silently did nothing. It also serialises to
                   null in the saved project. Same for the layer picker below. */
                params[p.key] = (inp[p.key] === true || num(inp[p.key], p.default) === 1) ? 1 : 0;
              } else if (p.type === 'layer') {
                params[p.key] = str(inp[p.key], 64) || p.default;
              } else {
                params[p.key] = clamp(num(inp[p.key], p.default), p.min, p.max);
              }
            });
            if (!Array.isArray(layer.effects)) layer.effects = [];
            layer.effects.push({ type: def.type, enabled: true, params: params });
            ok(o.op, ref); break;
          }

          case 'addKeyframe': {
            layer = resolveExisting(ref, false);
            if (!layer) { drop(o.op, ref, 'unknown ref'); break; }
            var keys = Array.isArray(o.keys) ? o.keys : null;
            if (!keys || !keys.length) { drop(o.op, ref, 'no keys'); break; }
            // resolve the target container + clamp range
            var container = null, key = null, range = null;
            if (typeof o.path === 'string' && o.path.indexOf('transform.') === 0) {
              key = o.path.slice(10);
              if (!Object.prototype.hasOwnProperty.call(TRANSFORM_RANGE, key)) { drop(o.op, ref, 'bad transform path'); break; }
              // setProp on the anchor is fine; KEYFRAMING it is not. The compositor reads the anchor as
              // a raw number by design (the inspector withholds the ◆ button for the same reason), so a
              // {kf} object there is NaN and the layer draws nothing at all — and it saves that way.
              // The compositor now guards the read as well; this stops the bad object being written.
              if (key === 'anchorX' || key === 'anchorY') { drop(o.op, ref, 'anchor cannot be keyframed'); break; }
              container = layer.transform; range = TRANSFORM_RANGE[key];
            } else if (typeof o.path === 'string' && o.path.indexOf('effect:') === 0) {
              var ap = FM.fxAddrParse(o.path, 'effect', ':');
              var pkey = ap && ap.key;
              var fx = ap && FM.fxAt(layer, ap.path);
              if (!fx) { drop(o.op, ref, 'no effect at index'); break; }
              // Resolve the param against the registry schema (handles MULTI-param effects, which have no
              // def.param) and allow any keyframable range param — was rejecting all of them. (#2)
              var schema2 = (FM.fxRegistry && FM.fxRegistry.paramsOf(fx.type)) || [];
              var pdef = null; for (var pi = 0; pi < schema2.length; pi++) { if (schema2[pi].key === pkey) { pdef = schema2[pi]; break; } }
              if (!pdef || pdef.type !== 'range' || pdef.keyframable === false) { drop(o.op, ref, 'effect param not keyframeable'); break; }
              container = fx.params; key = pkey; range = [pdef.min, pdef.max];
            } else { drop(o.op, ref, 'bad keyframe path'); break; }
            /* 1176 leftover (after v17.85's time bounds): A KEY TIME IS HELD TO WHERE A TIME ON THIS CLIP CAN BE. It was held to
               0..3600, the longest project, but a clip is not held to the project: one over an hour long (a long recording, a clip
               slowed on the Speed card) carries times past 3600, and v17.85 stopped the sanitiser cutting them there, so a key the
               AI put at 4,200 s on a 5,000 s clip landed at 3,600 and the change it asked for came ten minutes early. Now it is the
               project's range widened to the clip's own span, [min(0, start), max(3600, end)], inside the
               ±(3600 + FM.LIMITS.duration) js/storage.js keeps (clipTimeBound): a clip inside the project is held exactly as
               before, and a longer one gets its keys where they were asked, up to its own end. */
            var tB = 3600 + FM.LIMITS.duration, tS = num(layer.start, 0), tE = tS + Math.max(0, num(layer.duration, 0));
            var tLo = clamp(tS, -tB, 0), tHi = clamp(tE, 3600, tB);
            var kf = keys.map(function (k) {
              var v = num(k && k.v, 0); if (range) v = clamp(v, range[0], range[1]);
              var o2 = { t: clamp(num(k && k.t, 0), tLo, tHi), v: v, e: snap(k && k.e, FM.EASE_NAMES, 'easeInOut') };
              if (k && k.bezPreset && FM.EASE_PRESETS[k.bezPreset]) o2.bez = FM.EASE_PRESETS[k.bezPreset].slice();
              return o2;
            }).sort(function (a, b) { return a.t - b.t; });
            // dedupe equal-t
            kf = kf.filter(function (k, idx) { return idx === 0 || Math.abs(k.t - kf[idx - 1].t) > 1e-3; });
            if (!kf.length) { drop(o.op, ref, 'no valid keys'); break; }
            var propObj = { kf: kf };
            if (o.loopMode && ['cycle', 'pingpong'].indexOf(o.loopMode) >= 0 && kf.length >= 2) propObj.loopMode = o.loopMode;
            container[key] = propObj;
            ok(o.op, ref); break;
          }

          case 'setParent': {
            layer = resolveExisting(ref, false);
            var parent = resolveExisting(o.parentRef, false);
            if (!layer || !parent) { drop(o.op, ref, 'unknown ref/parentRef'); break; }
            if (layer.id === parent.id) { drop(o.op, ref, 'cannot parent to self'); break; }
            if (FM.isAncestor(scene, layer.id, parent.id)) { drop(o.op, ref, 'would create a cycle'); break; }
            if ((parent.type === 'group' && parent.locked) || inLocked(parent)) { drop(o.op, ref, 'that group is locked'); break; }
            layer.parent = parent.id;
            layer.parentMode = snap(o.mode, ['normal', 'locked', 'weighted'], 'normal');
            if (o.weight != null) layer.parentWeight = clamp(num(o.weight, 0.5), 0, 1);
            ok(o.op, ref); break;
          }

          /* ── queue 856: the four verbs a CONVERSATION needs ──────────────────────────────────
           * Each is a thin VALIDATOR over a function the app already owns. They live here, and not
           * in ai-chat.js, for the reason this file's header states: it is the only code that turns
           * AI output into scene mutations. Calling FM.deleteLayer straight from model output would
           * be a second path with no whitelist, no clamping and no logged reason — and it would also
           * break "one sentence = one undo step", because these functions commit for themselves.
           * They are safe inside the caller's FM.history.mute(), which makes those commits return
           * early; called outside one, each would be its own undo step. */
          case 'deleteLayer': {
            layer = resolveExisting(ref);
            if (!layer) { drop(o.op, ref, 'no such layer'); break; }
            FM.deleteLayer(layer.id);   // cascades into a group's members, and tears down its media/audio
            ok(o.op, ref); break;
          }
          case 'duplicateLayer': {
            layer = resolveExisting(ref);
            if (!layer) { drop(o.op, ref, 'no such layer'); break; }
            /* ⚠️ VIDEO, IMAGE AND GROUP ARE REFUSED, AND THE REASON IS A REAL BUG, NOT TIDINESS.
             * FM.duplicateLayer is `async` because it awaits reloadMediaTo(old, new) — a copy's media
             * lives in IndexedDB keyed by LAYER ID, so a clone made without that await is a media
             * layer pointing at nothing: a clip that is there, has the right name and duration, and
             * renders BLANK. That is queue 129's exact complaint. applyOps is synchronous and every
             * one of its callers relies on that, so the honest move is to say so rather than to make
             * a broken copy. A group is refused for the sibling reason: cloning the group ROW without
             * its subtree makes an empty invisible group. Both routes work from the layer ⋯ menu. */
            if (layer.type === 'video' || layer.type === 'image') { drop(o.op, ref, 'duplicating video and photos has to copy the media too. Use the layer ⋯ menu'); break; }
            if (layer.type === 'group') { drop(o.op, ref, 'duplicating a group has to copy everything inside it. Use the layer ⋯ menu'); break; }
            if (layer.type === 'camera') { drop(o.op, ref, 'a scene may only have one camera'); break; }
            var copy = FM.cloneLayer(layer);
            if (FM.spine && FM.spine.onCopy) FM.spine.onCopy(copy, 'aiClone');   // Simple mode P1 (§12.2): never a second main clip
            FM.insertLayer(copy);
            P.duration = Math.max(P.duration || 0, (copy.start || 0) + (copy.duration || 0));
            if (o.newRef != null) refMap[o.newRef] = copy.id;
            ok(o.op, ref); break;
          }
          case 'selectLayer': {
            layer = resolveExisting(ref);
            if (!layer) { drop(o.op, ref, 'no such layer'); break; }
            FM.selectLayer(layer.id);   // so the NEXT thing he says — "make it bigger" — has a referent
            ok(o.op, ref); break;
          }
          case 'setTime': {
            // FM.setTime clamps to the project's own duration, so this only has to reject nonsense
            var tt = num(o.value != null ? o.value : o.start, null);
            if (tt == null) { drop(o.op, ref, 'no time given'); break; }
            FM.setTime(Math.max(0, tt));
            ok(o.op, ref); break;
          }

          default: drop(o.op, ref, 'unhandled op');
        }
      } catch (e) {
        drop(o.op, ref, 'exception: ' + (e && e.message));
      }
    }
    } finally { if (hist && hist.unmute) hist.unmute(); }   // 1046: see the mute above the loop

    if (FM.yieldToLock) FM.yieldToLock();   // it may have locked the group he is in, or a layer he has open
    return { appliedCount: applied, dropped: dropped, results: results };
  }

  FM.aiOps = { applyOps: applyOps, OP_NAMES: FM.AI_OP_NAMES };
})(window.FM);
