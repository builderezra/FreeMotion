/* FreeMotion — the FILTER LIBRARY (queue 113, step 6).
 *
 * Ezra: "This will be good because lots of people will not want to spend time making filters
 * themselves." and "You will make a Bunch of filters and section them, so that people can find stuff
 * organised, like how the effects are organised."
 *
 * A filter here is DATA, not code: a name, a section, and the list of real effects it is made of. It
 * becomes an ordinary filter container the moment you add it (js/compositor.js drawFilterContainer),
 * which is the point — a filter from this list is not a special object, it is exactly the thing you
 * could have built yourself with "+ Add Filter". You can open it, change any effect inside it, delete
 * one, add your own, or pull the Strength down. Nothing here is locked.
 *
 * TWO RULES THIS FILE IS AUTHORED AGAINST
 *
 * 1. CSS-FILTER EFFECTS ARE LISTED FIRST. Nine types (FM.CSS_FX — blur, brightness, contrast,
 *    saturate, hue, grayscale, sepia, invert, glow) are folded into one ctx.filter string applied
 *    BEFORE the layer is drawn, whatever order they sit in. Authoring them anywhere else would make
 *    the row order disagree with the render order — a "VHS" filter written grade → grain → scanlines
 *    would silently render grade-first. Listed first, what you read top-to-bottom is what happens.
 *    (The rows say "always first" too, but a list that agrees with itself needs no explaining.)
 *
 * 2. NOTHING IS AUTHORED AT AN EXTREME. Every value here sits where it still reads as the thing it is
 *    named after when Strength is at 1, because Strength fades the WHOLE filter toward the untouched
 *    picture — so the useful range is 0..1 around a sane look, not a rescue from an overcooked one.
 *
 * The definitions are validated against the effect registry on read (saneFilter), the same discipline
 * fx-presets.js applies: a type this build does not have, a param that is not in its schema, or a
 * value outside its range never reaches the compositor. A typo here should cost a dropped control,
 * never a broken render.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  const SECTIONS = [
    { key: 'cinematic', label: 'Cinematic' },
    /* ⚠️ TUFF IS SECOND — queue 594, and it is a direct reversal of the reasoning below.
       Ezra: *"Also jump the tuff row to the second down below cinematic."*
       It was placed LAST at queue 349 on the argument that it is "the newest and the most specific" while
       the others are general grades. **That was my ordering logic, not his** — and he has now put it
       where he wants it, which is what a section order is for. **The old note is kept underneath rather
       than deleted**, because it explains what Tuff IS, and only its last sentence was overruled.
       ⚠️ **THIS IS THE ONLY PLACE THE ORDER LIVES.** The filters themselves are declared far below and
       grouped by `section`; moving those declarations around would change nothing here and would fight
       the next edit. */
    { key: 'tuff', label: 'Tuff' },
    { key: 'retro', label: 'Retro / Analogue' },
    { key: 'glow', label: 'Light / Glow' },
    { key: 'stylised', label: 'Stylised' },
    /* Queue 349. His words: "Make a filter section called 'tuff' and use the car images for the filters
       you make… These filters will be good for people who make edits on TikTok that are a tuff style
       where they use rage rap music etc, kinda dark, just reference TikTok styles on what people do".
       ⚠️ It sat LAST until queue 594 on the argument that it is the newest and most specific — see above;
       he moved it to second and that sentence no longer applies. */
    /* MORE CATEGORIES (queue 444, clause 2). Ezra: "make more categories for filters". Two, chosen so
       they are not slices of the four above: MONO is the only family the list had no home for at all
       (Ash is near-monochrome but lives in Tuff because it is a scene, not a black-and-white treatment),
       and VIVID is the punchy social look that Cinematic deliberately is not. A category with nothing in
       it is worse than no category — `sections()` already filters those out — so each arrives with
       three filters rather than as a heading waiting to be filled. */
    /* "Black / White", not "Black & White": queue 287/288 established that a category title uses a
       slash rather than an ampersand, and the suite holds every browser to it. Caught there first. */
    { key: 'mono', label: 'Black / White' },
    { key: 'vivid', label: 'Punchy' },
  ];

  /* e(type, params) — one child effect. Params are only the ones being moved off their default, so a
   * filter's definition reads as "what is different about this look" rather than as a wall of numbers. */
  const e = (type, params) => ({ type: type, params: params || {} });

  const FILTERS = [
    // ---- Cinematic ----------------------------------------------------------------------------
    { id: 'tealorange', name: 'Teal & Orange', section: 'cinematic',
      desc: 'The blockbuster grade: shadows toward teal, skin toward orange, with the edges eased down.',
      effects: [e('contrast', { amount: 1.12 }), e('saturate', { amount: 1.08 }),
                e('tealorange', { amount: 0.65 }), e('vignette', { amount: 0.32, size: 42 })] },
    { id: 'bleach', name: 'Bleach Bypass', section: 'cinematic',
      desc: 'Harsh, silvery and desaturated: the war-film look, with a little grain to stop it going clinical.',
      effects: [e('contrast', { amount: 1.24 }), e('saturate', { amount: 0.55 }),
                e('bleachbypass', { amount: 0.75 }), e('filmgrain', { amount: 22, size: 2 })] },
    { id: 'crossproc', name: 'Cross Process', section: 'cinematic',
      desc: 'Film developed in the wrong chemistry: cyan shadows, blown warm highlights.',
      effects: [e('contrast', { amount: 1.1 }), e('crossprocess', { amount: 0.6 }),
                e('colorbalance', { red: 12, green: -6, blue: 18 })] },
    { id: 'faded', name: 'Faded Film', section: 'cinematic',
      desc: 'Lifted blacks and drained colour, like a print left in the sun.',
      effects: [e('contrast', { amount: 0.92 }), e('faded', { amount: 0.65 }),
                e('filmgrain', { amount: 26, size: 2 }), e('vignette', { amount: 0.24, size: 46 })] },

    // ---- Retro & Analogue ---------------------------------------------------------------------
    { id: 'vhs', name: 'VHS Tape', section: 'retro',
      desc: 'Worn tape: colour bleeding sideways, the picture wobbling, tracking drifting through it.',
      effects: [e('vhstape', { amount: 0.7, chromableed: 30, wobble: 4 }),
                e('scanlines', { amount: 0.32, spacing: 3 })] },
    /* ⚠️ `glow` IS DEAD IN A FILTER, AND HE FOUND IT (queue 858). His words: "I noticed that the dreamy
       below effect is completely fucked and there might be a couple of others like that."
       He was right, and it is a CLASS rather than three accidents. `glow` is a stacked drop-shadow: it
       blurs the layer's ALPHA, fills it with the glow colour and composites it BEHIND the layer. On a
       shape or a line of text that is the halo you want. On a photograph — which is what a FILTER is
       applied to — the alpha is a solid rectangle, so the halo is entirely behind an opaque image and
       can never be seen. Measured across all 56 filters, one ingredient at a time: `glow` contributed a
       mean channel difference of 0.00 in every recipe that used it (Dreamy Bloom, CRT Monitor, Thermal
       Camera) while every other ingredient in the app moved the picture.
       The bloom a photograph wants is `lightglow` (bright areas spreading) or `softglow`. So the three
       recipes ask for that instead, and tests/tests.js now renders every filter's ingredients one by one
       and fails if any of them changes nothing — which is what stops the next effect change from quietly
       killing a filter. */
    { id: 'crt', name: 'CRT Monitor', section: 'retro',
      desc: 'An old television: scanlines, a shadow mask, and the soft bloom a phosphor screen gives everything.',
      // the phosphor bloom is a LIGHT bloom, not a halo behind the picture (queue 858)
      effects: [e('lightglow', { amount: 0.4, radius: 10, threshold: 55 }), e('crt', { amount: 0.7, scanline: 0.5, mask: 0.22 })] },
    { id: 'super8', name: 'Super 8', section: 'retro',
      desc: 'Home-movie film: warm, grainy, light spilling in at the edges.',
      effects: [e('saturate', { amount: 1.15 }), e('contrast', { amount: 1.08 }),
                e('lightleak', { amount: 0.5 }), e('filmgrain', { amount: 45, size: 3 }),
                e('vignette', { amount: 0.4, size: 38 })] },
    { id: 'oldfilm', name: 'Old Film', section: 'retro',
      desc: 'Nearly monochrome, heavily grained, with the faint line structure of a worn projector print.',
      effects: [e('grayscale', { amount: 0.85 }), e('contrast', { amount: 1.2 }),
                e('filmgrain', { amount: 55, size: 2 }), e('scanlines', { amount: 0.18, spacing: 6 }),
                e('vignette', { amount: 0.45, size: 34 })] },

    // ---- Light & Glow -------------------------------------------------------------------------
    { id: 'dreamy', name: 'Dreamy Bloom', section: 'glow',
      desc: 'Highlights blooming into a soft haze: the everything-is-lovely look.',
      // "Highlights blooming into a soft haze" is exactly what lightglow does and what glow could not:
      // the dead ingredient is gone and the bloom it was supposed to add is now in the one that works,
      // with softglow spreading the haze wider behind it (queue 858).
      effects: [e('saturate', { amount: 1.1 }), e('lightglow', { amount: 0.8, radius: 26, threshold: 45 }),
                e('softglow', { amount: 0.45, radius: 130, threshold: 40 })] },
    { id: 'goldenhour', name: 'Golden Hour', section: 'glow',
      desc: 'Warm late light, with the highlights just starting to bloom.',
      effects: [e('saturate', { amount: 1.14 }), e('temperature', { amount: 45, tint: 8 }),
                e('lightglow', { amount: 0.4, radius: 10, threshold: 70 }),
                e('vignette', { amount: 0.22, size: 46 })] },
    { id: 'leak', name: 'Light Leak', section: 'glow',
      desc: 'Light spilling onto the film, with the warm red halo it leaves around bright areas.',
      effects: [e('lightleak', { amount: 0.7 }), e('halation', { amount: 1, threshold: 0.6 })] },
    { id: 'neonnight', name: 'Neon Night', section: 'glow',
      desc: 'Cold, saturated and glowing: wet streets and signs after dark.',
      effects: [e('contrast', { amount: 1.2 }), e('saturate', { amount: 1.5 }),
                e('colorbalance', { red: -10, green: -5, blue: 30 }),
                e('lightglow', { amount: 0.6, radius: 18, threshold: 45 }),
                e('halation', { amount: 0.9, threshold: 0.65 })] },

    // ---- Stylised -----------------------------------------------------------------------------
    { id: 'comic', name: 'Comic Ink', section: 'stylised',
      desc: 'Flat blocks of colour with the edges drawn back in, like inked line art.',
      /* queue 813: it used to end on e('edge', { amount: 1 }), and `mix` defaults to 100 — which the
         kernel reads as "replace the picture with the edge map". So the one filter whose description
         promises colour rendered as white-on-black line art. Now it inks: the posterised colour stays
         and the lines are multiplied over it. */
      effects: [e('contrast', { amount: 1.15 }), e('posterize', { levels: 5, mix: 0.85 }),
                e('edge', { amount: 1.2, polarity: 1, blend: 1, mix: 70, threshold: 16 })] },
    { id: 'poster', name: 'Poster Print', section: 'stylised',
      desc: 'Few colours, printed as dots: a screen-printed poster.',
      /* #1155, his answer to sheet 1 (14 Oct, "dots yes"): printed in Colour dots — each dot in its own cell's colour on the
         paper — not Mono's black-and-white screen, which threw the poster's few colours away. A Poster Print he already saved
         keeps its look: its halftone carries no mode, which reads as Mono. */
      effects: [e('contrast', { amount: 1.2 }), e('posterize', { levels: 4 }),
                e('halftone', { size: 6, mode: 1 })] },
    { id: 'thermal', name: 'Thermal Camera', section: 'stylised',
      desc: 'Brightness read as heat: cold darks, white-hot highlights, glowing.',
      // "white-hot highlights, glowing" — after the thermal ramp, so the hot areas are what bloom (queue 858)
      // …and the bloom has to be able to FIND the hot areas: after the thermal ramp the brightest parts of
      // an ordinary photograph sit well below a 50% threshold, and at 0.5/50 it measured 0.28 — technically
      // alive, which is not what "proper potential" means. 0.6 at a 28% threshold reads as heat glowing.
      effects: [e('thermal', { amount: 1 }), e('lightglow', { amount: 0.6, radius: 16, threshold: 28 })] },
    { id: 'nightvis', name: 'Night Vision', section: 'stylised',
      desc: 'Green phosphor, sensor noise and a hard vignette: looking through a scope.',
      effects: [e('nightvision', { amount: 0.85 }), e('noise', { amount: 25, speed: 20 }),
                e('scanlines', { amount: 0.22, spacing: 4 }),
                e('vignette', { amount: 0.5, size: 30 })] },

    /* ---- Tuff (queue 349) ---------------------------------------------------------------------
     * His brief, verbatim: "These filters will be good for people who make edits on TikTok that are a
     * tuff style where they use rage rap music etc, kinda dark, just reference TikTok styles on what
     * people do." So: crushed blacks, contrast well up, saturation pulled back but not dead, a hard
     * colour cast, heavy vignette, grain, and bloom so the bright bits smear.
     * EVERY ONE CARRIES `flashdark`, because that was the other half of the same request — "they
     * should also come with flicker or flash, not in a way that makes the effect flicker on and off but
     * so there's like a black layer on top with not full opacity and has flickering". That effect is new
     * in this release and exists for this: it multiplies RGB and leaves alpha alone, so the picture
     * pulses dark without the layer disappearing. Its Depth is kept low (0.26–0.4) so the flash is a wash
     * rather than a blackout — see rule 2 at the top of this file.
     * ⚠️ #904 (option B, 11 Oct): these recipes used to set a `Darkest` floor of 0.3–0.45, believing it set the wash.
     * It never did — a flash never goes below 1 − Depth, here 0.6 or more, so the floor could not bite — and Darkest
     * is no longer a row. Taken OUT of the recipes, so a filter applied from now on has no hidden clamp waiting at
     * Depth 1 − floor if he turns it up; the picture each recipe draws is unchanged, because the floor never bit. A
     * filter he already applied keeps the floor it was made with (the kernel still reads a stored one).
     * The two file rules hold here as everywhere: CSS-filter effects (contrast / saturate / grayscale /
     * glow) are listed FIRST so the row order matches the render order, and nothing sits at an extreme. */
    { id: 'blackout', name: 'Blackout', section: 'tuff',
      desc: 'Crushed blacks, contrast up hard, colour pulled back, with a dark pulse over the top.',
      /* The brightness pull is not decoration. Authored without it, the tile read as an ordinary
         daylight photo with slightly more contrast — "crushed blacks" cannot show on a picture that
         has barely any, and this filter has to say what it is at a glance. Looked at, at 380px. */
      effects: [e('brightness', { amount: 0.82 }), e('contrast', { amount: 1.3 }), e('saturate', { amount: 0.7 }),
                e('highlightsshadows', { highlights: -25, shadows: -45 }),
                e('vignette', { amount: 0.5, size: 30 }),
                e('flashdark', { amount: 0.35, speed: 9, soft: 0.35 })] },
    { id: 'coldsteel', name: 'Cold Steel', section: 'tuff',
      desc: 'The cold night look: blue bias, desaturated, sharpened until it bites.',
      effects: [e('contrast', { amount: 1.22 }), e('saturate', { amount: 0.6 }),
                e('colorbalance', { red: -18, green: -2, blue: 26 }),
                e('unsharpmask', { amount: 1.1, radius: 2 }),
                e('vignette', { amount: 0.4, size: 34 }),
                e('flashdark', { amount: 0.3, speed: 12, soft: 0.2 })] },
    { id: 'bloodline', name: 'Bloodline', section: 'tuff',
      desc: 'Deep red-orange driven into crushed shadows, with the highlights bleeding.',
      effects: [e('contrast', { amount: 1.28 }), e('saturate', { amount: 1.1 }),
                e('colorbalance', { red: 30, green: -8, blue: -14 }),
                e('highlightsshadows', { highlights: -15, shadows: -40 }),
                e('lightglow', { amount: 0.5, radius: 14, threshold: 55 }),
                e('vignette', { amount: 0.45, size: 32 }),
                e('flashdark', { amount: 0.32, speed: 8, soft: 0.4 })] },
    { id: 'static', name: 'Static', section: 'tuff',
      desc: 'Grain, split colour and hard contrast, dirty rather than nostalgic.',
      /* 3px, not 5. A preview tile renders at tile size, so an aberration authored for a 1080p frame
         is proportionally enormous on it — at 5 the tile came out as rainbow smear rather than as a
         dirty picture, which sells the wrong filter. Measured the only way that counts: looked at. */
      effects: [e('contrast', { amount: 1.24 }), e('saturate', { amount: 0.75 }),
                e('chromaticaberration', { amount: 3, angle: 0 }),
                e('filmgrain', { amount: 48, size: 2 }),
                e('vignette', { amount: 0.42, size: 34 }),
                e('flashdark', { amount: 0.4, speed: 16, soft: 0.1 })] },
    { id: 'nightdrive', name: 'Nightdrive', section: 'tuff',
      desc: 'Teal shadows, warm lights, bloom on every bright thing: headlights at 2am.',
      effects: [e('contrast', { amount: 1.18 }), e('saturate', { amount: 1.05 }),
                e('tealorange', { amount: 0.7 }),
                e('lightglow', { amount: 0.55, radius: 16, threshold: 50 }),
                e('vignette', { amount: 0.4, size: 34 }),
                e('flashdark', { amount: 0.26, speed: 7, soft: 0.5 })] },
    { id: 'overdrive', name: 'Overdrive', section: 'tuff',
      desc: 'Over-clarified and blooming: the look of an edit that has been pushed on purpose.',
      effects: [e('brightness', { amount: 0.92 }), e('contrast', { amount: 1.26 }), e('saturate', { amount: 1.2 }),
                e('unsharpmask', { amount: 1.8, radius: 2 }),
                e('lightglow', { amount: 0.6, radius: 12, threshold: 60 }),
                e('vignette', { amount: 0.35, size: 38 }),
                e('flashdark', { amount: 0.3, speed: 14, soft: 0.15 })] },
    /* THE EXTRA TUFF FILTER (queue 444, clause 1). Deliberately the one thing the other seven do not
       do: they all pull the picture DOWN — crushed, cold, dirty, dark. This one blows it out instead,
       which is the other half of the TikTok look he described. Same `flashdark` pulse as its siblings,
       because that beat is what makes the section a section. */
    { id: 'whiteout', name: 'Whiteout', section: 'tuff',
      desc: 'Blown highlights and a hard white bloom: the overexposed flash-photo edit.',
      effects: [e('brightness', { amount: 1.16 }), e('contrast', { amount: 1.34 }), e('saturate', { amount: 0.68 }),
                e('highlightsshadows', { highlights: 30, shadows: -30 }),
                e('lightglow', { amount: 0.7, radius: 18, threshold: 40 }),
                e('vignette', { amount: 0.3, size: 40 }),
                e('flashdark', { amount: 0.3, speed: 11, soft: 0.25 })] },
    // ---- Black & White ------------------------------------------------------------------------
    { id: 'silver', name: 'Silver', section: 'mono',
      desc: 'A gentle black and white: full range, nothing crushed, a little lift in the shadows.',
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.08 }),
                e('highlightsshadows', { highlights: -8, shadows: 14 })] },
    { id: 'noir', name: 'Noir', section: 'mono',
      desc: 'Hard black and white: deep shadows, bright highlights and a heavy corner fall-off.',
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.42 }),
                e('highlightsshadows', { highlights: 12, shadows: -40 }),
                e('vignette', { amount: 0.5, size: 30 })] },
    /* ---- THREE MORE MONO LOOKS (queue 579 clause 3) ------------------------------------------------
     * Ezra: *"add more black and white filter options"*. There were THREE — Silver, Noir, Newsprint —
     * and measured on a #c05030 test frame they all desaturate correctly (spread 0, 0 and 2.98 against a
     * baseline of 144), so the complaint was the SIZE of the set, not a fault in it.
     * ⚠️ EVERY MONO FILTER MEASURES A COLOUR SPREAD OF ZERO, so "does it do something" cannot tell these
     * apart — the queue-563 trap (the Bell that was the Ding) with the one obvious metric removed. What
     * separates a black-and-white look is TONE: where the midpoint sits and how far the tones spread.
     * So these three are placed deliberately along that axis, away from the three that exist:
     *   Platinum — HIGH-KEY: bright, lifted shadows, low contrast. Nothing else here is airy.
     *   Ink      — near-graphic: contrast far past Noir's 1.42, blacks crushed, whites blown.
     *   Fog      — FLAT: low contrast and lifted blacks, the opposite of Noir. A misty, greyed scan.
     * The test asserts mean brightness AND spread differ from every existing mono filter, not merely
     * that each one desaturates. */
    { id: 'platinum', name: 'Platinum', section: 'mono',
      desc: 'Bright, airy black and white: open shadows and gentle contrast, like a platinum print.',
      effects: [e('grayscale', { amount: 1 }), e('brightness', { amount: 1.22 }), e('contrast', { amount: 0.95 }),
                e('highlightsshadows', { highlights: -6, shadows: 42 })] },
    { id: 'ink', name: 'Ink', section: 'mono',
      desc: 'Almost pure black and white: blacks crushed, highlights blown, barely any grey left.',
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.85 }),
                e('highlightsshadows', { highlights: 28, shadows: -52 })] },
    { id: 'fog', name: 'Fog', section: 'mono',
      desc: 'Flat, misty grey: lifted blacks and soft contrast, like an old scan left in the light.',
      /* ⚠️ FOG SITS AT MID-GREY, PLATINUM SITS HIGH — and that separation is measured, not assumed.
         Authored first as "bright and flat", Fog landed at mean 121 against Platinum's 125: FOUR levels
         apart, two near-identical light looks under different names. That is the queue-563 Bell/Ding
         trap with its usual metric removed, because every mono filter measures a colour spread of ZERO
         and so "does it do something" cannot separate them at all.
         Fog's idea is HAZE — everything crushed toward middle grey — not brightness, so contrast drops
         hard and the lift is smaller. Platinum's idea is a high-key PRINT, so it goes brighter. */
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 0.66 }), e('brightness', { amount: 0.99 }),
                e('highlightsshadows', { highlights: -26, shadows: 26 })] },
    { id: 'newsprint', name: 'Newsprint', section: 'mono',
      desc: 'Grey, grainy and slightly soft: a photograph that has been through a printing press.',
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.14 }),
                e('brightness', { amount: 0.96 }),
                e('filmgrain', { amount: 42, size: 2 })] },
    // ---- Punchy -------------------------------------------------------------------------------
    { id: 'poppy', name: 'Poppy', section: 'vivid',
      desc: 'Saturation up, contrast up, everything a shade brighter: the straight-to-feed look.',
      effects: [e('saturate', { amount: 1.45 }), e('contrast', { amount: 1.14 }),
                e('brightness', { amount: 1.04 }),
                e('highlightsshadows', { highlights: -10, shadows: 10 })] },
    { id: 'candy', name: 'Candy', section: 'vivid',
      desc: 'Bright and cool-leaning, with the highlights glowing, sweet rather than cinematic.',
      effects: [e('saturate', { amount: 1.35 }), e('brightness', { amount: 1.08 }),
                e('temperature', { amount: -14, tint: 8 }),
                e('lightglow', { amount: 0.35, radius: 12, threshold: 62 })] },
    { id: 'sunbaked', name: 'Sunbaked', section: 'vivid',
      desc: 'Warm, strong and a little hazy: midday sun with the colour pushed.',
      effects: [e('saturate', { amount: 1.3 }), e('contrast', { amount: 1.16 }),
                e('temperature', { amount: 24, tint: -4 }),
                e('lightglow', { amount: 0.4, radius: 14, threshold: 55 }),
                e('vignette', { amount: 0.22, size: 46 })] },
    { id: 'ash', name: 'Ash', section: 'tuff',
      desc: 'Near-monochrome with a faint warm cast and no mercy in the contrast.',
      effects: [e('contrast', { amount: 1.3 }), e('grayscale', { amount: 0.82 }),
                e('temperature', { amount: 18, tint: 2 }),
                e('filmgrain', { amount: 30, size: 2 }),
                e('vignette', { amount: 0.48, size: 32 }),
                e('flashdark', { amount: 0.28, speed: 10, soft: 0.3 })] },
    /* ---- FIVE MORE, PLACED WHERE THE SET IS EMPTY (queue 675) ------------------------------------
     * Ezra: *"re check all the filters ... and then add some more while ur at it"*.
     * ⚠️ THE EXISTING 33 WERE MEASURED FIRST AND NOT TOUCHED. Git shows no filter definition has ever
     * been rewritten, and rendered through both the ctx.filter path and the GPU shader every one of
     * them came out IDENTICAL (0% of pixels differing). So there was nothing to repair, and repairing
     * it anyway is exactly the "if im wrong again" he warned about.
     * ⚠️ AND "IT LOOKS DIFFERENT" IS NOT ENOUGH TO JUSTIFY A NEW ONE — the queue-579 lesson. A new
     * look has to sit somewhere the set does not already cover, on the axes that actually separate
     * looks: MEAN brightness and COLOUR spread. Measured on the filtered layer, the 33 occupy roughly
     * mean 85-140 with colour spread 0 (mono) or 60-153 (everything else). These five are placed in
     * the gaps that leaves, and the test asserts each is far enough from EVERY existing filter rather
     * than merely "does something":
     *   Midnight    — genuinely DARK. Nothing sat below mean 85, so the whole bottom of the range was
     *                 empty; a night look had to be faked with Blackout plus guesswork.
     *   Ultraviolet — beyond the colour ceiling. Poppy's 153 was the most saturated thing here.
     *   Matte       — FLAT and desaturated without being mono: the gap between grayscale's 0 and the
     *                 next lowest colour spread was completely unoccupied.
     *   Ember       — DARK with a hot glow. Every glow look sat bright (mean ~127); none was moody.
     *   Copperplate — the only filter in the set built on DUOTONE. Nothing else maps tone to two
     *                 colours, so no split-tone look was reachable at all. */
    { id: 'midnight', name: 'Midnight', section: 'tuff',
      desc: 'Deep and cold: the picture pulled down into the dark with the colour drained out of it.',
      /* ⚠️ THE FLASH IS NOT OPTIONAL IN TUFF — his words when he asked for the section: the looks
         "should also come with flicker or flash". The suite enforces it, and caught this one missing. */
      effects: [e('brightness', { amount: 0.72 }), e('contrast', { amount: 1.26 }),
                e('saturate', { amount: 0.55 }), e('temperature', { amount: -20, tint: -4 }),
                e('highlightsshadows', { highlights: -6, shadows: -34 }),
                e('vignette', { amount: 0.55, size: 26 }),
                e('flashdark', { amount: 0.32, speed: 9, soft: 0.28 })] },
    { id: 'ultraviolet', name: 'Ultraviolet', section: 'vivid',
      desc: 'Colour pushed past believable and swung cold: club lighting rather than daylight.',
      /* ⚠️ MEASURED AND MOVED. At saturate 1.95 / hue -28 it landed 8.9 from Neon Night — closer than
         any two looks in this set should be. Pushed harder on both axes and brightened, which is the
         direction that separates a club-light look from a neon-night one rather than deepening it. */
      /* `hue` takes `deg` over 0-360, not `amount` — the suite checks every filter is built from
         controls the effect actually has, and caught this. 308 is the -52 this was authored as. */
      effects: [e('saturate', { amount: 2.3 }), e('hue', { deg: 308 }),
                e('contrast', { amount: 1.16 }), e('brightness', { amount: 1.1 }),
                e('temperature', { amount: -30, tint: 26 }),
                e('lightglow', { amount: 0.34, radius: 14, threshold: 56 })] },
    { id: 'tropic', name: 'Tropic', section: 'vivid',
      desc: 'Greens and blues pushed hard, warm skin kept: holiday water and foliage.',
      effects: [e('saturate', { amount: 1.22 }), e('contrast', { amount: 1.06 }), e('vibrance', { amount: 2.4, skin: 45 }),
                e('temperature', { amount: -8, tint: -14 }), e('highlightsshadows', { highlights: -12, shadows: 14 })] },
    { id: 'popsicle', name: 'Popsicle', section: 'vivid',
      desc: 'Bright, cool and pink in the highlights: a sweet-shop palette rather than a sunny one.',
      effects: [e('saturate', { amount: 1.3 }), e('brightness', { amount: 1.06 }), e('colorbalance', { red: 12, green: -8, blue: 20 }),
                e('tint', { amount: 0.22, range: 3, color: '#ff66cc' })] },
    { id: 'hivis', name: 'Hi-Vis', section: 'vivid',
      desc: 'Every colour turned up as far as it will go before it breaks, with the blacks set hard.',
      effects: [e('contrast', { amount: 1.1 }), e('saturate', { amount: 1.15 }), e('vibrance', { amount: 3.2, skin: 20 }),
                e('levels', { inblack: 10, inwhite: 240 })] },
    { id: 'matte', name: 'Matte', section: 'cinematic',
      desc: 'A flat print: blacks lifted, contrast pulled back, colour quietened without going grey.',
      effects: [e('contrast', { amount: 0.8 }), e('saturate', { amount: 0.68 }),
                e('brightness', { amount: 1.04 }),
                e('highlightsshadows', { highlights: -18, shadows: 34 })] },
    { id: 'ember', name: 'Ember', section: 'glow',
      desc: 'Dark and warm with the bright parts burning through: firelight, not daylight.',
      /* The CSS-filter effects (brightness / contrast / saturate) are listed FIRST because that is the
         order they RENDER in — the suite asserts the written list matches, so a reader is never shown a
         sequence the compositor does not follow. Authored with temperature second and it failed. */
      effects: [e('brightness', { amount: 0.82 }), e('contrast', { amount: 1.18 }),
                e('saturate', { amount: 1.1 }), e('temperature', { amount: 26, tint: 4 }),
                e('lightglow', { amount: 0.8, radius: 22, threshold: 52 }),
                e('vignette', { amount: 0.45, size: 30 })] },
    { id: 'halo', name: 'Halo', section: 'glow',
      desc: 'The red-orange bleed film puts round bright lights, plus a soft wash: glow that reads as film.',
      effects: [e('halation', { amount: 1.85, threshold: 0.42, tightness: 0.3, spread: 13 }), e('softglow', { amount: 0.42, radius: 160, threshold: 40 })] },
    { id: 'moonbeam', name: 'Moonbeam', section: 'glow',
      desc: 'Cool, quiet and softly blooming: moonlight rather than lamplight.',
      effects: [e('brightness', { amount: 1.02 }), e('saturate', { amount: 0.85 }), e('temperature', { amount: -28, tint: 4 }),
                e('lightglow', { amount: 0.5, radius: 22, threshold: 55 }), e('vignette', { amount: 0.3, size: 40 })] },
    { id: 'copperplate', name: 'Copperplate', section: 'retro',
      desc: 'Two-tone, like an old copper print: shadows in deep blue, highlights in warm metal.',
      /* ⚠️ MEASURED AND MOVED, and this is the one the discipline caught. At amount 0.92 with those two
         tones it landed 4.3 from Old Film — a near-duplicate wearing a different name, which is exactly
         the failure queue 579 documents. The two tones are further apart now and the contrast harder,
         so it reads as a TWO-TONE PRINT rather than a tinted photograph. */
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.5 }),
                e('duotone', { amount: 1, color: '#0d1b3d', color2: '#ffc078' }),
                e('highlightsshadows', { highlights: 16, shadows: -18 }),
                e('filmgrain', { amount: 14, size: 2 })] },
    { id: 'polaroid', name: 'Polaroid', section: 'retro',
      desc: 'Lifted blacks, a warm-green cast and soft corners: the instant print, a few years on.',
      effects: [e('brightness', { amount: 1.03 }), e('contrast', { amount: 0.94 }), e('faded', { amount: 0.7, lift: 30, desat: 20, tone: 120 }),
                e('temperature', { amount: 22, tint: 6 }), e('colorbalance', { red: 0, green: 6, blue: -14 }),
                e('vignette', { amount: 0.45, size: 30 }), e('filmgrain', { amount: 18, size: 2 })] },
    { id: 'kodachrome', name: 'Kodachrome', section: 'retro',
      desc: 'Deep reds, clean blues and a little extra contrast: the slide film everyone remembers.',
      effects: [e('saturate', { amount: 1.28 }), e('contrast', { amount: 1.14 }), e('colorbalance', { red: 20, green: -4, blue: -12 }),
                e('temperature', { amount: 14 }), e('levels', { inblack: 12, inwhite: 244, gamma: 0.94 }), e('filmgrain', { amount: 12, size: 1.5 })] },
    { id: 'technicolor', name: 'Technicolor', section: 'retro',
      desc: 'Three-strip colour: saturated to the point of painted, reds and cyans leading.',
      effects: [e('saturate', { amount: 1.45 }), e('contrast', { amount: 1.15 }), e('vibrance', { amount: 1.8 }),
                e('colorbalance', { red: 10, green: -6, blue: 6 }), e('highlightsshadows', { highlights: -8, shadows: 6 })] },
    // ---- added 1 Sep (queue 690: "adding more filters") -------------------------------------
    /* THREE OF THESE ARE IMPOSSIBLE AT THE OLD CEILINGS — Blueprint needs Find Edges past 4,
       Risograph needs a 40px halftone dot past 30, and Datamosh needs Compression Crunch's blocks
       past 40 and Glitch's slices past 60. That is the honest argument for v14.81's raise: it did
       not just lengthen sliders, it made looks reachable that were not. */
    { id: 'blueprint', name: 'Blueprint', section: 'stylised',
      desc: 'Drafting paper: the picture reduced to pale line work on deep blue.',
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.35 }),
                e('edge', { amount: 9, threshold: 6 }),
                e('duotone', { amount: 1, color: '#0a2a6b', color2: '#e6efff' })] },
    { id: 'riso', name: 'Risograph', section: 'stylised',
      desc: 'Two-ink zine printing: coarse dots in pink and blue, slightly off-register.',
      effects: [e('contrast', { amount: 1.18 }), e('saturate', { amount: 0.6 }),
                e('halftone', { size: 40 }),
                e('duotone', { amount: 0.88, color: '#1b2f8f', color2: '#ff5aa8' }),
                e('filmgrain', { amount: 16, size: 2 })] },
    { id: 'infrared', name: 'Infrared', section: 'stylised',
      desc: 'False-colour film: foliage burns red, skin goes waxy, the sky drops away behind it.',
      /* ⚠️ REWORKED BEFORE IT SHIPPED. The first version was a hue rotation and rendered as a mild
         purple wash — nothing anyone would call infrared. Real IR film is a CHANNEL response, not a
         hue spin: it is the red record that blows out. Driving colorbalance hard does that; the hue
         version and a solarised one were both rendered beside it and lost. */
      effects: [e('contrast', { amount: 1.3 }), e('saturate', { amount: 2.2 }),
                e('colorbalance', { red: 70, green: -45, blue: 20 }),
                e('highlightsshadows', { highlights: -18, shadows: 14 }),
                e('vignette', { amount: 0.32, size: 38 })] },
    { id: 'xerox', name: 'Photocopy', section: 'mono',
      desc: 'Run through the office copier one time too many: crushed to dots and toner.',
      /* ⚠️ EXPOSURE RAISED FROM 1.08 TO 1.4, and queue 675 is why. At 1.08 it settled at a mid grey and
         measured 9.5 from Copperplate — both are near-colourless, so LUMA is the only axis separating
         them, and a mid grey is where every monochrome look ends up. It is also wrong about photocopies:
         a copier BLOWS OUT, it does not sit in the middle. Raising the exposure is both the fix and the
         more honest version of the look. */
      effects: [e('grayscale', { amount: 1 }), e('brightness', { amount: 1.4 }),
                e('contrast', { amount: 2.4 }),
                e('dither', { levels: 2, scale: 2, mono: 1 }), e('filmgrain', { amount: 18, size: 1 })] },
    /* STYLISED, not vivid, and the reason is structural rather than taxonomic: queue 565's dots test
       needs at least one filter row that does NOT overflow, and `vivid` was one of only two sections
       short enough to fit. Adding a fifth tile there broke it. Acid Wash is a posterised graphic look,
       so stylised is an honest home for it anyway. */
    { id: 'acidwash', name: 'Acid Wash', section: 'stylised',
      desc: 'Colour turned past believable and flattened into hard poster bands.',
      /* The first version kept a glow and six bands at 90% mix, which read as faint stripes rather
         than as a poster. Fewer bands at full mix and more saturation is what makes it a LOOK. */
      effects: [e('contrast', { amount: 1.35 }), e('saturate', { amount: 3 }),   // 3 is the Saturation ceiling; 3.5 was dropped by validation
                e('hue', { deg: 52 }), e('posterize', { levels: 4, mix: 1, channels: 0 })] },
    { id: 'moonlight', name: 'Moonlight', section: 'cinematic',
      desc: 'Day for night: the colour drained out and what is left tinted the colour of moonlight.',
      /* ⚠️ REWORKED BEFORE IT SHIPPED. Dimming and cooling alone (brightness .86, temperature -36)
         rendered as daylight with a blue cast, which is the thing day-for-night is supposed to avoid.
         What sells it is DRAINING THE COLOUR and then tinting what is left, so a duotone at partial
         strength does the work the temperature slider could not. Two darker/glowier versions were
         rendered beside it and both still read as day. */
      effects: [e('brightness', { amount: 0.5 }), e('contrast', { amount: 1.25 }),
                e('saturate', { amount: 0.25 }),
                e('duotone', { amount: 0.55, color: '#060d24', color2: '#9fc4ff' }),
                e('vignette', { amount: 0.5, size: 32 })] },
    { id: 'lowkey', name: 'Low Key', section: 'cinematic',
      desc: 'Lit for the dark: most of the frame sinks away and what is left is warm and hard-edged.',
      /* ⚠️ THIS WAS "KODACHROME" AND THE NAME IS THE THING THAT CHANGED, not just the numbers.
         Queue 675's duplicate check refused it twice: the first version measured 9.4 from the existing
         Ultraviolet and my correction made it WORSE at 2.8, because I was guessing at a metric I had not
         read. Reading it (mean luma and colour spread on a flat #c05030) and SEARCHING the space instead
         showed why: warm-and-saturated is already occupied by Golden Hour, Sunbaked, Poppy, Ember and
         Ultraviolet. Kodachrome had nowhere distinct to stand.
         Five candidates measured against all 45 others, nearest neighbour each:
             restrained+dark 9.9 (bloodline) · cool slide 9.6 (acidwash) · deep green-blue 9.1 (neonnight)
             bright low-sat 16.9 (dreamy)    · VERY DARK WARM 18.0 (thermal)  <- this one
         So it is named for what it actually is. A near-duplicate wearing a famous name would make the
         list harder to search, which is exactly what queue 675 exists to prevent. */
      effects: [e('brightness', { amount: 0.72 }), e('contrast', { amount: 1.5 }),
                e('saturate', { amount: 1.05 }), e('temperature', { amount: 14, tint: 4 }),
                e('highlightsshadows', { highlights: -20, shadows: -18 })] },
    { id: 'arctic', name: 'Arctic', section: 'cinematic',
      desc: 'Cold and pale with the blacks lifted: snow light, thin air.',
      effects: [e('contrast', { amount: 1.04 }), e('saturate', { amount: 0.9 }), e('temperature', { amount: -34, tint: 6 }),
                e('faded', { amount: 0.35, lift: 14, desat: 0, tone: 100 }), e('levels', { inblack: 0, inwhite: 240 })] },
    { id: 'desert', name: 'Desert', section: 'cinematic',
      desc: 'Hot yellow light against teal shadows, highlights held back, a touch of dust.',
      effects: [e('saturate', { amount: 1.05 }), e('contrast', { amount: 1.08 }), e('temperature', { amount: 30, tint: -8 }),
                e('tealorange', { amount: 0.4, pivot: 55 }), e('highlightsshadows', { highlights: -20, shadows: 10 }), e('filmgrain', { amount: 10, size: 2 })] },
    { id: 'datamosh', name: 'Datamosh', section: 'tuff',
      desc: 'The file giving up: colour torn into big blocks and the frame slipping sideways.',
      effects: [e('contrast', { amount: 1.1 }), e('saturate', { amount: 1.25 }),
                e('compresscrunch', { quality: 0.08, blocksize: 90, chromablock: 180, ringing: 0.7, fry: 0.6 }),
                e('glitch', { amount: 0.34, bands: 90, split: 5 }),
                /* Tuff carries the flash — his second half of that request, and the suite holds every
                   filter in the section to it. */
                e('flashdark', { amount: 0.3, speed: 14, soft: 0.25 })] },

    /* ---- #966 B8: TWELVE NEW LOOKS, FOR HIM TO PICK EIGHT FROM ------------------------------------------------------
     * His steer (#966): *"you can add new filters … more choices always better … this is the complex version we want as much
     * choice as possible"*. Drawn as options first (tools/design/plans/new-effects on branch new-prep: the backlog's eight plus
     * four more, each placed on queue 675's measure) and rendered through this compositor in Chrome on 13 Oct. The recipes are
     * those, unchanged — except CCTV, below. All twelve are built so that his pick (#545: he picks the look before it ships)
     * is a deletion of four, not a rebuild. '966 B8 …' in the suite holds every one of them to queue 675's measure: more than
     * 10 from every filter that came before and from the other eleven, at least 8 from the untouched frame.
     * ⚠️ CCTV, THE BACKLOG'S EIGHTH, IS NOT HERE. In Chrome it measured 2.3 from Old Film — a near-duplicate under a new name,
     * the queue-579 failure — although the node model of the same recipe had put it 14.8 from Fog. ETCHING took its place:
     * of the three reserves it measured furthest from everything (17.4 from Platinum, 18.1 from X-Ray), and it is built only
     * from ingredients whose node readings Chrome confirmed to within 2.3 on the other eleven.
     * Names checked against the 56, every effect label, #912's ten (fm912-filters) and the #954 list. "Game Boy" is Nintendo's
     * trade mark, so the backlog's first look is Handheld. Each one's photograph is in js/fx-thumbs.js FILTER_SUBJECT. */
    { id: 'handheld', name: 'Handheld', section: 'stylised',
      desc: 'An old handheld game screen: four shades of green and chunky pixels.',
      /* MOVED (new-prep): the backlog's grayscale + contrast 1.15 put a mid grey on the DARK green, 3.2 from Cold Steel. Palette
         Map picks the NEAREST colour, so a Levels gamma lift puts the mid-tones on the light green, which is what those screens
         looked like, while the darks keep their two greens. */
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.2 }),
                e('levels', { inblack: 0, inwhite: 255, gamma: 1.6 }),
                e('pixelate', { size: 6 }),
                e('palettemap', { mode: 1, count: 4, color: '#0f380f', color2: '#306230', color3: '#8bac0f', color4: '#9bbc0f' })] },
    { id: 'xray', name: 'X-Ray', section: 'stylised',
      desc: 'Flipped to a negative and tinted blue-white, glowing like a scan on a light box.',
      effects: [e('invert', { amount: 1 }), e('grayscale', { amount: 1 }), e('contrast', { amount: 1.35 }),
                e('duotone', { amount: 0.85, color: '#020814', color2: '#bfe8ff' }),
                e('softglow', { amount: 0.35, radius: 160, threshold: 45 })] },
    { id: 'pencil', name: 'Pencil', section: 'stylised',
      desc: 'Drawn in pencil on warm paper.',
      effects: [e('sketch', { amount: 0.9, darkness: 560, threshold: 12, tooth: 35 }),
                e('temperature', { amount: 8 }),
                e('levels', { inwhite: 245, outblack: 22 })] },
    { id: 'autumn', name: 'Autumn', section: 'cinematic',
      desc: 'Greens turned to orange and gold: the same place in autumn.',
      /* MOVED (new-prep): the Green and Yellow bands cannot touch #675's orange-red frame, so the draft measured as its grade
         alone, 3.2 from Desert. An Orange band is the third leaf colour and moves it clear; both leaf bands are widened to 1.5
         so each changes queue 858's fixture by more than a trace. */
      effects: [e('contrast', { amount: 1.12 }), e('saturate', { amount: 1.15 }),
                e('hslbands', { band: 3, hue: -40, sat: 15, lum: -5, range: 1.5 }),
                e('hslbands', { band: 2, hue: -12, sat: 20, lum: 0, range: 1.5 }),
                e('hslbands', { band: 1, hue: -8, sat: 20, lum: -6 }),
                e('temperature', { amount: 20, tint: 6 }),
                e('vignette', { amount: 0.25, size: 44 })] },
    { id: 'greencode', name: 'Green Code', section: 'cinematic',
      desc: 'Dark, green and drained of colour: the hacker-movie grade.',
      // MOVED (new-prep): the draft sat 8.5 from VHS Tape; darker and more drained is the film's look anyway
      effects: [e('brightness', { amount: 0.78 }), e('contrast', { amount: 1.3 }), e('saturate', { amount: 0.5 }),
                e('colorbalance', { red: -24, green: 22, blue: -16, range: 2 }),
                e('highlightsshadows', { highlights: -10, shadows: -30 }),
                e('vignette', { amount: 0.4, size: 34 })] },
    { id: 'skygrad', name: 'Sky Grad', section: 'cinematic',
      desc: 'A warm brown grad over the sky, the way a screw-on filter darkens the top of the shot.',
      /* angle 90 puts `color` at the TOP; Multiply by white is no change. The closest of the twelve on #675's measure (11.6
         from Nightdrive in Chrome): a grad is a top-to-bottom change and that measure reads one flat colour in the middle. */
      effects: [e('contrast', { amount: 1.05 }), e('saturate', { amount: 1.2 }),
                e('gradientoverlay', { shape: 0, angle: 90, blend: 1, mid: 0.5, amount: 0.75, color: '#a0672e', color2: '#ffffff' })] },
    { id: 'solarised', name: 'Solarised', section: 'mono',
      desc: 'Black and white with the bright parts flipped to dark: the darkroom accident photographers turned into a look.',
      /* MOVED (new-prep): at the backlog's threshold .55 the grey never flipped and it measured as plain black and white, 3.5
         from Newsprint. A lower threshold flips more of the picture — the stronger version — and lands it in the one gap the
         mono set has: 11.5 from Photocopy, 12 from Platinum. */
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.15 }),
                e('solarize', { threshold: 0.3, softness: 0.1, mode: 1 }),
                e('vignette', { amount: 0.3, size: 40 })] },
    { id: 'stainedglass', name: 'Stained Glass', section: 'stylised',
      desc: 'Cut into glowing glass tiles with dark lead lines between them.',
      // MOVED (new-prep): at saturate 1.4 alone it sat 3.8 from Neon Night; glass lit from behind is BRIGHT
      effects: [e('brightness', { amount: 1.35 }), e('saturate', { amount: 1.5 }), e('contrast', { amount: 1.1 }),
                e('hextiles', { size: 24 }),
                e('edge', { amount: 4, polarity: 1, blend: 1, mix: 90, threshold: 8 })] },
    { id: 'ledwall', name: 'LED Wall', section: 'glow',
      desc: 'Shown on a giant stadium screen: square lights with dark gaps, glowing.',
      // MOVED (new-prep): bloom keyed at 45% filled the gaps (6.4 from Ember); at 65% only the bright lights bloom
      effects: [e('brightness', { amount: 1.15 }), e('contrast', { amount: 1.12 }), e('saturate', { amount: 1.5 }),
                e('mosaic', { size: 10, sample: 1 }),
                e('grid', { size: 10, thickness: 3, mix: 1, color: '#000000' }),
                e('lightglow', { amount: 0.55, radius: 8, threshold: 65 })] },
    { id: 'watercolour', name: 'Watercolour', section: 'stylised',
      desc: 'Soft painted washes, edges bleeding, much paler than life.',
      // MOVED (new-prep): at brightness 1.08 / saturate .9 it sat 10.2 from Cross Process; paler and quieter is the look
      effects: [e('brightness', { amount: 1.35 }), e('saturate', { amount: 0.55 }),
                e('oilpaint', { radius: 4, detail: 0, punch: 0.4 }),
                e('softglow', { amount: 0.3, radius: 80, threshold: 55 }),
                e('faded', { amount: 0.35, lift: 18, desat: 10 })] },
    { id: 'darkroom', name: 'Darkroom', section: 'tuff',
      desc: 'Everything in deep red, like a photo developing under the safelight, with the dark pulse.',
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.35 }), e('brightness', { amount: 0.9 }),
                e('duotone', { amount: 1, color: '#080000', color2: '#ff3a22' }),
                e('vignette', { amount: 0.5, size: 30 }),
                /* Tuff carries the flash (queue 349) */
                e('flashdark', { amount: 0.3, speed: 8, soft: 0.3 })] },
    { id: 'etching', name: 'Etching', section: 'stylised',
      desc: 'Drawn in fine engraved lines in banknote green on cream paper.',
      /* CCTV's replacement (see the head of this block). MOVED (new-prep): as plain black and white it sat 5.2 from Noir;
         banknote ink on cream paper, brighter, sits where nothing else does. */
      effects: [e('grayscale', { amount: 1 }), e('brightness', { amount: 1.14 }), e('contrast', { amount: 1.1 }),
                e('halftonelines', { size: 4, angle: 30, weight: 0.9 }),
                e('duotone', { amount: 1, color: '#10301f', color2: '#f2ecd8' })] },

    /* ---- #912 clause 1: TEN MORE LOOKS --------------------------------------------------------------------------------
     * His words (#912, 22 Sep): *"add some more filters"*. Ten were built on branch fm912-filters on 22 Sep (v16.7x), each
     * rendered through FM.renderScene on real photographs beside its nearest existing filters and sent to him on two contact
     * sheets. Three were changed from the audit's recipes after LOOKING at them (Cyberpunk, Digicam, HDR — the reason is
     * written on each).
     * ALL TEN ARE KEPT — decided 11 Oct under his standing rule #1130 ("go through each one and see where it's an obvious
     * yes") and his #966 steer, *"as much choice as possible"*. He can overrule: an unwanted one is a deletion here plus its
     * line in js/fx-thumbs.js FILTER_SUBJECT, and nothing else refers to them.
     * PORTED onto v17.52 (hunt/912-filters, 16 Oct) with the recipes value for value. Every control these effects gained
     * since 22 Sep (#482 polish) defaults to the old look, so each draws what the sheets showed him.
     * ⚠️ TWO CHANGED SECTION, and only because the photographs ran out: test 778's rule is no photograph twice in a section,
     * and #966 B8 left Stylised using all fourteen. Cyanotype goes to Retro / Analogue — an old photographic print process,
     * beside Copperplate, the other two-tone print — and Colour Splash to Punchy. Both were Stylised on the branch; a
     * fifteenth photograph would let them go back.
     * Each was placed where the set was EMPTY on 22 Sep: no filter used `sepia` or `spotcolor`, and none moved one colour
     * band or split-toned by brightness. #966 B8 has since used HSL Bands (Autumn) and a Mids-only Colour Balance (Green
     * Code), so the '912' tests hold these ten apart from every filter there is now, B8's twelve included, on real
     * photographs. Each lands at the END of its section's row, in declaration order. */
    { id: 'sepia', name: 'Sepia', section: 'retro',
      desc: 'Warm brown monotone: an old family photograph, faded and grained at the edges.',
      /* Retro, not Black / White: the mono section's test caps colour spread at 4, and brown IS the look. Not the Sepia
         EFFECT either, which is one ctx.filter sepia(): this is the whole old-print look built on it, the way the Faded Film
         filter is built on the Faded Film effect. */
      effects: [e('sepia', { amount: 1 }), e('contrast', { amount: 1.12 }), e('brightness', { amount: 1.04 }),
                e('faded', { amount: 0.35, lift: 16, desat: 0, tone: 150 }),
                e('vignette', { amount: 0.42, size: 34 }), e('filmgrain', { amount: 22, size: 2 })] },
    { id: 'digicam', name: 'Digicam', section: 'retro',
      desc: 'A 2000s pocket camera: cool and a touch magenta, over-sharpened, highlights clipping into a hard glow.',
      /* Square grain (shape 0) on purpose: a CCD's noise is per-pixel, not a round silver grain.
         Glow threshold 88, not the audit's 78: rendered on a 1080 frame, 78 caught the whole sky around a sunset
         sun and drew it as a pale hard-edged OCTAGON — read as a bug, not a look. At 88 only the clipped core glows. */
      effects: [e('brightness', { amount: 1.08 }), e('contrast', { amount: 1.14 }), e('saturate', { amount: 1.12 }),
                e('temperature', { amount: -14, tint: 10 }),
                e('unsharpmask', { amount: 1.6, radius: 1 }),
                e('levels', { inblack: 8, inwhite: 226 }),
                e('lightglow', { amount: 0.3, radius: 6, threshold: 88 }),
                e('filmgrain', { amount: 16, size: 1, shape: 0, color: 70 })] },
    /* "Portrait Film", not "Portra": Portra is a live Kodak product name. It is the look people ask
       for by that name, so the name is his call — the recipe does not change either way. */
    { id: 'portra', name: 'Portrait Film', section: 'retro',
      desc: 'Soft, warm portrait film: gentle contrast, creamy highlights, cool-green shadows kept quiet.',
      // Two colorbalance passes split by brightness: warm into the Lights (range 3), cool-green into the Darks (1).
      effects: [e('contrast', { amount: 0.88 }), e('saturate', { amount: 0.86 }),
                e('temperature', { amount: 22, tint: 5 }),
                e('highlightsshadows', { highlights: -32, shadows: 24 }),
                e('colorbalance', { red: 12, green: 5, blue: -14, range: 3 }),
                e('colorbalance', { red: -8, green: 4, blue: 8, range: 1 }),
                e('filmgrain', { amount: 14, size: 1.5 })] },
    { id: 'moody', name: 'Moody', section: 'cinematic',
      desc: 'Dark and muted, leaning green: greens sink to olive-teal, shadows cool, highlights warm and held down.',
      /* band 3 is Green in HSL Bands: turned toward teal, drained and darkened. Green Code (#966 B8) is the other green look in
         Cinematic and works the opposite way: it casts the whole picture green in the Mids, where this leaves every colour but
         the greens alone and splits the tones cool (Darks) and warm (Lights). The '912' render test holds them apart. */
      effects: [e('brightness', { amount: 0.88 }), e('contrast', { amount: 1.14 }), e('saturate', { amount: 0.72 }),
                e('hslbands', { band: 3, hue: 18, sat: -40, lum: -30, range: 1.3 }),
                e('colorbalance', { red: -16, green: 8, blue: 6, range: 1 }),
                e('colorbalance', { red: 10, green: 6, blue: -10, range: 3 }),
                e('highlightsshadows', { highlights: -24, shadows: -6 }),
                e('vignette', { amount: 0.38, size: 34 })] },
    { id: 'cyberpunk', name: 'Cyberpunk', section: 'cinematic',
      desc: 'Oranges turned hot pink, shadows pushed teal, the lights glowing: a neon city grade.',
      /* ⚠️ REWORKED BEFORE HE SAW IT. The audit's version was a colorbalance split alone (teal darks, magenta
         lights), and rendered on six photographs beside Teal & Orange it was the same picture on four of them:
         the lights in a real photo are ORANGE, and a magenta push on orange lands back on orange-red. What sells
         the look is moving orange and yellow themselves toward pink (HSL Bands 1 and 2) and THEN splitting — the
         sky stays blue, which is also what keeps it apart from Ultraviolet's whole-frame hue spin. */
      effects: [e('contrast', { amount: 1.25 }), e('saturate', { amount: 1.3 }), e('brightness', { amount: 0.9 }),
                e('hslbands', { band: 1, hue: -40, sat: 10, lum: 0, range: 1.6 }),
                e('hslbands', { band: 2, hue: -60, sat: 0, lum: 0, range: 1.2 }),
                e('colorbalance', { red: -40, green: 10, blue: 40, range: 1 }),
                e('colorbalance', { red: 30, green: -40, blue: 40, range: 3 }),
                e('lightglow', { amount: 0.5, radius: 14, threshold: 58 })] },
    { id: 'tungsten', name: 'Tungsten', section: 'glow',
      desc: 'Night film balanced for lamplight: everything cool, with a red halo around every bright light.',
      effects: [e('contrast', { amount: 1.12 }), e('saturate', { amount: 0.92 }),
                e('temperature', { amount: -42, tint: -6 }),
                e('colorbalance', { red: -14, green: 6, blue: 16, range: 1 }),
                e('halation', { amount: 1.8, threshold: 0.45, tightness: 0.35, spread: 10 }),
                e('filmgrain', { amount: 24, size: 2 })] },
    { id: 'airy', name: 'Airy', section: 'glow',
      desc: 'Bright and clean: lifted, soft and a little pastel, light pouring through rather than blooming.',
      // inblack is SET to 0: Levels defaults to 14, which would crush the very blacks this lifts.
      effects: [e('brightness', { amount: 1.14 }), e('contrast', { amount: 0.86 }), e('saturate', { amount: 0.85 }),
                e('temperature', { amount: 6, tint: 2 }),
                e('highlightsshadows', { highlights: -20, shadows: 30 }),
                e('levels', { inblack: 0, inwhite: 245, outblack: 18 })] },
    { id: 'splash', name: 'Colour Splash', section: 'vivid',
      desc: 'Everything black and white except the reds: the one colour left, pushed so it pops.',
      /* The kept colour is Spot Colour's own swatch, so it can be changed inside the filter.
         Punchy, not Stylised (where the branch had it): Stylised has no photograph left for a fifteenth tile (head of this
         block), and a colour pushed until it pops is the Punchy idea. Not Black / White: the red it keeps fails the mono cap. */
      effects: [e('contrast', { amount: 1.18 }),
                e('spotcolor', { tolerance: 0.14, desat: 100, boost: 160, color: '#e03131' }),
                e('vignette', { amount: 0.3, size: 40 })] },
    { id: 'cyanotype', name: 'Cyanotype', section: 'retro',
      desc: 'The old blueprint photo process: the whole picture printed in Prussian blue on white paper.',
      /* Continuous tone, unlike Blueprint's line work, and a POSITIVE, unlike X-Ray's blue-white negative (#966 B8).
         Retro, beside Copperplate, the other two-tone print — not Stylised, which has no photograph left (head of this
         block), and not Black / White, because a blue monotone fails the mono section's colour-spread cap. */
      effects: [e('grayscale', { amount: 1 }), e('contrast', { amount: 1.12 }), e('brightness', { amount: 1.06 }),
                e('duotone', { amount: 1, color: '#0b2a66', color2: '#eef3f5' }),
                e('filmgrain', { amount: 12, size: 2 })] },
    { id: 'hdr', name: 'HDR', section: 'vivid',
      desc: 'Shadows opened, highlights held and every edge crisp: the phone-HDR look pushed a step further.',
      /* unsharpmask BEFORE highlightsshadows: the other way round, a clipped sun sharpens per channel
         against orange sky and turns BLUE. Measured on sunpath at 320px, mean of the 53 sun-core pixels:
         this order (201,202,206); swapped (193,196,245). */
      /* Pushed past the audit's -32/+38: at those values, on a 1080 frame, a backlit figure stayed black and the
         result sat beside Tropic as "more orange" — the opened shadows ARE the look, so they have to show. */
      effects: [e('saturate', { amount: 1.12 }),
                e('unsharpmask', { amount: 1.2, radius: 4 }),
                e('highlightsshadows', { highlights: -45, shadows: 60 }),
                e('vibrance', { amount: 2.0, highlights: 30 }),
                e('levels', { inblack: 6, inwhite: 250 })] },
  ];

  /* Validate a definition against the LIVE registry and build a real container instance from it.
   * Same discipline as fx-presets' sanePreset, and for the same reason: this list is hand-authored, a
   * param key can be mistyped, and an effect can be renamed or removed by a later build. A typo should
   * cost one dropped control, never a broken render — so an unknown type is dropped, an unknown param
   * key is dropped, and a value outside the schema's range is clamped into it.
   * Returns null when nothing of the filter survives, because an empty filter is not a look. */
  function saneChild(def, own) {   // own: out of a filter he saved himself (fx-registry asSaved)
    if (!def || typeof def.type !== 'string' || !FM.fxRegistry) return null;
    const reg = FM.fxRegistry.get(def.type);
    if (!reg || reg.type !== def.type) return null;
    const inst = FM.fxRegistry.makeInstance(def.type);
    if (!inst) return null;
    const schema = reg.params || [];
    Object.keys(def.params || {}).forEach(k => {
      const pd = schema.filter(p => p && p.key === k)[0];
      if (!pd) return;                                    // not a control this effect has
      let v = def.params[k];
      if (typeof v === 'number' && isFinite(v)) {
        if (isFinite(pd.min)) v = Math.max(pd.min, v);
        if (isFinite(pd.max)) v = Math.min(pd.max, v);
      }
      // a copy, not the definition's own object: makeInstance re-anchors a saved filter's keys in place (#1210)
      inst.params[k] = (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v;
    });
    /* …and an ingredient he switched OFF stays off (#1210). His saved look came back with it on again — an extra
       vignette or grain he had turned off. A library recipe never sets `enabled`, so it lands exactly as before. */
    if (def.enabled === false) inst.enabled = false;
    if (own) FM.fxRegistry.asSaved(inst, def.params);
    return inst;
  }

  FM.FILTERS = FILTERS;
  /* ---- FAVOURITES (queue 444, clauses 3-5) -----------------------------------------------------
   * Ezra: "make it so you can fave them and they go to the top when you do, not the categories but each
   * individual. And it doesn't take it away from its group when you do so."
   * Clause 5 is the one that shapes this: a favourite is not a MOVE, it is a second place the same
   * filter appears. So nothing here reorders FILTERS — the browser draws an extra section from this
   * list, and every category still draws its own members, unchanged.
   *
   * localStorage, NOT the project document. A fave is about the person, not the edit: putting it in the
   * project would carry one person's favourites into any project they shared or re-imported and
   * silently make someone else's list wrong. Same reasoning as the other preferences.
   * Ids are filtered against the live FILTERS on read, so a filter removed by a later build cannot
   * leave a dead entry drawing an empty tile forever.
   * ⚠️ **AND SINCE queue 581 THAT FILTER ASKS `get()`, NOT `FILTERS` — this line was the whole feature.**
   * Checking `FILTERS.some(...)` meant a favourited CUSTOM filter was **stripped every time the list was
   * read**: he would star it, watch it appear, and find it gone on the next load with nothing to explain
   * why. Asking `get()` keeps the original guarantee — a dead id still cannot survive — while letting a
   * saved filter through, because `get()` is now the one place that knows about both kinds. */
  const FAVE_KEY = 'fm.filterFaves';
  function readFaves() {
    try {
      const raw = JSON.parse(localStorage.getItem(FAVE_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      // queue 581 — ask FM.filters.get(), which knows about library AND saved filters. Checking
      // FILTERS alone silently stripped every custom fave on read. Guarded because this runs before
      // FM.filters is assigned on the very first call in some load orders.
      return raw.filter(function (id) {
        if (typeof id !== 'string') return false;
        if (FILTERS.some(function (f) { return f.id === id; })) return true;
        return !!(FM.filters && FM.filters.get && FM.filters.get(id));
      });
    } catch (e) { return []; }
  }
  function writeFaves(ids) { try { localStorage.setItem(FAVE_KEY, JSON.stringify(ids)); } catch (e) {} }
  /* bughunt7 #8 (bughunt6 #15's fault, here): readFaves filters for SHOWING only. The star wrote readFaves' answer back, so
     starring any filter deleted every favourite this build does not know (after a rollback, a filter since retired, or a saved
     filter whose record is not there yet). The star now edits the list as it is STORED: every string kept whatever it names,
     anything that is not a string dropped. What is drawn is still readFaves', so a dead id still never draws a tile. */
  function readStoredFaves() {
    try {
      const raw = JSON.parse(localStorage.getItem(FAVE_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter(function (id) { return typeof id === 'string'; }) : [];
    } catch (e) { return []; }
  }

  /* WHAT A FILTER LOOKS LIKE, as one string (queue 581): its ingredients in their order, each switched on or off, with every setting the effect has, and the
     filter's own finish. A setting that is not stored reads as the picture reads it: `legacy`, else the default. Not the Strength: that is how much of a filter,
     not which one ("Reset to original look" leaves it alone for the same reason). `p` is what a Save stores (FM.effectPresets.capture), so its keys are
     counted from its first one, wherever the clip stands. */
  function lookOf(p) {
    if (!p || !Array.isArray(p.effects) || !p.effects.length) return '';
    const set = (type, had, skip) => (FM.fxRegistry.paramsOf(type) || []).filter(d => d && d.key !== skip && d.type !== 'layer').map(d => {
      const v = had && Object.prototype.hasOwnProperty.call(had, d.key) ? had[d.key] : null;
      return v != null ? v : d.legacy !== undefined ? d.legacy : d.follows ? null : d.default;
    });
    const one = k => [k.type, k.enabled === false ? 0 : 1, set(k.type, k.params), Array.isArray(k.effects) ? k.effects.map(one) : 0];
    const tidy = v => typeof v === 'number' ? Math.round(v * 1000) / 1000 : typeof v === 'string' ? v.toLowerCase() : Array.isArray(v) ? v.map(tidy)
      : v && typeof v === 'object' ? Object.keys(v).sort().map(k => [k, tidy(v[k])]) : v;
    return JSON.stringify(tidy([set(p.fx, p.params, 'strength'), p.effects.map(one)]));
  }
  /* What a Save of this row would store. A row from before the filter had settings of its own holds none, and a preset without any is refused: it gets the
     ones it is drawn with. */
  function stored(box, name) {
    if (!box || !Array.isArray(box.effects) || !box.effects.length || !FM.effectPresets || !FM.effectPresets.capture) return null;
    const params = {}, had = box.params || {};
    (FM.fxRegistry.paramsOf(box.type) || []).forEach(d => { const v = had[d.key] != null ? had[d.key] : d.legacy !== undefined ? d.legacy : d.follows ? null : d.default; if (v != null) params[d.key] = v; });
    return FM.effectPresets.capture({ type: box.type, params: params, effects: box.effects }, name || 'x');
  }

  FM.filters = {
    sections: function () {
      // Only sections that actually have something in them — an empty banner is worse than no banner.
      return SECTIONS.filter(s => FILTERS.some(f => f.section === s.key));
    },
    isFave: function (id) { return readFaves().indexOf(id) >= 0; },
    /* Newest fave FIRST, so the thing you just starred is the thing at the top — "they go to the top"
       is the order he asked for, and appending would put it at the bottom of the favourites. */
    toggleFave: function (id) {
      if (!this.get(id)) return false;
      const cur = readStoredFaves(), at = cur.indexOf(id);
      if (at >= 0) cur.splice(at, 1); else cur.unshift(id);
      writeFaves(cur);
      return at < 0;
    },
    // The favourite filters as DEFINITIONS, in fave order. The browser draws these as an extra section
    // above the categories, and every one of them still appears in its own category as well.
    faves: function () { return readFaves().map(id => this.get(id)).filter(Boolean); },
    /* HIS OWN SAVED FILTERS, newest first (queue 986, hunt C9). "Save this effect as preset…" on a filter row stores it,
       and `get()` below has resolved it since queue 581 — but nothing ever LISTED it, so the only way back to a filter he
       had saved was to have starred it first. This is the list a "Your filters" row on the Filters tab will draw — that row
       is held for his pick (#545; see inspector.js). Each resolves through `get()` like every other tile, so picking,
       previewing, the thumbnail and the star need nothing new. */
    custom: function () {
      let list = [];
      try { list = (FM.effectPresets && FM.effectPresets.custom) ? (FM.effectPresets.custom() || []) : []; } catch (e) { return []; }
      return list.filter(p => p && p.fx === FM.FX_CONTAINER && Array.isArray(p.effects) && p.effects.length)
        .map(p => this.get(p.id)).filter(Boolean);
    },
    all: function () { return FILTERS.slice(); },
    bySection: function (key) { return FILTERS.filter(f => f.section === key); },
    /* ⚠️ A CUSTOM FILTER RESOLVES HERE TOO — queue 581, and this ONE function is why the rest of the
       feature needs no code of its own. Ezra: *"When you fave a custom filter you made from pressing
       empty filter or if you added a filter and changed it up then fave it it should go to the top of
       the filter section as a fave."*
       Everything downstream asks `get()` and nothing else: the favourites row builds tiles from the
       DEFINITIONS `faves()` returns, `mkTile` needs only `id`/`name`/`effects`, the thumbnail comes from
       `mountFilter(cv, f.id)`, picking uses `f.id`, and `toggleFave` refuses any id this cannot resolve.
       **So teaching this one lookup about saved filters makes the tile render, the thumbnail generate,
       the star work and the pick apply — with no parallel favourites system**, which is exactly what
       queue 444's note asked for ("a favourite is a second PLACE, not a move").
       ⚠️ **Only containers.** `effectPresets` also stores single-effect presets, and one of those is not
       a filter — it would draw a tile that applies one effect under a filter's name. `effects` being a
       non-empty array is what distinguishes them.
       ⚠️ Named after the preset name he typed at save time — he has already supplied it, so no new UI. */
    get: function (id) {
      const lib = FILTERS.filter(f => f.id === id)[0];
      if (lib) return lib;
      if (!id || !FM.effectPresets || !FM.effectPresets.custom) return null;
      let saved = null;
      try { saved = (FM.effectPresets.custom() || []).filter(p => p && p.id === id)[0]; } catch (e) { return null; }
      if (!saved || !Array.isArray(saved.effects) || !saved.effects.length) return null;
      // …and its own settings (#482 15.2): a saved filter's Strength, Tonal range and finish sliders are the filter's params,
      // which "Save this effect as preset…" stores (fx-presets capture) and this used to drop on the way back out.
      return { id: saved.id, name: saved.name || 'My filter', desc: 'Your filter',
               section: 'custom', custom: true, effects: saved.effects,
               params: (saved.params && typeof saved.params === 'object') ? saved.params : null,
               rel: saved.rel === 1 ? 1 : 0 };   // its ingredients' keys are relative too (#1210) — makeInstance reads it
    },
    /* The one creation path: a definition in, a real filter container out — the same shape "+ Add
     * Filter" produces, so everything downstream (render, inspector row, save/load, copy, presets)
     * treats it as an ordinary filter, because it is one. */
    /* `atTime`: the start of the clip it lands on (#1210). A saved filter's keys are stored from 0, the way every
       preset's are, and are re-anchored here as FM.effectPresets.makeInstance re-anchors them — its own (Strength, the
       finish) always, its ingredients' only when the preset says they were stored relative (`rel`). Absent, nothing moves. */
    makeInstance: function (id, atTime) {
      const def = this.get(id);
      if (!def || !FM.fxRegistry) return null;
      const box = FM.fxRegistry.makeInstance(FM.FX_CONTAINER);
      if (!box) return null;
      box.effects = (def.effects || []).map(d => saneChild(d, !!def.custom)).filter(Boolean);
      if (!box.effects.length) return null;
      /* A SAVED filter lands with its own settings (#482 15.2) — only the keys the filter declares. They come out of the preset
         store, which validates every preset as it reads it (fx-presets sanePreset). A library recipe has no `params`, so it
         lands exactly as it did. */
      if (def.params) {
        FM.fxRegistry.paramsOf(FM.FX_CONTAINER).forEach(pd => { if (pd && Object.prototype.hasOwnProperty.call(def.params, pd.key) && def.params[pd.key] != null) box.params[pd.key] = JSON.parse(JSON.stringify(def.params[pd.key])); });
      }
      const t0 = Number.isFinite(atTime) ? atTime : 0;
      if (def.custom && t0 && FM.shiftFxKeyframes) {
        Object.keys(box.params || {}).forEach(k => { const v = box.params[k]; if (FM.isAnimated(v)) v.kf.forEach(f => { if (f && typeof f === 'object') f.t = (f.t || 0) + t0; }); });
        if (def.rel === 1) FM.shiftFxKeyframes(box.effects, t0);
      }
      if (def.custom && Number.isFinite(atTime) && FM.effectPresets && FM.fxListAnimatedProps) {   // a hit in it lands on the clip's start and leaves no key in front of it (fx-presets fromStart)
        Object.keys(box.params || {}).map(k => box.params[k]).filter(FM.isAnimated).concat(def.rel === 1 ? FM.fxListAnimatedProps(box.effects) : []).forEach(v => FM.effectPresets.fromStart(v.kf, t0));
      }
      box.name = def.name;      // so the row reads "Teal & Orange", not "Filter"
      /* queue 812: WHICH filter this is, not just what it is called. Without it the container carried no
         identity at all, so the ⋯ menu's Favourite had nothing to star and starred the hidden container
         TYPE instead — the toast said "★ Filter added to favourites" and the Filters tab showed none.
         Metadata only: drawFilterContainer reads `effects`, so a saved project renders byte-identical. */
      box.fid = def.id;
      return box;
    },
    /* Instances saved before v15.91 have no `fid`, and a custom filter the user renamed has no matching
       name either — both resolve to null, and the caller then offers nothing rather than starring a lie. */
    idOfInstance: function (box) {
      if (!box) return null;
      if (box.fid && this.get(box.fid)) return box.fid;
      const nm = String(box.name || '').trim().toLowerCase();
      if (!nm) return null;
      const hit = this.all().filter(f => f && String(f.name || '').trim().toLowerCase() === nm)[0];
      return hit ? hit.id : null;
    },
    /* WHICH FILTER A ROW IS AS IT STANDS (queue 581). His words: "When you fave a custom filter you made from pressing empty filter or if you added a filter and
       changed it up then fave it it should go to the top of the filter section as a fave". idOfInstance says where a row came from, so a Noir he had changed
       starred the library's Noir, and an Empty filter he had filled had nothing to star at all. This says which filter lands on this clip looking just as the
       row does: the one it came from, else one he saved (starred from another row, or kept with "Save this effect as preset…"). null: it is one of his own that
       is not kept yet, and keepOwn keeps it. */
    asItStands: function (box, layer) {
      const mine = lookOf(stored(box)); if (!mine) return null;
      const lands = id => { const b = this.makeInstance(id, layer ? layer.start || 0 : 0); return lookOf(stored(b && layer ? FM.fxRegistry.fitToLayer(b, layer) : b)); };
      const from = this.idOfInstance(box);
      if (from && lands(from) === mine) return from;
      const hit = FM.effectPresets.custom().filter(p => p && p.fx === FM.FX_CONTAINER && lookOf(p) === mine)[0];
      return hit ? hit.id : null;
    },
    /* The row kept as a filter of his own, the way "Save this effect as preset…" keeps it: under Your filters on the Filters tab, ready to star. It takes the name
       the row has, "My Noir" for a Noir he changed and "My filter" for one he built, with a number when he has that one already. Its definition, or null when
       nothing was kept (save has said why). */
    keepOwn: function (box) {
      const low = s => String(s || '').trim().toLowerCase(), had = String((box && box.name) || '').trim(), taken = {};
      this.all().concat(this.custom()).forEach(f => { taken[low(f.name)] = true; });
      const base = (!had ? 'My filter' : this.all().some(f => low(f.name) === low(had)) ? 'My ' + had : taken[low(had)] ? had.replace(/ \d{1,2}$/, '') : had).slice(0, 36);
      let name = base; for (let n = 2; taken[low(name)]; n++) name = base + ' ' + n;
      const p = stored(box, name); if (!p) { if (FM.toast) FM.toast('Couldn’t keep this filter. It has nothing in it', 2200); return null; }
      return FM.effectPresets.save(p) ? this.get(p.id) : null;
    },
  };
})(window.FM);
