/* FreeMotion — Compositor.
 * Pure function of (scene, time) -> pixels on a 2D canvas. The same routine draws the
 * live preview AND every exported frame, so what you see is what you get. This is also
 * the surface the AI agent will render to a still and "look at" for self-correction.
 */
window.FM = window.FM || {};
(function (FM) {
  'use strict';

  /* How small a held video frame is captured (queue 125), and why it HALVES rather than scaling to a
   * flat cap. Measuring the obvious version is what saved this from being a pessimisation: capping the
   * longest side at 960 made a 2048² source cost **12.4ms — MORE than the 9.7ms of not shrinking at
   * all**, because 2048→960 is a 2.133:1 resample and the browser's fast path is exact halving. The
   * same source scaled to 1024 costs 2.3ms. So the rule is "halve while the result stays at or above
   * HOLD_MIN", which only ever asks for ratios of 2, 4, 8…
   * HOLD_MIN is 640 because that is the cap the frame cache already uses for its own decoded frames on
   * mobile — and reusing a density the composite is already proven to handle is what makes this safe.
   * The crop path rescales its sample rect by the source's real size, and grade/key draw the source
   * into their own output box, both precisely so a cache bitmap at this density works. */
  const HOLD_MIN = 640;

  // [another app]-style blend modes -> canvas globalCompositeOperation.
  const BLEND = {
    normal: 'source-over',
    add: 'lighter',
    screen: 'screen',
    multiply: 'multiply',
    overlay: 'overlay',
    darken: 'darken',
    lighten: 'lighten',
    'color-dodge': 'color-dodge',
    'color-burn': 'color-burn',
    'hard-light': 'hard-light',
    'soft-light': 'soft-light',
    difference: 'difference',
    exclusion: 'exclusion',
    hue: 'hue',
    saturation: 'saturation',
    color: 'color',
    luminosity: 'luminosity',
    // Mask blending ([another app]): the layer's alpha KEEPS (include) or CUTS (exclude) everything below it.
    'mask-include': 'destination-in',
    'mask-exclude': 'destination-out',
  };
  // Both registries: the native gCO map AND the per-pixel modes in js/blend-modes.js.
  FM.BLEND_MODES = Object.keys(BLEND).concat(FM.BLEND_MANUAL ? Object.keys(FM.BLEND_MANUAL) : []);

  // Effects implemented via canvas ctx.filter — covers a lot of [another app]'s catalogue
  // cheaply, applies identically in preview and export, and is keyframe-able (evalProp).
  FM.EFFECTS = [
    { type: 'blur', label: 'Gaussian Blur', param: 'radius', min: 0, max: 50, step: 0.5, def: 6, unit: 'px' },
    { type: 'brightness', label: 'Brightness', param: 'amount', min: 0, max: 3, step: 0.02, def: 1.3 },
    { type: 'contrast', label: 'Contrast', param: 'amount', min: 0, max: 3, step: 0.02, def: 1.3 },
    { type: 'saturate', label: 'Saturation', param: 'amount', min: 0, max: 3, step: 0.02, def: 1.6 },
    { type: 'hue', label: 'Hue Shift', param: 'deg', min: 0, max: 360, step: 1, def: 90, unit: '°' },
    { type: 'grayscale', label: 'Grayscale', param: 'amount', min: 0, max: 1, step: 0.02, def: 1 },
    { type: 'sepia', label: 'Sepia', param: 'amount', min: 0, max: 1, step: 0.02, def: 1 },
    { type: 'invert', label: 'Invert', param: 'amount', min: 0, max: 1, step: 0.02, def: 1 },
    { type: 'glow', label: 'Glow', color: true, params: [
      { key: 'radius', label: 'Radius', min: 0, max: 60, step: 1, def: 16, unit: 'px' },
      { key: 'passes', label: 'Bloom', min: 1, max: 4, step: 1, def: 1 },
    ] },
    { type: 'vignette', label: 'Vignette', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'size', label: 'Size', min: 0, max: 95, step: 1, def: 35, unit: '%' },
    ] },
    { type: 'chromakey', label: 'Chroma Key', color: true, defColor: '#00ff00', params: [
      { key: 'tolerance', label: 'Tolerance', min: 0, max: 1, step: 0.02, def: 0.3 },
      { key: 'softness', label: 'Edge softness', min: 0, max: 1, step: 0.02, def: 0 },
    ] },
    { type: 'lumakey', label: 'Luma Key', params: [
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.02, def: 0.25 },
      { key: 'softness', label: 'Edge softness', min: 0, max: 128, step: 1, def: 28 },
      { key: 'mode', label: 'Removes', def: 0, options: [[0, 'Dark'], [1, 'Bright']] },
    ] },
    { type: 'rgbsplit', label: 'RGB Split', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 40, step: 1, def: 8, unit: 'px' },
      { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0, unit: '\u00b0' },
      { key: 'radial', label: 'Toward edges', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'green', label: 'Green shift', min: -40, max: 40, step: 1, def: 0, unit: 'px' },
    ] },
    { type: 'pixelate', label: 'Pixelate', params: [
      { key: 'size', label: 'Block size', min: 1, max: 80, step: 1, def: 12, unit: 'px' },
      { key: 'aspect', label: 'Block aspect', min: 25, max: 400, step: 5, def: 100, unit: '%' },
      { key: 'smooth', label: 'Edges', def: 0, options: [[0, 'Blocks'], [1, 'Soft']] },
    ] },
    { type: 'posterize', label: 'Posterize', params: [
      { key: 'levels', label: 'Levels', min: 2, max: 16, step: 1, def: 5 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'channels', label: 'Quantise', def: 0, options: [[0, 'RGB'], [1, 'Luma only']] },
      { key: 'gamma', label: 'Band spacing', min: 0.2, max: 4, step: 0.05, def: 1 },
    ] },
    { type: 'mirror', label: 'Mirror', params: [
      { key: 'mode', label: 'Direction', def: 0, options: [[0, 'Left → Right'], [1, 'Right → Left'], [2, 'Top → Bottom'], [3, 'Bottom → Top']] },
      { key: 'position', label: 'Seam', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'tint', label: 'Tint', color: true, defColor: '#ff3366', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'range', label: 'Range', def: 0, options: [[0, 'All'], [1, 'Shadows'], [2, 'Midtones'], [3, 'Highlights']] },
      { key: 'preserve', label: 'Keep brightness', def: 0, options: [[0, 'Off'], [1, 'On']] },
    ] },
    { type: 'threshold', label: 'Threshold', color: true, defColor: '#000000', colorLabel: 'Below', color2: true, defColor2: '#ffffff', color2Label: 'Above', params: [
      { key: 'level', label: 'Level', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'softness', label: 'Softness', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    { type: 'duotone', label: 'Duotone', color: true, defColor: '#241a52', colorLabel: 'Shadows', color2: true, defColor2: '#ff9e5e', color2Label: 'Highlights', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'balance', label: 'Balance', min: -100, max: 100, step: 1, def: 0 },
      { key: 'contrast', label: 'Contrast', min: 0, max: 200, step: 1, def: 100, unit: '%' },
    ] },
    // ---- batch 1: per-pixel colour / texture effects (routed through drawPixelEffect) ----
    { type: 'solarize', label: 'Solarize', params: [
      { key: 'threshold', label: 'Flips above', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'softness', label: 'Softness', min: 0, max: 1, step: 0.02, def: 0 },
      { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'mode', label: 'Flips on', def: 0, options: [[0, 'Each colour'], [1, 'Brightness']] },
    ] },
    { type: 'gamma', label: 'Gamma', params: [
      { key: 'gamma', label: 'Gamma', min: 0.2, max: 4, step: 0.05, def: 1.8 },
      { key: 'red', label: 'Red', min: 0.3, max: 3, step: 0.02, def: 1 },
      { key: 'green', label: 'Green', min: 0.3, max: 3, step: 0.02, def: 1 },
      { key: 'blue', label: 'Blue', min: 0.3, max: 3, step: 0.02, def: 1 },
    ] },
    { type: 'temperature', label: 'Colour Temperature', params: [
      { key: 'amount', label: 'Temperature', min: -100, max: 100, step: 1, def: 40 },
      { key: 'tint', label: 'Tint', min: -100, max: 100, step: 1, def: 0 },
      { key: 'preserve', label: 'Keep brightness', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    { type: 'noise', label: 'Noise', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, def: 35, unit: '%' },
      { key: 'speed', label: 'Speed', min: 0, max: 60, step: 1, def: 24, unit: 'Hz' },
      { key: 'size', label: 'Grain size', min: 1, max: 8, step: 0.5, def: 1 },
      /* Queue 319: *"give the noise effect a toggle to circle noise or square noise"*. Square is the
         default because it is what the effect has always done — a grain is a whole cell of the grid —
         and changing what an existing project renders as is not a rename. Round punches the cell down
         to the disc inscribed in it, so the corners of the grid take no noise at all: specks scattered
         on the frame rather than a solid tiling. It therefore only means anything above Grain size 1,
         where the cell IS one pixel and a circle in it is the same pixel. */
      { key: 'grain', label: 'Grain', def: 0, options: [[0, 'Square'], [1, 'Round']] },
      { key: 'color', label: 'Colour', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    { type: 'scanlines', label: 'Scanlines', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'spacing', label: 'Pitch', min: 2, max: 40, step: 1, def: 2, unit: 'px' },
      { key: 'thickness', label: 'Line weight', min: 1, max: 20, step: 1, def: 1, unit: 'px' },
      { key: 'roll', label: 'Roll', min: -20, max: 20, step: 1, def: 0, unit: 'px/s' },
    ] },
    // ---- batch 2 ----
    { type: 'vibrance', label: 'Vibrance', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 2, step: 0.02, def: 1.6 },
      { key: 'skin', label: 'Protect skin', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'highlights', label: 'Protect highlights', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    { type: 'sharpen', label: 'Sharpen', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 3, step: 0.05, def: 1.5 },
      { key: 'radius', label: 'Radius', min: 1, max: 8, step: 1, def: 1, unit: 'px' },
      { key: 'threshold', label: 'Skip flat areas', min: 0, max: 64, step: 1, def: 0 },
      { key: 'mode', label: 'Sharpens', def: 0, options: [[0, 'Colour'], [1, 'Brightness only']] },
    ] },
    { type: 'thermal', label: 'Hot Colour', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'palette', label: 'Palette', def: 0, options: [[0, 'Iron'], [1, 'White hot'], [2, 'Black hot'], [3, 'Arctic'], [4, 'Magma'], [5, 'Spectrum']] },
      { key: 'low', label: 'Low', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'high', label: 'High', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ] },
    { type: 'dither', label: 'Dither', params: [
      { key: 'levels', label: 'Levels', min: 2, max: 8, step: 1, def: 4 },
      { key: 'scale', label: 'Cell size', min: 1, max: 16, step: 1, def: 1, unit: 'px' },
      { key: 'matrix', label: 'Pattern', def: 1, options: [[0, 'Coarse 2×2'], [1, 'Classic 4×4'], [2, 'Fine 8×8']] },
      { key: 'mono', label: 'Output', def: 0, options: [[0, 'Colour'], [1, 'Mono']] },
    ] },
    { type: 'halftone', label: 'Halftone Dots', params: [
      { key: 'size', label: 'Dot pitch', min: 2, max: 30, step: 1, def: 8, unit: 'px' },
      { key: 'angle', label: 'Screen angle', min: 0, max: 90, step: 1, def: 0, unit: '°' },
      { key: 'gain', label: 'Ink gain', min: 0.5, max: 2.5, step: 0.05, def: 1.45, unit: '×' },
      { key: 'shape', label: 'Dot shape', def: 0, options: [[0, 'Round'], [1, 'Square'], [2, 'Diamond']] },
    ] },
    // ---- batch 3: geometric warps (routed through drawWarpEffect) ----
    { type: 'wave', label: 'Wave', params: [
      { key: 'amount', label: 'Amplitude', min: 0, max: 120, step: 1, def: 30, unit: 'px' },
      { key: 'wavelength', label: 'Wavelength', min: 8, max: 300, step: 1, def: 38, unit: 'px' },
      { key: 'phase', label: 'Phase', min: -360, max: 360, step: 1, def: 0, unit: '°' },
      { key: 'vertical', label: 'Cross wave', min: 0, max: 100, step: 1, def: 40, unit: '%' },
    ] },
    { type: 'ripple', label: 'Circular Ripple', params: [
      { key: 'amount', label: 'Height', min: 0, max: 60, step: 1, def: 22, unit: 'px' },
      { key: 'wavelength', label: 'Spacing', min: 4, max: 200, step: 1, def: 20, unit: 'px' },
      { key: 'phase', label: 'Phase', min: -360, max: 360, step: 1, def: 0, unit: '°' },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'twirl', label: 'Twirl', params: [
      { key: 'amount', label: 'Twist', min: -360, max: 360, step: 1, def: 140, unit: '°' },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'radius', label: 'Radius', min: 5, max: 200, step: 1, def: 100, unit: '%' },
    ] },
    { type: 'bulge', label: 'Pinch / Bulge', params: [
      { key: 'amount', label: 'Amount', min: -1, max: 2, step: 0.02, def: -0.5 },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'radius', label: 'Radius', min: 5, max: 200, step: 1, def: 100, unit: '%' },
    ] },
    // ---- batch 4 ----
    { type: 'edge', label: 'Find Edges', params: [
      { key: 'amount', label: 'Amount', min: 0.5, max: 4, step: 0.05, def: 1.5 },
      { key: 'polarity', label: 'Lines', def: 0, options: [[0, 'White on black'], [1, 'Black on white']] },
      { key: 'threshold', label: 'Ignore below', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'mix', label: 'Mix', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ] },
    { type: 'emboss', label: 'Emboss', params: [
      { key: 'amount', label: 'Depth', min: 0, max: 3, step: 0.05, def: 1 },
      { key: 'angle', label: 'Light angle', min: 0, max: 360, step: 1, def: 135, unit: '°' },
      { key: 'mono', label: 'Output', def: 0, options: [[0, 'Colour'], [1, 'Grey']] },
      { key: 'blend', label: 'Mix', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ] },
    { type: 'exposure', label: 'Exposure', params: [
      { key: 'stops', label: 'Stops', min: -3, max: 3, step: 0.05, def: 0.8, unit: ' EV' },
      { key: 'offset', label: 'Black point', min: -50, max: 50, step: 1, def: 0 },
      { key: 'rolloff', label: 'Highlight rolloff', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    { type: 'fisheye', label: 'Fisheye', params: [
      { key: 'amount', label: 'Amount', min: -1, max: 1, step: 0.02, def: 0.5 },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'radius', label: 'Lens size', min: 5, max: 200, step: 1, def: 100, unit: '%' },
    ] },
    /* Squish — the frame edges become walls the layer squashes against instead of being clipped by.
     * Pair it with a Bounce ease on Position and the impact squash is automatic. See drawSquish. */
    { type: 'squish', label: 'Squish', tags: ['squash', 'stretch', 'bounce', 'impact', 'collide', 'wall', 'edge', 'rubber', 'jelly', 'ball', 'floor', 'flatten', 'deform'], params: [
      { key: 'amount', label: 'Strength', min: 0, max: 2, step: 0.02, def: 1 },
      { key: 'spread', label: 'Spread', min: 20, max: 300, step: 5, def: 120, unit: '%' },
      { key: 'bulge', label: 'Bulge', min: 0, max: 150, step: 5, def: 65, unit: '%' },
      // Firmness is the thinnest the walls may squash the layer to, as a % of its own size. It is
      // the compression CAP: past it the layer stops flattening and simply slides on. Low = jelly,
      // high = a stiff ball that barely gives. Capped at 45% so two opposing walls can never want
      // the layer thicker than the gap they leave. See drawSquish.
      { key: 'firmness', label: 'Firmness', min: 15, max: 45, step: 1, def: 30, unit: '%' },
      { key: 'inset', label: 'Wall inset', min: -200, max: 200, step: 1, def: 0, unit: 'px' },
      { key: 'walls', label: 'Walls', options: [[0, 'All'], [1, 'Floor'], [2, 'Sides'], [3, 'Floor + ceiling']], def: 0 },
    ] },
    // ---- batch 5 ----
    { type: 'kaleidoscope', label: 'Kaleidoscope', params: [
      { key: 'segments', label: 'Segments', min: 2, max: 12, step: 1, def: 6 },
      { key: 'phase', label: 'Rotation', min: -360, max: 360, step: 1, def: 0, unit: '°' },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'glitch', label: 'Glitch', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'bands', label: 'Slices', min: 2, max: 60, step: 1, def: 14 },
      { key: 'speed', label: 'Re-roll', min: 0, max: 30, step: 1, def: 10, unit: 'Hz' },
      { key: 'split', label: 'RGB tear', min: 0, max: 3, step: 0.1, def: 1, unit: '×' },
    ] },
    { type: 'zoomblur', label: 'Zoom Blur', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'samples', label: 'Quality', min: 4, max: 32, step: 1, def: 9, unit: ' taps' },
    ] },
    { type: 'crt', label: 'CRT', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.7 },
      { key: 'scale', label: 'Cell size', min: 1, max: 8, step: 1, def: 1, unit: 'px' },
      { key: 'scanline', label: 'Scanlines', min: 0, max: 1, step: 0.02, def: 0.45 },
      { key: 'mask', label: 'Phosphor mask', min: 0, max: 1, step: 0.02, def: 0.18 },
    ] },
    // ---- batch 6 ----
    { type: 'boxblur', label: 'Box Blur', params: [
      { key: 'radius', label: 'Radius', min: 0, max: 40, step: 1, def: 8, unit: 'px' },
      { key: 'aspect', label: 'Vertical amount', min: 0, max: 200, step: 5, def: 100, unit: '%' },
      { key: 'passes', label: 'Smoothness', min: 1, max: 4, step: 1, def: 1 },
    ] },
    { type: 'spinblur', label: 'Spin Blur', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'samples', label: 'Quality', min: 3, max: 33, step: 1, def: 9, unit: ' taps' },
    ] },
    { type: 'gradientmap', label: 'Gradient Map', color: true, defColor: '#241a52', colorLabel: 'Shadows', color2: true, defColor2: '#ffb86c', color2Label: 'Highlights', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'midpoint', label: 'Midpoint', min: 5, max: 95, step: 1, def: 50, unit: '%' },
      { key: 'dither', label: 'Dither', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    { type: 'colorize', label: 'Colourize', color: true, defColor: '#3aa0ff', colorLabel: 'Colour', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'lift', label: 'Shadow lift', min: 0, max: 100, step: 1, def: 25, unit: '%' },
      { key: 'blend', label: 'Blend', def: 0, options: [[0, 'Tone'], [1, 'Multiply'], [2, 'Screen'], [3, 'Overlay']] },
    ] },
    { type: 'checker', label: 'Checker', color: true, defColor: '#000000', colorLabel: 'Colour', params: [
      { key: 'size', label: 'Cell size', min: 2, max: 120, step: 1, def: 24, unit: 'px' },
      { key: 'mix', label: 'Strength', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'ratio', label: 'Cell shape', min: 0.1, max: 4, step: 0.1, def: 1, unit: '×' },
      { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0, unit: '°' },
    ] },
    { type: 'grid', label: 'Grid', color: true, defColor: '#ffffff', colorLabel: 'Colour', params: [
      { key: 'size', label: 'Spacing', min: 4, max: 160, step: 1, def: 32, unit: 'px' },
      { key: 'thickness', label: 'Line weight', min: 1, max: 50, step: 1, def: 6, unit: '%' },
      { key: 'mix', label: 'Strength', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0, unit: '°' },
    ] },
    // ---- batch 7 ----
    { type: 'mosaic', label: 'Mosaic', params: [
      { key: 'size', label: 'Block size', min: 2, max: 100, step: 1, def: 16, unit: 'px' },
      { key: 'aspect', label: 'Block height', min: 25, max: 400, step: 5, def: 100, unit: '%' },
      { key: 'gap', label: 'Gap', min: 0, max: 50, step: 1, def: 0, unit: '%' },
      { key: 'sample', label: 'Colour from', def: 0, options: [[0, 'Average'], [1, 'Centre pixel']] },
    ] },
    { type: 'lensblur', label: 'Lens Blur', params: [
      { key: 'radius', label: 'Radius', min: 0, max: 30, step: 1, def: 10, unit: 'px' },
      { key: 'bloom', label: 'Highlight bloom', min: 0, max: 300, step: 5, def: 0, unit: '%' },
      { key: 'samples', label: 'Quality', min: 8, max: 32, step: 1, def: 16, unit: ' taps' },
      { key: 'blades', label: 'Aperture', def: 0, options: [[0, 'Circle'], [1, 'Hexagon'], [2, 'Pentagon'], [3, 'Square']] },
    ] },
    { type: 'dots', label: 'Dots', color: true, defColor: '#ffffff', colorLabel: 'Colour', params: [
      { key: 'size', label: 'Spacing', min: 4, max: 80, step: 1, def: 16, unit: 'px' },
      { key: 'radius', label: 'Dot size', min: 0.05, max: 0.7, step: 0.01, def: 0.32 },
      { key: 'opacity', label: 'Strength', min: 0, max: 1, step: 0.02, def: 0.85 },
      { key: 'softness', label: 'Edge softness', min: 0, max: 8, step: 0.5, def: 0, unit: 'px' },
    ] },
    { type: 'polarcoords', label: 'Polar Coordinates', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'mode', label: 'Direction', def: 0, options: [[0, 'Rect → Polar'], [1, 'Polar → Rect']] },
    ] },
    { type: 'bend', label: 'Bend', params: [
      { key: 'amount', label: 'Amount', min: -1, max: 1, step: 0.02, def: 0.5 },
      { key: 'axis', label: 'Bows', def: 0, options: [[0, 'Left / right'], [1, 'Up / down']] },
      { key: 'position', label: 'Peak at', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'glass', label: 'Glass', params: [
      { key: 'amount', label: 'Distortion', min: 0, max: 40, step: 1, def: 12, unit: 'px' },
      { key: 'scale', label: 'Facet size', min: 1, max: 40, step: 1, def: 1, unit: 'px' },
      { key: 'axis', label: 'Distorts', def: 0, options: [[0, 'Both'], [1, 'Across'], [2, 'Down']] },
      { key: 'seed', label: 'Pattern', min: 0, max: 999, step: 1, def: 0 },
    ] },
    // ---- batch 8 ----
    { type: 'lightglow', label: 'Light Glow', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'radius', label: 'Radius', min: 1, max: 80, step: 1, def: 6, unit: 'px' },
      { key: 'threshold', label: 'Threshold', min: 0, max: 100, step: 1, def: 60, unit: '%' },
    ] },
    { type: 'longshadow', label: 'Long Shadow', param: 'length', min: 0, max: 80, step: 1, def: 30, unit: 'px', color: true, defColor: '#000000', colorLabel: 'Shadow' },
    { type: 'halftonelines', label: 'Halftone Lines', params: [
      { key: 'size', label: 'Line pitch', min: 3, max: 40, step: 1, def: 8, unit: 'px' },
      { key: 'angle', label: 'Screen angle', min: 0, max: 180, step: 1, def: 0, unit: '°' },
      { key: 'weight', label: 'Ink weight', min: 0.2, max: 2.5, step: 0.05, def: 1, unit: '×' },
      { key: 'softness', label: 'Edge softness', min: 0, max: 4, step: 0.1, def: 0, unit: 'px' },
    ] },
    { type: 'clouds', label: 'Clouds', color: true, defColor: '#ffffff', colorLabel: 'Cloud', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'scale', label: 'Scale', min: 20, max: 400, step: 5, def: 100, unit: '%' },
      { key: 'drift', label: 'Drift', min: -200, max: 200, step: 5, def: 0, unit: 'px/s' },
    ] },
    { type: 'rays', label: 'Radial Rays', color: true, defColor: '#ffffff', colorLabel: 'Colour', params: [
      { key: 'count', label: 'Rays', min: 3, max: 64, step: 1, def: 16 },
      { key: 'x', label: 'Source X', min: -50, max: 150, step: 1, def: 50, unit: '%' },
      { key: 'y', label: 'Source Y', min: -50, max: 150, step: 1, def: 50, unit: '%' },
      { key: 'intensity', label: 'Intensity', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { key: 'phase', label: 'Rotation', min: -360, max: 360, step: 1, def: 0, unit: '°' },
    ] },
    { type: 'stripes', label: 'Stripes', color: true, defColor: '#000000', colorLabel: 'Colour', params: [
      { key: 'size', label: 'Width', min: 4, max: 80, step: 1, def: 16, unit: 'px' },
      { key: 'direction', label: 'Direction', def: 0, options: [[0, 'Diag ↘'], [1, 'Diag ↗'], [2, 'Across'], [3, 'Down']] },
      { key: 'duty', label: 'Bar / gap', min: 0.05, max: 0.95, step: 0.05, def: 0.5 },
      { key: 'strength', label: 'Strength', min: 0, max: 1, step: 0.02, def: 0.6 },
    ] },
    // ---- batch 9 ----
    { type: 'darkglow', label: 'Dark Glow', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'radius', label: 'Radius', min: 1, max: 80, step: 1, def: 6, unit: 'px' },
      { key: 'threshold', label: 'Threshold', min: 0, max: 100, step: 1, def: 40, unit: '%' },
    ] },
    { type: 'stroke', label: 'Stroke Colour', color: true, defColor: '#ffffff', colorLabel: 'Stroke', params: [
      { key: 'width', label: 'Width', min: 1, max: 60, step: 1, def: 4, unit: 'px' },
      { key: 'position', label: 'Position', def: 0, options: [[0, 'Outside'], [1, 'Centre'], [2, 'Inside']] },
      { key: 'shape', label: 'Corners', def: 0, options: [[0, 'Square'], [1, 'Round']] },
      { key: 'softness', label: 'Softness', min: 0, max: 12, step: 0.5, def: 0, unit: 'px' },
    ] },
    { type: 'smoothedges', label: 'Smooth Edges', params: [
      { key: 'radius', label: 'Softness', min: 0, max: 20, step: 1, def: 4, unit: 'px' },
      { key: 'choke', label: 'Choke', min: -100, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'quality', label: 'Falloff', def: 0, options: [[0, 'Linear'], [1, 'Smooth']] },
    ] },
    { type: 'liquidglass', label: 'Liquid Glass', color: true, defColor: '#ffffff', colorLabel: 'Tint', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'frost', label: 'Frost', min: 0, max: 40, step: 0.5, def: 8, unit: 'px' },
      { key: 'clarity', label: 'Clarity', min: 0, max: 100, step: 1, def: 35, unit: '%' },
      { key: 'sheen', label: 'Sheen', min: 0, max: 100, step: 1, def: 45, unit: '%' },
      { key: 'bevel', label: 'Edge', min: 0, max: 20, step: 0.5, def: 4, unit: 'px' },
      { key: 'tint', label: 'Tint amount', min: 0, max: 100, step: 1, def: 12, unit: '%' },
      { key: 'angle', label: 'Light angle', min: 0, max: 360, step: 1, def: 135, unit: '\u00b0' },
    ] },
    { type: 'roundcorners', label: 'Rounded Corners / Apple style', params: [
      // The tick box is listed FIRST because it decides whether the two sliders under it do anything.
      { key: 'style', label: 'Apple corners', toggle: true, def: 1,
        note: 'One continuous squircle across the whole layer — the app-icon shape. Radius does nothing while this is on.' },
      { key: 'radius', label: 'Radius', min: 0, max: 400, step: 1, def: 80, unit: 'px', overriddenBy: 'style' },
      // NO smoothing slider. It only ever applied to the old Apple-flavoured-rounded-rect path, and now
      // that Apple corners is a full override with a fixed exponent, a smoothing dial would do nothing
      // in EITHER state — a control that never moves anything is worse than no control. (Existing
      // instances may still carry a stored `smoothing` value; it is simply ignored.)
    ] },
    { type: 'filmgrain', label: 'Film Grain', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, def: 40, unit: '%' },
      { key: 'size', label: 'Grain size', min: 1, max: 6, step: 0.5, def: 2 },        // real grain clumps — it is not one pixel
      /* ROUND GRAIN (queue 109). Ezra: "The film grain effect should have a circle option, instead of
         just squares, and also the preview image should show the circle version."
         He is right about the physics as well as the look — a grain is a silver halide particle, not a
         tile. Default 1 so a newly added Film Grain is round and the browser tile shows it; the READ
         fallback in the shader is 0, so every project saved before this keeps its exact pixels. Same
         split the `highlights` param below already uses, for the same reason. */
      { key: 'shape', label: 'Grain shape', def: 1, options: [[0, 'Square'], [1, 'Round']] },
      { key: 'color', label: 'Colour', min: 0, max: 100, step: 1, def: 15, unit: '%' },
      { key: 'shadows', label: 'In shadows', min: 0, max: 100, step: 1, def: 35, unit: '%' },
      // Deliberately def 35, not 0: without it the response curve is zero at pure white, so grain did
      // NOTHING on white text (Ezra: "film grain no work on text"). The FALLBACK is still 0, so every
      // project saved before this keeps its exact pixels; only a newly added Film Grain gets the lift.
      { key: 'highlights', label: 'In highlights', min: 0, max: 100, step: 1, def: 35, unit: '%' },
    ] },
    { type: 'blocknoise', label: 'Block Noise', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'size', label: 'Block size', min: 1, max: 60, step: 1, def: 6, unit: 'px' },
      { key: 'aspect', label: 'Block aspect', min: 0.1, max: 6, step: 0.05, def: 1 },
      { key: 'speed', label: 'Speed', min: 0, max: 30, step: 0.5, def: 8, unit: 'Hz' },
    ] },
    { type: 'starfield', label: 'Starfield', color: true, defColor: '#ffffff', colorLabel: 'Star', params: [
      { key: 'amount', label: 'Density', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'size', label: 'Star size', min: 1, max: 8, step: 1, def: 1, unit: 'px' },
      { key: 'variation', label: 'Brightness spread', min: 0, max: 1, step: 0.05, def: 0 },
      { key: 'twinkle', label: 'Twinkle', min: 0, max: 1, step: 0.05, def: 0 },
    ] },
    { type: 'curl', label: 'Curl', params: [
      { key: 'amount', label: 'Amount', min: -1, max: 1, step: 0.02, def: 0.5 },
      { key: 'wavelength', label: 'Spacing', min: 8, max: 300, step: 1, def: 40, unit: 'px' },
      { key: 'phase', label: 'Phase', min: -360, max: 360, step: 1, def: 0, unit: '°' },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    // ---- batch 10 ----
    { type: 'bumpmap', label: 'Bump Map', params: [
      { key: 'amount', label: 'Strength', min: 0, max: 3, step: 0.05, def: 1.2 },
      { key: 'angle', label: 'Light angle', min: 0, max: 360, step: 1, def: 225, unit: '°' },
      { key: 'relief', label: 'Relief depth', min: 10, max: 400, step: 5, def: 100, unit: '%' },
      { key: 'ambient', label: 'Ambient', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    /* Edge Glow. GLOW ON is the design, not a mode flag bolted on: "the layer" versus "the media
     * inside the layer" IS "alpha edges versus luminance edges", which is why the control is honest.
     * Layer reads the SILHOUETTE (a flat shape and a line of text finally glow); Media reads contrast
     * INSIDE the picture, which is all this effect has ever done — so `legacy: 1` is not a taste
     * call, it is the one setting that renders a pre-existing instance unchanged. See PIXEL_FX.edgeglow. */
    { type: 'edgeglow', label: 'Edge Glow', params: [
      { key: 'source', label: 'Glow on', options: [[0, 'Layer'], [1, 'Media'], [2, 'Both']], def: 2, legacy: 1 },
      { key: 'amount', label: 'Amount', min: 0, max: 4, step: 0.05, def: 1.5 },
      // legacy 3 = the radius the kernel used to hardcode, so an instance saved without this key
      // still SAYS 3 in the panel instead of advertising the new default it is not drawing.
      { key: 'radius', label: 'Radius', min: 2, max: 60, step: 1, def: 8, legacy: 3, unit: 'px' },
    ], color: true, defColor: '#ffffff', colorLabel: 'Colour' },
    { type: 'contourlines', label: 'Contour Lines', params: [
      { key: 'levels', label: 'Levels', min: 2, max: 24, step: 1, def: 8 },
      { key: 'smooth', label: 'Smooth first', min: 0, max: 8, step: 1, def: 0, unit: 'px' },
      { key: 'thickness', label: 'Line weight', min: 1, max: 6, step: 1, def: 1, unit: 'px' },
      { key: 'paper', label: 'Draws', def: 0, options: [[0, 'Over the image'], [1, 'Lines only']] },
    ] },
    { type: 'grunge', label: 'Grunge', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'scale', label: 'Grain size', min: 1, max: 24, step: 1, def: 1, unit: 'px' },
      { key: 'darkness', label: 'Darkness', min: 0, max: 1, step: 0.05, def: 1 },
      { key: 'color', label: 'Dirt', def: 0, options: [[0, 'Black'], [1, 'Rust'], [2, 'Sepia'], [3, 'Soot']] },
    ] },
    /* Iridescence. BLUR and MOTION were both added after this shipped, and both are the answer to a
     * thing the effect could not do at all.
     *  - BLUR softens the SHEEN, not the footage. Blurring the composited RESULT is what stacking the
     *    existing Blur effect after this one already does, and it wrecks the shot: on a 640x360 test
     *    plate at radius 8 it drops luma detail to 0.11 of the untouched picture. Blurring the hue
     *    triangle alone and re-multiplying by each pixel's own SHARP luma leaves luma detail at 0.68
     *    while chroma detail falls to 0.29 — a soft oil-slick over a sharp shot, which is what
     *    "soften the sheen" means. There is no saturation control here, so this is the only knob that
     *    can take the hard edge off the rainbow. `max: 60` is deliberate even though the top of it
     *    washes out at small Scale — averaging across more than about half a band period cancels
     *    opposite hues to grey, and at Scale 100 the bands are only 85px apart, so chroma detail runs
     *    4.445 → 2.568 → 0.664 at Blur 0/8/60. At Scale 300 the same three read 3.983 → 2.446 → 1.938,
     *    so the top half of the slider is a real soften there rather than a wash. Both are looks.
     *  - MOTION says HOW MUCH it moves. Drift is a RATE and it defaults to 0, so at the shipped
     *    defaults this effect rendered byte-identical frames forever: measured mean |Δ| between
     *    consecutive frames at 30fps was 0.0000, which is also why the browser tile (which auto-detects
     *    motion by diffing probe frames) showed a still. Motion is a BOUNDED sweep — the sheen slides
     *    and comes back — so it shimmers in place instead of marching off frame the way Drift does.
     * `legacy: 0` on Motion is the Edge Glow radius precedent: an instance saved before this control
     * existed renders AND displays 0, so nothing already in a project starts moving. Blur needs no
     * legacy — its default IS the kernel's absent-key fallback. */
    { type: 'iridescence', label: 'Iridescence', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.7 },
      { key: 'scale', label: 'Scale', min: 10, max: 500, step: 5, def: 100, unit: '%' },
      { key: 'bands', label: 'Bands', min: 0.5, max: 10, step: 0.1, def: 3 },
      { key: 'blur', label: 'Blur', min: 0, max: 60, step: 1, def: 0, unit: 'px' },
      { key: 'motion', label: 'Motion', min: 0, max: 100, step: 1, def: 25, legacy: 0, unit: '%' },
      { key: 'speed', label: 'Drift', min: -4, max: 4, step: 0.1, def: 0 },
    ] },
    { type: 'fractalwarp', label: 'Fractal Warp', params: [
      { key: 'amount', label: 'Strength', min: 0, max: 60, step: 1, def: 24, unit: 'px' },
      { key: 'evolve', label: 'Churn', min: 0, max: 5, step: 0.1, def: 0 },
      { key: 'scale', label: 'Feature size', min: 20, max: 400, step: 5, def: 100, unit: '%' },
      { key: 'detail', label: 'Octaves', min: 1, max: 3, step: 1, def: 3 },
    ] },
    // ---- batch 11 (multi-param) ----
    // RENAMED, not re-implemented. This never read motion: it lays nine copies along an angle you
    // set by hand, identical on a whip-pan and on a still frame. The Angle slider is the proof —
    // something that knew the movement would not need to be told the direction. The type id stays
    // 'motionblur' so saved projects, presets and the AI vocabulary all still resolve.
    { type: 'motionblur', label: 'Directional Blur', desc: 'A fixed smear along an angle you choose. It does not read movement — a still clip blurs exactly as much as a moving one.',
      params: [{ key: 'distance', label: 'Distance', min: 0, max: 60, step: 1, def: 20, unit: 'px' }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0, unit: '°' }] },
    { type: 'colorbalance', label: 'Colour Balance', params: [{ key: 'red', label: 'Red', min: -100, max: 100, step: 1, def: 25 }, { key: 'green', label: 'Green', min: -100, max: 100, step: 1, def: 0 }, { key: 'blue', label: 'Blue', min: -100, max: 100, step: 1, def: -25 }] },
    { type: 'highlightsshadows', label: 'Highlights & Shadows', params: [{ key: 'highlights', label: 'Highlights', min: -100, max: 100, step: 1, def: -40 }, { key: 'shadows', label: 'Shadows', min: -100, max: 100, step: 1, def: 50 }] },
    { type: 'tiltshift', label: 'Tilt Shift', params: [{ key: 'center', label: 'Focus', min: 0, max: 1, step: 0.02, def: 0.5 }, { key: 'softness', label: 'Softness', min: 0, max: 1, step: 0.02, def: 0.5 }] },
    // ---- batch 12 ----
    { type: 'dropshadow', label: 'Drop Shadow', params: [{ key: 'distance', label: 'Distance', min: 0, max: 60, step: 1, def: 18, unit: 'px' }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 135, unit: '°' }, { key: 'softness', label: 'Softness', min: 0, max: 20, step: 1, def: 6, unit: 'px' }], color: true, defColor: '#000000', colorLabel: 'Shadow' },
    { type: 'chromaticaberration', label: 'Chromatic Aberration', params: [{ key: 'amount', label: 'Amount', min: 0, max: 30, step: 1, def: 8, unit: 'px' }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0, unit: '°' }] },
    { type: 'innerglow', label: 'Inner Glow', params: [{ key: 'radius', label: 'Radius', min: 1, max: 30, step: 1, def: 10, unit: 'px' }, { key: 'intensity', label: 'Intensity', min: 0, max: 2, step: 0.05, def: 1 }], color: true, defColor: '#ffe08a', colorLabel: 'Glow' },
    { type: 'unsharpmask', label: 'Unsharp Mask', params: [{ key: 'amount', label: 'Amount', min: 0, max: 3, step: 0.05, def: 1.2 }, { key: 'radius', label: 'Radius', min: 1, max: 20, step: 1, def: 3, unit: 'px' }] },
    { type: 'hextiles', label: 'Hexagon Tiles', param: 'size', min: 4, max: 80, step: 1, def: 20, unit: 'px' },
    { type: 'linstreaks', label: 'Linear Streaks', params: [{ key: 'length', label: 'Length', min: 0, max: 80, step: 1, def: 30, unit: 'px' }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 90, unit: '°' }] },
    // ---- batch 13: Opacity / Visibility (time-based alpha) ----
    { type: 'blink', label: 'Blink', params: [
      { key: 'rate', label: 'Rate', min: 0.5, max: 12, step: 0.1, def: 2, unit: 'Hz' },
      { key: 'duty', label: 'On for', min: 1, max: 99, step: 1, def: 50, unit: '%' },
      { key: 'min', label: 'Dims to', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'phase', label: 'Offset', min: 0, max: 1, step: 0.05, def: 0 },
    ] },
    { type: 'flicker', label: 'Flicker', params: [{ key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.7 }, { key: 'speed', label: 'Speed', min: 1, max: 30, step: 1, def: 14, unit: 'Hz' }] },
    /* Beside Flicker on purpose, because that is where you look for it — and named for what separates
       them: this one darkens, it does not make the layer vanish (queue 349). */
    { type: 'flashdark', label: 'Flash (darken)', params: [{ key: 'amount', label: 'Depth', min: 0, max: 1, step: 0.02, def: 0.45 }, { key: 'speed', label: 'Speed', min: 1, max: 30, step: 1, def: 10, unit: 'Hz' }, { key: 'soft', label: 'Softness', min: 0, max: 1, step: 0.02, def: 0.3 }, { key: 'floor', label: 'Darkest', min: 0, max: 1, step: 0.02, def: 0.15 }] },
    { type: 'pulseopacity', label: 'Pulse Opacity', params: [{ key: 'speed', label: 'Speed', min: 0.1, max: 8, step: 0.1, def: 1, unit: 'Hz' }, { key: 'depth', label: 'Depth', min: 0, max: 1, step: 0.02, def: 0.7 }] },
    { type: 'dissolve', label: 'Dissolve', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'direction', label: 'Sweeps', def: 0, options: [[0, 'Everywhere'], [1, 'From the left'], [2, 'From the right'], [3, 'From the top'], [4, 'From the bottom']] },
      { key: 'soft', label: 'Edge softness', min: 0, max: 0.5, step: 0.02, def: 0 },
      { key: 'speed', label: 'Boil', min: 0, max: 30, step: 1, def: 0, unit: 'Hz' },
    ] },
    { type: 'blockdissolve', label: 'Block Dissolve', params: [{ key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 }, { key: 'size', label: 'Block Size', min: 4, max: 60, step: 1, def: 16, unit: 'px' }] },
    // ---- batch 14: Matte / Mask / Key (alpha geometry) ----
    /* ⚠️ THE WIPES' PROGRESS IS FINE-GRAINED ON PURPOSE (queue 559). Ezra: "The wipe effects sliders
       need to be more gradual they do too much too fast so I can't be precise."
       MEASURED FIRST, and it corrects this entry's own guess. The entry assumed "the useful part of the
       effect happens across a small part of the track, so most of the travel is wasted" — it does not.
       Sampling the rendered output across the range, Wipe is dead linear (1, 6, 11, 15, 21, 26 … 96,
       100 percent of the frame) and Radial Wipe is near enough; every notch moves the picture by about
       the same amount, avg 2.0% with a min of 1.2%. There is no dead zone to narrow and no curve worth
       applying — the RANGE is right and the RESOLUTION was wrong.
       The strip is pushed at 7px of drag per notch (TICK in js/inspector.js), and the notch was this
       step, so **7px of finger travel moved 2% of the frame**. That is the complaint, exactly. The
       app's other two 0..1 progress sliders (Count Up/Down, Text Randomizer) were already at 0.01.
       `q` forces the notch rather than letting it fall back to the step, so a drag moves 0.5% per 7px —
       four times finer — while `step` keeps typed and keyframed values at the same resolution.
       The MAX is deliberately untouched: the entry warns not to just halve it, and a range change would
       silently re-render every project that already uses these. A step change cannot — every value the
       old step could hold is still exactly representable. */
    { type: 'wipe', label: 'Wipe', params: [{ key: 'progress', label: 'Progress', min: 0, max: 1, step: 0.005, q: 0.005, def: 0.5 }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0, unit: '°' }] },
    { type: 'radialwipe', label: 'Radial Wipe', params: [{ key: 'progress', label: 'Progress', min: 0, max: 1, step: 0.005, q: 0.005, def: 0.5 }, { key: 'start', label: 'Start', min: 0, max: 360, step: 1, def: 0, unit: '°' }] },
    { type: 'solidmatte', label: 'Solid Matte', param: 'amount', min: 0, max: 1, step: 0.02, def: 1, color: true, defColor: '#ffffff', colorLabel: 'Fill' },
    { type: 'mattechoker', label: 'Matte Choker', params: [
      { key: 'choke', label: 'Choke', min: -20, max: 20, step: 1, def: -4, unit: 'px' },
      { key: 'feather', label: 'Feather', min: 0, max: 20, step: 1, def: 0, unit: 'px' },
      { key: 'contrast', label: 'Edge contrast', min: -1, max: 1, step: 0.05, def: 0 },
    ] },
    { type: 'mattefringe', label: 'Matte Fringe', color: true, defColor: '#00e0ff', colorLabel: 'Fringe', params: [
      { key: 'width', label: 'Width', min: 1, max: 12, step: 1, def: 3, unit: 'px' },
      { key: 'opacity', label: 'Strength', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'feather', label: 'Softness', min: 0, max: 1, step: 0.05, def: 0 },
    ] },
    // ---- batch 15: Repeat (tiled-coordinate warps) ----
    { type: 'gridrepeat', label: 'Grid Repeat', params: [
      { key: 'count', label: 'Columns', min: 1, max: 10, step: 1, def: 3 },
      { key: 'rows', label: 'Rows', min: 0, max: 10, step: 1, def: 0, note: '0 = same as columns' },
      { key: 'mirror', label: 'Mirror', def: 0, options: [[0, 'Off'], [1, 'X'], [2, 'Y'], [3, 'Both']] },
      { key: 'stagger', label: 'Row offset', min: 0, max: 1, step: 0.05, def: 0 },
    ] },
    /* Queue 123. Ezra: "Linear repeat effect is shit and needs work, currently it just squishes
       horizontally when you do it." It was a one-param pixel warp that crushed the whole picture into
       each cell; it draws real copies at original size now, so it needs the controls a repeat actually
       has. `count` keeps its key and its default, so an existing instance keeps the number it was set
       to and simply stops squishing. */
    { type: 'linearrepeat', label: 'Linear Repeat', params: [
      { key: 'count', label: 'Copies', min: 1, max: 12, step: 1, def: 4 },
      { key: 'spacing', label: 'Spacing', min: 10, max: 300, step: 5, def: 100, unit: '%' },   // % of the content's own width along the axis — 100 = edge to edge
      { key: 'angle', label: 'Direction', min: 0, max: 360, step: 1, def: 0, unit: '°' },
      { key: 'fade', label: 'Fade out', min: 0, max: 100, step: 1, def: 0, unit: '%' },        // 0 = every copy solid, as before
    ] },
    { type: 'radialrepeat', label: 'Radial Repeat', params: [
      { key: 'count', label: 'Segments', min: 2, max: 16, step: 1, def: 6 },
      { key: 'rotate', label: 'Seam angle', min: -360, max: 360, step: 1, def: 0, unit: '°' },
      { key: 'mirror', label: 'Mirror wedges', def: 0, options: [[0, 'Off'], [1, 'On']] },
      { key: 'twist', label: 'Twist', min: -360, max: 360, step: 1, def: 0, unit: '°' },
    ] },
    { type: 'mirrortile', label: 'Mirror Tile', params: [
      { key: 'size', label: 'Tile size', min: 20, max: 400, step: 1, def: 140, unit: 'px' },
      { key: 'offsetx', label: 'Seam X', min: -400, max: 400, step: 1, def: 0, unit: 'px' },
      { key: 'offsety', label: 'Seam Y', min: -400, max: 400, step: 1, def: 0, unit: 'px' },
      { key: 'axis', label: 'Folds on', def: 0, options: [[0, 'Both'], [1, 'Across'], [2, 'Down']] },
    ] },
    // ---- batch 16: Other / Color / Procedural / Drawing ----
    { type: 'channelremap', label: 'Channel Remap', params: [
      { key: 'mode', label: 'Swap', def: 1, options: [[0, 'RGB (identity)'], [1, 'Swap R/B'], [2, 'Swap R/G'], [3, 'Swap G/B'], [4, 'Rotate RGB→GBR'], [5, 'Rotate RGB→BRG'], [6, 'Hue Invert'], [7, 'Swap Sat/Val']] },
      { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'luma', label: 'Keep brightness', def: 0, options: [[0, 'Off'], [1, 'On']] },
    ] },
    /* GRADIENT OVERLAY — queue 537. Ezra: *"Gradient overlay effect needs blending options and other
       stuff that you can think of"*.
       ⚠️ EVERY NEW DEFAULT REPRODUCES THE OLD RENDER EXACTLY — blend 0 = Normal (the plain lerp it always
       did), shape 0 = Linear, mid 0.5 = the unbiased ramp, dither 0 = off. So no project that already
       uses this effect changes by a single pixel; the new controls only do something once you move them.
       ⚠️ The audit the entry asked for, before adding anything: it already had angle, both stop colours
       and amount, and it ALREADY preserved alpha (the kernel skips pixels with a<=0), so "preserve-alpha"
       was not a gap. What was missing is below. Two stops remain two stops — a third was on the entry's
       candidate list but it changes the param shape for every saved project, and he asked for blending
       first. */
    { type: 'gradientoverlay', label: 'Gradient Overlay', params: [
        { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 0, unit: '°' },
        { key: 'shape', label: 'Shape', def: 0, options: [[0, 'Linear'], [1, 'Radial'], [2, 'Conic']] },
        { key: 'blend', label: 'Blend', def: 0, options: [[0, 'Normal'], [1, 'Multiply'], [2, 'Screen'], [3, 'Overlay'], [4, 'Soft Light'], [5, 'Hard Light'], [6, 'Add'], [7, 'Difference']] },
        { key: 'mid', label: 'Midpoint', min: 0.05, max: 0.95, step: 0.01, def: 0.5 },
        { key: 'dither', label: 'Dither', def: 0, options: [[0, 'Off'], [1, 'On']] },
        { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.8 }
      ], color: true, defColor: '#ff3d7f', colorLabel: 'Start', color2: true, defColor2: '#3d7bff', color2Label: 'End' },
    { type: 'lensflare', label: 'Lens Flare', color: true, defColor: '#fff0d2', colorLabel: 'Flare', color2: true, defColor2: '#fff0d2', color2Label: 'Rays', params: [{ key: 'x', label: 'Light X', min: 0, max: 1, step: 0.02, def: 0.3 }, { key: 'y', label: 'Light Y', min: 0, max: 1, step: 0.02, def: 0.3 }, { key: 'intensity', label: 'Intensity', min: 0, max: 2, step: 0.05, def: 1 }] },
    { type: 'roughenedges', label: 'Roughen Edges', params: [{ key: 'amount', label: 'Amount', min: 0, max: 20, step: 1, def: 6, unit: 'px' }, { key: 'scale', label: 'Scale', min: 2, max: 40, step: 1, def: 10, unit: 'px' }] },
    { type: 'hexarray', label: 'Hexagon Array', color: true, defColor: '#19d6c0', colorLabel: 'Colour', params: [
      { key: 'size', label: 'Cell size', min: 8, max: 80, step: 1, def: 24, unit: 'px' },
      { key: 'thickness', label: 'Line weight', min: 0.02, max: 0.5, step: 0.01, def: 0.12 },
      { key: 'opacity', label: 'Strength', min: 0, max: 1, step: 0.02, def: 1 },
    ] },
    // ---- batch 17: Drawing / Blur / Procedural ----
    { type: 'electricedges', label: 'Electric Edges', params: [{ key: 'amount', label: 'Glow', min: 0, max: 1, step: 0.02, def: 0.6 }, { key: 'speed', label: 'Speed', min: 0, max: 10, step: 0.1, def: 4 }], color: true, defColor: '#7df9ff', colorLabel: 'Electric' },
    { type: 'glowscan', label: 'Glow Scan', params: [{ key: 'speed', label: 'Speed', min: 0, max: 8, step: 0.1, def: 1.5, unit: 'Hz' }, { key: 'width', label: 'Width', min: 10, max: 200, step: 1, def: 60, unit: 'px' }], color: true, defColor: '#ffffff', colorLabel: 'Scan' },
    { type: 'spinstreaks', label: 'Spin Streaks', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'decay', label: 'Trail falloff', min: 0, max: 2, step: 0.05, def: 0.6 },
    ] },
    /* FRACTAL RIDGES — reworked. It shipped with two sliders over a picture that never moved and had
     * no colour at all. Measured before the rework (real app, real renderScene, 240x240, ps 1): the
     * per-frame mean absolute difference between t=0 and t=0.5, t=1.0 and t=1.667 was 0.000000 — not
     * "small", exactly zero, because the pixel loop had no time term. The Add-Effect tile agreed and
     * cached it as static. And because it PAINTS a texture rather than rearranging the source, the
     * missing palette cost the layer its colour outright: over a #e42a3a fill at Amount 1 the mean
     * per-pixel RGB spread went 186.0 -> 0.000, i.e. pure grey, the layer's colour simply gone.
     * With the palette it is 67.9 in Gradient and 202.9 in Spectrum; with Overlay it is 195.1,
     * ABOVE the untouched source, because the texture is now sitting on the picture.
     *
     * Every key added here carries `legacy:` — the value the kernel falls back to when the key is
     * ABSENT — so a project saved before today still renders byte for byte as it always did: Mono,
     * Normal, no repeat, no reshape, still. `def:` is what a NEW instance gets, which is why Colour
     * opens on Gradient and Speed opens at 0.6 rather than 0. */
    { type: 'fractalridges', label: 'Fractal Ridges', color: true, defColor: '#1b2a4a', colorLabel: 'Low', color2: true, defColor2: '#ffb86c', color2Label: 'High', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'scale', label: 'Scale', min: 8, max: 120, step: 1, def: 48, unit: 'px' },
      { key: 'sharpness', label: 'Sharpness', min: 0.3, max: 4, step: 0.1, def: 1, legacy: 1 },
      { key: 'seed', label: 'Seed', min: 0, max: 999, step: 1, def: 0, legacy: 0 },
      { key: 'mode', label: 'Colour', options: [[0, 'Mono'], [1, 'Tint'], [2, 'Gradient'], [3, 'Spectrum']], def: 2, legacy: 0 },
      { key: 'bands', label: 'Bands', min: 1, max: 8, step: 0.1, def: 1, legacy: 1 },
      // Four, not six. Add and Soft Light were built and measured (Soft Light preserved the source
      // best of all of them, luma correlation +0.985 at Amount 1) and then cut, because a six-option
      // segment is 312px of buttons in a 252px panel at 380px: the last two rendered off the side of
      // the phone with nothing to scroll, i.e. untappable. Overlay covers the same "keep the picture,
      // add the texture" job at +0.969. The four that ship are exactly PIXEL_FX.colorize's Blend set,
      // which is the in-house precedent and is measured as fitting.
      { key: 'blend', label: 'Overlay', options: [[0, 'Normal'], [1, 'Multiply'], [2, 'Screen'], [3, 'Overlay']], def: 0, legacy: 0 },
      { key: 'speed', label: 'Speed', min: -4, max: 4, step: 0.1, def: 0.6, legacy: 0 },
      { key: 'driftX', label: 'Drift X', min: -200, max: 200, step: 5, def: 0, legacy: 0, unit: 'px/s' },
      { key: 'driftY', label: 'Drift Y', min: -200, max: 200, step: 5, def: 0, legacy: 0, unit: 'px/s' },
    ] },
    { type: 'smoothbevel', label: 'Smooth Bevel', params: [{ key: 'depth', label: 'Depth', min: 1, max: 20, step: 1, def: 6, unit: 'px' }, { key: 'strength', label: 'Light Strength', min: 0, max: 2, step: 0.05, def: 1 }] },
    // ---- batch 18: Blur / Proc / Distort / Drawing ----
    { type: 'zoomstreaks', label: 'Zoom Streaks', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'threshold', label: 'Only above', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    { type: 'innerblur', label: 'Inner Blur', params: [
      { key: 'radius', label: 'Radius', min: 0, max: 30, step: 1, def: 8, unit: 'px' },
      { key: 'edge', label: 'Ignore outside', def: 0, options: [[0, 'Off'], [1, 'On']] },
      { key: 'aspect', label: 'Vertical amount', min: 0, max: 200, step: 5, def: 100, unit: '%' },
      { key: 'passes', label: 'Smoothness', min: 1, max: 4, step: 1, def: 1 },
    ] },
    { type: 'contourstrips', label: 'Contour Strips', color: true, defColor: '#2b2d42', colorLabel: 'Low', color2: true, defColor2: '#ef476f', color2Label: 'High', params: [
      { key: 'levels', label: 'Strips', min: 2, max: 12, step: 1, def: 5 },
      { key: 'mix', label: 'Strength', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'alternate', label: 'Weak strips', min: 0, max: 1, step: 0.02, def: 0.4 },
      { key: 'offset', label: 'Band offset', min: -0.5, max: 0.5, step: 0.02, def: 0 },
    ] },
    { type: 'innerpinch', label: 'Inner Pinch', params: [
      { key: 'amount', label: 'Amount', min: -1, max: 1, step: 0.02, def: 0.5 },
      { key: 'radius', label: 'Size', min: 10, max: 150, step: 5, def: 60, unit: '%' },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'crosshatch', label: 'Crosshatch', color: true, defColor: '#101014', colorLabel: 'Ink', params: [
      { key: 'spacing', label: 'Spacing', min: 3, max: 30, step: 1, def: 7, unit: 'px' },
      { key: 'density', label: 'Ink density', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'weight', label: 'Stroke weight', min: 1, max: 5, step: 1, def: 1, unit: 'px' },
      { key: 'angle', label: 'Angle', min: 0, max: 90, step: 1, def: 0, unit: '°' },
    ] },
    // ---- batch 19: TEXT effects (folded into the text string/spacing via TEXT_FX, text layers only) ----
    { type: 'counter', label: 'Count Up/Down', params: [{ key: 'progress', label: 'Progress', min: 0, max: 1, step: 0.01, def: 0.5 }, { key: 'from', label: 'From', min: 0, max: 100000, step: 1, def: 0 }, { key: 'to', label: 'To', min: 0, max: 100000, step: 1, def: 100 }, { key: 'decimals', label: 'Decimals', min: 0, max: 4, step: 1, def: 0 }] },
    { type: 'textprogress', label: 'Text Progress', params: [
      { key: 'progress', label: 'Progress', min: 0, max: 1, step: 0.01, def: 0.5 },
      { key: 'unit', label: 'Reveal by', def: 0, options: [[0, 'Letter'], [1, 'Word'], [2, 'Line']] },
      { key: 'dir', label: 'From', def: 0, options: [[0, 'Start'], [1, 'End'], [2, 'Middle']] },
      { key: 'cursor', label: 'Caret', def: 0, options: [[0, 'None'], [1, '/'], [2, '_'], [3, '\u258c']] },
    ] },
    { type: 'textrandomizer', label: 'Text Randomizer', params: [{ key: 'progress', label: 'Progress', min: 0, max: 1, step: 0.01, def: 0.5 }, { key: 'speed', label: 'Speed', min: 0, max: 30, step: 1, def: 12, unit: 'Hz' }] },
    /* WORD SPACING AND LINE HEIGHT were named as "still open from that same request" in the oldest
       entry in REQUESTS.md and then left, because they are a LAYOUT change rather than a slider and I
       did not want to bolt them on badly. They are here now.
       ⚠️ BOTH DEFAULT TO A NO-OP — word 0 px, line x1 — so every Text Spacing already sitting in one of
       his projects renders exactly as it did. A new control whose default changes existing work is the
       kind of "fix" that reads as a bug. */
    { type: 'textspacing', label: 'Text Spacing', params: [
      { key: 'spacing', label: 'Letter spacing', min: -20, max: 120, step: 1, def: 24, unit: 'px' },
      { key: 'word', label: 'Word spacing', min: -40, max: 200, step: 1, def: 0, unit: 'px' },
      { key: 'line', label: 'Line height', min: 0.25, max: 4, step: 0.05, def: 1, unit: '\u00d7' },
      { key: 'mode', label: 'Applies', def: 0, options: [[0, 'Replaces'], [1, 'Adds to layer']] },
    ] },
    { type: 'texttransform', label: 'Text Transform', param: 'mode', def: 0, options: [[0, 'UPPERCASE'], [1, 'lowercase'], [2, 'Capitalize Words'], [3, 'Sentence case']] },
    { type: 'timecode', label: 'Timecode', params: [
      { key: 'mode', label: 'Format', def: 0, options: [[0, 'MM:SS:FF'], [1, 'HH:MM:SS'], [2, 'SS:FF'], [3, 'Seconds']] },
      { key: 'offset', label: 'Start at', min: 0, max: 3600, step: 1, def: 0, unit: 's' },
      { key: 'dir', label: 'Counts', def: 0, options: [[0, 'Up'], [1, 'Down']] },
      { key: 'source', label: 'Reads', def: 0, options: [[0, 'Clip time'], [1, 'Timeline time']] },
    ] },
    // ---- batch 20: cinematic grades + framing ----
    { type: 'bleachbypass', label: 'Bleach Bypass', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.7 },
      { key: 'desat', label: 'Colour loss', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { key: 'contrast', label: 'Harshness', min: 0, max: 200, step: 5, def: 100, unit: '%' },
    ] },
    { type: 'tealorange', label: 'Teal & Orange', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'pivot', label: 'Split point', min: 5, max: 95, step: 1, def: 50, unit: '%' },
      { key: 'spread', label: 'Crossover', min: 10, max: 200, step: 5, def: 100, unit: '%' },
    ] },
    { type: 'crossprocess', label: 'Cross Process', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'lift', label: 'Colour cast', min: 0, max: 300, step: 5, def: 100, unit: '%' },
      { key: 'gain', label: 'Curve', min: 0, max: 300, step: 5, def: 100, unit: '%' },
    ] },
    { type: 'lightleak', label: 'Light Leak', color: true, defColor: '#ff7a3c', colorLabel: 'Leak', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'x', label: 'Source X', min: 0, max: 100, step: 1, def: 85, unit: '%' },
      { key: 'y', label: 'Source Y', min: 0, max: 100, step: 1, def: 12, unit: '%' },
      { key: 'size', label: 'Spread', min: 10, max: 400, step: 5, def: 100, unit: '%' },
    ] },
    /* Letterbox. BARS ARE MEASURED AGAINST — the one param that had to change meaning when these two
     * effects were confined to the layer they are attached to (see PIXEL_FX.letterbox / fxBounds).
     * `size` has always been "% of H"; H moved from the FRAME to the LAYER, so on anything smaller
     * than full-frame the same slider now draws thinner bars. `legacy: 1` is therefore not a taste
     * call, it is the setting under which an instance saved before that change keeps the bar
     * THICKNESS it had. It cannot keep the old picture exactly — the old picture painted bars across
     * the whole frame and erased the layers underneath (measured: a 40x40 speck at size 14 left only
     * 71.1% of a full-frame layer below alive), which is the bug being fixed. What legacy preserves
     * is the measurement; the paint stays inside the layer in both modes.
     * On a full-frame layer the two are the same number, so every existing instance on the common
     * case is byte-identical either way — verified across size 0/14/30/45 at render scale 1/0.35/2. */
    { type: 'letterbox', label: 'Letterbox', params: [
      { key: 'size', label: 'Size', min: 0, max: 45, step: 1, def: 14, unit: '%' },
      { key: 'metric', label: 'Bars sized to', options: [[0, 'Layer'], [1, 'Frame']], def: 0, legacy: 1 },
    ] },
    { type: 'border', label: 'Border Frame', color: true, defColor: '#ffffff', colorLabel: 'Border', params: [
      { key: 'width', label: 'Width', min: 1, max: 60, step: 1, def: 10, unit: 'px' },
      { key: 'inset', label: 'Inset', min: 0, max: 200, step: 1, def: 0, unit: 'px' },
      { key: 'radius', label: 'Corner radius', min: 0, max: 200, step: 1, def: 0, unit: 'px' },
      { key: 'opacity', label: 'Strength', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ] },
    // ---- batch 21 ----
    { type: 'faded', label: 'Faded Film', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'lift', label: 'Milky blacks', min: 0, max: 100, step: 1, def: 26 },
      { key: 'desat', label: 'Colour loss', min: 0, max: 100, step: 1, def: 15, unit: '%' },
      { key: 'tone', label: 'Warm / cool', min: -200, max: 200, step: 5, def: 100, unit: '%' },
    ] },
    { type: 'nightvision', label: 'Night Vision', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.85 },
      { key: 'color', label: 'Scope', def: 0, options: [[0, 'Green'], [1, 'Amber'], [2, 'White hot'], [3, 'Blue']] },
      { key: 'noise', label: 'Sensor grain', min: 0, max: 150, step: 5, def: 60 },
      { key: 'gain', label: 'Intensifier', min: 0.5, max: 3, step: 0.05, def: 1.3, unit: '×' },
    ] },
    { type: 'sketch', label: 'Pencil Sketch', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.85 },
      { key: 'darkness', label: 'Stroke darkness', min: 100, max: 1200, step: 10, def: 510 },
      { key: 'threshold', label: 'Clear smooth areas', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'tooth', label: 'Paper tooth', min: 0, max: 100, step: 1, def: 0, unit: '%' },
    ] },
    // ---- batch 22: 3D (textured-mesh renderer via CANVAS_FX — [another app]'s 3D category) ----
    // Shared params: rotx/roty/rotz spin the solid (keyframe them to animate), size scales it
    // relative to the layer's rendered bounds, shading = strength of the fixed key light.
    { type: 'cube3d', label: 'Cube', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 35, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 70, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'box3d', label: 'Box', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 35, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'depth', label: 'Depth', min: 10, max: 200, step: 1, def: 60, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 80, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'cylinder3d', label: 'Cylinder', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 20, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 75, unit: '°' }, { key: 'length', label: 'Length', min: 20, max: 250, step: 1, def: 150, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 70, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'sphere3d', label: 'Spherize', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 15, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.55 }] },
    { type: 'ellipsoid3d', label: 'Ellipsoid', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.55 }] },
    { type: 'torus3d', label: 'Torus', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 55, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 10, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'thickness', label: 'Thickness', min: 8, max: 45, step: 1, def: 30, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'ring3d', label: 'Ring', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 60, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 8, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'hole', label: 'Hole', min: 20, max: 90, step: 1, def: 62, unit: '%' }, { key: 'depth', label: 'Depth', min: 5, max: 100, step: 1, def: 35, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'pyramid3d', label: 'Pyramid', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 20, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 30, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.65 }] },
    { type: 'octahedron3d', label: 'Octahedron', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 20, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 30, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.65 }] },
    { type: 'hexprism3d', label: 'Hexagonal Prism', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 35, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'depth', label: 'Depth', min: 10, max: 200, step: 1, def: 55, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 80, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'starprism3d', label: 'Star Prism', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 30, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'points', label: 'Points', min: 4, max: 10, step: 1, def: 5 }, { key: 'depth', label: 'Depth', min: 10, max: 150, step: 1, def: 40, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'starpoly3d', label: 'Star Polyhedron', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 20, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 30, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'spike', label: 'Spike Length', min: 0.2, max: 2.5, step: 0.05, def: 1.1 }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 70, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.65 }] },
    { type: 'heart3d', label: 'Heart', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 15, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 30, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'depth', label: 'Depth', min: 10, max: 150, step: 1, def: 45, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 85, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'hollowbox3d', label: 'Hollow Box', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 35, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'wall', label: 'Wall', min: 8, max: 45, step: 1, def: 22, unit: '%' }, { key: 'depth', label: 'Depth', min: 10, max: 200, step: 1, def: 70, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 80, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'axiscross3d', label: 'Three-axis Cross', params: [{ key: 'rotx', label: 'Rotate X', min: 0, max: 360, step: 1, def: 25, unit: '°' }, { key: 'roty', label: 'Rotate Y', min: 0, max: 360, step: 1, def: 35, unit: '°' }, { key: 'rotz', label: 'Rotate Z', min: 0, max: 360, step: 1, def: 0, unit: '°' }, { key: 'arm', label: 'Arm Width', min: 15, max: 60, step: 1, def: 34, unit: '%' }, { key: 'size', label: 'Size', min: 10, max: 200, step: 1, def: 80, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.6 }] },
    { type: 'pagecurl', label: 'Page Curl', params: [{ key: 'amount', label: 'Curl', min: 0, max: 1, step: 0.01, def: 0.45 }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 45, unit: '°' }, { key: 'radius', label: 'Radius', min: 5, max: 60, step: 1, def: 20, unit: '%' }, { key: 'shading', label: 'Shading', min: 0, max: 1, step: 0.02, def: 0.5 }] },
    { type: 'fliplayer', label: 'Flip Layer', params: [
      { key: 'mode', label: 'Flips', def: 0, options: [[0, 'Horizontal'], [1, 'Vertical'], [2, 'Both']] },
      { key: 'keep', label: 'Keep original', def: 0, options: [[0, 'Off'], [1, 'On']] },
      { key: 'pivotx', label: 'Hinge X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'pivoty', label: 'Hinge Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'rasterextrude', label: 'Raster Extrude', params: [{ key: 'depth', label: 'Depth', min: 0, max: 100, step: 1, def: 40, unit: 'px' }, { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1, def: 225, unit: '°' }, { key: 'darken', label: 'Side Darken', min: 0, max: 1, step: 0.02, def: 0.55 }] },
    // ---- batch 23: Move / Transform (whole-layer motion about its rendered bounds) ----
    { type: 'wiggle', label: 'Wiggle', params: [{ key: 'amount', label: 'Amount', min: 0, max: 2400, step: 1, def: 40, unit: 'px' }, { key: 'speed', label: 'Speed', min: 0.1, max: 20, step: 0.1, def: 2, unit: 'Hz' }] },
    // Shake is a headline tool for beat-drop edits, so it runs HOT: violent ranges, a zoom punch, a
    // hardness blend (smooth noise → stepped jitter), axis lock for slam shakes, and a velocity smear so
    // big displacements read as motion instead of teleporting. NOTE the render fn's fparam fallbacks stay
    // at the OLD values (20/12/4 + zeros) — an existing project's instance renders byte-identical; only
    // these schema defaults (what a fresh add gets) are spicy.
    { type: 'shake', label: 'Shake', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 2400, step: 1, def: 120, unit: 'px' },
      { key: 'speed', label: 'Speed', min: 1, max: 40, step: 0.5, def: 14, unit: 'Hz' },
      { key: 'twist', label: 'Twist', min: 0, max: 180, step: 0.5, def: 10, unit: '°' },
      { key: 'zoom', label: 'Zoom punch', min: 0, max: 60, step: 0.5, def: 12, unit: '%' },
      { key: 'jitter', label: 'Hardness', min: 0, max: 1, step: 0.02, def: 0.65 },
      { key: 'smear', label: 'Smear', min: 0, max: 1, step: 0.02, def: 0.3 },
      { key: 'direction', label: 'Direction', options: ['Omni', 'Horizontal', 'Vertical'], def: 0 },
    ] },
    { type: 'swing', label: 'Swing', params: [{ key: 'angle', label: 'Angle', min: 0, max: 180, step: 1, def: 15, unit: '°' }, { key: 'speed', label: 'Speed', min: 0.1, max: 8, step: 0.1, def: 1, unit: 'Hz' }] },
    { type: 'spin', label: 'Spin', params: [
      { key: 'speed', label: 'Speed', min: -720, max: 720, step: 5, def: 90, unit: '°/s' },
      { key: 'offset', label: 'Start angle', min: -360, max: 360, step: 5, def: 0, unit: '°' },
      { key: 'pivotx', label: 'Pivot X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'pivoty', label: 'Pivot Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'pulse', label: 'Pulse', params: [{ key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.2 }, { key: 'speed', label: 'Speed', min: 0.1, max: 8, step: 0.1, def: 1.5, unit: 'Hz' }] },
    { type: 'drift', label: 'Drift', params: [{ key: 'x', label: 'Speed X', min: -1200, max: 1200, step: 5, def: 120, unit: 'px/s' }, { key: 'y', label: 'Speed Y', min: -1200, max: 1200, step: 5, def: 0, unit: 'px/s' }] },
    { type: 'orbit', label: 'Orbit', params: [{ key: 'radius', label: 'Radius', min: 0, max: 1200, step: 5, def: 80, unit: 'px' }, { key: 'speed', label: 'Speed', min: -4, max: 4, step: 0.1, def: 0.5, unit: 'rev/s' }] },
    // ---- batch 24: Squeeze ([another app] featured distort) + Tiles (repeat with gaps) ----
    { type: 'squeeze', label: 'Squeeze', params: [
      { key: 'amount', label: 'Amount', min: -1, max: 1, step: 0.02, def: 0.5 },
      { key: 'axis', label: 'Pinches', def: 0, options: [[0, 'Horizontally'], [1, 'Vertically']] },
      { key: 'position', label: 'Waist at', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    { type: 'tiles', label: 'Tiles', params: [
      // legacy = what an instance saved BEFORE this param existed still renders as, so the panel
      // highlights the button that is actually drawing rather than the new default.
      { key: 'mode', label: 'Layout', options: ['Extend', 'Grid'], def: 0, legacy: 1 },   // Extend = clip stays put, copies fill outward; Grid = classic n×n shrink
      { key: 'count', label: 'Tiles', min: 1, max: 8, step: 1, def: 3 },
      { key: 'gap', label: 'Gap', min: 0, max: 40, step: 1, def: 0, unit: '%' },
      { key: 'mirror', label: 'Mirror', options: ['Off', 'On'], def: 1, legacy: 0 },      // mirrored copies join seamlessly — "the clip keeps going"
      // What gets repeated. "On screen" is the original behaviour: it tiles whatever alpha survives
      // inside the frame, so a clip dragged half off the edge repeats a sliver. "Whole clip" renders
      // the layer past the frame first and repeats all of it.
      { key: 'source', label: 'Repeat', options: ['On screen', 'Whole clip'], def: 1, legacy: 0 },
    ] },
    // ---- batch 25: content-aware motion blur — blurs what MOVES INSIDE the clip (frame-to-frame),
    // not how the clip is transformed. Four styles like other editors: optical-flow Pixel Motion
    // ([another app]/[another app] Pixel Motion Blur), Directional Smear, Echo Trails (long-exposure), Frame Blend.
    { type: 'motionflow', label: 'Motion Blur (Footage)', desc: 'Blurs whatever MOVES on screen — including movement an effect makes, like Orbit or Spin, which Motion Blur (Object) cannot see. It reads the picture frame to frame, so very fast movement outruns it. Moving, scaling or rotating the clip itself never smears it — for that, use Motion Blur (Object).',
      params: [
      /* ⚠️ DEFAULT IS SMEAR (1), NOT PIXEL (0) — queue 577's neighbour, queue 578 clause 1. Ezra:
         *"don't default it to the pixelated blur, it looks awful."* Pixel Motion is an optical-flow
         estimate; where the estimate is poor it tears the picture into blocks, which is the "pixelated"
         he is describing. Smear is a directional blur along the global motion vector — it degrades to a
         soft streak rather than to blocks, so it is the safe thing to meet first. Echo and Blend are
         stylistic (a trail, and frame smoothing), not general-purpose defaults.
         ⚠️ **`legacy: 0` IS WHAT KEEPS HIS EXISTING CLIPS UNCHANGED, and it is the whole risk here.**
         `def` applies when a NEW instance is made; `legacy` is what an ABSENT key reads as. Every
         motionflow he has already placed was saved without a `style` key, so without this they would all
         silently re-render as Smear the next time he opened those projects. The renderer agrees
         independently — `fparam(p, 'style', 0, t)` falls back to 0 — so both paths say Pixel for old
         work and Smear for new. */
      { key: 'style', label: 'Style', options: [[0, 'Pixel'], [1, 'Smear'], [2, 'Echo'], [3, 'Blend']], def: 1, legacy: 0 },
      { key: 'amount', label: 'Shutter', min: 0, max: 2, step: 0.05, def: 1 },
      { key: 'samples', label: 'Quality', min: 4, max: 24, step: 1, def: 10 },
      { key: 'threshold', label: 'Threshold', min: 0, max: 0.4, step: 0.01, def: 0.05 },
      { key: 'softness', label: 'Softness', min: 0, max: 1, step: 0.05, def: 0.5 },
    ] },
    /* Motion Blur (Object) — the same pass that was `layer.motionBlur`, now an ordinary stack entry so it
       can be reordered, keyframed, swiped away and put inside a Filter like everything else (queue 335).
       Shutter stays 0..1 (a fraction of a frame) to match what the renderer has always clamped to; film
       talks in degrees and that swap is one multiplication whenever Ezra wants it. */
    { type: 'objectblur', label: 'Motion Blur (Object)', desc: 'Smears the layer along its OWN movement — position, scale or rotation. It cannot see movement inside the picture; for that use Motion Blur (Footage). It does nothing on a layer that is not moving.',
      params: [
      /* CEILING RAISED AGAIN, 4 → 12 (queue 540). Ezra: *"Motion blur still needs the ability to crank up
         the effectiveness a lot"* — "still", i.e. after queue 379 took it from 1 to 4.
         MEASURED BEFORE TOUCHING IT, which is what the entry asked for: a 60px bar crossing 500px/s, the
         smeared width at t=0.5 went 48px unblurred → 52 (shutter 0.5) → 57 (1) → 66 (2) → **106 (4)**.
         It grows LINEARLY and does not plateau, so the ceiling was the slider and not the algorithm —
         raising it gives him more rather than a slider that lies.
         SAMPLES 32 → 48 in step, and that pairing is the point: the smear is `samples` copies spread
         across the shutter window, so a longer window at the same sample count is a ghost train rather
         than a blur. At shutter 12 the bar travels ~200px, and 48 samples put a copy every ~4px.
         ⚠️ COST, stated rather than shipped quietly (the entry's warning, and the oldest item on the list
         is about lag): each sample is ONE extra render of the layer. Defaults are untouched at 0.5 and 8,
         so nothing already made costs a penny more — you only pay when you crank it. */
      { key: 'shutter', label: 'Shutter', min: 0, max: 12, step: 0.05, def: 0.5 },
      { key: 'samples', label: 'Samples', min: 2, max: 48, step: 1, def: 8 },
    ] },
    // ---- batch 26 ([another app] parity fill-ins: glow / selective colour / generative) ----
    { type: 'softglow', label: 'Soft Glow', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'radius', label: 'Radius', min: 10, max: 400, step: 5, def: 100, unit: '%' },
      { key: 'threshold', label: 'Threshold', min: 0, max: 100, step: 1, def: 35, unit: '%' },
    ] },
    { type: 'replacecolor', label: 'Replace Colour', color: true, defColor: '#e03131', colorLabel: 'From', color2: true, defColor2: '#3aa0ff', color2Label: 'To', params: [
      { key: 'tolerance', label: 'Tolerance', min: 0.02, max: 1, step: 0.02, def: 0.25 },
      { key: 'mode', label: 'Replaces', def: 0, options: [[0, 'Hue only'], [1, 'Hue + saturation'], [2, 'Full colour']] },
      { key: 'softness', label: 'Match width', min: 10, max: 300, step: 5, def: 100, unit: '%' },
    ] },
    { type: 'spotcolor', label: 'Spot Colour', color: true, defColor: '#e03131', colorLabel: 'Keep', params: [
      { key: 'tolerance', label: 'Hue range', min: 0.02, max: 1, step: 0.02, def: 0.2 },
      { key: 'desat', label: 'Drain the rest', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      { key: 'boost', label: 'Boost the kept', min: 0, max: 300, step: 5, def: 100, unit: '%' },
      { key: 'invert', label: 'Acts on', def: 0, options: [[0, 'Everything else'], [1, 'The chosen hue']] },
    ] },
    { type: 'fourcolor', label: 'Four-Colour Gradient', color: true, defColor: '#ff3d7f', colorLabel: 'Top Left', color2: true, defColor2: '#ffb86c', color2Label: 'Top Right', color3: true, defColor3: '#29d9bb', color3Label: 'Bottom Left', color4: true, defColor4: '#3d7bff', color4Label: 'Bottom Right', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.85 },
      { key: 'blend', label: 'Blend', def: 0, options: [[0, 'Replace'], [1, 'Screen'], [2, 'Multiply'], [3, 'Overlay'], [4, 'Soft light']] },
      { key: 'spread', label: 'Spread', min: 20, max: 300, step: 5, def: 100, unit: '%' },
    ] },
    { type: 'spectralmap', label: 'Spectral Map', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'span', label: 'Spectrum span', min: 0, max: 360, step: 1, def: 260, unit: '\u00b0' },
      { key: 'offset', label: 'Hue offset', min: 0, max: 360, step: 1, def: 0, unit: '\u00b0' },
      { key: 'saturation', label: 'Saturation', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ] },
    { type: 'radialshadow', label: 'Radial Shadow', params: [
      { key: 'reach', label: 'Reach', min: 0, max: 100, step: 1, def: 40 },
      { key: 'x', label: 'Light X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'y', label: 'Light Y', min: 0, max: 100, step: 1, def: 35, unit: '%' },
    ], color: true, defColor: '#000000', colorLabel: 'Shadow' },
    { type: 'voronoi', label: 'Voronoi Cells', params: [
      { key: 'cells', label: 'Cells', min: 4, max: 48, step: 1, def: 16 },
      { key: 'edge', label: 'Edge', min: 0, max: 1, step: 0.02, def: 0.35 },
      /* Queue 350. Default 0.4, not 0 — he asked for it to move, so a cell field you have just added
         should already be alive; 0 is still there for anyone who wants the frozen pattern, and an
         effect saved BEFORE this release carries no motion param at all and renders exactly as it did. */
      { key: 'motion', label: 'Motion', min: 0, max: 1, step: 0.02, def: 0.4 },
      { key: 'speed', label: 'Speed', min: 0, max: 2, step: 0.02, def: 0.5 },
    ] },
    { type: 'tunnel', label: 'Tunnel', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'radius', label: 'Mouth size', min: 5, max: 100, step: 1, def: 30, unit: '%' },
      { key: 'centerx', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'centery', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    // ---- batch 28 (more [another app] Distortion/Warp + Procedural + Color parity) ----
    { type: 'turbulentdisplace', label: 'Turbulent Displace', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 80, step: 1, def: 30, unit: 'px' },
      { key: 'scale', label: 'Detail', min: 10, max: 200, step: 1, def: 60 },
    ] },
    { type: 'stretchseg', label: 'Stretch Segment', params: [
      { key: 'y', label: 'Position', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'height', label: 'Band', min: 2, max: 100, step: 1, def: 25, unit: '%' },
      { key: 'amount', label: 'Stretch', min: 0, max: 0.95, step: 0.02, def: 0.6 },
    ] },
    { type: 'tileshift', label: 'Tile Shift', params: [
      { key: 'size', label: 'Tile', min: 8, max: 400, step: 1, def: 120, unit: 'px' },
      { key: 'amount', label: 'Offset', min: -1, max: 1, step: 0.02, def: 0.5 },
    ] },
    { type: 'tilerotate', label: 'Tile Rotate', params: [
      { key: 'size', label: 'Tile', min: 8, max: 400, step: 1, def: 120, unit: 'px' },
      { key: 'angle', label: 'Angle', min: -180, max: 180, step: 1, def: 45, unit: '°' },
    ] },
    { type: 'palettemap', label: 'Palette Map', params: [
      { key: 'count', label: 'Colours', min: 2, max: 8, step: 1, def: 4 },
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
    ] },
    /* MORE TO TURN (queue 403 clause 2). Ezra: "Lighting bolt effect could use some other variables and
       work". Every default below reproduces the previous look EXACTLY — thickness 1, jitter 1, three
       forks is the old `2 + rnd*3` midpoint, flicker 8/sec was hard-coded, seed 0 — so nothing anyone has
       already made moves. */
    { type: 'lightning', label: 'Lightning', params: [
      { key: 'count', label: 'Bolts', min: 1, max: 8, step: 1, def: 3 },
      { key: 'intensity', label: 'Intensity', min: 0, max: 1, step: 0.02, def: 0.8 },
      { key: 'thickness', label: 'Thickness', min: 0.2, max: 4, step: 0.05, def: 1 },
      { key: 'jitter', label: 'Jaggedness', min: 0, max: 3, step: 0.05, def: 1 },
      { key: 'forks', label: 'Branches', min: 0, max: 8, step: 1, def: 3 },
      { key: 'flicker', label: 'Flicker', min: 0, max: 24, step: 1, def: 8, unit: '/s' },
      { key: 'seed', label: 'Seed', min: 0, max: 999, step: 1, def: 0 },
    ], color: true, defColor: '#96c8ff', colorLabel: 'Colour' },
    // ---- batch 29: Displacement maps — warp this layer by ANOTHER layer's pixels (the "Map layer").
    // `layer: true` gives the effect a source-layer picker; with none chosen it self-displaces by luma.
    { type: 'displacemap', label: 'Displacement Map', layer: true, layerLabel: 'Map layer', params: [
      { key: 'amount', label: 'Amount', min: -200, max: 200, step: 1, def: 40, unit: 'px' },
      { key: 'channel', label: 'Channel', def: 0, options: [[0, 'Red→X, Green→Y'], [1, 'Luminance']] },
    ] },
    { type: 'polardisplace', label: 'Polar Displacement', layer: true, layerLabel: 'Map layer', params: [
      { key: 'radius', label: 'Radius', min: -200, max: 200, step: 1, def: 40, unit: 'px' },
      { key: 'angle', label: 'Twist', min: -180, max: 180, step: 1, def: 30, unit: '°' },
    ] },
    // ---- batch 27: Remove Object — content-aware removal of watermarks/subtitles/logos in a
    // rectangular region (x/y = top-left as % of comp). Patch = ffmpeg-delogo border interpolation;
    // Blur/Mosaic obscure instead of reconstructing. x/y/w/h/feather keyframe; mode is a segment.
    { type: 'touchup', label: 'Remove Object', params: [
      { key: 'x', label: 'X', min: 0, max: 100, step: 0.5, def: 30, unit: '%' },
      { key: 'y', label: 'Y', min: 0, max: 100, step: 0.5, def: 40, unit: '%' },
      { key: 'w', label: 'Width', min: 1, max: 100, step: 0.5, def: 40, unit: '%' },
      { key: 'h', label: 'Height', min: 1, max: 100, step: 0.5, def: 15, unit: '%' },
      { key: 'mode', label: 'Fill', def: 0, options: [[0, 'Patch'], [1, 'Blur'], [2, 'Mosaic']] },
      { key: 'feather', label: 'Feather', min: 0, max: 60, step: 1, def: 12, unit: 'px' },
    ] },
    // ---- Copy Background: this layer shows a live copy of everything rendered BELOW it, clipped to
    // its own shape. Add colour/blur/grade effects on top → they cover the whole scene beneath. A
    // full-screen shape + Copy Background = an adjustment/colour-grade layer you can mask & animate.
    { type: 'copybg', label: 'Copy Background', params: [] },
    // ---- Magnify Background: Copy Background with a lens. Same plate, same footprint, but the
    // copied backdrop is scaled about this layer's own anchor before it is clipped — so a shape
    // over the scene becomes a magnifying glass you can mask, animate and grade.
    // It is a COPY-BACKGROUND SIBLING, not a post-effect: it must never be listed in POSTFX.
    // Registering it there routes drawLayer into applyPostFx, which has no kernel for it, falls
    // through every branch and returns undefined — the layer then draws ZERO pixels and the bare
    // backdrop shows through. That is exactly how the first attempt at this effect shipped "doing
    // nothing" and had to be reverted; tests/tests.js asserts the absence.
    // (A WARP_FX / PIXEL_FX / CANVAS_FX kernel with no POSTFX entry is merely dead code, not a bug:
    // those tables are only read from inside applyPostFx, which POSTFX alone gates. POSTFX is the
    // one list to keep it out of.)
    { type: 'magnifybg', label: 'Magnify Background', params: [
      { key: 'zoom', label: 'Zoom', min: 0.1, max: 8, step: 0.1, def: 2, unit: '×' },   // U+00D7, matching Glitch's "RGB tear" — the catalog's only other multiplier
    ] },
    // ---- Fill Behind: the blurred-backdrop fill every phone video app has. When the layer does NOT
    // cover the whole canvas — a portrait clip in a landscape comp, anything scaled down — the empty
    // area is filled with an enlarged, blurred copy of THIS layer, and the sharp layer draws on top.
    // (Ezra, verbatim: "it adds the blur and fills the space that the layer isn't filling on the
    // canvas.") The old objection — "pixel-effect plates are project-sized so a naive fill paints
    // the whole frame" — was answered here with "painting the whole frame IS the effect", and that
    // answer was WRONG in the only place it mattered. It holds for a comp of one layer, where the
    // frame around the subject really is empty. In a comp of four it is every layer below, and the
    // full-frame plate wiped all of them — Ezra: "adding an effect to this layer for some reason
    // makes the layer behind it invisible." Fixed by ORDER, not by clipping: the fill goes
    // down as a backdrop under the whole stack (fillBehindPass) and the subject draws at its own z.
    // The empty frame still gets filled; the layers below fill themselves in.
    // A COPY-BACKGROUND SIBLING, not a post-effect: never list it in POSTFX. See the note above for
    // what that mis-registration does (drawLayer returns inside applyPostFx and the layer draws zero
    // pixels). paintFillBehind is dispatched from fillBehindPass, before the stack draws.
    // Defaults are meant to look right untouched: a heavy blur, a slight over-zoom so the copy reads
    // as a wash rather than a recognisable second picture, and a dim so the subject stays the subject.
    { type: 'fillbehind', label: 'Fill Behind', params: [
      { key: 'blur', label: 'Blur', min: 0, max: 200, step: 1, def: 60, unit: 'px' },
      { key: 'zoom', label: 'Zoom', min: 1, max: 3, step: 0.05, def: 1.15, unit: '×' },
      { key: 'dim', label: 'Dim', min: 0, max: 100, step: 1, def: 22, unit: '%' },
    ] },
    // ---- batch 30: Particles — deterministic generative emitter (Procedural) ----
    { type: 'particles', label: 'Particles', params: [
      { key: 'rate', label: 'Rate', min: 1, max: 200, step: 1, def: 40, unit: '/s' },
      { key: 'lifetime', label: 'Lifetime', min: 0.2, max: 8, step: 0.1, def: 2, unit: 's' },
      { key: 'direction', label: 'Direction', min: 0, max: 360, step: 1, def: 270, unit: '°' },
      { key: 'spread', label: 'Spread', min: 0, max: 360, step: 1, def: 40, unit: '°' },
      { key: 'speed', label: 'Speed', min: 0, max: 1500, step: 5, def: 320, unit: 'px/s' },
      { key: 'gravity', label: 'Gravity', min: -2000, max: 2000, step: 10, def: 400, unit: 'px/s²' },
      { key: 'sizeStart', label: 'Size Start', min: 0, max: 200, step: 1, def: 14, unit: 'px' },
      { key: 'sizeEnd', label: 'Size End', min: 0, max: 200, step: 1, def: 4, unit: 'px' },
      { key: 'opacityStart', label: 'Opacity Start', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'opacityEnd', label: 'Opacity End', min: 0, max: 1, step: 0.02, def: 0 },
      { key: 'spin', label: 'Spin', min: -720, max: 720, step: 5, def: 0, unit: '°/s' },
      { key: 'shape', label: 'Shape', options: [[0, 'Circle'], [1, 'Square'], [2, 'Triangle'], [3, 'Star'], [4, 'Streak']], def: 0 },
      { key: 'blend', label: 'Blend', options: [[0, 'Normal'], [1, 'Add']], def: 0 },
    ], color: true, defColor: '#ffd23f', colorLabel: 'Start', color2: true, defColor2: '#ff5e5e', color2Label: 'End' },
    // ---- batch 31: the two grading gaps ----
    // Levels — set a real black and white point, per channel. Everything else in Colouring
    // pushes the image around; this is the one that says where 0 and 255 actually are.
    { type: 'levels', label: 'Levels', desc: 'Sets where black and white actually fall. Pull the input points in to fill the range, or push the output points in to fade it.', params: [
      { key: 'channel', label: 'Channel', options: [[0, 'RGB'], [1, 'Red'], [2, 'Green'], [3, 'Blue']], def: 0 },
      { key: 'inblack', label: 'Input black', min: 0, max: 254, step: 1, def: 14 },
      { key: 'inwhite', label: 'Input white', min: 1, max: 255, step: 1, def: 236 },
      { key: 'gamma', label: 'Gamma', min: 0.1, max: 4, step: 0.02, def: 1 },
      { key: 'outblack', label: 'Output black', min: 0, max: 255, step: 1, def: 0 },
      { key: 'outwhite', label: 'Output white', min: 0, max: 255, step: 1, def: 255 },
    ] },
    // Halation — the warm bleed real film gets around clipped highlights, because light scatters off
    // the back of the base and re-exposes the emulsion. Two radii is the whole trick: a tight core
    // that hugs the highlight and a wide wash. Glow / Light Glow have one radius and can't do it.
    { type: 'halation', label: 'Halation', desc: 'The warm red bleed film gets around blown highlights — a tight core plus a wide wash, which is what reads as film rather than video.', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 2, step: 0.02, def: 1.1 },
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.02, def: 0.68 },
      { key: 'tightness', label: 'Core', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'spread', label: 'Spread', min: 0.5, max: 20, step: 0.5, def: 5, unit: '%' },
      { key: 'knee', label: 'Falloff', min: 1, max: 6, step: 0.1, def: 2.4 },
    ], color: true, defColor: '#ff3a14', colorLabel: 'Halo' },
    // ---- batch 32: two time/impact effects ----
    // Frame Stutter — hold each frame for 1/rate of a second. Stop-motion, anime step, or a strobe
    // punched on the beat. Rate is keyframable, so 24 → 6 → 24 is two keyframes.
    { type: 'framestutter', label: 'Frame Stutter', desc: 'Holds each frame instead of playing every one — the choppy stop-motion or anime step. Strobe blanks the gaps; Trail leaves a ghost of the frame before.', params: [
      { key: 'rate', label: 'Frame rate', min: 1, max: 30, step: 0.5, def: 8, unit: 'fps' },
      { key: 'mode', label: 'Mode', options: [[0, 'Hold'], [1, 'Strobe'], [2, 'Hold + Trail']], def: 0 },
      { key: 'blend', label: 'Blend live', min: 0, max: 1, step: 0.02, def: 0 },
      { key: 'duty', label: 'Strobe on-time', min: 0.05, max: 1, step: 0.01, def: 0.5, overriddenBy: 'mode', liveWhen: 1 },
    ] },
    // Shockwave — ONE expanding pressure ring that travels out and leaves frame. Keyframe Radius and
    // that is the whole move. Not Circular Ripple, which is an infinite centre-locked standing sine.
    { type: 'shockwave', label: 'Shockwave', desc: 'A single pressure ring that expands out of a point and leaves the frame. Keyframe the Radius — that is the whole move.', params: [
      { key: 'radius', label: 'Radius', min: 0, max: 150, step: 1, def: 40, unit: '%' },
      { key: 'width', label: 'Band', min: 1, max: 60, step: 1, def: 12, unit: '%' },
      { key: 'strength', label: 'Strength', min: 0, max: 120, step: 1, def: 40, unit: 'px' },
      { key: 'rim', label: 'Rim light', min: 0, max: 1, step: 0.02, def: 0.4 },
      { key: 'chroma', label: 'Chroma split', min: 0, max: 1, step: 0.02, def: 0.35 },
      { key: 'x', label: 'Centre X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'y', label: 'Centre Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ] },
    // ---- batch 33: manga impact lines + the HSL panel ----
    // Speed Lines — tapered ink strokes driving in from the edge toward a clear disc around the
    // subject. Radial Rays is a per-pixel cosine wash; this is drawn geometry, and the TAPER is
    // what makes it read as ink rather than as light.
    { type: 'speedlines', label: 'Speed Lines', desc: 'Tapered manga impact lines driving in from the frame edge, with a clear disc left around your subject.', params: [
      { key: 'count', label: 'Lines', min: 4, max: 200, step: 1, def: 64 },
      { key: 'inner', label: 'Clear zone', min: 0, max: 80, step: 1, def: 26, unit: '%' },
      { key: 'length', label: 'Length', min: 5, max: 100, step: 1, def: 55, unit: '%' },
      { key: 'width', label: 'Weight', min: 1, max: 60, step: 1, def: 12, unit: 'px' },
      { key: 'jitter', label: 'Scatter', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'spin', label: 'Spin', min: -360, max: 360, step: 5, def: 0, unit: '°/s' },
      { key: 'x', label: 'Focus X', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'y', label: 'Focus Y', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { key: 'blend', label: 'Blend', options: [[0, 'Normal'], [1, 'Add']], def: 0 },
    ], color: true, defColor: '#0d0d12', colorLabel: 'Ink' },
    // HSL Bands — push one colour band's hue, saturation and luminance. The saturation gate is the
    // whole trick: weighting by the pixel's own saturation is what leaves skin and neutrals alone
    // while a plain hue window would wreck them.
    { type: 'hslbands', label: 'HSL Bands', desc: 'Retunes one colour band — its hue, saturation and brightness — and leaves the rest of the picture alone. Pick a band, or set your own centre and width.', params: [
      { key: 'band', label: 'Band', options: [[0, 'Red'], [1, 'Orange'], [2, 'Yellow'], [3, 'Green'], [4, 'Aqua'], [5, 'Blue'], [6, 'Purple'], [7, 'Magenta'], [8, 'Custom']], def: 5 },
      { key: 'hue', label: 'Hue', min: -180, max: 180, step: 1, def: 45, unit: '°' },
      { key: 'sat', label: 'Saturation', min: -100, max: 100, step: 1, def: 40, unit: '%' },
      { key: 'lum', label: 'Brightness', min: -100, max: 100, step: 1, def: 0, unit: '%' },
      { key: 'range', label: 'Range', min: 0.2, max: 3, step: 0.05, def: 1 },
      { key: 'centre', label: 'Custom centre', min: 0, max: 359, step: 1, def: 200, unit: '°', overriddenBy: 'band', liveWhen: 8 },
      { key: 'width', label: 'Custom width', min: 5, max: 120, step: 1, def: 30, unit: '°', overriddenBy: 'band', liveWhen: 8 },
    ] },
    // ---- batch 34: the scan bar + a key that survives bad lighting ----
    // Time Warp Scan — a bar crosses the frame and everything it has passed stays frozen at the
    // instant it was crossed. Reveal is the same bar the other way round: the frame is held still
    // and the bar wipes the present in.
    { type: 'timewarp', label: 'Time Warp Scan', desc: 'A bar sweeps across and everything behind it freezes at the moment it was crossed. Reveal flips it: the frame is held and the bar wipes the live picture in.', params: [
      { key: 'duration', label: 'Sweep time', min: 0.2, max: 20, step: 0.1, def: 2.5, unit: 's' },
      { key: 'direction', label: 'Direction', options: [[0, 'Down'], [1, 'Up'], [2, 'Right'], [3, 'Left']], def: 0 },
      { key: 'mode', label: 'Mode', options: [[0, 'Freeze'], [1, 'Reveal']], def: 0 },
      { key: 'barwidth', label: 'Bar width', min: 0, max: 60, step: 1, def: 5, unit: 'px' },
      { key: 'glow', label: 'Bar glow', min: 0, max: 1, step: 0.02, def: 0.6 },
      { key: 'loop', label: 'Repeat', options: [[0, 'Once'], [1, 'Loop']], def: 0 },
    ], color: true, defColor: '#eaf4ff', colorLabel: 'Bar' },
    // Chroma Key Pro — keys on CHROMA ONLY, discarding brightness, which is why a shadowed corner
    // of the screen keys the same as a hotspot. The shipped Chroma Key measures distance in RGB, so
    // it cannot. Also despills and works on any layer, not just media.
    { type: 'chromakeypro', label: 'Chroma Key Pro', desc: 'A green screen key that survives uneven lighting: it measures colour only and ignores brightness, so a shadowed corner keys like a lit one. Despill removes the green rim.', params: [
      { key: 'tolerance', label: 'Tolerance', min: 0.02, max: 1, step: 0.02, def: 0.3 },
      { key: 'softness', label: 'Edge softness', min: 0, max: 1, step: 0.02, def: 0.28 },
      { key: 'despill', label: 'Despill', min: 0, max: 1, step: 0.02, def: 0.7 },
      { key: 'edgedesat', label: 'Edge desaturate', min: 0, max: 1, step: 0.02, def: 0.35 },
      { key: 'view', label: 'View', options: [[0, 'Result'], [1, 'Matte']], def: 0 },
    ], color: true, defColor: '#00c23c', colorLabel: 'Key colour' },
    // ---- batch 35: Light Wrap — the shot that makes a key look composited rather than pasted ----
    // Every glow here blooms the layer's OWN pixels. This one reads the layers underneath and wraps
    // their light around the subject's edge, which is what a real camera does and what the eye is
    // checking for when a composite looks wrong.
    { type: 'lightwrap', label: 'Light Wrap', desc: 'Wraps the light from the layers underneath around this layer’s edge, so a keyed subject sits IN the shot instead of on top of it.', params: [
      { key: 'intensity', label: 'Intensity', min: 0, max: 2, step: 0.02, def: 0.9 },
      { key: 'reach', label: 'Reach', min: 1, max: 80, step: 1, def: 18, unit: 'px' },
      { key: 'radius', label: 'Softness', min: 0, max: 80, step: 1, def: 20, unit: 'px' },
      { key: 'mode', label: 'Blend', options: [[0, 'Screen'], [1, 'Add']], def: 0 },
    ] },
    // ---- batch 36: the disintegrate transition + real tape damage ----
    // Dispersion — the layer tears apart along a noise front and blows away, with embers at the
    // leading edge. Dissolve and Block Dissolve are alpha-only: they punch holes and the content
    // never MOVES, which is why neither of them reads as disintegration.
    { type: 'dispersion', label: 'Dispersion', desc: 'The layer tears apart along a noise front and blows away, glowing at the leading edge. Keyframe Progress 0 → 1 and that is the whole transition.', params: [
      { key: 'progress', label: 'Progress', min: 0, max: 1, step: 0.01, def: 0.45 },
      { key: 'direction', label: 'Direction', min: 0, max: 360, step: 1, def: 0, unit: '°' },
      { key: 'distance', label: 'Travel', min: 0, max: 400, step: 5, def: 90, unit: 'px' },
      { key: 'scale', label: 'Grain', min: 2, max: 200, step: 1, def: 26, unit: 'px' },
      { key: 'softness', label: 'Edge', min: 0.05, max: 1, step: 0.02, def: 0.35 },
      { key: 'glow', label: 'Embers', min: 0, max: 1, step: 0.02, def: 0.6 },
    ], color: true, defColor: '#ff9a3c', colorLabel: 'Ember' },
    // VHS Tape — actual tape degradation. CRT is a DISPLAY artifact and Glitch is DIGITAL
    // corruption; neither can do the two things that say "tape": colour smearing sideways while the
    // edges stay sharp, and a tracking band rolling through the picture.
    { type: 'vhstape', label: 'VHS Tape', desc: 'Real tape damage: colour smears sideways while edges stay sharp, the picture wobbles line by line, and a tracking band rolls through it.', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 0.7 },
      { key: 'chromableed', label: 'Colour smear', min: 0, max: 90, step: 1, def: 26, unit: 'px' },
      { key: 'halo', label: 'Edge ringing', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'wobble', label: 'Line wobble', min: 0, max: 20, step: 0.5, def: 3, unit: 'px' },
      { key: 'tracking', label: 'Tracking band', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'trackspeed', label: 'Band speed', min: 0, max: 3, step: 0.05, def: 0.4, unit: 'Hz' },
      { key: 'headswitch', label: 'Head switch', min: 0, max: 1, step: 0.02, def: 0.6 },
    ] },
    // ---- batch 37: the last two off the build table ----
    // Compression Crunch — what over-compression actually does: colour degrades into blocks and
    // FLAT areas band, while edges stay razor sharp. Mosaic and Pixelate destroy the luma, which is
    // the exact opposite, and is why neither of them reads as a re-uploaded video.
    { type: 'compresscrunch', label: 'Compression Crunch', desc: 'Convincing over-compression: colour collapses into blocks and flat areas band, while edges stay razor sharp. Fry pushes it into meme territory.', params: [
      { key: 'quality', label: 'Quality', min: 0, max: 1, step: 0.02, def: 0.3 },
      { key: 'blocksize', label: 'Block size', min: 2, max: 40, step: 1, def: 8, unit: 'px' },
      { key: 'chromablock', label: 'Colour block', min: 2, max: 80, step: 1, def: 16, unit: 'px' },
      { key: 'ringing', label: 'Ringing', min: 0, max: 1, step: 0.02, def: 0.5 },
      { key: 'fry', label: 'Fry', min: 0, max: 1, step: 0.02, def: 0.25 },
    ] },
    // Temporal Denoise — averages a frame with the one before it WHERE NOTHING MOVED, so low-light
    // grain melts out of the static parts and a moving subject stays sharp. A plain blur cannot tell
    // the difference and softens everything.
    { type: 'temporaldenoise', label: 'Temporal Denoise', desc: 'Melts grain out of the parts of the shot that are holding still, and leaves anything that moves sharp. For low-light footage.', params: [
      { key: 'strength', label: 'Strength', min: 0, max: 1, step: 0.02, def: 0.85 },
      { key: 'threshold', label: 'Motion threshold', min: 0.01, max: 0.5, step: 0.01, def: 0.12 },
      { key: 'spatial', label: 'Extra smoothing', min: 0, max: 6, step: 0.1, def: 0.6, unit: 'px' },
    ] },
    // ---- batch 38: round 11 opens ----
    // Lens Distortion — a real k1/k2 radial polynomial, which is what a lens actually does. Fisheye
    // and Pinch/Bulge are ad-hoc curves that happen to look bendy; this one can straighten GoPro
    // footage as well as bend a flat shot, and it carries the radial colour fringing that comes with
    // real glass — strongest at the corners, zero at the centre.
    { type: 'lensdistort', label: 'Lens Distortion', desc: 'Real lens geometry — barrel or pincushion by a k1/k2 polynomial, with colour fringing that grows toward the corners the way glass does. Straightens wide-angle footage as well as bends a flat shot.', params: [
      { key: 'k1', label: 'Barrel', min: -0.8, max: 0.8, step: 0.01, def: 0.18 },
      { key: 'k2', label: 'Corner falloff', min: -0.5, max: 0.5, step: 0.01, def: 0 },
      // Bending a rectangle outward pulls in content from beyond the frame, which does not exist —
      // every tool that does this has a resize control for exactly that reason. Default it to just
      // cover the k1 default so the effect does not land looking broken.
      { key: 'zoom', label: 'Zoom', min: 50, max: 200, step: 1, def: 118, unit: '%' },
      { key: 'chroma', label: 'Colour fringing', min: 0, max: 1, step: 0.02, def: 0.3 },
    ] },
    // Pixel Sort — the datamosh look: runs of pixels re-ordered by brightness, which turns a frame
    // into vertical or horizontal smears of sorted colour. Nothing else here re-ORDERS pixels.
    { type: 'pixelsort', label: 'Pixel Sort', desc: 'Re-orders runs of pixels by brightness, smearing the frame into sorted bands. Threshold picks which pixels qualify; Density is how much of the frame joins in.', params: [
      { key: 'density', label: 'Density', min: 0.02, max: 1, step: 0.02, def: 0.35 },
      { key: 'low', label: 'Dark cut', min: 0, max: 1, step: 0.01, def: 0.2 },
      { key: 'high', label: 'Bright cut', min: 0, max: 1, step: 0.01, def: 0.85 },
      { key: 'length', label: 'Max run', min: 8, max: 600, step: 4, def: 160, unit: 'px' },
      { key: 'direction', label: 'Direction', options: [[0, 'Horizontal'], [1, 'Vertical']], def: 0 },
      { key: 'order', label: 'Order', options: [[0, 'Dark → bright'], [1, 'Bright → dark']], def: 0 },
    ] },
    // Luma Matte — cut this layer out with ANOTHER layer's brightness. Alpha mattes already exist as
    // masking groups and the Cutout blend modes; what did not was reading the LUMA of a layer that
    // does not have to sit adjacent in the stack, plus invert, feather and a matte contrast.
    { type: 'lumamatte', label: 'Luma Matte', layer: true, layerLabel: 'Matte layer', desc: 'Cuts this layer out using another layer’s brightness — white keeps, black hides. The matte can be anywhere in the stack, and Black/White point set how hard the cut is.', params: [
      { key: 'channel', label: 'Read', options: [[0, 'Luma'], [1, 'Alpha'], [2, 'Red'], [3, 'Green'], [4, 'Blue']], def: 0 },
      { key: 'invert', label: 'Invert', options: [[0, 'Off'], [1, 'On']], def: 0 },
      { key: 'black', label: 'Black point', min: 0, max: 254, step: 1, def: 10 },
      { key: 'white', label: 'White point', min: 1, max: 255, step: 1, def: 200 },
      { key: 'feather', label: 'Feather', min: 0, max: 40, step: 1, def: 0, unit: 'px' },
    ] },
    // Compound Blur — blur by another layer's brightness. A depth map gives a real rack focus; a
    // gradient gives a tilt-shift along whatever line you draw. Every other blur here applies ONE
    // radius to the whole layer and structurally cannot vary across the frame.
    { type: 'compoundblur', label: 'Compound Blur', layer: true, layerLabel: 'Blur map', desc: 'Blurs this layer by how bright another layer is — white blurs most, black stays sharp. A depth map gives you a real rack focus; a gradient gives a tilt-shift along any line.', params: [
      { key: 'radius', label: 'Max blur', min: 0, max: 120, step: 1, def: 26, unit: 'px' },
      { key: 'levels', label: 'Steps', min: 2, max: 8, step: 1, def: 5 },
      { key: 'invert', label: 'Invert map', options: [[0, 'Off'], [1, 'On']], def: 0 },
    ] },
    // Match Grade — push this layer's colour statistics toward another layer's.
    { type: 'matchgrade', label: 'Match Grade', layer: true, layerLabel: 'Reference layer', desc: 'Pushes this clip\u2019s colour toward another one\u2019s — matches the average tone and the contrast. The quickest way to make two cameras agree; finish by hand with Levels or HSL Bands.', params: [
      { key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.02, def: 1 },
      { key: 'mode', label: 'Match', options: [[0, 'Colour + contrast'], [1, 'Colour only'], [2, 'Contrast only']], def: 0 },
    ] },

    /* ---- the FILTER CONTAINER (queue 113, step 3) ----------------------------------------------
     * Ezra: "I want it to show up in the effects menu and actually be grouped as one thing … basically
     * effects inside effects (filters) and at the top you will have an opacity slider, so you can turn
     * down the effects strength and it will automatically apply it to every effect under that filter."
     *
     * So this is a NORMAL effect that happens to carry other effects on `fx.effects`. Being normal is
     * the whole design: layer.effects stays the flat array it has always been, so the ~20 compositor
     * kernels that peel themselves off the stack by object identity keep working untouched and a
     * project with no filters renders byte-identically.
     *
     * `hidden` keeps it out of the effects BROWSER — you do not add an empty container from the effects
     * grid, you add a filter from its own tab (step 5). It is a real registry entry in every other
     * respect, which is what lets the load path validate its strength like any other param. */
    { type: 'filter', label: 'Filter', hidden: true,
      desc: 'A group of effects that act as one, with a single Strength that fades the whole group in and out.',
      params: [{ key: 'strength', label: 'Strength', min: 0, max: 1, step: 0.01, def: 1 }] },
  ];

  // getImageData + per-pixel keying is the heaviest path, so memoize the result and skip
  // recompute when the source frame and params are unchanged (static images, paused/scrub
  // redraws, repeated renders of one frame). Stats exposed for verification.
  FM._fxStats = { ckCompute: 0, lkCompute: 0 };
  // Bumped whenever a reused offscreen canvas (grade/key/blend) is (re)computed, so srcToken varies for
  // it. Without this, a canvas's object identity is constant while its pixels change every frame, and any
  // memo downstream (e.g. key over a graded video, or grade over a frame-blend) would freeze on frame 1.
  let _gen = 0, _idSeq = 0;
  function srcToken(src) {
    // include a stable per-element id so two distinct videos sharing the same fps/res/start (and thus the
    // same rounded currentTime bucket) can't collide in a single-slot key/grade memo (would return the
    // first video's pixels for the second).
    if (src && src.tagName === 'VIDEO') { if (src._fmId == null) src._fmId = ++_idSeq; return 'v:' + src._fmId + ':' + Math.round((src.currentTime || 0) * 1000); }
    if (src && src._fmGen != null) return 'c:' + src._fmGen;   // reused offscreen canvas → key by its generation
    return src;
  }

  // Key out a color → transparency (green/blue screen). Reuses one offscreen canvas + memo.
  let _ckCanvas = null, _ckLast = null;
  // SOFT is the new one, and it has to be in the cache key below or dragging the slider repaints
  // nothing: this canvas is reused whenever every remembered input matches, and a param the key does
  // not mention is a param the user cannot see the effect of.
  function chromaKey(src, w, h, keyHex, tol, filterStr, soft) {
    const tok = srcToken(src);
    soft = soft || 0;
    if (_ckLast && _ckCanvas && _ckLast.tok === tok && _ckLast.w === w && _ckLast.h === h && _ckLast.key === keyHex && _ckLast.tol === tol && _ckLast.filter === filterStr && _ckLast.soft === soft) return _ckCanvas;
    if (!_ckCanvas) _ckCanvas = document.createElement('canvas');
    const oc = _ckCanvas; oc.width = w; oc.height = h;
    const octx = oc.getContext('2d');
    octx.clearRect(0, 0, w, h);
    octx.filter = filterStr || 'none';                    // filter the SOURCE before keying ([another app] order: FX → key)
    try { octx.drawImage(src, 0, 0, w, h); } catch (e) { octx.filter = 'none'; return src; }
    octx.filter = 'none';
    let img;
    try { img = octx.getImageData(0, 0, w, h); } catch (e) { return src; }  // tainted-canvas guard
    const d = img.data;
    const kr = parseInt(keyHex.slice(1, 3), 16), kg = parseInt(keyHex.slice(3, 5), 16), kb = parseInt(keyHex.slice(5, 7), 16);
    const thr = (tol || 0.3) * 441;
    // The key was a binary cut — inside the tolerance sphere alpha went to 0, one step outside it the
    // pixel was untouched — so every keyed edge came out jagged and aliased and the ONLY control was
    // how much to cut. SOFTNESS ramps alpha across a band just outside the sphere, which is where a
    // real subject's edge pixels live: they are part background, part subject. At 0 the band is zero
    // wide and the branch never runs, so an existing key cuts exactly where it always did.
    const band = (soft || 0) * 441;
    for (let i = 0; i < d.length; i += 4) {
      const dr = d[i] - kr, dg = d[i + 1] - kg, db = d[i + 2] - kb;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < thr) d[i + 3] = 0;
      else if (band > 0 && dist < thr + band) d[i + 3] = Math.round(d[i + 3] * (dist - thr) / band);
    }
    octx.putImageData(img, 0, 0);
    _ckLast = { tok, w, h, key: keyHex, tol, filter: filterStr, soft }; FM._fxStats.ckCompute++;
    oc._fmGen = ++_gen;
    return oc;
  }

  // Key out by luminance → transparency (removes dark/black areas below threshold).
  let _lkCanvas = null, _lkLast = null;
  // SOFT and MODE join the cache key for the same reason chromaKey's softness does.
  function lumaKey(src, w, h, threshold, filterStr, soft, mode) {
    const tok = srcToken(src);
    soft = soft == null ? 28 : soft; mode = mode || 0;
    if (_lkLast && _lkCanvas && _lkLast.tok === tok && _lkLast.w === w && _lkLast.h === h && _lkLast.thr === threshold && _lkLast.filter === filterStr && _lkLast.soft === soft && _lkLast.mode === mode) return _lkCanvas;
    if (!_lkCanvas) _lkCanvas = document.createElement('canvas');
    const oc = _lkCanvas; oc.width = w; oc.height = h;
    const octx = oc.getContext('2d');
    octx.clearRect(0, 0, w, h);
    octx.filter = filterStr || 'none';                    // filter SOURCE before keying
    try { octx.drawImage(src, 0, 0, w, h); } catch (e) { octx.filter = 'none'; return src; }
    octx.filter = 'none';
    let img;
    try { img = octx.getImageData(0, 0, w, h); } catch (e) { return src; }  // tainted-canvas guard
    const d = img.data;
    const t = (threshold == null ? 0.25 : threshold) * 255;
    // SOFTNESS was welded to 28 luma units, which is a hard edge on a smoke or glow plate — those need
    // a wide ramp to hand over gradually instead of terminating on a line. MODE was the bigger gap:
    // the key could only ever remove the DARK end, so a subject shot against WHITE could not be keyed
    // at all, however the threshold was set. Removing the bright end is the same ramp, mirrored.
    if (soft <= 0) soft = 0.0001;                          // a zero-wide ramp would divide by zero
    for (let i = 0; i < d.length; i += 4) {
      const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (mode === 1) {
        if (luma >= t) d[i + 3] = 0;
        else if (luma > t - soft) d[i + 3] = Math.round(d[i + 3] * (t - luma) / soft);
        continue;
      }
      if (luma <= t) d[i + 3] = 0;
      else if (luma < t + soft) d[i + 3] = Math.round(d[i + 3] * (luma - t) / soft);
    }
    octx.putImageData(img, 0, 0);
    _lkLast = { tok, w, h, thr: threshold, filter: filterStr, soft, mode }; FM._fxStats.lkCompute++;
    oc._fmGen = ++_gen;
    return oc;
  }

  // Lift / Gamma / Gain color grading via a 256-entry LUT: out = gain * in^(1/gamma) + lift.
  // ctx.filter can't express gamma/lift, so we do a memoized per-pixel pass (like the keys).
  let _grLUT = null, _grSig = null;
  function gradeLUT(lift, gamma, gain) {
    const sig = lift + '|' + gamma + '|' + gain;
    if (_grLUT && _grSig === sig) return _grLUT;
    const lut = new Uint8ClampedArray(256), ig = 1 / (gamma || 1);
    for (let i = 0; i < 256; i++) {
      const n = i / 255;
      lut[i] = Math.round((gain * Math.pow(n, ig) + lift) * 255);
    }
    _grLUT = lut; _grSig = sig; return lut;
  }
  /* Levels: out = outB + (outW - outB) * clamp((v - inB) / (inW - inB))^(1/gamma).
   * Memoized on the param signature exactly like gradeLUT — the table is rebuilt only when a
   * control actually moves, so scrubbing a static frame costs one 256-entry loop, not one per frame.
   * gamma is the [another app] sense: >1 lifts the midtones, which is the direction people expect the
   * middle slider to go. */
  let _lvLUT = null, _lvSig = null;
  function levelsLUT(inB, inW, gam, outB, outW) {
    const sig = inB + '|' + inW + '|' + gam + '|' + outB + '|' + outW;
    if (_lvLUT && _lvSig === sig) return _lvLUT;
    const lut = new Uint8ClampedArray(256);
    // A collapsed or inverted input range would divide by ~0 and posterise to two values; clamp the
    // span to one code value so the control degrades to "hard clip" instead of to NaN.
    const span = (inW - inB) >= 1 ? (inW - inB) : 1;
    const ig = 1 / (gam || 1), rng = outW - outB;
    for (let v = 0; v < 256; v++) {
      let n = (v - inB) / span;
      n = n <= 0 ? 0 : (n >= 1 ? 1 : Math.pow(n, ig));
      lut[v] = Math.round(outB + n * rng);
    }
    _lvLUT = lut; _lvSig = sig; return lut;
  }

  let _grCanvas = null, _grLast = null;
  function gradeCanvas(src, w, h, lift, gamma, gain) {
    const tok = srcToken(src), sig = lift + '|' + gamma + '|' + gain;
    if (_grLast && _grCanvas && _grLast.tok === tok && _grLast.w === w && _grLast.h === h && _grLast.sig === sig) return _grCanvas;
    if (!_grCanvas) _grCanvas = document.createElement('canvas');
    const oc = _grCanvas; oc.width = w; oc.height = h;
    const octx = oc.getContext('2d');
    octx.clearRect(0, 0, w, h);
    try { octx.drawImage(src, 0, 0, w, h); } catch (e) { return src; }
    let img;
    try { img = octx.getImageData(0, 0, w, h); } catch (e) { return src; }   // tainted guard
    const d = img.data, lut = gradeLUT(lift, gamma, gain);
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
    octx.putImageData(img, 0, 0);
    _grLast = { tok, w, h, sig }; FM._fxStats.gradeCompute = (FM._fxStats.gradeCompute || 0) + 1;
    oc._fmGen = ++_gen;
    return oc;
  }

  // Cross-dissolve two frames (smooth slow-mo / frame-blend). out = a*(1-frac) + b*frac.
  let _fbCanvas = null;
  function blendFrames(a, b, frac, w, h) {
    if (!_fbCanvas) _fbCanvas = document.createElement('canvas');
    const oc = _fbCanvas; oc.width = w; oc.height = h;
    const octx = oc.getContext('2d');
    octx.globalAlpha = 1; octx.clearRect(0, 0, w, h);
    try {
      octx.drawImage(a, 0, 0, w, h);
      octx.globalAlpha = frac;
      octx.drawImage(b, 0, 0, w, h);
    } catch (e) { octx.globalAlpha = 1; return a; }
    octx.globalAlpha = 1;
    oc._fmGen = ++_gen;
    return oc;
  }

  /* ps = plateScale(ctx): 1 for export and a 1:1 preview, smaller for a reduced one.
   * Every LENGTH inside ctx.filter (and ctx.shadow*) is in DEVICE pixels — the current transform does
   * not touch it. Measured: blur(10px) leaves the same 26-device-pixel edge ramp whether the context
   * is scaled 1, 0.5 or 0.25, so on a preview rendered at quarter scale that blur covers 104 project
   * pixels instead of 26 and the picture looks four times blurrier than the export. Multiplying the
   * radius by ps puts it back in project space. At ps = 1 the arithmetic is a no-op, which is why
   * exports cannot change. Any new length-valued filter added here needs the same treatment. */
  /* The nine effect types that are collected into ONE ctx.filter string and applied BEFORE the content
   * is drawn — whatever order they sit in. Their position in the stack therefore cannot change the
   * picture, and FILTERS-DESIGN.md §6 measured it: [blur, pixelate] and [pixelate, blur] render 0
   * differing bytes, likewise [brightness, posterize] and [blur, mirror], while the control (adding
   * blur at all) moved 66,816 bytes.
   * Exported so the UI can SAY so. A stack that lets you drag these around and quietly ignores where
   * they land is the thing §6 said must not ship — and it did ship, the moment filters gave people a
   * second list to drag things around in. */
  FM.CSS_FX = Object.assign(Object.create(null), {
    blur: 1, brightness: 1, contrast: 1, saturate: 1, hue: 1, grayscale: 1, sepia: 1, invert: 1, glow: 1,
  });
  /* The effect list a layer actually renders with at time t: its own, plus the stack belonging to the
   * caption cue showing right now (queue 151). Returns the SAME array when there is nothing to add, so
   * the caller can tell "nothing changed" without comparing contents. Pure and exported, because the
   * question "which effects are live on this cue" should be answerable without rasterising a frame. */
  function effectiveFx(layer, t) {
    const own = (layer && layer.effects) || [];
    /* …plus the effects being PREVIEWED on it (queue 277). Ezra, on the multi-select browser: "when you
     * tap on an effect it doesn't just add it selects it and it will show the layer selected like what
     * the layer will look like with the effect selected".
     * A VIEW-ONLY override, the same arrangement `FM.isolate` already uses: nothing is written to the
     * layer, so nothing reaches history, autosave or the export — dropping `FM._fxPreview` is all it
     * takes to undo the whole thing. It goes through this function because this function is already
     * the single answer to "which effects does this layer render with at time t", so the preview cannot
     * disagree with the real stack about ordering or about anything else. */
    const pv = FM._fxPreview;
    const pre = (pv && layer && pv.id === layer.id && pv.list && pv.list.length) ? pv.list : null;
    let base = pre ? own.concat(pre) : own;
    /* …and a MEDIA layer's Outline, which is the same alpha-outline effect a GROUP's border already
       becomes (queue 386 clause 1). Ezra: "Outlines should still be a toggle option on videos and clips,
       not just shadow".
       WHY IT IS DONE HERE rather than in the media draw path: the draw path branches text → shape →
       media and only the first two ever read `layer.stroke`, which is why the entry recorded "there is
       no media stroke code at all". There does not need to be any: the `stroke` pixel effect already
       grows an exact distance field from a layer's ALPHA, and a video's plate has alpha like anything
       else. Translating the toggle into that effect is precisely what the group path does a few hundred
       lines below, so this is one existing pattern applied to one more layer type — no new rendering.
       IT FOLLOWS THE ALPHA, not the layer rectangle: a cropped or rounded clip gets an outline that hugs
       what you can actually see, which is what "outline" means everywhere else in this app.
       It is added HERE and not to `layer.effects` so it never appears in the layer's Effects list, never
       reaches the document, and cannot be duplicated by a copy or a save — the toggle stays the one
       place it is owned, exactly like a shape's. */
    if (layer && (layer.type === 'video' || layer.type === 'image') && layer.stroke && layer.stroke.enabled) {
      const mbw = FM.evalProp(layer.stroke.width, t) || 0;
      if (mbw > 0) {
        base = base.concat([{ type: 'stroke', enabled: true, params: {
          width: mbw,
          color: FM.evalProp(layer.stroke.color, t) || '#ffffff',
          position: layer.stroke.position === 'inside' ? 2 : (layer.stroke.position === 'center' ? 1 : 0),
          shape: layer.stroke.round ? 1 : 0
        } }]);
      }
    }
    if (!layer || !Array.isArray(layer.captions) || !layer.captions.length) return base;
    let cue = null;
    try { cue = FM.captions && FM.captions.cueAt(layer, t); } catch (e) { cue = null; }
    const add = cue && cue.effects;
    return (add && add.length) ? base.concat(add) : base;
  }
  FM._effectiveFx = effectiveFx;

  function effectFilter(layer, t, ps) {
    const S = ps == null ? 1 : ps;
    const parts = [];
    const fx = layer.effects;
    if (fx && fx.length) for (const e of fx) {
      if (e.enabled === false) continue;
      const p = e.params || {};
      const v = (k, d) => (p[k] == null ? d : FM.evalProp(p[k], t));
      // CLAMPED, and this matters more than it looks. blur/brightness/contrast/saturate/grayscale/
      // sepia/invert and drop-shadow's radius all require a non-negative value; ONE out-of-domain
      // function makes the whole filter list a parse error, and assigning an invalid string to
      // ctx.filter is silently IGNORED — the context keeps what it had, which after save+baseT is
      // 'none'. So a single negative frame switched off EVERY filter effect on that layer, not just
      // the one that went negative. Reaching a negative value takes one click: the built-in Overshoot
      // ease peaks at ~1.096, so on a DECREASING pair it undershoots the target by ~10% of the span —
      // below zero whenever the end keyframe is 0, which is what "fade brightness to 0" or "blur out
      // to sharp" is. Measured: brightness 1→0 with Overshoot rendered FULL WHITE from t=0.8 to t=1.9
      // of a 2s fade. The exporter calls this same function, so it baked into the MP4 exactly as
      // previewed — no way for anyone to tell it was a bug rather than their own keyframes.
      // hue-rotate is the one function here that legally takes any sign.
      const nn = (k, d) => { const x = v(k, d); return Number.isFinite(x) ? Math.max(0, x) : d; };
      switch (e.type) {
        case 'blur': parts.push('blur(' + (nn('radius', 6) * S) + 'px)'); break;
        case 'brightness': parts.push('brightness(' + nn('amount', 1) + ')'); break;
        case 'contrast': parts.push('contrast(' + nn('amount', 1) + ')'); break;
        case 'saturate': parts.push('saturate(' + nn('amount', 1) + ')'); break;
        case 'hue': { const hv = v('deg', 0); parts.push('hue-rotate(' + (Number.isFinite(hv) ? hv : 0) + 'deg)'); break; }
        case 'grayscale': parts.push('grayscale(' + nn('amount', 1) + ')'); break;
        case 'sepia': parts.push('sepia(' + nn('amount', 1) + ')'); break;
        case 'invert': parts.push('invert(' + nn('amount', 1) + ')'); break;
        // Bloom is STACKED drop-shadows: one pass is a halo, three is a glow that actually reads as
        // light. Passes 1 emits the single shadow it always did, character for character.
        case 'glow': {
          const gr = nn('radius', 12), gc = (p.color || '#ffffff');
          const gp = Math.max(1, Math.min(4, Math.round(p.passes == null ? 1 : FM.evalProp(p.passes, t))));
          for (let gi = 0; gi < gp; gi++) parts.push('drop-shadow(0 0 ' + (gr * S) + 'px ' + gc + ')');
          break;
        }
      }
    }
    // Skip the colour-grade filter when the FILL system owns the layer's colour (shapes/text, or a
    // media layer overridden by a solid/gradient/media fill) — a stale hue/sat grade from the old
    // colour-wheel panel was silently shifting every picked fill colour. Grades still apply to
    // media/groups showing their own pixels, which is what grading is for.
    if (layer.colorGrade && !fillOwnsColor(layer)) {
      const cg = layer.colorGrade;
      if (cg.hue) parts.push('hue-rotate(' + cg.hue + 'deg)');
      // saturate() has the same non-negative domain, and the colour-grade panel is another way in.
      if (cg.sat != null && Math.abs(cg.sat - 1) > 1e-3) parts.push('saturate(' + Math.max(0, cg.sat) + ')');
    }
    return parts.length ? parts.join(' ') : 'none';
  }
  FM.effectFilter = effectFilter;

  /* ---- "this effect cannot change this layer" — answered by MEASUREMENT, not by arithmetic ----
   *
   * queue 180, his words: "lots of effects don't work on text". They all work. The layer is WHITE.
   * Saturation, Grayscale and Hue Shift can do nothing to a colour that has no hue, and Brightness
   * and Contrast default to 1.3 — i.e. UP — which can do nothing to a colour already at the ceiling.
   * So five of the eight colour effects appear dead on the most ordinary text layer there is, two of
   * them at their own default value, and nothing in the app said why. Measured 16 Aug: on COLOURED
   * text every one of them works, which is what rules out a second, real bug hiding behind this.
   *
   * The check runs the SHIPPED filter string over one pixel of the layer's own flat colour instead of
   * reimplementing the arithmetic. That matters for two reasons: it cannot drift from what the
   * compositor actually does, and it stays correct if a default or a formula changes later. It also
   * asks the question the right way round — not "is white special?" but "does adding this to what is
   * already there change the pixel?", so a hue-rotate sitting UNDER a saturate is accounted for.
   *
   * Only layers whose content is one flat colour can be judged (text, and shapes with a plain hex
   * fill); everything else returns null, meaning NO CLAIM. And only the per-pixel colour functions
   * are testable — blur and glow read NEIGHBOURING pixels, so a single pixel can say nothing about
   * them, and claiming otherwise would be worse than staying quiet. */
  const FLAT_TESTABLE = Object.assign(Object.create(null), {
    brightness: 1, contrast: 1, saturate: 1, hue: 1, grayscale: 1, sepia: 1, invert: 1,
  });
  const FX_LABEL = Object.assign(Object.create(null), {
    brightness: 'Brightness', contrast: 'Contrast', saturate: 'Saturation', hue: 'Hue Shift',
    grayscale: 'Grayscale', sepia: 'Sepia', invert: 'Invert',
  });

  function flatColorOf(layer) {
    if (!layer) return null;
    const c = layer.type === 'text' ? layer.color : (layer.type === 'shape' ? layer.fill : null);
    if (typeof c !== 'string') return null;                       // gradient / media fill — no claim
    const s = c.trim();
    return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s) ? s : null;
  }

  let _fcA = null, _fcB = null;
  function throughFilter(hex, filter) {
    if (!_fcA) {
      _fcA = document.createElement('canvas'); _fcA.width = _fcA.height = 1;
      _fcB = document.createElement('canvas'); _fcB.width = _fcB.height = 1;
    }
    const a = _fcA.getContext('2d', { willReadFrequently: true });
    a.filter = 'none'; a.clearRect(0, 0, 1, 1); a.fillStyle = hex; a.fillRect(0, 0, 1, 1);
    const b = _fcB.getContext('2d', { willReadFrequently: true });
    b.filter = filter || 'none'; b.clearRect(0, 0, 1, 1); b.drawImage(_fcA, 0, 0); b.filter = 'none';
    return b.getImageData(0, 0, 1, 1).data;
  }

  // Why it is dead, in words worth putting on screen. Reads the colour AS THE EFFECT SEES IT (after
  // everything below it), so the sentence stays true inside a stack rather than describing the fill.
  function deadWhy(type, rgb) {
    const label = FX_LABEL[type] || type;
    const grey = Math.abs(rgb[0] - rgb[1]) <= 2 && Math.abs(rgb[1] - rgb[2]) <= 2;
    if (type === 'saturate' || type === 'hue' || type === 'grayscale') {
      return grey
        ? label + ' can’t change this layer — it has no colour to work on. Give the layer a colour first.'
        : label + ' can’t change this layer at this value.';
    }
    if (type === 'brightness' || type === 'contrast') {
      if (rgb[0] > 250 && rgb[1] > 250 && rgb[2] > 250) {
        return label + ' is turned UP and this layer is already pure white — drag it below 1 to see anything.';
      }
      if (rgb[0] < 5 && rgb[1] < 5 && rgb[2] < 5) {
        return label + ' can’t change pure black at this value — drag it the other way.';
      }
    }
    return label + ' can’t change this layer at this value.';
  }

  /* null = no claim (it works, or this layer cannot be judged). A string = this effect provably
   * cannot change this layer, explained. */
  FM.fxDeadOnLayer = function (inst, layer, t) {
    if (!inst || inst.enabled === false || !FLAT_TESTABLE[inst.type]) return null;
    const hex = flatColorOf(layer);
    if (!hex) return null;
    const time = (typeof t === 'number' && isFinite(t)) ? t : 0;
    const list = (layer.effects || []);
    const at = list.indexOf(inst);
    // Everything BELOW it in the stack, which is what it is actually being handed.
    const under = (at < 0 ? list : list.slice(0, at)).filter(e => e && e !== inst && e.enabled !== false);
    let before, after;
    try {
      before = throughFilter(hex, effectFilter({ effects: under }, time, 1));
      after = throughFilter(hex, effectFilter({ effects: under.concat([inst]) }, time, 1));
    } catch (e) { return null; }                                   // never break a render over a hint
    for (let i = 0; i < 4; i++) if (Math.abs(before[i] - after[i]) > 1) return null;   // it does something
    return deadWhy(inst.type, before);
  };

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  // #rrggbb (or #rgb) + 0..1 alpha → rgba() string, for keyframeable shadow opacity.
  function rgbaHex(hex, a) {
    hex = String(hex == null ? '#000' : hex).replace('#', '');
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    const r = parseInt(hex.slice(0, 2), 16) || 0, g = parseInt(hex.slice(2, 4), 16) || 0, b = parseInt(hex.slice(4, 6), 16) || 0;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(0, Math.min(1, a)) + ')';
  }
  // Set the ctx drop-shadow from a layer's (keyframeable) shadow at time t. Alpha (0-100%) folds into
  // the colour so shadow opacity animates. evalProp passes bare static values through unchanged.
  // ps as in effectFilter — and the OFFSETS need it too, not just the blur. shadowOffsetX/Y are
  // device-space by spec ("not affected by the current transformation matrix"), so on a quarter-scale
  // preview a 40px offset put the shadow 156 project pixels from its layer instead of 39: the shadow
  // visibly detaches, then snaps back on pause when the preview returns to full resolution.
  function applyShadow(ctx, layer, t, ps) {
    const sh = layer.shadow;
    if (!sh || !sh.enabled) return;
    const S = ps == null ? 1 : ps;
    const a = (sh.alpha == null ? 100 : (FM.evalProp(sh.alpha, t) || 0)) / 100;
    ctx.shadowColor = rgbaHex(FM.evalProp(sh.color, t) || '#000', a);
    ctx.shadowBlur = (FM.evalProp(sh.blur, t) || 0) * S;
    ctx.shadowOffsetX = (FM.evalProp(sh.dx, t) || 0) * S;
    ctx.shadowOffsetY = (FM.evalProp(sh.dy, t) || 0) * S;
  }

  // ---- TEXT EFFECTS ----
  // Transform a text layer's displayed STRING and letter-spacing BEFORE layout. These live in
  // layer.effects (so they share the same effects list / Add-Effect browser) but are NOT pixel or
  // CSS post-fx — they're folded here, in render order, by FM.applyTextEffects (called from the text
  // draw path). Each fn mutates st = { text, letterSpacing }. Numeric params read via FM.evalProp so
  // they keyframe; segment params (mode) read as a plain int.
  function tnum(v, d) { return (v == null || (typeof v === 'number' && isNaN(v))) ? d : v; }
  function tpad(n) { n = Math.floor(n); return (n < 10 ? '0' : '') + n; }
  const TEXT_SCRAMBLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&@?!';
  const TEXT_FX = {
    counter: function (st, p, t) {
      var from = tnum(FM.evalProp(p.from, t), 0), to = tnum(FM.evalProp(p.to, t), 100);
      var dec = Math.max(0, Math.min(4, Math.round(tnum(FM.evalProp(p.decimals, t), 0))));
      var pr = clamp01(tnum(FM.evalProp(p.progress, t), 0.5));
      st.text = (from + (to - from) * pr).toFixed(dec);
    },
    textprogress: function (st, p, t) {
      var pr = clamp01(tnum(FM.evalProp(p.progress, t), 0.5));
      // A typewriter that could only run left-to-right one code unit at a time, with no caret.
      // UNIT matters most: a caption revealed character by character flickers half-words on screen,
      // and by WORD is the only unit that reads. DIR reveals from the end or outward from the middle.
      // CURSOR draws the caret every typewriter has, and only while the reveal is actually mid-way.
      var dir = p.dir == null ? 0 : (Math.round(FM.evalProp(p.dir, t)) | 0);
      var unit = p.unit == null ? 0 : (Math.round(FM.evalProp(p.unit, t)) | 0);
      var cur = p.cursor == null ? 0 : (Math.round(FM.evalProp(p.cursor, t)) | 0);
      if (dir === 0 && unit === 0 && cur === 0) { st.text = st.text.slice(0, Math.round(st.text.length * pr)); return; }
      var src = st.text, toks, keep;
      if (unit === 2) toks = src.split('\n');
      else if (unit === 1) toks = src.match(/\s+|\S+/g) || [];
      else toks = src.split('');
      // For words the UNITS are the non-space tokens; the spaces between them ride along with whatever
      // range is revealed, so joining a full range reproduces the original string exactly.
      var idx = [];
      if (unit === 1) { for (var i = 0; i < toks.length; i++) if (/\S/.test(toks[i])) idx.push(i); }
      else { for (var j = 0; j < toks.length; j++) idx.push(j); }
      var total = idx.length, n = Math.round(total * pr);
      if (n <= 0) { st.text = ''; return; }
      if (n >= total) { st.text = src; return; }
      var lo, hi;                                        // inclusive token-array bounds
      if (dir === 1) { lo = idx[total - n]; hi = toks.length - 1; }
      else if (dir === 2) { var st0 = Math.floor((total - n) / 2); lo = idx[st0]; hi = idx[st0 + n - 1]; }
      else { lo = 0; hi = idx[n - 1]; }
      keep = toks.slice(lo, hi + 1).join(unit === 2 ? '\n' : '');
      if (cur) {
        var glyph = cur === 1 ? '/' : (cur === 2 ? '_' : '\u258c');
        keep = dir === 1 ? glyph + keep : keep + glyph;
      }
      st.text = keep;
    },
    textrandomizer: function (st, p, t) {
      var pr = clamp01(tnum(FM.evalProp(p.progress, t), 0.5));
      var spd = tnum(FM.evalProp(p.speed, t), 12);
      var s = st.text, n = Math.floor(s.length * pr), frame = Math.floor(t * spd), out = '';
      for (var i = 0; i < s.length; i++) {
        var c = s[i];
        if (i < n || c === ' ' || c === '\n' || c === '\t') { out += c; }
        else { var h = (i * 2654435761 + frame * 40503) >>> 0; h = (h ^ (h >>> 13)) >>> 0; out += TEXT_SCRAMBLE[h % TEXT_SCRAMBLE.length]; }
      }
      st.text = out;
    },
    textspacing: function (st, p, t) {
      var sp = tnum(FM.evalProp(p.spacing, t), 24);
      // It always OVERRODE the layer's own spacing, so an effect meant to nudge tracking silently threw
      // away whatever the layer was already set to — and stacking two of them, or animating one on a
      // layer that already had spacing, could not do the obvious thing. Absolute stays the default so
      // every existing instance keeps replacing, exactly as it did.
      var mode = p.mode == null ? 0 : (Math.round(FM.evalProp(p.mode, t)) | 0);
      st.letterSpacing = mode === 1 ? (st.letterSpacing || 0) + sp : sp;
      /* Word spacing follows the same Replaces/Adds rule, so two stacked Text Spacings behave the way
         the mode says they do. A layer has no word-spacing property of its own, so at mode 0 this is
         simply the absolute value. */
      /* ⚠️ `p.x == null` FIRST, not tnum's fallback. FM.evalProp answers 0 for a param that is not
         there, and 0 is a legitimate value — so tnum's default never fires and a missing key reads as
         "the user set it to zero". Harmless for word spacing, whose default IS 0; FATAL for line
         height, where it meant every existing Text Spacing collapsed its leading to the clamp floor.
         The `mode` param above has always been written this way for the same reason. */
      var wsp = p.word == null ? 0 : tnum(FM.evalProp(p.word, t), 0);
      if (wsp < -40) wsp = -40; if (wsp > 200) wsp = 200;
      st.wordSpacing = mode === 1 ? (st.wordSpacing || 0) + wsp : wsp;
      /* Line height is a MULTIPLIER of the layer's own, not an absolute, and it ignores the mode — a
         multiplier IS relative, so "replaces" and "adds to layer" would be the same question asked
         twice. x1 changes nothing, and two stacked effects compound, which is the only reading of
         "half again, then half again" that is not surprising. */
      var lm = p.line == null ? 1 : tnum(FM.evalProp(p.line, t), 1);
      if (lm < 0.05) lm = 0.05; if (lm > 8) lm = 8;
      st.lineHeight = (st.lineHeight || 1.15) * lm;
    },
    texttransform: function (st, p, t) {
      var m = (p.mode | 0), s = st.text;
      if (m === 0) st.text = s.toUpperCase();
      else if (m === 1) st.text = s.toLowerCase();
      else if (m === 2) st.text = s.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); });
      else if (m === 3) { s = s.toLowerCase(); st.text = s.charAt(0).toUpperCase() + s.slice(1); }
    },
    timecode: function (st, p, t, info) {
      var m = (p.mode | 0), fps = (info && info.fps) || 30, lt = (info && info.localT != null) ? info.localT : t;
      // It could only count UP from zero at the clip's start. OFFSET gives it a head — 01:00:00:00 is
      // the broadcast convention and was unreachable. DIR counts down, which is the single most common
      // use of a timer on social video and simply did not exist. SOURCE reads project time instead of
      // clip time, so a timer keeps running across a cut instead of restarting at every clip.
      var offs = p.offset == null ? 0 : FM.evalProp(p.offset, t);
      if (offs < 0) offs = 0; if (offs > 3600) offs = 3600;
      var dir = p.dir == null ? 0 : (Math.round(FM.evalProp(p.dir, t)) | 0);
      var srcSel = p.source == null ? 0 : (Math.round(FM.evalProp(p.source, t)) | 0);
      if (srcSel === 1) lt = t;
      if (lt < 0) lt = 0;
      if (dir === 1) { lt = offs - lt; if (lt < 0) lt = 0; }
      else if (offs !== 0) lt = lt + offs;
      var ff = Math.floor(lt * fps) % Math.max(1, Math.round(fps)), totalS = Math.floor(lt);
      var ss = totalS % 60, mm = Math.floor(totalS / 60) % 60, hh = Math.floor(totalS / 3600);
      if (m === 0) st.text = tpad(mm) + ':' + tpad(ss) + ':' + tpad(ff);
      else if (m === 1) st.text = tpad(hh) + ':' + tpad(mm) + ':' + tpad(ss);
      else if (m === 2) st.text = tpad(ss) + ':' + tpad(ff);
      else st.text = lt.toFixed(1) + 's';
    },
  };
  // Own keys only — see POSTFX. This table was MISSED when the other four were cut off, and it is the
  // one where an inherited key is worst: the lookup below doesn't just test the hit, it CALLS it.
  // TEXT_FX['valueOf'] resolves to Object.prototype.valueOf, and invoking it as a bare fn() in a strict
  // module means `this` is undefined — "Cannot convert undefined or null to object", thrown inside the
  // render, which kills the whole frame. A saved project only has to name an effect 'valueOf' on a text
  // layer, and layer.effects is the sub-structure with the weakest validation on the way in.
  Object.setPrototypeOf(TEXT_FX, null);
  FM.TEXT_FX = TEXT_FX;
  /* Fold every enabled text effect over the base string + spacing, in layer order.
     Returns {text, letterSpacing, wordSpacing, lineHeight}. lineHeight is seeded from the LAYER so an
     effect that only touches word spacing still hands back the right line height, and every caller can
     read one object rather than mixing effect output with raw layer fields. */
  FM.applyTextEffects = function (layer, baseText, baseSpacing, t, scene) {
    var st = { text: String(baseText == null ? '' : baseText), letterSpacing: baseSpacing || 0,
               wordSpacing: 0, lineHeight: (layer && layer.lineHeight) || 1.15 };
    var fx = layer && layer.effects;
    if (fx && fx.length) {
      var info = { localT: FM.fxLocalTime(layer, t), fps: (scene && scene.project && scene.project.fps) || 30 };   // _clipStart: a flattened group's proxy start is synthetic (t-1)
      for (var i = 0; i < fx.length; i++) { var e = fx[i]; if (e.enabled === false) continue; var fn = TEXT_FX[e.type]; if (fn) fn(st, e.params || {}, t, info); }
    }
    return st;
  };
  // Smooth deterministic pseudo-noise in ~[-1,1] (sum of incommensurate sines) — same at a given
  // time every render, so wiggle is flicker-free and exports identically.
  function wnoise(u) { return Math.sin(u * 6.283) * 0.5 + Math.sin(u * 14.77 + 1.3) * 0.3 + Math.sin(u * 28.6 + 2.7) * 0.2; }
  FM.wiggleOffset = function (layer, t) {
    const w = layer.wiggle;
    if (!w || !w.enabled || !w.amp) return null;
    const f = w.freq || 2, a = w.amp;
    return { x: a * wnoise(t * f), y: a * wnoise(t * f + 100) };
  };

  // Apply the layer's parent-chain transform (translate/rotate/scale, root-most first) so a
  // child inherits its parent's motion ([another app] layer parenting). Cycle- and missing-parent-safe.
  // Composes the parent chain onto ctx (position/rotation/scale, root-first) and RETURNS the total
  // inherited rotation in radians — used to implement [another app] parenting rotation modes on the child.
  function applyParentChain(ctx, layer, t, scene) {
    if (!layer.parent || !scene) return 0;
    const chain = [];
    const seen = new Set([layer.id]);
    let pid = layer.parent;
    while (pid && !seen.has(pid)) {
      seen.add(pid);
      const pl = FM.clipAt(scene, pid, t);   // the half that actually covers t, if this parent was split
      if (!pl) break;
      chain.push(pl);
      pid = pl.parent;
    }
    let accumRot = 0;
    for (let i = chain.length - 1; i >= 0; i--) {
      const pl = chain[i], ptr = pl.transform;
      // Resolve each parent channel through the behavior resolver, not raw evalProp — a wiggling/
      // following/audio-driven parent visibly moves while raw reads left its children glued to the
      // keyframe path (the standard null-drives-a-rig setup silently detached). behaviorValue is a
      // cheap pass-through for layers without behaviors, so the no-behaviors chain is unchanged.
      const bv = FM.behaviorValue;
      const px = bv ? bv(pl, 'x', FM.evalProp(ptr.x, t), t) : FM.evalProp(ptr.x, t);
      const py = bv ? bv(pl, 'y', FM.evalProp(ptr.y, t), t) : FM.evalProp(ptr.y, t);
      ctx.translate(px, py);
      const prot = (bv ? bv(pl, 'rotation', FM.evalProp(ptr.rotation, t), t) : FM.evalProp(ptr.rotation, t)) * Math.PI / 180;
      if (prot) ctx.rotate(prot);
      accumRot += prot;
      const ps = bv ? bv(pl, 'scale', FM.evalProp(ptr.scale, t), t) : FM.evalProp(ptr.scale, t);
      if (ps !== 1) { const cps = Math.max(0.001, ps); ctx.scale(cps, cps); }   // clamp like the layer's own scale — an overshoot ease through 0/negative flipped every child for a frame
    }
    return accumRot;
  }
  // [another app] parenting rotation modes: 'locked' keeps the child world-upright while it still orbits the
  // parent; 'weighted' keeps a fraction of the parent's rotation. Call after translate(x,y), before
  // the child's own rotation. (Position already inherited the full parent rotation via the chain.)
  function applyParentRotMode(ctx, layer, accumRot) {
    if (!layer.parent || !accumRot) return;
    const mode = layer.parentMode || 'normal';
    if (mode === 'normal') return;
    const wt = mode === 'weighted' ? clamp01(layer.parentWeight != null ? layer.parentWeight : 0.5) : 0;
    ctx.rotate(-accumRot * (1 - wt));
  }

  // ---- kinetic typography: per-unit (char/word/line) animated reveal ----
  function easeOutCubic(p) { return 1 - Math.pow(1 - p, 3); }
  function easeOutBack(p) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); }
  function hexToRGB(h) { h = String(h || '#000000').replace('#', ''); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0]; }
  function lerpHex(a, b, f) { f = Math.max(0, Math.min(1, f)); const A = hexToRGB(a), B = hexToRGB(b); return 'rgb(' + Math.round(A[0] + (B[0] - A[0]) * f) + ',' + Math.round(A[1] + (B[1] - A[1]) * f) + ',' + Math.round(A[2] + (B[2] - A[2]) * f) + ')'; }

  function drawAnimatedText(ctx, layer, t, lines, lh, total) {
    const an = layer.textAnim || {};
    const preset = an.preset || 'fade';
    /* Landing with a bounce rather than an ease — the standard piecewise curve. `drop` is the only
       thing that uses it, and it is what makes drop read as a different idea from fade-up rather than
       fade-up upside down. */
    function easeOutBounce(v) {
      const n = 7.5625, d = 2.75;
      if (v < 1 / d) return n * v * v;
      if (v < 2 / d) { v -= 1.5 / d; return n * v * v + 0.75; }
      if (v < 2.5 / d) { v -= 2.25 / d; return n * v * v + 0.9375; }
      v -= 2.625 / d; return n * v * v + 0.984375;
    }
    /* ⚠️ DETERMINISTIC pseudo-random for `jitter` — NEVER Math.random(). Random would re-roll on every
       frame, so the text would boil rather than shake, and the exported video would not match what he
       previewed. Same (unit, time-step) in, same number out, forever. */
    function hash2(a, b) {
      const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
      return x - Math.floor(x);
    }
    const unit = an.unit || 'char';
    const durIn = an.durIn != null ? an.durIn : 0.6;
    const durOut = an.durOut || 0;
    const stagger = an.stagger != null ? an.stagger : 0.04;
    const fs = layer.fontSize || 96;
    const align = layer.align || 'center';
    const tIn = t - layer.start;                       // seconds since the layer began
    const tToEnd = (layer.start + layer.duration) - t; // seconds until the layer ends
    const baseAlpha = ctx.globalAlpha;                 // layer opacity already applied
    const stk = layer.stroke, sbw = stk ? (FM.evalProp(stk.width, t) || 0) : 0, scol = stk ? (FM.evalProp(stk.color, t) || '#000') : '#000', drawStroke = stk && stk.enabled && sbw > 0;
    const prevAlign = ctx.textAlign;
    ctx.textAlign = 'left';
    const grad = FM.layerHasGradient(layer) ? layer.fillGradient : null;   // per-unit gradient sampling
    let gi = 0;
    lines.forEach((line, li) => {
      const yy = li * lh - total / 2;
      let units;
      if (unit === 'line') units = [line];
      else if (unit === 'word') units = line.split(/(\s+)/).filter(s => s.length);
      else units = Array.from(line);
      const widths = units.map(u => ctx.measureText(u).width);
      const sp = parseFloat(ctx.letterSpacing) || 0;   // global spacing is active; measureText over-counts one trailing gap per unit (#5)
      const lineW = widths.reduce((a, b) => a + b, 0) - (units.length ? sp : 0);
      let x = align === 'center' ? -lineW / 2 : align === 'right' ? -lineW : 0;
      const lineLeft = x;
      units.forEach((u, ui) => {
        const w = widths[ui];
        const wDraw = Math.max(0, w - sp);   // visual width = measured minus the over-counted trailing gap; advance still uses w (= inter-unit gap) (#5)
        const p = durIn > 0 ? Math.min(1, Math.max(0, (tIn - gi * stagger) / durIn)) : (tIn >= gi * stagger ? 1 : 0);
        const pe = easeOutCubic(p);
        const outA = durOut > 0 ? Math.min(1, Math.max(0, tToEnd / durOut)) : 1;
        /* ---- SIX MORE, AND THEY ARE DELIBERATELY NOT MORE OF THE SAME (queue 573) -----------------
         * Ezra: "Add more text effects", straight after complaining that the Colouring browser was thin
         * over a text layer. There were FIVE, and measured against each other they are all one idea:
         * an ENTRANCE built from alpha, a shift and a scale. Adding a sixth entrance that fades from a
         * slightly different direction would be the queue-563 trap — the Bell that turned out to be the
         * Ding — where every "does it do something" check passes and he gets the same effect twice.
         * So each of these differs from its NEAREST existing neighbour in kind, not degree:
         *   drop     vs fade-up  — opposite direction AND it lands with a bounce rather than an ease.
         *   spin     vs pop      — pop only scales; nothing here could ROTATE until now.
         *   zoom-out vs pop      — pop grows from nothing and overshoots; this falls in from oversized.
         *   stretch  vs pop      — the first NON-UNIFORM scale: flat and wide, snapping to square.
         *   wave     vs (none)   — ONGOING. It never settles, so it is not an entrance at all.
         *   jitter   vs (none)   — ongoing too, and the only one that is not smooth.
         * ⚠️ WAVE AND JITTER ARE A NEW CATEGORY and that is the point: every previous preset finishes
         * and leaves the text sitting still. These keep going for the layer's whole life, which is the
         * kind of thing he was looking for and could not find.
         * ⚠️ JITTER IS DETERMINISTIC, NOT RANDOM. Math.random() would re-roll every frame, so the text
         * would boil differently on each render and — worse — the EXPORT would not match the preview.
         * A hash of (unit index, time-step) gives the same shake for the same frame every time.
         * ⚠️ Both ongoing presets still fade in on `p`, so the stagger and Duration-in controls keep
         * meaning what they say rather than silently doing nothing on two of the eleven. */
        let alpha = 1, dx = 0, dy = 0, sc = 1, scx = 1, scy = 1, rot = 0;
        if (preset === 'fade') alpha = p;
        else if (preset === 'fade-up') { alpha = p; dy = (1 - pe) * fs * 0.6; }
        else if (preset === 'typewriter') alpha = p > 0 ? 1 : 0;
        else if (preset === 'pop') { sc = Math.max(0, easeOutBack(p)); alpha = Math.min(1, p * 2.2); }
        else if (preset === 'slide') { alpha = p; dx = (1 - pe) * fs * 0.9; }
        else if (preset === 'drop') { alpha = Math.min(1, p * 2.5); dy = -(1 - easeOutBounce(p)) * fs * 0.9; }
        else if (preset === 'spin') { alpha = Math.min(1, p * 2); sc = Math.max(0, easeOutBack(p)); rot = (1 - pe) * -Math.PI; }
        else if (preset === 'zoom-out') { alpha = Math.min(1, p * 1.6); sc = 1 + (1 - pe) * 1.8; }
        else if (preset === 'stretch') { alpha = Math.min(1, p * 2); scx = 0.25 + 0.75 * easeOutBack(p); scy = 1.9 - 0.9 * easeOutBack(p); }
        else if (preset === 'wave') { alpha = p; dy = Math.sin(tIn * 3.4 + gi * 0.55) * fs * 0.13; }
        else if (preset === 'jitter') {
          alpha = p;
          // 24 steps a second: fast enough to read as a shake, slow enough not to look like noise.
          const step = Math.floor(tIn * 24);
          dx = (hash2(gi, step) - 0.5) * fs * 0.09;
          dy = (hash2(gi + 977, step) - 0.5) * fs * 0.09;
        }
        ctx.save();
        ctx.globalAlpha = baseAlpha * Math.max(0, Math.min(1, alpha)) * outA;
        ctx.translate(x + wDraw / 2 + dx, yy + dy);
        if (rot) ctx.rotate(rot);
        if (sc !== 1 || scx !== 1 || scy !== 1) ctx.scale(sc * scx, sc * scy);
        if (grad) {   // sample the gradient at this unit's position, respecting the gradient angle
          const cx = x + wDraw / 2, dxc = cx - (lineLeft + lineW / 2), dyc = yy;
          let f;
          if (grad.type === 'radial') {
            f = Math.hypot(dxc, dyc) / (Math.max(lineW, total + fs) / 2 || 1);
          } else {
            const ang = (grad.angle || 0) * Math.PI / 180, co = Math.cos(ang), si = Math.sin(ang);
            const half = (Math.abs(co) * lineW + Math.abs(si) * (total + fs)) / 2 || 1;
            f = (dxc * co + dyc * si) / half / 2 + 0.5;
          }
          ctx.fillStyle = lerpHex(grad.c0, grad.c1, Math.max(0, Math.min(1, f)));
        }
        if (drawStroke) { ctx.lineJoin = 'round'; ctx.miterLimit = 2; ctx.lineWidth = sbw * 2; ctx.strokeStyle = scol; ctx.strokeText(u, -wDraw / 2, 0); }
        ctx.fillText(u, -wDraw / 2, 0);
        ctx.restore();
        x += w;
        gi++;
      });
    });
    ctx.textAlign = prevAlign;
  }
  FM.textHasAnim = function (layer) { return layer.textAnim && layer.textAnim.preset && layer.textAnim.preset !== 'none'; };

  // Text on a curve: lay characters along a circular arc, each rotated to the tangent.
  function drawArcLine(ctx, line, layer, curveDeg, drawStroke, sbw, scol) {   // sbw/scol passed in — they used to be read from another function's scope (ReferenceError: curved text + border crashed every render)
    const chars = Array.from(line);
    // Glyphs are drawn one at a time, so neutralise the global letterSpacing during measurement (it
    // would otherwise add a trailing gap to every single-char measureText, inflating the radius/spacing)
    // and add the spacing back explicitly as inter-char advance. No-op when spacing is 0. (#5)
    const prevLS = ('letterSpacing' in ctx) ? ctx.letterSpacing : null;
    const sp = parseFloat(prevLS) || 0;
    if (prevLS != null) ctx.letterSpacing = '0px';
    /* WORD SPACING NEEDS THE SAME TREATMENT, AND FOR A SHARPER REASON THAN LETTER SPACING.
       Measured: `measureText(' ')` on a LONE space returns the same width whether word spacing is 0 or
       40 — the browser only counts a separator that actually sits between words. This function measures
       one character at a time, so every space here IS a lone space, and word spacing would have been
       silently dropped on curved text while working everywhere else. So it is neutralised for the
       measurement and added back explicitly, exactly as the letter spacing above is. */
    const prevWS = ('wordSpacing' in ctx) ? ctx.wordSpacing : null;
    const wsp = parseFloat(prevWS) || 0;
    if (prevWS != null) ctx.wordSpacing = '0px';
    const restore = () => { if (prevLS != null) ctx.letterSpacing = prevLS; if (prevWS != null) ctx.wordSpacing = prevWS; };
    const widths = chars.map(c => ctx.measureText(c).width + (c === ' ' ? wsp : 0));
    const tw = widths.reduce((a, b) => a + b, 0) + sp * Math.max(0, chars.length - 1);
    if (tw <= 0) { restore(); return; }
    const ac = curveDeg * Math.PI / 180, R = tw / Math.abs(ac), sign = curveDeg >= 0 ? 1 : -1;
    const prevAlign = ctx.textAlign, prevBase = ctx.textBaseline;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let s = 0;
    chars.forEach((ch, i) => {
      const w = widths[i];
      const a = ((s + w / 2) / tw - 0.5) * ac;
      ctx.save();
      ctx.translate(R * Math.sin(a), sign * (R - R * Math.cos(a)));
      ctx.rotate(a);
      if (drawStroke) { ctx.lineJoin = 'round'; ctx.miterLimit = 2; ctx.lineWidth = sbw * 2; ctx.strokeStyle = scol; ctx.strokeText(ch, 0, 0); }
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      s += w + sp;
    });
    ctx.textAlign = prevAlign; ctx.textBaseline = prevBase;
    restore();
  }

  // ---- vector mask: clip the layer to a shape (rect/ellipse/polygon), in layer-local space ----
  function addMaskShape(path, mk) {
    const mx = mk.x || 0, my = mk.y || 0, mw = mk.w || 300, mh = mk.h || 300;
    if (mk.shape === 'ellipse') {
      path.ellipse(mx, my, Math.abs(mw / 2), Math.abs(mh / 2), 0, 0, Math.PI * 2);
    } else if (mk.shape === 'polygon') {
      const n = Math.max(3, mk.sides || 5);
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + i * 2 * Math.PI / n;
        const px = mx + (mw / 2) * Math.cos(a), py = my + (mh / 2) * Math.sin(a);
        if (i === 0) path.moveTo(px, py); else path.lineTo(px, py);
      }
      path.closePath();
    } else {   // rect
      path.rect(mx - mw / 2, my - mh / 2, mw, mh);
    }
  }
  function applyMaskClip(ctx, layer) {
    const mk = layer.mask;
    if (!mk || !mk.enabled) return;
    const path = new Path2D();
    if (mk.invert) path.rect(-100000, -100000, 200000, 200000);   // everything…
    addMaskShape(path, mk);                                        // …minus the shape (evenodd) = punch-out
    ctx.clip(path, mk.invert ? 'evenodd' : 'nonzero');
  }

  // Feathered mask: clip() can't soft-edge, so render the layer to an offscreen, then composite a
  // BLURRED mask shape over it (destination-in keeps inside / destination-out punches out), and blit.
  let _maskCv = null;
  // Offscreen-plate proxies neutralize transform.opacity to 1 and multiply the REAL layer opacity back
  // at composite — but FM.layerOpacity applies opacity BEHAVIORS on top of the raw prop, so a proxy that
  // keeps the behaviors array gets the behavior delta twice (once into the plate on base 1, once in the
  // wrapper's multiply). Every plate proxy strips opacity-targeting behaviors; positional ones stay (the
  // plate bakes the full transform, which the wrapper blits 1:1).
  function sansOpacityBehaviors(layer) {
    const b = layer.behaviors;
    if (!b || !b.length) return b;
    const f = b.filter(x => !x || x.prop !== 'opacity');
    return f.length === b.length ? b : f;
  }

  function drawFeatheredMaskLayer(ctx, layer, t, scene) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    /* PW/PH project units, W/H the plate's real pixels — see plateScale. A soft-masked layer used to
     * rasterise at PROJECT resolution however small the preview was: measured 21.9 ms/frame into a
     * full-size 1080×1920 target and 19.1 ms into a 0.35 one (ratio 1.15 — flat). Masks are on a lot
     * of layers, so this was a per-layer tax the quality tier could not lift. Export is unstamped, so
     * ps is 1 and every number below is exactly what it was. */
    const PW = P.width, PH = P.height;
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, P), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    if (!_maskCv) _maskCv = document.createElement('canvas');
    const off = _maskCv; if (off.width !== W || off.height !== H) { off.width = W; off.height = H; }   // cleared below
    off.__fmRS = ps; off.__fmOX = OX; off.__fmOY = OY;   // the nested drawLayer renders through baseT
    const octx = off.getContext('2d');
    baseT(octx); octx.clearRect(OX, OY, PWp, PHp);
    octx.globalAlpha = 1; octx.globalCompositeOperation = 'source-over'; octx.filter = 'none';
    // 1) draw the layer content (no mask, full opacity, normal blend) into the offscreen
    const tmp = Object.assign({}, layer, { mask: null, blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(octx, tmp, t, scene);
    // 2) composite the blurred mask shape in the layer's transformed local space — the SAME full
    // transform the content used (step 1's drawLayer), so the soft mask lines up even with skew /
    // non-uniform scale / Z. (#7)
    octx.save();
    octx.globalCompositeOperation = layer.mask.invert ? 'destination-out' : 'destination-in';
    applyLayerTransform(octx, layer, t, scene);
    // ctx.filter is in DEVICE pixels on the plate and the current transform does not touch it, so a
    // feather written in project px follows the plate's scale. × 1 on every export.
    octx.filter = 'blur(' + (Math.max(0, layer.mask.feather || 0) * ps) + 'px)';
    octx.fillStyle = '#fff';
    const path = new Path2D(); addMaskShape(path, layer.mask); octx.fill(path);
    octx.restore();
    octx.filter = 'none'; octx.globalCompositeOperation = 'source-over';
    // 3) blit onto the main canvas with the layer's real opacity + blend
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    ctx.drawImage(off, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(off,0,0) at scale 1
    ctx.restore();
  }

  // Pen masks (layer.masks): a reveal window in PROJECT/CANVAS pixel space applied to the layer's
  // final rasterized plate (frame space — NOT the layer's local transform space). Modeled on
  // drawFeatheredMaskLayer: render the layer to an offscreen plate (pen masks removed to avoid
  // recursion; legacy layer.mask + effects + motion blur KEPT so they bake in FIRST — legacy before
  // pen, per contract), keep only the pixels inside FM.buildMaskAlpha's coverage (destination-in),
  // then blit at the layer's real opacity + blend. A layer with no enabled pen mask never reaches
  // here (the drawLayer guard skips it), so byte-identical for legacy projects.
  function hasPenMask(layer) {
    return typeof FM.buildMaskAlpha === 'function' && layer.masks && layer.masks.length &&
      layer.masks.some(function (m) { return m && m.enabled; });
  }
  /* RE-ENTRANCY. drawPenMaskLayer holds TWO buffers alive across step 1's nested drawLayer: the
   * in-flight plate, and the mask alpha it will stencil with in step 2. That nested draw re-enters
   * this very function whenever an effect renders ANOTHER layer — drawLumaMatte (line ~2732),
   * drawCompoundBlur, drawDisplaceEffect and drawMatchGrade all render their source layer with
   * `Object.assign({}, mLayer, …)`, which keeps `mLayer.masks`. With one module canvas each, the
   * inner call repainted the outer call's mask (the outer layer came out stencilled through the
   * SOURCE layer's mask shape) and left its own finished plate in the outer call's workspace (the
   * source layer's pixels surfaced underneath the outer composite). Measured on a 320×240 comp:
   * 28800 red px instead of 9600, plus 9600 px of the matte layer that should not have been on
   * screen at all.
   * Fixed BY CONSTRUCTION, the same way _mbPool and _dspPool already are: index both buffers on
   * recursion depth, so no two live calls can ever name the same canvas. maskAlphaAt() is the only
   * way this file obtains a mask alpha, so a future consumer inherits the guarantee instead of
   * having to be added to a list. */
  const _pmPool = []; let _pmDepth = 0;
  function pmSlot(d) {
    if (!_pmPool[d]) _pmPool[d] = { plate: document.createElement('canvas'), mask: document.createElement('canvas') };
    return _pmPool[d];
  }
  // `s` = project pixels per buffer pixel, so a reduced-preview plate gets a matching stencil rather
  // than a project-sized one drawn into a small buffer. Omitted (project-sized W/H) everywhere else.
  function maskAlphaAt(layer, t, W, H, d, s) {
    try { return FM.buildMaskAlpha(layer, t, W, H, pmSlot(d).mask, s); } catch (e) { return null; }
  }
  function drawPenMaskLayer(ctx, layer, t, scene) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    // PW/PH project units, W/H the plate's real pixels — see plateScale. Same flat-cost story as the
    // feathered-mask path above: 22.8 ms/frame at full size vs 21.3 ms at 0.35 before this.
    const PW = P.width, PH = P.height;
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, P), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const d = _pmDepth++;
    try {
      const maskCanvas = maskAlphaAt(layer, t, W, H, d, ps);
      // No drawable coverage (all masks empty / off) → render the layer as if it had none.
      if (!maskCanvas) { drawLayer(ctx, Object.assign({}, layer, { masks: null }), t, scene); return; }
      const off = pmSlot(d).plate; if (off.width !== W || off.height !== H) { off.width = W; off.height = H; }   // cleared below
      off.__fmRS = ps; off.__fmOX = OX; off.__fmOY = OY;   // the nested drawLayer renders through baseT
      const octx = off.getContext('2d');
      baseT(octx); octx.clearRect(OX, OY, PWp, PHp);
      octx.globalAlpha = 1; octx.globalCompositeOperation = 'source-over'; octx.filter = 'none';
      // 1) draw the layer content (pen masks off, full opacity, normal blend) into the offscreen
      const tmp = Object.assign({}, layer, { masks: null, blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
      drawLayer(octx, tmp, t, scene);
      // 2) keep only pixels inside the pen-mask alpha (frame space — no layer transform)
      octx.save();
      baseT(octx);
      octx.globalAlpha = 1; octx.globalCompositeOperation = 'destination-in'; octx.filter = 'none';
      try { octx.drawImage(maskCanvas, OX, OY, PWp, PHp); } catch (e) {}
      octx.restore();
      octx.globalCompositeOperation = 'source-over';
      // 3) blit onto the main canvas with the layer's real opacity + blend
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      try { ctx.drawImage(off, OX, OY, PWp, PHp); } catch (e) {}   // identical to drawImage(off,0,0) at scale 1
      ctx.restore();
    } finally { _pmDepth--; }
  }

  // Motion blur: average K sub-frame renders across the shutter window. A moving/rotating layer
  // smears along its motion; a static layer is unchanged. Each sample draws at 1/K opacity.
  // NOTE: this blurs the layer's TRANSFORM motion (pan/scale/rotate). It does NOT smear a video
  // clip's intrinsic subject motion — a forward video draws the same decoded frame per sub-sample
  // (per-sub-frame decode would need a full forward frame cache). Transform blur is the common use.
  // Depth-indexed pool, like _pfPool: a nested blur (a blurred layer inside a blurred group) would
  // otherwise clear the outer call's workspace mid-flight.
  const _mbPool = []; let _mbDepth = 0;
  // Returns TRUE when it drew the layer, FALSE when there was nothing to blur and the caller should
  // fall through to the ordinary single draw.
  function drawMotionBlur(ctx, layer, t, scene, mbIn) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return true;   // invisible: drawing it again would be pointless, not wrong
    // `mbIn` is the effect's params when an `objectblur` drives this; `layer.motionBlur` is the legacy
    // flag, still read so projects saved before the migration keep working (queue 335).
    const mb = mbIn || layer.motionBlur;
    // evalProp, not `mb.samples || 8`: a KEYFRAMED shutter/samples is an object, Math.round of which
    // is NaN — the sample loop then ran zero times and the layer silently vanished.
    const _num = (v, d) => { const n = FM.evalProp(v, t); return isFinite(n) ? n : d; };
    const samples = Math.max(2, Math.min(48, Math.round(_num(mb.samples, 8))));   // 48 to match the param (queue 540)
    const fps = (scene && scene.project && scene.project.fps) || 30;
    /* CEILING RAISED 1 → 4 (queue 379). Ezra: *"needs to be able to be stronger, the cranks should be
       able to crank more, currently the strongest setting is only subtle"*. A real shutter cannot stay
       open longer than a frame, and clamping to 1 was that physical honesty — which is exactly why a
       full crank looked timid. Nothing here needs to be physically honest. Default is unchanged at 0.5,
       so nothing already made moves. */
    const dt = Math.max(0, Math.min(12, _num(mb.shutter, 0.5))) / fps;   // shutter window in seconds — 12 since queue 540
    /* NOTHING MOVING → NOTHING TO BLUR. Without this, switching it on cost a flat N full renders of
     * the layer every frame whether it moved or not, and averaged N identical sub-frames back into
     * the sharp original — all of the cost, none of the effect. Returning false hands the caller
     * back to the ordinary single draw, which is byte-identical to blur-off.
     * The threshold is in DEVICE pixels (× plateScale) so a reduced preview does not blur what the
     * screen could not show anyway. */
    /* A MOVER'S MOTION IS INVISIBLE TO THE MATRIX (queue 382). layerMotionBetween compares the layer's
     * transform at two times, and Shake/Wiggle/Swing/Spin/Pulse/Drift/Orbit never touch the transform —
     * they displace the layer as they draw it. Measured: FM._layerMotionBetween returns exactly 0 for a
     * violently shaking layer. So this early-out, asked "did it move?", said no and handed a shaking
     * layer straight back to the ordinary sharp draw. A layer carrying a mover skips it. */
    const _hasMoverFx = (layer.effects || []).some(e => e && e.enabled !== false && MOVER_FX[e.type]);
    const _travel = layerMotionBetween(layer, t - dt / 2, t + dt / 2, scene);
    if (!_hasMoverFx && _travel != null && _travel * plateScale(ctx) < 0.75) return false;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = P.width, PH = P.height, ps = plateScale(ctx);

    /* RE-PROJECTION, not N renders.
     * The layer's whole placement is ONE affine matrix (applyLayerTransform + applyParentChain
     * compose nothing but translate/rotate/scale/transform and never save()), so a sub-frame is the
     * SAME picture sitting somewhere else. Rasterise the layer once at t, then push that plate
     * through D = M(tau) · M(t)⁻¹ for each slice: one drawLayer and N cheap blits instead of N full
     * renders of the layer and everything inside it.
     * It also makes "transform blur ignores the footage" true by construction rather than by
     * comment — the content is decoded once, so a reversed or frame-blended clip can no longer
     * hand a different frame to each sub-sample. */
    const Mt = layerCTM(layer, t, scene);
    if (!Mt) return false;                                   // no DOMMatrix support → no blur, never a wrong picture
    const det = Mt.a * Mt.d - Mt.b * Mt.c;
    if (!isFinite(det) || Math.abs(det) < 1e-9) return false;   // degenerate (scale 0) — nothing to smear
    let MtInv; try { MtInv = Mt.inverse(); } catch (e) { return false; }

    // Slice count follows the actual travel: a 2px move does not need 24 samples, and a whip-pan
    // wants every one it can get. 1.5 device px per slice keeps the trail continuous.
    const travelPx = (_travel == null ? 0 : _travel) * ps;
    /* Same blind spot: travelPx cannot see a mover either, so scaling the slice count by it would give
     * a violent shake the 2-slice minimum. With a mover present the user's own sample setting is used —
     * predictable, and it is the dial they reached for when they wanted more quality. */
    /* ⚠️ THE MOVER PATH IS CAPPED — queue 582. Ezra: *"I completely broke the app by adding motion blur
       a shake and tiles to an effect ... I think there's some optimisation issues"*.
       **He was right and nothing was crashing.** MEASURED at v12.97: his three effects together took
       **78.7ms a frame against 16.6ms for the same three added up** — because on this path each slice
       renders the COMPLETE stack (`m = 0` below, "Each slice is rendered complete instead"), so cost is
       samples × everything-underneath. It scaled exactly with the dial: 2 → 40.6ms, 4 → 57.5ms,
       8 → 101.8ms, 16 → **169.4ms**. On his phone that is the app dying.
       **The branch above has no travel-based cap for a good reason** — `travelPx` cannot see a mover, so
       capping by it would give a violent shake the 2-slice minimum. **But nothing replaced that cap**,
       leaving the one path where each slice is most expensive as the one path with no bound at all.
       **MOVER_SLICE_CAP is that replacement.** 6 rather than the full dial, because a SHAKE displaces
       randomly per frame rather than along a smooth arc — averaging 16 samples of noise does not look
       8× better than 4, unlike a real camera move where every slice buys visible smoothness.
       ⚠️ **THIS IS A QUALITY-FOR-SPEED TRADE AND IT IS ONE NUMBER.** He was offered the choice and has
       not answered; the entry records that he can raise it or drop the cap entirely in one word. */
    const MOVER_SLICE_CAP = 6;
    const N = _hasMoverFx ? Math.max(2, Math.min(samples, MOVER_SLICE_CAP))
                          : Math.max(2, Math.min(samples, Math.ceil(travelPx / 1.5)));

    // The plate has to hold the layer where it sits at t PLUS room for where the slices push it, or
    // the smear would be clipped at the comp edge. Margin is the travel itself, capped so a wild
    // move cannot allocate the world.
    // No margin on the mover path: nothing is re-projected there, so nothing is pushed past the comp
    // edge and there is no smear to clip. Each slice is rendered complete instead.
    const m = _hasMoverFx ? 0 : Math.min(Math.ceil((_travel == null ? 0 : _travel)) + 2, PW * 0.25);
    const EW = Math.max(1, Math.round((PW + 2 * m) * ps)), EH = Math.max(1, Math.round((PH + 2 * m) * ps));
    const d = _mbDepth++;
    try {
      if (!_mbPool[d]) _mbPool[d] = { plate: document.createElement('canvas'), acc: document.createElement('canvas') };
      const plate = _mbPool[d].plate, acc = _mbPool[d].acc;
      if (plate.width !== EW || plate.height !== EH) { plate.width = EW; plate.height = EH; }
      plate.__fmRS = ps; plate.__fmOX = -m; plate.__fmOY = -m;   // plate pixel (0,0) IS project (-m,-m)
      const pctx = plate.getContext('2d');
      pctx.setTransform(1, 0, 0, 1, 0, 0); pctx.clearRect(0, 0, EW, EH);
      baseT(pctx);
      pctx.globalAlpha = 1; pctx.globalCompositeOperation = 'source-over'; pctx.filter = 'none';
      // behaviors/wiggle are KEPT: this plate is rendered in REAL space and the delta cancels them.
      // (drawContentMotionBlur nulls them because it renders in neutral space — opposite situation.)
      /* STRIPPED BY TYPE, not just by the legacy flag. `objectblur` is deliberately NOT in POSTFX — it
         is dispatched at the wrap level like motionflow — so the recursive drawLayer below would reach
         the same dispatch, find the same effect and call this function again, forever. Nulling
         `motionBlur` alone was enough while the only route in was the flag; it is not any more. */
      const tmp = Object.assign({}, layer, { motionBlur: null, effects: (layer.effects || []).filter(e => !e || e.type !== 'objectblur'), blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
      // On the mover path the plate is re-rendered per sub-time inside the loop, so a single
      // rasterisation at `t` would only be thrown away.
      if (!_hasMoverFx) drawLayer(pctx, tmp, t, scene);

      const AW = Math.max(1, Math.round(PW * ps)), AH = Math.max(1, Math.round(PH * ps));
      if (acc.width !== AW || acc.height !== AH) { acc.width = AW; acc.height = AH; }
      acc.__fmRS = ps; acc.__fmOX = 0; acc.__fmOY = 0;
      const actx = acc.getContext('2d');
      actx.setTransform(1, 0, 0, 1, 0, 0); actx.clearRect(0, 0, AW, AH);
      actx.imageSmoothingEnabled = true; actx.imageSmoothingQuality = 'high';

      // MIDPOINT sub-times. The old endpoint-inclusive spacing double-counted the shutter boundary
      // between consecutive frames. _clipStart matters because start/duration are SYNTHETIC on a
      // flattened-group proxy.
      const cs = (layer._clipStart != null) ? layer._clipStart : (layer.start || 0);
      const lo = cs, hi = cs + (layer.duration || 0);
      let drawn = 0;
      for (let k = 0; k < N; k++) {
        const tau = t + ((k + 0.5) / N - 0.5) * dt;
        if (tau < lo || tau >= hi) continue;    // outside the clip's life — partial shutter coverage is real, so it simply contributes less
        /* TWO WAYS TO MAKE A SUB-FRAME (queue 382).
         * RE-PROJECTION (default): one plate at `t`, pushed through D = M(tau)·M(t)⁻¹. Enormously
         * cheaper, and useless for a mover — the mover's displacement sits inside that one plate and is
         * therefore identical in every slice, so re-projecting only slides the same shaken picture.
         * RE-RENDER (mover present): rasterise the layer afresh at each sub-time. The plate is drawn in
         * REAL space, so a plate made at `tau` already carries the transform AND every effect as they
         * stand at `tau` — no delta matrix is needed and D collapses to the identity. Now that the
         * dispatch is outermost, `tmp` still holds the mover, which is what makes this work at all.
         * It costs N full renders instead of one, and is reached only when the layer genuinely carries
         * a mover AND motion blur is on. The cheaper alternative — copying all seven movers'
         * displacement formulas somewhere the blur can sample them — can silently drift from the
         * effects it imitates. This cannot: it calls the effects themselves. */
        if (_hasMoverFx) {
          /* A COUNTER, because the picture cannot police the cost. The suite's "a still layer must not
           * change" control passes whether the layer is drawn once or sixteen times — sixteen identical
           * plates average back to the same picture — so a mutation making EVERY layer take this path
           * survived it. The expensive path has to be observable to be guarded. */
          FM._mbSliceRenders = (FM._mbSliceRenders || 0) + 1;
          pctx.setTransform(1, 0, 0, 1, 0, 0); pctx.clearRect(0, 0, EW, EH);
          baseT(pctx);
          pctx.globalAlpha = 1; pctx.globalCompositeOperation = 'source-over'; pctx.filter = 'none';
          drawLayer(pctx, tmp, tau, scene);
          actx.save();
          baseT(actx);
          actx.globalAlpha = 1 / N;
          actx.globalCompositeOperation = 'lighter';
          actx.drawImage(plate, 0, 0, PW, PH);
          actx.restore();
          drawn++;
          continue;
        }
        const Mk = layerCTM(layer, tau, scene);
        if (!Mk) continue;
        const D = new DOMMatrix([Mk.a, Mk.b, Mk.c, Mk.d, Mk.e, Mk.f]).multiply(MtInv);
        actx.save();
        baseT(actx);                                   // project space
        actx.transform(D.a, D.b, D.c, D.d, D.e, D.f);  // …then where this slice sits
        actx.globalAlpha = 1 / N;
        actx.globalCompositeOperation = 'lighter';     // premultiplied mean; source-over would skew partial-coverage edges opaque
        actx.drawImage(plate, -m, -m, PW + 2 * m, PH + 2 * m);
        actx.restore();
        drawn++;
      }
      if (!drawn) return false;                        // every slice fell outside the clip — let the plain draw handle it

      /* Composite in PROJECT units, like every other plate in this file (drawPenMaskLayer:1279,
       * drawPixelEffect:1531, draw3DTiltLayer:3280). This used to reset the target to the identity
       * on the claim that "acc already shares the target's pixel grid" — which it cannot, in two
       * separate ways: acc is sized from plateScale(), CAPPED at 1, so it never matches a
       * supersampled target (__fmRS up to 6 on a zoomed preview, and 1.68 on nothing more exotic
       * than a small comp on a desktop stage), and acc.__fmOX is hardcoded 0 so it never matches a
       * cropped one. Measured on a 320x240 comp into a 640x480 preview canvas: the layer sat at
       * canvas {260,180}-{379,299} unblurred and jumped to {129,90}-{190,149} — half size, top-left
       * quadrant — the moment Motion Blur was switched on. baseT plus an explicit project-sized
       * destination rect is right for EVERY target by construction rather than by case: at ps === 1
       * on an unstamped canvas (export, thumbnails, 1:1 preview) AW/AH are PW/PH and baseT is the
       * identity, so those outputs are byte-for-byte what they were. */
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(acc, 0, 0, PW, PH);
      ctx.restore();
    } finally { _mbDepth--; }
    return true;
  }
  // Repointed, not left behind (queue 335): it had ZERO callers, so if it had been left reading the
  // retired flag it would simply answer `false` forever for whoever added the first caller after this
  // change — a trap that nothing turns red for.
  FM.layerHasMotionBlur = function (layer) {
    if (!layer) return false;
    if (layer.motionBlur && layer.motionBlur.enabled) return true;   // camera, and any un-migrated layer
    return (layer.effects || []).some(e => e && e.type === 'objectblur' && e.enabled !== false);
  };

  // The per-pixel post-process effects, and a dispatcher that applies one (the outermost pass).
  // Each draw* renders a clean copy of the layer with THIS effect instance removed (recursing
  // inward through the remaining post-fx), then applies its own transform — so they compose in
  // array order regardless of type.
  const POSTFX = { filter: 1, rgbsplit: 1, pixelate: 1, posterize: 1, mirror: 1, tint: 1, threshold: 1, duotone: 1,
    solarize: 1, gamma: 1, temperature: 1, noise: 1, scanlines: 1,
    vibrance: 1, sharpen: 1, thermal: 1, dither: 1, halftone: 1,
    wave: 1, ripple: 1, twirl: 1, bulge: 1,
    edge: 1, emboss: 1, exposure: 1, fisheye: 1, squish: 1,
    kaleidoscope: 1, glitch: 1, zoomblur: 1, crt: 1,
    boxblur: 1, spinblur: 1, gradientmap: 1, colorize: 1, checker: 1, grid: 1,
    mosaic: 1, lensblur: 1, dots: 1, polarcoords: 1, bend: 1, glass: 1,
    lightglow: 1, longshadow: 1, halftonelines: 1, clouds: 1, rays: 1, stripes: 1,
    darkglow: 1, stroke: 1, smoothedges: 1, blocknoise: 1, starfield: 1, curl: 1, filmgrain: 1,
    bumpmap: 1, edgeglow: 1, contourlines: 1, grunge: 1, iridescence: 1, fractalwarp: 1,
    motionblur: 1, colorbalance: 1, highlightsshadows: 1, tiltshift: 1,   // motionblur ROUTES here still — but lands in CANVAS_FX now (GPU), its PIXEL_FX kernel is gone
    dropshadow: 1, chromaticaberration: 1, innerglow: 1, unsharpmask: 1, hextiles: 1, linstreaks: 1,
    blink: 1, flicker: 1, pulseopacity: 1, dissolve: 1, blockdissolve: 1, flashdark: 1,
    wipe: 1, radialwipe: 1, solidmatte: 1, mattechoker: 1, mattefringe: 1,
    gridrepeat: 1, linearrepeat: 1, radialrepeat: 1, mirrortile: 1,
    channelremap: 1, gradientoverlay: 1, lensflare: 1, roughenedges: 1, hexarray: 1,
    electricedges: 1, glowscan: 1, spinstreaks: 1, fractalridges: 1, smoothbevel: 1,
    zoomstreaks: 1, innerblur: 1, contourstrips: 1, innerpinch: 1, crosshatch: 1,
    bleachbypass: 1, tealorange: 1, crossprocess: 1, lightleak: 1, letterbox: 1, border: 1,
    faded: 1, nightvision: 1, sketch: 1, roundcorners: 1, liquidglass: 1,
    cube3d: 1, box3d: 1, cylinder3d: 1, sphere3d: 1, ellipsoid3d: 1, torus3d: 1, ring3d: 1,
    pyramid3d: 1, octahedron3d: 1, hexprism3d: 1, starprism3d: 1, starpoly3d: 1, heart3d: 1,
    hollowbox3d: 1, axiscross3d: 1, pagecurl: 1, fliplayer: 1, rasterextrude: 1,
    wiggle: 1, shake: 1, swing: 1, spin: 1, pulse: 1, drift: 1, orbit: 1,
    squeeze: 1, tiles: 1, motionflow: 1, particles: 1,
    softglow: 1, replacecolor: 1, spotcolor: 1, fourcolor: 1, spectralmap: 1, radialshadow: 1, voronoi: 1, tunnel: 1,
    turbulentdisplace: 1, stretchseg: 1, tileshift: 1, tilerotate: 1, palettemap: 1, lightning: 1,
    displacemap: 1, polardisplace: 1,
    touchup: 1, levels: 1, halation: 1, framestutter: 1, shockwave: 1, speedlines: 1, hslbands: 1,
    timewarp: 1, chromakeypro: 1, lightwrap: 1, dispersion: 1, vhstape: 1, compresscrunch: 1, temporaldenoise: 1, lensdistort: 1, pixelsort: 1, lumamatte: 1, compoundblur: 1, matchgrade: 1 };
  // Bracket lookups below are bare (POSTFX[type]), so an inherited key like 'toString' would read as
  // a truthy hit and route a junk effect into the pixel path. Cut the prototype off — own keys only.
  Object.setPrototypeOf(POSTFX, null);
  // vignette is deliberately NOT in POSTFX: media layers draw it inline over the clip's own (cropped)
  // bounds, and that behaviour must not change. Non-media layers route it through the pixel path via
  // the explicit check in drawLayer (it renders comp-space there — see PIXEL_FX.vignette).
  function applyPostFx(ctx, layer, t, scene, fx) {
    const p = fx.params || {};
    if (fx.type === FM.FX_CONTAINER) return drawFilterContainer(ctx, layer, t, scene, fx);
    if (fx.type === 'rgbsplit') return drawRgbSplit(ctx, layer, t, scene, FM.evalProp(p.amount, t) || 0, fx);
    if (fx.type === 'pixelate') return drawPixelate(ctx, layer, t, scene, FM.evalProp(p.size, t) || 1, fx);
    if (fx.type === 'posterize') return drawPosterize(ctx, layer, t, scene, FM.evalProp(p.levels, t) || 5, fx);
    if (fx.type === 'mirror') return drawMirror(ctx, layer, t, scene, p.mode || 0, fx, p.position == null ? 50 : FM.evalProp(p.position, t));
    // fall back to the CATALOG default when a param is absent (older project / imported node): a raw
    // evalProp(undefined) returns 0, so Threshold at level 0 turned every pixel solid white, etc.
    if (fx.type === 'tint') return drawTint(ctx, layer, t, scene, p.amount == null ? 1 : FM.evalProp(p.amount, t), p.color || '#ff3366', fx);   // catalog def is 1 (matches the inspector slider + a fresh makeInstance)
    if (fx.type === 'threshold') return drawThreshold(ctx, layer, t, scene, p.level == null ? 0.5 : FM.evalProp(p.level, t), fx);
    if (fx.type === 'duotone') return drawDuotone(ctx, layer, t, scene, p.amount == null ? 1 : FM.evalProp(p.amount, t), p.color || '#241a52', p.color2 || '#ff9e5e', fx);
    // Squish needs a plate BIGGER than the frame (the off-canvas part is the part that gets squashed
    // back in) and the layer's own alpha edges, so it cannot ride the generic WARP_FX path. See drawSquish.
    if (fx.type === 'squish') return drawSquish(ctx, layer, t, scene, fx);
    // displacement maps: warp by another layer's pixels (own render path — needs the map image)
    if (fx.type === 'lumamatte') return drawLumaMatte(ctx, layer, t, scene, fx);
    if (fx.type === 'compoundblur') return drawCompoundBlur(ctx, layer, t, scene, fx);
    if (fx.type === 'matchgrade') return drawMatchGrade(ctx, layer, t, scene, fx);
    if (fx.type === 'displacemap') return drawDisplaceEffect(ctx, layer, t, scene, fx, false);
    if (fx.type === 'polardisplace') return drawDisplaceEffect(ctx, layer, t, scene, fx, true);
    // generic per-pixel colour/texture effects
    if (PIXEL_FX[fx.type]) return drawPixelEffect(ctx, layer, t, scene, fx, PIXEL_FX[fx.type]);
    // generic geometric warps
    if (WARP_FX[fx.type]) return drawWarpEffect(ctx, layer, t, scene, fx, WARP_FX[fx.type]);
    // canvas-composited effects (3D mesh solids, Move/Transform motion, tiles/extrude)
    if (CANVAS_FX[fx.type]) return drawCanvasEffect(ctx, layer, t, scene, fx, CANVAS_FX[fx.type]);
  }

  // Generic per-pixel effect: render the layer clean to an offscreen (this fx removed so the rest still
  // compose), run a pixel function over the ImageData, then draw it back with the layer's opacity/blend.
  // Each pixel fn mutates `d` (RGBA bytes) in place; gets (d, W, H, P) where P = evaluated params.
  // Scratch buffers are a DEPTH-INDEXED pool: stacking two pixel effects re-enters this function
  // (the inner drawLayer renders the remaining effects), and a single shared pair made the inner
  // call clear/draw the OUTER call's workspace — a ghost of the un-effected layer under the result.
  /* ---- PREVIEW EFFECT RESOLUTION ------------------------------------------------------------
   * Effect plates used to be allocated at PROJECT resolution no matter what the preview canvas
   * actually was. That quietly disconnected the adaptive playback-quality tier from the thing that
   * dominates a frame: the getImageData / per-pixel scan / putImageData round trip runs over the
   * plate, not the canvas. So shrinking the canvas during playback bought almost nothing.
   * Measured before this change — one layer, three effects, 1080x1920 comp:
   *     into a 1080x1920 target  34.77 ms/frame
   *     into a  270x480 target   32.10 ms/frame   (16x fewer canvas pixels, 7% cheaper)
   * Plates now follow the target's scale, so the tier does what it was written to do.
   *
   * CAPPED AT 1, deliberately. Zoomed in, the preview canvas is SUPERSAMPLED (__fmRS up to 4);
   * matching that would make effects up to 16x slower than they have ever been. At scale 1 every
   * dimension below is exactly the value it was, the stamp resolves to 1, and the blit's explicit
   * destination rect equals the plate's own size — so a 1:1 preview, every export, and every
   * thumbnail (all unstamped canvases) stay byte-identical.
   *
   * The cost is that effects measured in PIXELS (grain size, scanline pitch, tile size) scale with
   * the plate, so they read slightly differently in a reduced preview. That is the same trade the
   * quality tier already makes and it never reaches the export. */
  function plateScale(ctx) { return Math.min(1, ctx.canvas.__fmRS || 1); }

  /* ---- THE REGION A NESTED PLATE SHOULD COVER (queue 323) ---------------------------------------
   * Every per-layer pass in this file renders a clean copy of the layer into a plate, does something
   * to it, and composites it back. Each of them sized that plate from the COMP and pinned its origin
   * at project (0,0) — right whenever the pass is drawing into the comp, wrong whenever it is drawing
   * into something bigger.
   * SOMETHING BIGGER EXISTS, AND IT IS SQUISH. It renders the layer into a plate PADDED past every
   * wall, because the part hanging outside the frame is the part it squashes back in — then draws the
   * layer into that plate with all its OTHER effects applied, and each of those allocated a comp-sized
   * plate INSIDE the padded one and clipped the overhang away. Ezra: *"if a shake makes it move the
   * squish doesn't do anything"*.
   * The target already carries its extent and origin (`__fmOX`/`__fmOY`, project units, negative when
   * the plate reaches left or up past the comp). Inheriting them is the whole fix.
   * WHEN NOTHING IS NESTED THIS RETURNS EXACTLY THE OLD NUMBERS — the comp canvas is comp-sized with a
   * zero origin — which is what makes it safe in front of every effect in the app. */
  function nestedPlate(ctx, proj) {
    const ps = plateScale(ctx);
    const OX = ctx.canvas.__fmOX || 0, OY = ctx.canvas.__fmOY || 0;
    const W = Math.max(1, ctx.canvas.width || Math.round(proj.width * ps));
    const H = Math.max(1, ctx.canvas.height || Math.round(proj.height * ps));
    return { ps: ps, OX: OX, OY: OY, W: W, H: H, PWp: W / ps, PHp: H / ps };
  }

  /* The UNCAPPED companion, for the handful of lengths that are not plate dimensions (v6.16).
   *
   * The cap above is right for a PLATE — a supersampled plate is a memory and CPU multiplier for
   * detail nobody sees, which is the whole argument in the block above this. It is WRONG for a length
   * written into `ctx.filter` or `ctx.shadow*`. Those are DEVICE pixels on the TARGET canvas: the
   * current transform does not touch them (that is what the spec says, and it is what Chrome does),
   * so the number needed to express "8 project pixels" is 8 x the target's REAL scale, capped at
   * nothing. Where __fmRS exceeded 1 the two disagreed and the filter came out 1/__fmRS too small.
   *
   * Measured on a 2x target before the fix: blur 38% weaker and glow 33% weaker than the same frame
   * rendered at 1:1. That is a preview/export mismatch on a zoomed-in canvas — you were being shown
   * less blur than you would get — and it is also what stopped the effect thumbnails from simply
   * being rendered at a higher resolution.
   *
   * Nothing that renders at 1:1 can change: every export canvas is exactly project-sized, so
   * __fmRS === 1 and this returns exactly what plateScale returns. Do NOT reach for this anywhere
   * a PLATE is being sized — see the 48-effect wreckage measured when the cap was lifted globally. */
  function renderScale(ctx) { const s = ctx.canvas.__fmRS; return (s > 0 && isFinite(s)) ? s : 1; }

  /* The anchor is deliberately read as a RAW NUMBER everywhere in the compositor — never through
     FM.evalProp — and the inspector withholds the ◆ button for it because of exactly that. Nothing
     enforced the contract, though: the AI op path advertised anchorX/anchorY as keyframeable and
     wrote `transform.anchorX = {kf:[…]}` straight onto the layer, and an imported project could
     carry the same object. `-sw * {kf:[…]}` is NaN, so the whole traced path is NaN and the layer
     draws NOTHING — measured at 6000 lit pixels before and 0 after, with no exception thrown to
     explain it, and the {kf} object serialises into the save so the layer stays gone across reloads.
     One guarded read, used at every site, turns that from permanent loss into a no-op. */
  function anchorX(tr) { const v = tr && tr.anchorX; return (typeof v === 'number' && isFinite(v)) ? v : 0.5; }
  function anchorY(tr) { const v = tr && tr.anchorY; return (typeof v === 'number' && isFinite(v)) ? v : 0.5; }

  /* ---- BOUNDED PIXEL EFFECTS -----------------------------------------------------------------
   * Two effects DRAW A FRAME rather than grade what is already there: Letterbox lays black bars,
   * Border Frame lays a coloured ring. Both write pixels the layer never drew, and both used to do
   * it against the PLATE's edges — and drawPixelEffect's plate is the size of the PROJECT, not of
   * the layer (see PW/PH below). So `bar = H * size/100` measured the FRAME's height and the ring
   * hugged the FRAME's border, whatever the layer was. Each kernel then ran
   *     if (d[i + 3] < 255) d[i + 3] = 255;
   * over that region, manufacturing opaque coverage on pixels the layer never touched, and line
   * "ctx.drawImage(pB, 0, 0, PW, PH)" blits the plate at the layer's own z with source-over — so
   * the manufactured pixels ERASED every layer underneath. Same mechanism as the Fill Behind bug
   * fixed in v6.15, one level up the stack.
   *
   * Measured on a 320x240 comp with a full-frame green layer below, before this change:
   *     Letterbox size 14 on a 40x40 speck   left 71.1% of the layer below alive, lit 67.9% of the
   *                                          empty background ring; at size 30, 38.7% / 82.1%
   *     Border  width 10 on a 40x40 speck    left 85.6% alive, lit 84.0% of the ring
   * and the damage did NOT scale with the layer — a 200x70 band did the same harm as the speck,
   * because the bars and the ring were placed against the frame either way. Border Frame was worse
   * than trespass: it changed 0.0% of its OWN layer at every size below full-frame, i.e. it drew
   * the ring somewhere the layer was not.
   *
   * DELETING THE ALPHA LINE IS THE TRAP, not the fix. With it gone the erasure stops (measured:
   * layer below back to 100%, ring 0%) but Border Frame still changes 0.0% of its own layer at
   * every size — a total no-op. That is exactly the Magnify Background mistake this codebase has
   * already shipped and reverted once. "Erases layers below" must not become "does nothing".
   *
   * THE FIX IS BOUNDS. An effect belongs to the layer it is attached to, like every other effect
   * here — Stroke strokes the layer, Rounded Corners rounds the layer. Bound these two to the
   * layer's own box and they finally frame the thing they are on, and as a side-effect they cannot
   * reach anything else: paint confined to the layer's footprint cannot overwrite the composite.
   *
   * WHICH BOX. alphaBBox, the same scan Rounded Corners asks for by name because it masks EXACTLY
   * at the content edge (:3630) — so a layer carrying both agrees with itself. NOT alphaBBoxFast
   * (its ~12px slack would float the border off the layer) and NOT layer geometry, which is blind
   * to the rest of the stack: effects bake in array order, so a Letterbox stacked above a Glow must
   * bar the GLOWED picture, and only the alpha scan follows the pixels. Its `> 8` threshold is the
   * generous end of a soft edge, which is what we want — a border AROUND a feather reads as a
   * frame, one that bisects it reads as a mistake. (Change that threshold and three effects move.)
   *
   * COST: the scan mostly pays for itself, because bounding the kernel stops it walking the whole
   * frame. Median ms added to a full renderScene of a 1080x1920 comp with one 300x300 layer, three
   * runs of 25 frames each, shipped vs bounded:
   *     Letterbox  4.4 -> 4.1   (break-even inside the noise: 3.9/4.4/4.6 against 4.0/4.6/4.1)
   *     Border     5.5 -> 4.0   (consistently cheaper: 5.3/5.5/6.2 against 3.9/4.0/4.0)
   * Border wins outright because its old loop ran an `if` over every pixel in the frame to write a
   * ring of about 60k; the new one only visits the layer. Letterbox's old loop already `continue`d
   * the middle rows, so there was less to win back and the scan roughly cancels it.
   * (Measure this with the effect path WARMED. Timing a cold first effect render reports the
   * bounded build 1.6ms slower, which is JIT and the plate-pool allocation, not the change.) */
  /* Effects that move the WHOLE layer rather than rearranging pixels inside it (queue 323). Squish
     pads its plate for these, because the transform matrix it otherwise measures cannot see them. */
  const MOVER_FX = { wiggle: 1, shake: 1, swing: 1, spin: 1, pulse: 1, drift: 1, orbit: 1 };
  Object.setPrototypeOf(MOVER_FX, null);   // own keys only — see POSTFX
  const BOUNDED_FX = { letterbox: 1, border: 1 };
  Object.setPrototypeOf(BOUNDED_FX, null);   // own keys only — see POSTFX
  /* Does the layer's own alpha ACTUALLY occupy the plate's edge row or column? Four direct scans of
   * the four edge lines, at alphaBBox's own `> 8` threshold so the two agree on what counts as
   * content. No stride, no pad, nothing inferred — this reads the very pixels the question is about.
   *
   * It exists because the snap in fxBounds below cannot be answered from a padded, strided box, and
   * two attempts to answer it from one both shipped the same bug. See the note there.
   *
   * COST: at most 2(W + H) alpha reads — and it early-exits the moment all four edges are known,
   * which on the full-frame case is the first pixel of each loop. Against the W*H/4 that alphaBBox
   * spends on this same buffer one line above, that is 6,000 reads against 518,400 on a 1080x1920
   * plate: under 1.2% of a scan we pay for regardless. Measured end-to-end (1080x1920 comp, one
   * 300x300 layer, median of 3 runs x 25 WARMED frames — cold frames time JIT and the plate-pool
   * allocation, not this — ms per full renderScene, without this scan -> with it):
   *     Letterbox  3.5 -> 3.6      Border  3.5 -> 3.4      Vignette (control) 5.7 -> 6.0
   * The control moved further than either effect under test, so the cost is under the noise floor.
   * This is why the four edge lines are read directly instead of calling alphaBBoxExact, which
   * answers the same question exactly but walks the empty rows above the layer to do it — up to a
   * full W*H pass, 345x the reads on that plate, for no better an answer. */
  function fxTouchesEdge(d, W, H) {
    let l = false, r = false, t = false, b = false;
    const bot = (H - 1) * W * 4, rgt = (W - 1) * 4;
    for (let x = 0; x < W; x++) {
      if (!t && d[x * 4 + 3] > 8) t = true;
      if (!b && d[bot + x * 4 + 3] > 8) b = true;
      if (t && b) break;
    }
    for (let y = 0; y < H; y++) {
      const row = y * W * 4;
      if (!l && d[row + 3] > 8) l = true;
      if (!r && d[row + rgt + 3] > 8) r = true;
      if (l && r) break;
    }
    return { l: l, r: r, t: t, b: b };
  }
  function fxBounds(d, W, H) {
    let x0, y0, x1, y1;
    const bb = alphaBBox(d, W, H);
    if (bb) {
      x0 = bb.x + 2; y0 = bb.y + 2;                              // strip alphaBBox's 2px pad, exactly as roundcorners does at :4864
      x1 = bb.x + bb.w - 2; y1 = bb.y + bb.h - 2;                // …and these are the EXCLUSIVE far edges
    } else {
      /* alphaBBox samples every 2nd ROW and every 2nd COLUMN, so a layer under 2 plate px thick
       * that happens to land entirely on odd lines reads as "drew nothing" — a hairline divider, a
       * text underline, any 1px rule, and any thin layer at all once a reduced preview plate has
       * shrunk it into that band. Retry exactly instead of giving up. The full pass only ever runs
       * where the strided scan already found zero, so it costs nothing that was being saved, and it
       * is the difference between a hairline getting its frame and a hairline being dropped. */
      const ex = alphaBBoxExact(d, W, H);
      if (!ex) return null;                                      // the layer drew nothing: no bounds, no effect
      x0 = ex.x; y0 = ex.y; x1 = ex.x + ex.w; y1 = ex.y + ex.h;  // exact bounds carry no pad to strip
    }
    /* SNAP to any frame edge the layer's content genuinely reaches. The snap is load-bearing for
     * backward compatibility: on a full-frame layer alphaBBox clamps at 0 and W-1, so stripping the
     * pad would inset the box by 2px and every existing full-frame Letterbox/Border would shift.
     * With the snap a full-frame layer's box IS the frame and the output is byte-identical.
     *
     * ASK THE PIXELS, DO NOT INFER FROM THE BOX. This line has now been wrong twice, both times by
     * trying to read "reaches the edge" out of alphaBBox's result:
     *   1. `x0 <= 4` — a tolerance in PLATE pixels, so it scaled with the plate while a layer's real
     *      margin did too. A 300x220 layer in a 320x240 comp has a 10px margin at scale 1 (correct,
     *      no snap) but 3.5px on the 0.35 preview plate, which slipped under 4 and was promoted to
     *      full-frame: survival 31.6% (Letterbox) / 0.0% (Border) at rs 0.35 against 100% at scale 1.
     *   2. `bb.x === 0` — exact about the wrong quantity. alphaBBox PADS its result by 2 and SAMPLES
     *      ON A STRIDE OF 2, so bb.x collapses to 0 for any content whose true edge is 1 or 2 plate
     *      px in (2.8 with a soft edge, since a partly-covered pixel still clears the `> 8` test),
     *      and bb.x + bb.w hits W for content stopping 1px short. Those margins are not exotic:
     *      scale a full-frame video a few project px inside the frame — an ordinary thing to do —
     *      and at rs 0.35 the inset lands inside that band. Measured on the tree before this line
     *      changed: 12 of 183 swept configurations still painted outside the layer, up to 1116 stray
     *      pixels, and at rs 0.5 with a 2px inset the layer below survived 0.0%.
     * The pad and the stride are exactly the information alphaBBox throws away, so no reading of its
     * output can recover it. fxTouchesEdge above answers the question from the edge pixels instead,
     * which is exact by construction and costs ~1% of the scan already being done.
     *
     * Snapping only ever WIDENS the box, and only to a line where content was just found, so the
     * box stays inside the layer's true bounds — which is the property that stops these two effects
     * reaching the composite underneath. Verified over a 192-configuration sweep (16 subjects x 4
     * effect variants x 3 plate scales): zero pixels painted outside the layer's box, against 32
     * failing configurations and 17,079 stray pixels when the snap is put back on `bb.x === 0`. */
    const e = fxTouchesEdge(d, W, H);
    if (e.l) x0 = 0;
    if (e.t) y0 = 0;
    if (e.r) x1 = W;
    if (e.b) y1 = H;
    if (x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  const _pfPool = [];
  let _pfDepth = 0;
  function drawPixelEffect(ctx, layer, t, scene, fx, fn) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    // PW/PH are project units (what everything DRAWS in); W/H are the plate's real pixels (what the
    // pixel fn indexes). They are the same number at scale 1.
    const PW = proj.width, PH = proj.height;
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const d = _pfDepth++;
    try {
      if (!_pfPool[d]) _pfPool[d] = { A: document.createElement('canvas'), B: document.createElement('canvas') };
      const pA = _pfPool[d].A, pB = _pfPool[d].B;
      // Only resize when the comp dims actually change — reassigning width/height every frame reallocates
      // the backing buffer (full-res, per effect, per frame). A is cleared below; B is fully overwritten
      // by putImageData, so skipping the realloc keeps them correct. (Guard pattern as at :1512,:1686.)
      if (pA.width !== W || pA.height !== H) { pA.width = W; pA.height = H; }
      if (pB.width !== W || pB.height !== H) { pB.width = W; pB.height = H; }
      pA.__fmRS = ps; pA.__fmOX = OX; pA.__fmOY = OY;   // the nested drawLayer renders through baseT, and a nested effect inherits this scale
      const actx = pA.getContext('2d');
      baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
      actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
      const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
      drawLayer(actx, tmp, t, scene);
      const img = actx.getImageData(0, 0, W, H);
      // Effects that DRAW a frame get the layer's own box (plate pixels) as a 7th argument — see
      // BOUNDED_FX above. Everything else is a grade and keeps the whole plate, unchanged.
      let bb = null;
      const bounded = !!BOUNDED_FX[fx.type];
      if (bounded) bb = fxBounds(img.data, W, H);
      /* No box means the layer really is empty, so there is nothing to frame and the KERNEL is
       * skipped — but the layer is still blitted below, unchanged. Skipping the blit as well
       * (an early `return` here) does not leave a layer unframed, it DELETES the layer from the
       * composite: it drops the one drawImage that puts this layer on screen. Measured before this
       * line was split: 39 of 240 thin-layer configurations vanished outright at ordinary preview
       * scales, and a 1px layer on an odd plate row vanished at scale 1 too, i.e. in the export. */
      // resolveFxColors: an animated colour is an OBJECT and 39 kernels read colours as strings (queue 555)
      if (!bounded || bb) fn(img.data, W, H, resolveFxColors(fx.params || {}, t), t, ps, bb);   // ps: effects sized in ABSOLUTE pixels multiply by it so a reduced plate still matches the export
      pB.getContext('2d').putImageData(img, 0, 0);
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(pB, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(pB,0,0) at scale 1
      ctx.restore();
    } finally { _pfDepth--; }
  }

  /* ---- FILTER CONTAINER (queue 113, step 3) ---------------------------------------------------
   *
   * A filter holds effects and has one Strength that fades the whole group. Two things about how.
   *
   * STRENGTH IS A CROSS-FADE, NEVER A PARAMETER SCALE. The obvious reading of "turn it down" is to
   * multiply the children's params, and that is wrong in three separate ways: a param slot holds
   * either a number or a keyframe list, so scaling a keyframed child means rewriting its keyframes in
   * place — destructive, and not reversible at strength 1; the params are heterogeneous (px radii,
   * degrees, 0..1 amounts, colour strings, mode integers), and half a hue rotation is not half the
   * effect while half a colour string is meaningless; and scaling Mirror's mode integer corrupts the
   * look rather than weakening it. So: render the stack WITH the children, render it WITHOUT, and mix.
   *
   * AND IT IS A REAL MIX, not "draw the filtered plate over the unfiltered one at alpha s". The house
   * pattern elsewhere (CANVAS_FX.liquidglass) composites source-over, which equals a lerp only where
   * the top plate is opaque — so on anything with soft edges, or with a key or a matte among the
   * children, the two disagree. Drawing A at (1-s) onto a cleared plate and then B at s with 'lighter'
   * adds premultiplied values, giving A*(1-s) + B*s in colour AND alpha, which is the actual mix.
   * NOTE the group-unit path is NOT the precedent it looks like: a group blits over the scene below
   * with no copy of its own input underneath, so its alpha 0 HIDES the layer. A filter at strength 0
   * must show the layer unfiltered. Same shape, opposite zero.
   *
   * Both ends skip the plates entirely, so they are byte-identical to the flat cases rather than
   * merely close to them: strength 0 draws the layer with the filter simply absent, and strength 1
   * draws it with the children standing exactly where the filter stood. */
  const _fcPool = [];
  let _fcDepth = 0;
  const FC_MAX_DEPTH = 4;   // capped, unlike the older pools — see FILTERS-DESIGN.md §3
  function drawFilterContainer(ctx, layer, t, scene, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const all = layer.effects || [];
    const idx = all.indexOf(fx);
    const rest = all.filter(e => e !== fx);
    /* A container inside a container is refused here as well as in the data, so a hand-edited file
     * cannot make this re-enter itself.
     * The `enabled` half is a PERF short-circuit, not a correctness guard, and the comment says so
     * because no test can tell the difference: the stack loop in drawLayer already drops disabled
     * effects, so a switched-off child renders nothing either way. What this buys is the case where
     * EVERY child is off — kids is then empty, which takes the cheap early-out below instead of
     * building a spliced stack and walking it to draw the same pixels. */
    const kids = (Array.isArray(fx.effects) ? fx.effects : []).filter(e => e && e.enabled !== false && e.type !== FM.FX_CONTAINER);
    const spliced = idx < 0 ? rest.concat(kids) : all.slice(0, idx).concat(kids, all.slice(idx + 1));
    const asLayer = list => Object.assign({}, layer, { effects: list });
    const s = clamp01(fx.params && fx.params.strength != null ? FM.evalProp(fx.params.strength, t) : 1);

    if (s <= 0 || !kids.length) return drawLayer(ctx, asLayer(rest), t, scene);
    if (s >= 1 || _fcDepth >= FC_MAX_DEPTH) return drawLayer(ctx, asLayer(spliced), t, scene);

    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height;
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const d = _fcDepth++;
    try {
      if (!_fcPool[d]) _fcPool[d] = { A: document.createElement('canvas'), B: document.createElement('canvas'), M: document.createElement('canvas') };
      const P = _fcPool[d];
      ['A', 'B', 'M'].forEach(k => { if (P[k].width !== W || P[k].height !== H) { P[k].width = W; P[k].height = H; } });
      // Blend mode and opacity are neutralised on the plates and re-applied once on the blit, exactly
      // as drawPixelEffect does — otherwise the layer's opacity is applied twice and its blend mode
      // fires against the plate instead of against the scene.
      const plate = (cv, list) => {
        cv.__fmRS = ps; cv.__fmOX = OX; cv.__fmOY = OY;   // a nested effect inherits this scale
        const c = cv.getContext('2d');
        baseT(c); c.clearRect(OX, OY, PWp, PHp);
        c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.filter = 'none';
        drawLayer(c, Object.assign({}, layer, {
          blendMode: 'normal', effects: list, behaviors: sansOpacityBehaviors(layer),
          transform: Object.assign({}, layer.transform, { opacity: 1 }),
        }), t, scene);
      };
      plate(P.A, rest);        // the layer as if the filter were not there
      plate(P.B, spliced);     // …and as if its children were simply part of the stack
      const m = P.M.getContext('2d');
      m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, W, H); m.filter = 'none';
      m.globalCompositeOperation = 'source-over'; m.globalAlpha = 1 - s; m.drawImage(P.A, 0, 0);
      m.globalCompositeOperation = 'lighter';     m.globalAlpha = s;     m.drawImage(P.B, 0, 0);
      m.globalAlpha = 1; m.globalCompositeOperation = 'source-over';
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(P.M, OX, OY, PWp, PHp);
      ctx.restore();
    } finally { _fcDepth--; }
  }

  // Per-pixel effect functions. Each mutates the RGBA byte array in place. Read params via FM.evalProp.
  /* ---- DISTANCE FIELDS, for Stroke (EFFECTS-PLAN's last high-impact row) -----------------------
   * The shipped stroke is a separable BOX dilation, which is Chebyshev distance and therefore square
   * by construction — an inside or centred outline and a round corner were both unreachable, not
   * because nobody had wired a slider but because the shape of the maths does not admit them.
   * All three controls fall out of one thing: the distance from every pixel to the nearest seed. With
   * that, "outside" is a band in the background field, "inside" is a band in the complement's field,
   * "centred" is half a band in each, and softness is just where you stop — no extra machinery.
   * Both transforms below are EXACT and O(pixels). Approximations were not worth it: a chamfer
   * approximation to Euclidean is visibly lumpy on a big circle, which is precisely the artwork a
   * round stroke exists for. */

  // Exact 1D squared Euclidean DT (Felzenszwalb & Huttenlocher) — the lower envelope of the parabolas
  // f(q) + (x-q)^2. v/z are scratch (parabola vertices and their intersection bounds).
  function edt1d(f, n, out, v, z) {
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const dq = q - v[k]; out[q] = dq * dq + f[v[k]];
    }
  }
  // Distance from every pixel to the nearest pixel where seed[i] is 1. euclid=false gives CHEBYSHEV,
  // via the all-ones chamfer, whose forward+backward raster passes are exact for that metric (it is
  // only the EUCLIDEAN chamfer that is an approximation). Returns a Float32Array of real distances.
  function distanceField(seed, W, H, euclid) {
    const N = W * H, INF = 1e12, out = new Float32Array(N);
    if (!euclid) {
      for (let i = 0; i < N; i++) out[i] = seed[i] ? 0 : INF;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!out[i]) continue;
        let m = out[i];
        if (x > 0 && out[i - 1] + 1 < m) m = out[i - 1] + 1;
        if (y > 0) { if (out[i - W] + 1 < m) m = out[i - W] + 1;
          if (x > 0 && out[i - W - 1] + 1 < m) m = out[i - W - 1] + 1;
          if (x < W - 1 && out[i - W + 1] + 1 < m) m = out[i - W + 1] + 1; }
        out[i] = m; }
      for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x;
        let m = out[i];
        if (x < W - 1 && out[i + 1] + 1 < m) m = out[i + 1] + 1;
        if (y < H - 1) { if (out[i + W] + 1 < m) m = out[i + W] + 1;
          if (x < W - 1 && out[i + W + 1] + 1 < m) m = out[i + W + 1] + 1;
          if (x > 0 && out[i + W - 1] + 1 < m) m = out[i + W - 1] + 1; }
        out[i] = m; }
      return out;
    }
    const maxD = Math.max(W, H), f = new Float64Array(maxD), r = new Float64Array(maxD);
    const v = new Int32Array(maxD), z = new Float64Array(maxD + 1);
    for (let x = 0; x < W; x++) {                      // columns first
      for (let y = 0; y < H; y++) f[y] = seed[y * W + x] ? 0 : INF;
      edt1d(f, H, r, v, z);
      for (let y = 0; y < H; y++) out[y * W + x] = r[y];
    }
    for (let y = 0; y < H; y++) {                      // then rows, over the column result
      const row = y * W;
      for (let x = 0; x < W; x++) f[x] = out[row + x];
      edt1d(f, W, r, v, z);
      for (let x = 0; x < W; x++) out[row + x] = Math.sqrt(r[x]);   // squared -> real distance
    }
    return out;
  }

  /* ONE REUSED SCRATCH FOR THE "copy the frame, then read it while you overwrite it" PATTERN
     (queue 474, v11.76). Sixteen kernels open with `d.slice()` — a fresh 5.6 MB Uint8ClampedArray at
     1080x1350, allocated and thrown away on EVERY invocation.
     MEASURED at that size: `slice()` costs 1.59ms; copying into a buffer that already exists costs
     **0.24ms**. Over the 24 effects in Ezra's own slow reading that is 32ms of the 294 — but the bigger
     number is the garbage: **133 MB of throwaway allocation per frame**, which on a phone is collected
     in pauses, and a pause is exactly what "playback is a buggy mess while scrubbing is fine" feels like.
     SAFE because every one of the sixteen only ever READS its copy — checked, not assumed: none of them
     writes into it, and the kernels run one after another, never nested. Kernels that keep two or three
     copies (boxblur, unsharpmask, sketch) are deliberately left alone; one shared buffer cannot serve two
     live copies at once and quietly returning the same array to both would corrupt the picture.
     The buffer only ever GROWS, so alternating plate sizes cannot thrash it: `set` writes d.length bytes
     at offset 0 and nothing reads past that. */
  let _fxScratch = null;
  function fxSrc(d) {
    if (!_fxScratch || _fxScratch.length < d.length) _fxScratch = new Uint8ClampedArray(d.length);
    _fxScratch.set(d);
    return _fxScratch;
  }
  FM._fxScratchInfo = function () { return { bytes: _fxScratch ? _fxScratch.length : 0 }; };   // suite seam

  /* ONE PIXEL, ONE BLEND MODE (queue 537). The eight modes Ezra's ask implies — "screen for glows,
     multiply for burns, overlay/soft-light for a colour cast, hard-light for a look".
     `src` is what the effect wants to paint, `dst` is what the layer already has, both 0-255. Returns the
     blended value BEFORE the effect's own Amount mixes towards it, so Amount stays a strength and does
     not change the character of the mode.
     Kept as a shared function rather than inlined: it is the same arithmetic every future effect that
     gains blend modes will want, and eight formulas copied twice is eight chances to get one wrong.
     Soft Light is the W3C/AnotherApp5 curve rather than the cheap `2*s*d` approximation, because the cheap
     one is visibly wrong in the shadows — which is exactly where a soft-light colour cast is used. */
  function fxBlendPx(mode, src, dst) {
    var s = src / 255, dv = dst / 255, r;
    switch (mode) {
      case 1: r = s * dv; break;                                            // Multiply
      case 2: r = 1 - (1 - s) * (1 - dv); break;                            // Screen
      case 3: r = dv <= 0.5 ? (2 * s * dv) : (1 - 2 * (1 - s) * (1 - dv)); break;   // Overlay
      case 4: {                                                             // Soft Light (W3C)
        var g = dv <= 0.25 ? ((16 * dv - 12) * dv + 4) * dv : Math.sqrt(dv);
        r = s <= 0.5 ? dv - (1 - 2 * s) * dv * (1 - dv) : dv + (2 * s - 1) * (g - dv);
        break;
      }
      case 5: r = s <= 0.5 ? (2 * s * dv) : (1 - 2 * (1 - s) * (1 - dv)); break;    // Hard Light
      case 6: r = s + dv; break;                                            // Add
      case 7: r = Math.abs(s - dv); break;                                  // Difference
      default: r = s;                                                       // Normal
    }
    r *= 255;
    return r < 0 ? 0 : (r > 255 ? 255 : r);
  }

  const PIXEL_FX = {
    levels: function (d, W, H, p, t) {
      const ch = Math.round(FM.evalProp(p.channel, t) || 0);
      const inB = p.inblack == null ? 14 : FM.evalProp(p.inblack, t);
      const inW = p.inwhite == null ? 236 : FM.evalProp(p.inwhite, t);
      const gam = Math.max(0.05, p.gamma == null ? 1 : FM.evalProp(p.gamma, t));
      const outB = p.outblack == null ? 0 : FM.evalProp(p.outblack, t);
      const outW = p.outwhite == null ? 255 : FM.evalProp(p.outwhite, t);
      const lut = levelsLUT(inB, inW, gam, outB, outW);
      if (ch <= 0) {
        for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
      } else {
        // One channel only — the move that kills a colour cast, because you can set that channel's
        // own black point where the cast actually starts.
        const o = ch - 1;
        for (let i = o; i < d.length; i += 4) d[i] = lut[d[i]];
      }
    },
    /* Lens Distortion — the real thing: a radial polynomial r' = r(1 + k1·r² + k2·r⁴), sampled
     * backwards from the destination so there are no holes. Fisheye and Pinch/Bulge are ad-hoc
     * curves; this one inverts properly, so a NEGATIVE k1 straightens wide-angle footage instead of
     * just bending it the other way.
     *
     * Written as a pixel pass rather than a WARP_FX because the chromatic half needs a DIFFERENT
     * sample point per channel, and the warp path returns one [x, y] for all three. The fringing
     * scales with r, so it is zero at the centre and strongest at the corners — which is what real
     * glass does, and what the shipped Chromatic Aberration (uniform across the frame) cannot. */
    lensdistort: function (d, W, H, p, t) {
      const k1 = p.k1 == null ? 0.18 : FM.evalProp(p.k1, t);
      const k2 = p.k2 == null ? 0 : FM.evalProp(p.k2, t);
      const zoom = Math.max(0.1, (p.zoom == null ? 118 : FM.evalProp(p.zoom, t)) / 100);
      const chroma = clamp01(p.chroma == null ? 0.3 : FM.evalProp(p.chroma, t));
      if (k1 === 0 && k2 === 0 && zoom === 1 && chroma === 0) return;
      const src = fxSrc(d);
      const cx = W / 2, cy = H / 2, maxR = Math.hypot(cx, cy) || 1;
      const iz = 1 / zoom;
      const sample = function (sx, sy, o, di) {
        let ix = sx | 0, iy = sy | 0;
        if (ix < 0 || iy < 0 || ix >= W || iy >= H) { d[di + o] = 0; return; }
        d[di + o] = src[((iy * W + ix) << 2) + o];
      };
      for (let y = 0; y < H; y++) {
        const dy = (y - cy) * iz;
        for (let x = 0; x < W; x++) {
          const dx = (x - cx) * iz;
          const r = Math.sqrt(dx * dx + dy * dy) / maxR;
          const r2 = r * r;
          const f = 1 + k1 * r2 + k2 * r2 * r2;
          const di = (y * W + x) << 2;
          const bx = cx + dx * f, by = cy + dy * f;
          if (chroma <= 0) {
            let ix = bx | 0, iy = by | 0;
            if (ix < 0 || iy < 0 || ix >= W || iy >= H) { d[di + 3] = 0; continue; }
            const si = (iy * W + ix) << 2;
            d[di] = src[si]; d[di + 1] = src[si + 1]; d[di + 2] = src[si + 2]; d[di + 3] = src[si + 3];
            continue;
          }
          // r-scaled per-channel spread: nothing at the centre, most at the corners
          const g = chroma * 0.045 * r;
          const fr = f * (1 + g), fb = f * (1 - g);
          sample(cx + dx * fr, cy + dy * fr, 0, di);
          sample(cx + dx * f, cy + dy * f, 1, di);
          sample(cx + dx * fb, cy + dy * fb, 2, di);
          let ax = bx | 0, ay = by | 0;
          d[di + 3] = (ax < 0 || ay < 0 || ax >= W || ay >= H) ? 0 : src[((ay * W + ax) << 2) + 3];
        }
      }
    },
    /* Pixel Sort — the datamosh look. Runs of pixels are re-ORDERED by brightness, which nothing
     * else in this catalogue does; every other effect changes pixels in place.
     *
     * The sort is the whole cost, so it is done the fast way: brightness is packed into the high
     * bits of an integer alongside the pixel's index, and the COMPARATOR-LESS TypedArray sort runs.
     * Passing a comparator drops the engine to its generic path and costs several times more for
     * exactly the same ordering. Density defaults low because this is a burst effect, not a grade. */
    pixelsort: function (d, W, H, p, t, ps) {
      const s = ps == null ? 1 : ps;
      const density = clamp01(p.density == null ? 0.35 : FM.evalProp(p.density, t));
      if (density <= 0) return;
      const lo = clamp01(p.low == null ? 0.2 : FM.evalProp(p.low, t)) * 255;
      const hi = clamp01(p.high == null ? 0.85 : FM.evalProp(p.high, t)) * 255;
      if (hi <= lo) return;
      const maxRun = Math.max(4, Math.round((p.length == null ? 160 : FM.evalProp(p.length, t)) * s));
      const vert = Math.round(FM.evalProp(p.direction, t) || 0) === 1;
      const desc = Math.round(FM.evalProp(p.order, t) || 0) === 1;
      const lines = vert ? W : H, span = vert ? H : W;
      const stride = vert ? W : 1, lineStep = vert ? 1 : W;
      const keys = new Uint32Array(span);
      const src = fxSrc(d);
      for (let L = 0; L < lines; L++) {
        // deterministic per line: the same frame always sorts the same lines
        let h = ((L * 374761393) ^ 0x5bf03635) | 0;
        h = (h ^ (h >> 13)) * 1274126177; h = (h ^ (h >> 16));
        if ((h & 0xffff) / 65536 > density) continue;
        const base = L * lineStep;
        let i = 0;
        while (i < span) {
          // find a run of pixels inside the brightness window
          let a = i;
          while (a < span) {
            const o = (base + a * stride) << 2;
            const lum = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
            if (src[o + 3] > 8 && lum >= lo && lum <= hi) break;
            a++;
          }
          if (a >= span) break;
          let b = a;
          while (b < span && b - a < maxRun) {
            const o = (base + b * stride) << 2;
            const lum = 0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2];
            if (src[o + 3] <= 8 || lum < lo || lum > hi) break;
            b++;
          }
          const n = b - a;
          if (n > 2) {
            for (let j = 0; j < n; j++) {
              const o = (base + (a + j) * stride) << 2;
              let lum = (0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2]) | 0;
              if (desc) lum = 255 - lum;
              keys[j] = (lum << 20) | j;                  // brightness in the high bits, index in the low
            }
            const run = keys.subarray(0, n);
            run.sort();                                   // no comparator — this is the fast path
            for (let j = 0; j < n; j++) {
              const from = (base + (a + (run[j] & 0xfffff)) * stride) << 2;
              const to = (base + (a + j) * stride) << 2;
              d[to] = src[from]; d[to + 1] = src[from + 1]; d[to + 2] = src[from + 2]; d[to + 3] = src[from + 3];
            }
          }
          i = b + 1;
        }
      }
    },
    /* Compression Crunch — what over-compression actually looks like.
     * Real codecs throw away CHROMA resolution and quantise flat DCT blocks, so colour degrades into
     * squares and gradients band while edges stay razor sharp. Mosaic and Pixelate destroy the luma,
     * which is the exact opposite — that is why neither of them reads as a re-uploaded video.
     *
     * Three linear passes, no random access: chroma tile means, then per luma tile a mean and an
     * ACTIVITY figure. The activity term is what makes it convincing: a flat tile collapses toward
     * its mean (banding), a busy one keeps its detail, exactly as a bitrate-starved encoder behaves. */
    compresscrunch: function (d, W, H, p, t, ps) {
      const s = ps == null ? 1 : ps;
      const q = 1 - clamp01(p.quality == null ? 0.3 : FM.evalProp(p.quality, t));
      const fry = clamp01(p.fry == null ? 0.25 : FM.evalProp(p.fry, t));
      if (q <= 0.002 && fry <= 0.002) return;
      const bs = Math.max(2, Math.round((p.blocksize == null ? 8 : FM.evalProp(p.blocksize, t)) * s));
      const cbs = Math.max(bs, Math.round((p.chromablock == null ? 16 : FM.evalProp(p.chromablock, t)) * s));
      const ring = clamp01(p.ringing == null ? 0.5 : FM.evalProp(p.ringing, t)) * q;
      const n = W * H;
      // One allocation reused across frames — three Float32Arrays at 1080p is 24MB, and allocating
      // that per frame is a garbage-collection stutter you can feel.
      if (!_ccY || _ccY.length < n) { _ccY = new Float32Array(n); _ccB = new Float32Array(n); _ccR = new Float32Array(n); }
      const Y = _ccY, Cb = _ccB, Cr = _ccR, src = d;
      for (let i = 0, j = 0; j < n; i += 4, j++) {
        const r = src[i], g = src[i + 1], b = src[i + 2];
        Y[j] = 0.299 * r + 0.587 * g + 0.114 * b;
        Cb[j] = -0.169 * r - 0.331 * g + 0.5 * b;
        Cr[j] = 0.5 * r - 0.419 * g - 0.081 * b;
      }
      for (let ty = 0; ty < H; ty += cbs) {            // pass 1: chroma subsampling
        const y1 = Math.min(H, ty + cbs);
        for (let tx = 0; tx < W; tx += cbs) {
          const x1 = Math.min(W, tx + cbs);
          let sb = 0, sr = 0, c = 0;
          for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) { const j = y * W + x; sb += Cb[j]; sr += Cr[j]; c++; }
          const mb = sb / c, mr = sr / c;
          for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) { const j = y * W + x; Cb[j] += (mb - Cb[j]) * q; Cr[j] += (mr - Cr[j]) * q; }
        }
      }
      const ACT = 26;                                  // mean absolute deviation above which a tile is "busy"
      const step = 1 + q * 30;                         // luma quantisation ladder — this is the DC term
      for (let ty = 0; ty < H; ty += bs) {             // passes 2+3: luma quantise + ringing, fused
        const y1 = Math.min(H, ty + bs);
        for (let tx = 0; tx < W; tx += bs) {
          const x1 = Math.min(W, tx + bs);
          let sy = 0, c = 0;
          for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) { sy += Y[y * W + x]; c++; }
          const m = sy / c;
          let act = 0;
          for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) act += Math.abs(Y[y * W + x] - m);
          act /= c;
          const flat = 1 - (act >= ACT ? 1 : act / ACT);
          // The tile MEAN has to land on a ladder too. Flattening the detail inside each tile only
          // softens a gradient — what makes a starved encoder BAND is the DC term losing precision,
          // so neighbouring tiles snap to the same value. Scaled by `flat` so a busy tile keeps its
          // true mean and only quiet ones step.
          const mq = m + (Math.round(m / step) * step - m) * flat;
          const keep = 1 - q * flat + ring;            // <1 bands a flat tile, >1 overshoots an edge
          for (let y = ty; y < y1; y++) for (let x = tx; x < x1; x++) { const j = y * W + x; Y[j] = mq + (Y[j] - m) * keep; }
        }
      }
      const cGain = 1 + fry * 1.6, yGain = 1 + fry * 0.5;
      for (let i = 0, j = 0; j < n; i += 4, j++) {
        if (src[i + 3] === 0) continue;
        const cb = Cb[j] * cGain, cr = Cr[j] * cGain;
        const y = fry > 0 ? 128 + (Y[j] - 128) * yGain : Y[j];
        d[i] = y + 1.402 * cr; d[i + 1] = y - 0.344 * cb - 0.714 * cr; d[i + 2] = y + 1.772 * cb;
      }
    },
    /* Dispersion — the disintegrate transition. A noise front sweeps across the layer; ahead of it
     * nothing has happened, behind it the pixels have blown away along one direction and faded out,
     * with embers burning at the leading edge.
     *
     * Dissolve and Block Dissolve are alpha-only — they punch holes and the content never MOVES,
     * which is exactly why neither of them reads as disintegration. The travel is the effect.
     *
     * The noise is bilinear-interpolated value noise on a `scale`-px lattice (the filmgrain hash,
     * four lookups and a smoothstep), so the front has a shape rather than being per-pixel static.
     * `e <= 0 continue` is the fast path: at any progress most of the frame is still untouched. */
    dispersion: function (d, W, H, p, t, ps) {
      const s = ps == null ? 1 : ps;
      const prog = clamp01(p.progress == null ? 0.45 : FM.evalProp(p.progress, t));
      if (prog <= 0) return;
      const soft = Math.max(0.05, p.softness == null ? 0.35 : FM.evalProp(p.softness, t));
      const dist = Math.max(0, (p.distance == null ? 90 : FM.evalProp(p.distance, t)) * s);
      const ang = (p.direction == null ? 0 : FM.evalProp(p.direction, t)) * Math.PI / 180;
      const scale = Math.max(2, (p.scale == null ? 26 : FM.evalProp(p.scale, t)) * s);
      const glow = clamp01(p.glow == null ? 0.6 : FM.evalProp(p.glow, t));
      const em = hexToRGB(p.color || '#ff9a3c');
      const ux = Math.cos(ang), uy = Math.sin(ang);
      const src = fxSrc(d);
      const inv = 1 / scale, gw = Math.ceil(W * inv) + 2;
      const cellN = function (cx, cy) {
        let h = ((cy * gw + cx) * 374761393) | 0;
        h = (h ^ (h >> 13)) * 1274126177; h = (h ^ (h >> 16));
        return (h & 0xffff) / 65536;
      };
      const front = prog * (1 + soft);
      for (let y = 0; y < H; y++) {
        const fy = y * inv, y0 = fy | 0, ty = fy - y0;
        const sy2 = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) << 2;
          // NOTE: deliberately no "skip transparent" guard here. Debris has to be allowed to land
          // OUTSIDE the layer's original silhouette — with that guard the effect erodes in place
          // and never actually blows away, which is the whole difference from Dissolve.
          const fx = x * inv, x0 = fx | 0, tx = fx - x0;
          const sx2 = tx * tx * (3 - 2 * tx);
          const n00 = cellN(x0, y0), n10 = cellN(x0 + 1, y0), n01 = cellN(x0, y0 + 1), n11 = cellN(x0 + 1, y0 + 1);
          const n = (n00 + (n10 - n00) * sx2) + ((n01 + (n11 - n01) * sx2) - (n00 + (n10 - n00) * sx2)) * sy2;
          const e = (front - n) / soft;
          if (e <= 0) continue;                          // the front has not reached this pixel yet
          if (e >= 1) { d[i + 3] = 0; continue; }        // gone
          const off = e * e * dist;                      // accelerating away, not sliding at a constant rate
          let sx3 = Math.round(x - ux * off), sy3 = Math.round(y - uy * off);
          if (sx3 < 0) sx3 = 0; else if (sx3 >= W) sx3 = W - 1;
          if (sy3 < 0) sy3 = 0; else if (sy3 >= H) sy3 = H - 1;
          const si = (sy3 * W + sx3) << 2;
          let r = src[si], g = src[si + 1], b = src[si + 2];
          if (glow > 0) {
            // MIX toward the ember rather than adding to it: on a bright subject an additive ember
            // just clips all three channels to white and the burn never appears.
            const k = glow * 4 * e * (1 - e);            // brightest halfway through a pixel's life
            r += (em[0] - r) * k; g += (em[1] - g) * k; b += (em[2] - b) * k;
          }
          d[i] = r; d[i + 1] = g; d[i + 2] = b;
          d[i + 3] = src[si + 3] * (1 - e);
        }
      }
    },
    /* VHS Tape — actual tape degradation, which is a different thing from CRT (a DISPLAY artifact)
     * and from Glitch (DIGITAL corruption). The two tells nothing else here can make:
     *   1. chroma smears sideways while the luma edge stays put — colour-under recording had about a
     *      tenth of the luma bandwidth, so the picture stays sharp and the colour drags.
     *   2. a tracking band rolls through the frame, wobbling and washing out the lines it crosses.
     * Both are done with O(1) running sums along each row, so cost is one pass regardless of how
     * wide the smear is set — no per-pixel taps at all. */
    vhstape: function (d, W, H, p, t, ps) {
      const s = ps == null ? 1 : ps;
      const amt = clamp01(p.amount == null ? 0.7 : FM.evalProp(p.amount, t));
      if (amt <= 0) return;
      const bleed = Math.max(0, (p.chromableed == null ? 26 : FM.evalProp(p.chromableed, t)) * s * amt);
      const halo = clamp01(p.halo == null ? 0.5 : FM.evalProp(p.halo, t)) * amt;
      const wob = (p.wobble == null ? 3 : FM.evalProp(p.wobble, t)) * s * amt;
      const trk = clamp01(p.tracking == null ? 0.5 : FM.evalProp(p.tracking, t)) * amt;
      const trkSpd = p.trackspeed == null ? 0.4 : FM.evalProp(p.trackspeed, t);
      const head = clamp01(p.headswitch == null ? 0.6 : FM.evalProp(p.headswitch, t)) * amt;
      const src = fxSrc(d);
      const Y = new Float32Array(W), Cb = new Float32Array(W), Cr = new Float32Array(W);
      const k = Math.max(1, Math.round(bleed));
      const frame = Math.floor(t * 30);
      const rowNoise = function (yy) {                    // deterministic per row per frame
        let h = ((yy * 7919 + frame * 104729) * 374761393) | 0;
        h = (h ^ (h >> 13)) * 1274126177; h = (h ^ (h >> 16));
        return ((h & 0xffff) / 65536) - 0.5;
      };
      // The tracking band scrolls down and wraps well past the frame, so it is off-screen most of
      // the time — a band that is always visible reads as a stripe painted on, not as a fault.
      const cycle = H * 1.9;
      const bandC = trkSpd === 0 ? -1e9 : ((t * trkSpd * cycle) % cycle) - H * 0.45;
      const bandH = Math.max(2, H * 0.055);
      const headY = H - Math.max(2, H * 0.028);
      for (let y = 0; y < H; y++) {
        // --- how far this line is pushed sideways
        let shift = wob * rowNoise(y) * 2;
        let wash = 0;
        const bd = Math.abs(y - bandC);
        if (bd < bandH) {
          const w = 1 - bd / bandH;
          shift += trk * w * W * 0.09 * (rowNoise(y + 5000) + 0.35);
          wash = trk * w;
        }
        if (head > 0 && y >= headY) shift += head * W * 0.16 * (rowNoise(y + 9000) + 0.4);
        const sh = Math.round(shift);
        // --- row -> YCbCr, already shifted
        for (let x = 0; x < W; x++) {
          let sx = x - sh; if (sx < 0) sx = 0; else if (sx >= W) sx = W - 1;
          const i = ((y * W) + sx) << 2;
          const r = src[i], g = src[i + 1], b = src[i + 2];
          Y[x] = 0.299 * r + 0.587 * g + 0.114 * b;
          Cb[x] = -0.169 * r - 0.331 * g + 0.5 * b;
          Cr[x] = 0.5 * r - 0.419 * g - 0.081 * b;
        }
        // --- chroma lag (running mean of the k pixels ENDING at x) + luma ringing (running mean of 5)
        let sCb = 0, sCr = 0, s5 = 0;
        for (let x = 0; x < W; x++) {
          sCb += Cb[x]; sCr += Cr[x];
          if (x >= k) { sCb -= Cb[x - k]; sCr -= Cr[x - k]; }
          const nk = x + 1 < k ? x + 1 : k;
          s5 += Y[x]; if (x >= 5) s5 -= Y[x - 5];
          const n5 = x + 1 < 5 ? x + 1 : 5;
          let yy = Y[x] + (Y[x] - s5 / n5) * halo * 1.6;   // overshoot at an edge = the tape's ringing
          let cb = sCb / nk, cr = sCr / nk;
          if (wash > 0) { yy = yy + (235 - yy) * wash * 0.35; cb *= 1 - wash * 0.8; cr *= 1 - wash * 0.8; }
          const o = ((y * W) + x) << 2;
          d[o] = yy + 1.402 * cr;
          d[o + 1] = yy - 0.344 * cb - 0.714 * cr;
          d[o + 2] = yy + 1.772 * cb;
          let ax = x - sh; if (ax < 0) ax = 0; else if (ax >= W) ax = W - 1;
          d[o + 3] = src[((y * W) + ax) << 2 | 3];
        }
      }
    },
    /* Chroma Key Pro — the key that survives a badly lit screen.
     * The shipped Chroma Key measures distance in RGB, so a shadowed corner of the green screen is
     * FAR from the key colour and stays; lifting the tolerance far enough to catch it then eats the
     * subject. This converts to YCbCr and throws Y away: chroma-only distance means a dark green and
     * a hot green are the same colour, which is the entire point. Despill fixes the green rim that
     * every key leaves behind, and edge-desaturate takes the remaining fringe toward neutral. */
    chromakeypro: function (d, W, H, p, t) {
      const k = hexToRGB(p.color || '#00c23c');
      const kcb = -0.169 * k[0] - 0.331 * k[1] + 0.5 * k[2];
      const kcr = 0.5 * k[0] - 0.419 * k[1] - 0.081 * k[2];
      const tol = (p.tolerance == null ? 0.3 : clamp01(FM.evalProp(p.tolerance, t))) * 180;
      const soft = (p.softness == null ? 0.28 : clamp01(FM.evalProp(p.softness, t))) * 180;
      const spill = clamp01(p.despill == null ? 0.7 : FM.evalProp(p.despill, t));
      const eDesat = clamp01(p.edgedesat == null ? 0.35 : FM.evalProp(p.edgedesat, t));
      const matte = Math.round(FM.evalProp(p.view, t) || 0) === 1;
      const hi = tol + (soft < 1 ? 1 : soft);            // never a zero-width step — that hard-edges the matte
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const cb = -0.169 * r - 0.331 * g + 0.5 * b;
        const cr = 0.5 * r - 0.419 * g - 0.081 * b;
        const dcb = cb - kcb, dcr = cr - kcr;
        const dist = Math.sqrt(dcb * dcb + dcr * dcr);
        let a;
        if (dist <= tol) a = 0;
        else if (dist >= hi) a = 1;
        else { const u = (dist - tol) / (hi - tol); a = u * u * (3 - 2 * u); }
        if (matte) { const v = a * 255; d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255; continue; }
        if (a <= 0) { d[i + 3] = 0; continue; }
        d[i + 3] = d[i + 3] * a;
        if (spill > 0) {
          // Green above both neighbours is spill, not colour. Pull it down to their maximum.
          const mx = r > b ? r : b;
          if (g > mx) d[i + 1] = g - (g - mx) * spill;
        }
        if (a < 1 && eDesat > 0) {
          const w = eDesat * (1 - a);
          const rr = d[i], gg = d[i + 1], bb = d[i + 2];
          const l = 0.299 * rr + 0.587 * gg + 0.114 * bb;
          d[i] = rr + (l - rr) * w; d[i + 1] = gg + (l - gg) * w; d[i + 2] = bb + (l - bb) * w;
        }
      }
    },
    /* HSL Bands — the [another app]/[another app] HSL panel: retune ONE colour band and leave the rest alone.
     * The weight is `hue proximity x the pixel's OWN saturation`, and that second term is the whole
     * point — a plain hue window centred on orange also grabs skin and warm neutrals, which is the
     * classic way this control ruins a shot. One pass, no slice, no taps; most of the frame exits at
     * the hue test before any HSL round-trip. */
    hslbands: function (d, W, H, p, t) {
      const BAND_HUE = [0, 30, 60, 120, 180, 240, 280, 320];
      const band = Math.round(FM.evalProp(p.band, t) || 0);
      const custom = band >= 8;
      const centre = custom ? (p.centre == null ? 200 : FM.evalProp(p.centre, t)) : BAND_HUE[band] || 0;
      const range = Math.max(0.05, p.range == null ? 1 : FM.evalProp(p.range, t));
      // Fixed bands are 40 deg wide, not 30: real skies and denim sit near 215, which is 25 off
      // the 240 nominal, and a 30 deg half-width barely touched them.
      const halfW = Math.max(1, (custom ? (p.width == null ? 30 : FM.evalProp(p.width, t)) : 40) * range);
      const hueSh = (p.hue == null ? 45 : FM.evalProp(p.hue, t));
      const satAdj = (p.sat == null ? 40 : FM.evalProp(p.sat, t)) / 100;
      const lumAdj = (p.lum == null ? 0 : FM.evalProp(p.lum, t)) / 100;
      if (hueSh === 0 && satAdj === 0 && lumAdj === 0) return;
      const cut = halfW * 1.6;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
        const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const dl = mx - mn;
        if (dl === 0) continue;                       // pure neutral — no band owns it
        let h;
        if (mx === r) h = 60 * (((g - b) / dl) % 6);
        else if (mx === g) h = 60 * ((b - r) / dl + 2);
        else h = 60 * ((r - g) / dl + 4);
        if (h < 0) h += 360;
        let dh = Math.abs(h - centre); if (dh > 180) dh = 360 - dh;
        if (dh > cut) continue;                       // the early-out that keeps this cheap
        const L = (mx + mn) / 2;
        const S = L > 0.5 ? dl / (2 - mx - mn) : dl / (mx + mn);
        // smoothstep on hue distance, then gate by saturation so neutrals stay put
        const u = dh >= halfW ? 0 : 1 - dh / halfW;
        let w = u * u * (3 - 2 * u) * (S * 3 > 1 ? 1 : S * 3);
        if (w <= 0.002) continue;
        let nh = h + hueSh * w; nh = ((nh % 360) + 360) % 360;
        let ns = S * (1 + satAdj * w); if (ns < 0) ns = 0; else if (ns > 1) ns = 1;
        let nl = L + lumAdj * w * 0.5; if (nl < 0) nl = 0; else if (nl > 1) nl = 1;
        const c2 = (1 - Math.abs(2 * nl - 1)) * ns;
        const x2 = c2 * (1 - Math.abs(((nh / 60) % 2) - 1));
        const m2 = nl - c2 / 2;
        let rr, gg, bb;
        const seg = (nh / 60) | 0;
        if (seg === 0) { rr = c2; gg = x2; bb = 0; }
        else if (seg === 1) { rr = x2; gg = c2; bb = 0; }
        else if (seg === 2) { rr = 0; gg = c2; bb = x2; }
        else if (seg === 3) { rr = 0; gg = x2; bb = c2; }
        else if (seg === 4) { rr = x2; gg = 0; bb = c2; }
        else { rr = c2; gg = 0; bb = x2; }
        d[i] = (rr + m2) * 255; d[i + 1] = (gg + m2) * 255; d[i + 2] = (bb + m2) * 255;
      }
    },
    /* Shockwave — one expanding pressure ring, not a standing wave. Circular Ripple is an infinite
     * centre-locked sine over the whole frame; this is a single band that travels out and leaves.
     * Cost tracks the RING, not the frame: only the annulus bounding box is walked, so a wave that
     * has expanded past the corners costs nothing at all. */
    shockwave: function (d, W, H, p, t, ps) {
      const s = ps == null ? 1 : ps;
      const maxR = Math.hypot(W, H) / 2 || 1;
      const rad = (p.radius == null ? 40 : FM.evalProp(p.radius, t)) / 100 * maxR;
      const wid = Math.max(1, (p.width == null ? 12 : FM.evalProp(p.width, t)) / 100 * maxR);
      const str = (p.strength == null ? 40 : FM.evalProp(p.strength, t)) * s;
      const rim = clamp01(p.rim == null ? 0.4 : FM.evalProp(p.rim, t));
      const chroma = clamp01(p.chroma == null ? 0.35 : FM.evalProp(p.chroma, t));
      const cx = W * (p.x == null ? 50 : FM.evalProp(p.x, t)) / 100;
      const cy = H * (p.y == null ? 50 : FM.evalProp(p.y, t)) / 100;
      if (str <= 0 && rim <= 0) return;
      const R0 = Math.max(0, rad - wid), R1 = rad + wid;
      const x0 = Math.max(0, Math.floor(cx - R1)), x1 = Math.min(W, Math.ceil(cx + R1) + 1);
      const y0 = Math.max(0, Math.floor(cy - R1)), y1 = Math.min(H, Math.ceil(cy + R1) + 1);
      if (x1 <= x0 || y1 <= y0) return;
      const src = fxSrc(d), R0s = R0 * R0, R1s = R1 * R1;
      for (let y = y0; y < y1; y++) {
        const dy = y - cy, dy2 = dy * dy;
        for (let x = x0; x < x1; x++) {
          const dx = x - cx, r2 = dx * dx + dy2;
          if (r2 < R0s || r2 > R1s) continue;
          const r = Math.sqrt(r2);
          const dr = (r - rad) / wid;                       // -1 behind the crest .. +1 ahead of it
          // (1 - dr), not (1 - |dr|): the wake behind the ring is stronger than the front, which is
          // what reads as pressure rather than as a symmetric bulge.
          const g = Math.exp(-dr * dr * 2.2) * (1 - dr) * 0.5;
          const ir = 1 / (r || 1), ux = dx * ir, uy = dy * ir;
          const off = g * str;
          const di = (y * W + x) * 4;
          // Each channel samples from its own distance, so the ring fringes the way a real
          // pressure front through glass does. chroma 0 makes all three offsets identical.
          const kR = 1 + chroma * 0.28, kB = 1 - chroma * 0.28;
          for (let ch = 0; ch < 3; ch++) {
            const k = ch === 0 ? kR : (ch === 2 ? kB : 1);
            let sx = Math.round(x - ux * off * k), sy = Math.round(y - uy * off * k);
            if (sx < 0) sx = 0; else if (sx >= W) sx = W - 1;
            if (sy < 0) sy = 0; else if (sy >= H) sy = H - 1;
            d[di + ch] = src[(sy * W + sx) * 4 + ch];
          }
          const sy0 = Math.round(y - uy * off), sx0 = Math.round(x - ux * off);
          const ai = ((sy0 < 0 ? 0 : sy0 >= H ? H - 1 : sy0) * W + (sx0 < 0 ? 0 : sx0 >= W ? W - 1 : sx0)) * 4 + 3;
          d[di + 3] = src[ai];
          if (rim > 0) {
            const lift = rim * Math.exp(-dr * dr * 6) * 255;
            d[di] += lift; d[di + 1] += lift; d[di + 2] += lift;   // Uint8ClampedArray clamps for us
          }
        }
      }
    },
    solarize: function (d, W, H, p, t) {
      // evalProp returns 0 (never null) for a missing prop, so branch on the raw param to actually
      // reach the 0.5 default when an instance has no threshold key (older/imported/AI nodes). (#19)
      const thr = clamp01(p.threshold == null ? 0.5 : FM.evalProp(p.threshold, t)) * 255;
      /* A hard per-channel step at full strength: no way to soften the flip or dial it back, so it was
         always a 100% harsh colour break. SOFTNESS ramps the inversion across a band instead of
         flipping on one value. MIX dials the whole thing back against the original. MODE Luma decides
         the flip from BRIGHTNESS and applies it to all three channels together, which inverts tone
         without tearing the colour apart. */
      let sfSoft = p.softness == null ? 0 : FM.evalProp(p.softness, t);
      if (sfSoft < 0) sfSoft = 0; if (sfSoft > 1) sfSoft = 1;
      let sfMix = p.mix == null ? 1 : FM.evalProp(p.mix, t);
      if (sfMix < 0) sfMix = 0; if (sfMix > 1) sfMix = 1; if (sfMix <= 0) return;
      const sfLuma = (p.mode == null ? 0 : (Math.round(FM.evalProp(p.mode, t)) | 0)) === 1;
      if (sfSoft === 0 && sfMix === 1 && !sfLuma) {
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] > thr) d[i] = 255 - d[i];
          if (d[i + 1] > thr) d[i + 1] = 255 - d[i + 1];
          if (d[i + 2] > thr) d[i + 2] = 255 - d[i + 2];
        }
        return;
      }
      const band = sfSoft * 255;
      // how far through the flip a value is: 0 = untouched, 1 = fully inverted
      const w = (v) => (band <= 0 ? (v > thr ? 1 : 0) : (v <= thr ? 0 : (v >= thr + band ? 1 : (v - thr) / band)));
      for (let i = 0; i < d.length; i += 4) {
        if (sfLuma) {
          const L = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114, k = w(L) * sfMix;
          if (k <= 0) continue;
          for (let c = 0; c < 3; c++) { const j = i + c; d[j] = d[j] + ((255 - d[j]) - d[j]) * k; }
          continue;
        }
        for (let c = 0; c < 3; c++) { const j = i + c, k = w(d[j]) * sfMix;
          if (k > 0) d[j] = d[j] + ((255 - d[j]) - d[j]) * k; }
      }
    },
    gamma: function (d, W, H, p, t) {
      const g = Math.max(0.05, FM.evalProp(p.gamma, t) || 1), inv = 1 / g, LUT = new Uint8ClampedArray(256);
      for (let v = 0; v < 256; v++) LUT[v] = Math.round(255 * Math.pow(v / 255, inv));
      // Per-channel trims MULTIPLY the master, so 1 leaves the master LUT bit-for-bit (g*1 === g) and
      // the three channels share it. Pulling one channel's gamma is how you kill a colour cast that
      // a single master curve can only make lighter or darker.
      const cr = p.red == null ? 1 : FM.evalProp(p.red, t);
      const cg = p.green == null ? 1 : FM.evalProp(p.green, t);
      const cb = p.blue == null ? 1 : FM.evalProp(p.blue, t);
      if (cr === 1 && cg === 1 && cb === 1) {
        for (let i = 0; i < d.length; i += 4) { d[i] = LUT[d[i]]; d[i + 1] = LUT[d[i + 1]]; d[i + 2] = LUT[d[i + 2]]; }
        return;
      }
      const mk = (c) => { if (c === 1) return LUT; const gg = Math.max(0.05, g * c), iv = 1 / gg, L = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) L[v] = Math.round(255 * Math.pow(v / 255, iv)); return L; };
      const LR = mk(cr), LG = mk(cg), LB = mk(cb);
      for (let i = 0; i < d.length; i += 4) { d[i] = LR[d[i]]; d[i + 1] = LG[d[i + 1]]; d[i + 2] = LB[d[i + 2]]; }
    },
    temperature: function (d, W, H, p, t) {
      const a = (FM.evalProp(p.amount, t) || 0) / 100, r = a * 50, b = -a * 50;   // warm: +R -B, cool: opposite
      // TINT is the other half of a white balance — the green/magenta axis. Without it you can only
      // slide along orange/blue, which is why a fluorescent green cast was uncorrectable here.
      const tn = (p.tint == null ? 0 : FM.evalProp(p.tint, t)) / 100 * 50;
      // PRESERVE re-scales each pixel back to its original luminance, so a warm-up stops also being
      // a brighten — the shift becomes purely a colour move.
      const pres = (p.preserve == null ? 0 : FM.evalProp(p.preserve, t)) / 100;
      if (tn === 0 && pres === 0) {
        for (let i = 0; i < d.length; i += 4) { d[i] = d[i] + r; d[i + 2] = d[i + 2] + b; }
        return;
      }
      const th = tn * 0.5;
      for (let i = 0; i < d.length; i += 4) {
        const r0 = d[i], g0 = d[i + 1], b0 = d[i + 2];
        let nr = r0 + r + th, ng = g0 - tn, nb = b0 + b + th;
        if (pres > 0) {
          const l0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
          const l1 = 0.299 * nr + 0.587 * ng + 0.114 * nb;
          if (l1 > 0.0001) { const k = 1 + (l0 / l1 - 1) * pres; nr *= k; ng *= k; nb *= k; }
        }
        d[i] = nr; d[i + 1] = ng; d[i + 2] = nb;
      }
    },
    noise: function (d, W, H, p, t) {
      const amt = (FM.evalProp(p.amount, t) || 0) / 100 * 160;   // up to ±80
      // speed 0 FREEZES the static — the one thing it could never do, and why animated noise strobed
      // under a keyframed opacity. 24 reproduces the old hardcoded frame rate exactly.
      const spd = p.speed == null ? 24 : FM.evalProp(p.speed, t);
      const frame = Math.floor(t * spd) | 0;
      const size = p.size == null ? 1 : Math.max(1, FM.evalProp(p.size, t));
      const chroma = (p.color == null ? 0 : FM.evalProp(p.color, t)) / 100;
      const one = size === 1;   // at size 1 the cell IS the pixel — keep the old index exactly
      const inv = 1 / size;
      /* ROUND GRAIN (queue 319). The cell stays exactly where it was — same grid, same hash, same
         value — and the pixels outside the disc inscribed in it are simply left alone, so the corners
         of the grid take no noise. That reads as specks scattered over the frame instead of a solid
         tiling, which is what "circle noise" means.
         Meaningless at size 1, and skipped there rather than computed: the cell is one pixel, and the
         circle inscribed in one pixel is that pixel. Doing the arithmetic anyway would cost a square
         root's worth of work per pixel on the default settings to produce no difference at all. */
      const round = one ? 0 : ((p.grain == null ? 0 : FM.evalProp(p.grain, t)) | 0);
      const half = size / 2, rad2 = half * half;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const px = (i >> 2);
        if (round) {
          const gx = (px % W) % size - half + 0.5, gy = (((px / W) | 0) % size) - half + 0.5;
          if (gx * gx + gy * gy > rad2) continue;
        }
        const cell = one ? px : ((((px / W) | 0) * inv | 0) * W + ((px % W) * inv | 0));
        let h = (cell * 374761393 + frame * 668265263) | 0;
        h = (h ^ (h >> 13)) * 1274126177; h = (h ^ (h >> 16));
        const n = ((h & 255) / 255 - 0.5) * amt;
        if (chroma <= 0) { d[i] += n; d[i + 1] += n; d[i + 2] += n; continue; }
        let h2 = (h ^ 0x5bf03635) * 2246822519; h2 = (h2 ^ (h2 >> 15));
        let h3 = (h ^ 0x27d4eb2f) * 3266489917; h3 = (h3 ^ (h3 >> 15));
        d[i] += n + ((h2 & 255) / 255 - 0.5) * amt * chroma;
        d[i + 1] += n;
        d[i + 2] += n + ((h3 & 255) / 255 - 0.5) * amt * chroma;
      }
    },
    // Film grain — the difference from `noise` above is that this behaves like film rather than like
    // static: grain lives in the MIDTONES (silver halide has little to do in blacks, and blown
    // highlights are clipped), it CLUMPS instead of sitting on single pixels, and it is nearly
    // monochrome, because dye clouds scatter luminance far more than colour. Flat per-pixel RGB
    // noise reads as a broken sensor; this reads as stock.
    filmgrain: function (d, W, H, p, t) {
      const amt = (fparam(p, 'amount', 40, t) / 100) * 90;          // peak swing at mid-grey
      if (amt <= 0) return;
      const size = Math.max(1, fparam(p, 'size', 2, t));
      const chroma = fparam(p, 'color', 15, t) / 100;               // 0 = pure luminance grain
      const shadowKeep = fparam(p, 'shadows', 35, t) / 100;         // how much grain survives into the blacks
      // …and the same for the whites. 4*L*(1-L) is zero at BOTH ends, and only the dark end had a
      // floor — so on pure white (white text on nothing, a white card, a blown highlight) the effect
      // was mathematically incapable of doing anything, which is exactly what it looked like.
      const highKeep = fparam(p, 'highlights', 0, t) / 100;         // fallback 0 = the old curve, byte for byte
      const flat = highKeep === 0;
      const frame = Math.floor(t * 24);                             // re-roll per frame: static grain reads as dirt on the lens
      const inv = 1 / size;
      const gw = Math.ceil(W * inv) + 1;
      /* Round grain weights each pixel by how far it sits from its cell's centre, so a grain reads as
         a particle rather than a tile. Fallback 0 = square = the original arithmetic, byte for byte.
         The radius is the INSCRIBED circle (size/2), so the corners of every cell fall away to nothing
         — which is what stops the field looking like a grid. Amplitude is lifted by 1.35 to pay for
         the ~21% of each cell that a disc gives up, so switching shape does not read as "quieter". */
      const round = fparam(p, 'shape', 0, t) >= 0.5 && size > 1.2;
      const rad = size * 0.5, radInv = 1 / (rad * rad);
      for (let y = 0; y < H; y++) {
        const gy = (y * inv) | 0;
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) << 2;
          if (d[i + 3] === 0) continue;
          // one hash per GRAIN cell, not per pixel — this is what gives it structure at size > 1
          const cxi = (x * inv) | 0, cyi = (y * inv) | 0;
          const cell = cyi * gw + cxi;
          let h = (cell * 374761393 + frame * 668265263) | 0;
          h = (h ^ (h >> 13)) * 1274126177; h = (h ^ (h >> 16));
          let n = ((h & 1023) / 1023 - 0.5);                        // -0.5..0.5
          if (round) {
            // distance from this pixel to its cell centre, in cell units; outside the disc, no grain
            const dx = (x + 0.5) - (cxi * size + rad), dy = (y + 0.5) - (cyi * size + rad);
            const q = 1 - (dx * dx + dy * dy) * radInv;
            if (q <= 0) continue;
            n *= q * 1.35;                                          // smooth falloff to the rim
          }
          // response curve: 4*L*(1-L) peaks at mid-grey and falls to 0 at both ends, then the
          // shadow floor lifts the dark end back up by the user's amount.
          const L = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
          const mid = 4 * L * (1 - L);
          // The `flat` branch keeps the original expression EXACTLY — folding the highlight term in
          // re-associates the multiply and moves the last bit even when it is zero.
          const resp = flat ? mid + (1 - mid) * shadowKeep * (1 - L)
                            : mid + (1 - mid) * (shadowKeep * (1 - L) + highKeep * L);
          const g = n * amt * resp;
          if (chroma <= 0) { d[i] += g; d[i + 1] += g; d[i + 2] += g; continue; }
          // colour grain: decorrelate the channels a little, scaled by the chroma amount
          let h2 = (h ^ 0x5bf03635) * 2246822519; h2 = (h2 ^ (h2 >> 15));
          let h3 = (h ^ 0x27d4eb2f) * 3266489917; h3 = (h3 ^ (h3 >> 15));
          const cr = ((h2 & 255) / 255 - 0.5) * chroma * amt * resp;
          const cb = ((h3 & 255) / 255 - 0.5) * chroma * amt * resp;
          d[i] += g + cr; d[i + 1] += g - (cr + cb) * 0.5; d[i + 2] += g + cb;
        }
      }
    },
    scanlines: function (d, W, H, p, t) {
      const amt = clamp01(p.amount == null ? 0.6 : FM.evalProp(p.amount, t));   // reach the 0.6 default for a missing param (evalProp→0, never null) (#19)
      // SPACING is the pitch and THICKNESS how many of those rows go dark. At 2/1 the phase test below
      // selects exactly the rows `y % 2 === 0 ? skip` did, so a saved project is untouched — but a 2px
      // pitch on a 1080p frame reads as a flat darkening, not as scanlines, which is the whole problem.
      // ROLL drifts the pattern in px/s: a real CRT's lines crawl, and a frozen one looks like texture.
      const sp = p.spacing == null ? 2 : Math.max(2, Math.round(FM.evalProp(p.spacing, t)));
      const th = p.thickness == null ? 1 : Math.max(1, Math.round(FM.evalProp(p.thickness, t)));
      const roll = p.roll == null ? 0 : FM.evalProp(p.roll, t);
      const plain = sp === 2 && th === 1 && !roll;
      const off = roll ? roll * t : 0, lo = sp - Math.min(th, sp), k = 1 - amt;
      for (let y = 0; y < H; y++) {
        if (plain) { if (y % 2 === 0) continue; }                 // darken every other row
        else { const ph = ((y - off) % sp + sp) % sp; if (ph < lo) continue; }
        const row = y * W * 4;
        for (let x = 0; x < W; x++) { const i = row + x * 4; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
      }
    },
    // ---- batch 2 ----
    vibrance: function (d, W, H, p, t) {
      const a = FM.evalProp(p.amount, t), k = (a == null ? 1.6 : a);
      // SKIN holds back the boost on orange-red hues, the standard reason a vibrance pass looks
      // wrong: everything else improves while faces go radioactive. HIGHLIGHTS backs off as a pixel
      // approaches clipping, where pushing saturation just shifts hue. Both 0 = the original loop.
      const skin = (p.skin == null ? 0 : FM.evalProp(p.skin, t)) / 100;
      const hi = (p.highlights == null ? 0 : FM.evalProp(p.highlights, t)) / 100;
      const plain = (skin === 0 && hi === 0);
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2], avg = (r + g + b) / 3;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        let f = 1 + (k - 1) * (1 - (mx - mn) / 255);   // unsaturated pixels boosted more
        if (!plain) {
          let guard = 0;
          if (skin > 0 && mx > 0 && r === mx && b === mn) {
            // hue sits in the red→yellow wedge; peak the guard mid-wedge (orange), taper to the edges
            const hw = (g - b) / (mx - mn || 1);            // 0 at red, 1 at yellow
            const w = 1 - Math.abs(hw - 0.45) / 0.55;
            if (w > 0) guard = Math.max(guard, skin * Math.min(1, w));
          }
          if (hi > 0 && mx > 178) guard = Math.max(guard, hi * ((mx - 178) / 77));
          if (guard > 0) f = 1 + (f - 1) * (1 - Math.min(1, guard));
        }
        d[i] = avg + (r - avg) * f; d[i + 1] = avg + (g - avg) * f; d[i + 2] = avg + (b - avg) * f;
      }
    },
    sharpen: function (d, W, H, p, t) {
      const a = FM.evalProp(p.amount, t), amt = (a == null ? 1.5 : a);
      if (amt <= 0) return;
      const s = fxSrc(d);
      // It only ever crunched a ONE-PIXEL halo, at full strength, everywhere.
      // RADIUS widens the halo, which is the difference between edge sharpening and local-contrast
      // "clarity". THRESHOLD is the one that matters on real footage: without it, flat sky and skin
      // get their grain amplified exactly as hard as a genuine edge does. MODE Luma sharpens on
      // brightness only, so chroma noise is not multiplied along with the detail.
      const rP = p.radius == null ? 1 : Math.round(FM.evalProp(p.radius, t));
      const r = rP < 1 ? 1 : (rP > 8 ? 8 : rP);
      let thr = p.threshold == null ? 0 : FM.evalProp(p.threshold, t);
      if (thr < 0) thr = 0; if (thr > 64) thr = 64;
      const luma = (p.mode == null ? 0 : (Math.round(FM.evalProp(p.mode, t)) | 0)) === 1;
      if (r === 1 && thr === 0 && !luma) {
        for (let y = 1; y < H - 1; y++) {
          for (let x = 1; x < W - 1; x++) {
            const i = (y * W + x) * 4;
            for (let c = 0; c < 3; c++) {
              const j = i + c;
              d[j] = s[j] * (1 + 4 * amt) - (s[j - W * 4] + s[j + W * 4] + s[j - 4] + s[j + 4]) * amt;
            }
          }
        }
        return;
      }
      const w4 = W * 4, off = r * 4, offV = r * w4;
      for (let y = r; y < H - r; y++) {
        for (let x = r; x < W - r; x++) {
          const i = (y * W + x) * 4;
          if (luma) {
            const lu = (k) => s[k] * 0.299 + s[k + 1] * 0.587 + s[k + 2] * 0.114;
            const c0 = lu(i), nb = lu(i - offV) + lu(i + offV) + lu(i - off) + lu(i + off);
            const delta = c0 * 4 - nb;
            if (thr > 0 && Math.abs(delta) < thr * 4) continue;
            const add = delta * amt;
            d[i] = s[i] + add; d[i + 1] = s[i + 1] + add; d[i + 2] = s[i + 2] + add;
            continue;
          }
          if (thr > 0) {
            const c0 = s[i] * 0.299 + s[i + 1] * 0.587 + s[i + 2] * 0.114;
            const n1 = s[i - offV] * 0.299 + s[i - offV + 1] * 0.587 + s[i - offV + 2] * 0.114;
            const n2 = s[i + offV] * 0.299 + s[i + offV + 1] * 0.587 + s[i + offV + 2] * 0.114;
            const n3 = s[i - off] * 0.299 + s[i - off + 1] * 0.587 + s[i - off + 2] * 0.114;
            const n4 = s[i + off] * 0.299 + s[i + off + 1] * 0.587 + s[i + off + 2] * 0.114;
            if (Math.abs(c0 * 4 - (n1 + n2 + n3 + n4)) < thr * 4) continue;
          }
          for (let c = 0; c < 3; c++) {
            const j = i + c;
            d[j] = s[j] * (1 + 4 * amt) - (s[j - offV] + s[j + offV] + s[j - off] + s[j + off]) * amt;
          }
        }
      }
    },
    thermal: (function () {
      // RAMPS[0] is the original hardcoded ramp, untouched — a legacy instance has no `palette`
      // key, falls to 0, and lands on exactly these stops.
      const RAMPS = [
        [[0, 0, 0], [10, 0, 130], [120, 0, 170], [230, 50, 40], [255, 175, 0], [255, 255, 165]],       // Iron
        [[0, 0, 0], [64, 64, 64], [128, 128, 128], [192, 192, 192], [255, 255, 255]],                   // White hot
        [[255, 255, 255], [192, 192, 192], [128, 128, 128], [64, 64, 64], [0, 0, 0]],                   // Black hot
        [[8, 0, 60], [0, 90, 200], [0, 200, 170], [200, 230, 60], [255, 240, 120]],                     // Arctic
        [[20, 0, 40], [140, 0, 120], [255, 40, 60], [255, 160, 0], [255, 255, 220]],                    // Magma
        [[0, 0, 0], [0, 0, 255], [0, 255, 255], [0, 255, 0], [255, 255, 0], [255, 0, 0], [255, 255, 255]], // Spectrum
      ];
      function pal(STOPS, l) {
        const seg = l * (STOPS.length - 1); let i0 = Math.floor(seg); if (i0 >= STOPS.length - 1) i0 = STOPS.length - 2; const f = seg - i0;
        const a = STOPS[i0], b = STOPS[i0 + 1];
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      }
      return function (d, W, H, p, t) {
        const a = FM.evalProp(p.amount, t), am = (a == null ? 1 : clamp01(a));
        const pi = p.palette == null ? 0 : (Math.round(FM.evalProp(p.palette, t)) | 0);
        const STOPS = RAMPS[pi < 0 ? 0 : (pi >= RAMPS.length ? 0 : pi)];
        // low/high remap which part of the tonal range the ramp is spread across — the difference
        // between "everything is orange mush" and an actual heat read. 0/100 is a pure passthrough.
        /* TWO SLIDERS THAT CAN CROSS (queue 261's sibling, 262). Nothing stops Low being dragged above
         * High, and the arithmetic below did not survive it: at Low == High the span is 0 and the old
         * `span === 0 ? 0` guard mapped EVERY luminance to ramp position 0 — black in four of the six
         * palettes — while a negative span inverted and clamped to one end. Either way the layer became
         * a flat rectangle of one colour, which on a dark canvas reads as "my layer disappeared", not
         * as "I crossed two sliders". Measured on rgb(53,220,175): 50/50 gave flat black, 80/20 gave
         * flat rgb(40,0,141) with every pixel identical.
         * Crossed sliders are now read as the WINDOW they describe (swap), and a zero-width window is
         * widened to the narrowest one that still maps a range. Both keep the layer legible instead of
         * erasing it, and neither changes any Low < High setting that already worked. */
        let lo = p.low == null ? 0 : FM.evalProp(p.low, t), hi = p.high == null ? 100 : FM.evalProp(p.high, t);
        if (!isFinite(lo)) lo = 0; if (!isFinite(hi)) hi = 100;
        if (hi < lo) { const sw = lo; lo = hi; hi = sw; }
        if (hi - lo < 1) { hi = Math.min(100, lo + 1); lo = Math.max(0, hi - 1); }
        const plain = (lo === 0 && hi === 100);
        const lo1 = lo / 100, span = (hi - lo) / 100, inv = span === 0 ? 0 : 1 / span;
        for (let i = 0; i < d.length; i += 4) {
          let l = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
          if (!plain) { l = (l - lo1) * inv; l = l < 0 ? 0 : (l > 1 ? 1 : l); }
          const c = pal(STOPS, l);
          d[i] += (c[0] - d[i]) * am; d[i + 1] += (c[1] - d[i + 1]) * am; d[i + 2] += (c[2] - d[i + 2]) * am;
        }
      };
    })(),
    dither: (function () {
      const B = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
      const B2 = [[0, 2], [3, 1]];
      return function (d, W, H, p, t) {
        const lv = Math.max(2, Math.round(FM.evalProp(p.levels, t) || 4)), step = 255 / (lv - 1);
        // SCALE fattens the Bayer cell to N pixels — welded to one device pixel the pattern dissolves
        // into noise above SD, so the chunky 1-bit look was unreachable at any Levels setting. At 1 the
        // index is `x & 3` exactly as before. MATRIX 1 is the legacy 4x4 table (0 = coarse 2x2, 2 = the
        // 8x8 already used by Gradient Map's dither). MONO quantises one luma channel instead of three
        // independent ramps — three ramps can never land on true black-and-white, which is the look.
        const sc = p.scale == null ? 1 : Math.max(1, Math.round(FM.evalProp(p.scale, t)));
        const mx = p.matrix == null ? 1 : (Math.round(FM.evalProp(p.matrix, t)) | 0);
        const mono = p.mono == null ? 0 : (Math.round(FM.evalProp(p.mono, t)) | 0);
        const one = sc === 1;
        for (let y = 0; y < H; y++) {
          const gy = one ? y : Math.floor(y / sc);
          for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4, gx = one ? x : Math.floor(x / sc);
            const n = mx === 0 ? B2[gy & 1][gx & 1] / 4 : mx === 2 ? BAYER8[(gy & 7) * 8 + (gx & 7)] : B[gy & 3][gx & 3] / 16;
            const thr = (n - 0.5) * step;
            if (mono) {
              const v = Math.round(Math.round((d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 + thr) / step) * step);
              d[i] = v; d[i + 1] = v; d[i + 2] = v;
            } else {
              d[i] = Math.round(Math.round((d[i] + thr) / step) * step);
              d[i + 1] = Math.round(Math.round((d[i + 1] + thr) / step) * step);
              d[i + 2] = Math.round(Math.round((d[i + 2] + thr) / step) * step);
            }
          }
        }
      };
    })(),
    halftone: function (d, W, H, p, t, ps) {
      const size = Math.max(2, Math.round((FM.evalProp(p.size, t) || 8) * (ps || 1))), r2 = size / 2, s = fxSrc(d);
      // ANGLE is the one that matters: every real print halftone runs its screen at 45 degrees,
      // because an axis-aligned dot grid beats against the subject and reads as a moire artefact
      // rather than as print. GAIN was a hardcoded 1.45 — ink coverage, the difference between a
      // newsprint smudge and a crisp screen. SHAPE was always a circle.
      const ang = p.angle == null ? 0 : FM.evalProp(p.angle, t);
      const rot = ((ang % 360) + 360) % 360 !== 0;
      const rad = ang * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
      let gain = p.gain == null ? 1.45 : FM.evalProp(p.gain, t);
      if (gain < 0.5) gain = 0.5; if (gain > 2.5) gain = 2.5;
      const shape = p.shape == null ? 0 : (Math.round(FM.evalProp(p.shape, t)) | 0);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          let cx0, cy0, dx, dy, ccx, ccy;
          if (rot) {
            // All the cell maths happens in the ROTATED frame; the tone for a cell is then sampled by
            // mapping its centre back into the image, so the dots sit on a turned lattice while still
            // reporting the brightness of what is underneath them.
            const u = x * ca + y * sa, v2 = -x * sa + y * ca;
            cx0 = Math.floor(u / size) * size + r2; cy0 = Math.floor(v2 / size) * size + r2;
            dx = u - cx0; dy = v2 - cy0;
            ccx = Math.min(W - 1, Math.max(0, Math.round(cx0 * ca - cy0 * sa)));
            ccy = Math.min(H - 1, Math.max(0, Math.round(cx0 * sa + cy0 * ca)));
          } else {
            // the legacy expressions, verbatim: for an ODD size `size >> 1` and `r2` are NOT the same
            // number, and the sample centre uses the first while the distance uses the second.
            ccx = Math.min(W - 1, Math.floor(x / size) * size + (size >> 1));
            ccy = Math.min(H - 1, Math.floor(y / size) * size + (size >> 1));
            dx = x - (Math.floor(x / size) * size + r2); dy = y - (Math.floor(y / size) * size + r2);
          }
          const ci = (ccy * W + ccx) * 4;
          const l = (s[ci] * 0.299 + s[ci + 1] * 0.587 + s[ci + 2] * 0.114) / 255;
          const dist = shape === 1 ? Math.max(Math.abs(dx), Math.abs(dy))
                     : shape === 2 ? Math.abs(dx) + Math.abs(dy)
                     : Math.hypot(dx, dy);
          const v = dist < (1 - l) * r2 * gain ? 0 : 255;
          d[i] = v; d[i + 1] = v; d[i + 2] = v;
        }
      }
    },
    // ---- batch 4 ----
    edge: function (d, W, H, p, t) {
      const k = FM.evalProp(p.amount, t) || 1, s = fxSrc(d), w4 = W * 4;
      const thrP = p.threshold == null ? 0 : FM.evalProp(p.threshold, t);
      const thr = Math.max(0, Math.min(100, thrP)) / 100 * 255;
      const inv = (p.polarity == null ? 0 : (Math.round(FM.evalProp(p.polarity, t)) | 0)) === 1;
      const mixP = p.mix == null ? 100 : Math.max(0, Math.min(100, FM.evalProp(p.mix, t)));
      const mix = mixP / 100, full = mixP === 100;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = (y * W + x) * 4;
          const tl = s[i - w4 - 4] * 0.299 + s[i - w4 - 3] * 0.587 + s[i - w4 - 2] * 0.114;
          const tc = s[i - w4] * 0.299 + s[i - w4 + 1] * 0.587 + s[i - w4 + 2] * 0.114;
          const tr = s[i - w4 + 4] * 0.299 + s[i - w4 + 5] * 0.587 + s[i - w4 + 6] * 0.114;
          const ml = s[i - 4] * 0.299 + s[i - 3] * 0.587 + s[i - 2] * 0.114;
          const mr = s[i + 4] * 0.299 + s[i + 5] * 0.587 + s[i + 6] * 0.114;
          const bl = s[i + w4 - 4] * 0.299 + s[i + w4 - 3] * 0.587 + s[i + w4 - 2] * 0.114;
          const bc = s[i + w4] * 0.299 + s[i + w4 + 1] * 0.587 + s[i + w4 + 2] * 0.114;
          const br = s[i + w4 + 4] * 0.299 + s[i + w4 + 5] * 0.587 + s[i + w4 + 6] * 0.114;
          const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl), gy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
          let mag = Math.min(255, Math.hypot(gx, gy) * k);
          // THRESHOLD kills the grey mush: a Sobel over a smooth area still returns a small reading,
          // so every gentle gradient came back faintly lit with no way to say "that is not an edge".
          if (thr > 0 && mag < thr) mag = 0;
          // POLARITY: the effect could only ever draw glowing white lines on black. Ink on paper — the
          // way line art is actually drawn — was simply unreachable.
          if (inv) mag = 255 - mag;
          if (full) { d[i] = mag; d[i + 1] = mag; d[i + 2] = mag; }
          // MIX lays the edges back over the picture instead of replacing it.
          else { d[i] = s[i] + (mag - s[i]) * mix; d[i + 1] = s[i + 1] + (mag - s[i + 1]) * mix; d[i + 2] = s[i + 2] + (mag - s[i + 2]) * mix; }
        }
      }
    },
    emboss: function (d, W, H, p, t) {
      const k = (FM.evalProp(p.amount, t) == null ? 1 : FM.evalProp(p.amount, t)), s = fxSrc(d), w4 = W * 4;
      // THE KERNEL GENERALISES EXACTLY, which is worth stating because it is why this is a real angle
      // control and not a second effect wearing the same name. The legacy weights are
      //     -2 -1  0        and the weight of the neighbour at offset (dx,dy) is precisely dx*1 + dy*1:
      //     -1  0  1        (-1,-1)->-2, (0,-1)->-1, (1,-1)->0, (-1,0)->-1, (1,0)->1, (1,1)->2.
      //      0  1  2        So the kernel IS dot(offset, L) with the light L = (1,1), and turning the
      // light is just turning L. The default still runs the literal legacy line, because sqrt(2)*cos(45°)
      // is 1.0000000000000002 and not 1 — the same float trap EFFECTS-PLAN flags for bumpmap's 225.
      const angP = p.angle == null ? 135 : FM.evalProp(p.angle, t);
      const def135 = angP === 135;
      const th = (angP - 90) * Math.PI / 180, R2 = Math.SQRT2;
      const Lx = R2 * Math.cos(th), Ly = R2 * Math.sin(th);
      const mono = (p.mono == null ? 0 : (Math.round(FM.evalProp(p.mono, t)) | 0)) === 1;
      const blP = p.blend == null ? 100 : Math.max(0, Math.min(100, FM.evalProp(p.blend, t)));
      const bl = blP / 100, allIn = blP === 100;
      const plain = def135 && !mono && allIn;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = (y * W + x) * 4;
          if (plain) { for (let c = 0; c < 3; c++) { const j = i + c; d[j] = 128 + (s[j - w4 - 4] * -2 + s[j - w4] * -1 + s[j - 4] * -1 + s[j + 4] + s[j + w4] + s[j + w4 + 4] * 2) * k; } continue; }
          // MONO runs the kernel over LUMINANCE once instead of per channel. Per channel is what puts
          // colour fringing on the relief; a clean grey metal stamp was unreachable.
          if (mono) {
            const lum = (j) => s[j] * 0.299 + s[j + 1] * 0.587 + s[j + 2] * 0.114;
            let acc = 0;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
              const w = def135 ? (dx + dy) : (dx * Lx + dy * Ly);
              if (w !== 0) acc += lum(i + dy * w4 + dx * 4) * w;
            }
            const v = 128 + acc * k;
            if (allIn) { d[i] = v; d[i + 1] = v; d[i + 2] = v; }
            else { d[i] = s[i] + (v - s[i]) * bl; d[i + 1] = s[i + 1] + (v - s[i + 1]) * bl; d[i + 2] = s[i + 2] + (v - s[i + 2]) * bl; }
            continue;
          }
          for (let c = 0; c < 3; c++) {
            const j = i + c; let acc = 0;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
              const w = def135 ? (dx + dy) : (dx * Lx + dy * Ly);
              if (w !== 0) acc += s[j + dy * w4 + dx * 4] * w;
            }
            const v = 128 + acc * k;
            d[j] = allIn ? v : s[j] + (v - s[j]) * bl;
          }
        }
      }
    },
    exposure: function (d, W, H, p, t) {
      const m = Math.pow(2, FM.evalProp(p.stops, t) || 0);
      // OFFSET is a black-point lift/crush, which a pure multiply cannot do at all (multiplying
      // never moves black). ROLLOFF replaces the hard 255 clip with a soft knee, so pushing a stop
      // up compresses the highlights instead of smashing them into flat white. Both 0 = old loop.
      const off = p.offset == null ? 0 : FM.evalProp(p.offset, t);
      const roll = (p.rolloff == null ? 0 : FM.evalProp(p.rolloff, t)) / 100;
      if (off === 0 && roll === 0) {
        for (let i = 0; i < d.length; i += 4) { d[i] *= m; d[i + 1] *= m; d[i + 2] *= m; }
        return;
      }
      const knee = 255 * (1 - roll * 0.6);              // where the shoulder starts
      const head = 255 - knee;
      const soft = (v) => {
        if (roll <= 0 || v <= knee) return v;
        const x = (v - knee) / (head <= 0 ? 1 : head);   // 0..∞ above the knee
        return knee + head * (x / (1 + x));              // asymptotic to 255, never clips flat
      };
      for (let i = 0; i < d.length; i += 4) {
        d[i] = soft(d[i] * m + off); d[i + 1] = soft(d[i + 1] * m + off); d[i + 2] = soft(d[i + 2] * m + off);
      }
    },
    // ---- batch 5 ----
    glitch: function (d, W, H, p, t) {
      const amt = clamp01(FM.evalProp(p.amount, t)); if (amt <= 0) return;
      // BANDS is the slice count, SPEED the re-roll rate in Hz — 0 freezes the pattern on frame 0, which
      // is how you get a single held tear instead of a permanent 10 Hz stutter. SPLIT scales the RGB
      // fringe on its own; it used to be welded to Amount, so a big displacement forced a big fringe.
      const bands = p.bands == null ? 14 : Math.max(2, Math.round(FM.evalProp(p.bands, t)));
      const speed = p.speed == null ? 10 : FM.evalProp(p.speed, t);
      const split = p.split == null ? 1 : FM.evalProp(p.split, t);
      const s = d.slice(), bandH = Math.max(1, Math.floor(H / bands)), frame = Math.floor(t * speed);
      for (let b = 0; b < bands; b++) {
        let h = (b * 2654435761 + frame * 40503) | 0; h = (h ^ (h >> 13)) * 1274126177; h = h ^ (h >> 16);
        const shift = Math.round(((h & 255) / 255 - 0.5) * amt * W * 0.28);
        if (!shift) continue;
        const y0 = b * bandH, y1 = Math.min(H, y0 + bandH);
        for (let y = y0; y < y1; y++) {
          const row = y * W * 4;
          for (let x = 0; x < W; x++) { let sx = x - shift; if (sx < 0) sx += W; else if (sx >= W) sx -= W; const i = row + x * 4, si = row + sx * 4; d[i] = s[si]; d[i + 1] = s[si + 1]; d[i + 2] = s[si + 2]; d[i + 3] = s[si + 3]; }
        }
      }
      const cs = Math.round(amt * 9 * split);
      if (cs > 0) { const s2 = d.slice(); for (let y = 0; y < H; y++) { const row = y * W * 4; for (let x = 0; x < W; x++) { const i = row + x * 4; d[i] = s2[row + Math.min(W - 1, x + cs) * 4]; d[i + 2] = s2[row + Math.max(0, x - cs) * 4 + 2]; } } }
    },
    zoomblur: function (d, W, H, p, t) {
      const amt = FM.evalProp(p.amount, t) || 0; if (amt <= 0) return;
      // CENTRE was W/2, H/2 — the rush could only ever come out of the middle of the frame, so it
      // could not be aimed at the subject it is supposed to be rushing toward.
      const s = fxSrc(d), cx = wCx(p, t, W, W / 2), cy = wCy(p, t, H, H / 2);
      const N = p.samples == null ? 9 : Math.max(4, Math.min(32, Math.round(FM.evalProp(p.samples, t))));
      // SAMPLES is a quality knob and must not change the REACH, or turning it up would also lengthen
      // the streak. Legacy walks k/N for k<N, so its furthest tap is 8/9 of amt*0.35, not amt*0.35 —
      // that 8/9 is what the general form has to reproduce. At N === 9 the literal legacy expression is
      // used rather than an algebraically equal one, because (k/8)*(8/9) is not bit-identical to k/9.
      const kf = new Float64Array(N);
      for (let k = 0; k < N; k++) kf[k] = N === 9 ? k / 9 : (k / (N - 1)) * (8 / 9);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4, dx = x - cx, dy = y - cy; let r = 0, g = 0, b = 0, a = 0, n = 0;
          for (let k = 0; k < N; k++) {
            const f = 1 - kf[k] * amt * 0.35, sx = (cx + dx * f) | 0, sy = (cy + dy * f) | 0;
            if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
            const si = (sy * W + sx) * 4; r += s[si]; g += s[si + 1]; b += s[si + 2]; a += s[si + 3]; n++;
          }
          if (n) { d[i] = r / n; d[i + 1] = g / n; d[i + 2] = b / n; d[i + 3] = a / n; }
        }
      }
    },
    crt: function (d, W, H, p, t) {
      const amt = clamp01(FM.evalProp(p.amount, t)), cx = W / 2, cy = H / 2, maxR = Math.hypot(cx, cy);
      // SCALE is the cell size for BOTH the scanline pitch and the phosphor triad. Nailed to one device
      // pixel, the mask is invisible at 1080p and above — you get a grey wash where a CRT should be.
      // SCANLINE and MASK split the two phenomena the single Amount slider drove together, so scanlines
      // without colour fringing (or a phosphor mask with no line structure) are finally reachable.
      const sc = p.scale == null ? 1 : Math.max(1, Math.round(FM.evalProp(p.scale, t)));
      const sl = p.scanline == null ? 0.45 : FM.evalProp(p.scanline, t);
      const mk = p.mask == null ? 0.18 : FM.evalProp(p.mask, t);
      const one = sc === 1;
      for (let y = 0; y < H; y++) {
        const gy = one ? y : Math.floor(y / sc);
        const scan = (gy & 1) ? (1 - amt * sl) : 1, row = y * W;
        for (let x = 0; x < W; x++) {
          const i = (row + x) * 4, ph = (one ? x : Math.floor(x / sc)) % 3;
          let kr = scan, kg = scan, kb = scan;
          if (ph === 0) { kg *= 1 - amt * mk; kb *= 1 - amt * mk; } else if (ph === 1) { kr *= 1 - amt * mk; kb *= 1 - amt * mk; } else { kr *= 1 - amt * mk; kg *= 1 - amt * mk; }
          const r = Math.hypot(x - cx, y - cy) / maxR, vg = 1 - amt * 0.55 * Math.max(0, r - 0.4);
          d[i] *= kr * vg; d[i + 1] *= kg * vg; d[i + 2] *= kb * vg;
        }
      }
    },
    // ---- batch 6 ----
    boxblur: function(d,W,H,p,t){ var bbr=Math.round(FM.evalProp(p.radius,t)||0); if(bbr<1)return; if(bbr>40)bbr=40;
      // Locked to a perfectly square kernel and a single pass: no horizontal-only smear, no
      // vertical-only, and no way off its hard boxy falloff. ASPECT scales the VERTICAL radius against
      // the horizontal (0 = a pure horizontal smear). PASSES repeats the whole thing — a box blur run
      // three times is very close to a Gaussian, which is the cheapest way to lose the boxiness.
      var bbAsp=p.aspect==null?100:FM.evalProp(p.aspect,t); if(bbAsp<0)bbAsp=0; if(bbAsp>200)bbAsp=200;
      var bbPass=p.passes==null?1:Math.round(FM.evalProp(p.passes,t)); if(bbPass<1)bbPass=1; if(bbPass>4)bbPass=4;
      if(!(bbAsp===100&&bbPass===1)){
        var bbRy=bbAsp===100?bbr:Math.round(bbr*(bbAsp/100));
        // One separable box pass, written once and reused — same running-sum arithmetic as below.
        var bbBoxH=function(arr,rad){ if(rad<1)return; var win=2*rad+1, inv=1/win, src=arr.slice(), yy,ch,base,sum,idx,n,xx, w4=W*4;
          for(yy=0;yy<H;yy++){ base=yy*w4; for(ch=0;ch<4;ch++){ sum=src[base+ch]*(rad+1);
            for(n=1;n<=rad;n++){ xx=n<W?n:W-1; sum+=src[base+xx*4+ch]; }
            for(xx=0;xx<W;xx++){ arr[base+xx*4+ch]=sum*inv; n=xx+rad+1; idx=n<W?n:W-1; sum+=src[base+idx*4+ch]; n=xx-rad; idx=n>0?n:0; sum-=src[base+idx*4+ch]; } } } };
        var bbBoxV=function(arr,rad){ if(rad<1)return; var win=2*rad+1, inv=1/win, src=arr.slice(), xx,ch,base,sum,idx,n,yy, w4=W*4;
          for(xx=0;xx<W;xx++){ base=xx*4; for(ch=0;ch<4;ch++){ sum=src[base+ch]*(rad+1);
            for(n=1;n<=rad;n++){ yy=n<H?n:H-1; sum+=src[base+yy*w4+ch]; }
            for(yy=0;yy<H;yy++){ arr[base+yy*w4+ch]=sum*inv; n=yy+rad+1; idx=n<H?n:H-1; sum+=src[base+idx*w4+ch]; n=yy-rad; idx=n>0?n:0; sum-=src[base+idx*w4+ch]; } } } };
        for(var bbP=0;bbP<bbPass;bbP++){ bbBoxH(d,bbr); bbBoxV(d,bbRy); }
        return;
      } var bbWin=2*bbr+1, bbInv=1/bbWin, bbSrc=d.slice(), bbX, bbY, bbCh, bbBase, bbSum, bbIdx, bbN, bbW4=W*4; for(bbY=0;bbY<H;bbY++){ bbBase=bbY*bbW4; for(bbCh=0;bbCh<4;bbCh++){ bbSum=bbSrc[bbBase+bbCh]*(bbr+1); for(bbN=1;bbN<=bbr;bbN++){ bbX=bbN<W?bbN:W-1; bbSum+=bbSrc[bbBase+bbX*4+bbCh]; } for(bbX=0;bbX<W;bbX++){ d[bbBase+bbX*4+bbCh]=bbSum*bbInv; bbN=bbX+bbr+1; bbIdx=bbN<W?bbN:W-1; bbSum+=bbSrc[bbBase+bbIdx*4+bbCh]; bbN=bbX-bbr; bbIdx=bbN>0?bbN:0; bbSum-=bbSrc[bbBase+bbIdx*4+bbCh]; } } } bbSrc=d.slice(); for(bbX=0;bbX<W;bbX++){ bbBase=bbX*4; for(bbCh=0;bbCh<4;bbCh++){ bbSum=bbSrc[bbBase+bbCh]*(bbr+1); for(bbN=1;bbN<=bbr;bbN++){ bbY=bbN<H?bbN:H-1; bbSum+=bbSrc[bbBase+bbY*bbW4+bbCh]; } for(bbY=0;bbY<H;bbY++){ d[bbBase+bbY*bbW4+bbCh]=bbSum*bbInv; bbN=bbY+bbr+1; bbIdx=bbN<H?bbN:H-1; bbSum+=bbSrc[bbBase+bbIdx*bbW4+bbCh]; bbN=bbY-bbr; bbIdx=bbN>0?bbN:0; bbSum-=bbSrc[bbBase+bbIdx*bbW4+bbCh]; } } } },
    spinblur: function(d,W,H,p,t){ var sbAmt=FM.evalProp(p.amount,t); if(sbAmt==null)sbAmt=0.5; if(sbAmt<0)sbAmt=0; if(sbAmt>1)sbAmt=1; if(sbAmt<=0)return; var sbS=fxSrc(d);
      // CENTRE was W/2, H/2, so the blur could only ever spin around the middle of the frame — never
      // around the wheel, the face or the logo that is actually turning.
      var sbCx=wCx(p,t,W,W/2), sbCy=wCy(p,t,H,H/2), sbW4=W*4;
      // SAMPLES here is a pure quality knob and needs no span correction: the offsets run -span..+span
      // whatever N is, so more taps close the gaps between the 9 discrete ghosts without widening the arc.
      var sbSpan=sbAmt*0.4, sbN=p.samples==null?9:Math.max(3,Math.min(33,Math.round(FM.evalProp(p.samples,t)))), sbHalf=(sbN-1)/2; var sbCos=new Float64Array(sbN), sbSin=new Float64Array(sbN); for(var sbk=0;sbk<sbN;sbk++){ var sbOff=(sbk-sbHalf)/sbHalf*sbSpan; sbCos[sbk]=Math.cos(sbOff); sbSin[sbk]=Math.sin(sbOff); } for(var sby=0;sby<H;sby++){ var sbDy=sby-sbCy; for(var sbx=0;sbx<W;sbx++){ var sbDx=sbx-sbCx; var sbR=0,sbG=0,sbB=0,sbA=0; for(var sbj=0;sbj<sbN;sbj++){ var sbC=sbCos[sbj], sbN2=sbSin[sbj]; var sbSx=sbCx+sbDx*sbC-sbDy*sbN2; var sbSy=sbCy+sbDx*sbN2+sbDy*sbC; var sbIx=sbSx<0?0:(sbSx>W-1?W-1:(sbSx+0.5)|0); var sbIy=sbSy<0?0:(sbSy>H-1?H-1:(sbSy+0.5)|0); var sbI=sbIy*sbW4+sbIx*4; sbR+=sbS[sbI]; sbG+=sbS[sbI+1]; sbB+=sbS[sbI+2]; sbA+=sbS[sbI+3]; } var sbO=sby*sbW4+sbx*4; d[sbO]=sbR/sbN; d[sbO+1]=sbG/sbN; d[sbO+2]=sbB/sbN; d[sbO+3]=sbA/sbN; } } },
    gradientmap: function(d,W,H,p,t){ var gmAmt=FM.evalProp(p.amount,t); if(gmAmt==null)gmAmt=1; if(gmAmt<0)gmAmt=0; if(gmAmt>1)gmAmt=1; var gmSh=hexToRGB(p.color)||[36,26,82], gmHi=hexToRGB(p.color2)||[255,184,108]; var gmS0=gmSh[0],gmS1=gmSh[1],gmS2=gmSh[2], gmD0=gmHi[0]-gmS0,gmD1=gmHi[1]-gmS1,gmD2=gmHi[2]-gmS2; var gmMidP=p.midpoint==null?50:FM.evalProp(p.midpoint,t), gmMid=gmMidP/100, gmPlain=gmMidP===50; var gmDith=(p.dither==null?0:FM.evalProp(p.dither,t))/100/255; var gmW=W|0; for(var gmI=0;gmI<d.length;gmI+=4){ var gmL=(0.299*d[gmI]+0.587*d[gmI+1]+0.114*d[gmI+2])/255; if(gmDith>0){ var gmP=gmI>>2, gmX=gmP%gmW, gmY=(gmP/gmW)|0; gmL+=(BAYER8[(gmY&7)*8+(gmX&7)]-0.5)*gmDith*24; if(gmL<0)gmL=0; else if(gmL>1)gmL=1; } if(!gmPlain){ gmL = gmL<=gmMid ? (gmMid<=0?1:0.5*gmL/gmMid) : (gmMid>=1?0:0.5+0.5*(gmL-gmMid)/(1-gmMid)); } var gmO0=gmS0+gmD0*gmL, gmO1=gmS1+gmD1*gmL, gmO2=gmS2+gmD2*gmL; d[gmI]=d[gmI]+(gmO0-d[gmI])*gmAmt; d[gmI+1]=d[gmI+1]+(gmO1-d[gmI+1])*gmAmt; d[gmI+2]=d[gmI+2]+(gmO2-d[gmI+2])*gmAmt; } },
    colorize: function(d,W,H,p,t){ var czAmt=FM.evalProp(p.amount,t); czAmt=(czAmt==null?1:czAmt); if(czAmt<0)czAmt=0; if(czAmt>1)czAmt=1; var czCol=hexToRGB(p.color)||[58,160,255]; var czR=czCol[0],czG=czCol[1],czB=czCol[2]; var czLiftP=p.lift==null?25:FM.evalProp(p.lift,t); var czLift=czLiftP===25?0.25:czLiftP/100, czRange=czLift===0.25?0.75:(1-czLift); var czMode=p.blend==null?0:(Math.round(FM.evalProp(p.blend,t))|0); for(var czI=0;czI<d.length;czI+=4){ var czL=(0.299*d[czI]+0.587*d[czI+1]+0.114*d[czI+2])/255; var czF=czLift+czRange*czL; var czTR=czR*czF; var czTG=czG*czF; var czTB=czB*czF; if(czMode===1){czTR=d[czI]*czTR/255;czTG=d[czI+1]*czTG/255;czTB=d[czI+2]*czTB/255;} else if(czMode===2){czTR=255-(255-d[czI])*(255-czTR)/255;czTG=255-(255-d[czI+1])*(255-czTG)/255;czTB=255-(255-d[czI+2])*(255-czTB)/255;} else if(czMode===3){czTR=d[czI]<128?(2*d[czI]*czTR/255):(255-2*(255-d[czI])*(255-czTR)/255);czTG=d[czI+1]<128?(2*d[czI+1]*czTG/255):(255-2*(255-d[czI+1])*(255-czTG)/255);czTB=d[czI+2]<128?(2*d[czI+2]*czTB/255):(255-2*(255-d[czI+2])*(255-czTB)/255);} if(czTR<0)czTR=0; else if(czTR>255)czTR=255; if(czTG<0)czTG=0; else if(czTG>255)czTG=255; if(czTB<0)czTB=0; else if(czTB>255)czTB=255; d[czI]=d[czI]+(czTR-d[czI])*czAmt; d[czI+1]=d[czI+1]+(czTG-d[czI+1])*czAmt; d[czI+2]=d[czI+2]+(czTB-d[czI+2])*czAmt; } },
    checker: function(d,W,H,p,t,ps){ var chkSz=FM.evalProp(p.size,t); chkSz=(chkSz==null?24:chkSz); chkSz=Math.max(2,Math.min(120,Math.round(chkSz))); chkSz=Math.max(1,Math.round(chkSz*(ps||1))); /* px pattern period — x ps so a reduced preview plate matches the export, as halftone already does */  var chkCol=hexToRGB(p.color)||[0,0,0]; var chkR=chkCol[0],chkG=chkCol[1],chkB=chkCol[2];
      // MIX was welded at a 50/50 blend, so neither a solid checker nor a barely-there one existed.
      // RATIO frees the cell from being square, ANGLE from being axis-aligned. Half a step is exact in
      // binary, so a mix of 0.5 through the lerp is the same byte as the original (a+b)*0.5.
      var chkMix=p.mix==null?0.5:FM.evalProp(p.mix,t); if(chkMix<0)chkMix=0; if(chkMix>1)chkMix=1; if(chkMix<=0)return;
      var chkRatio=p.ratio==null?1:FM.evalProp(p.ratio,t); if(chkRatio<0.1)chkRatio=0.1; if(chkRatio>4)chkRatio=4;
      var chkSzY=chkRatio===1?chkSz:Math.max(1,Math.round(chkSz/chkRatio));
      var chkAng=p.angle==null?0:FM.evalProp(p.angle,t); var chkRot=((chkAng%360)+360)%360!==0;
      var chkRad=chkAng*Math.PI/180, chkCos=Math.cos(chkRad), chkSin=Math.sin(chkRad);
      for(var chkY=0;chkY<H;chkY++){ var chkRow=(chkY/chkSzY)|0; var chkBase=chkY*W*4;
        for(var chkX=0;chkX<W;chkX++){ var chkOn;
          if(chkRot){ var chkU=chkX*chkCos+chkY*chkSin, chkV=-chkX*chkSin+chkY*chkCos;
            chkOn=((Math.floor(chkU/chkSz)+Math.floor(chkV/chkSzY))&1)!==0; }
          else chkOn=((((chkX/chkSz)|0)+chkRow)&1)!==0;
          if(chkOn){ var chkI=chkBase+chkX*4; if(d[chkI+3]>0){
            d[chkI]=d[chkI]+(chkR-d[chkI])*chkMix; d[chkI+1]=d[chkI+1]+(chkG-d[chkI+1])*chkMix; d[chkI+2]=d[chkI+2]+(chkB-d[chkI+2])*chkMix; } } } } },
    grid: function(d,W,H,p,t){ var grSize=FM.evalProp(p.size,t); grSize=(grSize==null?32:grSize); grSize=Math.round(grSize); if(grSize<4)grSize=4; if(grSize>160)grSize=160;
      // THICKNESS was welded to 6% of the spacing, so asking for a wide grid forced fat lines with it —
      // a 160px grid could only draw 10px bars. MIX: the lines punched in at full opacity, so a faint
      // guide grid was unreachable. ANGLE: axis-aligned only, so no isometric or diagonal lattice.
      var grThP=p.thickness==null?6:FM.evalProp(p.thickness,t); if(grThP<1)grThP=1; if(grThP>50)grThP=50;
      var grLW=Math.max(1,Math.round(grThP===6?grSize*0.06:grSize*(grThP/100)));
      var grMix=p.mix==null?1:FM.evalProp(p.mix,t); if(grMix<0)grMix=0; if(grMix>1)grMix=1; if(grMix<=0)return;
      var grAng=p.angle==null?0:FM.evalProp(p.angle,t); var grRot=((grAng%360)+360)%360!==0;
      var grRad=grAng*Math.PI/180, grCos=Math.cos(grRad), grSin=Math.sin(grRad);
      var grCol=hexToRGB(p.color)||[255,255,255]; var grR=grCol[0],grG=grCol[1],grB=grCol[2];
      var grFull=grMix===1;
      for(var grY=0;grY<H;grY++){ var grYOn=grRot?false:((grY%grSize)<grLW); var grRow=grY*W*4;
        for(var grX=0;grX<W;grX++){ var grOn;
          if(grRot){ var grU=grX*grCos+grY*grSin, grV=-grX*grSin+grY*grCos;
            var grMu=grU%grSize; if(grMu<0)grMu+=grSize; var grMv=grV%grSize; if(grMv<0)grMv+=grSize;
            grOn=(grMu<grLW)||(grMv<grLW); }
          else grOn=grYOn||((grX%grSize)<grLW);
          if(grOn){ var grI=grRow+grX*4; if(d[grI+3]>0){
            if(grFull){ d[grI]=grR; d[grI+1]=grG; d[grI+2]=grB; }
            else { d[grI]=d[grI]+(grR-d[grI])*grMix; d[grI+1]=d[grI+1]+(grG-d[grI+1])*grMix; d[grI+2]=d[grI+2]+(grB-d[grI+2])*grMix; } } } } } },
    // ---- batch 7 (pixel) ----
    mosaic: function(d,W,H,p,t,ps){ var moBs=Math.round(FM.evalProp(p.size,t)||16); if(moBs<2)moBs=2; if(moBs>100)moBs=100; moBs=Math.max(2,Math.round(moBs*(ps||1)));   /* block size is PROJECT px — see plateScale */ var moS=fxSrc(d),moW4=W*4;
      /* Square, averaged, gapless blocks and nothing else — no wide scanline cells, no tile grid, and
         no crisp nearest-neighbour retro sampling. ASPECT frees the cell's height from its width;
         GAP leaves the original showing between tiles; SAMPLE Centre takes the middle pixel instead of
         the mean, which is what gives a hard retro pixel look rather than a soft averaged one. */
      var moAsp=p.aspect==null?100:FM.evalProp(p.aspect,t); if(moAsp<25)moAsp=25; if(moAsp>400)moAsp=400;
      var moGap=p.gap==null?0:FM.evalProp(p.gap,t); if(moGap<0)moGap=0; if(moGap>50)moGap=50;
      var moCen=(p.sample==null?0:(Math.round(FM.evalProp(p.sample,t))|0))===1;
      var moBsY=moAsp===100?moBs:Math.max(2,Math.round(moBs*(moAsp/100)));
      var moIn=moGap===0?0:Math.round(moBs*(moGap/100)*0.5); for(var moBy=0;moBy<H;moBy+=moBsY){ var moY1=Math.min(moBy+moBsY,H); for(var moBx=0;moBx<W;moBx+=moBs){ var moX1=Math.min(moBx+moBs,W),moSr=0,moSg=0,moSb=0,moSa=0,moN=0; for(var moY=moBy;moY<moY1;moY++){ var moRow=moY*moW4; for(var moX=moBx;moX<moX1;moX++){ var moI=moRow+moX*4; moSr+=moS[moI]; moSg+=moS[moI+1]; moSb+=moS[moI+2]; moSa+=moS[moI+3]; moN++; } } if(moN===0)continue;
        var moAr,moAg,moAb,moAa;
        if(moCen){ var moCx=Math.min(W-1,moBx+((moX1-moBx)>>1)), moCy=Math.min(H-1,moBy+((moY1-moBy)>>1)), moC=(moCy*W+moCx)*4;
          moAr=moS[moC]; moAg=moS[moC+1]; moAb=moS[moC+2]; moAa=moS[moC+3]; }
        else { moAr=moSr/moN; moAg=moSg/moN; moAb=moSb/moN; moAa=moSa/moN; }
        var moY0=moBy+moIn, moYe=moY1-moIn, moX0=moBx+moIn, moXe=moX1-moIn;   // gap: leave a margin untouched
        for(var moY2=moY0;moY2<moYe;moY2++){ var moRow2=moY2*moW4; for(var moX2=moX0;moX2<moXe;moX2++){ var moJ=moRow2+moX2*4; d[moJ]=moAr; d[moJ+1]=moAg; d[moJ+2]=moAb; d[moJ+3]=moAa; } } } } },
    lensblur: function(d,W,H,p,t){ var lb_r=FM.evalProp(p.radius,t); lb_r=(lb_r==null?10:lb_r); if(lb_r<0)lb_r=0; if(lb_r>30)lb_r=30; if(lb_r<1)return;
      // Three things this effect could not do, in the order they matter.
      // BLOOM is the real one. A flat average of sRGB takes a specular's brightness, spreads it over
      // 16 taps and divides by 16 — so the highlight DISSOLVES and the result is a slightly nicer Box
      // Blur. Weighting each tap by how bright it is lets a point of light dominate its own disc,
      // which is the whole difference between defocus and bokeh. The shipped description has always
      // said "bright points bloom into the aperture shape"; until now that sentence was not true.
      // SAMPLES: 16 taps across a 30px disc is one tap per ~177px^2 — a sparse spray that reads as
      // noise rather than as a lens. BLADES: the aperture was always a perfect circle.
      // SAMPLES tops out at 32, not the 64 the plan proposed. Measured at export resolution on a
      // 1080x1920 plate at radius 30 with bloom: 16 taps 372ms, 32 taps 622ms, 64 taps 1217ms. A frame
      // that takes 1.2s is a trap on a phone, and the density gain past 32 is not visible — 32 already
      // doubles the tap count that made the disc read as a sparse spray, which was the actual complaint.
      var lb_n=p.samples==null?16:Math.max(8,Math.min(32,Math.round(FM.evalProp(p.samples,t))));
      var lb_bl=p.blades==null?0:(Math.round(FM.evalProp(p.blades,t))|0);
      var lb_sides=lb_bl===1?6:(lb_bl===2?5:(lb_bl===3?4:0));
      var lb_bloomP=p.bloom==null?0:FM.evalProp(p.bloom,t); if(lb_bloomP<0)lb_bloomP=0; if(lb_bloomP>300)lb_bloomP=300;
      var lb_bloom=lb_bloomP/100, lb_glow=lb_bloomP>0;
      var lb_s=fxSrc(d),lb_w4=W*4,lb_ox=new Float64Array(lb_n),lb_oy=new Float64Array(lb_n),lb_k;
      // A pixel's bloom weight depends only on that pixel, so computing it inside the tap loop worked
      // it out once per tap that LANDS on it — N times over, for every pixel in the frame. Lifted to a
      // single pass it is one array read per tap instead of a luma dot product and two multiplies.
      var lb_wt=null;
      if(lb_glow){ lb_wt=new Float32Array(W*H);
        for(var lb_q=0,lb_pi=0;lb_pi<lb_wt.length;lb_q+=4,lb_pi++){
          var lb_ll=(lb_s[lb_q]*0.299+lb_s[lb_q+1]*0.587+lb_s[lb_q+2]*0.114)/255;
          var lb_hh=lb_ll>0.6?(lb_ll-0.6)*2.5:0;
          lb_wt[lb_pi]=1+lb_bloom*lb_hh*lb_hh; } }
      // The aperture is baked into the tap offsets, so a polygon costs nothing per pixel. The distance
      // from the centre to an n-gon's edge at angle a is apothem/cos(a within its own sector) — the
      // circumradius at a vertex, the apothem facing an edge. The disc is squeezed inward, never
      // stretched, so a hexagon can never sample further out than the circle it replaces.
      var lb_sec=lb_sides?(Math.PI*2/lb_sides):0, lb_ap=lb_sides?Math.cos(Math.PI/lb_sides):1;
      for(lb_k=0;lb_k<lb_n;lb_k++){ var lb_a=lb_k*2.399963,lb_rd=lb_r*Math.sqrt((lb_k+0.5)/lb_n);
        if(lb_sides){ var lb_lo=lb_a-Math.floor(lb_a/lb_sec)*lb_sec-lb_sec/2; lb_rd*=lb_ap/Math.cos(lb_lo); }
        lb_ox[lb_k]=Math.cos(lb_a)*lb_rd;lb_oy[lb_k]=Math.sin(lb_a)*lb_rd; }
      for(var lb_y=0;lb_y<H;lb_y++){for(var lb_x=0;lb_x<W;lb_x++){ var lb_sr=0,lb_sg=0,lb_sb=0,lb_sa=0,lb_ws=0;
        for(lb_k=0;lb_k<lb_n;lb_k++){ var lb_sx=lb_x+lb_ox[lb_k]|0,lb_sy=lb_y+lb_oy[lb_k]|0;
          if(lb_sx<0)lb_sx=0; else if(lb_sx>=W)lb_sx=W-1; if(lb_sy<0)lb_sy=0; else if(lb_sy>=H)lb_sy=H-1;
          var lb_si=lb_sy*lb_w4+lb_sx*4;
          if(lb_glow){ var lb_w=lb_wt[lb_si>>2];
            lb_sr+=lb_s[lb_si]*lb_w;lb_sg+=lb_s[lb_si+1]*lb_w;lb_sb+=lb_s[lb_si+2]*lb_w;lb_sa+=lb_s[lb_si+3]*lb_w;lb_ws+=lb_w; }
          else { lb_sr+=lb_s[lb_si];lb_sg+=lb_s[lb_si+1];lb_sb+=lb_s[lb_si+2];lb_sa+=lb_s[lb_si+3]; } }
        // Legacy divides by the literal 16; lb_n IS 16 on an un-upgraded instance, and with bloom off
        // the weighted branch is never entered, so both the taps and the divisor are bit-identical.
        var lb_di=lb_y*lb_w4+lb_x*4, lb_dv=lb_glow?lb_ws:lb_n;
        d[lb_di]=lb_sr/lb_dv;d[lb_di+1]=lb_sg/lb_dv;d[lb_di+2]=lb_sb/lb_dv;d[lb_di+3]=lb_sa/lb_dv;}} },
    dots: function(d,W,H,p,t,ps){ var dt_sz=FM.evalProp(p.size,t); if(dt_sz==null)dt_sz=16; dt_sz=Math.max(4,Math.min(80,dt_sz)); dt_sz=Math.max(2,dt_sz*(ps||1)); var dt_col=hexToRGB(p.color);
      /* Dot-to-cell ratio and opacity were both hardcoded, so the ONLY pattern available was "medium
         dots at 85%", with hard aliased edges. SOFTNESS feathers the rim over a few pixels, which is
         what stops a dot screen looking like a bitmap. */
      var dt_rP=p.radius==null?0.32:FM.evalProp(p.radius,t); if(dt_rP<0.05)dt_rP=0.05; if(dt_rP>0.7)dt_rP=0.7;
      var dt_aP=p.opacity==null?0.85:FM.evalProp(p.opacity,t); if(dt_aP<0)dt_aP=0; if(dt_aP>1)dt_aP=1; if(dt_aP<=0)return;
      var dt_sf=p.softness==null?0:FM.evalProp(p.softness,t); if(dt_sf<0)dt_sf=0; if(dt_sf>8)dt_sf=8;
      var dt_cr=dt_rP===0.32?dt_sz*0.32:dt_sz*dt_rP, dt_r2=dt_cr*dt_cr, dt_a=dt_aP, dt_ia=1-dt_a, dt_w4=W*4; for(var dt_y=0;dt_y<H;dt_y++){ var dt_dcy=dt_y-(Math.floor(dt_y/dt_sz)*dt_sz+dt_sz/2); var dt_row=dt_y*dt_w4; for(var dt_x=0;dt_x<W;dt_x++){ var dt_i=dt_row+dt_x*4; if(d[dt_i+3]===0)continue; var dt_dcx=dt_x-(Math.floor(dt_x/dt_sz)*dt_sz+dt_sz/2); var dt_q=dt_dcx*dt_dcx+dt_dcy*dt_dcy;
        if(dt_sf<=0){ if(dt_q<=dt_r2){ d[dt_i]=d[dt_i]*dt_ia+dt_col[0]*dt_a; d[dt_i+1]=d[dt_i+1]*dt_ia+dt_col[1]*dt_a; d[dt_i+2]=d[dt_i+2]*dt_ia+dt_col[2]*dt_a; } }
        else { var dt_dd=Math.sqrt(dt_q); if(dt_dd>=dt_cr+dt_sf) continue;
          var dt_k=dt_dd<=dt_cr?1:1-(dt_dd-dt_cr)/dt_sf; var dt_kk=dt_a*dt_k, dt_ik=1-dt_kk;
          d[dt_i]=d[dt_i]*dt_ik+dt_col[0]*dt_kk; d[dt_i+1]=d[dt_i+1]*dt_ik+dt_col[1]*dt_kk; d[dt_i+2]=d[dt_i+2]*dt_ik+dt_col[2]*dt_kk; }
      } } },
    // ---- batch 8 (pixel) ----
    lightglow: function(d,W,H,p,t){ var lgAmt=FM.evalProp(p.amount,t); if(lgAmt==null)lgAmt=0.6; lgAmt=lgAmt<0?0:(lgAmt>1?1:lgAmt); if(lgAmt<=0)return; var lgThr=p.threshold==null?60:FM.evalProp(p.threshold,t); var lgN=W*H, lgBright=new Float32Array(lgN), lgTmp=new Float32Array(lgN), lgi, lgp4; for(lgi=0;lgi<lgN;lgi++){ lgp4=lgi*4; if(d[lgp4+3]===0){lgBright[lgi]=0;continue;} var lgL=0.299*d[lgp4]+0.587*d[lgp4+1]+0.114*d[lgp4+2]; lgBright[lgi]=lgL>(lgThr===60?153:lgThr/100*255)?lgL:0; } var lgR=p.radius==null?6:Math.max(1,Math.round(FM.evalProp(p.radius,t))), lgDiv=2*lgR+1, lgx, lgy, lgRow, lgSum, lgIdx; for(lgy=0;lgy<H;lgy++){ lgRow=lgy*W; lgSum=0; for(lgx=-lgR;lgx<=lgR;lgx++){ var lgcx=lgx<0?0:(lgx>=W?W-1:lgx); lgSum+=lgBright[lgRow+lgcx]; } for(lgx=0;lgx<W;lgx++){ lgTmp[lgRow+lgx]=lgSum/lgDiv; var lgAddX=lgx+lgR+1; lgAddX=lgAddX>=W?W-1:lgAddX; var lgSubX=lgx-lgR; lgSubX=lgSubX<0?0:lgSubX; lgSum+=lgBright[lgRow+lgAddX]-lgBright[lgRow+lgSubX]; } } for(lgx=0;lgx<W;lgx++){ lgSum=0; for(lgy=-lgR;lgy<=lgR;lgy++){ var lgcy=lgy<0?0:(lgy>=H?H-1:lgy); lgSum+=lgTmp[lgcy*W+lgx]; } for(lgy=0;lgy<H;lgy++){ lgBright[lgy*W+lgx]=lgSum/lgDiv; var lgAddY=lgy+lgR+1; lgAddY=lgAddY>=H?H-1:lgAddY; var lgSubY=lgy-lgR; lgSubY=lgSubY<0?0:lgSubY; lgSum+=lgTmp[lgAddY*W+lgx]-lgTmp[lgSubY*W+lgx]; } } for(lgi=0;lgi<lgN;lgi++){ lgp4=lgi*4; if(d[lgp4+3]===0)continue; var lgGlow=lgBright[lgi]*lgAmt; if(lgGlow<=0)continue; if(lgGlow>255)lgGlow=255; var lgF=(255-lgGlow)/255; d[lgp4]=255-(255-d[lgp4])*lgF; d[lgp4+1]=255-(255-d[lgp4+1])*lgF; d[lgp4+2]=255-(255-d[lgp4+2])*lgF; } },
    longshadow: function(d,W,H,p,t){ var lsLen=FM.evalProp(p.length,t); if(lsLen==null)lsLen=30; lsLen=Math.max(0,Math.min(80,Math.round(lsLen))); if(lsLen<=0)return; var lsCol=hexToRGB(p.color)||[0,0,0]; var lsR=lsCol[0]&255,lsG=lsCol[1]&255,lsB=lsCol[2]&255; var s=fxSrc(d); var lsND=W+H-1, lsDiag; for(lsDiag=0;lsDiag<lsND;lsDiag++){ var lsX0,lsY0; if(lsDiag<W){lsX0=lsDiag;lsY0=0;}else{lsX0=0;lsY0=lsDiag-W+1;} var lsX=lsX0,lsY=lsY0,lsCount=lsLen; while(lsX<W&&lsY<H){ var lsI=(lsY*W+lsX)*4; if(s[lsI+3]>0){lsCount=0;}else if(lsCount<lsLen){ lsCount++; d[lsI]=lsR; d[lsI+1]=lsG; d[lsI+2]=lsB; d[lsI+3]=255; } lsX++; lsY++; } } },
    halftonelines: function(d,W,H,p,t,ps){ var htlSize=FM.evalProp(p.size,t); if(htlSize==null||isNaN(htlSize))htlSize=8; htlSize=Math.max(3,Math.min(40,Math.round(htlSize))); /* FLOOR THE SCALED PERIOD AT 2, NOT 1 (queue 261). A stripe needs two rows: at a period of 1 every
       row has the same rowMod of 0, the threshold beats it for any luminance below pure white, and the
       whole layer is written BLACK. Measured on a 1080x1920 project at size 3 — full res 64,800 white
       pixels, half res 24,300, and the 360-wide preview ZERO. Not a cosmetic difference: `ps` is moved
       by the QUALITY LADDER, so a halftone layer could turn into a black rectangle mid-playback while
       the exported file was perfectly fine, which is close to unreportable from the user's side.
       At the smallest sizes the preview's stripes are now slightly coarser than the export's — that is
       the resolution limit, and it beats solid black. */
      htlSize=Math.max(2,Math.round(htlSize*(ps||1))); var htlW4=W*4;
      // The screen was permanently HORIZONTAL, which is the one angle a real engraving never uses, and
      // its edges were 1-bit hard. ANGLE turns the whole line screen, WEIGHT scales the ink so a tone
      // can be run heavy or light independently of the source exposure, SOFTNESS takes the aliased
      // step off the edge of every line.
      var htlAng=p.angle==null?0:FM.evalProp(p.angle,t);
      var htlRot=((htlAng%360)+360)%360!==0;
      var htlRad=htlAng*Math.PI/180, htlCos=Math.cos(htlRad), htlSin=Math.sin(htlRad);
      var htlWt=p.weight==null?1:FM.evalProp(p.weight,t); if(htlWt<0.2)htlWt=0.2; if(htlWt>2.5)htlWt=2.5;
      var htlSoft=p.softness==null?0:FM.evalProp(p.softness,t); if(htlSoft<0)htlSoft=0; if(htlSoft>4)htlSoft=4;
      for(var htlY=0;htlY<H;htlY++){ var htlRowMod=((htlY%htlSize)+htlSize)%htlSize; var htlRowBase=htlY*htlW4;
        for(var htlX=0;htlX<W;htlX++){ var htlI=htlRowBase+htlX*4; if(d[htlI+3]===0)continue;
          var htlL=(0.299*d[htlI]+0.587*d[htlI+1]+0.114*d[htlI+2])/255; if(htlL<0)htlL=0; else if(htlL>1)htlL=1;
          var htlM=htlRowMod;
          if(htlRot){ var htlV2=-htlX*htlSin+htlY*htlCos; htlM=htlV2%htlSize; if(htlM<0)htlM+=htlSize; }
          // THE CAP IS NOT COSMETIC — it is the queue-261 failure reachable through a new door. The
          // note above explains that once the threshold beats the period, EVERY row of every period is
          // inked and the layer is written solid black; `ps` shrinks the period on a reduced preview
          // plate, so at 1/3 scale the pitch here is 3px and a weight of 2.5 clears it for any tone
          // below 60% — the layer turns into a black rectangle mid-playback while the export is fine.
          // Caught by the queue-264 extremes sweep. Applied ONLY in the weighted branch: at weight 1
          // the legacy expression must stay bit-for-bit what it was, and it reaches the period only on
          // near-black tones, where solid ink is the right answer anyway.
          var htlThresh;
          if(htlWt===1) htlThresh=(1-htlL)*htlSize;
          else { htlThresh=(1-htlL)*htlSize*htlWt; var htlCap=htlSize-1; if(htlThresh>htlCap)htlThresh=htlCap; }
          var htlV;
          if(htlSoft>0){ var htlE=(htlM-htlThresh)/htlSoft; htlV=htlE<=0?0:(htlE>=1?255:Math.round(htlE*255)); }
          else htlV=(htlM<htlThresh)?0:255;
          d[htlI]=htlV; d[htlI+1]=htlV; d[htlI+2]=htlV; } } },
    clouds: function(d,W,H,p,t){ var cl_amt=FM.evalProp(p.amount,t); if(cl_amt==null)cl_amt=0.6; cl_amt=cl_amt<0?0:(cl_amt>1?1:cl_amt); if(cl_amt<=0)return; function cl_hash(cx,cy){ var cl_h=(cx*374761393+cy*668265263)|0; cl_h=(cl_h^(cl_h>>>13))*1274126177|0; cl_h=cl_h^(cl_h>>>16); return ((cl_h>>>0)%1000)/999; } function cl_smooth(cl_f){ return cl_f*cl_f*(3-2*cl_f); } var cl_sc=p.scale==null?100:Math.max(1,FM.evalProp(p.scale,t)); var cl_cells=cl_sc===100?[64,32,16]:[64*cl_sc/100,32*cl_sc/100,16*cl_sc/100]; var cl_wts=[0.5715,0.2857,0.1428]; var cl_dr=p.drift==null?0:FM.evalProp(p.drift,t); var cl_ox=cl_dr*t; var cl_col=p.color?hexToRGB(p.color):null; var cl_cr=cl_col?cl_col[0]/255:1, cl_cg=cl_col?cl_col[1]/255:1, cl_cb=cl_col?cl_col[2]/255:1; var cl_w4=W*4; for(var cl_y=0;cl_y<H;cl_y++){ for(var cl_x=0;cl_x<W;cl_x++){ var cl_i=cl_y*cl_w4+cl_x*4; if(d[cl_i+3]<=0)continue; var cl_sum=0; for(var cl_o=0;cl_o<3;cl_o++){ var cl_C=cl_cells[cl_o]; var cl_xs=cl_x+cl_ox; var cl_gx=Math.floor(cl_xs/cl_C), cl_gy=Math.floor(cl_y/cl_C); var cl_fx=(cl_xs-cl_gx*cl_C)/cl_C, cl_fy=(cl_y-cl_gy*cl_C)/cl_C; var cl_v00=cl_hash(cl_gx,cl_gy), cl_v10=cl_hash(cl_gx+1,cl_gy), cl_v01=cl_hash(cl_gx,cl_gy+1), cl_v11=cl_hash(cl_gx+1,cl_gy+1); var cl_sx=cl_smooth(cl_fx), cl_sy=cl_smooth(cl_fy); var cl_top=cl_v00+(cl_v10-cl_v00)*cl_sx; var cl_bot=cl_v01+(cl_v11-cl_v01)*cl_sx; cl_sum+=(cl_top+(cl_bot-cl_top)*cl_sy)*cl_wts[cl_o]; } var cl_g=cl_sum*255; if(cl_g<0)cl_g=0; if(cl_g>255)cl_g=255; d[cl_i]=d[cl_i]+(cl_g*cl_cr-d[cl_i])*cl_amt; d[cl_i+1]=d[cl_i+1]+(cl_g*cl_cg-d[cl_i+1])*cl_amt; d[cl_i+2]=d[cl_i+2]+(cl_g*cl_cb-d[cl_i+2])*cl_amt; } } },
    rays: function(d,W,H,p,t){ var raysCount=FM.evalProp(p.count,t); if(raysCount==null)raysCount=16; raysCount=Math.max(3,Math.min(64,Math.round(raysCount))); var raysCol=hexToRGB(p.color); if(!raysCol)raysCol=[255,255,255]; var raysCr=raysCol[0],raysCg=raysCol[1],raysCb=raysCol[2]; var raysPx=p.x==null?50:FM.evalProp(p.x,t); var raysPy=p.y==null?50:FM.evalProp(p.y,t); var raysCx=raysPx===50?W/2:W*(raysPx/100), raysCy=raysPy===50?H/2:H*(raysPy/100); var raysInt2=(p.intensity==null?60:FM.evalProp(p.intensity,t))/100; var raysPh=(p.phase==null?0:FM.evalProp(p.phase,t))*Math.PI/180; for(var raysY=0;raysY<H;raysY++){ var raysDy=raysY-raysCy; var raysRow=raysY*W*4; for(var raysX=0;raysX<W;raysX++){ var raysI=raysRow+raysX*4; if(d[raysI+3]===0)continue; var raysA=Math.atan2(raysDy,raysX-raysCx)+raysPh; var raysInt=Math.cos(raysA*raysCount)*0.5+0.5; var raysAmt=raysInt*raysInt2; var raysInv=1-raysAmt; d[raysI]=d[raysI]*raysInv+raysCr*raysAmt; d[raysI+1]=d[raysI+1]*raysInv+raysCg*raysAmt; d[raysI+2]=d[raysI+2]*raysInv+raysCb*raysAmt; } } },
    stripes: function(d,W,H,p,t,ps){ var stp_size=FM.evalProp(p.size,t); if(stp_size==null)stp_size=16; stp_size=Math.max(4,Math.min(80,stp_size)); var stp_period=Math.max(2,Math.round(stp_size*(ps||1))); /* px pattern period — x ps so a reduced preview plate matches the export, as halftone already does */  var stp_c=hexToRGB(p.color); var stp_r=stp_c[0],stp_g=stp_c[1],stp_b=stp_c[2];
      // Locked to a 45-degree diagonal at a 50% duty cycle mixed at a fixed 0.6 — the only thing you
      // could change was how WIDE they were. DIRECTION picks the axis, DUTY the bar-to-gap ratio,
      // STRENGTH how solid they are. All three defaults are the constants they replace.
      var stp_dir=p.direction==null?0:(Math.round(FM.evalProp(p.direction,t))|0);
      var stp_duty=p.duty==null?0.5:FM.evalProp(p.duty,t); if(stp_duty<0.05)stp_duty=0.05; if(stp_duty>0.95)stp_duty=0.95;
      var stp_half=stp_duty===0.5?stp_period*0.5:stp_period*stp_duty;
      var stp_k=p.strength==null?0.6:FM.evalProp(p.strength,t); if(stp_k<0)stp_k=0; if(stp_k>1)stp_k=1; if(stp_k<=0)return;
      var stp_ik=1-stp_k;
      for(var stp_y=0;stp_y<H;stp_y++){ var stp_row=stp_y*W*4; for(var stp_x=0;stp_x<W;stp_x++){ var stp_i=stp_row+stp_x*4; if(d[stp_i+3]<=0)continue;
        var stp_v=stp_dir===1?(stp_x-stp_y):(stp_dir===2?stp_y:(stp_dir===3?stp_x:(stp_x+stp_y)));
        var stp_m=stp_v%stp_period; if(stp_m<0)stp_m+=stp_period; if(stp_m<stp_half){ d[stp_i]=d[stp_i]*stp_ik+stp_r*stp_k; d[stp_i+1]=d[stp_i+1]*stp_ik+stp_g*stp_k; d[stp_i+2]=d[stp_i+2]*stp_ik+stp_b*stp_k; } } } },
    // ---- batch 9 (pixel) ----
    darkglow: function(d,W,H,p,t){ var dgAmt=FM.evalProp(p.amount,t); if(dgAmt==null)dgAmt=0.6; dgAmt=Math.max(0,Math.min(1,dgAmt)); if(dgAmt<=0)return; var dgThr=p.threshold==null?40:FM.evalProp(p.threshold,t); var dgN=W*H; var dgDark=new Float32Array(dgN); var dgI4,dgL; for(var dgi=0;dgi<dgN;dgi++){ dgI4=dgi*4; if(d[dgI4+3]>0){ dgL=0.299*d[dgI4]+0.587*d[dgI4+1]+0.114*d[dgI4+2]; if(dgL<(dgThr===40?102:dgThr/100*255))dgDark[dgi]=255-dgL; } } var dgR=p.radius==null?6:Math.max(1,Math.round(FM.evalProp(p.radius,t))),dgWin=2*dgR+1,dgInv=1/dgWin; var dgTmp=new Float32Array(dgN); var dgx,dgy,dgsum,dgrow,dgxa; for(dgy=0;dgy<H;dgy++){ dgrow=dgy*W; dgsum=0; for(dgx=-dgR;dgx<=dgR;dgx++){ dgxa=dgx<0?0:(dgx>=W?W-1:dgx); dgsum+=dgDark[dgrow+dgxa]; } for(dgx=0;dgx<W;dgx++){ dgTmp[dgrow+dgx]=dgsum*dgInv; var dgAdd=dgx+dgR+1; dgAdd=dgAdd>=W?W-1:dgAdd; var dgSub=dgx-dgR; dgSub=dgSub<0?0:dgSub; dgsum+=dgDark[dgrow+dgAdd]-dgDark[dgrow+dgSub]; } } for(dgx=0;dgx<W;dgx++){ dgsum=0; for(dgy=-dgR;dgy<=dgR;dgy++){ var dgya=dgy<0?0:(dgy>=H?H-1:dgy); dgsum+=dgTmp[dgya*W+dgx]; } for(dgy=0;dgy<H;dgy++){ dgDark[dgy*W+dgx]=dgsum*dgInv; var dgAddY=dgy+dgR+1; dgAddY=dgAddY>=H?H-1:dgAddY; var dgSubY=dgy-dgR; dgSubY=dgSubY<0?0:dgSubY; dgsum+=dgTmp[dgAddY*W+dgx]-dgTmp[dgSubY*W+dgx]; } } for(var dgj=0;dgj<dgN;dgj++){ dgI4=dgj*4; if(d[dgI4+3]>0){ var dgF=1-(dgDark[dgj]/255)*dgAmt; if(dgF<0)dgF=0; d[dgI4]=d[dgI4]*dgF; d[dgI4+1]=d[dgI4+1]*dgF; d[dgI4+2]=d[dgI4+2]*dgF; } } },
    stroke: function(d,W,H,p,t,ps){ var st_w=Math.round(FM.evalProp(p.width,t)); if(!(st_w>=1))st_w=4; if(st_w>16)st_w=16; st_w=Math.max(1,Math.round(st_w*(ps||1)));   /* PLATE px: the width the user set is in PROJECT px, and the plate shrinks with the playback quality tier — without this a 16px outline drew 16 plate px on a 0.36 plate, i.e. 44 project px, and the preview disagreed with the export by +154% */ var st_col=hexToRGB(p.color)||[255,255,255]; var st_N=W*H, st_w4=W*4; var st_x,st_y,st_i; var st_src=new Uint8Array(st_N); for(st_i=0;st_i<st_N;st_i++)st_src[st_i]=(d[st_i*4+3]>0)?1:0;
      // POSITION / SHAPE / SOFTNESS. Outside + Square + hard runs the ORIGINAL box dilation below,
      // untouched, so every existing stroke in every project is byte-for-byte what it was. Anything
      // else goes through a real distance field, because that is what the other three options need:
      // a box dilation is Chebyshev distance and cannot produce a round corner at all.
      var st_pos=p.position==null?0:(Math.round(FM.evalProp(p.position,t))|0);
      var st_shp=p.shape==null?0:(Math.round(FM.evalProp(p.shape,t))|0);
      var st_sft=p.softness==null?0:FM.evalProp(p.softness,t); if(st_sft<0)st_sft=0; if(st_sft>12)st_sft=12;
      st_sft*=(ps||1);   // softness is in PROJECT px like the width, so it scales with the plate too
      if(!(st_pos===0&&st_shp===0&&st_sft===0)){
        var stRound=st_shp===1;
        // Centre splits the width across the edge, which is what "centred" means in every other editor.
        var stOutW=st_pos===2?0:(st_pos===1?st_w/2:st_w);
        var stInW =st_pos===0?0:(st_pos===1?st_w/2:st_w);
        var stInv=null, stFo=null, stFi=null;
        if(stOutW>0) stFo=distanceField(st_src,W,H,stRound);          // background -> nearest shape px
        if(stInW>0){ stInv=new Uint8Array(st_N); for(st_i=0;st_i<st_N;st_i++)stInv[st_i]=st_src[st_i]?0:1;
          stFi=distanceField(stInv,W,H,stRound); }                     // shape px -> nearest background
        // Fully opaque out to (band - softness), fading to nothing at the band edge.
        var stCov=function(dist,band){ if(dist>band)return 0; if(st_sft<=0)return 1;
          var e=band-dist; if(e>=st_sft)return 1; return e/st_sft; };
        for(st_i=0;st_i<st_N;st_i++){
          var stA=0;
          if(st_src[st_i]===0){ if(stOutW>0&&stFo[st_i]>0) stA=stCov(stFo[st_i],stOutW); }
          else { if(stInW>0) stA=stCov(stFi[st_i],stInW); }
          if(stA<=0)continue; if(stA>1)stA=1;
          var stO=st_i*4;
          if(st_src[st_i]===0){ d[stO]=st_col[0]; d[stO+1]=st_col[1]; d[stO+2]=st_col[2]; d[stO+3]=255*stA; }
          else { // over the artwork: tint toward the stroke colour, never touch the shape's own alpha
            d[stO]=d[stO]+(st_col[0]-d[stO])*stA; d[stO+1]=d[stO+1]+(st_col[1]-d[stO+1])*stA; d[stO+2]=d[stO+2]+(st_col[2]-d[stO+2])*stA; }
        }
        return;
      }
      var st_h=new Uint8Array(st_N); for(st_y=0;st_y<H;st_y++){ var st_row=st_y*W; var st_acc=0; var st_lo,st_hi; for(st_x=0;st_x<W;st_x++){ st_lo=st_x-st_w; if(st_lo<0)st_lo=0; st_hi=st_x+st_w; if(st_hi>W-1)st_hi=W-1; if(st_x===0){ st_acc=0; for(var st_k=st_lo;st_k<=st_hi;st_k++)st_acc+=st_src[st_row+st_k]; } else { var st_addH=st_x+st_w; if(st_addH<=W-1)st_acc+=st_src[st_row+st_addH]; var st_remH=st_x-st_w-1; if(st_remH>=0)st_acc-=st_src[st_row+st_remH]; } st_h[st_row+st_x]=st_acc>0?1:0; } } var st_dil=new Uint8Array(st_N); for(st_x=0;st_x<W;st_x++){ var st_accV=0; var st_loV,st_hiV; for(st_y=0;st_y<H;st_y++){ st_loV=st_y-st_w; if(st_loV<0)st_loV=0; st_hiV=st_y+st_w; if(st_hiV>H-1)st_hiV=H-1; if(st_y===0){ st_accV=0; for(var st_kv=st_loV;st_kv<=st_hiV;st_kv++)st_accV+=st_h[st_kv*W+st_x]; } else { var st_addV=st_y+st_w; if(st_addV<=H-1)st_accV+=st_h[st_addV*W+st_x]; var st_remV=st_y-st_w-1; if(st_remV>=0)st_accV-=st_h[st_remV*W+st_x]; } st_dil[st_y*W+st_x]=st_accV>0?1:0; } } for(st_i=0;st_i<st_N;st_i++){ if(st_dil[st_i]===1 && st_src[st_i]===0){ var st_o=st_i*4; d[st_o]=st_col[0]; d[st_o+1]=st_col[1]; d[st_o+2]=st_col[2]; d[st_o+3]=255; } } },
    smoothedges: function(d,W,H,p,t){ var seR=Math.round(FM.evalProp(p.radius,t)); if(seR==null||isNaN(seR))seR=4; if(seR<1)return; if(seR>20)seR=20; var seW=W,seH=H,seN=seW*seH; var seA=new Float32Array(seN),seTmp=new Float32Array(seN); var sei,sex,sey; for(sei=0;sei<seN;sei++){ seA[sei]=d[sei*4+3]; } 
      /* Feathering ran as ONE symmetric box blur on alpha, so the matte always shrank INTO the artwork
         as you softened it, and a single box is a straight ramp — visibly banded on a big soft edge.
         CHOKE pushes the edge back out (or further in) by remapping alpha around the halfway point
         after the blur, so softening no longer costs coverage. QUALITY Smooth runs the box a second
         time: two boxes are a triangle falloff instead of a linear one, which is what kills the bands. */
      var seCh=p.choke==null?0:FM.evalProp(p.choke,t); if(seCh<-100)seCh=-100; if(seCh>100)seCh=100;
      var seQ=(p.quality==null?0:(Math.round(FM.evalProp(p.quality,t))|0))===1;
      var seWin=seR*2+1,seInv=1/seWin; for(sey=0;sey<seH;sey++){ var seRow=sey*seW,seSum=0,sek; for(sek=-seR;sek<=seR;sek++){ var seXc=sek<0?0:(sek>=seW?seW-1:sek); seSum+=seA[seRow+seXc]; } for(sex=0;sex<seW;sex++){ seTmp[seRow+sex]=seSum*seInv; var seAddX=sex+seR+1; seAddX=seAddX>=seW?seW-1:seAddX; var seSubX=sex-seR; seSubX=seSubX<0?0:seSubX; seSum+=seA[seRow+seAddX]-seA[seRow+seSubX]; } } for(sex=0;sex<seW;sex++){ var seSumV=0,sekk; for(sekk=-seR;sekk<=seR;sekk++){ var seYc=sekk<0?0:(sekk>=seH?seH-1:sekk); seSumV+=seTmp[seYc*seW+sex]; } for(sey=0;sey<seH;sey++){ var seVal=seSumV*seInv; seA[sey*seW+sex]=seVal<0?0:(seVal>255?255:seVal); var seAddY=sey+seR+1; seAddY=seAddY>=seH?seH-1:seAddY; var seSubY=sey-seR; seSubY=seSubY<0?0:seSubY; seSumV+=seTmp[seAddY*seW+sex]-seTmp[seSubY*seW+sex]; } }
      if(seQ){                                     // second box pass -> triangle falloff
        for(sey=0;sey<seH;sey++){ var qRow=sey*seW, qS=0, qk;
          for(qk=-seR;qk<=seR;qk++){ var qX=qk<0?0:(qk>=seW?seW-1:qk); qS+=seA[qRow+qX]; }
          for(sex=0;sex<seW;sex++){ seTmp[qRow+sex]=qS*seInv; var qA=sex+seR+1; qA=qA>=seW?seW-1:qA; var qB=sex-seR; qB=qB<0?0:qB; qS+=seA[qRow+qA]-seA[qRow+qB]; } }
        for(sex=0;sex<seW;sex++){ var qSv=0, qkk;
          for(qkk=-seR;qkk<=seR;qkk++){ var qY=qkk<0?0:(qkk>=seH?seH-1:qkk); qSv+=seTmp[qY*seW+sex]; }
          for(sey=0;sey<seH;sey++){ seA[sey*seW+sex]=qSv*seInv; var qAy=sey+seR+1; qAy=qAy>=seH?seH-1:qAy; var qBy=sey-seR; qBy=qBy<0?0:qBy; qSv+=seTmp[qAy*seW+sex]-seTmp[qBy*seW+sex]; } }
      }
      /* CHOKE as a threshold shift around the half-alpha point: k>0 pushes the edge outward (a pixel
         needs less blurred alpha to count as inside), k<0 pulls it in. Zero leaves every value alone. */
      var seK=seCh/100;
      for(sei=0;sei<seN;sei++){ var v=seA[sei];
        if(seK!==0){ v=(v-127.5)*(1+Math.abs(seK)*3)+127.5+seK*127.5; if(v<0)v=0; else if(v>255)v=255; }
        d[sei*4+3]=v; } },
    blocknoise: function(d,W,H,p,t,ps){ var bnAmt=FM.evalProp(p.amount,t); if(bnAmt==null)bnAmt=0.5; bnAmt=Math.max(0,Math.min(1,bnAmt)); var bnK=bnAmt*0.6, bnInv=1-bnK; if(bnK<=0)return; var bnSpd=p.speed==null?8:FM.evalProp(p.speed,t); var bnFrame=Math.floor(t*bnSpd)|0, bnW4=W*4; var bnSz=p.size==null?6:Math.max(1,FM.evalProp(p.size,t)); bnSz=Math.max(1,bnSz*(ps||1)); /* px pattern period — x ps so a reduced preview plate matches the export, as halftone already does */  var bnAsp=p.aspect==null?1:Math.max(0.1,FM.evalProp(p.aspect,t)); var bnSzY=bnSz*bnAsp; for(var bnY=0;bnY<H;bnY++){ var bnBy=(bnY/bnSzY)|0, bnRow=bnY*bnW4; for(var bnX=0;bnX<W;bnX++){ var bnI=bnRow+bnX*4; if(d[bnI+3]<=0)continue; var bnBx=(bnX/bnSz)|0; var bnHsh=(bnBx*374761393+bnBy*668265263+bnFrame*2147483647)|0; bnHsh=(bnHsh^(bnHsh>>>13))*1274126177|0; bnHsh=bnHsh^(bnHsh>>>16); var bnG=(bnHsh>>>0)&255; d[bnI]=d[bnI]*bnInv+bnG*bnK; d[bnI+1]=d[bnI+1]*bnInv+bnG*bnK; d[bnI+2]=d[bnI+2]*bnInv+bnG*bnK; } } },
    starfield: function(sf_d,sf_W,sf_H,sf_p,sf_t){ var sf_amt=FM.evalProp(sf_p.amount,sf_t); if(sf_amt==null)sf_amt=0.5; sf_amt=Math.max(0,Math.min(1,sf_amt)); var sf_thr=sf_amt*0.03; if(sf_thr<=0)return; var sf_col=hexToRGB(sf_p.color)||[255,255,255]; var sf_w4=sf_W*4;
      // Every star was a single pixel of one flat colour. At 1080p that is not a star, it is sensor
      // dirt, and a one-pixel highlight is exactly what an encoder throws away — so it also shimmered
      // to nothing on export. SIZE hashes on the CELL rather than the pixel so a star becomes a block
      // that survives compression; VARIATION gives each one its own brightness so the field has depth
      // instead of reading as a flat stipple; TWINKLE moves them.
      var sf_szP=sf_p.size==null?1:Math.round(FM.evalProp(sf_p.size,sf_t)); if(sf_szP<1)sf_szP=1; if(sf_szP>8)sf_szP=8;
      var sf_tw=sf_p.twinkle==null?0:FM.evalProp(sf_p.twinkle,sf_t); if(sf_tw<0)sf_tw=0; if(sf_tw>1)sf_tw=1;
      var sf_var=sf_p.variation==null?0:FM.evalProp(sf_p.variation,sf_t); if(sf_var<0)sf_var=0; if(sf_var>1)sf_var=1;
      var sf_plain=sf_szP===1&&sf_tw===0&&sf_var===0;
      for(var sf_y=0;sf_y<sf_H;sf_y++){ var sf_row=sf_y*sf_w4; for(var sf_x=0;sf_x<sf_W;sf_x++){ var sf_i=sf_row+sf_x*4; if(sf_d[sf_i+3]<=0)continue;
        var sf_cx=sf_szP===1?sf_x:Math.floor(sf_x/sf_szP), sf_cy=sf_szP===1?sf_y:Math.floor(sf_y/sf_szP);
        var sf_h=(sf_cx*374761393+sf_cy*668265263)|0; sf_h=(sf_h^(sf_h>>>13))*1274126177; sf_h=sf_h^(sf_h>>>16);
        var sf_r=(sf_h>>>0)/4294967295;
        if(sf_r<sf_thr){
          if(sf_plain){ sf_d[sf_i]=sf_col[0]; sf_d[sf_i+1]=sf_col[1]; sf_d[sf_i+2]=sf_col[2]; sf_d[sf_i+3]=255; }
          else { var sf_b=1;
            if(sf_var>0){ var sf_hv=((sf_cx*83492791)^(sf_cy*2654435761))>>>0; sf_hv=(sf_hv^(sf_hv>>>15))>>>0;
              sf_b*=1-sf_var*((sf_hv>>>8)/16777216)*0.9; }
            // THE PHASE HASH MUST AVALANCHE. `(cx*k1)^(cy*k2)` on a 96px plate tops out around 2^21,
            // so `>>>8 / 2^24` returned ~0.004 for EVERY star: they all shared one phase and dimmed in
            // lockstep, which is a global flicker and not a twinkle at all. Worse, it was invisible at
            // the obvious test time — sin(1.5) is 0.997, so the dimming rounded clean away and the
            // control read as dead. Same mix as sf_h two lines up, which does it correctly.
            if(sf_tw>0){ var sf_ht=((sf_cx*40503)^(sf_cy*12289))|0; sf_ht=(sf_ht^(sf_ht>>>13))*1274126177|0; sf_ht=(sf_ht^(sf_ht>>>16))>>>0;
              var sf_pz=(sf_ht/4294967295)*6.283;
              sf_b*=1-sf_tw*0.5*(1-Math.sin(sf_t*3+sf_pz)); }
            if(sf_b<0)sf_b=0;
            sf_d[sf_i]=sf_col[0]*sf_b; sf_d[sf_i+1]=sf_col[1]*sf_b; sf_d[sf_i+2]=sf_col[2]*sf_b; sf_d[sf_i+3]=255; }
        } } } },
    // ---- batch 10 (pixel) ----
    bumpmap: function(d,W,H,p,t){ var bmAmt=FM.evalProp(p.amount,t); if(bmAmt==null)bmAmt=1.2; bmAmt=Math.max(0,Math.min(3,bmAmt)); var bmS=fxSrc(d); var bmW4=W*4;
      // Every embossed surface in the app was lit from the same top-left corner at the same depth.
      // ANGLE moves the key light, RELIEF changes how deep the surface reads (it scales the normal's
      // z: a flatter z tilts the normals further, so MORE relief means a SMALLER constant), AMBIENT is
      // the 0.5 floor that decides how dark the unlit side goes.
      // THE 225 SPECIAL CASE IS NOT SUPERSTITION — EFFECTS-PLAN flags it and it is real:
      // Math.cos(225°) * Math.SQRT1_2 is -0.5000000000000001, not the -0.5 written here, so computing
      // the default from the angle instead of short-circuiting would change every existing bump map.
      var bmAngP=p.angle==null?225:FM.evalProp(p.angle,t);
      var bmRelP=p.relief==null?100:FM.evalProp(p.relief,t); if(bmRelP<10)bmRelP=10; if(bmRelP>400)bmRelP=400;
      var bmAmbP=p.ambient==null?50:FM.evalProp(p.ambient,t); if(bmAmbP<0)bmAmbP=0; if(bmAmbP>100)bmAmbP=100;
      var bmK=bmRelP===100?4:4*(100/bmRelP);
      var bmAmb=bmAmbP===50?0.5:bmAmbP/100;
      var bmLx,bmLy;
      if(bmAngP===225){ bmLx=-0.5; bmLy=-0.5; }
      else { var bmRad=bmAngP*Math.PI/180; bmLx=Math.cos(bmRad)*Math.SQRT1_2; bmLy=Math.sin(bmRad)*Math.SQRT1_2; }
      var bmLz=1; var bmLlen=Math.sqrt(bmLx*bmLx+bmLy*bmLy+bmLz*bmLz); bmLx/=bmLlen; bmLy/=bmLlen; bmLz/=bmLlen; for(var bmY=0;bmY<H;bmY++){ var bmYu=bmY>0?bmY-1:0; var bmYd=bmY<H-1?bmY+1:H-1; for(var bmX=0;bmX<W;bmX++){ var bmI=(bmY*W+bmX)*4; if(bmS[bmI+3]===0){ d[bmI]=bmS[bmI]; d[bmI+1]=bmS[bmI+1]; d[bmI+2]=bmS[bmI+2]; continue; } var bmXl=bmX>0?bmX-1:0; var bmXr=bmX<W-1?bmX+1:W-1; var bmIl=(bmY*W+bmXl)*4; var bmIr=(bmY*W+bmXr)*4; var bmIu=(bmYu*W+bmX)*4; var bmId=(bmYd*W+bmX)*4; var bmLumL=0.299*bmS[bmIl]+0.587*bmS[bmIl+1]+0.114*bmS[bmIl+2]; var bmLumR=0.299*bmS[bmIr]+0.587*bmS[bmIr+1]+0.114*bmS[bmIr+2]; var bmLumU=0.299*bmS[bmIu]+0.587*bmS[bmIu+1]+0.114*bmS[bmIu+2]; var bmLumD=0.299*bmS[bmId]+0.587*bmS[bmId+1]+0.114*bmS[bmId+2]; var bmGx=(bmLumR-bmLumL)/255; var bmGy=(bmLumD-bmLumU)/255; var bmNx=-bmGx, bmNy=-bmGy, bmNz=bmK; var bmNlen=Math.sqrt(bmNx*bmNx+bmNy*bmNy+bmNz*bmNz); if(bmNlen<1e-6)bmNlen=1e-6; bmNx/=bmNlen; bmNy/=bmNlen; bmNz/=bmNlen; var bmDiff=bmNx*bmLx+bmNy*bmLy+bmNz*bmLz; if(bmDiff<0)bmDiff=0; var bmF=bmAmb+bmAmt*0.6*bmDiff; var bmR=bmS[bmI]*bmF; var bmG=bmS[bmI+1]*bmF; var bmB=bmS[bmI+2]*bmF; d[bmI]=bmR>255?255:(bmR<0?0:bmR); d[bmI+1]=bmG>255?255:(bmG<0?0:bmG); d[bmI+2]=bmB>255?255:(bmB<0?0:bmB); } } },
    /* EDGE GLOW — finds edges, blurs the edge magnitude, and screens a colour over the result.
     *
     * GLOW ON is the whole design, and the mapping is not a coincidence: "the layer" versus "the
     * media inside the layer" IS "alpha edges versus luminance edges". That is why the control can
     * be an honest description of what changes rather than a mode flag bolted on the side.
     *   LAYER (0) — Sobel over the ALPHA channel: the SILHOUETTE. A flat-colour rectangle and a line
     *       of single-colour text have no interior luminance for the old path to find, so the effect
     *       was a silent no-op on them — measured at 0 of 76800 pixels changed on a flat shape
     *       filling the frame. This is the setting that makes it work on shapes and text.
     *   MEDIA (1) — Sobel over LUMINANCE: contrast edges INSIDE the picture. Exactly what this
     *       effect has always done, which is why `legacy: 1` in the schema is not a taste call: it
     *       is the one setting under which an instance saved before this change renders unchanged.
     *   BOTH (2) — max() of the two, not a sum. Where only one field fires the two rules agree
     *       exactly (x + 0 = max(x, 0)), so the choice only shows up where both fire — the silhouette,
     *       and anything thin enough that its two edges sit inside one blur radius. That is precisely
     *       where the glow is already at its brightest, and adding there just clips. Measured at
     *       amount 1.5, radius 8, white, with the alternative built and run: on a photograph sum blew
     *       3470 pixels to pure white against max's 2684 (+29%), on a line of 70px text 5120 against
     *       4439 (+15%), and the reach was the same in both. max keeps the falloff; sum spends it.
     *
     * BLOOM. A glow that cannot leave the shape is not a glow. Layer and Both may write pixels that
     * were fully transparent and raise their alpha — Stroke and Drop Shadow already grow a silhouette
     * the same way, so nothing downstream assumes they can't: the plate drawPixelEffect hands us is
     * PROJECT-sized (cleared, so "outside" really is alpha 0), and the composite step draws the whole
     * plate through the layer's opacity and blend mode, so a grown silhouette needs nothing from it.
     * The frame is the limit — a glow on a layer at the edge of the comp is cut by the comp, like
     * every other pixel effect here. MEDIA deliberately stays inside the silhouette: its edges belong
     * to the picture, the outer halo it would throw IS the silhouette (which Layer draws better from
     * the alpha), and holding it in is what keeps an untouched old project byte-identical.
     *
     * COMPOSITE. Over an opaque pixel this is the original screen blend, byte for byte. Where the
     * glow reaches transparent ground it lays down its own colour at coverage ga = min(1, g):
     *     A' = a + (1-a)*ga          A'*C' = a*screen(C, colour*g) + (1-a)*ga*colour
     * At a = 1 that collapses to the old line exactly; at a = 0 it is flat glow colour at alpha ga.
     *
     * FALLOFF. One box pass over a 1px Sobel ridge is a flat-topped slab with a hard cutoff — it
     * reads as a band, not as light. Three passes (a near-Gaussian by the central limit theorem)
     * cost two extra sweeps and give a falloff that actually looks like a glow. The user's radius is
     * split across the passes so it still means "how far the glow reaches" (measured: radius 8 ->
     * 8px of reach). A sliding-window box blur is O(N) regardless of radius, so a wide glow costs
     * the same as a tight one — which is why the slider can run to 60px without a performance cap.
     *
     * LENGTHS. radius is PROJECT px and multiplies by ps — see plateScale. Take the multiply away and
     * a half-scale preview blooms 24 project px where the export blooms 15 (measured, radius 20), so
     * you would be judging a glow the file will not contain.
     *
     * LEGACY. `source` absent = saved before this control existed: luminance only, clipped to the
     * silhouette, one box pass, radius 3 — the original kernel, byte for byte at ps 1. Touching any
     * control writes `source` and moves that instance onto the new engine, which is what touching a
     * control is supposed to mean. */
    edgeglow: function (d, W, H, p, t, ps) {
      /* Both fallbacks here USED to be unreachable, and between them a params-less instance drew
       * absolutely nothing (measured: 0 pixels changed). evalProp(undefined) returns 0, not null, so
       * `if (egAmt == null) egAmt = 1.5` never fired and Amount defaulted to 0; hexToRGB(undefined)
       * returns [0,0,0], not null, so `if (!egCol)` never fired and the colour defaulted to black,
       * which screen-blends to nothing anyway. Test the PARAM, not the evaluated value — the same
       * fix applyPixelFx already carries for a params-less Threshold. Every instance the app itself
       * creates goes through fxRegistry.makeInstance, which writes both keys, so nothing saved
       * changes; this is for presets, imported JSON and hand-written ops. */
      var egAmt = p.amount == null ? 1.5 : FM.evalProp(p.amount, t);
      egAmt = Math.max(0, Math.min(4, egAmt)); if (!(egAmt > 0)) return;
      var egCol = p.color ? hexToRGB(p.color) : [255, 255, 255];
      var egLegacy = (p.source == null);
      var egSrc = egLegacy ? 1 : Math.max(0, Math.min(2, Math.round(FM.evalProp(p.source, t) || 0)));
      var egS = ps || 1;
      var egRadP = p.radius == null ? 3 : FM.evalProp(p.radius, t);   // PROJECT px (3 = the old hardcode)
      if (!(egRadP >= 1)) egRadP = 3; if (egRadP > 60) egRadP = 60;
      var egRad = Math.max(1, Math.round(egRadP * egS));              // -> PLATE px
      var egN = W * H, egi, egx, egy, egp;

      // --- edge field ---------------------------------------------------------------------------
      // Sobel magnitude of `src` into `out`; take=1 keeps whichever of the two sources is stronger.
      // Both fields are 0..1020, so Layer and Media are on one scale and Amount means the same thing
      // in every setting.
      function egSobel(src, out, take) {
        var y, x, xm, xp, r0, r1, r2, TL, Tv, TR, Lv, Rv, BL, Bv, BR, gx, gy, m;
        for (y = 0; y < H; y++) {
          r0 = (y > 0 ? y - 1 : 0) * W; r1 = y * W; r2 = (y < H - 1 ? y + 1 : H - 1) * W;
          for (x = 0; x < W; x++) {
            xm = x > 0 ? x - 1 : 0; xp = x < W - 1 ? x + 1 : W - 1;
            TL = src[r0 + xm]; Tv = src[r0 + x]; TR = src[r0 + xp];
            Lv = src[r1 + xm]; Rv = src[r1 + xp];
            BL = src[r2 + xm]; Bv = src[r2 + x]; BR = src[r2 + xp];
            gx = (TR + 2 * Rv + BR) - (TL + 2 * Lv + BL);
            gy = (BL + 2 * Bv + BR) - (TL + 2 * Tv + TR);
            m = Math.sqrt(gx * gx + gy * gy);
            if (take && m <= out[r1 + x]) continue;
            out[r1 + x] = m;
          }
        }
      }
      var egE = new Float32Array(egN), egField = new Float32Array(egN);
      if (egSrc !== 0) {   // MEDIA / BOTH: luminance
        for (egi = 0; egi < egN; egi++) { egp = egi * 4; egField[egi] = 0.299 * d[egp] + 0.587 * d[egp + 1] + 0.114 * d[egp + 2]; }
        egSobel(egField, egE, 0);
      }
      if (egSrc !== 1) {   // LAYER / BOTH: the alpha silhouette (no luminance pass at all in Layer)
        for (egi = 0; egi < egN; egi++) egField[egi] = d[egi * 4 + 3];
        egSobel(egField, egE, egSrc === 2 ? 1 : 0);
      }

      /* --- blur the edge magnitude ---------------------------------------------------------------
       * THREE passes, and the number is measured, not guessed. Alpha of the outward bloom read pixel
       * by pixel out from a rect's edge (radius 12, amount 1.5, white):
       *   1 pass   122 122 122 122 122 122 122 122 122 122 122 122 61 0   <- a flat slab and a cliff
       *   2 passes 226 208 190 172 154 136 118 100 81 63 45 27 9 0        <- a linear tent
       *   3 passes 254 246 229 204 170 134 103 76 52 34 19 8 2 0          <- a bright rim, smooth tail
       *   4 passes 255 255 246 210 169 127 89 58 35 19 9 3 1 0            <- clipped, no better
       * One box pass over a 1px Sobel ridge cannot be a glow: it is a band of constant brightness
       * with a hard edge, and it looks like one. Cost at the phone backing store, interleaved over
       * 15 rounds x 2 sessions: 47-51ms at 1 pass, 63-65 at 2, 72-81 at 3, 88-91 at 4. The third
       * pass buys the falloff; the fourth buys clipping.
       * A LEGACY instance still runs exactly one pass — that IS its old look.
       * The radius is split across the passes so `radius` keeps meaning total reach, and each pass
       * is the same clamped-edge sliding window the old code used, H into egField then V back into
       * egE, so a one-pass run reproduces the original values exactly (divide, not multiply by a
       * reciprocal — 1/win is inexact and the last ULP can flip a rounded byte). */
      var egPasses = egLegacy ? 1 : 3, egRp = [], egPi, egBase = Math.floor(egRad / egPasses), egRem = egRad - egBase * egPasses;
      for (egPi = 0; egPi < egPasses; egPi++) egRp.push(Math.max(1, egBase + (egPi < egRem ? 1 : 0)));
      for (egPi = 0; egPi < egPasses; egPi++) {
        var egR = egRp[egPi], egDiv = egR * 2 + 1, egk, egj, egAcc, egRow, egc;
        for (egy = 0; egy < H; egy++) {
          egAcc = 0; egRow = egy * W;
          for (egk = -egR; egk <= egR; egk++) { egc = egk < 0 ? 0 : (egk > W - 1 ? W - 1 : egk); egAcc += egE[egRow + egc]; }
          for (egx = 0; egx < W; egx++) {
            egField[egRow + egx] = egAcc / egDiv;
            var egin = egx + egR + 1, egout = egx - egR;
            egAcc += egE[egRow + (egin > W - 1 ? W - 1 : egin)] - egE[egRow + (egout < 0 ? 0 : egout)];
          }
        }
        for (egx = 0; egx < W; egx++) {
          egAcc = 0;
          for (egj = -egR; egj <= egR; egj++) { egc = egj < 0 ? 0 : (egj > H - 1 ? H - 1 : egj); egAcc += egField[egc * W + egx]; }
          for (egy = 0; egy < H; egy++) {
            egE[egy * W + egx] = egAcc / egDiv;
            var eginy = egy + egR + 1, egouty = egy - egR;
            egAcc += egField[(eginy > H - 1 ? H - 1 : eginy) * W + egx] - egField[(egouty < 0 ? 0 : egouty) * W + egx];
          }
        }
      }

      // --- composite ----------------------------------------------------------------------------
      /* BRIGHTNESS also scales with ps, and that is not obvious. A Sobel magnitude is a per-pixel
       * derivative, so an edge's ridge carries the same total energy at any plate scale; the blur
       * then spreads that fixed energy over the window, so the PEAK goes as 1/egRad — and egRad is
       * radius x ps. Scaling the radius alone therefore fixes the glow's SIZE and leaves it 1/ps
       * times too bright: measured on the shape subject at radius 10, the bloom carried 2577 px of
       * alpha at ps 1 and 3920 at ps 0.34, a 52% brighter preview than the export. One factor of ps
       * cancels it exactly, and is a no-op at ps 1 (export, thumbnails, a 1:1 preview). */
      var egcr = egCol[0], egcg = egCol[1], egcb = egCol[2], egBloom = (egSrc !== 1);
      for (egi = 0; egi < egN; egi++) {
        egp = egi * 4;
        var ega0 = d[egp + 3];
        if (ega0 <= 0 && !egBloom) continue;
        var egg = (egE[egi] / 255) * egAmt * egS;
        if (egg <= 0) continue;
        var egsr = egcr * egg, egsg = egcg * egg, egsb = egcb * egg;
        if (egsr > 255) egsr = 255; if (egsg > 255) egsg = 255; if (egsb > 255) egsb = 255;
        var egr = 255 - (255 - d[egp]) * (255 - egsr) / 255;
        var egG = 255 - (255 - d[egp + 1]) * (255 - egsg) / 255;
        var egb = 255 - (255 - d[egp + 2]) * (255 - egsb) / 255;
        if (!egBloom || ega0 >= 255) { d[egp] = egr; d[egp + 1] = egG; d[egp + 2] = egb; continue; }   // the original line
        var ega = ega0 / 255, egga = egg > 1 ? 1 : egg, egA = ega + (1 - ega) * egga;
        if (egA <= 0) continue;
        var egw0 = ega / egA, egw1 = (1 - ega) * egga / egA;
        d[egp] = egr * egw0 + egcr * egw1;
        d[egp + 1] = egG * egw0 + egcg * egw1;
        d[egp + 2] = egb * egw0 + egcb * egw1;
        d[egp + 3] = egA * 255;
      }
    },
    contourlines: function(d,W,H,p,t){ var clLv=Math.round(FM.evalProp(p.levels,t)||8); if(clLv<2)clLv=2; if(clLv>24)clLv=24; var clS=fxSrc(d),clW4=W*4,clScl=clLv/255; var clBand=new Int16Array(W*H);
      /* Contours were hairline-thin black over the untouched image, traced straight off RAW luminance
         — so real footage shredded into confetti rather than forming contours, and a clean map on
         white was impossible. SMOOTH blurs the luminance before banding, which is what turns noise
         into contours. THICKNESS and PAPER are above. */
      var clSm=p.smooth==null?0:Math.round(FM.evalProp(p.smooth,t)); if(clSm<0)clSm=0; if(clSm>8)clSm=8;
      var clTh=p.thickness==null?1:Math.round(FM.evalProp(p.thickness,t)); if(clTh<1)clTh=1; if(clTh>6)clTh=6;
      var clPaper=(p.paper==null?0:(Math.round(FM.evalProp(p.paper,t))|0))===1;
      var clHit=new Uint8Array(W*H);
      var clLumA=new Float32Array(W*H);
      /* BOUND BY THE FRAME, NOT THE BUFFER (queue 474). `clS` is the SHARED scratch, which only ever
         grows — after one full-size frame it stays at that size forever. Looping to its length on a
         small frame (every effect-browser thumbnail is one) ran ~200x the needed iterations, all of
         them writing past the end of clLumA where a typed array silently discards them. The picture
         was never wrong; the work was pure waste on the one surface that renders 199 of them. */
      for(var cLi=0,cLj=0;cLi<d.length;cLi+=4,cLj++) clLumA[cLj]=0.299*clS[cLi]+0.587*clS[cLi+1]+0.114*clS[cLi+2];
      if(clSm>0){ var clT=new Float32Array(W*H), clWin=clSm*2+1, clInv=1/clWin, ca,cb2,cs2,cidx;
        for(ca=0;ca<H;ca++){ var cRow=ca*W; cs2=0;
          for(cb2=-clSm;cb2<=clSm;cb2++){ cidx=cb2<0?0:(cb2>=W?W-1:cb2); cs2+=clLumA[cRow+cidx]; }
          for(cb2=0;cb2<W;cb2++){ clT[cRow+cb2]=cs2*clInv;
            var cA=cb2+clSm+1; cA=cA>=W?W-1:cA; var cB=cb2-clSm; cB=cB<0?0:cB; cs2+=clLumA[cRow+cA]-clLumA[cRow+cB]; } }
        for(cb2=0;cb2<W;cb2++){ cs2=0;
          for(ca=-clSm;ca<=clSm;ca++){ cidx=ca<0?0:(ca>=H?H-1:ca); cs2+=clT[cidx*W+cb2]; }
          for(ca=0;ca<H;ca++){ clLumA[ca*W+cb2]=cs2*clInv;
            var cAy=ca+clSm+1; cAy=cAy>=H?H-1:cAy; var cBy=ca-clSm; cBy=cBy<0?0:cBy; cs2+=clT[cAy*W+cb2]-clT[cBy*W+cb2]; } } } for(var clI=0,clJ=0;clI<d.length;clI+=4,clJ++){ var clB=Math.floor(clLumA[clJ]*clScl); if(clB>=clLv)clB=clLv-1; if(clB<0)clB=0; clBand[clJ]=clB; } for(var clY=0;clY<H;clY++){ for(var clX=0;clX<W;clX++){ var clIdx=(clY*W+clX)*4; if(clS[clIdx+3]===0)continue; var clP=clY*W+clX,clBc=clBand[clP],clXr=clX+1<W?clX+1:clX,clYb=clY+1<H?clY+1:clY,clBr=clBand[clY*W+clXr],clBb=clBand[clYb*W+clX]; if(clBc!==clBr||clBc!==clBb){ clHit[clP]=1; } } }
      /* THICKNESS: a hairline contour disappears at 1080p. Dilate the hit mask instead of re-tracing. */
      if(clTh>1){ var clD=new Uint8Array(W*H), clRq=clTh-1, cx2, cy2, ci2, cj2;
        for(cy2=0;cy2<H;cy2++) for(cx2=0;cx2<W;cx2++){ var on=0;
          for(ci2=-clRq;ci2<=clRq&&!on;ci2++){ var yy2=cy2+ci2; if(yy2<0||yy2>=H)continue;
            for(cj2=-clRq;cj2<=clRq;cj2++){ var xx2=cx2+cj2; if(xx2<0||xx2>=W)continue;
              if(clHit[yy2*W+xx2]){ on=1; break; } } }
          clD[cy2*W+cx2]=on; }
        clHit=clD; }
      /* PAPER: "Lines only" clears to white first, which is the difference between a topographic MAP
         and a photo with lines scribbled on it — the thing the row actually asks for. */
      for(var cq=0;cq<W*H;cq++){ var co=cq*4; if(clS[co+3]===0)continue;
        if(clPaper){ if(clHit[cq]){ d[co]=0; d[co+1]=0; d[co+2]=0; } else { d[co]=255; d[co+1]=255; d[co+2]=255; } }
        else if(clHit[cq]){ d[co]=0; d[co+1]=0; d[co+2]=0; } }
    },
    grunge: function(gr_d,gr_W,gr_H,gr_p,gr_t){ var gr_amt=FM.evalProp(gr_p.amount,gr_t); if(gr_amt==null)gr_amt=0.5; gr_amt=Math.max(0,Math.min(1,gr_amt)); var gr_thr=gr_amt*0.55, gr_mot=gr_amt*0.15; var gr_w4=gr_W*4;
      // The dirt was a single-pixel speckle that always dried to black — which at 1080p reads as
      // compression noise, not grime, and gave no way to get rust, sepia or soot. SCALE hashes on a
      // CELL so the grime has a grain size; DARKNESS controls how far down the speckle pulls;
      // COLOUR tints only the dirt, never the clean pixels.
      var gr_sc=gr_p.scale==null?1:Math.round(FM.evalProp(gr_p.scale,gr_t)); if(gr_sc<1)gr_sc=1; if(gr_sc>24)gr_sc=24;
      var gr_dk=gr_p.darkness==null?1:FM.evalProp(gr_p.darkness,gr_t); if(gr_dk<0)gr_dk=0; if(gr_dk>1)gr_dk=1;
      var gr_cm=gr_p.color==null?0:(Math.round(FM.evalProp(gr_p.color,gr_t))|0);
      var gr_tint=gr_cm===1?[122,60,24]:(gr_cm===2?[148,116,66]:(gr_cm===3?[38,34,30]:null)); for(var gr_y=0;gr_y<gr_H;gr_y++){ var gr_row=gr_y*gr_w4; for(var gr_x=0;gr_x<gr_W;gr_x++){ var gr_i=gr_row+gr_x*4; if(gr_d[gr_i+3]<=0)continue; var gr_gx=gr_sc===1?gr_x:Math.floor(gr_x/gr_sc), gr_gy=gr_sc===1?gr_y:Math.floor(gr_y/gr_sc);
        var gr_h=(gr_gx*73856093)^(gr_gy*19349663); gr_h=gr_h^(gr_h>>>13); gr_h=(gr_h*1274126177)>>>0; var gr_n=(gr_h>>>8)/16777216;
        var gr_h2=(gr_gx*83492791)^(gr_gy*2654435761); gr_h2=gr_h2^(gr_h2>>>15); gr_h2=(gr_h2*40503)>>>0; var gr_n2=(gr_h2>>>8)/16777216;
        var gr_mul=1-gr_mot*(gr_n-0.5); var gr_hit=gr_n<gr_thr;
        if(gr_hit){ var gr_v=0.25+0.6*gr_n2; gr_mul*=gr_dk===1?gr_v:1-gr_dk*(1-gr_v); }
        if(gr_mul<0)gr_mul=0;
        gr_d[gr_i]=gr_d[gr_i]*gr_mul; gr_d[gr_i+1]=gr_d[gr_i+1]*gr_mul; gr_d[gr_i+2]=gr_d[gr_i+2]*gr_mul;
        if(gr_tint&&gr_hit){ var gr_w=(1-gr_mul)*0.75;
          gr_d[gr_i]=gr_d[gr_i]+(gr_tint[0]-gr_d[gr_i])*gr_w;
          gr_d[gr_i+1]=gr_d[gr_i+1]+(gr_tint[1]-gr_d[gr_i+1])*gr_w;
          gr_d[gr_i+2]=gr_d[gr_i+2]+(gr_tint[2]-gr_d[gr_i+2])*gr_w; }
        } } },
    /* Iridescence — its FM.EFFECTS def says WHY Blur and Motion exist; this says how.
     *
     * MOTION IS A PHASE, NOT A LENGTH, which is why it is the one number in here with no `ps` on it.
     * It joins the spatial term (x+y)/iri_sc, and iri_sc already carries ps, so one hue cycle covers
     * the same distance on a reduced preview plate as on the export. Measured against a full-res
     * render, a half-size plate lands 2.468 mean |Δ| away with Motion off and 2.463 with Motion 60 —
     * that is the plate's own resample floor, not drift. BLUR *is* a length and does multiply by ps;
     * take that multiply away and the same half-size plate goes from 1.626 to 7.028 at Blur 12, i.e.
     * WORSE than not blurring at all, i.e. a preview that visibly disagrees with the export.
     * (Neither is a ctx.filter length, so renderScale never applies here — a PIXEL_FX kernel is
     * handed a byte array and no ctx.)
     *
     * The blur is ALPHA-WEIGHTED: the hue planes are premultiplied by coverage, coverage is blurred
     * alongside them, and the colour is divided back out at the end. A naive blur averages
     * TRANSPARENT frame into the sheen and leaves a dark rim around the layer — measured on a
     * half-size card, mean sheen brightness in the 12px band inside the edge, relative to the
     * interior: 0.632 unblurred, 0.556 naive, 0.634 alpha-weighted.
     *
     * Two box passes, not one: one box leaves square steps in a gradient this smooth. Two ≈ a
     * triangle kernel (sigma ≈ 0.82 x radius). The sliding-window loops are innerblur's. */
    iridescence: function(d,W,H,p,t,ps){
      var iri_amt=FM.evalProp(p.amount,t); if(iri_amt==null)iri_amt=0.7;
      var iri_scP=p.scale==null?100:Math.max(1,FM.evalProp(p.scale,t));
      var iri_sc=(iri_scP===100?120:120*(iri_scP/100))*(ps||1);
      var iri_bd=p.bands==null?3:FM.evalProp(p.bands,t);
      var iri_sp=p.speed==null?0:FM.evalProp(p.speed,t);
      var iri_mo=p.motion==null?0:FM.evalProp(p.motion,t); if(!(iri_mo>0))iri_mo=0; else if(iri_mo>100)iri_mo=100;
      /* Bounded sweep: ±(motion/100) hue cycles, one there-and-back every 4s (1.5707963… = π/2 rad/s,
       * so peak rate is motion/100 cycles per second — Motion 100 moves like Drift 1.57, Motion 25
       * like Drift 0.39). Expressed in CYCLES rather than pixels on purpose: the sheen then slides
       * the same fraction of a band whatever Scale is set to, instead of crawling at Scale 10 and
       * tearing across at Scale 500. sin(0)=0, so t=0 is the frame it always was, Motion up or not,
       * and += leaves iri_ph bit-for-bit `iri_sp*t` when Motion is 0. */
      var iri_ph=iri_sp*t; if(iri_mo>0)iri_ph+=(iri_mo/100)*Math.sin(t*1.5707963267948966);
      iri_amt=iri_amt<0?0:(iri_amt>1?1:iri_amt); if(iri_amt<=0)return;
      var iri_bl=p.blur==null?0:FM.evalProp(p.blur,t); if(!(iri_bl>0))iri_bl=0; else if(iri_bl>60)iri_bl=60;
      iri_bl=Math.round(iri_bl*(ps||1));   /* PROJECT px → plate px — see plateScale */
      if(iri_bl<1){
        for(var iri_y=0;iri_y<H;iri_y++){ var iri_row=iri_y*W*4; for(var iri_x=0;iri_x<W;iri_x++){ var iri_i=iri_row+iri_x*4; if(d[iri_i+3]<=0)continue; var iri_r=d[iri_i],iri_g=d[iri_i+1],iri_b=d[iri_i+2]; var iri_l=(0.299*iri_r+0.587*iri_g+0.114*iri_b)/255; var iri_h=(iri_l*iri_bd+(iri_x+iri_y)/iri_sc+iri_ph); iri_h=iri_h-Math.floor(iri_h); var iri_h6=iri_h*6; var iri_cr=Math.abs(iri_h6-3)-1; iri_cr=iri_cr<0?0:(iri_cr>1?1:iri_cr); var iri_cg=2-Math.abs(iri_h6-2); iri_cg=iri_cg<0?0:(iri_cg>1?1:iri_cg); var iri_cb=2-Math.abs(iri_h6-4); iri_cb=iri_cb<0?0:(iri_cb>1?1:iri_cb); var iri_sr=iri_cr*iri_l*255,iri_sg=iri_cg*iri_l*255,iri_sb=iri_cb*iri_l*255; d[iri_i]=iri_r+(iri_sr-iri_r)*iri_amt; d[iri_i+1]=iri_g+(iri_sg-iri_g)*iri_amt; d[iri_i+2]=iri_b+(iri_sb-iri_b)*iri_amt; } }
        return;
      }
      var iri_n=W*H, iri_pr=new Float32Array(iri_n), iri_pg=new Float32Array(iri_n), iri_pb=new Float32Array(iri_n), iri_pa=new Float32Array(iri_n), iri_tm=new Float32Array(iri_n);
      /* pass 1 — the hue triangle ONLY (no luma in it yet). Coverage stays 0 on transparent px: that
       * zero IS the alpha weight the divide below undoes. */
      for(var iri_ay=0;iri_ay<H;iri_ay++){ var iri_ar=iri_ay*W; for(var iri_ax=0;iri_ax<W;iri_ax++){ var iri_aj=iri_ar+iri_ax, iri_ai=iri_aj*4; if(d[iri_ai+3]<=0)continue; var iri_al=(0.299*d[iri_ai]+0.587*d[iri_ai+1]+0.114*d[iri_ai+2])/255; var iri_ah=(iri_al*iri_bd+(iri_ax+iri_ay)/iri_sc+iri_ph); iri_ah=iri_ah-Math.floor(iri_ah); var iri_a6=iri_ah*6; var iri_ur=Math.abs(iri_a6-3)-1; iri_ur=iri_ur<0?0:(iri_ur>1?1:iri_ur); var iri_ug=2-Math.abs(iri_a6-2); iri_ug=iri_ug<0?0:(iri_ug>1?1:iri_ug); var iri_ub=2-Math.abs(iri_a6-4); iri_ub=iri_ub<0?0:(iri_ub>1?1:iri_ub); iri_pr[iri_aj]=iri_ur; iri_pg[iri_aj]=iri_ug; iri_pb[iri_aj]=iri_ub; iri_pa[iri_aj]=1; } }
      /* pass 2 — separable sliding-window box, clamped at the plate edge, run twice over all four planes */
      function iri_bh(s,o){ var dv=iri_bl*2+1; for(var y=0;y<H;y++){ var rw=y*W, ac=0, k; for(k=-iri_bl;k<=iri_bl;k++){ var c0=k<0?0:(k>=W?W-1:k); ac+=s[rw+c0]; } for(var x=0;x<W;x++){ o[rw+x]=ac/dv; var xo=x-iri_bl, xi=x+iri_bl+1; var co=xo<0?0:(xo>=W?W-1:xo), ci=xi<0?0:(xi>=W?W-1:xi); ac+=s[rw+ci]-s[rw+co]; } } }
      function iri_bv(s,o){ var dv=iri_bl*2+1; for(var x=0;x<W;x++){ var ac=0, k; for(k=-iri_bl;k<=iri_bl;k++){ var c0=k<0?0:(k>=H?H-1:k); ac+=s[c0*W+x]; } for(var y=0;y<H;y++){ o[y*W+x]=ac/dv; var yo=y-iri_bl, yi=y+iri_bl+1; var ro=yo<0?0:(yo>=H?H-1:yo), ri=yi<0?0:(yi>=H?H-1:yi); ac+=s[ri*W+x]-s[ro*W+x]; } } }
      function iri_bp(pl){ iri_bh(pl,iri_tm); iri_bv(iri_tm,pl); }
      for(var iri_pz=0;iri_pz<2;iri_pz++){ iri_bp(iri_pr); iri_bp(iri_pg); iri_bp(iri_pb); iri_bp(iri_pa); }
      /* pass 3 — un-premultiply, then re-multiply by this pixel's OWN SHARP luma. d still holds the
       * untouched source at this point (every pixel is read before it is written), which is the whole
       * trick: the picture keeps its edges and only the colour went soft. */
      for(var iri_zy=0;iri_zy<H;iri_zy++){ var iri_zr=iri_zy*W; for(var iri_zx=0;iri_zx<W;iri_zx++){ var iri_zj=iri_zr+iri_zx, iri_zi=iri_zj*4; if(d[iri_zi+3]<=0)continue; var iri_zc=iri_pa[iri_zj]; if(iri_zc<=0.0001)continue; var iri_zR=d[iri_zi],iri_zG=d[iri_zi+1],iri_zB=d[iri_zi+2]; var iri_zk=(0.299*iri_zR+0.587*iri_zG+0.114*iri_zB)/iri_zc; var iri_sr=iri_pr[iri_zj]*iri_zk, iri_sg=iri_pg[iri_zj]*iri_zk, iri_sb=iri_pb[iri_zj]*iri_zk; d[iri_zi]=iri_zR+(iri_sr-iri_zR)*iri_amt; d[iri_zi+1]=iri_zG+(iri_sg-iri_zG)*iri_amt; d[iri_zi+2]=iri_zB+(iri_sb-iri_zB)*iri_amt; } }
    },
    // ---- batch 11 (multi-param pixel) ----
    // (motionblur moved to CANVAS_FX: the per-pixel 9-tap JS loop cost ~28ms/frame at 1080×1920 —
    //  the same directional smear as 9 GPU draws costs ~1ms. See CANVAS_FX.motionblur.)
    colorbalance: function(d,W,H,p,t){ var cbR=FM.evalProp(p.red,t); if(cbR==null)cbR=25; cbR=cbR<-100?-100:(cbR>100?100:cbR); var cbG=FM.evalProp(p.green,t); if(cbG==null)cbG=0; cbG=cbG<-100?-100:(cbG>100?100:cbG); var cbB=FM.evalProp(p.blue,t); if(cbB==null)cbB=-25; cbB=cbB<-100?-100:(cbB>100?100:cbB); var cbAddR=cbR/100*80, cbAddG=cbG/100*80, cbAddB=cbB/100*80; var cbN=W*H*4; for(var cbI=0;cbI<cbN;cbI+=4){ if(d[cbI+3]>0){ var cbVr=d[cbI]+cbAddR; d[cbI]=cbVr<0?0:(cbVr>255?255:cbVr); var cbVg=d[cbI+1]+cbAddG; d[cbI+1]=cbVg<0?0:(cbVg>255?255:cbVg); var cbVb=d[cbI+2]+cbAddB; d[cbI+2]=cbVb<0?0:(cbVb>255?255:cbVb); } } },
    highlightsshadows: function(d,W,H,p,t){ var hsHi=FM.evalProp(p.highlights,t); if(hsHi==null)hsHi=-40; hsHi=hsHi<-100?-100:hsHi>100?100:hsHi; var hsSh=FM.evalProp(p.shadows,t); if(hsSh==null)hsSh=50; hsSh=hsSh<-100?-100:hsSh>100?100:hsSh; var hsSA=hsSh/100*120, hsHA=hsHi/100*120; var hsN=W*H*4; for(var hsI=0;hsI<hsN;hsI+=4){ if(d[hsI+3]<=0)continue; var hsR=d[hsI], hsG=d[hsI+1], hsB=d[hsI+2]; var hsL=(0.299*hsR+0.587*hsG+0.114*hsB)/255; if(hsL<0)hsL=0; else if(hsL>1)hsL=1; var hsInv=1-hsL; var hsWS=hsInv*hsInv; var hsWH=hsL*hsL; var hsAdd=hsSA*hsWS+hsHA*hsWH; var hsO; hsO=hsR+hsAdd; d[hsI]=hsO<0?0:hsO>255?255:hsO; hsO=hsG+hsAdd; d[hsI+1]=hsO<0?0:hsO>255?255:hsO; hsO=hsB+hsAdd; d[hsI+2]=hsO<0?0:hsO>255?255:hsO; } },
    /* TILT SHIFT WAS THE MOST EXPENSIVE EFFECT IN THE APP BY A FACTOR OF FIVE (queue 474, v11.74).
       Measured at 1080x1350 — the exact size of Ezra's own slow reading — against all 179 effects:
       median 14.85ms, and tiltshift **775.75ms**. The next worst was 320ms. He asked for the mobile lag
       to be worked on and this is the single largest number in the whole set.
       WHY: the blur was a radius-8 box done with 17 TAPS PER PIXEL PER CHANNEL, twice (a horizontal
       pass then a vertical one). At 1458k pixels that is 1458000 x 4 x 17 x 2 ~= 198 MILLION adds per
       frame, in JS, on the main thread.
       A box blur does not need taps. Slide the window: add the pixel entering, subtract the one leaving,
       and every output costs two operations instead of seventeen. The result is ARITHMETICALLY THE SAME
       box — same radius, same edge-extend clamping, same divisor of 2R+1 (the old loop clamped the index
       rather than shrinking the window, so the count was always 17, and that is reproduced exactly).
       Pixel identity against the old implementation is asserted in the suite, not assumed. */
    tiltshift: function(d,W,H,p,t){
      var tsCenter=FM.evalProp(p.center,t); if(tsCenter==null)tsCenter=0.5; tsCenter=tsCenter<0?0:(tsCenter>1?1:tsCenter);
      var tsSoft=FM.evalProp(p.softness,t); if(tsSoft==null)tsSoft=0.5; tsSoft=tsSoft<0?0:(tsSoft>1?1:tsSoft);
      var tsW4=W*4, tsLen=d.length, tsR=8, tsWin=tsR*2+1;
      var tsSrc=fxSrc(d); var tsTmp=new Float32Array(tsLen); var tsBlur=new Float32Array(tsLen);
      var tsx,tsy,tsc,tsi,tsBase,tsRow,tsSum;
      /* HORIZONTAL, by running sum. The window starts already filled with the clamped left edge, which
         is what the tap loop's index clamping produced. */
      for(tsy=0;tsy<H;tsy++){
        tsRow=tsy*tsW4;
        for(tsc=0;tsc<4;tsc++){
          tsSum=0;
          for(var tsj=-tsR;tsj<=tsR;tsj++){ var tsnx=tsj<0?0:(tsj>=W?W-1:tsj); tsSum+=tsSrc[tsRow+tsnx*4+tsc]; }
          for(tsx=0;tsx<W;tsx++){
            tsTmp[tsRow+tsx*4+tsc]=tsSum/tsWin;
            var tsOut=tsx-tsR; if(tsOut<0)tsOut=0; else if(tsOut>=W)tsOut=W-1;
            var tsIn=tsx+tsR+1; if(tsIn<0)tsIn=0; else if(tsIn>=W)tsIn=W-1;
            tsSum+=tsSrc[tsRow+tsIn*4+tsc]-tsSrc[tsRow+tsOut*4+tsc];
          }
        }
      }
      // VERTICAL, the same way down each column.
      for(tsx=0;tsx<W;tsx++){
        var tsCol=tsx*4;
        for(tsc=0;tsc<4;tsc++){
          tsSum=0;
          for(var tsk=-tsR;tsk<=tsR;tsk++){ var tsny=tsk<0?0:(tsk>=H?H-1:tsk); tsSum+=tsTmp[tsny*tsW4+tsCol+tsc]; }
          for(tsy=0;tsy<H;tsy++){
            tsBlur[tsy*tsW4+tsCol+tsc]=tsSum/tsWin;
            var tsOutY=tsy-tsR; if(tsOutY<0)tsOutY=0; else if(tsOutY>=H)tsOutY=H-1;
            var tsInY=tsy+tsR+1; if(tsInY<0)tsInY=0; else if(tsInY>=H)tsInY=H-1;
            tsSum+=tsTmp[tsInY*tsW4+tsCol+tsc]-tsTmp[tsOutY*tsW4+tsCol+tsc];
          }
        }
      }
      var tsLine=tsCenter*H; var tsDenom=0.05+(1-tsSoft)*0.5; if(tsDenom<0.0001)tsDenom=0.0001;
      for(tsy=0;tsy<H;tsy++){
        var tsDist=Math.abs(tsy-tsLine)/H; var tsBw=tsDist/tsDenom; if(tsBw<0)tsBw=0; else if(tsBw>1)tsBw=1;
        var tsInv=1-tsBw; var tsRowI=tsy*tsW4;
        for(tsx=0;tsx<W;tsx++){
          tsi=tsRowI+tsx*4;
          if(d[tsi+3]>0){
            d[tsi]=tsSrc[tsi]*tsInv+tsBlur[tsi]*tsBw;
            d[tsi+1]=tsSrc[tsi+1]*tsInv+tsBlur[tsi+1]*tsBw;
            d[tsi+2]=tsSrc[tsi+2]*tsInv+tsBlur[tsi+2]*tsBw;
          }
        }
      }
    },
    // ---- batch 12 (multi-param + colour) ----
    dropshadow: function(d,W,H,p,t){ var dsDist=FM.evalProp(p.distance,t); if(dsDist==null)dsDist=18; dsDist=Math.max(0,Math.min(60,dsDist)); var dsAng=FM.evalProp(p.angle,t); if(dsAng==null)dsAng=135; var dsSoft=FM.evalProp(p.softness,t); if(dsSoft==null)dsSoft=6; dsSoft=Math.max(0,Math.min(20,Math.round(dsSoft))); var dsCol=hexToRGB(p.color); var dsCr=dsCol?dsCol[0]:0, dsCg=dsCol?dsCol[1]:0, dsCb=dsCol?dsCol[2]:0; var dsN=W*H; var dsRad=dsAng*Math.PI/180; var dsOx=Math.round(Math.cos(dsRad)*dsDist); var dsOy=Math.round(Math.sin(dsRad)*dsDist); var s=fxSrc(d); var dsShift=new Float32Array(dsN); var dsx,dsy,dssx,dssy; for(dsy=0;dsy<H;dsy++){ for(dsx=0;dsx<W;dsx++){ dssx=dsx-dsOx; dssy=dsy-dsOy; if(dssx<0||dssx>=W||dssy<0||dssy>=H){ dsShift[dsy*W+dsx]=0; } else { dsShift[dsy*W+dsx]=s[(dssy*W+dssx)*4+3]; } } } if(dsSoft>0){ var dsR=dsSoft; var dsWin=dsR*2+1; var dsTmp=new Float32Array(dsN); var dsAcc,dskx,dski,dsrow; for(dsy=0;dsy<H;dsy++){ dsrow=dsy*W; dsAcc=0; for(dski=-dsR;dski<=dsR;dski++){ dskx=dski<0?0:(dski>=W?W-1:dski); dsAcc+=dsShift[dsrow+dskx]; } for(dsx=0;dsx<W;dsx++){ dsTmp[dsrow+dsx]=dsAcc/dsWin; var dsAdd=dsx+dsR+1; dsAdd=dsAdd>=W?W-1:dsAdd; var dsSub=dsx-dsR; dsSub=dsSub<0?0:dsSub; dsAcc+=dsShift[dsrow+dsAdd]-dsShift[dsrow+dsSub]; } } var dscol2; for(dsx=0;dsx<W;dsx++){ dsAcc=0; for(dski=-dsR;dski<=dsR;dski++){ dscol2=dski<0?0:(dski>=H?H-1:dski); dsAcc+=dsTmp[dscol2*W+dsx]; } for(dsy=0;dsy<H;dsy++){ dsShift[dsy*W+dsx]=dsAcc/dsWin; var dsAddY=dsy+dsR+1; dsAddY=dsAddY>=H?H-1:dsAddY; var dsSubY=dsy-dsR; dsSubY=dsSubY<0?0:dsSubY; dsAcc+=dsTmp[dsAddY*W+dsx]-dsTmp[dsSubY*W+dsx]; } } } var dsi,dsidx,dsa,dssh,dsoa; for(dsi=0;dsi<dsN;dsi++){ dsidx=dsi*4; dsa=s[dsidx+3]; if(dsa>0) continue; dssh=dsShift[dsi]; if(dssh<=0) continue; dsoa=dssh; if(dsoa>255)dsoa=255; d[dsidx]=dsCr; d[dsidx+1]=dsCg; d[dsidx+2]=dsCb; d[dsidx+3]=dsoa; } },
    chromaticaberration: function(d,W,H,p,t){ var caAmt=FM.evalProp(p.amount,t); if(caAmt==null)caAmt=8; caAmt=Math.max(0,Math.min(30,caAmt)); var caAng=FM.evalProp(p.angle,t); if(caAng==null)caAng=0; var caRad=caAng*Math.PI/180; var caDx=Math.cos(caRad)*caAmt, caDy=Math.sin(caRad)*caAmt; if(caAmt===0)return; var caS=fxSrc(d); var caW4=W*4; for(var caY=0;caY<H;caY++){ for(var caX=0;caX<W;caX++){ var caI=(caY*W+caX)*4; if(caS[caI+3]===0)continue; var caRx=Math.round(caX+caDx); var caRy=Math.round(caY+caDy); if(caRx<0)caRx=0; else if(caRx>=W)caRx=W-1; if(caRy<0)caRy=0; else if(caRy>=H)caRy=H-1; var caBx=Math.round(caX-caDx); var caBy=Math.round(caY-caDy); if(caBx<0)caBx=0; else if(caBx>=W)caBx=W-1; if(caBy<0)caBy=0; else if(caBy>=H)caBy=H-1; var caRi=(caRy*W+caRx)*4; var caBi=(caBy*W+caBx)*4; d[caI]=caS[caRi]; d[caI+1]=caS[caI+1]; d[caI+2]=caS[caBi+2]; d[caI+3]=caS[caI+3]; } } },
    innerglow: function(d,W,H,p,t){ var igRad=FM.evalProp(p.radius,t); if(igRad==null)igRad=10; igRad=Math.max(1,Math.min(30,Math.round(igRad))); var igInt=FM.evalProp(p.intensity,t); if(igInt==null)igInt=1; igInt=Math.max(0,Math.min(2,igInt)); var igCol=hexToRGB(p.color||'#ffe08a'); var igN=W*H; var igMask=new Float32Array(igN); var igI; for(igI=0;igI<igN;igI++){ igMask[igI]=d[igI*4+3]>0?1:0; } var igTmp=new Float32Array(igN); var igDiam=igRad*2+1; var igInv=1/igDiam; var igX,igY,igK,igAcc,igRow,igIdx; for(igY=0;igY<H;igY++){ igRow=igY*W; igAcc=0; for(igK=-igRad;igK<=igRad;igK++){ var igCx=igK<0?0:(igK>=W?W-1:igK); igAcc+=igMask[igRow+igCx]; } for(igX=0;igX<W;igX++){ igTmp[igRow+igX]=igAcc*igInv; var igAdd=igX+igRad+1; igAdd=igAdd>=W?W-1:igAdd; var igSub=igX-igRad; igSub=igSub<0?0:igSub; igAcc+=igMask[igRow+igAdd]-igMask[igRow+igSub]; } } var igSoft=igMask; for(igX=0;igX<W;igX++){ igAcc=0; for(igK=-igRad;igK<=igRad;igK++){ var igCy=igK<0?0:(igK>=H?H-1:igK); igAcc+=igTmp[igCy*W+igX]; } for(igY=0;igY<H;igY++){ igSoft[igY*W+igX]=igAcc*igInv; var igAddY=igY+igRad+1; igAddY=igAddY>=H?H-1:igAddY; var igSubY=igY-igRad; igSubY=igSubY<0?0:igSubY; igAcc+=igTmp[igAddY*W+igX]-igTmp[igSubY*W+igX]; } } var igCr=igCol[0],igCg=igCol[1],igCb=igCol[2]; for(igI=0;igI<igN;igI++){ igIdx=igI*4; if(d[igIdx+3]<=0)continue; var igProx=(1-igSoft[igI])*1.6; if(igProx<0)igProx=0; else if(igProx>1)igProx=1; var igF=igProx*igInt; if(igF<=0)continue; if(igF>1)igF=1; var igGr=igCr*igF, igGg=igCg*igF, igGb=igCb*igF; var igR0=d[igIdx],igG0=d[igIdx+1],igB0=d[igIdx+2]; d[igIdx]=255-(255-igR0)*(255-igGr)/255; d[igIdx+1]=255-(255-igG0)*(255-igGg)/255; d[igIdx+2]=255-(255-igB0)*(255-igGb)/255; } },
    unsharpmask: function(d,W,H,p,t){ var umAmt=FM.evalProp(p.amount,t); if(umAmt==null)umAmt=1.2; umAmt=Math.max(0,Math.min(3,umAmt)); var umR=FM.evalProp(p.radius,t); if(umR==null)umR=3; umR=Math.round(Math.max(1,Math.min(20,umR))); if(umAmt<=0){return;} var umN=W*H; var umS=d.slice(); var umTmp=new Float32Array(umN*3); var umBlur=new Float32Array(umN*3); var umDiv=2*umR+1; var x,y,c,umP,umI; for(y=0;y<H;y++){ var umRow=y*W; var umAcc0=0,umAcc1=0,umAcc2=0; for(c=0;c<=umR;c++){ umI=(umRow+Math.min(W-1,c))*4; umAcc0+=umS[umI]; umAcc1+=umS[umI+1]; umAcc2+=umS[umI+2]; } var umLeftPx=(umRow)*4; umAcc0+=umS[umLeftPx]*umR; umAcc1+=umS[umLeftPx+1]*umR; umAcc2+=umS[umLeftPx+2]*umR; for(x=0;x<W;x++){ umP=(umRow+x)*3; umTmp[umP]=umAcc0/umDiv; umTmp[umP+1]=umAcc1/umDiv; umTmp[umP+2]=umAcc2/umDiv; var umAddX=Math.min(W-1,x+umR+1); var umSubX=Math.max(0,x-umR); var umAdd=(umRow+umAddX)*4; var umSub=(umRow+umSubX)*4; umAcc0+=umS[umAdd]-umS[umSub]; umAcc1+=umS[umAdd+1]-umS[umSub+1]; umAcc2+=umS[umAdd+2]-umS[umSub+2]; } } for(x=0;x<W;x++){ var umAcc0v=0,umAcc1v=0,umAcc2v=0; for(c=0;c<=umR;c++){ umP=(Math.min(H-1,c)*W+x)*3; umAcc0v+=umTmp[umP]; umAcc1v+=umTmp[umP+1]; umAcc2v+=umTmp[umP+2]; } umP=x*3; umAcc0v+=umTmp[umP]*umR; umAcc1v+=umTmp[umP+1]*umR; umAcc2v+=umTmp[umP+2]*umR; for(y=0;y<H;y++){ umP=(y*W+x)*3; umBlur[umP]=umAcc0v/umDiv; umBlur[umP+1]=umAcc1v/umDiv; umBlur[umP+2]=umAcc2v/umDiv; var umAddY=Math.min(H-1,y+umR+1); var umSubY=Math.max(0,y-umR); var umAddP=(umAddY*W+x)*3; var umSubP=(umSubY*W+x)*3; umAcc0v+=umTmp[umAddP]-umTmp[umSubP]; umAcc1v+=umTmp[umAddP+1]-umTmp[umSubP+1]; umAcc2v+=umTmp[umAddP+2]-umTmp[umSubP+2]; } } for(y=0;y<H;y++){ for(x=0;x<W;x++){ umI=(y*W+x)*4; if(umS[umI+3]<=0)continue; umP=(y*W+x)*3; for(c=0;c<3;c++){ var umOrig=umS[umI+c]; var umVal=umOrig+(umOrig-umBlur[umP+c])*umAmt; if(umVal<0)umVal=0; else if(umVal>255)umVal=255; d[umI+c]=umVal; } } } },
    hextiles: function(d,W,H,p,t,ps){ var hxSize=FM.evalProp(p.size,t); if(hxSize==null)hxSize=20; if(hxSize<4)hxSize=4; if(hxSize>80)hxSize=80; hxSize=Math.max(2,hxSize*(ps||1));   /* tile size is PROJECT px — see plateScale */ var hxRowH=hxSize*0.75; if(hxRowH<1)hxRowH=1; var hxHalf=hxSize*0.5; var hxSrc=fxSrc(d); var hxW4=W*4; for(var hxY=0;hxY<H;hxY++){ var hxRow=Math.floor(hxY/hxRowH); var hxShift=(hxRow&1)?hxHalf:0; for(var hxX=0;hxX<W;hxX++){ var hxCol=Math.floor((hxX-hxShift)/hxSize); var hxBestDx=1e9,hxBestX=hxX,hxBestY=hxY; for(var hxRO=-1;hxRO<=1;hxRO++){ var hxR2=hxRow+hxRO; var hxCY=hxR2*hxRowH+hxRowH*0.5; var hxSh2=(hxR2&1)?hxHalf:0; for(var hxCO=-1;hxCO<=1;hxCO++){ var hxC2=hxCol+hxCO; var hxCX=hxC2*hxSize+hxSh2+hxHalf; var hxDX=hxX-hxCX, hxDY=hxY-hxCY; var hxDist=hxDX*hxDX+hxDY*hxDY; if(hxDist<hxBestDx){ hxBestDx=hxDist; hxBestX=Math.round(hxCX); hxBestY=Math.round(hxCY); } } } if(hxBestX<0)hxBestX=0; else if(hxBestX>=W)hxBestX=W-1; if(hxBestY<0)hxBestY=0; else if(hxBestY>=H)hxBestY=H-1; var hxSi=(hxBestY*W+hxBestX)*4; var hxDi=hxY*hxW4+hxX*4; d[hxDi]=hxSrc[hxSi]; d[hxDi+1]=hxSrc[hxSi+1]; d[hxDi+2]=hxSrc[hxSi+2]; d[hxDi+3]=hxSrc[hxSi+3]; } } },
    linstreaks: function(d,W,H,p,t){ var lsLen=FM.evalProp(p.length,t); if(lsLen==null)lsLen=30; lsLen=Math.max(0,Math.min(80,lsLen)); if(lsLen<1)return; var lsAng=FM.evalProp(p.angle,t); if(lsAng==null)lsAng=90; var lsRad=lsAng*Math.PI/180; var lsDx=Math.cos(lsRad), lsDy=Math.sin(lsRad); var lsSamp=8; var lsStep=lsLen/lsSamp; var lsW4=W*4; var lsS=fxSrc(d); for(var lsY=0;lsY<H;lsY++){ var lsRow=lsY*lsW4; for(var lsX=0;lsX<W;lsX++){ var lsI=lsRow+lsX*4; if(lsS[lsI+3]<=0)continue; var lsAr=0,lsAg=0,lsAb=0; for(var lsK=1;lsK<=lsSamp;lsK++){ var lsOff=lsK*lsStep; var lsSx=lsX-lsDx*lsOff, lsSy=lsY-lsDy*lsOff; var lsXi=lsSx<0?0:(lsSx>W-1?W-1:Math.round(lsSx)); var lsYi=lsSy<0?0:(lsSy>H-1?H-1:Math.round(lsSy)); var lsSi=lsYi*lsW4+lsXi*4; if(lsS[lsSi+3]<=0)continue; var lsSr=lsS[lsSi], lsSg=lsS[lsSi+1], lsSb=lsS[lsSi+2]; var lsBright=(lsSr*0.299+lsSg*0.587+lsSb*0.114)/255; lsBright=lsBright*lsBright; var lsDecay=1-(lsK/(lsSamp+1)); var lsWt=lsBright*lsDecay; lsAr+=lsSr*lsWt; lsAg+=lsSg*lsWt; lsAb+=lsSb*lsWt; } var lsNorm=lsSamp*0.5; var lsTr=lsAr/lsNorm, lsTg=lsAg/lsNorm, lsTb=lsAb/lsNorm; if(lsTr>255)lsTr=255; if(lsTg>255)lsTg=255; if(lsTb>255)lsTb=255; var lsR=d[lsI], lsG=d[lsI+1], lsB=d[lsI+2]; d[lsI]=255-(255-lsR)*(255-lsTr)/255; d[lsI+1]=255-(255-lsG)*(255-lsTg)/255; d[lsI+2]=255-(255-lsB)*(255-lsTb)/255; } } },
    // ---- batch 13 (opacity / visibility) ----
    blink: function(d, W, H, p, t) { var blkRate = FM.evalProp(p.rate, t); if (blkRate == null || !isFinite(blkRate)) blkRate = 2; if (blkRate < 0.5) blkRate = 0.5; if (blkRate > 12) blkRate = 12; var blkTime = (typeof t === 'number' && isFinite(t)) ? t : 0; if (blkTime < 0) blkTime = 0; 
      // Every blink in every project was the same hard 50/50 square wave locked to t=0. DUTY makes a
      // short flash possible; MIN dims instead of vanishing (a strobe that drops to 30% reads as a
      // pulse, not a gap); and PHASE is what lets two blinking layers ALTERNATE, which nothing could
      // do before because every instance was locked to the same clock.
      var blkDuty = p.duty == null ? 50 : FM.evalProp(p.duty, t); if (blkDuty < 1) blkDuty = 1; if (blkDuty > 99) blkDuty = 99;
      var blkPh = p.phase == null ? 0 : FM.evalProp(p.phase, t); if (blkPh < 0) blkPh = 0; if (blkPh > 1) blkPh = 1;
      var blkMin = p.min == null ? 0 : FM.evalProp(p.min, t); if (blkMin < 0) blkMin = 0; if (blkMin > 100) blkMin = 100;
      var blkOn;
      if (blkDuty === 50 && blkPh === 0) blkOn = (Math.floor(blkTime * blkRate) & 1) ? 0 : 1;
      else { var blkU = (blkTime * blkRate / 2 + blkPh) % 1; if (blkU < 0) blkU += 1; blkOn = blkU < blkDuty / 100 ? 1 : 0; }
      if (blkOn === 1) return;
      var blkN = W * H;
      if (blkMin <= 0) { for (var blkI = 0; blkI < blkN; blkI++) { var blkA = blkI * 4 + 3; if (d[blkA] > 0) d[blkA] = 0; } }
      else { var blkK = blkMin / 100; for (var blkJ = 0; blkJ < blkN; blkJ++) { var blkB = blkJ * 4 + 3; if (d[blkB] > 0) d[blkB] = d[blkB] * blkK; } } },
    flicker: function(d, W, H, p, t){ var fl_amt = FM.evalProp(p.amount, t); if(fl_amt===null||fl_amt===undefined||isNaN(fl_amt)) fl_amt = 0.7; if(fl_amt<0) fl_amt=0; if(fl_amt>1) fl_amt=1; var fl_spd = FM.evalProp(p.speed, t); if(fl_spd===null||fl_spd===undefined||isNaN(fl_spd)) fl_spd = 14; if(fl_spd<1) fl_spd=1; if(fl_spd>30) fl_spd=30; var fl_tt = (t<0)?0:t; var fl_step = Math.floor(fl_tt * fl_spd); var fl_h = (fl_step ^ 0x9e3779b9) >>> 0; fl_h = Math.imul(fl_h ^ (fl_h >>> 16), 0x45d9f3b) >>> 0; fl_h = Math.imul(fl_h ^ (fl_h >>> 16), 0x45d9f3b) >>> 0; fl_h = (fl_h ^ (fl_h >>> 16)) >>> 0; var fl_n = fl_h / 4294967295; var fl_k = 1 - fl_amt * fl_n; if(fl_k<0) fl_k=0; if(fl_k>1) fl_k=1; var fl_len = W * H * 4; for(var fl_i = 3; fl_i < fl_len; fl_i += 4){ var fl_a = d[fl_i]; if(fl_a > 0){ d[fl_i] = fl_a * fl_k; } } },
    /* FLASH (DARKEN) — queue 349. His words: "there's like a black layer on top with not full opacity
       and has flickering… usually what I do is get a black shape that covers the screen, make opacity
       like 30% and put a flash or flicker filter on".
       He is describing a real gap rather than a preference. `flicker`, `blink` and `pulseopacity` all
       write the ALPHA channel, so they make the LAYER come and go — which is exactly the "flicker on
       and off" he ruled out. Nothing in ~200 effect types modulated BRIGHTNESS over time; `brightness`,
       `exposure` and `gamma` are static grades. His two-layer workaround exists because there was no
       one-effect way to do it.
       So this multiplies RGB and NEVER TOUCHES ALPHA — the layer's shape, its edges and anything
       composited against it are unchanged; only how lit it is varies. That is the whole distinction he
       drew, and it is the one thing to preserve if this is ever rewritten.
       Deterministic on a stepped time index, hashed the same way `flicker` is, because a preview and an
       export that disagree about a random number is a bug class this file has already been bitten by.
       `soft` interpolates between one step's value and the next, so 0 is a hard strobe and 1 a pulse;
       `floor` is how dark it may ever get, so it can be a wash rather than a blackout. */
    flashdark: function (d, W, H, p, t) {
      var fdN = function (i) {
        var h = (i ^ 0x9e3779b9) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
      };
      var fdA = FM.evalProp(p.amount, t); if (fdA == null || isNaN(fdA)) fdA = 0.45; if (fdA < 0) fdA = 0; if (fdA > 1) fdA = 1;
      var fdS = FM.evalProp(p.speed, t); if (fdS == null || isNaN(fdS)) fdS = 10; if (fdS < 1) fdS = 1; if (fdS > 30) fdS = 30;
      var fdSo = FM.evalProp(p.soft, t); if (fdSo == null || isNaN(fdSo)) fdSo = 0.3; if (fdSo < 0) fdSo = 0; if (fdSo > 1) fdSo = 1;
      var fdF = FM.evalProp(p.floor, t); if (fdF == null || isNaN(fdF)) fdF = 0.15; if (fdF < 0) fdF = 0; if (fdF > 1) fdF = 1;
      var fdT = (t < 0) ? 0 : t;
      var fdStep = Math.floor(fdT * fdS), fdFrac = fdT * fdS - fdStep;
      var fd0 = fdN(fdStep), fd1 = fdN(fdStep + 1);
      var fdSmooth = fd0 + (fd1 - fd0) * (0.5 - 0.5 * Math.cos(Math.PI * fdFrac));
      var fdV = fd0 + (fdSmooth - fd0) * fdSo;
      var fdK = 1 - fdA * fdV;
      if (fdK < fdF) fdK = fdF;
      if (fdK > 1) fdK = 1;
      if (fdK >= 0.9999) return;
      var fdLen = W * H * 4;
      for (var fdI = 0; fdI < fdLen; fdI += 4) {
        d[fdI] = d[fdI] * fdK; d[fdI + 1] = d[fdI + 1] * fdK; d[fdI + 2] = d[fdI + 2] * fdK;   // alpha (fdI+3) deliberately untouched
      }
    },
    pulseopacity: function(d, W, H, p, t){ var po_speed = FM.evalProp(p.speed, t); if(po_speed==null||isNaN(po_speed)) po_speed = 1; if(po_speed<0.1) po_speed = 0.1; if(po_speed>8) po_speed = 8; var po_depth = FM.evalProp(p.depth, t); if(po_depth==null||isNaN(po_depth)) po_depth = 0.7; if(po_depth<0) po_depth = 0; if(po_depth>1) po_depth = 1; var po_tt = t; if(po_tt==null||isNaN(po_tt)) po_tt = 0; var po_phase = 0.5 - 0.5*Math.cos(2*Math.PI*po_speed*po_tt); var po_k = 1 - po_depth*po_phase; if(po_k<0) po_k = 0; if(po_k>1) po_k = 1; var po_n = W*H; for(var po_i=0; po_i<po_n; po_i++){ var po_ai = po_i*4+3; var po_a = d[po_ai]; if(po_a>0){ d[po_ai] = po_a*po_k; } } },
    dissolve: function(d,W,H,p,t){ var dsAmt=FM.evalProp(p.amount,t); if(dsAmt==null)dsAmt=0.5; if(dsAmt<0)dsAmt=0; if(dsAmt>1)dsAmt=1; if(dsAmt<=0)return;
      /* One static salt-and-pepper pattern, identical in every project and every instance: it ate the
         frame uniformly, the holes had hard binary edges and it never moved. DIRECTION biases the
         threshold across the frame so the dissolve sweeps; SOFT gives the holes a partial edge; SPEED
         re-rolls the pattern over time so it boils instead of sitting still. */
      var dsDir=p.direction==null?0:(Math.round(FM.evalProp(p.direction,t))|0);
      var dsSoft=p.soft==null?0:FM.evalProp(p.soft,t); if(dsSoft<0)dsSoft=0; if(dsSoft>0.5)dsSoft=0.5;
      var dsSpd=p.speed==null?0:FM.evalProp(p.speed,t); if(dsSpd<0)dsSpd=0; if(dsSpd>30)dsSpd=30;
      var dsFr=dsSpd===0?0:Math.floor(t*dsSpd);
      var dsPlain=dsDir===0&&dsSoft===0&&dsSpd===0;
      var dsThr=(dsAmt>=1)?4294967296:Math.floor(dsAmt*4294967296);
      for(var dsY=0;dsY<H;dsY++){ for(var dsX=0;dsX<W;dsX++){ var dsI=(dsY*W+dsX)<<2; if(d[dsI+3]===0)continue;
        var dsH=(dsX*374761393+dsY*668265263+dsFr*2246822519)>>>0; dsH=(dsH^(dsH>>>13))>>>0; dsH=(dsH*1274126177)>>>0; dsH=(dsH^(dsH>>>16))>>>0;
        if(dsPlain){ if(dsH<dsThr)d[dsI+3]=0; continue; }
        /* A directional dissolve is the SAME noise with a ramped threshold: near the leading edge the
           bar is high so almost everything goes, far from it almost nothing does. */
        var dsA=dsAmt;
        /* dsU is DISTANCE FROM THE LEADING EDGE: 0 where the dissolve starts, 1 at the far side.
           Getting this backwards makes "from the left" eat the right-hand side, which is what the
           first version did — the test caught it by counting holes per half rather than in total. */
        if(dsDir){ var dsU=dsDir===1?(dsX/(W-1||1)):(dsDir===2?(1-dsX/(W-1||1)):(dsDir===3?(dsY/(H-1||1)):(1-dsY/(H-1||1))));
          dsA=dsAmt*2-dsU; if(dsA<0)dsA=0; else if(dsA>1)dsA=1; }
        var dsR=dsH/4294967296;
        if(dsSoft<=0){ if(dsR<dsA)d[dsI+3]=0; continue; }
        var dsE=(dsA-dsR)/dsSoft;                    // partial edge instead of a binary hole
        if(dsE<=0)continue; if(dsE>=1){ d[dsI+3]=0; continue; }
        d[dsI+3]=d[dsI+3]*(1-dsE);
      } } },
    blockdissolve: function(d, W, H, p, t, ps){ var bd_amt = FM.evalProp(p.amount, t); if(bd_amt==null) bd_amt = 0.5; bd_amt = bd_amt<0?0:(bd_amt>1?1:bd_amt); var bd_size = FM.evalProp(p.size, t); if(bd_size==null) bd_size = 16; bd_size = bd_size<4?4:(bd_size>60?60:bd_size); bd_size = Math.floor(bd_size*(ps||1)); if(bd_size<1) bd_size = 1; if(bd_amt<=0) return; var bd_x, bd_y, bd_i, bd_bx, bd_by, bd_h, bd_r; for(bd_y=0; bd_y<H; bd_y++){ bd_by = Math.floor(bd_y/bd_size); for(bd_x=0; bd_x<W; bd_x++){ bd_i = (bd_y*W + bd_x)*4; if(d[bd_i+3]===0) continue; bd_bx = Math.floor(bd_x/bd_size); bd_h = (bd_bx*73856093) ^ (bd_by*19349663); bd_h = bd_h ^ (bd_h>>>13); bd_h = (bd_h*1274126177) >>> 0; bd_r = (bd_h >>> 0) / 4294967295; if(bd_r < bd_amt){ d[bd_i+3] = 0; } } } },
    // ---- batch 14 (matte / mask / key) ----
    wipe: function(d, W, H, p, t){ var wp_prog = FM.evalProp(p.progress, t); if(wp_prog===null||wp_prog===undefined) wp_prog=0.5; if(wp_prog<0) wp_prog=0; if(wp_prog>1) wp_prog=1; var wp_ang = FM.evalProp(p.angle, t); if(wp_ang===null||wp_ang===undefined) wp_ang=0; var wp_rad = wp_ang*Math.PI/180; var wp_dx = Math.cos(wp_rad); var wp_dy = Math.sin(wp_rad); var wp_cx = W*0.5; var wp_cy = H*0.5; var wp_den = Math.abs(W*wp_dx)+Math.abs(H*wp_dy); if(wp_den<1e-6) wp_den=1e-6; var wp_inv = 1/wp_den; for(var wp_y=0; wp_y<H; wp_y++){ var wp_row = wp_y*W; var wp_py = (wp_y-wp_cy)*wp_dy; for(var wp_x=0; wp_x<W; wp_x++){ var wp_proj = ((wp_x-wp_cx)*wp_dx + wp_py)*wp_inv + 0.5; if(wp_proj > wp_prog){ d[(wp_row+wp_x)*4+3] = 0; } } } },
    radialwipe: function(d, W, H, p, t){ var rw_prog = FM.evalProp(p.progress, t); if(rw_prog===null||rw_prog===undefined) rw_prog=0.5; if(rw_prog<0) rw_prog=0; if(rw_prog>1) rw_prog=1; var rw_start = FM.evalProp(p.start, t); if(rw_start===null||rw_start===undefined) rw_start=0; var rw_TAU = Math.PI*2; var rw_startRad = (rw_start*Math.PI/180) % rw_TAU; if(rw_startRad<0) rw_startRad += rw_TAU; var rw_cx = W/2, rw_cy = H/2; for(var rw_y=0; rw_y<H; rw_y++){ var rw_dy = rw_y - rw_cy; var rw_row = rw_y*W; for(var rw_x=0; rw_x<W; rw_x++){ var rw_dx = rw_x - rw_cx; var rw_ang = Math.atan2(rw_dy, rw_dx); var rw_frac = (rw_ang - rw_startRad) % rw_TAU; if(rw_frac<0) rw_frac += rw_TAU; rw_frac = rw_frac / rw_TAU; if(rw_frac > rw_prog){ d[(rw_row + rw_x)*4 + 3] = 0; } } } },
    solidmatte: function(d,W,H,p,t){ var sm_amt=FM.evalProp(p.amount,t); if(sm_amt==null) sm_amt=1; if(sm_amt<0) sm_amt=0; if(sm_amt>1) sm_amt=1; var sm_col=hexToRGB(p.color); var sm_cr=sm_col[0], sm_cg=sm_col[1], sm_cb=sm_col[2]; var sm_n=W*H, sm_i=0; for(var sm_k=0; sm_k<sm_n; sm_k++){ if(d[sm_i+3]>0){ d[sm_i]=d[sm_i]+(sm_cr-d[sm_i])*sm_amt; d[sm_i+1]=d[sm_i+1]+(sm_cg-d[sm_i+1])*sm_amt; d[sm_i+2]=d[sm_i+2]+(sm_cb-d[sm_i+2])*sm_amt; } sm_i+=4; } },
    mattechoker: function(d,W,H,p,t){
      /* Erode/dilate ran on whole pixels with a hard square kernel and no post-softening, so a choked
         matte kept stair-stepped edges and the standard choke-THEN-feather workflow needed a second
         effect stacked on top. FEATHER does the softening here; CONTRAST re-hardens the alpha ramp
         afterwards, which is what stops a feathered matte going milky. */
      var mk_fe=p.feather==null?0:FM.evalProp(p.feather,t); if(mk_fe<0)mk_fe=0; if(mk_fe>20)mk_fe=20;
      var mk_ct=p.contrast==null?0:FM.evalProp(p.contrast,t); if(mk_ct<-1)mk_ct=-1; if(mk_ct>1)mk_ct=1;
      var mc_choke=FM.evalProp(p.choke,t); if(mc_choke==null) mc_choke=-4; mc_choke=Math.round(mc_choke); if(mc_choke<-20) mc_choke=-20; if(mc_choke>20) mc_choke=20; if(mc_choke===0 && mk_fe===0 && mk_ct===0) return;   // nothing asked for at all
      if(mc_choke===0){ mc_choke=0; } var mc_r=Math.abs(mc_choke); var mc_erode=mc_choke<0; var mc_N=W*H; var mc_a=new Float32Array(mc_N); var mc_b=new Float32Array(mc_N); var mc_i, mc_x, mc_y, mc_w4=W*4; for(mc_i=0; mc_i<mc_N; mc_i++){ mc_a[mc_i]=d[mc_i*4+3]; } var mc_win=mc_r*2+1; for(mc_y=0; mc_y<H; mc_y++){ var mc_row=mc_y*W; for(mc_x=0; mc_x<W; mc_x++){ var mc_lo=mc_x-mc_r; var mc_hi=mc_x+mc_r; if(mc_lo<0) mc_lo=0; if(mc_hi>W-1) mc_hi=W-1; var mc_acc=mc_a[mc_row+mc_lo]; var mc_k; if(mc_erode){ for(mc_k=mc_lo+1; mc_k<=mc_hi; mc_k++){ var mc_v=mc_a[mc_row+mc_k]; if(mc_v<mc_acc) mc_acc=mc_v; } } else { for(mc_k=mc_lo+1; mc_k<=mc_hi; mc_k++){ var mc_v2=mc_a[mc_row+mc_k]; if(mc_v2>mc_acc) mc_acc=mc_v2; } } mc_b[mc_row+mc_x]=mc_acc; } } for(mc_x=0; mc_x<W; mc_x++){ for(mc_y=0; mc_y<H; mc_y++){ var mc_lo2=mc_y-mc_r; var mc_hi2=mc_y+mc_r; if(mc_lo2<0) mc_lo2=0; if(mc_hi2>H-1) mc_hi2=H-1; var mc_acc2=mc_b[mc_lo2*W+mc_x]; var mc_j; if(mc_erode){ for(mc_j=mc_lo2+1; mc_j<=mc_hi2; mc_j++){ var mc_u=mc_b[mc_j*W+mc_x]; if(mc_u<mc_acc2) mc_acc2=mc_u; } } else { for(mc_j=mc_lo2+1; mc_j<=mc_hi2; mc_j++){ var mc_u2=mc_b[mc_j*W+mc_x]; if(mc_u2>mc_acc2) mc_acc2=mc_u2; } } var mc_av=mc_acc2; if(mc_av<0) mc_av=0; if(mc_av>255) mc_av=255; mc_a[mc_y*W+mc_x]=mc_av; } }
      if(mk_fe>0){                                  // choke THEN feather, in one effect
        var kR=Math.round(mk_fe), kW=kR*2+1, kI=1/kW, kT=new Float32Array(mc_N), kx, ky, kq, ks, kidx;
        for(ky=0; ky<H; ky++){ var kRow=ky*W; ks=0;
          for(kq=-kR; kq<=kR; kq++){ kidx=kq<0?0:(kq>=W?W-1:kq); ks+=mc_a[kRow+kidx]; }
          for(kx=0; kx<W; kx++){ kT[kRow+kx]=ks*kI;
            var kA=kx+kR+1; kA=kA>=W?W-1:kA; var kB=kx-kR; kB=kB<0?0:kB; ks+=mc_a[kRow+kA]-mc_a[kRow+kB]; } }
        for(kx=0; kx<W; kx++){ ks=0;
          for(kq=-kR; kq<=kR; kq++){ kidx=kq<0?0:(kq>=H?H-1:kq); ks+=kT[kidx*W+kx]; }
          for(ky=0; ky<H; ky++){ mc_a[ky*W+kx]=ks*kI;
            var kAy=ky+kR+1; kAy=kAy>=H?H-1:kAy; var kBy=ky-kR; kBy=kBy<0?0:kBy; ks+=kT[kAy*W+kx]-kT[kBy*W+kx]; } }
      }
      /* CONTRAST re-hardens the ramp about the half-alpha point, which is what recovers a crisp edge
         after feathering; negative softens it further. Zero leaves every value untouched. */
      var mcK=mk_ct===0?0:(mk_ct>0?1+mk_ct*6:1+mk_ct*0.9);
      for(mc_i=0; mc_i<mc_N; mc_i++){ var mv=mc_a[mc_i];
        if(mcK){ mv=(mv-127.5)*mcK+127.5; if(mv<0)mv=0; else if(mv>255)mv=255; }
        d[mc_i*4+3]=mv; } },
    mattefringe: function(d, W, H, p, t, ps){
      /* The fringe was painted as an OPAQUE flat band with a hard inner and outer edge, so it always
         read as a pasted-on sticker rather than a rim light. OPACITY lets it sit under the artwork's
         own edge; FEATHER softens both boundaries so it falls off the way light does. */
      var mfOp = p.opacity == null ? 1 : FM.evalProp(p.opacity, t); if (mfOp < 0) mfOp = 0; if (mfOp > 1) mfOp = 1;
      var mfFe = p.feather == null ? 0 : FM.evalProp(p.feather, t); if (mfFe < 0) mfFe = 0; if (mfFe > 1) mfFe = 1;
      var mfw = FM.evalProp(p.width, t); if(mfw==null) mfw=3; mfw = Math.round(mfw); if(mfw<1) mfw=1; if(mfw>12) mfw=12; mfw = Math.max(1, Math.round(mfw * (ps || 1)));   /* PROJECT px — see plateScale */ var mfcol = hexToRGB(p.color); if(!mfcol) mfcol=[0,224,255]; var mfN=W*H; var mfMask=new Uint8Array(mfN); var mfi; for(mfi=0; mfi<mfN; mfi++){ mfMask[mfi] = d[mfi*4+3]>0 ? 1 : 0; } var mfEro=new Uint8Array(mfN); var mfx, mfy, mfk, mfidx; for(mfy=0; mfy<H; mfy++){ var mfrow=mfy*W; for(mfx=0; mfx<W; mfx++){ var mfmin=1; for(mfk=-mfw; mfk<=mfw; mfk++){ var mfsx=mfx+mfk; if(mfsx<0) mfsx=0; else if(mfsx>=W) mfsx=W-1; if(mfMask[mfrow+mfsx]===0){ mfmin=0; break; } } mfEro[mfrow+mfx]=mfmin; } } var mfEro2=new Uint8Array(mfN); for(mfx=0; mfx<W; mfx++){ for(mfy=0; mfy<H; mfy++){ var mfmin2=1; for(mfk=-mfw; mfk<=mfw; mfk++){ var mfsy=mfy+mfk; if(mfsy<0) mfsy=0; else if(mfsy>=H) mfsy=H-1; if(mfEro[mfsy*W+mfx]===0){ mfmin2=0; break; } } mfEro2[mfy*W+mfx]=mfmin2; } } var mfr=mfcol[0], mfg=mfcol[1], mfb=mfcol[2];
      if(mfOp===1 && mfFe===0){
        for(mfi=0; mfi<mfN; mfi++){ if(mfMask[mfi]===1 && mfEro2[mfi]===0){ mfidx=mfi*4; d[mfidx]=mfr; d[mfidx+1]=mfg; d[mfidx+2]=mfb; } }
        return;
      }
      /* FEATHER: blur the band's own coverage so both its edges fall off, instead of the flat slab
         with two hard boundaries that made it read as a sticker. The blur runs on a 0..1 coverage
         mask, then OPACITY scales the whole thing, so the two controls compose rather than fight. */
      var mfCov=new Float32Array(mfN);
      for(mfi=0; mfi<mfN; mfi++) mfCov[mfi]=(mfMask[mfi]===1 && mfEro2[mfi]===0)?1:0;
      var mfFr=Math.round(mfFe*mfw); 
      if(mfFr>0){
        var mfT=new Float32Array(mfN), mfWin=mfFr*2+1, mfInv=1/mfWin, mfa, mfb2, mfsum, mfq, mfidx2;
        for(mfa=0; mfa<H; mfa++){ var mfR2=mfa*W; mfsum=0;
          for(mfq=-mfFr; mfq<=mfFr; mfq++){ mfidx2=mfq<0?0:(mfq>=W?W-1:mfq); mfsum+=mfCov[mfR2+mfidx2]; }
          for(mfb2=0; mfb2<W; mfb2++){ mfT[mfR2+mfb2]=mfsum*mfInv;
            var mfAd=mfb2+mfFr+1; mfAd=mfAd>=W?W-1:mfAd; var mfSu=mfb2-mfFr; mfSu=mfSu<0?0:mfSu;
            mfsum+=mfCov[mfR2+mfAd]-mfCov[mfR2+mfSu]; } }
        for(mfb2=0; mfb2<W; mfb2++){ mfsum=0;
          for(mfq=-mfFr; mfq<=mfFr; mfq++){ mfidx2=mfq<0?0:(mfq>=H?H-1:mfq); mfsum+=mfT[mfidx2*W+mfb2]; }
          for(mfa=0; mfa<H; mfa++){ mfCov[mfa*W+mfb2]=mfsum*mfInv;
            var mfAy=mfa+mfFr+1; mfAy=mfAy>=H?H-1:mfAy; var mfSy=mfa-mfFr; mfSy=mfSy<0?0:mfSy;
            mfsum+=mfT[mfAy*W+mfb2]-mfT[mfSy*W+mfb2]; } }
      }
      for(mfi=0; mfi<mfN; mfi++){ if(mfMask[mfi]!==1) continue;      // never paint outside the artwork
        var mfC=mfCov[mfi]*mfOp; if(mfC<=0.002) continue; if(mfC>1) mfC=1;
        mfidx=mfi*4;
        d[mfidx]=d[mfidx]+(mfr-d[mfidx])*mfC; d[mfidx+1]=d[mfidx+1]+(mfg-d[mfidx+1])*mfC; d[mfidx+2]=d[mfidx+2]+(mfb-d[mfidx+2])*mfC; } },
    // ---- batch 16 (other / color / proc / drawing) ----
    channelremap: function(d,W,H,p,t){ var crM=(p.mode|0); if(crM<0)crM=0; if(crM>7)crM=7; if(crM===0)return; var crN=W*H*4;
      // Completely binary: 100% of a channel swap or nothing, so it could only ever be a novelty and
      // never the 25% version that survives into a finished grade. MIX is the whole point of the row.
      // LUMA keeps the original brightness through the swap, so it reads as a colour shift rather than
      // a lighting change — swapping R and B on a blue sky otherwise darkens it as well as recolouring.
      var crMix=p.mix==null?1:FM.evalProp(p.mix,t); if(crMix<0)crMix=0; if(crMix>1)crMix=1; if(crMix<=0)return;
      var crFull=crMix===1;
      var crLuma=(p.luma==null?0:(Math.round(FM.evalProp(p.luma,t))|0))===1; for(var crI=0;crI<crN;crI+=4){ var crR=d[crI], crG=d[crI+1], crB=d[crI+2]; var crNr, crNg, crNb; switch(crM){ case 1: crNr=crB; crNg=crG; crNb=crR; break; case 2: crNr=crG; crNg=crR; crNb=crB; break; case 3: crNr=crR; crNg=crB; crNb=crG; break; case 4: crNr=crG; crNg=crB; crNb=crR; break; case 5: crNr=crB; crNg=crR; crNb=crG; break;
      // HSV modes. 6 Hue Invert: complement the hue while keeping min/max (sat + val unchanged) — the classic mx+mn−c identity. 7 Swap Sat/Val: exchange saturation and value in HSV space.
      case 6: { var hiMx=Math.max(crR,crG,crB), hiMn=Math.min(crR,crG,crB), hiS=hiMx+hiMn; crNr=hiS-crR; crNg=hiS-crG; crNb=hiS-crB; break; }
      case 7: { var svMx=Math.max(crR,crG,crB), svMn=Math.min(crR,crG,crB), svDf=svMx-svMn; var svV=svMx/255, svS=svMx===0?0:svDf/svMx; var svH=0; if(svDf>0){ if(svMx===crR)svH=((crG-crB)/svDf)%6; else if(svMx===crG)svH=(crB-crR)/svDf+2; else svH=(crR-crG)/svDf+4; svH*=60; if(svH<0)svH+=360; } var svV2=svS, svS2=svV; var svC=svV2*svS2, svX=svC*(1-Math.abs((svH/60)%2-1)), svMm=svV2-svC, sr,sg,sb; if(svH<60){sr=svC;sg=svX;sb=0;} else if(svH<120){sr=svX;sg=svC;sb=0;} else if(svH<180){sr=0;sg=svC;sb=svX;} else if(svH<240){sr=0;sg=svX;sb=svC;} else if(svH<300){sr=svX;sg=0;sb=svC;} else {sr=svC;sg=0;sb=svX;} crNr=(sr+svMm)*255; crNg=(sg+svMm)*255; crNb=(sb+svMm)*255; break; }
      default: crNr=crR; crNg=crG; crNb=crB; }
        if(crLuma){ var clOld=0.299*crR+0.587*crG+0.114*crB, clNew=0.299*crNr+0.587*crNg+0.114*crNb;
          if(clNew>0.0001){ var clK=clOld/clNew; crNr*=clK; crNg*=clK; crNb*=clK;
            if(crNr>255)crNr=255; if(crNg>255)crNg=255; if(crNb>255)crNb=255; } }
        if(crFull){ d[crI]=crNr; d[crI+1]=crNg; d[crI+2]=crNb; }
        else { d[crI]=crR+(crNr-crR)*crMix; d[crI+1]=crG+(crNg-crG)*crMix; d[crI+2]=crB+(crNb-crB)*crMix; } } },
    /* GRADIENT OVERLAY (queue 537). Rewritten from a one-liner because it now has shape, blend, midpoint
       and dither — and the entry was explicit that a control which appears in the panel and does nothing
       is the failure to avoid ("sometimes you just add it but it doesn't really work").
       ⚠️ IT COMPOSITES AGAINST THE LAYER, NOT THE CANVAS, which is the trap the entry names: `d` is this
       layer's own buffer and pixels with a<=0 are skipped, so Multiply darkens the LAYER and not the
       scene behind it. That was already true and is preserved.
       ⚠️ Blend then mix, in that order: the blend decides what colour the gradient WOULD paint, and
       `amount` decides how far towards it the pixel travels. Mixing first and blending after would make
       Amount change the character of the blend rather than its strength. */
    gradientoverlay: function(d, W, H, p, t){
      var ang = FM.evalProp(p.angle, t); if (ang === null || ang === undefined) ang = 0;
      var amt = FM.evalProp(p.amount, t); if (amt === null || amt === undefined) amt = 0.8;
      if (amt < 0) amt = 0; if (amt > 1) amt = 1;
      var shape = p.shape == null ? 0 : (FM.evalProp(p.shape, t) | 0);
      var blend = p.blend == null ? 0 : (FM.evalProp(p.blend, t) | 0);
      var mid = p.mid == null ? 0.5 : FM.evalProp(p.mid, t);
      if (!(mid > 0.01)) mid = 0.5; if (mid > 0.99) mid = 0.99;
      var dith = p.dither == null ? 0 : (FM.evalProp(p.dither, t) | 0);
      var rad = ang * Math.PI / 180, dx = Math.cos(rad), dy = Math.sin(rad);
      var c1 = hexToRGB(p.color) || [255, 61, 127], c2 = hexToRGB(p.color2) || [61, 123, 255];
      var cx = W / 2, cy = H / 2;
      var half = (Math.abs(dx) * cx + Math.abs(dy) * cy); if (half < 1e-6) half = 1;
      var maxR = Math.sqrt(cx * cx + cy * cy) || 1;
      // midpoint as a gamma on the ramp: mid 0.5 → exponent 1 → exactly the old linear behaviour
      var gam = Math.log(0.5) / Math.log(mid);
      // 4x4 ordered dither, ±1/2 LSB of the gradient parameter — kills the banding that makes a wide
      // subtle 8-bit ramp look cheap, and is invisible on a steep one.
      var BAYER = [0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5];
      for (var y = 0; y < H; y++) {
        var ry = y - cy;
        for (var x = 0; x < W; x++) {
          var i4 = (y * W + x) * 4;
          if (d[i4 + 3] <= 0) continue;              // transparent stays transparent — see the note above
          var rx = x - cx, g;
          if (shape === 1) { g = Math.sqrt(rx * rx + ry * ry) / maxR; }
          else if (shape === 2) { g = (Math.atan2(ry, rx) - rad) / (Math.PI * 2); g = g - Math.floor(g); }
          else { g = ((rx * dx + ry * dy) + half) / (2 * half); }
          if (dith) g += ((BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5) / 255;
          if (g < 0) g = 0; if (g > 1) g = 1;
          if (gam !== 1) g = Math.pow(g, gam);
          var sr = c1[0] + (c2[0] - c1[0]) * g,
              sg = c1[1] + (c2[1] - c1[1]) * g,
              sb = c1[2] + (c2[2] - c1[2]) * g;
          var dr = d[i4], dg = d[i4 + 1], db = d[i4 + 2];
          if (blend) {
            sr = fxBlendPx(blend, sr, dr); sg = fxBlendPx(blend, sg, dg); sb = fxBlendPx(blend, sb, db);
          }
          d[i4]     = dr + (sr - dr) * amt;
          d[i4 + 1] = dg + (sg - dg) * amt;
          d[i4 + 2] = db + (sb - db) * amt;
        }
      }
    },
    lensflare: function(d,W,H,p,t){ var lfx=FM.evalProp(p.x,t); if(lfx==null)lfx=0.3; if(lfx<0)lfx=0; if(lfx>1)lfx=1; var lfy=FM.evalProp(p.y,t); if(lfy==null)lfy=0.3; if(lfy<0)lfy=0; if(lfy>1)lfy=1; var lfI=FM.evalProp(p.intensity,t); if(lfI==null)lfI=1; if(lfI<0)lfI=0; if(lfI>2)lfI=2; var lfLX=lfx*W, lfLY=lfy*H; var lfSig=W*0.18; if(lfSig<1)lfSig=1; var lfDen=2*lfSig*lfSig; /* QUEUE 558 — "Lens flair should have colour options". The flare was hardcoded warm white (255,240,210 = #fff0d2), and it draws TWO things: the round core and the six streaks. Both get their own colour, so the anamorphic look (warm core, cold streaks) is reachable; both DEFAULT to the old hardcoded value, so an existing flare and a newly added one render exactly as before. */ var lfC1=hexToRGB(p.color||'#fff0d2'), lfFR=lfC1[0], lfFG=lfC1[1], lfFB=lfC1[2]; var lfC2=hexToRGB(p.color2||'#fff0d2'), lfRR=lfC2[0], lfRG=lfC2[1], lfRB=lfC2[2]; var lfSame=(lfRR===lfFR&&lfRG===lfFG&&lfRB===lfFB); var lfRays=[0.0,1.0471975512,2.0943951024,3.1415926536,4.1887902048,5.2359877560]; var lfNR=lfRays.length; var lfMaxR=Math.sqrt(W*W+H*H); var lfw4=W*4; for(var lfYY=0;lfYY<H;lfYY++){ var lfrow=lfYY*lfw4; for(var lfXX=0;lfXX<W;lfXX++){ var lfi=lfrow+lfXX*4; if(d[lfi+3]<=0) continue; var lfDX=lfXX-lfLX, lfDY=lfYY-lfLY; var lfd2=lfDX*lfDX+lfDY*lfDY; var lfDist=Math.sqrt(lfd2); var lfCore=lfI*255*Math.exp(-lfd2/lfDen); var lfRay=0; if(lfDist>0.5){ var lfAng=Math.atan2(lfDY,lfDX); /* SIX COSINES FOR THE NEAREST OF SIX EVENLY-SPACED RAYS (queue 474). The rays sit every 60 deg around the circle, so the best-aligned one is simply the NEAREST — cos is largest where |dA| is smallest — and the nearest is one rounding away. Six cos calls and twelve wrap-tests per pixel become one cos. Equal in exact arithmetic; the float order differs, so the test bounds the difference rather than demanding bit-equality. |dA| <= 30 deg always, so lfBest >= 0.866 and the branch below is always taken, exactly as before. */ var lfStep=1.0471975512; var lfdA=lfAng-Math.round(lfAng/lfStep)*lfStep; var lfBest=Math.cos(lfdA); if(lfBest>0){ /* pow(b,32) is five squarings — checked byte-identical against Math.pow here, and the exponent is a literal so it can never drift out of step with the code. */ var lfB2=lfBest*lfBest, lfB4=lfB2*lfB2, lfB8=lfB4*lfB4, lfB16=lfB8*lfB8; var lfShape=lfB16*lfB16; var lfFall=Math.exp(-lfDist/(lfMaxR*0.35)); lfRay=lfI*150*lfShape*lfFall; } } var lfAmt=lfCore+lfRay; if(lfAmt<=0) continue; /* The equal-colour branch is not an optimisation, it is BYTE-IDENTITY. c*(core+ray) and (c*core + c*ray) are equal in exact arithmetic and can differ in the last float bit, and queue 474's test asserts this kernel byte-for-byte against the original six-ray implementation. Same colour => same expression as before, so that proof survives. */ var lfAddR, lfAddG, lfAddB; if(lfSame){ lfAddR=lfFR*lfAmt/255; lfAddG=lfFG*lfAmt/255; lfAddB=lfFB*lfAmt/255; } else { lfAddR=(lfFR*lfCore+lfRR*lfRay)/255; lfAddG=(lfFG*lfCore+lfRG*lfRay)/255; lfAddB=(lfFB*lfCore+lfRB*lfRay)/255; } var lfR=d[lfi], lfG=d[lfi+1], lfB=d[lfi+2]; var lfNR2=255-(255-lfR)*(255-lfAddR)/255; var lfNG2=255-(255-lfG)*(255-lfAddG)/255; var lfNB2=255-(255-lfB)*(255-lfAddB)/255; d[lfi]=lfNR2; d[lfi+1]=lfNG2; d[lfi+2]=lfNB2; } } },
    roughenedges: function(d,W,H,p,t){ var re_amt=FM.evalProp(p.amount,t); if(re_amt==null)re_amt=6; re_amt=Math.max(0,Math.min(20,re_amt)); var re_scl=FM.evalProp(p.scale,t); if(re_scl==null)re_scl=10; re_scl=Math.max(2,Math.min(40,re_scl)); if(re_amt<=0)return; var re_s=fxSrc(d); var re_w4=W*4; var re_inv=1/re_scl; function re_hash(ix,iy,sd){ var re_h=(ix*374761393+iy*668265263+sd*2147483647)|0; re_h=(re_h^(re_h>>>13))*1274126177|0; re_h=(re_h^(re_h>>>16))>>>0; return re_h/4294967295; } function re_noise(fx,fy,sd){ var re_x0=Math.floor(fx), re_y0=Math.floor(fy); var re_tx=fx-re_x0, re_ty=fy-re_y0; var re_ux=re_tx*re_tx*(3-2*re_tx), re_uy=re_ty*re_ty*(3-2*re_ty); var re_n00=re_hash(re_x0,re_y0,sd), re_n10=re_hash(re_x0+1,re_y0,sd); var re_n01=re_hash(re_x0,re_y0+1,sd), re_n11=re_hash(re_x0+1,re_y0+1,sd); var re_a=re_n00+(re_n10-re_n00)*re_ux; var re_b=re_n01+(re_n11-re_n01)*re_ux; return re_a+(re_b-re_a)*re_uy; } for(var re_y=0;re_y<H;re_y++){ for(var re_x=0;re_x<W;re_x++){ var re_fx=re_x*re_inv, re_fy=re_y*re_inv; var re_dx=(re_noise(re_fx,re_fy,11)*2-1)*re_amt; var re_dy=(re_noise(re_fx,re_fy,29)*2-1)*re_amt; var re_sx=re_x+(re_dx|0); var re_sy=re_y+(re_dy|0); if(re_sx<0)re_sx=0; else if(re_sx>=W)re_sx=W-1; if(re_sy<0)re_sy=0; else if(re_sy>=H)re_sy=H-1; d[(re_y*W+re_x)*4+3]=re_s[(re_sy*W+re_sx)*4+3]; } } },
    hexarray: function(d,W,H,p,t){ var hx_s=FM.evalProp(p.size,t); if(hx_s==null) hx_s=24; if(hx_s<8) hx_s=8; if(hx_s>80) hx_s=80; var hx_col=hexToRGB(p.color||'#19d6c0'); var hx_cr=hx_col[0], hx_cg=hx_col[1], hx_cb=hx_col[2]; var hx_rh=hx_s*0.8660254;
      /* Outline weight was locked to 12% of the cell, so scaling the hexes always dragged the line
         weight with them — you could never have big cells with a fine line. OPACITY lets the lattice
         sit over the picture instead of on top of it. */
      var hx_tP=p.thickness==null?0.12:FM.evalProp(p.thickness,t); if(hx_tP<0.02)hx_tP=0.02; if(hx_tP>0.5)hx_tP=0.5;
      var hx_op=p.opacity==null?1:FM.evalProp(p.opacity,t); if(hx_op<0)hx_op=0; if(hx_op>1)hx_op=1; if(hx_op<=0)return;
      var hx_band=Math.max(1, hx_tP===0.12?hx_s*0.12:hx_s*hx_tP); for(var hx_y=0; hx_y<H; hx_y++){ var hx_brow=Math.round(hx_y/hx_rh); for(var hx_x=0; hx_x<W; hx_x++){ var hx_idx=(hx_y*W+hx_x)*4; if(d[hx_idx+3]===0) continue; var hx_d1=1e20, hx_d2=1e20; for(var hx_dr=-1; hx_dr<=1; hx_dr++){ var hx_r=hx_brow+hx_dr; var hx_ox=(hx_r&1)?(hx_s*0.5):0; var hx_bc=Math.round((hx_x-hx_ox)/hx_s); for(var hx_dc=-1; hx_dc<=1; hx_dc++){ var hx_c=hx_bc+hx_dc; var hx_px=hx_c*hx_s+hx_ox; var hx_py=hx_r*hx_rh; var hx_ex=hx_x-hx_px, hx_ey=hx_y-hx_py; var hx_dist=Math.sqrt(hx_ex*hx_ex+hx_ey*hx_ey); if(hx_dist<hx_d1){ hx_d2=hx_d1; hx_d1=hx_dist; } else if(hx_dist<hx_d2){ hx_d2=hx_dist; } } } var hx_diff=hx_d2-hx_d1; if(hx_diff<hx_band){ var hx_a=1-hx_diff/hx_band; if(hx_a<0) hx_a=0; if(hx_a>1) hx_a=1; if(hx_op!==1) hx_a*=hx_op; var hx_ia=1-hx_a; d[hx_idx]=d[hx_idx]*hx_ia+hx_cr*hx_a; d[hx_idx+1]=d[hx_idx+1]*hx_ia+hx_cg*hx_a; d[hx_idx+2]=d[hx_idx+2]*hx_ia+hx_cb*hx_a; } } } },
    // ---- batch 17 (drawing / blur / proc) ----
    electricedges: function(d,W,H,p,t){ var eeAmt=FM.evalProp(p.amount,t); if(eeAmt==null)eeAmt=0.6; if(eeAmt<0)eeAmt=0; if(eeAmt>1)eeAmt=1; var eeSpd=FM.evalProp(p.speed,t); if(eeSpd==null)eeSpd=4; if(eeSpd<0)eeSpd=0; if(eeSpd>10)eeSpd=10; var eeCol=hexToRGB(p.color); var eeR=eeCol[0], eeG=eeCol[1], eeB=eeCol[2]; var ees=fxSrc(d); var eew4=W*4; var eeFrame=Math.floor(t*eeSpd); for(var eey=0;eey<H;eey++){ for(var eex=0;eex<W;eex++){ var eei=(eey*W+eex)*4; if(ees[eei+3]===0)continue; var eexm=eex>0?eex-1:0; var eexp=eex<W-1?eex+1:W-1; var eeym=eey>0?eey-1:0; var eeyp=eey<H-1?eey+1:H-1; var eeRow0=eeym*eew4, eeRow1=eey*eew4, eeRow2=eeyp*eew4; var eeXm4=eexm*4, eeX4=eex*4, eeXp4=eexp*4; var eeTL=ees[eeRow0+eeXm4]*0.299+ees[eeRow0+eeXm4+1]*0.587+ees[eeRow0+eeXm4+2]*0.114; var eeT=ees[eeRow0+eeX4]*0.299+ees[eeRow0+eeX4+1]*0.587+ees[eeRow0+eeX4+2]*0.114; var eeTR=ees[eeRow0+eeXp4]*0.299+ees[eeRow0+eeXp4+1]*0.587+ees[eeRow0+eeXp4+2]*0.114; var eeL=ees[eeRow1+eeXm4]*0.299+ees[eeRow1+eeXm4+1]*0.587+ees[eeRow1+eeXm4+2]*0.114; var eeRr=ees[eeRow1+eeXp4]*0.299+ees[eeRow1+eeXp4+1]*0.587+ees[eeRow1+eeXp4+2]*0.114; var eeBL=ees[eeRow2+eeXm4]*0.299+ees[eeRow2+eeXm4+1]*0.587+ees[eeRow2+eeXm4+2]*0.114; var eeBb=ees[eeRow2+eeX4]*0.299+ees[eeRow2+eeX4+1]*0.587+ees[eeRow2+eeX4+2]*0.114; var eeBR=ees[eeRow2+eeXp4]*0.299+ees[eeRow2+eeXp4+1]*0.587+ees[eeRow2+eeXp4+2]*0.114; var eeGx=(eeTR+2*eeRr+eeBR)-(eeTL+2*eeL+eeBL); var eeGy=(eeBL+2*eeBb+eeBR)-(eeTL+2*eeT+eeTR); var eeMag=Math.sqrt(eeGx*eeGx+eeGy*eeGy)/1442; if(eeMag<=0)continue; if(eeMag>1)eeMag=1; var eeH=(eex*374761393+eey*668265263+eeFrame*2147483647)>>>0; eeH=(eeH^(eeH>>>13))*1274126177>>>0; eeH=(eeH^(eeH>>>16))>>>0; var eeFlick=0.45+(eeH/4294967295)*0.55; /* THIS EFFECT WAS THE FAINTEST IN THE APP BY A WIDE MARGIN (queue 482, round 2). Sweeping all 105
   pixel effects at the settings they ship with and taking the 95th-percentile pixel change: the
   median effect scores 131 and the first quartile 60. Electric Edges scored **2** — five times below
   the next weakest and about sixty-five times below the median. Edges you cannot see are not an
   effect, they are a rumour.
   The cause is the normaliser: the Sobel magnitude is divided by 1442, the THEORETICAL maximum for a
   3x3 Sobel, which no real edge approaches — a hard 245-to-20 boundary only reaches ~0.62, and after
   amount and flicker that left a lift of about 4% of full scale. The gain restores the intended
   look; nothing visible is lost by changing it, because at a p95 of 2 there was nothing to see. */
var eeAdd=eeMag*eeAmt*eeFlick*3.6; if(eeAdd<=0)continue; if(eeAdd>1)eeAdd=1; var eeSr=255-(255-d[eei])*(255-eeR*eeAdd)/255; var eeSg=255-(255-d[eei+1])*(255-eeG*eeAdd)/255; var eeSb=255-(255-d[eei+2])*(255-eeB*eeAdd)/255; d[eei]=eeSr; d[eei+1]=eeSg; d[eei+2]=eeSb; } } },
    glowscan: function(d,W,H,p,t){ var gsSpeed=FM.evalProp(p.speed,t); if(gsSpeed==null)gsSpeed=1.5; if(gsSpeed<0)gsSpeed=0; if(gsSpeed>8)gsSpeed=8; var gsWidth=FM.evalProp(p.width,t); if(gsWidth==null)gsWidth=60; if(gsWidth<10)gsWidth=10; if(gsWidth>200)gsWidth=200; var gsCol=hexToRGB(p.color); var gsCr=gsCol[0],gsCg=gsCol[1],gsCb=gsCol[2]; var gsSigma=gsWidth*0.5; if(gsSigma<0.5)gsSigma=0.5; var gsDen=2*gsSigma*gsSigma; var gsPhase=(t*gsSpeed)%1; if(gsPhase<0)gsPhase+=1; var gsScanY=gsPhase*H; var gsW4=W*4; for(var gsY=0;gsY<H;gsY++){ var gsDist=Math.abs(gsY-gsScanY); var gsAlt=H-gsDist; if(gsAlt<gsDist)gsDist=gsAlt; var gsBr=Math.exp(-(gsDist*gsDist)/gsDen); if(gsBr<0.002)continue; var gsAddR=gsCr*gsBr,gsAddG=gsCg*gsBr,gsAddB=gsCb*gsBr; var gsRow=gsY*gsW4; for(var gsX=0;gsX<W;gsX++){ var gsI=gsRow+gsX*4; if(d[gsI+3]<=0)continue; var gsR=d[gsI],gsG=d[gsI+1],gsB=d[gsI+2]; d[gsI]=255-(255-gsR)*(255-gsAddR)/255; d[gsI+1]=255-(255-gsG)*(255-gsAddG)/255; d[gsI+2]=255-(255-gsB)*(255-gsAddB)/255; } } },
    spinstreaks: function(d,W,H,p,t){ var ssAmt=FM.evalProp(p.amount,t); if(ssAmt==null) ssAmt=0.5; if(ssAmt<0) ssAmt=0; if(ssAmt>1) ssAmt=1; if(ssAmt<=0.001) return; var ssSrc=fxSrc(d);
      // CENTRE was W/2, H/2. DECAY was the hardcoded 0.6 in 1/(1+k*0.6): at 0 every tap weighs the same
      // and the streak becomes a long even comet tail, at 2 it collapses to a tight ghost right behind
      // the subject. 0.6 read from the param is the same double as the literal, so the default is exact.
      var ssCx=wCx(p,t,W,W/2), ssCy=wCy(p,t,H,H/2), ssW4=W*4; var ssSpan=ssAmt*0.5; var ssN=10; var ssDa=ssSpan/(ssN-1);
      var ssDec=p.decay==null?0.6:FM.evalProp(p.decay,t); if(ssDec<0)ssDec=0; if(ssDec>2)ssDec=2;
      /* NO TRIGONOMETRY IN THE PIXEL LOOP (queue 474, v11.75). Second most expensive effect in the app —
         319.68ms at 1080x1350 against a 14.85ms median — because it did 22 TRIG CALLS PER PIXEL: a sqrt
         and an atan2 to reach polar form, then a cos and a sin for each of the 10 taps. At 1458k pixels
         that is ~32 MILLION trig calls a frame.
         None of it is needed. Every tap samples this pixel's own offset from the centre, rotated by a
         FIXED angle k*ssDa — and rotating a known vector is the angle-addition identity, pure arithmetic
         once cos/sin of the ten steps are precomputed once per frame:
             sx = cx + dx*cos(kD) + dy*sin(kD)
             sy = cy + dy*cos(kD) - dx*sin(kD)
         Since dx and dy ARE R*cosA and R*sinA, the radius never has to be found either — sqrt and atan2
         both disappear along with every per-tap cos/sin. The weights are constant per tap too, so the
         weight sum is computed once instead of re-accumulated for all 1.4M pixels.
         Same identity, not an approximation — only the ORDER of floating-point operations differs, which
         is why the suite pins this with a BOUNDED-difference assertion rather than the byte-identity one
         used for tilt shift. See the test for why exact equality is not reachable here. */
      var ssCos=new Float64Array(ssN), ssSin=new Float64Array(ssN), ssWts=new Float64Array(ssN), ssWtot=0;
      for(var ssP=0; ssP<ssN; ssP++){ var ssAng=ssP*ssDa; ssCos[ssP]=Math.cos(ssAng); ssSin[ssP]=Math.sin(ssAng); ssWts[ssP]=1/(1+ssP*ssDec); ssWtot+=ssWts[ssP]; }
      for(var ssY=0; ssY<H; ssY++){ for(var ssX=0; ssX<W; ssX++){ var ssDx=ssX-ssCx, ssDy=ssY-ssCy; var ssAccR=0, ssAccG=0, ssAccB=0, ssAccA=0; for(var ssK=0; ssK<ssN; ssK++){ var ssWt=ssWts[ssK]; var ssCk=ssCos[ssK], ssSk=ssSin[ssK]; var ssSx=ssCx + ssDx*ssCk + ssDy*ssSk; var ssSy=ssCy + ssDy*ssCk - ssDx*ssSk; var ssXi=ssSx<0?0:(ssSx>W-1?W-1:(ssSx|0)); var ssYi=ssSy<0?0:(ssSy>H-1?H-1:(ssSy|0)); var ssIdx=ssYi*ssW4 + ssXi*4; ssAccR+=ssSrc[ssIdx]*ssWt; ssAccG+=ssSrc[ssIdx+1]*ssWt; ssAccB+=ssSrc[ssIdx+2]*ssWt; ssAccA+=ssSrc[ssIdx+3]*ssWt; } var ssOut=(ssY*W+ssX)*4; d[ssOut]=ssAccR/ssWtot; d[ssOut+1]=ssAccG/ssWtot; d[ssOut+2]=ssAccB/ssWtot; d[ssOut+3]=ssAccA/ssWtot; } } },
    /* FRACTAL RIDGES. Three octaves of value noise, each folded to a ridge (1 - |2n-1|) and summed
     * at the fixed weights 0.5 / 0.3 / 0.2. The catalogue entry above says what this looked like
     * before the rework and what was measured; this block is about the three rules it has to obey.
     *
     * 1. TEST THE PARAM, NOT THE EVALUATED VALUE. FM.evalProp returns 0 for an absent key, not null
     *    (scene.js:73) — so `FM.evalProp(p.bands,t) || 1` would be fine but `evalProp(p.bands,t)`
     *    alone reads a missing Bands as 0, and a 0 there folds every ridge flat. Every new key is
     *    read as `p.k == null ? <legacy> : FM.evalProp(...)`, the same shape PIXEL_FX.edgeglow uses,
     *    and each legacy value is the one that reproduces the pre-rework picture exactly.
     *
     * 2. PLATE-SCALE RULE. `scale`, `driftX` and `driftY` are lengths in PROJECT pixels. This kernel
     *    did not even take `ps`, so while the preview played at reduced quality (app.js drops
     *    __fmRS to 0.5) the lattice kept its size in PLATE pixels — i.e. drew twice as coarse as the
     *    export it was previewing. The tell is row roughness measured in each raster's OWN pixels:
     *    the same project-sized feature crossing half as many pixels should read about twice as
     *    rough. Measured 1.841 full / 1.786 half before (ratio 0.97 — the pattern was locked to the
     *    plate) and 1.841 / 3.559 after (ratio 1.93). Full-res against half-res-then-upscaled fell
     *    from MAD 17.272 to 1.569. ps is exactly 1 on every export and every thumbnail (plateScale
     *    caps at 1), so this corrects the playing preview and changes nothing else.
     *
     * 3. THE CORNER CACHE IS AN OPTIMISATION, NOT A REWRITE. The old inner loop called the hash 12
     *    times per pixel — four lattice corners x three octaves — and measured 60.3 ms/frame at
     *    1080x1920 on headless swiftshader, dearer than everything else measured alongside it bar
     *    Clouds, and paid on every frame to redraw a picture that never changed. Those four corners
     *    only change when the walk crosses a cell boundary, so they are cached per octave and
     *    refetched only on the crossing: at scale 48 the cells are 48/24/12, so 4*(1/48+1/24+1/12)
     *    = 0.58 hash calls per pixel instead of 12. Same scene now measures 35.6 ms/frame while
     *    doing strictly more work. The per-pixel ARITHMETIC is untouched — same lerps, same
     *    operands, same order — which is what keeps it byte-identical. */
    fractalridges: function (d, W, H, p, t, ps) {
      var fr_amt = FM.evalProp(p.amount, t); if (fr_amt == null) fr_amt = 0.6;
      fr_amt = fr_amt < 0 ? 0 : (fr_amt > 1 ? 1 : fr_amt);
      var fr_sc = FM.evalProp(p.scale, t); if (fr_sc == null) fr_sc = 48;
      fr_sc = fr_sc < 8 ? 8 : (fr_sc > 120 ? 120 : fr_sc);
      var fr_ps = ps || 1;
      fr_sc = fr_sc * fr_ps;                                     // rule 2
      var fr_mode = p.mode == null ? 0 : (Math.round(FM.evalProp(p.mode, t)) | 0);
      var fr_bl = p.blend == null ? 0 : (Math.round(FM.evalProp(p.blend, t)) | 0);
      var fr_bands = p.bands == null ? 1 : FM.evalProp(p.bands, t);
      if (!(fr_bands >= 1)) fr_bands = 1; else if (fr_bands > 8) fr_bands = 8;
      var fr_sh = p.sharpness == null ? 1 : FM.evalProp(p.sharpness, t);
      if (!(fr_sh > 0)) fr_sh = 1; else if (fr_sh > 4) fr_sh = 4;
      var fr_spd = p.speed == null ? 0 : FM.evalProp(p.speed, t);
      if (!isFinite(fr_spd)) fr_spd = 0;
      var fr_dxv = p.driftX == null ? 0 : FM.evalProp(p.driftX, t);
      var fr_dyv = p.driftY == null ? 0 : FM.evalProp(p.driftY, t);
      var fr_dx = (isFinite(fr_dxv) ? fr_dxv : 0) * t * fr_ps;   // px/s -> plate px at this instant
      var fr_dy = (isFinite(fr_dyv) ? fr_dyv : 0) * t * fr_ps;
      var fr_seed = p.seed == null ? 0 : (Math.round(FM.evalProp(p.seed, t)) | 0);
      /* `p.color ? hexToRGB(...) : default`, NOT `hexToRGB(p.color) || default` — hexToRGB coerces an
       * absent value to '#000000' and hands back [0,0,0], which is a truthy array, so the `||` form
       * is dead code and the gradient silently collapses to black-to-black. Found by deliberately
       * breaking the legacy fallback for `mode` and watching a flat black plate come out. */
      var fr_lo = p.color ? hexToRGB(p.color) : [27, 42, 74];
      var fr_hi = p.color2 ? hexToRGB(p.color2) : [255, 184, 108];
      var fr_lr = fr_lo[0], fr_lg = fr_lo[1], fr_lb = fr_lo[2];
      var fr_dr = fr_hi[0] - fr_lr, fr_dg = fr_hi[1] - fr_lg, fr_db = fr_hi[2] - fr_lb;
      var fr_tr = fr_lr / 255, fr_tg = fr_lg / 255, fr_tb = fr_lb / 255;   // Tint multipliers

      /* The seed is mixed INTO the hash, not added to the coordinates. hash(ix+k, iy-k) is the same
       * rock translated, which is what Scale and the two drifts already give you; a term inside the
       * mix is a different rock at the same scale. At seed 0 the term is 0, so the hash is the
       * original function bit for bit. */
      var fr_sk = (fr_seed * 1442695041) | 0;
      function fr_hash(ix, iy) {
        var fr_h = (ix * 374761393 + iy * 668265263 + fr_sk) | 0;
        fr_h = (fr_h ^ (fr_h >>> 13)) * 1274126177;
        fr_h = (fr_h ^ (fr_h >>> 16)) >>> 0;
        return fr_h / 4294967295;
      }
      function fr_sm(a) { return a * a * (3 - 2 * a); }

      /* SPEED is a churn, not a slide. Drift moves all three octaves together, which reads as
       * wallpaper sliding behind a window — and this texture is plate-locked, so wallpaper is
       * exactly what it looks like. Giving each octave its own non-parallel offset makes them slide
       * THROUGH one another, so ridge intersections form and break in place. That is what "it
       * actually moves" means for noise, and it costs three hoisted adds per row, not per pixel.
       * The offsets are in CELLS rather than pixels so the churn follows Scale instead of crawling
       * at scale 120 and boiling at scale 8. */
      var fr_ph = fr_spd * t;
      var fr_cell = [fr_sc, fr_sc / 2, fr_sc / 4];
      var fr_wt = [0.5, 0.3, 0.2];
      var fr_ex = [fr_ph * 0.9, fr_ph * -1.3, fr_ph * 1.7];
      var fr_ey = [fr_ph * -1.4, fr_ph * 0.8, fr_ph * 1.1];
      // Per-octave row state + the cached lattice column. -2147483648 is a column no Math.floor of a
      // finite grid coordinate reaches here, so the first pixel of every row always refetches.
      var fr_y0 = [0, 0, 0], fr_ty = [0, 0, 0], fr_cx = [-2147483648, -2147483648, -2147483648];
      var fr_h00 = [0, 0, 0], fr_h10 = [0, 0, 0], fr_h01 = [0, 0, 0], fr_h11 = [0, 0, 0];
      var fr_w4 = W * 4, fr_o, fr_gy, fr_yy;

      for (var fr_y = 0; fr_y < H; fr_y++) {
        for (fr_o = 0; fr_o < 3; fr_o++) {
          fr_gy = (fr_y + fr_dy) / fr_cell[fr_o] + fr_ey[fr_o];
          fr_yy = Math.floor(fr_gy);
          fr_y0[fr_o] = fr_yy; fr_ty[fr_o] = fr_sm(fr_gy - fr_yy);
          fr_cx[fr_o] = -2147483648;   // new row: the cached corners belong to the wrong lattice line
        }
        var fr_row = fr_y * fr_w4;
        for (var fr_x = 0; fr_x < W; fr_x++) {
          var fr_i = fr_row + fr_x * 4;
          if (d[fr_i + 3] <= 0) continue;   // alpha-gated: this never paints outside the layer
          var fr_sum = 0;
          for (fr_o = 0; fr_o < 3; fr_o++) {
            var fr_gx = (fr_x + fr_dx) / fr_cell[fr_o] + fr_ex[fr_o];
            var fr_x0 = Math.floor(fr_gx);
            if (fr_x0 !== fr_cx[fr_o]) {
              var fr_ly = fr_y0[fr_o];
              fr_cx[fr_o] = fr_x0;
              fr_h00[fr_o] = fr_hash(fr_x0, fr_ly);     fr_h10[fr_o] = fr_hash(fr_x0 + 1, fr_ly);
              fr_h01[fr_o] = fr_hash(fr_x0, fr_ly + 1); fr_h11[fr_o] = fr_hash(fr_x0 + 1, fr_ly + 1);
            }
            var fr_tx = fr_sm(fr_gx - fr_x0);
            var fr_a = fr_h00[fr_o] + (fr_h10[fr_o] - fr_h00[fr_o]) * fr_tx;
            var fr_b = fr_h01[fr_o] + (fr_h11[fr_o] - fr_h01[fr_o]) * fr_tx;
            var fr_n = fr_a + (fr_b - fr_a) * fr_ty[fr_o];
            fr_sum += (1 - Math.abs(2 * fr_n - 1)) * fr_wt[fr_o];   // the RIDGE fold
          }
          /* Sharpness reshapes the ridge field before it becomes colour: under 1 the peaks broaden
           * into cloth, over 1 they pinch into rock. Guarded rather than always applied because
           * Math.pow(x, 1) is an implementation-approximated result, not a specified identity, and
           * byte-identity for an absent key is the rule this whole rework is built on. */
          if (fr_sh !== 1) fr_sum = Math.pow(fr_sum, fr_sh);
          /* Bands repeats the colour ramp up the ridge as a TRIANGLE rather than a sawtooth, so the
           * ramp meets itself instead of snapping back to Low with a visible seam every cycle. At 1
           * the fold is exactly the identity over [0,1] (u = sum, floor(u/2) = 0, u <= 1) — skipped
           * anyway, so an absent key cannot cost a float. */
          if (fr_bands !== 1) {
            var fr_u = fr_sum * fr_bands;
            fr_u = fr_u - Math.floor(fr_u / 2) * 2;
            fr_sum = fr_u <= 1 ? fr_u : 2 - fr_u;
          }
          var fr_cr, fr_cg, fr_cb;
          if (fr_mode === 1) {          // Tint — the grey ridge times Low (PIXEL_FX.clouds idiom)
            var fr_v = fr_sum * 255;
            fr_cr = fr_v * fr_tr; fr_cg = fr_v * fr_tg; fr_cb = fr_v * fr_tb;
          } else if (fr_mode === 2) {   // Gradient — Low -> High by ridge height (gradientmap idiom)
            fr_cr = fr_lr + fr_dr * fr_sum;
            fr_cg = fr_lg + fr_dg * fr_sum;
            fr_cb = fr_lb + fr_db * fr_sum;
          } else if (fr_mode === 3) {
            /* Spectrum — the ridge height IS the hue, through the same inline six-segment HSV ramp
             * PIXEL_FX.iridescence uses (:2735); it is the one effect in this file that already
             * generates hue rather than borrowing it, so there is no reason to invent a second one.
             * Value rides the ridge (0.5 + 0.5*sum) instead of sitting at 1: a flat-value rainbow
             * throws the relief away, and the relief is the only reason this is called Ridges. */
            var fr_h6 = fr_sum * 6;
            fr_cr = Math.abs(fr_h6 - 3) - 1; fr_cr = fr_cr < 0 ? 0 : (fr_cr > 1 ? 1 : fr_cr);
            fr_cg = 2 - Math.abs(fr_h6 - 2); fr_cg = fr_cg < 0 ? 0 : (fr_cg > 1 ? 1 : fr_cg);
            fr_cb = 2 - Math.abs(fr_h6 - 4); fr_cb = fr_cb < 0 ? 0 : (fr_cb > 1 ? 1 : fr_cb);
            var fr_vv = (0.5 + 0.5 * fr_sum) * 255;
            fr_cr = fr_cr * fr_vv; fr_cg = fr_cg * fr_vv; fr_cb = fr_cb * fr_vv;
          } else {                      // Mono — the grey this effect has always drawn
            fr_cr = fr_cg = fr_cb = fr_sum * 255;
          }
          /* OVERLAY. Without this the only composite was a lerp toward the ridge colour, i.e. Normal
           * at opacity `amount` — the texture REPLACED the picture instead of sitting on it, which
           * is why a rock over a face looked like a rock rather than a rocky face. Measured at
           * Amount 1 over a real subject, as the correlation between the effected luma and the
           * untouched luma (1 = the picture is intact, 0 = it is gone): Normal -0.026, Multiply
           * +0.921, Screen +0.876, Overlay +0.969. Normal is the old behaviour and the number says
           * exactly what the complaint was. Per-pixel switch lifted from PIXEL_FX.colorize (:2540),
           * which already ships this same four; `amount` stays the final lerp, so Normal is byte
           * for byte what this effect drew before. */
          if (fr_bl !== 0) {
            var fr_sr = d[fr_i], fr_sg = d[fr_i + 1], fr_sb = d[fr_i + 2];
            if (fr_bl === 1) {          // Multiply
              fr_cr = fr_sr * fr_cr / 255; fr_cg = fr_sg * fr_cg / 255; fr_cb = fr_sb * fr_cb / 255;
            } else if (fr_bl === 2) {   // Screen
              fr_cr = 255 - (255 - fr_sr) * (255 - fr_cr) / 255;
              fr_cg = 255 - (255 - fr_sg) * (255 - fr_cg) / 255;
              fr_cb = 255 - (255 - fr_sb) * (255 - fr_cb) / 255;
            } else if (fr_bl === 3) {   // Overlay
              fr_cr = fr_sr < 128 ? (2 * fr_sr * fr_cr / 255) : (255 - 2 * (255 - fr_sr) * (255 - fr_cr) / 255);
              fr_cg = fr_sg < 128 ? (2 * fr_sg * fr_cg / 255) : (255 - 2 * (255 - fr_sg) * (255 - fr_cg) / 255);
              fr_cb = fr_sb < 128 ? (2 * fr_sb * fr_cb / 255) : (255 - 2 * (255 - fr_sb) * (255 - fr_cb) / 255);
            }
          }
          if (fr_cr < 0) fr_cr = 0; else if (fr_cr > 255) fr_cr = 255;
          if (fr_cg < 0) fr_cg = 0; else if (fr_cg > 255) fr_cg = 255;
          if (fr_cb < 0) fr_cb = 0; else if (fr_cb > 255) fr_cb = 255;
          d[fr_i] = d[fr_i] + (fr_cr - d[fr_i]) * fr_amt;
          d[fr_i + 1] = d[fr_i + 1] + (fr_cg - d[fr_i + 1]) * fr_amt;
          d[fr_i + 2] = d[fr_i + 2] + (fr_cb - d[fr_i + 2]) * fr_amt;
        }
      }
    },
    smoothbevel: function(d,W,H,p,t){ var sb_depth=FM.evalProp(p.depth,t); if(sb_depth==null) sb_depth=6; sb_depth=Math.max(1,Math.min(20,Math.round(sb_depth))); var sb_str=FM.evalProp(p.strength,t); if(sb_str==null) sb_str=1; sb_str=Math.max(0,Math.min(2,sb_str)); var sb_N=W*H, sb_i, sb_x, sb_y, sb_idx; var sb_mask=new Float32Array(sb_N); for(sb_i=0; sb_i<sb_N; sb_i++){ sb_mask[sb_i]=(d[sb_i*4+3]>0)?1:0; } var sb_tmp=new Float32Array(sb_N); var sb_soft=new Float32Array(sb_N); var sb_r=sb_depth, sb_win=sb_r*2+1; var sb_inv=1/sb_win; var sb_acc, sb_k; for(sb_y=0; sb_y<H; sb_y++){ var sb_rowo=sb_y*W; sb_acc=sb_mask[sb_rowo]*(sb_r+1); for(sb_k=1; sb_k<=sb_r; sb_k++){ sb_acc+=sb_mask[sb_rowo+Math.min(sb_k,W-1)]; } for(sb_x=0; sb_x<W; sb_x++){ sb_tmp[sb_rowo+sb_x]=sb_acc*sb_inv; var sb_ox=sb_x-sb_r; if(sb_ox<0) sb_ox=0; var sb_nx=sb_x+sb_r+1; if(sb_nx>W-1) sb_nx=W-1; sb_acc+=sb_mask[sb_rowo+sb_nx]-sb_mask[sb_rowo+sb_ox]; } } for(sb_x=0; sb_x<W; sb_x++){ sb_acc=sb_tmp[sb_x]*(sb_r+1); for(sb_k=1; sb_k<=sb_r; sb_k++){ sb_acc+=sb_tmp[Math.min(sb_k,H-1)*W+sb_x]; } for(sb_y=0; sb_y<H; sb_y++){ sb_soft[sb_y*W+sb_x]=sb_acc*sb_inv; var sb_oy=sb_y-sb_r; if(sb_oy<0) sb_oy=0; var sb_ny=sb_y+sb_r+1; if(sb_ny>H-1) sb_ny=H-1; sb_acc+=sb_tmp[sb_ny*W+sb_x]-sb_tmp[sb_oy*W+sb_x]; } } var sb_lx=-0.7071, sb_ly=-0.7071; for(sb_y=0; sb_y<H; sb_y++){ for(sb_x=0; sb_x<W; sb_x++){ sb_i=sb_y*W+sb_x; sb_idx=sb_i*4; if(d[sb_idx+3]<=0) continue; var sb_s=sb_soft[sb_i]; var sb_band=4*sb_s*(1-sb_s); if(sb_band<=0) continue; if(sb_band>1) sb_band=1; var sb_xm=sb_x>0?sb_x-1:0, sb_xp=sb_x<W-1?sb_x+1:W-1; var sb_ym=sb_y>0?sb_y-1:0, sb_yp=sb_y<H-1?sb_y+1:H-1; var sb_gx=sb_soft[sb_y*W+sb_xp]-sb_soft[sb_y*W+sb_xm]; var sb_gy=sb_soft[sb_yp*W+sb_x]-sb_soft[sb_ym*W+sb_x]; var sb_dot=sb_gx*sb_lx+sb_gy*sb_ly; var sb_term=sb_dot*sb_str*sb_band*255*3; var sb_rr=d[sb_idx]+sb_term; var sb_gg=d[sb_idx+1]+sb_term; var sb_bb=d[sb_idx+2]+sb_term; d[sb_idx]=sb_rr<0?0:(sb_rr>255?255:sb_rr); d[sb_idx+1]=sb_gg<0?0:(sb_gg>255?255:sb_gg); d[sb_idx+2]=sb_bb<0?0:(sb_bb>255?255:sb_bb); } } },
    // ---- batch 18 (blur / proc / drawing pixel) ----
    zoomstreaks: function(d,W,H,p,t){ var zs_amt=FM.evalProp(p.amount,t); if(zs_amt==null) zs_amt=0.5; if(zs_amt<0) zs_amt=0; if(zs_amt>1) zs_amt=1; var zs_s=fxSrc(d);
      // CENTRE was W/2, H/2 — rays always came out of the middle of the frame rather than out of the
      // light in the shot. THRESHOLD gates which pixels are allowed to streak at all: legacy weights
      // every tap by (lum/255)^2, which is small for a mid-tone but not zero, so ten thousand mid-tones
      // each contributing a little added up to a grey haze over the whole picture instead of rays.
      var zs_cx=wCx(p,t,W,W/2), zs_cy=wCy(p,t,H,H/2); var zs_w4=W*4; var zs_steps=10; var zs_strength=0.16+0.74*zs_amt;
      var zs_thrP=p.threshold==null?0:FM.evalProp(p.threshold,t); if(zs_thrP<0)zs_thrP=0; if(zs_thrP>100)zs_thrP=100;
      var zs_gate=zs_thrP>0, zs_thr=zs_thrP/100, zs_span=zs_gate?(1-zs_thr):1; for(var zs_y=0; zs_y<H; zs_y++){ for(var zs_x=0; zs_x<W; zs_x++){ var zs_i=(zs_y*zs_w4)+(zs_x*4); var zs_dx=zs_cx-zs_x; var zs_dy=zs_cy-zs_y; var zs_ar=0, zs_ag=0, zs_ab=0, zs_wsum=0; for(var zs_k=1; zs_k<=zs_steps; zs_k++){ var zs_f=(zs_k/zs_steps)*zs_strength; var zs_sx=zs_x+zs_dx*zs_f; var zs_sy=zs_y+zs_dy*zs_f; var zs_ix=zs_sx|0; var zs_iy=zs_sy|0; if(zs_ix<0) zs_ix=0; else if(zs_ix>W-1) zs_ix=W-1; if(zs_iy<0) zs_iy=0; else if(zs_iy>H-1) zs_iy=H-1; var zs_si=(zs_iy*zs_w4)+(zs_ix*4); var zs_r=zs_s[zs_si], zs_g=zs_s[zs_si+1], zs_b=zs_s[zs_si+2], zs_a=zs_s[zs_si+3]; var zs_lum=(zs_r*0.299+zs_g*0.587+zs_b*0.114)*(zs_a/255); var zs_decay=1-(zs_k/(zs_steps+1)); var zs_bw=(zs_lum/255); if(zs_gate){ zs_bw = zs_bw<=zs_thr ? 0 : (zs_span<=0?1:(zs_bw-zs_thr)/zs_span); } zs_bw=zs_bw*zs_bw; var zs_wt=zs_bw*zs_decay; zs_ar+=zs_r*zs_wt; zs_ag+=zs_g*zs_wt; zs_ab+=zs_b*zs_wt; zs_wsum+=zs_wt; } if(zs_wsum>0){ var zs_norm=zs_strength/(zs_steps); zs_ar=zs_ar*zs_norm; zs_ag=zs_ag*zs_norm; zs_ab=zs_ab*zs_norm; if(zs_ar>255) zs_ar=255; if(zs_ag>255) zs_ag=255; if(zs_ab>255) zs_ab=255; var zs_br=d[zs_i], zs_bg=d[zs_i+1], zs_bb=d[zs_i+2]; d[zs_i]=255-((255-zs_br)*(255-zs_ar))/255; d[zs_i+1]=255-((255-zs_bg)*(255-zs_ag))/255; d[zs_i+2]=255-((255-zs_bb)*(255-zs_ab))/255; var zs_aaa=d[zs_i+3]; var zs_streakA=(zs_ar>zs_ag?(zs_ar>zs_ab?zs_ar:zs_ab):(zs_ag>zs_ab?zs_ag:zs_ab)); if(zs_streakA>zs_aaa) d[zs_i+3]=zs_streakA<255?zs_streakA:255; } } } },
    innerblur: function(d,W,H,p,t){ var ib_r=FM.evalProp(p.radius,t); if(ib_r==null) ib_r=8; ib_r=ib_r|0; if(ib_r<0) ib_r=0; if(ib_r>30) ib_r=30; if(ib_r<1) return;
      // EDGE is a bug fix wearing a control. The blur below averages RGB and IGNORES alpha, so near
      // the edge of a shape it happily averages in the transparent-black pixels outside it — leaving a
      // dark rim just inside every edge that has nothing to do with the artwork. Turning EDGE on
      // weights the average by alpha, so a transparent neighbour contributes nothing instead of
      // contributing black. Off is the default, because that dark rim is what every existing project
      // currently renders and some of them will have been composed around it.
      // ASPECT and PASSES are the same two knobs Box Blur just got, for the same reasons.
      var ibEdge=(p.edge==null?0:(Math.round(FM.evalProp(p.edge,t))|0))===1;
      var ibAsp=p.aspect==null?100:FM.evalProp(p.aspect,t); if(ibAsp<0)ibAsp=0; if(ibAsp>200)ibAsp=200;
      var ibPass=p.passes==null?1:Math.round(FM.evalProp(p.passes,t)); if(ibPass<1)ibPass=1; if(ibPass>4)ibPass=4;
      if(ibEdge||ibAsp!==100||ibPass!==1){
        var ibRy=ibAsp===100?ib_r:Math.round(ib_r*(ibAsp/100));
        var ibN=W*H;
        // Premultiply once: averaging colour*alpha and alpha with the SAME kernel and dividing at the
        // end is what makes a transparent neighbour weigh nothing rather than weigh black.
        var pr=new Float32Array(ibN), pg=new Float32Array(ibN), pb=new Float32Array(ibN), pa=new Float32Array(ibN);
        var q,ii;
        for(q=0;q<ibN;q++){ ii=q*4; var av=ibEdge?(d[ii+3]/255):1;
          pr[q]=d[ii]*av; pg[q]=d[ii+1]*av; pb[q]=d[ii+2]*av; pa[q]=av; }
        var boxRun=function(buf,rad,horiz){ if(rad<1)return; var win=2*rad+1, inv=1/win, src=buf.slice(), a,b,base,sum,idx,n,k;
          if(horiz){ for(a=0;a<H;a++){ base=a*W; sum=src[base]*(rad+1);
              for(n=1;n<=rad;n++){ k=n<W?n:W-1; sum+=src[base+k]; }
              for(b=0;b<W;b++){ buf[base+b]=sum*inv; n=b+rad+1; idx=n<W?n:W-1; sum+=src[base+idx]; n=b-rad; idx=n>0?n:0; sum-=src[base+idx]; } } }
          else { for(b=0;b<W;b++){ sum=src[b]*(rad+1);
              for(n=1;n<=rad;n++){ k=n<H?n:H-1; sum+=src[k*W+b]; }
              for(a=0;a<H;a++){ buf[a*W+b]=sum*inv; n=a+rad+1; idx=n<H?n:H-1; sum+=src[idx*W+b]; n=a-rad; idx=n>0?n:0; sum-=src[idx*W+b]; } } } };
        for(var pn=0;pn<ibPass;pn++){
          boxRun(pr,ib_r,true); boxRun(pg,ib_r,true); boxRun(pb,ib_r,true); if(ibEdge)boxRun(pa,ib_r,true);
          boxRun(pr,ibRy,false); boxRun(pg,ibRy,false); boxRun(pb,ibRy,false); if(ibEdge)boxRun(pa,ibRy,false);
        }
        for(q=0;q<ibN;q++){ ii=q*4; var wv=ibEdge?pa[q]:1;
          if(wv>0.0001){ d[ii]=pr[q]/wv; d[ii+1]=pg[q]/wv; d[ii+2]=pb[q]/wv; } }
        return;
      }
      var ib_w4=W*4; var ib_n=W*H; var ib_div=ib_r*2+1; var ib_tmp=new Float32Array(ib_n*3); var x,y,ch,acc,xx,yy,si,di; var ib_src=d; for(y=0;y<H;y++){ var ib_row=y*W; for(ch=0;ch<3;ch++){ acc=0; for(xx=-ib_r;xx<=ib_r;xx++){ var cx0=xx<0?0:(xx>=W?W-1:xx); acc+=ib_src[((ib_row+cx0)*4)+ch]; } for(x=0;x<W;x++){ ib_tmp[(ib_row+x)*3+ch]=acc/ib_div; var ib_xout=x-ib_r; var ib_xin=x+ib_r+1; var ib_co=ib_xout<0?0:(ib_xout>=W?W-1:ib_xout); var ib_ci=ib_xin<0?0:(ib_xin>=W?W-1:ib_xin); acc+=ib_src[((ib_row+ib_ci)*4)+ch]-ib_src[((ib_row+ib_co)*4)+ch]; } } } for(x=0;x<W;x++){ for(ch=0;ch<3;ch++){ acc=0; for(yy=-ib_r;yy<=ib_r;yy++){ var cy0=yy<0?0:(yy>=H?H-1:yy); acc+=ib_tmp[(cy0*W+x)*3+ch]; } for(y=0;y<H;y++){ di=((y*W+x)*4)+ch; d[di]=acc/ib_div; var ib_yout=y-ib_r; var ib_yin=y+ib_r+1; var ib_ro=ib_yout<0?0:(ib_yout>=H?H-1:ib_yout); var ib_ri=ib_yin<0?0:(ib_yin>=H?H-1:ib_yin); acc+=ib_tmp[(ib_ri*W+x)*3+ch]-ib_tmp[(ib_ro*W+x)*3+ch]; } } } },
    contourstrips: function(d,W,H,p,t){
      /* The alternating strong/weak strip opacities were hardcoded at 1.0 and 0.4 and the bands always
         began at pure black, so the recolour was all-or-nothing and always landed in the same places.
         MIX scales the whole recolour, ALTERNATE sets how faint the weak strips are (1 makes every
         strip equal), and OFFSET slides the band boundaries along the tonal range. */
      var cs_amt=p.mix==null?1:FM.evalProp(p.mix,t); if(cs_amt<0)cs_amt=0; if(cs_amt>1)cs_amt=1; if(cs_amt<=0)return;
      var cs_alt=p.alternate==null?0.4:FM.evalProp(p.alternate,t); if(cs_alt<0)cs_alt=0; if(cs_alt>1)cs_alt=1;
      var cs_off=p.offset==null?0:FM.evalProp(p.offset,t); if(cs_off<-0.5)cs_off=-0.5; if(cs_off>0.5)cs_off=0.5;
      var cs_levels=FM.evalProp(p.levels,t); if(cs_levels==null)cs_levels=5; cs_levels=Math.round(cs_levels); if(cs_levels<2)cs_levels=2; if(cs_levels>12)cs_levels=12; var cs_lo=hexToRGB(p.color); var cs_hi=hexToRGB(p.color2); var cs_n=W*H, cs_i, cs_idx, cs_a, cs_r, cs_g, cs_b, cs_l, cs_band, cs_frac, cs_br, cs_bg, cs_bb, cs_mix; for(cs_i=0; cs_i<cs_n; cs_i++){ cs_idx=cs_i*4; cs_a=d[cs_idx+3]; if(cs_a<=0)continue; cs_r=d[cs_idx]; cs_g=d[cs_idx+1]; cs_b=d[cs_idx+2]; cs_l=(0.299*cs_r+0.587*cs_g+0.114*cs_b)/255; if(cs_l<0)cs_l=0; if(cs_l>1)cs_l=1; cs_band=Math.floor((cs_l+cs_off)*cs_levels); if(cs_band<0)cs_band=0; if(cs_band>=cs_levels)cs_band=cs_levels-1; cs_frac=cs_levels>1?cs_band/(cs_levels-1):0; cs_br=cs_lo[0]+(cs_hi[0]-cs_lo[0])*cs_frac; cs_bg=cs_lo[1]+(cs_hi[1]-cs_lo[1])*cs_frac; cs_bb=cs_lo[2]+(cs_hi[2]-cs_lo[2])*cs_frac; cs_mix=((cs_band&1)?1.0:cs_alt)*cs_amt; d[cs_idx]=cs_r+(cs_br-cs_r)*cs_mix; d[cs_idx+1]=cs_g+(cs_bg-cs_g)*cs_mix; d[cs_idx+2]=cs_b+(cs_bb-cs_b)*cs_mix; } },
    crosshatch: function(d,W,H,p,t,ps){ var sp=FM.evalProp(p.spacing,t); if(sp==null)sp=7; sp=Math.round(sp); if(sp<3)sp=3; if(sp>30)sp=30; sp=Math.max(1,Math.round(sp*(ps||1))); /* px pattern period — x ps so a reduced preview plate matches the export, as halftone already does */  var col=hexToRGB(p.color); var ir=col[0],ig=col[1],ib=col[2]; var W4=W*4;
      // The three hatch tiers fired at hardcoded luminances of 0.75/0.5/0.25 with 1px strokes on fixed
      // axes, so how much ink went down was dictated entirely by how the source happened to be exposed
      // — and a 1px stroke is invisible at 1080p, which is the resolution everything here is.
      // DENSITY scales all three tiers together (50 leaves them exactly where they were), WEIGHT is the
      // stroke width, ANGLE turns all three axes together so the hatch keeps its 45-degree relationships.
      var chDen=p.density==null?50:FM.evalProp(p.density,t); if(chDen<0)chDen=0; if(chDen>100)chDen=100;
      var chF=chDen/50, chT1=0.75*chF, chT2=0.5*chF, chT3=0.25*chF;
      var chWt=p.weight==null?1:FM.evalProp(p.weight,t); if(chWt<1)chWt=1; if(chWt>5)chWt=5;
      var chAng=p.angle==null?0:FM.evalProp(p.angle,t);
      var chRot=((chAng%360)+360)%360!==0;
      var chRad=chAng*Math.PI/180, chCos=Math.cos(chRad), chSin=Math.sin(chRad);
      for(var y=0;y<H;y++){ var row=y*W4; var ymod=y%sp;
        for(var x=0;x<W;x++){ var ci=row+x*4; var a=d[ci+3]; if(a===0)continue;
          var r=d[ci],g=d[ci+1],b=d[ci+2]; var l=(0.299*r+0.587*g+0.114*b)/255; var hatch=false;
          var hx=x, hy=y, hym=ymod;
          if(chRot){ hx=x*chCos+y*chSin; hy=-x*chSin+y*chCos; hym=hy%sp; if(hym<0)hym+=sp; }
          if(l<chT1){ var xy=(hx+hy)%sp; if(xy<0)xy+=sp; if(xy<chWt)hatch=true; }
          if(!hatch&&l<chT2){ var xmy=(hx-hy)%sp; if(xmy<0)xmy+=sp; if(xmy<chWt)hatch=true; }
          if(!hatch&&l<chT3){ if(hym<chWt)hatch=true; }
          if(hatch){ d[ci]=ir; d[ci+1]=ig; d[ci+2]=ib; } } } },
    // ---- batch 20: cinematic grades + framing ----
    bleachbypass: function(d,W,H,p,t){ var a=FM.evalProp(p.amount,t); if(a==null)a=0.7; if(a<0)a=0; if(a>1)a=1; function ov(b,o){ return b<128 ? (2*b*o/255) : (255-2*(255-b)*(255-o)/255); }
      // The silver-retention desaturation was welded at 0.6, so the one Amount slider tied colour loss
      // and contrast harshness together — and keeping the bleached CONTRAST while keeping the COLOUR
      // is the entire point of the process. They are two controls now.
      var bbDs=p.desat==null?60:FM.evalProp(p.desat,t); if(bbDs<0)bbDs=0; if(bbDs>100)bbDs=100;
      var bbK=bbDs===60?0.6:bbDs/100;
      var bbCn=p.contrast==null?100:FM.evalProp(p.contrast,t); if(bbCn<0)bbCn=0; if(bbCn>200)bbCn=200;
      var bbC=bbCn===100?1:bbCn/100;
      for(var i=0;i<d.length;i+=4){ if(d[i+3]===0)continue; var r=d[i],g=d[i+1],b=d[i+2]; var l=r*0.299+g*0.587+b*0.114;
        var dr=r+(l-r)*bbK, dg=g+(l-g)*bbK, db=b+(l-b)*bbK;
        var tr=ov(dr,l), tg=ov(dg,l), tb=ov(db,l);
        if(bbC!==1){ tr=dr+(tr-dr)*bbC; tg=dg+(tg-dg)*bbC; tb=db+(tb-db)*bbC; }
        d[i]=r+(tr-r)*a; d[i+1]=g+(tg-g)*a; d[i+2]=b+(tb-b)*a; } },
    tealorange: function(d,W,H,p,t){ var a=FM.evalProp(p.amount,t); if(a==null)a=0.6; if(a<0)a=0; if(a>1)a=1;
      // The split between warm and cool sat permanently at mid-grey, so whether FACES land in the
      // orange half was decided by how the shot happened to be exposed rather than by any choice.
      // PIVOT moves that dividing line; SPREAD is how sharply it crosses over (a small spread pushes
      // almost everything fully warm or fully cool, a large one keeps a wide neutral middle).
      var toPv=p.pivot==null?50:FM.evalProp(p.pivot,t); if(toPv<5)toPv=5; if(toPv>95)toPv=95;
      var toSpP=p.spread==null?100:FM.evalProp(p.spread,t); if(toSpP<10)toSpP=10; if(toSpP>200)toSpP=200;
      var toPiv=toPv===50?0.5:toPv/100, toSp=toSpP===100?1:100/toSpP; for(var i=0;i<d.length;i+=4){ if(d[i+3]===0)continue; var r=d[i],g=d[i+1],b=d[i+2]; var l=(r*0.299+g*0.587+b*0.114)/255; var w=toPiv===0.5&&toSp===1?(l-0.5)*2:(l-toPiv)*2*toSp;
        if(w<-1)w=-1; else if(w>1)w=1;
        var rr=r+w*42*a, gg=g+w*8*a, bb=b-w*42*a; d[i]=rr<0?0:(rr>255?255:rr); d[i+1]=gg<0?0:(gg>255?255:gg); d[i+2]=bb<0?0:(bb>255?255:bb); } },
    crossprocess: (function(){ function cv(v,lift,gain){ var x=v/255; x=x+lift*Math.sin(x*Math.PI); if(x<0)x=0; x=Math.pow(x,gain); return x*255; } return function(d,W,H,p,t){ var a=FM.evalProp(p.amount,t); if(a==null)a=0.6; if(a<0)a=0; if(a>1)a=1;
      // The whole look lived in six hardcoded constants, so Amount could only crossfade between the
      // footage and that ONE fixed C-41 curve. LIFT scales the per-channel S-bend (0 = none, so the
      // crossed colour cast goes away and only the gamma remains); GAIN scales how far each channel's
      // gamma departs from neutral, which is written as 1 + (g-1)*k rather than g*k so that 0 means
      // "no curve at all" instead of "collapse everything to white".
      var cpL=p.lift==null?100:FM.evalProp(p.lift,t); if(cpL<0)cpL=0; if(cpL>300)cpL=300;
      var cpG=p.gain==null?100:FM.evalProp(p.gain,t); if(cpG<0)cpG=0; if(cpG>300)cpG=300;
      var lk=cpL===100?1:cpL/100, gk=cpG===100?1:cpG/100;
      var l1=cpL===100?0.10:0.10*lk, l2=cpL===100?0.06:0.06*lk, l3=cpL===100?-0.12:-0.12*lk;
      var g1=cpG===100?0.90:1+(0.90-1)*gk, g2=cpG===100?0.95:1+(0.95-1)*gk, g3=cpG===100?1.10:1+(1.10-1)*gk;
      /* ONE CURVE PER CHANNEL, NOT ONE PER PIXEL (queue 474). `cv` does a Math.sin AND a Math.pow, and
         it was called three times a pixel — 4.4 MILLION transcendental calls a frame at 1080x1350 to
         produce, at most, 768 distinct answers: it depends only on `v`, which is an integer 0-255 out
         of a Uint8ClampedArray. So each channel gets a 256-entry table built once, exactly the
         memoized-LUT shape gradeLUT already uses. Byte-identical by construction — the same function
         of the same integer — so the test compares with === rather than a tolerance. */
      var LR=new Float64Array(256), LG=new Float64Array(256), LB=new Float64Array(256);
      for(var v=0;v<256;v++){ LR[v]=cv(v,l1,g1); LG[v]=cv(v,l2,g2); LB[v]=cv(v,l3,g3); }
      for(var i=0;i<d.length;i+=4){ if(d[i+3]===0)continue; var r=d[i],g=d[i+1],b=d[i+2]; var nr=LR[r], ng=LG[g], nb=LB[b]; d[i]=r+(nr-r)*a; d[i+1]=g+(ng-g)*a; d[i+2]=b+(nb-b)*a; } }; })(),
    lightleak: function(d,W,H,p,t){ var a=FM.evalProp(p.amount,t); if(a==null)a=0.6; if(a<0)a=0; if(a>1)a=1; var col=hexToRGB(p.color); var cr=col[0],cg=col[1],cb=col[2]; var ph=t*0.15;
      // The leak always entered from the top-right at a fixed size, so it could not be placed to match
      // where the sun actually is in the shot — which is the only thing that makes a light leak read as
      // light rather than as a sticker. The drift stays; only its ANCHOR moves.
      var llX=p.x==null?85:FM.evalProp(p.x,t); if(llX<0)llX=0; if(llX>100)llX=100;
      var llY=p.y==null?12:FM.evalProp(p.y,t); if(llY<0)llY=0; if(llY>100)llY=100;
      var llSz=p.size==null?100:FM.evalProp(p.size,t); if(llSz<10)llSz=10; if(llSz>400)llSz=400;
      var llBx=llX===85?0.85:llX/100, llBy=llY===12?0.12:llY/100;
      var llFall=llSz===100?1.8:1.8*(100/llSz);
      var lx=W*(llBx+0.12*Math.sin(ph)), ly=H*(llBy+0.10*Math.cos(ph*1.3)); var maxR=Math.sqrt(W*W+H*H); for(var y=0;y<H;y++){ var row=y*W*4; for(var x=0;x<W;x++){ var i=row+x*4; if(d[i+3]===0)continue; var dx=x-lx, dy=y-ly; var dist=Math.sqrt(dx*dx+dy*dy)/maxR; var g=1-dist*llFall; if(g<=0)continue; g=g*g*a; if(g<=0.002)continue; d[i]=255-(255-d[i])*(255-cr*g)/255; d[i+1]=255-(255-d[i+1])*(255-cg*g)/255; d[i+2]=255-(255-d[i+2])*(255-cb*g)/255; } } },
    /* Letterbox / Border Frame — the two effects that DRAW a frame instead of grading one. Both take
     * `bb`, the layer's own box in plate pixels, from BOUNDED_FX in drawPixelEffect; the full story
     * of why (and of the erasure it stops) is in the block above fxBounds. Read them together.
     *
     * The `if (d[i+3] < 255) d[i+3] = 255` line STAYS. It is what makes a bar solid over a
     * half-transparent layer and a ring solid over a soft edge — without it Letterbox on a line of
     * text tints only the ink and Border Frame on anything smaller than the frame does literally
     * nothing (measured: 0.0% of its own layer changed at every size below full-frame). It is only
     * safe now because bb confines it: manufactured alpha inside the layer's own box cannot reach
     * the composite underneath. `bb` absent => the whole plate, so the adjustment-layer path at
     * applyPixelFx (which has no layer box, and whose bounds ARE the frame) is unchanged. */
    letterbox: function(d,W,H,p,t,ps,bb){ var s=FM.evalProp(p.size,t); if(s==null)s=14; if(s<0)s=0; if(s>48)s=48;
      var x0=bb?bb.x:0, y0=bb?bb.y:0, x1=bb?bb.x+bb.w:W, y1=bb?bb.y+bb.h:H, bh=y1-y0;
      // metric 0 = % of the LAYER's height (the per-layer reading every other effect uses), 1 = % of
      // the FRAME's height. Absent key => 1, so an instance saved before v6.35 keeps its bar
      // thickness; `legacy: 1` in the schema at :394 says the same thing to the inspector.
      var met=(p.metric==null)?1:Math.round(FM.evalProp(p.metric,t)||0);
      var bar=Math.round((met===1?H:bh)*s/100); if(bar<=0)return;
      var half=Math.floor(bh/2); if(bar>half)bar=half;   // frame-metric bars on a short layer would otherwise exceed it; never engages full-frame (s caps at 48% vs half at 50%)
      for(var y=y0;y<y1;y++){ if(y>=y0+bar && y<y1-bar) continue; var row=y*W*4; for(var x=x0;x<x1;x++){ var i=row+x*4; d[i]=0; d[i+1]=0; d[i+2]=0; if(d[i+3]<255)d[i+3]=255; } } },
    border: function(d,W,H,p,t,ps,bb){ var w=FM.evalProp(p.width,t); if(w==null)w=10; w=Math.round(w*(ps||1)); if(w<1)w=1;
      // `width` does NOT change meaning: it is absolute project px (schema :396) already multiplied
      // by plateScale, and it stays that. Only the rectangle it hugs moved from the frame to the layer.
      var x0=bb?bb.x:0, y0=bb?bb.y:0, x1=bb?bb.x+bb.w:W, y1=bb?bb.y+bb.h:H;
      var mx=Math.floor(Math.min(x1-x0,y1-y0)/2); if(w>mx)w=mx; if(w<1)return;   // a 40x40 layer can't be swallowed by a 60px border
      var col=hexToRGB(p.color); var cr=col[0],cg=col[1],cb=col[2];
      /* The frame was welded flush to the very edge with hard square corners at full opacity, so a
         matte-style INSET frame, a ROUNDED one, and a subtle translucent one were all out of reach.
         Inset pulls the whole rectangle in; radius rounds its corners; opacity lets the picture show
         through. All three at their defaults run the original loop untouched. */
      var bdIn=p.inset==null?0:FM.evalProp(p.inset,t); if(bdIn<0)bdIn=0; if(bdIn>200)bdIn=200;
      var bdRad=p.radius==null?0:FM.evalProp(p.radius,t); if(bdRad<0)bdRad=0; if(bdRad>200)bdRad=200;
      var bdOp=p.opacity==null?100:FM.evalProp(p.opacity,t); if(bdOp<0)bdOp=0; if(bdOp>100)bdOp=100; if(bdOp<=0)return;
      if(bdIn===0&&bdRad===0&&bdOp===100){
        for(var y=y0;y<y1;y++){ var ey=(y<y0+w||y>=y1-w); var row=y*W*4; for(var x=x0;x<x1;x++){ if(ey||x<x0+w||x>=x1-w){ var i=row+x*4; d[i]=cr; d[i+1]=cg; d[i+2]=cb; if(d[i+3]<255)d[i+3]=255; } } }
        return;
      }
      var bi=Math.round(bdIn*(ps||1)); var bx0=x0+bi, by0=y0+bi, bx1=x1-bi, by1=y1-bi;
      if(bx1-bx0<2||by1-by0<2) return;
      var bmx=Math.floor(Math.min(bx1-bx0,by1-by0)/2); var bw=w>bmx?bmx:w; if(bw<1) return;
      var br=Math.round(bdRad*(ps||1)); var brMax=Math.floor(Math.min(bx1-bx0,by1-by0)/2); if(br>brMax)br=brMax;
      var bk=bdOp/100;
      /* Rounded corners come from a distance test against the inner corner circles, which is the same
         idea as the round stroke in round 21 — inside the outer radius and outside the inner one is
         the band, and everything else is left alone. */
      for(var by=by0;by<by1;by++){ var brow=by*W*4;
        for(var bx=bx0;bx<bx1;bx++){
          var inFrame, dxc=0, dyc=0;
          if(br>0){
            if(bx<bx0+br) dxc=bx0+br-bx; else if(bx>=bx1-br) dxc=bx-(bx1-br-1);
            if(by<by0+br) dyc=by0+br-by; else if(by>=by1-br) dyc=by-(by1-br-1);
          }
          if(br>0&&dxc>0&&dyc>0){                       // in a corner quadrant: use the radius
            var dd=Math.sqrt(dxc*dxc+dyc*dyc);
            if(dd>br) continue;                          // outside the rounded corner entirely
            inFrame = dd > br-bw;
          } else {
            inFrame = (by<by0+bw||by>=by1-bw||bx<bx0+bw||bx>=bx1-bw);
          }
          if(!inFrame) continue;
          var bi2=brow+bx*4;
          if(bk>=1){ d[bi2]=cr; d[bi2+1]=cg; d[bi2+2]=cb; if(d[bi2+3]<255)d[bi2+3]=255; }
          else { d[bi2]=d[bi2]+(cr-d[bi2])*bk; d[bi2+1]=d[bi2+1]+(cg-d[bi2+1])*bk; d[bi2+2]=d[bi2+2]+(cb-d[bi2+2])*bk;
                 if(d[bi2+3]<255) d[bi2+3]=d[bi2+3]+(255-d[bi2+3])*bk; }
        } } },
    // ---- batch 26 ([another app] parity fill-ins) ----
    // Soft Glow: wide low-threshold bloom — bright-pass, separable box blur, screen-composite.
    // Same skeleton as lightglow but the pass threshold is 90 (not 153) and the radius scales with
    // frame size, so mid-tones haze softly instead of only hot highlights blooming.
    softglow: function(d,W,H,p,t){ var sgA=FM.evalProp(p.amount,t); if(sgA==null)sgA=0.6; var sgThr=p.threshold==null?35:FM.evalProp(p.threshold,t); var sgThrV=sgThr===35?90:sgThr/100*255; sgA=sgA<0?0:(sgA>1?1:sgA); if(sgA<=0)return; var sgN=W*H, sgB=new Float32Array(sgN), sgT=new Float32Array(sgN), sgi, sg4; for(sgi=0;sgi<sgN;sgi++){ sg4=sgi*4; if(d[sg4+3]===0){sgB[sgi]=0;continue;} var sgL=0.299*d[sg4]+0.587*d[sg4+1]+0.114*d[sg4+2]; sgB[sgi]=sgL>sgThrV?(sgL-sgThrV)*1.55:0; } var sgRad=p.radius==null?100:FM.evalProp(p.radius,t); var sgR=sgRad===100?Math.max(4,Math.round(Math.min(W,H)/40)):Math.max(1,Math.round(Math.min(W,H)/40*(sgRad/100))), sgWin=2*sgR+1, sgx, sgy, sgS, sgRow; for(sgy=0;sgy<H;sgy++){ sgRow=sgy*W; sgS=0; for(sgx=-sgR;sgx<=sgR;sgx++){ var sgc=sgx<0?0:(sgx>=W?W-1:sgx); sgS+=sgB[sgRow+sgc]; } for(sgx=0;sgx<W;sgx++){ sgT[sgRow+sgx]=sgS/sgWin; var sgAX=sgx+sgR+1; sgAX=sgAX>=W?W-1:sgAX; var sgBX=sgx-sgR; sgBX=sgBX<0?0:sgBX; sgS+=sgB[sgRow+sgAX]-sgB[sgRow+sgBX]; } } for(sgx=0;sgx<W;sgx++){ sgS=0; for(sgy=-sgR;sgy<=sgR;sgy++){ var sgcy=sgy<0?0:(sgy>=H?H-1:sgy); sgS+=sgT[sgcy*W+sgx]; } for(sgy=0;sgy<H;sgy++){ sgB[sgy*W+sgx]=sgS/sgWin; var sgAY=sgy+sgR+1; sgAY=sgAY>=H?H-1:sgAY; var sgBY=sgy-sgR; sgBY=sgBY<0?0:sgBY; sgS+=sgT[sgAY*W+sgx]-sgT[sgBY*W+sgx]; } } for(sgi=0;sgi<sgN;sgi++){ sg4=sgi*4; if(d[sg4+3]===0)continue; var sgG=sgB[sgi]*sgA; if(sgG<=0)continue; if(sgG>255)sgG=255; var sgF=(255-sgG)/255; d[sg4]=255-(255-d[sg4])*sgF; d[sg4+1]=255-(255-d[sg4+1])*sgF; d[sg4+2]=255-(255-d[sg4+2])*sgF; } },
    // Replace Color: pixels whose hue sits within the tolerance window of the From colour get their hue
    // shifted to the To colour (sat/val kept), with a soft falloff to the window edge. Near-greys are
    // skipped — they carry no meaningful hue to replace.
    replacecolor: function(d,W,H,p,t){ var rcTol=FM.evalProp(p.tolerance,t); if(rcTol==null)rcTol=0.25; rcTol=Math.max(0.02,Math.min(1,rcTol)); var rcF=hexToRGB(p.color)||[224,49,49], rcT=hexToRGB(p.color2)||[58,160,255]; function rcHue(r,g,b){ var mx=Math.max(r,g,b), mn=Math.min(r,g,b), df=mx-mn; if(df===0)return 0; var h; if(mx===r)h=((g-b)/df)%6; else if(mx===g)h=(b-r)/df+2; else h=(r-g)/df+4; h*=60; return h<0?h+360:h; } var rcFH=rcHue(rcF[0],rcF[1],rcF[2]), rcTH=rcHue(rcT[0],rcT[1],rcT[2]), rcSh=rcTH-rcFH;
      // It only ever rotated HUE: saturation and value were rebuilt from the SOURCE pixel, so the To
      // colour's own character was thrown away and picking pale pink to replace a saturated red gave
      // a saturated pink. That is not replacing a colour. MODE 1 takes the target's saturation too;
      // MODE 2 takes its brightness as well, SCALED by how light or dark this pixel is relative to
      // the From colour — using the target's value flat would erase every fold and shadow in the
      // thing being recoloured. SOFTNESS widens or tightens the hue window the match runs over.
      var rcSoftP=p.softness==null?100:FM.evalProp(p.softness,t); if(rcSoftP<10)rcSoftP=10; if(rcSoftP>300)rcSoftP=300;
      var rcWin=rcSoftP===100?rcTol*120:rcTol*120*(rcSoftP/100);
      var rcMode=p.mode==null?0:(Math.round(FM.evalProp(p.mode,t))|0);
      var rcTmx=Math.max(rcT[0],rcT[1],rcT[2])/255, rcTmn=Math.min(rcT[0],rcT[1],rcT[2])/255;
      var rcTV=rcTmx, rcTS=rcTmx===0?0:(rcTmx-rcTmn)/rcTmx;
      var rcFV=Math.max(rcF[0],rcF[1],rcF[2])/255; if(rcFV<=0)rcFV=1; for(var rci=0;rci<d.length;rci+=4){ if(d[rci+3]===0)continue; var rcR=d[rci], rcG=d[rci+1], rcB=d[rci+2]; var rcMx=Math.max(rcR,rcG,rcB), rcMn=Math.min(rcR,rcG,rcB), rcDf=rcMx-rcMn; if(rcDf<8)continue; var rcH; if(rcMx===rcR)rcH=((rcG-rcB)/rcDf)%6; else if(rcMx===rcG)rcH=(rcB-rcR)/rcDf+2; else rcH=(rcR-rcG)/rcDf+4; rcH*=60; if(rcH<0)rcH+=360; var rcD=Math.abs(rcH-rcFH); if(rcD>180)rcD=360-rcD; if(rcD>rcWin)continue; var rcW2=1-rcD/rcWin; var rcNH=(rcH+rcSh)%360; if(rcNH<0)rcNH+=360; var rcV=rcMx/255, rcS=rcMx===0?0:rcDf/rcMx; if(rcMode>0){ rcS=rcTS; if(rcMode>1){ rcV=rcTV*(rcV/rcFV); if(rcV>1)rcV=1; } } var rcC=rcV*rcS, rcX=rcC*(1-Math.abs((rcNH/60)%2-1)), rcM=rcV-rcC, rcNr, rcNg, rcNb; if(rcNH<60){rcNr=rcC;rcNg=rcX;rcNb=0;} else if(rcNH<120){rcNr=rcX;rcNg=rcC;rcNb=0;} else if(rcNH<180){rcNr=0;rcNg=rcC;rcNb=rcX;} else if(rcNH<240){rcNr=0;rcNg=rcX;rcNb=rcC;} else if(rcNH<300){rcNr=rcX;rcNg=0;rcNb=rcC;} else {rcNr=rcC;rcNg=0;rcNb=rcX;} rcNr=(rcNr+rcM)*255; rcNg=(rcNg+rcM)*255; rcNb=(rcNb+rcM)*255; d[rci]=rcR+(rcNr-rcR)*rcW2; d[rci+1]=rcG+(rcNg-rcG)*rcW2; d[rci+2]=rcB+(rcNb-rcB)*rcW2; } },
    // Spot Color: keep the chosen hue, desaturate everything else (sin-city look). Soft quadratic edge
    // inside the tolerance window so the kept colour doesn't cut out harshly.
    spotcolor: function(d,W,H,p,t){
      /* Everything outside the kept hue snapped to 100% grey with no partial option, and the kept
         colour was never boosted — so the one hard sin-city look was all it could do. DESAT makes the
         surround a partial desaturate; BOOST lifts the kept hue so it actually pops rather than merely
         surviving; INVERT greys the chosen colour instead, which is the other half people want. */
      var scDesat=p.desat==null?100:FM.evalProp(p.desat,t); if(scDesat<0)scDesat=0; if(scDesat>100)scDesat=100; scDesat=scDesat===100?1:scDesat/100;
      var scBoost=p.boost==null?100:FM.evalProp(p.boost,t); if(scBoost<0)scBoost=0; if(scBoost>300)scBoost=300; scBoost=scBoost===100?1:scBoost/100;
      var scInv=(p.invert==null?0:(Math.round(FM.evalProp(p.invert,t))|0))===1;
      var scTol=FM.evalProp(p.tolerance,t); if(scTol==null)scTol=0.2; scTol=Math.max(0.02,Math.min(1,scTol)); var scK=hexToRGB(p.color)||[224,49,49]; var scKmx=Math.max(scK[0],scK[1],scK[2]), scKmn=Math.min(scK[0],scK[1],scK[2]), scKdf=scKmx-scKmn, scKH=0; if(scKdf>0){ if(scKmx===scK[0])scKH=((scK[1]-scK[2])/scKdf)%6; else if(scKmx===scK[1])scKH=(scK[2]-scK[0])/scKdf+2; else scKH=(scK[0]-scK[1])/scKdf+4; scKH*=60; if(scKH<0)scKH+=360; } var scWin=scTol*120; for(var sci=0;sci<d.length;sci+=4){ if(d[sci+3]===0)continue; var scR=d[sci], scG=d[sci+1], scB=d[sci+2]; var scMx=Math.max(scR,scG,scB), scMn=Math.min(scR,scG,scB), scDf=scMx-scMn; var scKeep=0; if(scDf>=8){ var scH; if(scMx===scR)scH=((scG-scB)/scDf)%6; else if(scMx===scG)scH=(scB-scR)/scDf+2; else scH=(scR-scG)/scDf+4; scH*=60; if(scH<0)scH+=360; var scD=Math.abs(scH-scKH); if(scD>180)scD=360-scD; if(scD<=scWin){ var scQ=scD/scWin; scKeep=1-scQ*scQ; } } var scL=0.299*scR+0.587*scG+0.114*scB;
        if(scInv) scKeep=1-scKeep;                       // Remove: grey the CHOSEN hue, keep the rest
        var scDs=(1-scKeep)*scDesat;
        var scNr=scR+(scL-scR)*scDs, scNg=scG+(scL-scG)*scDs, scNb=scB+(scL-scB)*scDs;
        if(scBoost!==1 && scKeep>0){                     // lift the kept colour away from its own grey
          var scBk=1+(scBoost-1)*scKeep;
          scNr=scL+(scNr-scL)*scBk; scNg=scL+(scNg-scL)*scBk; scNb=scL+(scNb-scL)*scBk;
          if(scNr<0)scNr=0; else if(scNr>255)scNr=255;
          if(scNg<0)scNg=0; else if(scNg>255)scNg=255;
          if(scNb<0)scNb=0; else if(scNb>255)scNb=255; }
        d[sci]=scNr; d[sci+1]=scNg; d[sci+2]=scNb; } },
    // Four-Color Gradient: bilinear blend of the four corner colours across the frame, mixed over the
    // layer's opaque pixels by amount (transparent px untouched, same contract as gradientoverlay).
    fourcolor: function(d,W,H,p,t){
      /* It lerped the frame straight toward the gradient, so at any usable amount it PAINTED OVER the
         footage — and a four-colour gradient is for washing colour across an image, not replacing it.
         BLEND composites the gradient against the picture instead. SPREAD pushes the corner colours
         further apart or pulls them toward the middle. */
      var fcBl=p.blend==null?0:(Math.round(FM.evalProp(p.blend,t))|0);
      var fcSp=p.spread==null?100:FM.evalProp(p.spread,t); if(fcSp<20)fcSp=20; if(fcSp>300)fcSp=300;
      var fcK=fcSp===100?1:fcSp/100;
      var fcA=FM.evalProp(p.amount,t); if(fcA==null)fcA=0.85; fcA=fcA<0?0:(fcA>1?1:fcA); if(fcA<=0)return; var fc1=hexToRGB(p.color)||[255,61,127], fc2=hexToRGB(p.color2)||[255,184,108], fc3=hexToRGB(p.color3)||[41,217,187], fc4=hexToRGB(p.color4)||[61,123,255]; var fcIW=1/(W-1||1), fcIH=1/(H-1||1); for(var fcy=0;fcy<H;fcy++){ var fcv=fcy*fcIH; if(fcK!==1){ fcv=0.5+(fcv-0.5)*fcK; if(fcv<0)fcv=0; else if(fcv>1)fcv=1; } var fcRow=fcy*W; var fcL0=fc1[0]*(1-fcv)+fc3[0]*fcv, fcL1=fc1[1]*(1-fcv)+fc3[1]*fcv, fcL2=fc1[2]*(1-fcv)+fc3[2]*fcv; var fcR0=fc2[0]*(1-fcv)+fc4[0]*fcv, fcR1=fc2[1]*(1-fcv)+fc4[1]*fcv, fcR2=fc2[2]*(1-fcv)+fc4[2]*fcv; for(var fcx=0;fcx<W;fcx++){ var fci=(fcRow+fcx)*4; if(d[fci+3]===0)continue; var fcu=fcx*fcIW; if(fcK!==1){ fcu=0.5+(fcu-0.5)*fcK; if(fcu<0)fcu=0; else if(fcu>1)fcu=1; } var fcr=fcL0+(fcR0-fcL0)*fcu, fcg=fcL1+(fcR1-fcL1)*fcu, fcb=fcL2+(fcR2-fcL2)*fcu;
        if(fcBl){ var br=d[fci], bg=d[fci+1], bb=d[fci+2];
          if(fcBl===1){ fcr=255-(255-br)*(255-fcr)/255; fcg=255-(255-bg)*(255-fcg)/255; fcb=255-(255-bb)*(255-fcb)/255; }
          else if(fcBl===2){ fcr=br*fcr/255; fcg=bg*fcg/255; fcb=bb*fcb/255; }
          else if(fcBl===3){ fcr=br<128?(2*br*fcr/255):(255-2*(255-br)*(255-fcr)/255);
                             fcg=bg<128?(2*bg*fcg/255):(255-2*(255-bg)*(255-fcg)/255);
                             fcb=bb<128?(2*bb*fcb/255):(255-2*(255-bb)*(255-fcb)/255); }
          else { var sl=function(b,o){ b/=255; o/=255; return 255*(o<=0.5 ? b-(1-2*o)*b*(1-b) : b+(2*o-1)*((b<=0.25?((16*b-12)*b+4)*b:Math.sqrt(b))-b)); };
                 fcr=sl(br,fcr); fcg=sl(bg,fcg); fcb=sl(bb,fcb); } }
        d[fci]=d[fci]+(fcr-d[fci])*fcA; d[fci+1]=d[fci+1]+(fcg-d[fci+1])*fcA; d[fci+2]=d[fci+2]+(fcb-d[fci+2])*fcA; } } },
    // Spectral Map: luminance → spectrum sweep (violet 260° for shadows through to red 0° for
    // highlights), full saturation, value lifted so shadows stay readable. False-colour look.
    spectralmap: function(d,W,H,p,t){ var smA=FM.evalProp(p.amount,t); if(smA==null)smA=1; smA=smA<0?0:(smA>1?1:smA); if(smA<=0)return; var smSpan=p.span==null?260:FM.evalProp(p.span,t); var smOff=p.offset==null?0:FM.evalProp(p.offset,t); var smSatP=p.saturation==null?100:FM.evalProp(p.saturation,t); var smSat=smSatP===100?1:smSatP/100; for(var smi=0;smi<d.length;smi+=4){ if(d[smi+3]===0)continue; var smL=(0.299*d[smi]+0.587*d[smi+1]+0.114*d[smi+2])/255; var smH=(1-smL)*smSpan; if(smOff!==0){smH=(smH+smOff)%360; if(smH<0)smH+=360;} var smV=0.25+0.75*smL, smC=smSat===1?smV:smV*smSat, smX=smC*(1-Math.abs((smH/60)%2-1)), smR, smG, smB; if(smH<60){smR=smC;smG=smX;smB=0;} else if(smH<120){smR=smX;smG=smC;smB=0;} else if(smH<180){smR=0;smG=smC;smB=smX;} else if(smH<240){smR=0;smG=smX;smB=smC;} else if(smH<300){smR=smX;smG=0;smB=smC;} else {smR=smC;smG=0;smB=smX;} if(smSat!==1){var smM=smV-smC; smR+=smM; smG+=smM; smB+=smM;} smR*=255; smG*=255; smB*=255; d[smi]=d[smi]+(smR-d[smi])*smA; d[smi+1]=d[smi+1]+(smG-d[smi+1])*smA; d[smi+2]=d[smi+2]+(smB-d[smi+2])*smA; } },
    // Radial Shadow: point-light shadow — each transparent pixel marches a few taps back toward the
    // light; if opaque content sits between it and the light, it's in shadow. Strength fades with tap
    // distance so the shadow softens as it throws further. Paints only transparent px (like longshadow).
    radialshadow: function(d,W,H,p,t){ var rsR=FM.evalProp(p.reach,t); if(rsR==null)rsR=40; rsR=Math.max(0,Math.min(100,rsR)); if(rsR<=0)return; var rsX=FM.evalProp(p.x,t); if(rsX==null)rsX=50; var rsY=FM.evalProp(p.y,t); if(rsY==null)rsY=35; var rsLx=W*rsX/100, rsLy=H*rsY/100, rsC=hexToRGB(p.color)||[0,0,0]; var rsS=fxSrc(d), rsTaps=10, rsK=rsR/100*0.9; for(var rsy=0;rsy<H;rsy++){ var rsRow=rsy*W; for(var rsx=0;rsx<W;rsx++){ var rsi=(rsRow+rsx)*4; if(rsS[rsi+3]>0)continue; var rsDx=rsx-rsLx, rsDy=rsy-rsLy, rsHit=0; for(var rsn=1;rsn<=rsTaps;rsn++){ var rsF=1/(1+rsK*rsn/rsTaps); var rsSx=Math.round(rsLx+rsDx*rsF), rsSy=Math.round(rsLy+rsDy*rsF); if(rsSx<0||rsSx>=W||rsSy<0||rsSy>=H)continue; var rsA=rsS[(rsSy*W+rsSx)*4+3]; if(rsA>0){ rsHit=rsA*(1-(rsn-1)/rsTaps); break; } } if(rsHit>0){ d[rsi]=rsC[0]; d[rsi+1]=rsC[1]; d[rsi+2]=rsC[2]; d[rsi+3]=Math.min(200,rsHit); } } } },
    // Voronoi Cells: stained-glass mosaic — jittered-grid seeds (hash-based, deterministic so preview
    // and export match), each pixel takes its nearest seed's colour; near-equidistant borders darken by
    // Edge. O(9) neighbour checks per pixel, no seed list scan.
    voronoi: function(d,W,H,p,t){ var vcN=Math.round(FM.evalProp(p.cells,t)||16); if(vcN<4)vcN=4; if(vcN>48)vcN=48; var vcE=FM.evalProp(p.edge,t); if(vcE==null)vcE=0.35; vcE=vcE<0?0:(vcE>1?1:vcE); var vcG=Math.max(6,W/vcN), vcS=fxSrc(d); function vcH(ix,iy,k){ var n=Math.sin(ix*127.1+iy*311.7+k*74.7)*43758.5453; return n-Math.floor(n); }
      /* MOTION (queue 350). Ezra: "Voronoi cells needs the ability to make them move, and I want it to
         actually move in a cool way and not just a drag it up and down, like they're alive."
         "Not just a drag it up and down" rules out the cheap answer — scrolling the whole field, which
         is what one Speed slider usually produces. So the drift is per SEED, not per field: each cell
         gets its own phase out of two more hash channels and orbits its resting place. The two axes run
         at 1 and 0.73 of the same clock, a deliberately non-integer ratio, so they never re-sync and the
         motion has no visible loop and no direction you could point at.
         Radius is capped at 0.34 of a grid cell so a seed cannot wander far enough to be missed by the
         3x3 neighbour search below — a seed that escapes its neighbourhood does not make a nicer
         pattern, it makes a wrong one.
         MOTION 0 IS TODAY EXACTLY, byte for byte: the offset term is skipped entirely rather than
         multiplied by zero, and an effect saved before this release has no `motion` param at all, so it
         reads 0 and renders as it always did. That is the EFFECTS-PLAN rule and it is a suite test.
         THE SEEDS ARE PRECOMPUTED, and that is the cost answer rather than a hope. The old code hashed
         both offsets INSIDE the pixel loop — 9 neighbours x 2 hashes x every pixel, and each hash is a
         Math.sin. Adding two more hashes and two trig calls there would have been 4x that. Building the
         grid once per frame (at most ~4k cells) removes the per-pixel hashing altogether, so this runs
         FEWER transcendentals than the static version it replaces. */
      var vcM=FM.evalProp(p.motion,t); if(vcM==null||isNaN(vcM))vcM=0; vcM=vcM<0?0:(vcM>1?1:vcM);
      var vcSp=FM.evalProp(p.speed,t); if(vcSp==null||isNaN(vcSp))vcSp=0.5; vcSp=vcSp<0?0:(vcSp>2?2:vcSp);
      var vcR=vcM*0.34, vcW=(t<0?0:t)*vcSp*6.2831853, vcTAU=6.2831853;
      var vcGX=Math.ceil(W/vcG)+2, vcGY=Math.ceil(H/vcG)+2;
      var vcPX=new Float64Array(vcGX*vcGY), vcPY=new Float64Array(vcGX*vcGY);
      for(var vcgy=0;vcgy<vcGY;vcgy++)for(var vcgx=0;vcgx<vcGX;vcgx++){
        var vcCx=vcgx-1, vcCy=vcgy-1, vcIdx=vcgy*vcGX+vcgx;
        var vcOx=vcH(vcCx,vcCy,1), vcOy=vcH(vcCx,vcCy,2);
        if(vcR){ vcOx+=vcR*Math.cos(vcW+vcH(vcCx,vcCy,3)*vcTAU); vcOy+=vcR*Math.sin(vcW*0.73+vcH(vcCx,vcCy,4)*vcTAU); }
        vcPX[vcIdx]=(vcCx+vcOx)*vcG; vcPY[vcIdx]=(vcCy+vcOy)*vcG;
      } for(var vcy=0;vcy<H;vcy++){ var vcRow=vcy*W; for(var vcx=0;vcx<W;vcx++){ var vci=(vcRow+vcx)*4; if(vcS[vci+3]===0)continue; var vcx0=Math.floor(vcx/vcG), vcy0=Math.floor(vcy/vcG), vcD1=1e18, vcD2=1e18, vcSx=vcx, vcSy=vcy; for(var vcoy=-1;vcoy<=1;vcoy++)for(var vcox=-1;vcox<=1;vcox++){ var vccx=vcx0+vcox, vccy=vcy0+vcoy; var vcJ=(vccy+1)*vcGX+(vccx+1), vcpx=vcPX[vcJ], vcpy=vcPY[vcJ]; var vcdd=(vcx-vcpx)*(vcx-vcpx)+(vcy-vcpy)*(vcy-vcpy); if(vcdd<vcD1){ vcD2=vcD1; vcD1=vcdd; vcSx=vcpx; vcSy=vcpy; } else if(vcdd<vcD2){ vcD2=vcdd; } } var vcSix=Math.max(0,Math.min(W-1,Math.round(vcSx))), vcSiy=Math.max(0,Math.min(H-1,Math.round(vcSy))); var vcSi=(vcSiy*W+vcSix)*4; if(vcS[vcSi+3]>0){ d[vci]=vcS[vcSi]; d[vci+1]=vcS[vcSi+1]; d[vci+2]=vcS[vcSi+2]; } var vcEw=Math.sqrt(vcD2)-Math.sqrt(vcD1); if(vcE>0 && vcEw<vcG*0.08){ var vcF=1-vcE*(1-vcEw/(vcG*0.08)); d[vci]*=vcF; d[vci+1]*=vcF; d[vci+2]*=vcF; } } } },
    // ---- batch 27: Remove Object — content-aware fill of a rectangular region (watermark/subtitle
    // removal). Patch = ffmpeg-delogo: each region pixel is the 1/distance-weighted mix of the four
    // border samples just OUTSIDE the rect — all four channels incl. alpha, so on a transparent plate
    // it genuinely erases (on opaque video the alpha mix is a no-op). Blur/Mosaic obscure instead.
    // Feather smoothstep-ramps the edge so the patch doesn't cut hard. Deterministic (no random/time)
    // so preview and export render identically.
    touchup: function(d,W,H,p,t){
      var toX=p.x==null?30:FM.evalProp(p.x,t), toY=p.y==null?40:FM.evalProp(p.y,t);
      var toW=p.w==null?40:FM.evalProp(p.w,t), toHt=p.h==null?15:FM.evalProp(p.h,t);
      var rx=Math.round(toX/100*W), ry=Math.round(toY/100*H), rw=Math.round(toW/100*W), rh=Math.round(toHt/100*H);
      if(rx<0){rw+=rx;rx=0;} if(ry<0){rh+=ry;ry=0;} if(rx+rw>W)rw=W-rx; if(ry+rh>H)rh=H-ry;
      if(rw<2||rh<2)return;
      var x1=rx+rw, y1=ry+rh, toM=Math.round(FM.evalProp(p.mode,t)||0);
      var toF=Math.round(p.feather==null?12:FM.evalProp(p.feather,t)); if(toF<0)toF=0;
      var toS=fxSrc(d), tox, toy, toi, toc, tok;
      // feather weight: 1 = fully patched; smoothstep of distance-to-nearest-region-edge / feather
      function toK(px,py){ if(toF<=0)return 1; var de=Math.min(px-rx+1,x1-px,py-ry+1,y1-py); if(de>=toF)return 1; var u=de/toF; return u*u*(3-2*u); }
      if(toM===0){ // Patch (delogo border interpolation)
        var toLx=rx>0?rx-1:0, toRx=x1<W?x1:W-1, toTr=(ry>0?ry-1:0)*W, toBr=(y1<H?y1:H-1)*W;
        for(toy=ry;toy<y1;toy++){
          var toRow=toy*W, toLi=(toRow+toLx)*4, toRi=(toRow+toRx)*4, wt=1/(toy-ry+1), wb=1/(y1-toy);
          for(tox=rx;tox<x1;tox++){
            toi=(toRow+tox)*4; tok=toK(tox,toy);
            var wl=1/(tox-rx+1), wr=1/(x1-tox), toTi=(toTr+tox)*4, toBi=(toBr+tox)*4, ws=wl+wr+wt+wb;
            for(toc=0;toc<4;toc++){ var tv=(toS[toLi+toc]*wl+toS[toRi+toc]*wr+toS[toTi+toc]*wt+toS[toBi+toc]*wb)/ws;
              d[toi+toc]=tok>=1?tv:d[toi+toc]+(tv-d[toi+toc])*tok; }
          }
        }
      } else if(toM===1){ // Blur: separable box blur of the region's own content, clamped to the region
        var toR=Math.max(6,Math.round(Math.min(rw,rh)/8)), toWin=2*toR+1, toN=rw*rh;
        var toA=new Float32Array(toN*4), toB=new Float32Array(toN*4), s0, s1, s2, s3, ci, oi;
        for(toy=0;toy<rh;toy++){ var sR=((ry+toy)*W+rx)*4, dR=toy*rw*4; for(tox=0;tox<rw*4;tox++) toA[dR+tox]=toS[sR+tox]; }
        for(toy=0;toy<rh;toy++){ // horizontal pass → toB
          var rB=toy*rw; s0=s1=s2=s3=0;
          for(tox=-toR;tox<=toR;tox++){ var cx=tox<0?0:(tox>=rw?rw-1:tox); ci=(rB+cx)*4; s0+=toA[ci]; s1+=toA[ci+1]; s2+=toA[ci+2]; s3+=toA[ci+3]; }
          for(tox=0;tox<rw;tox++){ oi=(rB+tox)*4; toB[oi]=s0/toWin; toB[oi+1]=s1/toWin; toB[oi+2]=s2/toWin; toB[oi+3]=s3/toWin;
            var ax=tox+toR+1; ax=ax>=rw?rw-1:ax; var bx=tox-toR; bx=bx<0?0:bx; var ai=(rB+ax)*4, bi=(rB+bx)*4;
            s0+=toA[ai]-toA[bi]; s1+=toA[ai+1]-toA[bi+1]; s2+=toA[ai+2]-toA[bi+2]; s3+=toA[ai+3]-toA[bi+3]; }
        }
        for(tox=0;tox<rw;tox++){ // vertical pass → toA
          s0=s1=s2=s3=0;
          for(toy=-toR;toy<=toR;toy++){ var cy=toy<0?0:(toy>=rh?rh-1:toy); ci=(cy*rw+tox)*4; s0+=toB[ci]; s1+=toB[ci+1]; s2+=toB[ci+2]; s3+=toB[ci+3]; }
          for(toy=0;toy<rh;toy++){ oi=(toy*rw+tox)*4; toA[oi]=s0/toWin; toA[oi+1]=s1/toWin; toA[oi+2]=s2/toWin; toA[oi+3]=s3/toWin;
            var ay=toy+toR+1; ay=ay>=rh?rh-1:ay; var by=toy-toR; by=by<0?0:by; var aj=(ay*rw+tox)*4, bj=(by*rw+tox)*4;
            s0+=toB[aj]-toB[bj]; s1+=toB[aj+1]-toB[bj+1]; s2+=toB[aj+2]-toB[bj+2]; s3+=toB[aj+3]-toB[bj+3]; }
        }
        for(toy=0;toy<rh;toy++){ for(tox=0;tox<rw;tox++){ toi=((ry+toy)*W+rx+tox)*4; var ri=(toy*rw+tox)*4; tok=toK(rx+tox,ry+toy);
          for(toc=0;toc<4;toc++) d[toi+toc]=tok>=1?toA[ri+toc]:d[toi+toc]+(toA[ri+toc]-d[toi+toc])*tok; } }
      } else { // Mosaic: each block = the average of its own pixels
        var toBk=Math.max(6,Math.round(Math.min(rw,rh)/8));
        for(var by0=ry;by0<y1;by0+=toBk){ var bh=Math.min(toBk,y1-by0);
          for(var bx0=rx;bx0<x1;bx0+=toBk){ var bw=Math.min(toBk,x1-bx0), a0=0, a1=0, a2=0, a3=0, cnt=bw*bh;
            for(toy=by0;toy<by0+bh;toy++){ var mr=toy*W; for(tox=bx0;tox<bx0+bw;tox++){ toi=(mr+tox)*4; a0+=toS[toi]; a1+=toS[toi+1]; a2+=toS[toi+2]; a3+=toS[toi+3]; } }
            a0/=cnt; a1/=cnt; a2/=cnt; a3/=cnt;
            for(toy=by0;toy<by0+bh;toy++){ var mw=toy*W; for(tox=bx0;tox<bx0+bw;tox++){ toi=(mw+tox)*4; tok=toK(tox,toy);
              if(tok>=1){ d[toi]=a0; d[toi+1]=a1; d[toi+2]=a2; d[toi+3]=a3; }
              else { d[toi]+=(a0-d[toi])*tok; d[toi+1]+=(a1-d[toi+1])*tok; d[toi+2]+=(a2-d[toi+2])*tok; d[toi+3]+=(a3-d[toi+3])*tok; } } }
          } }
      }
    },
    // Vignette (non-media layers): comp-space radial darkening of the layer's own pixels. Media layers
    // never reach this — they keep their inline clip-bounds vignette in the media draw branch; this fn
    // exists so text/shape/path/group layers stop silently ignoring the effect. (#backlog: vignette no-op)
    vignette: function(d,W,H,p,t){ var vgA=FM.evalProp(p.amount,t); if(vgA==null)vgA=0.6; vgA=vgA<0?0:(vgA>1?1:vgA); if(vgA<=0)return; var vgCx=W/2, vgCy=H/2, vgMr=Math.hypot(vgCx,vgCy); var vgSz=p.size==null?35:FM.evalProp(p.size,t); var vgIn=vgSz===35?0.35:Math.max(0,Math.min(0.98,vgSz/100)), vgSpan=vgIn===0.35?0.65:(1-vgIn); for(var vgy=0;vgy<H;vgy++){ var vgRow=vgy*W, vgDy=vgy-vgCy; for(var vgx=0;vgx<W;vgx++){ var vgi=(vgRow+vgx)*4; if(d[vgi+3]===0)continue; var vgR=Math.hypot(vgx-vgCx,vgDy)/vgMr, vgQ=(vgR-vgIn)/vgSpan; if(vgQ<=0)continue; var vgF=1-vgA*Math.pow(vgQ,1.6); if(vgF<0)vgF=0; d[vgi]*=vgF; d[vgi+1]*=vgF; d[vgi+2]*=vgF; } } },
    // ---- batch 28 ([another app] parity fill-ins) ----
    // Palette Map: quantize every pixel to the nearest of a small evenly-spaced palette (posterize in
    // 3D RGB space → banded, screen-print look). Count = palette steps per axis; Amount blends toward it.
    palettemap: function(d,W,H,p,t){ var pm_c=FM.evalProp(p.count,t); if(pm_c==null)pm_c=4; pm_c=Math.round(pm_c); if(pm_c<2)pm_c=2; if(pm_c>8)pm_c=8; var pm_amt=FM.evalProp(p.amount,t); if(pm_amt==null)pm_amt=1; if(pm_amt<0)pm_amt=0; if(pm_amt>1)pm_amt=1; if(pm_amt<=0)return; var pm_step=255/(pm_c-1); for(var pm_i=0;pm_i<d.length;pm_i+=4){ if(d[pm_i+3]===0)continue; var pm_nr=Math.round(d[pm_i]/pm_step)*pm_step, pm_ng=Math.round(d[pm_i+1]/pm_step)*pm_step, pm_nb=Math.round(d[pm_i+2]/pm_step)*pm_step; d[pm_i]+=(pm_nr-d[pm_i])*pm_amt; d[pm_i+1]+=(pm_ng-d[pm_i+1])*pm_amt; d[pm_i+2]+=(pm_nb-d[pm_i+2])*pm_amt; } },
    // Lightning: procedural bolts — a few jagged vertical paths (deterministic sine-hash jitter, phase
    // driven by t so they flicker), each drawn as an additive glow that fades with distance. Screen-
    // composited over the content in the bolt colour. Count/Intensity params; no random (export-safe).
    /* LIGHTNING, REWORKED (queue 320). Ezra: *"The lightning effect looks pretty bad, give it a work
     * over"*. What was there: fourteen straight segments per bolt, displaced by two sine waves, drawn
     * at ONE width with a single narrow falloff. Three things follow from that and all three are why it
     * read as a zigzag line rather than as lightning —
     *   · a sine is smooth, so the "jaggedness" repeated and undulated instead of breaking;
     *   · one width from top to bottom, so nothing tapered and nothing died out;
     *   · one narrow falloff, so there was no bright core inside a wider glow — the thing that makes a
     *     bolt look like it is emitting light rather than being a stroke someone drew.
     * Now: a random-walk channel (hashed, so a given frame is identical every time it renders — this
     * runs in the exporter too and Math.random would make an export flicker differently from the
     * preview), forks that leave the channel, get thinner and stop, a taper along every path, and TWO
     * passes — a wide dim halo, then a narrow near-white core over it.
     * The params are untouched on purpose: Bolts, Intensity and Colour still mean what they meant, so
     * an existing project keeps its settings and just looks better. */
    lightning: function (d, W, H, p, t) {
      let n = FM.evalProp(p.count, t); if (n == null) n = 3;
      n = Math.max(1, Math.min(8, Math.round(n)));
      let intensity = FM.evalProp(p.intensity, t); if (intensity == null) intensity = 0.8;
      intensity = Math.max(0, Math.min(1, intensity));
      if (intensity <= 0) return;
      /* `v == null` FIRST, before evalProp — which is the idiom the rest of this file uses (`p.lift==null
         ? 26 : …`) and it is not decoration: evalProp on an absent param yields 0, not null, so reading
         the default through it turned thickness, jaggedness, branches and flicker all to zero the moment
         the effect was rendered by anything that predates these controls. The queue-320 test calls this
         renderer directly with no params and caught it immediately — 121 lit pixels instead of thousands. */
      const _num = (v, d0) => { if (v == null) return d0; const q = FM.evalProp(v, t); return (q == null || !isFinite(q)) ? d0 : q; };
      const thick = Math.max(0.2, Math.min(4, _num(p.thickness, 1)));
      const jag = Math.max(0, Math.min(3, _num(p.jitter, 1)));
      const forkN = Math.max(0, Math.min(8, Math.round(_num(p.forks, 3))));
      const flick = Math.max(0, Math.min(24, Math.round(_num(p.flicker, 8))));
      const seed0 = Math.round(_num(p.seed, 0)) | 0;
      const col = hexToRGB(p.color) || [150, 200, 255];
      // The core is the layer's colour pushed most of the way to white. A real bolt's channel is
      // blown out; the tint lives in the glow around it, which is what this keeps.
      const core = [col[0] + (255 - col[0]) * 0.8, col[1] + (255 - col[1]) * 0.8, col[2] + (255 - col[2]) * 0.8];
      const phase = flick > 0 ? Math.floor(t * flick) : 0;   // quantised so a frame's bolt holds still

      /* Hashed, not random. Same integer mix the noise effect uses. */
      const rnd = (a, b) => {
        let h = (a * 374761393 + b * 668265263) | 0;
        h = (h ^ (h >> 13)) * 1274126177; h = (h ^ (h >> 16));
        return ((h >>> 0) % 100000) / 100000;
      };

      /* ONLY ON TOP OF THE LAYER (queue 403 clause 1). Ezra: "it should only go on top of the layers it's
         used on and not cover the canvas by default." It ran from y=0 to y=H across the whole plate and,
         worse, `stamp` ADDED alpha where the layer had none — so a bolt lit up empty frame and the effect
         read as covering the canvas rather than striking the thing it was applied to.
         Two changes, and both are needed: the bolts are placed inside the layer's own alpha box, and every
         pixel is scaled by the alpha ALREADY THERE, so nothing is painted outside the layer's coverage.
         Scaling by the existing alpha (rather than merely clipping to the box) is what makes it strike the
         SHAPE — a bolt across a circle stops at the circle, not at its bounding square. */
      const bb = alphaBBox(d, W, H);
      const BX = bb.w > 2 ? bb.x : 0, BY = bb.h > 2 ? bb.y : 0;
      const BW = bb.w > 2 ? bb.w : W, BH = bb.h > 2 ? bb.h : H;
      const unit = Math.max(1, Math.min(BW, BH));
      const stamp = (cx, cy, rad, amp, rgb) => {
        if (rad < 0.4 || amp <= 0.004) return;
        const r = Math.ceil(rad);
        const x0 = Math.max(0, (cx - r) | 0), x1 = Math.min(W - 1, Math.ceil(cx + r));
        const y0 = Math.max(0, (cy - r) | 0), y1 = Math.min(H - 1, Math.ceil(cy + r));
        const inv = 1 / (rad * rad);
        for (let y = y0; y <= y1; y++) {
          const dy = y - cy;
          for (let x = x0; x <= x1; x++) {
            const dx = x - cx;
            const q = (dx * dx + dy * dy) * inv;
            if (q > 1) continue;
            let g = (1 - q) * (1 - q) * amp;       // smooth to zero at the rim, no hard disc edge
            if (g <= 0.004) continue;
            const i = (y * W + x) * 4;
            const a0 = d[i + 3];
            if (!a0) continue;                     // outside the layer: not ours to light (queue 403)
            g *= a0 / 255;                         // …and fade with the layer's own edge, so it strikes the SHAPE
            d[i]     = 255 - (255 - d[i])     * (1 - rgb[0] / 255 * g);
            d[i + 1] = 255 - (255 - d[i + 1]) * (1 - rgb[1] / 255 * g);
            d[i + 2] = 255 - (255 - d[i + 2]) * (1 - rgb[2] / 255 * g);
          }
        }
      };

      // Walk a path, stamping along it. `taper` fades width and brightness toward the far end, which
      // is what makes a fork read as dying out rather than as being cut off.
      const draw = (pts, wScale, aScale) => {
        for (let s = 1; s < pts.length; s++) {
          const a = pts[s - 1], b = pts[s];
          const seg = Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]));
          const steps = Math.max(1, Math.ceil(seg / 1.4));
          for (let k = 0; k <= steps; k++) {
            const f = (s - 1 + k / steps) / (pts.length - 1);
            const taper = 1 - f * 0.75;
            const x = a[0] + (b[0] - a[0]) * (k / steps);
            const y = a[1] + (b[1] - a[1]) * (k / steps);
            stamp(x, y, unit * 0.016 * wScale * thick * taper, 0.16 * intensity * aScale * taper, col);
            stamp(x, y, unit * 0.0035 * wScale * thick * taper + 0.6, 0.95 * intensity * aScale * taper, core);
          }
        }
      };

      for (let b = 0; b < n; b++) {
        const seed = (b * 131 + phase * 977 + seed0 * 7919) | 0;
        const startX = BX + (0.12 + 0.76 * rnd(seed, 1)) * BW;
        const lean = (rnd(seed, 2) - 0.5) * BW * 0.4;
        const SEGS = 20;
        const main = [];
        for (let s = 0; s <= SEGS; s++) {
          const f = s / SEGS;
          main.push([startX + lean * f + (rnd(seed, 10 + s) - 0.5) * BW * 0.1 * jag, BY + BH * f]);
        }
        draw(main, 1, 1);

        /* FORKS. Two to four per bolt, leaving the channel partway down, running shorter and at a
           steeper angle, and drawn at under half the width — the taper in `draw` finishes them off. */
        const forks = forkN;
        for (let k = 0; k < forks; k++) {
          const at = 2 + ((rnd(seed, 40 + k) * (SEGS - 5)) | 0);
          const dir = rnd(seed, 60 + k) < 0.5 ? -1 : 1;
          const len = 3 + ((rnd(seed, 80 + k) * 5) | 0);
          const fp = [main[at]];
          for (let s = 1; s <= len; s++) {
            const prev = fp[s - 1];
            fp.push([prev[0] + dir * BW * (0.025 + rnd(seed, 100 + k * 9 + s) * 0.05) * jag,
                     prev[1] + (BH / SEGS) * (0.6 + rnd(seed, 200 + k * 9 + s) * 0.7)]);
          }
          draw(fp, 0.45, 0.6);
        }
      }
    },
    // ---- batch 21 ----
    faded: function(d,W,H,p,t){ var a=FM.evalProp(p.amount,t); if(a==null)a=0.6; if(a<0)a=0; if(a>1)a=1;
      // ONE slider drove the black lift, the contrast crush, the desaturation AND the warm cast at
      // once, so milky blacks with the colour intact was unreachable and so was a COOL faded look.
      // TONE going negative is what gives the cool one — the cast offsets simply flip sign.
      var fdL=p.lift==null?26:FM.evalProp(p.lift,t); if(fdL<0)fdL=0; if(fdL>100)fdL=100;
      var fdD=p.desat==null?15:FM.evalProp(p.desat,t); if(fdD<0)fdD=0; if(fdD>100)fdD=100;
      var fdT=p.tone==null?100:FM.evalProp(p.tone,t); if(fdT<-200)fdT=-200; if(fdT>200)fdT=200;
      var lift=fdL*a, con=1-0.25*a;
      var ds=fdD===15?0.15:fdD/100, tk=fdT===100?1:fdT/100;
      function ch(v){ v=lift+v*(255-lift)/255; return 128+(v-128)*con; }
      for(var i=0;i<d.length;i+=4){ if(d[i+3]===0)continue; var r=d[i],g=d[i+1],b=d[i+2]; var L=r*0.299+g*0.587+b*0.114; var cr=ch(r), cg=ch(g), cb=ch(b);
        var nr=cr+(L-cr)*ds*a+8*a*tk, ng=cg+(L-cg)*ds*a+2*a*tk, nb=cb+(L-cb)*ds*a-6*a*tk;
        d[i]=nr<0?0:(nr>255?255:nr); d[i+1]=ng<0?0:(ng>255?255:ng); d[i+2]=nb<0?0:(nb>255?255:nb); } },
    nightvision: function(d,W,H,p,t){ var a=FM.evalProp(p.amount,t); if(a==null)a=0.85; if(a<0)a=0; if(a>1)a=1; var fr=(t*30)|0;
      /* The tint was hardcoded green and the sensor noise a fixed +-30, so every night-vision shot was
         the same green with the same grain — amber, white-hot and thermal-scope looks were all out of
         reach. GAIN is the intensifier's brightness, which is the other half of the look. */
      var nvC=p.color==null?0:(Math.round(FM.evalProp(p.color,t))|0);
      var nvT0=0.2, nvT1=1, nvT2=0.2;                                   // 0 = the legacy green
      if(nvC===1){ nvT0=1; nvT1=0.72; nvT2=0.25; }                      // amber
      else if(nvC===2){ nvT0=1; nvT1=1; nvT2=1; }                       // white hot
      else if(nvC===3){ nvT0=0.35; nvT1=0.75; nvT2=1; }                 // blue scope
      var nvNoise=p.noise==null?60:FM.evalProp(p.noise,t); if(nvNoise<0)nvNoise=0; if(nvNoise>150)nvNoise=150;
      var nvGain=p.gain==null?1.3:FM.evalProp(p.gain,t); if(nvGain<0.5)nvGain=0.5; if(nvGain>3)nvGain=3; for(var i=0;i<d.length;i+=4){ if(d[i+3]===0)continue; var px=i>>2, y=(px/W)|0; var L=d[i]*0.299+d[i+1]*0.587+d[i+2]*0.114; L=L*nvGain+30; var h=(px*374761393+fr*668265263)|0; h=(h^(h>>13))*1274126177; h=(h^(h>>16)); L+=((h&255)/255-0.5)*nvNoise; if(y%3===0)L*=0.7; if(L<0)L=0; if(L>255)L=255; var gr=L*nvT0, gg=L*nvT1, gb=L*nvT2; d[i]=d[i]+(gr-d[i])*a; d[i+1]=d[i+1]+(gg-d[i+1])*a; d[i+2]=d[i+2]+(gb-d[i+2])*a; } },
    sketch: function(d,W,H,p,t){ var a=FM.evalProp(p.amount,t); if(a==null)a=0.85; if(a<0)a=0; if(a>1)a=1; var s=d.slice();
      // Amount could only fade the whole drawing back toward the photo. DARKNESS was a hardcoded x510
      // gain, so the strokes could not be made bolder or lighter. THRESHOLD clears the grey mud that a
      // Sobel leaves across smooth areas — every gentle gradient produced a faint smear, and there was
      // no way to say "that is not a line". TOOTH gives the paper some grain instead of flat 255 white;
      // it is scaled by how light the pixel already is, so it textures the paper and not the strokes.
      var skDark=p.darkness==null?510:FM.evalProp(p.darkness,t); if(skDark<100)skDark=100; if(skDark>1200)skDark=1200;
      var skThrP=p.threshold==null?0:FM.evalProp(p.threshold,t); if(skThrP<0)skThrP=0; if(skThrP>100)skThrP=100;
      var skThr=skThrP/400;
      var skTooth=p.tooth==null?0:FM.evalProp(p.tooth,t); if(skTooth<0)skTooth=0; if(skTooth>100)skTooth=100; function lum(xx,yy){ var j=(yy*W+xx)*4; return s[j]*0.299+s[j+1]*0.587+s[j+2]*0.114; } for(var y=0;y<H;y++){ for(var x=0;x<W;x++){ var i=(y*W+x)*4; if(d[i+3]===0)continue; var xm=x>0?x-1:0, xp=x<W-1?x+1:W-1, ym=y>0?y-1:0, yp=y<H-1?y+1:H-1; var gx=(lum(xp,ym)+2*lum(xp,y)+lum(xp,yp))-(lum(xm,ym)+2*lum(xm,y)+lum(xm,yp)); var gy=(lum(xm,yp)+2*lum(x,yp)+lum(xp,yp))-(lum(xm,ym)+2*lum(x,ym)+lum(xp,ym)); var mag=Math.sqrt(gx*gx+gy*gy)/1442; if(mag>1)mag=1;
      if(skThr>0&&mag<skThr)mag=0;
      var v=255-mag*skDark; if(v<0)v=0;
      if(skTooth>0){ var skH=(x*374761393+y*668265263)|0; skH=(skH^(skH>>>13))*1274126177|0; skH=skH^(skH>>>16);
        v-=((skH>>>0)%1000)/999*skTooth*(v/255); if(v<0)v=0; }
      d[i]=d[i]+(v-d[i])*a; d[i+1]=d[i+1]+(v-d[i+1])*a; d[i+2]=d[i+2]+(v-d[i+2])*a; } } },
  };
  /* SUITE SEAM (queue 474). The pixel kernels are module-local, so a test cannot check one against a
     reference implementation — which is exactly what the tiltshift rewrite needed: it had to prove the
     fast box blur produces the SAME bytes as the 17-tap one it replaced, not merely a similar picture.
     Read-only by convention; nothing outside may mutate a kernel. */
  FM._pixelFx = PIXEL_FX;
  Object.setPrototypeOf(PIXEL_FX, null);   // own keys only — see POSTFX

  // Geometric warp: render the layer clean, then resample each destination pixel from a mapped source
  // coordinate. mapFn(x,y,W,H,cx,cy,maxR,params,t) → [srcX, srcY]. Nearest-neighbour sampling.
  // Depth-indexed pool (like _pfPool): stacking two warps re-enters this fn (the inner warp runs
  // inside the outer's drawLayer). Shared singletons made the inner pass composite onto the SAME
  // canvas the outer then read as its source → an un-warped ghost of the layer bled through.
  const _wpPool = [];
  let _wpDepth = 0;
  // Radial warps used to be welded to the frame centre and the frame diagonal, so a twirl or a bulge
  // could only ever happen in the middle of the shot — useless for putting a vortex on a face. These
  // read the centre/radius params and fall back to EXACTLY the old constants (50% → W/2, 100% → maxR),
  // so an existing project renders byte-for-byte as it did before.
  /* Fold a coordinate back inside [0, n-1] by REFLECTING off both edges (a triangle wave), rather
   * than letting drawWarpEffect's sampler clamp it to the edge pixel. Used by kaleidoscope, where a
   * clamped sample means "the empty margin of the plate" and so erases the layer — see queue 263. */
  function reflectInto(v, n) {
    if (!(n > 1) || !isFinite(v)) return 0;
    const last = n - 1, m = 2 * last;
    let q = ((v % m) + m) % m;
    return q > last ? m - q : q;
  }
  /* THE PROJECT BACKGROUND AS THE RENDERER SHOULD SEE IT (BUG-HUNT).
   * A transparent GIF/PNG export used to signal "no background" by writing `P.background = null` onto
   * FM.scene.project — the live, PERSISTED object that sceneDoc() serialises. Any autosave landing
   * inside the export window wrote that null to disk, and the restore in the exporter's `finally` was
   * in memory only, so localStorage kept it. Lock the phone mid-export and the project reopens with no
   * background at all. A render option must never be expressed by mutating saved state; it is a
   * transient flag the renderer reads, exactly like FM._exporting beside it. */
  function sceneBg(P) { return FM._exportTransparent ? null : (P && P.background); }
  FM._sceneBg = sceneBg;   // suite hook

  function wCx(p, t, W, cx) { const v = p.centerx == null ? 50 : FM.evalProp(p.centerx, t); return v === 50 ? cx : W * (v / 100); }
  function wCy(p, t, H, cy) { const v = p.centery == null ? 50 : FM.evalProp(p.centery, t); return v === 50 ? cy : H * (v / 100); }
  function wR(p, t, maxR) { const v = p.radius == null ? 100 : FM.evalProp(p.radius, t); return v === 100 ? maxR : Math.max(1, maxR * (v / 100)); }

  function drawWarpEffect(ctx, layer, t, scene, fx, mapFn) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height;   // see plateScale — 1 for export/1:1, smaller for a reduced preview
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const d = _wpDepth++;
    try {
      if (!_wpPool[d]) _wpPool[d] = { A: document.createElement('canvas'), B: document.createElement('canvas') };
      const wA = _wpPool[d].A, wB = _wpPool[d].B;
      if (wA.width !== W || wA.height !== H) { wA.width = W; wA.height = H; }
      if (wB.width !== W || wB.height !== H) { wB.width = W; wB.height = H; }
      wA.__fmRS = ps; wA.__fmOX = OX; wA.__fmOY = OY;
      const actx = wA.getContext('2d');
      baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
      actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
      const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
      drawLayer(actx, tmp, t, scene);
      const src = actx.getImageData(0, 0, W, H).data;
      const bctx = wB.getContext('2d'), outImg = bctx.createImageData(W, H), o = outImg.data;
      const cx = W / 2, cy = H / 2, maxR = Math.hypot(cx, cy), pr = fx.params || {};
      /* OPT-IN PER-FRAME PRECOMPUTE (queue 474). A warp kernel is called once per pixel and gets no
       * chance to hoist anything out of that loop, so any term depending only on x, or only on y, is
       * recomputed 1.46 million times a frame. A kernel that has such terms can expose `.prep`, which
       * runs ONCE here and is handed back to every call as the last argument. Kernels without one are
       * untouched — the extra argument is simply ignored by the other 28. */
      const pre = mapFn.prep ? mapFn.prep(W, H, cx, cy, maxR, pr, t, ps) : null;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const m = mapFn(x, y, W, H, cx, cy, maxR, pr, t, ps, pre);
          let sx = m[0] | 0, sy = m[1] | 0;
          if (sx < 0) sx = 0; else if (sx >= W) sx = W - 1;
          if (sy < 0) sy = 0; else if (sy >= H) sy = H - 1;
          const di = (y * W + x) * 4, si = (sy * W + sx) * 4;
          o[di] = src[si]; o[di + 1] = src[si + 1]; o[di + 2] = src[si + 2]; o[di + 3] = src[si + 3];
        }
      }
      bctx.putImageData(outImg, 0, 0);
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(wB, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(wB,0,0) at scale 1
      ctx.restore();
    } finally { _wpDepth--; }
  }

  /* ============================== SQUISH — the frame edges are walls ==============================
   * Ezra: "it makes the edges of the clip interact with the borders of the canvas, so if you were to
   * get a circle and move it so it would be halfway outside the canvas, instead it squishes the ball."
   * That is automatic SQUASH AND STRETCH against the frame. A layer that would go off-canvas is
   * normally just clipped; here the canvas edges are walls, the layer stays whole, and it compresses
   * against them with a perpendicular spread so it keeps roughly its area. Put a Bounce ease on
   * Position and the impact squash comes out of the collision, with no extra keyframes.
   *
   * WHY THIS IS NOT A WARP_FX ENTRY. Two reasons, both fatal to the generic path:
   *  1. THE PLATE MUST BE BIGGER THAN THE FRAME. A warp plate is exactly comp-sized, so the part of
   *     the layer hanging past the wall has ALREADY been clipped before the map runs — there is
   *     nothing left to squash back in. This renders the clean layer into a plate padded on every
   *     side (the same __fmOX/__fmOY origin machinery renderExpandedPlate uses), so the off-frame
   *     content still exists and can be pulled inside. Without it the effect is a lie: the ball
   *     would deform and stay chopped.
   *  2. THE MAP DEPENDS ON THE LAYER'S OWN EDGES, which are a property of the rendered pixels, not
   *     of (x, y). WARP_FX's mapFn signature has no channel for that.
   *
   * WHERE THE EDGES COME FROM: the ALPHA BOUNDING BOX of that padded plate, never the transform box.
   * Measured on this very code (tests/_squish_probe.html), 300x300 layers whose transform box sits
   * exactly on the right wall, counting lit pixels in the frame's LAST COLUMN (a long run = still
   * being cut by the frame, a handful = landing tangent to it):
   *     square rotated 45   alpha bbox 362x424   clipped 126 -> squished 6     (the corner was over)
   *     circle + its ring   alpha bbox 312x324   clipped 122 -> squished 53    (the stroke draws outside)
   *     pentagon            alpha bbox 286x272   clipped   0 -> squished 0     (never reached the wall)
   *     circle, no stroke   alpha bbox 300x300   clipped  33 -> squished 33    (exactly tangent: no-op)
   * Read off the transform box, Squish would sit doing nothing on the rotated square and squash the
   * pentagon that never touched anything. Pixels are what a viewer sees touching the wall, so pixels
   * are what the wall reacts to. The price is one alpha scan of the plate per frame, which is why
   * that scan is written the way it is (u32 fast-reject, each row walked inward from both ends).
   *
   * THE DEFORMATION, per axis, written dest -> source (so it is the INVERSE of the motion):
   *     penetration  p    = how far the alpha bbox reaches past that wall, x Strength
   *     far edge     D    = wall -> the layer's far edge on this axis
   *     falloff      L    = Spread x sqrt(extent x p)
   *     shift        s(d) = p ((1-d/L)^3 - c0)/(1 - c0),  c0 = max(0, 1 - D/L)^3, for d < min(L, D)
   *     source       src  = x + s(d): the pixel ON the wall reads from p px FURTHER OUT — the tip
   *                         that was off-frame — so content moves INWARD, hardest at the contact.
   *     compression  J(d) = d(src)/d(x) = 1 + (3p/L)(1-d/L)^2/(1-c0), its peak at the contact.
   *
   *   THE sqrt IS THE WHOLE EFFECT. L = Spread x extent (a fixed fraction of the layer) fails at both
   *   ends: a deep hit puts the entire shape inside a falloff shorter than itself and a bouncing ball
   *   comes out a POINTED TENT (measured on an earlier build: 250x88 with straight sides meeting at
   *   an apex). sqrt(extent x p) is the contact-patch scale of a sphere pressed into a plane
   *   (a ~ sqrt(2Rd)): it dimples locally on a light touch and grows to flatten the whole shape on a
   *   deep one, with no special case, and goes to 0 with the penetration so nothing pops on contact.
   *
   *   THE c0 SUBTRACTION IS WHAT KEEPS THE LAYER FROM GROWING. Without it s(D) > 0 on a deep hit, so
   *   the FAR edge reads from further out and migrates AWAY from the wall — the squashed ball ends up
   *   occupying more of the frame than it did before, which is the opposite of being squashed.
   *   (Measured without it: 171px wide where the visible part of the layer was 162, and 136px where
   *   it was 81.) Subtracting c0 lands the shift on exactly 0 at the far edge, so the far side is
   *   pinned. Note it is NOT the same as shortening L to D, which also pins the edge but takes the
   *   compression there to zero and leaves the ball with a pointed apex (measured at 47% deep: top
   *   tenth 24px wide shortening L, 38px subtracting c0 — and 38px for the version that was not
   *   contained at all). c0 is 0 whenever the falloff already dies inside the shape, so a light touch
   *   is the plain cubic and the far side is untouched.
   *   The cubic (not a quadratic) is load-bearing too — J' = 0 at d = L, so the spread below inherits
   *   no corner. A quadratic shift drew a visible kink down the silhouette.
   *
   * THE SPREAD (the "stretch" half), applied perpendicular about the bbox centre, is two factors:
   *   VOLUME       1 + Bulge x (J - 1). The pair's Jacobian is triangular, so at Bulge 100% its
   *                determinant is exactly J/J = 1: area preserved pixel for pixel. 65% is the
   *                default because exact preservation is correct and looks overblown.
   *   FLATNESS     the destination row sitting ON the wall reads the shape's outermost TIP, which is
   *                nearly zero-width, so a pure volume spread leaves the contact face rounded rather
   *                than flat — the one thing three earlier builds all failed at. The measured width
   *                profile of the source fixes it: material that was past the wall is widened toward
   *                the chord the wall cuts through the shape, 1 + Bulge x (wChord/wHere - 1), which
   *                is 1 exactly at the chord (no seam) and grows toward the tip. Flat contact,
   *                round back. It costs nothing extra to measure — the alpha scan already walks
   *                every row inward from both ends, so the profile IS its by-product.
   * Both are then SOFT-capped so the spread cannot push the layer out of the frame it is being
   * squashed into: 1 + m(1 - e^(-x/m)) is x for small x, never exceeds m, and is smooth everywhere.
   * A hard min() would leave a corner in the expansion, and a corner in the expansion is a crease.
   *
   * NO-OP GUARANTEE: Strength 0, no live wall within reach, or nothing overhanging, all return the
   * plain drawLayer of the effect-free copy — the SAME call the compositor makes when the effect is
   * not in the stack, so it is byte-identical by construction rather than by luck. Running an
   * identity pass instead is NOT good enough: with the short-circuits removed and the strength at 0,
   * a layer half off the frame comes back 210 bytes different (the plate round trip is not lossless
   * on antialiased alpha — getImageData is unpremultiplied 8-bit, the canvas premultiplied). 210
   * bytes is invisible, but it means every keyframed fade-in of Squish would start with a step
   * instead of at zero, and "the effect is off" would not be a thing the tests could pin down.
   *
   * Sampling is BILINEAR on PREMULTIPLIED alpha (straight-alpha lerp fringes dark against transparent
   * edges; nearest, as WARP_FX uses, stair-steps a 2x compression along the very contact edge the
   * effect exists to sell), with an integer fast path so untouched pixels are copied, not resampled.
   * Reads outside the plate return TRANSPARENT rather than clamping — an edge-replicating clamp
   * smears the last row along exactly the wall you are looking at. Nothing here is random or
   * frame-history-dependent, so two renders of one frame are byte-identical and preview == export.
   * ============================================================================================ */
  const _sqPool = [];
  let _sqDepth = 0;
  const SQ_A_MIN = 8;        // alpha floor — the same visibility floor the harness measures with
  const SQ_FLAT_CAP = 6;     // ceiling on the contact-flattening term (the tip's width -> 0)
  const SQ_SOFT = 0.12;      // smoothing on the volume/flatness max, in expansion units

  // Strength 0 / nothing overhanging IS "the effect is not here". Re-enter the ordinary layer path
  // with this instance filtered out, which is literally what absent means.
  function drawSquishOff(ctx, layer, t, scene, fx) {
    drawLayer(ctx, Object.assign({}, layer, { effects: (layer.effects || []).filter(e => e !== fx) }), t, scene);
  }
  function sqBuf(slot, key, N, Ctor) {
    let a = slot[key];
    if (!a || a.length !== N) a = slot[key] = new Ctor(N);
    return a;
  }

  /* One axis of the map, precomputed per column/row: it is separable apart from the spread's cross
   * term, so this turns a per-pixel polynomial into two array lookups. Allocation-free — it runs per
   * effect per FRAME. `out` gets the mapped source coordinate, `jac` the local compression.
   * Everything is in pixel-EDGE coordinates — pixel i spans [i, i+1) and sits at i+0.5 — the same
   * frame the alpha bbox and the walls are measured in. Mixing the two conventions is not cosmetic:
   * indexing by the integer i put the shape's centre half a pixel off and a floor squash came out
   * visibly LOP-SIDED (measured: 1208 channels differing between the render and its own mirror). */
  /* The spread ceiling at which a layer is considered to have room to bulge freely (queue 539). Below
     it, the compression is progressively allowed to reach the far edge instead — see farPull in sqAxis.
     ⚠️ 1.15, AND THE FIRST VALUE — 1.5 — WAS MEASURABLY TOO WIDE. The measured fade begins late: sliding
     a 150px ball down a 480 wall, limY runs 3.2 (y=240) → 1.067 (y=400) → 1 (the corner), so the visible
     squash only dies over that last stretch, and a threshold of 1.5 reached well past it. What it caught
     was a case that is not a corner at all: at wall inset 150 a 150px ball is squeezed between the two
     SIDE walls with limY 1.2, and pulling its far edge in there took the continuity sweep from a
     baseline of 0.83 to 1.45 against a limit of 1.5 — passing, by 3%, which is a flaky test rather than
     a working feature. Measured with the term bypassed to be sure the baseline was not already high.
     1.15 engages only where the bulge is genuinely gone, which is what he is describing. */
  const SQ_ROOMY = 1.15;

  function sqAxis(N, wLo, wHi, pLo, pHi, Llo, Lhi, Dlo, Dhi, out, jac, farPull, tMin) {
    /* The shift is normalised to land on EXACTLY zero at the layer's far edge D:
     *     s(d) = p ((1-d/L)^3 - c0) / (1 - c0),   c0 = max(0, 1 - D/L)^3
     * When the falloff already dies inside the shape (L <= D, a light touch) c0 is 0 and this IS
     * the plain cubic — the far side is untouched, which is what a light touch should look like.
     * When the shape is shallower than the falloff (a deep hit) the subtraction pins the far edge
     * instead of letting it drift AWAY from the wall, and — unlike simply shortening L to D — it
     * keeps a compression at the far edge, so the ball's far side widens too and the silhouette
     * stays full rather than tapering to an apex. (Measured on a 47%-deep hit: top tenth 24px wide
     * with L clamped to D, 40px with this, against 38px for the drifting version that was not
     * contained at all.) The far edge is the shape's own extremity, so the slope break there has
     * no material on the other side of it to crease. */
    /* ⚠️ farPull — THE CORNER (queue 539 clause 4). `c0` is what PINS the far edge: subtracting it
       makes s(D) exactly 0, so the far side never moves and the silhouette stays full. That is right
       whenever the layer has room to bulge sideways, because the bulge is what you SEE.
       In a corner there is no room either way — both spread ceilings clamp to 1 — and the measured
       result is a ball that compresses (1410 px change, 8.5% less area) without ever looking squashed.
       ⚠️ AND THE ENTRY'S OWN NOTE SAID "zero px differ", which is wrong: that reading came from a
       BOUNDING BOX, and the wall clips the bbox either way, so it cannot see this. The same blindness
       the entry warns about, in the correction written to cure it. Measured properly above.
       So when the bulge is denied, the compression is allowed to reach the far edge instead: scaling
       c0 down by farPull leaves s(0) EXACTLY p — containment is untouched, which is what keeps the
       layer inside the frame — while s(D) rises to p·c0·farPull/(1-c0'), so the layer genuinely
       flattens into the corner rather than only losing area off its clipped edge.
       farPull is 0 wherever there is room to bulge, so every wall case away from a corner is
       byte-identical to what it has always been. */
    const fp = farPull > 0 ? (farPull < 1 ? farPull : 1) : 0;
    const c0Hi = pHi > 0 ? Math.pow(Math.max(0, 1 - Dhi / Lhi), 3) : 0;
    const c0Lo = pLo > 0 ? Math.pow(Math.max(0, 1 - Dlo / Llo), 3) : 0;
    /* The far-edge pull is a SEPARATE, linear term, and the first attempt at it was not — it scaled
       `c0` down instead, on the theory that c0 is what pins the far edge. Measured: byte-identical,
       because c0 is ALREADY 0 in every case that matters. c0 is only non-zero on a deep hit where the
       falloff outruns the shape (L > D); in a normal wall contact the cubic simply dies before it
       reaches the far edge, so there is nothing there to unpin. Recorded because it is a plausible,
       wrong reading of this function, and the next person will have it too.
       `kFar` is a straight ramp: zero at the wall, so contact and containment are untouched, and
       fp·p at the far edge, so the body loses exactly the depth the wall pushed in — the material has
       to go somewhere, and with no room to bulge it goes into the layer itself.
       ⚠️ AND IT IS BOUNDED BY THE FIRMNESS FLOOR, which the first version was not — the suite caught
       it, which is the whole reason that test exists. `firm` is the minimum thickness the walls may
       squash a layer to, enforced upstream by an EFFECTIVE wall that rides with the layer once the cap
       binds. This term compresses on top of that map, so left unbounded it walks straight through the
       floor: at inset 200 a 150px layer came out 25px wide against a 45px floor — the "nub" that
       function's own comment says it exists to prevent. The budget is what is left above the floor,
       `D - tMin`, halved when both walls of an axis are live because then the two shifts add. Where the
       cap already binds, D IS tMin, the budget is 0 and this term switches itself off — which is
       correct: at the firmness floor there is no room left to give. */
    /* ⚠️ ONE SHARED BUDGET FOR THE AXIS, and it must be CONTINUOUS — this is the third version, and
       the two before it both failed the suite's continuity sweep for the same underlying reason.
       v1 clipped hard at the floor and walked through it anyway. v2 halved each wall's budget when
       both walls of an axis were live — `pLo > 0 && pHi > 0 ? 0.5 : 1` — which is a HARD SWITCH, and
       this function's own comments already say what those do: "a hard switch pops wherever its
       condition is reachable on screen". Instrumented at inset 200, the right wall's penetration goes
       0 → 1 at s=206 and that factor flipped 1 → 0.5 in a single pixel of travel, halving the budget
       and moving the far edge several px at once. Ratio 5.68 against a limit of 1.5.
       So there is no switch. `thick` is the span the layer will actually occupy — bounded by the far
       edge on each side and, when both walls bind, by the gap between them — and every one of those
       three quantities is continuous in position, so the min of them is too. The two walls then share
       what is left above the floor IN PROPORTION to their own penetration, which goes to zero
       smoothly as a wall stops binding rather than being switched out of the sum. */
    const thick = Math.min(Dhi, Dlo, wHi - wLo);
    const roomAxis = tMin > 0 ? Math.max(0, thick - tMin) : thick;
    const wantHi = pHi > 0 && fp > 0 ? fp * pHi : 0;
    const wantLo = pLo > 0 && fp > 0 ? fp * pLo : 0;
    const want = wantHi + wantLo;
    /* …and it still FADES rather than clipping. Bounded by the room alone, the pull TRACKS the room
       once that binds, and the room moves as the layer travels — which is a jump by another route.
       This dies away quadratically as the cap is approached instead of following it down. */
    const fade = roomAxis > 0 ? roomAxis / (roomAxis + (tMin > 0 ? tMin : 1)) : 0;
    const share = want > 0 && roomAxis > 0 ? Math.min(1, roomAxis / want) * fade : 0;
    const farHi = wantHi * share, farLo = wantLo * share;
    const kFarHi = farHi > 0 ? farHi / Dhi : 0;
    const kFarLo = farLo > 0 ? farLo / Dlo : 0;
    const nHi = 1 / (1 - c0Hi), nLo = 1 / (1 - c0Lo);
    const kHi = pHi > 0 ? 3 * pHi * nHi / Lhi : 0, kLo = pLo > 0 ? 3 * pLo * nLo / Llo : 0;
    const eHi = Math.min(Lhi, Dhi), eLo = Math.min(Llo, Dlo);
    for (let i = 0; i < N; i++) {
      const pos = i + 0.5;
      let m = pos, J = 1;
      if (pHi > 0) {
        const dd = wHi - pos;
        // Past the wall (only reachable with a positive inset): carry the contact slope on, so the
        // strip between wall and frame edge reads from beyond the layer — i.e. stays empty.
        if (dd <= 0) { m += pHi - dd * kHi; J += kHi; }
        else if (dd < eHi) { const u = 1 - dd / Lhi; m += pHi * (u * u * u - c0Hi) * nHi; J += kHi * u * u; }
        if (kFarHi > 0 && dd > 0) { m -= kFarHi * (dd < Dhi ? dd : Dhi); if (dd < Dhi) J += kFarHi; }
      }
      if (pLo > 0) {
        const dd = pos - wLo;
        if (dd <= 0) { m -= pLo - dd * kLo; J += kLo; }
        else if (dd < eLo) { const u = 1 - dd / Llo; m -= pLo * (u * u * u - c0Lo) * nLo; J += kLo * u * u; }
        if (kFarLo > 0 && dd > 0) { m += kFarLo * (dd < Dlo ? dd : Dlo); if (dd < Dlo) J += kFarLo; }
      }
      out[i] = m; jac[i] = J;
    }
  }

  /* Alpha bounds AND the layer's own width profile, in ONE pass over the padded plate.
   * A cleared canvas pixel is 32 zero bits, so a u32 view rejects the empty majority in one compare
   * instead of four byte reads, and each row is walked inward from BOTH ends and stops at its first
   * lit pixel — a lit row costs two short walks, not a full-width scan. rowLo/rowHi are that walk's
   * by-product and are exactly the width profile the contact-flattening term needs. */
  function sqScanRows(src, u32, EW, EH, rowLo, rowHi) {
    let ax0 = 1e9, ay0 = -1, ax1 = -1, ay1 = -1;
    for (let y = 0; y < EH; y++) {
      const row = y * EW;
      let lo = -1, hi = -1, x;
      for (x = 0; x < EW; x++) {
        if (u32[row + x] === 0) continue;
        if (src[(row + x) * 4 + 3] < SQ_A_MIN) continue;
        lo = x; break;
      }
      if (lo < 0) { rowLo[y] = -1; rowHi[y] = -1; continue; }
      for (x = EW - 1; x > lo; x--) {
        if (u32[row + x] === 0) continue;
        if (src[(row + x) * 4 + 3] < SQ_A_MIN) continue;
        hi = x; break;
      }
      if (hi < 0) hi = lo;
      rowLo[y] = lo; rowHi[y] = hi;
      if (lo < ax0) ax0 = lo;
      if (hi > ax1) ax1 = hi;
      if (ay0 < 0) ay0 = y;
      ay1 = y;
    }
    return ax1 < 0 ? null : { x0: ax0, y0: ay0, x1: ax1, y1: ay1 };
  }
  // The same profile down the COLUMNS, for a side wall. Needs the interior, so it is only walked
  // when a side wall is actually being hit, and only across the bbox's own rows.
  function sqScanCols(src, u32, EW, bb, rowLo, rowHi, colLo, colHi) {
    for (let x = bb.x0; x <= bb.x1; x++) { colLo[x] = -1; colHi[x] = -1; }
    for (let y = bb.y0; y <= bb.y1; y++) {
      const lo = rowLo[y];
      if (lo < 0) continue;
      const hi = rowHi[y], row = y * EW;
      for (let x = lo; x <= hi; x++) {
        if (u32[row + x] === 0) continue;
        if (src[(row + x) * 4 + 3] < SQ_A_MIN) continue;
        if (colLo[x] < 0) colLo[x] = y;
        colHi[x] = y;
      }
    }
  }

  /* The perpendicular spread, per destination index, stored as 1/E because the map is dest -> source.
   *   map/jac   this axis's source coordinate and local compression
   *   lo/hi     the profile ACROSS this axis (rowLo/rowHi for y, colLo/colHi for x), plate-indexed
   *   refLo/refHi  the two walls in frame coords, or NaN when that wall is inert
   *   lim       how far the bbox can still expand before it reaches the perpendicular walls */
  function sqStretch(N, map, jac, lo, hi, i0, i1, off, refLo, refHi, bulgeF, lim, out) {
    const mSoft = lim - 1, soft = mSoft > 1e-4;
    const ext = function (s) {
      let k = Math.round(s) + off;
      if (k < i0) k = i0; else if (k > i1) k = i1;
      const a = lo[k];
      return a < 0 ? 0 : hi[k] - a + 1;
    };
    const hasHi = refHi === refHi, hasLo = refLo === refLo;   // NaN means that wall is inert
    const wHi = hasHi ? ext(refHi) : 0, wLo = hasLo ? ext(refLo) : 0;
    for (let i = 0; i < N; i++) {
      let E = 1 + bulgeF * (jac[i] - 1);
      const s = map[i];
      // Only material that was PAST a wall is flattened, and only up to the CHORD the wall cuts
      // through the shape: F = wChord / wHere makes that band exactly wChord wide, so the contact
      // face is flat instead of running out to the tip's zero width. At the chord F is exactly 1,
      // so it joins with no step. It REPLACES the volume spread rather than multiplying it — a
      // product made the very last row the widest row and the ball came out a triangular tent.
      const wRef = (hasHi && s > refHi) ? wHi : ((hasLo && s < refLo) ? wLo : 0);
      if (wRef > 0) {
        const w = ext(s);
        let F = w > 0.5 ? wRef / w : SQ_FLAT_CAP;
        if (F > SQ_FLAT_CAP) F = SQ_FLAT_CAP;
        F = 1 + bulgeF * (F - 1);
        // soft max: a hard one leaves a slope break at the crossover, and a slope break in the
        // expansion is a visible crease down the silhouette
        if (F > E) { const q = F - E; E = F + SQ_SOFT * Math.log1p(Math.exp(-q / SQ_SOFT)); }
        else { const q = E - F; E = E + SQ_SOFT * Math.log1p(Math.exp(-q / SQ_SOFT)); }
      }
      out[i] = 1 / (soft ? 1 + mSoft * (1 - Math.exp(-(E - 1) / mSoft)) : 1);
    }
  }
  function sqRoom(avail, half) { return half > 1e-6 ? avail / half : Infinity; }

  function drawSquish(ctx, layer, t, scene, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const p = fx.params || {};
    // Every read falls back to the CATALOG default: FM.evalProp(undefined, t) returns 0, not the
    // default, so a missing key (older project, imported or AI-authored node) would otherwise render
    // Squish at strength 0 — present in the stack and silently doing nothing.
    let amt = p.amount == null ? 1 : FM.evalProp(p.amount, t);
    if (!(amt > 0)) return drawSquishOff(ctx, layer, t, scene, fx);        // Strength 0 IS "not here"
    if (amt > 2) amt = 2;
    let spread = (p.spread == null ? 120 : FM.evalProp(p.spread, t)) / 100;
    if (!(spread > 0.05)) spread = 0.05; else if (spread > 4) spread = 4;
    let bulgeF = (p.bulge == null ? 65 : FM.evalProp(p.bulge, t)) / 100;
    if (!(bulgeF > 0)) bulgeF = 0; else if (bulgeF > 2) bulgeF = 2;
    /* FIRMNESS — the minimum thickness the walls may squash this layer to, as a fraction of the
     * layer's own extent along that axis. It is what makes the wall continuous: see the cap below.
     * Clamped hard at both ends because both ends are load-bearing, not cosmetic. LOW: the thin
     * tall sliver comes back — swept off the right wall of a 480 comp, a 150px ball's last frames
     * measure 7x187 at the shipped default of 30%, 4x382 at 5%, which is the stripe again, only
     * asked for. The slider stops at 15% for that reason and this clamp leaves a little room under
     * it for older/imported instances. HIGH: at 50% two opposing walls that both bind would want
     * the layer thicker than the gap between them and their effective walls would cross, so 0.45
     * keeps (1 - 2 x firm) x extent positive whatever a stored value says. */
    let firm = (p.firmness == null ? 30 : FM.evalProp(p.firmness, t)) / 100;
    if (!(firm > 0.10)) firm = 0.10; else if (firm > 0.45) firm = 0.45;
    const insP = p.inset == null ? 0 : FM.evalProp(p.inset, t);            // PROJECT px — x ps below
    const mode = Math.round(p.walls == null ? 0 : FM.evalProp(p.walls, t)) | 0;
    const liveX = (mode === 0 || mode === 2);          // 0 All · 1 Floor · 2 Sides · 3 Floor+ceiling
    const liveT = (mode === 0 || mode === 3);
    const liveB = (mode === 0 || mode === 1 || mode === 3);

    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height, ps = plateScale(ctx);   // see plateScale — 1 for export/1:1
    const W = Math.max(1, Math.round(PW * ps)), H = Math.max(1, Math.round(PH * ps));
    // The inset is the one param that arrives as a LENGTH in project units, so it is multiplied by
    // ps or the walls would move as preview quality changed. Clamped per axis so opposing walls can
    // meet but never cross (an inset of 300 on a 480 comp would otherwise put left right of right).
    const insX = Math.min(insP * ps, W / 2 - 1), insY = Math.min(insP * ps, H / 2 - 1);
    const xL = insX, xR = W - insX, yT = insY, yB = H - insY;

    /* WHERE COULD THIS LAYER POSSIBLY BE? A conservative box in PROJECT space, used twice: to skip
     * the whole pass when no live wall is even reachable, and to size the padded plate.
     * It reads the placement MATRIX, not transform.x/y, and that is not a nicety — x/y are LOCAL to
     * the parent, so a layer parented to a null that carries it into a wall has a transform.x still
     * sitting mid-frame; read that and the pass is skipped and the layer clips as though the effect
     * were not there. layerCTM composes parenting, behaviours, wiggle, z and the camera.
     * THE EARLY-OUT IS THE POINT: during a bounce, most frames are the ball in flight, overhanging
     * nothing, and a result byte-identical to doing nothing should cost what doing nothing costs. */
    const tr = layer.transform || {};
    const sz = (FM.layerSize ? FM.layerSize(layer) : { w: PW, h: PH });
    /* ---- ROOM FOR EFFECTS THAT MOVE THE PIXELS (queue 323) --------------------------------------
     * The last of THREE things that each had to be right before an effect-driven move could squash,
     * and each of which, alone, changed nothing — which is a good way to conclude the wrong thing
     * twice, and did:
     *  1. the effect plates had to stop being comp-sized (see nestedPlate);
     *  2. Squish had to composite OUTERMOST rather than innermost, so it measures where the layer ends
     *     up rather than where it started (see the pin in drawLayer);
     *  3. and THIS box — which decides whether a wall is worth looking at at all, and how much padding
     *     to cut — is built from the transform MATRIX. That knows about parenting, behaviours and the
     *     camera, and nothing about an effect displacing pixels at render time. A shake that pushes the
     *     layer over a wall leaves the matrix mid-frame, so the pass early-outs and no padded plate is
     *     ever built for the other two fixes to work in.
     * A BOUND, NOT A MEASUREMENT. There is no way to ask an arbitrary effect how far it will move
     * things, so the layer's own half-extent is the allowance: generous enough for the shakes and
     * wiggles anyone reaches for (they are tuned relative to the thing they shake) and bounded, so the
     * plate cannot grow without limit. Anything beyond it is still clipped exactly as today — this
     * makes the common case work rather than claiming to solve the general one.
     * Only when the layer HAS another effect, so a layer with just Squish pays nothing. */
    /* NAMED, NOT "ANY EFFECT". The first version padded whenever the layer carried anything else, and
     * that broke `[squish, bulge]`: a bulge does not move the layer, it redistributes it, and handing
     * it a much larger plate changed the geometry it warps — Squish then found nothing at the wall and
     * a case that worked stopped working. The list is the effects that displace the whole layer, which
     * is precisely what he described ("a shake effect or any effect that makes the object move"); an
     * effect that only rearranges pixels inside the layer's own box needs no extra room, because the
     * box is where it already is. A new mover added to the app has to be added here — the alternative
     * is padding for everything, and that is the version that broke something. */
    const _hasMover = (layer.effects || []).some(e => e && e !== fx && e.enabled !== false && MOVER_FX[e.type]);
    const fxSlack = (msc) => (_hasMover ? 0.5 * Math.max(sz.w || 0, sz.h || 0) * (msc || 1) : 0);
    const strokeW = (layer.stroke && layer.stroke.enabled) ? Math.abs(layer.stroke.width || 0) : 0;
    let gx0, gy0, gx1, gy1;
    const Mx = layerCTM(layer, t, scene);
    if (Mx) {
      const kx = anchorX(tr), ky = anchorY(tr), bw = sz.w || 0, bh = sz.h || 0;
      gx0 = gy0 = Infinity; gx1 = gy1 = -Infinity;
      for (let i = 0; i < 4; i++) {
        const lxc = ((i & 1) ? 1 - kx : -kx) * bw, lyc = ((i & 2) ? 1 - ky : -ky) * bh;
        const qx = Mx.a * lxc + Mx.c * lyc + Mx.e, qy = Mx.b * lxc + Mx.d * lyc + Mx.f;
        if (qx < gx0) gx0 = qx; if (qx > gx1) gx1 = qx;
        if (qy < gy0) gy0 = qy; if (qy > gy1) gy1 = qy;
      }
      // A stroke is centred on the path, so it draws OUTSIDE the box; +4 covers antialiasing.
      const msc = Math.max(Math.hypot(Mx.a, Mx.b), Math.hypot(Mx.c, Mx.d)) || 1;
      const slack = strokeW * msc * 0.75 + 4 + fxSlack(msc);
      gx0 -= slack; gy0 -= slack; gx1 += slack; gy1 += slack;
    } else {
      // No getTransform: the anchor plus half the diagonal, the exact bound on reach under any
      // rotation. Parenting is not resolved on this path, so it is the looser fallback.
      const sc = Math.abs(FM.evalProp(tr.scale, t) || 1);
      const reach = 0.5 * Math.hypot(sz.w || 0, sz.h || 0) * sc + strokeW * sc + 4 + fxSlack(sc);
      const qx = FM.evalProp(tr.x, t) || 0, qy = FM.evalProp(tr.y, t) || 0;
      gx0 = qx - reach; gx1 = qx + reach; gy0 = qy - reach; gy1 = qy + reach;
    }
    const iPX = Math.min(insP, PW / 2 - 1), iPY = Math.min(insP, PH / 2 - 1);
    if (!(liveX && (gx1 > PW - iPX || gx0 < iPX)) && !(liveB && gy1 > PH - iPY) && !(liveT && gy0 < iPY)) {
      return drawSquishOff(ctx, layer, t, scene, fx);
    }

    const d = _sqDepth++;
    try {
      const slot = _sqPool[d] || (_sqPool[d] = { E: document.createElement('canvas'), B: document.createElement('canvas') });
      const eCv = slot.E, bCv = slot.B;
      // PER SIDE, not one symmetric margin: a layer hanging off the right needs nothing on the left,
      // and the plate is read back with getImageData every frame — the wasted half is the single
      // biggest thing you can hand back. (700px layer over the right wall of a 1080p comp: a
      // symmetric plate is 2680x1080, per-side is 2300x1080.)
      const capX = PW * 0.6, capY = PH * 0.6;      // cost ceiling: at most ~4.8x the comp's pixels
      let ndL = Math.max(0, -gx0), ndR = Math.max(0, gx1 - PW), ndT = Math.max(0, -gy0), ndB = Math.max(0, gy1 - PH);
      let mxp = 0, myp = 0, mxq = 0, myq = 0, EW = 0, EH = 0, src = null, u32 = null, bb = null, rowLo = null, rowHi = null;
      /* Up to two cuts. The margin is an ESTIMATE (the transform box plus the stroke), and the layer
       * can paint outside it — a text layer's own shadow, a group proxy whose members reach past the
       * proxy's box. If the measured alpha touches the plate's border, the estimate was short: re-cut
       * once at double, capped, and measure again. Costs a second drawLayer, only when it happens.
       * (It is no longer an EFFECT that overruns the estimate: Squish composites innermost now — see
       * the pin in drawLayer — so the plate holds the bare layer and nothing is stacked below it.) */
      for (let attempt = 0; attempt < 2; attempt++) {
        mxp = Math.ceil(Math.min(ndL, capX) * ps); mxq = Math.ceil(Math.min(ndR, capX) * ps);
        myp = Math.ceil(Math.min(ndT, capY) * ps); myq = Math.ceil(Math.min(ndB, capY) * ps);
        EW = W + mxp + mxq; EH = H + myp + myq;    // INTEGER plate px, so plate pixel (mxp,myp) IS
                                                   // project (0,0) exactly and an untouched pixel copies
        if (eCv.width !== EW || eCv.height !== EH) { eCv.width = EW; eCv.height = EH; }
        eCv.__fmRS = ps; eCv.__fmOX = -mxp / ps; eCv.__fmOY = -myp / ps;
        const ectx = eCv.getContext('2d', { willReadFrequently: true });
        ectx.setTransform(1, 0, 0, 1, 0, 0); ectx.clearRect(0, 0, EW, EH);
        baseT(ectx);
        ectx.globalAlpha = 1; ectx.globalCompositeOperation = 'source-over'; ectx.filter = 'none';
        const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
        drawLayer(ectx, tmp, t, scene);
        src = ectx.getImageData(0, 0, EW, EH).data;
        u32 = new Uint32Array(src.buffer, src.byteOffset, EW * EH);
        rowLo = sqBuf(slot, 'rl', EH, Int32Array); rowHi = sqBuf(slot, 'rh', EH, Int32Array);
        bb = sqScanRows(src, u32, EW, EH, rowLo, rowHi);
        if (!bb) return drawSquishOff(ctx, layer, t, scene, fx);   // the layer drew nothing
        if (attempt === 1) break;
        let grew = false;
        if (bb.x0 === 0 && ndL < capX) { ndL = Math.max(ndL * 2, PW * 0.08); grew = true; }
        if (bb.x1 === EW - 1 && ndR < capX) { ndR = Math.max(ndR * 2, PW * 0.08); grew = true; }
        if (bb.y0 === 0 && ndT < capY) { ndT = Math.max(ndT * 2, PH * 0.08); grew = true; }
        if (bb.y1 === EH - 1 && ndB < capY) { ndB = Math.max(ndB * 2, PH * 0.08); grew = true; }
        if (!grew) break;
      }

      // ---- the layer's edges, in FRAME-plate coords (0,0 = the frame's top-left, W,H its bottom-right,
      // so the walls need no further plumbing). Half-open: [bx0, bx1).
      const bx0 = bb.x0 - mxp, bx1 = bb.x1 + 1 - mxp, by0 = bb.y0 - myp, by1 = bb.y1 + 1 - myp;
      /* THE COMPRESSION IS CAPPED; THE WALL IS NEVER SWITCHED OFF. ==============================
       * The map pins the layer's FAR edge and pulls everything else toward the wall, so the squashed
       * layer occupies exactly [far edge, wall] — thickness D. Push the layer further and D shrinks
       * toward 0, and a shape crushed to nothing is what produced every artifact this effect has
       * ever been sent back for. Two dead ends, both measured on a 480x480 comp with a 150px ball:
       *
       *   (a) CLAMPING D up to a 2px floor. D ~ 0 sends c0 = (1 - D/L)^3 to 1 and nHi = 1/(1 - c0)
       *       to infinity: the layer becomes a 2px band which the perpendicular spread then stretches
       *       to the full height of the frame.  x=555 -> 6x476,  x=620 -> 1x458,  x=700 -> 2x479 —
       *       an opaque stripe down the frame edge for a layer that had left the frame entirely.
       *   (b) SWITCHING THE WALL OFF once the far edge has crossed it (`bx0 < xR`). At inset 0 the
       *       crossing coincides with leaving frame, so it looks clean — but Wall inset ranges to
       *       +200, which puts the wall INSIDE the frame with both sides of the crossing on screen,
       *       and the layer SNAPS from a hairline back to undeformed in one pixel of travel:
       *           inset 40   x=513 -> 2x353 lit 703     x=515 -> 40x134 lit 3854
       *           inset 120  x=430 -> 5x242 lit 984     x=435 -> 120x150 lit 15290  (= no effect)
       *           inset 200  x=354 -> 2x72  lit 144     x=355 -> 150x80 lit 9774
       *       Dragging the inset slider with the layer parked did the same on ONE notch (154 -> 155).
       *       An early-out is a hard switch, and a hard switch pops wherever its condition is
       *       reachable on screen. It also still allowed the hairline right up to the switch.
       *
       * So neither. A real ball resists to a limit and then the whole ball moves, and that is what
       * this does: the wall may not compress the layer below `firm` of its own extent along that
       * axis. Express it as an EFFECTIVE wall — max(real wall, far edge + minimum thickness) — and
       * everything downstream (penetration, falloff, far-edge pin, the contact chord) follows for
       * free. Once the cap binds, the effective wall TRAVELS WITH THE LAYER: D and p both go
       * constant, the deformed silhouette freezes, and further travel is pure translation that the
       * frame clips like any ordinary layer. Continuous by construction, in both sweeps:
       *     phase 1  D = wall - far edge (shrinking), p = tip - wall (growing)
       *     phase 2  D = firm x extent   (constant),  p = extent - D (constant), wall rides along
       * and the two agree exactly at D = firm x extent, which is where they meet.
       * Nothing is crushed to a sliver, so there is no stripe to leave behind either. */
      const exX = Math.max(1, bx1 - bx0), exY = Math.max(1, by1 - by0), Lmin = 2 * ps;
      const tMinX = firm * exX, tMinY = firm * exY;      // the thinnest this layer may be made
      // EFFECTIVE walls. Equal to the real wall until the cap binds, then they ride with the layer.
      const wR = Math.max(xR, bx0 + tMinX), wL = Math.min(xL, bx1 - tMinX);
      const wB = Math.max(yB, by0 + tMinY), wT = Math.min(yT, by1 - tMinY);
      const pR = liveX ? Math.max(0, bx1 - wR) * amt : 0;
      const pL = liveX ? Math.max(0, wL - bx0) * amt : 0;
      const pB = liveB ? Math.max(0, by1 - wB) * amt : 0;
      const pT = liveT ? Math.max(0, wT - by0) * amt : 0;
      const EPS = 0.01 * ps;
      /* Nothing overhangs => the effect is inert, and inert means the same call the compositor makes
       * when it is absent. Also the common case: every airborne frame of a bounce.
       * This is NOT the switch that was removed: p rises from 0 continuously as the layer arrives at
       * a wall and never returns to 0 while it is engaged, so the branch is only ever taken on the
       * identity side of a continuous boundary. */
      /* Seam (queue 539): what the walls ACTUALLY resolved to, straight from the code that resolved
         them. Ezra reports Squish doing nothing in a corner, and from the outside a no-op is a no-op —
         an early-out here and a deformation that happens to be invisible look identical. Behind a flag
         because this runs per frame per squished layer. */
      if (FM._squishDebug) {
        FM._squishInfo = { bbox: [bx0, by0, bx1, by1], ex: [exX, exY],
                           walls: { xL: xL, xR: xR, yT: yT, yB: yB },
                           effective: { wL: wL, wR: wR, wT: wT, wB: wB },
                           live: { x: !!liveX, b: !!liveB, t: !!liveT },
                           pen: { L: pL, R: pR, T: pT, B: pB }, firm: firm, amt: amt, EPS: EPS };
      }
      if (pR < EPS && pL < EPS && pB < EPS && pT < EPS) {
        if (FM._squishDebug) FM._squishInfo.result = 'EARLY-OUT (no penetration)';
        return drawSquishOff(ctx, layer, t, scene, fx);
      }
      if (FM._squishDebug) FM._squishInfo.result = 'deforming';

      // Falloff and far-edge distance, per WALL, measured against the EFFECTIVE wall. D is how far
      // it is from that wall to the layer's own far edge; sqAxis normalises the shift to reach
      // exactly 0 there, so the layer can never come out occupying more of the frame along the
      // wall's normal than it went in with. Every D is >= tMin > 0 by construction now, so
      // `Math.max(Lmin, …)` is what it was always meant to be: a sub-pixel floor that keeps
      // 1/(1 - c0) finite, not a lifeline for a negative D.
      const LxR = Math.max(spread * Math.sqrt(exX * pR), Lmin), DxR = Math.max(Lmin, wR - bx0);
      const LxL = Math.max(spread * Math.sqrt(exX * pL), Lmin), DxL = Math.max(Lmin, bx1 - wL);
      const LyB = Math.max(spread * Math.sqrt(exY * pB), Lmin), DyB = Math.max(Lmin, wB - by0);
      const LyT = Math.max(spread * Math.sqrt(exY * pT), Lmin), DyT = Math.max(Lmin, by1 - wT);
      const Cx = (bx0 + bx1) / 2, Cy = (by0 + by1) / 2;

      const MX = sqBuf(slot, 'mx', W, Float64Array), JX = sqBuf(slot, 'jx', W, Float64Array);
      const MY = sqBuf(slot, 'my', H, Float64Array), JY = sqBuf(slot, 'jy', H, Float64Array);
      const invExOfY = sqBuf(slot, 'iex', H, Float64Array);   // indexed by ROW, scales x
      const invEyOfX = sqBuf(slot, 'iey', W, Float64Array);   // indexed by COLUMN, scales y
      // How far can each axis spread before it runs into ITS OWN walls? (an x-squash spreads in y,
      // so the y walls are what cap it). Never below 1 — that would turn the spread into a second
      // compression — and infinite when the bbox is already past that wall.
      /* MOVED ABOVE THE MAPS (queue 539). These depend only on the bbox and the walls, never on MX/MY,
         so computing them first costs nothing — and the far-edge pull inside sqAxis needs them. */
      const limY = Math.max(1, Math.min(sqRoom(yB - Cy, by1 - Cy), sqRoom(Cy - yT, Cy - by0)));
      const limX = Math.max(1, Math.min(sqRoom(xR - Cx, bx1 - Cx), sqRoom(Cx - xL, Cx - bx0)));
      /* HOW MUCH BULGE WAS DENIED, per axis. An x-squash bulges in Y, so the X map's pull is read off
         limY and vice-versa. 1 means no room at all (a corner); at SQ_ROOMY there is room to spare and
         the pull is 0, which is every case this effect has ever shipped. Continuous in between, because
         the suite sweeps a layer across a wall one pixel at a time and asserts the picture never jumps —
         a step here would be a jump there. */
      const fpX = Math.max(0, Math.min(1, (SQ_ROOMY - limY) / (SQ_ROOMY - 1)));
      const fpY = Math.max(0, Math.min(1, (SQ_ROOMY - limX) / (SQ_ROOMY - 1)));
      sqAxis(W, wL, wR, pL, pR, LxL, LxR, DxL, DxR, MX, JX, fpX, tMinX);
      sqAxis(H, wT, wB, pT, pB, LyT, LyB, DyT, DyB, MY, JY, fpY, tMinY);
      /* …and the two spread ceilings, which are the thing queue 539's corner case turns on: an
         x-squash bulges in Y, so the Y WALLS cap it. In a corner there is no room either way and both
         clamp to 1 — see the seam. */
      if (FM._squishDebug && FM._squishInfo) { FM._squishInfo.limX = limX; FM._squishInfo.limY = limY; FM._squishInfo.fpX = fpX; FM._squishInfo.fpY = fpY; }
      // An inert wall is passed as NaN, which fails every comparison in sqStretch — so it neither
      // flattens against a wall nothing crossed nor needs a second flag threaded through.
      // x-compression spreads in y, and the profile that needs is the layer's height per COLUMN,
      // which costs an extra walk of the bbox — so it is only measured when a side wall is live.
      if (pR > 0 || pL > 0) {
        const colLo = sqBuf(slot, 'cl', EW, Int32Array), colHi = sqBuf(slot, 'ch', EW, Int32Array);
        sqScanCols(src, u32, EW, bb, rowLo, rowHi, colLo, colHi);
        sqStretch(W, MX, JX, colLo, colHi, bb.x0, bb.x1, mxp, pL > 0 ? wL : NaN, pR > 0 ? wR : NaN, bulgeF, limY, invEyOfX);
      } else {
        for (let i = 0; i < W; i++) invEyOfX[i] = 1;
      }
      if (pB > 0 || pT > 0) {
        sqStretch(H, MY, JY, rowLo, rowHi, bb.y0, bb.y1, myp, pT > 0 ? wT : NaN, pB > 0 ? wB : NaN, bulgeF, limX, invExOfY);
      } else {
        for (let i = 0; i < H; i++) invExOfY[i] = 1;
      }

      /* ONLY THE DESTINATION RUN THAT CAN READ THE LAYER. Both maps are monotone and the spread only
       * ever divides by E >= 1, so |map - centre| <= (half the bbox)/min(1/E) bounds every
       * destination pixel that could possibly sample a lit source pixel. Everything outside reads
       * transparent, and createImageData already IS transparent, so it is skipped rather than
       * resampled — on a 1080p frame that is most of the 2M pixels. Solved, not tested per pixel. */
      let iexMin = 1, ieyMin = 1;
      for (let i = 0; i < H; i++) if (invExOfY[i] < iexMin) iexMin = invExOfY[i];
      for (let i = 0; i < W; i++) if (invEyOfX[i] < ieyMin) ieyMin = invEyOfX[i];
      const Rx = (Math.max(Cx - bx0, bx1 - Cx) + 2) / Math.max(iexMin, 1e-6);
      const Ry = (Math.max(Cy - by0, by1 - Cy) + 2) / Math.max(ieyMin, 1e-6);
      let x0r = 0, x1r = W - 1, y0r = 0, y1r = H - 1;
      while (x0r <= x1r && MX[x0r] < Cx - Rx) x0r++;
      while (x1r >= x0r && MX[x1r] > Cx + Rx) x1r--;
      while (y0r <= y1r && MY[y0r] < Cy - Ry) y0r++;
      while (y1r >= y0r && MY[y1r] > Cy + Ry) y1r--;

      if (bCv.width !== W || bCv.height !== H) { bCv.width = W; bCv.height = H; }
      const bctx = bCv.getContext('2d'), outImg = bctx.createImageData(W, H), o = outImg.data;
      const EWm1 = EW - 1, EHm1 = EH - 1;
      for (let y = y0r; y <= y1r; y++) {
        const iex = invExOfY[y], myv = MY[y], di0 = y * W * 4;
        for (let x = x0r; x <= x1r; x++) {
          // edge coords -> padded-plate PIXEL indices (hence the -0.5). Identity maps to exactly x+mxp.
          const sx = Cx + (MX[x] - Cx) * iex - 0.5 + mxp;
          const sy = Cy + (myv - Cy) * invEyOfX[x] - 0.5 + myp;
          if (sx < 0 || sy < 0 || sx > EWm1 || sy > EHm1) continue;   // outside the plate: transparent
          const di = di0 + x * 4;
          const x0 = sx | 0, y0 = sy | 0, fxr = sx - x0, fyr = sy - y0;
          if (fxr === 0 && fyr === 0) {                        // untouched pixel: copy, do not resample
            const si = (y0 * EW + x0) * 4;
            o[di] = src[si]; o[di + 1] = src[si + 1]; o[di + 2] = src[si + 2]; o[di + 3] = src[si + 3];
            continue;
          }
          const x1 = x0 < EWm1 ? x0 + 1 : x0, y1 = y0 < EHm1 ? y0 + 1 : y0;
          const i00 = (y0 * EW + x0) * 4, i10 = (y0 * EW + x1) * 4, i01 = (y1 * EW + x0) * 4, i11 = (y1 * EW + x1) * 4;
          const a00 = src[i00 + 3] * (1 - fxr) * (1 - fyr), a10 = src[i10 + 3] * fxr * (1 - fyr);
          const a01 = src[i01 + 3] * (1 - fxr) * fyr, a11 = src[i11 + 3] * fxr * fyr;
          const aa = a00 + a10 + a01 + a11;
          if (aa <= 0) continue;
          // premultiplied interpolation — a straight-alpha lerp fringes dark against transparent edges
          o[di] = (src[i00] * a00 + src[i10] * a10 + src[i01] * a01 + src[i11] * a11) / aa;
          o[di + 1] = (src[i00 + 1] * a00 + src[i10 + 1] * a10 + src[i01 + 1] * a01 + src[i11 + 1] * a11) / aa;
          o[di + 2] = (src[i00 + 2] * a00 + src[i10 + 2] * a10 + src[i01 + 2] * a01 + src[i11 + 2] * a11) / aa;
          o[di + 3] = aa;
        }
      }
      bctx.putImageData(outImg, 0, 0);
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(bCv, 0, 0, PW, PH);   // plate -> project units; identical to drawImage(bCv,0,0) at ps 1
      ctx.restore();
    } finally { _sqDepth--; }
  }


  // ---- Displacement Map (batch 29): warp the layer by ANOTHER layer's pixels. Unlike WARP_FX (a pure
  // coordinate function), this needs a second rendered image — the "map" — so it has its own render
  // path: render the target clean, render the chosen map layer, then push each pixel by the map's
  // colour there. `_dispDepth` guards against two maps referencing each other into an infinite loop. ----
  /* DEPTH-INDEXED SCRATCH POOL for every effect that references ANOTHER layer.
   *
   * These were three module singletons, and that was a real bug, not a theoretical one: stacking two
   * layer-picker effects on one layer re-enters this function (the outer call's `drawLayer` renders
   * the target with the inner effect still in its stack), and the inner call cleared and rewrote the
   * outer call's workspace. Measured before the fix: adding a ZERO-STRENGTH second picker effect
   * changed 5,106 bytes of the frame. It should change nothing.
   *
   * Same shape as `_pfPool` / the warp pool. Any future layer-referencing effect — Luma Matte,
   * Compound Blur, Match Grade — takes a slot and is safe by construction. */
  const _dspPool = [];
  let _dspLvl = 0, _dispDepth = 0;
  /* W/H are PLATE PIXELS (project size × plateScale), `ps` the stamp that tells baseT and any nested
   * effect what scale this workspace is in — the same contract _pfPool and the warp pool already use.
   * These four effects used to allocate at project size no matter how small the preview was, which is
   * why the adaptive quality tier could not touch them: measured on a 1080×1920 comp, one Compound
   * Blur cost 154.6 ms into a full-size target and 143.3 ms into a 0.35 one (ratio 1.08 — flat), and
   * Polar Displace 113.5 vs 108.4. The tier drops a rung, sees no gain, undoes it and LATCHES OFF, so
   * the preview ends up soft AND slow. Every export canvas is unstamped, so ps is exactly 1 there and
   * every dimension below is the number it always was. */
  function dspSlot(W, H, ps) {
    const d = _dspLvl;
    if (!_dspPool[d]) _dspPool[d] = { A: document.createElement('canvas'), B: document.createElement('canvas'), M: document.createElement('canvas'), C: document.createElement('canvas'), q: document.createElement('canvas') };
    const s = _dspPool[d];
    if (s.A.width !== W || s.A.height !== H) { s.A.width = W; s.A.height = H; s.B.width = W; s.B.height = H; s.M.width = W; s.M.height = H; s.C.width = W; s.C.height = H; }
    const r = ps == null ? 1 : ps;
    s.A.__fmRS = r; s.A.__fmOX = 0; s.A.__fmOY = 0;
    s.B.__fmRS = r; s.B.__fmOX = 0; s.B.__fmOY = 0;
    s.M.__fmRS = r; s.M.__fmOX = 0; s.M.__fmOY = 0;
    s.C.__fmRS = r; s.C.__fmOX = 0; s.C.__fmOY = 0;
    return s;
  }
  /* Luma Matte — cut this layer out with ANOTHER layer's brightness.
   * Alpha track mattes already ship (masking groups + the Cutout blend modes). What did not exist is
   * reading the LUMA of a layer that need not sit adjacent in the stack, with invert, feather and a
   * black/white point to set how hard the cut is. Takes a pool slot, so it is safe stacked with a
   * displacement map or with a second matte. */
  function drawLumaMatte(ctx, layer, t, scene, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    // PW/PH are project units (what everything DRAWS in); W/H the plate's real pixels — see dspSlot.
    const PW = proj.width, PH = proj.height;
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const clean = Object.assign({}, layer, { effects: (layer.effects || []).filter(e => e !== fx) });
    const srcId = fx.params && fx.params.source;
    const mLayer = (srcId && scene && scene.layers) ? scene.layers.find(l => l.id === srcId && l.id !== layer.id) : null;
    // No matte chosen yet is not an error — it is the state every one of these effects starts in.
    // Draw the layer untouched rather than blanking it, so picking the matte is a visible step
    // forward instead of un-breaking something.
    if (!mLayer || _dspLvl > 6) { drawLayer(ctx, clean, t, scene); return; }
    const slot = dspSlot(W, H, ps);
    _dspLvl++;
    try {
      const p = fx.params || {};
      const chan = Math.round(FM.evalProp(p.channel, t) || 0);
      const inv = Math.round(FM.evalProp(p.invert, t) || 0) === 1;
      const blk = p.black == null ? 10 : FM.evalProp(p.black, t);
      const wht = p.white == null ? 200 : FM.evalProp(p.white, t);
      const feather = Math.max(0, p.feather == null ? 0 : FM.evalProp(p.feather, t));
      const actx = slot.A.getContext('2d');
      baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
      actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
      drawLayer(actx, Object.assign({}, clean, { blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) }), t, scene);
      // the matte layer, at full opacity and with its own matte effects stripped so two cannot recurse
      const mctx = slot.M.getContext('2d');
      baseT(mctx); mctx.clearRect(OX, OY, PWp, PHp);
      mctx.globalAlpha = 1; mctx.globalCompositeOperation = 'source-over'; mctx.filter = 'none';
      const mtmp = Object.assign({}, mLayer, { blendMode: 'normal', effects: (mLayer.effects || []).filter(e => e.type !== 'lumamatte'), transform: Object.assign({}, mLayer.transform, { opacity: 1 }) });
      drawLayer(mctx, mtmp, t, scene);
      let img;
      try { img = mctx.getImageData(0, 0, W, H); } catch (e) { drawLayer(ctx, clean, t, scene); return; }
      const md = img.data, span = (wht - blk) >= 1 ? (wht - blk) : 1;
      for (let i = 0; i < md.length; i += 4) {
        let v;
        if (chan === 1) v = md[i + 3];
        else if (chan === 2) v = md[i];
        else if (chan === 3) v = md[i + 1];
        else if (chan === 4) v = md[i + 2];
        else v = 0.299 * md[i] + 0.587 * md[i + 1] + 0.114 * md[i + 2];
        // A transparent matte pixel reads as BLACK, not as "keep": an empty matte should hide the
        // layer, the same way a black one does. Otherwise a small matte shape keeps the whole frame.
        if (chan !== 1 && md[i + 3] === 0) v = 0;
        let a = (v - blk) / span;
        a = a <= 0 ? 0 : (a >= 1 ? 1 : a);
        if (inv) a = 1 - a;
        md[i] = 255; md[i + 1] = 255; md[i + 2] = 255; md[i + 3] = (a * 255) | 0;
      }
      mctx.setTransform(1, 0, 0, 1, 0, 0);
      mctx.putImageData(img, 0, 0);
      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.globalCompositeOperation = 'destination-in';
      // ctx.filter lengths are DEVICE pixels on the plate and the transform does not touch them, so a
      // feather written in PROJECT px must be multiplied by the plate's scale. × 1 on every export.
      actx.filter = feather > 0.05 ? 'blur(' + (feather * ps).toFixed(2) + 'px)' : 'none';
      actx.drawImage(slot.M, 0, 0);
      actx.filter = 'none'; actx.globalCompositeOperation = 'source-over';
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(slot.A, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(A,0,0) at scale 1
      ctx.restore();
    } finally { _dspLvl--; }
  }

  /* Compound Blur — blur THIS layer by how bright another layer is. A depth map makes a real
   * rack-focus; a soft-edged shape makes a vignette blur; a gradient makes a tilt-shift that follows
   * whatever line you draw. No blur here can do that: they all apply one radius to the whole layer.
   *
   * Built as a stack of ramp-masked blur levels rather than a per-pixel variable-radius blur, which
   * would be a full kernel per pixel. Each level is drawn with a mask reading "how much this pixel
   * wants AT LEAST this much blur", sharpest first, so the ramps overlap into a smooth gradient
   * instead of banding at the level boundaries. Masks are built at QUARTER resolution and the
   * bilinear upscale is what feathers them — the trick this file flagged as the fix for the cost. */
  function drawCompoundBlur(ctx, layer, t, scene, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height;   // see dspSlot
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const clean = Object.assign({}, layer, { effects: (layer.effects || []).filter(e => e !== fx) });
    const p = fx.params || {};
    const srcId = p.source;
    const mLayer = (srcId && scene && scene.layers) ? scene.layers.find(l => l.id === srcId && l.id !== layer.id) : null;
    // radius stays in PROJECT px here so the "too small to bother" branch is decided identically at
    // every preview scale — a branch that flips with resolution is a different picture, not a softer one.
    const radius = Math.max(0, p.radius == null ? 26 : FM.evalProp(p.radius, t));
    if (!mLayer || radius < 0.4 || _dspLvl > 6) { drawLayer(ctx, clean, t, scene); return; }
    const slot = dspSlot(W, H, ps);
    _dspLvl++;
    try {
      const inv = Math.round(FM.evalProp(p.invert, t) || 0) === 1;
      const levels = Math.max(2, Math.min(8, Math.round(p.levels == null ? 5 : FM.evalProp(p.levels, t))));
      const actx = slot.A.getContext('2d');
      baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
      actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
      drawLayer(actx, Object.assign({}, clean, { blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) }), t, scene);
      const mctx = slot.M.getContext('2d');
      baseT(mctx); mctx.clearRect(OX, OY, PWp, PHp);
      mctx.globalAlpha = 1; mctx.globalCompositeOperation = 'source-over'; mctx.filter = 'none';
      drawLayer(mctx, Object.assign({}, mLayer, { blendMode: 'normal', effects: (mLayer.effects || []).filter(e => e.type !== 'compoundblur'), transform: Object.assign({}, mLayer.transform, { opacity: 1 }) }), t, scene);
      const qw = Math.max(1, W >> 2), qh = Math.max(1, H >> 2);
      const q = slot.q;
      if (q.width !== qw || q.height !== qh) { q.width = qw; q.height = qh; }
      const qc = q.getContext('2d', { willReadFrequently: true });
      qc.setTransform(1, 0, 0, 1, 0, 0); qc.globalAlpha = 1; qc.globalCompositeOperation = 'source-over'; qc.filter = 'none';
      qc.clearRect(0, 0, qw, qh); qc.drawImage(slot.M, 0, 0, qw, qh);
      let qi;
      try { qi = qc.getImageData(0, 0, qw, qh); } catch (e) { drawLayer(ctx, clean, t, scene); return; }
      const qd = qi.data, lum = new Float32Array(qw * qh);
      for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
        const a = qd[i + 3] / 255;
        let v = (0.299 * qd[i] + 0.587 * qd[i + 1] + 0.114 * qd[i + 2]) / 255 * a;
        lum[j] = inv ? 1 - v : v;
      }
      const octx = slot.B.getContext('2d'), cctx = slot.C.getContext('2d');
      octx.setTransform(1, 0, 0, 1, 0, 0); octx.globalAlpha = 1; octx.globalCompositeOperation = 'source-over'; octx.filter = 'none';
      octx.clearRect(0, 0, W, H);
      octx.drawImage(slot.A, 0, 0);                     // level 0: the sharp layer underneath everything
      for (let L = 1; L <= levels; L++) {
        const r = radius * L / levels;
        // "at least this blurry": a ramp, so consecutive levels cross-fade instead of banding
        for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
          let a = (lum[j] - (L - 1) / levels) * levels;
          qd[i] = 255; qd[i + 1] = 255; qd[i + 2] = 255;
          qd[i + 3] = a <= 0 ? 0 : (a >= 1 ? 255 : (a * 255) | 0);
        }
        qc.putImageData(qi, 0, 0);
        cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.globalAlpha = 1; cctx.globalCompositeOperation = 'source-over';
        cctx.clearRect(0, 0, W, H);
        cctx.filter = 'blur(' + (r * ps).toFixed(2) + 'px)';   // DEVICE px on the plate — × 1 on every export
        cctx.drawImage(slot.A, 0, 0);
        cctx.filter = 'none';
        cctx.globalCompositeOperation = 'destination-in';
        cctx.imageSmoothingEnabled = true;              // the upscale IS the mask's feathering
        cctx.drawImage(q, 0, 0, W, H);
        cctx.globalCompositeOperation = 'source-over';
        octx.drawImage(slot.C, 0, 0);
      }
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(slot.B, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(B,0,0) at scale 1
      ctx.restore();
    } finally { _dspLvl--; }
  }

  /* Match Grade — push this layer's colour statistics toward another layer's. Mean and standard
   * deviation per channel: shift the mean, scale the spread. It is the fastest way to make two
   * cameras agree, and it disappoints exactly when the two shots contain different things — which is
   * why this file said to ship it AFTER Levels and HSL Bands, so a bad auto-match has good manual
   * tools to fall back on. Both now exist.
   *
   * Statistics are gathered at QUARTER resolution: a mean and a sigma do not need every pixel, and
   * that is the difference between one cheap pass and two full-frame readbacks. */
  function drawMatchGrade(ctx, layer, t, scene, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height;   // see dspSlot
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const clean = Object.assign({}, layer, { effects: (layer.effects || []).filter(e => e !== fx) });
    const p = fx.params || {};
    const srcId = p.source;
    const rLayer = (srcId && scene && scene.layers) ? scene.layers.find(l => l.id === srcId && l.id !== layer.id) : null;
    const amount = clamp01(p.amount == null ? 1 : FM.evalProp(p.amount, t));
    if (!rLayer || amount <= 0.002 || _dspLvl > 6) { drawLayer(ctx, clean, t, scene); return; }
    const slot = dspSlot(W, H, ps);
    _dspLvl++;
    try {
      const mode = Math.round(FM.evalProp(p.mode, t) || 0);   // 0 both, 1 colour only, 2 contrast only
      const actx = slot.A.getContext('2d');
      baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
      actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
      drawLayer(actx, Object.assign({}, clean, { blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) }), t, scene);
      const mctx = slot.M.getContext('2d');
      baseT(mctx); mctx.clearRect(OX, OY, PWp, PHp);
      mctx.globalAlpha = 1; mctx.globalCompositeOperation = 'source-over'; mctx.filter = 'none';
      drawLayer(mctx, Object.assign({}, rLayer, { blendMode: 'normal', effects: (rLayer.effects || []).filter(e => e.type !== 'matchgrade'), transform: Object.assign({}, rLayer.transform, { opacity: 1 }) }), t, scene);
      const qw = Math.max(1, W >> 2), qh = Math.max(1, H >> 2);
      const q = slot.q;
      if (q.width !== qw || q.height !== qh) { q.width = qw; q.height = qh; }
      const qc = q.getContext('2d', { willReadFrequently: true });
      const stats = function (srcCanvas) {
        qc.setTransform(1, 0, 0, 1, 0, 0); qc.globalCompositeOperation = 'source-over'; qc.filter = 'none';
        qc.clearRect(0, 0, qw, qh); qc.drawImage(srcCanvas, 0, 0, qw, qh);
        let d; try { d = qc.getImageData(0, 0, qw, qh).data; } catch (e) { return null; }
        const s = [0, 0, 0], s2 = [0, 0, 0]; let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 8) continue;                   // transparent pixels are not part of the picture
          for (let k = 0; k < 3; k++) { const v = d[i + k]; s[k] += v; s2[k] += v * v; }
          n++;
        }
        if (n < 8) return null;
        const mean = [0, 0, 0], sd = [0, 0, 0];
        for (let k = 0; k < 3; k++) { mean[k] = s[k] / n; sd[k] = Math.sqrt(Math.max(0, s2[k] / n - mean[k] * mean[k])); }
        return { mean: mean, sd: sd };
      };
      const A = stats(slot.A), R = stats(slot.M);
      if (!A || !R) { drawLayer(ctx, clean, t, scene); return; }
      let img;
      try { img = actx.getImageData(0, 0, W, H); } catch (e) { drawLayer(ctx, clean, t, scene); return; }
      const d = img.data;
      const gain = [1, 1, 1], off = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        // A near-flat source has no spread to scale — clamp the gain rather than exploding it.
        const g = (mode === 1 || A.sd[k] < 1) ? 1 : Math.max(0.25, Math.min(4, R.sd[k] / A.sd[k]));
        const target = mode === 2 ? A.mean[k] : R.mean[k];
        gain[k] = 1 + (g - 1) * amount;
        off[k] = A.mean[k] + (target - A.mean[k]) * amount;
      }
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        d[i] = off[0] + (d[i] - A.mean[0]) * gain[0];
        d[i + 1] = off[1] + (d[i + 1] - A.mean[1]) * gain[1];
        d[i + 2] = off[2] + (d[i + 2] - A.mean[2]) * gain[2];
      }
      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.putImageData(img, 0, 0);
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      ctx.drawImage(slot.A, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(A,0,0) at scale 1
      ctx.restore();
    } finally { _dspLvl--; }
  }

  function drawDisplaceEffect(ctx, layer, t, scene, fx, polar) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height;   // see dspSlot
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    if (_dspLvl > 6) { drawLayer(ctx, Object.assign({}, layer, { effects: (layer.effects || []).filter(e => e !== fx) }), t, scene); return; }
    const _slot = dspSlot(W, H, ps);
    const _dspA = _slot.A, _dspB = _slot.B, _dspM = _slot.M;
    _dspLvl++;
    try {
    // (body below runs at this depth's own scratch; the finally restores the level)
    // 1) target layer, clean (this fx stripped) — the pixels we resample from
    const actx = _dspA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    const src = actx.getImageData(0, 0, W, H).data;
    // 2) the MAP: the chosen layer rendered at full opacity (its own displace fx stripped so two maps
    // can't recurse), or — when no layer is picked — the target's OWN pixels (self-displace by luma).
    const srcId = fx.params && fx.params.source;
    const mapLayer = (srcId && scene && scene.layers) ? scene.layers.find(l => l.id === srcId && l.id !== layer.id) : null;
    let map = src;
    if (mapLayer && _dispDepth < 3) {
      const mctx = _dspM.getContext('2d');
      baseT(mctx); mctx.clearRect(OX, OY, PWp, PHp);
      mctx.globalAlpha = 1; mctx.globalCompositeOperation = 'source-over'; mctx.filter = 'none';
      const mtmp = Object.assign({}, mapLayer, { blendMode: 'normal', effects: (mapLayer.effects || []).filter(e => e.type !== 'displacemap' && e.type !== 'polardisplace'), transform: Object.assign({}, mapLayer.transform, { opacity: 1 }) });
      _dispDepth++;
      try { drawLayer(mctx, mtmp, t, scene); } finally { _dispDepth--; }
      map = mctx.getImageData(0, 0, W, H).data;
    }
    const bctx = _dspB.getContext('2d'), outImg = bctx.createImageData(W, H), o = outImg.data;
    const pr = fx.params || {};
    if (!polar) {
      // amount/radius are PROJECT pixels but index the PLATE, so they follow its scale — the same
      // rule drawPixelEffect hands its kernels as `ps`. × 1 on every export.
      const amt = FM.evalProp(pr.amount, t); const amount = (amt == null ? 40 : amt) * ps;
      const chan = Math.round(FM.evalProp(pr.channel, t) || 0);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const mi = (y * W + x) * 4; let dxn = 0, dyn = 0;
          if (map[mi + 3] !== 0) {
            if (chan === 1) { const l = (0.299 * map[mi] + 0.587 * map[mi + 1] + 0.114 * map[mi + 2]) / 255 - 0.5; dxn = l; dyn = l; }
            else { dxn = map[mi] / 255 - 0.5; dyn = map[mi + 1] / 255 - 0.5; }   // Red→X, Green→Y
          }
          let sx = (x + dxn * 2 * amount) | 0, sy = (y + dyn * 2 * amount) | 0;
          if (sx < 0) sx = 0; else if (sx >= W) sx = W - 1; if (sy < 0) sy = 0; else if (sy >= H) sy = H - 1;
          const di = (y * W + x) * 4, si = (sy * W + sx) * 4;
          o[di] = src[si]; o[di + 1] = src[si + 1]; o[di + 2] = src[si + 2]; o[di + 3] = src[si + 3];
        }
      }
    } else {
      const rAmt = FM.evalProp(pr.radius, t); const radius = (rAmt == null ? 40 : rAmt) * ps;   // PROJECT px → plate px
      const aAmt = FM.evalProp(pr.angle, t); const angAmt = ((aAmt == null ? 30 : aAmt)) * Math.PI / 180;   // an angle: scale-free
      const cx = W / 2, cy = H / 2;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const mi = (y * W + x) * 4;
          const dx = x - cx, dy = y - cy; let r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
          if (map[mi + 3] !== 0) { r += (map[mi] / 255 - 0.5) * 2 * radius; a += (map[mi + 1] / 255 - 0.5) * 2 * angAmt; }   // Red→radius, Green→angle
          let sx = (cx + Math.cos(a) * r) | 0, sy = (cy + Math.sin(a) * r) | 0;
          if (sx < 0) sx = 0; else if (sx >= W) sx = W - 1; if (sy < 0) sy = 0; else if (sy >= H) sy = H - 1;
          const di = (y * W + x) * 4, si = (sy * W + sx) * 4;
          o[di] = src[si]; o[di + 1] = src[si + 1]; o[di + 2] = src[si + 2]; o[di + 3] = src[si + 3];
        }
      }
    }
    bctx.putImageData(outImg, 0, 0);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    ctx.drawImage(_dspB, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(B,0,0) at scale 1
    ctx.restore();
    } finally { _dspLvl--; }
  }

  const WARP_FX = {
    /* `ps` (the 10th argument) converts PROJECT px into PLATE px. Every quantity below that the user
     * dials in as pixels — amplitude, wavelength — must be multiplied by it, exactly as curl already
     * does. Without it the wave was 1.4-3x stronger in a reduced preview than in the export: measured
     * horizontal extent of a 200px square at render scale 1 / 0.5 / 0.28 was 259 / 270 / 293 px, so
     * you dialled in a wave you liked while scrubbing, hit play, and it changed strength mid-playback
     * — and the exported file matched neither. At ps === 1 every multiplication is a no-op, so
     * exports and 1:1 previews stay byte-identical. (BUG-HUNT, high.) */
    wave: function (x, y, W, H, cx, cy, maxR, p, t, ps, pre) {
      /* THE WHOLE KERNEL IS SEPARABLE (queue 474 — the same idea as turbulentdisplace, and here it is
       * EXACT rather than merely close). The x shift depends only on y and the y shift only on x, so
       * both sines are per-ROW and per-COLUMN values, not per-pixel ones — and the five evalProp calls
       * below are per-pixel today as well. `prep` computes exactly the same `Math.sin` of exactly the
       * same argument once per row/column, so the result is BYTE-IDENTICAL, not within a bound. */
      if (pre) return [x + pre.SX[y], y + pre.SY[x]];
      const k = ps || 1;
      const amp = (FM.evalProp(p.amount, t) || 0) * k;
      // Legacy exactness: wavelength 38 reproduces `y / 38`, and the second axis kept its 46/38
      // ratio (46 = 38 * 1.2105…) so a single control moves both without changing the default look.
      const wl = (p.wavelength == null ? 38 : Math.max(1, FM.evalProp(p.wavelength, t))) * k;
      const wl2 = wl === 38 * k ? 46 * k : wl * (46 / 38);
      const ph = (p.phase == null ? 0 : FM.evalProp(p.phase, t)) * Math.PI / 180;
      const cross = (p.vertical == null ? 40 : FM.evalProp(p.vertical, t)) / 100;
      return [x + amp * Math.sin(y / wl + ph), y + amp * cross * Math.sin(x / wl2 + ph)];
    },
    ripple: function (x, y, W, H, cx, cy, maxR, p, t, ps) {
      const k = ps || 1;   // amplitude and wavelength are absolute px — see the note on wave
      cx = wCx(p, t, W, cx); cy = wCy(p, t, H, cy);
      const amp = (FM.evalProp(p.amount, t) || 0) * k, dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) || 1e-6;
      const wl = (p.wavelength == null ? 20 : Math.max(1, FM.evalProp(p.wavelength, t))) * k;
      const ph = (p.phase == null ? 0 : FM.evalProp(p.phase, t)) * Math.PI / 180;
      const off = amp * Math.sin(r / wl - ph);   // minus: rising phase sends the rings OUTWARD
      return [x + (dx / r) * off, y + (dy / r) * off];
    },
    /* PREPPED + ROTATION IDENTITY (v13.29) — see the note on curl. Same collapse: the swirl is added to
     * the point's own angle, so it is a rotation of (dx,dy) and atan2 disappears. Centre, radius and
     * angle are frame constants and were being resolved per pixel; 1/maxR is hoisted so the falloff is
     * a multiply. This was the dearest warp measured (669 ms at 1080x1350). */
    twirl: function (x, y, W, H, cx, cy, maxR, p, t, ps, pre) {
      const C = pre || WARP_FX.twirl.prep(W, H, cx, cy, maxR, p, t, ps);
      const dx = x - C.cx, dy = y - C.cy, r = Math.hypot(dx, dy);
      let f = 1 - r * C.imaxR; if (f < 0) f = 0;
      const d = C.ang * f * f, cD = Math.cos(d), sD = Math.sin(d);
      return [C.cx + dx * cD - dy * sD, C.cy + dy * cD + dx * sD];
    },
    _twirlLegacy: function (x, y, W, H, cx, cy, maxR, p, t) {
      cx = wCx(p, t, W, cx); cy = wCy(p, t, H, cy); maxR = wR(p, t, maxR);
      const ang = (FM.evalProp(p.amount, t) || 0) * Math.PI / 180, dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
      const f = Math.max(0, 1 - r / maxR), a = Math.atan2(dy, dx) + ang * f * f;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    },
    bulge: function (x, y, W, H, cx, cy, maxR, p, t) {
      cx = wCx(p, t, W, cx); cy = wCy(p, t, H, cy); maxR = wR(p, t, maxR);
      const k = FM.evalProp(p.amount, t) || 0, nx = (x - cx) / maxR, ny = (y - cy) / maxR, r = Math.hypot(nx, ny);
      if (r >= 1) return [x, y];   // outside the lens: untouched (at radius 100% nothing reaches here that didn't before)
      const scale = r < 1e-4 ? 1 : Math.pow(r, 1 + k) / r;   // k>0 pinch, k<0 bulge
      return [cx + nx * scale * maxR, cy + ny * scale * maxR];
    },
    fisheye: function (x, y, W, H, cx, cy, maxR, p, t) {
      cx = wCx(p, t, W, cx); cy = wCy(p, t, H, cy); maxR = wR(p, t, maxR);
      const k = FM.evalProp(p.amount, t) || 0, dx = (x - cx) / maxR, dy = (y - cy) / maxR, r = Math.hypot(dx, dy);
      if (r >= 1 || r < 1e-5) return [x, y];
      const f = (r * (1 - k * (1 - r * r))) / r;   // barrel (k>0) / pincushion (k<0)
      return [cx + dx * f * maxR, cy + dy * f * maxR];
    },
    kaleidoscope: function (x, y, W, H, cx, cy, maxR, p, t) {
      cx = wCx(p, t, W, cx); cy = wCy(p, t, H, cy);
      const seg = Math.max(2, Math.round(FM.evalProp(p.segments, t) || 6)), dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
      const slice = Math.PI * 2 / seg;
      const ph = (p.phase == null ? 0 : FM.evalProp(p.phase, t)) * Math.PI / 180;
      let a = (Math.atan2(dy, dx) + ph) % slice; if (a < 0) a += slice;
      a = Math.abs(a - slice / 2);   // fold within the wedge → mirrored kaleidoscope
      /* THE MIRRORS BOUNCE (queue 263). The fold above collapses every destination angle into the
       * wedge [0, slice/2], so the SOURCE always lies in a narrow wedge pointing down-and-right from
       * the centre. Park the centre on an edge with the Centre sliders and that wedge leaves the
       * plate entirely — and drawWarpEffect's sampler CLAMPS an out-of-range sample to the edge
       * pixel, which on a plate the size of the whole project frame is empty margin. So every pixel
       * came back transparent and the layer simply disappeared. Measured: Centre Y at 0 or at 100, or
       * Centre X at 100, left ZERO pixels different from the background.
       * Reflecting instead of letting it clamp is what a kaleidoscope physically IS — the sample
       * bounces off the frame edge and back over the content — so there is always something to see
       * wherever the centre is parked. */
      return [reflectInto(cx + Math.cos(a) * r, W), reflectInto(cy + Math.sin(a) * r, H)];
    },
    // ---- batch 7 (warp) ----
    // Mode 0 is Rect→Polar (what this always did). Mode 1 is the INVERSE, which was simply missing —
    // it unwraps a circular image into a straight strip (a clock face into a timeline, a tunnel into
    // a wall). Half the effect had no way to be reached.
    polarcoords: function(x,y,W,H,cx,cy,maxR,p,t){ var plAmt=FM.evalProp(p.amount,t); if(plAmt==null)plAmt=1; if(plAmt<0)plAmt=0; if(plAmt>1)plAmt=1; var plMode=p.mode==null?0:(Math.round(FM.evalProp(p.mode,t))|0); var plSx, plSy; if(plMode===1){ var plDx=x-cx, plDy=y-cy; var plA=Math.atan2(plDy,plDx); if(plA<0)plA+=Math.PI*2; plSx=(plA/(Math.PI*2))*W; plSy=(Math.sqrt(plDx*plDx+plDy*plDy)/maxR)*H; } else { var plAng=(x/W)*Math.PI*2, plRad=(y/H)*maxR; plSx=cx+Math.cos(plAng)*plRad; plSy=cy+Math.sin(plAng)*plRad; } return [x+(plSx-x)*plAmt, y+(plSy-y)*plAmt]; },
    bend: function(x,y,W,H,cx,cy,maxR,p,t){ var bdAmt=FM.evalProp(p.amount,t); if(bdAmt==null)bdAmt=0.5; if(bdAmt>1)bdAmt=1; if(bdAmt<-1)bdAmt=-1;
      // It only bowed left/right, and the arc always peaked at the vertical midpoint — so bending a
      // banner up or down, or moving where the bow happens, were both impossible. POSITION remaps the
      // sine's input so the peak lands where asked: below the peak the input is stretched to reach 0.5
      // there, above it the remainder is stretched to reach 1 at the far edge.
      var bdAx=p.axis==null?0:(Math.round(FM.evalProp(p.axis,t))|0);
      var bdPs=p.position==null?50:FM.evalProp(p.position,t); if(bdPs<0)bdPs=0; if(bdPs>100)bdPs=100;
      var bdU=bdAx===1?(x/W):(y/H);
      var bdF=bdU;
      if(bdPs!==50){ var bp=bdPs/100; if(bp<=0)bp=0.0001; if(bp>=1)bp=0.9999;
        bdF=bdU<bp?(bdU/bp)*0.5:0.5+((bdU-bp)/(1-bp))*0.5; }
      var bdShift=bdAmt*(bdAx===1?cy:cx)*Math.sin(bdF*Math.PI);
      return bdAx===1?[x,y-bdShift]:[x-bdShift,y]; },
    glass: function(x,y,W,H,cx,cy,maxR,p,t,ps){ var gam=FM.evalProp(p.amount,t); if(gam==null)gam=12; gam=gam<0?0:(gam>40?40:gam); gam*=(ps||1); /* px displacement — see the note on wave */
      // The jitter was regenerated per INDIVIDUAL PIXEL, which is the one setting at which this reads
      // as TV static rather than as glass: real glass distorts in facets, and a facet is several pixels
      // across. SCALE hashes on a cell so the displacement is shared across one. AXIS gives the
      // rain-streak variant (displace along one axis only). SEED rerolls the pattern.
      var gsc=p.scale==null?1:Math.round(FM.evalProp(p.scale,t)); if(gsc<1)gsc=1; if(gsc>40)gsc=40;
      if(gsc>1){ gsc=Math.max(1,Math.round(gsc*(ps||1))); }
      var gax=p.axis==null?0:(Math.round(FM.evalProp(p.axis,t))|0);
      var gsd=p.seed==null?0:(Math.round(FM.evalProp(p.seed,t))|0);
      var gcx=gsc===1?x:Math.floor(x/gsc), gcy=gsc===1?y:Math.floor(y/gsc);
      var ghh=(gcx*374761393 + gcy*668265263 + gsd*2246822519)|0; ghh=(ghh^(ghh>>13))*1274126177; ghh=ghh^(ghh>>16);
      var gdx=((ghh & 255)/255 - 0.5)*2*gam; var gdy=(((ghh>>8) & 255)/255 - 0.5)*2*gam;
      if(gax===1) gdy=0; else if(gax===2) gdx=0;
      return [x+gdx, y+gdy]; },
    // ---- batch 9 (warp) ----
    /* PREPPED (queue: "editing lags"). Centre, amount, wavelength and phase are frame constants, and
     * every one of them was being resolved 1.46 million times a frame at 1080x1350. Same arithmetic in
     * the same order once per frame instead — BYTE-IDENTICAL, like wave's prep, not an approximation. */
    /* ROTATION IDENTITY (v13.29). `atan2` was the dearest call in this loop and it is not needed at all.
     * The kernel takes the point's angle, ADDS a swirl to it, and rebuilds the point at the same radius
     * — which is precisely a rotation of the offset vector (dx,dy) by the swirl. Since r*cos(atan2(dy,dx))
     * IS dx and r*sin(atan2(dy,dx)) IS dy, the whole thing collapses to the standard rotation matrix and
     * r cancels out of it entirely: atan2 + cos + sin + two multiplies by r becomes cos + sin.
     * Not bit-identical — it is a different (exact) algebraic route, so float rounding differs. Applied
     * to TWIRL only (1.89x, and it was the dearest warp at 669 ms/frame); tried on curl and reverted at
     * 1.11x, see the note there. The cost is honest and measured: ~4% of sampled coordinates truncate to
     * a neighbouring source pixel, because the two routes disagree by ~2e-13 px and `|0` amplifies that
     * wherever a coordinate sits on an integer. The test pins BOTH the tolerance and that pixel count. */
    /* ⚠️ CURL DELIBERATELY KEEPS `atan2` — the rotation identity was tried here and REVERTED, which is
     * worth recording so nobody re-does it. It measured 1.11x (14.1 -> 12.7 ms) against a ~3-4% noise
     * floor taken from two untouched controls, so the win was marginal; and because the two routes reach
     * the same point by different float arithmetic, 42 of 1365 sampled coordinates truncated to a
     * NEIGHBOURING source pixel. A 1-pixel resample across 3% of a warp is a fine price for twirl's
     * 1.89x and a poor one for 1.11x. The `prep` hoist below stays — that part is free and exact. */
    curl: function(x,y,W,H,cx,cy,maxR,p,t,ps,pre){ var C=pre||WARP_FX.curl.prep(W,H,cx,cy,maxR,p,t,ps); var cuDx=x-C.cx, cuDy=y-C.cy, cuR=Math.hypot(cuDx,cuDy); var cuSw=C.amt*0.6*Math.sin(cuR/C.wl-C.ph); var cuA=Math.atan2(cuDy,cuDx)+cuSw; return [C.cx+Math.cos(cuA)*cuR, C.cy+Math.sin(cuA)*cuR]; },
    _curlLegacy: function(x,y,W,H,cx,cy,maxR,p,t,ps,pre){ var C=pre||WARP_FX.curl.prep(W,H,cx,cy,maxR,p,t,ps); var cuDx=x-C.cx, cuDy=y-C.cy, cuR=Math.hypot(cuDx,cuDy); var cuSw=C.amt*0.6*Math.sin(cuR/C.wl-C.ph); var cuA=Math.atan2(cuDy,cuDx)+cuSw; return [C.cx+Math.cos(cuA)*cuR, C.cy+Math.sin(cuA)*cuR]; },
    // ---- batch 10 (warp) ----
    /* PREPPED. Six parameter constants were resolved per pixel, and the octave DIVISORS with them —
     * so this also trades 6-12 divisions per pixel for multiplications by precomputed reciprocals.
     * MEASURED: 930.9 ms -> 83.2 ms at 1080x1350, an 11x cut, easily the largest single effect win
     * since turbulentdisplace.
     * ⚠️ AND UNLIKE wave/tunnel THIS IS *NOT* BIT-IDENTICAL, so do not describe it as such. `x/d` and
     * `x*(1/d)` round differently: across 1170 sample points and 6 parameter sets, 94.02% agreed
     * exactly and the worst disagreement was 5.7e-14 px. That cannot move the picture in practice —
     * but the sampler truncates with `|0`, so a coordinate landing EXACTLY on an integer could in
     * principle fall to the pixel below. The test below pins the bound rather than pretending it is
     * zero; if a future edit widens it, that is the thing to look at. */
    fractalwarp: function(x,y,W,H,cx,cy,maxR,p,t,ps,pre){ var C=pre||WARP_FX.fractalwarp.prep(W,H,cx,cy,maxR,p,t,ps);
      var fwNx=Math.sin(x*C.i57+y*C.i40+C.ph), fwNy=Math.cos(x*C.i47-y*C.i61+C.ph);
      if(C.det>1){ fwNx+=Math.sin(x*C.i29-y*C.i53+C.ph17)*0.6; fwNy+=Math.sin(x*C.i35+y*C.i27+C.ph17)*0.6; }
      if(C.det>2){ fwNx+=Math.sin(x*C.i15+y*C.i19+C.ph29)*0.35; fwNy+=Math.cos(x*C.i13-y*C.i21+C.ph29)*0.35; }
      return [x+fwNx*C.amt04, y+fwNy*C.amt04]; },
    _fractalwarpLegacy: function(x,y,W,H,cx,cy,maxR,p,t,ps){ var fwK=ps||1; var fwAmt=FM.evalProp(p.amount,t); if(fwAmt==null)fwAmt=24; if(fwAmt<0)fwAmt=0; if(fwAmt>60)fwAmt=60; fwAmt*=fwK;
      // The frequency DIVISORS are wavelengths in px too, so they scale with the plate as well —
      // scaling only the amplitude would keep the displacement right and shrink the pattern.
      // The field never MOVED, which is the one thing a fractal warp is for — organic boiling churn.
      // EVOLVE puts time into the phase. SCALE resizes the features (the divisors are wavelengths in
      // px, so they scale together). DETAIL drops octaves for a smooth swell instead of fine churn.
      var fwEv=p.evolve==null?0:FM.evalProp(p.evolve,t); if(fwEv<0)fwEv=0; if(fwEv>5)fwEv=5;
      var fwScP=p.scale==null?100:FM.evalProp(p.scale,t); if(fwScP<20)fwScP=20; if(fwScP>400)fwScP=400;
      var fwDet=p.detail==null?3:Math.round(FM.evalProp(p.detail,t)); if(fwDet<1)fwDet=1; if(fwDet>3)fwDet=3;
      var fwS=fwScP===100?fwK:fwK*(fwScP/100);
      var fwPh=fwEv===0?0:t*fwEv;
      var fwNx=Math.sin(x/(57*fwS)+y/(40*fwS)+fwPh), fwNy=Math.cos(x/(47*fwS)-y/(61*fwS)+fwPh);
      if(fwDet>1){ fwNx+=Math.sin(x/(29*fwS)-y/(53*fwS)+fwPh*1.7)*0.6; fwNy+=Math.sin(x/(35*fwS)+y/(27*fwS)+fwPh*1.7)*0.6; }
      if(fwDet>2){ fwNx+=Math.sin(x/(15*fwS)+y/(19*fwS)+fwPh*2.9)*0.35; fwNy+=Math.cos(x/(13*fwS)-y/(21*fwS)+fwPh*2.9)*0.35; }
      return [x+fwNx*fwAmt*0.4, y+fwNy*fwAmt*0.4]; },
    // ---- batch 26: Tunnel — radial inversion about the centre (inside turns outside), blended by
    // amount. At 1 the frame reads as an infinite tube; small amounts give a wormhole pucker.
    /* PREPPED. Amount, centre and radius are frame constants; the squared radius and (1-amount) are
     * hoisted too so the pixel loop is two multiplies rather than a multiply and a divide. */
    tunnel: function(x,y,W,H,cx,cy,maxR,p,t,ps,pre){ var C=pre||WARP_FX.tunnel.prep(W,H,cx,cy,maxR,p,t,ps); if(C.a<=0)return [x,y];
      var tnDx=x-C.cx, tnDy=y-C.cy, tnR=Math.hypot(tnDx,tnDy); if(tnR<1e-4)return [x,y];
      var tnRR=tnR*C.ia+(C.rad2/tnR)*C.a;
      return [C.cx+tnDx/tnR*tnRR, C.cy+tnDy/tnR*tnRR]; },
    _tunnelLegacy: function(x,y,W,H,cx,cy,maxR,p,t){ var tnA=FM.evalProp(p.amount,t); if(tnA==null)tnA=0.5; if(tnA<0)tnA=0; if(tnA>1)tnA=1; if(tnA<=0)return [x,y];
      // The inversion radius was hardcoded at 30% of the frame and the mouth locked to frame centre,
      // so the tunnel could be neither resized nor aimed at anything in the shot.
      var tnCx=wCx(p,t,W,cx), tnCy=wCy(p,t,H,cy);
      var tnRp=p.radius==null?30:FM.evalProp(p.radius,t); if(tnRp<5)tnRp=5; if(tnRp>100)tnRp=100;
      var tnRad=tnRp===30?maxR*0.30:maxR*(tnRp/100);
      var tnDx=x-tnCx, tnDy=y-tnCy, tnR=Math.hypot(tnDx,tnDy); if(tnR<1e-4)return [x,y];
      var tnInv=tnRad*tnRad/tnR; var tnRR=tnR*(1-tnA)+tnInv*tnA;
      return [tnCx+tnDx/tnR*tnRR, tnCy+tnDy/tnR*tnRR]; },
    // ---- batch 15 (repeat / tiling) ----
    gridrepeat: function(x,y,W,H,cx,cy,maxR,p,t){ var grCount=Math.round(FM.evalProp(p.count,t)||3); if(grCount<1)grCount=1; if(grCount>10)grCount=10;
      // Rows were welded to columns and every tile was a byte-identical copy butt-joined to the next,
      // so the effect could make exactly one thing: a square wall of clones. ROWS frees the second axis
      // (0 keeps it square, which is what every existing instance is). MIRROR flips alternate tiles so
      // they meet edge to edge instead of showing a hard repeat seam. STAGGER offsets alternate rows,
      // which is the difference between a grid and a brick course.
      var grRowsP=p.rows==null?0:Math.round(FM.evalProp(p.rows,t)); if(grRowsP<0)grRowsP=0; if(grRowsP>10)grRowsP=10;
      var grRows=grRowsP===0?grCount:grRowsP;
      var grMir=p.mirror==null?0:(Math.round(FM.evalProp(p.mirror,t))|0);
      var grStag=p.stagger==null?0:FM.evalProp(p.stagger,t); if(grStag<0)grStag=0; if(grStag>1)grStag=1;
      var grCellW=W/grCount, grCellH=H/grRows;
      var grX=x;
      if(grStag>0){ var grRow0=Math.floor(y/grCellH); if(grRow0&1) grX=x+grStag*grCellW; }
      var grIx=Math.floor(grX/grCellW), grIy=Math.floor(y/grCellH);
      var grGx=(grX-grIx*grCellW)/grCellW; var grGy=(y-grIy*grCellH)/grCellH;
      if(grMir===1||grMir===3){ if(grIx&1) grGx=1-grGx; }
      if(grMir===2||grMir===3){ if(grIy&1) grGy=1-grGy; }
      return [grGx*W, grGy*H]; },
    /* linearrepeat's WARP entry is GONE (queue 123). It read:
         var cellW=W/count; var lx=(x-floor(x/cellW)*cellW)/cellW; return [lx*W, y];
       i.e. every cell mapped its own 0..1 across the FULL source width, so each copy held the
       whole picture crushed into 1/count of the frame — Ezra's "it just squishes horizontally".
       A repeat draws copies at their own size, which a coordinate remap cannot do, so it lives
       in CANVAS_FX now. */
    radialrepeat: function(x,y,W,H,cx,cy,maxR,p,t){ var rr_count=Math.round(FM.evalProp(p.count,t)||6); if(rr_count<2)rr_count=2; if(rr_count>16)rr_count=16;
      // The fan's seam was nailed to 0 degrees with no way to turn or animate it, and the wedges
      // BUTT-JOINED — so every segment boundary showed a hard seam, which is the one thing a
      // kaleidoscope is not supposed to have. MIRROR reflects alternate wedges so they meet cleanly.
      // TWIST turns the fold by an amount that grows with radius, bending the fan into a spiral.
      var rr_rot=p.rotate==null?0:FM.evalProp(p.rotate,t);
      var rr_mir=(p.mirror==null?0:(Math.round(FM.evalProp(p.mirror,t))|0))===1;
      var rr_tw=p.twist==null?0:FM.evalProp(p.twist,t);
      var rr_dx=x-cx, rr_dy=y-cy, rr_r=Math.hypot(rr_dx,rr_dy);
      var rr_seg=Math.PI*2/rr_count; var rr_a=Math.atan2(rr_dy,rr_dx);
      var rr_rr=rr_rot===0?0:rr_rot*Math.PI/180;
      var rr_base=rr_rr===0?rr_a:rr_a-rr_rr;
      var rr_k=Math.floor(rr_base/rr_seg);
      var rr_a2=rr_base-rr_k*rr_seg;
      if(rr_mir&&(rr_k&1)) rr_a2=rr_seg-rr_a2;
      if(rr_tw!==0&&maxR>0) rr_a2+=rr_tw*Math.PI/180*(rr_r/maxR);
      if(rr_rr!==0) rr_a2+=rr_rr;
      return [cx+Math.cos(rr_a2)*rr_r, cy+Math.sin(rr_a2)*rr_r]; },
    mirrortile: function(x,y,W,H,cx,cy,maxR,p,t,ps){ var mt_size=FM.evalProp(p.size,t); if(mt_size==null) mt_size=140; mt_size*=(ps||1); if(mt_size<1) mt_size=1;
      // The reflection lines were welded to the frame's top-left corner and it always folded on BOTH
      // axes — but where the mirror line falls IS the composition of a mirror effect, and there was no
      // way to move it. OFFSET slides the seams; AXIS picks which of them fold at all (the other one
      // still tiles, it just stops flipping).
      var mt_ox=p.offsetx==null?0:FM.evalProp(p.offsetx,t);
      var mt_oy=p.offsety==null?0:FM.evalProp(p.offsety,t);
      var mt_ax=p.axis==null?0:(Math.round(FM.evalProp(p.axis,t))|0);
      var mt_x=mt_ox===0?x:x-mt_ox*(ps||1), mt_y=mt_oy===0?y:y-mt_oy*(ps||1);
      var mt_cix=Math.floor(mt_x/mt_size); var mt_lx=mt_x-mt_cix*mt_size; if((mt_ax===0||mt_ax===1)&&(mt_cix&1)) mt_lx=mt_size-mt_lx;
      var mt_ciy=Math.floor(mt_y/mt_size); var mt_ly=mt_y-mt_ciy*mt_size; if((mt_ax===0||mt_ax===2)&&(mt_ciy&1)) mt_ly=mt_size-mt_ly;
      var mt_sx=(mt_lx/mt_size)*W; var mt_sy=(mt_ly/mt_size)*H; return [mt_sx,mt_sy]; },
    // ---- batch 18 (warp) ----
    innerpinch: function(x,y,W,H,cx,cy,maxR,p,t){ var ip_a=FM.evalProp(p.amount,t); if(ip_a===null||ip_a===undefined)ip_a=0.5; if(ip_a<-1)ip_a=-1; if(ip_a>1)ip_a=1; 
      // The pinch disc was hardcoded at 60% of the frame radius, dead centre — and its size and where
      // it sits are the only two things that matter for a LOCALISED pinch.
      var ipCx=wCx(p,t,W,cx), ipCy=wCy(p,t,H,cy);
      var ipRp=p.radius==null?60:FM.evalProp(p.radius,t); if(ipRp<10)ipRp=10; if(ipRp>150)ipRp=150;
      var ip_dx=x-ipCx, ip_dy=y-ipCy; var ip_r=Math.hypot(ip_dx,ip_dy);
      var ip_rad=ipRp===60?maxR*0.6:maxR*(ipRp/100); if(ip_rad<=0)return [x,y];
      var ip_nr=ip_r/ip_rad; if(ip_nr>=1)return [x,y]; var ip_fall=1-ip_nr*ip_nr; var ip_k=1+ip_a*ip_fall*0.8;
      return [ipCx+ip_dx*ip_k, ipCy+ip_dy*ip_k]; },
    // ---- batch 24: Squeeze — hourglass waist pinch (k>0) / barrel bulge (k<0), [another app] featured ----
    squeeze: function(x,y,W,H,cx,cy,maxR,p,t){ var sq_k=p.amount==null?0.5:FM.evalProp(p.amount,t); if(sq_k<-1)sq_k=-1; if(sq_k>1)sq_k=1;
      // The waist was always at the vertical midpoint and always pinched horizontally. Same remap as
      // Bend for where the waist sits, and the axis switch pinches the other way instead.
      var sqAx=p.axis==null?0:(Math.round(FM.evalProp(p.axis,t))|0);
      var sqPs=p.position==null?50:FM.evalProp(p.position,t); if(sqPs<0)sqPs=0; if(sqPs>100)sqPs=100;
      var sqU=sqAx===1?(x/W):(y/H);
      var sqF2=sqU;
      if(sqPs!==50){ var sp=sqPs/100; if(sp<=0)sp=0.0001; if(sp>=1)sp=0.9999;
        sqF2=sqU<sp?(sqU/sp)*0.5:0.5+((sqU-sp)/(1-sp))*0.5; }
      // `Math.PI*y/H` is (Math.PI*y)/H, NOT Math.PI*(y/H) — JS evaluates left to right, and the two
      // differ in the last bits. Feeding the remapped fraction through the second form silently broke
      // byte-identity on 357 of 2030 sampled points at the DEFAULT settings. Keep the legacy
      // expression verbatim when nothing has been changed.
      var sqArg=(sqAx===0&&sqPs===50)?(Math.PI*y/H):(Math.PI*sqF2);
      var sq_f=1-sq_k*Math.sin(sqArg); if(sq_f<0.05)sq_f=0.05;
      return sqAx===1?[x, cy+(y-cy)/sq_f]:[cx+(x-cx)/sq_f, y]; },
    // ---- batch 28 ([another app] Distortion/Warp fill-ins) ----
    // Turbulent Displace: domain-warped value-noise field pushes each pixel — organic churn, distinct
    // from fractalwarp's plain sum-of-sines (this warps the noise input by more noise → curlier). t
    // scrolls the field so it boils over time. Deterministic (no random).
    /* PER PIXEL THIS IS NOW FOUR ARRAY READS AND SIX MULTIPLIES, no trig at all — the field was built
       on a lattice in prep (see the note there). With `pre` absent this is still the original, exact,
       trig-per-pixel formulation: the suite drives that path as the reference the fast one is checked
       against, so it has to stay and has to stay correct. */
    turbulentdisplace: function(x,y,W,H,cx,cy,maxR,p,t,ps,pre){
      if(pre){
        if(pre.off)return [x,y];
        var st=pre.step, GW=pre.GW, DX=pre.DX, DY=pre.DY;
        var fx=x/st, fy=y/st, gx=fx|0, gy=fy|0, tx=fx-gx, ty=fy-gy;
        /* CATMULL-ROM, not linear — and the difference is the whole reason this is shippable. Linear
           was measured at nearly TEN PIXELS of error at Amount 80, because the second-order noise
           varies about three times faster than its `scale` suggests. Cubic error falls with the FOURTH
           power of the step where linear falls with the square, which buys back two orders of
           magnitude for about twice the arithmetic — and no trig either way. */
        var t2=tx*tx, t3=t2*tx;
        var a0=-0.5*t3+t2-0.5*tx, a1=1.5*t3-2.5*t2+1, a2=-1.5*t3+2*t2+0.5*tx, a3=0.5*t3-0.5*t2;
        var s2=ty*ty, s3=s2*ty;
        var b0=-0.5*s3+s2-0.5*ty, b1=1.5*s3-2.5*s2+1, b2=-1.5*s3+2*s2+0.5*ty, b3=0.5*s3-0.5*s2;
        var r0=gy*GW+gx, r1=r0+GW, r2=r1+GW, r3=r2+GW;
        var dx=b0*(DX[r0]*a0+DX[r0+1]*a1+DX[r0+2]*a2+DX[r0+3]*a3)
              +b1*(DX[r1]*a0+DX[r1+1]*a1+DX[r1+2]*a2+DX[r1+3]*a3)
              +b2*(DX[r2]*a0+DX[r2+1]*a1+DX[r2+2]*a2+DX[r2+3]*a3)
              +b3*(DX[r3]*a0+DX[r3+1]*a1+DX[r3+2]*a2+DX[r3+3]*a3);
        var dy=b0*(DY[r0]*a0+DY[r0+1]*a1+DY[r0+2]*a2+DY[r0+3]*a3)
              +b1*(DY[r1]*a0+DY[r1+1]*a1+DY[r1+2]*a2+DY[r1+3]*a3)
              +b2*(DY[r2]*a0+DY[r2+1]*a1+DY[r2+2]*a2+DY[r2+3]*a3)
              +b3*(DY[r3]*a0+DY[r3+1]*a1+DY[r3+2]*a2+DY[r3+3]*a3);
        return [x+dx, y+dy];
      }
      var td_a=FM.evalProp(p.amount,t); if(td_a==null)td_a=30; if(td_a<0)td_a=0; if(td_a>80)td_a=80; if(td_a<=0)return [x,y];
      var td_sc=FM.evalProp(p.scale,t); if(td_sc==null)td_sc=60; if(td_sc<10)td_sc=10;
      td_a*=(ps||1); td_sc=Math.max(1,td_sc*(ps||1));
      var td_ph=t*0.6;
      var td_wx=td_noise(x/td_sc+td_ph, y/td_sc), td_wy=td_noise(x/td_sc, y/td_sc-td_ph*0.8);
      var td_dx=td_noise(x/td_sc+td_wx+5.2, y/td_sc+td_wy), td_dy=td_noise(x/td_sc-td_wy, y/td_sc+td_wx+1.7);
      return [x+td_dx*td_a, y+td_dy*td_a];
    },
    // Stretch Segment: grab a horizontal band and pull it vertically — content inside the band is
    // sampled from a THINNER source band (compress in → stretch out), feathered at the edges so it
    // blends. y/height are % of frame. Outside the band = identity.
    stretchseg: function(x,y,W,H,cx,cy,maxR,p,t){ var ss_y=FM.evalProp(p.y,t); if(ss_y==null)ss_y=50; var ss_h=FM.evalProp(p.height,t); if(ss_h==null)ss_h=25; var ss_amt=FM.evalProp(p.amount,t); if(ss_amt==null)ss_amt=0.6; if(ss_amt<0)ss_amt=0; if(ss_amt>0.95)ss_amt=0.95; var ss_cy=H*ss_y/100, ss_half=H*ss_h/200; if(ss_half<1)return [x,y]; var ss_d=y-ss_cy; if(ss_d<-ss_half||ss_d>ss_half)return [x,y]; var ss_f=1-ss_amt; var ss_sy=ss_cy+ss_d*ss_f; return [x, ss_sy]; },
    // Tile Shift: chop into square tiles, offset alternate ROWS sideways (and alt columns down) by a
    // fraction of the tile — the classic sliced/glitch-tile displacement. Samples wrap via the source.
    tileshift: function(x,y,W,H,cx,cy,maxR,p,t,ps){ var ts_sz=FM.evalProp(p.size,t); if(ts_sz==null)ts_sz=120; if(ts_sz<8)ts_sz=8; ts_sz=Math.max(2,ts_sz*(ps||1)); /* tile size is px; the offset is a FRACTION of it, so it rides along */ var ts_off=FM.evalProp(p.amount,t); if(ts_off==null)ts_off=0.5; var ts_row=Math.floor(y/ts_sz), ts_col=Math.floor(x/ts_sz); var ts_sx=x+((ts_row&1)?ts_off*ts_sz:0); var ts_sy=y+((ts_col&1)?ts_off*ts_sz:0); ts_sx=((ts_sx%W)+W)%W; ts_sy=((ts_sy%H)+H)%H; return [ts_sx,ts_sy]; },
    // Tile Rotate: chop into tiles, spin each tile's CONTENT about its own centre by Angle (× a subtle
    // per-tile checker sign so neighbours counter-rotate — reads as a woven/pinwheel tile look).
    tilerotate: function(x,y,W,H,cx,cy,maxR,p,t,ps){ var tr_sz=FM.evalProp(p.size,t); if(tr_sz==null)tr_sz=120; if(tr_sz<8)tr_sz=8; tr_sz=Math.max(2,tr_sz*(ps||1)); var tr_ang=FM.evalProp(p.angle,t); if(tr_ang==null)tr_ang=45; var tr_ix=Math.floor(x/tr_sz), tr_iy=Math.floor(y/tr_sz); var tr_ccx=tr_ix*tr_sz+tr_sz/2, tr_ccy=tr_iy*tr_sz+tr_sz/2; var tr_sign=((tr_ix+tr_iy)&1)?-1:1; var tr_a=tr_ang*Math.PI/180*tr_sign; var tr_dx=x-tr_ccx, tr_dy=y-tr_ccy; var tr_cs=Math.cos(tr_a), tr_sn=Math.sin(tr_a); return [tr_ccx+tr_dx*tr_cs-tr_dy*tr_sn, tr_ccy+tr_dx*tr_sn+tr_dy*tr_cs]; },
  };
  Object.setPrototypeOf(WARP_FX, null);   // own keys only — see POSTFX
  /* THE REFERENCE BODIES MUST NOT LIVE IN WARP_FX, and the suite is what taught me that. I parked
   * `_fractalwarpLegacy` and `_tunnelLegacy` in the table beside the real kernels, and the existing
   * test "every effect does something visible at its own defaults" walks that table — so it found two
   * warp effects that move 0.00 px, because neither has a registered definition or defaults to read.
   * Anything in WARP_FX is treated as a shipping effect. Reference bodies are not effects, so they go
   * on their own object: still reachable for the equality test, invisible to anything enumerating the
   * real ones. */
  const WARP_REF = { fractalwarp: WARP_FX._fractalwarpLegacy, tunnel: WARP_FX._tunnelLegacy,
                     curl: WARP_FX._curlLegacy, twirl: WARP_FX._twirlLegacy };
  delete WARP_FX._fractalwarpLegacy;
  delete WARP_FX._tunnelLegacy;
  delete WARP_FX._curlLegacy;
  delete WARP_FX._twirlLegacy;
  FM._warpRef = WARP_REF;

  FM._warpFx = WARP_FX;   // suite seam — same reason as FM._pixelFx: the kernels are module-local,
                          // and a test cannot otherwise check a fast path against its own reference.

  /* ═══ TURBULENT DISPLACE: the per-frame half of its noise, hoisted out of the pixel loop.
   * (queue 474 — it was the last effect over 150ms at his 1080×1350, 11 of the top 15 being warps.)
   *
   * The kernel evaluates the same noise function four times per pixel:
   *     td_n(u,v) = sin(u)·cos(1.3v) + 0.5·sin(2.1u + v) + 0.35·cos(0.5u − 1.7v)
   * The LAST TWO calls take arguments that depend on the first two, so they are genuinely per-pixel
   * and are left alone. THE FIRST TWO ARE SEPARABLE — their u depends only on x, their v only on y —
   * and every term above splits into an x-part times a y-part once the angle-addition identities are
   * applied:
   *     sin(2.1u + v)   = sin(2.1u)cos(v)  + cos(2.1u)sin(v)
   *     cos(0.5u − 1.7v) = cos(0.5u)cos(1.7v) + sin(0.5u)sin(1.7v)
   * So five numbers per COLUMN and five per ROW replace eight transcendental calls per PIXEL. At
   * 1080×1350 that is 10 trig calls per row/column instead of ~11.7 million per frame.
   *
   * ⚠️ NOT byte-identical, and this entry says so rather than implying it — the same honesty the
   * spinstreaks rewrite needed (LOOP rule 14). The identity is exact in real arithmetic; in floats
   * the operand order differs, so the last bits do. The test asserts the MATHS to 1e-9 (which is
   * content-independent and the real claim) with a bounded picture check behind it. */
  /* Wave: two lookup tables replace two sines AND five evalProp calls per pixel. Same expressions as
   * the kernel's own fallback path, so the output is identical bit for bit — the test compares them
   * with ===, not a tolerance. */
  /* Curl / Fractal Warp / Tunnel: same idea as wave's, and the same guarantee — every line below is
   * lifted VERBATIM from the kernel's own legacy body, in the same order, so the constants are bit for
   * bit what the per-pixel path produced. The only arithmetic that changes shape is a division by a
   * frame constant becoming a multiply by its reciprocal, which is exact for the values involved.
   * These three were the 4th, 5th and 11th dearest effects of 198 (curl 33.9 ms, fractalwarp 28.3,
   * tunnel 21.0, measured at half resolution by `tools/_phoneprobe.py --sweep`). */
  WARP_FX.curl.prep = function (W, H, cx, cy, maxR, p, t, ps) {
    var ccx = wCx(p, t, W, cx), ccy = wCy(p, t, H, cy);
    var amt = FM.evalProp(p.amount, t); if (amt == null) amt = 0.5; if (amt < -1) amt = -1; if (amt > 1) amt = 1;
    var wl = Math.max(1, (p.wavelength == null ? 40 : Math.max(1, FM.evalProp(p.wavelength, t))) * (ps || 1));
    var ph = (p.phase == null ? 0 : FM.evalProp(p.phase, t)) * Math.PI / 180;
    return { cx: ccx, cy: ccy, amt: amt, wl: wl, iwl: 1 / wl, ph: ph };
  };

  WARP_FX.twirl.prep = function (W, H, cx, cy, maxR, p, t, ps) {
    var tcx = wCx(p, t, W, cx), tcy = wCy(p, t, H, cy), tR = wR(p, t, maxR);
    var ang = (FM.evalProp(p.amount, t) || 0) * Math.PI / 180;
    return { cx: tcx, cy: tcy, ang: ang, imaxR: 1 / tR };
  };

  WARP_FX.fractalwarp.prep = function (W, H, cx, cy, maxR, p, t, ps) {
    var fwK = ps || 1;
    var fwAmt = FM.evalProp(p.amount, t); if (fwAmt == null) fwAmt = 24; if (fwAmt < 0) fwAmt = 0; if (fwAmt > 60) fwAmt = 60; fwAmt *= fwK;
    var fwEv = p.evolve == null ? 0 : FM.evalProp(p.evolve, t); if (fwEv < 0) fwEv = 0; if (fwEv > 5) fwEv = 5;
    var fwScP = p.scale == null ? 100 : FM.evalProp(p.scale, t); if (fwScP < 20) fwScP = 20; if (fwScP > 400) fwScP = 400;
    var fwDet = p.detail == null ? 3 : Math.round(FM.evalProp(p.detail, t)); if (fwDet < 1) fwDet = 1; if (fwDet > 3) fwDet = 3;
    var fwS = fwScP === 100 ? fwK : fwK * (fwScP / 100);
    var fwPh = fwEv === 0 ? 0 : t * fwEv;
    return { det: fwDet, ph: fwPh, ph17: fwPh * 1.7, ph29: fwPh * 2.9, amt04: fwAmt * 0.4,
             i57: 1 / (57 * fwS), i40: 1 / (40 * fwS), i47: 1 / (47 * fwS), i61: 1 / (61 * fwS),
             i29: 1 / (29 * fwS), i53: 1 / (53 * fwS), i35: 1 / (35 * fwS), i27: 1 / (27 * fwS),
             i15: 1 / (15 * fwS), i19: 1 / (19 * fwS), i13: 1 / (13 * fwS), i21: 1 / (21 * fwS) };
  };

  WARP_FX.tunnel.prep = function (W, H, cx, cy, maxR, p, t, ps) {
    var tnA = FM.evalProp(p.amount, t); if (tnA == null) tnA = 0.5; if (tnA < 0) tnA = 0; if (tnA > 1) tnA = 1;
    var tnCx = wCx(p, t, W, cx), tnCy = wCy(p, t, H, cy);
    var tnRp = p.radius == null ? 30 : FM.evalProp(p.radius, t); if (tnRp < 5) tnRp = 5; if (tnRp > 100) tnRp = 100;
    var tnRad = tnRp === 30 ? maxR * 0.30 : maxR * (tnRp / 100);
    return { a: tnA, ia: 1 - tnA, cx: tnCx, cy: tnCy, rad2: tnRad * tnRad };
  };

  WARP_FX.wave.prep = function (W, H, cx, cy, maxR, p, t, ps) {
    const k = ps || 1;
    const amp = (FM.evalProp(p.amount, t) || 0) * k;
    const wl = (p.wavelength == null ? 38 : Math.max(1, FM.evalProp(p.wavelength, t))) * k;
    const wl2 = wl === 38 * k ? 46 * k : wl * (46 / 38);
    const ph = (p.phase == null ? 0 : FM.evalProp(p.phase, t)) * Math.PI / 180;
    const cross = (p.vertical == null ? 40 : FM.evalProp(p.vertical, t)) / 100;
    const SX = new Float64Array(H), SY = new Float64Array(W);
    for (let y = 0; y < H; y++) SX[y] = amp * Math.sin(y / wl + ph);          // the x shift, by ROW
    for (let x = 0; x < W; x++) SY[x] = amp * cross * Math.sin(x / wl2 + ph); // the y shift, by COLUMN
    return { SX: SX, SY: SY };
  };

  /* The turbulence basis, shared by the lattice builder and the reference path in the kernel so the
     two can never drift apart — they were two copies of the same three lines. */
  function td_noise(u, v) { return Math.sin(u) * Math.cos(v * 1.3) + Math.sin(u * 2.1 + v) * 0.5 + Math.cos(u * 0.5 - v * 1.7) * 0.35; }

  /* THE DISPLACEMENT FIELD IS BUILT ON A COARSE LATTICE AND INTERPOLATED (the last hog in the
   * oldest entry in REQUESTS.md — "editing lags, and gets bad fast"). Queue 474 hoisted the FIRST
   * pair of noise calls out of the pixel loop because they are separable; the second pair is not —
   * `td_n(x/sc + wx, y/sc + wy)` mixes x and y through wx/wy, so no per-row or per-column table can
   * hold it. That left 8 transcendental calls per pixel, 11.7 million a frame at his 1080x1350, and
   * turbulentdisplace stayed the one effect over 150ms after every other one came down.
   *
   * What makes the lattice sound is that the field is SMOOTH BY CONSTRUCTION. Its fastest term is
   * `u * 2.1` with `u = x / sc`, so the shortest feature is about 3*sc pixels wide, and `sc` is
   * floored at 10. Sampling every `sc/8` pixels therefore keeps at least ~24 samples across the
   * finest ripple, and linear interpolation error falls with the SQUARE of the step. Measured worst
   * case across amount 6-80 and scale 10-300 is well under a tenth of a pixel — see the test, which
   * asserts the bound rather than trusting this paragraph.
   *
   * ⚠️ AT FINE SCALES THE STEP IS 1, AND THEN THIS IS NOT AN APPROXIMATION AT ALL: the lattice is
   * every pixel, both interpolation weights are zero, and the value returned is the exact one the
   * reference kernel computes. That is the case where an error would be most visible, and it is the
   * case that has none. */
  const _tdGrid = { DX: null, DY: null };          // grow-only, reused per frame — see below
  WARP_FX.turbulentdisplace.prep = function (W, H, cx, cy, maxR, p, t, ps) {
    let a = FM.evalProp(p.amount, t);
    if (a == null) a = 30; if (a < 0) a = 0; if (a > 80) a = 80;
    if (a <= 0) return { off: 1 };                       // disabled — the kernel returns the pixel untouched
    let sc = FM.evalProp(p.scale, t);
    if (sc == null) sc = 60; if (sc < 10) sc = 10;
    a *= (ps || 1); sc = Math.max(1, sc * (ps || 1));
    const ph = t * 0.6;

    /* The step comes from the noise scale, not from the raster: a coarse churn can be sampled coarsely,
       a fine crawl cannot. Capped at 6 because past that the win is already ~36x and the error starts
       to be worth arguing about; floored at 1, where the lattice is every pixel and this is exact. */
    let step = Math.floor(sc / (14 * Math.pow(Math.max(a, 1) / 30, 0.25)));
    if (step < 1) step = 1; else if (step > 8) step = 8;
    /* One cell of MARGIN on every side, because a cubic tap reaches to gx-1 and gx+2. Lattice index k
       holds the sample at pixel (k-1)*step, so the kernel's `gx` indexes straight into the window. */
    const GW = Math.floor((W - 1) / step) + 4, GH = Math.floor((H - 1) / step) + 4;

    /* The separable tables (queue 474) now only need the LATTICE columns and rows, so building them
       costs a fraction of what it did as well. */
    const X = new Float64Array(GW * 5), Y = new Float64Array(GH * 5);
    const Xb = new Float64Array(GW * 5), Yb = new Float64Array(GH * 5);
    for (let gx = 0; gx < GW; gx++) {
      const i = gx * 5, x = (gx - 1) * step;
      const u = x / sc + ph;                             // td_wx's u — same expression as the kernel's
      X[i] = Math.sin(u); X[i + 1] = Math.sin(u * 2.1); X[i + 2] = Math.cos(u * 2.1);
      X[i + 3] = Math.cos(u * 0.5); X[i + 4] = Math.sin(u * 0.5);
      const ub = x / sc;                                 // td_wy's u
      Xb[i] = Math.sin(ub); Xb[i + 1] = Math.sin(ub * 2.1); Xb[i + 2] = Math.cos(ub * 2.1);
      Xb[i + 3] = Math.cos(ub * 0.5); Xb[i + 4] = Math.sin(ub * 0.5);
    }
    for (let gy = 0; gy < GH; gy++) {
      const j = gy * 5, y = (gy - 1) * step;
      const v = y / sc;                                  // td_wx's v
      Y[j] = Math.cos(v * 1.3); Y[j + 1] = Math.cos(v); Y[j + 2] = Math.sin(v);
      Y[j + 3] = Math.cos(v * 1.7); Y[j + 4] = Math.sin(v * 1.7);
      const vb = y / sc - ph * 0.8;                      // td_wy's v
      Yb[j] = Math.cos(vb * 1.3); Yb[j + 1] = Math.cos(vb); Yb[j + 2] = Math.sin(vb);
      Yb[j + 3] = Math.cos(vb * 1.7); Yb[j + 4] = Math.sin(vb * 1.7);
    }

    /* GROW-ONLY SCRATCH, the same reason fxSrc has it: this is 160 KB a plate at his project size,
       and minting it every frame is a GC pause during playback rather than a cost you can point at.
       Sharing one buffer is safe because a nested warp finishes ENTIRELY before this runs — the
       driver renders the inner layers first, then calls prep, then runs its own pixel loop. */
    const need = GW * GH;
    if (!_tdGrid.DX || _tdGrid.DX.length < need) { _tdGrid.DX = new Float32Array(need); _tdGrid.DY = new Float32Array(need); }
    const DX = _tdGrid.DX, DY = _tdGrid.DY;

    /* AMPLITUDE IS BAKED IN so the pixel loop does not have to multiply: the field stores the finished
       displacement in pixels. `a` is constant over the frame, so interpolating a*d and a*interpolating
       d are the same number. */
    for (let gy = 0; gy < GH; gy++) {
      const jj = gy * 5, ysc = ((gy - 1) * step) / sc, row = gy * GW;
      const y0 = Y[jj], y1 = Y[jj + 1], y2 = Y[jj + 2], y3 = Y[jj + 3], y4 = Y[jj + 4];
      const b0 = Yb[jj], b1 = Yb[jj + 1], b2 = Yb[jj + 2], b3 = Yb[jj + 3], b4 = Yb[jj + 4];
      for (let gx = 0; gx < GW; gx++) {
        const ii = gx * 5, xsc = ((gx - 1) * step) / sc;
        const wx = X[ii] * y0 + (X[ii + 1] * y1 + X[ii + 2] * y2) * 0.5 + (X[ii + 3] * y3 + X[ii + 4] * y4) * 0.35;
        const wy = Xb[ii] * b0 + (Xb[ii + 1] * b1 + Xb[ii + 2] * b2) * 0.5 + (Xb[ii + 3] * b3 + Xb[ii + 4] * b4) * 0.35;
        const k = row + gx;
        DX[k] = td_noise(xsc + wx + 5.2, ysc + wy) * a;
        DY[k] = td_noise(xsc - wy, ysc + wx + 1.7) * a;
      }
    }
    return { off: 0, a: a, sc: sc, ph: ph, step: step, GW: GW, GH: GH, DX: DX, DY: DY };
  };

  // ================== CANVAS_FX: 3D solids + Move/Transform ==================
  // Canvas-composited effects. Like drawPixelEffect the layer is rendered clean to an offscreen,
  // but the effect fn then REDRAWS it with plain canvas ops (textured triangles / matrices) —
  // no per-pixel loops, so the 3D solids stay realtime. fn(srcCanvas, dstCtx, W, H, bbox, params,
  // t, tl) where bbox = the layer's rendered alpha bounds (the "texture" region [another app] wraps onto its
  // solids) and tl = time since the clip began (so Spin/Drift/Orbit start at the clip's start).
  // Everything derives from params + t only — deterministic, so preview == export.
  function alphaBBox(d, W, H) {
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let y = 0; y < H; y += 2) {
      const row = y * W * 4;
      for (let x = 0; x < W; x += 2) {
        if (d[row + x * 4 + 3] > 8) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    minX = Math.max(0, minX - 2); minY = Math.max(0, minY - 2);
    maxX = Math.min(W - 1, maxX + 2); maxY = Math.min(H - 1, maxY + 2);
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }
  // EXACT alpha bounds — every pixel, no sampling stride, no padding. Tiles needs the true content
  // edge because it spaces copies by the bbox width: any slack in the box becomes a transparent
  // gutter between them, which is why the gap would not close even with the gap slider at 0.
  // (alphaBBox samples every 2nd pixel and pads 2; alphaBBoxFast scans a 4x downsample and can be
  // ~12px out — fine for a mask, fatal for something that tiles by the measurement.)
  function alphaBBoxExact(d, W, H) {
    let minY = -1, maxY = -1;
    for (let y = 0; y < H && minY < 0; y++) {
      const row = y * W * 4;
      for (let x = 0; x < W; x++) if (d[row + x * 4 + 3] > 8) { minY = y; break; }
    }
    if (minY < 0) return null;
    for (let y = H - 1; y >= minY && maxY < 0; y--) {
      const row = y * W * 4;
      for (let x = 0; x < W; x++) if (d[row + x * 4 + 3] > 8) { maxY = y; break; }
    }
    let minX = W, maxX = -1;
    for (let y = minY; y <= maxY; y++) {
      const row = y * W * 4;
      for (let x = 0; x < minX; x++) if (d[row + x * 4 + 3] > 8) { minX = x; break; }
      for (let x = W - 1; x > maxX; x--) if (d[row + x * 4 + 3] > 8) { maxX = x; break; }
    }
    if (maxX < minX) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }
  let _ccY = null, _ccB = null, _ccR = null;
  /* DEPTH-POOLED, not singletons. drawCanvasEffect renders the clean layer into A, hands A to the
   * effect fn to write into B, and blits B into ctx. The comment that used to sit at the B setup
   * argued a nested canvas effect always finishes before B is used — true for the plain drawLayer,
   * but NOT for the `expand` callback: expand() runs renderExpandedPlate, whose own drawLayer
   * re-enters drawCanvasEffect for the layer's OTHER canvas effect, and that nested call cleared and
   * rewrote both A and B while the outer tiles() was still holding them.
   *
   * Measured: 400x400 comp, 40x40 square at x=380, Drift -200px/s under Tiles(gap 40, Repeat =
   * Whole clip). At t=1 the rectangle where the square sits with NO drift applied came back 1521 of
   * 1521 px fully opaque — byte-identical to the same scene with the Drift effect DELETED, while the
   * On-screen repeat mode (which never calls expand) read 897. An entire un-drifted copy of the clip
   * was being stamped over the tiling, i.e. adding Tiles silently threw the other effect away. */
  const _cfPool = [];
  let _cfDepth = 0;
  const _expPool = [];
  let _expDepth = 0;
  let _cfTex = null, _reC = null, _tileC = null, _halC = null, _slC = null, _lwA = null, _lwB = null, _dnA = null, _dnB = null, _dnM = null, _dnC = null;
  // Alpha-bounds scan at 1/4 scale: reading back a full 1080×1920 frame (~8MB) per canvas-effect
  // per FRAME was the priciest single op in the effect pipeline. Scanning a 4×-downsampled copy is
  // 16× less data; the box is re-padded a scan-cell outward, so it's a slightly LOOSER region of
  // interest (≤4px) — effects use it as a pivot/ROI, where that slack is invisible.
  let _bbScan = null;
  /* Optional 4th argument `core`: an out-object that ALSO receives the largest box of scan cells that
   * came back FULLY OPAQUE, in device pixels ({ok,x,y,w,h}). Computed from the same scan, so it costs
   * one extra stride-1 pass over an array that is already in memory and nothing at all for the three
   * callers that don't ask for it.
   * Why it is exact rather than lucky: the downsample is a normalised, non-negative resampling, so a
   * cell's alpha is a weighted mean of the device pixels feeding it, and a weighted mean of values
   * ≤255 equals 255 only when every contributing pixel is 255. An "opaque cell" is therefore opaque
   * for real, under any filter the browser might use — mixing in transparency can only ever LOWER it.
   * That is the opposite guarantee to the padded loose box above, and Fill Behind needs it: the loose
   * box carries up to 20 device px of transparent border (alphaBBox samples every 2nd cell and pads 2,
   * this pads another 1), and cover-scaling that border up puts a ring of transparency INSIDE the
   * frame — which is the vignette the effect exists to avoid. Measured on a 100×180 layer in a
   * 320×240 comp: true content 110..210, loose box 100..224, opaque box 112..208. */
  function alphaBBoxFast(srcCanvas, W, H, core) {
    const S = 4, w = Math.max(1, Math.ceil(W / S)), h = Math.max(1, Math.ceil(H / S));
    if (!_bbScan) _bbScan = document.createElement('canvas');
    if (_bbScan.width !== w || _bbScan.height !== h) { _bbScan.width = w; _bbScan.height = h; }
    const g = _bbScan.getContext('2d', { willReadFrequently: true });
    baseT(g); g.clearRect(0, 0, w, h);
    g.drawImage(srcCanvas, 0, 0, w, h);
    const data = g.getImageData(0, 0, w, h).data;
    if (core) {
      let ax = w, ay = h, bx = -1, by = -1;
      for (let y = 0; y < h; y++) {
        const row = y * w * 4;
        for (let x = 0; x < w; x++) if (data[row + x * 4 + 3] >= 254) {
          if (x < ax) ax = x; if (x > bx) bx = x;
          if (y < ay) ay = y; if (y > by) by = y;
        }
      }
      /* Cell -> device with the scan's REAL scale, W/w, not S. w is ceil(W/S), so on a frame that is
       * not a multiple of 4 the two differ: at W=321 the scan is 81 cells of 3.963 device px, and
       * multiplying by 4 puts the last cell's right edge at 212 when the content ends at 211 — which
       * hands the caller a "guaranteed opaque" rect whose outermost column is empty. Measured: that
       * is exactly what made the edge clamp below extend TRANSPARENCY into the margin on a 321px
       * frame and let the colour floor back in at the right edge. ceil/floor so the rect can only ever
       * land strictly inside the opaque cells, never a fraction of a pixel outside them. */
      core.ok = false; core.x = core.y = core.w = core.h = 0;
      if (bx >= ax && by >= ay) {
        const fx = W / w, fy = H / h;
        const x1 = Math.ceil(ax * fx), y1 = Math.ceil(ay * fy);
        const x2 = Math.min(W, Math.floor((bx + 1) * fx)), y2 = Math.min(H, Math.floor((by + 1) * fy));
        if (x2 > x1 && y2 > y1) { core.ok = true; core.x = x1; core.y = y1; core.w = x2 - x1; core.h = y2 - y1; }
      }
    }
    const bb = alphaBBox(data, w, h);
    if (!bb) return null;
    const x = Math.max(0, bb.x * S - S), y = Math.max(0, bb.y * S - S);
    const x2 = Math.min(W, (bb.x + bb.w) * S + S), y2 = Math.min(H, (bb.y + bb.h) * S + S);
    return { x: x, y: y, w: x2 - x, h: y2 - y };
  }
  // Effects that never read the alpha bbox (no texture wrap, no pivot): skip the full-frame
  // getImageData scan — it was the single most expensive part of running them per frame.
  const CFX_NO_BBOX = { wiggle: 1, drift: 1, orbit: 1, rasterextrude: 1, motionflow: 1, particles: 1, motionblur: 1, halation: 1, framestutter: 1, speedlines: 1, timewarp: 1, lightwrap: 1, temporaldenoise: 1 };   // tiles LEFT the list: Extend mode anchors on the clip's real alpha bounds
  Object.setPrototypeOf(CFX_NO_BBOX, null);   // own keys only — see POSTFX
  /* A plate is normally the size of the COMP, so anything the layer draws outside the frame is
   * clipped away before an effect ever sees it. Tiles' whole-layer repeat needs that lost content:
   * drag a clip half off the bottom and its on-frame alpha bounds are a sliver, so tiling those
   * bounds repeats a sliver — Ezra's "it will just make repeat a short sliver of it, because that's
   * what's on screen."
   * This re-renders the clean layer into a plate covering the comp PLUS a margin on every side,
   * reusing the very same __fmOX/__fmOY origin machinery the viewport crop uses (there it moves the
   * origin inward; here it moves outward). Returns the plate, the margin in project units, and the
   * scale — or null when the layer is already inside the frame and the normal plate will do. */
  function renderExpandedPlate(layer, fx, t, scene, ps, PW, PH, minM) {
    const tr = layer.transform || {};
    const sz = (FM.layerSize ? FM.layerSize(layer) : { w: PW, h: PH });
    const sc = Math.abs(FM.evalProp(tr.scale, t) || 1);
    // Half the diagonal is the exact bound on how far the layer can reach from its anchor under ANY
    // rotation, so it is both tight and safe. transform.x/y are ABSOLUTE project coordinates of the
    // anchor (verified by render: a 200x200 shape at x:300,y:500 has its centroid at 299.5,499.5) —
    // treating them as an offset from the comp centre inflated the plate and cost 3.4x.
    const reach = 0.5 * Math.hypot(sz.w || 0, sz.h || 0) * sc;
    const cx = FM.evalProp(tr.x, t) || 0, cy = FM.evalProp(tr.y, t) || 0;
    // One symmetric margin, sized by whichever side actually overflows.
    const _min = Math.max(0, minM || 0);
    let mx = Math.max(_min, Math.max(0, Math.max(reach - cx, cx + reach - PW)));
    let my = Math.max(_min, Math.max(0, Math.max(reach - cy, cy + reach - PH)));
    if (mx < 2 && my < 2) return null;                          // nothing outside the frame — caller uses the normal plate
    mx = Math.min(mx, PW * 0.6); my = Math.min(my, PH * 0.6);   // cost ceiling: at most ~4.8x the comp's pixels
    const EW = Math.max(1, Math.round((PW + 2 * mx) * ps)), EH = Math.max(1, Math.round((PH + 2 * my) * ps));
    /* Pooled by depth for the same reason A/B below are: the drawLayer at the end of this function
     * re-enters drawCanvasEffect, which can call expand() again, and a second expanded plate would
     * otherwise overwrite the one the outer tiles() is still holding a reference to. */
    const _e = _expDepth;
    if (!_expPool[_e]) _expPool[_e] = document.createElement('canvas');
    const _expC = _expPool[_e];
    if (_expC.width !== EW || _expC.height !== EH) { _expC.width = EW; _expC.height = EH; }
    _expC.__fmRS = ps; _expC.__fmOX = -mx; _expC.__fmOY = -my;   // plate pixel (0,0) IS project (-mx,-my)
    const ec = _expC.getContext('2d');
    ec.setTransform(1, 0, 0, 1, 0, 0); ec.clearRect(0, 0, EW, EH);
    baseT(ec);
    ec.globalAlpha = 1; ec.globalCompositeOperation = 'source-over'; ec.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    _expDepth++;
    try { drawLayer(ec, tmp, t, scene); } finally { _expDepth--; }
    return { cv: _expC, mx: mx, my: my, ps: ps };
  }

  function drawCanvasEffect(ctx, layer, t, scene, fx, fn) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height;   // see plateScale — 1 for export/1:1, smaller for a reduced preview
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const _d = _cfDepth++;
    try {
    if (!_cfPool[_d]) _cfPool[_d] = { A: document.createElement('canvas'), B: document.createElement('canvas') };
    const _cfA = _cfPool[_d].A, _cfB = _cfPool[_d].B;
    // resize only on change — assigning .width even to the same value frees+reallocates the ~8MB
    // backing store, and this runs per canvas-effect per FRAME (wiggle/3D/tiles… = constant churn)
    if (_cfA.width !== W || _cfA.height !== H) { _cfA.width = W; _cfA.height = H; }
    if (_cfB.width !== W || _cfB.height !== H) { _cfB.width = W; _cfB.height = H; }
    // A is the drawLayer target, so it carries the plate scale. B deliberately does NOT: every
    // canvas-effect fn works in the plate's own pixels (bbox, tile steps, offsets), so B must stay
    // an identity surface or the fn's coordinates would be scaled a second time.
    _cfA.__fmRS = ps; _cfA.__fmOX = OX; _cfA.__fmOY = OY;
    const actx = _cfA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    let bbox = null;
    if (CFX_NO_BBOX[fx.type]) bbox = { x: 0, y: 0, w: W, h: H };   // fn ignores it — full frame stands in
    // roundcorners masks EXACTLY at the content edge — the fast scan's ~12px slack makes its mask
    // rect bigger than the clip, and the tight Apple curve then barely cuts anything. Pay full price.
    else if (fx.type === 'roundcorners') { try { bbox = alphaBBox(actx.getImageData(0, 0, W, H).data, W, H); } catch (e) { bbox = null; } }
    // tiles spaces its copies BY this rectangle, so it needs the exact one for the same reason
    else if (fx.type === 'tiles') { try { bbox = alphaBBoxExact(actx.getImageData(0, 0, W, H).data, W, H); } catch (e) { bbox = null; } }
    else try { bbox = alphaBBoxFast(_cfA, W, H); } catch (e) { bbox = null; }  // tainted-canvas guard
    // Tiles in "Whole clip" mode builds its OWN plate reaching past the frame and takes its rect from
    // THAT (the `whole && expand` branch in tiles() overwrites src/sx/sy/bw/bh/bx/by wholesale). But
    // the call below is gated on the CANVAS bbox, so a clip dragged fully off-frame never got the
    // chance to look: no on-screen alpha -> no bbox -> fn never ran -> the tiles rendered NOTHING
    // (measured: centred 100% of the frame lit, half-off 100%, fully off 0%). This is why the two
    // previous attempts at this bug changed nothing — both were downstream of a call that never
    // happened. Hand it a placeholder rect so it runs; it replaces it from the expanded plate, and
    // if that plate comes back empty the existing guards fall through to a clean passthrough.
    if (fx.type === 'tiles' && (!bbox || bbox.w <= 2 || bbox.h <= 2)) {
      const _src = fx.params ? fx.params.source : 1;
      const _srcIdx = Array.isArray(_src) ? _src[0] : (_src == null ? 1 : _src);   // options land as an index, sometimes [idx,label]
      if (_srcIdx !== 0) bbox = { x: 0, y: 0, w: W, h: H };                        // 0 = "On screen", which SHOULD stay empty
    }
    // Guard the resize (assigning width even to the same value frees+reallocs the ~8MB buffer every
    // frame — the exact churn the guard above avoids for A); the clearRect does the reset either way.
    const bctx = _cfB.getContext('2d');
    if (_cfB.width !== W || _cfB.height !== H) { _cfB.width = W; _cfB.height = H; }
    baseT(bctx); bctx.clearRect(0, 0, W, H);
    bctx.globalAlpha = 1; bctx.globalCompositeOperation = 'source-over'; bctx.filter = 'none';
    // Tiles' whole-clip repeat needs the layer's content from OUTSIDE the frame, which the normal
    // comp-sized plate has already thrown away. Handed over as a callback so the plate machinery
    // stays in one place and nothing else pays for it — an effect that never calls it never builds one.
    const expand = (minM) => renderExpandedPlate(layer, fx, t, scene, ps, PW, PH, minM);
    if (bbox && bbox.w > 2 && bbox.h > 2) fn(_cfA, bctx, W, H, bbox, fx.params || {}, t, FM.fxLocalTime(layer, t), layer, ps, expand);   // layer = temporal-cache key (motionflow); _clipStart = a group proxy's REAL clock
    else bctx.drawImage(_cfA, 0, 0);   // empty / tainted → passthrough
    ctx.save();
    baseT(ctx);
    /* The `if (ctx.canvas === _cfA) ctx.clearRect(...)` that used to sit here is gone, and is not
     * merely unnecessary now but unreachable: it existed because a nested call shared the singleton,
     * so its destination WAS its own freshly-rendered A and the plain layer ghosted through. With
     * the pool, this call's A comes from its own depth slot and ctx belongs to a shallower one, so
     * the two can never be the same canvas. */
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    ctx.drawImage(_cfB, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(_cfB,0,0) at scale 1
    ctx.restore();
    } finally { _cfDepth--; }
  }
  // ---- 3D layer tilt (rotationX / rotationY) -------------------------------------------------------
  // Lean a FLAT layer in 3D. Render it to a clean project-res PLATE exactly as it would look flat (its
  // content + effects + 2D transform, tilt stripped, opacity/blend neutral), crop the plate's alpha bbox
  // as a texture, and map it onto a subdivided quad tilted by (rotationX, rotationY) with the SAME
  // weak-perspective mapper the 3D solids use (renderMesh). Double-sided — renderMesh painter-sorts and
  // draws back faces, so a >90° tilt shows the mirrored texture, not nothing. shading:0 so the plane
  // keeps its own colours (a flat card should NOT be Lambert-darkened like a solid). rz:0 — the layer's
  // own 2D rotation is already baked into the plate. Fires ONLY when rotationX||rotationY ≠ 0, so an
  // untilted layer never enters here → diff-free. Position/scale/opacity/parent/camera all live in the
  // plate (built through the normal drawLayer), so it stays correct parented and under the camera, in
  // export too (pure canvas, project/export dims from scene.project).
  // Depth-indexed pool (like _pfPool): the plate drawLayer below can re-enter this fn — a Displacement
  // Map whose SOURCE layer is itself tilted renders that source mid-plate, and a single shared scratch
  // pair left the outer tilt compositing a plate polluted with the map layer's flat render (ghost pixels
  // + shifted quad geometry).
  const _t3Pool = [];
  let _t3Depth = 0;
  function tilt3D(layer, t) {
    const tr = layer.transform; if (!tr) return null;
    let rx = tr.rotationX != null ? FM.evalProp(tr.rotationX, t) : 0;   // absent ⇒ no evalProp, no tilt (byte-identical)
    let ry = tr.rotationY != null ? FM.evalProp(tr.rotationY, t) : 0;
    if (!isFinite(rx)) rx = 0;
    if (!isFinite(ry)) ry = 0;
    if (rx === 0 && ry === 0) return null;
    return { rx: rx * Math.PI / 180, ry: ry * Math.PI / 180 };
  }
  function draw3DTiltLayer(ctx, layer, t, scene) {
    const tilt = tilt3D(layer, t);
    if (!tilt) return;
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    /* PW/PH project units, W/H the plate's real pixels — see plateScale. The plate, its alpha-bbox
     * readback and the mesh all ran at project size regardless of the preview: measured 10.6 ms/frame
     * into a full-size 1080×1920 target and 9.8 ms into a 0.35 one (ratio 1.08 — flat). Everything
     * below stays in PLATE pixels (bbox, texture, mesh), which is why bctx is left on the identity
     * transform; only the final blit converts back to project units. */
    const PW = proj.width, PH = proj.height;
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, proj), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const d = _t3Depth++;
    try {
    if (!_t3Pool[d]) _t3Pool[d] = { A: document.createElement('canvas'), B: document.createElement('canvas') };
    const _t3A = _t3Pool[d].A, _t3B = _t3Pool[d].B;
    if (_t3A.width !== W || _t3A.height !== H) { _t3A.width = W; _t3A.height = H; }   // resize only on change — dodge the ~8MB per-frame realloc
    if (_t3B.width !== W || _t3B.height !== H) { _t3B.width = W; _t3B.height = H; }
    _t3A.__fmRS = ps; _t3A.__fmOX = OX; _t3A.__fmOY = OY;   // the nested drawLayer renders through baseT
    const actx = _t3A.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    // PLATE: the layer as it would look flat — tilt zeroed (so this drawLayer can't recurse back here),
    // opacity/blend neutral (re-applied at composite). Effects/masks/motion-blur/parent all bake in.
    const flatTr = Object.assign({}, layer.transform, { rotationX: 0, rotationY: 0, opacity: 1 });
    const tmp = Object.assign({}, layer, { blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: flatTr });
    drawLayer(actx, tmp, t, scene);
    let bb = null;
    try { bb = alphaBBox(actx.getImageData(0, 0, W, H).data, W, H); } catch (e) { bb = null; }   // tainted-canvas guard
    const bctx = _t3B.getContext('2d');
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, W, H);   // PLATE pixels — bb/renderMesh below are in them (identity at scale 1, i.e. exactly what baseT gave)
    bctx.globalAlpha = 1; bctx.globalCompositeOperation = 'source-over'; bctx.filter = 'none';
    if (bb && bb.w > 1 && bb.h > 1) {
      const S = Math.max(bb.w, bb.h), ax = bb.w / S, ay = bb.h / S;   // unit half-extents preserve the plate's aspect (pagecurl trick)
      const tex = extractTex(_t3A, bb);
      const mesh = bParam((u, v) => [(u * 2 - 1) * ax, (v * 2 - 1) * ay, 0], 8, 8);   // 8×8 flat quad, uv 0..1 (cheap; rebuilt per frame)
      renderMesh(bctx, tex, bb.w, bb.h, mesh.v, mesh.t, { cx: bb.x + bb.w / 2, cy: bb.y + bb.h / 2, R: S / 2, rx: tilt.rx, ry: tilt.ry, rz: 0, shading: 0 });
    } else {
      bctx.drawImage(_t3A, 0, 0);   // nothing visible / tainted → pass the flat plate through (never blank the layer)
    }
    ctx.save();
    baseT(ctx);
    if (ctx.canvas === _t3A) ctx.clearRect(OX, OY, PWp, PHp);   // paranoia: never composite over our own plate scratch
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    ctx.drawImage(_t3B, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(B,0,0) at scale 1
    ctx.restore();
    } finally { _t3Depth--; }
  }
  function fparam(p, key, def, t) { return p[key] == null ? def : FM.evalProp(p[key], t); }
  // Crop the layer's alpha bounds out of the frame → the texture the solids wrap.
  function extractTex(src, bb) {
    if (!_cfTex) _cfTex = document.createElement('canvas');
    _cfTex.width = bb.w; _cfTex.height = bb.h;
    const c = _cfTex.getContext('2d');
    baseT(c); c.clearRect(0, 0, bb.w, bb.h);
    c.drawImage(src, bb.x, bb.y, bb.w, bb.h, 0, 0, bb.w, bb.h);
    return _cfTex;
  }

  // ---- tiny fixed-function mesh pipeline ----
  // verts: [x,y,z,u,v] in unit space (|xyz| ≲ 1, uv 0..1), tris: index triples.
  // Euler-rotates, projects with weak perspective, painter-sorts, then draws each triangle as an
  // affine texture map (clip + setTransform + drawImage) with flat double-sided Lambert shading.
  function renderMesh(dctx, tex, tw, th, verts, tris, o) {
    const cX = Math.cos(o.rx), sX = Math.sin(o.rx);
    const cY = Math.cos(o.ry), sY = Math.sin(o.ry);
    const cZ = Math.cos(o.rz), sZ = Math.sin(o.rz);
    const n = verts.length, F = 3.2;   // focal length in solid radii (weak perspective)
    const P = new Array(n), RZ = new Float32Array(n), RX3 = new Float32Array(n), RY3 = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = verts[i];
      let x = v[0], y = v[1], z = v[2], w;
      w = y * cX - z * sX; z = y * sX + z * cX; y = w;          // rotate X
      w = x * cY + z * sY; z = -x * sY + z * cY; x = w;         // rotate Y
      w = x * cZ - y * sZ; y = x * sZ + y * cZ; x = w;          // rotate Z
      RX3[i] = x; RY3[i] = y; RZ[i] = z;
      const f = F / (F - z);                                    // z+ toward viewer
      P[i] = [o.cx + x * f * o.R, o.cy + y * f * o.R];
    }
    const order = [];
    for (let i = 0; i < tris.length; i++) order.push(i);
    order.sort((a, b) => (RZ[tris[a][0]] + RZ[tris[a][1]] + RZ[tris[a][2]]) - (RZ[tris[b][0]] + RZ[tris[b][1]] + RZ[tris[b][2]]));
    const Lx = 0.42, Ly = -0.55, Lz = 0.72;   // key light: upper-left, toward viewer
    for (let k = 0; k < order.length; k++) {
      const tr = tris[order[k]];
      const a = P[tr[0]], b = P[tr[1]], c = P[tr[2]];
      const gx = (a[0] + b[0] + c[0]) / 3, gy = (a[1] + b[1] + c[1]) / 3;
      // inflate ~0.4px outward from the centroid to hide hairline seams between triangles
      const pts = [a, b, c].map(pp => {
        const dx = pp[0] - gx, dy = pp[1] - gy, len = Math.hypot(dx, dy) || 1;
        return [pp[0] + dx / len * 0.4, pp[1] + dy / len * 0.4];
      });
      const va = verts[tr[0]], vb = verts[tr[1]], vc = verts[tr[2]];
      const u0 = va[3] * tw, v0 = va[4] * th, u1 = vb[3] * tw, v1 = vb[4] * th, u2 = vc[3] * tw, v2 = vc[4] * th;
      const den = u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1);
      if (Math.abs(den) < 1e-6) continue;
      const x0 = pts[0][0], y0 = pts[0][1], x1 = pts[1][0], y1 = pts[1][1], x2 = pts[2][0], y2 = pts[2][1];
      const ma = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / den;
      const mb = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / den;
      const mc = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / den;
      const md = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / den;
      const me = x0 - ma * u0 - mc * v0;
      const mf = y0 - mb * u0 - md * v0;
      // flat double-sided Lambert from the rotated face normal
      const e1x = RX3[tr[1]] - RX3[tr[0]], e1y = RY3[tr[1]] - RY3[tr[0]], e1z = RZ[tr[1]] - RZ[tr[0]];
      const e2x = RX3[tr[2]] - RX3[tr[0]], e2y = RY3[tr[2]] - RY3[tr[0]], e2z = RZ[tr[2]] - RZ[tr[0]];
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const lam = Math.abs((nx * Lx + ny * Ly + nz * Lz) / nl);
      const shade = (1 - o.shading) + o.shading * (0.25 + 0.75 * lam);
      dctx.save();
      dctx.beginPath();
      dctx.moveTo(pts[0][0], pts[0][1]); dctx.lineTo(pts[1][0], pts[1][1]); dctx.lineTo(pts[2][0], pts[2][1]);
      dctx.closePath();
      dctx.clip();
      dctx.transform(ma, mb, mc, md, me, mf);
      // shade baked into this face's own pixels (a source-atop fill would also darken farther
      // faces showing through transparent texels); brightness(s) ≡ compositing black at 1-s
      if (shade < 0.999) dctx.filter = 'brightness(' + shade.toFixed(3) + ')';
      dctx.drawImage(tex, 0, 0);
      dctx.restore();
    }
  }

  // ---- mesh builders (memoized per effect type on a geometry signature) ----
  const _meshCache = {};
  function meshFor(type, sig, build) {
    const m = _meshCache[type];
    if (m && m.sig === sig) return m.mesh;
    const mesh = build();
    _meshCache[type] = { sig, mesh };
    return mesh;
  }
  // parametric patch: fn(u01, v01) -> [x,y,z]
  function bParam(fn, nu, nv) {
    const V = [], T = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = fn(u, v);
      V.push([p[0], p[1], p[2], u, v]);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const k = j * (nu + 1) + i;
      T.push([k, k + 1, k + nu + 2], [k, k + nu + 2, k + nu + 1]);
    }
    return { v: V, t: T };
  }
  // box: 6 faces, each sub×sub so weak perspective doesn't shear the texture visibly
  function bBox(wx, wy, wz, sub) {
    const V = [], T = [];
    function face(ox, oy, oz, ux, uy, uz, vx, vy, vz) {
      const base = V.length;
      for (let j = 0; j <= sub; j++) for (let i = 0; i <= sub; i++) {
        const fu = i / sub, fv = j / sub;
        V.push([ox + ux * fu + vx * fv, oy + uy * fu + vy * fv, oz + uz * fu + vz * fv, fu, fv]);
      }
      for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
        const k = base + j * (sub + 1) + i;
        T.push([k, k + 1, k + sub + 2], [k, k + sub + 2, k + sub + 1]);
      }
    }
    face(-wx, -wy, wz, 2 * wx, 0, 0, 0, 2 * wy, 0);       // front
    face(wx, -wy, -wz, -2 * wx, 0, 0, 0, 2 * wy, 0);      // back
    face(wx, -wy, wz, 0, 0, -2 * wz, 0, 2 * wy, 0);       // right
    face(-wx, -wy, -wz, 0, 0, 2 * wz, 0, 2 * wy, 0);      // left
    face(-wx, -wy, -wz, 2 * wx, 0, 0, 0, 0, 2 * wz);      // top
    face(-wx, wy, wz, 2 * wx, 0, 0, 0, 0, -2 * wz);       // bottom
    return { v: V, t: T };
  }
  // extrude a 2D outline (pts in [-1,1]², star-convex about its centroid) to ±depth/2.
  // Sides sample a band between the edge and the centroid so the UV triangles stay non-degenerate.
  function bPrism(pts, depth) {
    const V = [], T = [], n = pts.length, hz = depth / 2;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += pts[i][0]; cy += pts[i][1]; }
    cx /= n; cy /= n;
    const cu = (cx + 1) / 2, cv = (cy + 1) / 2;
    const uu = p => (p[0] + 1) / 2, vv = p => (p[1] + 1) / 2;
    const f0 = V.length;
    V.push([cx, cy, hz, cu, cv]);
    for (let i = 0; i < n; i++) V.push([pts[i][0], pts[i][1], hz, uu(pts[i]), vv(pts[i])]);
    for (let i = 0; i < n; i++) T.push([f0, f0 + 1 + i, f0 + 1 + (i + 1) % n]);
    const b0 = V.length;
    V.push([cx, cy, -hz, cu, cv]);
    for (let i = 0; i < n; i++) V.push([pts[i][0], pts[i][1], -hz, uu(pts[i]), vv(pts[i])]);
    for (let i = 0; i < n; i++) T.push([b0, b0 + 1 + (i + 1) % n, b0 + 1 + i]);
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const s = V.length;
      const pu = uu(p), pv = vv(p), qu = uu(q), qv = vv(q);
      const pu2 = pu + (cu - pu) * 0.3, pv2 = pv + (cv - pv) * 0.3;
      const qu2 = qu + (cu - qu) * 0.3, qv2 = qv + (cv - qv) * 0.3;
      V.push([p[0], p[1], hz, pu, pv], [q[0], q[1], hz, qu, qv], [q[0], q[1], -hz, qu2, qv2], [p[0], p[1], -hz, pu2, pv2]);
      T.push([s, s + 1, s + 2], [s, s + 2, s + 3]);
    }
    return { v: V, t: T };
  }
  // tube: outer loop + aligned inner loop extruded to ±depth/2, with ring caps (Ring / Hollow Box)
  function bTube(outer, inner, depth) {
    const V = [], T = [], n = outer.length, hz = depth / 2;
    const uu = p => (p[0] + 1) / 2, vv = p => (p[1] + 1) / 2;
    function loopSides(pts, flip) {
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n], s = V.length;
        const pu = uu(p), pv = vv(p), qu = uu(q), qv = vv(q);
        V.push([p[0], p[1], hz, pu, pv], [q[0], q[1], hz, qu, qv], [q[0], q[1], -hz, qu * 0.94 + 0.03, qv * 0.94 + 0.03], [p[0], p[1], -hz, pu * 0.94 + 0.03, pv * 0.94 + 0.03]);
        if (flip) T.push([s, s + 2, s + 1], [s, s + 3, s + 2]);
        else T.push([s, s + 1, s + 2], [s, s + 2, s + 3]);
      }
    }
    loopSides(outer, false);
    loopSides(inner, true);
    for (let i = 0; i < n; i++) {   // front + back ring caps
      const o1 = outer[i], o2 = outer[(i + 1) % n], i1 = inner[i], i2 = inner[(i + 1) % n];
      let s = V.length;
      V.push([o1[0], o1[1], hz, uu(o1), vv(o1)], [o2[0], o2[1], hz, uu(o2), vv(o2)], [i2[0], i2[1], hz, uu(i2), vv(i2)], [i1[0], i1[1], hz, uu(i1), vv(i1)]);
      T.push([s, s + 1, s + 2], [s, s + 2, s + 3]);
      s = V.length;
      V.push([o1[0], o1[1], -hz, uu(o1), vv(o1)], [o2[0], o2[1], -hz, uu(o2), vv(o2)], [i2[0], i2[1], -hz, uu(i2), vv(i2)], [i1[0], i1[1], -hz, uu(i1), vv(i1)]);
      T.push([s, s + 2, s + 1], [s, s + 3, s + 2]);
    }
    return { v: V, t: T };
  }
  function circlePts(r, n) {
    const pts = [];
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n; pts.push([r * Math.cos(a), r * Math.sin(a)]); }
    return pts;
  }
  function starPts(points, inr) {
    const pts = [];
    for (let i = 0; i < points * 2; i++) {
      const a = -Math.PI / 2 + i * Math.PI / points, rr = (i % 2 === 0) ? 1 : inr;
      pts.push([rr * Math.cos(a), rr * Math.sin(a)]);
    }
    return pts;
  }
  function heartPts(n) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n;
      pts.push([Math.pow(Math.sin(a), 3) * 16 / 17, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17]);
    }
    return pts;
  }
  // octahedron, optionally stellated (a pyramid raised on every face → Star Polyhedron)
  function bOcta(spike) {
    const base = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const faces = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
    const V = [], T = [];
    const uv = p => [(p[0] + 1) / 2, (p[1] + 1) / 2];   // planar projection wrap
    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi], A = base[f[0]], B = base[f[1]], C = base[f[2]], s = V.length;
      V.push([A[0], A[1], A[2], uv(A)[0], uv(A)[1]], [B[0], B[1], B[2], uv(B)[0], uv(B)[1]], [C[0], C[1], C[2], uv(C)[0], uv(C)[1]]);
      if (!spike) { T.push([s, s + 1, s + 2]); continue; }
      const k = (1 + spike) / 3;
      const gx = (A[0] + B[0] + C[0]) * k, gy = (A[1] + B[1] + C[1]) * k, gz = (A[2] + B[2] + C[2]) * k;
      V.push([gx, gy, gz, (uv(A)[0] + uv(B)[0] + uv(C)[0]) / 3, (uv(A)[1] + uv(B)[1] + uv(C)[1]) / 3]);
      T.push([s, s + 1, s + 3], [s + 1, s + 2, s + 3], [s + 2, s, s + 3]);
    }
    return { v: V, t: T };
  }
  function bPyramid() {
    const V = [], T = [];
    const b = [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]];   // base at y=+1 (canvas y-down ⇒ bottom)
    const apex = [0, -1, 0];
    for (let i = 0; i < 4; i++) {
      // per-face UV triangle — planar-projected UVs collapse (den=0) on the two faces whose base
      // edge runs along z, and renderMesh would skip them, leaving see-through holes
      const A = b[i], B = b[(i + 1) % 4], s = V.length;
      V.push([A[0], A[1], A[2], 0, 1], [B[0], B[1], B[2], 1, 1], [apex[0], apex[1], apex[2], 0.5, 0]);
      T.push([s, s + 1, s + 2]);
    }
    const s = V.length;
    for (let i = 0; i < 4; i++) V.push([b[i][0], b[i][1], b[i][2], (b[i][0] + 1) / 2, (b[i][2] + 1) / 2]);
    T.push([s, s + 2, s + 1], [s, s + 3, s + 2]);
    return { v: V, t: T };
  }
  function meshMerge(list) {
    const V = [], T = [];
    for (const m of list) {
      const off = V.length;
      for (const v of m.v) V.push(v);
      for (const tr of m.t) T.push([tr[0] + off, tr[1] + off, tr[2] + off]);
    }
    return { v: V, t: T };
  }
  // page curl: a plane that rolls around a cylinder whose front line sweeps across the layer
  function bCurl(ax, ay, amount, angRad, radius) {
    const dx = Math.cos(angRad), dy = Math.sin(angRad);
    const m = Math.abs(ax * dx) + Math.abs(ay * dy);
    const front = m * (1 - 2 * amount);
    return bParam(function (u, v) {
      const x = (u * 2 - 1) * ax, y = (v * 2 - 1) * ay;
      const s = x * dx + y * dy - front;
      if (s <= 0) return [x, y, 0];
      const per = -x * dy + y * dx;
      const a = s / radius;
      let along, z;
      if (a <= Math.PI) { along = front + radius * Math.sin(a); z = radius * (1 - Math.cos(a)); }
      else { along = front - (s - Math.PI * radius); z = 2 * radius; }
      return [along * dx - per * dy, along * dy + per * dx, z];
    }, 26, 26);
  }

  // ---- the CANVAS_FX catalog ----
  function solidFx(A, B, W, H, bb, p, t, type, buildMesh, defs) {
    const rx = fparam(p, 'rotx', defs.rotx, t) * Math.PI / 180;
    const ry = fparam(p, 'roty', defs.roty, t) * Math.PI / 180;
    const rz = fparam(p, 'rotz', defs.rotz, t) * Math.PI / 180;
    const size = fparam(p, 'size', defs.size, t) / 100;
    const shading = clamp01(fparam(p, 'shading', defs.shading, t));
    const tex = extractTex(A, bb);
    const mesh = buildMesh();
    renderMesh(B, tex, bb.w, bb.h, mesh.v, mesh.t, {
      cx: bb.x + bb.w / 2, cy: bb.y + bb.h / 2, R: Math.max(bb.w, bb.h) / 2 * size,
      rx, ry, rz, shading,
    });
  }
  // ---- Motion Blur (Content) — TEMPORAL blur driven by what moves INSIDE the plate ----
  // Keeps each layer's previous rendered plate, block-matches a coarse optical-flow field between
  // frames, then blurs along the motion. Styles: 0 Pixel Motion (per-pixel directional, [another app]/[another app]
  // style) · 1 Directional Smear (global vector, masked) · 2 Echo Trails (long exposure feedback)
  // · 3 Frame Blend (temporal smoothing — rescues low-fps clips). Works during forward playback,
  // frame-stepping and export; a backwards seek or a >0.35s jump just shows the frame unblurred.
  let _mfSa = null, _mfSb = null, _mfW1 = null, _mfMask = null, _mfMov = null;
  const _mflow = {};   // layerId -> { cv (prev plate), t, at, acc (echo feedback) }
  // Temporal state carries PREVIEW history — an export starting at the playhead would blur against (or
  // inherit an echo trail from) frames the user merely previewed, making the first exported frame depend
  // on what was on screen beforehand. The exporter calls this right after setting FM._exporting.
  FM.resetMotionFlowCache = function () { for (const k in _mflow) delete _mflow[k]; };
  function _mfRec(id, W, H) {
    let r = _mflow[id];
    if (!r) {
      const keys = Object.keys(_mflow);
      if (keys.length > 12) { let old = keys[0]; keys.forEach(k => { if (_mflow[k].at < _mflow[old].at) old = k; }); delete _mflow[old]; }   // bounded cache
      r = _mflow[id] = { cv: document.createElement('canvas'), t: -1, at: 0, acc: null, prev: null, tPrev: -1 };
    }
    /* `u` GOES WITH THEM (bug hunt, 21 Aug). Setting canvas.width WIPES the canvas, and this reset
     * already drops every other piece of history that referred to it — but Time Warp's progress marker
     * `u` survived, so after a preview resolution change the effect still believed the bar had swept
     * that far and drew the frozen band out of an accumulator that had just been cleared. Measured: 70%
     * of the picture missing, as a transparent hole where the scanned band should be
     * (tests/_twresize.html). Nulling it makes the next call take the `jumped` branch, which repaints
     * the whole scanned band at the new size. */
    if (r.cv.width !== W || r.cv.height !== H) { r.cv.width = W; r.cv.height = H; r.t = -1; r.acc = null; r.prev = null; r.tPrev = -1; r.u = null; }
    return r;
  }
  function _mfGrayOf(cv, FW, FH, useB) {
    let sc = useB ? _mfSb : _mfSa;
    if (!sc) { sc = document.createElement('canvas'); if (useB) _mfSb = sc; else _mfSa = sc; }
    if (sc.width !== FW || sc.height !== FH) { sc.width = FW; sc.height = FH; }
    const c = sc.getContext('2d', { willReadFrequently: true });
    c.clearRect(0, 0, FW, FH);
    c.drawImage(cv, 0, 0, FW, FH);
    const d = c.getImageData(0, 0, FW, FH).data, g = new Float32Array(FW * FH);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * (d[i + 3] / 255);
    return g;
  }
  // Coarse block-matched flow field: 8px blocks at ~160px wide, search ±5. Returns per-block
  // velocity (block moved BY (vx,vy) since the previous frame) + normalized frame-diff per block.
  function _mfField(prevCv, curCv, W, H, thr) {
    const FW = 160, FH = Math.max(16, Math.round(H * 160 / W)), BS = 8, R = 5;
    const gp = _mfGrayOf(prevCv, FW, FH, false), gc = _mfGrayOf(curCv, FW, FH, true);
    const gw = Math.floor(FW / BS), gh = Math.floor(FH / BS), n = gw * gh;
    const vx = new Float32Array(n), vy = new Float32Array(n), df = new Float32Array(n);
    const sad = (ox, oy, px, py) => {   // cur block at (ox,oy) vs prev block at (px,py)
      let s = 0;
      for (let y = 0; y < BS; y++) {
        const cy = oy + y, py2 = py + y;
        if (py2 < 0 || py2 >= FH) { s += BS * 40; continue; }
        const cRow = cy * FW, pRow = py2 * FW;
        for (let x = 0; x < BS; x++) {
          const px2 = px + x;
          s += (px2 < 0 || px2 >= FW) ? 40 : Math.abs(gc[cRow + ox + x] - gp[pRow + px2]);
        }
      }
      return s;
    };
    const thrSad = thr * 255 * BS * BS;   // block considered static below this diff
    for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
      const i = by * gw + bx, ox = bx * BS, oy = by * BS;
      const d0 = sad(ox, oy, ox, oy);
      df[i] = d0 / (255 * BS * BS);
      if (d0 <= thrSad) continue;   // unchanged block → no motion
      // A near-uniform block has nothing to track: a VACATED region (object just left) would
      // otherwise "match" any same-coloured area and claim a bogus vector (occlusion artifact).
      let mean = 0, dev = 0;
      for (let y2 = 0; y2 < BS; y2++) { const r2 = (oy + y2) * FW + ox; for (let x2 = 0; x2 < BS; x2++) mean += gc[r2 + x2]; }
      mean /= BS * BS;
      for (let y2 = 0; y2 < BS; y2++) { const r2 = (oy + y2) * FW + ox; for (let x2 = 0; x2 < BS; x2++) dev += Math.abs(gc[r2 + x2] - mean); }
      if (dev / (BS * BS) < 5) continue;
      // Two-stage search: coarse step 3 over ±24 flow px (~16% of the frame width PER FRAME — a
      // hard sword-swing still lands inside), then a ±2 fine pass around the best coarse hit.
      let best = d0, bdx = 0, bdy = 0;
      for (let dy = -24; dy <= 24; dy += 3) for (let dx = -24; dx <= 24; dx += 3) {
        if (!dx && !dy) continue;
        const s = sad(ox, oy, ox + dx, oy + dy);
        if (s < best) { best = s; bdx = dx; bdy = dy; }
      }
      const cbx = bdx, cby = bdy;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (!dx && !dy) continue;
        const s = sad(ox, oy, ox + cbx + dx, oy + cby + dy);
        if (s < best) { best = s; bdx = cbx + dx; bdy = cby + dy; }
      }
      // only accept a genuinely better match — otherwise it's appearance change, not motion
      if (best < d0 * 0.75) { vx[i] = -bdx; vy[i] = -bdy; }   // block CAME FROM (dx,dy) → moved by −(dx,dy)
    }
    // 3×3 pass: direction from the box AVERAGE (kills speckle), magnitude from the neighbourhood
    // MAX. A plain average dilutes a small fast object to a fraction of its true motion AND stops
    // dead at its edge — max-magnitude keeps the blur full-length and lets it bleed one block past
    // the object, which is exactly what real motion blur does.
    const sx = new Float32Array(n), sy = new Float32Array(n);
    for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
      let ax = 0, ay = 0, c = 0, mmax = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = bx + dx, ny = by + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const j = ny * gw + nx, m = Math.hypot(vx[j], vy[j]);
        ax += vx[j]; ay += vy[j]; c++;
        if (m > mmax) mmax = m;
      }
      const i = by * gw + bx, al = Math.hypot(ax, ay);
      if (al > 1e-3 && mmax > 0.3) { sx[i] = (ax / al) * mmax; sy[i] = (ay / al) * mmax; }
    }
    return { vx: sx, vy: sy, df: df, gw: gw, gh: gh, FW: FW, FH: FH, BS: BS };
  }

  // The emitter's WORLD position at time bt: the layer's own x/y (behavior-resolved) pushed through the
  // parent chain's translate→rotate→scale, matching applyLayerTransform — so particles spray from where
  // the picture actually renders. Reading raw transform.x/y left a grouped/parented or behavior-driven
  // emitter's cloud detached at its local coordinates. Cycle- and depth-guarded like applyParentChain.
  function emitterWorldPos(layer, bt, cx, cy) {
    const bv = FM.behaviorValue;
    const ev = (l, key, def) => {
      let v = FM.evalProp(l.transform ? l.transform[key] : null, bt);
      if (bv) v = bv(l, key, v, bt);
      return isFinite(v) ? v : def;
    };
    let x = ev(layer, 'x', cx), y = ev(layer, 'y', cy);
    const scene = FM.scene, seen = new Set([layer.id]);
    let pid = layer.parent, depth = 0;
    while (pid && scene && !seen.has(pid) && depth++ < 16) {
      seen.add(pid);
      const pl = FM.clipAt(scene, pid, bt);   // the half that actually covers bt, if this parent was split
      if (!pl || !pl.transform) break;
      const pr = ev(pl, 'rotation', 0) * Math.PI / 180;
      const ps = Math.max(0.001, ev(pl, 'scale', 1));
      const c = Math.cos(pr), s = Math.sin(pr);
      const nx = ev(pl, 'x', 0) + (x * c - y * s) * ps;
      const ny = ev(pl, 'y', 0) + (x * s + y * c) * ps;
      x = nx; y = ny;
      pid = pl.parent;
    }
    return { x: x, y: y };
  }

  const CANVAS_FX = {
    /* ---- Halation ----------------------------------------------------------------------------
     * Film's highlights bleed warm-red because light punches through the emulsion, scatters off the
     * back of the base and re-exposes it from behind. The look is TWO radii at once: a tight core
     * clinging to the blown area and a wide low wash across the frame. Every glow in this catalogue
     * (glow / lightglow / softglow / edgeglow) has a single radius, which is exactly why none of
     * them read as film.
     *
     * Only the highlight MASK is per-pixel, and it is built at quarter resolution — 130k pixels at
     * 1080p instead of 2M — then both blurs and the upscale ride the compositor's own filter. */
    halation: function (A, B, W, H, bb, p, t) {
      const amount = Math.max(0, p.amount == null ? 0.8 : FM.evalProp(p.amount, t));
      B.drawImage(A, 0, 0);
      if (amount <= 0.001) return;
      const thr = clamp01(p.threshold == null ? 0.68 : FM.evalProp(p.threshold, t));
      const tight = clamp01(p.tightness == null ? 0.5 : FM.evalProp(p.tightness, t));
      const spread = Math.max(0.5, p.spread == null ? 5 : FM.evalProp(p.spread, t));
      const knee = Math.max(1, p.knee == null ? 2.4 : FM.evalProp(p.knee, t));
      const rgb = hexToRGB(p.color || '#ff3a14');
      const qw = Math.max(1, Math.round(W / 4)), qh = Math.max(1, Math.round(H / 4));
      if (!_halC) _halC = document.createElement('canvas');
      if (_halC.width !== qw || _halC.height !== qh) { _halC.width = qw; _halC.height = qh; }
      const hc = _halC.getContext('2d', { willReadFrequently: true });
      hc.setTransform(1, 0, 0, 1, 0, 0);
      hc.globalAlpha = 1; hc.globalCompositeOperation = 'source-over'; hc.filter = 'none';
      hc.clearRect(0, 0, qw, qh);
      hc.drawImage(A, 0, 0, qw, qh);
      let img;
      try { img = hc.getImageData(0, 0, qw, qh); } catch (e) { return; }   // tainted source — leave the plate alone
      const d = img.data, span = 1 - thr;
      for (let i = 0; i < d.length; i += 4) {
        // Luma of what the layer actually shows: a highlight that is 30% transparent is a 30%
        // highlight, so fold alpha in rather than keying the un-composited colour.
        const a = d[i + 3] / 255;
        const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255 * a;
        let e = span <= 0 ? (l >= 1 ? 1 : 0) : (l - thr) / span;
        e = e <= 0 ? 0 : (e >= 1 ? 1 : Math.pow(e, knee));
        d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = (e * 255) | 0;
      }
      hc.putImageData(img, 0, 0);
      // Radii are in PLATE pixels, and W/H already carry the preview's render scale, so a reduced
      // preview and a full export bleed by the same fraction of the frame without a ps term.
      const minD = Math.min(W, H);
      const rWide = Math.max(0.5, minD * spread / 100);
      const rCore = Math.max(0.4, rWide * (0.06 + 0.24 * (1 - tight)));
      B.save();
      B.globalCompositeOperation = 'lighter';   // halation ADDS light; it never darkens
      B.globalAlpha = Math.min(1, amount * 0.65);
      B.filter = 'blur(' + rCore.toFixed(2) + 'px)';
      B.drawImage(_halC, 0, 0, W, H);
      B.globalAlpha = Math.min(1, amount * 0.35);
      B.filter = 'blur(' + rWide.toFixed(2) + 'px)';
      B.drawImage(_halC, 0, 0, W, H);
      B.restore();
    },
    /* ---- Temporal Denoise ------------------------------------------------------------------------
     * Grain is random per frame; the picture is not. So averaging a frame with the one before it
     * cancels the grain and keeps the picture — but only where nothing MOVED, or a moving subject
     * smears into a double exposure. A spatial blur cannot tell the difference and softens the lot.
     *
     * The motion mask is built at BLOCK resolution (a 32-wide grid, ~1.8k pixels) rather than per
     * pixel, and one drawImage bilinear-upscales it to full size. That is the trick that makes this
     * cheap: it needs the frame DIFFERENCE, not motion vectors, so it skips the block search that
     * makes the footage blur's field expensive. */
    temporaldenoise: function (A, B, W, H, bb, p, t, tl, layer, ps) {
      B.drawImage(A, 0, 0);
      if (FM._mfGhost) return;                          // onion-skin ghosts must not rotate the history
      const strength = clamp01(p.strength == null ? 0.85 : FM.evalProp(p.strength, t));
      if (strength <= 0.002) return;
      const thr = Math.max(0.01, p.threshold == null ? 0.12 : FM.evalProp(p.threshold, t)) * 255;
      const spatial = Math.max(0, (p.spatial == null ? 0.6 : FM.evalProp(p.spatial, t)) * (ps == null ? 1 : ps));
      const rec = _mfRec(((layer && layer.id) || '_anon') + ':dn', W, H);
      const advance = rec.t >= 0 && t > rec.t + 1e-4 && (t - rec.t) <= 0.35;
      /* THE SAME FRAME, RENDERED AGAIN (bug hunt, 21 Aug). A layer that feeds a Luma Matte — or a
       * Compound Blur, Match Grade or Displacement Map — is rendered TWICE inside one frame: once for
       * itself and once as the source. The second call arrives with t === rec.t, which is neither an
       * advance nor a seek, so it fell through to the "nothing to average with" path below — and that
       * path STASHES, replacing the frame history with an un-denoised frame. The damage was not confined
       * to the matte: every following frame then averaged against raw pixels. Measured at 1.45x more
       * frame-to-frame noise in the denoised layer (tests/_dnmatte.html).
       * The first call's OUTPUT is exactly what this call should produce, and rec.cv already holds it —
       * so reuse it rather than re-deriving it. Identity transform and `copy` because rec.cv is a
       * device-pixel snapshot of the whole plate, which is how stash() took it. */
      if (rec.t >= 0 && Math.abs(t - rec.t) <= 1e-4) {
        B.save();
        B.setTransform(1, 0, 0, 1, 0, 0);
        B.globalAlpha = 1; B.globalCompositeOperation = 'copy'; B.filter = 'none';
        B.drawImage(rec.cv, 0, 0);
        B.restore();
        return;
      }
      // Stash the OUTPUT, not the input. Averaging each frame with the raw previous one is a two-tap
      // filter and cannot remove more than 29% of the grain however hard you push it; feeding the
      // result back makes it an exponential moving average, which is what a real temporal denoiser
      // is. The motion mask is what keeps that from turning into an accumulating smear — where a
      // block moved, its weight is zero and the history contributes nothing at all.
      const stash = function () {
        const c = rec.cv.getContext('2d');
        c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.filter = 'none';
        c.clearRect(0, 0, W, H); c.drawImage(B.canvas, 0, 0);
        rec.t = t; rec.at = performance.now();
      };
      if (!advance) { stash(); return; }                // first frame after a seek has nothing to average with
      const gw = 32, gh = Math.max(1, Math.round(32 * H / W)) || 1;
      if (!_dnA) { _dnA = document.createElement('canvas'); _dnB = document.createElement('canvas'); _dnM = document.createElement('canvas'); }
      if (_dnA.width !== gw || _dnA.height !== gh) { _dnA.width = gw; _dnA.height = gh; _dnB.width = gw; _dnB.height = gh; _dnM.width = gw; _dnM.height = gh; }
      const ga = _dnA.getContext('2d', { willReadFrequently: true }), gb = _dnB.getContext('2d', { willReadFrequently: true });
      ga.setTransform(1, 0, 0, 1, 0, 0); ga.clearRect(0, 0, gw, gh); ga.drawImage(A, 0, 0, gw, gh);
      gb.setTransform(1, 0, 0, 1, 0, 0); gb.clearRect(0, 0, gw, gh); gb.drawImage(rec.cv, 0, 0, gw, gh);
      let da, db;
      try { da = ga.getImageData(0, 0, gw, gh); db = gb.getImageData(0, 0, gw, gh).data; } catch (e) { stash(); return; }
      const m = da.data;
      for (let i = 0; i < m.length; i += 4) {
        const dl = Math.abs((0.299 * m[i] + 0.587 * m[i + 1] + 0.114 * m[i + 2]) - (0.299 * db[i] + 0.587 * db[i + 1] + 0.114 * db[i + 2]));
        const w = dl >= thr ? 0 : 1 - dl / thr;         // 1 = block held still, 0 = it moved
        // linear, not squared: squaring pulls the weight down even on blocks that barely moved,
        // and the whole point is to average as much of the STILL picture as possible.
        m[i] = 255; m[i + 1] = 255; m[i + 2] = 255; m[i + 3] = (w * 255) | 0;
      }
      const gm = _dnM.getContext('2d');
      gm.setTransform(1, 0, 0, 1, 0, 0); gm.clearRect(0, 0, gw, gh); gm.putImageData(da, 0, 0);
      // the previous frame, cut to the static blocks, laid over at `strength`
      if (!_dnC) _dnC = document.createElement('canvas');
      if (_dnC.width !== W || _dnC.height !== H) { _dnC.width = W; _dnC.height = H; }
      const cc = _dnC.getContext('2d');
      cc.setTransform(1, 0, 0, 1, 0, 0); cc.globalAlpha = 1; cc.globalCompositeOperation = 'source-over';
      cc.clearRect(0, 0, W, H);
      cc.filter = spatial > 0.05 ? 'blur(' + spatial.toFixed(2) + 'px)' : 'none';
      cc.drawImage(rec.cv, 0, 0);
      cc.filter = 'none';
      cc.globalCompositeOperation = 'destination-in';
      cc.imageSmoothingEnabled = true;                  // the bilinear upscale IS the mask's feathering
      cc.drawImage(_dnM, 0, 0, W, H);
      cc.globalCompositeOperation = 'source-over';
      B.save();
      B.globalAlpha = strength * 0.5;                   // an average, not a replacement — 0.5 is "both frames equally"
      B.drawImage(_dnC, 0, 0);
      B.restore();
      stash();
    },
    /* ---- Light Wrap ------------------------------------------------------------------------------
     * Bleeds the light from the layers UNDERNEATH around this layer's own edge. It is the shot that
     * makes a key look composited rather than pasted on: a real lens wraps a bright background
     * around a subject's silhouette, and its absence is what the eye reads as fake.
     *
     * Every other glow here (glow, softglow, lightglow, edgeglow, innerglow, halation) blooms the
     * layer's OWN pixels — none of them can see the backdrop. This one gets it from `_bgSnap`, the
     * same snapshot Copy Background uses, which is why the capture gate had to widen for it.
     *
     * The band is built with one composite op rather than a pixel pass: drawing the layer sharp and
     * then subtracting a BLURRED copy with destination-out leaves alpha = sharp x (1 - blurred),
     * which is 0 deep inside the subject, 0 outside it, and peaks exactly at the edge. */
    lightwrap: function (A, B, W, H, bb, p, t, tl, layer, ps) {
      B.drawImage(A, 0, 0);
      const snap = layer && layer._bgSnap;
      if (!snap || !snap.width) return;                       // nothing underneath to wrap
      const s = ps == null ? 1 : ps;
      const intensity = Math.max(0, p.intensity == null ? 0.9 : FM.evalProp(p.intensity, t));
      if (intensity <= 0.001) return;
      const reach = Math.max(0.5, (p.reach == null ? 18 : FM.evalProp(p.reach, t)) * s);
      const soft = Math.max(0, (p.radius == null ? 20 : FM.evalProp(p.radius, t)) * s);
      const add = Math.round(FM.evalProp(p.mode, t) || 0) === 1;
      if (!_lwA) _lwA = document.createElement('canvas');
      if (!_lwB) _lwB = document.createElement('canvas');
      if (_lwA.width !== W || _lwA.height !== H) { _lwA.width = W; _lwA.height = H; }
      if (_lwB.width !== W || _lwB.height !== H) { _lwB.width = W; _lwB.height = H; }
      // 1) the edge band
      const bandCtx = _lwA.getContext('2d');
      bandCtx.setTransform(1, 0, 0, 1, 0, 0);
      bandCtx.globalAlpha = 1; bandCtx.globalCompositeOperation = 'source-over'; bandCtx.filter = 'none';
      bandCtx.clearRect(0, 0, W, H);
      bandCtx.drawImage(A, 0, 0);
      bandCtx.globalCompositeOperation = 'destination-out';
      bandCtx.filter = 'blur(' + reach.toFixed(2) + 'px)';
      bandCtx.drawImage(A, 0, 0);
      bandCtx.filter = 'none'; bandCtx.globalCompositeOperation = 'source-over';
      // 2) the backdrop, blurred, cut to that band
      const wrapCtx = _lwB.getContext('2d');
      wrapCtx.setTransform(1, 0, 0, 1, 0, 0);
      wrapCtx.globalAlpha = 1; wrapCtx.globalCompositeOperation = 'source-over';
      wrapCtx.clearRect(0, 0, W, H);
      wrapCtx.filter = soft > 0.05 ? 'blur(' + soft.toFixed(2) + 'px)' : 'none';
      try { wrapCtx.drawImage(snap, 0, 0, W, H); } catch (e) { return; }
      wrapCtx.filter = 'none';
      wrapCtx.globalCompositeOperation = 'destination-in';
      wrapCtx.drawImage(_lwA, 0, 0);
      wrapCtx.globalCompositeOperation = 'source-over';
      // 3) lay it over the subject's edge
      B.save();
      B.globalCompositeOperation = add ? 'lighter' : 'screen';
      B.globalAlpha = Math.min(1, intensity);
      B.drawImage(_lwB, 0, 0);
      if (intensity > 1) { B.globalAlpha = Math.min(1, intensity - 1); B.drawImage(_lwB, 0, 0); }
      B.restore();
    },
    /* ---- Time Warp Scan -------------------------------------------------------------------------
     * A bar crosses the frame; everything it has passed stays frozen at the instant it was crossed.
     *
     * The accumulator only ever receives the STRIP the bar just crossed — three blits and a fillRect
     * per frame, not a full-frame readback. Freeze and Reveal share one canvas by swapping which
     * side of the bar it supplies: Freeze fills it strip by strip and draws it over the live frame;
     * Reveal fills it once with the whole frame and lets the live frame punch through behind the bar.
     *
     * Seeking is the hard case. A jump forward or backwards means the strips in between were never
     * captured, so the accumulator is rebuilt from the current frame — the scanned region freezes at
     * where you landed rather than at where the bar actually was. It is wrong for one seek and right
     * from the next frame on, which is the same bargain motionflow makes. */
    timewarp: function (A, B, W, H, bb, p, t, tl, layer, ps) {
      if (FM._mfGhost) { B.drawImage(A, 0, 0); return; }
      const dur = Math.max(0.05, p.duration == null ? 2.5 : FM.evalProp(p.duration, t));
      const dir = Math.round(FM.evalProp(p.direction, t) || 0);
      const mode = Math.round(FM.evalProp(p.mode, t) || 0);
      const bw = Math.max(0, (p.barwidth == null ? 5 : FM.evalProp(p.barwidth, t)) * (ps == null ? 1 : ps));
      const glow = clamp01(p.glow == null ? 0.6 : FM.evalProp(p.glow, t));
      const loop = Math.round(FM.evalProp(p.loop, t) || 0) === 1;
      const col = p.color || '#eaf4ff';
      let u = Math.max(0, tl) / dur;
      u = loop ? u - Math.floor(u) : (u > 1 ? 1 : u);
      const vert = dir < 2, span = vert ? H : W;
      const pos = u * span;                                  // distance travelled along the axis
      const rec = _mfRec(((layer && layer.id) || '_anon') + ':tw', W, H);
      // The scanned band, as a rect. Down/Right grow from 0; Up/Left grow from the far edge.
      const region = function (from, to) {
        if (to <= from) return null;
        if (dir === 0) return [0, from, W, to - from];
        if (dir === 1) return [0, H - to, W, to - from];
        if (dir === 2) return [from, 0, to - from, H];
        return [W - to, 0, to - from, H];
      };
      const acc = rec.cv, ac = acc.getContext('2d');
      ac.setTransform(1, 0, 0, 1, 0, 0);
      ac.globalAlpha = 1; ac.globalCompositeOperation = 'source-over'; ac.filter = 'none';
      const jumped = rec.u == null || u < rec.u - 1e-6 || (u - rec.u) > 0.34;
      if (jumped) {
        ac.clearRect(0, 0, W, H);
        if (mode === 1) ac.drawImage(A, 0, 0);               // Reveal holds the WHOLE frame
        else { const rg = region(0, pos); if (rg) ac.drawImage(A, rg[0], rg[1], rg[2], rg[3], rg[0], rg[1], rg[2], rg[3]); }
      } else if (mode === 0 && u > rec.u) {
        const rg = region(rec.u * span, pos);                // just the strip the bar crossed
        if (rg) ac.drawImage(A, rg[0], rg[1], rg[2], rg[3], rg[0], rg[1], rg[2], rg[3]);
      }
      rec.u = u; rec.at = performance.now();
      // Inside the scanned band the frozen frame REPLACES the live one — it cannot be composited
      // over it. A layer with transparent areas (any shape, any keyed clip) would otherwise show
      // both its frozen position and its live one at once, which reads as a ghost, not a freeze.
      const scanned = region(0, pos);
      const under = mode === 1 ? acc : A, over = mode === 1 ? A : acc;
      B.drawImage(under, 0, 0);
      if (scanned) {
        B.clearRect(scanned[0], scanned[1], scanned[2], scanned[3]);
        B.drawImage(over, scanned[0], scanned[1], scanned[2], scanned[3], scanned[0], scanned[1], scanned[2], scanned[3]);
      }
      if (bw <= 0 || (!loop && (u <= 0 || u >= 1))) return;  // no bar before it starts or after it lands
      const rgb = hexToRGB(col);
      const c0 = Math.max(0, pos - bw / 2), c1 = Math.min(span, pos + bw / 2);
      const bar = region(c0, c1);
      B.save();
      if (glow > 0) {
        const gw = bw * (1 + glow * 7);
        const g0 = Math.max(0, pos - gw / 2), g1 = Math.min(span, pos + gw / 2);
        const gr = region(g0, g1);
        if (gr) {
          const grad = vert
            ? B.createLinearGradient(0, gr[1], 0, gr[1] + gr[3])
            : B.createLinearGradient(gr[0], 0, gr[0] + gr[2], 0);
          const a = glow * 0.55, cs = rgb[0] + ',' + rgb[1] + ',' + rgb[2];
          grad.addColorStop(0, 'rgba(' + cs + ',0)');
          grad.addColorStop(0.5, 'rgba(' + cs + ',' + a.toFixed(3) + ')');
          grad.addColorStop(1, 'rgba(' + cs + ',0)');
          B.globalCompositeOperation = 'lighter';
          B.fillStyle = grad; B.fillRect(gr[0], gr[1], gr[2], gr[3]);
          B.globalCompositeOperation = 'source-over';
        }
      }
      if (bar) { B.fillStyle = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')'; B.fillRect(bar[0], bar[1], bar[2], bar[3]); }
      B.restore();
    },
    /* ---- Speed Lines --------------------------------------------------------------------------
     * Tapered ink strokes driving in from the frame edge toward a clear disc around the subject.
     * Drawn geometry, not a per-pixel wash: each stroke is a triangle wide at the outside and
     * pointed at the inside, and that taper is the entire difference between "ink" and "light".
     * Radial Rays is the cosine wash; this is the manga panel.
     *
     * Determinism: an integer-avalanche hash of the line index, the same trick Particles uses, so
     * the same frame always draws the same lines — no Math.random, no per-frame drift on re-render. */
    speedlines: function (A, B, W, H, bb, p, t, tl, layer, ps) {
      const count = Math.max(1, Math.round(p.count == null ? 64 : FM.evalProp(p.count, t)));
      const maxR = Math.hypot(W, H) / 2 || 1;
      const innerR = (p.inner == null ? 26 : FM.evalProp(p.inner, t)) / 100 * maxR;
      const lenR = (p.length == null ? 55 : FM.evalProp(p.length, t)) / 100 * maxR;
      const wid = Math.max(0.5, (p.width == null ? 12 : FM.evalProp(p.width, t)) * (ps == null ? 1 : ps));
      const jit = clamp01(p.jitter == null ? 0.5 : FM.evalProp(p.jitter, t));
      const spin = (p.spin == null ? 0 : FM.evalProp(p.spin, t)) * Math.PI / 180;
      const cx = W * (p.x == null ? 50 : FM.evalProp(p.x, t)) / 100;
      const cy = H * (p.y == null ? 50 : FM.evalProp(p.y, t)) / 100;
      const add = Math.round(FM.evalProp(p.blend, t) || 0) === 1;
      const rgb = hexToRGB(p.color || '#0d0d12');
      const hash = function (n) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); n = n ^ (n >>> 15); return (n >>> 0) / 4294967296; };
      // The ink is built on its OWN surface, because the clear zone has to erase ink without
      // erasing the picture — a destination-out punch straight into B would knock a hole in the
      // layer. Its own plate also lets Add mean "additive against the picture", which is what a
      // white light-streak version needs; drawing the ink into B first can only ever blend normally.
      if (!_slC) _slC = document.createElement('canvas');
      if (_slC.width !== W || _slC.height !== H) { _slC.width = W; _slC.height = H; }
      const B2 = _slC.getContext('2d');
      B2.setTransform(1, 0, 0, 1, 0, 0);
      B2.globalAlpha = 1; B2.globalCompositeOperation = 'source-over'; B2.filter = 'none';
      B2.clearRect(0, 0, W, H);
      B2.fillStyle = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
      const outR = maxR * 1.12;                      // start past the corner so strokes reach the edge
      const step = (Math.PI * 2) / count;
      for (let i = 0; i < count; i++) {
        const h1 = hash(i * 3 + 1), h2 = hash(i * 3 + 2), h3 = hash(i * 3 + 3);
        const a = i * step + spin * (tl || 0) + (h1 - 0.5) * step * 2 * jit;
        const tip = Math.min(outR - 2, innerR * (0.92 + 0.5 * h2 * jit));
        const base = Math.min(outR, tip + lenR * (0.55 + 0.9 * h3));
        if (base - tip < 1) continue;
        const ca = Math.cos(a), sa = Math.sin(a);
        const hw = wid * (0.35 + 0.85 * h2) * 0.5;
        const nx = -sa * hw, ny = ca * hw;
        B2.beginPath();
        B2.moveTo(cx + ca * base + nx, cy + sa * base + ny);
        B2.lineTo(cx + ca * base - nx, cy + sa * base - ny);
        B2.lineTo(cx + ca * tip, cy + sa * tip);     // the point: one vertex, not a second edge
        B2.closePath();
        B2.fill();
      }
      // Punch the focus clear so the subject stays readable — the thing that separates a speed-line
      // panel from a frame someone scribbled over. Feathered, so the strokes fade rather than stop.
      if (innerR > 1) {
        const gr = B2.createRadialGradient(cx, cy, innerR * 0.35, cx, cy, innerR * 1.25);
        gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        B2.globalCompositeOperation = 'destination-out';
        B2.fillStyle = gr;
        B2.beginPath(); B2.arc(cx, cy, innerR * 1.25, 0, Math.PI * 2); B2.fill();
        B2.globalCompositeOperation = 'source-over';
      }
      B.drawImage(A, 0, 0);                          // the picture...
      B.save();
      if (add) B.globalCompositeOperation = 'lighter';
      B.drawImage(_slC, 0, 0);                       // ...then the ink over it
      B.restore();
    },
    /* ---- Frame Stutter -------------------------------------------------------------------------
     * Hold each frame for 1/rate of a second: stop-motion, the anime step, or a strobe on the beat.
     *
     * It is temporal, so it keeps ONE held plate per layer in the same bounded LRU the footage blur
     * uses — under its own ':fs' key, because a layer can carry both and they must not overwrite
     * each other's canvas. Playback and export both advance frame by frame, so the held plate is
     * always the frame from the start of the current quantum. Seeking straight into the middle of
     * one shows the live frame instead of a stale one, which is the honest fallback: the next
     * quantum boundary re-captures and it is correct from there on. */
    framestutter: function (A, B, W, H, bb, p, t, tl, layer) {
      if (FM._mfGhost) { B.drawImage(A, 0, 0); return; }   // onion-skin ghosts must not touch the hold
      const rate = Math.max(1, Math.min(30, p.rate == null ? 8 : FM.evalProp(p.rate, t)));
      const mode = Math.round(FM.evalProp(p.mode, t) || 0);
      const blend = clamp01(p.blend == null ? 0 : FM.evalProp(p.blend, t));
      const duty = Math.max(0.05, Math.min(1, p.duty == null ? 0.5 : FM.evalProp(p.duty, t)));
      const rec = _mfRec(((layer && layer.id) || '_anon') + ':fs', W, H);
      const phase = Math.max(0, tl) * rate;
      const q = Math.floor(phase);
      if (rec.t !== q) {
        // New quantum: the frame before it becomes the trail, this frame becomes the hold.
        if (mode === 2) {
          let spare = rec.prev;
          if (!spare) spare = document.createElement('canvas');
          if (spare.width !== W || spare.height !== H) { spare.width = W; spare.height = H; }
          const pc = spare.getContext('2d');
          pc.setTransform(1, 0, 0, 1, 0, 0); pc.clearRect(0, 0, W, H); pc.drawImage(rec.cv, 0, 0);
          rec.prev = spare;
        }
        const c = rec.cv.getContext('2d');
        c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.drawImage(A, 0, 0);
        rec.t = q; rec.at = performance.now();
      }
      // Strobe: the layer is only visible for the first `duty` of each quantum. Leaving B empty is
      // the point — the gap has to be a gap, not a dimmer frame.
      if (mode === 1 && (phase - q) > duty) return;
      if (mode === 2 && rec.prev) { B.globalAlpha = 0.45; B.drawImage(rec.prev, 0, 0); B.globalAlpha = 1; }
      B.drawImage(rec.cv, 0, 0);
      if (blend > 0) { B.globalAlpha = blend; B.drawImage(A, 0, 0); B.globalAlpha = 1; }
    },
    // ---- Motion Blur (Content) ----
    motionflow: function (A, B, W, H, bb, p, t, tl, layer) {
      // Onion-skin ghosts render this same layer at t±0.2s, which drags the per-layer time record
      // backwards and forwards until it resets on every paint — with onion skin on, the blur never
      // ran at all. Pass the ghost frames through BEFORE any record is touched.
      if (FM._mfGhost) { B.drawImage(A, 0, 0); return; }
      const id = (layer && layer.id) || '_anon';
      const rec = _mfRec(id, W, H);
      const style = Math.round(FM.evalProp(p.style, t) || 0);
      const amount = p.amount == null ? 1 : Math.max(0, FM.evalProp(p.amount, t));
      const samples = Math.max(4, Math.min(24, Math.round(p.samples == null ? 10 : FM.evalProp(p.samples, t))));
      const thr = Math.max(0.005, p.threshold == null ? 0.05 : FM.evalProp(p.threshold, t));
      const soft = Math.max(0, Math.min(1, p.softness == null ? 0.5 : FM.evalProp(p.softness, t)));
      // Two-slot plate cache: `cv` is the frame before this one, `prev` the one before that.
      // ADVANCE (t moved forward) → blur against cv, then rotate the slots. REPAINT (same t —
      // paused param tweaks, inspector refreshes) → blur against prev so the effect stays VISIBLE
      // while you adjust it instead of collapsing to a sharp frame. Anything else (backwards seek,
      // big jump) → reset and show sharp for one frame.
      const advance = rec.t >= 0 && t > rec.t + 1e-4 && (t - rec.t) <= 0.35;
      const repaint = rec.t >= 0 && Math.abs(t - rec.t) <= 1e-4 && rec.prev && (rec.t - rec.tPrev) <= 0.35;
      const ref = advance ? rec.cv : (repaint ? rec.prev : null);
      const rotate = () => {   // cv→prev, A→cv (reuses the spare canvas — no per-frame allocation)
        let spare = rec.prev;
        if (!spare) spare = document.createElement('canvas');
        if (spare.width !== W || spare.height !== H) { spare.width = W; spare.height = H; }
        rec.prev = rec.cv; rec.cv = spare;
        const c = rec.cv.getContext('2d'); c.clearRect(0, 0, W, H); c.drawImage(A, 0, 0);
        rec.tPrev = rec.t; rec.t = t; rec.at = performance.now();
      };
      const reset = () => {
        const c = rec.cv.getContext('2d'); c.clearRect(0, 0, W, H); c.drawImage(A, 0, 0);
        rec.t = t; rec.tPrev = -1; rec.prev = null; rec.at = performance.now();
        rec.accSeeded = false;   // the trail is gone with the history it was built from
      };
      const done = () => { if (advance) rotate(); };   // repaint leaves the slots untouched
      if (amount <= 0.001 || (!ref && style !== 2)) {
        B.drawImage(A, 0, 0);
        if (advance) rotate(); else if (!repaint) reset();
        return;
      }

      if (style === 3) {   // FRAME BLEND — temporal smoothing (low-fps rescue)
        B.drawImage(A, 0, 0);
        B.save(); B.globalAlpha = Math.min(0.85, amount * 0.45); B.drawImage(ref, 0, 0); B.restore();
        done(); return;
      }
      if (style === 2) {   // ECHO TRAILS — long-exposure feedback
        if (!rec.acc) { rec.acc = document.createElement('canvas'); rec.acc.width = W; rec.acc.height = H; rec.accSeeded = false; }
        const ac = rec.acc.getContext('2d');
        // accSeeded: switching Style to Echo while PAUSED created an empty accumulator and the repaint
        // shortcut below handed that blank canvas straight out — the layer vanished until you scrubbed.
        // An unseeded accumulator falls through to the !advance branch, which seeds it from A and shows
        // the sharp frame.
        if (repaint && rec.accSeeded) { B.drawImage(rec.acc, 0, 0); return; }   // same frame — the trail is already merged
        if (!advance) { ac.clearRect(0, 0, W, H); ac.drawImage(A, 0, 0); rec.accSeeded = true; B.drawImage(A, 0, 0); reset(); return; }
        const persist = Math.min(0.96, 0.35 + amount * 0.3);
        ac.save(); ac.globalCompositeOperation = 'destination-in'; ac.fillStyle = 'rgba(0,0,0,' + persist + ')'; ac.fillRect(0, 0, W, H); ac.restore();
        // merge with LIGHTEN (per-channel max, [another app] Echo style) — an opaque new frame would otherwise
        // paint its background right over the trail and hide it
        ac.save(); ac.globalCompositeOperation = 'lighten'; ac.drawImage(A, 0, 0); ac.restore();
        rec.accSeeded = true;
        B.drawImage(rec.acc, 0, 0);
        done(); return;
      }

      const F = _mfField(ref, A, W, H, thr);
      FM._mfLastField = F;   // debug hook (harmless in prod)
      if (style === 1) {   // DIRECTIONAL SMEAR — one dominant vector, moving areas only
        let gx = 0, gy = 0, wsum = 0;
        for (let i = 0; i < F.vx.length; i++) { const m = Math.hypot(F.vx[i], F.vy[i]); if (m > 0.3) { gx += F.vx[i] * m; gy += F.vy[i] * m; wsum += m; } }
        if (wsum < 0.5) { B.drawImage(A, 0, 0); done(); return; }
        gx = (gx / wsum) * (W / F.FW) * amount; gy = (gy / wsum) * (W / F.FW) * amount;
        if (Math.hypot(gx, gy) < 1.2) { B.drawImage(A, 0, 0); done(); return; }
        if (!_mfMask) _mfMask = document.createElement('canvas');
        _mfMask.width = F.gw; _mfMask.height = F.gh;
        const mc = _mfMask.getContext('2d');
        const md = mc.createImageData(F.gw, F.gh);
        for (let i = 0; i < F.df.length; i++) {
          const a = Math.max(0, Math.min(1, (F.df[i] - thr) / (thr * (0.5 + soft) + 0.03)));
          md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = 255; md.data[i * 4 + 3] = Math.round(a * 255);
        }
        mc.putImageData(md, 0, 0);
        if (!_mfMov) _mfMov = document.createElement('canvas');
        // Guarded: assigning .width even to the SAME value frees and reallocates the backing store,
        // and this runs every frame. Same rule every other scratch canvas here already follows.
        if (_mfMov.width !== W || _mfMov.height !== H) { _mfMov.width = W; _mfMov.height = H; }
        const vc = _mfMov.getContext('2d');
        vc.clearRect(0, 0, W, H); vc.drawImage(A, 0, 0);
        vc.save(); vc.globalCompositeOperation = 'destination-in';
        vc.imageSmoothingEnabled = true; vc.filter = 'blur(' + Math.round(4 + soft * 10) + 'px)';
        vc.drawImage(_mfMask, 0, 0, W, H); vc.restore();
        B.drawImage(A, 0, 0);   // sharp base, smear layered over it
        B.save(); B.globalAlpha = Math.min(0.5, 1.6 / samples);
        for (let k = 0; k < samples; k++) { const f = k / (samples - 1) - 0.5; B.drawImage(_mfMov, gx * f, gy * f); }
        B.restore();
        done(); return;
      }

      // STYLE 0: PIXEL MOTION — per-pixel blur along the local flow vector, at a capped working res
      const WW = Math.min(FM._exporting ? 720 : 480, W), WH = Math.max(2, Math.round(H * WW / W));
      if (!_mfW1) _mfW1 = document.createElement('canvas');
      if (_mfW1.width !== WW || _mfW1.height !== WH) { _mfW1.width = WW; _mfW1.height = WH; }
      const wc = _mfW1.getContext('2d', { willReadFrequently: true });
      wc.clearRect(0, 0, WW, WH); wc.drawImage(A, 0, 0, WW, WH);
      const img = wc.getImageData(0, 0, WW, WH), d = img.data, src = d.slice();
      const bScale = F.FW / WW, vScale = (WW / F.FW) * amount;
      for (let y = 0; y < WH; y++) {
        const byv = Math.min(F.gh - 1, (y * bScale / F.BS) | 0), row = y * WW;
        for (let x = 0; x < WW; x++) {
          const bi = byv * F.gw + Math.min(F.gw - 1, (x * bScale / F.BS) | 0);
          const mvx = F.vx[bi] * vScale, mvy = F.vy[bi] * vScale;
          const len = Math.hypot(mvx, mvy);
          const o = (row + x) * 4;
          // A static pixel is ERASED from the working canvas, not left alone. This canvas is at 480px
          // and gets stretched back over the whole frame, so "leave it" meant "keep the downscaled
          // version" — the old comment claiming it stayed razor sharp was simply false, and it is why
          // the effect softened parts of the picture that never moved. Punched out here, the sharp
          // full-resolution frame drawn underneath shows through instead.
          if (len < 0.8) { d[o + 3] = 0; continue; }
          let r = 0, g = 0, b = 0, a = 0, wsum = 0;
          for (let k = 0; k < samples; k++) {
            const f = k / (samples - 1) - 0.5;
            let sx2 = Math.round(x + mvx * f), sy2 = Math.round(y + mvy * f);
            sx2 = sx2 < 0 ? 0 : sx2 >= WW ? WW - 1 : sx2; sy2 = sy2 < 0 ? 0 : sy2 >= WH ? WH - 1 : sy2;
            const si = (sy2 * WW + sx2) * 4;
            // Weight each tap's COLOUR by its own alpha. Averaging straight (un-premultiplied) RGBA
            // let every transparent tap contribute (0,0,0) and dragged edges toward black — the dark
            // fringe around moving text.
            const wa = src[si + 3];
            r += src[si] * wa; g += src[si + 1] * wa; b += src[si + 2] * wa; a += wa; wsum += wa;
          }
          const inv = wsum > 0 ? 1 / wsum : 0;
          d[o] = r * inv; d[o + 1] = g * inv; d[o + 2] = b * inv;
          // Ramp the blurred layer in over the first bit of movement so the boundary between the
          // sharp base and the smear is a gradient, not a hard step along the flow-block grid.
          d[o + 3] = (a / samples) * Math.min(1, (len - 0.8) / 1.2);
        }
      }
      wc.putImageData(img, 0, 0);
      B.drawImage(A, 0, 0);            // the sharp, full-resolution frame — style 1 already did this
      B.imageSmoothingEnabled = true;
      B.drawImage(_mfW1, 0, 0, W, H);   // only the moving parts survive in here, over the top
      done();
    },

    // ---- 3D solids ----
    cube3d: function (A, B, W, H, bb, p, t) {
      solidFx(A, B, W, H, bb, p, t, 'cube3d', () => meshFor('cube3d', 'u', () => bBox(0.72, 0.72, 0.72, 3)), { rotx: 25, roty: 35, rotz: 0, size: 70, shading: 0.6 });
    },
    box3d: function (A, B, W, H, bb, p, t) {
      const d = fparam(p, 'depth', 60, t) / 100;
      const S = Math.max(bb.w, bb.h), ax = bb.w / S, ay = bb.h / S;
      solidFx(A, B, W, H, bb, p, t, 'box3d', () => meshFor('box3d', ax + '|' + ay + '|' + d, () => bBox(ax, ay, d * 0.5, 3)), { rotx: 25, roty: 35, rotz: 0, size: 80, shading: 0.6 });
    },
    cylinder3d: function (A, B, W, H, bb, p, t) {
      const len = fparam(p, 'length', 150, t) / 100;
      solidFx(A, B, W, H, bb, p, t, 'cylinder3d', () => meshFor('cylinder3d', String(len), () => {
        const side = bParam(function (u, v) {
          const lon = (u - 0.5) * 2 * Math.PI;
          return [Math.sin(lon) * 0.62, (v - 0.5) * len, Math.cos(lon) * 0.62];
        }, 24, 4);
        const capPts = circlePts(0.62, 20);
        const capF = { v: [], t: [] }, capB = { v: [], t: [] };
        capF.v.push([0, -len / 2, 0, 0.5, 0.5]); capB.v.push([0, len / 2, 0, 0.5, 0.5]);
        for (let i = 0; i < capPts.length; i++) {
          const c = capPts[i];
          capF.v.push([c[0], -len / 2, c[1], (c[0] / 0.62 + 1) / 2, (c[1] / 0.62 + 1) / 2]);
          capB.v.push([c[0], len / 2, c[1], (c[0] / 0.62 + 1) / 2, (c[1] / 0.62 + 1) / 2]);
        }
        for (let i = 0; i < capPts.length; i++) {
          capF.t.push([0, 1 + i, 1 + (i + 1) % capPts.length]);
          capB.t.push([0, 1 + (i + 1) % capPts.length, 1 + i]);
        }
        return meshMerge([side, capF, capB]);
      }), { rotx: 20, roty: 0, rotz: 75, size: 70, shading: 0.6 });
    },
    sphere3d: function (A, B, W, H, bb, p, t) {
      solidFx(A, B, W, H, bb, p, t, 'sphere3d', () => meshFor('sphere3d', 'u', () => bParam(function (u, v) {
        const lon = (u - 0.5) * 2 * Math.PI, lat = (v - 0.5) * Math.PI;
        return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
      }, 22, 14)), { rotx: 15, roty: 0, rotz: 0, size: 85, shading: 0.55 });
    },
    ellipsoid3d: function (A, B, W, H, bb, p, t) {
      solidFx(A, B, W, H, bb, p, t, 'ellipsoid3d', () => meshFor('ellipsoid3d', 'u', () => bParam(function (u, v) {
        const lon = (u - 0.5) * 2 * Math.PI, lat = (v - 0.5) * Math.PI;
        return [Math.cos(lat) * Math.sin(lon) * 1.15, Math.sin(lat) * 0.62, Math.cos(lat) * Math.cos(lon) * 0.62];
      }, 22, 14)), { rotx: 25, roty: 0, rotz: 25, size: 85, shading: 0.55 });
    },
    torus3d: function (A, B, W, H, bb, p, t) {
      const thk = Math.min(0.45, fparam(p, 'thickness', 30, t) / 100);
      solidFx(A, B, W, H, bb, p, t, 'torus3d', () => meshFor('torus3d', String(thk), () => bParam(function (u, v) {
        const lon = (u - 0.5) * 2 * Math.PI, tube = v * 2 * Math.PI, R0 = 1 - thk;
        return [(R0 + thk * Math.cos(tube)) * Math.sin(lon), thk * Math.sin(tube), (R0 + thk * Math.cos(tube)) * Math.cos(lon)];
      }, 26, 12)), { rotx: 55, roty: 10, rotz: 0, size: 85, shading: 0.6 });
    },
    ring3d: function (A, B, W, H, bb, p, t) {
      const hole = Math.min(0.92, Math.max(0.1, fparam(p, 'hole', 62, t) / 100));
      const d = fparam(p, 'depth', 35, t) / 100;
      solidFx(A, B, W, H, bb, p, t, 'ring3d', () => meshFor('ring3d', hole + '|' + d, () => bTube(circlePts(1, 24), circlePts(hole, 24), d)), { rotx: 60, roty: 8, rotz: 0, size: 85, shading: 0.6 });
    },
    pyramid3d: function (A, B, W, H, bb, p, t) {
      solidFx(A, B, W, H, bb, p, t, 'pyramid3d', () => meshFor('pyramid3d', 'u', bPyramid), { rotx: 20, roty: 30, rotz: 0, size: 85, shading: 0.65 });
    },
    octahedron3d: function (A, B, W, H, bb, p, t) {
      solidFx(A, B, W, H, bb, p, t, 'octahedron3d', () => meshFor('octahedron3d', 'u', () => bOcta(0)), { rotx: 20, roty: 30, rotz: 0, size: 85, shading: 0.65 });
    },
    hexprism3d: function (A, B, W, H, bb, p, t) {
      const d = fparam(p, 'depth', 55, t) / 100;
      solidFx(A, B, W, H, bb, p, t, 'hexprism3d', () => meshFor('hexprism3d', String(d), () => bPrism(circlePts(1, 6), d)), { rotx: 25, roty: 35, rotz: 0, size: 80, shading: 0.6 });
    },
    starprism3d: function (A, B, W, H, bb, p, t) {
      const n = Math.max(4, Math.min(10, Math.round(fparam(p, 'points', 5, t))));
      const d = fparam(p, 'depth', 40, t) / 100;
      solidFx(A, B, W, H, bb, p, t, 'starprism3d', () => meshFor('starprism3d', n + '|' + d, () => bPrism(starPts(n, 0.45), d)), { rotx: 25, roty: 30, rotz: 0, size: 85, shading: 0.6 });
    },
    starpoly3d: function (A, B, W, H, bb, p, t) {
      const spike = fparam(p, 'spike', 1.1, t);
      solidFx(A, B, W, H, bb, p, t, 'starpoly3d', () => meshFor('starpoly3d', String(spike), () => bOcta(spike)), { rotx: 20, roty: 30, rotz: 0, size: 70, shading: 0.65 });
    },
    heart3d: function (A, B, W, H, bb, p, t) {
      const d = fparam(p, 'depth', 45, t) / 100;
      solidFx(A, B, W, H, bb, p, t, 'heart3d', () => meshFor('heart3d', String(d), () => bPrism(heartPts(28), d)), { rotx: 15, roty: 30, rotz: 0, size: 85, shading: 0.6 });
    },
    hollowbox3d: function (A, B, W, H, bb, p, t) {
      const wall = Math.min(0.45, Math.max(0.08, fparam(p, 'wall', 22, t) / 100));
      const d = fparam(p, 'depth', 70, t) / 100;
      const inner = 1 - wall * 2;
      const sq = [[-1, -1], [1, -1], [1, 1], [-1, 1]], si = sq.map(q => [q[0] * inner, q[1] * inner]);
      solidFx(A, B, W, H, bb, p, t, 'hollowbox3d', () => meshFor('hollowbox3d', wall + '|' + d, () => bTube(sq, si, d)), { rotx: 25, roty: 35, rotz: 0, size: 80, shading: 0.6 });
    },
    axiscross3d: function (A, B, W, H, bb, p, t) {
      const arm = Math.min(0.6, Math.max(0.15, fparam(p, 'arm', 34, t) / 100));
      solidFx(A, B, W, H, bb, p, t, 'axiscross3d', () => meshFor('axiscross3d', String(arm), () => meshMerge([
        bBox(1, arm / 2, arm / 2, 2), bBox(arm / 2, 1, arm / 2, 2), bBox(arm / 2, arm / 2, 1, 2),
      ])), { rotx: 25, roty: 35, rotz: 0, size: 80, shading: 0.6 });
    },
    pagecurl: function (A, B, W, H, bb, p, t) {
      const amount = clamp01(fparam(p, 'amount', 0.45, t));
      const ang = fparam(p, 'angle', 45, t) * Math.PI / 180;
      const radius = Math.max(0.02, fparam(p, 'radius', 20, t) / 100);
      const shading = clamp01(fparam(p, 'shading', 0.5, t));
      const S = Math.max(bb.w, bb.h), ax = bb.w / S, ay = bb.h / S;
      const tex = extractTex(A, bb);
      const mesh = bCurl(ax, ay, amount, ang, radius);   // amount animates → rebuilt per frame (cheap)
      renderMesh(B, tex, bb.w, bb.h, mesh.v, mesh.t, { cx: bb.x + bb.w / 2, cy: bb.y + bb.h / 2, R: S / 2, rx: 0, ry: 0, rz: 0, shading });
    },
    fliplayer: function (A, B, W, H, bb, p, t) {
      const m = (p.mode | 0);
      /* It flipped in place about the bounds centre and threw the original away, so all it could ever
         make was "the same layer, backwards". KEEP draws the original first and the reflection over
         it, which is what hinges a mirror out to one side and builds a symmetry composite; moving the
         PIVOT is what decides where that hinge is. */
      const fx = p.pivotx == null ? 50 : FM.evalProp(p.pivotx, t);
      const fy = p.pivoty == null ? 50 : FM.evalProp(p.pivoty, t);
      const px = fx === 50 ? bb.x + bb.w / 2 : bb.x + bb.w * (fx / 100);
      const py = fy === 50 ? bb.y + bb.h / 2 : bb.y + bb.h * (fy / 100);
      const keep = (p.keep == null ? 0 : (Math.round(FM.evalProp(p.keep, t)) | 0)) === 1;
      if (keep) B.drawImage(A, 0, 0);            // the original stays, the reflection joins it
      B.save();
      B.translate(px, py);
      B.scale(m === 1 ? 1 : -1, m === 0 ? 1 : -1);
      B.translate(-px, -py);
      B.drawImage(A, 0, 0);
      B.restore();
    },
    rasterextrude: function (A, B, W, H, bb, p, t) {
      const depth = Math.max(0, Math.min(100, fparam(p, 'depth', 40, t)));
      const ang = fparam(p, 'angle', 225, t) * Math.PI / 180;
      const dk = clamp01(fparam(p, 'darken', 0.55, t));
      const steps = Math.round(depth);
      if (!steps) { B.drawImage(A, 0, 0); return; }
      if (!_reC) _reC = document.createElement('canvas');
      _reC.width = W; _reC.height = H;
      const rctx = _reC.getContext('2d');
      baseT(rctx); rctx.clearRect(0, 0, W, H);
      rctx.globalCompositeOperation = 'source-over'; rctx.drawImage(A, 0, 0);
      rctx.globalCompositeOperation = 'source-atop';
      rctx.fillStyle = 'rgba(0,0,0,' + dk.toFixed(3) + ')';
      rctx.fillRect(0, 0, W, H);
      rctx.globalCompositeOperation = 'source-over';
      const ddx = Math.cos(ang), ddy = Math.sin(ang);
      for (let i = steps; i >= 1; i--) B.drawImage(_reC, ddx * i, ddy * i);
      B.drawImage(A, 0, 0);
    },
    // Rounded Corners: mask the layer's rendered bounds with a rounded rect. 'Apple (continuous)'
    // uses SUPERELLIPSE corners (|x/r|^n + |y/r|^n = 1, n=5) — the iOS-icon curve whose curvature
    // eases out of the straight edge instead of jumping into a circular arc, so the corner appears
    // to "come out a bit first". Sampled 16 points per corner — visually smooth at any size.
    // Liquid Glass: makes the LAYER look like a pane of frosted glass rather than painting a glass
    // sprite over the frame. Four things stacked, which is what actually sells it — none alone does:
    // a frost blur clipped back to the crisp silhouette, a little of the sharp image left showing
    // through, a diagonal specular sheen, and a two-sided bevel (light rim top-left, dark rim
    // bottom-right) built by subtracting an offset copy of the layer's own alpha from itself.
    liquidglass: (function () {
      let _gA = null, _gB = null;
      return function (A, B, W, H, bb, p, t) {
        const amt = Math.max(0, Math.min(1, fparam(p, 'amount', 1, t)));
        if (amt <= 0) { B.drawImage(A, 0, 0); return; }
        const frost = Math.max(0, fparam(p, 'frost', 8, t));
        const clarity = Math.max(0, Math.min(100, fparam(p, 'clarity', 35, t))) / 100;
        const sheen = Math.max(0, Math.min(100, fparam(p, 'sheen', 45, t))) / 100;
        const bevel = Math.max(0, fparam(p, 'bevel', 4, t));
        const tintA = Math.max(0, Math.min(100, fparam(p, 'tint', 12, t))) / 100;
        const C = hexToRGB(p.color || '#ffffff');
        const ang = fparam(p, 'angle', 135, t) * Math.PI / 180;

        if (!_gA) { _gA = document.createElement('canvas'); _gB = document.createElement('canvas'); }
        if (_gA.width !== W || _gA.height !== H) { _gA.width = _gB.width = W; _gA.height = _gB.height = H; }
        const g1 = _gA.getContext('2d'), g2 = _gB.getContext('2d');

        // ---- the glass body, built on scratch so `amount` can cross-fade it against the original
        g1.setTransform(1, 0, 0, 1, 0, 0); g1.clearRect(0, 0, W, H);
        g1.globalCompositeOperation = 'source-over'; g1.globalAlpha = 1;
        g1.filter = 'blur(' + frost.toFixed(2) + 'px) saturate(1.25) brightness(1.06)';
        g1.drawImage(A, 0, 0);
        g1.filter = 'none';
        if (clarity > 0) { g1.globalAlpha = clarity; g1.drawImage(A, 0, 0); g1.globalAlpha = 1; }
        // the blur bled past the silhouette — clip it back to the layer's own crisp alpha
        g1.globalCompositeOperation = 'destination-in';
        g1.drawImage(A, 0, 0);
        g1.globalCompositeOperation = 'source-atop';

        if (tintA > 0) {
          g1.fillStyle = 'rgba(' + C[0] + ',' + C[1] + ',' + C[2] + ',' + tintA.toFixed(3) + ')';
          g1.fillRect(0, 0, W, H);
        }
        if (sheen > 0) {
          const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2, R = Math.hypot(bb.w, bb.h) / 2;
          const gx = Math.cos(ang) * R, gy = Math.sin(ang) * R;
          const gr = g1.createLinearGradient(cx - gx, cy - gy, cx + gx, cy + gy);
          gr.addColorStop(0.00, 'rgba(255,255,255,' + (0.42 * sheen).toFixed(3) + ')');
          gr.addColorStop(0.34, 'rgba(255,255,255,' + (0.06 * sheen).toFixed(3) + ')');
          gr.addColorStop(0.52, 'rgba(255,255,255,0)');
          gr.addColorStop(0.74, 'rgba(255,255,255,' + (0.16 * sheen).toFixed(3) + ')');
          gr.addColorStop(1.00, 'rgba(255,255,255,0)');
          g1.fillStyle = gr; g1.fillRect(0, 0, W, H);
        }
        g1.globalCompositeOperation = 'source-over';

        // ---- bevel: A minus A-shifted leaves a crescent along one side of every edge, whatever
        // the silhouette is. Two passes, opposite offsets, light then dark.
        if (bevel > 0.2) {
          const dx = Math.cos(ang) * bevel, dy = Math.sin(ang) * bevel;
          [[-dx, -dy, '255,255,255', 0.55], [dx, dy, '0,0,0', 0.30]].forEach(([ox, oy, rgb, a]) => {
            g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, W, H);
            g2.globalCompositeOperation = 'source-over'; g2.globalAlpha = 1;
            g2.drawImage(A, 0, 0);
            g2.globalCompositeOperation = 'destination-out';
            g2.drawImage(A, ox, oy);
            g2.globalCompositeOperation = 'source-in';
            g2.fillStyle = 'rgb(' + rgb + ')'; g2.fillRect(0, 0, W, H);
            g1.globalCompositeOperation = 'source-atop';
            g1.globalAlpha = a;
            g1.drawImage(_gB, 0, 0);
            g1.globalAlpha = 1;
            g1.globalCompositeOperation = 'source-over';
          });
        }

        B.drawImage(A, 0, 0);
        B.globalAlpha = amt;
        B.drawImage(_gA, 0, 0);
        B.globalAlpha = 1;
      };
    })(),
    roundcorners: function (A, B, W, H, bb, p, t) {
      let r = FM.evalProp(p.radius, t); if (r == null) r = 80;
      const style = Math.round(fparam(p, 'style', 0, t));
      const x = bb.x + 2, y = bb.y + 2, w = bb.w - 4, h = bb.h - 4;   // inset the alphaBBox pad
      r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
      B.drawImage(A, 0, 0);
      if (w < 4 || h < 4) return;

      // APPLE CORNERS is an override, not a flavour of the radius. Ticked, the whole layer becomes one
      // superellipse across its full bounds — the app-icon shape, where the curve never stops turning
      // and there is no straight-edge-into-arc junction to size. That is why it ignores Radius and
      // Smoothing rather than reinterpreting them: a squircle's corner is a property of the whole
      // outline, not a corner radius you dial in. Unticked, this is the plain rounded rectangle it
      // always was, so a project saved before any of this (no `style` key -> 0) renders untouched.
      if (style === 1) {
        const n = 5;                                   // the Apple-ish exponent
        const e = 2 / n, cx = x + w / 2, cy = y + h / 2, ax = w / 2, ay = h / 2;
        const STEPS = Math.max(64, Math.min(256, Math.ceil((w + h) / 8)));
        B.save();
        B.globalCompositeOperation = 'destination-in';
        B.beginPath();
        for (let i = 0; i <= STEPS; i++) {
          const a = i / STEPS * Math.PI * 2;
          const c = Math.cos(a), sn = Math.sin(a);
          const px = cx + ax * Math.sign(c) * Math.pow(Math.abs(c), e);
          const py = cy + ay * Math.sign(sn) * Math.pow(Math.abs(sn), e);
          if (i === 0) B.moveTo(px, py); else B.lineTo(px, py);
        }
        B.closePath();
        B.fill();
        B.restore();
        return;
      }
      if (r < 1) return;
      B.save();
      B.globalCompositeOperation = 'destination-in';
      B.beginPath();
      B.roundRect(x, y, w, h, r);
      B.fill();
      B.restore();
    },
    // Directional Motion Blur, GPU edition: mean of 9 taps along the angle via successive-alpha
    // draws (k-th draw at 1/(k+1) accumulates a true average) — same geometry as the old per-pixel
    // kernel at ~1/30th the cost. Bonus: the smear now extends naturally past the silhouette edge
    // (the old kernel only wrote where alpha already existed).
    motionblur: function (A, B, W, H, bb, p, t) {
      let dist = FM.evalProp(p.distance, t); if (dist == null) dist = 20;
      dist = Math.max(0, Math.min(60, dist));
      if (dist < 1) { B.drawImage(A, 0, 0); return; }
      let ang = FM.evalProp(p.angle, t); if (ang == null) ang = 0;
      const rad = Math.max(0, Math.min(360, ang)) * Math.PI / 180;
      const dx = Math.cos(rad), dy = Math.sin(rad), step = dist / 8;
      // additive 'lighter' at 1/9 each = true premultiplied MEAN of the 9 taps — successive-alpha
      // source-over skews partial-coverage edge pixels to full opacity (hard edge, no smear)
      B.save();
      B.globalCompositeOperation = 'lighter';
      B.globalAlpha = 1 / 9;
      for (let k = 0; k <= 8; k++) {
        const off = (k - 4) * step;
        B.drawImage(A, dx * off, dy * off);
      }
      B.restore();
    },
    /* ---- Linear Repeat (queue 123) ------------------------------------------------------------
     * Ezra: "Linear repeat effect is shit and needs work, currently it just squishes horizontally
     * when you do it." He is describing the implementation exactly. It used to be a per-pixel WARP:
     *     var cellW = W / count;
     *     var lx = (x - floor(x/cellW)*cellW) / cellW;   // 0..1 inside the cell
     *     return [lx * W, y];
     * — every cell mapped its own 0..1 onto the FULL source width, so each copy contained the whole
     * picture crushed into 1/count of the frame. That is not a repeat, it is N horizontal squishes.
     * A repeat places copies at their ORIGINAL size, so this is a canvas effect now (like Tiles) and
     * not a coordinate remap: the layer's own plate is drawn again at an offset, count times. Nothing
     * is scaled, which is the whole point.
     * Spacing is a fraction of the CONTENT's extent along the axis (bb, the alpha bbox) rather than of
     * the frame, so 100% butts copies edge to edge whatever the layer's size — a frame-relative step
     * would overlap a small layer and leave gaps around a big one.
     * Steps are rounded to whole pixels for the reason Tiles documents at length: a fractional
     * destination makes canvas resample the edge column, and that soft column reads as a seam. */
    linearrepeat: function (A, B, W, H, bb, p, t, tl, layer, ps) {
      const n = Math.max(1, Math.min(12, Math.round(fparam(p, 'count', 4, t))));
      const ang = (fparam(p, 'angle', 0, t) || 0) * Math.PI / 180;    // 0° = to the right
      const spread = Math.max(0.05, Math.min(3, (fparam(p, 'spacing', 100, t) || 100) / 100));
      const fade = Math.max(0, Math.min(1, (fparam(p, 'fade', 0, t) || 0) / 100));
      B.drawImage(A, 0, 0);                                           // the original stays exactly where it is
      if (n < 2) return;
      // How far the content reaches along the repeat axis — the honest basis for "one copy over".
      const along = Math.abs(Math.cos(ang)) * bb.w + Math.abs(Math.sin(ang)) * bb.h;
      const step = Math.max(1, along * spread);
      for (let i = 1; i < n; i++) {
        const dx = Math.round(Math.cos(ang) * step * i);
        const dy = Math.round(Math.sin(ang) * step * i);
        // Nothing to see once a copy has walked entirely off the frame; stop rather than pay for it.
        if (dx <= -W || dx >= W || dy <= -H || dy >= H) break;
        if (fade) {
          const a = 1 - fade * (i / (n - 1));
          if (a <= 0.004) break;
          B.save(); B.globalAlpha = a; B.drawImage(A, dx, dy); B.restore();
        } else {
          B.drawImage(A, dx, dy);
        }
      }
    },
    tiles: function (A, B, W, H, bb, p, t, tl, layer, ps, expand) {
      const gap = Math.max(0, Math.min(0.4, fparam(p, 'gap', 8, t) / 100));
      const mirror = Math.round(fparam(p, 'mirror', 0, t)) === 1;   // fallback Off: old instances byte-identical
      const mode = Math.round(fparam(p, 'mode', 1, t));             // fallback 1 = Grid (classic): old instances byte-identical
      const whole = Math.round(fparam(p, 'source', 0, t)) === 1;    // fallback On screen: old instances byte-identical
      if (mode === 1) {
        const n = Math.max(1, Math.min(8, Math.round(fparam(p, 'count', 3, t))));
        // Cell edges snap to WHOLE pixels. W/n is fractional for most project sizes (1080/3 is fine,
        // 1920/7 is not), and a fractional destination rect makes canvas resample the edge column —
        // which shows as a faint seam between cells that no gap setting can remove. Deriving each
        // cell from rounded boundaries means cell k ends exactly where cell k+1 begins.
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const x0 = Math.round(i * W / n), x1 = Math.round((i + 1) * W / n);
          const y0 = Math.round(j * H / n), y1 = Math.round((j + 1) * H / n);
          const cw = x1 - x0, ch = y1 - y0;
          const gx = Math.round(cw * gap), gy = Math.round(ch * gap);
          // same one-pixel bleed as EXTEND: at gap 0 each cell is drawn a pixel wider so its soft
          // right/bottom edge sits UNDER its neighbour instead of beside it
          const dw = cw - gx + (gx === 0 ? 1 : 0), dh = ch - gy + (gy === 0 ? 1 : 0);
          if (dw < 1 || dh < 1) continue;
          const flx = mirror && (i % 2 === 1), fly = mirror && (j % 2 === 1);
          if (!flx && !fly) { B.drawImage(A, 0, 0, W, H, x0 + (gx >> 1), y0 + (gy >> 1), dw, dh); continue; }
          B.save();
          B.translate(x0 + (gx >> 1) + (flx ? dw : 0), y0 + (gy >> 1) + (fly ? dh : 0));
          B.scale(flx ? -1 : 1, fly ? -1 : 1);
          B.drawImage(A, 0, 0, W, H, 0, 0, dw, dh);
          B.restore();
        }
        return;
      }
      // EXTEND (default for new adds): the clip stays EXACTLY where it is at full size; copies of
      // its rendered bounds tile OUTWARD to fill the frame — an add-on around the clip, not a
      // shrink. Mirror flips alternate copies so the edges join seamlessly ("it keeps going").
      // bb is now the EXACT content rectangle (see alphaBBoxExact), so it is used as-is. The old
      // fixed ±2 inset was compensating for a padded, 4x-downsampled measurement, and it could not:
      // the fast scan's slack varies with the content, so the leftover margin rode along inside
      // every copy and showed up as a gutter that the gap slider could not close.
      // WHOLE CLIP: the tile is cut from a plate that extends PAST the frame, so a clip dragged half
      // off the edge repeats all of itself instead of the sliver that survived the crop. The plate's
      // pixel (0,0) is project (-mx,-my), so its bbox shifts by the margin to land in A/B's space —
      // the tiling loop below is unchanged and still works in A's pixels.
      // src/sx/sy = where to CUT the tile from. bx/by = where that tile sits in A and B's pixel grid
      // (they share one). For the normal plate those are the same rect. For the expanded plate they
      // differ by the margin: its pixel (0,0) is project (-mx,-my), so a bbox at ex.x sits at
      // ex.x - mx*ps in A's space. Everything below then works in A's pixels, unchanged.
      let src = A, bw = bb.w, bh = bb.h;
      let bx = bb.x, by = bb.y, sx = bb.x, sy = bb.y;
      if (whole && expand) {
        const ex = expand();
        if (ex) {
          let eb = null;
          try { eb = alphaBBoxExact(ex.cv.getContext('2d').getImageData(0, 0, ex.cv.width, ex.cv.height).data, ex.cv.width, ex.cv.height); } catch (e) { eb = null; }
          if (eb && eb.w > 2 && eb.h > 2) {
            src = ex.cv; sx = eb.x; sy = eb.y; bw = eb.w; bh = eb.h;
            bx = eb.x - Math.round(ex.mx * ex.ps); by = eb.y - Math.round(ex.my * ex.ps);
          }
        }
      }
      if (bw < 8 || bh < 8 || (bx === 0 && by === 0 && bw >= W && bh >= H)) { B.drawImage(A, 0, 0); return; }   // tiny content / already full-frame → nothing to extend
      if (!_tileC) _tileC = document.createElement('canvas');
      if (_tileC.width !== bw || _tileC.height !== bh) { _tileC.width = bw; _tileC.height = bh; }
      const tc = _tileC.getContext('2d');
      baseT(tc); tc.clearRect(0, 0, bw, bh);
      tc.drawImage(src, sx, sy, bw, bh, 0, 0, bw, bh);
      // Whole-pixel step. A fractional step means every copy lands on a fractional x/y, canvas
      // resamples it, and the soft resampled edge reads as a hairline seam between neighbours —
      // the same "gap" symptom from a different cause. At gap 0 the step IS the tile, so copies abut.
      // At gap 0 the copies OVERLAP by one pixel. Butting them exactly edge-to-edge still shows a
      // faint line, because the content's own antialiased boundary column is ~50% alpha and two of
      // those side by side composite to ~50%, not solid. One pixel of overlap lands them on top of
      // each other instead and the join goes fully opaque. With a real gap set, no overlap is wanted.
      // TWO pixels, not one. With a single pixel of overlap the two soft boundary columns land on
      // each other: 50% over 50% composites to 75%, which still reads as a line. Two puts a fully
      // opaque column under the soft one and the join goes solid. (Measured: 192 -> 255 alpha.)
      const lap = gap === 0 ? 2 : 0;
      const stepX = Math.max(1, Math.round(bw * (1 + gap)) - lap), stepY = Math.max(1, Math.round(bh * (1 + gap)) - lap);
      const iMin = Math.max(-60, -Math.ceil((bx + bw) / stepX)), iMax = Math.min(60, Math.ceil((W - bx) / stepX));
      const jMin = Math.max(-60, -Math.ceil((by + bh) / stepY)), jMax = Math.min(60, Math.ceil((H - by) / stepY));
      for (let j = jMin; j <= jMax; j++) for (let i = iMin; i <= iMax; i++) {
        if (i === 0 && j === 0) continue;   // the original draws last, on top, from the untouched plate
        const x = bx + i * stepX, y = by + j * stepY;
        if (x + bw < 0 || x > W || y + bh < 0 || y > H) continue;
        const flx = mirror && ((i % 2 + 2) % 2 === 1), fly = mirror && ((j % 2 + 2) % 2 === 1);
        if (!flx && !fly) { B.drawImage(_tileC, x, y); continue; }
        B.save();
        B.translate(x + (flx ? bw : 0), y + (fly ? bh : 0));
        B.scale(flx ? -1 : 1, fly ? -1 : 1);
        B.drawImage(_tileC, 0, 0);
        B.restore();
      }
      B.drawImage(A, 0, 0);
    },
    // ---- Move / Transform (motion about the layer's rendered bounds) ----
    wiggle: function (A, B, W, H, bb, p, t, tl, layer, ps, expand) {
      const S = ps || 1;
      const amt = fparam(p, 'amount', 40, t) * S, spd = fparam(p, 'speed', 2, t);
      const dx = amt * wnoise(tl * spd), dy = amt * wnoise(tl * spd + 100);
      const near = !!bb && (bb.x < amt || bb.y < amt || bb.x + bb.w > W - amt || bb.y + bb.h > H - amt);
      if (near && expand) {
        const ex = expand(Math.ceil(amt / S) + 2);
        FM._wigTried = (FM._wigTried || 0) + 1;
        if (ex && ex.cv) {
          FM._wigUsed = (FM._wigUsed || 0) + 1;
          B.drawImage(ex.cv, ex.mx * ex.ps - dx, ex.my * ex.ps - dy, W, H, 0, 0, W, H);
          return;
        }
      }
      B.save(); B.translate(dx, dy); B.drawImage(A, 0, 0); B.restore();
    },
    shake: function (A, B, W, H, bb, p, t, tl, layer, ps) {
      const amt = fparam(p, 'amount', 20, t) * (ps || 1), spd = fparam(p, 'speed', 12, t), tw = fparam(p, 'twist', 4, t);
      // Fallbacks are the NO-OP values, not the schema defaults — an old instance (amount/speed/twist
      // only) must keep rendering byte-identical to the original smooth-noise shake.
      const zoom = Math.max(0, Math.min(60, fparam(p, 'zoom', 0, t)));
      const jit = Math.max(0, Math.min(1, fparam(p, 'jitter', 0, t)));
      const smear = Math.max(0, Math.min(1, fparam(p, 'smear', 0, t)));
      const dir = Math.round(fparam(p, 'direction', 0, t));
      // Hard jitter: a hash-held random level per noise cycle — the stepped, snappy slam of a beat-drop
      // shake, vs wnoise's smooth drift. `jitter` crossfades between them. Deterministic (pure fn of u).
      const ihash = function (n) {
        n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
      };
      const noise = jit <= 0
        ? function (u, off) { return wnoise(u + off); }   // exact legacy path
        : function (u, off) { return (1 - jit) * wnoise(u + off) + jit * ihash((Math.floor(u * 2) + ((off * 131) | 0)) | 0); };   // ×2: a step per half-cycle keeps perceived speed
      const dampX = dir === 2 ? 0.12 : 1, dampY = dir === 1 ? 0.12 : 1;   // axis lock leaves a whisper of cross-shake so it doesn't read robotic
      const disp = function (u) { return [amt * noise(u, 0) * dampX, amt * noise(u, 55) * dampY]; };
      const u0 = tl * spd;
      const d0 = disp(u0);
      const px = bb.x + bb.w / 2, py = bb.y + bb.h / 2;
      const rot = tw * noise(u0, 200) * Math.PI / 180;
      const s = zoom > 0 ? 1 + (zoom / 100) * Math.abs(noise(u0, 313)) : 1;   // |n| → always punches IN (impact), never breathes out
      const stamp = function (dx, dy, alpha) {
        B.save();
        B.globalAlpha = alpha;
        B.translate(px + dx, py + dy);
        if (rot) B.rotate(rot);
        if (s !== 1) B.scale(s, s);
        B.translate(-px, -py);
        B.drawImage(A, 0, 0);
        B.restore();
      };
      // Smear: ghost copies trailing along the SHAKE VELOCITY (displacement now vs one frame ago), so a
      // violent frame reads as a smeared hit instead of a clean teleport. Deterministic — the previous
      // displacement is recomputed from the same noise, no cross-frame state.
      if (smear > 0) {
        const fps = (FM.scene && FM.scene.project && FM.scene.project.fps) || 30;
        const d1 = disp((tl - 1 / fps) * spd);
        const ddx = d0[0] - d1[0], ddy = d0[1] - d1[1];
        if (Math.hypot(ddx, ddy) > 1.5) {
          for (let g = 3; g >= 1; g--) stamp(d0[0] - ddx * (g / 4), d0[1] - ddy * (g / 4), smear * 0.38 * (1 - g / 4.5));
        }
      }
      stamp(d0[0], d0[1], 1);
    },
    swing: function (A, B, W, H, bb, p, t, tl) {
      const amp = fparam(p, 'angle', 15, t), spd = fparam(p, 'speed', 1, t);
      const px = bb.x + bb.w / 2, py = bb.y;   // pendulum pivot: top-centre of the layer
      B.save();
      B.translate(px, py);
      B.rotate(amp * Math.sin(2 * Math.PI * spd * tl) * Math.PI / 180);
      B.translate(-px, -py);
      B.drawImage(A, 0, 0); B.restore();
    },
    spin: function (A, B, W, H, bb, p, t, tl) {
      const spd = fparam(p, 'speed', 90, t);
      /* Speed was the only handle. Every spin started at exactly 0 degrees at the clip's start, so two
         spinning layers could never be offset from each other, and it always turned about the bounds
         centre, so it could not swing a layer around an off-centre pivot. */
      const off = p.offset == null ? 0 : FM.evalProp(p.offset, t);
      const fx = p.pivotx == null ? 50 : FM.evalProp(p.pivotx, t);
      const fy = p.pivoty == null ? 50 : FM.evalProp(p.pivoty, t);
      const px = fx === 50 ? bb.x + bb.w / 2 : bb.x + bb.w * (fx / 100);
      const py = fy === 50 ? bb.y + bb.h / 2 : bb.y + bb.h * (fy / 100);
      B.save();
      B.translate(px, py);
      B.rotate((off === 0 ? spd * tl : spd * tl + off) * Math.PI / 180);
      B.translate(-px, -py);
      B.drawImage(A, 0, 0); B.restore();
    },
    pulse: function (A, B, W, H, bb, p, t, tl) {
      const amt = fparam(p, 'amount', 0.2, t), spd = fparam(p, 'speed', 1.5, t);
      const s = 1 + amt * Math.sin(2 * Math.PI * spd * tl);
      const px = bb.x + bb.w / 2, py = bb.y + bb.h / 2;
      B.save();
      B.translate(px, py); B.scale(s, s); B.translate(-px, -py);
      B.drawImage(A, 0, 0); B.restore();
    },
    /* DRIFT AND ORBIT GET WIGGLE'S EXPANDED PLATE (queue 228) — they are the same three lines wiggle
     * was before v7.32, and they carry the same defect he reported for wiggle in #93(b).
     * The plate handed to a canvas effect is COMP-SIZED, so anything the layer had outside the frame
     * was already thrown away before the effect ran. Translating that plate slides in empty space
     * rather than the content that is really there. Measured against ground truth (the same layer
     * with no effect, genuinely moved by the same delta) on a 60x60 layer half off the left edge:
     * drift wrong over 1,519 pixels, mean error 6.38/255, WORST 255 — solid content against solid
     * nothing — and 2,048 pixels at the corner; orbit 567.
     * `expand(m)` re-renders the layer into a plate with an m-pixel margin and stamps its origin, so
     * blitting from a window shifted by the effect's own delta shows what was really out there. It
     * already caps the margin at 60% of the comp, which is what makes this safe for drift, whose
     * offset grows without bound with time — past the cap it degrades to today's behaviour rather
     * than allocating an ever-larger canvas.
     * The `near` test keeps the cost off every other frame: a layer nowhere near an edge cannot lose
     * anything, so it takes the cheap path exactly as before. */
    drift: function (A, B, W, H, bb, p, t, tl, layer, ps, expand) {
      const k = ps || 1;   // the plate is in its own pixels — a distance in project px must ride the scale
      const vx = fparam(p, 'x', 120, t) * k, vy = fparam(p, 'y', 0, t) * k;
      const dx = vx * tl, dy = vy * tl;
      const need = Math.max(Math.abs(dx), Math.abs(dy));
      const near = !!bb && need > 0.5 && (bb.x < need || bb.y < need || bb.x + bb.w > W - need || bb.y + bb.h > H - need);
      if (near && expand) {
        const ex = expand(Math.ceil(need / k) + 2);
        if (ex && ex.cv) { B.drawImage(ex.cv, ex.mx * ex.ps - dx, ex.my * ex.ps - dy, W, H, 0, 0, W, H); return; }
      }
      B.save(); B.translate(dx, dy); B.drawImage(A, 0, 0); B.restore();
    },
    orbit: function (A, B, W, H, bb, p, t, tl, layer, ps, expand) {
      const k = ps || 1;
      const r = fparam(p, 'radius', 80, t) * k, spd = fparam(p, 'speed', 0.5, t);
      const a = 2 * Math.PI * spd * tl;
      const dx = r * Math.cos(a), dy = r * Math.sin(a);
      // The RADIUS bounds how far it can ever reach, so the margin is the same all the way round and
      // the plate is built once rather than re-sized every frame of the orbit.
      const near = !!bb && r > 0.5 && (bb.x < r || bb.y < r || bb.x + bb.w > W - r || bb.y + bb.h > H - r);
      if (near && expand) {
        const ex = expand(Math.ceil(r / k) + 2);
        if (ex && ex.cv) { B.drawImage(ex.cv, ex.mx * ex.ps - dx, ex.my * ex.ps - dy, W, H, 0, 0, W, H); return; }
      }
      B.save(); B.translate(dx, dy); B.drawImage(A, 0, 0); B.restore();
    },
    // ---- Particles — deterministic generative emitter ----
    // A pure function of tl: particle i is born at bornT = i/rate and evolved from a hash of i, keeping
    // NO cross-frame state (no arrays, no Math.random, no Date.now). So the same scene time always
    // yields the same frame — scrubbing repeats exactly and the frame-stepping exporter matches the
    // preview. Only the alive window [lo,hi] is iterated and a hard cap thins it, so the loop is bounded
    // no matter how large rate*lifetime gets.
    /* `ps` (the 10th argument) is the plate scale, and every sibling motion effect here already takes
     * it — drift, orbit, wiggle, shake. Particles did not even declare it, so it used
     * layer.transform.x/y (PROJECT coordinates) directly as PLATE pixel coordinates for the emitter
     * origin, and applied speed (px/s), gravity (px/s^2) and the start/end sizes (px) as plate
     * quantities. Its own fallback `cx = W * 0.5` IS in plate units, which is what makes the mismatch
     * unambiguous rather than a matter of opinion.
     *
     * The effect of that was not "slightly off": on a phone the preview plate is around 0.3, so an
     * emitter at (540, 1200) in a 1080x1920 comp was placed at (540, 1200) on a 324x576 plate — off
     * the plate entirely. Measured in the running app: 6,301 project px of particles at 1:1 against
     * 1,600 at rs 0.30, and those 1,600 were exactly the 40x40 emitter shape and no particles at all.
     * You saw nothing while editing and then found them in the exported video.
     *
     * At ps === 1 every multiplication below is a no-op, so exports and 1:1 previews are unchanged. */
    particles: function (A, B, W, H, bb, p, t, tl, layer, ps) {
      const pk = ps || 1;   // PROJECT units -> PLATE px
      B.drawImage(A, 0, 0);   // emitter layer stays visible; particles composite on top
      if (!(tl > 0)) return;
      const pHash = function (n) {   // integer avalanche → [0,1); same n → same value, forever
        n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
        n = n ^ (n >>> 16);
        return (n >>> 0) / 4294967296;
      };
      const rd = function (k, def, lo, hi) { let v = fparam(p, k, def, t); if (!isFinite(v)) v = def; return v < lo ? lo : (v > hi ? hi : v); };
      const rate = rd('rate', 40, 1, 200);
      const lifetime = rd('lifetime', 2, 0.2, 8);
      const dirR = rd('direction', 270, 0, 360) * Math.PI / 180;
      const spreadR = rd('spread', 40, 0, 360) * Math.PI / 180;
      const speed = rd('speed', 320, 0, 1500) * pk;
      const gravity = rd('gravity', 400, -2000, 2000) * pk;
      const sizeS = rd('sizeStart', 14, 0, 200) * pk, sizeE = rd('sizeEnd', 4, 0, 200) * pk;
      const opS = rd('opacityStart', 1, 0, 1), opE = rd('opacityEnd', 0, 0, 1);
      const spinR = rd('spin', 0, -720, 720) * Math.PI / 180;
      const shape = Math.round(rd('shape', 0, 0, 4));
      const add = Math.round(rd('blend', 0, 0, 1)) === 1;
      const cs = hexToRGB(p.color || '#ffd23f'), ce = hexToRGB(p.color2 || '#ff5e5e');
      const cr = cs[0], cg = cs[1], cb = cs[2], dcr = ce[0] - cr, dcg = ce[1] - cg, dcb = ce[2] - cb;

      const maxLife = lifetime * 1.3;   // life_i = lifetime*(0.7..1.3) → the longest a particle can live
      const hi = Math.floor(tl * rate);
      if (hi < 0) return;
      let lo = Math.ceil((tl - maxLife) * rate); if (lo < 0) lo = 0;
      const CAP = 2000; let step = 1; const count = hi - lo + 1;
      if (count > CAP) step = Math.ceil(count / CAP);   // thin the loop so we never draw > CAP sprites

      const start = (layer && layer.start) || 0;
      const trx = (layer && layer.transform) ? layer.transform.x : null;
      const trY = (layer && layer.transform) ? layer.transform.y : null;
      const cx = W * 0.5, cy = H * 0.5;
      // A static emitter has a constant origin — evaluate it once; a keyframed one is sampled at each
      // particle's BIRTH time below so a moving emitter leaves a trail.
      const statX = typeof trx === 'number' && isFinite(trx), statY = typeof trY === 'number' && isFinite(trY);
      const ox0 = statX ? trx * pk : cx, oy0 = statY ? trY * pk : cy;   /* cx/cy are already plate units */
      const needsWorld = !!(layer && (layer.parent || (layer.behaviors && layer.behaviors.length)));   // plain emitters keep the cheap path
      const TAU = 6.283185307179586;

      B.save();
      if (add) B.globalCompositeOperation = 'lighter';
      B.lineCap = 'round';
      for (let i = lo; i <= hi; i += step) {
        const bornT = i / rate, age = tl - bornT;
        if (age < 0) continue;
        const life = lifetime * (0.7 + 0.6 * pHash(i * 4 + 2));
        if (age > life) continue;   // already dead this frame
        const frac = age / life;    // 0 at birth → 1 at death
        const size = sizeS + (sizeE - sizeS) * frac;
        if (size < 0.35) continue;
        const alpha = opS + (opE - opS) * frac;
        if (alpha <= 0.003) continue;

        const ang = dirR + (pHash(i * 4) - 0.5) * spreadR;
        const sp = speed * (0.6 + 0.8 * pHash(i * 4 + 1));
        const vx = Math.cos(ang) * sp, vy = Math.sin(ang) * sp;

        let ox = ox0, oy = oy0;
        if (needsWorld) {   // parented / behavior-driven emitter: full world-position resolve at birth
          const wp = emitterWorldPos(layer, start + bornT, cx / pk, cy / pk);   /* it works in PROJECT units, so hand it the fallback in those too */
          ox = wp.x * pk; oy = wp.y * pk;
        } else if (!statX || !statY) {
          const bt = start + bornT;
          if (!statX) { const v = FM.evalProp(trx, bt); ox = isFinite(v) ? v * pk : cx; }
          if (!statY) { const v = FM.evalProp(trY, bt); oy = isFinite(v) ? v * pk : cy; }
        }
        const px = ox + vx * age, py = oy + vy * age + 0.5 * gravity * age * age;
        if (!isFinite(px) || !isFinite(py)) continue;

        const col = 'rgb(' + ((cr + dcr * frac) | 0) + ',' + ((cg + dcg * frac) | 0) + ',' + ((cb + dcb * frac) | 0) + ')';
        const rad = size * 0.5;
        B.save();
        B.globalAlpha = alpha;
        B.translate(px, py);
        if (shape === 4) {   // Streak — a short line along the velocity vector
          B.rotate(Math.atan2(vy, vx));
          B.strokeStyle = col; B.lineWidth = rad < 1 ? 1 : rad;
          const L = size * 0.8;
          B.beginPath(); B.moveTo(-L, 0); B.lineTo(L, 0); B.stroke();
        } else {
          B.rotate(spinR * age + pHash(i * 4 + 3) * TAU);   // per-particle phase so shapes don't align
          B.fillStyle = col; B.beginPath();
          if (shape === 1) { B.rect(-rad, -rad, size, size); }
          else if (shape === 2) { B.moveTo(0, -rad); B.lineTo(rad * 0.8660254, rad * 0.5); B.lineTo(-rad * 0.8660254, rad * 0.5); }
          else if (shape === 3) {
            for (let k = 0; k < 10; k++) {
              const rr = (k & 1) ? rad * 0.4 : rad, a2 = -1.5707963 + k * 0.6283185;
              const xx = Math.cos(a2) * rr, yy = Math.sin(a2) * rr;
              if (k === 0) B.moveTo(xx, yy); else B.lineTo(xx, yy);
            }
          } else { B.arc(0, 0, rad, 0, TAU); }
          B.closePath(); B.fill();
        }
        B.restore();
      }
      B.restore();
    },
  };
  Object.setPrototypeOf(CANVAS_FX, null);   // own keys only — see POSTFX

  // RGB split / chromatic aberration: render the layer clean to an offscreen, then rebuild it
  // sampling the RED channel shifted +d and the BLUE channel shifted -d → coloured edge fringes.
  let _rgbA = null, _rgbB = null;
  function drawRgbSplit(ctx, layer, t, scene, d, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    /* PW/PH are project units; W/H the plate's real pixels — see plateScale. This plate used to be
     * allocated at project size whatever the preview was, and the per-pixel resample below runs over
     * the PLATE, so shrinking the preview canvas bought nothing: measured on a 1080×1920 comp, 17.3 ms
     * into a full-size target and 14.3 ms into a 0.35 one. That flatness is what makes the adaptive
     * quality ladder undo its own tier drop and latch off — soft AND slow. */
    const PW = P.width, PH = P.height;
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, P), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const dd = Math.round(Math.max(0, d) * ps);   // offset is PROJECT px, indexes the plate; × 1 on every export
    if (!_rgbA) _rgbA = document.createElement('canvas');
    if (!_rgbB) _rgbB = document.createElement('canvas');
    if (_rgbA.width !== W || _rgbA.height !== H) { _rgbA.width = W; _rgbA.height = H; }
    if (_rgbB.width !== W || _rgbB.height !== H) { _rgbB.width = W; _rgbB.height = H; }
    _rgbA.__fmRS = ps; _rgbA.__fmOX = OX; _rgbA.__fmOY = OY;   // a nested effect inherits this scale
    const actx = _rgbA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    // render the layer with the rgbsplit effect removed (full opacity, normal blend) — keeps other fx/mask/blur
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => fx ? e !== fx : e.type !== 'rgbsplit'), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    if (dd <= 0) { ctx.save(); baseT(ctx); ctx.globalAlpha = opacity; ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over'; ctx.filter = 'none'; ctx.drawImage(_rgbA, OX, OY, PWp, PHp); ctx.restore(); return; }
    const src = actx.getImageData(0, 0, W, H).data;
    const bctx = _rgbB.getContext('2d'); const out = bctx.createImageData(W, H); const o = out.data;
    // Same three additions as the adjustment-layer path: an ANGLE so the tear isn't stuck horizontal,
    // RADIAL so the offset can grow toward the edge like real lens fringing, and a GREEN shift that
    // was welded at zero. At angle 0 / radial 0 / green 0 the sampling reduces to the original
    // left-right offsets exactly, so existing projects don't move.
    const pp = (fx && fx.params) || {};
    const ang = (pp.angle == null ? 0 : FM.evalProp(pp.angle, t)) * Math.PI / 180;
    const radl = (pp.radial == null ? 0 : FM.evalProp(pp.radial, t)) / 100;
    const gsh = (pp.green == null ? 0 : FM.evalProp(pp.green, t)) * ps;   // PROJECT px → plate px
    const plain = (ang === 0 && radl === 0 && gsh === 0);
    const ux = ang === 0 ? 1 : Math.cos(ang), uy = ang === 0 ? 0 : Math.sin(ang);
    const cx = W / 2, cy = H / 2, maxR = Math.hypot(cx, cy) || 1;
    const idx = (x, y) => {
      const xi = x < 0 ? 0 : (x >= W ? W - 1 : x | 0);
      const yi = y < 0 ? 0 : (y >= H ? H - 1 : y | 0);
      return (yi * W + xi) * 4;
    };
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = (row + x) * 4;
        let ri, bi, gi = i;
        if (plain) {
          ri = (row + Math.min(W - 1, x + dd)) * 4;   // red sampled from the right
          bi = (row + Math.max(0, x - dd)) * 4;        // blue sampled from the left
        } else {
          const k = radl === 0 ? 1 : (1 - radl) + radl * (Math.hypot(x - cx, y - cy) / maxR) * 2;
          const ox = ux * dd * k, oy = uy * dd * k;
          ri = idx(x + ox, y + oy);
          bi = idx(x - ox, y - oy);
          if (gsh !== 0) gi = idx(x + ux * gsh * k, y + uy * gsh * k);
        }
        o[i] = src[ri]; o[i + 1] = src[gi + 1]; o[i + 2] = src[bi + 2];
        o[i + 3] = Math.max(src[i + 3], src[ri + 3], src[bi + 3]);
      }
    }
    bctx.putImageData(out, 0, 0);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    if (ctx.canvas === _rgbA) ctx.clearRect(OX, OY, PWp, PHp);   // two stacked RGB Splits: clear our own scratch so B replaces, not double-composites (see drawTint)
    ctx.drawImage(_rgbB, OX, OY, PWp, PHp);   // plate → project units; identical to drawImage(B,0,0) at scale 1
    ctx.restore();
  }

  // Posterize: quantize each colour channel to N levels (banded / poster look).
  let _psA = null, _psB = null;
  function drawPosterize(ctx, layer, t, scene, levels, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = P.width, PH = P.height;   // see plateScale
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, P), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const q = Math.max(2, Math.round(levels));
    if (!_psA) _psA = document.createElement('canvas');
    if (!_psB) _psB = document.createElement('canvas');
    if (_psA.width !== W || _psA.height !== H) { _psA.width = W; _psA.height = H; }
    if (_psB.width !== W || _psB.height !== H) { _psB.width = W; _psB.height = H; }
    _psA.__fmRS = ps; _psA.__fmOX = OX; _psA.__fmOY = OY;
    const actx = _psA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => fx ? e !== fx : e.type !== 'posterize'), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    const img = actx.getImageData(0, 0, W, H), d = img.data;
    posterizePixels(d, q, (fx && fx.params) || {}, t);
    _psB.getContext('2d').putImageData(img, 0, 0);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    if (ctx.canvas === _psA) ctx.clearRect(OX, OY, PWp, PHp);   // two stacked Posterizes: clear our own scratch so B replaces, not double-composites (see drawTint)
    ctx.drawImage(_psB, OX, OY, PWp, PHp);   // plate → project units; identical at scale 1
    ctx.restore();
  }

  // Tint / colorize: map each pixel's luminance onto a colour (black→black, white→tint), blended
  // with the original by `amount` — a quick duotone/colour-wash look.
  let _tiA = null, _tiB = null;
  // FOG (Camera Options): a flat colour laid over a layer by its DEPTH — far layers wash out toward
  // it, near ones stay clean. It has to go on a plate rather than a fillRect inside drawLayer: the
  // wash must clip to the layer's own alpha (source-atop, or it would tint the whole bounding box
  // around a glyph or a star), and drawLayer has eight early-return branches, so there is no single
  // point inside it where the content is known to be finished. Same shape as drawTint below, minus
  // its per-pixel pass — one composited fillRect does the entire job.
  let _fogA = null, _fogBusy = false;
  function drawFogLayer(ctx, layer, t, scene, amt) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const W = P.width, H = P.height;
    if (!_fogA) _fogA = document.createElement('canvas');
    if (_fogA.width !== W || _fogA.height !== H) { _fogA.width = W; _fogA.height = H; }
    const a = _fogA.getContext('2d');
    baseT(a); a.clearRect(0, 0, W, H);
    a.globalAlpha = 1; a.globalCompositeOperation = 'source-over'; a.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    _fogBusy = true;                                   // the plate's own draw must not re-enter here
    try { drawLayer(a, tmp, t, scene); } finally { _fogBusy = false; }
    a.save(); a.setTransform(1, 0, 0, 1, 0, 0);
    a.globalCompositeOperation = 'source-atop';        // the wash clips to the layer's own pixels
    a.globalAlpha = amt;
    a.fillStyle = (_camLens && _camLens.fog && _camLens.fog.color) || '#ffffff';
    a.fillRect(0, 0, W, H);
    a.restore();
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    if (ctx.canvas === _fogA) ctx.clearRect(0, 0, W, H);   // nested plates: ctx IS our scratch → clear so this replaces rather than double-composites
    ctx.drawImage(_fogA, 0, 0);
    ctx.restore();
  }

  function drawTint(ctx, layer, t, scene, amount, colorHex, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = P.width, PH = P.height;   // see plateScale
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, P), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const am = clamp01(amount), C = hexToRGB(colorHex || '#ff3366');
    if (!_tiA) _tiA = document.createElement('canvas');
    if (!_tiB) _tiB = document.createElement('canvas');
    if (_tiA.width !== W || _tiA.height !== H) { _tiA.width = W; _tiA.height = H; }
    if (_tiB.width !== W || _tiB.height !== H) { _tiB.width = W; _tiB.height = H; }
    _tiA.__fmRS = ps; _tiA.__fmOX = OX; _tiA.__fmOY = OY;
    const actx = _tiA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => fx ? e !== fx : e.type !== 'tint'), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    const img = actx.getImageData(0, 0, W, H), d = img.data;
    tintPixels(d, am, C, (fx && fx.params) || {}, t);
    _tiB.getContext('2d').putImageData(img, 0, 0);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    if (ctx.canvas === _tiA) ctx.clearRect(OX, OY, PWp, PHp);   // two stacked Tints: ctx IS our scratch A (holds the clean layer) → clear so B replaces instead of double-compositing the edges
    ctx.drawImage(_tiB, OX, OY, PWp, PHp);
    ctx.restore();
  }

  // Threshold: hard 2-tone cut on luminance (black below the level, white above). Pair with Tint
  // for a duotone. Alpha is preserved so only the visible shape is split.
  let _thA = null, _thB = null;
  function drawThreshold(ctx, layer, t, scene, level, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = P.width, PH = P.height;   // see plateScale
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, P), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const cut = clamp01(level) * 255;
    if (!_thA) _thA = document.createElement('canvas');
    if (!_thB) _thB = document.createElement('canvas');
    if (_thA.width !== W || _thA.height !== H) { _thA.width = W; _thA.height = H; }
    if (_thB.width !== W || _thB.height !== H) { _thB.width = W; _thB.height = H; }
    _thA.__fmRS = ps; _thA.__fmOX = OX; _thA.__fmOY = OY;
    const actx = _thA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => fx ? e !== fx : e.type !== 'threshold'), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    const img = actx.getImageData(0, 0, W, H), d = img.data;
    thresholdPixels(d, cut, (fx && fx.params) || {}, t);
    _thB.getContext('2d').putImageData(img, 0, 0);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    if (ctx.canvas === _thA) ctx.clearRect(OX, OY, PWp, PHp);   // two stacked Thresholds: clear our own scratch so B replaces, not double-composites (see drawTint)
    ctx.drawImage(_thB, OX, OY, PWp, PHp);   // plate → project units; identical at scale 1
    ctx.restore();
  }

  // Duotone: map luminance across two colours (shadows → highlights), blended by `amount`. The
  // classic print/Spotify look — distinct from Tint (which keeps the original toward one colour).
  let _duA = null, _duB = null;
  function drawDuotone(ctx, layer, t, scene, amount, shadowHex, hiHex, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = P.width, PH = P.height;   // see plateScale
    // Covers what the TARGET covers, not the comp — see nestedPlate (queue 323).
    const _np = nestedPlate(ctx, P), ps = _np.ps, OX = _np.OX, OY = _np.OY;
    const W = _np.W, H = _np.H, PWp = _np.PWp, PHp = _np.PHp;
    const am = clamp01(amount), A = hexToRGB(shadowHex || '#241a52'), B = hexToRGB(hiHex || '#ff9e5e');
    if (!_duA) _duA = document.createElement('canvas');
    if (!_duB) _duB = document.createElement('canvas');
    if (_duA.width !== W || _duA.height !== H) { _duA.width = W; _duA.height = H; }
    if (_duB.width !== W || _duB.height !== H) { _duB.width = W; _duB.height = H; }
    _duA.__fmRS = ps; _duA.__fmOX = OX; _duA.__fmOY = OY;
    const actx = _duA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, PWp, PHp);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => fx ? e !== fx : e.type !== 'duotone'), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    const img = actx.getImageData(0, 0, W, H), d = img.data;
    duotonePixels(d, am, A, B, (fx && fx.params) || {}, t);
    _duB.getContext('2d').putImageData(img, 0, 0);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    if (ctx.canvas === _duA) ctx.clearRect(OX, OY, PWp, PHp);   // two stacked Duotones: clear our own scratch so B replaces, not double-composites (see drawTint)
    ctx.drawImage(_duB, OX, OY, PWp, PHp);   // plate → project units; identical at scale 1
    ctx.restore();
  }

  // 8x8 ordered matrix, normalised 0..1 — used to break gradient-map banding on video, where a
  // straight two-colour ramp shows visible steps that no amount of colour choice can hide.
  const BAYER8 = (function () {
    const m = [0,32,8,40,2,34,10,42,48,16,56,24,50,18,58,26,12,44,4,36,14,46,6,38,60,28,52,20,62,30,54,22,
               3,35,11,43,1,33,9,41,51,19,59,27,49,17,57,25,15,47,7,39,13,45,5,37,63,31,55,23,61,29,53,21];
    return m.map(v => v / 64);
  })();

  // Tint kernel, shared by drawTint and applyPixelFx. RANGE restricts the wash to part of the tonal
  // scale, which is what makes split-toning possible (cool shadows, warm highlights = two Tints).
  // PRESERVE keeps each pixel's original luminance so the tint is purely a colour move — without it
  // tinting toward a dark colour also crushes the image, which is why it always flattened contrast.
  const TINT_W = [
    null,                                   // All — no weighting, the original behaviour
    (l) => (1 - l) * (1 - l),               // Shadows
    (l) => 1 - Math.abs(2 * l - 1),         // Midtones
    (l) => l * l,                           // Highlights
  ];
  function tintPixels(d, am, C, p, t) {
    const rng = p.range == null ? 0 : (Math.round(FM.evalProp(p.range, t)) | 0);
    const pres = p.preserve == null ? 0 : (Math.round(FM.evalProp(p.preserve, t)) | 0);
    const wf = TINT_W[rng > 0 && rng < TINT_W.length ? rng : 0];
    if (!wf && !pres) {
      for (let i = 0; i < d.length; i += 4) {
        const l = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
        d[i] = d[i] + (l * C[0] - d[i]) * am;
        d[i + 1] = d[i + 1] + (l * C[1] - d[i + 1]) * am;
        d[i + 2] = d[i + 2] + (l * C[2] - d[i + 2]) * am;
      }
      return;
    }
    for (let i = 0; i < d.length; i += 4) {
      const r0 = d[i], g0 = d[i + 1], b0 = d[i + 2];
      const l = (r0 * 0.299 + g0 * 0.587 + b0 * 0.114) / 255;
      const k = am * (wf ? wf(l) : 1);
      let nr = r0 + (l * C[0] - r0) * k, ng = g0 + (l * C[1] - g0) * k, nb = b0 + (l * C[2] - b0) * k;
      if (pres) {
        const l1 = 0.299 * nr + 0.587 * ng + 0.114 * nb;
        if (l1 > 0.0001) { const s = (l * 255) / l1; nr *= s; ng *= s; nb *= s; }
      }
      d[i] = nr; d[i + 1] = ng; d[i + 2] = nb;
    }
  }

  // Posterize kernel, shared by drawPosterize and applyPixelFx. GAMMA decides WHERE the bands fall
  // (quantising in a warped space puts more of them in the shadows, where banding shows); CHANNELS
  // can quantise luminance only, so hue survives instead of collapsing to a colour-clash; MIX fades
  // the whole thing back. Defaults short-circuit to the original loop — the warped expression does
  // not round identically even at gamma 1.
  function posterizePixels(d, q, p, t) {
    const step = 255 / (q - 1);
    const mix = p.mix == null ? 1 : FM.evalProp(p.mix, t);
    const ch = p.channels == null ? 0 : (Math.round(FM.evalProp(p.channels, t)) | 0);
    const gm = p.gamma == null ? 1 : FM.evalProp(p.gamma, t);
    if (mix === 1 && ch === 0 && gm === 1) {
      for (let i = 0; i < d.length; i += 4) { d[i] = Math.round(Math.round(d[i] / step) * step); d[i + 1] = Math.round(Math.round(d[i + 1] / step) * step); d[i + 2] = Math.round(Math.round(d[i + 2] / step) * step); }
      return;
    }
    const ig = 1 / Math.max(0.05, gm);
    const quant = (v) => {
      if (gm === 1) return Math.round(Math.round(v / step) * step);
      const x = Math.pow(v / 255, ig);
      return 255 * Math.pow(Math.round(x * (q - 1)) / (q - 1), gm);
    };
    const m = mix < 0 ? 0 : (mix > 1 ? 1 : mix);
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      let nr, ng, nb;
      if (ch === 1) {                                   // luma only — keep the colour, band the tone
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        const s = l > 0.5 ? quant(l) / l : 1;
        nr = r * s; ng = g * s; nb = b * s;
      } else { nr = quant(r); ng = quant(g); nb = quant(b); }
      d[i] = r + (nr - r) * m; d[i + 1] = g + (ng - g) * m; d[i + 2] = b + (nb - b) * m;
    }
  }

  // The one duotone kernel, shared by drawDuotone and applyPixelFx — same reason as thresholdPixels
  // below: two copies of a ramp is how the per-layer and adjustment-layer versions drift apart.
  // BALANCE bends the luma curve so the handover between shadow and highlight colour can move
  // (every duotone used to land in exactly the same place); CONTRAST widens or flattens the ramp.
  // 0 / 100 short-circuits to the original straight line — 0.5 + (x - 0.5) is NOT exactly x.
  function duotonePixels(d, am, A, B, p, t) {
    const bal = p.balance == null ? 0 : FM.evalProp(p.balance, t);
    const con = p.contrast == null ? 100 : FM.evalProp(p.contrast, t);
    const plain = (bal === 0 && con === 100);
    const g = plain ? 1 : Math.pow(2, -bal / 100), k = con / 100;
    for (let i = 0; i < d.length; i += 4) {
      let l = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;   // luma 0..1
      if (!plain) { l = Math.pow(l, g); l = 0.5 + (l - 0.5) * k; l = l < 0 ? 0 : (l > 1 ? 1 : l); }
      d[i] = d[i] + ((A[0] + (B[0] - A[0]) * l) - d[i]) * am;
      d[i + 1] = d[i + 1] + ((A[1] + (B[1] - A[1]) * l) - d[i + 1]) * am;
      d[i + 2] = d[i + 2] + ((A[2] + (B[2] - A[2]) * l) - d[i + 2]) * am;
    }
  }

  // The one threshold kernel, shared by the per-layer path (drawThreshold) and the adjustment-layer
  // path (applyPixelFx) — they used to hold two copies of the same loop, which is exactly how the
  // two drift apart. Softness 0 with black/white is the original hard cut, byte for byte.
  function thresholdPixels(d, cut, p, t) {
    const softPc = p.softness == null ? 0 : FM.evalProp(p.softness, t);
    const loHex = p.color || '#000000', hiHex = p.color2 || '#ffffff';
    if (softPc === 0 && loHex === '#000000' && hiHex === '#ffffff') {
      for (let i = 0; i < d.length; i += 4) {
        const v = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) >= cut ? 255 : 0;
        d[i] = v; d[i + 1] = v; d[i + 2] = v;
      }
      return;
    }
    const A = hexToRGB(loHex), B = hexToRGB(hiHex);
    const half = Math.max(0, softPc) / 100 * 255 / 2;          // softness is a % of full range
    for (let i = 0; i < d.length; i += 4) {
      const L = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      let k;
      if (half <= 0) k = L >= cut ? 1 : 0;
      else { k = (L - (cut - half)) / (2 * half); k = k < 0 ? 0 : (k > 1 ? 1 : k); k = k * k * (3 - 2 * k); }
      d[i] = A[0] + (B[0] - A[0]) * k; d[i + 1] = A[1] + (B[1] - A[1]) * k; d[i + 2] = A[2] + (B[2] - A[2]) * k;
    }
  }

  // Mirror / kaleidoscope: render the layer clean, then reflect one half onto the other.
  /* DEPTH-POOLED, same reason as drawPixelate above. drawMirror renders the clean layer into a plate
   * and then blits mirrored strips FROM that plate INTO ctx. Stack two Mirrors — the standard
   * kaleidoscope build, Left→Right plus Top→Bottom — and the outer call re-enters drawLayer with the
   * plate's own context as the target, so the inner call's source and destination were the SAME
   * bitmap. Every strip blit was source-over onto the pixels it was reading, so nothing was ever
   * replaced and the inner Mirror did literally nothing.
   *
   * Verified in the report: 240x240 comp, 50x50 shape at x=180 (entirely in the right half). With
   * [Mirror L→R] alone the frame has 0 opaque pixels — correct, it keeps the empty left half and
   * mirrors it. Adding a second Mirror yields 5000 opaque pixels at x 155-204, the layer's ORIGINAL
   * un-mirrored position: adding an effect RESURRECTED content the previous effect had removed.
   *
   * A `ctx.canvas === _miA` clearRect guard cannot fix this one — the strip loop reads the plate
   * while writing it, so the output has to land somewhere else. Pooling gives the inner call its own
   * plate, which makes source and destination different canvases by construction. */
  const _miPool = [];
  let _miDepth = 0;
  function drawMirror(ctx, layer, t, scene, mode, fx, position) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const W = P.width, H = P.height; mode = Math.round(mode) || 0;
    const _d = _miDepth++;
    try {
    if (!_miPool[_d]) _miPool[_d] = document.createElement('canvas');
    const _miA = _miPool[_d];
    if (_miA.width !== W || _miA.height !== H) { _miA.width = W; _miA.height = H; }   // cleared below
    const actx = _miA.getContext('2d');
    baseT(actx); actx.clearRect(0, 0, W, H);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => fx ? e !== fx : e.type !== 'mirror'), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    // The seam is movable (position %, default 50 = the old hardcoded half-frame). Past the first
    // reflection the strip MIRROR-TILES rather than stopping: an axis at 30% would otherwise leave
    // the far 40% of the frame empty, i.e. the effect would delete content. At 50% the loop emits
    // exactly the two drawImage calls it always did (2*(W/2) === W), so old projects are untouched.
    const pos = clamp01((position == null ? 50 : position) / 100);
    const ax = W * pos, ay = H * pos, LIM = 64;
    let k;
    if (mode === 0) {           // Left → Right
      const aw = ax; if (aw < 0.5) { ctx.drawImage(_miA, 0, 0); ctx.restore(); return; }   // seam on the frame edge: nothing to mirror, so pass the layer through rather than erase it
      for (k = 0; k * aw < W && k < LIM; k++) {
        if (k % 2 === 0) ctx.drawImage(_miA, 0, 0, aw, H, k * aw, 0, aw, H);
        else { ctx.save(); ctx.translate((k + 1) * aw, 0); ctx.scale(-1, 1); ctx.drawImage(_miA, 0, 0, aw, H, 0, 0, aw, H); ctx.restore(); }
      }
    } else if (mode === 1) {    // Right → Left
      const aw = W - ax; if (aw < 0.5) { ctx.drawImage(_miA, 0, 0); ctx.restore(); return; }   // seam on the frame edge: nothing to mirror, so pass the layer through rather than erase it
      for (k = 0; ax - k * aw + aw > 0 && k < LIM; k++) {
        if (k % 2 === 0) ctx.drawImage(_miA, ax, 0, aw, H, ax - k * aw, 0, aw, H);
        else { ctx.save(); ctx.translate(ax - k * aw + W, 0); ctx.scale(-1, 1); ctx.drawImage(_miA, ax, 0, aw, H, ax, 0, aw, H); ctx.restore(); }
      }
    } else if (mode === 2) {    // Top → Bottom
      const ah = ay; if (ah < 0.5) { ctx.drawImage(_miA, 0, 0); ctx.restore(); return; }   // seam on the frame edge: nothing to mirror, so pass the layer through rather than erase it
      for (k = 0; k * ah < H && k < LIM; k++) {
        if (k % 2 === 0) ctx.drawImage(_miA, 0, 0, W, ah, 0, k * ah, W, ah);
        else { ctx.save(); ctx.translate(0, (k + 1) * ah); ctx.scale(1, -1); ctx.drawImage(_miA, 0, 0, W, ah, 0, 0, W, ah); ctx.restore(); }
      }
    } else {                    // Bottom → Top
      const ah = H - ay; if (ah < 0.5) { ctx.drawImage(_miA, 0, 0); ctx.restore(); return; }   // seam on the frame edge: nothing to mirror, so pass the layer through rather than erase it
      for (k = 0; ay - k * ah + ah > 0 && k < LIM; k++) {
        if (k % 2 === 0) ctx.drawImage(_miA, 0, ay, W, ah, 0, ay - k * ah, W, ah);
        else { ctx.save(); ctx.translate(0, ay - k * ah + H); ctx.scale(1, -1); ctx.drawImage(_miA, 0, ay, W, ah, 0, ay, W, ah); ctx.restore(); }
      }
    }
    ctx.restore();
    } finally { _miDepth--; }   // the four `aw/ah < 0.5` early returns above exit through here too
  }

  // Pixelate / mosaic: render the layer clean, downscale (averaging) then upscale with smoothing off.
  /* DEPTH-POOLED, not singletons. Two Pixelate effects on one layer means the OUTER call renders the
   * clean layer into its plate and then re-enters drawLayer, so the INNER call's ctx.canvas IS that
   * same plate — already holding the clean, un-pixelated layer — and it composited source-over
   * without clearing. Verified in the app: 240x240 comp, 100x100 shape centred; with one Pixelate the
   * pixel at (70,70) is fully transparent (mosaic cell rounding removed the corner), with two stacked
   * it is fully opaque (200,60,30,255) — the sharp original bleeding through everywhere the mosaic had
   * made the plate transparent, 784 pixels different, max alpha delta 255.
   *
   * A `ctx.canvas === _pxA` clearRect guard — which is what every sibling effect uses — is NOT enough
   * here: the `size <= 1` early return blits _pxA into ctx, so clearing first would erase its own
   * source on that path. Pooling by depth avoids the aliasing entirely instead of special-casing each
   * branch, and is the pattern this file already uses for pixel effects (_pfPool) and 3D tilt
   * (_t3Pool). Same class as the nested-group unit bug recorded in BUG-HUNT.md. */
  const _pxPool = [];
  let _pxDepth = 0;
  function drawPixelate(ctx, layer, t, scene, size, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    /* Covers what the TARGET covers — see nestedPlate (queue 323). This plate works in PROJECT units
       rather than plate pixels (the block size below is a project length, and the mosaic is meant to be
       comp-resolution whatever the preview scale is), so the region is taken in those units too and the
       origin is carried on the canvas for baseT to apply. */
    const _np = nestedPlate(ctx, P);
    const OX = _np.OX, OY = _np.OY;
    const W = Math.max(1, Math.round(_np.PWp)), H = Math.max(1, Math.round(_np.PHp));
    size = Math.max(1, Math.round(size));
    const _d = _pxDepth++;
    try {
    if (!_pxPool[_d]) _pxPool[_d] = { A: document.createElement('canvas'), S: document.createElement('canvas') };
    const _pxA = _pxPool[_d].A, _pxS = _pxPool[_d].S;
    if (_pxA.width !== W || _pxA.height !== H) { _pxA.width = W; _pxA.height = H; }   // cleared below
    _pxA.__fmRS = 1; _pxA.__fmOX = OX; _pxA.__fmOY = OY;   // identity scale, but the plate's own origin
    const actx = _pxA.getContext('2d');
    baseT(actx); actx.clearRect(OX, OY, W, H);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => fx ? e !== fx : e.type !== 'pixelate'), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
    drawLayer(actx, tmp, t, scene);
    ctx.save();
    baseT(ctx);
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    if (size <= 1) { ctx.drawImage(_pxA, OX, OY, W, H); ctx.restore(); return; }
    // ASPECT stretches the block on one axis: 100 is the square block this always made, low values
    // give wide CRT-style cells, high values give tall ones. SMOOTH keeps the upscale interpolated
    // instead of nearest-neighbour, which is a low-res look rather than a mosaic.
    const fxp = (fx && fx.params) || {};
    const aspect = Math.max(25, Math.min(400, fxp.aspect == null ? 100 : FM.evalProp(fxp.aspect, t))) / 100;
    const soft = Math.round(fxp.smooth == null ? 0 : FM.evalProp(fxp.smooth, t)) === 1;
    const sizeY = aspect === 1 ? size : Math.max(1, size * aspect);
    const sw = Math.max(1, Math.round(W / size)), sh = Math.max(1, Math.round(H / sizeY));
    _pxS.width = sw; _pxS.height = sh;
    const sctx = _pxS.getContext('2d');
    sctx.clearRect(0, 0, sw, sh); sctx.imageSmoothingEnabled = true;
    sctx.drawImage(_pxA, 0, 0, sw, sh);                 // downscale (block-average)
    ctx.imageSmoothingEnabled = soft;
    ctx.drawImage(_pxS, 0, 0, sw, sh, OX, OY, W, H);      // upscale → blocky (or soft)
    ctx.imageSmoothingEnabled = true;
    ctx.restore();
    } finally { _pxDepth--; }
  }

  /* Fill POSITION (v5.46 — drag on the canvas while Colour & Fill's Gradient/Media tab is open).
   * Both offsets are stored NORMALISED to the fill box: 1.0 = one box width. That unit is the whole
   * trick. The box is already expressed in the ctx's own transform space at every call site (shape
   * local px, media source px, project px for a flattened group), so frac × box.w lands in the same
   * space automatically — no plateScale factor, no drift when the preview renders at 0.34× or 4×,
   * and no re-derivation when the layer is scaled, rotated or skewed. */
  function clampAbs(v, m) { return v > m ? m : (v < -m ? -m : v); }
  // How far a cover-fitted picture may pan before its own edge would enter the clip (normalised).
  function panLimit(w, h, dw, dh) { return { x: Math.max(0, (dw - w) / 2) / (w || 1), y: Math.max(0, (dh - h) / 2) / (h || 1) }; }

  // Two-stop gradient (linear/radial) spanning a box {x,y,w,h} in the current transform space.
  function buildGradient(ctx, grad, box, t) {
    const c0 = FM.evalProp(grad.c0, t || 0) || '#ffffff', c1 = FM.evalProp(grad.c1, t || 0) || '#000000';
    // grad.ox/oy move the gradient's CENTRE (radial core / conic pivot / the midpoint the linear ramp
    // is built around). Read through evalProp so a keyframed centre animates like any other prop.
    const gox = (FM.evalProp(grad.ox, t || 0) || 0) * box.w;
    const goy = (FM.evalProp(grad.oy, t || 0) || 0) * box.h;
    const cx = box.x + box.w / 2 + gox, cy = box.y + box.h / 2 + goy;
    let g;
    if (grad.type === 'radial') {
      g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, Math.hypot(box.w, box.h) / 2));
    } else if (grad.type === 'angular' && ctx.createConicGradient) {
      g = ctx.createConicGradient((grad.angle || 0) * Math.PI / 180, cx, cy);
      g.addColorStop(0, c0); g.addColorStop(0.5, c1); g.addColorStop(1, c0);   // seamless wrap around the sweep
      return g;
    } else {
      const ang = (grad.angle || 0) * Math.PI / 180, dx = Math.cos(ang), dy = Math.sin(ang);
      const half = (Math.abs(dx) * box.w + Math.abs(dy) * box.h) / 2 || 1;
      g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
    }
    g.addColorStop(0, c0); g.addColorStop(1, c1);
    return g;
  }
  // Effective fill mode: explicit layer.fillMode, else derived from legacy fields so old projects
  // render byte-identically. One of 'none' | 'solid' | 'gradient' | 'media'. Media/groups default
  // to 'none' (show their own content) — shapes/text default to 'solid'.
  FM.fillModeOf = function (layer) {
    if (layer.fillMode) return layer.fillMode;
    if (layer.fillGradient && layer.fillGradient.enabled) return 'gradient';
    return (layer.type === 'shape' || layer.type === 'text') ? 'solid' : 'none';
  };
  // Does the fill system own this layer's colour right now? (drawn fill replaces/paints the content,
  // so the legacy colorGrade hue/sat filter must NOT shift the picked colour — WYSIWYG.)
  function fillOwnsColor(layer) {
    if (layer.type === 'shape' || layer.type === 'text') return true;
    return layer.fillMode != null && layer.fillMode !== 'none';
  }
  FM.layerHasGradient = function (layer) { return FM.fillModeOf(layer) === 'gradient' && !!layer.fillGradient; };

  /* The exact box paintFillInPath / buildGradient are handed for this layer, in the layer's own
   * local units. fill-drag.js converts a screen gesture into the normalised fill offsets through
   * this, so the drag gain can never drift from what the renderer actually uses. Deliberately NOT
   * FM.layerSize(): that one answers a different question (the selection box) and for text it
   * measures a taller box than the gradient is built in — close enough to look right and wrong
   * enough to make a vertical drag lag the finger.
   * `world: true` marks a box that is already in PROJECT space (a flattened group's silhouette is
   * painted over the whole frame), so the caller must not undo any layer transform for it. */
  FM.fillBoxOf = function (layer, t) {
    t = t || 0;
    if (layer.type === 'group') { const P = FM.scene.project; return { w: P.width || 1, h: P.height || 1, world: true }; }
    if (layer.type === 'shape') return { w: layer.shapeW || 400, h: layer.shapeH || 300 };
    if (layer.type === 'text') {
      // Mirror the text branch's own measurement, effects and all — same font string, same
      // applyTextEffects pass, same line breaking, same total+fs height.
      const c = document.createElement('canvas').getContext('2d');
      c.font = (layer.italic ? 'italic ' : '') + (layer.bold ? '700 ' : '') + (layer.fontSize || 96) + 'px ' + (layer.fontFamily || 'sans-serif');
      let src = (layer.captions && layer.captions.length) ? (FM.activeCaption(layer, t) || '') : (layer.text || '');
      const te = FM.applyTextEffects(layer, src, (layer.letterSpacing || 0), t, FM.scene);
      src = te.text;
      if ('letterSpacing' in c) c.letterSpacing = te.letterSpacing + 'px';
      if ('wordSpacing' in c) c.wordSpacing = (te.wordSpacing || 0) + 'px';
      const lines = FM.textLines(c, layer, src);
      const fs = layer.fontSize || 96, lh = fs * (te.lineHeight || 1.15), total = (lines.length - 1) * lh;
      let maxW = 1; lines.forEach(l => { maxW = Math.max(maxW, c.measureText(l).width); });
      return { w: maxW, h: total + fs };
    }
    const m = FM.media.get(layer.id), cr = FM.cropOf(layer, t);
    return { w: (cr && cr.w) || (m && m.width) || 100, h: (cr && cr.h) || (m && m.height) || 100 };
  };
  /* How far a media fill may pan before the picture's own edge would show, in the same normalised
   * units the offsets are stored in. The drag tool clamps against this so the model matches the
   * pixels: without it the value keeps growing past what paintFillInPath will draw and dragging back
   * does nothing until you have unwound the excess. null = picture not decoded yet (don't clamp). */
  FM.fillPanLimit = function (layer, t) {
    const img = getFillImage(layer); if (!img || !img.width) return null;
    const b = FM.fillBoxOf(layer, t);
    const sc = Math.max(b.w / img.width, b.h / img.height);
    return panLimit(b.w, b.h, img.width * sc, img.height * sc);
  };
  // Copy Background: does this layer copy the backdrop below it? Magnify Background is the same
  // draw — one plate, footprint-clipped backdrop — with a scale applied to the copy, so it routes
  // through the SAME branch rather than through the post-effect pipeline (see the catalog note).
  const COPYBG_FX = { copybg: 1, magnifybg: 1 };
  Object.setPrototypeOf(COPYBG_FX, null);   // own keys only — see POSTFX
  FM.hasCopyBg = function (layer) { return !!(layer.effects && layer.effects.some(function (e) { return COPYBG_FX[e.type] && e.enabled !== false; })); };
  /* Which effects need a snapshot of everything drawn BELOW this layer. Copy Background was the only
   * one; Light Wrap needs the same picture for the opposite reason — it does not replace the layer
   * with the backdrop, it bleeds the backdrop's light around the layer's own edge. The capture is
   * gated because it is a full-frame blit per layer per frame, so only layers that ask for it pay. */
  const BG_SNAP_FX = { copybg: 1, lightwrap: 1, magnifybg: 1 };
  Object.setPrototypeOf(BG_SNAP_FX, null);   // own keys only — see POSTFX
  FM.needsBgSnap = function (layer) {
    return !!(layer.effects && layer.effects.some(function (e) { return BG_SNAP_FX[e.type] && e.enabled !== false; }));
  };
  // Media-fill pictures (a shape filled with an image), decoded lazily from the self-contained data
  // URL stashed on layer.fillImage — needs no extra IndexedDB plumbing and survives reload.
  const _fillImg = {};
  function getFillImage(layer) {
    const src = layer.fillImage;
    if (!src) return null;
    let rec = _fillImg[layer.id];
    if (!rec || rec.src !== src) {
      // bounded: entries were never evicted, so deleted layers / swapped fills / old projects kept
      // their decoded Images (plus multi-MB data-URL strings) reachable for the whole session.
      // Evict only a DEAD entry (its layer left the scene) — never keys[0], which is the next live
      // layer about to be drawn: FIFO eviction chased the draw pointer and thrashed every fill to the
      // blue placeholder + re-decoded every image every frame once a project had >40 media fills.
      const keys = Object.keys(_fillImg);
      if (keys.length > 40) {
        const live = new Set((FM.scene && FM.scene.layers || []).map(l => l.id));   // flat array incl. group children
        const dead = keys.find(k => !live.has(k) && k !== layer.id);
        if (dead) delete _fillImg[dead];
      }
      rec = _fillImg[layer.id] = { src: src, img: new Image(), ready: false };
      rec.img.onload = () => { rec.ready = true; FM.requestRender(); };
      rec.img.onerror = () => { rec.failed = true; };   // corrupt data URL → placeholder, no endless retry
      rec.img.src = src;
    }
    return rec.ready ? rec.img : null;
  }
  // Paint the CURRENT path with the layer's fill (solid / gradient / media), honouring fillOpacity
  // and colour keyframes. Shared by the shape branch and the media fill-override so a rect, a video
  // and a group silhouette all colour identically. Assumes the caller traced the path.
  function paintFillInPath(ctx, layer, t, ox, oy, w, h) {
    const fmode = FM.fillModeOf(layer);
    if (fmode === 'none') return;
    const prevA = ctx.globalAlpha;
    ctx.globalAlpha = prevA * (layer.fillOpacity != null ? clamp01(layer.fillOpacity) : 1);
    if (fmode === 'media') {
      const fimg = getFillImage(layer);
      if (fimg && fimg.width) {
        ctx.save(); ctx.clip();                                        // clip to the traced outline
        const sc = Math.max(w / fimg.width, h / fimg.height);          // cover-fit inside the box
        const dw = fimg.width * sc, dh = fimg.height * sc;
        // PAN. Clamped to the cover overflow so the picture can never be dragged off its own clip and
        // leave a hole — and clamped HERE, at the one place that knows the decoded picture's aspect,
        // so a hand-edited or keyframed value can't paint an empty shape either.
        const lim = panLimit(w, h, dw, dh);
        const px = clampAbs(FM.evalProp(layer.fillImgX, t) || 0, lim.x) * w;
        const py = clampAbs(FM.evalProp(layer.fillImgY, t) || 0, lim.y) * h;
        try { ctx.drawImage(fimg, ox + (w - dw) / 2 + px, oy + (h - dh) / 2 + py, dw, dh); } catch (e) {}
        ctx.restore();
      } else { ctx.fillStyle = FM.evalProp(layer.fill, t) || '#3a7bd5'; ctx.fill(); }   // still decoding → placeholder
    } else {
      ctx.fillStyle = (fmode === 'gradient' && layer.fillGradient) ? buildGradient(ctx, layer.fillGradient, { x: ox, y: oy, w: w, h: h }, t) : (FM.evalProp(layer.fill, t) || '#3a7bd5');
      ctx.fill();
    }
    ctx.globalAlpha = prevA;
  }

  // Apply a layer's full GEOMETRIC transform to ctx: parent chain → position (+ Z perspective shift
  // & wiggle) → rotation (+ parent rot mode) → non-uniform scale (× Z pscale) → skew. Factored out so
  // the feathered-mask pass applies the EXACT same transform as the content and the soft mask can't
  // drift off when a layer is skewed / non-uniformly scaled / has Z. (#7) Does NOT touch alpha / blend
  // / filter / shadow / mask-clip — the caller owns those.
  function applyLayerTransform(ctx, layer, t, scene) {
    const tr = layer.transform;
    // Behaviors (wiggle/oscillate/bounce/follow/audio) modify the base x/y/scale/rotation scalars.
    // Guarded: absent script or no behaviors on a prop returns the raw evalProp unchanged (byte-for-byte).
    const _bv = FM.behaviorValue;
    const x = _bv ? _bv(layer, "x", FM.evalProp(tr.x, t), t) : FM.evalProp(tr.x, t);
    const y = _bv ? _bv(layer, "y", FM.evalProp(tr.y, t), t) : FM.evalProp(tr.y, t);
    const scale = _bv ? _bv(layer, "scale", FM.evalProp(tr.scale, t), t) : FM.evalProp(tr.scale, t);
    const rot = (_bv ? _bv(layer, "rotation", FM.evalProp(tr.rotation, t), t) : FM.evalProp(tr.rotation, t)) * Math.PI / 180;
    // Non-uniform scale (W/H), skew (X/Y), and a real Z via planar perspective about the project
    // centre. All additive: absent fields fall back so existing projects render identically.
    const _P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const sclX = scale * (tr.scaleX != null ? FM.evalProp(tr.scaleX, t) : 1);   // scaleX/scaleY are non-uniform multipliers on the uniform master `scale`
    const sclY = scale * (tr.scaleY != null ? FM.evalProp(tr.scaleY, t) : 1);
    const skX = tr.skewX != null ? FM.evalProp(tr.skewX, t) : 0;
    const skY = tr.skewY != null ? FM.evalProp(tr.skewY, t) : 0;
    const zz = tr.z != null ? FM.evalProp(tr.z, t) : 0;
    // Focal length. The camera's Field of view drives it when there IS a camera and it has been given
    // one; everything else — no camera, an older camera, a thumbnail, an effect preview — keeps the
    // fixed 2× lens this has always used, so nothing existing shifts by a pixel.
    const _F = (_camLens && _camLens.F) || Math.max(1, (_P.height || 1080) * 2);   // focal length (~2× project height)
    const pscale = zz ? _F / Math.max(_F * 0.05, _F + zz) : 1;    // z>0 = farther (smaller), z<0 = nearer (bigger)
    const _vpx = (_P.width || 0) / 2, _vpy = (_P.height || 0) / 2;
    const accumRot = applyParentChain(ctx, layer, t, scene);   // inherit parent motion before the layer's own transform
    const wig = FM.wiggleOffset(layer, t);                      // procedural jitter (motion-blur path averages it per sub-frame)
    // Z shifts on-screen position toward the project-centre vanishing point — but ONLY for unparented
    // layers, whose x/y are in project space. After applyParentChain the ctx is in the parent's local
    // space, so the project-centre lerp would converge on the wrong point; a parented layer takes Z as
    // scale alone (about its own origin). (#8)
    const lerp = pscale !== 1 && !layer.parent;
    let _px = lerp ? _vpx + (x - _vpx) * pscale : x;
    let _py = lerp ? _vpy + (y - _vpy) * pscale : y;
    // Camera parallax: an unparented z≠0 layer resists the camera pan by its depth. The camera composite
    // shifts everything by -camPan; adding +camPan*(1-pDepth) here makes the NET on-screen shift
    // -camPan*pDepth — far (pDepth<1) moves LESS, near (pDepth>1) MORE. z=0 → pscale=1 → lerp false → adds
    // 0 (diff-free); no camera (null) or a parented layer (x/y already in parent space) → adds nothing.
    // camera.z dollies the depth used for the factor (camera nearer the layer ⇒ stronger parallax);
    // camZ=0 ⇒ pDepth=pscale, so a camera with no z behaves as the plain-pan spec. Every read guarded finite.
    if (_camParallax && lerp) {
      const camZ = _camParallax.z || 0;
      const pDepth = camZ ? _F / Math.max(_F * 0.05, _F + zz - camZ) : pscale;
      const pf = 1 - pDepth;
      if (isFinite(pf)) {
        if (isFinite(_camParallax.x)) _px += _camParallax.x * pf;
        if (isFinite(_camParallax.y)) _py += _camParallax.y * pf;
      }
    }
    ctx.translate(_px + (wig ? wig.x : 0), _py + (wig ? wig.y : 0));
    applyParentRotMode(ctx, layer, accumRot);   // 'locked'/'weighted' cancel some inherited rotation
    if (rot) ctx.rotate(rot);
    // Clamp the effective scale off zero so an overshoot/back-eased keyframe that momentarily dips
    // negative can't flip or collapse the layer for a frame. (#10)
    const _sx = Math.max(1e-4, sclX * pscale), _sy = Math.max(1e-4, sclY * pscale);
    if (_sx !== 1 || _sy !== 1) ctx.scale(_sx, _sy);
    if (skX || skY) ctx.transform(1, Math.tan(skY * Math.PI / 180), Math.tan(skX * Math.PI / 180), 1, 0, 0);   // X/Y skew
    if (layer.flipH || layer.flipV) ctx.scale(layer.flipH ? -1 : 1, layer.flipV ? -1 : 1);   // mirror (⋯ → Flip) — flags, so scale keyframes stay untouched
  }

  /* WHERE IS THIS LAYER, EXACTLY, AT TIME tau? Ask the transform stack instead of re-deriving it.
   * applyLayerTransform + applyParentChain compose nothing but translate/rotate/scale/transform and
   * never call save(), so the layer's whole placement — position, scale, rotation, skew, flip,
   * z-perspective, parenting, wiggle, behaviors and the camera — really is ONE affine matrix, and a
   * 1x1 scratch context will report it.
   * Two things are load-bearing: the probe starts at IDENTITY (not baseT) so the matrix comes back in
   * pure project space, and `scene` MUST be passed — applyLayerTransform sizes z-perspective off
   * scene.project, so a probe without one would compute the perspective against a 1x1 comp. */
  const _CTM_OK = (typeof DOMMatrix === 'function' && typeof CanvasRenderingContext2D !== 'undefined'
    && typeof CanvasRenderingContext2D.prototype.getTransform === 'function');
  let _ctmProbe = null;
  function layerCTM(layer, tau, scene) {
    if (!_CTM_OK) return null;
    if (!_ctmProbe) { _ctmProbe = document.createElement('canvas'); _ctmProbe.width = _ctmProbe.height = 1; }
    const c = _ctmProbe.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    try { applyLayerTransform(c, layer, tau, scene); } catch (e) { return null; }
    return c.getTransform();
  }
  FM._layerCTM = layerCTM;   // exposed for the motion-blur tests

  /* ONE placement map for every on-canvas editing overlay (BUG-HUNT: "Both files should share one
   * helper so they cannot drift from the compositor again").
   *
   * point-edit.js and crop-tool.js each re-derived the layer matrix by hand as T·R·S·K, and every time
   * one of them drifted from the compositor the symptom was the same: the overlay tracks your finger
   * while the rendered thing moves somewhere else, because the inverse is the exact inverse of the
   * same WRONG matrix. point-edit was fixed in v6.53 by routing through layerCTM; crop-tool never was,
   * so with a flip on, its dim mask, thirds grid and handles all drew mirrored and the rect it wrote
   * was the mirror of the box you dragged — in SOURCE pixels, so the export kept the wrong half too.
   *
   * layerCTM runs the compositor's own applyLayerTransform into a probe context, so it carries the
   * parent chain, z-perspective and flips BY CONSTRUCTION rather than by remembering to add them.
   * The hand-derived fallback below is only for browsers with no getTransform, and it does include
   * the flips — innermost, before the skew, exactly as applyLayerTransform applies them.
   * `w`/`h` are the layer's own box: shapeW/shapeH for points, the media's size for a crop. */
  function uvBasis(layer, w, h) {
    const tr = layer.transform || {};
    return { w: w || 1, h: h || 1, ax: anchorX(tr), ay: anchorY(tr) };
  }
  FM.layerUVToCanvas = function (layer, u, v, w, h, scene) {
    const b = uvBasis(layer, w, h);
    const M = (function () { try { return layerCTM(layer, FM.time, scene || FM.scene); } catch (e) { return null; } })();
    const lx = (u - b.ax) * b.w, ly = (v - b.ay) * b.h;
    if (M) return { x: M.a * lx + M.c * ly + M.e, y: M.b * lx + M.d * ly + M.f };
    const t = FM.time, sc = FM.evalProp(tr0(layer).scale, t) || 1e-6, tr = tr0(layer);
    const sx = (sc * (tr.scaleX != null ? FM.evalProp(tr.scaleX, t) : 1)) || 1e-6;
    const sy = (sc * (tr.scaleY != null ? FM.evalProp(tr.scaleY, t) : 1)) || 1e-6;
    const rot = FM.evalProp(tr.rotation, t) * Math.PI / 180;
    const tanX = Math.tan((tr.skewX != null ? FM.evalProp(tr.skewX, t) : 0) * Math.PI / 180);
    const tanY = Math.tan((tr.skewY != null ? FM.evalProp(tr.skewY, t) : 0) * Math.PI / 180);
    let px = lx * (layer.flipH ? -1 : 1), py = ly * (layer.flipV ? -1 : 1);   // flip is INNERMOST
    let qx = px + tanX * py, qy = tanY * px + py;
    qx *= sx; qy *= sy;
    const c = Math.cos(rot), s = Math.sin(rot);
    return { x: FM.evalProp(tr.x, t) + qx * c - qy * s, y: FM.evalProp(tr.y, t) + qx * s + qy * c };
  };
  FM.layerCanvasToUV = function (layer, cx, cy, w, h, scene) {
    const b = uvBasis(layer, w, h);
    const M = (function () { try { return layerCTM(layer, FM.time, scene || FM.scene); } catch (e) { return null; } })();
    if (M) {
      const det = M.a * M.d - M.b * M.c;
      if (Math.abs(det) > 1e-12) {
        const dx = cx - M.e, dy = cy - M.f;
        return { u: (( M.d * dx - M.c * dy) / det) / b.w + b.ax,
                 v: ((-M.b * dx + M.a * dy) / det) / b.h + b.ay };
      }
    }
    const t = FM.time, tr = tr0(layer), sc = FM.evalProp(tr.scale, t) || 1e-6;
    const sx = (sc * (tr.scaleX != null ? FM.evalProp(tr.scaleX, t) : 1)) || 1e-6;
    const sy = (sc * (tr.scaleY != null ? FM.evalProp(tr.scaleY, t) : 1)) || 1e-6;
    const rot = FM.evalProp(tr.rotation, t) * Math.PI / 180;
    const tanX = Math.tan((tr.skewX != null ? FM.evalProp(tr.skewX, t) : 0) * Math.PI / 180);
    const tanY = Math.tan((tr.skewY != null ? FM.evalProp(tr.skewY, t) : 0) * Math.PI / 180);
    const dx = cx - FM.evalProp(tr.x, t), dy = cy - FM.evalProp(tr.y, t);
    const c = Math.cos(-rot), s = Math.sin(-rot);
    const ux = (dx * c - dy * s) / sx, uy = (dx * s + dy * c) / sy;
    const det = (1 - tanX * tanY) || 1e-6;
    const rx = (ux - tanX * uy) / det, ry = (uy - tanY * ux) / det;
    return { u: (rx / (layer.flipH ? -1 : 1)) / b.w + b.ax,   // undo the flip LAST — it was applied first
             v: (ry / (layer.flipV ? -1 : 1)) / b.h + b.ay };
  };
  function tr0(layer) { return layer.transform || {}; }

  // How far does the layer's own outline travel between two times, in project px? Corner distance,
  // not centre distance — a pure rotation or a scale moves no centre at all but smears plenty.
  function layerMotionBetween(layer, t0, t1, scene) {
    const A = layerCTM(layer, t0, scene), B = layerCTM(layer, t1, scene);
    if (!A || !B) return null;
    const sz = (FM.layerSize ? FM.layerSize(layer) : { w: 100, h: 100 });
    const tr = layer.transform || {};
    const ax = anchorX(tr);
    const ay = anchorY(tr);
    const w = sz.w || 0, h = sz.h || 0;
    let worst = 0;
    for (let i = 0; i < 4; i++) {
      const lx = ((i & 1) ? 1 - ax : -ax) * w, ly = ((i & 2) ? 1 - ay : -ay) * h;
      const ax0 = A.a * lx + A.c * ly + A.e, ay0 = A.b * lx + A.d * ly + A.f;
      const bx0 = B.a * lx + B.c * ly + B.e, by0 = B.b * lx + B.d * ly + B.f;
      const d = Math.hypot(bx0 - ax0, by0 - ay0);
      if (d > worst) worst = d;
    }
    return worst;
  }
  FM._layerMotionBetween = layerMotionBetween;

  // ---- Data-driven shape library ([another app] parity) ----
  // Every entry is an ARRAY OF POLYGONS in normalized [0,1] space (multi-polygon shapes like the
  // sun's rays are several subpaths of one fill). Generated once at load; traceShapePath scales
  // them into the layer's box, and point editing converts them straight into editable paths.
  // Every shape is authored SPARSELY, with a point at each real bend/joint — built for point editing.
  // A point is [x, y] (CORNER — hard bend) or [x, y, 1] (SMOOTH — the curve flows through it,
  // Catmull-Rom). So a circle is 8 curve points, an elbow is one corner point, a fingertip is one
  // smooth point — no more 20-point sampled arcs that were a mess to edit.
  FM.SHAPE_POLYS = (function () {
    const PI = Math.PI, T = PI * 2;
    const r4 = v => Math.round(v * 1e4) / 1e4;
    // Sparse arc: n SEGMENTS (n+1 points), all smooth except (optionally) the two ends.
    const arcS = (cx, cy, rx, ry, a0, a1, n, endsCorner) => {
      const o = [];
      for (let i = 0; i <= n; i++) {
        const a = a0 + (a1 - a0) * i / n;
        const p = [r4(cx + rx * Math.cos(a)), r4(cy + ry * Math.sin(a))];
        if (!(endsCorner && (i === 0 || i === n))) p.push(1);
        o.push(p);
      }
      return o;
    };
    // A full circle/ellipse as 8 smooth points (no duplicate closing point).
    const circleS = (cx, cy, rx, ry, n) => {
      n = n || 8; const o = [];
      for (let i = 0; i < n; i++) { const a = -PI / 2 + i * T / n; o.push([r4(cx + rx * Math.cos(a)), r4(cy + ry * Math.sin(a)), 1]); }
      return o;
    };
    // Rounded rectangle: the two edge points plus a smooth 45° point per corner (a smooth point AT
    // the corner would curve THROUGH it and cut the corner off instead of rounding it).
    const rrectS = (x0, y0, x1, y1, r) => {
      const k = r * 0.2929;
      return [
        [r4(x0 + r), r4(y0)], [r4(x1 - r), r4(y0)], [r4(x1 - k), r4(y0 + k), 1], [r4(x1), r4(y0 + r)],
        [r4(x1), r4(y1 - r)], [r4(x1 - k), r4(y1 - k), 1], [r4(x1 - r), r4(y1)],
        [r4(x0 + r), r4(y1)], [r4(x0 + k), r4(y1 - k), 1], [r4(x0), r4(y1 - r)],
        [r4(x0), r4(y0 + r)], [r4(x0 + k), r4(y0 + k), 1],
      ];
    };
    // Superellipse — the "squircle". A plain rounded rect snaps from a straight edge into a
    // circular arc, and the eye reads that junction as a crease; a superellipse leaves the edge
    // gradually so curvature is continuous, which is why Apple's corners bulge slightly past where
    // a radius would put them. n = 4 sits at about Apple's; higher n is squarer.
    const squircleS = (cx, cy, rx, ry, n, steps) => {
      n = n || 4; steps = steps || 40;
      const e = 2 / n, o = [];
      for (let i = 0; i < steps; i++) {
        const a = -PI / 2 + i * T / steps, c = Math.cos(a), s = Math.sin(a);
        o.push([r4(cx + rx * Math.sign(c) * Math.pow(Math.abs(c), e)),
                r4(cy + ry * Math.sign(s) * Math.pow(Math.abs(s), e)), 1]);
      }
      return o;
    };
    // A sub-path wound the other way — under nonzero fill that punches a HOLE in the poly before it.
    // Every body here winds clockwise (positive shoelace with y pointing down), so a hole must wind
    // anticlockwise. Blindly reversing is NOT enough: if the caller's points already ran
    // anticlockwise, reversing makes them match the body and the "hole" silently fills in solid.
    const holeS = (pts) => {
      let a = 0;
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i], r = pts[(i + 1) % pts.length];
        a += q[0] * r[1] - r[0] * q[1];
      }
      return a > 0 ? pts.slice().reverse() : pts.slice();
    };
    const rot = (pts, cx, cy, ang) => pts.map(p => {
      const dx = p[0] - cx, dy = p[1] - cy, c = Math.cos(ang), s = Math.sin(ang);
      const q = [r4(cx + dx * c - dy * s), r4(cy + dx * s + dy * c)];
      if (p[2]) q.push(1);
      return q;
    });
    const S = {};
    // — page 1 stragglers (point-editable polygonal kinds; parametric rect/ellipse/etc stay parametric) —
    S.triangle = [[[0.5,0],[1,1],[0,1]]];
    // heart: round lobe domes need MANUAL tangents ([u,v,1,hx,hy]) — auto Catmull-Rom handles are
    // (next−prev)/6, far too short for a half-circle dome, which rendered the lobes as peaks.
    // Redrawn from Ezra's reference (v4.21). Four changes, all of them what makes that drawing read as
    // a heart rather than a blob: the notch is SHALLOWER (0.245 not 0.31) so the two lobes nearly meet
    // in a small sharp V, the lobes sit higher and fuller (0.02 not 0.05, reaching the full width at
    // 0/1 not 0.03/0.97), the point reaches the very bottom of the box (1.0 not 0.96), and there is a
    // new pair of anchors on the lower flanks — without them the widest point's handle had to serve
    // both the dome above and the run down to the tip, and a handle long enough for a clean straight
    // taper fattened the lobe. Eight points, mirror-exact about u=0.5, and Edit Points gets two more
    // real handles on the part of the outline people actually reshape.
    // Re-cut 2026-08-10, judged twice by an agent with no stake in it and measured off the app's own
    // rendered pixels: mirror mismatch 0.04% of area, IoU 0.944 against the Apple Color Emoji heart.
    // (An earlier draft of this comment claimed 0.994 — that came from the first judge's hand-rolled
    // reference and does NOT reproduce against a real one. 0.944 is the verified figure.)
    // What changed from the old anchors and why:
    //   • lobes are near-circles centred at x=0.30/0.70 — the old crowns at 0.255/0.745 splayed the
    //     cleft into a wide wedge instead of two domes meeting in a small V
    //   • widest point lifted 0.35 -> 0.297: it was sitting too low, which read as a shield
    //   • crowns lifted to y=0 and the shoulder handles lengthened, so the tops are domes, not peaks
    //   • cleft 0.245 -> 0.18. Its flanks, not its depth, were what read wrong.
    // The manual handles matter more than the anchors: auto Catmull-Rom tangents are (next-prev)/6,
    // far too short to carry a half-circle dome, and stripping them turns the lobes back into points.
    // The flank handles are tilted (-0.02) rather than purely vertical: between two vertical tangents
    // the segment has to S-bend, which put a curvature-sign flip on each lower flank at y=0.66 —
    // visible as a faint flat patch at large sizes. Note the RIGHT handle is also -0.02, not +0.02:
    // traversal reverses on the mirror side, and flipping that sign blows symmetry out to 1.09%.
    S.heart = [[[0.5,1],[0.155,0.66,1,-0.02,-0.028],[0,0.297,1,0,-0.18],[0.297,0,1,0.165,0],[0.5,0.18],[0.703,0,1,0.165,0],[1,0.297,1,0,0.18],[0.845,0.66,1,-0.02,0.028]]];
    S.plus = [[[0.33,0],[0.67,0],[0.67,0.33],[1,0.33],[1,0.67],[0.67,0.67],[0.67,1],[0.33,1],[0.33,0.67],[0,0.67],[0,0.33],[0.33,0.33]]];
    S.arrow = [[[0,0.3],[0.55,0.3],[0.55,0],[1,0.5],[0.55,1],[0.55,0.7],[0,0.7]]];
    S.chevron = [[[0,0],[0.55,0],[1,0.5],[0.55,1],[0,1],[0.45,0.5]]];
    S.trapezoid = [[[0.22,0],[0.78,0],[1,1],[0,1]]];
    S.parallelogram = [[[0.28,0],[1,0],[0.72,1],[0,1]]];
    // — page 2 —
    S.speech = [[[0.1,0.06,1],[0.9,0.06,1],[0.97,0.14,1],[0.97,0.66,1],[0.9,0.74,1],[0.42,0.74],[0.16,0.95],[0.22,0.74],[0.1,0.74,1],[0.03,0.66,1],[0.03,0.14,1]]];
    // crescent moon: hand-authored outline (horn → outer bulge → horn → concave inner edge) —
    // the old two-overlapping-arcs version self-intersected and filled as a thin sliver
    S.moon = [[[0.34,0.08],[0.665,0.075,1],[0.86,0.24,1],[0.935,0.50,1],[0.86,0.76,1],[0.665,0.925,1],[0.34,0.92],[0.55,0.83,1],[0.68,0.62,1],[0.68,0.38,1],[0.55,0.17,1]]];
    // snowflake: ONE arm (center→tip + two tip-ward branches) rotated 6×60° — symmetric by
    // construction. The old build reused the TOP arm's branch geometry unmirrored at the bottom
    // of each spoke, so half the branches pointed the wrong way (read as two flakes overlaid).
    (function(){
      const bar=(x0,y0,x1,y1,w)=>{ const dx=x1-x0,dy=y1-y0,L=Math.hypot(dx,dy),nx=-dy/L*w/2,ny=dx/L*w/2;
        return [[x0+nx,y0+ny],[x1+nx,y1+ny],[x1-nx,y1-ny],[x0-nx,y0-ny]].map(p=>[r4(p[0]),r4(p[1])]); };
      const arm=[bar(0.5,0.5,0.5,0.055,0.055), bar(0.5,0.26,0.355,0.115,0.048), bar(0.5,0.26,0.645,0.115,0.048)];
      const polys=[]; for(let k=0;k<6;k++){ const a=k*PI/3; arm.forEach(q=>polys.push(rot(q,0.5,0.5,a))); }
      S.snowflake=polys;
    })();
    // shield: hand-authored — the old two-arc build kept the arc's bottom-center endpoint in the
    // path, so the right side dropped a vertical cliff onto the tip while the left ran diagonally.
    S.shield = [[[0.5,0.03],[0.93,0.15],[0.885,0.475,1,-0.045,0.15],[0.5,0.97],[0.115,0.475,1,-0.045,-0.15],[0.07,0.15]]];
    S.droplet = [[[0.5,0.02]].concat(arcS(0.5,0.62,0.32,0.34,-PI*0.3,PI*1.3,6,false))];
    // cloud: three distinct puffs (small L, big top, mid R) with crease corners at the valleys and
    // a FLAT bottom with rounded ends — the old three-arc chain was lopsided with a wavy bottom.
    S.cloud = [[[0.04,0.63,1,0,-0.095],[0.20,0.435,1,0.09,0],[0.315,0.455],[0.47,0.205,1,0.125,0],[0.65,0.43],[0.78,0.385,1,0.095,0],[0.945,0.62,1,0,0.095],[0.87,0.77,1,-0.07,0],[0.13,0.77,1,-0.07,0]]];
    S.play = [[[0.12,0.06],[0.94,0.5],[0.12,0.94]]];
    (function(){ const o=[]; const turns=2.6,N=26; for(let i=0;i<=N;i++){const f=i/N,a=f*turns*T,r=0.04+f*0.44;o.push([r4(0.5+r*Math.cos(a)),r4(0.5+r*Math.sin(a)),1]);} S.spiral=[o]; })();
    (function(){ const o=[]; for(let i=0;i<8;i++){const a=-PI/2+i*PI/4,r=(i%2===0)?0.48:0.13;o.push([r4(0.5+r*Math.cos(a)),r4(0.5+r*Math.sin(a))]);} S.sparkle=[o]; })();
    S.bolt = [[[0.62,0.02],[0.2,0.56],[0.44,0.56],[0.36,0.98],[0.8,0.42],[0.55,0.42]]];
    S.puzzle = [[[0.1,0.3],[0.431,0.3]].concat(arcS(0.5,0.19,0.13,0.13,2.13,7.29,4,true).slice(1)).concat([[0.9,0.3],[0.9,0.5]]).concat(arcS(0.9,0.62,-0.12,0.12,-PI/2,PI/2,3,true).slice(1)).concat([[0.9,0.95],[0.1,0.95]])];
    S.pushpin = [arcS(0.5,0.3,0.26,0.26,PI*0.9,PI*2.1,5,true).concat([[0.62,0.55],[0.54,0.6],[0.5,0.97],[0.46,0.6],[0.38,0.55]])];
    // — page 3 —
    S.flag = [[[0.14,0.02],[0.22,0.02],[0.22,0.12],[0.9,0.2],[0.68,0.34],[0.9,0.48],[0.22,0.42],[0.22,0.98],[0.14,0.98]]];
    S.paperplane = [[[0.04,0.5],[0.96,0.08],[0.62,0.92],[0.46,0.62],[0.3,0.56]]];
    S.house = [[[0.5,0.04],[0.96,0.44],[0.86,0.44],[0.86,0.96],[0.6,0.96],[0.6,0.66],[0.4,0.66],[0.4,0.96],[0.14,0.96],[0.14,0.44],[0.04,0.44]]];
    (function(){ const polys=[[[0.55,0.98],[0.50,0.98],[0.365,0.06],[0.415,0.05]]]; const sa=Math.atan2(-0.9,-0.14); for(let i=0;i<6;i++){ const f=0.15+i*0.14, cx=0.525-0.14*f, cy=0.98-0.9*f; [[1,sa+0.7],[-1,sa-0.7]].forEach(([sgn,ang])=>{ const lx=cx+sgn*0.078, ly=cy-sgn*0.012; polys.push(rot(circleS(lx,ly,0.095,0.034,6),lx,ly,ang)); }); } S.laurel=polys; })();
    S.bookmark = [[[0.22,0.02],[0.78,0.02],[0.78,0.96],[0.5,0.72],[0.22,0.96]]];
    // flame: leaning tip → concave lick-notch on the right → swelling belly → round bottom —
    // the old 14-point blob read as a garlic bulb with a wisp.
    S.flame = [[[0.575,0.03],[0.565,0.30,1,-0.02,0.115],[0.83,0.66,1,0.005,0.135],[0.50,0.965,1,-0.155,0],[0.17,0.66,1,0.005,-0.135],[0.30,0.32,1,0.045,-0.13]]];
    S.banner = [[[0.02,0.24],[0.98,0.24],[0.86,0.5],[0.98,0.76],[0.02,0.76],[0.14,0.5]]];
    (function(){ const polys=[]; const N=14, a0=PI*1.61, a1=PI*3.39; for(let i=0;i<N;i++){ const a=a0+i*(a1-a0)/(N-1); const cx=0.5+0.38*Math.cos(a), cy=0.52+0.38*Math.sin(a); polys.push(rot(circleS(cx,cy,0.088,0.033,6),cx,cy,a+PI/2)); } S.wreath=polys; })();
    S.diamond = [[[0.5,0.02],[0.92,0.5],[0.5,0.98],[0.08,0.5]]];
    S.plane = [[[0.5,0.04],[0.58,0.12],[0.58,0.34],[0.98,0.58],[0.98,0.68],[0.58,0.56],[0.58,0.78],[0.72,0.9],[0.72,0.97],[0.5,0.9],[0.28,0.97],[0.28,0.9],[0.42,0.78],[0.42,0.56],[0.02,0.68],[0.02,0.58],[0.42,0.34],[0.42,0.12]]];
    S.umbrella = [arcS(0.5,0.52,0.47,0.44,PI,T,4,true)
      .concat([[0.86,0.55],[0.78,0.48,1],[0.68,0.55],[0.6,0.48,1],[0.54,0.53],[0.54,0.84]])
      .concat([[0.49,0.93,1],[0.44,0.94,1],[0.39,0.93,1],[0.34,0.84],[0.34,0.80],[0.40,0.86,1],[0.46,0.84],[0.46,0.53]])
      .concat([[0.4,0.48,1],[0.31,0.55],[0.22,0.48,1],[0.13,0.55]])];
    S.bomb = [circleS(0.44,0.62,0.36,0.36),[[0.6,0.28],[0.72,0.14],[0.8,0.2],[0.68,0.36]],[[0.78,0.06],[0.84,0.12],[0.88,0.04],[0.94,0.1],[0.9,0.16],[0.98,0.18],[0.86,0.22],[0.8,0.14]]];
    // — page 4 —
    S.boat = [[[0.5,0.02],[0.54,0.02],[0.54,0.62],[0.5,0.62]],[[0.58,0.1],[0.94,0.6],[0.58,0.6]],[[0.46,0.22],[0.46,0.6],[0.1,0.6]],[[0.06,0.68],[0.94,0.68],[0.82,0.94],[0.18,0.94]]];
    S.magnifier = [circleS(0.42,0.42,0.34,0.34),[[0.62,0.68],[0.7,0.6],[0.98,0.86],[0.9,0.94]]];
    (function(){ const polys=[circleS(0.5,0.5,0.24,0.24)]; for(let i=0;i<8;i++){ const a=i*PI/4; polys.push(rot([[0.5,0.02],[0.56,0.18],[0.44,0.18]],0.5,0.5,a)); } S.sun=polys; })();
    // ---- the restroom-pictogram pair: person + woman, from ONE proportion table ----
    // History, so this is not re-learned a fourth time. (a) The original was a single traced outline
    // that went round every limb and rendered noodly — hence PARTS (detached head circle, one body,
    // two legs) unioned by nonzero fill, which is right and is kept. (b) The head was then shrunk
    // for being "comically big". (c) A later pass claimed in a comment to have rebuilt both from a
    // reference "so the two match". Rendered and measured at 1200px, that claim was false: her
    // shoulders were 0.69x his, her legs 0.62x his, her split 0.034H lower — two drawing systems
    // sharing one head. What the pixels showed on top of that: his torso was a LITERAL RECTANGLE
    // (constant 382px from f=0.23 to f=0.575 — a fridge), his legs only 0.319H so he read squat,
    // a hand-round that undercut the hip and left a 26px concave nick in the silhouette, legs that
    // merged into one solid column at 24px, and a head at 1:5.57 against the 1:6–1:7 convention.
    // Her shoulders were 1.04 head-widths — the head was as wide as her body — so she read as a bell.
    //
    // The fix is structural, not cosmetic: both figures are generated from the table below, so the
    // head, neck gap, shoulder line, shoulder width, shoulder round, leg thickness, leg gap and feet
    // are LITERALLY the same values for both and cannot drift again. Only what the convention says
    // must differ does: he tapers to a hip and splits into legs, she flares into a hem.
    // Every number is a fraction of FIGURE HEIGHT, not of the box, so they read as pictogram
    // proportions ("head is 0.15 of height") instead of as coordinates.
    // Neither figure has a SHAPE_ASPECT entry, i.e. both spawn SQUARE, and the art carries its own
    // proportion inside that square box — same rule as the car. Do not add an aspect without
    // re-authoring the art to fill the box: any ratio but 1:1 turns the head into an ellipse.
    const PICTO = (function () {
      const top = 0.005, H = 0.98;                    // the band both figures fill inside the unit box
      const P = {
        H,
        Y: f => r4(top + f * H),                      // fraction of figure height → box y
        X: s => r4(0.5 + s * H),                      // signed half-width in height units → box x
        R: v => r4(v * H),                            // a length in height units → box units
        headR: 0.072, headF: 0.072,   // head Ø 0.144H → 1:6.9 tall, inside the 1:6–1:7.5 pictogram band
        shF: 0.184,                   // shoulder line = head bottom (0.144) + a 0.040H neck gap. The gap is
                                      // sized by RENDER, not by taste: below ~0.038H the head fuses to the
                                      // shoulders at 24px (measured across every size from 18 to 64).
        /* THE SHOULDER IS AS WIDE AS THE ARMS, AND THAT ONE NUMBER IS THE WHOLE OF QUEUE 435'S FIRST
           FAULT. It used to be 0.150 while the arms reached 0.227, so the arms stuck out past the
           shoulders and their top edge had to slope back IN to meet them — leaving a sharp dark notch
           at each shoulder. Rendered at 220px, that is what makes the figure read as a coat hanger:
           two slabs laid on a torso rather than one body. With shW == armOut the outer silhouette runs
           unbroken from the neck to the wrist and the notch cannot exist. */
        shW: 0.230,                   // half shoulder width = the arms' outer edge. IDENTICAL for both.
        shR: 0.050,                   // shoulder round: square corners read as a box lid, a big radius domes them
        splitF: 0.590,                // his crotch — a standing pictogram splits at 0.57–0.60
        hemF: 0.630,                  // her hem sits just below his crotch; that IS the convention, not a mismatch
        flareF: 0.462,                // where her dress leaves the arm line and starts to flare — BELOW her wrist
        /* HER HEM HAS TO BEAT HIS WIDEST POINT BY ENOUGH TO SURVIVE 24px, which 0.258 against 0.227 did
           not: 0.031H is 0.7px at icon size, so the two figures MEASURED IDENTICALLY there (both 12x24,
           widest at 21% down) and converged into one blob in the picker. 0.300 against 0.230 is 1.6px a
           side — the hem is then the widest thing on her by a margin the eye and the pixels both keep. */
        hemW: 0.300,                  // half hem width
        // ---- arms (queue 160, rebuilt for 435) ----
        torsoW: 0.098,                // the chest under the shoulder, narrowed so an armpit can exist at all
        /* ARMS THINNER THAN LEGS. They were 0.082H against a 0.0905H leg — near enough the same that the
           figure read as having four legs, which is his "they look awful" as much as the notch is.
           0.070H against 0.095H is a clear difference at every size. The armpit channel is
           armIn − torsoW = 0.062H, wider than the leg gap, so it is the last thing to close. */
        armIn: 0.160, armOut: 0.230,
        armTopF: 0.189,               // buried under the shoulder line, so the two are one solid mass
        armBotF: 0.560,               // his hand stops just above the crotch line
        armBotFW: 0.450,              // hers stops above her hem, so the wrist ends against background
        /* His chest holds its width until BELOW the wrist and only then widens to the hip. The first
           version widened from 0.520 while the arms ran to 0.575, so the armpit narrowed from 0.055H to
           0.027H on the way down and PINCHED SHUT at small sizes — leaving the gap above it as an
           enclosed hole, which the legibility test caught at 24px. The channel has to stay open all the
           way out, not merely start wide. */
        holdF: 0.575,
        gapW: 0.030,                  // half the leg gap → 0.060H ≈ 1.4px at 24px, so he stays two legs
        hipW: 0.125,                  // half hip width → 0.250H, comfortably under the shoulder
        footR: 0.026,                 // rounded foot corners
      };
      P.legW = r4(P.hipW - P.gapW);   // each leg, both figures — the leg's outer line continues the hip line
      // One leg: straight from the split/hem to the floor, both bottom corners rounded.
      P.leg = (s0, s1, fromF) => {
        const x0 = P.X(s0), x1 = P.X(s1), yT = P.Y(fromF - 0.012), yB = P.Y(1), r = P.R(P.footR);
        return [].concat(
          [[x0, yT], [x1, yT], [x1, r4(yB - r)]],
          arcS(x1 - r, yB - r, r, r, 0, PI / 2, 3, true),
          [[r4(x0 + r), yB]],
          arcS(x0 + r, yB - r, r, r, PI / 2, PI, 3, true)
        );
      };
      // Shoulders: the top of the body, rounded at both corners, shared verbatim by both figures.
      P.shoulders = () => {
        const r = P.R(P.shR), yc = P.Y(P.shF) + r;
        return [].concat(
          arcS(P.X(-P.shW) + r, yc, r, r, PI, PI * 1.5, 3, true),
          arcS(P.X(P.shW) - r, yc, r, r, PI * 1.5, PI * 2, 3, true)
        );
      };
      P.head = () => circleS(0.5, P.Y(P.headF), P.R(P.headR), P.R(P.headR));
      /* ARMS (queue 160). Each arm is its OWN polygon unioned into the figure by nonzero fill, never
         spliced into the body path: his torso is a taper and hers a flare, and the attempt that edited
         "the body path" for both turned her dress into a box and detached her legs.
         Its top edge is a diagonal from the body's shoulder corner out and down to the arm's outer
         line, so the SHOULDER SLOPES INTO THE ARM. The version before this capped the shoulders wide
         enough to cover the arms instead, and three judges called the result the same thing: a box lid
         dropped on sticks. The slope point is smooth, so it is a fillet and not a chamfer.
         The wrist is `P.leg`'s own two arcs at `footR` — the hand and the foot are literally the same
         terminal, because "a tube end on one limb and a lozenge on the other" is two languages in one
         figure. Mirroring by sign flips the winding, and nonzero fill turns a backwards arm into a HOLE
         cut through the torso, so the mirrored copy is reversed back. */
      P.arm = (sgn, botF) => {
        /* A STRAIGHT HANGING LIMB, because the shoulder now does the sloping. The old arm carried its
           own diagonal from the shoulder corner out to its outer line — necessary when the arm was
           wider than the shoulder, and the source of the notch. With shW == armOut the arm's outer
           edge simply continues the shoulder's, so the arm is a rounded-bottom bar buried under the
           shoulder line and the join is invisible by construction rather than by fitting. */
        const r = P.R(P.footR), yB = P.Y(botF), yT = P.Y(P.armTopF);
        const xi = P.X(sgn * P.armIn), xo = P.X(sgn * P.armOut);
        const lo = Math.min(xi, xo), hi = Math.max(xi, xo);
        /* NO MIRROR-REVERSE ANY MORE, AND THIS COST A RENDER TO SEE. The old arm was built from signed
           x values, so flipping the sign flipped its winding, and nonzero fill turns a backwards arm
           into a HOLE cut through the torso — hence the reverse. This one is built from lo/hi, i.e.
           already left-to-right whichever side it is on, so the winding is the same for both and the
           reverse is what would break it. It did: the first render came back with a square notch
           punched out of the top of each arm. Built by ORDER rather than by sign, there is nothing
           left to flip. */
        return [[lo, yT], [hi, yT], [hi, r4(yB - r)]]
          .concat(arcS(hi - r, yB - r, r, r, 0, PI / 2, 3, true), [[r4(lo + r), yB]],
                  arcS(lo + r, yB - r, r, r, PI / 2, PI, 3, true));
      };
      // The armpit: off the shoulder, in to the narrow chest, then whatever sides that figure has.
      P.torso = (sides) => {
        /* THE ARMPIT IS A SHORT CURVE, NOT A DEEP WEDGE. The chest used to leave the shoulder at 0.250
           and reach its narrow width at 0.295 — but the shoulder was only 0.150 wide, so the "armpit"
           was really the whole gap between a narrow torso and arms hanging outside it, a wedge running
           nearly to the waist. Now the shoulder slab is the full 0.230, so the torso comes DOWN inside
           it and tucks in over 0.255 → 0.300: a short hollow under the arm, with the arm's inner edge
           parallel to the chest below it. That is what an armpit looks like. */
        const right = [[P.X(P.shW), P.Y(0.255)], [P.X(P.torsoW), P.Y(0.300), 1]]
          .concat(sides.map(m => [P.X(m[0]), P.Y(m[1])]));
        const left = right.slice().reverse().map(q => { const o = [r4(1 - q[0]), q[1]]; if (q[2]) o.push(1); return o; });
        return P.shoulders().concat(right, left);
      };
      return P;
    })();
    // person: head, a narrow chest under a sloping shoulder, two legs, and TWO ARMS (queue 160 — "the
    // two people shapes are good but need arms"). His chest holds 0.090 down to 0.520, BELOW the wrist,
    // and only widens to the hip after the arms have ended: a man whose silhouette flares outward at
    // the hip is the woman's silhouette, and these two sit side by side in one menu.
    S.person = (function () {
      const P = PICTO;
      return [
        P.head(),
        P.torso([[P.torsoW, P.holdF], [P.hipW, P.splitF]]),
        P.leg(-P.hipW, -P.gapW, P.splitF),
        P.leg(P.gapW, P.hipW, P.splitF),
        P.arm(-1, P.armBotF), P.arm(1, P.armBotF),
      ];
    })();
    S.rocket = [[[0.5,0.02,1],[0.635,0.22,1],[0.645,0.45,1],[0.62,0.70],[0.38,0.70],[0.355,0.45,1],[0.365,0.22,1]],[[0.38,0.60],[0.38,0.82],[0.2,0.94],[0.3,0.66]],[[0.62,0.60],[0.7,0.66],[0.8,0.94],[0.62,0.82]],[[0.46,0.74],[0.54,0.74],[0.5,0.94]]];
    // woman: the SAME head, the SAME shoulders, the SAME arms and the SAME legs as `person` — see
    // PICTO. The only difference is the middle: her sides hold the chest width past the wrist and then
    // flare to a hem, instead of holding it to the hip.
    // HER HEM IS WIDER THAN HER ARMS (0.258 against 0.227), and that is the whole reason the pair still
    // works with arms on. Measured judgement, not taste: with the shipped 0.205 hem the arms became the
    // widest thing on both figures and at the 51px the picker renders, "the arms mask exactly the taper
    // that carried the gender read" — the two shapes converged into the same blob. Putting the skirt
    // back outside the arms restores it: the widest thing on her is her dress, the widest thing on him
    // is his arms above a narrow hip.
    S.woman = (function () {
      const P = PICTO;
      return [
        P.head(),
        P.torso([[P.torsoW, P.flareF], [P.hemW, P.hemF]]),
        P.leg(-P.hipW, -P.gapW, P.hemF),
        P.leg(P.gapW, P.hipW, P.hemF),
        P.arm(-1, P.armBotFW), P.arm(1, P.armBotFW),
      ];
    })();
    // stamp: perforated edge = semicircular notches cut INTO the square (one smooth point per notch),
    // with explicit corner points so the outline never overshoots the square
    S.stamp = [(function(){ const pts=[]; const bumps=4, r=0.05, c0=0.20, span=(0.80-0.20)/(bumps-1);
      pts.push([0.08,0.08]);
      for(let i=0;i<bumps;i++){ const x=c0+span*i; pts.push([r4(x-r),0.08],[r4(x),0.125,1],[r4(x+r),0.08]); }
      pts.push([0.92,0.08]);
      for(let i=0;i<bumps;i++){ const y=c0+span*i; pts.push([0.92,r4(y-r)],[0.875,r4(y),1],[0.92,r4(y+r)]); }
      pts.push([0.92,0.92]);
      for(let i=0;i<bumps;i++){ const x=0.80-span*i; pts.push([r4(x+r),0.92],[r4(x),0.875,1],[r4(x-r),0.92]); }
      pts.push([0.08,0.92]);
      for(let i=0;i<bumps;i++){ const y=0.80-span*i; pts.push([0.08,r4(y+r)],[0.125,r4(y),1],[0.08,r4(y-r)]); }
      return pts; })()];
    // ---- traced from Ezra's reference images ----
    // These six are not hand-plotted: the reference bitmaps were thresholded, boundary-traced by
    // chaining unit edges, smoothed to remove the pixel staircase, simplified with RDP, and each
    // vertex flagged smooth only where the path genuinely turns gently - so the check keeps its
    // point and the key keeps its teeth while every curve stays a curve. Hand-plotting these was
    // exactly why the first attempt looked amateur next to the references.
    S.check = [
      // outer
      [
        // Smoothed 2026-08-10 (Ezra: "some jagged edges, try to keep it looking the same"). Every point
        // is unmoved — the only change is which ones are marked smooth. The trace left the three ENDS as
        // hard corners, which is where the faceting was: a chopped flat elbow at the bottom, an angular
        // nub on the left tail and a cut-off top-right tip. Those are round in a drawn tick, so they are
        // smooth now. The inner V (index 4) stays a corner — that one is meant to be sharp, and rounding
        // it is what would actually change the shape.
        [0.9603,0.0031,1],[0.7983,0.1066,1],[0.6215,0.2694,1],[0.4632,0.4636,1],[0.3277,0.7021],[0.2447,0.5712,1],
        [0.1451,0.4689,1],[0.0801,0.4601,1],[0.0196,0.5154,1],[0.0002,0.5779,1],[0.0125,0.6398,1],[0.1813,0.8384,1],
        [0.2661,0.976,1],[0.3441,0.9988,1],[0.4241,0.9329,1],[0.5519,0.6583,1],[0.7238,0.3688,1],[0.8962,0.1487,1],
        [0.9945,0.0536,1],[0.9945,0.0154,1],[0.9658,0.0013,1]
      ],
    ];
    S.thumbsup = [
      // outer
      [
        [0.5259,0.001,1],[0.492,0.0156,1],[0.4709,0.0442,1],[0.4571,0.1726,1],[0.4166,0.2828,1],[0.3619,0.3669,1],
        [0.2954,0.422],[0.2934,0.9368],[0.3033,0.9478,1],[0.3684,0.9774,1],[0.4601,0.9999,1],[0.8321,0.9969,1],
        [0.8766,0.9747,1],[0.8966,0.9504,1],[0.9099,0.9107,1],[0.9029,0.849],[0.933,0.8195,1],[0.9491,0.7828,1],
        [0.9524,0.7487,1],[0.9404,0.7004],[0.9616,0.6774,1],[0.9796,0.6401,1],[0.9821,0.6031,1],[0.9632,0.5487],
        [0.9966,0.4909,1],[0.9966,0.4334,1],[0.9841,0.4037,1],[0.9644,0.3791,1],[0.9196,0.3571,1],[0.652,0.3519],
        [0.6479,0.3435,1],[0.6649,0.2431,1],[0.665,0.1541,1],[0.6491,0.0821,1],[0.633,0.0508,1],[0.6041,0.0199,1],
        [0.5596,0.0004,1],[0.5279,0.0004,1]
      ],
      // part 2
      [
        [0.0759,0.3956,1],[0.0356,0.4142,1],[0.0159,0.4361,1],[0.0029,0.4707,1],[0.0029,0.9266,1],[0.0245,0.9709,1],
        [0.0509,0.9909,1],[0.0801,0.9999,1],[0.1671,0.9969,1],[0.2094,0.9696,1],[0.2296,0.9239,1],[0.2296,0.4707,1],
        [0.213,0.4318,1],[0.1783,0.4018,1],[0.1524,0.3947,1],[0.0779,0.395,1]
      ],
    ];
    S.pointhand = [
      // outer
      [
        [0.4628,0.0008,1],[0.4167,0.0147,1],[0.3899,0.035,1],[0.3723,0.0614,1],[0.3646,0.0882,1],[0.3633,0.5801],
        [0.1901,0.5296,1],[0.1354,0.5191,1],[0.098,0.5191,1],[0.058,0.53,1],[0.0233,0.556,1],[0.0027,0.5924,1],
        [0.0003,0.6294,1],[0.0104,0.6561,1],[0.0352,0.6825,1],[0.1801,0.7476,1],[0.2434,0.7862,1],[0.3435,0.8949,1],
        [0.3876,0.9314,1],[0.4333,0.9582,1],[0.5128,0.9867,1],[0.581,0.9978,1],[0.6571,0.9999,1],[0.7378,0.9892,1],
        [0.7992,0.97,1],[0.8696,0.9314,1],[0.9291,0.8749,1],[0.9706,0.811,1],[0.9901,0.757,1],[0.9999,0.6966,1],
        [1,0.5042,1],[0.9949,0.471,1],[0.9756,0.4378,1],[0.9553,0.42,1],[0.9277,0.4066,1],[0.8834,0.4017,1],
        [0.8501,0.4115],[0.8172,0.3824,1],[0.7878,0.3706,1],[0.7477,0.3683,1],[0.7072,0.378],[0.6706,0.3522,1],
        [0.6468,0.3439,1],[0.6168,0.3411,1],[0.5869,0.3461],[0.5857,0.1004,1],[0.5801,0.0698,1],[0.5648,0.0414,1],
        [0.5348,0.0154,1],[0.4997,0.0024,1],[0.4646,0.0003,1]
      ],
    ];
    S.envelope = [
      // outer
      [
        [0.0478,0.0032,1],[0.037,0.0134],[0.0445,0.0332,1],[0.4641,0.6862,1],[0.504,0.7315],[0.9037,0.1148,1],
        [0.9576,0.0268,1],[0.9555,0.0077],[0.0521,0.0006,1]
      ],
      // part 2
      [
        [0.3175,0.5446],[0.0445,0.9668,1],[0.037,0.9866],[0.0575,1,1],[0.9555,0.9923],[0.9555,0.9668,1],
        [0.6825,0.5446],[0.5302,0.7781,1],[0.5,0.8048],[0.4641,0.7679,1],[0.3204,0.5446]
      ],
      // part 3
      [
        [0.9846,0.0644,1],[0.7091,0.4974],[0.9885,0.9375],[1,0.8878,1],[1,0.1122,1],[0.9885,0.0625]
      ],
      // part 4
      [
        [0.0079,0.0651],[0,0.102,1],[0,0.898,1],[0.0079,0.9349],[0.0154,0.9356],[0.2866,0.5],[0.2543,0.4362,1],
        [0.0115,0.0625]
      ],
    ];
    S.key = [
      // outer
      [
        [0.4578,0.0008,1],[0.3646,0.0092,1],[0.2596,0.0299,1],[0.1879,0.0532,1],[0.1095,0.0912,1],[0.0616,0.1261,1],
        [0.0189,0.1792,1],[0.0001,0.2372,1],[0.0047,0.2729,1],[0.0431,0.3393,1],[0.103,0.3885,1],[0.1925,0.4323,1],
        [0.2794,0.4594],[0.2828,0.5137],[0.3676,0.5191],[0.2864,0.5658],[0.3697,0.5968],[0.3728,0.6083],
        [0.2822,0.6599],[0.3697,0.693],[0.3728,0.7022],[0.2821,0.7427],[0.3728,0.7832],[0.3697,0.7992],
        [0.2879,0.8428],[0.3671,0.8934],[0.3732,0.9172],[0.3671,0.9232,1],[0.2873,0.9404,1],[0.2828,0.9455],
        [0.3749,0.9992,1],[0.4603,0.9975],[0.4609,0.5213],[0.466,0.5171,1],[0.5017,0.5171],[0.5075,0.9975],
        [0.6538,0.9997],[0.6596,0.5193],[0.7153,0.515],[0.7206,0.4594],[0.8376,0.42,1],[0.8951,0.3898,1],
        [0.9385,0.3572,1],[0.9754,0.3147,1],[0.9949,0.2749,1],[0.9953,0.2126,1],[0.98,0.1775,1],[0.9384,0.1261,1],
        [0.8905,0.0912,1],[0.8121,0.0532,1],[0.7373,0.0291,1],[0.639,0.0097,1],[0.5387,0.0002,1],[0.4613,0.0002,1]
      ],
      // hole 1
      [
        [0.4706,0.0651,1],[0.5294,0.0651,1],[0.5745,0.0746,1],[0.6113,0.0925,1],[0.6308,0.1121],[0.6308,0.1452,1],
        [0.6159,0.1625,1],[0.5725,0.184,1],[0.5341,0.1921,1],[0.4844,0.1944,1],[0.4302,0.1849,1],[0.386,0.1638,1],
        [0.3692,0.1452,1],[0.3646,0.1278],[0.3795,0.0992,1],[0.4045,0.0823,1],[0.467,0.0656,1]
      ],
    ];
    /* CAR — redrawn v5.33. Ezra had rejected it twice ("you did such a shit job on the wheels for the
       car shape", then "fix the car shape again, but use other agents to hold you accountable coz you
       keep doing shit"), so five candidates were drawn independently against a harness that renders a
       shape at 520px AND at the 34px add-menu size, and three judges scored the PICTURES on three
       lenses — silhouette, drawing craft, icon legibility. This one won all three, 8/8/8; the shape it
       replaces scored 2/2/2 from every judge. One of them named the old problem exactly: its ink box
       was 57x58px, literally square, and a car in profile is a wide shape — so it read as a bubble-van
       blob with rings printed on top of it, tyres crossing the floor line, and a V-notch bitten out of
       the front bumper.

       It is a POLYLINE OF NAMED LANDMARKS (rocker, cowl, beltline, tailgate shoulder, arch lip) with a
       true circular fillet at each corner, so every panel is dead straight and every curve is a radius
       that was chosen rather than traced — which is what kills the wobble. The 5-element points carry
       MANUAL bezier handles ([x, y, 1, hx, hy], honoured by FM.pointCtrl) so the arcs are real circles
       rather than Catmull-Rom approximations through them.

       Verified geometry: the body winds one way and all four holes the other, so nonzero fill leaves
       the windows and hubs open; both wheel centres sit on y = 0.662 with equal radii and concentric
       hubs; the body bottom is 0.710 against a tyre bottom of 0.760, so nothing hangs below the ground
       line; and the tyres are strictly inside the body's x extent.

       Known weak point, recorded rather than papered over: the tyre-to-arch gap is 0.023 normalised,
       sub-pixel below about 60px, so at the 34px icon the arches close up and the wheels read as hub
       dots on the body. The icon judge still placed it top of the six. */
    S.car = [
      // outer body — rear valance, rear arch, sill, front arch, front valance, nose, bonnet,
      // windscreen, roof, backlight, tailgate
      [
        [0.915,0.71,1,-0.0088,0],[0.899,0.694,1,0,-0.0088],[0.899,0.662,1,0,-0.0321],[0.8636,0.5764,1,-0.0227,-0.0227],[0.778,0.541,1,-0.0321,0],[0.6924,0.5764,1,-0.0227,0.0227],[0.657,0.662,1,0,0.0321],[0.657,0.694,1,0,0.0088],[0.641,0.71,1,-0.0088,0],[0.365,0.71,1,-0.0088,0],[0.349,0.694,1,0,-0.0088],[0.349,0.662,1,0,-0.0321],[0.3136,0.5764,1,-0.0227,-0.0227],[0.228,0.541,1,-0.0321,0],[0.1424,0.5764,1,-0.0227,0.0227],[0.107,0.662,1,0,0.0321],[0.107,0.694,1,0,0.0088],[0.091,0.71,1,-0.0088,0],[0.0566,0.71,1,-0.016,0],[0.0267,0.6814,1,-0.0007,-0.016],[0.0225,0.5912,1,-0.0003,-0.0068],[0.0249,0.5712,1,0.0019,-0.0065],[0.0492,0.4905,1,0.0019,-0.0063],[0.0583,0.4733,1,0.0041,-0.0051],[0.2354,0.2555,1,0.008,-0.0098],[0.268,0.24,1,0.0126,0],[0.5352,0.24,1,0.0131,0],[0.5686,0.2566,1,0.0079,0.0104],[0.6981,0.4266,1,0.0051,0.0067],[0.719,0.4389,1,0.0083,0.0012],[0.9099,0.4661,1,0.0127,0.0018],[0.9402,0.4866,1,0.0065,0.0111],[0.9746,0.5457,1,0.0035,0.0061],[0.98,0.5658,1,0,0.0071],[0.98,0.6788,1,0,0.0172],[0.9488,0.71,1,-0.0172,0],
      ],
      // front window (hole — winds opposite the body so nonzero fill leaves it open)
      [
        [0.436,0.288,1,-0.0072,0],[0.423,0.301,1,0,0.0072],[0.423,0.412,1,0,0.0072],[0.436,0.425,1,0.0072,0],[0.6128,0.425,1,0.0108,0],[0.6231,0.4041,1,-0.0065,-0.0086],[0.5386,0.2931,1,-0.0025,-0.0032],[0.5283,0.288,1,-0.0041,0],
      ],
      // rear window (hole)
      [
        [0.2744,0.288,1,-0.0039,0],[0.2643,0.2928,1,-0.0025,0.003],[0.174,0.4038,1,-0.0069,0.0085],[0.1841,0.425,1,0.0109,0],[0.364,0.425,1,0.0072,0],[0.377,0.412,1,0,-0.0072],[0.377,0.301,1,0,-0.0072],[0.364,0.288,1,-0.0072,0],
      ],
      // front tyre, then its hub (hole)
      [
        [0.876,0.662,1,0,0.026],[0.8473,0.7313,1,-0.0184,0.0184],[0.778,0.76,1,-0.026,0],[0.7087,0.7313,1,-0.0184,-0.0184],[0.68,0.662,1,0,-0.026],[0.7087,0.5927,1,0.0184,-0.0184],[0.778,0.564,1,0.026,0],[0.8473,0.5927,1,0.0184,0.0184],
      ],
      [
        [0.821,0.662,1,0,-0.0114],[0.8084,0.6316,1,-0.0081,-0.0081],[0.778,0.619,1,-0.0114,0],[0.7476,0.6316,1,-0.0081,0.0081],[0.735,0.662,1,0,0.0114],[0.7476,0.6924,1,0.0081,0.0081],[0.778,0.705,1,0.0114,0],[0.8084,0.6924,1,0.0081,-0.0081],
      ],
      // rear tyre, then its hub (hole)
      [
        [0.326,0.662,1,0,0.026],[0.2973,0.7313,1,-0.0184,0.0184],[0.228,0.76,1,-0.026,0],[0.1587,0.7313,1,-0.0184,-0.0184],[0.13,0.662,1,0,-0.026],[0.1587,0.5927,1,0.0184,-0.0184],[0.228,0.564,1,0.026,0],[0.2973,0.5927,1,0.0184,0.0184],
      ],
      [
        [0.271,0.662,1,0,-0.0114],[0.2584,0.6316,1,-0.0081,-0.0081],[0.228,0.619,1,-0.0114,0],[0.1976,0.6316,1,-0.0081,0.0081],[0.185,0.662,1,0,0.0114],[0.1976,0.6924,1,0.0081,0.0081],[0.228,0.705,1,0.0114,0],[0.2584,0.6924,1,0.0081,-0.0081],
      ],
    ];
    // ---- squircle + additions ----
    // The squircle is the rounded rectangle Apple actually uses: curvature is continuous, so the
    // corner leaves the straight edge gradually instead of snapping into an arc. Side by side with
    // a plain rounded rect it looks slightly fuller — that fullness IS the effect.
    S.squircle = [squircleS(0.5, 0.5, 0.5, 0.5, 4, 44)];
    // cross: a plus rotated 45°, so the arms stay square-ended and even (drawing an X directly from
    // corner points gives arms of unequal width once the box is not square).
    S.cross = (function () {
      const a = 0.10, e = 0.44, c = 0.5;
      return [rot([[c-a,c-e],[c+a,c-e],[c+a,c-a],[c+e,c-a],[c+e,c+a],[c+a,c+a],
                   [c+a,c+e],[c-a,c+e],[c-a,c+a],[c-e,c+a],[c-e,c-a],[c-a,c-a]], c, c, PI/4)];
    })();
    // map pin: a head arc that closes to a point, with the ring punched out
    S.pin = [arcS(0.5, 0.355, 0.30, 0.30, PI*0.78, PI*2.22, 14, true).concat([[0.5, 0.975]]),
             holeS(circleS(0.5, 0.335, 0.115, 0.115, 10))];
    S.lock = [
      rrectS(0.17, 0.45, 0.83, 0.94, 0.10),
      holeS(circleS(0.5, 0.645, 0.072, 0.072, 8)),
      holeS([[0.468,0.645],[0.532,0.645],[0.522,0.83],[0.478,0.83]]),          // keyhole stem
      arcS(0.5, 0.47, 0.235, 0.25, PI, T, 12, true)                             // shackle: outer arc…
        .concat([[0.735,0.52],[0.645,0.52]])
        .concat(arcS(0.5, 0.47, 0.145, 0.16, T, PI, 10, true))                  // …back along the inner
        .concat([[0.355,0.52],[0.265,0.52]]),
    ];
    S.gear = (function () {
      const N = 8, ro = 0.48, ri = 0.372, pts = [];
      for (let i = 0; i < N; i++) {
        const a0 = i * T / N, w = T / N;
        [[ri,0], [ro,0.17], [ro,0.43], [ri,0.60]].forEach(([r, f]) => {
          const a = a0 + w * f;
          pts.push([r4(0.5 + r*Math.cos(a)), r4(0.5 + r*Math.sin(a))]);
        });
      }
      return [pts, holeS(circleS(0.5, 0.5, 0.155, 0.155, 10))];
    })();
    S.crown = [[[0.06,0.30],[0.27,0.60],[0.5,0.22],[0.73,0.60],[0.94,0.30],
                [0.90,0.84],[0.855,0.88,1],[0.145,0.88],[0.10,0.84]]];
    // eye: a lens outline (ring) with a solid pupil — a filled almond alone reads as a leaf
    S.eye = [[[0.055,0.5],[0.5,0.155,1],[0.945,0.5],[0.5,0.845,1]],
             holeS([[0.145,0.5],[0.5,0.235,1],[0.855,0.5],[0.5,0.765,1]]),
             circleS(0.5, 0.5, 0.17, 0.17, 10)];
    S.note = [
      rot(circleS(0.335, 0.775, 0.175, 0.135, 10), 0.335, 0.775, -0.34),        // tilted head
      [[0.487,0.115],[0.545,0.095],[0.545,0.775],[0.487,0.775]],                // stem
      [[0.545,0.095],[0.72,0.20,1],[0.83,0.385],[0.795,0.45],[0.775,0.33,1],[0.545,0.215]],  // flag
    ];
    S.starburst = (function () {
      const N = 12, pts = [];
      for (let i = 0; i < N * 2; i++) { const a = -PI/2 + i*PI/N, r = (i % 2 ? 0.265 : 0.48);
        pts.push([r4(0.5 + r*Math.cos(a)), r4(0.5 + r*Math.sin(a))]); }
      return [pts];
    })();
    S.clock = [
      circleS(0.5, 0.5, 0.47, 0.47, 16), holeS(circleS(0.5, 0.5, 0.375, 0.375, 16)),
      [[0.468,0.5],[0.532,0.5],[0.532,0.255],[0.468,0.255]],                    // hour hand
      [[0.5,0.468],[0.5,0.532],[0.735,0.532],[0.735,0.468]],                    // minute hand
      circleS(0.5, 0.5, 0.05, 0.05, 8),
    ];
    return S;
  })();
  const OPEN_POLY = { spiral: 1 };   // data shapes that STROKE their polyline instead of filling

  // Walk one subpath honoring smooth flags: p[2]===1 → the curve flows THROUGH the point
  // (Catmull-Rom → cubic bezier); no flag → a hard corner (straight lineTo). `map` converts a
  // normalized [u,v] into destination coords, so the compositor, thumbnails and the point-editor
  // overlay all draw the exact same curve.
  // A point's OUT / IN bezier control points (in the point's own [u,v] space). A CORNER point's
  // controls both sit on the point (straight lines). A SMOOTH point either carries a MANUAL symmetric
  // tangent handle ([u,v,1,hx,hy] → out = p+h, in = p−h) that the user dragged, or falls back to the
  // AUTO Catmull-Rom tangent (p_next − p_prev)/6. Single source of truth for rendering + the editor.
  FM.pointCtrl = function (pts, i, closed) {
    const n = pts.length;
    const at = k => pts[Math.max(0, Math.min(n - 1, k))];          // always a REAL point
    const get = k => closed ? pts[((k % n) + n) % n] : at(k);
    const p = get(i);
    if (p[2] !== 1) return { out: [p[0], p[1]], in: [p[0], p[1]], corner: true };
    if (p.length >= 5) { const hx = p[3], hy = p[4]; return { out: [p[0] + hx, p[1] + hy], in: [p[0] - hx, p[1] - hy], manual: true }; }
    /* THE ENDS OF AN OPEN PATH REFLECT, THEY DO NOT CLAMP (queue 158). Ezra: "Spiral shapes last little
     * bit is straight instead of round."
     * The tangent here is the Catmull-Rom (next − prev)/6. On a CLOSED path both neighbours always
     * exist. On an OPEN one the old code clamped the missing neighbour to the endpoint ITSELF, so at
     * the last point `next` was p and the tangent collapsed to (p − prev)/6 — half the length it should
     * be, and aimed down the chord instead of continuing the curve. That flattens the final segment.
     * On a closed shape it is invisible; on the spiral, whose last segment sweeps a wide arc at maximum
     * radius, it is a straight tail — exactly what he is looking at.
     * Reflecting the neighbour across the endpoint (the standard phantom point, 2p − prev) restores the
     * tangent to (p − prev)/3, which is the magnitude that carries the curve out to its end. This fixes
     * every open path at once — the spiral, and freehand and vector drawings, whose first and last
     * strokes were flattening for the same reason. */
    const refl = (e, q) => [2 * e[0] - q[0], 2 * e[1] - q[1]];
    const a = (closed || i - 1 >= 0) ? get(i - 1) : refl(pts[0], at(1));
    const b = (closed || i + 1 <= n - 1) ? get(i + 1) : refl(pts[n - 1], at(n - 2));
    const tx = (b[0] - a[0]) / 6, ty = (b[1] - a[1]) / 6;
    return { out: [p[0] + tx, p[1] + ty], in: [p[0] - tx, p[1] - ty] };
  };
  /* ---- DRAW-ON: showing only part of a path (queue 322, clause 2) --------------------------------
   * Ezra: *"it has an option to change the start and end point, so you could do a cool effect with key
   * frames to make it look like it's being drawn live"*. That is trim path, and animating End from 0 to
   * 1 is the whole feature.
   *
   * MEASURED ACROSS THE WHOLE DRAWING, NOT PER STROKE. A sketch is several subpaths, and trimming each
   * one to the same fraction would draw all of them on at once — every stroke growing together, which
   * is not what being drawn looks like. One cumulative length over every subpath in order means End
   * sweeps through stroke one, then stroke two, the way a hand would.
   *
   * BY CHORD LENGTH, not by point index. Points are not evenly spaced — a freehand sampler drops one
   * every 2.5 device px along the FINGER's path, so a fast flick leaves them further apart in project
   * space than a slow curve does. Trimming by index would make the line draw on at a speed that
   * depended on how fast it was drawn, which is a strange thing to animate.
   * The curve flags survive on interior points, so a trimmed stroke is as smooth as an untrimmed one;
   * the two cut ENDS are marked hard, because an interpolated point is not one he placed and rounding
   * through it would bend the line somewhere he never drew.
   *
   * Closed paths are left alone. Trimming one turns a filled shape into a filled crescent, which is not
   * what the control says it does, and every user of this is an open stroke. */
  FM.trimSubs = function (subs, layer, t) {
    if (!layer || layer.closed) return subs;
    /* Held in PERCENT, because that is what the control reads and what a keyframe on it will say. A
       0..1 model with a 0..100 label is two units for one number and the sort of thing that gets
       halved or doubled by whoever touches it next. */
    let a = layer.trimStart == null ? 0 : FM.evalProp(layer.trimStart, t);
    let b = layer.trimEnd == null ? 100 : FM.evalProp(layer.trimEnd, t);
    if (a == null) a = 0; if (b == null) b = 100;
    a = Math.max(0, Math.min(100, a)) / 100; b = Math.max(0, Math.min(100, b)) / 100;
    if (a > b) { const tmp = a; a = b; b = tmp; }      // dragging Start past End reads as an empty range, not an inside-out one
    if (a <= 0 && b >= 1) return subs;                 // the ordinary case pays nothing

    // Total chord length over every subpath, in the order they are drawn.
    let total = 0;
    const lens = subs.map(pts => {
      const seg = [];
      for (let i = 1; i < pts.length; i++) {
        const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        seg.push(L); total += L;
      }
      return seg;
    });
    if (total <= 0) return subs;
    const from = a * total, to = b * total;
    const lerp = (p1, p2, f) => [p1[0] + (p2[0] - p1[0]) * f, p1[1] + (p2[1] - p1[1]) * f];

    const out = [];
    let walked = 0;
    for (let s = 0; s < subs.length; s++) {
      const pts = subs[s], seg = lens[s];
      let run = [];
      for (let i = 0; i < seg.length; i++) {
        const segStart = walked, segEnd = walked + seg[i];
        walked = segEnd;
        if (seg[i] <= 0) continue;
        if (segEnd <= from || segStart >= to) continue;     // wholly outside the kept range
        const f0 = Math.max(0, (from - segStart) / seg[i]);
        const f1 = Math.min(1, (to - segStart) / seg[i]);
        const p1 = pts[i], p2 = pts[i + 1];
        // Start of this kept run: the real point if we are past the cut, otherwise the cut itself.
        if (!run.length) run.push(f0 <= 0 ? [p1[0], p1[1], p1[2]] : lerp(p1, p2, f0));
        run.push(f1 >= 1 ? [p2[0], p2[1], p2[2]] : lerp(p1, p2, f1));
        if (f1 < 1) { if (run.length >= 2) out.push(run); run = []; }
      }
      if (run.length >= 2) out.push(run);
    }
    // Hard ends on the cuts — see the note above.
    out.forEach(run => { if (run[0]) run[0] = [run[0][0], run[0][1]]; const e = run[run.length - 1]; if (e) run[run.length - 1] = [e[0], e[1]]; });
    return out;
  };

  FM.buildSubPath = function (ctx, pts, closed, map) {
    const n = pts.length; if (!n) return;
    const M = map || (p => p);
    const q0 = M(pts[0]); ctx.moveTo(q0[0], q0[1]);
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p1 = pts[i], p2 = closed ? pts[(i + 1) % n] : pts[i + 1];
      if (p1[2] !== 1 && p2[2] !== 1) { const q = M(p2); ctx.lineTo(q[0], q[1]); continue; }
      const c1 = FM.pointCtrl(pts, i, closed).out, c2 = FM.pointCtrl(pts, i + 1, closed).in;
      const m1 = M(c1), m2 = M(c2), q2 = M(p2);
      ctx.bezierCurveTo(m1[0], m1[1], m2[0], m2[1], q2[0], q2[1]);
    }
    if (closed) ctx.closePath();
  };
  // The on-curve midpoint of segment i→i+1 (for insert rings that sit ON the curve, not the chord).
  FM.subPathMidpoint = function (pts, i, closed) {
    const n = pts.length;
    const get = k => closed ? pts[((k % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, k))];
    const p1 = get(i), p2 = get(i + 1);
    if (p1[2] !== 1 && p2[2] !== 1) return [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    const c1 = FM.pointCtrl(pts, i, closed).out, c2 = FM.pointCtrl(pts, i + 1, closed).in;
    return [(p1[0] + 3 * c1[0] + 3 * c2[0] + p2[0]) / 8, (p1[1] + 3 * c1[1] + 3 * c2[1] + p2[1]) / 8];
  };
  // Decorative/symmetric shapes built from MANY repeated sub-elements (leaves, spokes, rays,
  // perforations). Point-editing 32–84 handles would be pointless + messy, so they resize like a
  // normal shape instead of offering Edit Points.
  const NON_POINT_POLYS = { snowflake: 1, laurel: 1, wreath: 1, stamp: 1, sun: 1 };
  // Is this layer a POINT shape (edited via Edit Points)? Organic/iconographic library shapes where
  // every point is a meaningful bend, plus drawn/converted paths. Parametric kinds (rect, ellipse,
  // polygon, star, line, arc, pie, semicircle, ring) and the dense decorative shapes above are NOT.
  FM.isPointShape = function (layer) {
    if (!layer || layer.type !== 'shape') return false;
    if (layer.shape === 'path') return true;
    return !!FM.SHAPE_POLYS[layer.shape] && !NON_POINT_POLYS[layer.shape];
  };

  /* ---- Keyframed EDIT POINTS (queue 254) --------------------------------------------------------
   * Ezra: "edit points has literally no keyframe functionality. add it."
   *
   * `layer.subs` is EITHER a static array of subpaths (today's shape, untouched) OR an animated prop
   * `{ kf: [{ t, v: subsArray, e }] }` — the WHOLE point set per keyframe, not one point. That choice
   * is copied from the pen masks, which have keyframed a whole path since they were built, and it is
   * the right one: a per-point track would need identity for every vertex across every keyframe, and
   * adding a point in the middle would silently re-number everything after it.
   *
   * TOPOLOGY CHANGES SNAP rather than morph, for the same reason masks do. Interpolating a 5-point
   * path towards a 7-point one has no correct answer — you would have to invent two vertices and
   * decide where they came from — so the earlier keyframe is held until the later one arrives. That
   * is predictable, and predictable beats clever for something you are animating by hand.
   *
   * A static layer takes exactly the old path: `Array.isArray` is the first test and returns the very
   * same array object, so no allocation and no arithmetic on the render hot path. */
  function isAnimatedProp(p) { return p && typeof p === 'object' && Array.isArray(p.kf); }
  function subsSameShape(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!a[i] || !b[i] || a[i].length !== b[i].length) return false;
    }
    return true;
  }
  FM.evalShapeSubs = function (layer, t) {
    const raw = layer && layer.subs;
    if (!raw) return (layer && layer.points && layer.points.length) ? [layer.points] : [];
    if (Array.isArray(raw)) return raw;                  // static — the old path, same object
    if (!isAnimatedProp(raw)) return [];
    const kf = raw.kf;
    if (!kf.length) return [];
    const vOf = (k) => (k && Array.isArray(k.v)) ? k.v : [];
    if (t <= kf[0].t) return vOf(kf[0]);
    const last = kf[kf.length - 1];
    if (t >= last.t) return vOf(last);
    for (let i = 0; i < kf.length - 1; i++) {
      const a = kf[i], b = kf[i + 1];
      if (t >= a.t && t <= b.t) {
        const av = vOf(a), bv = vOf(b);
        if (b.e === 'hold') return av;                   // step: hold until b
        if (!subsSameShape(av, bv)) return av;           // a point was added or removed — SNAP
        const span = b.t - a.t;
        let f = span <= 0 ? 1 : (t - a.t) / span;
        if (b.bez && FM.bezierAt) f = FM.bezierAt(b.bez[0], b.bez[1], b.bez[2], b.bez[3], f);
        const out = new Array(av.length);
        for (let si = 0; si < av.length; si++) {
          const pa = av[si], pb = bv[si], sub = new Array(pa.length);
          for (let k = 0; k < pa.length; k++) {
            const A = pa[k], B = pb[k];
            const x = A[0] + (B[0] - A[0]) * f, y = A[1] + (B[1] - A[1]) * f;
            sub[k] = (A[2] === 1) ? [x, y, 1] : [x, y];  // smooth flag carried from the earlier kf
          }
          out[si] = sub;
        }
        return out;
      }
    }
    return vOf(last);
  };

  // Trace a shape layer's outline into ctx (beginPath + geometry only — caller fills/strokes).
  // ONE tracer shared by drawLayer and renderThumb so the two can never drift. Returns 'stroke'
  // for open kinds (line/arc — stroked, never filled) and 'fill' for everything else.
  /* `t` is the scene time, and it is what makes an ANIMATED point set render (queue 254). It is the
   * LAST parameter and optional on purpose: every existing caller keeps working, and one that does not
   * know the time falls back to the playhead rather than freezing the path at frame 0. For a static
   * shape FM.evalShapeSubs hands back the very same array, so the hot path allocates nothing. */
  /* Seam: the shape-draw source, so the suite can assert the repeater's copy CAP still exists.
   * That cap is load-bearing — `sanitizeTrimRepeater` is import-only by design, so a document carrying
   * `copies: 100000` reaches this loop and nothing on the load path will have cleaned it (bug-hunt 24).
   * Asserted on the source because a timing test cannot see it: with the cap removed, 5000 copies of a
   * small rect still drew inside 400ms here, and tightening the limit would only ask a question about
   * the machine — the mistake that made the vertical-glide test flaky (queue 450). */
  FM._drawShapeSrc = function () { return String(drawLayer); };

  FM.traceShapePath = function (ctx, layer, ox, oy, sw, sh, t) {
    const kind = layer.shape || 'rect';
    const P = (u, v) => [ox + u * sw, oy + v * sh];
    ctx.beginPath();
    const dp = FM.SHAPE_POLYS[kind];
    if (dp) {   // data-driven library shape: one or more normalized point lists (with smooth flags)
      dp.forEach(pl => FM.buildSubPath(ctx, pl, !OPEN_POLY[kind], q => P(q[0], q[1])));
      return OPEN_POLY[kind] ? 'stroke' : 'fill';
    }
    if (kind === 'path') {
      // Freehand / vector / converted-shape path. layer.subs = multi-subpath (array of point
      // arrays); layer.points = single path. All [0,1]-normalized within the box; points may
      // carry a smooth flag ([u,v,1]) which renders as a curve through the point.
      let subs = FM.evalShapeSubs(layer, t == null ? (FM.time || 0) : t);
      if (!subs.length) return layer.closed ? 'fill' : 'stroke';
      subs = FM.trimSubs(subs, layer, t == null ? (FM.time || 0) : t);
      if (!subs.length) return layer.closed ? 'fill' : 'stroke';
      subs.forEach(pts => FM.buildSubPath(ctx, pts, !!layer.closed, p => P(p[0], p[1])));
      return layer.closed ? 'fill' : 'stroke';   // open path (freehand brush) is stroked, never filled
    } else if (kind === 'ellipse') {
      ctx.ellipse(ox + sw / 2, oy + sh / 2, sw / 2, sh / 2, 0, 0, Math.PI * 2);
    } else if (kind === 'line') {
      ctx.moveTo(ox, oy + sh / 2); ctx.lineTo(ox + sw, oy + sh / 2);
      return 'stroke';
    } else if (kind === 'arc') {
      ctx.ellipse(ox + sw / 2, oy + sh / 2, sw / 2, sh / 2, 0, -Math.PI / 3, Math.PI * 4 / 3);
      return 'stroke';
    } else if (kind === 'polygon') {
      const n = Math.max(3, layer.sides || 5), cx = ox + sw / 2, cy = oy + sh / 2;
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + i * 2 * Math.PI / n;
        const px = cx + (sw / 2) * Math.cos(a), py = cy + (sh / 2) * Math.sin(a);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (kind === 'star') {
      const n = Math.max(3, layer.sides || 5), cx = ox + sw / 2, cy = oy + sh / 2, inr = 0.45;
      for (let i = 0; i < n * 2; i++) {
        const a = -Math.PI / 2 + i * Math.PI / n, rr = (i % 2 === 0) ? 1 : inr;
        const px = cx + (sw / 2) * rr * Math.cos(a), py = cy + (sh / 2) * rr * Math.sin(a);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else if (kind === 'pie') {
      const cx = ox + sw / 2, cy = oy + sh / 2;
      ctx.moveTo(cx, cy);
      ctx.ellipse(cx, cy, sw / 2, sh / 2, 0, -Math.PI / 2, Math.PI);   // 270° wedge
      ctx.closePath();
    } else if (kind === 'semicircle') {
      ctx.ellipse(ox + sw / 2, oy + sh * 0.98, sw / 2, sh * 0.96, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
    } else if (kind === 'ring') {
      ctx.ellipse(ox + sw / 2, oy + sh / 2, sw / 2, sh / 2, 0, 0, Math.PI * 2);
      ctx.moveTo(ox + sw / 2 + sw * 0.275, oy + sh / 2);   // new subpath — else stroke() draws an outer→hole connector line
      ctx.ellipse(ox + sw / 2, oy + sh / 2, sw * 0.275, sh * 0.275, 0, 0, Math.PI * 2, true);   // hole (reverse winding)
    } else {   // rect
      const r = Math.min(layer.cornerRadius || 0, sw / 2, sh / 2);
      if (r > 0 && ctx.roundRect) ctx.roundRect(ox, oy, sw, sh, r); else ctx.rect(ox, oy, sw, sh);
    }
    return 'fill';
  };

  // Convert ANY shape kind into editable normalized points → { subs: [[ [u,v], … ], …], closed }.
  // The single source for "Edit points": parametric kinds are sampled/vertex-listed to match
  // traceShapePath exactly, library kinds hand over their polygon data.
  FM.shapeToPoints = function (layer, t) {
    const kind = layer.shape || 'rect';
    // clone must PRESERVE the smooth flag (p[2]) AND any manual tangent handle (p[3],p[4])
    const clone = a => a.map(pl => pl.map(p => p.slice()));
    const PI = Math.PI;
    if (FM.SHAPE_POLYS[kind]) return { subs: clone(FM.SHAPE_POLYS[kind]), closed: !OPEN_POLY[kind] };
    // Animated point sets evaluate at the playhead, so "convert to editable points" hands back the
    // shape you can actually SEE rather than the first keyframe (queue 254).
    if (kind === 'path') return { subs: clone(FM.evalShapeSubs(layer, t == null ? (FM.time || 0) : t)), closed: layer.closed !== false };
    // Parametric kinds below are NOT point shapes in the UI anymore (FM.isPointShape excludes them —
    // squares/circles/etc stay parametric, no messy point sets). Sparse smooth fallbacks kept only
    // for any legacy caller.
    if (kind === 'ellipse') { const o = []; for (let i = 0; i < 8; i++) { const a = -PI / 2 + i * PI / 4; o.push([0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a), 1]); } return { subs: [o], closed: true }; }
    if (kind === 'line') return { subs: [[[0, 0.5], [1, 0.5]]], closed: false };
    if (kind === 'polygon' || kind === 'star') {
      const n = Math.max(3, layer.sides || 5), o = [];
      if (kind === 'polygon') for (let i = 0; i < n; i++) { const a = -PI / 2 + i * 2 * PI / n; o.push([0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)]); }
      else for (let i = 0; i < n * 2; i++) { const a = -PI / 2 + i * PI / n, r = (i % 2 === 0) ? 0.5 : 0.5 * 0.45; o.push([0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]); }
      return { subs: [o], closed: true };
    }
    return { subs: [[[0, 0], [1, 0], [1, 1], [0, 1]]], closed: true };   // rect + fallback
  };

  // Outline length in PIXELS for Trim Paths — sums segment lengths from FM.shapeToPoints mapped into
  // the shape's (ox,oy,sw,sh) box. Smooth (curved) segments are subdivided into a fine polyline via
  // the SAME control points buildSubPath renders with, so the measure matches the drawn stroke; the
  // sub-pixel error of the approximation is invisible against the stroke width. Pure — caches nothing.
  // Length of a shape's drawn outline, in pixels. Measured by tracing the SAME path traceShapePath draws
  // into a proxy that only accumulates segment length — so trim reveals the right fraction for EVERY kind,
  // including arc/pie/semicircle/ring whose shapeToPoints is a bounding-rect fallback, and the measure can
  // never drift from what is rendered. (An earlier shapeToPoints-based measure returned the rect perimeter
  // for those four, so a half-trimmed ring showed an arbitrary fraction.)
  // `t` threaded through for the same reason traceShapePath needs it: on an animated path the outline
  // LENGTH changes frame to frame, and Trim Paths divides by it. Measuring frame 0's length against a
  // moving path would make a trimmed stroke creep as the shape animates (queue 254).
  function shapeOutlineLenPx(layer, ox, oy, sw, sh, t) {
    let L = 0, cx = 0, cy = 0, sx = 0, sy = 0, has = false;
    const seg = (x, y) => { if (has) L += Math.hypot(x - cx, y - cy); cx = x; cy = y; has = true; };
    const M = {
      beginPath() { has = false; },
      moveTo(x, y) { cx = x; cy = y; sx = x; sy = y; has = true; },
      lineTo(x, y) { seg(x, y); },
      closePath() { if (has) L += Math.hypot(sx - cx, sy - cy); cx = sx; cy = sy; },
      bezierCurveTo(x1, y1, x2, y2, x, y) {
        const px = cx, py = cy;
        for (let s = 1; s <= 16; s++) { const u = s / 16, m = 1 - u;
          seg(m*m*m*px + 3*m*m*u*x1 + 3*m*u*u*x2 + u*u*u*x, m*m*m*py + 3*m*m*u*y1 + 3*m*u*u*y2 + u*u*u*y); }
      },
      quadraticCurveTo(x1, y1, x, y) {
        const px = cx, py = cy;
        for (let s = 1; s <= 16; s++) { const u = s / 16, m = 1 - u;
          seg(m*m*px + 2*m*u*x1 + u*u*x, m*m*py + 2*m*u*y1 + u*u*y); }
      },
      ellipse(x, y, rx, ry, rot, a0, a1, ccw) {
        const co = Math.cos(rot || 0), si = Math.sin(rot || 0);
        const at = a => { const c = Math.cos(a), s = Math.sin(a); return [x + rx * c * co - ry * s * si, y + rx * c * si + ry * s * co]; };
        let span = a1 - a0;
        if (ccw) { if (span > 0) span -= 2 * Math.PI; } else { if (span < 0) span += 2 * Math.PI; }
        const p0 = at(a0); seg(p0[0], p0[1]);   // canvas draws an implicit line from the current point to the arc start (= a pie's radius)
        const steps = Math.max(8, Math.ceil(Math.abs(span) / (Math.PI / 32)));
        for (let s = 1; s <= steps; s++) { const p = at(a0 + span * s / steps); seg(p[0], p[1]); }
      },
      arc(x, y, r, a0, a1, ccw) { M.ellipse(x, y, r, r, 0, a0, a1, ccw); },
      rect(x, y, w, h) { M.moveTo(x, y); seg(x + w, y); seg(x + w, y + h); seg(x, y + h); M.closePath(); },
      roundRect(x, y, w, h, r) { r = Math.max(0, Math.min(+r || 0, w / 2, h / 2)); L += Math.max(0, 2 * (w + h) - 8 * r + 2 * Math.PI * r); cx = x; cy = y; sx = x; sy = y; has = true; },
    };
    try { FM.traceShapePath(M, layer, ox, oy, sw, sh, t); } catch (e) { return 0; }
    return isFinite(L) ? L : 0;
  }

  // Guard a canvas dash pattern: EVERY entry must be finite and >=0 — a NaN/negative entry makes
  // setLineDash THROW, which would kill the whole frame. Returns a safe array, or null = "no dash"
  // (solid stroke) when the pattern is empty/all-zero/invalid.
  function safeDash(pat) {
    if (!pat || !pat.length) return null;
    let allZero = true;
    for (let i = 0; i < pat.length; i++) { const v = pat[i]; if (!isFinite(v) || v < 0) return null; if (v > 0) allZero = false; }
    return allZero ? null : pat;
  }

  let _blendMaskCv = null;
  // Content-space motion blur: render the layer at a NEUTRAL transform (centered, no rotation/scale/
  // skew/parent), run the optical-flow blur in that transform-free space, then composite with the
  // layer's REAL transform. Result: internal motion (a swinging sword, playing footage) blurs;
  // moving/zooming the whole layer to reframe it does NOT.
  let _mbcA = null, _mbcB = null;
  function drawContentMotionBlur(ctx, layer, t, scene, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const W = P.width, H = P.height;
    const sz = (FM.layerSize ? FM.layerSize(layer) : { w: W, h: H });
    const ax = anchorX(layer.transform);
    const ay = anchorY(layer.transform);
    const nscale = Math.min(1, (W * 0.92) / Math.max(1, sz.w), (H * 0.92) / Math.max(1, sz.h));   // fit content into the plate (constant per clip → transform-independent flow)
    if (!_mbcA) _mbcA = document.createElement('canvas');
    if (_mbcA.width !== W || _mbcA.height !== H) { _mbcA.width = W; _mbcA.height = H; }
    const actx = _mbcA.getContext('2d');
    baseT(actx); actx.clearRect(0, 0, W, H);
    actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
    const feathered = layer.mask && layer.mask.enabled && (layer.mask.feather || 0) > 0;
    const ntr = Object.assign({}, layer.transform, { x: W / 2, y: H / 2, scale: nscale, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, skewY: 0, z: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 });
    // feathered mask stays on the proxy (applied in content space → keeps its soft edge); a hard mask
    // is clipped crisply at composite instead.
    // behaviors: null — this proxy renders in NEUTRAL space and the real composite re-applies the full
    // applyLayerTransform (behaviors included), so keeping them here applied every positional behavior
    // TWICE (same reason wiggle is nulled).
    // …and `objectblur` by TYPE alongside the identity filter on `fx`: today the object blur is dropped
    // here by `motionBlur: null`, and after the migration that key is empty on a migrated layer, so a
    // clip carrying BOTH blurs would smear twice on this path only (queue 335).
    const proxy = Object.assign({}, layer, { transform: ntr, parent: null, flipH: false, flipV: false, wiggle: null, behaviors: null, motionBlur: null, mask: feathered ? layer.mask : null, shadow: null, blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx && !(e && e.type === 'objectblur')) });
    drawLayer(actx, proxy, t, scene);
    if (!_mbcB) _mbcB = document.createElement('canvas');
    if (_mbcB.width !== W || _mbcB.height !== H) { _mbcB.width = W; _mbcB.height = H; }
    const bctx = _mbcB.getContext('2d');
    baseT(bctx); bctx.clearRect(0, 0, W, H);
    bctx.globalAlpha = 1; bctx.globalCompositeOperation = 'source-over'; bctx.filter = 'none';
    try { CANVAS_FX.motionflow(_mbcA, bctx, W, H, { x: 0, y: 0, w: W, h: H }, fx.params || {}, t, FM.fxLocalTime(layer, t), layer); }
    catch (e) { bctx.drawImage(_mbcA, 0, 0); }
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = 'none';
    applyShadow(ctx, layer, t, renderScale(ctx));   // device-space offsets/blur — see renderScale
    applyLayerTransform(ctx, layer, t, scene);
    if (!feathered) applyMaskClip(ctx, layer);   // feathered mask already baked into the content plate
    ctx.scale(1 / nscale, 1 / nscale);
    // proxy centres the content (anchor 0.5) so it always fits; shift so the REAL anchor point maps
    // to the origin, matching the normal draw for any anchor.
    try { ctx.drawImage(_mbcB, -W / 2 - (ax - 0.5) * sz.w * nscale, -H / 2 - (ay - 0.5) * sz.h * nscale); } catch (e) {}
    ctx.restore();
  }
  // Copy Background (any layer type): fill the layer's FOOTPRINT — a shape's outline, a text layer's
  // glyphs, or a media/other layer's bounds — with a pixel-aligned copy of the backdrop below it.
  // The layer's own effects (set on ctx before this runs) then grade/blur that copy = a maskable,
  // shaped adjustment layer over the whole scene.
  let _cbA = null;
  /* Magnify Background's lens plate: `snap` scaled by z about (px,py) on the SAME pixel grid, with
   * the border pixel repeated across anything the scaled copy does not reach. The clamp is not
   * cosmetic — the caller composites this with `source-in`, so a transparent margin is a HOLE
   * punched through the layer, and a zoom below 1 (or an anchor outside the frame) produces one. */
  let _cbZ = null;
  function magnifyPlate(snap, cw, ch, z, px, py) {
    if (!_cbZ) _cbZ = document.createElement('canvas');
    if (_cbZ.width !== cw || _cbZ.height !== ch) { _cbZ.width = cw; _cbZ.height = ch; }
    const g = _cbZ.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none';
    const sw = snap.width || cw, sh = snap.height || ch;
    // scale about (px,py):  x' = z*x + px*(1-z)
    const L = px * (1 - z), T = py * (1 - z), dw = cw * z, dh = ch * z, R = L + dw, B = T + dh;
    try {
      g.drawImage(snap, L, T, dw, dh);
      if (L > 0) g.drawImage(snap, 0, 0, 1, sh, 0, T, L, dh);                             // left edge
      if (R < cw) g.drawImage(snap, sw - 1, 0, 1, sh, R, T, cw - R, dh);                  // right edge
      if (T > 0) g.drawImage(snap, 0, 0, sw, 1, L, 0, dw, T);                             // top edge
      if (B < ch) g.drawImage(snap, 0, sh - 1, sw, 1, L, B, dw, ch - B);                  // bottom edge
      if (L > 0 && T > 0) g.drawImage(snap, 0, 0, 1, 1, 0, 0, L, T);                      // corners
      if (R < cw && T > 0) g.drawImage(snap, sw - 1, 0, 1, 1, R, 0, cw - R, T);
      if (L > 0 && B < ch) g.drawImage(snap, 0, sh - 1, 1, 1, 0, B, L, ch - B);
      if (R < cw && B < ch) g.drawImage(snap, sw - 1, sh - 1, 1, 1, R, B, cw - R, ch - B);
    } catch (e) {}
    return _cbZ;
  }
  // How much this layer magnifies the copied backdrop. 1 = plain Copy Background.
  function copyBgZoom(layer, t) {
    const mg = layer.effects && layer.effects.find(function (e) { return e.type === 'magnifybg' && e.enabled !== false; });
    if (!mg) return 1;
    const zp = (mg.params || {}).zoom;
    const z = zp == null ? 2 : FM.evalProp(zp, t);   // catalog default, for an instance saved without the key
    return z > 0.01 ? z : 0.01;                      // a zero/negative scale collapses the plate to nothing
  }
  function drawCopyBg(ctx, layer, t, scene) {
    const P = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const W = P.width, H = P.height, tr = layer.transform;
    // The plate has to live on the TARGET's pixel grid, not the project's — same rule drawManualBlendLayer
    // follows. `_bgSnap` was captured at the target's size, and the footprint below is stamped with the
    // target's own transform; a project-sized plate put both at the wrong scale and offset. That made
    // Copy Background misalign on ANY supersampled preview (a retina screen alone is enough — it does
    // not take zoom), while export, which renders at exactly 1:1, looked correct.
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    if (!_cbA) _cbA = document.createElement('canvas');
    if (_cbA.width !== cw || _cbA.height !== ch) { _cbA.width = cw; _cbA.height = ch; }
    _cbA.__fmRS = ctx.canvas.__fmRS || 1;
    _cbA.__fmOX = ctx.canvas.__fmOX || 0; _cbA.__fmOY = ctx.canvas.__fmOY || 0;
    const a = _cbA.getContext('2d');
    a.setTransform(1, 0, 0, 1, 0, 0); a.clearRect(0, 0, cw, ch);
    a.globalAlpha = 1; a.globalCompositeOperation = 'source-over'; a.filter = 'none';
    let M = null; try { M = ctx.getTransform(); } catch (e) {}
    if (M) a.setTransform(M.a, M.b, M.c, M.d, M.e, M.f);   // same transform as the layer → footprint in screen space
    a.fillStyle = '#fff';
    if (layer.type === 'shape') {
      const sw = layer.shapeW || 400, sh = layer.shapeH || 300, ox = -sw * anchorX(tr), oy = -sh * anchorY(tr);
      const mode = FM.traceShapePath(a, layer, ox, oy, sw, sh, t);
      if (mode === 'stroke') { a.lineWidth = (layer.stroke && layer.stroke.width) || 8; a.strokeStyle = '#fff'; a.lineCap = 'round'; a.stroke(); }
      else a.fill();
    } else if (layer.type === 'text') {
      a.textAlign = layer.align || 'center'; a.textBaseline = 'middle';
      a.font = (layer.italic ? 'italic ' : '') + (layer.bold ? '700 ' : '') + (layer.fontSize || 96) + 'px ' + (layer.fontFamily || 'sans-serif');
      let textSrc = (layer.captions && layer.captions.length) ? (FM.activeCaption(layer, t) || '') : (layer.text || '');
      const lines = FM.textLines(a, layer, textSrc), lh = (layer.fontSize || 96) * (layer.lineHeight || 1.15), total = (lines.length - 1) * lh;
      lines.forEach((ln, i) => a.fillText(ln, 0, i * lh - total / 2));
    } else {
      // footprint = the VISIBLE frame (crop), not the full source — else Copy Background on a cropped
      // clip covers the whole frame instead of just the crop.
      const cr = FM.cropOf ? FM.cropOf(layer, t) : null, sz = FM.layerSize ? FM.layerSize(layer) : { w: W, h: H };
      const w = (cr && cr.w) || sz.w, h = (cr && cr.h) || sz.h;
      a.fillRect(-w * anchorX(tr), -h * anchorY(tr), w, h);
    }
    a.setTransform(1, 0, 0, 1, 0, 0);   // _bgSnap already IS this pixel grid — copy it 1:1, no remap
    a.globalCompositeOperation = 'source-in';   // keep the backdrop ONLY inside the footprint
    // Magnify Background scales that copy about the layer's OWN anchor, which in screen space is
    // exactly M.e/M.f: getTransform() has already folded in baseT's render scale (__fmRS) and
    // viewport crop (__fmOX/__fmOY), so no further correction belongs here.
    /* What keeps plain Copy Background byte-identical is copyBgZoom's `if (!mg) return 1` — a layer
     * with no enabled magnifybg reports exactly 1, so nothing about its copy changes. It is NOT the
     * `z !== 1` guard below: deleting that guard and sending every copybg layer through
     * magnifyPlate was measured to leave the rendered frame byte-for-byte identical anyway, because
     * _bgSnap is captured at the target's own size (`const _tw = target.canvas.width` in the
     * renderScene layer loop, so sw===cw and sh===ch), so at z === 1
     * the plate is one unscaled 1:1 drawImage and all eight edge/corner blits are skipped by their
     * own L>0 / R<cw / T>0 / B<ch guards.
     * The guard stays because it is a real FAST PATH, not because it is load-bearing for the pixels:
     * measured at the phone preview backing store (810x1440, __fmRS 0.75, software raster) it saves
     * ~2.0 ms/frame on one Copy Background layer (3.34 vs 5.30) and ~7.2 ms/frame on eight (28.2 vs
     * 35.4) — a whole canvas allocate + clear + full-frame blit per copybg layer per frame.
     * The `&& M` half is correctness, not speed: with no transform there is no anchor to scale
     * about, so fall back to the unscaled copy rather than guess an origin. */
    const z = copyBgZoom(layer, t);
    const snap = (z !== 1 && M) ? magnifyPlate(layer._bgSnap, cw, ch, z, M.e, M.f) : layer._bgSnap;
    try { a.drawImage(snap, 0, 0); } catch (e) {}
    a.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);   // plate and target share the grid; ctx keeps its alpha/blend/filter (= the layer's effects grade the copy)
    try { ctx.drawImage(_cbA, 0, 0); } catch (e) {}
    ctx.restore();
  }

  /* ---- Fill Behind ----------------------------------------------------------------------------
   * The blurred-backdrop fill from phone video apps. A layer that does not cover the canvas — a
   * portrait clip in a landscape comp, or anything scaled down — leaves empty frame around it; this
   * fills that space with a blown-up, blurred copy of the SAME layer and draws the sharp layer on
   * top of it.
   *
   * Wiring: a Copy Background sibling, dispatched straight out of drawLayer, never in POSTFX /
   * WARP_FX / PIXEL_FX / CANVAS_FX. Unlike Copy Background it needs no `_bgSnap` — its source is the
   * layer itself, not the scene below — so it is deliberately NOT in BG_SNAP_FX either and costs no
   * backdrop capture.
   *
   * Why it sits ABOVE the `pp.length → applyPostFx; return` gate in drawLayer: the fill has to be
   * shaped by the layer's FINISHED pixels, so everything inner (post-effects, masks, motion blur,
   * 3D tilt) must bake into the plate first. Sitting below that gate would also mean a layer with
   * any other effect on it never reached this code at all.
   */
  const _fbPool = []; let _fbDepth = 0, _fbAvg = null;
  /* Two probes, exposed the way FM._layerCTM is exposed for the motion-blur tests. _fbPlates counts
   * the ONLY expensive thing this effect does — the extra full render of the layer — so a test can
   * assert that a layer which already covers the canvas never pays it, which is a claim no pixel
   * comparison can make (the fill would be hidden behind the layer either way). */
  FM._fbPlates = 0;
  FM._fbLast = null;
  // The enabled Fill Behind instance on a layer, or null. Cheap enough to call per layer per frame.
  FM.fillBehindFx = function (layer) {
    const fx = layer && layer.effects;
    if (!fx) return null;
    for (let i = 0; i < fx.length; i++) if (fx[i].type === 'fillbehind' && fx[i].enabled !== false) return fx[i];
    return null;
  };
  /* Does this layer's rectangular footprint already reach every edge of the comp? Then there is no
   * space to fill and the effect must cost NOTHING VISIBLE — so we say so BEFORE building any plate
   * and let drawLayer fall through to its ordinary path, which is byte-identical by construction
   * rather than by a blit that happens to round the same way.
   * Deliberately conservative: media only (the one layer class whose footprint really is the
   * rectangle), and only when the matrix is axis-aligned, because a rotated rect that covers the
   * frame is a containment test this does not attempt. Saying "not covered" when it is covered
   * costs a plate; saying "covered" when it is not would leave a black margin, so the test only
   * ever errs the cheap way. */
  function fillBehindCovered(layer, t, scene, PW, PH) {
    if (layer.type !== 'video' && layer.type !== 'image') return false;
    const M = layerCTM(layer, t, scene);
    if (!M) return false;
    if (Math.abs(M.b) > 1e-6 || Math.abs(M.c) > 1e-6) return false;   // rotated / skewed
    const tr = layer.transform || {};
    const cr = FM.cropOf ? FM.cropOf(layer, t) : null, sz = FM.layerSize ? FM.layerSize(layer) : null;
    const w = (cr && cr.w) || (sz && sz.w) || 0, h = (cr && cr.h) || (sz && sz.h) || 0;
    if (!(w > 0 && h > 0)) return false;
    const x0 = -w * anchorX(tr), y0 = -h * anchorY(tr);
    const ax = M.a * x0 + M.e, bx = M.a * (x0 + w) + M.e;
    const ay = M.d * y0 + M.f, by = M.d * (y0 + h) + M.f;
    return Math.min(ax, bx) <= 0.01 && Math.min(ay, by) <= 0.01
      && Math.max(ax, bx) >= PW - 0.01 && Math.max(ay, by) >= PH - 0.01;
  }
  /* Paints ONE layer's Fill Behind backdrop onto ctx — the fill only, never the subject, which
   * draws for itself at its own z afterwards. Returns TRUE when a fill was painted; FALSE when
   * there is nothing to fill (the layer already reaches every edge, or it drew no pixels), which is
   * what keeps that case byte-identical: no plate is built and no blit happens. */
  function paintFillBehind(ctx, layer, t, scene, fx) {
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return false;
    const proj = (scene && scene.project) || { width: ctx.canvas.width, height: ctx.canvas.height };
    const PW = proj.width, PH = proj.height, ps = plateScale(ctx);   // see plateScale — 1 for export/1:1, smaller for a reduced preview
    if (fillBehindCovered(layer, t, scene, PW, PH)) return false;
    const p = fx.params || {};
    // Catalog defaults on absence, not evalProp(undefined)=0 — an instance saved before a key existed
    // would otherwise render with blur 0 (no effect at all) instead of the default look.
    const blur = Math.max(0, p.blur == null ? 60 : FM.evalProp(p.blur, t));
    const zoom = Math.max(1, p.zoom == null ? 1.15 : FM.evalProp(p.zoom, t));
    const dim = Math.max(0, Math.min(100, p.dim == null ? 22 : FM.evalProp(p.dim, t))) / 100;
    const W = Math.max(1, Math.round(PW * ps)), H = Math.max(1, Math.round(PH * ps));
    const d = _fbDepth++;
    try {
      if (!_fbPool[d]) _fbPool[d] = { A: document.createElement('canvas'), B: document.createElement('canvas'), C: document.createElement('canvas') };
      if (!_fbPool[d].C) _fbPool[d].C = document.createElement('canvas');
      const pA = _fbPool[d].A, pB = _fbPool[d].B, pC = _fbPool[d].C;
      if (pA.width !== W || pA.height !== H) { pA.width = W; pA.height = H; }   // resize only on change — see drawPixelEffect
      pA.__fmRS = ps; pA.__fmOX = 0; pA.__fmOY = 0;
      const actx = pA.getContext('2d');
      baseT(actx); actx.clearRect(0, 0, PW, PH);
      actx.globalAlpha = 1; actx.globalCompositeOperation = 'source-over'; actx.filter = 'none';
      // THIS fx removed from the copy: that is what stops the nested render re-entering here, and it
      // lets the rest of the stack (post-effects, motion blur, masks, tilt) bake into the plate.
      const tmp = Object.assign({}, layer, { blendMode: 'normal', effects: (layer.effects || []).filter(e => e !== fx), behaviors: sansOpacityBehaviors(layer), transform: Object.assign({}, layer.transform, { opacity: 1 }) });
      drawLayer(actx, tmp, t, scene);
      FM._fbPlates++;   // the whole cost of this effect is here; the tests assert the cheap path never reaches it
      const core = { ok: false, x: 0, y: 0, w: 0, h: 0 };
      let bb = null; try { bb = alphaBBoxFast(pA, W, H, core); } catch (e) { bb = null; core.ok = false; }   // tainted-canvas guard
      if (!bb || bb.w < 2 || bb.h < 2) return false;                                  // nothing drew
      /* (The "reaches every edge" test used to sit HERE, on `bb` — see the block below, where it now
       * runs on the inset rect instead. It was reading LOOSE bounds as if they were exact.) */
      /* alphaBBoxFast deliberately reports LOOSE bounds — it scans a 1/4-scale copy and then pads a
       * whole scan cell outward on every side, so the rect it returns carries 4-8 transparent device
       * pixels of border. Multiplied by the cover scale below that border becomes 20-30px of
       * transparency INSIDE the drawn rect, which is what ate the whole overscan on the first
       * measurement: the fill's alpha at the frame edge came out 137/255 on the left and 74/255 on
       * the right instead of 255. Strip the slack back off before scaling — its own contract bounds
       * it at 2 scan cells (4..8 device px) per side, so 8 is the inset that always clears it.
       * Insetting is the safe direction: at worst it crops 4 device pixels off a source about to be
       * scaled up several times and blurred, which nothing can see; leaving them in puts a
       * transparent border inside the fill, which shows up as a dark vignette on the comp edge.
       * Guarded so a subject only a few pixels wide is never inset to nothing. */
      const SLACK = 8;
      let sx = bb.x, sy = bb.y, sw = bb.w, sh = bb.h;
      if (sw > 4 * SLACK) { sx += SLACK; sw -= 2 * SLACK; }
      if (sh > 4 * SLACK) { sy += SLACK; sh -= 2 * SLACK; }
      /* "DOES THIS LAYER ALREADY REACH EVERY EDGE?" — and bb ALONE CANNOT ANSWER IT (queue 107).
       * Ezra: "The blur on fill behind still does not work, it just zooms in."
       * This test used to run on bb, which alphaBBoxFast pads OUTWARD by up to a whole scan cell per
       * side. A layer leaving a small real margin therefore reported a box touching all four edges,
       * the effect declared the frame covered, and it returned without drawing any fill — after paying
       * for the plate. Scale-dependent by construction: the margin is in DEVICE pixels, so it shrinks
       * with the preview quality tier until the padding swallows it. Measured at 640x360 with a
       * landscape subject at 92% of frame width — at 1:1 the fill draws; at 0.28 preview scale blur 0
       * and blur 60 render BYTE-IDENTICALLY, because neither draws anything at all. Both existing
       * tests for this blur render at 1:1, which is why they never saw it.
       * The OPAQUE CORE is the exact measurement bb is not, so it decides whenever it exists, to 1px.
       * When there is no core — a half-transparent layer, which genuinely can cover the frame while
       * being see-through — fall back to the loose box, which is the behaviour that case always had. */
      const looseCovers = bb.x <= 0 && bb.y <= 0 && bb.x + bb.w >= W && bb.y + bb.h >= H;
      if (looseCovers) {
        if (!core.ok) return false;                                     // nothing exact to check with
        if (core.x <= 1 && core.y <= 1 && core.x + core.w >= W - 1 && core.y + core.h >= H - 1) return false;
      }
      /* …and when the scan found a genuinely OPAQUE core, use that instead: it is exact where the
       * inset above is a guess. Measured on the 100x180 test layer (true content 110..210): the loose
       * box is 100..224, minus SLACK it is 108..216 — still 2 transparent px on the left and 6 on the
       * right, which the cover scale below multiplies into a 6px / 18px band of nothing at the frame
       * edge. The opaque box is 112..208: inside the content by ≤4px (one scan cell) on every side and
       * opaque by construction, so cover-scaling it puts real, solid pixels on all four frame edges.
       * Two guards keep it from ever making the framing worse than the inset rect:
       *   • at least 8 device px each way, so a tiny subject never scales absurdly;
       *   • at least half the inset rect each way — a layer that is soft EVERYWHERE (a radial fade,
       *     fine text) has no core worth covering the frame with, and there is nothing any source rect
       *     could do about its edges, so it keeps today's behaviour and leans on the colour floor. */
      let solidSrc = false;
      if (core.ok && core.w >= 8 && core.h >= 8 && core.w * 2 >= sw && core.h * 2 >= sh) {
        sx = core.x; sy = core.y; sw = core.w; sh = core.h; solidSrc = true;
      }
      /* The fill, built at 1/k resolution. A full-frame blur is the whole cost of this effect, and
       * the output is a heavy blur either way, so dropping the working surface to a quarter on each
       * axis is invisible and ~16x cheaper. k is chosen off the PROJECT-space blur, never off the
       * device-space one, so the preview and the export pick the same k. */
      const blurDev = blur * ps;   // a blur radius is a LENGTH: device pixels, like every filter in this file
      const k = blur >= 12 ? 4 : (blur >= 6 ? 2 : 1);
      const fw = W / k, fh = H / k;   // the frame in working units — EXACT, deliberately not rounded (see the composite at the end)
      const CW = Math.max(1, Math.ceil(fw)), CH = Math.max(1, Math.ceil(fh));
      if (pB.width !== CW || pB.height !== CH) { pB.width = CW; pB.height = CH; }
      const bctx = pB.getContext('2d');
      bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, CW, CH);   // device pixels throughout — pB is deliberately an identity surface
      bctx.globalAlpha = 1; bctx.globalCompositeOperation = 'source-over';
      const doBlur = blurDev > 0.3;
      /* COVER THE FRAME, and nothing more: scale the layer's own bounds up until they contain the
       * frame, preserving aspect and letting the long axis overflow. Zoom is the ONLY other term.
       *
       * v5.88 shipped this as `max((W + 2m) / sw, (H + 2m) / sh) * zoom` with `m = blurDev * 3`, which
       * is Ezra's bug — "the blur slider on fill behind doesn't blur it just zooms." Blur and Zoom
       * were wired to the same number: at zoom 1 in a 320x240 comp the cover scale ran 2.96 at blur 0,
       * 4.35 at 25, 8.52 at 100 and 14.07 at 200, i.e. the Blur slider alone zoomed the fill 4.75x.
       * (It also made the scale depend on ps, so a 0.5x preview and the export disagreed by 3.9%.)
       *
       * The margin the old term paid for is REAL — a blur samples transparency from outside the drawn
       * rect, so with none of it the comp's own edges fade out and the fill reads as a vignette. But
       * it must be paid for with SURFACE, not with scale: MK below extends the working plate past the
       * frame on every side and the outermost pixels are clamped outward into it, so the blur has
       * opaque neighbours to sample instead of empty space. `blur(N)` is a Gaussian of standard
       * deviation N, so 3N is the point past which it has nothing left to contribute. */
      const s = Math.max(W / sw, H / sh) * zoom;
      const dw = sw * s, dh = sh * s;
      const MK = doBlur ? Math.ceil(blurDev * 3 / k) : 0;   // the blur's reach past the frame edge, in working units
      const ox = MK + (W - dw) / 2 / k, oy = MK + (H - dh) / 2 / k;   // the copy's origin on the extended plate
      FM._fbLast = { W: W, H: H, ps: ps, bb: bb, core: { ok: core.ok, x: core.x, y: core.y, w: core.w, h: core.h }, solidSrc: solidSrc, src: { x: sx, y: sy, w: sw, h: sh }, k: k, blurDev: blurDev, mk: MK, m: MK * k, s: s, dw: dw, dh: dh };   // exposed for the tests, like FM._layerCTM
      if (MK > 0) {
        /* EDGE-CLAMP INTO THE MARGIN. Build the copy on a plate that is MK bigger than the frame on
         * every side, then extend its outermost row and column outward to fill that margin, and blur
         * THAT. Clamp rather than mirror because it is continuous by construction — the extension
         * repeats the boundary value exactly, so the gradient across the join is zero and there is no
         * seam a mirror's reflected detail could give away.
         * Horizontal strips first over the copy's own rows, then vertical strips over the FULL width,
         * which is what carries the already-extended rows into the four corners. */
        const EW = CW + 2 * MK, EH = CH + 2 * MK;
        if (pC.width !== EW || pC.height !== EH) { pC.width = EW; pC.height = EH; }
        const cctx = pC.getContext('2d');
        cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.clearRect(0, 0, EW, EH);
        cctx.globalAlpha = 1; cctx.globalCompositeOperation = 'source-over'; cctx.filter = 'none';
        cctx.imageSmoothingEnabled = true;
        try { cctx.drawImage(pA, sx, sy, sw, sh, ox, oy, dw / k, dh / k); } catch (e) {}
        // ceil/floor, not round: these are the first and last WHOLE pixels the copy covers, so the
        // partly-covered pixel at each end (fractional origin ⇒ a half-alpha edge row) is overwritten
        // by the clamp rather than being clamped FROM. Correct by construction rather than by
        // measurement — swapping both for Math.round leaves every test in this file green, because at
        // the positions they exercise the copy lands on whole pixels and a 1px difference is inside a
        // blur anyway. It matters when it does not.
        const L = Math.max(0, Math.min(EW, Math.ceil(ox))), R = Math.max(0, Math.min(EW, Math.floor(ox + dw / k)));
        const T = Math.max(0, Math.min(EH, Math.ceil(oy))), B = Math.max(0, Math.min(EH, Math.floor(oy + dh / k)));
        if (R - L >= 1 && B - T >= 1) {
          // Smoothing off so a 1px strip stretched across the margin REPEATS rather than being
          // interpolated. Belt-and-braces, measured as such: Chrome clamps a 1px-wide source to its
          // edge anyway, and turning smoothing back on leaves every test in this file green. It stays
          // because "repeat this column" is what the code means and no engine is obliged to agree.
          cctx.imageSmoothingEnabled = false;
          if (L > 0) cctx.drawImage(pC, L, T, 1, B - T, 0, T, L, B - T);
          if (R < EW) cctx.drawImage(pC, R - 1, T, 1, B - T, R, T, EW - R, B - T);
          if (T > 0) cctx.drawImage(pC, 0, T, EW, 1, 0, 0, EW, T);
          if (B < EH) cctx.drawImage(pC, 0, B - 1, EW, 1, 0, B, EW, EH - B);
          cctx.imageSmoothingEnabled = true;
        }
        // …and blur the extended plate down onto the frame-sized one. The offset is a whole number of
        // working pixels, so this is a straight 1:1 translate — no second resample.
        bctx.filter = 'blur(' + (blurDev / k).toFixed(3) + 'px)';
        try { bctx.drawImage(pC, -MK, -MK); } catch (e) {}
      } else {
        bctx.filter = doBlur ? 'blur(' + (blurDev / k).toFixed(3) + 'px)' : 'none';
        try { bctx.drawImage(pA, sx, sy, sw, sh, ox, oy, dw / k, dh / k); } catch (e) {}
      }
      /* FLOOR THE FILL IN THE LAYER'S OWN AVERAGE COLOUR. Cover scaling a RECTANGLE guarantees the
       * frame is covered; cover scaling an alpha BOUNDING BOX does not, because a layer that is not
       * a rectangle leaves transparent corners inside that box and the scale carries them along in
       * proportion — no amount of extra zoom ever pushes them out. Measured before this: a clip
       * rotated 24° rendered rgb(0,0,0) in the frame corner, i.e. nothing, and so did a 6x6 layer
       * (too small for the slack inset above to apply). One 1x1 downscale is the cheapest average
       * there is, and on the ordinary case — an upright rectangular clip, where the copy already
       * reaches every corner — it is completely hidden, so it costs one tiny blit and changes no
       * pixel. Drawn BEFORE the dim so the floor is dimmed with everything else. */
      try {
        // 8x8 and averaged HERE, not a 1x1 downscale: a straight shrink to one pixel goes through
        // whatever cheap filter the browser feels like, and on a mostly-transparent subject it came
        // back as rgb(8,8,8) for white text — the un-premultiply falls apart at low coverage. Sixty-
        // four samples weighted by their own alpha is still nothing to compute and is the actual
        // mean colour of the visible pixels.
        if (!_fbAvg) { _fbAvg = document.createElement('canvas'); _fbAvg.width = _fbAvg.height = 8; }
        const av = _fbAvg.getContext('2d', { willReadFrequently: true });
        av.setTransform(1, 0, 0, 1, 0, 0); av.clearRect(0, 0, 8, 8); av.filter = 'none';
        av.drawImage(pA, sx, sy, sw, sh, 0, 0, 8, 8);
        const ad = av.getImageData(0, 0, 8, 8).data;
        let ar = 0, ag = 0, ab = 0, aa = 0;
        for (let i = 0; i < ad.length; i += 4) { const w2 = ad[i + 3] / 255; ar += ad[i] * w2; ag += ad[i + 1] * w2; ab += ad[i + 2] * w2; aa += w2; }
        if (aa > 0.02) {
          bctx.filter = 'none';
          bctx.globalCompositeOperation = 'destination-over';
          bctx.fillStyle = 'rgb(' + Math.round(ar / aa) + ',' + Math.round(ag / aa) + ',' + Math.round(ab / aa) + ')';
          bctx.fillRect(0, 0, CW, CH);
          bctx.globalCompositeOperation = 'source-over';
        }
      } catch (e) {}   // tainted canvas: no floor, same as before
      if (dim > 0) {
        bctx.filter = 'none';
        bctx.globalCompositeOperation = 'source-atop';   // darken the FILL, never the empty frame around it
        bctx.fillStyle = 'rgba(0,0,0,' + dim.toFixed(3) + ')';
        bctx.fillRect(0, 0, CW, CH);
      }
      /* THE FILL IS A BACKDROP — it is the only thing this function paints, and the subject is NOT
       * in it. Until the fix below the two were merged here (destination-over put the fill under the sharp
       * layer inside pA) and the single opaque frame-sized plate was blitted over the composite. In
       * a one-layer comp that is right, and it is how the effect was written and tested. In a comp
       * with anything underneath, that blit ERASED IT: cover-scaling the layer's own alpha bbox to
       * contain the frame, plus the opaque colour floor below, makes pA opaque edge to edge, so a
       * 40x40 speck carrying Fill Behind wiped every layer below it. Measured on a two-shape scene:
       * 0 of 159,600 probe pixels of the lower layer survived, and 49,600 of 49,600 background
       * pixels were repainted.
       * The registry's own words are the contract — "fills the EMPTY frame around the layer" — and
       * empty means empty, not "everything that is not this layer". So the fill goes down as a
       * backdrop, in fillBehindPass, BEFORE any layer in the stack draws; the layers below then
       * paint over it and the subject draws at its own z through the ordinary path. Nothing is
       * clipped, tested per pixel or special-cased: it is ordering alone, which is also why it holds
       * for stacked effects (every other effect bakes into pA before this line, exactly as before).
       * pA's pixels are all spent by now — the bbox scan, the blur source and the average colour
       * have each been read out of it — so it is reused as the fill's frame-sized plate rather than
       * allocating a fourth. 'copy' replaces the layer render with the fill, which keeps the fill's
       * journey to the target byte-for-byte what it always was: pB → a W x H plate → the target. */
      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.globalAlpha = 1; actx.filter = 'none';
      actx.globalCompositeOperation = 'copy';
      /* Source rect fw x fh, not the whole CW x CH plate: CW is ceil(W/k), so when the frame is not a
       * multiple of k the plate carries a sliver of extra column and stretching the WHOLE plate onto
       * W shrinks the fill by (k*CW - W) / (k*CW). That is small — 0.17% on a 1170px iPhone frame —
       * but k is chosen BY THE BLUR (4 / 2 / 1), so it is a second, quieter way for the Blur slider to
       * change the scale. Taking the exact frame rect out of the plate makes the mapping k-independent.
       * When W is a multiple of k (or k is 1) fw === CW and this is the old blit exactly. */
      try { actx.drawImage(pB, 0, 0, fw, fh, 0, 0, W, H); } catch (e) {}
      actx.globalCompositeOperation = 'source-over';
      ctx.save();
      baseT(ctx);
      ctx.globalAlpha = opacity;                                            // the fill is part of the layer: it carries the layer's own opacity and blend
      ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
      ctx.filter = 'none';
      try { ctx.drawImage(pA, 0, 0, PW, PH); } catch (e) {}                 // plate → project units; identical to drawImage(pA,0,0) at scale 1
      ctx.restore();
      return true;
    } finally { _fbDepth--; }
  }
  /* THE BACKDROP PASS. EVERY Fill Behind in the frame is laid down here, on the background, before
   * a single layer draws — in the same bottom-to-top order the layer loop uses, so fills stack
   * against each other the way their layers do and no fill can ever cover a layer above it.
   *
   * `pick` is the caller's own visibility filter: it returns the layer whose pixels the fill is
   * built from (or an array of them, or null to skip), so the pass never has to re-derive which
   * layers are really about to draw. Solo, isolate and visibility all live in there.
   *
   * ONE PASS, ON THE FRAME — a group is not a second frame. A member's fill used to be painted onto
   * its group's flattening plate instead, on the theory that it fills "the space inside the unit".
   * It does not: the fill is frame-sized and opaque, so it made the whole flattened unit opaque edge
   * to edge and the unit's own blit then erased everything below the GROUP. That is the original bug
   * one level in, and the suite catches it ("a Fill Behind inside a group stays inside that group").
   * A member's fill therefore goes down on the frame's backdrop like everyone else's. The cost is
   * that it is no longer masked/graded/blended with its group — it is a backdrop, not a member —
   * and the gain is that it cannot erase anything.
   *
   * This is the ONLY place Fill Behind is dispatched from. drawLayer used to do it too and no longer
   * does: it is re-entered for every member while a group is flattened, and a fill painted there
   * lands on the group's plate, which is the same bug one level in. */
  function fillBehindPass(target, scene, t, pick) {
    const layers = scene.layers;
    for (let i = layers.length - 1; i >= 0; i--) {
      const got = pick(layers[i]);
      if (!got) continue;
      const list = Array.isArray(got) ? got : [got];
      for (let j = 0; j < list.length; j++) {
        const src = list[j];
        const fx = src && FM.fillBehindFx(src);
        if (fx) paintFillBehind(target, src, t, scene, fx);
      }
    }
  }

  // ---- render scale (preview sharpness) ------------------------------------------------------
  // The preview canvas can carry MORE pixels than the project when zoomed in: at 4x zoom a 1080px
  // comp is stretched across ~4600 device pixels, and a CSS-scaled bitmap turns every vector edge
  // into a 4px smear. Sizing the backing store up and rendering through a matching base transform
  // re-rasterises shapes, text and drawings at the real display resolution instead.
  //
  // The scale lives ON the canvas (__fmRS) rather than in a module variable, which is what makes
  // this safe: comp-space scratch canvases are never stamped, so they resolve to 1 and every
  // existing plate/effect path behaves exactly as it always did. Export and thumbnails render into
  // unstamped canvases too, so they are untouched by construction.
  // The canvas may also be showing only PART of the comp (viewport crop at high zoom), so the base
  // transform carries the crop origin as well as the scale. Unstamped canvases give 1 and 0,0.
  function baseT(c) {
    const cv = c.canvas, s = cv.__fmRS || 1;
    c.setTransform(s, 0, 0, s, -(cv.__fmOX || 0) * s, -(cv.__fmOY || 0) * s);
  }
  // Overlays drawn AFTER renderScene (guides, onion skin) need the same mapping — renderScene puts the
  // transform back when it's done, so anything painted afterwards in project coordinates lands on the
  // raw backing store instead. On a 1:1 canvas that's the same thing; zoomed in (supersampled and
  // cropped) it isn't, and the guides drew a third of the way across the PIXELS rather than the comp.
  FM.applyPreviewTransform = baseT;

  // A layer using a blend mode Canvas can't express: rasterise it once with a neutral blend, then
  // hand the plate and the backdrop to the per-pixel blender. Only the plate's alpha bounds make
  // the getImageData round trip — a small clip on a 1080×1920 comp reads a few percent of the
  // frame instead of all of it, which is the difference between usable and not.
  let _manualCv = null;
  function drawManualBlendLayer(ctx, layer, t, scene) {
    const P = scene.project;
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    if (!_manualCv) _manualCv = document.createElement('canvas');
    // The plate must match the TARGET's pixel grid, not the project's — the preview canvas is
    // supersampled when zoomed, and a project-sized plate would blend the wrong region against it.
    // Carrying the same __fmRS also means the layer rasterises sharp before it's blended.
    if (_manualCv.width !== cw || _manualCv.height !== ch) { _manualCv.width = cw; _manualCv.height = ch; }
    _manualCv.__fmRS = ctx.canvas.__fmRS || 1;
    _manualCv.__fmOX = ctx.canvas.__fmOX || 0; _manualCv.__fmOY = ctx.canvas.__fmOY || 0;
    const mc = _manualCv.getContext('2d', { willReadFrequently: true });
    mc.setTransform(1, 0, 0, 1, 0, 0); mc.clearRect(0, 0, cw, ch);
    baseT(mc);
    mc.globalAlpha = 1; mc.globalCompositeOperation = 'source-over'; mc.filter = 'none';
    const saved = layer.blendMode; layer.blendMode = 'normal';
    try { drawLayer(mc, layer, t, scene); } finally { layer.blendMode = saved; }   // opacity bakes into the plate's alpha here, which is exactly what the blender expects

    const bb = alphaBBoxFast(_manualCv, cw, ch);   // device pixels, same grid as the target
    if (!bb || bb.w <= 0 || bb.h <= 0) return;   // nothing drew — the backdrop stands
    const x = Math.max(0, bb.x), y = Math.max(0, bb.y);
    const w = Math.min(bb.w, cw - x), h = Math.min(bb.h, ch - y);
    if (w <= 0 || h <= 0) return;

    let bd, sd;
    try { bd = ctx.getImageData(x, y, w, h); sd = mc.getImageData(x, y, w, h); }
    catch (e) {   // tainted canvas (cross-origin media): fall back to a plain composite rather than dropping the layer
      ctx.save(); baseT(ctx); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
      ctx.drawImage(_manualCv, 0, 0); ctx.restore(); return;
    }
    FM.BLEND_MANUAL[layer.blendMode](bd.data, sd.data, w, h);
    // putImageData ignores transform, clip, globalAlpha and composite op — the blend already did
    // all of that, so this is a straight write of the finished pixels.
    ctx.putImageData(bd, x, y);
  }

  function drawLayer(ctx, layer, t, scene) {
    /* PER-CUE EFFECTS (queue 151). Ezra: "when editing a caption layer you should be able to chose
     * somehow between adding effects to each section or adding effects that effect the whole layer."
     *
     * The whole feature is this substitution. layer.effects is read in ~170 places across the
     * compositor, inspector and thumbnail generator, and none of them change: the cue's stack is
     * concatenated onto the track's ONCE, here, and everything downstream receives an ordinary layer
     * with an ordinary flat effects array and cannot tell the difference. It is the same shallow-clone
     * trick this file already uses to render a layer without one of its effects (see the isolate paths).
     *
     * `_cueFx` is not decoration. drawLayer is RE-ENTERED constantly — masks, motion blur, blend modes
     * and effect isolation all rebuild the layer with Object.assign and call back in — so without a
     * marker the cue's effects would be concatenated again at every level and a cue with one blur would
     * render with four. Object.assign copies the flag onto every one of those clones, which is exactly
     * the propagation this needs.
     *
     * Track effects come FIRST so a cue's effect stacks on top of the look the whole track already has,
     * which is the order the two controls imply. */
    /* …and the same clone carries a PREVIEWED stack (queue 277), which is why this condition is no
       longer just about captions: effectiveFx now answers for both, and a layer being previewed has no
       captions in the ordinary case, so gating on captions alone meant the preview never reached the
       frame. `_cueFx` still guards the recursion for both. */
    const _pvOn = (function () {
      const pv = FM._fxPreview;
      return !!(pv && layer && pv.id === layer.id && pv.list && pv.list.length);
    })();
    /* …AND A MEDIA LAYER WHOSE OUTLINE IS ON (queue 386 clause 1, fixed 22 Aug). `effectiveFx` has
       translated that toggle into the alpha `stroke` effect since v10.64 — but this gate is the ONLY
       render-path caller of it, and it only opened for a caption track or a live effect preview. An
       ordinary video or image has neither, so the merged list was computed nowhere and `drawLayer` built
       its post-fx list from the raw `layer.effects` at :10840, which never contains the outline. The
       toggle, the colour, the size and the position all appeared in the Outline & Shadows card and drew
       NOTHING. Measured: a red image with a 6px green outline rendered 3600 red pixels and **0 green**.
       Added to the CONDITION rather than by calling effectiveFx unconditionally, because this runs for
       every layer on every frame and three property reads is the honest cost of the fix; effectiveFx
       itself is only entered when it has something to add.
       The `_cueFx` guard is untouched: drawLayer re-enters for masks, motion blur, blend modes and
       effect isolation, Object.assign carries the flag onto every clone, so the stroke cannot be
       concatenated twice. */
    const _mediaOutline = !!(layer && (layer.type === 'video' || layer.type === 'image')
                             && layer.stroke && layer.stroke.enabled);
    if (layer && ((layer.captions && layer.captions.length) || _pvOn || _mediaOutline) && !layer._cueFx) {
      const eff = effectiveFx(layer, t);
      layer = (eff !== layer.effects)
        ? Object.assign({}, layer, { effects: eff, _cueFx: 1 })
        : Object.assign({}, layer, { _cueFx: 1 });
    }
    // Null objects are invisible transform controllers — never rasterized. They still drive
    // parented children at any time because applyParentChain reads a parent's transform directly.
    if (layer.type === 'null') return;
    if (layer.type === 'group') return;        // invisible transform parent for its members ([another app] grouping)
    if (layer.type === 'adjustment') return;   // handled by renderScene (grades layers below)
    if (layer.type === 'camera') return;       // handled by renderScene (drives the composite)
    if (!FM.isLayerVisibleAt(layer, t)) return;
    // 3D tilt (rotationX / rotationY) is the OUTERMOST geometric transform: build the flat plate through
    // the normal path (effects/masks/motion-blur/blend all bake in), then lean it in 3D. Gated on a live
    // tilt, so an untilted layer falls straight through below — diff-free. Needs a scene for proj dims.
    // Blend modes Canvas has NO globalCompositeOperation for (Vivid Light, Pin Light, Subtract, …)
    // are computed per pixel — same shape as the mask interception above: render the layer as ONE
    // plate with a neutral blend, then combine it with the backdrop by hand. Everything Canvas can
    // do natively never reaches here (that path is GPU and far cheaper); see js/blend-modes.js.
    if (scene && FM.BLEND_MANUAL && FM.BLEND_MANUAL[layer.blendMode] && (!_manualCv || ctx.canvas !== _manualCv)) {
      drawManualBlendLayer(ctx, layer, t, scene);
      return;
    }
    // NOTE: this sits ABOVE the 3D-tilt branch deliberately. draw3DTiltLayer composites its plate
    // with BLEND[layer.blendMode], which has no key for a manual mode — so tilting a Vivid Light
    // layer by one degree used to drop it back to Normal with no warning. Re-entering with
    // blendMode:'normal' bakes the tilt into the plate first, then we blend the tilted result.

    /* FILL BEHIND is NOT dispatched here. It used to be — this is where drawFillBehind drew the
     * fill and the sharp layer as ONE opaque frame-sized plate and returned, and that plate is what
     * erased every layer below (see paintFillBehind). It now goes down once per frame, on the
     * background, from fillBehindPass in renderScene.
     * There is deliberately no fallback dispatch left in drawLayer. Every rasterising path in the
     * app — preview, export, thumbnails, poster frames, the AI's frame grabs — goes through
     * FM.renderScene, so the pass covers all of them; and a second dispatch point here is actively
     * harmful, because drawLayer is re-entered for every member while a group is being flattened and
     * a fill painted onto that plate makes the whole unit opaque edge to edge (the same bug, one
     * level in — the suite pins it: "a Fill Behind inside a group stays inside that group").
     * A NEW caller that rasterises a layer with no composite around it therefore gets no fill, and
     * should call fillBehindPass first rather than reviving a dispatch here.
     * Fill Behind must still NEVER be listed in POSTFX/WARP_FX: applyPostFx has no kernel for it,
     * falls through every branch and returns, and the layer then draws zero pixels — see the
     * registry note on Magnify Background. */

    if (scene && tilt3D(layer, t)) { draw3DTiltLayer(ctx, layer, t, scene); return; }
    // MASK blend modes composite the layer as ONE plate (destination-in/out) — multi-pass draws
    // (fill+stroke, caption pill, keyed video) would otherwise each re-clip the canvas below.
    const _bop = BLEND[layer.blendMode];
    if ((_bop === 'destination-in' || _bop === 'destination-out') && scene && (!_blendMaskCv || ctx.canvas !== _blendMaskCv)) {
      const P = scene.project;
      if (!_blendMaskCv) _blendMaskCv = document.createElement('canvas');
      // Target's pixel grid, not the project's — see buildGroupUnit for the measurement behind this.
      const _bps = plateScale(ctx);
      const _bw = Math.max(1, Math.round(P.width * _bps)), _bh = Math.max(1, Math.round(P.height * _bps));
      if (_blendMaskCv.width !== _bw || _blendMaskCv.height !== _bh) { _blendMaskCv.width = _bw; _blendMaskCv.height = _bh; }
      _blendMaskCv.__fmRS = _bps; _blendMaskCv.__fmOX = 0; _blendMaskCv.__fmOY = 0;
      const mc = _blendMaskCv.getContext('2d');
      baseT(mc); mc.clearRect(0, 0, P.width, P.height);
      mc.globalAlpha = 1; mc.globalCompositeOperation = 'source-over'; mc.filter = 'none';
      const saved = layer.blendMode; layer.blendMode = 'normal';
      try { drawLayer(mc, layer, t, scene); } finally { layer.blendMode = saved; }
      ctx.save();
      ctx.globalCompositeOperation = _bop; ctx.globalAlpha = 1; ctx.filter = 'none';
      ctx.drawImage(_blendMaskCv, 0, 0, P.width, P.height);
      ctx.restore();
      return;
    }
    // Pen masks (layer.masks) wrap the layer's whole rasterized plate — outermost of the per-layer
    // passes (effects / motion blur / legacy mask all bake into the plate first). Checked here so a
    // layer WITH pen masks routes through the offscreen path; a layer WITHOUT is untouched below.
    if (scene && hasPenMask(layer)) { drawPenMaskLayer(ctx, layer, t, scene); return; }
    // Per-pixel post-process effects compose in ARRAY ORDER: the last one in the stack is the
    // outermost pass, rendered over a clean copy of the layer with that effect removed (recursing
    // inward through the rest). So effect[0] is applied first (innermost), effect[n] last (outermost).
    if (scene && layer.effects) {
      // vignette routes through the pixel path ONLY for non-media layers — media draws it inline over
      // the clip's own bounds (media branch), and that behaviour must not change. Text/shape/path/group
      // layers used to silently ignore the effect entirely.
      const vigOk = layer.type !== 'video' && layer.type !== 'image';
      // A GROUP reaches the effect stack already flattened, with its own transform baked into the
      // pixels — so there is nothing left for the content blur to neutralise, and it would smear the
      // group when you DRAG it, the exact opposite of what it promises. The browser no longer offers
      // it there; this drops it from any project that already had one, rather than rendering the
      // reverse of the effect's own name.
      const pp0 = layer.effects.filter(e => (POSTFX[e.type] || (vigOk && e.type === 'vignette')) && e.enabled !== false
        && !(e.type === 'motionflow' && layer.type === '_flat'));
      /* SQUISH COMPOSITES INNERMOST, wherever it sits in the stack.
       * Every other effect renders its clean copy of the layer into a COMP-SIZED plate, so anything
       * that runs before Squish has already thrown away the one thing Squish exists to use: the part
       * of the layer hanging outside the frame. Its alpha bbox then stops exactly ON the wall, no
       * penetration is measured, and it early-outs. Measured on a 480x480 comp, a 150px ball half off
       * the right edge — `[effect, squish]` against that effect ALONE:
       *     pixelate 0   bulge 0   tint 0   tiles 0   dropshadow 0   glitch 0   wave 0  bytes differ
       * Byte-identical: adding Squish to a layer that already had ANY effect did nothing whatsoever,
       * silently, because fx-browser pushes the newcomer onto the END of the array. (The other order,
       * `[squish, effect]`, always worked — 21,888 bytes for pixelate, 39,707 for bulge.)
       * So the rule is a RENDER-ORDER one, not a stack-order one: no add, drag-reorder, undo, project
       * import or AI-authored node can put an effect underneath Squish, because there is no "under
       * Squish" any more. Pinning it in the DATA instead would have to be re-enforced at every one of
       * those sites, and each one is a chance to lose the effect again in silence.
       * The stack still reads top-down as before; only Squish is special-cased, the same way the
       * dispatcher below already special-cases motionflow, and the way pen masks / 3D tilt / manual
       * blends are pinned outside the effect array entirely. */
      /* SQUISH COMPOSITES OUTERMOST NOW (queue 323). The note above is kept because its reasoning was
         correct for the code as it stood, and the reason it no longer applies is worth being explicit
         about: it was pinned INNERMOST because every other effect rendered its copy of the layer into
         a COMP-SIZED plate, so running one before Squish threw away the off-frame overhang that Squish
         exists to squash back in. Those plates inherit the TARGET's extent now — see nestedPlate — so
         an effect running inside Squish's padded plate stays inside it and clips nothing.
         With that fixed, innermost is the wrong end, and it is exactly what Ezra reported: *"if a shake
         makes it move the squish doesn't do anything"*. Innermost, Squish measures the layer BEFORE the
         shake has moved it — sitting mid-frame, no penetration, so it correctly does nothing — and the
         shake then pushes it over a wall nobody is enforcing. Outermost, its padded plate is rendered
         with every other effect applied, so what it measures is where the layer actually ENDS UP.
         Still a render-order rule and not a stack-order one, for the same reason as before: no add,
         reorder, undo or import can put an effect on the wrong side of it, because there is no wrong
         side to be on. */
      const pp = (pp0.length > 1 && pp0.some(e => e.type === 'squish'))
        ? pp0.filter(e => e.type !== 'squish').concat(pp0.filter(e => e.type === 'squish'))
        : pp0;
      const outer = pp[pp.length - 1];
      /* MOTION BLUR (OBJECT) DISPATCHES OUTERMOST NOW (queue 382), not at the base of the recursion.
       * Ezra: "Motion blur should work when other effects make a layer move, currently it doesn't, like
       * shake effects."
       * Shake, Wiggle, Swing, Spin, Pulse, Drift and Orbit are POSTFX entries (see the table ~line
       * 2224). `applyPostFx` peels them off one at a time and recurses, and the blur used to dispatch at
       * the BASE of that recursion — so by the time it ran, `layer.effects` was down to `["objectblur"]`
       * and the mover was GONE. Measured with the dispatch instrumented: reached once, effects
       * `["objectblur"]`, on a layer carrying `[shake, objectblur]`.
       * So the blur was never "failing to see motion baked into its plate" — the motion was not in the
       * plate at all. The order was shake-WRAPS-blur: the blur smeared a perfectly still layer and the
       * shake then displaced the already-blurred result, which is exactly why it looked sharp.
       * THIS IS THE SQUISH FIX, AGAIN, FOR THE SAME REASON. Squish was pinned innermost and Ezra
       * reported the same symptom in the same words — "if a shake makes it move the squish doesn't do
       * anything" — because innermost it measured the layer BEFORE the shake moved it. Outermost, it
       * sees where the layer actually ends up. A wrap-the-whole-layer effect belongs outside the things
       * that move the layer, and motion blur is the other one of those.
       * Cost of the move, stated plainly: a blurred layer that also carries pixel effects now has those
       * effects INSIDE the smear rather than painted over it. That is the more correct picture and it
       * does change existing projects — the same trade Squish made. */
      const _ob = (layer.effects || []).filter(e => e && e.type === 'objectblur' && e.enabled !== false)[0];
      if (scene && _ob && layer.type !== '_flat') { if (drawMotionBlur(ctx, layer, t, scene, _ob.params || {})) return; }
      // Motion Blur (Content): blur ONLY what moves INSIDE the layer, never the layer's own transform.
      // Render the content at a neutral transform, blur it there, then composite with the REAL
      // transform — so panning/zooming/rotating the clip to reframe it never smears the picture.
      if (outer && outer.type === 'motionflow' && layer.type !== '_flat') { drawContentMotionBlur(ctx, layer, t, scene, outer); return; }
      if (pp.length) { applyPostFx(ctx, layer, t, scene, outer); return; }
    }
    // Motion blur wraps the whole layer (averaged sub-frames). It declines when the layer is not
    // actually moving this frame, and then we simply carry on down the ordinary draw path.
    /* MOTION BLUR (OBJECT) AS A REAL EFFECT (queue 335). Ezra, twice: *"Motion blur doesn't even act as
       an effect and is pretty poorly designed"* and *"Motion blur is still fucked and doesn't work as a
       filter"*. It was layer state — a flag, not a stack entry — which is exactly why it could not go
       inside a Filter: a filter is a container of EFFECTS.
       Dispatched here rather than from POSTFX because it wraps the whole layer instead of filtering its
       pixels; `motionflow` is dispatched the same way a few lines up, so this is the file's own existing
       shape for "an effect that drives the renderer", not a new one.
       This point is the BASE of the recursion — line ~10609 returns while any post-fx remains — which is
       why the blur has always composited innermost, and why the migration unshifts it to index 0. */
    if (scene && layer.motionBlur && layer.motionBlur.enabled) { if (drawMotionBlur(ctx, layer, t, scene)) return; }
    // A feathered mask needs an offscreen pass (clip() is hard-edged only).
    if (scene && layer.mask && layer.mask.enabled && (layer.mask.feather || 0) > 0) { drawFeatheredMaskLayer(ctx, layer, t, scene); return; }

    const tr = layer.transform;
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(tr.opacity, t)));
    if (opacity <= 0) return;

    // Fog rides its own plate, so it has to precede every other branch below — the wash must land on
    // the finished layer whichever of the eight ways it draws.
    if (!_fogBusy && scene) { const _fa = camFogAmt(layer, t); if (_fa > 0.002) { drawFogLayer(ctx, layer, t, scene, _fa); return; } }

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = BLEND[layer.blendMode] || 'source-over';
    ctx.filter = effectFilter(layer, t, renderScale(ctx));   // reset automatically by ctx.restore()
    // FOCUS BLUR (Camera Options). Appended to the layer's own filter string rather than run as a
    // pixel pass: this is the one hook every layer type already goes through, and a GPU-side blur
    // costs no buffer. The radius is set BEFORE applyLayerTransform, so it lives in pre-transform
    // space and the layer's own scale would multiply it — a far layer, already shrunk by z, would
    // blur less the further away it got, which is backwards. Hence the divide by the effective scale.
    const _dfc = camDefocus(layer, t);
    if (_dfc > 0) {
      // NO division by the layer's perspective scale. ctx.filter is applied in DEVICE space and is
      // NOT touched by the current transform — the same fact that makes plateScale necessary — so
      // dividing by ps did not "pre-compensate for the scale that follows", it simply made the blur
      // depend on depth a second time, on top of camDefocus which already measures distance from the
      // focus plane. Measured: the same defocus came out 1.2px on a near layer and 13.4px on a far
      // one, so anything behind the focus plane was erased into a smear while anything in front of it
      // was never really blurred at all.
      const px = _dfc * _camLens.focus.s * 22;
      const pxs = px * renderScale(ctx);   // device-space like every other filter length — see effectFilter
      if (pxs > 0.3) ctx.filter = (ctx.filter && ctx.filter !== 'none' ? ctx.filter + ' ' : '') + 'blur(' + pxs.toFixed(2) + 'px)';
    }
    applyShadow(ctx, layer, t, renderScale(ctx));   // device-space offsets/blur — see renderScale
    applyLayerTransform(ctx, layer, t, scene);   // parent chain + position/Z + rotation + non-uniform scale + skew
    applyMaskClip(ctx, layer);   // clip to the layer's vector mask (in this local, transformed space)

    if (FM.hasCopyBg(layer) && layer._bgSnap && layer.type !== '_flat') { drawCopyBg(ctx, layer, t, scene); ctx.restore(); return; }

    if (layer.type === '_flat') {   // flattened group unit — full-frame blit (effects/opacity/blend already set up above)
      let src = layer._canvas;
      const cg = layer.colorGrade;
      if (cg && ((cg.lift || 0) !== 0 || (cg.gamma != null && cg.gamma !== 1) || (cg.gain != null && cg.gain !== 1))) {
        src = gradeCanvas(src, src.width, src.height, cg.lift || 0, cg.gamma || 1, cg.gain != null ? cg.gain : 1);   // hue/sat apply via effectFilter above
      }
      try { ctx.drawImage(src, 0, 0, layer._canvasW || src.width, layer._canvasH || src.height); } catch (e) {}
    } else if (layer.type === 'text') {
      /* HONOUR THE ANCHOR. Every other layer type offsets its content by it — shapes use
       * `-sw * anchorX(tr)`, media `-w * anchorX(tr)` — but text drew at x=0 governed by textAlign
       * and at `i*lh - total/2` vertically, i.e. permanently pinned to 0.5/0.5.
       *
       * That mattered because the rest of the app already believes the anchor works here. The
       * inspector compensates x/y on every anchor write so the layer stays visually still, and
       * canvas-edit hit-tests against `-w*ax .. w*(1-ax)`. With the compositor ignoring it, the
       * compensation had nothing to cancel: confirmed by render, "HELLO" at fontSize 40 occupied
       * canvas x 97..224 at anchor 0.5, and 31..158 after an anchor-0 write — a 66px SLIDE, which is
       * the exact opposite of what the anchor placer promises ("Keep it visually still"). The pivot
       * did not move either, so scaling and rotating still happened about the centre, and the
       * selection box drifted off the glyphs so the text could no longer be tapped to select.
       *
       * Text is laid out centred, so its box spans -w/2..w/2; translating by (0.5 - ax) * w maps that
       * onto -w*ax .. w*(1-ax), which is exactly what the shape branch produces and what the
       * inspector and hit-test already assume. At the default 0.5 the translate is ZERO, so every
       * layer that never touched its anchor renders byte-identically.
       *
       * NOTE for anyone diffing old projects: a text layer that DOES carry a non-default anchor will
       * now render in a different place — the place it was always meant to be. There is no way to fix
       * this that leaves those layers untouched, because being untouched is the bug. */
      const _taSz = FM.layerSize ? FM.layerSize(layer) : null;
      if (_taSz) ctx.translate((0.5 - anchorX(tr)) * (_taSz.w || 0), (0.5 - anchorY(tr)) * (_taSz.h || 0));
      ctx.fillStyle = FM.evalProp(layer.color, t) || '#fff';   // keyframable text colour
      ctx.textAlign = layer.align || 'center';
      ctx.textBaseline = 'middle';
      ctx.font = (layer.italic ? 'italic ' : '') + (layer.bold ? '700 ' : '') + (layer.fontSize || 96) + 'px ' + (layer.fontFamily || 'sans-serif');
      // Caption tracks render the segment active at time t; plain text renders layer.text.
      let textSrc = (layer.captions && layer.captions.length) ? (FM.activeCaption(layer, t) || '') : (layer.text || '');
      // Text effects (Count Up/Down, Text Progress, Randomizer, Spacing, Transform, Timecode) transform the
      // displayed string + letter-spacing before layout — folded in layer order.
      const _tEff = FM.applyTextEffects(layer, textSrc, (layer.letterSpacing || 0), t, scene);
      textSrc = _tEff.text;
      if ('letterSpacing' in ctx) ctx.letterSpacing = _tEff.letterSpacing + 'px';
      if ('wordSpacing' in ctx) ctx.wordSpacing = (_tEff.wordSpacing || 0) + 'px';
      // AFTER applyTextEffects: Count Up, Randomizer and friends change the string, so wrapping the
      // pre-effect text would break the lines in the wrong places on every frame but the first.
      const lines = FM.textLines(ctx, layer, textSrc);
      const lh = (layer.fontSize || 96) * (_tEff.lineHeight || 1.15);
      const total = (lines.length - 1) * lh;
      // Caption background pill: readable semi-transparent box behind the text ([another app]/[another app] style).
      if (layer.captionBg && String(textSrc).trim()) {
        const fs = layer.fontSize || 96;
        let maxW = 0;
        for (const ln of lines) { const w2 = ctx.measureText(ln).width; if (w2 > maxW) maxW = w2; }
        const padX = fs * 0.4, padY = fs * 0.24, align = layer.align || 'center';
        const bx0 = align === 'center' ? -maxW / 2 - padX : align === 'right' ? -maxW - padX : -padX;
        const bw = maxW + 2 * padX, bh = total + fs + 2 * padY, by0 = -bh / 2;
        // Render the pill FLAT — strip any inherited glow filter / drop-shadow so the box
        // itself doesn't get a halo (the text below keeps its effects).
        const prevFill = ctx.fillStyle, prevFilter = ctx.filter, prevShadow = ctx.shadowColor, prevBlur = ctx.shadowBlur;
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.filter = 'none'; ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
        ctx.beginPath();
        const r = Math.min(fs * 0.25, bh / 2, bw / 2);
        if (ctx.roundRect) ctx.roundRect(bx0, by0, bw, bh, r); else ctx.rect(bx0, by0, bw, bh);
        ctx.fill();
        ctx.fillStyle = prevFill; ctx.filter = prevFilter; ctx.shadowColor = prevShadow; ctx.shadowBlur = prevBlur;
      }
      if (FM.textHasAnim(layer)) {
        drawAnimatedText(ctx, layer, t, lines, lh, total);
      } else {
        const stk = layer.stroke;
        const bw = stk ? (FM.evalProp(stk.width, t) || 0) : 0;             // border size (keyframeable)
        const bpos = (stk && stk.position) || 'outside';
        const bcol = stk ? (FM.evalProp(stk.color, t) || '#000') : '#000'; // border colour (keyframeable)
        const drawStroke = stk && stk.enabled && bw > 0;
        if (FM.layerHasGradient(layer)) {
          const fs = layer.fontSize || 96, align = layer.align || 'center';
          let maxW = 1; lines.forEach(l => { maxW = Math.max(maxW, ctx.measureText(l).width); });
          const bx = align === 'center' ? -maxW / 2 : align === 'right' ? -maxW : 0;
          ctx.fillStyle = buildGradient(ctx, layer.fillGradient, { x: bx, y: -(total + fs) / 2, w: maxW, h: total + fs }, t);
        }
        const curve = layer.textCurve || 0;
        if (Math.abs(curve) > 0.5) drawArcLine(ctx, lines.join(' '), layer, curve, drawStroke, bw, bcol);   // text on a curve
        else lines.forEach((line, i) => {
          const yy = i * lh - total / 2;
          if (drawStroke) {
            // strokeText centres on the glyph edge (half hidden by the fill on top). Outside/inside →
            // double the width so the visible outline ≈ bw; center → native width. (Inside on glyphs
            // isn't clippable, so it approximates outside — flagged in the inspector as Phase A.)
            ctx.save();
            ctx.lineJoin = 'round'; ctx.miterLimit = 2;
            ctx.lineWidth = bpos === 'center' ? bw : bw * 2; ctx.strokeStyle = bcol;
            ctx.strokeText(line, 0, yy);
            ctx.restore();
          }
          ctx.fillText(line, 0, yy);
        });
      }
    } else if (layer.type === 'shape') {
      const sw = layer.shapeW || 400, sh = layer.shapeH || 300;
      const ox = -sw * anchorX(tr), oy = -sh * anchorY(tr);   // top-left of the shape box (anchor-relative)
      const stk = layer.stroke;

      // ---- Trim Paths + dashed stroke: build the ONE dash pattern that shapes the BORDER stroke ----
      // (the FILL is never touched — [another app] parity). Trim windows the stroke to the [start,end] fraction of
      // the outline length via a single-period dash (visibleLen on, rest off) rotated by `offset`; a
      // plain stroke.dash is marching-ants. The two share one setLineDash, so an ACTIVELY-windowing trim
      // OWNS it (overrides the dash); a full trim (end−start≥1) falls through to the dash, an empty trim
      // hides the stroke. Canvas restarts the dash phase at every subpath (moveTo) → on a multi-subpath
      // shape trim applies PER SUBPATH ([another app]'s "Trim Multiple Shapes: Individually"). start>end WRAPS.
      let strokeDash = null, strokeDashOff = 0, skipStroke = false;
      const _trim = layer.trimPath;
      if (_trim && _trim.enabled) {
        const L = shapeOutlineLenPx(layer, ox, oy, sw, sh, t);
        if (L > 0) {   // empty path → no-op (trim leaves the layer as-is)
          const s = clamp01(FM.evalProp(_trim.start, t));
          const e = clamp01(FM.evalProp(_trim.end, t));
          const off = FM.evalProp(_trim.offset, t); const offN = isFinite(off) ? off : 0;
          let frac = e - s; if (frac < 0) frac += 1;   // start>end wraps: [start,1]+[0,end] = one arc on the loop
          if (frac <= 1e-4) skipStroke = true;         // empty window → draw no stroke (fill still paints)
          else if (frac < 1 - 1e-4) {
            const vis = frac * L;
            strokeDash = safeDash([vis, L - vis]);
            strokeDashOff = -((s + offN) * L);          // start the visible run at (start+offset) along the outline
            if (!isFinite(strokeDashOff)) strokeDashOff = 0;
          }
          // frac≈1 → fully drawn: leave strokeDash null so an actual stroke.dash (below) can still apply
        }
      }
      const _dash = stk && stk.dash;
      if (!strokeDash && !skipStroke && _dash && _dash.enabled) {
        const dl = FM.evalProp(_dash.length, t), dg = FM.evalProp(_dash.gap, t), doff = FM.evalProp(_dash.offset, t);
        strokeDash = safeDash([dl, dg]);   // raw values in: a NaN/negative length or gap → null → solid (never invisible/throw)
        strokeDashOff = isFinite(doff) ? -doff : 0;   // +offset marches the ants forward
      }
      const applyDash = () => {
        if (strokeDash) { ctx.setLineDash(strokeDash); ctx.lineDashOffset = strokeDashOff; }
        else { ctx.setLineDash([]); ctx.lineDashOffset = 0; }
      };

      // ---- Repeater: draw the shape (fill+stroke, INCLUDING trim/dash) `copies` times. Copy i gets a
      // cumulative extra transform — translate (i·offset), rotate (i·rot) & scale (scale^i) about the
      // repeater anchor — and alpha ×opacity^i. Drawn back-to-front (i=copies−1 first) so copy 0 sits on
      // top ([another app] "Composite: Below"). Absent/disabled → exactly one undistorted copy = today's render.
      let copies = 1, rOffX = 0, rOffY = 0, rRot = 0, rScl = 1, rOpac = 1, pvx = 0, pvy = 0;
      const _rep = layer.repeater;
      if (_rep && _rep.enabled) {
        let c = FM.evalProp(_rep.copies, t); c = isFinite(c) ? Math.round(c) : 1;
        copies = Math.max(1, Math.min(50, c));   // cap for perf/safety
        rOffX = FM.evalProp(_rep.offsetX, t); rOffX = isFinite(rOffX) ? rOffX : 0;
        rOffY = FM.evalProp(_rep.offsetY, t); rOffY = isFinite(rOffY) ? rOffY : 0;
        const rr = FM.evalProp(_rep.rotation, t); rRot = (isFinite(rr) ? rr : 0) * Math.PI / 180;
        rScl = FM.evalProp(_rep.scale, t); rScl = isFinite(rScl) ? rScl : 1;
        rOpac = FM.evalProp(_rep.opacity, t); rOpac = clamp01(isFinite(rOpac) ? rOpac : 1);
        const aX = anchorX(_rep), aY = anchorY(_rep);
        pvx = ox + aX * sw; pvy = oy + aY * sh;   // rotate/scale pivot, in shape-local px
      }

      // Trace + fill + border for ONE copy in the CURRENT ctx transform (re-traced per copy so the
      // per-copy scale/rotate is baked into the geometry, and effects/mask/blend wrap the whole layer).
      const drawUnit = () => {
        const mode = FM.traceShapePath(ctx, layer, ox, oy, sw, sh, t);
        if (mode === 'stroke') {   // open kinds (line / arc / freehand) are stroked, never filled — Color & Fill IS the line colour
          if (skipStroke) return;   // trim window empty → nothing to draw
          const lw = (stk && stk.width != null) ? (FM.evalProp(stk.width, t) || 8) : 8;
          // Border on an open path = an outline hugging the line from BEHIND: a 2× under-stroke in the
          // border colour, then the drawing's own colour on top (same trick as a filled shape's
          // 'outside' border, where the fill overpaints the inner half). Both strokes share the dash so
          // trim/dash keep the line + its border aligned.
          if (stk && stk.enabled && stk.color != null) {
            ctx.save();
            applyDash();
            ctx.lineWidth = lw * 2; ctx.strokeStyle = FM.evalProp(stk.color, t) || '#fff';
            ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
            ctx.restore();
            ctx.shadowColor = 'transparent';   // the under-stroke already cast the silhouette shadow — don't double it
          }
          ctx.save();
          applyDash();
          ctx.lineWidth = lw;
          ctx.strokeStyle = FM.evalProp(layer.fill, t) || '#ffffff';
          ctx.lineCap = 'round'; ctx.stroke();
          ctx.restore();
        } else {
          // BORDER (keyframeable, positioned). Canvas stroke() is always centre-aligned, so:
          // outside = stroke 2× behind the fill (fill overpaints inner half); inside = clip to the shape
          // then stroke 2× (only inner half shows); center = native width.
          const bw = (stk && stk.enabled) ? (FM.evalProp(stk.width, t) || 0) : 0;
          const bcol = stk ? (FM.evalProp(stk.color, t) || '#fff') : '#fff';
          const bpos = (stk && stk.position) || 'center';
          const drawBorder = bw > 0 && !skipStroke;   // trim-empty hides the border stroke; fill still paints
          if (drawBorder && bpos === 'outside') {
            ctx.save(); applyDash(); ctx.lineWidth = bw * 2; ctx.strokeStyle = bcol; ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore();
            paintFillInPath(ctx, layer, t, ox, oy, sw, sh);
          } else {
            paintFillInPath(ctx, layer, t, ox, oy, sw, sh);
            if (drawBorder) {
              ctx.save(); applyDash(); ctx.strokeStyle = bcol; ctx.lineJoin = 'round';
              if (bpos === 'inside') { ctx.clip(); ctx.lineWidth = bw * 2; } else ctx.lineWidth = bw;
              ctx.stroke(); ctx.restore();
            }
          }
        }
      };

      if (copies <= 1) {
        drawUnit();   // no repeater → identical to the original single draw
      } else {
        const baseA = ctx.globalAlpha;
        for (let i = copies - 1; i >= 0; i--) {   // back-to-front: copy 0 (undistorted) drawn last = on top
          ctx.save();
          const a = baseA * Math.pow(rOpac, i);
          ctx.globalAlpha = isFinite(a) ? clamp01(a) : 0;
          if (i !== 0) {   // copy 0 is the base copy — no extra transform
            const sc = Math.pow(rScl, i);
            ctx.translate(pvx + i * rOffX, pvy + i * rOffY);
            if (rRot) ctx.rotate(i * rRot);
            if (isFinite(sc) && sc !== 1) ctx.scale(sc, sc);
            ctx.translate(-pvx, -pvy);
          }
          drawUnit();
          ctx.restore();
        }
      }
      ctx.setLineDash([]); ctx.lineDashOffset = 0;   // never leak the dash pattern to the next layer
    } else {
      const m = FM.media.get(layer.id);
      if (m && m.el) {
        const w = m.width, h = m.height;
        // Crop: the visible frame is the crop rect (in source px). cw/ch = frame size, cr.x/cr.y = the
        // source sub-rect to sample. Colour ops (grade/key) still process the FULL source (w×h) — only
        // the final composite samples the crop sub-rect, so cropping never scales the content.
        const cr = FM.cropOf(layer, t), cw = cr.w || w, ch = cr.h || h;
        // Fill OVERRIDE ([another app]): a solid/gradient/media fill on a video or image layer fully replaces
        // its pixels with that fill over the clip's (cropped) bounds. 'media' with no picture chosen
        // yet keeps showing the original clip, and audio-only clips (0×0) can't be filled.
        const fmode = FM.fillModeOf(layer);
        if (fmode !== 'none' && !(fmode === 'media' && !layer.fillImage) && w > 0 && h > 0) {
          const fx0 = -cw * anchorX(tr), fy0 = -ch * anchorY(tr);
          ctx.beginPath(); ctx.rect(fx0, fy0, cw, ch);
          paintFillInPath(ctx, layer, t, fx0, fy0, cw, ch);
          ctx.restore();
          return;
        }
        let src = null;
        // Render from the pre-decoded frame cache: reversed clips always; forward clips when
        // frame-blend slow-mo is on. With frame-blend + speed<1 we cross-dissolve the two
        // nearest source frames so slow motion looks smooth instead of stuttering on dupes.
        const slow = (FM.speedAt ? FM.speedAt(layer, t) : (layer.speed || 1)) < 1;   // ramped speed is an object — raw compare was always false, so frame-blend never engaged on ramps
        if (m.frameCache && m.frameCache.count && (layer.reversed || (layer.frameBlend && slow))) {
          const local = FM.layerLocalTime(layer, t);
          if (local != null) {
            const fc = m.frameCache, fpos = local * (fc.effFps || fc.fps);   // effFps spans the whole clip even past the 900-frame cap
            if (layer.frameBlend && slow && fc.count > 1) {
              let i0 = Math.floor(fpos); i0 = i0 < 0 ? 0 : i0 >= fc.count ? fc.count - 1 : i0;
              const i1 = Math.min(i0 + 1, fc.count - 1);
              const frac = Math.max(0, Math.min(1, fpos - Math.floor(fpos)));
              const a = fc.frames[i0], b = fc.frames[i1];
              src = (a && b && i1 !== i0 && frac > 0.001) ? blendFrames(a, b, frac, w, h) : (a || b || null);
            } else {
              let idx = Math.round(fpos);
              idx = idx < 0 ? 0 : idx >= fc.count ? fc.count - 1 : idx;
              src = fc.frames[idx] || null;
            }
          }
        }
        if (!src) {
          if (m.kind === 'video' && m.el.readyState < 2) {
            // Mid-seek (scrubbing/scrolling the timeline re-seeks the element on every step): the new
            // frame isn't decoded yet. In PREVIEW, hold the last good frame so the clip doesn't VANISH to
            // black for the whole scroll. In EXPORT, never substitute a stale frame — keep the original
            // skip so a slow seek can't bake the wrong frame into the output. (#13)
            if (!FM._exporting && m._lastFrame && m._lastFrame.width) src = m._lastFrame;
            else { ctx.restore(); return; }   // never produced a frame yet (still loading) / exporting
          } else {
            src = m.el;
            // Stash this good frame so the next mid-seek dip can hold it (forward clips only; preview
            // only — capturing every export frame is pure churn the exporter never uses). (#22)
            /* …but NOT the same frame twice (queue 125). This copy is the full SOURCE resolution, and
             * it is not cheap where it matters: measured on a 2048×2048 clip at 6× CPU throttle it is
             * **9.7 ms, 58% of a whole frame's budget** (`tests/_q125hold.html`). It was being paid on
             * every single render, including the many renders that show an identical picture — a finger
             * held still on the timeline re-renders continuously at one source time, and since v7.57's
             * seek guard the element genuinely stays put, so every one of those was re-copying four
             * megapixels to produce a byte-identical result.
             * Keyed on the source time, which is what decides the picture. No behaviour changes: when
             * the frame really is new the copy happens exactly as before. */
            if (!FM._exporting && m.kind === 'video' && w > 0 && h > 0) {
              /* …and not at full source resolution either. This is a stand-in shown for a fraction of a
               * second while a seek lands, and at full size it is the single most expensive thing a
               * video layer does per frame: 9.7ms on a 2048² clip at 6× CPU throttle, 58% of a whole
               * frame's budget (tests/_q125hold.html). Capped it is ~2ms.
               * 960 is not a guess — it is the cap the frame cache already uses for its own decoded
               * frames, so the composite is ALREADY proven to handle a source at that density: the crop
               * path a few lines below rescales the sample rect by src's real size for exactly that
               * reason, and grade/key both draw the source into their own w×h output. Never upscales.
               * The cost is that a held frame is slightly softer than the live one for the moment it is
               * on screen — during a scrub, when the preview is deliberately soft anyway. */
              let hw = w, hh = h;
              while (Math.max(hw, hh) >= HOLD_MIN * 2 && hw > 1 && hh > 1) { hw = hw >> 1; hh = hh >> 1; }
              const srcT = m.el.currentTime || 0;
              const stale = !m._lastFrame || m._lastFrame.width !== hw || m._lastFrame.height !== hh || m._lastFrameT !== srcT;
              if (stale) {
                if (!m._lastFrame) m._lastFrame = document.createElement('canvas');
                if (m._lastFrame.width !== hw || m._lastFrame.height !== hh) { m._lastFrame.width = hw; m._lastFrame.height = hh; }
                try {
                  const lx = m._lastFrame.getContext('2d'); lx.clearRect(0, 0, hw, hh); lx.drawImage(m.el, 0, 0, hw, hh);
                  m._lastFrameT = srcT;
                } catch (e) { m._lastFrameT = -1; }   // a failed copy must not be remembered as done
              }
            }
          }
        }
        // Lift/Gamma/Gain grade is a per-pixel color op → apply to the source first.
        const cg = layer.colorGrade;
        if (cg && src && ((cg.lift || 0) !== 0 || (cg.gamma || 1) !== 1 || (cg.gain != null ? cg.gain : 1) !== 1)) {
          src = gradeCanvas(src, w, h, cg.lift || 0, cg.gamma || 1, cg.gain != null ? cg.gain : 1);
        }
        // Color FX (ctx.filter) must run on the SOURCE before keying, else a blur halos the
        // keyed alpha edges. So when a key is present, bake the filter into the key offscreen
        // and clear ctx.filter for the final composite.
        const ck = layer.effects && layer.effects.find(e => e.type === 'chromakey' && e.enabled !== false);
        const lk = layer.effects && layer.effects.find(e => e.type === 'lumakey' && e.enabled !== false);
        let keyed = false;
        if (ck && src) {
          const p = ck.params || {};
          // evalProp, not the raw prop: a KEYFRAMED tolerance is an object → tol*441 = NaN → dist<NaN
          // is always false → the key silently does nothing the moment you animate it
          const tol = p.tolerance == null ? 0.3 : FM.evalProp(p.tolerance, t);
          const cks = p.softness == null ? 0 : Math.max(0, Math.min(1, FM.evalProp(p.softness, t)));
          src = chromaKey(src, w, h, p.color || '#00ff00', tol, ctx.filter, cks); keyed = true;
        }
        if (lk && src) {
          const p = lk.params || {};
          const thr = p.threshold == null ? 0.25 : FM.evalProp(p.threshold, t);
          const lks = p.softness == null ? 28 : Math.max(0, Math.min(128, FM.evalProp(p.softness, t)));
          const lkm = p.mode == null ? 0 : (Math.round(FM.evalProp(p.mode, t)) | 0);
          src = lumaKey(src, w, h, thr, keyed ? 'none' : ctx.filter, lks, lkm); keyed = true;
        }
        if (keyed) ctx.filter = 'none';                   // filter already applied to the keyed source
        try {
          // Sample the crop sub-rect (cr.x,cr.y,cr.w,cr.h) of the full source into the frame box (cw×ch)
          // at 1:1 density — shrinking the frame shows LESS of the media, it doesn't scale the content.
          if (cr.full) ctx.drawImage(src, -cw * anchorX(tr), -ch * anchorY(tr), cw, ch);
          else {
            // cr is in FULL source pixels, but src may be a DOWNSCALED cache bitmap (reversed /
            // frame-blend frames are capped ~960px) — scale the sample rect to src's real density
            const sw = src.videoWidth || src.naturalWidth || src.width || 0;
            const sh = src.videoHeight || src.naturalHeight || src.height || 0;
            const kx = (m && m.width && sw) ? sw / m.width : 1, ky = (m && m.height && sh) ? sh / m.height : 1;
            ctx.drawImage(src, cr.x * kx, cr.y * ky, cr.w * kx, cr.h * ky, -cw * anchorX(tr), -ch * anchorY(tr), cw, ch);
          }
        } catch (e) { /* frame not ready */ }
        // vignette: radial darkening over the clip's (cropped) bounds (not a CSS filter)
        const vig = layer.effects && layer.effects.find(e => e.type === 'vignette' && e.enabled !== false);
        if (vig) {
          const amt = clamp01(vig.params && vig.params.amount != null ? FM.evalProp(vig.params.amount, t) : 0.6);
          // Flat source-over overlay regardless of blend mode — but it FOLLOWS the layer's opacity
          // (a fading clip used to leave its vignette ring floating at full strength).
          ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
          const gx = -cw * anchorX(tr) + cw / 2, gy = -ch * anchorY(tr) + ch / 2, rad = Math.hypot(cw, ch) / 2;
          // NOTE the fallback is 45 here and 35 in the pixel path — the two have always disagreed.
          // Keeping each one's own legacy number means no existing project moves; a NEW vignette now
          // carries size 35 from the schema, so from here on both paths agree on one number.
          const vgs = vig.params && vig.params.size != null ? FM.evalProp(vig.params.size, t) : 45;
          const inner = Math.max(0, Math.min(0.98, vgs / 100));
          const grad = ctx.createRadialGradient(gx, gy, rad * inner, gx, gy, rad);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, 'rgba(0,0,0,' + amt + ')');
          ctx.fillStyle = grad;
          ctx.fillRect(-cw * anchorX(tr), -ch * anchorY(tr), cw, ch);
        }
      }
    }
    ctx.restore();
  }

  /* Render the whole scene at time t. Layers[0] is the TOP layer (drawn last). */
  // Adjustment layer: grade/filter everything already drawn beneath it (CSS-filter effects).
  let _adjCv = null, _adjTmp = null;
  // Per-pixel post-fx that an adjustment layer can also apply to everything beneath it (matching
  // the layer-level draw* math exactly). Geometric post-fx (pixelate/mirror/rgbsplit) aren't done
  // here — they need a geometry pass, so they only apply per-layer for now.
  const PIXEL_ADJ = { posterize: 1, tint: 1, threshold: 1, duotone: 1, rgbsplit: 1, levels: 1 };
  // Own keys only — see POSTFX. Missed with TEXT_FX when the others were cut off. Milder than that one
  // (the filter below only TESTS the hit), but a junk type still passes, so applyAdjustment believes it
  // has pixel work to do and pays for a full comp-sized getImageData/putImageData round trip that
  // applyPixelFx then matches nothing in and returns from. A per-frame cost for an effect that isn't one.
  Object.setPrototypeOf(PIXEL_ADJ, null);
  /* Every table in this file that is keyed by an effect TYPE — a string that arrives from a saved
   * project — collected in one place so the suite can prove they are all still prototype-free.
   * Exposed for that reason only; nothing in the app reads it.
   * IF YOU ADD A NEW TYPE-KEYED TABLE, ADD IT HERE. The test can only check the tables it is handed,
   * so a table left out of this list is a table with no guard on it — which is exactly how TEXT_FX
   * and PIXEL_ADJ were missed when the first four were cut off. */
  // KEY_FNS joins the same seam the other tables use. chromaKey and lumaKey are the only two effects
  // in the app that are NOT entries in one of these tables — they run on the media path, ahead of the
  // draw, so nothing in the suite could reach them and neither had a test. Both now take controls that
  // feed a repaint cache, which is exactly the kind of thing that needs one.
  FM._FX_TABLES = { POSTFX, PIXEL_FX, WARP_FX, CANVAS_FX, TEXT_FX, PIXEL_ADJ, BOUNDED_FX, CFX_NO_BBOX, COPYBG_FX, BG_SNAP_FX, KEY_FNS: Object.assign(Object.create(null), { chromaKey, lumaKey }) };
  /* ⚠️ AN ANIMATED COLOUR IS AN OBJECT, AND THIRTY-NINE KERNELS READ COLOURS AS STRINGS (queue 555).
     Ezra: "Colours for every effect like gradient overly should be key frame able".
     `FM.evalProp` has interpolated '#rrggbb' keyframes channel-wise for months, and once the inspector
     let him press ◆ on a colour the param became `{ kf: [...] }` — which every kernel then handed
     straight to `hexToRGB`, got null from, and silently replaced with its own default. MEASURED: a
     red→blue keyframed Gradient Overlay rendered the SAME blue at t=0, 2 and 3.99.
     Resolving it in each kernel would be 39 edits and 39 chances to miss one. This is the single place
     every pixel effect's params arrive, so it is resolved once here: any `color*` that is animated is
     evaluated to its plain string for this frame, on a SHALLOW COPY so the stored keyframes are
     untouched.
     Costs nothing in the common case — the loop only runs when a colour key is actually animated, which
     is a property read per effect per frame. */
  function resolveFxColors(p, t) {
    let out = null;
    for (const k in p) {
      if (k.charCodeAt(0) !== 99 || k.indexOf('color') !== 0) continue;   // 'color', 'color2', …
      if (!FM.isAnimated(p[k])) continue;
      if (!out) out = Object.assign({}, p);
      out[k] = FM.evalProp(p[k], t);
    }
    return out || p;
  }
  FM._resolveFxColors = resolveFxColors;   // suite seam

  function applyPixelFx(d, fx, t, W, H) {
    const p = resolveFxColors(fx.params || {}, t);
    // Levels is the one grade people reach for on an adjustment layer — "set the black point for
    // everything below" — and its pixel pass is already byte-in/byte-out, so the adjustment path can
    // call it directly instead of carrying a second copy. (No overlap: none of the other PIXEL_ADJ
    // types live in PIXEL_FX; they have their own draw* functions.)
    if (PIXEL_FX[fx.type]) { PIXEL_FX[fx.type](d, W, H, p, t, 1); return; }
    if (fx.type === 'rgbsplit') {
      const dd = Math.round(FM.evalProp(p.amount, t) || 0);
      if (dd > 0 && W && H) {
        // ANGLE frees the split from the horizontal axis (a vertical or diagonal tear was impossible),
        // RADIAL grows the offset toward the frame edge the way real lens fringing does, and GREEN
        // lets the third channel move at all — it was welded to zero. Defaults reproduce the old
        // horizontal-only shift exactly: angle 0 gives cos/sin of 1/0, radial 0 skips the scaling.
        const ang = (p.angle == null ? 0 : FM.evalProp(p.angle, t)) * Math.PI / 180;
        const rad = (p.radial == null ? 0 : FM.evalProp(p.radial, t)) / 100;
        const gsh = p.green == null ? 0 : FM.evalProp(p.green, t);
        const ux = ang === 0 ? 1 : Math.cos(ang), uy = ang === 0 ? 0 : Math.sin(ang);
        const src = d.slice();
        const cx = W / 2, cy = H / 2, maxR = Math.hypot(cx, cy) || 1;
        const at = (x, y, c) => {
          const xi = x < 0 ? 0 : (x >= W ? W - 1 : x | 0);
          const yi = y < 0 ? 0 : (y >= H ? H - 1 : y | 0);
          return src[(yi * W + xi) * 4 + c];
        };
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            const k = rad === 0 ? 1 : (1 - rad) + rad * (Math.hypot(x - cx, y - cy) / maxR) * 2;
            const ox = ux * dd * k, oy = uy * dd * k;
            d[i]     = at(x + ox, y + oy, 0);
            d[i + 2] = at(x - ox, y - oy, 2);
            if (gsh !== 0) d[i + 1] = at(x + ux * gsh * k, y + uy * gsh * k, 1);
          }
        }
      }
      return;
    }
    if (fx.type === 'posterize') {
      const q = Math.max(2, Math.round(FM.evalProp(p.levels, t) || 5));
      posterizePixels(d, q, p, t);
    } else if (fx.type === 'threshold') {
      const cut = clamp01(p.level == null ? 0.5 : FM.evalProp(p.level, t)) * 255;   // catalog-default fallback (mirror the per-layer drawFx path) — a params-less threshold used to blow the frame solid white
      thresholdPixels(d, cut, p, t);
    } else if (fx.type === 'tint') {
      const am = clamp01(p.amount == null ? 1 : FM.evalProp(p.amount, t)), C = hexToRGB(p.color || '#ff3366');
      tintPixels(d, am, C, p, t);
    } else if (fx.type === 'duotone') {
      const am = clamp01(p.amount == null ? 1 : FM.evalProp(p.amount, t)), A = hexToRGB(p.color || '#241a52'), B = hexToRGB(p.color2 || '#ff9e5e');
      duotonePixels(d, am, A, B, p, t);
    }
  }
  function applyAdjustment(ctx, layer, t, scene) {
    const filter = effectFilter(layer, t, renderScale(ctx)), hasCss = filter && filter !== 'none';   // applied to ctx (baseT-scaled) further down
    const ppfx = (layer.effects || []).filter(e => PIXEL_ADJ[e.type] && e.enabled !== false);
    const pixFx = (layer.effects || []).find(e => e.type === 'pixelate' && e.enabled !== false);
    if (!hasCss && !ppfx.length && !pixFx) return;
    const opacity = (FM.layerOpacity ? FM.layerOpacity(layer, t) : clamp01(FM.evalProp(layer.transform.opacity, t)));
    if (opacity <= 0) return;
    const P = scene.project, W = P.width, H = P.height;
    // The grade plate lives on the TARGET's pixel grid, not the project's — the same rule
    // drawManualBlendLayer and the Copy Background snapshot already follow. It used to be allocated at
    // project size and left unstamped, so baseT(a) resolved to the identity and the snapshot
    // `a.drawImage(ctx.canvas, 0, 0)` was an unscaled 1:1 blit of a canvas that is NOT project-sized:
    // resizeCanvas() sets canvas.width = P.width * s for the playback quality tier (down to 0.28) and
    // renderScene stamps __fmRS. So a 0.36-scale canvas was copied into the top-left 36%x36% of a
    // project-sized buffer, graded there, then blitted back through baseT — leaving the grade covering
    // only the top-left rs² of the visible frame, measured at 100% -> 64% -> 38% -> 13% across the
    // tiers. It snapped back to correct the moment playback stopped and the tier returned to 1, and
    // export was always right, so preview and export disagreed exactly while you were judging a grade.
    // The zoomed/cropped preview (__fmRS up to 6, __fmOX/__fmOY non-zero) was broken the same way.
    const cw = ctx.canvas.width, ch = ctx.canvas.height, rs = ctx.canvas.__fmRS || 1;
    if (!_adjCv) _adjCv = document.createElement('canvas');
    if (_adjCv.width !== cw || _adjCv.height !== ch) { _adjCv.width = cw; _adjCv.height = ch; }   // cleared below
    _adjCv.__fmRS = rs;
    _adjCv.__fmOX = ctx.canvas.__fmOX || 0; _adjCv.__fmOY = ctx.canvas.__fmOY || 0;
    const a = _adjCv.getContext('2d');
    a.setTransform(1, 0, 0, 1, 0, 0); a.clearRect(0, 0, cw, ch); a.globalAlpha = 1; a.filter = 'none';
    a.drawImage(ctx.canvas, 0, 0);                 // snapshot current frame (background + layers below), now 1:1
    if (ppfx.length) {                             // per-pixel post-fx grade the whole snapshot, in stack order
      const img = a.getImageData(0, 0, cw, ch), d = img.data;
      ppfx.forEach(fx => applyPixelFx(d, fx, t, cw, ch));
      a.putImageData(img, 0, 0);
    }
    if (pixFx) {                                   // pixelate the whole scene below (down- then up-scale the snapshot)
      const size = Math.max(1, Math.round(FM.evalProp((pixFx.params || {}).size, t) || 1));
      if (size > 1) {
        // Block COUNT comes from the visible area in PROJECT units (cw / rs), not from the plate's
        // device pixels — otherwise the blocks would change size with the quality tier, and on a
        // zoomed preview (where the plate is a crop) they would be wrong in the other direction.
        const sw = Math.max(1, Math.round((cw / rs) / size)), sh = Math.max(1, Math.round((ch / rs) / size));
        if (!_adjTmp) _adjTmp = document.createElement('canvas');
        _adjTmp.width = sw; _adjTmp.height = sh;
        const tctx = _adjTmp.getContext('2d');
        tctx.clearRect(0, 0, sw, sh); tctx.imageSmoothingEnabled = true;
        tctx.drawImage(_adjCv, 0, 0, sw, sh);              // downscale (block-average)
        a.imageSmoothingEnabled = false; a.clearRect(0, 0, cw, ch);
        a.drawImage(_adjTmp, 0, 0, sw, sh, 0, 0, cw, ch);  // upscale → blocky
        a.imageSmoothingEnabled = true;
      }
    }
    // A pen mask on an ADJUSTMENT layer makes it a LOCAL grade: keep only the masked region of the graded
    // snapshot, so the ungraded frame below shows through everywhere else. drawLayer's pen-mask branch never
    // runs for adjustments (they return early and grade via this path), so it's applied here on the snapshot.
    if (scene && typeof hasPenMask === 'function' && hasPenMask(layer)) {
      // Through maskAlphaAt, not FM.buildMaskAlpha directly: an adjustment layer can be graded from
      // INSIDE a pen-masked layer's plate (a group unit, a matte source), and _pmDepth is already
      // advanced there, so this gets its own buffer rather than the outer call's live mask.
      const mc = maskAlphaAt(layer, t, W, H, _pmDepth);
      if (mc) {
        a.save();
        baseT(a);   // the mask is built in PROJECT pixels; the plate is in the target's device pixels
        a.globalCompositeOperation = 'destination-in';
        try { a.drawImage(mc, 0, 0); } catch (e) {}
        a.restore();
        a.globalCompositeOperation = 'source-over';
      }
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);             // the plate is already on the target's pixel grid
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = hasCss ? filter : 'none';
    ctx.drawImage(_adjCv, 0, 0);                    // (optionally CSS-filtered) graded snapshot, blended by opacity
    ctx.restore();
  }
  // When a camera layer is active, the whole scene is drawn to this offscreen first, then composited
  // onto the real canvas through the camera's (inverse) transform — so EVERY layer, including
  // post-fx / motion-blur / masked ones, is panned & zoomed uniformly.
  let _camCv = null;
  // Active camera's evaluated pan {x,y} + z-dolly, stashed by renderScene for the duration of its layer
  // loop so applyLayerTransform can add depth parallax; null whenever no camera is active (diff-free).
  let _camParallax = null;
  // The camera's LENS + atmosphere for this frame: focal length (from field of view), the focus
  // plane, and fog. Scoped to the layer loop exactly like _camParallax, so thumbnails, fx previews
  // and any comp rendered without a camera keep the legacy fixed lens and no blur or fog at all.
  let _camLens = null;

  // ===== CAMERA OPTIONS ([another app] parity): Camera View · Focus Blur · Fog =====
  // Resolve a camera's optics for one frame. EVERY field is absent-by-default and every fallback is
  // the behaviour that shipped before this existed, so an older project renders byte-for-byte as it
  // did: no fov → the fixed 2× focal length, focus.enabled off → no blur, fog.enabled off → no fog.
  //
  // FIELD OF VIEW ↔ focal length is the ordinary pinhole relation, f = (H/2) / tan(fov/2), with the
  // project height as the sensor. The legacy lens (f = 2H) is therefore 28.07°, which is what the FOV
  // control reads on a camera you have never touched — it is a long lens, which is exactly why Z
  // parallax has always been subtle. Opening it up shortens f, and every depth effect (layer scale
  // with z, camera parallax, focus falloff) strengthens together, because they all divide by f.
  /* The screen rectangle, pushed BACK through the camera's transform into plate coordinates. The
     composite does translate(cx,cy) · scale(zoom) · rotate(rot) · translate(-camX,-camY), so a plate
     point p lands at C + zoom·R·(p − cam); inverting that gives p = cam + Rᵀ·((screen − C)/zoom).
     Used to lay the project background into the camera's plate so it still reads as fixed. */
  function cameraFrameQuad(cam, t, P) {
    if (!cam || !cam.transform) return null;
    const bv = FM.behaviorValue, tr = cam.transform;
    const zoom = Math.max(1e-3, (bv ? bv(cam, 'scale', FM.evalProp(tr.scale, t) || 1, t) : (FM.evalProp(tr.scale, t) || 1)));
    const camX = bv ? bv(cam, 'x', FM.evalProp(tr.x, t), t) : FM.evalProp(tr.x, t);
    const camY = bv ? bv(cam, 'y', FM.evalProp(tr.y, t), t) : FM.evalProp(tr.y, t);
    const rot = ((bv ? bv(cam, 'rotation', FM.evalProp(tr.rotation, t) || 0, t) : (FM.evalProp(tr.rotation, t) || 0))) * Math.PI / 180;
    if (!isFinite(zoom) || !isFinite(camX) || !isFinite(camY) || !isFinite(rot)) return null;
    const cx = P.width / 2, cy = P.height / 2;
    const c = Math.cos(-rot), si = Math.sin(-rot);
    // A generous margin, so a rotated frame's corners are still covered after the inverse rotation.
    const m = Math.max(P.width, P.height);
    return [[-m, -m], [P.width + m, -m], [P.width + m, P.height + m], [-m, P.height + m]].map(q => {
      const dx = (q[0] - cx) / zoom, dy = (q[1] - cy) / zoom;
      return [camX + (dx * c - dy * si), camY + (dx * si + dy * c)];
    });
  }

  FM.cameraLens = function (cam, t, P) {
    if (!cam) return null;
    const H = Math.max(1, (P && P.height) || 1080);
    const legacyF = Math.max(1, H * 2);
    let F = legacyF;
    if (cam.fov != null) {
      const deg = FM.evalProp(cam.fov, t);
      if (isFinite(deg) && deg > 0.5 && deg < 179) {
        const half = (deg * Math.PI / 180) / 2;
        const tan = Math.tan(half);
        if (isFinite(tan) && tan > 1e-6) F = Math.max(1, (H / 2) / tan);
      }
    }
    const out = { F: F };
    const fc = cam.focus;
    if (fc && fc.enabled) {
      const d = FM.evalProp(fc.distance, t), r = FM.evalProp(fc.dof, t), s = FM.evalProp(fc.blur, t);
      out.focus = {
        d: isFinite(d) ? d : 0,
        // Depth of field is the HALF-WIDTH of the sharp zone in z. Inside it nothing blurs at all;
        // past it the blur ramps linearly and is capped, because an unbounded ctx.filter blur on a
        // full-frame layer is the one thing here that can actually stall a phone.
        r: Math.max(1, isFinite(r) ? r : 200),
        s: Math.max(0, Math.min(2, isFinite(s) ? s : 0.5)),
      };
    }
    const fg = cam.fog;
    if (fg && fg.enabled) {
      const n = FM.evalProp(fg.near, t), f = FM.evalProp(fg.far, t);
      const near = isFinite(n) ? n : 0, far = isFinite(f) ? f : (H * 2);
      out.fog = { color: fg.color || '#ffffff', near: near, far: (far === near ? near + 1 : far) };
    }
    return out;
  };
  // How much this layer is out of focus, 0..1 — distance from the focus plane past the sharp zone.
  function camDefocus(layer, t) {
    if (!_camLens || !_camLens.focus || !layer || !layer.transform) return 0;
    const zz = layer.transform.z != null ? FM.evalProp(layer.transform.z, t) : 0;
    if (!isFinite(zz)) return 0;
    const f = _camLens.focus;
    const off = Math.abs(zz - f.d) - f.r;
    if (off <= 0) return 0;                              // inside the sharp zone
    return Math.min(1, off / Math.max(1, f.r * 3));      // fully defocused three DOF widths out
  }
  // How much fog sits over this layer, 0..1 — its depth between the near and far planes.
  function camFogAmt(layer, t) {
    if (!_camLens || !_camLens.fog || !layer || !layer.transform) return 0;
    const zz = layer.transform.z != null ? FM.evalProp(layer.transform.z, t) : 0;
    if (!isFinite(zz)) return 0;
    const g = _camLens.fog;
    return Math.max(0, Math.min(1, (zz - g.near) / (g.far - g.near)));
  }
  // ---- group units: a group with anything VISUAL of its own (masking, effects, opacity, blend,
  // shadow) is composited as ONE flattened unit, so all 152 effects / blending / presets act on the
  // group exactly like on a single layer. Plain transform-only groups keep the cheap per-member path.
  function groupNeedsUnit(g, t) {
    if (g.maskGroup) return true;
    if (g.fillMode && g.fillMode !== 'none') return true;   // fill recolours the flattened silhouette
    if (g.effects && g.effects.some(e => e.enabled !== false)) return true;
    if (g.blendMode && g.blendMode !== 'normal') return true;
    if (g.shadow && g.shadow.enabled) return true;
    if (g.stroke && g.stroke.enabled && (FM.isAnimated(g.stroke.width) || (g.stroke.width || 0) > 0)) return true;   // border around the silhouette
    const cg = g.colorGrade;
    if (cg && ((cg.hue || 0) !== 0 || (cg.sat != null && Math.abs(cg.sat - 1) > 1e-3) || (cg.lift || 0) !== 0 || (cg.gamma != null && Math.abs(cg.gamma - 1) > 1e-3) || (cg.gain != null && Math.abs(cg.gain - 1) > 1e-3))) return true;
    const op = g.transform ? FM.evalProp(g.transform.opacity, t) : 1;
    if (op < 0.999 || (FM.isAnimated && FM.isAnimated(g.transform && g.transform.opacity))) return true;
    return false;
  }
  function collectGroupUnits(scene, t) {
    let map = null;
    const units = [];
    for (const g of scene.layers) {
      if (g.type !== 'group' || !g.visible || !groupNeedsUnit(g, t)) continue;
      const members = [];
      const seen = new Set();
      (function walk(gid) {
        // v5.06 gave FM.groupBounds and FM.groupDescendants this guard and missed THIS walk, which is
        // the one that runs per unit-group PER FRAME. On a document that already carried a parent
        // cycle it still recursed until the stack blew — measured on v5.72: renderScene AND refreshAll
        // both died here (compositor.js:6987), load() threw inside its promise, and the project stayed
        // exactly as unopenable as before the fix. A cycle must degrade, never take the app with it.
        if (seen.has(gid)) return;
        seen.add(gid);
        scene.layers.forEach(l => { if (l.parent === gid) { members.push(l); if (l.type === 'group') walk(l.id); } });
      })(g.id);
      const drawable = members.filter(l => l.type !== 'group' && l.type !== 'camera' && l.type !== 'adjustment' && l.type !== 'null');
      if (!drawable.length) continue;
      // masking needs a mask + at least one clipped member; effects-only units work from 1 member
      let maskId = null;
      if (g.maskGroup && drawable.length >= 2) {
        let mask = drawable[0], mi = scene.layers.indexOf(drawable[0]);
        drawable.forEach(l => { const idx = scene.layers.indexOf(l); if (idx < mi) { mi = idx; mask = l; } });
        maskId = mask.id;
      }
      units.push({ group: g, memberIds: new Set(members.map(l => l.id)), maskId: maskId, drawn: false, depth: 0 });
    }
    if (!units.length) return null;
    /* NESTING. A group inside another group is a unit in its own right, and both of them own the same
     * leaves — `walk` above is recursive, so an outer unit's memberIds already contains every
     * descendant. Claiming those leaves first-come by scene order is what broke nested groups: the
     * outer unit took them and the inner one was never drawn (its opacity/effects/blend silently
     * dropped), or, in the reversed scene order that Edit group → Add → Group produces, the inner
     * unit took them and the outer loop drew the same leaves a second time on top.
     *
     * Depth fixes both, and is also the plate index. Two units at the SAME depth are never alive at
     * once — a sibling is fully flattened and blitted before the next one starts — so a plate per
     * depth is exactly enough, and needs no counter the way _cfPool and _pfPool do. */
    const byId = {};
    scene.layers.forEach(l => { byId[l.id] = l; });
    const unitByGroup = {};
    units.forEach(u => { unitByGroup[u.group.id] = u; });
    units.forEach(u => {
      let d = 0, p = byId[u.group.parent], n = 0;
      while (p && n++ < 64) { if (unitByGroup[p.id]) d++; p = byId[p.parent]; }   // n: the same parent-cycle guard `walk` carries
      u.depth = d;
    });
    const innerOf = {};      // the DEEPEST unit holding this id — the one that actually draws it
    map = {};                // the SHALLOWEST — the one renderScene dispatches, so the whole nest goes down as one
    units.forEach(u => u.memberIds.forEach(id => {
      if (!innerOf[id] || u.depth > innerOf[id].depth) innerOf[id] = u;
      if (!map[id] || u.depth < map[id].depth) map[id] = u;
    }));
    units.forEach(u => { u.innerOf = innerOf; });
    return map;
  }
  const _mgPool = [];   // one { A, B } per NESTING DEPTH — see collectGroupUnits for why depth is the right index
  /* Flatten a group unit into the `_flat` proxy that carries the group's own effects/opacity/blend.
   * Split out of drawGroupUnit so the backdrop pass can reach a fill that lives on the GROUP: that
   * fill is built from the flattened pixels, so there has to be something to flatten before the
   * layer loop gets here. Groups that do not carry Fill Behind are flattened exactly once, as
   * before; one that does is flattened twice per frame, which is the price of an opt-in effect. */
  function buildGroupUnit(ctx, u, t, scene) {
    const P = scene.project;
    const _d = u.depth || 0;
    if (!_mgPool[_d]) _mgPool[_d] = { A: document.createElement('canvas'), B: document.createElement('canvas') };
    const _mgA = _mgPool[_d].A, _mgB = _mgPool[_d].B;
    /* THE PLATE LIVES ON THE TARGET'S PIXEL GRID, not the project's — the same rule the camera plate
     * follows a few lines into renderScene, and for the identical reason. These two were allocated at
     * exactly P.width x P.height and never stamped with __fmRS, so baseT() drew into them at 1:1 and
     * plateScale() read 1 for anything nested inside: a group was rasterised at FULL project
     * resolution and then thrown away down to the preview's size in the blit.
     * On the phone report in queue 202 — a 3024x4032 project (12.2 MEGAPIXELS, inherited from an
     * imported photo) previewing into a 762k-pixel canvas — that is SIXTEEN TIMES the pixels needed,
     * allocated, cleared and drawn every frame, per group. Even an ordinary 1080x1920 comp on a phone
     * previews at about 0.6, so it was ~3x there. Export is unaffected: an export canvas is exactly
     * project-sized, so ps is 1 and every number below is what it always was. */
    const ps = plateScale(ctx);
    const GW = Math.max(1, Math.round(P.width * ps)), GH = Math.max(1, Math.round(P.height * ps));
    // Skip the full-frame realloc when the dims are unchanged — this fires per group, per frame. _mgA is
    // cleared just below; _mgB is cleared before its only use (mask branch), so the buffers stay correct.
    if (_mgA.width !== GW || _mgA.height !== GH) { _mgA.width = GW; _mgA.height = GH; }
    if (_mgB.width !== GW || _mgB.height !== GH) { _mgB.width = GW; _mgB.height = GH; }
    _mgA.__fmRS = ps; _mgA.__fmOX = 0; _mgA.__fmOY = 0;
    _mgB.__fmRS = ps; _mgB.__fmOX = 0; _mgB.__fmOY = 0;
    const a = _mgA.getContext('2d');
    baseT(a); a.clearRect(0, 0, P.width, P.height);
    a.globalAlpha = 1; a.globalCompositeOperation = 'source-over'; a.filter = 'none';
    /* No Fill Behind is painted onto this plate — not the group's, not a member's. renderScene's
     * backdrop pass has already put every fill in the frame down on the background, and drawLayer's
     * own dispatch is gone, which is what keeps the member draws below from putting one here. A
     * frame-sized opaque fill on THIS plate is what made the whole flattened unit opaque edge to
     * edge, so that the unit's own blit then erased everything under the group. */
    /* Per BUILD, not per frame. The fill-behind pass flattens some units before the main layer loop
     * does, and a flag living on the unit would make the main loop's rebuild skip every nested unit
     * the earlier pass had already drawn — the group would come out empty. */
    const drawnHere = new Set();
    for (let i = scene.layers.length - 1; i >= 0; i--) {   // members bottom→top, minus the mask itself
      const L = scene.layers[i];
      if (!u.memberIds.has(L.id) || L.id === u.maskId) continue;
      /* A nested group that carries visual state of its own is composited as its own flattened unit
       * and then skipped wholesale — its leaves are in OUR memberIds too, and drawing them here as
       * well is the double-composite half of this bug. It goes down at the z-slot of its bottom-most
       * member, which is the same convention renderScene uses for a top-level unit. */
      const own = u.innerOf && u.innerOf[L.id];
      if (own && own !== u) {
        if (!drawnHere.has(own.group.id)) { drawnHere.add(own.group.id); drawGroupUnit(a, own, t, scene); }
        continue;
      }
      if (L.type === 'group') continue;   // a group with nothing visual of its own rasterises nothing
      // An ADJUSTMENT member grades the unit's buffer at its z-slot (the members below it, already
      // accumulated) — drawLayer no-ops for adjustments, so without this branch a grade inside any
      // flattened group silently stopped applying the moment the group gained opacity/effects/blend.
      if (L.type === 'adjustment') { if (FM.isLayerVisibleAt(L, t)) applyAdjustment(a, L, t, scene); continue; }
      drawLayer(a, L, t, scene);
    }
    const maskLayer = u.maskId ? scene.layers.find(l => l.id === u.maskId) : null;
    if (maskLayer && FM.isLayerVisibleAt(maskLayer, t)) {   // hidden mask → members show unclipped
      const b = _mgB.getContext('2d');
      baseT(b); b.clearRect(0, 0, P.width, P.height);
      b.globalAlpha = 1; b.globalCompositeOperation = 'source-over'; b.filter = 'none';
      drawLayer(b, maskLayer, t, scene);
      a.globalCompositeOperation = 'destination-in';
      a.drawImage(_mgB, 0, 0, P.width, P.height);   // `a` is in PROJECT units (baseT), the plate is in target px
      a.globalCompositeOperation = 'source-over';
    }
    // Hand the flattened unit back through drawLayer as a '_flat' proxy carrying the GROUP's own
    // effects/opacity/blend/shadow — the entire effect pipeline (CSS filters, pixel, warp, canvas/3D)
    // then applies to the group exactly as it would to a single layer.
    const g = u.group;
    // Group FILL: recolour the flattened silhouette (source-atop) with the group's solid/gradient/
    // media fill — same behaviour as a fill on a single layer, applied to the whole unit.
    const gFill = FM.fillModeOf(g);
    if (gFill !== 'none' && !(gFill === 'media' && !g.fillImage)) {
      a.save();
      a.globalCompositeOperation = 'source-atop';   // paintFillInPath handles fillOpacity itself
      a.beginPath(); a.rect(0, 0, P.width, P.height);
      paintFillInPath(a, g, t, 0, 0, P.width, P.height);
      a.restore();
    }
    _mgA._fmGen = ++_gen;   // unit pixels change every frame — key downstream memos (gradeCanvas) off a generation
    const tmp = FM.makeLayer('_flat', { name: g.name, x: 0, y: 0 });
    tmp.id = g.id + ':flat';   // STABLE id per group — temporal effects (motionflow) key their cache on it
    tmp._canvas = _mgA;
    tmp._canvasW = P.width; tmp._canvasH = P.height;   // the plate is target-scaled; this is the box it stands for
    tmp.start = t - 1; tmp.duration = 2;   // always inside its window at time t
    tmp._clipStart = g.start || 0;   // real clip start for effect clocks — tl from tmp.start would be a CONSTANT 1, freezing every time-driven effect (spin/wiggle/particles…) on a group
    tmp.effects = g.effects || [];
    // group BORDER = the existing alpha-outline 'stroke' effect run on the flattened unit
    const gbw = (g.stroke && g.stroke.enabled) ? (FM.evalProp(g.stroke.width, t) || 0) : 0;
    if (gbw > 0) {
      tmp.effects = tmp.effects.concat([{ type: 'stroke', enabled: true, params: { width: gbw, color: FM.evalProp(g.stroke.color, t) || '#ffffff' } }]);
    }
    tmp.blendMode = g.blendMode || 'normal';
    if (g.shadow) tmp.shadow = g.shadow;
    if (g.colorGrade && gFill === 'none') tmp.colorGrade = g.colorGrade;   // grade never shifts a picked fill colour
    tmp.transform.anchorX = 0; tmp.transform.anchorY = 0;
    tmp.transform.opacity = (g.transform && g.transform.opacity != null) ? g.transform.opacity : 1;
    return tmp;
  }
  /* Suite seam: what the two target-scaled plates actually got allocated at. There is no other way to
     see it — the pools are private — and the whole point of the change is a SIZE, not a timing, so it
     has to be assertable without a stopwatch. */
  FM._platePixels = function () {
    return {
      group: _mgPool.map(function (p) { return (p && p.A) ? [p.A.width, p.A.height] : null; }),
      blendMask: _blendMaskCv ? [_blendMaskCv.width, _blendMaskCv.height] : null
    };
  };
  function drawGroupUnit(ctx, u, t, scene) {
    drawLayer(ctx, buildGroupUnit(ctx, u, t, scene), t, scene);
  }

  /* The camera transforms to blit the plate under, or null for "just draw it once".
   *
   * Returns null whenever the result would be the sharp frame anyway — switched off, or the camera has
   * not moved enough to see. That keeps blur-on byte-identical to blur-off on a still camera, which is
   * the same bargain drawMotionBlur makes and the reason it is safe to leave on.
   * "Enough to see" is measured in DEVICE pixels at the corner of the frame, so it accounts for a
   * ZOOM or a ROTATION as well as a pan — a dolly that moves no pixel at the centre still smears at the
   * edges, and a threshold on x/y alone would miss both. */
  function camBlurSlices(cam, t, scene, ctx, camAt) {
    const mb = cam && cam.motionBlur;
    if (!mb || !mb.enabled) return null;
    const P = (scene && scene.project) || null; if (!P) return null;
    const _num = (v, d) => { const n = FM.evalProp(v, t); return isFinite(n) ? n : d; };
    const fps = P.fps || 30;
    const dt = Math.max(0, Math.min(1, _num(mb.shutter, 0.5))) / fps;
    if (!(dt > 0)) return null;
    const maxN = Math.max(2, Math.min(32, Math.round(_num(mb.samples, 8))));
    const a = camAt(t - dt / 2), b = camAt(t + dt / 2);
    // Where a frame CORNER lands under each end of the shutter — the honest measure of visible travel.
    const corner = (k, px, py) => {
      const dx = px - k.x, dy = py - k.y, c = Math.cos(k.rot), s = Math.sin(k.rot);
      return { x: P.width / 2 + k.zoom * (dx * c - dy * s), y: P.height / 2 + k.zoom * (dx * s + dy * c) };
    };
    let travel = 0;
    [[0, 0], [P.width, 0], [0, P.height], [P.width, P.height]].forEach(pt => {
      const p1 = corner(a, pt[0], pt[1]), p2 = corner(b, pt[0], pt[1]);
      travel = Math.max(travel, Math.hypot(p2.x - p1.x, p2.y - p1.y));
    });
    const ps = plateScale(ctx);
    if (travel * ps < 0.75) return null;                      // nothing anyone could see
    const N = Math.max(2, Math.min(maxN, Math.ceil(travel * ps / 1.5)));   // ~1.5 device px per slice keeps the trail continuous
    const out = [];
    for (let i = 0; i < N; i++) out.push(camAt(t - dt / 2 + (dt * i) / (N - 1)));
    return out;
  }
  FM._camBlurSlices = camBlurSlices;   // suite seam

  /* ⚠️ THE LAST INSTANT OF A CLIP IS STILL THE CLIP (queue 549). Ezra, with two screenshots one frame
     apart — 00:03:119 fills the canvas, 00:04:00 is BLACK: *"when you go to the end of a layer you can't
     see it anymore… even if it wasn't the last thing it should still be visible when you're at the end
     of it"*.
     `FM.layerLocalTime` returns null for `t >= start + duration` — a half-open window, which is the
     correct convention: a 4s clip at 30fps owns frames 0-119 and frame 120 belongs to whatever comes
     next. Making it inclusive would put two adjacent clips on screen together for one frame, which is a
     worse bug than the one being fixed, and the entry says so.
     ⚠️ SO THE RULE IS NARROWER THAN "INCLUSIVE", AND IT IS EXACTLY HIS SENTENCE: an ending layer keeps
     the boundary instant only when NOTHING ELSE IS THERE TO TAKE IT. If another clip starts at that
     instant, something is on screen, the rule does not fire, and the cut behaves as it always has —
     the incoming clip owns the frame, as it should. It only fires where the alternative is an empty
     canvas: the end of the project, or a gap in the middle.
     Applied by nudging the TIME rather than by widening any layer's window, so nothing downstream needs
     to learn a new convention — layerLocalTime, the effect clocks and audio keep the single rule they
     already share. The nudge is 1e-4 s, far under one frame at any fps.
     ⚠️ APPLIED AT THE PREVIEW CALL SITE, **NOT** INSIDE renderScene — and an existing test caught me
     putting it there. The exporter renders through renderScene too, sampling `f / fps`, and those samples
     DO land exactly on a clip's end when the end falls on a frame boundary: a 2s clip started at 1s came
     out **61 frames instead of 60**. The suite named it in one line ("a clip occupies exactly its own
     frames — no flicker at either edge"), which is the test that exists precisely to catch a one-frame
     slip. So the export keeps the clean half-open rule and the FILE is unchanged; only the playhead you
     can park on an exact boundary gets the last instant. */
  function endInstantTime(scene, t) {
    const ls = (scene && scene.layers) || [];
    let endsHere = false;
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i];
      if (!l || l.visible === false) continue;
      const s0 = l.start || 0, e0 = s0 + (l.duration || 0);
      if (t >= s0 && t < e0) return t;                 // something is live — leave the cut alone
      if (!endsHere && Math.abs(t - e0) < 1e-6 && (l.duration || 0) > 0) endsHere = true;
    }
    return endsHere ? t - 1e-4 : t;
  }
  FM._endInstantTime = endInstantTime;   // suite seam: the real rule, not a copy of it

  FM.renderScene = function (ctx, scene, t) {
    /* ⚠️ SHOW THE ORDER YOU ARE DRAGGING TOWARDS (queue 502). Ezra: "when dragging a layer it doesn't
       live update." He is right, and it is by design rather than by accident: a reorder is DEFERRED —
       the timeline holds off every rebuild while the finger is down (a rebuild would destroy the
       captured handle) and `moveLayers` does not run until the drop. So the rows open a gap, and the
       PICTURE goes on showing the old stacking until you let go.
       MEASURED before the change: two overlapping squares, red over green; drag green above red and the
       centre pixel reads red, red, red — then green, only on release.
       The scene itself is deliberately NOT touched. `_dragOrderIds` is a view-only override applied to a
       SHALLOW COPY here, so nothing can be left reordered by a cancelled drag, and `moveLayers` still
       sees the untouched order at the drop and still writes exactly one history entry. */
    if (FM._dragOrderIds && scene && scene.layers && scene === FM.scene) {
      const byId = {};
      scene.layers.forEach(l => { byId[l.id] = l; });
      const reordered = [];
      for (let i = 0; i < FM._dragOrderIds.length; i++) { const L = byId[FM._dragOrderIds[i]]; if (L) reordered.push(L); }
      if (reordered.length === scene.layers.length) scene = Object.assign({}, scene, { layers: reordered });
    }
    const P = scene.project;
    // Supersample factor for THIS target: how many canvas pixels exist per project pixel. Export and
    // thumbnails hand us a canvas sized exactly to the project, so this is 1 and nothing changes.
    // A caller that is cropping (the zoomed preview) stamps the canvas itself and sets __fmCrop —
    // its scale can't be derived from the canvas size, because the canvas holds only part of the
    // comp. Everyone else (export, thumbnails, effect plates) gets it derived, which is 1 for a
    // canvas sized exactly to the project.
    if (!ctx.canvas.__fmCrop) {
      const RS = (P.width > 0 && ctx.canvas.width) ? (ctx.canvas.width / P.width) : 1;
      ctx.canvas.__fmRS = (RS > 0 && isFinite(RS)) ? RS : 1;
      ctx.canvas.__fmOX = 0; ctx.canvas.__fmOY = 0;
    }
    const cam = scene.layers.find(l => l.type === 'camera' && l.visible !== false && FM.isLayerVisibleAt(l, t));
    let target = ctx;
    if (cam) {
      /* The camera's plate lives on the TARGET's pixel grid, not the project's — the same rule
         drawManualBlendLayer, the Copy Background snapshot and (since v5.10) adjustment layers all
         follow. Allocated at exactly P.width x P.height and never stamped, it meant plateScale() read
         an undefined __fmRS on it and returned 1, so INSIDE a camera scene the adaptive playback
         quality tier did nothing at all — every effect length behaved as though the preview were 1:1
         — and a zoomed preview could never supersample, so the canvas went soft the moment you zoomed
         in and stopped matching the export. Capped at 2x because beyond that a supersampled plate on
         a 1080x1920 project costs tens of megapixels for detail nobody can see. */
      const _camRs = Math.max(0.1, Math.min(2, ctx.canvas.__fmRS || 1));
      const _cw = Math.max(1, Math.round(P.width * _camRs)), _ch = Math.max(1, Math.round(P.height * _camRs));
      if (!_camCv) _camCv = document.createElement('canvas');
      if (_camCv.width !== _cw || _camCv.height !== _ch) { _camCv.width = _cw; _camCv.height = _ch; }   // cleared below
      _camCv.__fmRS = _camRs; _camCv.__fmOX = 0; _camCv.__fmOY = 0;
      target = _camCv.getContext('2d');
      // Stash the camera's evaluated pan (== what the composite below subtracts) + z-dolly, so the layer
      // loop's applyLayerTransform can add per-depth parallax. Cleared right after the loop so a drawLayer
      // outside a camera scene (thumbnails/export of a non-camera comp) never sees a stale offset.
      // Route through the behavior resolver: a Wiggle/Oscillate/Audio-drive on the CAMERA is the
      // one-tap whole-scene shake, and the stash must carry the SHAKEN pan so z≠0 layers parallax
      // against the shake too (depth shake — the far background lags the slam). Pass-through when the
      // camera has no behaviors.
      const _ct = cam.transform, _bv = FM.behaviorValue;
      const _cpx = _bv ? _bv(cam, 'x', FM.evalProp(_ct.x, t), t) : FM.evalProp(_ct.x, t);
      const _cpy = _bv ? _bv(cam, 'y', FM.evalProp(_ct.y, t), t) : FM.evalProp(_ct.y, t);
      const _cpz = _ct.z != null ? FM.evalProp(_ct.z, t) : 0;
      // Parallax is driven by the camera's DISPLACEMENT FROM THE FRAME CENTRE, not by its absolute
      // position. Stashing the absolute value gave every z != 0 layer a constant DC offset of
      // centre*(1 - pscale) — so merely ADDING a camera, before touching it, threw the whole scene's
      // depth out: the vanishing point sat at the frame's bottom-right corner (2cx, 2cy) instead of
      // the middle. Measured at 1080x1920 with a camera at rest: a z=-1000 layer jumped 190px left
      // and 338px up, z=+1000 jumped 111 right and 198 down, every value matching centre*(1-pscale)
      // to under half a pixel. The camera's own composite already centres on (cx, cy), so the pan
      // that the layer loop should parallax against is the offset from there, and a camera parked at
      // the centre must contribute exactly nothing.
      const _ccx = P.width / 2, _ccy = P.height / 2;
      _camParallax = { x: isFinite(_cpx) ? _cpx - _ccx : 0, y: isFinite(_cpy) ? _cpy - _ccy : 0, z: isFinite(_cpz) ? _cpz : 0 };
      _camLens = FM.cameraLens(cam, t, P);
    } else {
      _camParallax = null;
      _camLens = null;
    }
    target.save();
    baseT(target);
    target.clearRect(0, 0, P.width, P.height);
    if (!cam && sceneBg(P)) {   // no camera: the plate IS the frame, so a plain fill is the background
      target.fillStyle = sceneBg(P);
      target.fillRect(0, 0, P.width, P.height);
    } else if (cam && sceneBg(P)) {
      /* WITH a camera the background must stay FIXED on screen — Ezra: "the background is usually one
         solid colour so would you even notice the panning? Keep the background unaffected." It is
         painted on the real canvas below for exactly that reason. But painting it ONLY there meant
         nothing inside the camera's plate could see it: a blend mode had nothing to blend against and
         an adjustment layer had nothing to grade, so both silently stopped working the moment a camera
         existed — two separate HIGH findings from the camera audit, one cause.
         So it goes into the plate as well, INVERSE-MAPPED: the quad filled here is the screen
         rectangle pushed back through the camera's transform, so once the composite applies that
         transform the fill lands exactly over the frame and does not move when the camera pans. Same
         colour as the real-canvas fill underneath it, so there is nothing to see — the whole point is
         what the layers above it can now blend and grade against. */
      const _bc = cameraFrameQuad(cam, t, P);
      if (_bc) {
        target.save();
        target.setTransform(1, 0, 0, 1, 0, 0);
        baseT(target);
        target.fillStyle = sceneBg(P);
        target.beginPath();
        target.moveTo(_bc[0][0], _bc[0][1]);
        for (let qi = 1; qi < _bc.length; qi++) target.lineTo(_bc[qi][0], _bc[qi][1]);
        target.closePath();
        target.fill();
        target.restore();
      }
    }
    // GROUP units (masking / effects / opacity / blend): members composite as ONE flattened unit,
    // drawn at the z-slot of the group's bottom-most member so stacking stays correct.
    const memberToUnit = collectGroupUnits(scene, t);
    const soloActive = scene.layers.some(l => l.solo);   // if any layer is soloed, only draw soloed ones
    /* ISOLATE — a VIEW-ONLY override driven by the ⧉ layers button. Ezra: "make sure you dont actually
       make it move on the timeline at all, this shouldnt change anything but just be its own little
       tool to help you visualise stuff." So it lives here, in the draw, and touches nothing in the
       scene: no layer.visible, no reordering, no history, no autosave. Two modes:
         1 — draw only this layer (everything else hidden)
         2 — draw everything, but draw THIS one last so it sits on top
       Mode 2 is skipped for a layer inside a group unit: those members composite as one flattened
       unit at the group's z-slot, so lifting one member out of it would change what the group IS,
       not just what order it draws in. */
    const _iso = (FM.isolate && FM.isolate.id && FM.isolate.mode && scene.layers.some(l => l.id === FM.isolate.id)) ? FM.isolate : null;
    const _isoTop = (_iso && _iso.mode === 2 && !(memberToUnit && memberToUnit[_iso.id]))
      ? scene.layers.find(l => l.id === _iso.id) : null;
    /* FILL BEHIND goes down HERE — on the background, under every layer in the stack. See
     * fillBehindPass and paintFillBehind: the fill is the layer's own blurred, blown-up copy, and
     * blitting it at the layer's own z is what erased everything below it. The filter below mirrors
     * the loop's skips exactly, so a fill only ever exists for a layer that is really about to draw:
     * solo, isolate and visibility all have to agree, or the frame gains a wash from a layer that is
     * not on screen. */
    const _fbUnits = new Set();
    fillBehindPass(target, scene, t, function (L) {
      if (soloActive && !L.solo) return null;
      if (_iso && _iso.mode === 1 && L.id !== _iso.id) return null;
      if (L.type === 'camera' || L.type === 'adjustment' || L.type === 'null') return null;
      const unit = memberToUnit && memberToUnit[L.id];
      if (unit) {
        /* A unit draws as ONE flattened plate, so there are two fills to find here and they are
         * built from different pixels: the GROUP's own, which needs the unit flattened first, and
         * each MEMBER's, which is built from that member alone. Both land on the frame's background
         * — a fill painted onto the group's plate instead turns the whole unit opaque edge to edge
         * and the unit's blit then erases everything below the group (see buildGroupUnit). The
         * group's is taken at the bottom-most member, the z-slot the loop draws the unit at, so two
         * units keep their order against each other. */
        const out = [];
        if (!_fbUnits.has(unit.group.id)) {
          _fbUnits.add(unit.group.id);
          if (FM.fillBehindFx(unit.group) && FM.isLayerVisibleAt(unit.group, t)) out.push(buildGroupUnit(target, unit, t, scene));
        }
        if (L.id !== unit.maskId && L.type !== 'group' && FM.isLayerVisibleAt(L, t)) out.push(L);
        return out;
      }
      if (L.type === 'group') return null;   // a group that is not a unit rasterises nothing of its own
      return FM.isLayerVisibleAt(L, t) ? L : null;
    });
    for (let i = scene.layers.length - 1; i >= 0; i--) {
      const L = scene.layers[i];
      if (soloActive && !L.solo) continue;
      if (_iso && _iso.mode === 1 && L.id !== _iso.id) continue;   // isolate: this layer alone
      if (_isoTop && L.id === _isoTop.id) continue;                // …drawn after the loop instead
      if (L.type === 'camera') continue;   // the camera drives the composite; it is never rasterized
      const unit = memberToUnit && memberToUnit[L.id];
      if (unit) { if (!unit.drawn) { unit.drawn = true; drawGroupUnit(target, unit, t, scene); } continue; }
      if (L.type === 'adjustment') { if (FM.isLayerVisibleAt(L, t)) applyAdjustment(target, L, t, scene); }
      else {
        if (FM.needsBgSnap(L) && FM.isLayerVisibleAt(L, t)) {   // grab the backdrop-so-far for Copy Background / Light Wrap
          if (!L._bgSnap || typeof L._bgSnap.getContext !== 'function') L._bgSnap = document.createElement('canvas');
          const _tw = target.canvas.width, _th = target.canvas.height;   // match the TARGET's pixels (may be supersampled), else the snapshot is a downscale
          if (L._bgSnap.width !== _tw || L._bgSnap.height !== _th) { L._bgSnap.width = _tw; L._bgSnap.height = _th; }
          const bs = L._bgSnap.getContext('2d');
          bs.setTransform(1, 0, 0, 1, 0, 0); bs.clearRect(0, 0, _tw, _th);
          try { bs.drawImage(target.canvas, 0, 0); } catch (e) {}
        }
        drawLayer(target, L, t, scene);
      }
    }
    // Isolate mode 2: the chosen layer goes on last, so it reads above everything without its real
    // position in FM.scene.layers changing by one index.
    if (_isoTop && FM.isLayerVisibleAt(_isoTop, t)) {
      if (_isoTop.type === 'adjustment') applyAdjustment(target, _isoTop, t, scene);
      else drawLayer(target, _isoTop, t, scene);
    }
    target.restore();
    _camParallax = null;   // parallax is scoped to the layer loop above only
    _camLens = null;
    if (cam) {
      const cx = P.width / 2, cy = P.height / 2;
      /* Behavior-resolved (same as the parallax stash above — the two MUST agree or depth layers shear
         off the shake): camera behaviors = whole-scene shake/drift with one tap. */
      const camAt = (tt) => {
        const tr = cam.transform, bv2 = FM.behaviorValue;
        return {
          zoom: Math.max(1e-3, (bv2 ? bv2(cam, 'scale', FM.evalProp(tr.scale, tt) || 1, tt) : (FM.evalProp(tr.scale, tt) || 1))),   // clamp so an overshoot/negative camera scale can't mirror or collapse the whole scene (#10)
          x: bv2 ? bv2(cam, 'x', FM.evalProp(tr.x, tt), tt) : FM.evalProp(tr.x, tt),
          y: bv2 ? bv2(cam, 'y', FM.evalProp(tr.y, tt), tt) : FM.evalProp(tr.y, tt),
          rot: ((bv2 ? bv2(cam, 'rotation', FM.evalProp(tr.rotation, tt) || 0, tt) : (FM.evalProp(tr.rotation, tt) || 0))) * Math.PI / 180,
        };
      };
      const putCam = (k) => { ctx.translate(cx, cy); ctx.scale(k.zoom, k.zoom); ctx.rotate(k.rot); ctx.translate(-k.x, -k.y); };
      ctx.save();
      baseT(ctx);
      ctx.clearRect(0, 0, P.width, P.height);
      if (sceneBg(P)) { ctx.fillStyle = sceneBg(P); ctx.fillRect(0, 0, P.width, P.height); }
      /* CAMERA MOTION BLUR, AND IT BELONGS EXACTLY HERE (queue 31b).
       *
       * A whip pan never smeared, and the measurement said why: layers do not render THROUGH the
       * camera. Every layer is drawn into one camera-space plate and the camera's transform is applied
       * once, to that whole plate, right here — so a layer's own matrix never moves when the camera
       * does, and the per-layer blur, which re-projects a layer through the change in ITS matrix,
       * has nothing to see. Doing it per layer would also double-count: the layer would be
       * re-projected by the camera delta and then this composite would apply the camera again on top.
       *
       * At the composite it is both correct and cheap: ONE plate, blitted N times under the camera
       * transform sampled across the shutter, whatever the layer count — instead of N passes per layer.
       * The plate's CONTENT is the frame at t, which is the same re-projection bargain the per-layer
       * blur makes: this smears camera movement, not movement inside the picture.
       * Shutter and sample conventions are drawMotionBlur's, deliberately, so the number means the
       * same thing in both places. */
      const slices = camBlurSlices(cam, t, scene, ctx, camAt);
      if (slices) {
        ctx.globalAlpha = 1 / slices.length;
        for (let i = 0; i < slices.length; i++) {
          ctx.save(); putCam(slices[i]); ctx.drawImage(_camCv, 0, 0, P.width, P.height); ctx.restore();
        }
        ctx.globalAlpha = 1;
      } else {
        putCam(camAt(t));
        // The plate is in its own device pixels now, so it is blitted back at PROJECT size — the
        // surrounding baseT + camera transform then map that to the screen exactly as before.
        ctx.drawImage(_camCv, 0, 0, P.width, P.height);   // camX,camY (scene point) lands at screen centre, scaled by zoom
      }
      ctx.restore();
    }
  };

  /* Draw a small fitted thumbnail of one layer's content into a canvas (layer list + timeline). */
  // Unscaled intrinsic size of a layer's content (text measured, media natural, null/fallback 100).
  // Media CROP rect, in SOURCE pixels. [another app]'s "Edit Shape" for a photo/video crops the visible frame
  // (it does NOT scale the content). Missing/partial crop → the full frame. Each field is animatable
  // (number or {kf}) so the crop can be keyframed. `full` flags an uncropped frame (fast path).
  FM.cropOf = function (layer, t) {
    const m = FM.media && FM.media.get(layer.id);
    const mw = m ? m.width : 0, mh = m ? m.height : 0;
    const c = layer.crop;
    // While the Free-Crop tool is open on this layer, show the WHOLE frame so you can re-crop from it.
    if (!c || !mw || !mh || layer._cropEditing) return { x: 0, y: 0, w: mw, h: mh, full: true };
    if (t == null) t = FM.time;
    const ev = (v, d) => (v == null ? d : FM.evalProp(v, t));
    let w = Math.max(1, Math.min(mw, ev(c.w, mw))), h = Math.max(1, Math.min(mh, ev(c.h, mh)));
    let x = Math.max(0, Math.min(mw - w, ev(c.x, 0))), y = Math.max(0, Math.min(mh - h, ev(c.y, 0)));
    return { x: x, y: y, w: w, h: h, full: (w >= mw - 0.5 && h >= mh - 0.5) };
  };

  /* Lay a text layer's string out into lines (v5.40).
   *
   * Text used to have no wrapping at all: four separate places did String(text).split('\n'), so a
   * long line just ran off the frame and the only way to break it was to type a newline. Ezra: "you
   * should be able to drag the border of the text to decide when the text wraps and stops going on
   * to the right." layer.wrapWidth is that border, in PROJECT px, and this is the one place that
   * knows about it — the draw pass, the alpha/footprint pass and layerSize all come through here, so
   * the picture and the selection box can never disagree about where the lines break.
   *
   * The ctx must already carry the layer's font AND letterSpacing, because measureText answers for
   * both; passing a bare context silently wraps at the wrong place rather than failing.
   *
   * A word wider than the whole column is broken by character. That is not the typographically nice
   * answer, but the alternative is one line quietly sticking out past the border the user just
   * dragged, which is the exact thing being fixed.
   */
  FM.textLines = function (ctx, layer, textSrc) {
    const src = String(textSrc == null ? '' : textSrc);
    const paras = src.split('\n');
    const ww = layer && Number(layer.wrapWidth);
    if (!isFinite(ww) || ww <= 0) return paras;

    // Re-wrapping every frame is wasted work — the inputs only change when someone edits the layer.
    // The '_' prefix keeps this out of save/undo (see FM.jsonReplacer). TWO slots, not one: the draw
    // pass and layerSize call in with different letter-spacing (the draw pass has been through
    // applyTextEffects), so a single slot would miss on every call and cache nothing at all.
    /* ⚠️ WORD SPACING BELONGS IN THIS KEY. measureText answers for it exactly as it does for letter
       spacing, so leaving it out means a layer whose ONLY change is word spacing keeps the wrapping it
       had — the lines break in the old places and the fix reads as doing nothing. */
    const key = src + ' ' + ww + ' ' + ctx.font + ' ' + (ctx.letterSpacing || '') + ' ' + (ctx.wordSpacing || '');
    const cache = layer ? (layer._wrapCache || (layer._wrapCache = [])) : null;
    if (cache) { for (let i = 0; i < cache.length; i++) if (cache[i].key === key) return cache[i].lines; }

    const out = [];
    const trim = s => s.replace(/\s+$/, '');
    const fits = s => ctx.measureText(s).width <= ww;
    // A run wider than the whole column: emit each full line it yields and hand back the remainder.
    // This has to be reachable for a word that STARTS a line as well as one that lands mid-line —
    // handling it only in the "does not fit after the current line" branch leaves a paragraph whose
    // very first word is over-long running straight off the frame.
    const chop = s => {
      while (trim(s).length > 1 && !fits(trim(s))) {
        const solid = trim(s);
        let cut = 1;
        while (cut < solid.length && fits(solid.slice(0, cut + 1))) cut++;
        out.push(solid.slice(0, cut));
        s = solid.slice(cut) + s.slice(solid.length);
      }
      return s;
    };
    paras.forEach(para => {
      if (para === '') { out.push(''); return; }
      // Keep the whitespace with the word it follows, so runs of spaces survive the round trip.
      const words = para.match(/\S+\s*/g) || [para];
      let line = '';
      words.forEach(w => {
        if (line === '') { line = chop(w); return; }
        if (fits(trim(line + w))) { line += w; return; }
        out.push(trim(line));
        line = chop(w);
      });
      out.push(trim(line));
    });
    if (cache) { cache.unshift({ key: key, lines: out }); if (cache.length > 2) cache.length = 2; }
    return out;
  };

  let _measCanvas = null, _measCtx = null;
  function measureCtx() {
    if (!_measCtx) { _measCanvas = document.createElement('canvas'); _measCtx = _measCanvas.getContext('2d'); }
    return _measCtx;
  }

  FM.layerSize = function (layer) {
    // A cropped media layer's on-screen frame is the CROP size, so the selection box / hit-test / anchor
    // all wrap the visible crop, not the full source.
    if ((layer.type === 'video' || layer.type === 'image') && layer.crop) {
      const cr = FM.cropOf(layer, FM.time);
      if (cr && cr.w) return { w: cr.w, h: cr.h };
    }
    if (layer.type === 'text') {
      // ONE measuring context for the life of the page, not one per call. layerSize() is called from
      // canvas-edit's update(), which render() calls every frame, so a selected text layer was
      // allocating a fresh canvas AND a fresh 2D context 60 times a second — measured at exactly
      // 1.00 canvases per rendered frame with a text layer selected, 0.00 with a shape. It is
      // garbage rather than a leak, but it is garbage generated by the frame loop. Same singleton
      // pattern as _ckCanvas / _lkCanvas / _grCanvas above. (#123)
      const c = measureCtx();
      c.font = (layer.italic ? 'italic ' : '') + (layer.bold ? '700 ' : '') + (layer.fontSize || 96) + 'px ' + (layer.fontFamily || 'sans-serif');
      // A caption track sets layer.text='' and moves the visible text into layer.captions, so measuring
      // layer.text alone gives a 10px box that the hit-test/selection/align all read wrong. Measure the
      // widest caption (and its line count) instead, falling back to layer.text when there are none. (#4)
      const strs = (layer.captions && layer.captions.length) ? layer.captions.map(cap => cap.text || '') : [layer.text || ''];
      if ('letterSpacing' in c) c.letterSpacing = (layer.letterSpacing || 0) + 'px';   // measureText answers for it; wrapping must too
      let w = 10, maxLines = 1;
      strs.forEach(s => { const lines = FM.textLines(c, layer, s); maxLines = Math.max(maxLines, lines.length); lines.forEach(l => { w = Math.max(w, c.measureText(l).width); }); });
      // With a wrap width set, the box IS the column the user dragged — not the widest line that
      // happens to be in it. Otherwise the border would jump inwards the moment a long word left.
      const ww = Number(layer.wrapWidth);
      if (isFinite(ww) && ww > 0) w = ww;
      return { w: w, h: Math.max(10, maxLines * (layer.fontSize || 96) * (layer.lineHeight || 1.15)) };
    }
    if (layer.type === 'null') return { w: 100, h: 100 };
    if (layer.type === 'shape') return { w: layer.shapeW || 400, h: layer.shapeH || 300 };
    const m = FM.media.get(layer.id);
    return { w: m ? m.width : 100, h: m ? m.height : 100 };
  };

  // Approximate world bbox of a group's members (ignores rotations — good enough for the canvas
  // selection box + hit-test, which previously showed a meaningless 100px box at the group's 0,0).
  FM.groupBounds = function (group, scene, t) {
    const gx = FM.evalProp(group.transform.x, t) || 0, gy = FM.evalProp(group.transform.y, t) || 0;
    const gs = FM.evalProp(group.transform.scale, t) || 1;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, any = false;
    const seen = new Set();
    (function walk(gid, ox, oy) {
      if (seen.has(gid)) return;   // every other parent walk in the app carries a seen/hop guard; this
      seen.add(gid);               // one did not, so one bad group turned into an unopenable project.
      scene.layers.forEach(l => {
        if (l.parent !== gid) return;
        if (l.type === 'group') { walk(l.id, ox + (FM.evalProp(l.transform.x, t) || 0), oy + (FM.evalProp(l.transform.y, t) || 0)); return; }
        if (l.type === 'camera' || l.type === 'adjustment' || l.type === 'null') return;
        if (!FM.isLayerVisibleAt(l, t)) return;
        const s = FM.layerSize(l);
        const sc = FM.evalProp(l.transform.scale, t) || 1;
        const x = ox + FM.evalProp(l.transform.x, t), y = oy + FM.evalProp(l.transform.y, t);
        const w = s.w * sc / 2, h = s.h * sc / 2;
        any = true;
        minX = Math.min(minX, x - w); maxX = Math.max(maxX, x + w);
        minY = Math.min(minY, y - h); maxY = Math.max(maxY, y + h);
      });
    })(group.id, 0, 0);
    if (!any) return null;
    return { x: gx + ((minX + maxX) / 2) * gs, y: gy + ((minY + maxY) / 2) * gs, w: (maxX - minX) * gs, h: (maxY - minY) * gs };
  };

  FM.renderThumb = function (layer, canvas) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0a0c10';
    ctx.fillRect(0, 0, W, H);
    if (layer.type === 'text') {
      ctx.fillStyle = layer.color || '#fff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold ' + Math.round(H * 0.56) + 'px sans-serif';
      ctx.fillText('T', W / 2, H / 2 + 1);
      return;
    }
    if (layer.type === 'null') {
      ctx.strokeStyle = '#8b9bb4'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W / 2, 3); ctx.lineTo(W / 2, H - 3);
      ctx.moveTo(5, H / 2); ctx.lineTo(W - 5, H / 2);
      ctx.stroke();
      ctx.strokeRect(W / 2 - 5, H / 2 - 5, 10, 10);
      return;
    }
    if (layer.type === 'group') {   // folder glyph
      ctx.strokeStyle = '#9aa7bd'; ctx.lineWidth = 1.6;
      const fw = W * 0.6, fh = H * 0.52, fx = (W - fw) / 2, fy = (H - fh) / 2 + 2;
      ctx.beginPath();
      ctx.moveTo(fx, fy); ctx.lineTo(fx + fw * 0.36, fy); ctx.lineTo(fx + fw * 0.48, fy + fh * 0.24); ctx.lineTo(fx + fw, fy + fh * 0.24);
      ctx.lineTo(fx + fw, fy + fh); ctx.lineTo(fx, fy + fh); ctx.closePath(); ctx.stroke();
      return;
    }
    if (layer.type === 'adjustment') {
      ctx.fillStyle = '#9aa7bd'; ctx.strokeStyle = '#9aa7bd'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.min(W, H) / 2 - 4, -Math.PI / 2, Math.PI / 2); ctx.fill();   // half-filled circle
      ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.min(W, H) / 2 - 4, 0, Math.PI * 2); ctx.stroke();
      return;
    }
    if (layer.type === 'camera') {
      ctx.strokeStyle = '#9aa7bd'; ctx.fillStyle = '#9aa7bd'; ctx.lineWidth = 1.5;
      const bw = W * 0.42, bh = H * 0.34, bx = W / 2 - bw / 2, by = H / 2 - bh / 2;
      ctx.strokeRect(bx, by, bw, bh);                                   // camera body
      ctx.beginPath(); ctx.moveTo(bx + bw, H / 2 - bh * 0.28); ctx.lineTo(bx + bw + bw * 0.4, H / 2 - bh * 0.5); ctx.lineTo(bx + bw + bw * 0.4, H / 2 + bh * 0.5); ctx.lineTo(bx + bw, H / 2 + bh * 0.28); ctx.closePath(); ctx.fill();   // lens horn
      return;
    }
    if (layer.type === 'shape') {
      /* CONTAIN-FIT THE SHAPE'S OWN ASPECT (queue 211, the "stretched" half of his report).
       * This traced into the whole padded box, so the shape was scaled to the THUMBNAIL's aspect
       * instead of its own: a 26x12 box turned every layer into a ~2.2:1 lozenge, which is why he said
       * "they're like stretched and going out too far. Looks shit." A square shape came out as a wide
       * pill and a tall one came out as a wide pill too — the thumbnail said nothing true about the
       * layer's proportions.
       * The layer's on-canvas aspect IS shapeW:shapeH, because traceShapePath maps the normalized path
       * into exactly that box, so fitting those two numbers makes the thumbnail agree with the canvas.
       * Same fix as the add menu got in #159, for the same reason — that one reads FM.SHAPE_ASPECT
       * because it has no layer yet; here the layer already carries the numbers. */
      const pad = 6, bw = W - 2 * pad, bh = H - 2 * pad;
      const aw = Math.max(1, layer.shapeW || 400), ah = Math.max(1, layer.shapeH || 300);
      const fk = Math.min(bw / aw, bh / ah);
      const iw = aw * fk, ih = ah * fk;
      const ox = pad + (bw - iw) / 2, oy = pad + (bh - ih) / 2;   // centred in what is left over
      const mode = FM.traceShapePath(ctx, layer, ox, oy, iw, ih, FM.time || 0);
      if (mode === 'stroke') { ctx.strokeStyle = FM.evalProp(layer.fill, FM.time || 0) || '#fff'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke(); return; }
      const fmode = FM.fillModeOf(layer);
      // Outline-only: the CANVAS strokes this with layer.stroke.color, so the thumb has to as well —
      // it was using the (invisible) fill, which showed a colour the shape never actually renders.
      if (fmode === 'none') {
        const sc = (layer.stroke && layer.stroke.enabled && layer.stroke.color) || FM.evalProp(layer.fill, FM.time || 0) || '#8b9bb4';
        ctx.strokeStyle = sc; ctx.lineWidth = 2; ctx.stroke(); return;
      }
      if (fmode === 'media') {
        const fimg = getFillImage(layer);
        if (fimg && fimg.width) {
          ctx.save(); ctx.clip();
          const sc = Math.max(iw / fimg.width, ih / fimg.height), dw = fimg.width * sc, dh = fimg.height * sc;
          try { ctx.drawImage(fimg, ox + (iw - dw) / 2, oy + (ih - dh) / 2, dw, dh); } catch (e) {}
          ctx.restore(); return;
        }
      }
      ctx.fillStyle = (fmode === 'gradient' && layer.fillGradient) ? buildGradient(ctx, layer.fillGradient, { x: ox, y: oy, w: iw, h: ih }, FM.time || 0) : (FM.evalProp(layer.fill, FM.time || 0) || '#3a7bd5');
      ctx.fill();
      return;
    }
    const m = FM.media.get(layer.id);
    if (m && m.el) {
      // audio-only clips (mp3/wav ride the pictureless-video path, 0×0 picture) — music note, not a blank
      if (m.kind === 'video' && (!m.width || !m.height)) {
        ctx.strokeStyle = '#b39ddb'; ctx.fillStyle = '#b39ddb'; ctx.lineWidth = 1.6;
        const nx = W / 2 + 3, ny = H / 2 + 4;
        ctx.beginPath(); ctx.ellipse(nx - 5, ny + 3, 3.4, 2.6, -0.35, 0, Math.PI * 2); ctx.fill();   // note head
        ctx.beginPath(); ctx.moveTo(nx - 2, ny + 2); ctx.lineTo(nx - 2, ny - 9); ctx.stroke();       // stem
        ctx.beginPath(); ctx.moveTo(nx - 2, ny - 9); ctx.quadraticCurveTo(nx + 4, ny - 8, nx + 4, ny - 3); ctx.stroke();   // flag
        return;
      }
      if (m.kind === 'video' && m.el.readyState < 2) return;
      const mw = m.width || 1, mh = m.height || 1;
      const fit = Math.min(W / mw, H / mh);
      const dw = mw * fit, dh = mh * fit;
      try { ctx.drawImage(m.el, (W - dw) / 2, (H - dh) / 2, dw, dh); } catch (e) {}
    }
  };
})(window.FM);
