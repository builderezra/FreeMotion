/* FreeMotion — "Add" menu (shared component).
 * Used in TWO places:
 *   • PC: the inspector's no-selection state (nothing selected → this menu; select a clip → editor).
 *   • Mobile: the green + FAB bottom-sheet.
 * Interaction model: TOP-ROW tabs OPEN A SUB-SECTION of choices; the QUICK-ADD rail ADDS INSTANTLY. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  function ico(inner) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  }
  /* Same geometry contract as ico(), but WITHOUT a blanket stroke="currentColor", so each child can
     carry its own. Only the Media tab uses it: Ezra asked for "the media one should have multiple
     colours, like yellow for the sun green for the grass etc", and that is a picture rather than a
     symbol — a sun and a hill are not the same thing and should not be the same colour. Every other
     tab stays single-colour and inherits from CSS, so there is exactly one place per tab that decides
     its hue. */
  function icoMulti(inner) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  }
  /* ONE DRAWING FOR BOTH IMPORT TILES (queue 960). Ezra: "The import media button and the import audio button both have
     some discrepancies. Like they both look different. I think you should make them both have like the shiny look that
     the import media button has."
     Measured before the change (1280x900 and 380x820, computed styles): the two tiles already shared everything else —
     one grey --am-tint (150, 160, 176), one class list, the same background, border, radius and inset shadow. The one
     difference in the tile was the arrow: Media's (#270) strokes with a white-to-55%-white gradient, Audio's with
     currentColor, i.e. the grey. #270 left Audio grey on purpose and said "say if you want the audio one to match".
     So the drawing lives here and both tiles call it — they cannot drift apart again. Each passes its OWN id: a
     duplicate gradient id silently steals the paint from whichever element asks for it second.
     importIcon('fm-ic-imp') is byte-identical to the markup the Media tile shipped with (checked in the browser by
     serialising both), so the Media tile does not change at all. */
  function importIcon(gid) {
    return icoMulti('<defs><linearGradient id="' + gid + '" x1="12" y1="3" x2="12" y2="21" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="#ffffff" stop-opacity="1"/><stop offset="1" stop-color="#ffffff" stop-opacity=".55"/></linearGradient></defs>'
      + '<path d="M12 16V4M7 9l5-5 5 5" stroke="url(#' + gid + ')"/>'
      + '<path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" stroke="url(#' + gid + ')"/>');
  }
  // The one file input is shared, so narrow `accept` to what this entry is actually asking for and put
  // it back afterwards. Two reasons this matters on a phone: a picker limited to audio doesn't bury
  // songs among the camera roll, and — the actual bug Ezra hit — iOS greys audio out in Files when the
  // accept list also carries image/* and video/*. Explicit EXTENSIONS go in beside the wildcard because
  // mobile pickers match those far more reliably than they map audio/* onto a UTI (.m4a in particular).
  var ACCEPT_ALL = 'video/*,image/*,audio/*';
  /* VIDEO IS IN THE AUDIO PICKER ON PURPOSE (queue 448). Ezra: "When you press import audio then choose
     from camera role it should auto extract the audio from the video and make it like an audio layer."
     Narrowing this to audio alone is what made a video un-pickable from the Audio tab in the first place
     — so the extensions stay (see the note above about iOS and UTIs) and video joins them. What arrives
     is not treated as a video: `FM._wantAudioOnly` tells the importer that this batch was asked for from
     the Audio tab, and a video picked here has its SOUND taken out. */
  var ACCEPT_AUDIO = 'audio/*,video/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.aif,.aiff,.caf,.wma,.amr,.mp4,.mov,.m4v';
  /* `wantAudio` IS ASSIGNED ON EVERY PICK, NOT SET ON ONE BRANCH (#686). The flag used to be raised by
     audioImport() and cleared only by handleFiles() when files actually arrived — so DISMISSING the
     Audio picker left it raised, and the next ordinary import turned a video into a soundtrack with no
     picture. The comment below audioImport() had already named that outcome exactly, as the thing a
     time-based clear would cause; consuming it on use has the same failure, reached by cancelling
     instead of by waiting. Assigning it here means a stale `true` cannot survive the next pick at all. */
  function pickFiles(accept, wantAudio) {
    var fi = document.getElementById('file-input');
    if (!fi) return;
    FM._wantAudioOnly = !!wantAudio;
    fi.setAttribute('accept', accept || ACCEPT_ALL);
    fi.click();
    // restore on the next tick — the click has already opened the picker with the value above, and
    // leaving it narrowed would silently break the next Import media
    setTimeout(function () { fi.setAttribute('accept', ACCEPT_ALL); }, 0);
  }
  FM._audioAccept = function () { return ACCEPT_AUDIO; };   // seam: the suite checks a video is reachable from the Audio tab
  function fileImport() { pickFiles(ACCEPT_ALL, false); }
  function audioImport() {
    /* Stamped for ONE batch and consumed by handleFiles, not cleared on a timer: a picker can sit open
       for as long as the user likes, so anything time-based would either expire mid-choice or leak into
       the next ordinary import and silently turn a video into a sound file.
       ⚠️ …and it leaked anyway, by the OTHER route the same sentence describes (#686): cancel the
       picker and handleFiles never runs, so nothing ever consumes the stamp. pickFiles now assigns it
       on every pick, and js/app.js clears it on the input's `cancel` event, so a dismissed picker
       cannot hand the next import a soundtrack with no picture. */
    pickFiles(ACCEPT_AUDIO, true);
  }

  /* The tile's function also SAYS which shape it makes (Simple mode Phase 3 · Clips › Extras, queue 980: Simple lists this tab's shapes
     and adds the same shape through its own one-step command, js/simple-tools.js). Two read-only facts on the function; a tap in Full
     runs exactly what it always ran. */
  function shp(kind, opts) { var f = function () { FM.addShapeLayer && FM.addShapeLayer(kind, opts); }; f.shape = kind; f.shapeOpts = opts || null; return f; }

  // Icon rendered straight from the shape's own polygon data (FM.SHAPE_POLYS) — the menu preview
  // can never drift from what actually gets added.
  // `outline` draws it stroked instead of filled, to match the hand-drawn icons in the first block
  // of the Shape tab — a filled icon sitting next to stroked ones reads as a mistake.
  // polyD is the path data alone, in the 24-unit icon box (queue 929: the Heart tile wraps it in ico()).
  function polyD(kind) {
    var polys = (FM.SHAPE_POLYS && FM.SHAPE_POLYS[kind]) || [];
    var open = kind === 'spiral';
    /* AT THE SHAPE'S OWN ASPECT (queue 159). Ezra: "most shapes icons vary largely to the actual shape,
     * try and make them 1-1."
     * The polygons were right all along — the BOX was wrong. Every shape's unit square was mapped into
     * an 18×18 square here, while FM.addShapeLayer spawns it into a box of its own SHAPE_ASPECT, so a
     * banner advertised at 1.84:1 arrived at 4.08:1 and an arrow shown square arrived at nearly 2:1.
     * That is the "vary largely" he is seeing, and it was never in the shape data.
     * Fit rather than stretch: scale by the LONGER side so the icon still occupies its 18px cell, and
     * centre what is left over, so a wide shape sits in the middle of the tile instead of hugging a
     * corner. Reading FM.SHAPE_ASPECT means there is one table, not a copy that can drift. */
    var asp = (FM.SHAPE_ASPECT && FM.SHAPE_ASPECT[kind]) || [1, 1];
    var k = 18 / Math.max(asp[0], asp[1]);
    var bw = asp[0] * k, bh = asp[1] * k;
    var ox = (24 - bw) / 2, oy = (24 - bh) / 2;
    /* ONE path, not one polygon per subpath (queue 159). Several of these shapes are made of a body
     * plus a HOLE — the compositor's own comment says it: "every body here winds clockwise, so a hole
     * must wind anticlockwise". Winding only cancels between subpaths of the SAME path, so drawing each
     * one as its own <polygon> filled every hole in solid. A clock came out a plain disc against a real
     * ring-with-hands (measured at 0.41 silhouette agreement), and it quietly cost the ring shapes —
     * wreath, gear, sun, snowflake, laurel — as well.
     * Default nonzero fill-rule, deliberately, because that is the rule the compositor fills with. */
    /* …and it walks the SAME CURVE the compositor walks. Half these outlines are smooth: a point
     * flagged [u,v,1] means the curve flows THROUGH it as a Catmull-Rom bezier, and drawing straight
     * lineTos between them turns a wreath into a polygon of it. FM.pointCtrl is the single source of
     * truth for those tangents (compositor, thumbnails and the point editor all read it), so the icon
     * reads it too rather than owning a second opinion about what the curve is. Mirrors
     * FM.buildSubPath exactly, emitting SVG C commands where that emits bezierCurveTo. */
    var M = function (p) { return [(ox + p[0] * bw), (oy + p[1] * bh)]; };
    var f = function (q) { return q[0].toFixed(2) + ' ' + q[1].toFixed(2); };
    var sub = function (pl) {
      var n = pl.length; if (!n) return '';
      var closed = !open;
      var out = 'M' + f(M(pl[0]));
      var segs = closed ? n : n - 1;
      for (var i = 0; i < segs; i++) {
        var p1 = pl[i], p2 = closed ? pl[(i + 1) % n] : pl[i + 1];
        if (p1[2] !== 1 && p2[2] !== 1) { out += ' L' + f(M(p2)); continue; }
        if (!FM.pointCtrl) { out += ' L' + f(M(p2)); continue; }
        var c1 = FM.pointCtrl(pl, i, closed).out, c2 = FM.pointCtrl(pl, i + 1, closed).in;
        out += ' C' + f(M(c1)) + ' ' + f(M(c2)) + ' ' + f(M(p2));
      }
      return out + (closed ? ' Z' : '');
    };
    return polys.map(sub).join(' ');
  }
  function icoPoly(kind, outline) {
    var d = polyD(kind), open = kind === 'spiral';
    var body = (open || outline)
      ? '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="' + (outline ? 1.8 : 1.4) + '" stroke-linejoin="round"/>'
      : '<path d="' + d + '" fill="currentColor" stroke="none"/>';
    return '<svg viewBox="0 0 24 24">' + body + '</svg>';
  }
  // The extra shape library (pages 2–4 of [the reference app]'s shape sheet).
  var LIB_SHAPES = [
    ['speech', 'Speech'], ['moon', 'Moon'], ['snowflake', 'Snowflake'], ['shield', 'Shield'], ['check', 'Check'],
    ['droplet', 'Droplet'], ['cloud', 'Cloud'], ['play', 'Play'], ['spiral', 'Spiral'], ['sparkle', 'Sparkle'],
    ['stamp', 'Stamp'], ['bolt', 'Bolt'], ['puzzle', 'Puzzle'], ['pushpin', 'Pushpin'],
    ['flag', 'Flag'], ['thumbsup', 'Thumbs up'], ['paperplane', 'Paper plane'], ['house', 'House'], ['laurel', 'Laurel'],
    ['bookmark', 'Bookmark'], ['pointhand', 'Pointing hand'], ['flame', 'Flame'], ['banner', 'Banner'], ['ribbon', 'Silk ribbon'], ['wreath', 'Wreath'],
    /* #1381 (1): ONE DIAMOND. His words: "two shapes are both named "Diamond"." The other stands among the first shapes (a polygon of four sides, whose sides can be
       changed), and this one drew the same four corners a little slimmer, so it has no tile of its own now. The shape itself stays: a project that holds one is drawn
       as it was, and a shape's own page still offers it. */
    ['plane', 'Plane'], ['umbrella', 'Umbrella'], ['bomb', 'Bomb'],
    ['boat', 'Boat'], ['magnifier', 'Magnifier'], ['key', 'Key'], ['sun', 'Sun'], ['person', 'Person'],
    ['rocket', 'Rocket'], ['envelope', 'Envelope'], ['woman', 'Woman'], ['car', 'Car'], ['carfront', 'Car (front)'],   // queue 973: the front view beside the original, not instead of it
    ['cross', 'Cross'], ['pin', 'Map pin'], ['lock', 'Lock'],   // (squircle is promoted to the top pair, next to Square)
    ['gear', 'Gear'], ['crown', 'Crown'], ['eye', 'Eye'], ['note', 'Music note'],
    ['starburst', 'Starburst'], ['clock', 'Clock'],
  ];

  // Previously-imported files as one-tap tiles, newest first. `wantAudio` splits the library in two:
  // the Media tab shows clips and photos, the Audio tab shows songs. One tap re-adds — no picker, no
  // trip through the Photos app. (A browser can't read the camera roll; this is the closest thing
  // that actually works, and after the first import it behaves the same.)
  function libEntries(wantAudio) {
    var lib = FM.mediaLib;
    if (!lib) return [];
    return lib.list().filter(function (m) { return !!lib.isAudio(m) === !!wantAudio; }).map(function (m) {
      return {
        label: m.name, mid: m.mid, kind: wantAudio ? 'audio' : m.kind, dur: m.dur,
        icon: ico(wantAudio ? '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'
          : m.kind === 'video' ? '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5l5 2.5-5 2.5z"/>'
          : '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M4 18l5-5 4 3 3-2 4 4"/>'),
        add: function () { FM.mediaLib.use(m.mid); },
      };
    });
  }

  /* The four instant-spawn tools. These no longer render as their own rail — they are the head of the
   * Elements tab's list (see above). Kept as a named array because the Shift+1..4 shortcuts index it
   * and FM.addmenu.instant() is the public entry point for them. */
  var INSTANT = [
    { label: 'Text', icon: ico('<path d="M6 5h12M12 5v14M9 19h6"/>'), add: function () { FM.addTextLayer && FM.addTextLayer(); } },
    { label: 'Captions', icon: ico('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 11h3M7 14.5h6M14 11h3"/>'), add: function () { FM.addCaptionLayer && FM.addCaptionLayer(); } },
    /* A PENCIL (queue 161). Ezra: "Make the free hand drawing icon a pencil." It was a squiggle with a
       nib, which reads as "a wavy line" rather than as the tool you draw with. Drawn as body + ferrule
       band + tip band, because a bare angled rectangle at 22px is a stick — the two cross-strokes are
       what make it legible as a pencil at this size. */
    /* QUEUE 163, and the shape of it is worth keeping. Ezra: "get multiple agents with really high
       standards to not accept it until it's perfect." Three judges — an icon designer, a first-time
       user and a pixel engineer — rejected the v7.04 pencil 0/3 at 24px, which is the only size that
       decides anything here (it is the add-menu cell). Their converging faults:
         · a HOLLOW outline whose ~1.5px counter turns to mush at 24px — "reads as a paperclip or pill"
         · both details that make it a pencil (the ferrule band, the nib line) die at that size, so what
           survives is a capsule with a dark nick in it
         · and the concept fault, which is the one that mattered: a bare pencil is the universal EDIT
           glyph. Nothing in it said "draw by hand".
       So the body is FILLED — no counter left to lose — and a stroke trails from the tip, which is what
       turns an edit pencil into a drawing tool. The geometry is the OLD pencil's, deliberately: my first
       attempt redrew the body from scratch to make it solid and lost the pencil entirely (it read as a
       marker at 96px). Filling the shape that already worked fixed the fault without inventing a new
       problem. The stroke is one deep S rather than a ripple, because a shallow one flattened to a dash
       at 24px, and it starts under the nib rather than beside it so it reads as a line coming OUT of the
       pencil. See tests/_iconsheet.html — it renders both icons at 24/48/96 on the real cell colour. */
    { label: 'Sketching', icon: ico('<g transform="translate(2.4,-2.6) scale(0.9)" fill="currentColor" stroke="none"><path d="M4.2 19.8l.9-3.4L15.6 5.9a1.7 1.7 0 0 1 2.4 0l1.1 1.1a1.7 1.7 0 0 1 0 2.4L8.6 19.9l-3.4.9z"/></g><path d="M6.2 18.7c1.7-2.7 3.4 2.7 5.1 0"/>'), add: function () { FM.startDraw && FM.startDraw('freehand'); } },
    /* …and Vector stops being a pencil too, which is not scope creep but the other half of the same
       change: its old mark was ALSO a pencil silhouette (with two anchor dots), so giving Freehand the
       pencil would have left two pencils side by side in one list. That is the fault the Elements cube
       note records — "at 22px the two were nearly the same mark and neither told you what it opened".
       A curve between two anchor squares is what vector drawing IS, and it shares nothing with a pencil
       at any size. */
    /* …and the same three judges on the vector mark (queue 163). Two construction faults and one that
       is really about this app:
         · the curve entered the lower anchor at its CORNER and ate the counter, so that anchor rendered
           as a "G"; and the two anchors did not match each other in size or weight
         · at 24px a 4px square with a 1px counter fills in and reads as dirt
         · and: in a VIDEO editor, a curve between two square nodes is the standard easing / keyframe
           graph icon. The first-time-user judge's first guess was "speed curve", not "drawing tool".
       So: 5.2px anchors that survive, the curve BUTT-CAPPED so it stops flat at each anchor's edge
       instead of fusing into it with a fillet, and a control handle with a solid knob. The handle is the
       part that says pen tool rather than graph — an easing curve never has one hanging off it. The knob
       is solid because as a 1px ring its counter half-closed at 24px into a grey blob beside two crisp
       square counters. */
    { label: 'Custom shape', icon: ico('<path d="M5 16.6c0-5.6 8-3.2 8-8.8" stroke-linecap="butt"/><rect x="2.4" y="16.6" width="5.2" height="5.2" rx=".9"/><rect x="10.4" y="2.6" width="5.2" height="5.2" rx=".9"/><path d="M15.6 5.2h3.4" stroke-linecap="butt"/><circle cx="20.5" cy="5.2" r="1.5" fill="currentColor" stroke="none"/>'), add: function () { FM.startDraw && FM.startDraw('vector'); } },
  ];
  // TOP-ROW TABS — each opens a sub-section of choices (you pick, then it adds).
  var TABS = [
    /* ELEMENTS is the FIRST tab now (Ezra: "move the elements section to the far left so shapes isnt
     * the first thing that gets opened anymore") and it absorbed the old top row. Text, Captions,
     * Freehand Drawing and Vector Drawing used to sit in a separate always-visible rail above the
     * tabs; they are MOVED here, not copied — the rail is gone, so there is exactly one place to find
     * each of them and the panel got a whole row of its height back.
     * They lead the list because they are the things you reach for most, and because with Elements
     * opening by default they are the first thing on screen when the Add menu appears — one tap, same
     * as the rail gave, without the rail. */
    /* The icon is a CUBE — a building block (QUEUE 42). It was a triangle + a circle, which is the
     * same sentence the Shape tab's square + circle says, one tab to the right: at 22px the two were
     * nearly the same mark and neither told you what it opened. This tab holds Text, Captions,
     * Freehand / Vector Drawing, Camera, Null, Adjustment, Empty group and your saved elements — the
     * common thread is "a piece you assemble a scene from", including the rig pieces that render
     * nothing, and a block says that without promising a picture. Chosen over a puzzle piece (its
     * notches turn to mud at 22px — rendered and looked at, at 1x), a layer stack (that word already
     * means the Layers panel), a 2x2-plus grid (already the Custom elements card INSIDE this tab) and
     * a dashed frame (already the Null / Empty group language). Three straight strokes meeting in the
     * middle survive 1x rendering, and no neighbour in the row shares the silhouette. */
    { key: 'object', label: 'Elements', icon: icoMulti(
      /* A gradient, not a flat hue (Ezra: "give it a gradient that looks nice and smooth and subtle").
         Two stops only and both inside the same violet family — a wide gradient on a 22px line reads as
         a colour ERROR rather than as depth. Lit at the top-left corner, which is where the cube's own
         top face is, so the shading agrees with the geometry. The id is namespaced because several of
         these icons live in the same document and a duplicate gradient id silently steals the fill. */
      '<defs><linearGradient id="fm-ic-el" x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="#C9B8FF"/><stop offset="1" stop-color="#7C5CE0"/></linearGradient></defs>'
      + '<path d="M12 2.6l8.2 4.7v9.4L12 21.4l-8.2-4.7V7.3z" stroke="url(#fm-ic-el)"/>'
      + '<path d="M3.8 7.3L12 12l8.2-4.7M12 12v9.4" stroke="url(#fm-ic-el)"/>'), options: function () {
      var base = INSTANT.concat([
        { label: 'Camera', icon: ico('<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>'), add: function () { FM.addCameraLayer && FM.addCameraLayer(); } },
        /* "CONTROLLER", not "Null" (queue 363). Ezra: "If you can think of another name for null that
           still makes sense and describes what it is then change the name of it to that."
           Null is [another app]'s word and it names what the thing is NOT. What it IS: an invisible layer
           that renders nothing and exists to be parented to — you animate it and everything attached
           follows. "Controller" says what you use it for, is a real word, and collides with nothing.
           "Anchor" and "Pivot" were both rejected on purpose: every layer already has an ANCHOR POINT
           control, so an Anchor layer would collide with an existing, different, visible concept — worse
           than a vague name. "Empty" ([another app]'s word) repeats Null's mistake of naming an absence.
           `layer.type` stays 'null', so every saved project keeps working — this is a string change. */
        /* ⚠️ THESE TWO SAY WHAT THEY ARE FOR NOW — queue 596. Ezra: *"What do the controllers and
           adjustments even do? What is their function?"* **He was asking about two of his own layer
           types, which means the app was not saying.** Every EFFECT in the app carries a `desc`; these
           carried a name and an icon and nothing else.
           ⚠️ **THE EXPLANATION IS A TOAST ON ADD, NOT A TOOLTIP.** A `title` is invisible on a phone,
           which is where he works — it would have been a fix that looked done and helped him not at all.
           The toast lands at the moment of confusion, which is the #572 lesson: the app knowing something
           and only saying it somewhere he is not looking is the same fault as not knowing it.
           ⚠️ **Kept to one sentence each, naming the USE rather than the concept.** "A null object with no
           spatial extent" is accurate and would tell him nothing. */
        /* ⚠️ CORNER TICKS + CROSSHAIR, NOT A DASHED BOX — queue 867. Ezra: *"The controller and New group
           options are both very similar looking while also both looking kind of shit"*. They were BOTH a
           dashed rectangle with a cross in it, which is why they read as the same kind of thing — and
           `js/addmenu.js` already warned at ~520 that dashes carry two meanings in this app. They now carry
           one: the invisible thing. This is the standard null-object mark in every motion app, and it reads
           at 24px far better than a dashed box, whose dashes blur into a solid rim at that size.
           🔒 THE RED IS UNTOUCHED AND MUST STAY — "Null being red is good" is his, from queue 416. */
        { label: 'Controller', icon: ico('<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M12 9.5v5M9.5 12h5"/>'),
          desc: 'An invisible handle. Parent layers to it, then move it to move them all together.',
          add: function () { FM.addNullLayer && FM.addNullLayer(); } },
        { label: 'Adjustment', icon: ico('<circle cx="12" cy="12" r="8"/><path d="M4 12h16"/>'),
          desc: 'Applies its effects to everything BELOW it, so one grade can cover the whole video.',
          add: function () { FM.addAdjustmentLayer && FM.addAdjustmentLayer(); } },
        // An EMPTY group: grouping used to require selecting two layers first, so there was no way to
        // make the container and then fill it. Drag layers onto it, or parent them to it.
        // "New group", not "Empty group" (queue 412) — his words: "Rename empty group to new group".
        /* ⚠️ SOLID, AND A CONTAINER RATHER THAN A BOX — queue 867, the other half. The dashes come OFF here
           so "dashed" means Controller and nothing else, and the shape is a folder holding a plus: a group
           is a thing you put layers INTO, which a plain rectangle does not say. */
        { label: 'New group', icon: ico('<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h7A1.5 1.5 0 0 1 19 10v7.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 17.5z"/><path d="M11 12.5h4M13 10.5v4"/>'), add: function () { FM.addEmptyGroup && FM.addEmptyGroup(); } },
      ]);
      // "Save selection as element…" is gone from here — it acts on a SELECTION, and this menu only
      // ever appears when nothing is selected, so the one state it needed was the one state it could
      // never be in. It still lives on the layer ⋯ menu, where a selection exists.
      //
      // The user's saved elements USED to be pushed onto this same list, so three structural layer
      // types and every element you had ever saved sat loose in one flat grid (Ezra: "make sure all
      // the elements are grouped together and not siting loose in the same menu that holds camera and
      // all that"). They live behind one button, which opens a real browser with its own search.
      var saved = (FM.elements ? FM.elements.list() : []) || [];
      base.push({
        /* Just the name (queue 281). Ezra: "get rid of the number from the custom elements section that
           says how many elements you have." It read "Custom elements (3)" and the count told you
           nothing you could not see the moment you opened it. */
        label: 'Custom elements',
        /* Four marks, four colours (queue 271). A CSS gradient cannot paint a stroke, so the icon
           carries its own paint servers — the same reason #267 and #270 needed them. Each square gets
           a hue from well apart on the wheel and the plus stays neutral, so it reads as "many things"
           rather than as a fifth colour competing with them. */
        icon: icoMulti(
          '<defs>'
          + '<linearGradient id="fm-ic-ce1" x1="3" y1="3" x2="10" y2="10" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#7FD4FF"/><stop offset="1" stop-color="#4F9BFF"/></linearGradient>'
          + '<linearGradient id="fm-ic-ce2" x1="14" y1="3" x2="21" y2="10" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFC86B"/><stop offset="1" stop-color="#FF8A3D"/></linearGradient>'
          + '<linearGradient id="fm-ic-ce3" x1="3" y1="14" x2="10" y2="21" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#9BE88A"/><stop offset="1" stop-color="#49C97E"/></linearGradient>'
          + '<linearGradient id="fm-ic-ce4" x1="14" y1="14" x2="21" y2="21" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#F5A8E4"/><stop offset="1" stop-color="#C86BFF"/></linearGradient>'
          + '</defs>'
          + '<rect x="3" y="3" width="7" height="7" rx="1.5" stroke="url(#fm-ic-ce1)"/>'
          + '<rect x="14" y="3" width="7" height="7" rx="1.5" stroke="url(#fm-ic-ce2)"/>'
          + '<rect x="3" y="14" width="7" height="7" rx="1.5" stroke="url(#fm-ic-ce3)"/>'
          + '<path d="M17.5 14v7M14 17.5h7" stroke="url(#fm-ic-ce4)"/>'),
        add: function () {
          if (FM.elementsBrowser) FM.elementsBrowser.open();
          else if (FM.toast) FM.toast('Elements browser unavailable');
        },
      });
      return base;
    } },
    { key: 'shape', label: 'Shape', icon: icoMulti(
      /* "with the shapes one, you can make the circle shape and the square two different colours."
         Blue square, teal circle — adjacent on the wheel so the pair still reads as one icon rather
         than two stickers, but far enough apart to be obviously two colours at 22px. */
      '<defs>'
      + '<linearGradient id="fm-ic-sq" x1="4" y1="4" x2="13" y2="13" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="#A5CDFF"/><stop offset="1" stop-color="#3B82F6"/></linearGradient>'
      + '<linearGradient id="fm-ic-ci" x1="11" y1="11" x2="21" y2="21" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="#7FF0DE"/><stop offset="1" stop-color="#12A594"/></linearGradient>'
      + '</defs>'
      + '<rect x="4" y="4" width="9" height="9" rx="1.5" stroke="url(#fm-ic-sq)"/>'
      + '<circle cx="16" cy="16" r="5" stroke="url(#fm-ic-ci)"/>'), options: [
      // The pair Ezra asked for, first and side by side: the same square, sharp corners vs Apple's.
      // Both spawn a TRUE square (aspect forced 1:1) so the only difference you see is the corner.
      { label: 'Square', icon: ico('<rect x="5" y="5" width="14" height="14" rx="1.5"/>'), add: shp('rect', { name: 'Square', aspect: [1, 1] }) },
      { label: 'Squircle', icon: icoPoly('squircle', true), add: shp('squircle', { name: 'Squircle', aspect: [1, 1] }) },
      { label: 'Rectangle', icon: ico('<rect x="4" y="6" width="16" height="12" rx="1.5"/>'), add: shp('rect') },
      // A CIRCLE, because that is what tapping it gives you — ellipse has no SHAPE_ASPECT entry, so it
      // spawns 1:1. The oval icon was promising a shape the button never made (Ezra).
      { label: 'Ellipse', icon: ico('<circle cx="12" cy="12" r="8"/>'), add: shp('ellipse') },
      { label: 'Triangle', icon: ico('<path d="M12 4l8 16H4z"/>'), add: shp('triangle') },
      { label: 'Star', icon: ico('<path d="M12 3l2.5 6 6.5.5-5 4.2 1.6 6.3L12 17l-5.6 3 1.6-6.3-5-4.2 6.5-.5z"/>'), add: shp('star') },
      /* DRAWN FROM THE HEART ITSELF, AS AN OUTLINE (queue 929). Ezra: "the heart, um, in its little icon
         picture, like before you add it ... doesn't look the same as when you actually add it". This tile
         used to be a typed-in path, recorded once from S.heart, with a note to "regenerate this the same
         way if S.heart moves again". S.heart moved (its lower-flank handles were tilted) and the tile did
         not: it kept the older vertical handles, which S-bend on each lower side. A note was the only
         thing holding the two together. Now the path is polyD's walk of FM.SHAPE_POLYS.heart through
         FM.pointCtrl, the same curve the canvas draws, so it cannot drift again. A getter, like the library
         tiles below, so it reads the geometry when the menu is drawn. Outline, not filled: decided 11 Oct
         ("keep today's heart, with an outline menu picture"). Wrapped in ico() rather than icoPoly's own
         outline so it keeps exactly the stroke it had and its neighbours have: ico() puts the stroke on the
         <svg>, which the PC rule in styles.css (.addmenu-card--ico .addmenu-ic svg) thickens to 2.05; a
         stroke-width on the <path> would hold it at 1.8 there. */
      { label: 'Heart', get icon() { return ico('<path d="' + polyD('heart') + '"/>'); }, add: shp('heart') },
      { label: 'Hexagon', icon: ico('<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/>'), add: shp('polygon', { name: 'Hexagon', extra: { sides: 6 } }) },
      { label: 'Pentagon', icon: ico('<path d="M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z"/>'), add: shp('polygon', { name: 'Pentagon', extra: { sides: 5 } }) },
      { label: 'Diamond', icon: ico('<path d="M12 3l8 9-8 9-8-9z"/>'), add: shp('polygon', { name: 'Diamond', extra: { sides: 4 } }) },
      { label: 'Plus', icon: ico('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'), add: shp('plus') },
      { label: 'Pie', icon: ico('<path d="M12 12V3a9 9 0 1 1-9 9 9 9 0 0 1 2.6-6.4z"/>'), add: shp('pie') },
      { label: 'Semicircle', icon: ico('<path d="M3 16a9 9 0 0 1 18 0z"/>'), add: shp('semicircle') },
      { label: 'Arc', icon: ico('<path d="M18.5 17.5A8.5 8.5 0 1 0 5 16"/>'), add: shp('arc') },
      { label: 'Ring', icon: ico('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>'), add: shp('ring') },
      { label: 'Arrow', icon: ico('<path d="M3 10h9V6l8 6-8 6v-4H3z"/>'), add: shp('arrow') },
      { label: 'Chevron', icon: ico('<path d="M4 4h7l8 8-8 8H4l7-8z"/>'), add: shp('chevron') },
      { label: 'Trapezoid', icon: ico('<path d="M7.5 5h9L21 19H3z"/>'), add: shp('trapezoid') },
      { label: 'Parallelogram', icon: ico('<path d="M8 5h13l-5 14H3z"/>'), add: shp('parallelogram') },
      { label: 'Line', icon: ico('<path d="M4 12h16"/>'), add: shp('line') },
      { label: 'Polygon', icon: ico('<path d="M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z"/><circle cx="12" cy="12" r="1.6"/>'), add: shp('polygon') },
    ].concat(LIB_SHAPES.map(function (s) {
      /* A GETTER, or #159 never reaches the menu (queue 962). This array is built when addmenu.js loads, and index.html loads
         addmenu.js BEFORE app.js — which is where FM.SHAPE_ASPECT is defined — so icoPoly read undefined, fell back to [1, 1],
         and every shape icon was drawn in a SQUARE from the day #159 shipped: the Eye tile measured "M3.99 12.00 … 12.00 5.79",
         an 18x18 box, against the 18x10.8 its own aspect gives (Key was 2.06x too tall, Banner 0.44x too thin). The probe that
         checked #159 (tests/_shapedrift.html) re-implements icoPoly instead of reading the menu, so it never saw this.
         card() reads item.icon at render time, long after app.js has run. */
      return { label: s[1], get icon() { return icoPoly(s[0]); }, add: shp(s[0], { name: s[1] }) };
    })) },
    { key: 'media', label: 'Media', icon: icoMulti(
      /* A little PICTURE, filled, rather than an outline sketch. Ezra: "I want the whole bottom line,
         rn it looks tacky, maybe try also filling in the green hills solid green and make the
         background solid blue". Two things came out of that, both deliberate:
         · THE WHOLE BOTTOM IS GREEN, corner curves included. The frame is drawn as a path that STOPS
           at y=17 on both sides, and the green ground path carries both bottom corner arcs — with a
           rect, or with a straight green line between the corners, the last few pixels at each end
           stayed blue, which is the "tacky" part: a ground line that does not reach the ground.
         · SOLID FILLS. At 22px an outline sun over an empty background reads as three unrelated marks;
           filled, it reads as a photo in one glance, which is the whole job of this icon. Compared
           against the outline version and a hills-only version at 3x before choosing. */
      '<defs>'
      + '<linearGradient id="fm-ic-sky" x1="12" y1="5" x2="12" y2="19" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="#3E8CC4"/><stop offset="1" stop-color="#22557E"/></linearGradient>'
      + '<linearGradient id="fm-ic-hill" x1="12" y1="14" x2="12" y2="19" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="#7BEBA6"/><stop offset="1" stop-color="#2FB765"/></linearGradient>'
      + '</defs>'
      + '<path d="M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" fill="url(#fm-ic-sky)" stroke="none"/>'
      + '<circle cx="8.4" cy="10.2" r="2.1" fill="#FBBF24" stroke="none"/>'
      + /* Peaks brought DOWN ~2px — Ezra: "the green goes up slightly to high". They were topping out at
         y=12.6 in a 5..19 frame, i.e. level with the sun, which made the hills fight the sky for the
         picture instead of sitting under it. Highest point is y=14.8 now, comfortably below the sun at
         10.2, and the silhouette is traced explicitly and closed through both bottom corner arcs so the
         ground still reaches the ground. */
      '<path d="M3 17L3 18.6L8.6 14.8L12.4 17.2L15.4 15.6L21 18.6L21 17A2 2 0 0 1 19 19L5 19A2 2 0 0 1 3 17Z" fill="url(#fm-ic-hill)" stroke="none"/>'
      /* the hills as one line, for the look, which draws this picture in lines (add.css): it ends inside the frame. The filled shape above
         runs down the frame's sides and round its corners, and drawn as a line it stood out at both (his picture, 23 Dec 2026) */
      + '<path class="am-hills" d="M4 17.7L8.6 14.8L12.4 17.2L15.4 15.6L20 18" fill="none" stroke="none"/>'
      + '<path d="M3 17V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10" stroke="#7CC9EA"/>'
      + '<path d="M3 17a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2" stroke="#4ADE80"/>'), options: function () {
      var base = [
        // No trailing "…" (queue 197). Ezra: "on both the import buttons in the media and audio menus on
        // mobile it has three dots on the text for those two buttons, get rid of that." The ellipsis is
        // the desktop convention for "this opens a picker", and on a phone every tile opens something,
        // so it says nothing and just reads as a truncated word.
        /* A WHITE GRADIENT ICON ON A GREY PLATE (queue 270). "keep it all looking the same. I just
           want the actual icon for the import button to be more white colour with a gradient instead
           of grey how it is right now."
           Only the ICON changes — the plate keeps the plain grey that #210 made a system ("Import and
           Import audio are both grey on purpose", the neutral everyday action beside the things that
           MAKE something). That grey is `--am-tint`, and `.addmenu-card > .addmenu-ic` paints the icon
           from it, which is why the arrow was grey too: ico() strokes with currentColor.
           So the icon gets its own paint server, exactly as Sound effects does — a CSS colour cannot
           override one, which is the whole reason #267 took two attempts. Namespaced id: a duplicate
           silently steals the paint from whichever element asked for it second. */
        /* "IMPORT MEDIA", NOT "IMPORT" (queue 960). His words: "rename the import media button to import media because
           right now it's just called import just so then it feels a bit more thought out and less slack". The PC empty
           canvas already said "click Import media" (index.html) about a button called "Import"; now they agree.
           BY_LABEL below is keyed by this exact text. The icon is importIcon() above — shared with Import audio. */
        { label: 'Import media', icon: importIcon('fm-ic-imp'), add: fileImport },
        /* NO SAMPLE CLIP BUTTON (#1349). His words: "get rid of the sample clip button and just make it so that the import media and
           ask and edit buttons are just next to each other. Nice and simple, nice and clean." So the tab's own buttons are these two,
           in both looks and on both screens. FM.addSampleClip (js/sample.js) stays: the tests use it, and so does the timeline's
           right-click menu. */
        /* ASK & EDIT (#1243 F2; it was "Assistant", queue 856). His words, 8 Nov: "we don't really need the AI scene button,
           because we have the AI assistant button, which the AI assistant button should be able to do everything… think of a
           better name for it to describe what it actually does, because it's basically going to be able to do anything you
           want it to do." So AI Scene (the Director's door, queue 543's sparkle pair) is gone and this one tile does both: talk
           to it to change what is there, or ask it for a whole new video and it runs the scene builder in the chat
           (js/ai-chat.js build_scene). The name is the plan's RECOMMENDED one (1243-D F2, 1243-R): it says how you use it and
           what it does, and fits the 78 px tile. It takes AI Scene's yellow with it (BY_LABEL below).
           The speech bubble stays: it is what it is, and no box in its silhouette keeps it easy to find among rectangles. */
        { label: 'Ask & edit', icon: ico(
          '<path d="M20.2 11.3c0 3.5-3.4 6.3-7.6 6.3-.9 0-1.8-.13-2.6-.37L5.3 18.8l1.2-3.1A5.9 5.9 0 0 1 5 11.3C5 7.8 8.4 5 12.6 5s7.6 2.8 7.6 6.3Z"/>'
          + '<path d="M9.7 11.3h.01M12.6 11.3h.01M15.5 11.3h.01" stroke-linecap="round" stroke-width="2.2"/>'),
          add: function () { FM.aiChat && FM.aiChat.show(); } },
      ];
      // …then everything you've imported before, newest first. One tap re-adds it — no picker, no
      // trip through the Photos app. (A browser can't read the camera roll; this is the closest
      // thing that actually works, and after the first import it behaves the same.)
      libEntries(false).forEach(function (o) { base.push(o); });   // songs are filed under Audio, not here
      return base;
    } },
    { key: 'audio', label: 'Audio', icon: icoMulti(
      /* Same restraint as the cube: two stops, one family, lit from the top-right where the note's
         beam is highest, so the lighter end is the part that sits up. */
      '<defs><linearGradient id="fm-ic-au" x1="20" y1="4" x2="6" y2="20" gradientUnits="userSpaceOnUse">'
      + '<stop offset="0" stop-color="#FBC2E7"/><stop offset="1" stop-color="#E8438F"/></linearGradient></defs>'
      + '<path d="M9 18V6l10-2v12" stroke="url(#fm-ic-au)"/>'
      + '<circle cx="6.5" cy="18" r="2.5" stroke="url(#fm-ic-au)"/>'
      + '<circle cx="16.5" cy="16" r="2.5" stroke="url(#fm-ic-au)"/>'), options: function () {
      // Songs you've already imported live HERE, newest first, one tap to drop another copy on the
      // timeline — exactly how the Media tab has always treated clips and photos (Ezra: "when you add
      // a song like adding media it stays in the audios section"). They used to land in Media, mixed
      // in among the video thumbnails with no artwork to tell them apart.
      return [
        // The same white-gradient arrow as Import media, under its own id (queue 960 — "make them both have like the shiny look")
        { label: 'Import audio', icon: importIcon('fm-ic-impau'), add: audioImport },
        /* Record voice… sits BESIDE Import rather than replacing it, and second rather than first:
           importing is still the commoner move, and the tile you have always tapped should not
           change position under your finger.
           The mark is a MICROPHONE in the Audio tab's own pink ramp (#FBC2E7 → #E8438F, lit from the
           top-right exactly like fm-ic-au above), so the new entry reads as belonging to this tab
           rather than as a stray. The gradient id is namespaced — a duplicate id silently steals the
           fill from whichever element asked for it second. */
        /* Sound effects (queue 196). Sits after Import and before Record voice: importing a track is
           still the commonest move, and the tile you have always tapped must not shift under your
           finger. The mark is a speaker throwing two arcs, in the Audio tab's own pink ramp so it reads
           as belonging here — and the gradient id is namespaced, because a duplicate id silently steals
           the fill from whichever element asked for it second. */
        { label: 'Sound effects', icon: icoMulti(
          /* WHITE, WITH A GRADIENT (queue 267). "The sound effects icon needs to be the white
             gradient, it still is red." It stayed red because the fix for the card set
             `.addmenu-card--rainbow > .addmenu-ic { color: #ffffff }` — and these strokes are painted
             with `url(#fm-ic-sfx)`, an explicit paint server, so `color` never reached them. A CSS
             colour cannot override an SVG gradient reference; the gradient itself has to change.
             White at falling opacity rather than white into grey, which is the same language as the
             ring around this card and answers the same words he used for it: "not solid white, give it
             some gradient". */
          '<defs><linearGradient id="fm-ic-sfx" x1="20" y1="4" x2="6" y2="20" gradientUnits="userSpaceOnUse">'
          + '<stop offset="0" stop-color="#ffffff" stop-opacity="1"/><stop offset="1" stop-color="#ffffff" stop-opacity=".62"/></linearGradient></defs>'
          + '<path d="M4 9.5h3.2L12 5.4v13.2L7.2 14.5H4z" stroke="url(#fm-ic-sfx)" stroke-linejoin="round"/>'
          + '<path d="M15.4 9.2a4 4 0 0 1 0 5.6" stroke="url(#fm-ic-sfx)" stroke-linecap="round"/>'
          + '<path d="M18.1 6.6a7.7 7.7 0 0 1 0 10.8" stroke="url(#fm-ic-sfx)" stroke-linecap="round"/>'),
          add: function () { if (FM.sfx) FM.sfx.open(); else if (FM.toast) FM.toast('Sound effects aren’t available'); } },
        { label: 'Record voice…', icon: icoMulti(
          '<defs><linearGradient id="fm-ic-mic" x1="20" y1="4" x2="6" y2="20" gradientUnits="userSpaceOnUse">'
          + '<stop offset="0" stop-color="#FBC2E7"/><stop offset="1" stop-color="#E8438F"/></linearGradient></defs>'
          + '<rect x="9" y="2.6" width="6" height="11" rx="3" stroke="url(#fm-ic-mic)"/>'
          + '<path d="M5.8 11.2v.6a6.2 6.2 0 0 0 12.4 0v-.6" stroke="url(#fm-ic-mic)"/>'
          + '<path d="M12 18v3.2M8.6 21.2h6.8" stroke="url(#fm-ic-mic)"/>'),
          add: function () { if (FM.voiceRec) FM.voiceRec.open(); else if (FM.toast) FM.toast('Voice recording isn’t available'); } },
      ].concat(libEntries(true));
    } },
    // "Elements" (was "Object / Element" — Ezra). Elements are now a first-class thing with their own
    // section on Home, so the tab is named after them rather than after the odds and ends beside them.
    { key: 'template', label: 'Template', icon: ico(
      /* HIS PICK, AND THE SAME DRAWING EVERYWHERE (#1255, 24 Nov). On the Templates icon: "I just want them to be consistent"; then,
         shown every Template redesign again: "Yeah, I picked the recommended one. Just go with the recommended one." That is option 1,
         STACKED CARDS: a card behind, a card in front with a play triangle. It is FM.ICON.template (js/drawn-x.js), the table Home's
         Templates tab, its empty tab and its cards with no picture draw from too, so the three cannot drift apart again (the
         '1255 icons · one drawing per thing' test compares them). One colour, the tab's own, as every tab but Media is.
         The card behind is an OPEN path that traces only what the card in front does not cover, so nothing is filled and the icon is
         right on any background: the mistake queue 546's test still guards.
         History, for whoever is asked to change it again: a frame with a crossbar (queues 267, 375); then the STAMP, a dashed master
         with a solid copy in three gradients, which he chose from five drawn options on 24 Aug (queues 432, 510, 546) after three
         he rejected, and which this replaces. Every time, he chose from a PICTURE at the real size, never from a description. */
      (FM.ICON && FM.ICON.template) || ''), options: function () {
      var out = (FM.templates ? FM.templates.list() : []).map(function (t) {
        /* THE TEMPLATE'S OWN PICTURE, not the same little glyph nine times (queue 268, and the last
           open clause of #210 — "it shouldn't even colour it should show the hero image of whatever
           the template is (still keeping the text)"). His words here: "I want an actual visual
           representation of what's in the template kind of like how each project and template in the
           home menu you actually has a picture to it."
           Nothing had to be built: FM.templates.save already stores an inline `thumb` on the index
           entry — the project's own card image, captured at save time — which is exactly the picture
           the home screen shows. The tiles simply were not asking for it. The glyph stays as the
           fallback for a template saved before thumbs existed, or one whose capture failed. */
        /* templateId: WHICH template, a read-only fact for Simple's Clips › Extras (queue 980), which inserts it its own way; Full's tap
           is the add below, unchanged */
        return { label: t.name, thumb: t.thumb || null, templateId: t.id,
          // the SAME shape queue 375 replaced on the tab — it lives here too, as the fallback for a
          // template saved before thumbs existed, and changing only one of the two would have left [the reference app]'s
          // glyph on screen while the entry claimed it was gone.
          // #1255: so it is the tab's drawing now, his Stacked cards (FM.ICON.template), for any template with no picture (also a
          // capture that failed, or an imported file whose picture was refused). It was still the old frame with a crossbar, a third
          // Templates icon beside the tab's and Home's ("I just want them to be consistent").
          icon: ico((FM.ICON && FM.ICON.template) || ''),
          add: async function () { const ok = await FM.templates.insertInto(t.id); if (FM.toast) FM.toast(ok === false ? 'Template data missing. Re-save it from a project' : 'Inserted \u201c' + t.name + '\u201d'); } };   // await the result \u2014 insertInto returns false when the IDB pack was evicted; the toast used to lie
      });
      /* AN EMPTY PANEL THAT EXPLAINS ITSELF, NOT A BUTTON THAT POPS A TOAST (queue 651). Ezra, with a
         screenshot of this exact panel: "also log to explain how templates work in here if u have no
         templates instead of making u press the button and have a pop up explain it".
         What was here was one dashed card reading "No templates yet" whose only job was to fire a toast
         — so the explanation existed but you had to guess that tapping a disabled-looking tile was how
         to reach it, and it vanished after four seconds. THE HOME SCREEN ALREADY SOLVED THIS (js/home.js
         emptyState, "Tap + to save a project as one…"); this panel simply never got the same treatment,
         which is what the entry says. Same shape, more words, because this is the surface where you
         would be asking WHAT a template is rather than where they went. */
      if (!out.length) out.push({ emptyPanel: {
        /* #1255: the Stacked cards, drawn, as Home's empty Templates tab draws them (was a typed mark) */
        icon: 'template',
        title: 'No templates yet',
        lines: [] } });
      return out;
    } },
  ];

  var _startTab = null;   // set by openTab() so a keyboard shortcut can jump straight to a tab
  var _ownTab = null, _ownPage = {};   // a menu drawn with opts.tabs (Simple's Clips › Extras): its own open tab and pages, never Full's

  /* ---- #1255 A2r: THE PHONE SHEET UNDER THE NEW LOOK SHOWS LABELLED GROUPS, NOT PAGES ------------------------------------------
   * 1255-PICKS.md 3.4, FINAL: "Phone A2r on every tab"; his words "the whole a2r row is good" (21 Nov) and "My pick A2R dark. Yeah,
   * that looks good as heck." (24 Nov). The boards (add/A2r, A2ra, A2rm, A2rt; A2r2 with Templates icon 1) lay a tab out as groups
   * one under another, each with a small label over a row of tiles, where today's sheet pages its tiles sideways with dots.
   * Each group is [its label, the labels of the tab's own buttons it holds], or A2R_LIB for the tab's library (his imports, his
   * templates), which is counted beside its label. A button this table does not name still shows, in the last group of buttons,
   * so a tile added later can never drop out of the menu (rule 1, keep every function). Shape is not here: its board (A2rs) keeps
   * its tiles paged under one label (Basic shapes, and the page it is on), which drawBody adds over today's pages. Only Full's own
   * sheet (never a menu drawn with its own opts.tabs), only under the look, and only on the phone sheet; with the look off nothing
   * below is reached. #1273 (row 143, "PC A2r, detached ... drawn for Elements, the other tabs use the same layout"): and Full's
   * own PC panel, the inspector with nothing selected, the same groups in the desk panel's layout (add.css, its PC block).
   * An EMPTY library group says the one state line None yet (rule 14: a state, never a how-to; his answers of 1 Dec). Your audio
   * was the board's dashed box drawn as the Import audio button, so the sheet showed that button twice, one under the other; his
   * words of 2 Dec on what the boards leave behind (#1273: "don't just remove that button and leave a blank area, actually be
   * thoughtful") put None yet there too, as Your media and Your templates say it.
   * A group's third entry holds what its board draws besides the tiles (#1273, each checked against its board):
   *   wave   the tile that carries A2ra's waveform at its right, 21 bars in the board's heights and colours (A2R_WAVE);
   *   kinds  each picture in the library carries A2rm's badge at its top left: a photo, or a play mark for a clip;
   *   help   names the feature's lesson (tutorials/): a "?" at the end of the group's label shows that lesson HERE, in the sheet,
   *          with a back button, as the camera's "?" shows its lesson in the panel (js/inspector.js camHelp); own is the line it
   *          opens on at once (and keeps if the lesson cannot load), the board's own sentence. */
  var A2R_LIB = '*';
  var A2R = {
    object: [['Write & draw', ['Text', 'Captions', 'Sketching']], ['Shape & group', ['Custom shape', 'New group', 'Custom elements']], ['Scene', ['Camera', 'Controller', 'Adjustment']]],
    media: [['', ['Import media', 'Ask & edit']], ['Your media', A2R_LIB, { kinds: true }]],   // #1349: the two side by side (add.css)
    audio: [['From you', ['Import audio', 'Record voice…']], ['Library', ['Sound effects'], { wave: 'Sound effects' }], ['Your audio', A2R_LIB]],
    template: [['Your templates', A2R_LIB, { help: '18-templates.md', title: 'How templates work', own: 'Templates are ready-made projects. Tap one to add it, then swap in your own clips and text.' }]],
  };
  /* A2ra's waveform on Sound effects (.a2 .wave in add/A2ra-{dark,light}-phone, the same in both): its 21 bars left to right, each
     [height in px, colour]. Built with createElement; every number and colour is this table's own. */
  var A2R_WAVE = [[10, '#7fd4ff'], [18, '#86b8ff'], [30, '#b29bff'], [22, '#e39bff'], [40, '#f08fdc'], [52, '#ff8a9c'], [36, '#ffad7a'],
    [46, '#ffc266'], [60, '#f3ec52'], [44, '#9be88a'], [30, '#62e0c2'], [54, '#7fd4ff'], [38, '#86b8ff'], [26, '#b29bff'], [48, '#e39bff'],
    [34, '#f08fdc'], [20, '#ff8a9c'], [30, '#ffad7a'], [16, '#ffc266'], [24, '#f3ec52'], [12, '#9be88a']];
  function a2rWave() {
    var w = document.createElement('span'); w.className = 'am-wave'; w.setAttribute('aria-hidden', 'true');
    A2R_WAVE.forEach(function (b) { var i = document.createElement('i'); i.style.height = b[0] + 'px'; i.style.background = b[1]; w.appendChild(i); });
    return w;
  }
  /* A2rm's small marks, the board's own drawings (trusted literals through ico(), as every tile's drawing): a picture's kind at its
     top left (.mi .kind), a photo, or a play mark for a clip. (The board's chevron stood at the end of Import media's row across the
     sheet; that row became half of one, beside Ask & edit, and the chevron went with it: #1349) */
  var A2R_KIND = {
    photo: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.6"/><path d="M3.6 17.2l5-4.4 3.4 2.9 3.1-2.6 5.3 4.4"/>',
    play: '<path d="M8 5.5v13l10-6.5z"/>',
  };
  function a2rMark(cls, inner) {
    var s = document.createElement('span'); s.className = cls; s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ico(inner);   // a constant above, never anyone's input
    return s;
  }
  function a2rLib(o) { return !!(o && (o.mid || o.templateId)); }
  /* #1273 (3 Dec, the design review, with his real files in the pictures): an import's name without its file extension ("bay.jpg"
     reads "bay", "IMG_1234.JPG" reads "IMG_1234"), by the rule a layer is named after its file (js/app.js addMediaLayer: the last
     dot and what follows). Nothing else about the name changes: its title is still the whole name, a long one still ends as the
     label's ellipsis ends it, and a name that is only an extension keeps it. */
  function a2rName(s) { s = String(s == null ? '' : s); return s.replace(/\.[^.]+$/, '') || s; }
  /* #1273: the picture a library tile asks for, its tile's longer side times the screen's pixel ratio (about 390 px across on a 3x
     phone): FM.mediaLib.getThumb makes it at that size over today's 200, capped at 400. Read once the tile is on the page, off the
     box its picture is drawn in (the drawing that stands in for it until it arrives), as laid out: the sheet is still swinging
     open then, and its transform made the box's rectangle bigger (measured: a 113 px tile on a 3x screen got the 400 px cap, not
     its 340). */
  function a2rThumbPx(b) {
    var ic = b.querySelector(':scope > .addmenu-ic') || b, cs = getComputedStyle(ic);
    var w = parseFloat(cs.width) || ic.offsetWidth || 0, h = parseFloat(cs.height) || ic.offsetHeight || 0;
    return Math.round(Math.max(w, h) * (window.devicePixelRatio || 1));
  }
  /* the lesson page a group's "?" opens, in place of the groups: back, its title, then the lesson (FM.tutorials, createElement and
     textContent only); it opens on its own line at once, and the lesson replaces that line when it arrives */
  function a2rHelpPage(help, back) {
    var page = document.createElement('div'); page.className = 'am-help';
    var row = document.createElement('div'); row.className = 'cs-backrow am-help-row';
    var b = document.createElement('button'); b.type = 'button'; b.className = 'cs-backbtn am-help-back'; b.textContent = '‹';
    b.setAttribute('aria-label', 'Back');
    b.addEventListener('click', back);
    var t = document.createElement('div'); t.className = 'am-help-title'; t.textContent = help.title || '';
    row.appendChild(b); row.appendChild(t); page.appendChild(row);
    var body = document.createElement('div'); body.className = 'cs-helpbody am-help-body';
    var art = document.createElement('div'); art.className = 'cs-lesson am-help-lesson';
    var p = document.createElement('p'); p.className = 'tut-intro am-help-own'; p.textContent = help.own || '';
    art.appendChild(p); body.appendChild(art); page.appendChild(body);
    if (FM.tutorials && FM.tutorials.load && FM.tutorials.render) FM.tutorials.load(help.help).then(function (src) { if (art.isConnected) FM.tutorials.render(src, art); }, function () {});
    return page;
  }
  /* The groups for one tab, each tile made by the menu's own makeCard(o, i) with i its place in the whole tab (its tint follows
     that place, as on a page). Built with textContent: a label is the app's words, a count a number. onHelp(group) opens a "?". */
  function a2rGroups(spec, opts, makeCard, key, onHelp) {
    var groups = spec.map(function (g) { return { label: g[0], lib: g[1] === A2R_LIB, names: g[1] === A2R_LIB ? [] : g[1], extra: g[2] || {}, items: [] }; });
    opts.forEach(function (o, i) {
      var at = -1, k;
      for (k = 0; k < groups.length && at < 0; k++) if (groups[k].lib ? a2rLib(o) : groups[k].names.indexOf(o.label) >= 0) at = k;
      for (k = groups.length - 1; k >= 0 && at < 0; k--) if (!groups[k].lib && !a2rLib(o)) at = k;
      if (at < 0) at = groups.length - 1;
      groups[at].items.push({ o: o, i: i });
    });
    var list = document.createElement('div'); list.className = 'am-groups';
    list.dataset.tab = key || '';   // the tab's own layout, where it has one (Media's pair of buttons, add.css)
    groups.forEach(function (g) {
      var sec = document.createElement('section'); sec.className = 'am-grp' + (g.lib ? ' am-grp--lib' : '');
      if (g.label) {
        var head = document.createElement('div'); head.className = 'am-grp-label';
        var nm = document.createElement('span'); nm.className = 'am-grp-name'; nm.textContent = g.label; head.appendChild(nm);
        if (g.lib) { var n = document.createElement('span'); n.className = 'am-grp-count'; n.textContent = String(g.items.length); head.appendChild(n); }
        if (g.extra.help && onHelp && !g.items.length) {   // only while it holds nothing: the board with templates draws no "?"
          var q = document.createElement('button'); q.type = 'button'; q.className = 'am-help-q'; q.textContent = '?';
          q.setAttribute('aria-label', g.extra.title || 'Help');
          q.addEventListener('click', function (ev) { ev.stopPropagation(); onHelp(g.extra); });
          head.appendChild(q);
        }
        sec.appendChild(head);
      }
      if (g.lib && !g.items.length) {
        /* a state, never a how-to (rule 14): the hint that stood here ("Your imports show up here") went on his answer of 1 Dec */
        var le = document.createElement('div'); le.className = 'am-lib-empty'; le.textContent = 'None yet';
        sec.appendChild(le);
      } else {
        var grid = document.createElement('div'); grid.className = 'am-grp-grid' + (g.lib ? ' am-grp-grid--pics' : '');
        g.items.forEach(function (it) {
          var c = makeCard(it.o, it.i);
          if (g.extra.wave && g.extra.wave === it.o.label) c.appendChild(a2rWave());   // A2ra: Sound effects' waveform
          /* A2rm: a picture's kind, only where the picture is drawn (Demo mode draws none, and shows the kind's own drawing instead) */
          if (g.extra.kinds && it.o.mid && c.classList.contains('addmenu-media') && !c.classList.contains('addmenu-media--demo')) {
            var k = it.o.kind === 'video' ? 'play' : 'photo';
            c.appendChild(a2rMark('am-kind am-kind--' + k, A2R_KIND[k]));
          }
          /* #1273: an import's name without its extension (Demo mode's Photo / Video have none); textContent, as card() writes it */
          if (g.lib && it.o.mid && !c.classList.contains('addmenu-media--demo')) {
            var word = c.querySelector(':scope > .addmenu-lbl');
            if (word) word.textContent = a2rName(it.o.label);
          }
          grid.appendChild(c);
        });
        sec.appendChild(grid);
      }
      list.appendChild(sec);
    });
    return list;
  }

  /* ---- QUEUE 51: the menu reopens on the tab you left it on --------------------------------------
   * Ezra: "whatever i had open last in the add section should re open, like if i add a shape then
   * exit out of editing the shape it should still have the shape section open."
   * GLOBAL and PERSISTED to localStorage under 'fm.addmenu', the same shape as the Studio layout
   * toggle and the export settings: this is a preference about the menu, not a property of one
   * project, and "what I had open last" plainly outlives a reload.
   * If the remembered key no longer names a tab — one renamed or removed in a later version — we
   * fall back to TABS[0] rather than drawing an empty body.
   *
   * THE PAGE INSIDE A TAB IS DELIBERATELY *NOT* PERSISTED, and this is narrower than the version
   * that shipped first. That one wrote the pager index to the same localStorage key, so a reload
   * came back on Shape page 3 of 5 (scrollLeft 728) with nothing on screen to explain why the top
   * of the shape list was missing. Ezra asked for the last SECTION to reopen; which page he had
   * scrolled to inside it is not a preference, it is where his hand happened to be. So the page
   * lives in this closure, which dies with the document: switch tab and come back, or add a layer
   * and let the inspector re-render, and you are on the page you left — reload, and you are on
   * page 1 of the tab you left.
   * The old {tab, page} value is still read without complaint (memGet only ever asks for .tab), and
   * the dead .page map is dropped the next time the tab is written rather than being left to rot.
   * NOT remembered: the Custom elements full-screen browser. That is somewhere you GO, not a tab;
   * reopening it unasked would throw a modal over the app every time you deselect a layer. Only the
   * tab behind it is stored, because that is all that is ever written here. */
  var MEM_KEY = 'fm.addmenu';
  function memGet() {
    try { var o = JSON.parse(localStorage.getItem(MEM_KEY)); return (o && typeof o === 'object') ? o : {}; }
    catch (e) { return {}; }
  }
  function memSet(o) { try { localStorage.setItem(MEM_KEY, JSON.stringify(o)); } catch (e) {} }
  function knownTab(k) { for (var i = 0; i < TABS.length; i++) if (TABS[i].key === k) return k; return null; }
  function rememberTab(k) {
    var m = memGet();
    var stale = ('page' in m);   // written by v5.69; harmless to read, so just sweep it up on the way past
    if (m.tab === k && !stale) return;
    m.tab = k; delete m.page; memSet(m);
  }
  var _page = {};   // tab key -> pager index. THIS PAGE-LOAD ONLY — see the QUEUE 51 note above.
  function rememberPage(k, i) { _page[k] = i; }
  function rememberedPage(k) { var i = +_page[k]; return (isFinite(i) && i > 0) ? i : 0; }

  /* ---- QUEUE 50: on PC the tiles SIZE THEMSELVES to the panel ------------------------------------
   * Ezra, with a screenshot: "the add section on pc on the left needs to actually fill up the screen
   * space it has properly … rn it has lots of space and i still need to scroll on it to see them all
   * which is weird. Make the icons get smaller or bigger depending on how zoomed in you have that
   * area." Both halves of that came from one cause: the tile area's height was a CONSTANT (Studio
   * capped the body at 128px; classic let it shrink-wrap its content) while the panel's height comes
   * from #app's grid and is anything from 269px to 460px+. A constant inside a variable box is dead
   * space and a scrollbar at the same time.
   * So the plan below derives columns, row height and icon size from the panel's REAL box, per tab —
   * Elements has 9-ish entries and Shape has 70, and they want different grids out of the same space.
   *
   * The circular-height trap: the panel's clientHeight is the one number in this stack that is NOT
   * defined by its own children (it comes from the grid), so every derived size hangs off that and
   * nothing asks a parent to size itself from the children it is sizing.
   * THE PHONE'S LAYOUT IS UNTOUCHED — and that claim is now stated as narrowly as it is true. The
   * fit only ever runs for variant 'panel' behind the same (min-width: 701px) gate the Studio CSS
   * uses, and every style it needs is scoped to `.addmenu--fit`, a class the sheet never gets.
   * Measured, add sheet at 390x844 with a touch UA, this tree vs pristine HEAD: 95 nodes both, 9
   * cards, 1 page, and every tab button and icon BOX rect identical to the pixel.
   * What is NOT untouched, and what an earlier version of this comment wrongly implied was: the
   * ELEMENTS TAB ICON (QUEUE 42) lives in the shared TABS table with no variant gate, so the new
   * cube draws on the phone too — 2 rect diffs in that whole sheet, both the mark's own path bbox
   * inside its unchanged 22px box. That is deliberate. Ezra's complaint ("its a triangle and
   * circle") is equally true on a phone, and forking one icon per surface would mean the same tab
   * says two different things depending on the device. Layout is PC-only; the icon is everywhere. */
  /* The pager strip's own height, which the fit hands back before it plans the grid. The phone
   * sheet's row is 15 (a 6px dot on a 9px margin, decoration only); the PC panel's carries the real
   * ‹ › buttons, so it is a 24px row on a 2px margin — 26, and this constant is PC-only because
   * only the fit reads it. Those 11 extra pixels are the whole price of the pager being usable
   * with a mouse, and they are taken out of the grid, so keep the CSS and this number in step. */
  var FIT_DOTS = 26;
  /* One library tile plus its gap, in the PC panel. MEASURED off the rendered grid (63px tile, 8px
     gap) rather than assumed — and CSS still owns the truth, so a test asserts the rendered pitch
     matches these. If that test goes red the numbers here are stale, not the layout. */
  var LIB_ROW_H = 63, LIB_GAP = 8, LIB_PITCH = LIB_ROW_H + LIB_GAP;
  /* THE SOLVER MOVED TO js/tilefit.js (queue 963). planGrid, fitArt and FIT_CFG lived here; FIT_CFG.lbl is now
   * FM.tileFit.CFG.stack and FIT_CFG.ico is CFG.ico, number for number. It moved because the layer inspector now plans its
   * cards with the same code — two copies of one solver is how the two panels came to shrink in two different ways,
   * which is what he reported. The notes on why every floor is what it is are in git history (v17.03, js/addmenu.js
   * 676–846) and summarised on CFG in tilefit.js. FIT_DOTS and the LIB_* pitch above stay: they are the add menu's own. */
  var _fitRO = null;   // the one live ResizeObserver; a re-render replaces it (see render())

  function fmtDur(s) {
    s = Math.max(0, Math.round(s || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  // Demo mode blanks anything that would expose the user's own files on a screen recording: the
  // preview frame AND the filename (which is often just as revealing).
  function demo() { return !!(FM.settings && FM.settings.get('demoMode')); }
  /* DEMO MODE REACHES A MENU ALREADY ON SCREEN (queue 690). demo() is read only while a tile is DRAWN, and on
     PC the Add panel is on screen whenever nothing is selected — so with Add, Media open, turning Demo mode
     on in Settings left his clip's real filename and its picture right there until he happened to change
     tab. A recording started straight away showed exactly what the switch promises to hide. (The phone
     sheet redraws each time it opens, js/mobile.js openAdd, which is why only PC showed it.)
     ONE listener, subscribed once at load — not one per render(), which is the leak js/mobile.js warns
     about — and it redraws only a live menu whose tiles were drawn under the OTHER value, so any other
     setting changing leaves the menu alone. The redraw keeps the tab and page; only the tiles change. */
  if (FM.settings && FM.settings.onChange) FM.settings.onChange(function () {
    var on = demo();
    [].forEach.call(document.querySelectorAll('.addmenu'), function (r) {
      if (r._amRedraw && r._amDemo !== on) r._amRedraw();
    });
  });
  /* #1255 A2r: the look that is ON ('' = today's), as index.html's FM.newLook.on() says it (never a look only chosen whose stylesheet
     has not arrived). A change of look ('fm-look', from index.html) redraws a phone sheet drawn under the other one, exactly as Demo
     mode reaches a menu already on screen above: one listener, subscribed once, and only a menu drawn under the other value moves. */
  function lookOn() { return (FM.newLook && FM.newLook.on && FM.newLook.on()) || ''; }
  try {
    window.addEventListener('fm-look', function () {
      var on = lookOn();
      [].forEach.call(document.querySelectorAll('.addmenu--sheet'), function (r) {
        if (r._amRedraw && r._amLook !== on) r._amRedraw();
      });
    });
  } catch (e) {}

  /* Queue 145 — Ezra: "you can add colour to all the sub section buttons".
   * A CURATED ring rather than a colour per item, and rather than a hash of the label. Per-item
   * colours would be forty more decisions to make and to maintain (the Shape tab alone has dozens,
   * and saved elements are created at runtime and cannot be assigned one at all); a hash gives every
   * button its own hue but no two of them any relationship, which looks accidental. Walking a chosen
   * ring gives every button a colour, keeps neighbours far apart in hue, and needs no upkeep when an
   * item is added.
   * Stored as an "r, g, b" triple, not a hex, because the CSS needs BOTH the solid colour and a
   * translucent plate behind it from the same value. */
  /* ---- Per-tab palettes and named colours (queue 210) -----------------------------------------
   * "The shapes colours are fine, but the rest aren't. They're generic and copy paste. They need to
   * look quality."
   *
   * He is describing the cause exactly: there was ONE list of eight hues, cycled by index, on every
   * tab. So Elements and Shape opened with the same run of colours in the same order, and nothing on
   * any tab meant anything — the colour was a function of position, not of what the button does.
   *
   * Two changes. Each tab gets its OWN palette (Shape keeps the original, because he says it is the
   * one that is right), and the buttons he named by name get the colour he named, regardless of
   * where they sit. That second part is the one that makes the tabs stop feeling copy-pasted: the
   * colour now says something about the button.
   *
   * The greys are a system, not three separate asks — his own words make Import and Import audio
   * plain grey while the things that MAKE something carry colour. That hierarchy is the reason a
   * grey is specified at all, so it must survive any later repaint. */
  var BY_LABEL = {
    // "a basic grey" / "basic grey" — the neutral, everyday action. Deliberately colourless so the
    // buttons that create something stand out against it. ('Import' left with its tile — queue 960 renamed it
    // "Import media", which already had a key; a dead key outlives everyone who remembers why.)
    'Import audio': '150, 160, 176',
    'Import media': '150, 160, 176',
    'Ask & edit': '240, 200, 90',        // "just a yellow colour for the background that isn't obnoxious" — AI Scene's, renamed with it (#1243 F2)
    'Sound effects': 'RAINBOW',          // "a rainbow" — handled below; a single triple cannot say it
    'Record voice…': '235, 70, 70',      // "a strong red"
    'Record voice': '235, 70, 70',

    /* THE ELEMENTS TAB, BY NAME (queue 271). Ezra: "I think the colour choices are kind of poor and
       they kind of just like random and also similar to a lot of them. Null being red is good and you
       could make the custom elements button be multicoloured."
       Both halves of that are one cause. The tab was drawing from an eight-hue list CYCLED BY INDEX
       across nine cards, so a colour meant nothing except where a button happened to sit — "random" is
       the exact word for it — and the list itself held three blues (cyan, azure, indigo), two greens
       and two pinks, which is the "similar to a lot of them".
       So the hues are assigned BY NAME, the way #210 already established for the buttons he called out,
       and chosen to sit apart on the wheel rather than near each other. Roughly: red 0°, amber 38°,
       lime 96°, mint 166°, azure 212°, violet 258°, magenta 310° — nothing within 38° of its neighbour.
       Where a card's own artwork already has a colour, the plate agrees with it (the pen is green, the
       vector path is amber, the camera is violet) so the tab reads as deliberate instead of assorted.
       NULL KEEPS EXACTLY THE COLOUR IT HAS — he said it is good, so it is pinned rather than re-picked.
       The SCHEME is untouched: vivid icon, faint plate, which is the part he said to keep. */
    'Text': '79, 163, 255',              // azure — the writing tool
    'Captions': '236, 122, 214',         // magenta — speech, deliberately far from Text
    /* KEYED BY THE VISIBLE LABEL, which is why a rename has to come here too (queue 314/316). A miss
       does not throw — it silently drops the tile's colour, so the tile keeps working and just looks
       wrong, which is the kind of half-rename that survives a release. */
    /* PENCIL YELLOW, not lime (queue 421). Ezra: "Make the sketching button yellow instead of green, I feel
       yellow reminds me of pencil more."
       CHOSEN BY MEASUREMENT, because the obvious pencil yellows are all too close to Custom shape's amber:
       queue 271's rule is that no two vivid cards may sit within 60 in RGB, and every yellow in this app's
       usual register (L≈65%, S≈85%) came out 43-51 from that amber — the rule was right, a pencil yellow
       and an amber ARE nearly the same colour. This one is 68.6 from Custom shape and 66.6 from AI Scene,
       so it clears with headroom while still reading as a true 59° yellow rather than a chartreuse. */
    'Sketching': '250, 248, 45',         // pencil yellow — see the note above, it is 59° and clears amber by 68
    'Custom shape': '255, 186, 74',      // amber, matching its orange path
    'Camera': '156, 124, 255',           // violet, matching its lens
    'Controller': '255, 118, 140',       // "Null being red is good" — the value it already had, pinned. Keyed by LABEL, so this HAD to be renamed with the tile (queue 363) or the red he asked to keep would have silently fallen back to the generic ring.
    'Adjustment': '84, 226, 190',        // mint
    'New group': '110, 205, 125',        // leaf green — see the note below (queue 867)
    'Custom elements': 'MULTI',          // "you could make the custom elements button be multicoloured"
    /* ⚠️ THIS NOTE USED TO SAY New group and Custom elements were "a steel and a lilac-grey … still both
       quiet, still clearly two things". THAT WAS FALSE AND HE CAUGHT IT: *"the problem with the new group
       button is that like the exact same colour as the custom elements background"* (queue 867).
       MEASURED: `150,165,190` against Custom elements' resolved `172,158,196` is a distance of **38** in
       RGB, where this menu's OWN rule (queue 271) is that no two cards may sit within 60 — and at the
       .085 alpha these plates are painted at, 38 is no difference at all. The note was an intention, not
       a measurement, and it read as a reassurance for months.
       🔑 WHY GREEN, AND WHY IT STOPS BEING ONE OF "THE QUIET ONES" AT ALL. Every other card in this grid
       ADDS A LAYER. `Custom elements` OPENS A BROWSER — it is navigation, not an action — so the quiet
       plate should be ITS alone, and New group belongs with the coloured family it actually behaves like.
       Green is the one clear gap in this menu's palette: 167 from Sketching's yellow, 73 from Adjustment's
       mint and 105 from Custom elements, all clear of the 60 rule with headroom. */
  };

  /* Elements: "choose more subtle background colours, the main icon can stay bright but the backdrop
   * more subtle, and also just change the colours up in general and pic better stuff, we don't want
   * it the exact same as the shape menu." So a different family from Shape's — cooler and earthier,
   * no violet-to-pink run — and the BACKDROP alpha is dropped separately in CSS so the icons stay
   * bright while the plate recedes. */
  /* VIVID hues, muted PLATE — the correction to v8.20 (queue 258). Ezra: "I wanted the colours of the
   * background for each option more faint, not the actual icon itself, keep the background colours but
   * make the icons pop like they used to."
   * He is right and the mistake was mine. His #210 wording was "the main icon can stay bright but the
   * backdrop more subtle" — TWO things — and I collapsed them into one by muting the palette itself.
   * Since the icon takes its colour from the same --am-tint, muting the palette muted the icons too;
   * his v7.30-against-v8.24 screenshots show it plainly.
   * The tint is vivid again, and the plate is kept faint by the `--soft` class's low alpha instead. One
   * hue per card, two different jobs: the icon gets it at full strength, the backdrop at 5.5%.
   * Still deliberately NOT Shape's palette — different hues in a different order, because "we don't
   * want it the exact same as the shape menu" was the other half of #210. */
  var TINTS_ELEMENT = [
    '86, 214, 255',    // cyan
    '236, 122, 214',   // magenta
    '150, 230, 110',   // lime
    '255, 186, 74',    // amber
    '132, 142, 255',   // indigo
    '255, 118, 140',   // rose
    '84, 226, 190',    // mint
    '110, 168, 255',   // azure
  ];
  var TINTS_MEDIA = ['150, 160, 176', '240, 200, 90', '120, 190, 240'];
  var TINTS_AUDIO = ['150, 160, 176', '160, 140, 235', '235, 70, 70'];

  /* A COLOUR PER SHAPE, GENERATED — NOT A LIST THAT COMES ROUND AGAIN (queue 434, after 413).
     Ezra, twice. First: "Add more colour to the shapes icons, currently the colours repeat and don't
     have much variety and isn't very pretty" (413, which went from eight hand-picked tints to sixteen
     generated ones). Then, at v10.71: "The colours you chose for the shapes menu are ugly and still
     repetitive. Come on man put some effort in."

     MEASURED BEFORE TOUCHING IT (tests/_shapehues.html, 380px), because "still" means the last idea was
     not the answer and a third guess is not worth having:
       · the shape tab draws **67 cards** and the palette had **16** entries, so it wrapped four times
         over and **five different shapes wore one colour**. That is the repeat, and no amount of
         re-ordering sixteen entries can fix a shortage of them.
       · saturation across the whole palette measured **85% to 85%**, lightness **66% to 66%**. Every
         single entry at one loudness — sixteen equally shouty candy colours, which is the "ugly".
         Local variety was already fine (nearest touching pair 67° apart), so re-spacing hues again
         would have changed nothing he can see.

     So the colour is DERIVED from the index instead of looked up:
       · hue advances by the golden angle (137.508°). Consecutive tiles are always ~137° apart, and the
         sequence does not come back round — 67 shapes get 67 different colours, and so would 670.
       · three TONES cycle underneath it, so the grid has depth instead of one flat intensity. Because
         they cycle every 3 and the hue never repeats, no two cards can match on both.
     Generating it is the point rather than a shortcut: 271's complaint about the Elements tab was
     "three blues, two greens" in a hand-picked list, and hand-picking sixty-seven is how that happens
     again, only worse. */
  /* FOUR TONES, NOT THREE, AND THE REASON IS ARITHMETIC RATHER THAN TASTE. The golden angle spreads
     hues beautifully but it FOLDS BACK at Fibonacci distances: step 21 lands 7.7° from where you
     started, step 34 lands 3.7° away. With three tones, 21 is divisible by 3 — so cards 0 and 21 came
     out 8° apart wearing the SAME tone, i.e. genuinely the same colour twice, which is the exact thing
     this change exists to remove. The suite caught it (238,131,99 vs 238,149,99).
     4 is coprime with 21, 34 and 55, so every near-hue pair the golden angle produces lands on a
     different tone and reads as a different colour. */
  var GOLDEN = 137.508, HUE0 = 14;
  var TONES = [
    { s: 0.82, l: 0.64 },   // full
    { s: 0.56, l: 0.50 },   // deep
    { s: 0.94, l: 0.76 },   // bright
    { s: 0.48, l: 0.70 },   // soft
  ];
  function hsl2rgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    var f = function (t) {
      t = (t + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(function (v) { return Math.round(v * 255); }).join(', ');
  }
  function tintFor(i) {
    var t = TONES[i % TONES.length];
    return hsl2rgb(HUE0 + i * GOLDEN, t.s, t.l);
  }
  // Suite seam (413, widened for 434): the tints a run of N tiles would actually WEAR, not a fixed
  // list — the palette is a sequence now, and asking it for 16 would have hidden the very repeat this
  // change is about.
  FM._addTints = function (n) {
    var out = [], k = Math.max(1, n || 24);
    for (var i = 0; i < k; i++) out.push(tintFor(i));
    return out;
  };

  /* #1273 CHECK 2 (the logger's pick, 4 Dec): EVERY SHAPE NAME WHOLE IN ITS TILE under the new look, on the phone sheet and the
     computer's panel alike. Measured on v18.71's rule, every name on one line at 11 px, 69 names: 4 cut at 1440 x 900 (Parallelogram,
     Thumbs up, Paper plane, Pointing hand, all on pages 2 and 3), 12 at 1280 x 800, 29 in the 300 px column of a 900 px window, 6 on
     a 390 x 844 phone and 2 on a 440 x 956. The board's grid stays everywhere (five across, three rows a page); each name, measured
     as drawn, is 11 px where it fits, else 10 px (.am-name--10), else two lines at 10 px (.am-name--2l) broken at its space, or, a
     single long word, at the soft hyphen written for it below, where a reader expects the break, never the browser's own
     hyphenation (tools/look/layout/add.css: hyphens: manual). Parallelogram carries two: Parallelo-gram wherever "Parallelo-" fits
     (48 px at 10 px), Paral-lelogram in the 300 px column, whose tile holds 44.2. The soft hyphens are in the DISPLAYED name only,
     and only while it is on two lines: the tile's title, an aria-label then set to the plain word, and everything keyed by the
     name (BY_LABEL, the menu's lists) keep the plain word. */
  var NAME_BREAKS = {
    Squircle: 'Squir\u00ADcle', Rectangle: 'Rect\u00ADangle', Triangle: 'Tri\u00ADangle', Hexagon: 'Hexa\u00ADgon', Pentagon: 'Penta\u00ADgon',
    Diamond: 'Dia\u00ADmond', Semicircle: 'Semi\u00ADcircle', Chevron: 'Chev\u00ADron', Trapezoid: 'Trape\u00ADzoid', Parallelogram: 'Paral\u00ADlelo\u00ADgram',
    Polygon: 'Poly\u00ADgon', Snowflake: 'Snow\u00ADflake', Droplet: 'Drop\u00ADlet', Sparkle: 'Spar\u00ADkle', Pushpin: 'Push\u00ADpin',
    Bookmark: 'Book\u00ADmark', Umbrella: 'Um\u00ADbrella', Magnifier: 'Magni\u00ADfier', Envelope: 'Enve\u00ADlope', Starburst: 'Star\u00ADburst',
  };
  /* a name as laid out: on at most MOST lines, every one of them inside its label's box, and nothing clipped */
  function nameFits(lb, most) {
    var r = lb.getBoundingClientRect(), s = getComputedStyle(lb);
    var left = r.left + (parseFloat(s.paddingLeft) || 0) - 0.01, right = r.right - (parseFloat(s.paddingRight) || 0) + 0.01;
    var rg = document.createRange(); rg.selectNodeContents(lb);
    var rs = rg.getClientRects(), tops = [];
    for (var i = 0; i < rs.length; i++) {
      if (!(rs[i].width > 0)) continue;
      if (rs[i].left < left || rs[i].right > right) return false;
      var t = Math.round(rs[i].top);
      if (tops.indexOf(t) < 0) tops.push(t);
    }
    return tops.length >= 1 && tops.length <= most && lb.scrollWidth <= lb.clientWidth;
  }
  /* the names under SCOPE (a Shape tab's pages) fitted to their tiles: each read as drawn, one size down where it does not fit, two
     lines where it still does not; every page at once, so turning a page never shows a name being fitted */
  function fitNames(scope) {
    if (!scope || !scope.isConnected) return;
    var lbs = Array.prototype.slice.call(scope.querySelectorAll('.addmenu-grid--ico > .addmenu-card > .addmenu-lbl'));
    if (!lbs.length || !(lbs[0].getBoundingClientRect().width > 0)) return;   // not laid out yet (a closed sheet): the observer calls again
    lbs.forEach(function (lb) {
      var c = lb.parentNode;
      lb.classList.remove('am-name--10', 'am-name--2l');
      if (lb.textContent !== c.title) lb.textContent = c.title;
      c.removeAttribute('aria-label');
    });
    var over = lbs.filter(function (lb) { return !nameFits(lb, 1); });
    over.forEach(function (lb) { lb.classList.add('am-name--10'); });
    over = over.filter(function (lb) { return !nameFits(lb, 1); });
    over.forEach(function (lb) {
      var c = lb.parentNode, soft = NAME_BREAKS[c.title];
      lb.classList.add('am-name--2l');
      if (soft) { lb.textContent = soft; c.setAttribute('aria-label', c.title); }
    });
  }
  /* #1273 CHECK 2: A2r's TAB WORDS WHOLE TOO. Phase 1 kept the words at every width (A2r's bar is 66 px whatever the panel holds),
     and on a computer under about 1100 px Elements and Template (54.5 px at 11.5 px) were cut: the tabs give a word 50.9 px in
     the 1100 px window's 325.6 px column, 47.6 in the 1024's 309 and 45.8 in the 300 px column. So, as the Shape names: 11.5 px
     where a word fits, else one size down, 10.5 px (50.8: whole down to the 1100 window); and on a computer, where that still does
     not fit, the bar gives its gaps to the words (.am-tabs--snug: 6 px in from its sides, where it was 10, and the chips 1 px
     apart, where they were 3), which keeps them whole at 10.5 px down to the 300 px column (51.4 px). Never two lines and never
     icons in place of the words. Today's tabs (no look) are drawn exactly as they were: the classes come off and nothing else. */
  function fitTabs(root) {
    var bar = root.querySelector('.addmenu-tabs');
    if (!bar) return;
    var lbs = Array.prototype.slice.call(bar.querySelectorAll('.addmenu-tab .addmenu-lbl'));
    bar.classList.remove('am-tabs--snug');
    lbs.forEach(function (lb) { lb.classList.remove('am-name--10'); });
    if (!root.classList.contains('addmenu--a2r') || !lbs.length || !(bar.getBoundingClientRect().width > 0)) return;
    var over = lbs.filter(function (lb) { return !nameFits(lb, 1); });
    over.forEach(function (lb) { lb.classList.add('am-name--10'); });
    if (root.classList.contains('addmenu--panel') && over.some(function (lb) { return !nameFits(lb, 1); })) bar.classList.add('am-tabs--snug');
  }
  /* #1273 CHECK 3 (the logger, 4 Dec): EVERY FIXED NAME WHOLE TOO, Elements' nine tools and Media's and Audio's own buttons. Measured
     on 0165795b at 13.5 px in the panel's three columns: Adjustment (75.2 px) cut at 1100 x 800, where a tile gives a name 66.5 px,
     and Sketching (63.3), Controller (66.2) and Adjustment cut at 1024 x 768 (61) and in the 300 px column (58); Media's and Audio's
     buttons fit everywhere, and the phones cut nothing. The Shape names' rule, by each name's own size: as drawn where it fits (its
     words on two lines at the space where the board draws them so, Custom shape), else 1 px less (.am-name--down), else on two lines
     at the soft hyphen written for it below, where a reader expects the break. Only the names in A2r's own groups: what he names
     himself (his media, his templates, the project) is not fixed, and keeps ending in an ellipsis. The soft hyphen is in the
     displayed name only, with an aria-label of the plain word while it is there, as fitNames does. */
  var FIXED_BREAKS = { Sketching: 'Sketch\u00ADing', Controller: 'Control\u00ADler', Adjustment: 'Adjust\u00ADment', Captions: 'Cap\u00ADtions' };
  function fitFixed(scope) {
    if (!scope || !scope.isConnected) return;
    var lbs = Array.prototype.slice.call(scope.querySelectorAll('.am-grp:not(.am-grp--lib) > .am-grp-grid > .addmenu-card > .addmenu-lbl'));
    if (!lbs.length || !(lbs[0].getBoundingClientRect().width > 0)) return;   // not laid out yet (a closed sheet): the observer calls again
    lbs.forEach(function (lb) {
      var c = lb.parentNode;
      lb.classList.remove('am-name--down'); lb.style.removeProperty('font-size');
      if (lb.textContent !== c.title) lb.textContent = c.title;
      c.removeAttribute('aria-label');
    });
    var over = lbs.filter(function (lb) { return !nameFits(lb, 2); });
    var px = over.map(function (lb) { return parseFloat(getComputedStyle(lb).fontSize) || 0; });
    over.forEach(function (lb, i) { lb.classList.add('am-name--down'); lb.style.fontSize = (px[i] - 1) + 'px'; });
    over = over.filter(function (lb) { return !nameFits(lb, 2); });
    over.forEach(function (lb) {
      var c = lb.parentNode, soft = FIXED_BREAKS[c.title];
      if (soft) { lb.textContent = soft; c.setAttribute('aria-label', c.title); }
    });
  }
  /* the fixed names of a tab's groups (EL) fitted now, and again whenever the groups' width changes (a sheet opening, the window or
     the column resizing; not their height, which the fitting itself moves) */
  function watchFixed(root, el) {
    if (root._amFixedRO) { root._amFixedRO.disconnect(); root._amFixedRO = null; }
    if (!el) return;
    fitFixed(el);
    if (!window.ResizeObserver) return;
    var w0 = el.clientWidth;
    var ro = new ResizeObserver(function () {
      if (!el.isConnected) { ro.disconnect(); return; }
      var w = el.clientWidth;
      if (w === w0) return;
      w0 = w; fitFixed(el);
    });
    ro.observe(el); root._amFixedRO = ro;
  }

  /* thumbAt (#1273 A2r): under the new look the phone sheet passes a2rThumbPx, and a library tile asks for its picture at its own
     size once it is on the page (see a2rThumbPx); with no thumbAt the tile asks exactly as it always has. */
  function card(item, cls, iconOnly, tint, thumbAt) {
    var b = document.createElement('button');
    b.className = cls; b.type = 'button';
    /* One of his asks cannot be said with one rgb triple — "a rainbow" is a gradient. (The other, Sample
       clip's pink to blue, went with its button: #1349.) It gets a class instead, and the CSS paints the
       plate; the --am-tint still carries a representative hue so the ICON and the border have something sane. */
    if (tint === 'RAINBOW') { b.classList.add('addmenu-card--rainbow'); tint = '255, 138, 61'; }
    /* MULTI is Elements' own multicoloured card and is NOT the Sound-effects rainbow: that one paints
       a full rainbow PLATE, and this tab's plates are deliberately faint (#258 — "the background for
       each option more faint… make the icons pop"). Here the colour is in the ICON, which is the
       treatment he said was right, and the plate keeps a quiet steel so the family holds. */
    else if (tint === 'MULTI') { b.classList.add('addmenu-card--multi'); tint = '172, 158, 196'; }
    if (tint) b.style.setProperty('--am-tint', tint);
    var hidden = item.mid && demo();
    var label = hidden ? (item.kind === 'video' ? 'Video' : item.kind === 'audio' ? 'Audio' : 'Photo') : item.label;
    b.title = label;
    var ic = document.createElement('span'); ic.className = 'addmenu-ic';
    ic.innerHTML = item.emoji ? '<span class="add-emoji">' + item.emoji + '</span>' : item.icon;   // trusted literals only (ico()/emoji)
    b.appendChild(ic);
    // Library tiles show the actual frame, loaded lazily (IDB → cached). Never in demo mode.
    if (item.mid && !hidden && FM.mediaLib) {
      b.classList.add('addmenu-media');
      var putThumb = function (url) {
        if (!url || !b.isConnected) return;
        var img = document.createElement('img');
        img.src = url; img.alt = ''; img.className = 'addmenu-thumb';
        b.insertBefore(img, b.firstChild);
        b.classList.add('has-thumb');
      };
      /* a microtask later the tile is in its group on the page (the sheet draws a tab in one go), so its size can be read */
      if (thumbAt) Promise.resolve().then(function () { if (b.isConnected) return FM.mediaLib.getThumb(item.mid, { px: thumbAt(b) }); }).then(putThumb);
      else FM.mediaLib.getThumb(item.mid).then(putThumb);
      if ((item.kind === 'video' || item.kind === 'audio') && item.dur) {   // a song's length matters as much as a clip's
        var d = document.createElement('span'); d.className = 'addmenu-dur'; d.textContent = fmtDur(item.dur);
        b.appendChild(d);
      }
    }
    if (item.mid && hidden) b.classList.add('addmenu-media', 'addmenu-media--demo');
    /* A card that already HAS its picture (templates carry one inline) shows it straight away — no
       IDB round trip, no flash of the glyph first. Same classes as the media tiles above so it wears
       the treatment he already signed off: image edge to edge, label over a gradient at the foot. */
    if (item.thumb && typeof item.thumb === 'string') {
      var timg = document.createElement('img');
      timg.src = item.thumb; timg.alt = ''; timg.className = 'addmenu-thumb';
      b.insertBefore(timg, b.firstChild);
      b.classList.add('addmenu-media', 'has-thumb');
    }
    if (!iconOnly) {   // shape cards are icon-only — the name lives in the tooltip
      var lb = document.createElement('span'); lb.className = 'addmenu-lbl';
      lb.textContent = label;   // element/template/file names are USER input — textContent, never innerHTML (#r3)
      b.appendChild(lb);
    }
    return b;
  }

  /* Seams for the suite (queue 314/316). A rename has to reach the LABELS and the tint map that is
     KEYED by them, and a miss on the second is silent — the tile keeps working and loses its
     colour. Reading both from outside is what lets that be asserted instead of hoped. */
  FM._instantLabels = function () { return INSTANT.map(function (o) { return o.label; }); };
  // …and the tabs, in the order the 1–5 keys open them — the ? sheet writes its rows from these two (queue 690)
  FM._tabLabels = function () { return TABS.map(function (t) { return t.label; }); };
  FM._tileTints = function () { return Object.keys(BY_LABEL); };

  /* Deliberately built with textContent and appendChild rather than innerHTML: the only reason this
     panel exists is to carry WORDS, and words are the thing that must never be able to become
     markup. Nothing here is user data today; the template NAME is one edit away from being.
     #1255: `spec.icon` names one of the app's own drawings (FM.ICON), drawn where a typed mark stood; a spec with
     only `mark` (or a missing table) still types it. Out here, not inside render(), so the suite can draw one. */
  function emptyPanel(spec) {
    var box = document.createElement('div'); box.className = 'am-empty';
    var m = document.createElement('div'); m.className = 'am-empty-mark';
    var d = spec.icon && FM.drawnIcon ? FM.drawnIcon(spec.icon) : null;
    if (d) m.appendChild(d); else m.textContent = spec.mark || '\u25F1';
    var t = document.createElement('div'); t.className = 'am-empty-title'; t.textContent = spec.title || '';
    box.appendChild(m); box.appendChild(t);
    (spec.lines || []).forEach(function (line) {
      var p = document.createElement('p'); p.textContent = line; box.appendChild(p);
    });
    return box;
  }

  FM.addMenu = {
    /* for the suite: the empty tab's panel, drawn from a spec ('1255 icons') */
    _emptyPanel: emptyPanel,
    /* Exposed for the suite (queue 340). The Elements browser's empty state tells you how to MAKE an
       element, and for a long time it named a route through this menu that had been deleted — so the
       one instruction in the room pointed at a door that is not there. A test can only catch that if it
       can read what is actually in the menu, rather than being told. */
    _tabs: function () { return TABS; },
    /* a photo, drawn in lines: the mark an import wears above, and the Media track of an empty project in its gutter (js/timeline.js) */
    photoIcon: ico(A2R_KIND.photo),
    /* The tile-colour table is keyed BY LABEL, so a rename that misses it leaves the tile looking up a
       colour that no longer exists and quietly falling back — the comment above BY_LABEL says exactly
       that. Exposed so a rename test can check the key moved with the label (queue 412). */
    _tileHue: function (label) { return BY_LABEL[label] || null; },
    /* The name a drawn shape goes by, for the element card's Shape dropdown (queue 973 review). It capitalised the raw key,
       so the shape this menu adds as "Car (front)" was offered there as "Carfront" (and "Thumbsup", "Pointhand"). The
       labels live in LIB_SHAPES; a key with no tile (or a one-word one) still reads as the capitalised key. */
    shapeLabel: function (key) {
      for (var i = 0; i < LIB_SHAPES.length; i++) if (LIB_SHAPES[i][0] === key) return LIB_SHAPES[i][1];
      return key.charAt(0).toUpperCase() + key.slice(1);
    },
    /* the settings of the tile a shape came from, by its kind and by the name the tile gave it (a copy counts too), or null: what a reset of Customise Shape goes back to (#381; js/inspector.js, asNew). A tile without settings names the shape by its kind, and gives {} */
    shapeTile: function (layer) {
      var tab = TABS.filter(function (t) { return t.key === 'shape'; })[0], name = String(layer.name || '').replace(/( copy| \d+)+$/, ''), hit = null;
      ((tab && tab.options) || []).forEach(function (o) { var f = o.add, own = f && f.shapeOpts; if (!hit && f && f.shape === layer.shape && (own ? own.name === name : name.toLowerCase() === f.shape)) hit = own || {}; });
      return hit;
    },
    // container: where to render. opts: { variant: 'panel' | 'sheet', onAfterAdd, onClose }
    render: function (container, opts) {
      opts = opts || {};
      /* SIMPLE MODE PHASE 3 · CLIPS › EXTRAS (queue 980; DESIGN §8.5, §14.2 "a tabs option so Clips and Sound reuse the tab contents").
         OPT-IN, OFF BY DEFAULT. `opts.tabs` shows only those tabs, in that order: each a TABS key, or { key, options } to give that tab
         its own list (Simple puts its one-step commands behind the same tiles). Such a menu keeps its open tab and pages to itself —
         never in Full's memory (fm.addmenu, the page map) and never the 1–5 jump's. `opts.host` is the box the PC fit measures when it is
         not the closest .panel (Simple's band, whose tray sits under this menu). Called without them, every line below runs exactly as
         it did: `tabs` IS TABS, and the memory functions ARE rememberTab / rememberPage / rememberedPage. */
      var own = Array.isArray(opts.tabs), tabs = TABS;
      if (own) {
        tabs = opts.tabs.map(function (s) {
          var k = typeof s === 'string' ? s : (s && s.key), base = null;
          for (var i = 0; i < TABS.length; i++) if (TABS[i].key === k) base = TABS[i];
          if (!base) return null;
          return (s && typeof s === 'object' && s.options) ? Object.assign({}, base, { options: s.options }) : base;
        }).filter(Boolean);
        if (!tabs.length) { own = false; tabs = TABS; }
      }
      var ownTab = function (k) { for (var i = 0; i < tabs.length; i++) if (tabs[i].key === k) return k; return null; };
      var remTab = own ? function (k) { _ownTab = k; } : rememberTab;
      var remPage = own ? function (k, i) { _ownPage[k] = i; } : rememberPage;
      var remdPage = own ? function (k) { var i = +_ownPage[k]; return (isFinite(i) && i > 0) ? i : 0; } : rememberedPage;
      var variant = opts.variant || 'panel';
      var after = function () { if (opts.onAfterAdd) opts.onAfterAdd(); };
      container.innerHTML = '';

      var root = document.createElement('div');
      root.className = 'addmenu addmenu--' + variant;

      var main = document.createElement('div'); main.className = 'addmenu-main';
      var tabsEl = document.createElement('div'); tabsEl.className = 'addmenu-tabs';
      var bodyEl = document.createElement('div'); bodyEl.className = 'addmenu-body';
      /* THE PINNED ROW (queue 269 + 276). His words for Audio: "the three that I highlighted like the
         three options that are just default options … should be segregated from the ones at the bottom
         and when you scroll to the left and right it shouldn't scroll those top buttons. It should just
         scroll through the ones that you've added so those are always on screen." And for Media, the
         same thing plus how to divide it: "those stay at the top and like a separated and like by line".
         It is a SIBLING ABOVE the body, not a row inside it, and that is what makes it cheap: fitBox
         measures from bodyEl's own top down, so a strip above it comes out of the tile budget by
         construction — none of the fit arithmetic (queue 50/208) has to learn about it. */
      var pinnedEl = document.createElement('div'); pinnedEl.className = 'addmenu-pinned';
      // QUEUE 51: an explicit jump (a number-key shortcut) wins, then the remembered tab, then the
      // default. knownTab() is what makes a stale key harmless.
      var active = own ? (ownTab(_ownTab) || tabs[0].key) : (_startTab || knownTab(memGet().tab) || TABS[0].key);
      if (!own) _startTab = null;
      remTab(active);

      // QUEUE 50 — PC only, same gate as the Studio CSS, so a phone can never enter this path.
      var fitOn = variant === 'panel' && (!window.matchMedia || window.matchMedia('(min-width: 701px)').matches);
      var host = fitOn ? (opts.host || (container.closest ? container.closest('.panel') : null)) : null;
      /* #1273 A2r ON A COMPUTER (1255-PICKS.md row 143, "PC A2r, detached"; row 134, PCF): Full's own PC panel, the inspector with
         nothing selected (fitOn is the PC gate), is drawn by the look as the phone sheet is, its tabs as A2R's labelled groups, in
         the desk panel's layout (tools/look/layout/add.css). Never a menu with its own tab list (Simple's). A change of look draws
         it again with no help from here: js/settings.js answers every 'fm-look' with FM.refreshAll, which renders the inspector. */
      var a2rPcAble = fitOn && !own;
      /* The measured box the tiles get. `top` is where the body starts inside the panel's content
       * box — the tabs and the panel title sit above it and are measured, never guessed — and the
       * height that remains is the panel's own clientHeight minus that, the container's bottom
       * padding, and whatever the caller reserves for the page dots. */
      function fitBox(reserve) {
        if (!host || !host.clientHeight || !bodyEl.isConnected) return null;
        var pr = host.getBoundingClientRect(), br = bodyEl.getBoundingClientRect();
        var top = br.top - pr.top - host.clientTop + host.scrollTop;
        var padB = parseFloat(getComputedStyle(container).paddingBottom) || 0;
        var h = host.clientHeight - top - padB - reserve - 2;
        var w = bodyEl.clientWidth;
        return (w > 40 && h > 20) ? { w: w, h: h } : null;   // no room to plan with → leave the old layout alone (20: queue 963's icon tiles are 28 tall)
      }
      /* QUEUE 963 — WHEN THE TABS GIVE UP THEIR WORDS. Once per panel size, the same for every tab: it asks whether the
       * ELEMENTS tab (the labelled grid that opens first) would get comfortable stacked tiles on one page with the words
       * kept on the tabs, in the box a tab with no pinned strip gets (measured from the tab row's bottom, not the body's
       * top — Media's pinned strip must not change the answer). Deciding it per tab would make the row jump 64 ↔ 32px as
       * you change tab, and "jumpy" is the word he used for exactly that in v5.46. Monotonic: shrinking the band takes the
       * words away at one height, growing it gives them back at the same height. */
      function tabsSettled() {
        if (!host || !host.clientHeight || !tabsEl.isConnected) return true;
        var pr = host.getBoundingClientRect(), tr = tabsEl.getBoundingClientRect();
        var gap = parseFloat(getComputedStyle(main).rowGap) || 0;
        var top = tr.bottom - pr.top - host.clientTop + host.scrollTop + gap;
        var padB = parseFloat(getComputedStyle(container).paddingBottom) || 0;
        var h = host.clientHeight - top - padB - 2, w = bodyEl.clientWidth;
        var el = tabs[0], n = (typeof el.options === 'function' ? el.options() : (el.options || [])).length;
        return FM.tileFit.settled((n && w > 40 && h > 20) ? FM.tileFit.plan(n, w, h) : null);
      }
      function applyPlan(plan, box) {
        root.classList.toggle('addmenu--fit', !!plan);
        // the box the plan was made from and the grid it chose — `data-am-fit="338x90 7c2r"` — for a probe or a bug report
        if (plan && box) root.dataset.amFit = Math.round(box.w) + 'x' + Math.round(box.h) + ' ' + plan.cols + 'c' + plan.rows + 'r';
        else delete root.dataset.amFit;
        /* queue 963: the ONE writer both panels share — `data-rung` (the tile's shape) and the --tf-* sizes, including
           --tf-box, the whole measured box the pager takes and the grid centres itself in (what --am-pager was). */
        FM.tileFit.apply(root, plan, box);
      }

      function drawBody() {
        root._amDemo = demo();   // what Demo mode was when these tiles were drawn — see the settings listener below
        bodyEl.innerHTML = '';
        pinnedEl.innerHTML = '';
        pinnedEl.classList.remove('is-on');
        /* #1255 A2r: Full's phone sheet under the new look (see A2R above), asked at every draw because the look can change under
           a menu on screen; what was on is kept for the 'fm-look' listener. #1273: and Full's own PC panel (a2rPc, see a2rPcAble) */
        var a2rPc = a2rPcAble && !!lookOn();
        var a2rOn = (variant === 'sheet' && !own && !!lookOn()) || a2rPc;
        if (!a2rOn) root._a2rHelp = null;   // a lesson opened by a group's "?" is A2r's own; it never outlives the look
        root.classList.toggle('addmenu--a2r', a2rOn);
        fitTabs(root);   // #1273 check 2: A2r's tab words whole (and today's tabs exactly as they were)
        root._amLook = lookOn();
        bodyEl.classList.remove('addmenu-body--groups');
        // queue 963: measured with the words ON (so the answer cannot depend on the last answer), then set for this size
        var tabsIco0 = root.classList.contains('addmenu--tabs-ico');
        root.classList.remove('addmenu--tabs-ico');
        /* #1273: A2r's tabs keep their words at every size (its bar is 66 px whatever the panel holds), and its tiles are not fitted */
        if (fitOn && !a2rPc && FM.tileFit.TAB_WORDS_GO && !tabsSettled()) root.classList.add('addmenu--tabs-ico');
        if (a2rPc) applyPlan(null, null);   // a fit left by a draw before the look came on comes off (addmenu--fit, data-rung, --tf-*)
        if (tabsIco0 !== root.classList.contains('addmenu--tabs-ico')) placeGlint();   // the open tab's ring is fitted to its size
        var tab = tabs.filter(function (t) { return t.key === active; })[0] || tabs[0];
        var opts = typeof tab.options === 'function' ? tab.options() : (tab.options || []);   // Elements/Templates lists are live
        var tabOpts = opts;   // #1255 A2r: the whole list, before Media and Audio split their own buttons off below
        /* WHICH ONES ARE PINNED: the tab's own actions, i.e. everything that is NOT a library tile.
           `mid` is the discriminator and it is the real one — it is the media-library id, so a card
           either came from his library or it is one of the buttons the tab ships with. No name list to
           fall out of date when a button is added.
           Only Media and Audio, because they are the two tabs that mix actions with a growing list;
           Shape, Elements and Template have nothing to scroll past. And only once there IS something
           to scroll — with no imports yet, splitting would just draw a divider under everything. */
        /* AN EMPTY TAB SAYS WHAT IT IS FOR (queue 651). Generic rather than Template-only — Elements
           and the media library will want the same treatment the day either can be empty, and a second
           copy is how the two would drift.
           ⚠️ IT IS WRAPPED IN THE ORDINARY PAGER/PAGE STRUCTURE, and that is not decoration. The first
           cut returned early with just the panel, on the reasoning that prose has one page and no dots
           — and the queue-275 test caught it: EVERY tab must render a `.addmenu-body` and a
           `.addmenu-pager`, because that pair is what the sheet's height and no-vertical-scroll rules
           are measured against. Breaking the invariant for one case would have left it true for four
           tabs and false for the fifth, which is how a layout rule quietly stops being a rule. One
           page, no dots, same boxes as everything else. */
        if (opts.length === 1 && opts[0].emptyPanel && !(a2rOn && A2R[tab.key])) {   // #1255 A2r: its group says None yet, with a "?"
          var epPager = document.createElement('div'); epPager.className = 'addmenu-pager';
          var epPage = document.createElement('div'); epPage.className = 'addmenu-page';
          epPage.appendChild(emptyPanel(opts[0].emptyPanel));
          epPager.appendChild(epPage);
          bodyEl.appendChild(epPager);
          return;
        }
        var splitTab = (tab.key === 'media' || tab.key === 'audio');
        var pinnedOpts = [];
        /* #1243 F1, his words: "when you have no media or audio added, like all the buttons in those sections are massive.
           They shouldn't go massive. They should stay small." With no imports every button used to land in the page grid,
           which the sheet then stretched to fill (queue 428's fill). On the phone sheet the tab's own buttons now ALWAYS sit
           in the small pinned strip, imports or not, and the empty library under them says one faint line (below). The PC
           panel keeps its fitted layout exactly as it was, and a caller with its own tab list (`own`) is left alone. */
        var stripAlways = splitTab && variant === 'sheet' && !own;
        if (splitTab && (stripAlways || opts.some(function (o) { return o.mid; }))) {
          pinnedOpts = opts.filter(function (o) { return !o.mid; });
          opts = opts.filter(function (o) { return o.mid; });
        }
        /* THE RECENT-CLIPS GRID GETS A CEILING (queue 299). See the entry for the measurement: this
           body is CONTENT-SIZED, so Media and Audio — the only two tabs whose body is a growing library
           — gained a row of height per couple of imports while every other tab stayed put.
           Capped, never truncated: showing only the newest four would satisfy "two rows" and quietly
           make every older import unreachable, and one-tap re-adding is the whole point of the list. */
        var isLib = !!(splitTab && pinnedOpts.length > 0);
        bodyEl.classList.toggle('addmenu-body--lib', isLib);
        var iconOnly = tab.key === 'shape';   // Shape grid is icon-only (name = tooltip) \u2192 bigger art, denser grid
        /* The tint follows the item's position in the WHOLE tab, not its position on the page, so a
           button keeps its colour when the pager moves and two pages never open with the same run of
           hues. Media/Audio library tiles are skipped — they show the user's own frame, and a colour
           plate behind a photograph is noise. */
        function makeCard(o, idx) {
          /* By NAME first, then the tab's own palette, then the original list. Name beats position so
             "Record voice" is red wherever it sits — moving a button must not repaint it. */
          var pal = tab.key === 'object' ? TINTS_ELEMENT      // the Elements tab's key is 'object'
                  : tab.key === 'media' ? TINTS_MEDIA
                  : tab.key === 'audio' ? TINTS_AUDIO
                  : null;                                    // shapes: generated per index, see tintFor
          /* A card that shows a PICTURE gets no tint — a colour plate under a photo is just a wash
             over it. That was already true for media tiles (o.mid); it is now true for a template
             carrying its own thumb, which is #210's last clause word for word: "it shouldn't even
             colour it should show the hero image of whatever the template is (still keeping the
             text)". A template with no thumb keeps its colour and its glyph. */
          /* A plain lookup again. This used to need a prefix fallback because the card renamed itself
             to "Custom elements (3)" as you saved them and an exact match silently dropped back to the
             index palette; queue 281 removed the count, so the label is stable and the special case
             went with it. */
          var byName = BY_LABEL[o.label];
          var tint = (o.mid || o.thumb) ? null : (byName || (pal ? pal[idx % pal.length] : tintFor(idx)));
          // Elements gets the quieter plate (queue 210) — his "backdrop more subtle", applied per
          // TAB rather than per card so the whole tab reads as one family.
          var soft = tab.key === 'object' ? ' addmenu-card--soft' : '';
          /* #1255 A2rs: under the look the phone sheet's shapes carry their names under their drawings (the board's named tiles);
             #1273: and its library tiles ask for their pictures at their own size (a2rThumbPx) */
          var c = card(o, 'addmenu-card' + (iconOnly ? ' addmenu-card--ico' : '') + soft, iconOnly && !a2rOn, tint, a2rOn ? a2rThumbPx : null);
          c.addEventListener('click', function () { if (!c._longPressed) { o.add(); after(); } c._longPressed = false; });
          if (o.elementId) c.addEventListener('contextmenu', function (ev) {   // desktop: right-click removes a saved element
            ev.preventDefault();
            if (confirm('Delete element \u201c' + o.label + '\u201d?')) { FM.elements.remove(o.elementId); drawBody(); }
          });
          // Library tile: right-click (PC) or long-press (phone) takes it out of the library. The
          // FILE isn't deleted from any project that uses it \u2014 this only forgets the shortcut.
          if (o.mid) {
            var forget = function () {
              if (!confirm('Remove this from your media library?\n\nProjects already using it keep it.')) return;
              FM.mediaLib.remove(o.mid); drawBody();
            };
            c.addEventListener('contextmenu', function (ev) { ev.preventDefault(); forget(); });
            var t = null, hx = 0, hy = 0;
            var cancel = function () { if (t) { clearTimeout(t); t = null; } };
            c.addEventListener('pointerdown', function (ev) { cancel(); hx = ev.clientX; hy = ev.clientY; t = setTimeout(function () { c._longPressed = true; t = null; forget(); setTimeout(function () { c._longPressed = false; }, 400); }, 550); });   // #1126: the question can swallow the lift's own click, and the mark it left ate his next real tap
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { c.addEventListener(ev, cancel); });
            /* #1328: on the look's phone sheet a finger that has moved is pulling, not holding. The browser used to say so itself: it took
               a move down for its own scroll and cancelled the pointer. A pull at the top of the groups is the sheet's now (js/mobile.js
               makeSwipeDown), so a slow one that began on a picture would have asked to remove it on the way down. 6 px, the sheet's own. */
            if (a2rOn && !a2rPc) c.addEventListener('pointermove', function (ev) { if (t && Math.hypot(ev.clientX - hx, ev.clientY - hy) > 6) cancel(); });
          }
          return c;
        }
        /* #1255 A2r: under the new look Full's phone sheet draws this tab as labelled groups, one under another, and no pages (no
           pager, no dots, no pinned strip: Media's and Audio's own buttons are the first groups). The tiles are makeCard's, so a
           tap adds and closes exactly as on a page, and a library tile still forgets itself on a long press. #1273: Full's own PC
           panel the same, with a click, and a right-click to forget. */
        if (a2rOn && A2R[tab.key]) {
          pinnedOpts = [];
          bodyEl.classList.remove('addmenu-body--lib');
          bodyEl.classList.add('addmenu-body--groups');
          /* a group's "?" shows its lesson here until its back button (or another tab) puts the groups back */
          var a2rHelp = root._a2rHelp && root._a2rHelp.tab === tab.key ? root._a2rHelp.help : null;
          if (a2rHelp) { bodyEl.appendChild(a2rHelpPage(a2rHelp, function () { root._a2rHelp = null; drawBody(); })); return; }
          bodyEl.appendChild(a2rGroups(A2R[tab.key], tabOpts.filter(function (o) { return !o.emptyPanel; }), makeCard, tab.key,
            function (help) { root._a2rHelp = { tab: tab.key, help: help }; drawBody(); }));
          watchFixed(root, bodyEl.lastChild);   // #1273 check 3: every fixed name whole (fitFixed)
          return;
        }
        // The grid PAGES HORIZONTALLY (swipe sideways) with page dots — not a vertical scroll.
        /* The Elements tab used to get its own search field and scrolling list, because every saved
         * element was dumped into it. Nothing open-ended lives here any more — it is nine fixed
         * entries, all visible at once — so the field searched a list you could already see whole.
         * Ezra: "in the elements section get rid of the search bar, that should only be in the browse
         * element section." The real search is in the Custom elements browser, over the pile that
         * actually needs one. */
        /* QUEUE 50: on PC the page size is MEASURED, not declared \u2014 see planGrid. The constants below
         * are still the phone's (and the fallback for a panel with no room to measure). */
        /* Plan against the RESERVED box first, and only take the roomier one back if the tab turns
         * out to fit on a single page (no pager row to pay for). The order used to be the other way
         * round \u2014 plan with no reserve, then re-plan with it if the first plan paged, and KEEP the
         * unreserved plan if that re-plan failed \u2014 and both halves of that were wrong:
         *   \u00b7 when the re-plan failed the panel got a grid sized for a box 26px taller than the one
         *     it was about to draw the pager row into, so the panel overflowed and scrolled: the
         *     exact symptom Ezra reported, reintroduced by the fix for it;
         *   \u00b7 and the box a paging tab was measured against flipped between h and h-26 depending on
         *     whether that second plan happened to succeed, which is not monotonic in the panel at
         *     all. Measured, classic, Elements: panel 278 planned in a 81px box (20.25px icons) and
         *     panel 282 \u2014 FOUR PIXELS TALLER \u2014 planned in a 55px one (18px icons). */
        /* Drawn BEFORE the plan is measured, so the strip is already occupying its space when fitBox
           reads what is left for the tiles. Same card builder and the same makeCard index, so a pinned
           button keeps the colour it has always had — these are the buttons he picked colours for by
           name in #210, and they must not repaint just because they moved. */
        if (pinnedOpts.length) {
          var pgrid = document.createElement('div');
          pgrid.className = 'addmenu-grid addmenu-grid--pinned';
          pinnedOpts.forEach(function (o, j) { pgrid.appendChild(makeCard(o, j)); });
          pinnedEl.appendChild(pgrid);
          pinnedEl.classList.add('is-on');
        }
        var plan = null, box = null;
        /* #1273: A2r on a computer fits nothing (AH: "the tiles keep one size"); only its Shape tab reaches here, paged as the phone's */
        if (fitOn && !a2rPc) {
          /* QUEUE 963 — the ladder (js/tilefit.js): the first tile shape, most words first, that shows the whole tab on one
             page. The Shape tab keeps its own art tiles; a tab of PICTURES (library frames, template thumbs) keeps stacked
             tiles and pages — a photograph never becomes a chip or loses its caption. */
          var pictures = opts.some(function (o) { return o.mid || o.thumb; });
          var ladder = iconOnly ? ['ico'] : pictures ? ['stack'] : FM.tileFit.LADDER;
          // a chip is only offered where this tab's widest word fits whole beside its icon; measured in the font the tab
          // labels render in, which is the cards' too (both are .addmenu-lbl inside a <button>)
          var fitOpts = { ladder: ladder };
          /* #1349: with nothing imported Media is its two buttons alone, and he wants them "just next to each other". In a panel with
             room for two tiles one above the other (244 px and up) the plan tied and took the column; on a tie `fill` takes the wider
             grid, which is the two side by side. His imports, once there are any, are planned as before. */
          if (tab.key === 'media' && !pinnedOpts.length) fitOpts.fill = true;
          if (ladder.indexOf('row') >= 0) fitOpts.word = FM.tileFit.wordPx(opts.map(function (o) { return o.label; }), tabsEl.querySelector('.addmenu-lbl'));
          /* ONE PAGE FIRST, IN THE WHOLE BOX. The old order planned against the box minus the pager's row, and only tried
             the whole box if that had ALREADY fitted on one page — so a tab that needed those 26px to fit was drawn on two
             pages with a pager it did not need. Measured: at 1440x900 the nine Elements fit 5x2 in the whole box and were
             drawn five and four over two pages. */
          var box0 = fitBox(0), p0 = box0 && FM.tileFit.plan(opts.length, box0.w, box0.h, fitOpts);
          if (p0 && p0.pages === 1) { plan = p0; box = box0; }
          else {
            var boxD = fitBox(FIT_DOTS), pD = boxD && FM.tileFit.plan(opts.length, boxD.w, boxD.h, fitOpts);
            if (pD) { plan = pD; box = boxD; }
          }
        }
        applyPlan(plan, box);
        /* ⚠️ 5, NOT 4 — THIS HAD TO MATCH THE CSS AND DID NOT (queue 542). styles.css line ~4644 lays a
           panel's library grid out as `repeat(5, 1fr)`, while this said 4. So every page was FILLED for
           four columns and RENDERED in five: the top row carried five tiles, the rows under it did not
           line up with it, and the page count was wrong. Measured on his own window — the grid reported
           five 53.2px columns while perPage was still being computed from 4. */
        /* #1273: A2r on a computer pages its shapes as the phone sheet does (A2rs: five across, three rows a page), not today's six */
        var sheetish = variant === 'sheet' || a2rPc;
        var COLS = iconOnly ? (sheetish ? 5 : 6) : (sheetish ? 3 : 5);
        var perPage = plan ? plan.perPage : (iconOnly ? (sheetish ? 15 : 18) : (sheetish ? 9 : 12));   // shapes 5x3 / 6x3; others 3x3 / 4x3
        /* TWO ROWS, PAGED SIDEWAYS — queue 358, correcting queue 299 / v9.47.
           His words: "When I said I wanted the media and audio rows to be only two rows instead of three
           I didn't mean two rows fitting on screen then you have to scroll down, I just meant two rows
           solid locked in then you scroll left and right to go to the other rows where the spill over
           will be."
           v9.47 capped the body's HEIGHT and left it scrolling vertically, which is the thing he is
           ruling out — and it also made Media and Audio the two tabs that opened at a different height
           from every other one, which is his second complaint in the same entry. Both come out here.
           The machinery was already right beside it: this pager is what the Shape tab uses. A library
           tab simply gets a page that holds exactly two rows, and the spill-over is the next page. */
        /* THREE ROWS, not two (queue 473, v11.72). Ezra, with the dead band under the grid scribbled
           over: *"Since you made the pictures smaller you can probably fit three rows in there now, an
           extra row below, just take ur time and don't make anything worse"*.
           THIS REVERSES QUEUE 358, WHICH ASKED FOR TWO — and the reversal is honoured rather than
           argued because his objection there was to SCROLLING DOWN, not to the number: *"I just meant
           two rows solid locked in then you scroll left and right to go to the other rows where the
           spill over will be."* A third row that is equally locked in, with the spill-over still paging
           sideways, satisfies that sentence and this one.
           MEASURED BEFORE CHANGING, at 9:16 / 4:5 / 16:9 / 1:1 on a 390px phone: the library body is
           260px, two rows of 64px tiles use ~136px of it, and the ~125px left over is the band in his
           screenshot. Three rows come to ~208px and still fit, which is the "don't make anything worse"
           half — a shorter sheet is the risk #431 was about, and this was checked against the tallest
           stage (9:16), not just the aspect he happened to send. */
        /* ⚠️ THREE ROWS IS A PHONE MEASUREMENT, AND IT WAS BEING APPLIED TO A PC PANEL A THIRD ITS
           HEIGHT (queue 542). Ezra: "media and audio menus have broke on pc" — his screenshot shows the
           bottom row of tiles sliced through by the panel edge and the pager pushed below it.
           `3 * COLS` was measured on a 390px phone, where the note above records the library body as
           260px and three rows as ~208px. Measured on PC at his own window: the inspector column is
           232px tall with a 63px body. Three rows cannot fit, so the third is cut off.
           There was a SECOND fault stacked on it, and it is the one that made the arrangement ragged
           rather than merely tall: `COLS` here is a hardcoded 4, but the grid actually renders with
           `plan.cols` from the fit solver — 5 in his screenshot. So the page was being FILLED for four
           columns and LAID OUT in five, which is why his top row had five tiles and the rows below it
           did not line up.
           Both come out by using the plan, which is the machinery sitting immediately above this line
           and being bypassed: it already sizes columns AND rows to the real box.
           ⚠️ THE PHONE IS DELIBERATELY UNTOUCHED. `fitOn` (see above) is `variant === 'panel'` AND
           min-width 701px, so `plan` is null on a phone and the 3-row fallback below is exactly what
           shipped — which matters, because three rows is what he ASKED for in queue 473 and two rows
           paging sideways is what he asked for in 358. Neither of his numbers is overridden here; the
           PC simply stops pretending it has a phone's height. */
        if (isLib) {
          if (plan) perPage = plan.perPage;
          else if (fitOn) {
            /* NO PLAN CAME BACK, WHICH IS THE CASE THAT WAS BROKEN. The fit solver's fallback only
               accepts a grid that fits on ONE page, and a library with more items than fit never will —
               so on a short PC panel it returns nothing and this fell through to the phone's constant of
               three rows. Take the row count from the MEASURED body instead: the same question the
               solver answers, asked directly. Clamped to his three (queue 473) at the top.
               ⚠️ AND TO **ONE** WHEN THERE IS NO ROOM AT ALL, which is his actual window: measured on it,
               the tab strip and the Import/Sound-effects/Record strip take 203px of a 231px panel, so
               fitBox reports ZERO usable height and returns null. Three rows there is 204px of tiles in
               26px of space. One row plus the pager is the most that can honestly be offered, and the
               panel's own scroll (see styles.css, same queue) reaches the rest. */
            var lb = fitBox(FIT_DOTS) || fitBox(0);
            var rows = lb ? Math.max(1, Math.min(3, Math.floor((lb.h + LIB_GAP) / LIB_PITCH))) : 1;
            perPage = Math.max(1, rows * COLS);
          }
          /* ⚠️ THE PHONE IS UNTOUCHED, and this branch is what guarantees it. `fitOn` is false on a
             sheet, so `host` is null, so fitBox returns null there for a reason that has nothing to do
             with space — meaning the measured path above would have quietly given his phone ONE row
             where queue 473 asked for three. Kept explicit rather than relying on the clamp. */
          else perPage = Math.max(1, 3 * COLS);
        }
        var pager = document.createElement('div'); pager.className = 'addmenu-pager';
        /* #1243 F4, his words: "when you only have one template, it's like a massive picture in the template menu… in the
           add menu… make it like the size it should be." A page of PICTURES (template thumbs, library frames) on the phone
           sheet never fills or drops to two columns: one picture is one tile of the 3-column grid, the same size it is
           beside eight others (`addmenu-grid--pics`, styles.css). Same guard as F1: the sheet only, Full's own menu only.
           The Template tab counts whatever its thumbs: a template saved before thumbs existed (or whose capture failed) shows
           the glyph instead, and on its own it was still one card stretched over the whole sheet (review of F4). */
        /* #1243 S21: …and Simple's Templates (its own tab list, the Template tab alone) keeps them that size too, so one saved template
           is never one card over the whole sheet there either. Full's menu reads exactly as before (`own` is false there). */
        var picsPage = variant === 'sheet' && (tab.key === 'template' || (!own && opts.some(function (o) { return o.mid || o.thumb; })));
        /* #1243 F1: the library half of Media / Audio with nothing imported yet is one ordinary page holding one faint line
           (queue 275: every tab still renders a body and a pager). Words only, built as text. */
        if (stripAlways && !opts.length) {
          var lePage = document.createElement('div'); lePage.className = 'addmenu-page';
          var le = document.createElement('div'); le.className = 'am-lib-empty';
          le.textContent = 'No imports yet';
          lePage.appendChild(le); pager.appendChild(lePage);
        }
        for (var i = 0; i < opts.length; i += perPage) {
          var page = document.createElement('div'); page.className = 'addmenu-page';
          var grid = document.createElement('div'); grid.className = 'addmenu-grid' + (iconOnly ? ' addmenu-grid--ico' : '');
          var pageOpts = opts.slice(i, i + perPage);
          pageOpts.forEach(function (o, j) { grid.appendChild(makeCard(o, i + j)); });
          /* GROW INTO THE SHEET, BUT ONLY WHEN THERE IS A GRID TO GROW (queue 208). Ezra wanted the
           * dead band under the last row used up: "each icon in that section could be longer and more
           * square so then it fits it all nicely." Letting the rows share the sheet's height does that
           * — Elements went from 111×64 (ratio 1.73) to 111×81 (1.37), taller and squarer, band gone.
           * But applied to EVERY tab it overshoots badly: Media has three cards on one row, and one
           * row sharing 260px produced a 111×260 card at ratio 0.43 — a tall sliver, which is the
           * opposite of "more square". Measured, not guessed.
           * So the fill is opt-in per page, and the line is drawn at TWO rows, by measurement:
           *   3 rows (Elements, 9 cards) → 111×81, ratio 1.37 — his case, and the band is gone
           *   2 rows (Audio, 5 cards)    → 111×126, ratio 0.88 — squarer still, and fine
           *   1 row  (Media, 3 cards)    → 111×260, ratio 0.43 — a sliver, and clearly wrong
           * So one row keeps its natural size and the sheet simply has room to spare, which is honest.
           * Better a little empty space than a card stretched to four times its height pretending the
           * space is used. */
          /* …AND A SPARSE PAGE GETS FEWER COLUMNS RATHER THAN A TALLER ROW (queue 428, v11.34).
           * Ezra, with a screenshot of the Audio tab: *"fill it but those tabs are still broken as per
           * attached image"* — so the dead band is the complaint and "fill" is the instruction, which
           * settles the three-way choice the entry had been holding (fill / centre / shorter).
           * The reasoning above is still right: stretching ONE row to 260px gives a 113x260 sliver, and
           * that is worse than the gap. What it did not consider is dropping a column. Measured on the
           * sheet at 380px, Audio's three cards: 3 columns is one row of 113x64 with 196px dead beneath;
           * 2 columns is two rows of 173x126, ratio 1.37 — which is the exact ratio the table above
           * calls his case and calls good. Same cards, no stretching, no gap.
           * The odd card out spans the full width rather than leaving a hole, so the grid reads as
           * finished instead of interrupted. */
          var _rows = Math.ceil(pageOpts.length / COLS);
          /* #1243 F4: pictures keep their size, never --fill / --cols2 */
          if (picsPage) grid.classList.add('addmenu-grid--pics');
          else if (_rows >= 2) grid.classList.add('addmenu-grid--fill');
          else if (pageOpts.length >= 1) grid.classList.add('addmenu-grid--fill', 'addmenu-grid--cols2');
          page.appendChild(grid); pager.appendChild(page);
        }
        /* #1255 A2rs: under the look the phone sheet's Shape tab has its label over the pages, Basic shapes and the page it is on
           (Page 2 of 5), kept up to date as the pages turn (markDots below) */
        var a2rPage = null;
        if (a2rOn && tab.key === 'shape') {
          var shHead = document.createElement('div'); shHead.className = 'am-grp-label am-shape-head';
          var shName = document.createElement('span'); shName.className = 'am-grp-name'; shName.textContent = 'Basic shapes';
          a2rPage = document.createElement('span'); a2rPage.className = 'am-page-count fm-sr-only';
          shHead.appendChild(shName); shHead.appendChild(a2rPage);
          bodyEl.appendChild(shHead);
        }
        bodyEl.appendChild(pager);
        /* #1273 CHECK 2: every Shape name whole in its tile under the look (fitNames, above card()): now, when the pages are already laid
           out (a change of tab), and again whenever their width changes (the sheet opening, the window or the column resizing) */
        if (root._amNameRO) { root._amNameRO.disconnect(); root._amNameRO = null; }
        if (a2rOn && tab.key === 'shape') {
          fitNames(pager);
          if (window.ResizeObserver) {
            var nameRO = new ResizeObserver(function () { if (!pager.isConnected) { nameRO.disconnect(); return; } fitNames(pager); });
            nameRO.observe(pager); root._amNameRO = nameRO;
          }
        }
        var pageCount = Math.max(1, Math.ceil(opts.length / perPage));
        // QUEUE 51: come back to the page of this tab you were last on, not always page 1.
        var startPage = Math.min(remdPage(active), pageCount - 1);
        if (a2rPage) a2rPage.textContent = 'Page ' + (startPage + 1) + ' of ' + pageCount;
        /* A fresh pager starts at scrollLeft 0, and the browser fires a scroll event of its own while
         * scroll-snap settles the new content. That event used to reach the listener below and write
         * "page 1" over the page we were about to restore — measured: the memory read back
         * {"page":{"shape":0}} immediately after a jump to page 3. Nothing is written until the
         * restore below has run. */
        var settled = false;
        if (pageCount > 1) {
          var dots = document.createElement('div'); dots.className = 'addmenu-dots';
          var pcPager = variant === 'panel';
          /* The dots stay SPANS — decoration, exactly as they have always been. An earlier cut of this
           * change made them <button>s so a mouse could click a page. Measured, that bought nothing:
           * the mark is 6px, the button was 6x6 too (the CSS reset kept it that size so the row height
           * the fit reserves would not move), and elementFromPoint around its centre stayed on the dot
           * for only 2px in each direction. A 2px-reach click target is not a control, and shipping it
           * as a <button> also put pageCount extra items in the tab order and the accessibility tree
           * announcing themselves as buttons.
           *
           * A REAL page control lives beside them instead, and only on the PANEL (QUEUE 50/DEFECT 2).
           * The reason it had to exist: on a phone you swipe the strip, but a mouse had no gesture at
           * all — the pager answers to a HORIZONTAL scroll delta, which a wheel mouse cannot produce
           * without shift — and the fit legitimately draws 5 and 6 page Shape tabs at the smaller PC
           * bands. Pages you cannot reach are pages that do not exist. Three ways in, all mouse-only:
           *   · ‹ and › buttons, 24x24, at the ends of the row (and focusable, so Enter/Space work);
           *   · a click anywhere along the row jumps to the nearest dot — that is what gives the 6px
           *     marks a usable hit area without making them bigger or turning them into buttons;
           *   · a plain vertical wheel over the tiles turns the page.
           * The PHONE SHEET GETS NONE OF IT: `pcPager` is false for variant 'sheet', so not one node,
           * class or listener below is created there and its DOM stays byte-for-byte what it was. */
          var mkArrow = null;
          if (pcPager) {
            dots.className += ' addmenu-dots--pc';
            mkArrow = function (dir, glyph, label) {
              var b = document.createElement('button');
              b.type = 'button'; b.className = 'addmenu-pgbtn'; b.title = label;
              b.setAttribute('aria-label', label);
              b.textContent = glyph;
              b.addEventListener('click', function (ev) { ev.stopPropagation(); goTo(curPage() + dir); });
              return b;
            };
            dots.appendChild(mkArrow(-1, '‹', 'Previous page'));
          }
          for (var d = 0; d < pageCount; d++) {
            var dot = document.createElement('span');
            dot.className = 'addmenu-dot' + (d === startPage ? ' on' : '');
            dots.appendChild(dot);
          }
          if (pcPager) dots.appendChild(mkArrow(1, '›', 'Next page'));
          bodyEl.appendChild(dots);
          var markDots = function (idx) {
            var ds = dots.querySelectorAll('.addmenu-dot');
            for (var k = 0; k < ds.length; k++) ds[k].classList.toggle('on', k === idx);
            if (a2rPage) a2rPage.textContent = 'Page ' + (idx + 1) + ' of ' + pageCount;   // #1255 A2rs
          };
          var curPage = function () { return Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth)); };
          /* A direct scrollLeft, not scrollTo({behavior:'smooth'}): the strip carries
           * `scroll-snap-type: x mandatory`, so the jump lands cleanly either way, and a smooth
           * scroll's end position is not observable until its animation finishes — which is both a
           * worse thing to test and, measured, a scroll that sometimes never arrived. */
          var goTo = function (i) {
            i = Math.max(0, Math.min(pageCount - 1, i));
            if (!pager.clientWidth) return;
            pager.scrollLeft = i * pager.clientWidth;
            remPage(active, i);   // record the intent here, not via the scroll event it will
            markDots(i);               // raise — that event is coalesced and can arrive frames later
          };
          if (pcPager) {
            dots.addEventListener('click', function (ev) {
              if (ev.target.closest && ev.target.closest('.addmenu-pgbtn')) return;   // the arrows did it
              var ds = dots.querySelectorAll('.addmenu-dot');
              var bestI = 0, bestD = Infinity;
              for (var k = 0; k < ds.length; k++) {
                var r = ds[k].getBoundingClientRect();
                var dx = Math.abs(ev.clientX - (r.left + r.width / 2));
                if (dx < bestD) { bestD = dx; bestI = k; }
              }
              goTo(bestI);
            });
            // A wheel MOUSE only emits deltaY. Horizontal deltas (a trackpad swipe) are left to the
            // browser's own scrolling, exactly as before, and a wheel at either end is not swallowed
            // — it falls through so the surrounding panel can still scroll if it ever needs to.
            var wheelAt = 0;
            pager.addEventListener('wheel', function (ev) {
              if (Math.abs(ev.deltaX) >= Math.abs(ev.deltaY) || !ev.deltaY) return;
              var to = curPage() + (ev.deltaY > 0 ? 1 : -1);
              if (to < 0 || to > pageCount - 1) return;
              ev.preventDefault();
              var now = Date.now();
              if (now - wheelAt < 260) return;    // one flick of a wheel is many events; one page each
              wheelAt = now;
              goTo(to);
            }, { passive: false });
          }
          pager.addEventListener('scroll', function () {
            var idx = curPage();
            markDots(idx);
            if (settled) remPage(active, idx);   // writes only when the index actually changes
          });
          // Restore after layout — a scrollLeft against a clientWidth of 0 silently lands on page 1 —
          // and only then let the listener above start writing.
          var jump = function () {
            if (startPage > 0 && pager.isConnected && pager.clientWidth) pager.scrollLeft = startPage * pager.clientWidth;
            settled = true;
          };
          if (window.requestAnimationFrame) requestAnimationFrame(jump); else jump();
        }
      }

      /* The travelling glint marks the OPEN tab (queue 155). Ezra: "I want the effect that you have on
         the open project, like with the shiny line going around it, also on whatever you have
         selected… the main button that opens the menu." Same light, same CSS as the open project's
         card — see .hm-glint / .am-glint in styles.css; nothing is duplicated but the corner radius.
         It has to MOVE with the selection rather than be appended once: clicking a tab swaps the
         .active class in place without rebuilding the row, so a ring added at build time would be left
         behind on whichever tab happened to be open first. */
      function placeGlint() {
        var all = tabsEl.querySelectorAll('.addmenu-tab');
        for (var i = 0; i < all.length; i++) {
          var old = all[i].querySelector('.am-glint');
          if (old && old.parentNode) old.parentNode.removeChild(old);
          if (!all[i].classList.contains('active')) continue;
          FM.glintRing(all[i], 'am-glint');   // built AND fitted in one place — see FM.glintRing (queue 304)
        }
      }

      tabs.forEach(function (t) {
        var tb = document.createElement('button');
        tb.type = 'button'; tb.title = t.label;
        tb.className = 'addmenu-tab' + (t.key === active ? ' active' : ''); tb.dataset.key = t.key;
        tb.innerHTML = '<span class="addmenu-ic">' + t.icon + '</span><span class="addmenu-lbl">' + t.label + '</span>';
        tb.addEventListener('click', function () {
          root._a2rHelp = null;   // #1255 A2r: a lesson opened by a group's "?" belongs to its tab
          active = t.key;
          remTab(active);   // QUEUE 51 — this is the only place a tab is chosen by hand
          var all = tabsEl.querySelectorAll('.addmenu-tab');
          for (var i = 0; i < all.length; i++) all[i].classList.remove('active');
          tb.classList.add('active');
          placeGlint();
          drawBody();
        });
        tabsEl.appendChild(tb);
      });
      placeGlint();
      main.appendChild(tabsEl); main.appendChild(pinnedEl); main.appendChild(bodyEl);

      /* The rail is EMPTY of tools now. Text / Captions / Sketching / Custom shape moved into
       * the Elements tab (which opens first), so this row of cards would have been a duplicate of what
       * is already on screen — Ezra: "i want them moved not duplicated". The element itself stays
       * because the phone sheet hangs its ✕ here; CSS collapses it when it holds nothing, so the panel
       * gets the whole row back instead of an empty strip. */
      var side = document.createElement('div'); side.className = 'addmenu-side';
      /* NO ✕ on the phone sheet (v5.28). Ezra: "get rid of that stupid X button that's there for some
         reason and takes up heaps of needed space." It was costing the whole 88px rail on a 375px
         screen — a quarter of the width — to duplicate something you can already do four other ways:
         tap anywhere outside the sheet (app.js's tap handler, whose own comment says "so you never
         have to find the ✕"), tap the + again (it toggles), tap the grab handle, or swipe the sheet
         down. The rail is left in place but empty, and `.addmenu-side:empty { display: none }`
         collapses it, so the tiles get that width back rather than sitting beside a blank strip. */

      root.appendChild(main); root.appendChild(side);
      container.appendChild(root);
      /* drawBody() runs AFTER the mount, not before it (it used to be called while `main` was still
       * detached). QUEUE 50 measures the panel to size the tiles, and a detached subtree measures
       * 0x0 — every rect would have been zero and the fit would have silently never engaged. */
      drawBody();
      root._amRedraw = drawBody;   // for the Demo-mode listener: redraw THIS menu's current tab, in place
      /* #1273 check 2: the tab words fitted again whenever the bar's width changes (a sheet opening, the window or the column
         resizing). Its border box, not its content box: the snug bar's own padding must not call this again */
      if (window.ResizeObserver) {
        var tabRO = new ResizeObserver(function () { if (!root.isConnected) { tabRO.disconnect(); return; } fitTabs(root); });
        tabRO.observe(tabsEl, { box: 'border-box' });
      }

      /* Re-fit when the panel's box changes: dragging the timeline's top edge changes --tl-h, which
       * is Studio's band height, and resizing the window changes --insp-w. The signature guard is
       * what keeps this from looping — drawBody() changes what is INSIDE the panel, never the
       * panel's own client box, so the next callback sees the same signature and stops.
       * The previous observer is dropped FIRST: the inspector re-renders this menu on every
       * deselect, and an observer left watching a panel that never happens to resize would keep its
       * whole detached subtree alive, one per render, for the life of the session. */
      if (_fitRO) { _fitRO.disconnect(); _fitRO = null; }
      if (fitOn && host && window.ResizeObserver) {
        // queue 963: the container too — the title line above it changes height (the clip keys) without the panel moving
        var sig = host.clientHeight + 'x' + host.clientWidth + 'x' + container.clientHeight;
        var ro = new ResizeObserver(function () {
          if (!root.isConnected) { ro.disconnect(); return; }     // a re-render replaced us
          var s = host.clientHeight + 'x' + host.clientWidth + 'x' + container.clientHeight;
          if (s === sig) return;
          sig = s;
          /* #1273: A2r's panel has nothing to fit, and its height is its open tab's own, so a change of tab would draw the tab twice */
          if (root.classList.contains('addmenu--a2r')) return;
          drawBody();
        });
        ro.observe(host);
        if (container !== host) ro.observe(container);
        _fitRO = ro;
      }
    },
    // number-key shortcut targets
    TAB_KEYS: TABS.map(function (t) { return t.key; }),   // 1-5 → Elements / Shape / Media / Audio / Template (TABS order)
    // Open the Add menu on a specific tab (deselects on PC so the inspector shows it).
    openTab: function (key) {
      if (!key) return;
      _startTab = key;
      var hasSel = FM.scene && (FM.scene.selectedId || (FM.scene.selectedIds && FM.scene.selectedIds.length));
      if (hasSel && FM.selectLayer) FM.selectLayer(null);           // deselect → inspector re-renders the Add menu (reads _startTab)
      else if (FM.inspector) FM.inspector.refresh();                // already showing → re-render on the chosen tab
      var b = document.querySelector('.addmenu-tab[data-key="' + key + '"]');   // fallback: switch tab in place
      if (b && !b.classList.contains('active')) b.click();
      _startTab = null;
    },
    // Shift+1..4 → the instant rail: Text / Captions / Sketching / Custom shape.
    instant: function (i) { if (INSTANT[i]) INSTANT[i].add(); },
  };
})(window.FM);

