/* FreeMotion — Effect registry. The single source of truth the effects list, per-effect editor and the
 * Add-Effect browser all read. It DERIVES from FM.EFFECTS (compositor.js) — it never renames storage keys
 * and never replaces the catalog, so the compositor / AI validators keep working untouched. Adding a new
 * effect = add to FM.EFFECTS + a compositor render branch + a CATEGORY_OF entry; everything here derives. */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  // type -> category. Every existing effect is assigned. New categories appear as effects fill them.
  const CATEGORY_OF = {
    brightness: 'color', contrast: 'color', saturate: 'color', hue: 'color',
    grayscale: 'color', sepia: 'color', invert: 'color', tint: 'color',
    glow: 'color', vignette: 'color', duotone: 'color',
    blur: 'blur',
    rgbsplit: 'distort', pixelate: 'distort', mirror: 'distort',
    posterize: 'proc', threshold: 'proc',
    chromakey: 'matte', lumakey: 'matte',
    // batch 1
    gamma: 'color', temperature: 'color',
    solarize: 'stylize', noise: 'proc', scanlines: 'stylize',
    // batch 2
    vibrance: 'color', thermal: 'color',
    sharpen: 'blur', dither: 'stylize', halftone: 'drawing',
    // batch 3 — geometric warps
    wave: 'distort', ripple: 'distort', twirl: 'distort', bulge: 'distort',
    // batch 4
    edge: 'drawing', emboss: 'drawing', exposure: 'color', fisheye: 'distort',
    // batch 5
    kaleidoscope: 'distort', zoomblur: 'blur', glitch: 'stylize', crt: 'stylize',
    // batch 6
    boxblur: 'blur', spinblur: 'blur', gradientmap: 'color', colorize: 'color', checker: 'proc', grid: 'proc',
    // batch 7
    mosaic: 'blur', lensblur: 'blur', polarcoords: 'distort', bend: 'distort', glass: 'distort', dots: 'proc',
    // batch 8
    lightglow: 'color', longshadow: 'color', halftonelines: 'drawing', clouds: 'proc', rays: 'proc', stripes: 'stylize',
    // batch 9
    darkglow: 'color', stroke: 'drawing', smoothedges: 'drawing', blocknoise: 'proc', starfield: 'proc', curl: 'distort',
    filmgrain: 'stylize',
    // batch 10
    bumpmap: 'color', edgeglow: 'drawing', contourlines: 'drawing', grunge: 'proc', iridescence: 'color', fractalwarp: 'distort',
    // batch 11 (multi-param)
    motionblur: 'blur', colorbalance: 'color', highlightsshadows: 'color', tiltshift: 'blur',
    // batch 12
    dropshadow: 'stylize', chromaticaberration: 'distort', innerglow: 'drawing', unsharpmask: 'blur', hextiles: 'distort', linstreaks: 'blur',
    // batch 13 (opacity / visibility)
    blink: 'opacity', flicker: 'opacity', pulseopacity: 'opacity', dissolve: 'opacity', blockdissolve: 'opacity',
    flashdark: 'opacity',   // queue 349 — sits with its family, though it is the only one that leaves alpha alone
    // batch 14 (matte / mask / key)
    wipe: 'matte', radialwipe: 'matte', solidmatte: 'matte', mattechoker: 'matte', mattefringe: 'matte',
    // batch 15 (repeat / tiling)
    gridrepeat: 'repeat', linearrepeat: 'repeat', radialrepeat: 'repeat', mirrortile: 'repeat', scatterarray: 'repeat',
    // batch 16 (other / color / proc / drawing)
    channelremap: 'color', gradientoverlay: 'color', lensflare: 'proc', roughenedges: 'drawing', hexarray: 'proc',
    // batch 17 (drawing / blur / proc)
    electricedges: 'drawing', glowscan: 'drawing', spinstreaks: 'blur', fractalridges: 'proc', smoothbevel: 'drawing',
    // batch 18 (blur / proc / distort / drawing)
    zoomstreaks: 'blur', innerblur: 'blur', contourstrips: 'proc', innerpinch: 'distort', crosshatch: 'drawing',
    // batch 19 (text)
    counter: 'text', textprogress: 'text', textrandomizer: 'text', textspacing: 'text', texttransform: 'text', timecode: 'text',
    textcurve: 'text', textreverse: 'text', textrepeat: 'text', textpad: 'text',
    // batch 20 (cinematic grades + framing)
    bleachbypass: 'color', tealorange: 'color', crossprocess: 'color', lightleak: 'color', letterbox: 'stylize', border: 'drawing',
    // batch 21
    faded: 'color', nightvision: 'stylize', sketch: 'drawing', roundcorners: 'stylize', liquidglass: 'stylize',
    // batch 22 (3D — textured-mesh solids)
    cube3d: 'threed', box3d: 'threed', cylinder3d: 'threed', sphere3d: 'threed', ellipsoid3d: 'threed',
    torus3d: 'threed', ring3d: 'threed', pyramid3d: 'threed', octahedron3d: 'threed', hexprism3d: 'threed',
    starprism3d: 'threed', starpoly3d: 'threed', heart3d: 'threed', hollowbox3d: 'threed', axiscross3d: 'threed',
    pagecurl: 'threed', fliplayer: 'threed', rasterextrude: 'threed',
    // batch 23 (move / transform)
    wiggle: 'move', shake: 'move', swing: 'move', spin: 'move', pulse: 'move', drift: 'move', orbit: 'move',
    // batch 24
    squeeze: 'distort', tiles: 'repeat',
    motionflow: 'blur',   // content-aware motion blur (temporal)
    objectblur: 'blur',   // the layer's OWN movement, was layer.motionBlur (queue 335)
    copybg: 'stylize',    // copy the backdrop below into this layer
    magnifybg: 'stylize', // …and the same copy through a lens
    fillbehind: 'blur',  // …and the third of the family: fill the frame AROUND the layer with a blurred copy of it

    // batch 26 (parity fill-ins)
    softglow: 'color', replacecolor: 'color', spotcolor: 'color', fourcolor: 'color', spectralmap: 'color',
    radialshadow: 'color', voronoi: 'proc', tunnel: 'distort',
    // batch 27
    touchup: 'matte',     // Remove Object — content-aware rectangular fill (delogo-style)
    // batch 28 (more Distortion/Warp + Procedural + Color parity)
    turbulentdisplace: 'distort', stretchseg: 'distort', tileshift: 'distort', tilerotate: 'distort', wrapshift: 'distort',
    palettemap: 'color', lightning: 'proc',
    // batch 29 (layer-referencing displacement)
    displacemap: 'distort', polardisplace: 'distort',
    // batch 30 (procedural particle system)
    particles: 'proc',
    // batch 31 (the two grading gaps)
    levels: 'color', halation: 'color',
    // batch 32 (time + impact)
    framestutter: 'stylize', shockwave: 'distort',
    // batch 33 (manga lines + the HSL panel)
    speedlines: 'proc', hslbands: 'color',
    // batch 34 (the scan bar + a key that survives bad lighting)
    timewarp: 'stylize', chromakeypro: 'matte',
    // batch 35 (the compositing shot)
    lightwrap: 'matte',
    // batch 36 (disintegrate + tape damage)
    dispersion: 'opacity', vhstape: 'stylize',
    // batch 37 (the last two off the build table)
    compresscrunch: 'stylize', temporaldenoise: 'blur',
    // batch 38 (round 11 opens)
    lensdistort: 'distort', pixelsort: 'stylize', lumamatte: 'matte', compoundblur: 'blur', matchgrade: 'color',
    // batch 39 (the frame edges become solid)
    squish: 'distort',
    // batch 40 (queue 911, Snow & Rain). It shipped written into batch 33's line above, and this object's ORDER is
    // the NEW row (FX_FEATURED reads it backwards), so the newest effect never appeared there (queue 913).
    weather: 'proc',
    // batch 41 (hunt/new-effects-1, E1): six beginner favourites
    huecycle: 'color', softskin: 'blur', oilpaint: 'stylize', glitter: 'stylize', censor: 'blur', popart: 'color',
    // batch 42 (#966 §B, hunt/fxnew-echo): B3 Time Echo — the layer's own past, beside Trail in Repetition; B6 Star Shine —
    // rays out of the highlights, with the glows in Colouring
    timeecho: 'repeat', starglow: 'color',
    // batch 43 (#966 §B18–B20, hunt/fxnew-colour): the grading tools every grading app has
    colorwheels: 'color', tonecurve: 'color', hslmixer: 'color',
    // batch 44 (#966 backlog §B: B2 and B15, hunt/fxnew-looks): a batch of its own after E1, so the newest lead the New row (queue 913.8)
    colorflash: 'opacity', shapewipe: 'matte',
    // batch 45 (#966 B7, hunt/fxnew-damage): projector wear as one effect — a batch of its own, so it sits near the head of the NEW row (this object read backwards)
    filmdamage: 'stylize',
    // #966 B9 (hunt/fxnew-karaoke): karaoke captions. Text-only, so it never joins the NEW row (FX_FEATURED skips TEXT_ONLY below) —
    // no batch of its own, and written above the newest batch so this object's last line stays the effect that leads the NEW row
    wordhighlight: 'text',
    // #966 B41 (hunt/pile-odometer, ported from the ChatGPT pile 93dceac1): Odometer Roll. Text-only like Word Highlight, so it never
    // joins the NEW row either — written here, above the newest batch, for the same reason
    odometer: 'text',
    // batch 46 (#966 §B, hunt/fxnew-spectrum): B11 the Music Visualiser — bars that move to the sound, with the generators
    audiospectrum: 'proc',
    // batch 47 (#966 §B26, hunt/fxnew-clarity): Clarity & Dehaze — local contrast and haze, with the grades
    clarity: 'color',
    // batch 48 (#966 §B33, hunt/fxnew-bwmix): Black & White Mixer — how bright each colour turns in grey, with the grades
    bwmixer: 'color',
    // batch 49 (#966 §B31, hunt/fxnew-cartoon): Cartoon — smoothed flat colour, shading in steps and ink outlines, with the looks
    cartoon: 'stylize',
    // batch 50 (#966 §B27, hunt/fxnew-blinds): Venetian Blinds — the layer through slats, beside the wipes in Keying
    blinds: 'matte',
    // batch 51 (#966 §B28, hunt/fxnew-radiowaves): Radio Waves — rings sent out from a point, with the generators
    radiowaves: 'proc',
    // batch 52 (#966 §B29, hunt/fxnew-lensmag): Lens Magnifier — a magnifying glass on the layer, beside Pinch / Bulge in Warping
    lensmag: 'distort',
    // batch 53 (#966 §B30, hunt/fxnew-circarray): Circle Array — copies of the layer round a circle, beside Trail and Scatter Array
    circlearray: 'repeat',
    // batch 54 (#966 §B17, hunt/fxnew-datamosh): Datamosh Bloom — the old picture dragged along the footage's movement, with Pixel Sort and
    // Glitch in Stylize
    moshbloom: 'stylize',
    // batch 55 (#966 §B49, hunt/fxnew-splittone): Split Toning — a colour into the shadows and another into the highlights, with the grades
    splittone: 'color',
    // batch 56 (#966 §B39, hunt/pile-gradientwipe, ported from the pile's 3e591a41): Gradient Wipe — the layer revealed in a map's brightness order, beside the wipes in Keying
    gradientwipe: 'matte',
    // batch 57 (#966 §B38, hunt/pile-fractalnoise, ported from the pile's fcda7fd2): Fractal Noise — layered noise in four patterns, with the generators
    fractalnoise: 'proc',
    // batch 58 (#966 §B53, hunt/pile-deflicker, ported from the ChatGPT pile's 0cdc6732): Deflicker — beside Temporal Denoise, the other
    // effect that works across frames
    deflicker: 'blur',
    // batch 59 (#966 §B37, hunt/pile-laser): Laser Beam — a straight glowing beam between two points, with the generators
    laserbeam: 'proc',
    // batch 60 (#966 §B40, hunt/pile-titlewarp, ported from the pile's 01d2f034): Title Warp — a title bent inside its own box, beside Wave
    titlewarp: 'distort',
    // batch 61 (#966 §B54, hunt/pile-spill): Spill Suppressor — the screen's green or blue taken back off a keyed subject, beside the keys
    spillsuppressor: 'matte',
    // batch 62 (#966 §B51, hunt/pile-autograde, ported from the ChatGPT pile's 5a5c0391): Auto Grade — black, white and colour from the
    // picture itself, with the grades
    autograde: 'color',
    // batch 63 (#966 §B10, hunt/966-new, ported by #1175): Bokeh Lights — soft out-of-focus lights drifting over the frame, with the generators
    bokeh: 'proc',
    // batch 64 (#966, hunt/966-new, ported by #1175): ASCII Art — the picture redrawn as text characters, with the looks in Stylize. The
    // newest, so it leads the NEW row
    asciiart: 'stylize',
    filter: 'stylize',   // the filter CONTAINER (queue 113) — hidden from the browser, see `hidden` below
  };

  // Display order + labels. Only categories that currently have effects are listed (no empty banners).
  const CATEGORY_LABELS = {
    color: 'Colouring',          // queue 288 — "Change colour and light effect menu to just Colouring"
    blur: 'Blur',
    /* FOUR RENAMES, ALL HIS (queue 446), across four separate messages:
       · "Distortion and warp to warping"
       · "Change procedural to generative"
       · "Chang the repeat menus name to repetition"
       · "Change the name of Matt/mask/key to whatever you thinks best instead of that" — my choice,
         and the choice is KEYING. A slash-triple is three words for one idea and reads like a
         glossary; matte, mask and key are the same act named by three trades. "Keying" is the one
         these effects actually DO — cutting one thing out of another by a property — and it is a verb,
         which is what the rest of this list is drifting toward (Warping, Colouring, Drawing). */
    distort: 'Warping',
    proc: 'Generative',
    matte: 'Keying',
    drawing: 'Drawing / Edge',
    move: 'Shakes / Movement',   // his name for it (queue 332 clause 2)
    repeat: 'Repetition',
    stylize: 'Stylise',
    threed: '3D',
    opacity: 'Opacity / Visibility',
    text: 'Text',
    /* "Other" is GONE (queue 289). Ezra: "Just put the effects from the other menu into menus that
       would fit them and get rid of the other menu."
       It held three, and one of those never showed: Channel Remap (whose every mode is a colour
       operation — Swap R/B, Hue Invert, Swap Sat/Val) went to Colouring; Fill Behind went to Blur,
       because a heavy blur IS the effect and "blurred background" is what someone would go looking
       under; and the Filter CONTAINER is `hidden: true`, so it never appeared in the browser at all —
       it is parked in Stylize, which is what a filter is, purely so its key resolves.
       The label and the order entry are removed rather than left empty: the browser only lists
       categories that have effects, so a leftover key would be invisible until something landed in it
       by accident and the menu he asked to delete came back. */
  };
  /* THE ORDER IS OURS, NOT [THE REFERENCE APP]'S (#954). His words, 1 Sep: *"i want every effect to be named different to what it is
     in [the reference app] and also have different ordering to avoid getting taken down by [the reference app] for copying"*. [the reference app]'s own
     order is published nowhere reachable, so ours is changed anyway, as drawn on the 26 Sep sheet (tools/design/954-options.html)
     and decided 11 Oct (#1130): Colouring stays first, Keying moves up beside it, the rest are reshuffled. Was: color, blur,
     distort, proc, stylize, drawing, move, repeat, matte, opacity, text, threed. Every effect keeps its own category. */
  const CATEGORY_ORDER = ['color', 'matte', 'blur', 'stylize', 'drawing', 'distort', 'move', 'repeat', 'proc', 'threed', 'text', 'opacity'];

  // chromakey/lumakey only affect media (video/image) layers — they run in the media draw path.
  // (vignette WAS here, but v2.86 gave non-media layers a comp-space PIXEL_FX.vignette, so the
  // add-flow gate would now block a working effect.)
  const MEDIA_ONLY = { chromakey: 1, lumakey: 1 };
  // Text effects transform a text layer's displayed string / letter-spacing — only valid on text layers.
  const TEXT_ONLY = { counter: 1, textprogress: 1, textrandomizer: 1, textspacing: 1, texttransform: 1, timecode: 1,
                      textcurve: 1, textreverse: 1, textrepeat: 1, textpad: 1, wordhighlight: 1, odometer: 1 };
  // An adjustment layer grades the already-composited frame below it. compositor.applyAdjustment can
  // ONLY apply: CSS-filter effects (effectFilter) + the PIXEL_ADJ whole-frame grades + pixelate.
  // Every other effect (geometry warps, the rest of the pixel/text passes) is accepted but renders
  // nothing on an adjustment layer — a silent no-op — so this whitelist gates them out. (#6)
  /* #482 polish 5.1: the colour grades that are POINT OPS in PIXEL_FX — each pixel from its own value, nowhere in the frame
     mattering — grade an adjustment layer too (compositor PIXEL_ADJ runs them on the snapshot, as it runs Levels). Left out
     on purpose: vignette, gradientoverlay, lightleak, filmgrain, nightvision, dither and fourcolor are drawn from WHERE a
     pixel sits, and a zoomed preview's snapshot is only the slice on screen (queue 690) — they need the frame's geometry
     handed to them first. Two that ARE here still need the whole frame when zoomed in (#482 5.1 review): Highlights &
     Shadows' Local radius reads up to 1.2 x its radius around each pixel, past the slice's 18% margin, and Gradient Map's
     Dither lays its pattern from the buffer's corner. So while a shown adjustment layer carries either, the preview does
     not crop (compositor FM.adjNeedsFrame, app.js previewCrop). */
  const ADJ_OK = {
    blur: 1, brightness: 1, contrast: 1, saturate: 1, hue: 1, grayscale: 1, sepia: 1, invert: 1, glow: 1,
    posterize: 1, tint: 1, threshold: 1, duotone: 1, rgbsplit: 1, pixelate: 1, levels: 1,
    exposure: 1, gamma: 1, temperature: 1, vibrance: 1, colorbalance: 1, highlightsshadows: 1, hslbands: 1, channelremap: 1,
    bleachbypass: 1, tealorange: 1, crossprocess: 1, faded: 1, gradientmap: 1, colorize: 1, thermal: 1, spectralmap: 1,
    palettemap: 1, replacecolor: 1, spotcolor: 1, solarize: 1,
    colorwheels: 1, tonecurve: 1, hslmixer: 1,   // #966 B18–B20: point operations, run on the snapshot by compositor PIXEL_ADJ like the grades above
    /* #966 B26 Clarity & Dehaze: NOT a point operation — it reads about its Radius around each pixel — but it reads only colour,
       never where a pixel sits, so on the snapshot it grades exactly as on a clip. Like Local radius it reaches past a zoomed
       slice's margin, so FM.adjNeedsFrame keeps the preview whole while a shown adjustment layer carries it. */
    clarity: 1,
    bwmixer: 1,   // #966 B33 Black & White Mixer: a point operation, run on the snapshot by compositor PIXEL_ADJ like B18–B20
    // #966 B49 Split Toning: a point operation, run on the snapshot by compositor PIXEL_ADJ like B18–B20
    splittone: 1,
    spillsuppressor: 1,   // #966 B54 Spill Suppressor: a point operation, run on the snapshot by compositor PIXEL_ADJ like B18–B20
    /* #966 B51 Auto Grade: not a point operation either — it measures the whole frame and keeps a smoothing history (applyPixelFx hands
       it its effect) — but on the snapshot that is exactly what it is for: one grade for everything below. FM.adjNeedsFrame keeps a
       zoomed preview whole while a shown adjustment layer carries it, so a slice never measures only what is on screen. */
    autograde: 1,
  };

  // Effects to feature in the carousel. STANDING RULE (Ezra, 2026-07-11): most recently
  // added/updated effects lead — prepend on every effect add/update, trim from the tail (~12 max).
  // ONE EXCEPTION, found by the suite at v8.98 and walked into AGAIN at v9.03 (the text effects
  // that time — so the comment did not save me and the test did): nothing from MEDIA_ONLY or TEXT_ONLY belongs
  // here. The carousel does not filter by appliesTo — it offers every card and `guardedAdd`
  // refuses with a toast — so a media-only effect at the head of the row is two cards that a
  // shape or text layer can only answer with 'That effect needs a video or image layer'.
  /* FEATURED CARRIES NO NAME THAT IS ALSO A FILTER (queue 318). Ezra: *"in the effects menu filters
   * are showing up in the featured menu"*. Strictly they were not — `tealorange`, `faded`,
   * `bleachbypass` and `crossprocess` are single colour EFFECTS here — but each of them is ALSO the id
   * of a ready-made filter that leads with the same name, so the carousel was showing four tiles called
   * Teal & Orange, Faded Film, Bleach Bypass and Cross Process on a tab whose whole job is to not be
   * the Filters tab. From the outside that is filters in the featured row, and he is right that it is
   * wrong. Replaced with visual effects that have no filter twin; all four are still one search or one
   * category away, and still inside the filters that use them.
   * The browser ALSO refuses any featured id that names a filter — see fx-browser.js — because this
   * list is the kind that gets appended to, and the collision is invisible until someone reads both
   * files at once. */
  /* THE FEATURED ROW IS DERIVED (queue 745, hunt MEDIUM #28). The standing rule above — newest first, prepend on every add,
     trim to ~12 — was a hand-written list that nobody had prepended to since batch 26 while batches 27–39 shipped. Newest
     first is CATEGORY_OF's insertion order read backwards (every batch is appended there, under its own comment), so the
     row is read from it: hidden effects, media-only / text-only ones (the v8.98 lesson above), effects that apply to one
     layer type, and ids that are also ready-made filters (the clash the fx-featured tests pin) are skipped; twelve lead.
     Lazy, because REG and FM.filters are built after this line. */
  Object.defineProperty(FM, 'FX_FEATURED', { configurable: true, enumerable: true, get: function () {
    return Object.keys(CATEGORY_OF).reverse().filter(function (k) {
      var r = REG[k];
      if (!r || r.hidden) return false;
      if (MEDIA_ONLY[k] || TEXT_ONLY[k]) return false;
      if (r.appliesTo && r.appliesTo !== 'all') return false;
      if (FM.filters && FM.filters.get && FM.filters.get(k)) return false;
      return true;
    }).slice(0, 12).concat(FM._fxFeaturedPlant || []);   // queue 787: a suite seam. The 318 guard test used to push onto this
    // getter's result — a throwaway array since v15.39 — so fx-browser's filter-clash guard was never driven. A plant lands
    // PAST this getter's own clash skip, so the only thing between it and a rendered tile is that guard.
  } });

  // Segment options are written two ways in FM.EFFECTS: as [value, label] pairs, or as a bare label
  // list where the index IS the value. Normalize to pairs HERE, once — the UI indexes opt[0]/opt[1],
  // and a bare string quietly indexes into the string itself ('Off'[0] === 'O', 'Off'[1] === 'f'),
  // which shipped Tiles with buttons labelled "f"/"n" that wrote parseFloat('O') = NaN.
  function normOptions(opts) {
    return (opts || []).map(function (o, i) { return Array.isArray(o) ? o : [i, o]; });
  }

  // Normalize a raw FM.EFFECTS def into the richer param[] schema (keeping real storage keys).
  function paramsOf(def) {
    const out = [];
    if (Array.isArray(def.params)) {
      // multi-param effects: a `params` array on the def — each a range control, or a segmented
      // choice when the entry carries `options` (e.g. Motion Blur (Content) styles).
      def.params.forEach(function (pp) {
        // `toggle` is a tick box, not a two-button segment: it reads as ON/OFF rather than as a choice
        // between two equal options, which matters when the thing it switches on overrides other controls.
        /* #1246 U11: A LAYER PICKER INSIDE `params` (Cube's faces). The def-level `layer: true` can make only the one key, `source`;
           `layerPick` gives a picker its own key. The same row as `source` (type 'layer': the inspector's picker, the load sanitiser's
           string check, the AI vocabulary), and FM.fxRefKeys (js/scene.js) hands every remap site its key. Empty = the effect's own
           choice for "nothing picked", named by selfLabel. */
        if (pp.layerPick) out.push({ key: pp.key, label: pp.label, type: 'layer', default: '', keyframable: false, selfLabel: pp.selfLabel || 'None' });
        else if (pp.toggle) out.push({ key: pp.key, label: pp.label, type: 'toggle', default: pp.def, legacy: pp.legacy, note: pp.note || '', keyframable: false });
        /* A COLOUR ROW INSIDE `params` (#482 polish 1.5, Faded Film's Fade colour). The def-level colour flags can only make
           keys named color…color4; `swatch` gives a colour its own key. It is the same row as every effect colour (type
           'color', keyframable), so the inspector, the load sanitiser (safeColor) and the AI vocabulary need nothing new. */
        /* …and it can be gated like a slider (#482 polish 6.1, Vignette's Colour only counts under Mode Colour): overriddenBy and
           liveWhen ride this copy too, or the row would look live in Darken and Lighten, where it does nothing. */
        else if (pp.swatch) { const sw = { key: pp.key, label: pp.label, type: 'color', default: pp.def || '#ffffff', keyframable: true, follows: pp.follows || '' }; if (pp.overriddenBy) { sw.overriddenBy = pp.overriddenBy; sw.liveWhen = pp.liveWhen; } out.push(sw); }
        // `legacy` is the value the RENDERER falls back to when the key is absent, which is not always
        // the schema default (byte-identity: an old instance must keep rendering as it always did).
        // The UI needs it so the highlighted button matches what actually draws.
        // overriddenBy/liveWhen ride a SEGMENT too since queue 904 (Tiles' Repeat is dead in Grid) — this copy is a
        // whitelist, and a field not named here is silently dropped, which is how liveWhen was lost once already.
        else if (pp.options) out.push({ key: pp.key, label: pp.label, type: 'segment', options: normOptions(pp.options), default: pp.def, legacy: pp.legacy, keyframable: false, overriddenBy: pp.overriddenBy || '', liveWhen: pp.liveWhen, liveAbove: pp.liveAbove, note: pp.note || '', showWhen: pp.showWhen, sets: pp.sets });   // note: queue 904 (Number Roll)   // showWhen: #482 15.5 (rowShown)   // sets: #966 B33 (below)   // liveAbove: #966 opts8 (below)
        /* `liveAbove` on a SEGMENT (#966 opts8, Mosaic's Gap shows): a choice that does nothing while a slider is at 0 — there is no gap
           to fill — greys out the way a slider gated by a level does (markOverridden reads it on any row). Only set where declared, so
           every other choice row carries it undefined, as before. */
        /* `sets` (#966 B33, Black & White Mixer's Colour filter): a choice that WRITES other controls in the same tap — inspector
           fxSegment already applies it (#482 polish 7.4, Telephone's Style, through the audio bridge afxParam). This copy is a
           whitelist, so without naming it here a visual effect's `sets` would silently not exist and the tap would only light
           the button. Only set where declared; every other segment row is unchanged. */
        // A RANGE carries `legacy` for the same reason a segment does: an absent key renders at the
        // renderer's fallback, which for a param added to an existing effect is the value that effect
        // used to hardcode — not the new schema default. Without this the panel shows Edge Glow's
        // Radius as 8 on an instance the kernel is drawing at 3.
        else out.push({ key: pp.key, label: pp.label, type: 'range', min: pp.min, max: pp.max, step: pp.step, default: pp.def, legacy: pp.legacy, unit: pp.unit || '', keyframable: true, overriddenBy: pp.overriddenBy || '', liveWhen: pp.liveWhen, liveAbove: pp.liveAbove, q: pp.q, needs: pp.needs || '', note: pp.note || '', follows: pp.follows || '', alsoGate: pp.alsoGate, liveAlso: pp.liveAlso, liveAlsoText: pp.liveAlsoText, adjNo: pp.adjNo ? 1 : 0, showWhen: pp.showWhen, retired: pp.retired, followScale: pp.followScale });   // alsoGate: #482 6.3 review (a second control that switches this one off)   // note: queue 904 — Tile Grid's '0 = same as columns' was dropped here, so a new grid read 'Rows 0'   // liveAbove: queue 904   // needs: queue 904   // adjNo: #482 15.2 (see deadRowWhy)   // showWhen: #482 15.5 (see rowShown)
        /* `follows` on a SLIDER (#482 polish 2.1, Wiggle's Vertical amount) is the colour rule of polish 1.2: ABSENT, the value
           is the slider it names. makeInstance and the render-time fill both skip it, and the inspector shows the followed
           value until he moves this one — this copy is a whitelist, so a field not named here would simply not exist. */
        /* `followScale` (#904, Blink's Rate): absent, the value is the followed slider TIMES this — Blink's `hz` is its old `rate`
           halved, because `rate` ran at half what it said. Only set where declared; every other following slider is ×1.
           `retired` (#904, Flash's Darkest and Blink's old Rate): a control taken OUT of the panel whose stored value still draws.
           It stays in this list so the load sanitiser keeps it, the fill and makeInstance treat it as before and the collab schema
           sees it; rowShown leaves its row out, and it is no search word, no AI word and no audio-reactive target. */
        /* `q` is the ruler's NOTCH, and it has to survive this copy for exactly the reason `liveWhen`
           does — see the warning immediately below, which was written when an option added at the
           declaration was silently dropped here. It forces how far a drag moves the value: the strip
           is pushed at 7px per notch, so a param whose notch is its own step feels coarse when that
           step is large relative to what the effect does. Queue 559 (the wipes) is the second use;
           the Speed slider (queue 455) was the first. */
        /* `liveWhen` has to survive this copy or it does not exist (queue 482). This normaliser
           rebuilds every param as a fresh object listing the keys it knows, so an option added at
           the declaration is silently dropped here — which is what happened first time: the panel
           kept using the old truthy test and the slider stayed locked in its own mode. */
        /* `ovrText` (#1175, ASCII Art's Picture brightness): the greyed note's whole sentence, said in place of the one
           markOverridden builds. Only set where declared, on the row just made for it, so every other row is the object it was. */
        if (pp.ovrText && out.length && out[out.length - 1].key === pp.key) out[out.length - 1].ovrText = pp.ovrText;
        // `percent` (#1346, FM.fxUnitOf below): an amount stored 0 to 1 and shown in percent. Only set where declared, as ovrText is.
        if (pp.percent && out.length && out[out.length - 1].key === pp.key) out[out.length - 1].percent = true;
      });
    } else if (def.options) {
      out.push({ key: def.param, label: def.label, type: 'segment', options: normOptions(def.options), default: def.def, legacy: def.legacy, keyframable: false });
    } else if (def.param) {
      out.push({ key: def.param, label: def.label, type: 'range', min: def.min, max: def.max, step: def.step, default: def.def, unit: def.unit || '', keyframable: true });
      if (def.percent) out[out.length - 1].percent = true;   // #1346, as a row of `params`
    }
    // a source-layer picker (Displacement Map): stores another layer's id. First in the list so it
    // reads top-down "pick a map, then how much". Value is a plain string id — persists (no leading _).
    if (def.layer) {
      const lp = { key: 'source', label: def.layerLabel || 'Source', type: 'layer', default: '', keyframable: false, selfLabel: def.layerSelf };   // layerSelf: what the empty choice means for THIS effect (Squish: 'None', queue 539)
      /* `audio` (#966 B11): the picker lists only clips that can carry sound — the Music Visualiser listens to one, and a shape
         or a photo in that list would be a choice that draws nothing. Only set where declared, so every other picker is the
         object it always was. */
      if (def.layerAudio) lp.audio = true;
      out.unshift(lp);
    }
    /* ⚠️ COLOURS KEYFRAME (queue 555). Ezra: "Colours for every effect like gradient overly should be
       key frame able" — a screenshot of Gradient Overlay where Amount carries a ◆ and the two colour
       stops carry nothing. These were `keyframable: false` while BOTH halves of the machinery already
       existed: FM.evalProp has interpolated '#rrggbb' keyframes channel-wise for months, and the
       inspector's `kfColorRow` (the colour row with a diamond) was already serving stroke and shadow.
       Only effect colours were wired to a plain row and flagged off. ai-ops still gates itself on
       `type === 'range'`, so the AI vocabulary is unaffected by this. */
    /* `colorGate` (#482 polish 6.2): the first colour row gated like color3's — Light and Soft Glow's Glow colour does nothing
       while Colour from is Source colour, so the row greys out and says why. Set on those two only. */
    /* …or dead at one value of a SLIDER (#482 polish 10.7, Hexagon Tiles' Grout colour does nothing while Grout is 0): `deadAt`,
       the audio rows' gate, which markOverridden already judges over every keyframe. */
    if (def.color) { const c1 = { key: 'color',  label: def.colorLabel  || 'Colour',   type: 'color', default: def.defColor  || '#ffffff', keyframable: true }; if (def.colorGate) { c1.overriddenBy = def.colorGate.by; c1.liveWhen = def.colorGate.when; if (def.colorGate.deadAt !== undefined) { c1.deadAt = def.colorGate.deadAt; c1.deadAtText = def.colorGate.deadAtText; } } out.push(c1); }
    /* `follows` (#482 polish 1.2, Light Leak's Leak edge): a colour that, ABSENT, is the colour it names. makeInstance leaves it
       out so a new instance keeps following, and the inspector's row shows the followed colour until he picks one. */
    /* `followMix` (#482 polish 11.6 review): a following colour the kernel draws pushed that far toward white — Lightning's Core
       is its bolt colour 80 % to white — so the row can SHOW what is drawn while it has no value of its own (followedColour). */
    if (def.color2) {
      const c2 = { key: 'color2', label: def.color2Label || 'Colour 2', type: 'color', default: def.defColor2 || '#ffffff', keyframable: true, follows: def.color2Follows || '', followMix: def.color2FollowMix || 0 };
      /* `color2Gate` (#966 B11): colorGate for the second colour — the Music Visualiser's Top colour only counts in Gradient. Set
         only where declared, so every other second-colour row is unchanged. …Or dead at one value of a slider, as the first colour's
         colorGate can be (#966 B49: Split Toning's Highlights colour does nothing while Highlights is 0) — also only where declared. */
      if (def.color2Gate) { c2.overriddenBy = def.color2Gate.by; c2.liveWhen = def.color2Gate.when; if (def.color2Gate.deadAt !== undefined) { c2.deadAt = def.color2Gate.deadAt; c2.deadAtText = def.color2Gate.deadAtText; } }
      out.push(c2);
    }
    /* A THIRD COLOUR THAT BELONGS BETWEEN THE OTHER TWO, AND ONLY COUNTS IN ONE MODE (#482 5.6, Gradient Map's Midtones).
       `color3After` puts the row after the colour it names, so the panel reads Shadows, Midtones, Highlights rather than
       ending on the middle one; `color3Gate` is overriddenBy/liveWhen for a colour row, so Midtones greys out and says why
       while the map has two colours. Neither is set on Four-Colour Gradient or Palette Map, whose rows are unchanged. */
    if (def.color3) {
      const c3 = { key: 'color3', label: def.color3Label || 'Colour 3', type: 'color', default: def.defColor3 || '#ffffff', keyframable: true };
      if (def.color3Gate) { c3.overriddenBy = def.color3Gate.by; c3.liveWhen = def.color3Gate.when; }
      const at = def.color3After ? out.findIndex(q => q.key === def.color3After) : -1;
      if (at >= 0) out.splice(at + 1, 0, c3); else out.push(c3);
    }
    if (def.color4) out.push({ key: 'color4', label: def.color4Label || 'Colour 4', type: 'color', default: def.defColor4 || '#ffffff', keyframable: true });
    return out;
  }

  /* Hand-written descriptions for the effects people reach for most. Everything else falls back to
   * describeOf(), which states the family and the controls truthfully rather than inventing prose —
   * a wrong description is worse than a plain one. Add to this map as effects earn a real sentence.
   * Kept here rather than in FM.EFFECTS so the compositor catalogue stays about rendering. */
  const DESCRIPTIONS = {
    blur: 'Softens everything evenly, like a lens out of focus.',
    /* mixed, a glow, a soft focus: #966 opts11 */ boxblur: 'A cheaper, squarer blur: faster than Gaussian, slightly boxy up close. Mix it with the sharp picture, or lay it over as a glow or a soft focus.',
    /* one side of the halo, or none: #966 opts11 */ sharpen: 'Hardens edges to bring detail back. Push it far and edges start to halo. Keep just the dark side of each, or hold them back altogether.',
    zoomblur: 'Streaks outward from a centre point, like a fast zoom during the shot.',
    spinblur: 'Streaks in a circle around a centre point: motion from a spin.',
    lensblur: 'Defocus with real lens character: turn up Highlight bloom and bright points swell into discs of the aperture shape you pick.',
    tiltshift: 'Keeps one band sharp and blurs away from it, the miniature-model look.',
    brightness: 'Lifts or drops the whole image evenly.',
    contrast: 'Pushes lights lighter and darks darker, or flattens them together.',
    saturate: 'Strengthens or drains colour without touching brightness.',
    /* every colour or the rich ones, the shadows held back: #966 opts12 */ vibrance: 'Boosts the muted colours and leaves already-vivid ones alone, kinder to skin than Saturation. Or boost every colour, or the rich ones most, and hold the shadows back.',
    hue: 'Rotates every colour around the wheel.',
    grayscale: 'Removes colour entirely.',
    sepia: 'Warm monochrome: the old-photograph tone.',
    invert: 'Flips every colour to its opposite, like a film negative.',
    /* the darks, mids or lights alone, mixed: #966 opts12 · faces kept, colour kept: #966 opts19 */ gamma: 'Reshapes the midtones without moving black or white, over the whole picture or just its darks, mids or lights, mixed over it, faces kept as they are and every colour its own richness if you like.',
    /* the darks, mids or lights alone, mixed: #966 opts13 · faces kept, colour kept: #966 opts19 */ exposure: 'Brightness in stops, the way a camera meters it, over the whole picture or just its darks, mids or lights, mixed over it, faces kept as they are and every colour its own hue if you like.',
    /* faces kept, mixed: #966 opts13 */ temperature: 'Warms toward orange or cools toward blue, keeping faces their own colour if you like, mixed over the picture.',
    /* faces kept: #966 opts20 */ tint: 'Washes the whole clip toward one colour, faces kept their own colour if you like.',
    /* as rich or as muted, as light or as dark: #966 opts10 · faces kept, by tone: #966 opts16 */ colorize: 'Replaces the image colour with a single hue, keeping its light and shade, as rich or as muted, as light or as dark as you like, faces kept their own colour or only the darks, mids or lights tinted.',
    /* faces kept, by tone: #966 opts18 */ duotone: 'Maps darks to one colour and lights to another. Protect skin keeps faces their own colour; Affects lays the two colours on only the darks, mids or lights.',
    /* faces kept, by tone: #966 opts17 */ gradientmap: 'Remaps brightness onto a gradient: darks take one end, lights the other. Protect skin keeps faces their own colour; Affects maps only the darks, mids or lights.',
    glow: 'Blooms the bright areas into a soft halo.',
    softglow: 'A gentler bloom that lifts highlights without washing the picture out.',
    vignette: 'Darkens the edges to pull the eye to the middle.',
    filmgrain: 'Adds film grain. Controls how coarse it is and whether it sits in the shadows, the highlights, or both.',
    noise: 'Random speckle over the whole frame.',
    scanlines: 'Horizontal lines across the picture, like an old CRT.',
    /* the roll bar: #966 opts9 */ crt: 'The whole old-television look: scanlines, curvature and a shadow mask, and the dark roll bar a TV shows when it is filmed.',
    glitch: 'Tears the image into displaced bands and broken blocks, digital-fault style.',
    rgbsplit: 'Separates the red, green and blue channels so they sit slightly apart.',
    chromaticaberration: 'Colour fringing toward the edges, the way a real lens misfocuses each colour.',
    pixelate: 'Averages the image into blocks.',
    /* soft steps, the hue alone: #966 opts11 */ posterize: 'Cuts the colours down to a few flat steps, hard or rolling softly into each other, and the hue alone if you like.',
    /* eight colours, one side kept, mixed: #966 opts11 */ threshold: 'Hard two-tone: everything is black or white on either side of a cut, or each colour cut on its own, one side kept as the picture, mixed over it.',
    dither: 'Reduces to few colours but scatters the error, so it reads as more shades than it has.',
    halftone: 'Rebuilds the image out of dots, like newsprint.',
    edge: 'Keeps only the edges and drops the fill.',
    emboss: 'Lights the image from one side so it reads as raised.',
    stroke: 'Draws an outline around the layer\u2019s own shape.',
    dropshadow: 'Casts a shadow behind the layer.',
    innerglow: 'Glows inward from the layer\u2019s edges.',
    /* which corners, cut or scooped: #966 opts8 */ roundcorners: 'Rounds the layer\u2019s corners with one continuous curve, not a plain arc, or rounds, cuts or scoops just the corners you pick.',
    liquidglass: 'A glass panel over the layer: refraction, a lit rim and a soft specular.',
    // Both used to promise the COMPOSITION, and both used to deliver it — by painting over the whole
    // frame and erasing the layers underneath. They are bounded to their own layer now (v6.35,
    // compositor fxBounds), so the blurbs say the layer or the UI documents the old bug.
    letterbox: 'Adds cinematic bars across the layer, cropping it to a wider ratio.',
    border: 'Draws a frame around the edge of the layer.',
    chromakey: 'Removes a colour: the green-screen key.',
    lumakey: 'Removes by brightness instead of colour.',
    mirror: 'Reflects one half of the frame onto the other.',
    kaleidoscope: 'Repeats a wedge of the image around a centre.',
    wave: 'Ripples the image along a sine wave.',
    ripple: 'Rings spreading from a centre, like a drop in water.',
    twirl: 'Spirals the image around a centre point.',
    bulge: 'Pushes the middle out or sucks it in.',
    fisheye: 'Barrel distortion, like a very wide lens.',
    particles: 'Emits particles from the layer, deterministic, so the same time always gives the same frame.',
    shake: 'Handheld camera shake, with optional zoom and twist.',
    wiggle: 'Drifts the layer around on smooth random noise.',
    /* sideways or up and down, fading: #966 opts10 */ tiles: 'Repeats the clip across the frame. Extend keeps it full size and fills outward: all round, sideways or up and down, the copies fading away if you like; Grid shrinks it into an n\u00d7n block.',
    lightleak: 'A wash of light across the frame, like a leak onto film.',
    /* by tone, mixed: #966 opts15 */ tealorange: 'The blockbuster grade: shadows toward teal, skin toward orange, on the darks, mids or lights alone if you like, mixed over the picture.',
    /* the silver tinted, skin held back: #966 opts10 */ bleachbypass: 'High-contrast, low-saturation: the bleach-bypass film process, its silver tinted any colour, faces kept warm if you like.',
    /* faces held back, brightness kept: #966 opts12 */ crossprocess: 'The colour shifts of developing film in the wrong chemistry, with faces held back from it and the brightness kept if you like.',
    nightvision: 'Green phosphor, grain and a soft vignette.',
    sketch: 'Redraws the image as pencil lines.',
    copybg: 'Copies the layers underneath into this one, so it can be distorted or masked as a unit.',
    magnifybg: 'Backdrop Clone through a lens: the layer fills with the scene below it, blown up around its own centre.',   // queue 484: the v14.09 rename missed this description — the retired name was still on screen
    fillbehind: 'Fills the empty frame around the layer with a blurred, blown-up copy of the layer itself, the way a portrait clip is padded out to landscape. Does nothing if the layer already covers the canvas.',

    // ---- the rest, written 2026-08-08. Every line says what the effect DOES, in the words someone
    // would use before they knew its name. Where two effects are easy to confuse, the line says what
    // separates them — that is the question a description is actually being asked. ----

    // Colour & light
    /* blended, flowing: #966 opts10 */ thermal: 'Maps brightness onto a heat palette: darks go cold, highlights go white-hot. Lay it over the picture as a blend, or set the colours flowing.',
    lightglow: 'Blooms only the areas brighter than the threshold, so highlights glow and the rest stays put.',
    darkglow: 'The inverse bloom: the DARK areas spread instead, which sinks a shot rather than lifting it.',
    longshadow: 'Throws a long flat shadow off the layer in any direction, the way flat-design posters do.',
    /* fading or solid, and Shadow only: #966 opts7 */ radialshadow: 'Casts a shadow away from a light you place, so it stretches further the further it falls, fading as it goes or solid to its end, behind the layer or on its own.',
    /* coloured light and Shine: #966 opts8 */ bumpmap: 'Shades the picture as though its own brightness were height: flat art picks up relief, lit in any colour, matt or glossy.',
    iridescence: 'An oil-slick sheen that shimmers across the picture. Motion sets how much it moves, Blur how soft it is.',
    /* faces kept, mixed: #966 opts14 */ colorbalance: 'Adds or removes each of red, green and blue separately (the direct way to kill a colour cast), keeping faces their own colour if you like, mixed over the picture.',
    /* faces kept, mixed: #966 opts14 */ highlightsshadows: 'Recovers blown highlights and lifts crushed shadows without touching the midtones, keeping faces as they are if you like, mixed over the picture.',
    /* about any point: #966 opts8 */ gradientoverlay: 'Lays a colour gradient over the layer at any angle, or a round or conic one about any point.',
    /* the darks, mids or lights alone, mixed: #966 opts14 · faces kept: #966 opts20 */ faded: 'Lifts the blacks and drains the colour (the washed-out look of old film left in the sun), over the whole picture or just its darks, mids or lights, mixed over it, faces kept their own colour if you like.',
    /* part way, and Show selection: #966 opts9 */ replacecolor: 'Finds one colour and swaps it for another, all the way or part way, leaving everything else alone. Show selection shows what it has caught.',
    /* faces kept, Show selection: #966 opts19 */ spotcolor: 'Keeps ONE colour and drains the rest to grey: the red-coat-in-a-black-and-white-film shot. Protect skin keeps faces their own colour; Show selection shows what it keeps.',
    fourcolor: 'Blends four colours from the four corners, for a soft full-frame wash.',
    /* either way round (Reverse): #966 opts7 · faces kept, by tone: #966 opts17 */ spectralmap: 'Maps brightness across a stretch of the colour wheel: darks at one hue, lights at the other, either way round. Protect skin keeps faces their own colour; Affects colours only the darks, mids or lights.',
    palettemap: 'Snaps every colour to the nearest one in a small palette, like a poster print, or lays your colours over the tones, darkest on the shadows.',   // #966 opts6: Match by Brightness

    // Distortion & warp
    polarcoords: 'Wraps the frame around a circle, or unwraps a circle into a straight strip. The Direction switch is which way.',
    bend: 'Curves the layer as though it were printed on a page being bent.',
    glass: 'Refracts the picture through rippled glass: sharp edges break up, colour stays.',
    curl: 'Swirls the picture in rings around a point, like a slow whirlpool.',
    fractalwarp: 'Pushes the picture around with fractal noise, organic, not geometric.',
    turbulentdisplace: 'The same idea with more control: Detail sets whether it is a slow churn or a fine crawl.',
    hextiles: 'Rebuilds the picture out of flat hexagons, turned to any angle.',   // #966 opts6: Angle and Sample
    innerpinch: 'Squeezes the middle of the frame while the edges stay pinned.',
    squeeze: 'Pinches the layer in at the waist, or bulges it out.',
    tunnel: 'Pulls the frame into a receding tunnel around the centre.',
    stretchseg: 'Grabs one horizontal band and stretches it: the glitchy pulled-taffy smear.',
    tileshift: 'Chops the frame into tiles and slides alternate rows sideways.',
    wrapshift: 'Slides the picture across the frame, and whatever leaves one edge comes back in the other. Keyframe it from 0 to 100% for a seamless loop.',
    tilerotate: 'Chops the frame into tiles and rotates each one in place.',
    squish: 'Makes the canvas edges solid: a layer sliding off-frame squashes against the edge instead of being cut off. Pair it with a Bounce ease on Position and the impact squash comes free.',
    displacemap: 'Pushes each pixel by the colour of another layer at that spot: red moves it sideways, green up and down.',
    polardisplace: 'The same, in circles: another layer’s brightness pushes pixels toward or around the centre.',

    // Procedural
    checker: 'Draws a checkerboard over the layer.',
    grid: 'Draws a grid of lines over the layer.',
    dots: 'Covers the layer in a regular dot pattern.',
    stripes: 'Covers the layer in even stripes.',
    clouds: 'Draws drifting clouds over the picture, with clear sky between them: Cover sets how much is cloud, and the undersides are shaded. Look Fog is a soft grey haze over everything instead.',   // #1246 clause 5
    rays: 'Fires straight rays out of a point you place, like light through a gap.',
    blocknoise: 'Random rectangular blocks of corruption: the look of a dropped signal.',
    starfield: 'Scatters stars across the frame.',
    grunge: 'Grimy blotches and speckle, for dirtying up something too clean. Boil makes the dirt crawl.',   // #966 opts6: Pattern and Boil
    lensflare: 'A lens flare from a light you position, with the streaks and ghosts a real one throws.',
    hexarray: 'A honeycomb of hexagons over the frame.',
    fractalridges: 'Ridged fractal noise that churns in place: rock, cloth or turbulence, depending on Scale and Sharpness. Colour it flat, tinted, as a two-stop gradient or a full spectrum, and Overlay decides whether it sits on the picture or replaces it.',
    contourstrips: 'Slices the brightness range into flat bands and colours them, like a topographic map. Flow speed keeps the bands moving through the tones.',   // #966 opts5: Flow speed
    voronoi: 'Breaks the frame into organic cells, the pattern of cracked mud or a giraffe’s coat.',
    lightning: 'Draws branching lightning bolts across the layer.',

    // Drawing & edge
    halftonelines: 'Rebuilds the image out of lines of varying weight, like an engraving, in any ink on any paper.',   // #966 opts5: Ink and Paper
    /* on paper: #966 opts7 */ crosshatch: 'Redraws the image in crossed pen strokes, denser where it is darker, over the picture, or in ink on paper.',
    /* flowing, every few bold: #966 opts7 */ contourlines: 'Draws a line wherever the brightness crosses a level: the picture as a contour map, its lines flowing through the tones if you like, every few drawn bold.',
    edgeglow: 'Blooms a glow out of the edges, in a colour you choose. Glow on Layer traces the layer’s own outline, so a flat shape or a line of text glows; Media finds the contrast edges inside the picture; Both does the two together.',
    electricedges: 'Edges that crackle and glow, and keep moving: a live-wire outline.',
    glowscan: 'A band of light sweeps across the layer over and over.',
    smoothedges: 'Feathers the layer’s outline so it fades out instead of stopping dead.',
    roughenedges: 'Eats the layer’s outline away into a torn, ragged edge.',
    smoothbevel: 'Rounds and lights the layer’s edge so it reads as a raised, moulded surface.',

    // Blur
    /* grout or clear gaps: #966 opts8 */ mosaic: 'Averages the picture into large blocks. Coarser and blockier than Pixelate, with grout between the tiles if you like.',
    /* faces kept smooth, by tone: #966 opts15 */ unsharpmask: 'Sharpening with a radius: you set how WIDE the detail it hardens is, not just how much, leaving faces smooth or only the darks, mids or lights hardened if you like.',
    linstreaks: 'Smears the bright parts into straight streaks along an angle.',
    spinstreaks: 'Smears the bright parts into arcs around the centre.',
    zoomstreaks: 'Smears the bright parts outward from the centre, like a zoom during the exposure.',
    innerblur: 'Blurs inward from the layer’s edge and leaves the middle sharp.',

    // Matte / mask / key
    wipe: 'Reveals or hides the layer behind a straight line at any angle. Keyframe Progress to run it.',
    radialwipe: 'The same, but the line sweeps around like a clock hand.',
    solidmatte: 'Replaces everything the layer covers with one flat colour, keeping only its shape.',
    mattechoker: 'Eats into or fattens the layer’s edge by a few pixels, for tightening a key that left a rim.',
    /* as light or shade, one side only: #966 opts8 */ mattefringe: 'Draws a coloured band along the layer’s edge: painted, as light or as shade, all round or on one side only.',
    /* a box or an oval, turned: #966 opts11 */ touchup: 'Paints out a rectangle of the frame using the pixels around it: for a logo, a boom mic, a sign. A box or an oval, turned to any angle.',

    // Repeat
    gridrepeat: 'Repeats the layer in a grid.',
    /* as light, tinted: #966 opts9 */ linearrepeat: 'Repeats the layer in a line: the copies painted or laid on as light, and tinted a colour if you like, the furthest the most.',
    /* behind, or as light: #966 opts8 */ scatterarray: 'Scatters loose copies of the layer around it, each one nudged, turned and resized a little, in front of it or behind, painted or as light. Every other repeat here is a neat grid or line: this is the untidy one. Change Seed to re-roll the arrangement.',
    radialrepeat: 'Repeats the layer in a ring around the centre.',
    mirrortile: 'Tiles the frame with alternating mirrored copies, so the joins are seamless.',

    // Opacity / visibility
    blink: 'Switches the layer on and off at a steady rate.',
    flicker: 'Flickers the opacity irregularly, like a failing bulb.',
    flashdark: 'Darkens the picture in flashes: at random, or on a steady beat, a double hit or a build-up, like a black wash pulsing over it. The layer never disappears, because only its brightness moves, not its opacity.',   // #482 2.3: Rhythm
    pulseopacity: 'Fades the layer smoothly in and out, over and over.',
    dissolve: 'Punches random holes in the layer. Keyframe Amount to dissolve it away.',
    blockdissolve: 'The same, in blocks rather than single pixels: a chunkier, more digital exit.',

    // Move / transform
    swing: 'Rocks the layer back and forth like a pendulum.',
    spin: 'Rotates the layer continuously.',
    pulse: 'Breathes the layer’s size in and out.',
    drift: 'Slides the layer steadily in one direction, forever.',
    orbit: 'Carries the layer round a circle without rotating it.',

    // Text
    counter: 'Counts a number up or down. Keyframe Progress and it animates between the two ends.',
    textprogress: 'Types the text on, character by character, as Progress runs.',
    textrandomizer: 'Scrambles the characters and resolves them into the real text.',
    /* Spread speed: #966 opts9 */ textspacing: 'Widens or tightens the gaps between letters, or keeps them spreading apart on their own, the slow film-title look. Also carries Line height.',
    /* or upright: #966 opts8 */ textcurve: 'Bends the line of text along an arc, each letter turned to follow it or standing upright.',
    textreverse: 'Reverses the text: by character, by word or by line.',
    /* commas, slashes, bars, dashes and Per line: #966 opts6 */ textrepeat: 'Echoes the text a number of times: on one line, stacked or a few to a line, with spaces, dots, commas, slashes, bars or dashes between.',
    /* both sides, underscores and stars: #966 opts5 */ textpad: 'Pads the text to a fixed width: zeros, spaces, dots, dashes, underscores or stars, before it, after it or on both sides.',
    /* aLtErNaTiNg and sWAP cASE: #966 opts4 */ texttransform: 'Forces the text to UPPERCASE, lowercase, Title Case, Sentence case, aLtErNaTiNg or sWAP cASE without retyping it.',
    /* Clock speed and Leading zero: #966 opts7 */ timecode: 'Shows the running time of the clip, in the format you pick, at any speed, for a time-lapse clock, with or without its leading zero.',

    // Stylize / other
    /* in a colour, at full contrast: #966 opts11 */ solarize: 'Inverts everything above a brightness cut, the way overexposed film does, into a colour if you like, and stretched to full contrast.',
    /* the darks, mids or lights alone, faces kept: #966 opts13 */ channelremap: 'Swaps the red, green and blue channels around. The fastest way to a completely alien palette, over the whole picture or just its darks, mids or lights, faces kept if you like.',

    // 3D — every one of these turns the layer into a solid and wraps its own pixels on as the skin
    cube3d: 'Wraps the layer onto a rotating cube.',
    box3d: 'Wraps the layer onto a box you can set the proportions of.',
    cylinder3d: 'Wraps the layer around a cylinder: a can, a column, a rolling banner.',
    sphere3d: 'Wraps the layer onto a sphere, like a globe or a planet.',
    ellipsoid3d: 'A sphere you can stretch: an egg, a capsule, a squashed ball.',
    torus3d: 'Wraps the layer onto a ring doughnut.',
    ring3d: 'A flat ring standing in space, textured with the layer.',
    pyramid3d: 'Wraps the layer onto a four-sided pyramid.',
    octahedron3d: 'Wraps the layer onto an eight-sided solid: two pyramids base to base.',
    hexprism3d: 'Wraps the layer onto a six-sided prism.',
    starprism3d: 'Wraps the layer onto a star-shaped prism: a star with depth.',
    starpoly3d: 'Wraps the layer onto a spiked star ball.',
    heart3d: 'Wraps the layer onto a solid heart.',
    hollowbox3d: 'A box with no front, so you can see inside it.',
    axiscross3d: 'Three bars crossing at right angles: a 3D plus sign, good as a scene axis.',
    /* the back a colour or see-through: #966 opts10 */ pagecurl: 'Peels a corner of the layer up like a page turning, with the back lit: the picture reversed, a plain paper colour, or see-through.',
    fliplayer: 'Turns the layer over like a card, horizontally, vertically or both. At 180° it is a mirror; keyframe Flip from 0 to 180 to watch it turn. Set Back to Another layer and the card turns over to a different picture.',   // #482 polish 14.7 (C29); #1246 U10
    rasterextrude: 'Extrudes the layer back into depth, so flat art becomes a solid slab with shaded sides, in any colour, and tapering away if you like.',   // #966 opts6: Side colour and Taper
  };

  // Every control an effect exposes, as plain words — the vocabulary someone searches with.
  function paramWords(def) {
    const out = [];
    if (Array.isArray(def.params)) def.params.forEach(function (p) { if (p.label && !p.retired) out.push(String(p.label)); });   // retired: #904 — Flash's Darkest is no word to find it by
    else if (def.label && def.param) out.push(String(def.label));
    if (def.color) out.push(def.colorLabel || 'Colour');
    if (def.layer) out.push(def.layerLabel || 'Source');
    return out;
  }
  /* ═══ WHAT HE WOULD ACTUALLY TYPE (queue 484 clause 2) ═══════════════════════════════════════════
   * His ask was *"look for effects [the reference app] has that we don't, add them but change the names"*,
   * and the entry duly listed about thirty. **Checked one by one against our own 199, most of them are
   * ALREADY HERE under a name he would never search for.** Six, exactly:
   *   Random Displacement → Turbulent Displace · Star → Sunburst · Time Quantization → Frame Stutter
   *   Luma Stamper → Luma Matte · Turbulence → Fractal Ridges · Parenting Helper → the Follow behavior
   * Plus four more the entry had already spotted (Feather → Smooth Edges, Advanced Chroma Key →
   * Chroma Key Pro, Auto-Shake → Shake, Random Jitter → Wiggle) and Repeat, which is Trail.
   * 🔑 **SO CLAUSE 2 IS MOSTLY NOT A MISSING-EFFECTS PROBLEM. IT IS A FINDING PROBLEM** — and that is a
   * complaint he has made in its own right, that the effects list is hard to search. Renaming them back
   * toward [the reference app]'s words is the one thing we must NOT do (clause 1 exists to move away from those names,
   * and one of them was a trade mark). So the other name becomes a SEARCH TERM instead: the tile keeps
   * our name, and typing what he was looking for still finds it.
   * ⚠️ A DEAD KEY HERE WOULD BE SILENT — the alias would simply never match, and nobody would know. A
   * test asserts every key is a real effect AND that each alias actually surfaces its effect. */
  const SEARCH_ALIASES = {
    texttransform:     ['uppercase', 'lowercase', 'caps', 'title case', 'per-letter motion', /* #966 opts4: */ 'alternating case', 'swap case'],   // queue 904: renamed to Change Case; the old name still finds it
    turbulentdisplace: ['drift field', 'random displacement', 'noise warp'],
    rays:              ['star burst', 'starburst', 'star', 'energy rays'],
    framestutter:      ['step time', 'time quantization', 'stop motion', 'choppy', 'strobe'],
    lumamatte:         ['brightness stencil', 'luma stamper', 'luminance key'],
    fractalridges:     ['turbulence', 'fractal noise', 'clouds', 'fractal ridges'],   // #954: its old name (now Rock Noise)
    linearrepeat:      ['repeat', 'duplicate array', 'copies', 'echo'],
    scatterarray:      ['scatter repeat', 'scatter field', 'random repeat', 'strew'],
    gridrepeat:        ['repeat grid', 'scatter field'],
    radialrepeat:      ['repeat around', 'circular repeat'],
    wrapshift:         ['offset', 'wrap around', 'loop shift'],
    objectblur:        ['echo keyframes', 'ghost trail', 'motion trail'],
    chromakeypro:      ['advanced chroma key', 'green screen', 'key spill'],
    smoothedges:       ['feather', 'soften edge', 'smooth edges'],   // #954: its old name (now Soft Outline)
    stretchseg:        ['stretch axis', 'stretch segment'],          // #954: its old name (now Taffy Pull)
    shake:             ['auto shake', 'camera shake'],
    wiggle:            ['random jitter', 'jitter'],
    starfield:         ['simple starfield', 'stars'],
    // #966 B37: 'energy beam' ([the reference app]'s name, #954) and 'laser beam' moved to Laser Beam, the straight beam they name
    lightning:         ['bolt', 'lightning'],   // #954: its old name (now Bolts)
    weather:           ['snow', 'rain', 'weather', 'snowfall', 'rainfall', 'storm', 'confetti', 'embers', 'ash', 'dust', 'petals', 'blossom', 'bubbles'],   // #482 polish 11.2: its new Types find it too
    huecycle:          ['rainbow', 'disco', 'strobe', 'colour flash', 'color cycle', 'hue cycle', 'colour change'],
    softskin:          ['beauty', 'smooth', 'face', 'skin', 'retouch', 'blemish', 'airbrush'],
    oilpaint:          ['painting', 'painterly', 'art', 'brush', 'watercolour', 'oil'],
    glitter:           ['sparkle', 'shine', 'star', 'twinkle', 'glitter', 'bling'],
    censor:            ['blur face', 'hide', 'mosaic', 'privacy', 'number plate', 'pixelate box', 'black bar', 'redact'],
    popart:            ['warhol', 'four colour', 'grid', 'comic', 'pop art', 'poster', 'collage'],
    /* #966 B3: what someone types for an afterimage. NOT 'ghost trail' / 'motion trail' — those find Motion Blur (Object)
       already; 'echo' also still finds Trail, and the sound's Echo / Delay lives in the audio list, not here. */
    timeecho:          ['echo', 'afterimage', 'ghost', 'onion skin', 'time trail', 'light painting', 'motion echo', 'trails'],
    /* #966 B6: the photographer's names for it, and what someone wants it for */
    starglow:          ['star filter', 'cross screen', 'star glow', 'starlight', 'twinkle', 'sparkle', 'shine', 'bling', 'star'],
    /* #966 B18–B20: the grading words people type. Not 'colour tune' / 'color curves' ([the reference app]'s names, #954). */
    colorwheels:       ['lift', 'gamma', 'gain', 'colour wheels', 'color wheels', 'lift gamma gain', 'split tone', 'colour grade', 'color grade', 'grading'],
    tonecurve:         ['curves', 'curve', 'tone curve', 'rgb curve', 's curve', 'contrast curve', 'crushed blacks', 'matte blacks'],
    hslmixer:          ['hsl', 'hsl mixer', 'colour mixer', 'color mixer', 'hue saturation', 'bluer sky', 'greener grass', 'selective colour', 'selective color'],
    colorflash:        ['white flash', 'flash', 'dip to white', 'flash frame', 'beat flash', 'strobe', 'transition'],   // #966 B2
    shapewipe:         ['iris', 'iris wipe', 'circle wipe', 'heart wipe', 'star wipe', 'box wipe', 'reveal', 'transition'],   // #966 B15
    filmdamage:        ['old film', 'vintage', 'scratches', 'dust', 'projector', 'film burn', 'retro', 'aged', 'damaged', 'super 8', 'silent film'],   // #966 B7
    /* #966 B11: what someone types for a music visualiser — including the trade's name for it (spectrum) and both spellings */
    audiospectrum:     ['audio spectrum', 'spectrum', 'visualiser', 'visualizer', 'equaliser', 'equalizer', 'eq', 'sound bars', 'audio bars', 'music', 'beat', 'sound wave', 'waveform', 'audio react'],
    // #966 B9. "karaoke" is also the audio Vocal Remove's old word (js/audio-tools.js), but that lives in the SOUND browser; here it finds the captions look
    wordhighlight:     ['karaoke', 'karaoke captions', 'word by word', 'active word', 'lyrics', 'tiktok captions', 'subtitle highlight', 'highlight words'],
    // #966 B41: what someone types for a rolling counter; 'counter' and 'count up' find Number Roll as well, which is right — both count
    odometer:          ['odometer', 'counter', 'count up', 'rolling digits', 'rolling numbers', 'digit roll', 'mechanical counter', 'flip counter', 'scoreboard', 'tally'],
    /* #966 B26: the photo app's two favourite sliders by name, and what someone wants from them. Not 'pop' (Pop Art) and not
       'sharpen' (Sharpen and Unsharp Mask are that). */
    clarity:           ['clarity', 'dehaze', 'de-haze', 'haze', 'remove haze', 'fog', 'defog', 'mist', 'structure', 'punch', 'local contrast', 'detail', 'crisp'],
    /* #966 B33: what someone types for black and white made properly — every spelling of it, the lens filters it imitates, and the
       trade's name for the tool. Not 'bw' (two letters match inside too many words) and not 'noir' (the Noir filter's name). */
    bwmixer:           ['black and white', 'black & white', 'b&w', 'mono', 'monochrome', 'grayscale', 'greyscale', 'infrared', 'channel mixer', 'bw mixer', 'colour filter', 'color filter', 'red filter'],
    /* #966 B31: what someone types for the cartoon look. 'comic' also finds Pop Art and 'ink' / 'outline' / 'drawing' the line
       effects (Find Edges, Stroke, Cross-Hatch) — all of them belong in that search. */
    cartoon:           ['cartoon', 'cartoonify', 'comic', 'comic book', 'toon', 'cel', 'cel shading', 'anime', 'animated', 'ink', 'inked', 'outline', 'outlines', 'drawing'],
    /* #966 B27: the blind by its names, and the transition people want from it. Not 'stripes' alone: that is the Stripes
       generator's word ('stripes wipe' is this) */
    blinds:            ['venetian', 'venetian blinds', 'blinds', 'blind', 'slats', 'stripes wipe', 'blinds wipe', 'blinds transition', 'transition', 'reveal'],
    /* #966 B28: what someone types for rings that ripple out of a point. 'shockwave' is left to Shockwave (one ring that bends the
       picture); 'ripple' alone still finds Pond Rings (Circular Ripple until #954) first, so the phrase is 'ripple rings'. */
    radiowaves:        ['radio waves', 'radio', 'rings', 'ripple rings', 'pulse', 'pulse rings', 'signal', 'sonar', 'radar', 'ping', 'concentric', 'circles', 'broadcast', 'wifi', 'heartbeat'],
    /* #966 B29: the glass by its names, and what someone wants from it. 'magnify' alone also reads Backdrop Lens's old name
       (Magnify Background), which magnifies what is BEHIND the layer — this is the one that magnifies the layer itself. */
    lensmag:           ['magnifier', 'magnifying glass', 'magnify', 'loupe', 'lens', 'zoom circle', 'zoom in', 'enlarge', 'zoom lens', 'close up', 'spyglass'],
    /* #966 B30: what someone types for copies laid round a circle. 'repeat around' and 'circular repeat' stay Ring Array's (the
       wedge fold), 'kaleidoscope' stays Kaleidoscope's, and 'petals' is Snow & Rain's falling petals. */
    circlearray:       ['circle array', 'circular array', 'radial array', 'circle repeat', 'ring of copies', 'copies around', 'around', 'circular', 'clone', 'copies', 'wreath', 'flower', 'rosette', 'mandala'],
    /* #966 B17: what the look is called where people make it. 'datamosh' also finds the Datamosh FILTER, but that lives in the Filters
       tab; here it finds this one. 'bloom' is the datamosh word for the smear (the glows are found by 'glow'). */
    moshbloom:         ['datamosh', 'data mosh', 'mosh', 'moshing', 'glitch', 'bloom', 'pixel bleed', 'smear', 'melt', 'compression', 'p-frame', 'i-frame', 'keyframe removal', 'glitch transition'],
    /* #966 B49: the photo editor's name for it in every spelling, the look people ask for by name, and the plain description. Not
       'sepia' or 'cross process' (effects of their own), though both are looks it makes. */
    splittone:         ['split toning', 'split tone', 'split-tone', 'tint', 'teal and orange', 'grade', 'colour grade', 'color grade', 'shadows highlights colour', 'shadows highlights color', 'warm and cool', 'cinematic'],
    /* #966 B39: the trade's names for it ([another app] calls it Gradient Wipe; editors say luma wipe), and the transition people
       want from it. Not 'gradient' alone: that word belongs to Gradient Overlay, Gradient Map and the fill gradient */
    gradientwipe:      ['gradient wipe', 'luma wipe', 'luminance wipe', 'brightness wipe', 'map wipe', 'custom wipe', 'texture wipe', 'transition', 'reveal'],
    /* #966 B38: the trade's names for it ([another app]'s Fractal Noise, the shader world's Perlin and value noise) and what people make
       with it. Fractal Ridges keeps its own 'fractal noise' alias, so typing that finds both. Not 'clouds' (the Clouds effect's name) */
    fractalnoise:      ['fractal noise', 'fractal', 'noise', 'perlin', 'perlin noise', 'value noise', 'turbulent', 'turbulence', 'ridged', 'smoke', 'marble', 'organic', 'texture'],
    /* #966 B53: what someone types to get rid of flicker. Not bare 'flicker' (the Flicker effect's own name — the label finds this one
       anyway) and not 'exposure' (Exposure's). */
    deflicker:         ['deflicker', 'de-flicker', 'flicker fix', 'fix flicker', 'remove flicker', 'flicker removal', 'anti flicker', 'brightness flicker', 'exposure flicker', 'timelapse', 'time lapse', 'strobing', 'steady brightness'],
    /* #966 B37: what someone types for a straight beam of light — including [the reference app]'s 'energy beam' (#954), which used to find
       Lightning for want of this. Not 'ray' (Light Rays) and not 'bolt' (Lightning). */
    laserbeam:         ['laser', 'laser beam', 'beam', 'energy beam', 'light beam', 'neon line', 'glowing line', 'sci-fi'],
    /* #966 opts6: Depth Push's "Side Darken" row is "Side shade" now that the sides can shade toward any colour; its old words still find it */
    rasterextrude:     ['side darken'],
    /* #966 B40: word art by its names, and each shape WITH "text", so a bare 'wave' or 'bulge' still finds Wave and Pinch / Bulge
       first. Not 'curved text' or 'arc text': bending the line itself, letter by letter, is Text Curve. */
    titlewarp:         ['title warp', 'warp text', 'text warp', 'warp title', 'warped text', 'word art', 'wordart', 'wavy text', 'flag text', 'arch text', 'bulge text', 'fish text', 'rise text', 'inflate text', 'squeeze text', 'twist text'],
    /* #966 B54: what someone types for the green rim a key leaves — the trade's word (despill), the #484 design's name (Spill
       Remover) and [the reference app]'s (Key Spill Cleaner, as Chroma Key Pro is found by "advanced chroma key"). Not 'green screen'
       (Chroma Key Pro's). */
    spillsuppressor:   ['despill', 'de-spill', 'spill remover', 'key spill cleaner', 'green spill', 'blue spill', 'green fringe', 'green edge', 'green cast', 'green rim', 'colour spill', 'color spill'],
    /* #966 B51: what someone types when the footage came out flat, dull or tinted, and the trade's names for the tool. Not bare 'auto'
       ('auto shake' is Shake's) and not 'white balance' (Colour Temperature's Method). */
    autograde:         ['auto grade', 'auto colour', 'auto color', 'auto levels', 'auto contrast', 'auto tone', 'auto fix', 'colour correction', 'color correction', 'colour correct', 'color correct', 'fix colour', 'fix color', 'dull', 'washed out', 'flat footage'],
    /* #966 B10 (ported by #1175): what someone types for soft discs of light. Not 'sparkle' (Glitter's and Star Shine's), not 'bubbles'
       (Snow & Rain's) and not 'defocus' alone (Lens Blur's own look); 'bokeh' also finds Lens Blur through its Anamorphic note, which is
       right — this one is the lights, that one the picture's own highlights. */
    bokeh:             ['bokeh', 'bokeh lights', 'fairy lights', 'light orbs', 'orbs', 'out of focus lights', 'blurry lights', 'city lights', 'christmas lights', 'dreamy lights', 'circles of light', 'floating lights', 'glowing circles'],
    /* #966 (ported by #1175): ASCII art by its names, and what people call the look. Not 'text' alone (every text effect's word) and not
       'pixel' (Pixelate's and Mosaic's). */
    asciiart:          ['ascii', 'ascii art', 'text art', 'characters', 'letters', 'symbols', 'typed art', 'terminal', 'matrix', 'code', 'hacker', 'binary', 'zeros and ones', 'old computer', 'retro computer', 'teletext'],
    /* ═══ #954: FORTY NAMES THAT WERE [THE REFERENCE APP]'S, AND STILL FIND THEIR EFFECT ═══════════════════════════════════════════
       His words, 1 Sep: *"i want every effect to be named different to what it is in [the reference app] and also have different
       ordering to avoid getting taken down by [the reference app] for copying"*. The 26 Sep sheet (tools/design/954-options.html, the
       record with ids in tools/design/954-effect-names.md) found 40 labels that were distinctly [the reference app]'s and drew a new name for each;
       decided 11 Oct (#1130): the 40 renames as drawn, the 70 plain craft names (Gaussian Blur, Vignette, Chroma Key…) kept.
       LABELS ONLY: every type id is unchanged, so a saved project opens exactly as before. The old name stays a search word, so
       typing the name he knows still finds the effect; four of the forty already had an alias line above (Smooth Edges,
       Stretch Segment, Fractal Ridges, Lightning) and carry their old name there. Where the old name was written in British
       spelling the American one is here too, since that is how [the reference app] spells it. */
    thermal:           ['hot colour', 'hot color'],                                // now Heat Map
    ripple:            ['circular ripple'],                                        // now Pond Rings
    lightglow:         ['light glow'],                                             // now Highlight Bloom
    longshadow:        ['long shadow'],                                            // now Poster Shadow
    halftonelines:     ['halftone lines'],                                         // now Engraving
    darkglow:          ['dark glow'],                                              // now Shadow Bloom
    edgeglow:          ['edge glow'],                                              // now Neon Outline
    contourlines:      ['contour lines'],                                          // now Topo Lines
    iridescence:       ['iridescence'],                                            // now Oil Slick
    fractalwarp:       ['fractal warp'],                                           // now Noise Warp
    innerglow:         ['inner glow'],                                             // now Glow Inward
    linstreaks:        ['linear streaks'],                                         // now Light Streaks
    blink:             ['blink'],                                                  // now Strobe
    blockdissolve:     ['block dissolve'],                                         // now Block Fade
    gradientoverlay:   ['gradient overlay'],                                       // now Colour Wash
    roughenedges:      ['roughen edges'],                                          // now Torn Edge
    electricedges:     ['electric edges'],                                         // now Live Wire
    glowscan:          ['glow scan'],                                              // now Light Sweep
    spinstreaks:       ['spin streaks'],                                           // now Orbit Streaks
    smoothbevel:       ['smooth bevel'],                                           // now Raised Edge
    zoomstreaks:       ['zoom streaks'],                                           // now Burst Streaks
    innerblur:         ['inner blur'],                                             // now Blurred Rim
    contourstrips:     ['contour strips'],                                         // now Topo Bands
    innerpinch:        ['inner pinch'],                                            // now Centre Squeeze
    ellipsoid3d:       ['ellipsoid'],                                              // now Capsule
    hexprism3d:        ['hexagonal prism'],                                        // now Hex Column
    starprism3d:       ['star prism'],                                             // now Star Column
    softglow:          ['soft glow'],                                              // now Dreamy Bloom
    spotcolor:         ['spot colour', 'spot color'],                              // now Colour Pop
    fourcolor:         ['four-colour gradient', 'four colour gradient', 'four-color gradient', 'four color gradient'],   // now Corner Colours
    spectralmap:       ['spectral map'],                                           // now Hue Ramp
    radialshadow:      ['radial shadow'],                                          // now Lamp Shadow
    voronoi:           ['voronoi cells', 'voronoi'],                               // now Cracked Cells
    tunnel:            ['tunnel'],                                                 // now Wormhole
    tileshift:         ['tile shift'],                                             // now Brick Slide
    tilerotate:        ['tile rotate'],                                            // now Tile Spin
  };
  Object.setPrototypeOf(SEARCH_ALIASES, null);   // own keys only — see POSTFX
  FM.fxSearchAliases = SEARCH_ALIASES;           // suite seam

  /* ONE SPELLING TO READ, BOTH TO SEARCH BY (#1384, 12: “UK/US spelling mixed (Color/Colour, Grayscale, Solarize/Solarised)”). Every word of the app he can read is in
     Australian spelling, and the suite reads them all to keep it so; ids, keys and what a project saves keep the letters they have. These two turn lower-case words from
     one spelling into the other, whole or half typed (solariz, cente, centr); a size is no -ise. */
  function auWords(s) {
    return s.replace(/color/g, 'colour').replace(/gray/g, 'grey').replace(/center(?=(?:ed|ing)\b)/g, 'centr').replace(/cente(?:r|\b)/g, 'centre').replace(/analog\b/g, 'analogue')
      .replace(/(behavi|fav|neighb)or/g, '$1our').replace(/(\w\w[^s\W])iz(?=(?:e[drs]?|ers|ing|ations?)?\b)/g, '$1is');
  }
  function usWords(s) {
    return s.replace(/colour/g, 'color').replace(/grey/g, 'gray').replace(/centre(?=s?\b)/g, 'center').replace(/centr(?=(?:ed|ing)?\b)/g, 'center').replace(/analogue\b/g, 'analog')
      .replace(/(behavi|fav|neighb)our/g, '$1or').replace(/(\w\w[^s\W])is(?=(?:e[drs]?|ers|ing|ations?)?\b)/g, '$1iz');
  }
  // what finds an effect besides its name, its category and its description: its settings, its tags, its old names and its id (#1384, 8)
  function alsoOf(def) { return [].concat(paramWords(def), def.tags || [], SEARCH_ALIASES[def.type] || [], [def.type]); }
  function tagsOf(def) {
    const cat = CATEGORY_LABELS[CATEGORY_OF[def.type] || 'stylize'] || '';
    const words = [].concat(
      String(def.label || '').split(/[^A-Za-z0-9]+/),
      cat.split(/[^A-Za-z0-9]+/),
      paramWords(def).join(' ').split(/[^A-Za-z0-9]+/),
      def.tags || [],
      SEARCH_ALIASES[def.type] || [],
      [def.type]
    );
    const seen = {}, out = [];
    words.forEach(function (w) {
      w = auWords(String(w || '').trim().toLowerCase());   // they are drawn on the effect's card (#1384, 12)
      if (w.length < 2) return;
      if (seen[w]) return; seen[w] = 1; out.push(w);
    });
    return out;
  }
  // A truthful fallback line when an effect hasn't been given one by hand: what family it is in and
  // what you can actually change. No invented adjectives — a wrong description is worse than none.
  function describeOf(def) {
    const cat = CATEGORY_LABELS[CATEGORY_OF[def.type] || 'stylize'] || 'Effect';
    const ctrl = paramWords(def);
    if (!ctrl.length) return cat + '. No settings: it either is or it isn\u2019t.';
    if (ctrl.length === 1) return cat + '. One control: ' + ctrl[0] + '.';
    return cat + '. Controls: ' + ctrl.slice(0, 5).join(', ') + (ctrl.length > 5 ? '\u2026' : '') + '.';
  }

  /* Object.create(null), not {} — a NULL-PROTOTYPE map, because this table is looked up with bare
   * bracket access from a value that can come out of a saved project file. With a normal object
   * literal, REG['toString'] resolves up the prototype chain and returns a FUNCTION: verified live,
   * get('toString') / ('constructor') / ('valueOf') / ('hasOwnProperty') all came back truthy and
   * supportsLayer() said true for every one of them. The inspector's expanded branch then calls
   * reg.params.forEach on a function, which is a TypeError that takes the whole effects panel down.
   * That path is reachable today because layer.effects is the one major layer sub-structure with NO
   * import sanitisation — sanitizeImportedLayers rebuilds audioFx, behaviors, masks, trimPath,
   * repeater and camera from their schemas and never touches effects. storage.js has learned this
   * lesson three times already; this is the same fix. */
  const REG = Object.create(null);
  (FM.EFFECTS || []).forEach(def => {
    REG[def.type] = {
      id: def.type, type: def.type, label: def.label,
      // A plain-English sentence saying what the effect actually does. Generic on purpose — the two
      // motion blurs need it most (their names alone cannot tell you which reads movement), but any
      // effect that declares one gets it shown in the panel and in the browser. When one isn't
      // written, describeOf builds a truthful line from the catalogue rather than inventing prose.
      desc: def.desc || DESCRIPTIONS[def.type] || describeOf(def),
      // Search keywords. DERIVED rather than hand-listed for 177 effects: the category, the words in
      // the label, the type id, and every control the effect exposes — which is what people actually
      // type ("radius", "angle", "shutter"). An effect can add its own with a `tags:` array.
      tags: tagsOf(def),
      also: alsoOf(def),
      /* Falls back to a REAL category (queue 289). It used to fall back to 'other', and deleting that
         category turned the fallback into a trap: an effect added without a CATEGORY_OF entry would
         resolve to a key with no label, and since the browser only lists categories that have effects,
         it would not appear anywhere at all. The suite now fails on an unlisted category rather than
         letting one go missing quietly. */
      category: CATEGORY_OF[def.type] || 'stylize',
      params: paramsOf(def),
      appliesTo: TEXT_ONLY[def.type] ? 'text' : (MEDIA_ONLY[def.type] ? 'media' : 'all'),
      // Not offered in the effects grid. The filter container is a real registry entry — the load path
      // validates its params like any other effect's — but you do not add an empty one from the grid.
      hidden: !!def.hidden,
      _def: def,
    };
  });

  /* ═══ ONE RULE FOR EVERY SEARCH BOX (#1384, 8: “search matches inside words, no ranking (type → CRT before Type-On)”) ═══
     What he typed is looked for where a word STARTS, and the best finds come first: 1 the name is just that, 2 the name starts with it, 3 a word of the name does,
     4 a tag or an old name, 5 the category, 6 the description. Equal finds keep the order they came in. Several words may stand in any order and in any of those
     places, but every one of them has to be found; what holds them as he typed them comes before what only has them all (its worst place, and a half). Capitals,
     accents, apostrophes and the marks between words do not count (Type-On is found by type on), nor does the American spelling of a word or the Australian (color
     and gray find what colour and grey do: #1384, 12); a name that is only marks, or an emoji, is found by those.
     read(item) gives { name, also, cat, desc }, any of them left out, `also` a list. Gives [{ item, rank }]; everything, at 0, for an empty box.
     The effects, the sounds, the filters and his elements all ask this. */
  const plainWords = s => String(s == null ? '' : s).normalize('NFKD').toLowerCase().replace(/[\p{M}'’]+/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const NO_SPACES = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;   // written with no space between two words, so any letter may start one
  FM.searchRank = function (items, typed, read) {
    const raw = String(typed == null ? '' : typed).trim().toLowerCase();
    if (!raw) return items.map(it => ({ item: it, rank: 0 }));
    const whole = plainWords(raw), words = whole.split(' ').filter(Boolean), both = {}, out = [];   // a mark parts two words as a space does: on-type is on type
    words.concat(whole).forEach(w => { both[w] = [w, auWords(w), usWords(w)]; });
    items.forEach((it, i) => {
      const r = read(it) || {}, f = [r.name, (r.also || []).join(' '), r.cat, r.desc].map(plainWords);
      const place = w => {
        if (f[0] === w) return 1;
        if (f[0].indexOf(w) === 0) return 2;
        const k = f.findIndex(s => (' ' + s).indexOf(' ' + w) >= 0 || (NO_SPACES.test(w) && s.indexOf(w) >= 0));
        return k < 0 ? 9 : 3 + k;
      };
      const at = w => Math.min.apply(null, both[w].map(place));   // the best place that has it, in either spelling; 9: none
      const rank = whole ? Math.min(at(whole), Math.max.apply(null, words.map(at)) + 0.5) : String(r.name || '').toLowerCase().indexOf(raw) >= 0 ? 3 : 9;
      if (rank < 9) out.push({ item: it, rank: rank, i: i });
    });
    return out.sort((a, b) => a.rank - b.rank || a.i - b.i);
  };

  // Categories that actually have at least one effect, in display order.
  FM.FX_CATEGORIES = CATEGORY_ORDER
    .filter(key => Object.keys(REG).some(t => REG[t].category === key && !REG[t].hidden))
    .map(key => ({ key: key, label: CATEGORY_LABELS[key] || key }));

  /* ONE UNIT FOR AN AMOUNT (#1346). His words: "Units mismatch: Candy Strength shows 50% in Filters tab but 0.50 on the effect card;
     Pitch Shift Mix shows 1.00 while its tip says 100%." A setting whose 0 is none of a thing and whose 1 is all of it says so in its
     own definition, `percent: true` (js/compositor.js, js/audio-fx.js), and whatever prints its number, or reads one he types, asks
     here: the number shown is `k` times the stored one, then `unit`. What is stored is as it was, 0.5, in the project, its keyframes,
     the renderer and the AI; a ruler's own arithmetic stays in stored numbers and only what it says is in percent.
     Marked one by one and never guessed from the range: a place (Tilt Shift's Focus X), a place in a cycle (Strobe's Offset) and a
     level of brightness (Threshold's Level) run 0 to 1 too and are not amounts, while an Echo's Feedback is one and stops at 0.9. */
  FM.fxUnitOf = function (p) { return p && p.percent ? { k: 100, unit: '%' } : { k: 1, unit: (p && p.unit) || '' }; };

  /* ═══ ALIASES: A RENAMED EFFECT OR PARAMETER KEEPS EVERY OLD SAVE (PL1) ═══
   * A saved project, a preset and the effect clipboard keep only the effect types and parameter keys the registry knows
   * (storage.js sanitizeEffects, fx-presets.js sanePreset): anything else is DROPPED on load, and the autosave then writes the
   * loss back. So renaming `radius` to `size`, or an effect type to a new one, resets that setting in every project a user has
   * ever saved, with no error. This table is how a rename stays harmless. Add ONE line here in the same change as the rename:
   *   FM.fxAliases.types.oldtype = 'newtype';           // an effect type that was renamed
   *   FM.fxAliases.params.newtype = { oldkey: 'newkey' }; // a parameter key that was renamed — keyed by the effect's NEW type name
   * It is applied (FM.fxRegistry.migrate) BEFORE the unknown-name check, so the old value is carried over, keyframes included. It
   * does NOT convert values: if the meaning or the unit changed (radius in px became a 0-100 amount) that is a migration, not an
   * alias, and it must write the new value itself. Rules the suite enforces (`PL1 …`): an alias may not shadow a name that still
   * exists, may not loop, and must point at a type or key that exists; and the AU17-2 pin list still holds every name a saved
   * project can contain, so a rename WITHOUT an alias fails there with the line to add. Empty today: nothing has been renamed. */
  FM.fxAliases = { types: Object.create(null), params: Object.create(null) };
  const hasOwnA = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  /* ONE implementation of "what does this old name mean now", with the registry and the table passed in so the suite can ask it about
     a rename that has not happened. `have(type)` returns the parameter keys of a type that exists today, or null. A name that still
     exists is never rewritten (so an alias can never hide a live control); chains are followed and capped, so a loop ends. */
  function aliasResolve(type, key, have, table) {
    for (let hops = 0; hops < 8 && !have(type) && hasOwnA(table.types, type) && typeof table.types[type] === 'string'; hops++) type = table.types[type];
    const live = have(type);
    if (key !== undefined && live) {
      const pa = hasOwnA(table.params, type) ? table.params[type] : null;
      for (let hops = 0; pa && hops < 8 && live.indexOf(key) < 0 && hasOwnA(pa, key) && typeof pa[key] === 'string'; hops++) key = pa[key];
    }
    return { type: type, key: key };
  }
  const liveKeys = (t) => (REG[t] ? REG[t].params.map(p => p && p.key) : null);

  /* THE EFFECTS WHOSE WHOLE POINT IS TO MOVE (#1384, 21). Each has one row that carries it from nothing to all of the layer, and stood still at that row's default:
     Type-On at 50 % is a title half typed from the clip's first frame to its last. The row, its value with none of the layer there (for a count, on its first number)
     and its value with all of it. Dissolve, Block Fade and Dispersion count what is GONE, so theirs run down: every one of these brings its layer in.
     Not here: a row that another control reads or not (Word Highlight's Progress behind its Timing, Colour Flash's behind its Mode: they move by themselves), and one
     whose default is the finished thing (Outline's and Laser's Draw on, at 100 %). A new effect with a Progress row of its own belongs here; the suite asks. */
  const PLAYS = {
    textprogress: ['progress', 0, 1], textrandomizer: ['progress', 0, 1], counter: ['progress', 0, 1], odometer: ['progress', 0, 1],
    wipe: ['progress', 0, 1], radialwipe: ['progress', 0, 1], shapewipe: ['progress', 0, 1], blinds: ['progress', 0, 1], gradientwipe: ['progress', 0, 1],
    dissolve: ['amount', 1, 0], blockdissolve: ['amount', 1, 0], dispersion: ['progress', 1, 0],
  };
  const PLAY_S = 1.5, PLAY_SHARE = 0.6;   // the run's length: a second and a half, or this much of a clip too short for it

  FM.fxRegistry = {
    get: function (id) { return REG[id] || null; },
    // THE GATES, READABLE (queue 733, hunt MEDIUM #16). The AI digest and the AI op path carried hand-written copies of
    // these three tables and had drifted from them (vignette still media-only, six of ten text effects named, a 16-item
    // adjustment whitelist described as "colour/blur/pixel grades"). They read this now.
    gates: function () { return { mediaOnly: Object.keys(MEDIA_ONLY), textOnly: Object.keys(TEXT_ONLY), adjOk: Object.keys(ADJ_OK) }; },
    all: function () { return (FM.EFFECTS || []).map(d => REG[d.type]).filter(e => e && !e.hidden); },
    byCategory: function (catKey) { return (FM.EFFECTS || []).map(d => REG[d.type]).filter(e => e && !e.hidden && e.category === catKey); },
    // …and the unfiltered view, for the paths that must resolve a hidden type by name (the load path,
    // the inspector row). get() already returns hidden entries; this is only for enumeration.
    allIncludingHidden: function () { return (FM.EFFECTS || []).map(d => REG[d.type]); },
    categories: function () { return FM.FX_CATEGORIES; },
    /* The effect this saved entry means under today's names: `{ type, params }` with an old type and old parameter keys renamed
       (see FM.fxAliases above). Returns the SAME object when nothing needed renaming, so with an empty table this costs one lookup
       and changes nothing. Never mutates its input; when an entry carries both an old key and its new one, the new one wins. */
    migrate: function (f) {
      if (!f || typeof f !== 'object' || typeof f.type !== 'string') return f;
      const tbl = FM.fxAliases;
      if (!tbl) return f;
      const type = aliasResolve(f.type, undefined, liveKeys, tbl).type;
      const src = (f.params && typeof f.params === 'object') ? f.params : null;
      let out = null;
      if (src && REG[type]) {
        const keys = Object.keys(src);
        for (let i = 0; i < keys.length; i++) {
          const nk = aliasResolve(type, keys[i], liveKeys, tbl).key;
          if (nk === keys[i]) continue;
          if (!out) { out = {}; keys.forEach(k => { if (aliasResolve(type, k, liveKeys, tbl).key === k) out[k] = src[k]; }); }
          if (!hasOwnA(src, nk)) out[nk] = src[keys[i]];
        }
      }
      if (type === f.type && !out) return f;
      return Object.assign({}, f, { type: type, params: out || src || f.params });
    },
    aliasResolve: aliasResolve,   // suite seam: the same function with the registry and the table passed in
    paramsOf: function (id) { return (REG[id] && REG[id].params) || []; },
    /* WHAT A FOLLOWING ROW SHOWS while it has no value of its own (#482 polish 11.6 review). The inspector asks this and nothing
       else, so the swatch is the colour the kernel draws: the colour it follows (that row's own value, or its default when it
       has none — it is filled with that at render time), pushed `followMix` of the way to white where the kernel does that
       (Lightning's Core). A row without followMix answers exactly what the inspector answered before: the followed value, or
       this row's default (Light Leak's edge, polish 1.2). */
    followedColour: function (id, key, params, t) {
      const rows = this.paramsOf(id), row = rows.filter(q => q && q.key === key)[0];
      if (!row) return undefined;
      if (!row.follows) return row.default;
      const lead = params ? params[row.follows] : undefined;
      if (!row.followMix) return FM.evalProp(lead, t) || row.default;
      const leadRow = rows.filter(q => q && q.key === row.follows)[0];
      let hex = lead == null ? (leadRow && leadRow.default) : FM.evalProp(lead, t);
      hex = String(hex || row.default).replace('#', '');
      if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
      const m = row.followMix;
      return '#' + [0, 2, 4].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) || 0, v = Math.round(c + (255 - c) * m); return (v < 16 ? '0' : '') + v.toString(16); }).join('');
    },
    // THE single creation path — returns exactly ONE instance (kills the duplicate-add bug by design).
    makeInstance: function (id) {
      const e = REG[id]; if (!e) return null;
      const params = {};
      e.params.forEach(p => { if (!p.follows) params[p.key] = p.default; });   // a following colour (#482 polish 1.2) or slider (polish 2.1) stays absent
      return { type: e.type, enabled: true, params: params };
    },
    /* HE SAVED IT BEFORE THE EFFECT HAD THIS SETTING. A new instance starts on a setting's `default`; where that is not how the effect drew before the setting was there, its row
       says so (`legacy`), and a project saved then goes on drawing the old way because the key is not in it. A preset or a filter he saved himself is the same: a key it does not
       hold is taken away again from the instance made for it (`had`: the saved params). Only his own: the shipped ones are ours to change (#1246, the review of 23 Dec). */
    asSaved: function (inst, had) {
      const e = inst && REG[inst.type]; if (!e || !inst.params) return inst;
      e.params.forEach(p => { if (p.legacy !== undefined && !(had && Object.prototype.hasOwnProperty.call(had, p.key))) delete inst.params[p.key]; });
      return inst;
    },

    /* AN EFFECT HE IS ADDING NOW, to `layer` (#1384, 21): makeInstance's, and one that is there to move (PLAYS, above) with the two keys that move it, from the start
       of the clip (of the part of it the project has: a clip can begin before 0), eased out. Anything with a `start` and a `duration` will do for a layer.
       Every place that adds a NEW effect asks this. What already has settings of its own does not: a preset, a filter's ingredients, a pasted, duplicated or undone
       effect and a project read from disk keep what they hold, and makeInstance stays the plain defaults they are filled in from. */
    newInstance: function (id, layer) {
      const inst = this.makeInstance(id), play = inst && hasOwnA(PLAYS, inst.type) ? PLAYS[inst.type] : null;
      const s = layer ? +layer.start || 0 : 0, from = Math.max(0, s), len = layer ? s + (+layer.duration || 0) - from : 0;
      if (play && len > 0) inst.params[play[0]] = { kf: [{ t: from, v: play[1], e: 'linear' }, { t: from + Math.min(PLAY_S, len * PLAY_SHARE), v: play[2], e: 'easeOut' }] };   // `e` eases the way INTO its key
      return inst;
    },
    plays: function (id) { return hasOwnA(PLAYS, id) ? PLAYS[id].slice() : null; },   // the row that moves it and its two values, or null
    /* Does a FILTER apply to this layer? Not answerable by supportsLayer, which is asked about a TYPE:
     * the container type itself has no restrictions, so supportsLayer('filter', anything) is true and a
     * filter full of text effects lands happily on a shape, where not one of them can run — a row that
     * looks like a look and does nothing.
     * The rule is the existing one applied one level in: a filter applies where its CONTENTS apply, so
     * this is the AND over its children. An empty filter is false — there is nothing in it that could
     * apply — which is deliberately NOT the gate on creating one from the Effects panel: you add an
     * empty filter in order to fill it. This gates the paths that LAND a filter built somewhere else. */
    supportsFilter: function (fx, layer) {
      if (!FM.isFxContainer || !FM.isFxContainer(fx) || !layer) return false;
      const kids = fx.effects || [];
      if (!kids.length) return false;
      return kids.every(k => k && typeof k.type === 'string' && this.supportsLayer(k.type, layer));
    },
    // Fit a stack entry to a layer: an unsupported child is dropped from INSIDE the filter, keeping the
    // filter, rather than the whole filter being dropped for one bad child. Returns null when nothing
    // of it survives. Normal effects pass through unchanged or not at all.
    fitToLayer: function (fx, layer) {
      if (!fx || typeof fx.type !== 'string' || !layer) return null;
      if (FM.isFxContainer && FM.isFxContainer(fx)) {
        const kept = (fx.effects || []).filter(k => k && typeof k.type === 'string' && this.supportsLayer(k.type, layer));
        if (!kept.length) return null;
        return Object.assign({}, fx, { effects: kept });
      }
      return this.supportsLayer(fx.type, layer) ? fx : null;
    },
    /* A CONTROL THAT CANNOT ACT ON THIS LAYER SAYS SO (#482 15.2). A Filter's Grain, Vignette and Sharpen finish sliders are
       effects an adjustment layer cannot run (ADJ_OK: they read where a pixel sits, or its neighbours), so on one their rows
       carry the "does nothing here" pill with this sentence; the compositor skips them there (fcFinish `adj`). null = it works. */
    deadRowWhy: function (pd, layer) {
      if (pd && pd.adjNo && layer && layer.type === 'adjustment') return 'An adjustment layer grades colour only: ' + (pd.label || 'this') + ' needs a clip’s own pixels, so on an adjustment layer this slider does nothing. It works on a filter on a clip.';
      return null;
    },
    /* A ROW ANOTHER CONTROL SELECTS (#482 15.5). Levels' Channel picks which of its four sets of sliders the panel shows — the
       others are not dead (every set applies at once), only out of view, so the row is left out rather than greyed. An ABSENT
       selector reads as its legacy value, else its default, exactly as the segment's own highlighted button does. */
    rowShown: function (fx, pd) {
      if (pd && pd.retired) return false;   // #904: a retired control has no row at all — its stored value still draws
      const w = pd && pd.showWhen;
      if (!w || !w.key) return true;
      const ctrl = (this.paramsOf(fx && fx.type) || []).filter(q => q && q.key === w.key)[0];
      const raw = fx && fx.params ? fx.params[w.key] : undefined;
      const cur = Number(raw == null ? (ctrl ? (ctrl.legacy != null ? ctrl.legacy : ctrl.default) : undefined) : FM.evalProp(raw, FM.time || 0));
      return Array.isArray(w.is) ? w.is.indexOf(cur) >= 0 : cur === Number(w.is);
    },
    supportsLayer: function (id, layer) {
      const e = REG[id];
      // typeof check as well as truthiness: a null-prototype REG closes the inherited-key hole, but
      // this function is called with ids from clipboards, presets and project files, and a registry
      // entry is always an object — anything else is not an effect this build knows.
      if (!e || typeof e !== 'object' || !layer) return false;
      if (layer.type === 'camera' || layer.type === 'null') return false;   // rig controls have no pixels to affect (#19)
      if (e.appliesTo === 'media' && !(layer.type === 'video' || layer.type === 'image')) return false;
      if (e.appliesTo === 'text' && layer.type !== 'text') return false;   // text effects need a text layer
      if (layer.type === 'adjustment' && !ADJ_OK[id]) return false;        // adjustment layers can only grade (no geometry/most pixel passes) (#6)
      // Squish deforms whatever hangs OFF the frame — and a group reaches the effect stack already
      // flattened into a COMP-SIZED plate, so the overhang has been clipped away before the effect
      // can see it. Measured: a group holding a ball 40% past the wall renders byte-identically with
      // Squish on and off. Offer it on the members instead of shipping a control that cannot act.
      if (id === 'squish' && layer.type === 'group') return false;
      // Time Echo (#966 B3) re-renders the layer at OTHER moments, and a group reaches the stack as one flattened picture of
      // now — every echo would be that same picture, stacked exactly under it. Offer it on the members, which have a past.
      if (id === 'timeecho' && layer.type === 'group') return false;
      return true;
    },
  };
})(window.FM);
