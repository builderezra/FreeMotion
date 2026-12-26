/* FreeMotion — live collaboration (queue 921): constants, the shared namespace, and (S2) the hooks
 * the rest of the app calls.
 *
 * ⚠️ STILL INERT AT LOAD. Nothing below runs on an ordinary page: no listeners, no timers, no storage
 * reads, no DOM. The hooks added in S2 are entry points that answer instantly while `active` is false,
 * and the only thing that flips `active` is `attach()`, which nothing outside a session calls. A solo
 * user with Labs off must not be able to tell this shipped.
 * The one exception is the TEST AGENT GATE at the foot of the file, which needs localhost AND an
 * explicit `fmtest=collab` in the query — two conditions neither of which a phone can satisfy.
 * The `#j=` join stash (S6) is the one other thing that runs at load, and only when the address
 * carries an invite — see its note at the foot of the file.
 *
 * `active` and `role` are the flags the S0 hooks already read (`history.js:130`, `storage.js:446`,
 * `app.js:109`, index.html's `controllerchange`).
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const C = FM.collab = FM.collab || {};

  /* Compatibility is by PROTO + SCHEMA_REV, never by app version — he ships 20–30 builds a day and
     exact-version gating would make joining nearly impossible (spec D13 / §14.7). */
  C.PROTO = 1;
  /* Bumped to 2 in S2, which is what S1's note below said the bump was for: the fingerprint now
     includes the derived writers (§11.1), so a build whose autoFitDuration or loop-mode inheritance
     differs is refused at the door instead of disagreeing forever about a document nobody can see a
     difference in.
     Bumped to 3 by #482 polish batch 1: Film Grain, Light Leak, Glow, Letterbox, Faded Film, Colour Temperature and Colour
     Balance gained controls, so an older build's sanitiser would drop keys this one keeps — the two would normalise the
     same project differently, which is exactly what the gate below refuses.
     Bumped to 4 by #482 polish batch 2 for the same reason: Wiggle, Shake, Pulse, Swing, Orbit, Drift, Flash (darken), Frame
     Stutter, Motion Blur (Object), Speed Lines and Glitch gained controls.
     Bumped to 5 by #482 polish batch 3 (sound): Echo / Delay gained Tone, Low cut and Tape wobble, Reverb gained Pre-delay,
     Tone, Low cut and Width, Pitch Shift gained Fine tune and Semitones now reaches ±24, and Bass & Treble and 3-Band EQ
     gained their corner controls — the first AUDIO keys, which the fingerprint now also hashes (an older build's audio
     sanitiser would drop them).
     Bumped to 6 by #482 polish batch 5 (grading depth): Highlights & Shadows gained Whites, Blacks, Tonal width, Local
     radius and Colour correction; Teal & Orange gained Splits by, Protect skin, Balance and Keep brightness; Tint gained
     Method and Range width; Duotone gained Blend; Gradient Map gained three colours, Reverse and Blend; Cross Process gained
     a variant; Exposure gained Gamma and Work in.
     Bumped to 7 by #482 polish batch 6: Vignette, Light / Soft / Dark Glow, Drop Shadow, Stroke, Lens Flare, Linear and Spin
     Streaks and Glow Scan gained controls. */
  /* Bumped to 8 by Simple mode Phase 1 (DESIGN.md §2.3, §14.2; the plan said 6 → 7, but #482 batch 6 took 7 first): the
     sanitiser now puts `layer.sm`, `project.sm`, an effect's `sm` marker and the plain helper fields (srcW/srcH/srcRev, pick) in
     canonical form. A rev-7 build keeps them untouched, so the two would normalise one project to two documents; the fixture
     below carries each, and SM_V is hashed in. */
  /* Bumped to 9 by land-b3 (ChatGPT ca35afb3, queue 482): Unsharp Mask gained Protect colour (`coloursafe`, def 0, legacy 0).
     A rev-8 build's sanitiser does not know the key, so the two would normalise one project differently. Rev 9 also carries
     #482's Gradient Overlay default (Amount 0.5, legacy 0.8): no rev-9 build had shipped when it landed, so one bump covers both.
     (E1's six new effects claimed 9 as well, on hunt/e1-land, which never shipped either.) */
  /* Bumped to 10 by the fx landing on fb2 (hunt/fx-land-on-fb2): fb2's rev 9 has NOT shipped, so this one rev covers everything
     since 8 — land-b3's Unsharp Mask Protect colour and #482's Gradient Overlay Amount (fb2's rev 9), E1's six new effect types
     (Colour Cycle, Soften Skin, Oil Paint, Glitter, Censor, Pop Art) and #1116's Soften Skin defaults, and #482 polish batches 7,
     8 and 10–15 (#966 for the sound). Every one of them gave effects or audio effects new controls or defaults, so an older
     build's sanitiser would drop keys this one keeps. The sound (7, 8): Mix and Output on every audio effect, Shape, Slope,
     Stages, Voices, Tempo sync and the rest; and the AUDIO tuple in the fingerprint now carries `legacy` (7.1: a control that
     declares one opens a project saved before it at that value, so two builds whose legacy differ open the same old project
     differently). The picture: Edges and Smooth sampling on every warp (10), the generators (11), keying, wipes, text, Border
     Frame, Find Edges and Emboss (12), Stylize (13), the blurs, Backfill, repetition, 3D solids and Card Flip (14), and the
     Filter, Levels, Match Grade and Gaussian Blur (15). */
  /* 11 (hunt/fxnew-all, unshipped): the eight #966 §B new-effect branches on top of rev 10 — Time Echo, Star Shine, Colour Wheels,
     Tone Curve, HSL Mixer, Colour Flash, Shape Wipe, Film Damage, Music Visualiser and Word Highlight in the registry, Trance Gate
     in the audio one. Rev 10 is the fx landing's; whichever of the two ships second keeps its own number above the first's.
     Rev 12 (v17.50): the second §B stack — B&W Mixer, Cartoon, Venetian Blinds, Radio Waves, Lens Magnifier, Circle Array,
     Datamosh Bloom, Split Toning, Gradient Wipe, Fractal Noise, Deflicker, Laser Beam, Title Warp, Spill Suppressor and Odometer
     Roll in the registry; Graphic EQ and Auto-Wah in the audio one.
     Rev 13 (v17.51): Auto Grade in the registry; Noise Gate, Loudness Match, Hum Remover, De-esser, Channel Utility and
     Stereoizer in the audio one.
     Rev 14 (hunt/904-last, unshipped): #904's last two and #911 clause 3 — Flash (darken)'s Darkest retired with default 0 and
     legacy 0.15, Blink's true Rate `hz` (0.25–12) beside its retired half-rate `rate`, Snow & Rain's Size default 8 with legacy 5.
     An older build would sanitise Blink's `hz` away and fill an absent Darkest or Size differently.
     Rev 15 (hunt/1068-b5, unshipped): ChatGPT's B5 remnant (#1068) — Radial Shadow gained Quality (`samples`, def 10) and
     Opacity (`opacity`, def 78); Long Shadow's Length reaches 400 (was 80) and it gained Edges (`edges`, def 1 Smooth, legacy 0
     Hard). An older build's sanitiser would drop those keys, so the two would normalise one project differently.
     Rev 16 (v17.61): #966 idle work — new choices on eight existing effects: Zoom Blur `dir` and `clear`, Spin Blur `dir` and
     `clear`, Neon Outline `rainbow`, `flicker` and `seed`, Glow Inward `blend`, `distance` and `angle`, Sunburst `spin`, `edges`
     and `fade`, Number Roll `ease`, Breathe `wave` and Spin `axis`. Every default draws what the effect drew before, but an older
     build's sanitiser would drop the new keys, so the two would normalise one project differently.
     Rev 17 (v17.62): #966 idle work, round two — new choices on seven existing effects: Dissolve `grain`, `burn` and `color`,
     Block Fade `aspect` and `feather`, Strobe `soft`, Colour Pop `darken` and `color2`, Chromatic Aberration `fringe`, `centerx`
     and `centery`, Burst Streaks `dir` and `color`, Corner Colours `spin`, `centerx` and `centery`. Every default draws what the
     effect drew before, but an older build's sanitiser would drop the new keys, so the two would normalise one project differently.
     Rev 18 (hunt/966-opts3, unshipped): #966 idle work, round three — new choices on six existing effects: Wipe `split`, `border`
     and a Border colour (`color`), Flicker `smooth` and `steady`, Wrap Shift `scrollx` and `scrolly`, Stripes `scroll`, Checker
     `scrollx` and `scrolly`, Dots `stagger` and `shape`. Every default draws what the effect drew before, but an older build's
     sanitiser would drop the new keys, so the two would normalise one project differently.
     Rev 19 (hunt/966-opts4, unshipped): #966 idle work, round four — new choices on seven existing effects: Radial Wipe `border` and a
     Border colour (`color`), Scramble Text `unit` and `ahead`, Pencil Sketch a Pencil (`color`) and a Paper (`color2`) colour, Night
     Vision `viewer` and `vsize`, Live Wire `thick` and `dim`, Honeycomb `angle` and `fill`, and Change Case two more cases (4
     aLtErNaTiNg, 5 sWAP cASE). Every default draws what the effect drew before, but an older build's sanitiser would drop the new
     keys (and a Change Case of 4 or 5), so the two would normalise one project differently.
     Rev 20 (hunt/966-opts5, unshipped): #966 idle work, round five — new choices on seven existing effects: Shape Wipe `border` and a
     Border colour (`color`), Topo Bands `flow`, Engraving an Ink (`color`) and a Paper (`color2`) colour, Pop Art a Four by four
     Grid (layout 2) and `cycle`, Censor `angle` and a Bar colour (`color`), Colour Cycle `spread` and `sangle`, and Text Pad two
     more Pad with characters (ch 4 Underscores, 5 Stars) and a third Side (side 2 Both sides). Every default draws what the effect
     drew before, but an older build's sanitiser would drop the new keys (and the new choices), so the two would normalise one
     project differently.
     Rev 21 (hunt/966-opts6, unshipped): #966 idle work, round six — new choices on seven existing effects: Laser Beam `draw` and a Core
     colour (`color2`), Depth Push `taper` and a Side colour (`color`), Hexagon Tiles `angle` and `sample`, Text Repeat `perline` and
     four more separators (sep 4 Comma, 5 Slash, 6 Bar, 7 Dash), Palette Map `match`, Grunge `seed` and `boil`, Shockwave `expand`.
     Every default draws what the effect drew before, but an older build's sanitiser would drop the new keys (and the new
     separators), so the two would normalise one project differently.
     Rev 22 (hunt/966-opts7, unshipped): #966 idle work, round seven — new controls on seven existing effects: Topo Lines `flow` and
     `index`, Crosshatch `paper` and a Paper colour (`color2`), Timecode `speed` and `lead`, Lamp Shadow `fade` and `shadowonly`, Lens
     Distortion `centerx` and `centery`, Dispersion `seed` and `scatter`, Hue Ramp `reverse`. Every default draws what the effect drew
     before, but an older build's sanitiser would drop the new keys, so the two would normalise one project differently.
     Rev 23 (hunt/966-opts8, unshipped): #966 idle work, round eight — new controls on seven existing effects: Colour Wash `centerx`
     and `centery`, Bump Map `shine` and a Light colour (`color`), Mosaic `gapfill` and a Gap colour (`color`), Squircle Corners
     `corners` and `cshape`, Scatter Array `order` and `blend`, Edge Halo `blend` and `side`, Text Curve `upright`; and a choice row
     may now carry `liveAbove` (fx-registry paramsOf). Every default draws what the effect drew before, but an older build's
     sanitiser would drop the new keys, so the two would normalise one project differently.
     Rev 24 (hunt/966-opts9, unshipped): #966 idle work, round nine — new controls on six existing effects: Glitter `twinkle`, `from`
     and `seed` (and its Twinkle speed row greys out at Twinkle 0, its Colour row under From the picture), Replace Colour `strength`
     and `view`, Speed Lines `opacity` and `inkmode` (its Ink row greys out under Rainbow), Trail `blend`, `tint` and a Tint colour
     (`color`), Letter Spread `speed`, CRT `roll` and `rollspeed`. Every default draws what the effect drew before, but an older
     build's sanitiser would drop the new keys, so the two would normalise one project differently.
     Rev 25 (hunt/966-opts10, unshipped): #966 idle work, round ten — new controls on seven existing effects: Heat Map `blend` and
     `cycle`, Page Curl `back` and a Back colour (`color`, greyed except under Solid colour), Bleach Bypass `skin` and a Silver tint
     (`color`), Colourize `sat` and `light`, Soften Skin `brighten` and `view` (Brighten greys out under Show selection), Split Toning
     `blending`, Tiles `axis` and `fade` (both greyed under Grid). Every default draws what the effect drew before, but an older
     build's sanitiser would drop the new keys, so the two would normalise one project differently.
     Rev 28 (v17.85, bug hunt 7 #3 and its leftovers): the sanitiser stops cutting a clip's trimStart, start, effect / audio /
     mask key times and caption word starts at 3600 s (trimStart up to FM.LIMITS.duration x the top speed, the rest to
     3600 + FM.LIMITS.duration). A rev-27 owner's tidy-up and fix ops would cut a rev-28 guest's long clip back to an hour,
     and a rev-27 guest's reopen would send the cuts as owed edits, so the two must not join. fp_2 in the fixture pins it.
     Rev 29 (v17.91, #966 idle work round eleven): new controls on six existing effects: Threshold `chan`, `keep` and `mix`,
     Posterize `soft` and a third `channels` button (2, Hue only), Solarize `stretch` and `color`, Sharpen `halo` and `limit`,
     Box Blur `mix` and `blend`, Remove Object `shape` and `angle`. Every default draws what the effect drew before, but a
     rev-28 sanitiser drops the new keys (and `channels` 2), so the two would normalise one project differently. The registry
     term now hashes a button row's values as well (the round 11 review): a row that gained a button moved no hashed fact. */
  /* Rev 30 (v17.92, Simple 2.7, #1122): the sanitiser keeps a clip's `trIn` ({ type, d }: crossfade, dipblack or dipwhite, 0.1 to
     3 s, on a video, image or shape that is not sound only; extra keys dropped). A rev-29 build drops it, so the two would normalise
     one project differently. FM.SM_V moves 1 → 2 with it. fp_3 to fp_10 in the fixture pin each clause, both length edges included.
     Its own comment, so the block above stays the Full releases'. */
  /* Rev 31 (v17.96, #966 idle work round twelve): new controls on three existing effects: Gamma `range` (Affects: 0 All,
     1 Darks, 2 Mids, 3 Lights) and `mix` (0 to 100, default 100), Vibrance `boost` (Boosts: 0 Dull colours, 1 Every colour,
     2 Rich colours) and `shadows` (Protect shadows 0 to 100, default 0), Cross Process `skin` (Protect skin 0 to 100, default 0)
     and `keep` (Keep brightness 0 to 100, default 0). Every default draws what the effect drew before, but a rev-30 sanitiser
     drops the new keys, so the two would normalise one project differently. */
  /* Rev 32 (v17.97, #966 idle work round thirteen): new controls on three existing effects: Exposure `range` (Affects:
     0 All, 1 Darks, 2 Mids, 3 Lights) and `mix` (Mix 0 to 100, default 100), Colour Temperature `skin` (Protect skin 0 to
     100, default 0) and `mix` (Mix 0 to 100, default 100), Channel Remap `range` (Affects: 0 All, 1 Darks, 2 Mids, 3 Lights)
     and `skin` (Protect skin 0 to 100, default 0). Every default draws what the effect drew before, but a rev-31 sanitiser
     drops the new keys, so the two would normalise one project differently. */
  /* Rev 33 (v17.98, #966 idle work round fourteen): new controls on three existing effects: Colour Balance `skin` (Protect
     skin 0 to 100, default 0) and `mix` (Mix 0 to 100, default 100), Highlights & Shadows `skin` (Protect skin 0 to 100,
     default 0) and `mix` (Mix 0 to 100, default 100), Faded Film `range` (Affects: 0 All, 1 Darks, 2 Mids, 3 Lights) and
     `mix` (Mix 0 to 100, default 100). Every default draws what the effect drew before, but a rev-32 sanitiser drops the new
     keys, so the two would normalise one project differently. */
  /* Rev 34 (v18.00, #966 idle work round fifteen): new controls on three existing effects: Levels `skin` (Protect skin 0 to
     100, default 0) and `mix` (Mix 0 to 100, default 100), Unsharp Mask `skin` (Protect skin 0 to 100, default 0) and `range`
     (Affects: 0 All, 1 Darks, 2 Mids, 3 Lights), Teal & Orange `range` (Affects: 0 All, 1 Darks, 2 Mids, 3 Lights) and `mix`
     (Mix 0 to 100, default 100). Every default draws what the effect drew before, but a rev-33 sanitiser drops the new keys,
     so the two would normalise one project differently. */
  /* Rev 35 (v18.02, #966 idle work round sixteen): new controls on three existing effects: Colourize `skin` (Protect skin 0 to
     100, default 0) and `range` (Affects: 0 All, 1 Darks, 2 Mids, 3 Lights), Colour Wheels `skin` (Protect skin 0 to 100,
     default 0) and `mix` (Mix 0 to 100, default 100), Black & White Mixer `skin` (Protect skin 0 to 100, default 0) and `mix`
     (Mix 0 to 100, default 100). Every default draws what the effect drew before, but a rev-34 sanitiser drops the new keys,
     so the two would normalise one project differently. */
  /* Rev 36 (v18.04, #966 idle work round seventeen): new controls on three existing effects: HSL Mixer `skin` (Protect skin 0 to
     100, default 0) and `mix` (Mix 0 to 100, default 100), Gradient Map `skin` (Protect skin 0 to 100, default 0) and `range`
     (Affects: 0 All, 1 Darks, 2 Mids, 3 Lights), Hue Ramp `skin` (Protect skin 0 to 100, default 0) and `range` (Affects: 0 All,
     1 Darks, 2 Mids, 3 Lights). Every default draws what the effect drew before, but a rev-35 sanitiser drops the new keys, so the
     two would normalise one project differently. */
  /* Rev 37 (v18.05, #966 idle work round eighteen): new controls on three existing effects: Tone Curve `skin` (Protect skin 0 to
     100, default 0) and `keepcol` (Keep colour 0 to 100, default 0), Duotone `skin` (Protect skin 0 to 100, default 0) and `range`
     (Affects: 0 All, 1 Darks, 2 Mids, 3 Lights), HSL Bands `skin` (Protect skin 0 to 100, default 0) and `mix` (Mix 0 to 100,
     default 100). Every default draws what the effect drew before, but a rev-36 sanitiser drops the new keys, so the two would
     normalise one project differently. */
  /* Rev 38 (v18.06, #966 idle work round nineteen): new controls on three existing effects: Gamma `skin` (Protect skin 0 to 100,
     default 0) and `keepcol` (Keep colour 0 to 100, default 0), Exposure `skin` (Protect skin 0 to 100, default 0) and `keepcol` (Keep
     colour 0 to 100, default 0), Colour Pop `skin` (Protect skin 0 to 100, default 0) and `view` (Show selection: 0 Off, 1 On). Every
     default draws what the effect drew before, but a rev-37 sanitiser drops the new keys, so the two would normalise one project
     differently. */
  /* Rev 39 (v18.10, #966 idle work round twenty): new controls on three existing effects: Split Toning `skin` (Protect skin 0 to
     100, default 0), Tint `skin` (Protect skin 0 to 100, default 0), Faded Film `skin` (Protect skin 0 to 100, default 0); and
     Exposure's `keepcol` (Keep colour, rev 38) now keeps each colour's own hue at a saturation no higher than the picture's or
     the plain exposure's, not its channel gaps, so a rev-38 build draws an Exposure with Keep colour above 0 differently. Every
     default draws what the effect drew before, but a rev-38 sanitiser drops the new keys, so the two would normalise one project
     differently. */
  /* Rev 40 (v18.11, #966 idle work rounds twenty-one to twenty-four): new controls on twelve existing effects, each a `skin`
     (Protect skin 0 to 100, default 0) and a `mix` (Mix 0 to 100, default 100; Colour mix on Pop Art): Heat Map, Highlight Bloom,
     Shadow Bloom, Bump Map, Oil Slick, Colour Wash, Light Leak, Dreamy Bloom, Corner Colours, Palette Map, Colour Cycle and Pop
     Art. Every default draws what the effect drew before, but a rev-39 sanitiser drops the new keys, so the two would normalise
     one project differently. */
  /* Rev 42 (#1243 S10, Simple's whole-video effect): the sanitiser keeps `layer.sm.whole` only as exactly true (storage.js SM_FLAGS)
     and drops it where `sm.main` wins. A rev-41 build keeps any plain `whole` as an unknown key, so the two would normalise such a
     layer differently. No build writes anything but `whole: true` on an adjustment layer, so no saved project changes. fp_11 and
     fp_12 in the fixture pin the two rules. FM.SM_V does not move: an older build opens a project holding one exactly as before (a
     pinned adjustment layer that its own steps do not refit). The S10 review added, in this same rev: `whole` only with `stay`, and
     its span `wholeStart` / `wholeEnd` (finite, >= 0, gone with `whole`); fp_13 and fp_14 pin those. */
  /* Rev 44 (#1243 S34 A, Simple's Link; review L1-2, 11 Nov): the sanitiser keeps `project.sm.unlinked` only as exactly true (storage.js
     sanitizeSmProject). A rev-43 build keeps any plain `unlinked` as an unknown key (smKeepUnknown), so the two would normalise such a
     project differently, the resync loop this gate exists to prevent; and a rev-43 peer reads every project as linked, so its Simple
     moves would carry titles along on a peer whose Link says everything stays. `unlinked: 'yes'` in SCHEMA_PROJECT_FIXTURE pins the
     rule. FM.SM_V does not move: an older build opens a project holding it as linked, exactly as before. */
  /* Rev 46 = rev 45's effect params (v18.41, #1246 / #1250, below) PLUS this release's stored field (#1243 S12, Simple's Look for the
     whole video): the sanitiser keeps `layer.sm.look` only as exactly true (storage.js SM_FLAGS). A rev-45 build keeps any plain `look`
     as an unknown key (smKeepUnknown), so the two would normalise such a layer differently. No build writes anything but `look: true` on
     the one Look layer, so no saved project changes. fp_15 in the fixture pins the rule. FM.SM_V does not move: an older build opens a
     project holding one as an ordinary shape with Backdrop Clone and a filter (its steps do not refit it). */
  /* Rev 47 (#1175, the #966 new-effects batch ported by hand from hunt/966-new, where it was rev 16 on v17.59 and never shipped):
     Bokeh Lights (`bokeh`, #966 B10) and ASCII Art (`asciiart`) join the registry, two new effect types with their own keys. An older
     build knows neither type, so it would drop both effects from a project the newer one keeps them in. (The Music cues sound pack
     is sound-effect data in js/sfx.js, not a registry param, so it moves nothing here.) No stored field changes. */
  /* Rev 48 (#1296, #1297, #1298): the sanitiser reads a few things more strictly, and a guest now puts every op its host sends
     to it, so both devices must hold the same answer. A fill picture is a base64 still in one of four formats and nothing after it;
     a shape's fill, a text's colour and the project's background are a colour and nothing more, key by key; a layer's text is at most
     200 000 characters; fontSize is 1 to 7680 (the widest canvas) and a shape's box 1 to 32 768; none of these four changes over time, so
     one held as a list of keys is its first usable value. An older build keeps what this one cuts. Nothing the app itself writes is
     outside them, so no saved project changes. fp_16 to fp_18 in the fixture pin them, and three backgrounds asked in schemaFingerprint.
     Of the same release: the word false is not yes for a camera's focus, its fog and a note's reminder, and a number written as text is
     that number in a sound effect, a behaviour, Trim Path, a dash and the Repeater (#1052, #1053: fp_19 to fp_21, and one project with notes);
     and an effect or a setting this build does not know waits in `fxLater` and `later` instead of being dropped (#1357: fp_17 and fp_18). */
  /* Rev 50 (#1246 clauses 6 and 7): Speed Lines gains `look` (0 Lines, 1 Strokes; a new one starts on Strokes, one without the key is
     Lines), and a new one's `boil` starts at 12 (one without the key stays at 0). Dispersion gains `look` (0 Tear, 1 Dust; a new one starts
     on Dust, one without the key is Tear), `sweep` reaches 5 (Follows Direction), and a new one's Travel, Grain, Edge, Embers and Sweep
     start elsewhere (one without a key stays where it was). An older build knows no `look`: it keeps the key aside in `later` (#1357) and
     draws the old picture, so the two devices would show different pictures of one project.
     It also keeps a setting's Loop turned off (#1399, fp_22) and reads a list of keys as empty before it is judged, not after (#1372, fp_23). */
  C.SCHEMA_REV = 50;   // #1246 clauses 6 and 7: Speed Lines' Look, Dispersion's Look and its Sweep Follows Direction; #1399: a setting's Loop turned off is kept, fp_22; and #1372: broken keys go before anything is judged, fp_23. Before: 49, #1246 (v18.88): Oil Paint's Look and Bristles, Soften Skin's Look and its Smoothing size up to 60. Before: 48, #1296 to #1298: a strict fill picture, and bounds on a layer's text, font size and shape box. Before: 47, #1175: Bokeh Lights and ASCII Art, two new effect types (the #966 batch from hunt/966-new). Before: 46, #1243 S12: a layer's Look flag kept only when true, fp_15, on top of rev 45. Before: 45, #1246 / #1250: new effect params (Blinds Solid, Dispersion Sweep, Starfield Streak, Number Roll Style, Lens Flare ghost shape and colour, CRT power, Card Flip and Cube faces, Clouds look, Rock Noise Stone, Datamosh detail / bloom / cuts; and #1248 carry: Snow & Rain Area legacy 0). Before: 44, #1243 S34 A: the project's Unlinked flag kept only when true. Before: 43, #1248 (v18.38): Snow & Rain's Area control (weather 'area', a button row) moved the effect definitions

  C.active = false;      // no session is running
  C.role = 'owner';

  /* ═══ §21 limits, in one place so no module invents its own ═══════════════════════════════════ */
  C.LIMITS = Object.freeze({
    PEOPLE_DEFAULT: 8, PEOPLE_MAX_PC: 12, PEOPLE_MAX_PHONE: 6,
    LAYERS: 2000,                          // the same ceiling storage.applyScene refuses above
    TX_BYTES: 4 * 1024 * 1024, TX_OPS: 5000, OP_VALUE_BYTES: 2 * 1024 * 1024,
    STRING_LEAF: 200000,                   // text and caption bodies
    NAME: 32, COMMENT: 2000, COMMENTS: 500,
    /* §21 caps comments but says nothing about replies, and an uncapped list inside a capped one is
       not a cap: 5000 replies ride inside ONE `ai` value, from the lowest writable role (queue 921). */
    REPLIES: 200,
    DIAG: 500,                             // the host's diagnostics ring; a peer controls its fill rate
    TX_PER_SEC: 30, TX_BURST: 60, PRESENCE_PER_SEC: 30, OFFERS_PER_MIN: 10,
    TICK_PC: 100, TICK_PHONE: 125, BIG_ATOMIC: 8 * 1024, BIG_ATOMIC_HZ: 2, QUIET: 250,
    SWEEP_MIN: 1000, SWEEP_FACTOR: 20,
    COALESCE: 50,
    PING: 2000, OFFLINE_AFTER: 6000, PRESENCE_PURGE: 60000, LEASE_EXPIRY: 30000,
    ICE_GATHER: 3000, ICE_CONNECT: 20000,
    /* #967: the guest's answer code waits this long for the owner to paste it — copied, sent in a message, opened,
       copied and pasted on the other phone. ICE_CONNECT only starts once the owner's side starts (collab-ui.js
       answeredWithin); measured with two separate Chromes, a guest's peer connection sat three minutes waiting and
       still connected the moment the answer was pasted. */
    CODE_ANSWER_WAIT: 10 * 60000,
    /* #967: how long a link is HELD after its peer connection 'failed' (or the other side went silent) before it is
       closed for good — the person is shown offline and told at once, and cut off only after this. Why 120 s: see
       collab-link.js, "'FAILED' IS NOT FINAL". */
    LINK_GRACE: 120000,
    RING_BATCHES: 2000, RING_BYTES: 8 * 1024 * 1024,
    HASH_IDLE: 2000, HASH_MIN: 10000, HASH_ESCALATE: 3, HASH_WINDOW: 600000,
    OUTBOX_OPS: 5000, OUTBOX_BYTES: 4 * 1024 * 1024,
    /* #1020: guest document holds cover the host ring's byte budget. At 10 edits/s (100 ms ticks),
       1000 messages cover about 100 s of export/jobs before catch-up replaces the held document copy. */
    HELD_MESSAGES: 1000, HELD_BYTES: 8 * 1024 * 1024,
    UNDO_STEPS: 120,
    CKPT_EVERY: 600000, CKPT_KEEP: 10,
    KNOCK_TIMEOUT: 120000, PENDING_JOIN: 24 * 3600 * 1000,
    /* #967 B5: after the owner's "Not now" to an ask to edit, how long before the same person may ask again. The host
       keeps it (collab-session.js onAsk) — a phone that ignores its own copy still cannot put a second card up. */
    ASK_COOLDOWN: 120000,
    /* ⚠️ ONE NUMBER, NOT TWO (queue 921 S3 review). The joining device's wait and the owner's knock
       card were separate constants — 30 s against 120 s — so an owner who took 40 seconds to pick up his
       phone answered a guest that had already given up and closed its connection: `addPeer` then ran
       against a dead link and left a member in his people list who was never there. The joiner's wait is
       DERIVED from the knock it is waiting on, plus the room a handshake and a snapshot need. */
    JOIN_WAIT: 120000 + 20000,
    ACK_CACHE: 64,                         // §7.1 step 3: the acks kept per member for a resend
    /* S8: a copy of the document (a hello's tail or snapshot, a resync) per member — three at once, then one
       every two seconds; a request past that is owed, not refused (collab-session.js `catchUp`). */
    CATCHUP_BURST: 3, CATCHUP_EVERY: 2000,
    /* S8 review: the host's CURRENT VALUE for refused ops (§7.1 step 11) is a copy of whatever they named — a
       Viewer naming every layer was handed the whole document per tx. Per tx at most FIX_OPS ops / FIX_BYTES,
       and per member a budget of FIX_BURST bytes refilled at FIX_PER_SEC; past either the ack says `resync`
       and the copy goes through `catchUp`'s budget instead. */
    FIX_OPS: 200, FIX_BYTES: 512 * 1024, FIX_BURST: 1024 * 1024, FIX_PER_SEC: 256 * 1024,
    /* S8 review: everything in `P/comments` together. The count caps multiply to ~200 M characters, all of it
       writable by the lowest writable role, in a document that autosaves into a ~5 MB localStorage. */
    COMMENT_BYTES: 1024 * 1024,
    /* S8 review: envelopes a rendezvous will try to OPEN per room per second (one decrypt per member key in the
       hub), before any of them has proved it is anybody's. Honest traffic is a few a minute. */
    ENV_PER_SEC: 20, ENV_BURST: 60,
    /* S8 review: a removed member's token is kept only to sign "removed" to its device — REVOKED_TELLS answers
       at most, one at a time and never in a member's slot, and then its envelopes stop opening at all. */
    REVOKED_TELLS: 3,
    /* ═══ S6: the relay and the reconnect (§13.5, §14.3, §14.4, §22) ═══
       §13.5's schedule: every 3 s for two minutes, every 10 s to ten minutes, every 30 s after that.
       ⚠️ OFFERS_PER_MIN IS PER SENDER, and OFFERS_ALL_PER_MIN caps the room (S6, measured against the
       spec's own numbers). §14.3 says a host rejects "more than 10 offers per minute", and §13.5 has a
       reconnecting guest retry every 3 s — twenty offers a minute from ONE honest guest, so read
       literally the host would refuse the very reconnect the schedule exists for, and two guests coming
       back after his phone unlocks would lock each other out. So the ten is per peer tag, the room as a
       whole takes thirty, and an attempt waits ANSWER_WAIT for its answer before the next one starts
       (≈ 6.7 offers a minute at the fastest cadence — under the ten). */
    RETRY_FAST: 3000, RETRY_FAST_FOR: 120000, RETRY_MID: 10000, RETRY_MID_UNTIL: 600000, RETRY_SLOW: 30000,
    ENV_SKEW: 120000, NONCE_TTL: 600000, OFFERS_ALL_PER_MIN: 30,
    RELAY_UP: 8000,                        // §22: no driver connected within 8 s → "Couldn't reach the free connection service"
    ANSWER_WAIT: 6000,                     // one offer's wait for its answer before the next attempt
    PJS_HEARTBEAT: 5000, PJS_ID_TAKEN_FOR: 60000, MQTT_KEEPALIVE: 30,
    PENDING_ADMIT: 4,                      // relay offers being answered at once, on the host — per door (S6 review)
    /* S6 review: a 9-character code lives this long after it was last on the owner's screen. Its topic is
       one fixed function of 45 bits, so a code that never expired could be cracked at leisure; one that
       lives half an hour cannot, and members come back through the hub, never through the code. */
    CODE_TTL: 30 * 60000
  });

  /* The op grammar (§6.1), as data, so the schema fingerprint below moves when the wire moves.
     `f` on `lr` and `a` on `ai` are optional; everything else listed is required. */
  C.OP_GRAMMAR = Object.freeze({
    s: ['p', 'v'], d: ['p'],
    li: ['id', 'a', 'v'], lr: ['id'], mv: ['id', 'a'],
    ai: ['p', 'k', 'v'], ar: ['p'], am: ['p', 'a']
  });

  /* ═══ SCHEMA FINGERPRINT (§14.7) ══════════════════════════════════════════════════════════════
   *
   * Two devices may run different builds; they may not run different DOCUMENT RULES. If the sanitizer,
   * an effect's parameter defaults or the op grammar change under one of them, the same document
   * normalizes to two different things and every hash after that disagrees for a reason no user can
   * see. So: hash the rules, pin the hash, and fail the suite when it moves.
   *
   * 📐 DECIDED AGAINST THE SPEC LINE, and §14.7 has been updated to match. It asked for
   * `cyrb53(canon(_sanitizeLayers(KITCHEN_SINK)) + canon(fxRegistry param defs) + canon(normalizeDerived(FIXTURE2)))`
   * with KITCHEN_SINK living in the suite. Two problems, both measured here:
   *   · `normalizeDerived` is the bridge's (S2). Including it now is impossible; leaving a term out
   *     silently would make the constant mean something different from what its own spec line says.
   *     It is added in S2, which bumps SCHEMA_REV and re-pins the constant — that is what the bump is
   *     for, and joining across the two stages is refused by PROTO/SCHEMA_REV anyway.
   *   · a fixture that lives in tests/tests.js while the constant lives here is two sources of truth
   *     for one number. Anyone editing the fixture to cover a new shape would "fix" the constant to
   *     match and the gate would quietly stop guarding anything. The fixture is therefore HERE, beside
   *     the constant, and the suite only compares.
   * The op grammar is included, which the spec line omitted: a changed op shape is exactly the kind of
   * incompatibility this gate exists to refuse, and it costs one canon() of a frozen literal.
   */
  C.SCHEMA_FIXTURE = function () {
    return [{
      id: 'fp_1', type: 'text', name: 'Fingerprint', start: 0, duration: 4,
      text: 'Ab', transform: { x: 1, y: 2, scale: 1, rotation: 0, opacity: 1 },
      captions: [{ start: 0, end: 1, text: 'one' }],
      masks: [{ id: 'fpm', mode: 'add', path: [[0, 0], [8, 0], [8, 8]] }],
      effects: [{ type: 'blur', enabled: true, params: { radius: 3 } }, { type: 'blur', enabled: true, sm: 1, params: { radius: 2 } }, { type: 'blur', enabled: true, sm: 'x', params: { radius: 1 } }],
      audioFx: [{ type: 'reverb', enabled: true, params: {} }],
      behaviors: [{ type: 'wiggle', prop: 'x', enabled: true, params: {} }],
      speed: { kf: [{ t: 0, v: 1, e: 'linear' }, { t: 2, v: 2, e: 'easeIn' }] },
      // Simple mode (SCHEMA_REV 8): junk, a plain unknown sub-key and a newer build's object sub-key, side by side
      sm: { main: 'yes', stay: true, row: 2, future: { a: 1 } }, srcW: 1920, srcH: -4, srcRev: 0, pick: { b: 'pk1', i: 2, x: 1 }
    }, {
      /* Rev 48 (#1296 to #1298; here, ahead of rev 28's, because the lines at the end are Simple's): a fill picture is a base64 still and nothing
         after it; a fill and a text's colour are a colour and nothing more, asked key by key; the sizes a layer is drawn at have an end, and one held
         as a list of keys is its first value; a text that is a number is its figures. A rev 47 build keeps every one of these as it came. fp_18's
         colour is an honest one in a late spelling: kept by both. */
      id: 'fp_16', type: 'shape', name: 'S16', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], fillMode: 'media',
      fillImage: 'data:image/png;base64,AAAA),url(a)', fill: { kf: [{ t: 0, v: '#ffffff', e: 'linear' }, { t: 1, v: '#fff,url(a)', e: 'linear' }] }, shapeW: 1e12, shapeH: -5
    }, {
      id: 'fp_17', type: 'text', name: 'S17', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, text: 42, color: 'url(a)', fontSize: 1e9,
      effects: [{ type: 'notyet', enabled: true, params: { a: 1 } }, { type: 'blur', enabled: true, params: { radius: 4, notyet: 2 } }, { type: 'not yet' }]
    }, {
      id: 'fp_18', type: 'text', name: 'S18', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, text: 'd', color: 'oklch(0.7 0.1 200)',
      fontSize: { kf: [{ t: 0, v: 40, e: 'linear' }, { t: 1, v: 50, e: 'linear' }] },
      effects: [{ type: 'blur', enabled: true, params: { radius: 5 }, later: { radius: 9, notyet: 3 } }], fxLater: [{ at: 0, fx: { type: 'blur', enabled: true, params: { radius: 6 } } }, { at: 1, fx: { type: 'notyet2' } }, 7]
    }, {
      id: 'fp_19', type: 'camera', name: 'S19', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, focus: { enabled: 'false', distance: 0 }, fog: { enabled: 'yes' }
    }, {
      id: 'fp_20', type: 'shape', name: 'S20', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], behaviors: [{ type: 'wiggle', prop: 'x', params: { amp: '35.5', freq: 'fast' } }],
      trimPath: { enabled: true, start: '0.25', end: '0.5' }, stroke: { width: 4, color: '#ffffff', dash: { enabled: true, length: '20', gap: '1e9' } }, repeater: { enabled: true, copies: '4', opacity: 'half' }
    }, {
      id: 'fp_21', type: 'audio', name: 'S21', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, audioFx: [{ type: 'reverb', enabled: true, params: { mix: '0.25', decay: 'long' } }]
    }, {
      /* Rev 50 (#1399): on a clip that loops, one effect setting and one mask path with their own Loop turned off. A rev-49 build drops the word, and
         its next rebuild gives both the clip's loop. */
      id: 'fp_22', type: 'shape', name: 'S22', start: 0, duration: 4, loopMode: 'cycle', transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      masks: [{ id: 'fpm22', mode: 'add', path: { loopMode: 'none', kf: [{ t: 0, v: [[0, 0], [8, 0], [8, 8]], e: 'linear' }, { t: 1, v: [[1, 0], [9, 0], [9, 8]], e: 'linear' }] } }],
      effects: [{ type: 'blur', enabled: true, params: { radius: { loopMode: 'none', kf: [{ t: 0, v: 1, e: 'linear' }, { t: 1, v: 2, e: 'linear' }] } } }]
    }, {
      /* Rev 50 (#1372): a speed, a volume and a draw-from with no key left that can be read are the plain value at once. A rev-49 build leaves each
         as an empty object, which its next look makes the plain value. */
      id: 'fp_23', type: 'video', name: 'S23', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      speed: { kf: [] }, volume: { kf: [{ t: 'late', v: 1 }] }, trimStart: { kf: [{ t: 0, v: null }] }
    }, {
      /* Rev 28: the time bounds. Each value is either kept by rev 28 and cut by rev 27, or past the new bound, so the
         clamp result pins the bound itself (the v17.85 storage review). */
      id: 'fp_2', type: 'text', name: 'Long', start: -1e9, duration: 4, trimStart: 1e12,
      text: 'a b', transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      captions: [{ start: 0, end: 5000, text: 'a b', words: [0, 4000] }],
      masks: [{ id: 'fpm2', mode: 'add', path: { kf: [{ t: 5000, v: [[0, 0], [8, 0], [8, 8]], e: 'linear' }, { t: 1e12, v: [[0, 0], [8, 0], [8, 8]], e: 'linear' }] } }],
      effects: [{ type: 'blur', enabled: true, params: { radius: { kf: [{ t: -1e12, v: 1, e: 'linear' }, { t: 5000, v: 2, e: 'linear' }] } } }]
    }, {
      /* Rev 30: the transition into a clip. Kept: a shape's at the top length with an extra key (dropped), an image's at the bottom
         length. Dropped: an unknown type, a length just past either edge, a text layer's, a sound-only clip's, one that is not an object. */
      id: 'fp_3', type: 'shape', name: 'T3', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: { type: 'dipwhite', d: 3, x: 1 }
    }, {
      id: 'fp_4', type: 'image', name: 'T4', start: 4, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: { type: 'crossfade', d: 0.1 }
    }, {
      id: 'fp_5', type: 'image', name: 'T5', start: 8, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: { type: 'wipe', d: 1 }
    }, {
      id: 'fp_6', type: 'video', name: 'T6', start: 12, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: { type: 'dipblack', d: 3.01 }
    }, {
      id: 'fp_7', type: 'video', name: 'T7', start: 16, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: { type: 'crossfade', d: 0.09 }
    }, {
      id: 'fp_8', type: 'text', name: 'T8', start: 20, duration: 4, text: 'c', transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: { type: 'crossfade', d: 1 }
    }, {
      id: 'fp_9', type: 'video', name: 'T9', start: 24, duration: 4, audioOnly: true, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: { type: 'crossfade', d: 1 }
    }, {
      id: 'fp_10', type: 'image', name: 'T10', start: 28, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, trIn: 'crossfade'
    }, {
      /* Rev 42 (#1243 S10): `whole` is a true-only flag (a rev-41 build keeps a non-true one as a plain unknown key), and main wins
         over it as over stay and tail. fp_11 pins the first rule, fp_12 the second. */
      id: 'fp_11', type: 'adjustment', name: 'W11', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], sm: { stay: true, whole: 1 }
    }, {
      id: 'fp_12', type: 'adjustment', name: 'W12', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], sm: { main: true, whole: true }
    }, {
      /* Rev 42, the S10 review (F2, and the span the fit compares): whole goes with Stay put, and its span (`wholeStart` / `wholeEnd`) is a
         finite time from 0 that goes with whole. A rev-41 build keeps all of these as plain unknown keys. fp_13 (whole and a span, no stay)
         pins whole-without-stay and span-without-whole, fp_14 (a span of a string and a negative) the time rule. */
      id: 'fp_13', type: 'adjustment', name: 'W13', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], sm: { whole: true, wholeStart: 0, wholeEnd: 4 }
    }, {
      id: 'fp_14', type: 'adjustment', name: 'W14', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], sm: { stay: true, whole: true, wholeStart: 'x', wholeEnd: -1 }
    }, {
      /* Rev 46 (#1243 S12): `look` is a true-only flag; a rev-45 build keeps a non-true one as a plain unknown key. fp_15 pins it. */
      id: 'fp_15', type: 'shape', name: 'K15', start: 0, duration: 4, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], sm: { stay: true, look: 1 }
    }];
  };
  /* …and a project carrying Simple's project keys (SCHEMA_REV 8): `home` any string ≤ 32 is kept, `v` clamped, junk dropped. */
  const SCHEMA_PROJECT_FIXTURE = function () {   // not on C: the S0 test pins FM.collab's exports
    return { width: 320, height: 240, fps: 30, duration: 4, background: '#000000',
             sm: { v: 1.4, home: 'nope', adopted: 'yes', unlinked: 'yes', mrev: -1, later: { a: [1, 2] } } };   // unlinked: rev 44
  };

  /* ═══ THE DERIVED-WRITER TERM (§14.7, added in S2) ═════════════════════════════════════════════
   *
   * The three writers in §11.1 edit the document FROM the document. Two devices that disagree about
   * what `autoFitDuration` computes will disagree about D forever, for a reason neither person can
   * see: each one keeps "correcting" the other, and the divergence detector resyncs in a loop. That is
   * exactly what the fingerprint is for, and S1 left it out only because the bridge did not exist yet.
   *
   * ⚠️ IT IS MEASURED BY RUNNING THEM, not by hashing their source. Hashing source text would move the
   * number when a comment changed — and this gate REFUSES A JOIN, so a false positive means two of his
   * own devices cannot talk to each other after a build that changed nothing. He ships 20–30 builds a
   * day (§14.7's own reasoning); the number must move when the RULES move and not before.
   *
   * ⚠️ AND THAT MEANS SWAPPING `FM.scene` FOR A FIXTURE, briefly. `autoFitDuration` and
   * `inheritLoopModes` read and write `FM.scene` directly — they take no argument — so the only way to
   * ask them what they compute is to give them something to compute it from. The swap is SYNCHRONOUS
   * (no awaits, no rAF can interleave), it restores in a `finally`, and it puts `FM.time` back too,
   * because autoFitDuration clamps the playhead. Parameterising the two functions instead would be a
   * refactor of app.js and timeline.js that S2 has no other reason to make, on the two functions the
   * whole timeline depends on — a much larger risk than a swap that cannot be observed.
   * The fixture carries FIXED uids, because `stampIds` mints random ones and a fingerprint that
   * changed every time it was measured would be worse than no fingerprint at all. */
  C.DERIVED_FIXTURE = function () {
    return {
      project: { width: 320, height: 240, fps: 30, duration: 0, background: '#000000', loopIn: 1, loopOut: 99 },
      layers: [
        { id: 'd1', type: 'shape', name: 'One', start: 0, duration: 4, loopMode: 'loop',
          transform: { x: { kf: [{ t: 0, v: 0, e: 'linear' }, { t: 2, v: 9, e: 'linear' }] }, y: 0, scale: 1, rotation: 0, opacity: 1 },
          effects: [{ uid: 'dfx00001', type: 'blur', enabled: true, params: {} }] },
        { id: 'd2', type: 'camera', name: 'Cam', start: 0, duration: 1,
          transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 } }
      ]
    };
  };
  C.derivedFingerprint = function () {
    const P = C.path;
    if (!P || !C.bridge || !FM.scene) return null;
    const saved = FM.scene, savedTime = FM.time;
    const fx = C.DERIVED_FIXTURE();
    try {
      FM.scene = fx;
      C.bridge.normalizeDerived();
    } catch (e) { return null; } finally { FM.scene = saved; FM.time = savedTime; }
    return P.canon({ project: C._viewOfProject(fx.project), layers: fx.layers });
  };

  /* Recomputed on demand; never at load. Returns null when the app pieces it hashes are absent, so a
     caller can say "cannot be measured" instead of inventing a number. */
  C.schemaFingerprint = function () {
    const P = C.path;
    if (!P || !FM.storage || !FM.storage._sanitizeLayers || !FM.fxRegistry) return null;
    const der = C.derivedFingerprint();
    if (der === null) return null;
    const L = C.SCHEMA_FIXTURE();
    FM.storage._sanitizeLayers(L);
    const PJ = SCHEMA_PROJECT_FIXTURE();
    if (FM.storage._clampProjectDims) FM.storage._clampProjectDims(PJ);
    const defs = (FM.fxRegistry.all() || []).map(function (e) {
      return [e.type, (e.params || []).map(function (p) {
        /* …and a button row's VALUES (#966 opts11): the sanitiser keeps a segment value only if it is one of them (storage.js
           safeFxParam), so a row that gains, loses or renumbers a button normalises an old project differently. Labels are not hashed. */
        return [p.key, p.type, p.default, p.legacy, p.min, p.max, p.keyframable !== false ? 1 : 0, (p.options || []).map(function (o) { return o[0]; })];
      })];
    }).sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    /* …and what is left of a project's background (rev 48): a colour, none, or more than a colour, which goes. Asked here, the project fixture's own
       lines being Simple's. */
    defs.push(['project background', ['#102030', null, 'url(a)'].map(function (v) {
      const p = { width: 320, height: 240, fps: 30, duration: 4, background: v };
      if (FM.storage._clampProjectDims) FM.storage._clampProjectDims(p);
      return p.background;
    })]);
    const notes = { width: 320, height: 240, fps: 30, duration: 4, notes: [{ id: 'a', text: 'x', remind: 'false' }, { id: 'b', text: 'y', remind: true }] };
    if (FM.storage._clampProjectDims) FM.storage._clampProjectDims(notes);
    defs.push(['project notes', notes.notes]);
    /* …AND THE AUDIO EFFECTS' (#482 batch 3 review). Only FM.fxRegistry was hashed, and the fixture's one audio effect is
       a Reverb, so a build that gave Pitch Shift a Fine tune, moved Semitones to ±24 and gave both EQs their corners
       hashed the same as the build before it — and the two would have joined one session while their sanitisers
       normalised the same effects differently (the older one strips Fine tune and clamps Semitones 20 to 12). The audio
       sanitiser keeps exactly these five facts per param (storage.js sanitizeAudioFx), so these are what can disagree. */
    /* …and `legacy` since #482 polish 7.1: the sanitiser now fills a missing key with it where a control declares one, so two
       builds whose legacy differ normalise the same old project to different values. */
    const adefs = FM.audioFxRegistry ? (FM.audioFxRegistry.all() || []).map(function (e) {
      return [e.type, (e.params || []).map(function (p) { return [p.key, p.min, p.max, p.def, p.keyframable !== false ? 1 : 0, p.legacy]; })];
    }).sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }) : null;
    return P.cyrb53(P.canon(L) + '|' + P.canon(defs) + '|' + P.canon(adefs) + '|' + P.canon(C.OP_GRAMMAR) + '|' + der + '|r' + C.SCHEMA_REV +
                    '|p' + P.canon(PJ) + '|smv' + (FM.SM_V || 0));   // SM_V moves only with a SCHEMA_REV bump (§2.3)
  };

  /* Measured by `921 S1 SCHEMA_FP gate…`. When that test fails it prints the new number and the reason
     the rules moved; bump SCHEMA_REV and paste the number here — never the other way round. */
  C.SCHEMA_FP = 471810516102587;   // SCHEMA_REV 50 (#1246 clauses 6 and 7, #1399, #1372). Measured 22 Dec by `921 S1 the schema fingerprint gate` in node (the whole app on a stand-in page, which gives rev 49's number exactly). Before: 6531068282709813, SCHEMA_REV 49 (#1246, v18.88: Oil Paint's Look and Bristles, Soften Skin's Look and Smoothing size). Measured 19 Dec by `921 S1 the schema fingerprint gate` at rev 49, 1280, on land/mem1. Before: 5950856299723484, SCHEMA_REV 47 (#1175: Bokeh Lights and ASCII Art, two new effect types). Measured 11 Dec by `921 S1 the schema fingerprint gate` at rev 47, 1280, on land/fx1175 (8b218fda4, on v18.77); the whole 921 S1 stage and S7 LOCK green on it. Before: 1165714573301265 — SCHEMA_REV 46 (#1243 S12 on top of rev 45): a layer's Look flag kept only when true, fp_15. Measured 17 Nov by `921 S1 the schema fingerprint gate` at rev 46, 1280, on v18.41 + Simple release 7; before: 2473754717662702 at rev 45 (v18.41), and 2246342054236627 at rev 46 on land/r9 without rev 45's params (never shipped). SCHEMA_REV 45 (#1248 carry): weather 'area' gained legacy 0. Measured 17 Nov by `921 S1 the schema fingerprint gate` at rev 45; before: 4655892608289749 (rev 45, the #1246 / #1250 params). Before that: SCHEMA_REV 44 (#1243 S34 A, review L1-2): the project's Unlinked flag kept only when true, `unlinked: 'yes'` in the schema's project fixture. Measured 11 Nov by `921 S1 the schema fingerprint gate` at rev 44, 1280; before: 4747328505700994 at rev 43 (#1248, v18.38): weather gained Area (Inside the layer / Whole frame). Measured 11 Nov by `921 S1 the schema fingerprint gate` at rev 43; before:  // SCHEMA_REV 42 (#1243 S10): the Whole flag kept only when true, fp_11 / fp_12; the S10 review's whole-only-with-stay and wholeStart / wholeEnd, fp_13 / fp_14. Measured 9 Nov by `921 S1 the schema fingerprint gate` at rev 42 (5720067090430967 before the review's rules, never shipped); before: 7533255701768435 at rev 41 (v18.15, #482 4.6: the Filter's Apply as), 6290761865100751 at rev 40.
                                    // measured 13 Oct in node on this tree (the app's collab-core, storage and registries in a vm; the same harness gives fb2's 6375563268202997 and fx-all's 4775724801447341 exactly); before: fb2 (SCHEMA_REV 9) 6375563268202997. `921 S1 the schema fingerprint gate` has not run on it in a browser yet

  /* ═══ S2: THE HOOKS THE APP CALLS ═════════════════════════════════════════════════════════════
   *
   * Every one of these is a seam S0 already installed (§4.2). They exist here so that the S0 call
   * sites — `FM.collab.beforeSnap()`, `FM.collab.undo()`, `FM.collab.reachable(id)` — reach something
   * real once a session is attached, and answer in one comparison when one is not.
   *
   * ⚠️ `active` IS THE ONLY SWITCH, AND ONLY attach() TOUCHES IT. Every hook below is guarded on the
   * session existing rather than on `active` alone, so a half-torn-down session cannot throw inside a
   * commit — which would take the whole editor down for a feature the person may not even be using. */
  C.session = null;

  let undoHandover = false;     // §10.5: outlives the session, until the project is switched
  /* ⚠️ …AND SO MUST THE SESSION IT IS DELEGATED TO (queue 921 S3 review). `undoHandover` outliving the
     session is §10.5 working as designed — a solo undo right after a session must not revert a guest's
     work with a pre-session snapshot. But `detach()` nulled `C.session` and left the flag set, so
     `C.undo()` looked up a session that was gone and returned false FOREVER: from Stop sharing (or
     Labs off) until the project was switched, Ctrl-Z and both buttons silently did nothing, and the
     tidy-up that arming had committed to HIS document could no longer be undone at all. The flag is
     right; what was missing is somewhere for it to point. The stopped session still holds the undo
     stacks and still applies locally (`stop()` only closes links), so it is kept HERE and released by
     the same `onReset` that releases the flag — one lifetime, not two. */
  let handoverSession = null;
  let ticker = null;
  let pendingReload = false;

  function S() { return C.session; }
  /* The session UNDO may reach: the live one, or the last one while the hand-over is still on. */
  function US() { return C.session || (undoHandover ? handoverSession : null); }

  C.attach = function (session, opts) {
    const o = opts || {};
    /* ⚠️ IDEMPOTENT, AND IT HAS TO BE (queue 921). `share()` does not open a project, so nothing on
       that path reaches `history.reset()` → `onReset()`, which is the only thing that stands a session
       down. A second Share — a double tap, or re-arming after a peer dropped — therefore left session
       1 running: `ticker` was reassigned without the old interval being cleared, so `detach()` could
       only ever stop the newest one, and the orphan kept ticking for the life of the page with its
       peer endpoints still bound. After a project switch it would diff ITS base against whatever
       document was now open, and its room's ops would be applied straight into that document. */
    const prev = C.session;
    if (prev && prev !== session) { try { prev.stop('replaced'); } catch (e) {} }
    if (ticker) { clearInterval(ticker); ticker = null; }
    C.session = session;
    C.active = true;
    C.role = session.role || 'editor';
    undoHandover = true;
    handoverSession = session;
    if (C.bridge && session.adapter === C.bridge) C.bridge.install();   // a PlainAdapter session has no DOM to listen to
    /* S5: presence is the only other thing a session switches on, and it too refuses a PlainAdapter
       session — there is no screen to draw the other people on. Its timer follows `autoTick` like the
       engine's, so a suite that ticks by hand ticks presence by hand too. */
    if (C.presence) { try { C.presence.attach(session, o); } catch (e) { C.lastError = e; } }
    if (o.autoTick !== false) {
      const ms = (FM.mobile && FM.mobile.isPhone && FM.mobile.isPhone()) ? C.LIMITS.TICK_PHONE : C.LIMITS.TICK_PC;
      ticker = setInterval(function () { try { session.tick('hot'); } catch (e) { C.lastError = e; } }, ms);
    }
    if (FM.history && FM.history.syncButtons) FM.history.syncButtons();
    /* S7: somebody who JOINS as a Viewer or Commenter is read-only from the first frame — no `role`
       message ever arrives to say so, because nothing changed. Found by photographing a Viewer's phone:
       the + and every inspector control were live until the first role change. */
    if (C.ui && C.ui.applyRoleClasses) { try { C.ui.applyRoleClasses(); } catch (e) {} }
    return session;
  };

  C.detach = function (opts) {
    const s = C.session;
    if (s && s._clearTxFlush) s._clearTxFlush();
    C.session = null;
    C.active = false;
    C.role = 'owner';
    if (ticker) { clearInterval(ticker); ticker = null; }
    if (C.bridge) C.bridge.uninstall();
    /* …and every overlay, listener and timer presence made goes with it (§23: no session, no presence). */
    if (C.presence) { try { C.presence.detach(); } catch (e) {} }
    /* S6: the relay, the wake lock and any reconnect belong to the session they were started for. They
       live in collab-ui.js (they are what a person sees and what the network sees), and they are taken
       down HERE rather than at each of the four doors a session leaves by — Stop sharing, Labs off, a
       project switch, a leave — because a relay that outlived its session would keep answering
       strangers' offers for a room nobody is in. */
    if (C.ui && C.ui.onDetach) { try { C.ui.onDetach(s); } catch (e) {} }
    if (FM.history && FM.history.syncButtons) FM.history.syncButtons();
    /* §14.8: a service-worker takeover that arrived mid-session was held, because reloading then drops
       the connection and with it anything not yet sent — which reads as "it lost my work". */
    /* ⚠️ …EXCEPT WHEN THE CALLER STILL HAS WORK TO FINISH (S8 review): Leave copies the linked project into his own
       AFTER the session lets go, and a reload fired here unloaded the page in the middle of that copy. It calls
       `runPendingReload` once the copy has settled. */
    if (!(opts && opts.holdReload)) C.runPendingReload();
    return s;
  };
  C.runPendingReload = function () {
    if (!pendingReload || C.session) return false;
    pendingReload = false;
    try { C._reload(); } catch (e) {}
    return true;
  };

  /* ⚠️ US(), NOT S() (queue 690, sixth hunt): after Stop sharing ↶ still goes to the stopped session (§10.5, below),
     so what he does after it has to be recorded THERE — or ↶ skips his newest change and takes back one he made during
     the session. history.commit calls these while `undoActive()` for the same reason; the session records locally and
     sends nothing once it has stopped (collab-session.js pushLocal). */
  C.beforeSnap = function () { const s = US(); if (s) s.beforeSnap(); };
  C.drew = function (was, now) { const s = US(); if (s && s.drew) s.drew(was, now); };   // #1199 (js/history.js drew)
  C.afterCommit = function (meta) { const s = US(); if (s) s.afterCommit(meta); };   // Simple mode P2: the step's {label, ed, arr}
  C.beforeFlush = function () { const s = S(); if (s) s.beforeFlush(); };

  /* §10.5: undo stays delegated after a session ends, until the project is switched or the page
     reloads — otherwise a solo undo right afterwards would revert a guest's work with a snapshot. */
  C.undoActive = function () { return undoHandover; };
  C.undo = function () { const s = US(); return s ? s.undo() : false; };
  C.redo = function () { const s = US(); return s ? s.redo() : false; };
  C.lastStep = function () { const s = US(); return s && s.lastStep ? s.lastStep : null; };   // 2.6 (§11): {label, ed, arr, soft, who} of the step the last undo / redo ran
  C.canUndo = function () { const s = US(); return s ? s.canUndo() : false; };
  C.canRedo = function () { const s = US(); return s ? s.canRedo() : false; };
  C.redoDepth = function () { const s = US(); return s && s._undoDepth ? s._undoDepth().redo : 0; };   // #980: the switch's redo line counts steps

  /* history.reset() runs on every project open, import and boot: the session stands down (§12.1
     `paused`) and the borrowed undo goes back. NOT gated on `active` — the hand-back is exactly the
     thing that has to happen after a session has already ended.

     ⚠️ A RESET IS NOT ALWAYS A DOCUMENT CHANGE, AND THE BOOT'S LAST ONE IS NOT (queue 921 S2).
     `js/app.js`'s boot ends with `FM.storage.load().then(restored => { if (restored) history.reset() })`
     — an ASYNC tail that lands whenever IndexedDB and the media hydrate are done, which on a phone with
     a real project is hundreds of milliseconds after the editor is already on screen and tappable.
     Anything that armed a session in that window — §12.4's reload recovery, which BY ITS NATURE runs at
     boot, or a tap on Share while `load()` is still in flight — was stood down by it: `stop('paused')`
     closes the link and sends `bye` to the room, so the recovered outbox is DROPPED with no toast, no
     report and no error anywhere. Measured in tier 3, one run in three: the guest sent `hello` and 10 ms
     later `bye`, and the offline edit it had just recovered never reached the host. That is exactly the
     loss §12.4 exists to prevent, and the reset causing it belongs to the very document the session is
     attached to.

     So: stand down when the open project is no longer the one this session is bound to — the same
     comparison `pushLocal` already uses as its lock — or when the caller SAYS the document is about to
     be replaced. `projects.open()` is that caller: it stands the session down while the id it is
     leaving is still the current one, which is the whole point of doing it there (see storage.js). */
  C.onReset = function (opts) {
    const s = S();
    if (!s) { undoHandover = false; handoverSession = null; afterReset(); return; }
    /* bughunt8 #2b: "the open project" is THIS tab's (FM.storage.openProjectId), as pushLocal asks: read from the shared pointer, any
       reset here (the boot's own tail, his reload recovery) stood down a session on the project still open here once another tab had
       opened a project of its own. */
    if (!(opts && opts.force) && s.pid && FM.storage && FM.storage.openProjectId && FM.storage.openProjectId() === s.pid) return;
    undoHandover = false;
    handoverSession = null;
    /* #967 B3 review: `paused` is only true for people who come back by themselves — the UI tells anybody who joined with a
       long code that it ended for them, first (collab-ui.js U.beforePause). */
    if (C.ui && C.ui.beforePause) { try { C.ui.beforePause(s); } catch (e) {} }
    try { s.stop('paused'); } catch (e) {}
    C.detach();
    afterReset();
  };
  /* S6 (§12.1 paused → arming, §12.2 reconnect): the document that is open now may be one this device is
     sharing, or somebody else's shared copy. collab-ui.js decides — and does nothing at all with Labs
     off, which is the one question it asks first — on the next turn, once the open has finished. */
  function afterReset() { if (C.ui && C.ui.afterReset) { try { C.ui.afterReset(); } catch (e) {} } }

  /* §4.2: media a deleted layer still needs, because this person's undo can bring it back. */
  C.reachable = function (id) { const s = S(); return s ? s.reachable(id) : false; };
  C.isGuest = function () { return !!C.active && C.role !== 'owner'; };

  /* ═══ S7: WHAT THIS DEVICE'S ROLE LETS IT DO (§16) ═══════════════════════════════════════════════
   * One answer, asked by every courtesy in the app — the canvas and timeline gesture guards, the + button,
   * the inspector, the export gate, the comments card. ⚠️ THESE ARE COURTESIES. The host refuses anything a
   * role may not do whatever a device sends (collab-host.js `allowed`), and a read-only session writes
   * back from base whatever slipped past the UI (collab-session.js `revertToBase`). A device that lies
   * about its own role gains nothing: the host has never asked it.
   * A session that has ENDED is no longer anybody's room — the copy is his to do what he likes with, so
   * nothing is read-only after `bye` (the next open detaches it into a project of his own anyway). */
  C.myRole = function () {
    const s = C.session;
    if (!s || !C.active || s.ended || s.active === false) return 'owner';
    return s.isOwner ? 'owner' : (s.role === 'viewer' || s.role === 'commenter' ? s.role : 'editor');
  };
  function roleReadOnly() { const r = C.myRole(); return r === 'viewer' || r === 'commenter'; }
  /* …and a guest holding as many offline changes as §13.1 allows (5000 ops / 4 MB) is read-only until they are
     sent (S8 review: the flag was set and nothing read it). The session writes back anything that slips past. */
  C.readOnly = function () {
    if (roleReadOnly()) return true;
    const s = C.session;
    return !!(s && C.active && !s.isOwner && !s.ended && s.outboxFull);
  };
  C.canComment = function () { return C.myRole() !== 'viewer'; };
  /* The owner's room settings as this device last heard them (§20 `settings`). An owner reads his own. */
  C.roomSettings = function () { const s = C.session; return (s && s.roomSettings) || {}; };
  /* D11: viewers and commenters may export unless the owner turned it off. Everyone else always may. */
  C.canExport = function () { return !roleReadOnly() || C.roomSettings().roExport !== false; };
  /* ═══ #1091 (hunt HIGH, decided 11 Oct: make “Viewer: can only watch” TRUE) ═════════════════════════════════════════
   * A Viewer's or Commenter's copy, while the owner has “Viewers and commenters can export” OFF, is WATCH-ONLY: it plays
   * here and nothing takes it away — no video export, no project file, no backup, template, element or duplicate of it,
   * and no copy kept when they leave (Leave deletes it and its clips). canExport above only held while a session was
   * live, and every way out of a session (Leave, the owner ending it, a reopen with no link) made the copy theirs.
   * Asked of the live session when it is this copy's; otherwise of what the copy's card last heard (collab-ui.js
   * `rememberRights` writes role and roExport there), so it holds offline, after the owner ends it, and from Home.
   * Every door asks this one question (storage.js, home.js, app.js, collab-session.js C.leave, collab-ui.js). */
  C.watchOnly = function (pid) {
    /* bughunt8 #2: with no id, THIS tab's open project (as C.isLinkedCopy asks), never the shared fm.currentProject that a second
       tab moves: every door that asks with no id (storage.js exportFile, the bridge's keepsNoVersion with no session) was asking
       about whatever the other tab had opened last. */
    const id = pid || (FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null);
    if (!id) return false;
    const s = C.session;
    if (s && !s.isOwner && s.gpid === id && !s.ended && s.active !== false && s.roomSettings) {
      return (s.role === 'viewer' || s.role === 'commenter') && s.roomSettings.roExport === false;
    }
    let card = null;
    try { card = ((FM.projects && FM.projects.list && FM.projects.list()) || []).filter(function (p) { return p && p.id === id; })[0] || null; } catch (e) { card = null; }
    const cx = card && card.collab;
    return !!cx && typeof cx === 'object' && (cx.role === 'viewer' || cx.role === 'commenter') && cx.roExport === false;
  };
  /* Somebody else would see a change right now — the question the canvas-size confirm asks (D10). */
  C.othersHere = function () {
    const s = C.session;
    if (!s || !C.active || s.ended || s.active === false) return false;
    return s.isOwner ? !!(s.peerIds && s.peerIds().length) : true;
  };
  /* ═══ SIMPLE MODE P2: THE ONE LIVE-GATE PREDICATE (DESIGN.md §3.7, §10.2; his D14: moving clips waits while someone else
     who can edit is in). Read by Simple's runner and by undo's gate, never by Full. True on a guest (the owner can always
     write); on the owner, while a member with the Editor role is connected OR is still in the room's member table (a dropped
     editor's offline changes would replay at their old times); with no session, on a linked copy that has not been left.
     Viewers and Commenters never count. (Arrange anyway and Make Sam a Viewer are release 2.6.) */
  C.isLinkedCopy = function (pid) {
    pid = pid || (FM.storage && FM.storage.openProjectId ? FM.storage.openProjectId() : null);
    let card = null;
    try { card = pid && FM.projects && FM.projects.list ? (FM.projects.list() || []).find(p => p.id === pid) : null; } catch (e) { card = null; }
    return !!(card && card.collab && !card.collab.ended);
  };
  C.othersCanEdit = function () {
    const s = C.session;
    if (!s || !C.active || s.ended || s.active === false) return C.isLinkedCopy();
    if (!s.isOwner) return true;
    const H = s.host, m = H && H.members;
    if (m && Object.keys(m).some(mid => mid !== H.ownerMid && m[mid] && m[mid].role === 'editor')) return true;
    return !!(C.ui && C.ui.roomEditors && C.ui.roomEditors().length);
  };
  /* S8 review: …and the banner says so the moment it happens ("Update ready — it applies when you leave the
     session"), not at whatever next repaints it. */
  C.deferReload = function () {
    pendingReload = true;
    if (C.ui && C.ui.syncBanner) { try { C.ui.syncBanner(); } catch (e) {} }
    return true;
  };
  /* One level of indirection, purely so the DEFERRAL is testable. A suite that could not stand in for
     the reload could only ever assert that a flag was set, which is the half of the rule that does not
     matter; the half that does is that the reload happens when the session lets go, and `location.reload`
     is not writable. (queue 921 S2) */
  /* bughunt7 #5: …AND IT WAITS IN THE SAME HOLD AS EVERY OTHER NEW BUILD. A takeover that lands during a session is handed here
     (index.html: the controllerchange handler, and the idle hold itself when a session starts while it waits), and this was a
     bare location.reload(): with no busy check and no awaited save, a clip's file still on its way to IndexedDB or an export
     on its Save card was cut by the reload the moment the session ended. index.html's FM._swReloadWhenIdle (bughunt6 #14) holds
     it until nothing would be lost, saves, and then reloads; a session started meanwhile takes it back (deferReload). */
  C._reload = function () {
    if (typeof FM._swReloadWhenIdle === 'function') FM._swReloadWhenIdle();
    else location.reload();
  };
  C._pendingReload = function () { return pendingReload; };
  C._undoHandover = function (v) { if (v !== undefined) { undoHandover = !!v; if (!undoHandover) handoverSession = null; } return undoHandover; };

  /* ═══ THE TEST-AGENT GATE (§25.3) ═════════════════════════════════════════════════════════════
   * Two conditions, both required, and the app cannot be pushed into this state from outside: the
   * page must be on loopback AND carry `fmtest=collab`. GitHub Pages satisfies neither, so the agent
   * cannot ship to a phone however the URL is decorated. index.html skips the service-worker
   * registration under the same flag, so a test instance is never served a cached shell. */
  const TEST_HOST = /^(127\.0\.0\.1|localhost|[a-z0-9-]+\.localhost)$/;
  C.testMode = function () {
    try {
      return TEST_HOST.test(location.hostname) && /(^|[?&])fmtest=collab(&|$)/.test(location.search);
    } catch (e) { return false; }
  };
  if (C.testMode()) {
    /* A Tier-3 instance is meant to start from nothing; a second run of the suite would otherwise
       inherit the linked copies the first one made, and the same-device refusal (§12.2 check 3) would
       fire on state the test did not put there. SYNCHRONOUS and here rather than in the agent, because
       the agent loads asynchronously and storage.load() would already have read the old index. */
    try { if (/(^|[?&])fmwipe=1(&|$)/.test(location.search)) localStorage.clear(); } catch (e) {}
    /* queue 936: a wiped test instance used to boot with a project minted for it; a fresh start no longer mints one,
       and every collab test is written against an instance that has one. `fmseed=0` is the one frame that must see
       the real fresh start (the #936 test). */
    try { if (!/(^|[?&])fmseed=0(&|$)/.test(location.search)) localStorage.setItem('fm.test.seedProject', '1'); } catch (e) {}
    try {
      const sc = document.createElement('script');
      sc.src = 'tests/collab-agent.js';
      sc.async = false;
      document.head.appendChild(sc);
    } catch (e) {}
  }

  /* ═══ §14.2 THE `#j=` STASH (S6) ══════════════════════════════════════════════════════════════
   *
   * An invite link is `…/FreeMotion/#j=<44 characters>`. Two things can throw it away before anybody
   * reads it, and both run before the app has finished booting: the version tap's `?fresh=` reload
   * (index.html — `location.replace(base + '?fresh=' + …)`, which drops the fragment by construction)
   * and a service-worker `controllerchange` reload. So the invite is written to localStorage HERE, at
   * parse time, and the fragment is taken off the address bar in the same breath — a secret left in the
   * URL is a secret in the history list, in a bookmark and in a screenshot. `FM.collab.ui` picks it up
   * after Home has booted (`resumePendingJoin`).
   *
   * ⚠️ THE FRAGMENT AND NOTHING ELSE. GitHub Pages never sees a fragment; it sees every query string.
   * A `?j=` is never read, so an invite can only be one that never left the device it was opened on.
   * ⚠️ AFTER THE TEST GATE, NOT BEFORE IT: `fmwipe=1` clears localStorage above, and a stash written
   * first would be wiped by the very reset that lets a tier-3 frame start clean.
   * ⚠️ AND IT WRITES NOTHING THAT IS NOT AN INVITE: 44 base64url characters or no write at all, so a
   * hand-typed `#j=anything` cannot plant a value the join flow then has to distrust. */
  C.stashJoin = function (loc, hist) {
    const L = loc || location;
    let hash = '';
    try { hash = String(L.hash || ''); } catch (e) { return false; }
    const m = /^#j=([A-Za-z0-9_-]{44})(?:&|$)/.exec(hash);
    if (!m) return false;
    try { localStorage.setItem('fm.pendingJoin', JSON.stringify({ j: m[1], at: Date.now() })); } catch (e) { return false; }
    try { (hist || history).replaceState(null, '', String(L.pathname || '') + String(L.search || '')); } catch (e) {}
    return true;
  };
  C.stashJoin();
  /* ⚠️ AND AN INVITE PASTED INTO A TAB THAT IS ALREADY OPEN (S6 review). When only the fragment differs the
     browser does not load the page again — it fires `hashchange` and nothing else — so the stash above never
     ran: no Join sheet, and the 44-character secret sat in the address bar and the history. One listener,
     which does nothing at all unless the new fragment is an invite; the rest is the same path a cold start
     takes (Labs, the profile, the Join sheet), and with Labs off that is the "turn it on" card. */
  window.addEventListener('hashchange', function () {
    if (!C.stashJoin()) return;
    if (C.ui && C.ui.resumePendingJoin) { try { C.ui.resumePendingJoin(); } catch (e) { C.lastError = e; } }
  });

})(window.FM);