/* #1288 (hunt MEDIUM; the logger's call, 5 Dec): THE PICTURE KEEPS CLEAR OF THE ADD CARD ON A COMPUTER. Under the look, with nothing
   chosen, Full's own panel is the detached ADD card (A2r, tools/look/layout/add.css): the inspector's column at the window's foot on
   the left, rising over the stage to show its tiles. The picture is centred in the whole stage, so at 1280 a wide project's lower
   left corner lay under the card (about 150 by 210 px of a 16:9 picture, in s70's watch pictures). Here the picture's box as the
   stylesheet centres it in the whole stage is worked out (the stage's content box, the wrap's own max width and height, the
   project's shape); when that box would reach under the card, the stage gives the card column's width up on its left
   (body.a2r-room, and --a2r-room on #stage), so the picture is fitted and centred in the room right of the column. When it would
   not (a 9:16 picture), nothing moves. With the look off, on a phone, with a layer chosen (the card is not up) or with the card
   hidden, the room is 0 and the class is off: the stage is today's to the pixel. Decided on the next frame after a change of the
   window, the look, the card's box, the stage's or the picture's (a project's new shape), and written only when the answer
   changes, so its own change cannot loop: the answer never reads the room it set. */
(function (FM) {
  'use strict';
  var queued = 0, room = 0;
  /* a max width or height as the wrap's stylesheet gives it: a percentage of the stage's content box, px, or none */
  function limit(v, of) {
    if (!v || v === 'none') return Infinity;
    var n = parseFloat(v);
    if (!isFinite(n)) return Infinity;
    return /%$/.test(v) ? n / 100 * of : n;
  }
  /* the ADD card: Full's own PC panel drawn as A2r (js/addmenu.js puts .addmenu--a2r on it only there, never on a menu with its own
     tab list), at the stage's left */
  function cardOf(sr) {
    var p = document.getElementById('inspector-panel');
    if (!p || !p.querySelector(':scope > #inspector > .addmenu--a2r')) return null;
    var cr = p.getBoundingClientRect();
    if (!(cr.width > 0 && cr.height > 0) || cr.left > sr.left + 1) return null;
    return cr;
  }
  function want() {
    var look = FM.newLook && FM.newLook.on ? FM.newLook.on() : '';
    if (!look || (window.matchMedia && !window.matchMedia('(min-width: 701px)').matches)) return 0;
    var stage = document.getElementById('stage'), wrap = document.getElementById('canvas-wrap'), P = FM.scene && FM.scene.project;
    if (!stage || !wrap || !P || !(P.width > 0 && P.height > 0)) return 0;
    /* the stage's laid out box: a slide of MO1 (the card's or a panel's, a transform on #main) may be on its first frame right now */
    var sr = stage.getBoundingClientRect(), main = document.getElementById('main'), mt = main ? getComputedStyle(main).transform : '';
    var mx = /^matrix\(([^)]+)\)$/.exec(mt || ''), tx = mx ? (parseFloat(mx[1].split(',')[4]) || 0) : 0;
    sr = { left: sr.left - tx, top: sr.top, width: sr.width, height: sr.height };
    if (!(sr.width > 0 && sr.height > 0)) return 0;
    var cr = cardOf(sr);
    if (!cr) return 0;
    var ss = getComputedStyle(stage), ws = getComputedStyle(wrap);
    var pt = parseFloat(ss.paddingTop) || 0, pb = parseFloat(ss.paddingBottom) || 0, pr = parseFloat(ss.paddingRight) || 0;
    /* the whole stage's content box: clientWidth holds the room's own padding, so the answer is the same with the room on or off */
    var W = stage.clientWidth - pr, H = stage.clientHeight - pt - pb, a = P.width / P.height;
    if (!(W > 0 && H > 0)) return 0;
    var pw = Math.min(limit(ws.maxWidth, W), limit(ws.maxHeight, H) * a, W), ph = pw / a;
    var x0 = sr.left + stage.clientLeft + (W - pw) / 2, y0 = sr.top + stage.clientTop + pt + (H - ph) / 2;
    var under = x0 < cr.right - 0.5 && x0 + pw > cr.left + 0.5 && y0 < cr.bottom - 0.5 && y0 + ph > cr.top + 0.5;
    return under ? Math.max(0, Math.round(cr.right - sr.left - stage.clientLeft)) : 0;
  }
  function decide() {
    queued = 0;
    var stage = document.getElementById('stage');
    if (!stage || !document.body) return;
    var w = want();
    if (w === room && document.body.classList.contains('a2r-room') === (w > 0)) return;
    room = w;
    stage.style.setProperty('--a2r-room', w + 'px');
    document.body.classList.toggle('a2r-room', w > 0);
    /* the picture's new box: its backing store, the overlays laid on it and the preview's scale, as a resize of the stage does */
    try { if (FM.resizeCanvas) FM.resizeCanvas(); } catch (e) {}
    try { if (FM.canvasEdit && FM.canvasEdit.stageResized) FM.canvasEdit.stageResized(); } catch (e) {}
    try { if (FM.refreshPreviewScale) FM.refreshPreviewScale(); } catch (e) {}
  }
  function soon() { if (!queued) queued = window.requestAnimationFrame ? window.requestAnimationFrame(decide) : setTimeout(decide, 16); }
  /* The picture's MOTION while it stands in the room (a layer chosen, deselected, or a B4r panel opened from the ADD card) is in the lines
     of those slides (#1305: js/inspector.js fullSet and fullSlide, js/fx-browser.js b4r and b4rSlide): each reads room() before its step,
     asks now() inside it, and slides the picture by what is left. */
  function watch() {
    window.addEventListener('resize', soon);
    window.addEventListener('fm-look', soon);
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(soon);
      ['inspector-panel', 'stage', 'canvas-wrap'].forEach(function (id) { var el = document.getElementById(id); if (el) ro.observe(el); });
    }
    soon();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch, { once: true });
  else watch();
  /* the suite: decide at once, and the room the stage gives up (px, 0 when none) */
  FM.a2rRoom = { now: decide, room: function () { return room; } };
})(window.FM);
