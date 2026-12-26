/* ═══════════════════════════════════════════════════════════════════════════════════════════════════
 * gl-color.js — the CSS colour filters, on the GPU, for devices that cannot run ctx.filter.
 *
 * WHY THIS EXISTS. Ezra, with a red square on his phone (queue 661): *"These effects still don't work
 * on mobile, this is probably the biggest issue you still haven't solved."* Seven tiles badged "no
 * change at this value" — and those seven are exactly the set the dead-effect probe can judge, so it
 * had called its ENTIRE domain dead. The badge also refutes itself: grayscale can only reach that
 * wording on a NON-grey pixel, and grayscale on a non-grey pixel must change it. The only way both
 * happen is that `ctx.filter` never applied.
 *
 * `js/compositor.js` has known this was possible for weeks — `ctxFilterOK()` renders a red pixel
 * through `grayscale(1)` and reads it back, because assigning an unsupported or invalid string to
 * `ctx.filter` is **silently ignored**: no throw, no warning, the draw just proceeds unfiltered. And
 * `FM.cssFxUnavailable()` was written to answer "which effects are dead on this device" and had no
 * callers at all. Saying so is v13.94. **This is the half that makes them WORK.**
 *
 * 🔑 THE SCOPE IS DELIBERATE AND IT IS THE WHOLE SAFETY ARGUMENT. This is a FALLBACK. It is consulted
 * only where `ctx.filter` is already proven not to work, so on every healthy device nothing changes,
 * nothing is measured, and no shader is ever compiled. A fallback cannot regress a path it never runs
 * on — which is the only responsible way to ship a fix for a device I cannot test on.
 *
 * WHAT IT COVERS: brightness · contrast · saturate · hue · grayscale · sepia · invert — the seven
 * COLOUR members of `FM.CSS_FX`, and precisely the seven on his screenshot. `blur` and `glow` are the
 * other two and are NOT here: both read neighbouring pixels, so they need a convolution and a second
 * pass rather than a per-pixel matrix. They are a separate piece of work and are honestly still dead
 * on such a device.
 *
 * THE MATHS IS THE CSS SPEC'S, not an approximation: the filter shorthand functions are defined as
 * colour matrices in sRGB, so a shader that applies the same matrices in the same order reproduces
 * them exactly rather than merely closely. The suite asserts that against the real `ctx.filter` on a
 * healthy machine, which is the only place both paths can be compared.
 * ═══════════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const FM = window.FM = window.FM || {};

  const VS = 'attribute vec2 p; varying vec2 uv;' +
             'void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';

  /* One shader, driven by a uniform matrix, rather than one program per effect stack. A colour filter
     chain composes: every op below is a 4x5 affine map on RGBA, and the product of the chain is one
     matrix. So the shader never changes and is compiled exactly once, however long the stack.
     ⚠️ …BUT ctx.filter CLAMPS AFTER EVERY FUNCTION (#986 batch 2 review), and one product clamps once, at the end. A
     chain that pushes past 1 before a later op — Contrast 1.6 then Sepia, Brightness then Contrast — came out a
     different picture: MEASURED against the real filter, Polaroid on an adjustment layer 0.53 of its own look, Acid
     Wash 0.72, Whiteout 0.43. So the chain is cut into SEGMENTS, each ending after an op that can leave [0,1], and
     the shader clamps between them — up to MAX_SEG of them, the product of each still one matrix. An op that cannot
     leave the range (grayscale, invert, saturate/brightness/contrast within 1) joins the next segment, which is the
     same picture: its clamp would have been a no-op. A plain one-segment chain is the arithmetic it always was.
     Each segment is THREE vec4 rows (the 3x3 row and its offset), not a mat4 + vec4: 25 uniform vectors for all eight
     rather than 41, because WebGL only promises 16 and a shader that fails to link takes the whole colour fallback
     with it. */
  const MAX_SEG = 8;
  const FS = [
    'precision highp float;',
    'varying vec2 uv;',
    'uniform sampler2D src;',
    'uniform vec4 rows[' + (3 * MAX_SEG) + '];',
    'uniform int nseg;',
    'void main(){',
    '  /* NOTE: 1.0 - uv.y. The framebuffer\'s origin is BOTTOM-left; texImage2D from a canvas puts the',
    '     image\'s FIRST row at v=0, i.e. the TOP. Sampling uv directly hands back a vertically',
    '     MIRRORED picture. Measured: the GPU\'s row 0 was the source\'s row 1, with the right',
    '     colour values in the wrong place. Exactly the flip gl-warp.js hit, in the other direction. */',
    '  vec4 c = texture2D(src, vec2(uv.x, 1.0 - uv.y));',
    '  /* NOTE: NO PREMULTIPLY MATHS HERE, AND THAT IS THE CORRECTION RATHER THAN THE SHORTCUT. The first',
    '     version divided by alpha on the way in and multiplied on the way out, reasoning that a canvas',
    '     stores premultiplied colour. It does, but UNPACK_PREMULTIPLY_ALPHA_WEBGL is false on the',
    '     upload and premultipliedAlpha is false on the framebuffer, so the texture is ALREADY',
    '     un-premultiplied and the output is expected un-premultiplied too. Dividing again scaled every',
    '     translucent pixel by 1/alpha and the matrix then clamped it flat.',
    '     MEASURED: grayscale of (255,205,0) at 40% alpha gave 102 where ctx.filter gives 200, and 102',
    '     is exactly the alpha, the fingerprint of a value driven past 1.0 and clamped. Opaque pixels',
    '     matched throughout, which is why only the translucent row disagreed. */',
    '  float a = c.a;',
    '  vec3 rgb = c.rgb;',
    '  for (int i = 0; i < ' + MAX_SEG + '; i++) {',
    '    if (i >= nseg) break;',
    '    vec4 r0 = rows[3 * i], r1 = rows[3 * i + 1], r2 = rows[3 * i + 2];',
    '    rgb = clamp(vec3(dot(r0.xyz, rgb) + r0.w, dot(r1.xyz, rgb) + r1.w, dot(r2.xyz, rgb) + r2.w), 0.0, 1.0);',
    '  }',
    '  gl_FragColor = vec4(rgb, a);',
    '}'
  ].join('\n');

  /* MEASURED, not read off a spec: CSS `blur(Npx)` and an feGaussianBlur of stdDeviation N do not
     agree across the specs, and the only answer that counts is what ctx.filter draws here. The suite
     compares the two paths and fails on a wrong value. */
  const BLUR_SIGMA = 1.0;
  const BLUR_FS = [
    'precision highp float;',
    'varying vec2 uv;',
    'uniform sampler2D src;',
    'uniform vec2 step;',
    'uniform float sigma;',
    'uniform int taps;',
    'uniform float flip;',
    /* #986 C24: 1 on the SECOND pass of a premultiplied blur (see `blur`'s opts) — divides the colour back out of
       the alpha. 0 everywhere else, which leaves the output exactly the expression it always was. */
    'uniform float unpremul;',
    'void main(){',
    '  vec2 base = vec2(uv.x, flip > 0.5 ? 1.0 - uv.y : uv.y);',
    '  vec2 st = vec2(step.x, flip > 0.5 ? -step.y : step.y);',
    '  float wsum = 0.0;',
    '  vec4 acc = vec4(0.0);',
    '  for (int i = -64; i <= 64; i++) {',
    '    if (i < -taps || i > taps) continue;',
    '    float fi = float(i);',
    '    float w = exp(-(fi * fi) / (2.0 * sigma * sigma));',
    '    acc += texture2D(src, base + st * fi) * w;',
    '    wsum += w;',
    '  }',
    '  vec4 o = acc / max(wsum, 1e-5);',
    '  if (unpremul > 0.5) o.rgb = o.a > 0.0 ? min(o.rgb / o.a, vec3(1.0)) : vec3(0.0);',
    '  gl_FragColor = o;',
    '}'
  ].join('\n');

  let _cv = null, _gl = null, _tex = null, _quad = null, _prog = null, _u = null, _dead = false;
  let _blurProg = null, _ub = null, _fb = null, _fbTex = null, _fbW = 0, _fbH = 0;
  const _stats = { gpu: 0, cpu: 0, compiled: 0, lost: 0, reason: '' };

  function reset() {
    _gl = null; _cv = null; _tex = null; _quad = null; _prog = null; _u = null;
    _blurProg = null; _ub = null; _fb = null; _fbTex = null; _fbW = 0; _fbH = 0;
  }

  function compileBlur(g) {
    if (_blurProg) return _blurProg;
    const sh = (type, src) => {
      const s2 = g.createShader(type); g.shaderSource(s2, src); g.compileShader(s2);
      if (!g.getShaderParameter(s2, g.COMPILE_STATUS)) throw new Error('blur shader: ' + g.getShaderInfoLog(s2));
      return s2;
    };
    const p = g.createProgram();
    g.attachShader(p, sh(g.VERTEX_SHADER, VS));
    g.attachShader(p, sh(g.FRAGMENT_SHADER, BLUR_FS));
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('blur link: ' + g.getProgramInfoLog(p));
    _blurProg = p;
    _ub = { src: g.getUniformLocation(p, 'src'), step: g.getUniformLocation(p, 'step'),
            sigma: g.getUniformLocation(p, 'sigma'), taps: g.getUniformLocation(p, 'taps'),
            flip: g.getUniformLocation(p, 'flip'), unpremul: g.getUniformLocation(p, 'unpremul') };
    _stats.compiled++;
    return p;
  }

  function gl() {
    if (_dead) return null;
    if (_gl) return _gl;
    try {
      _cv = document.createElement('canvas');
      /* premultipliedAlpha:false on BOTH ends, and UNPACK_PREMULTIPLY_ALPHA_WEBGL false to match, so
         the colour is un-premultiplied all the way through and the shader needs no alpha arithmetic at
         all — which is what the CSS filter functions are defined on. See the note in the shader for the
         measurement that settled it. */
      const opts = { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false };
      _gl = _cv.getContext('webgl2', opts) || _cv.getContext('webgl', opts);
      if (!_gl) { _dead = true; _stats.reason = 'no WebGL context'; return null; }
      _cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); _stats.lost++; reset(); }, false);
      _gl.pixelStorei(_gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      _gl.pixelStorei(_gl.UNPACK_FLIP_Y_WEBGL, false);
      _tex = _gl.createTexture();
      _gl.bindTexture(_gl.TEXTURE_2D, _tex);
      _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_WRAP_S, _gl.CLAMP_TO_EDGE);
      _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_WRAP_T, _gl.CLAMP_TO_EDGE);
      // LINEAR here, unlike gl-warp: this is a 1:1 blit with no coordinate mapping, so there is nothing
      // to resample and the filter choice never shows — but LINEAR is the safer default if it ever is.
      _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_MIN_FILTER, _gl.LINEAR);
      _gl.texParameteri(_gl.TEXTURE_2D, _gl.TEXTURE_MAG_FILTER, _gl.LINEAR);
      _quad = _gl.createBuffer();
      _gl.bindBuffer(_gl.ARRAY_BUFFER, _quad);
      _gl.bufferData(_gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), _gl.STATIC_DRAW);
      return _gl;
    } catch (e) { _dead = true; _stats.reason = String(e && e.message || e); return null; }
  }

  function compile(g) {
    if (_prog) return _prog;
    const sh = (type, src) => {
      const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error('colour shader: ' + g.getShaderInfoLog(s));
      return s;
    };
    const p = g.createProgram();
    g.attachShader(p, sh(g.VERTEX_SHADER, VS));
    g.attachShader(p, sh(g.FRAGMENT_SHADER, FS));
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('colour link: ' + g.getProgramInfoLog(p));
    _prog = p;
    _u = { src: g.getUniformLocation(p, 'src'), rows: g.getUniformLocation(p, 'rows'), nseg: g.getUniformLocation(p, 'nseg') };
    _stats.compiled++;
    return p;
  }

  /* ── THE MATRICES, straight from the CSS Filter Effects spec ────────────────────────────────────
   * Each op is a 3x3 linear map on RGB plus a 3-vector offset. They are multiplied together in stack
   * order so any chain costs one matrix, and a chain of ten is exactly as cheap as a chain of one.
   * ⚠️ ORDER MATTERS AND IS NOT COMMUTATIVE — grayscale then sepia is a different picture from sepia
   * then grayscale, which is the entire subject of queue 593/603 (his stack put the colour back). The
   * product is built in the same order ctx.filter would apply them. */
  function ident() { return { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], o: [0, 0, 0] }; }
  function mul(a, b) {   // apply a, then b
    const A = a.m, B = b.m, m = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      m[r * 3 + c] = B[r * 3] * A[c] + B[r * 3 + 1] * A[3 + c] + B[r * 3 + 2] * A[6 + c];
    }
    const o = [0, 0, 0];
    for (let r = 0; r < 3; r++) o[r] = B[r * 3] * a.o[0] + B[r * 3 + 1] * a.o[1] + B[r * 3 + 2] * a.o[2] + b.o[r];
    return { m: m, o: o };
  }
  // sRGB luminance coefficients, as the spec's grayscale/saturate matrices use them.
  const LR = 0.2126, LG = 0.7152, LB = 0.0722;
  function lerpToward(target, amt) {   // (1-amt)·identity + amt·target, the spec's own interpolation
    const I = ident().m, m = new Array(9);
    for (let i = 0; i < 9; i++) m[i] = I[i] * (1 - amt) + target[i] * amt;
    return { m: m, o: [0, 0, 0] };
  }

  function opMatrix(type, v) {
    const a = Number.isFinite(v) ? v : 1;
    switch (type) {
      case 'brightness': return { m: [a, 0, 0, 0, a, 0, 0, 0, a], o: [0, 0, 0] };
      case 'contrast': { const t = 0.5 - 0.5 * a; return { m: [a, 0, 0, 0, a, 0, 0, 0, a], o: [t, t, t] }; }
      case 'grayscale': return lerpToward([LR, LG, LB, LR, LG, LB, LR, LG, LB], Math.max(0, Math.min(1, a)));
      case 'sepia': return lerpToward([0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131], Math.max(0, Math.min(1, a)));
      case 'saturate': return { m: [
        LR + (1 - LR) * a, LG - LG * a, LB - LB * a,
        LR - LR * a, LG + (1 - LG) * a, LB - LB * a,
        LR - LR * a, LG - LG * a, LB + (1 - LB) * a], o: [0, 0, 0] };
      case 'invert': { const k = Math.max(0, Math.min(1, a)); return { m: [1 - 2 * k, 0, 0, 0, 1 - 2 * k, 0, 0, 0, 1 - 2 * k], o: [k, k, k] }; }
      case 'hue': {
        const r = (a || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        return { m: [
          0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
          0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
          0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072],
          o: [0, 0, 0] };
      }
      default: return null;   // blur and glow read neighbouring pixels — not a per-pixel matrix
    }
  }
  FM._glColorMatrix = opMatrix;   // suite seam: the arithmetic is asserted directly, not only through pixels

  /* CAN THIS OP LEAVE [0,1] for a colour inside it (#986 batch 2 review)? Then ctx.filter's clamp after it matters and
     the chain is cut there. The amounts are read exactly as opMatrix reads them. */
  function leavesRange(type, v) {
    const a = Number.isFinite(v) ? v : 1;
    switch (type) {
      case 'brightness': case 'saturate': return !(a >= 0 && a <= 1);
      case 'contrast': return !(Math.abs(a) <= 1);
      case 'sepia': return Math.max(0, Math.min(1, a)) > 0;    // its rows sum past 1: white goes to (1.35, 1.2, 0.94)
      case 'hue': return (a || 0) % 360 !== 0;
      default: return false;                                   // grayscale, invert: a mix of in-range values
    }
  }
  /* ops → the chain's segments, each one matrix; a clamp follows every segment (see FS). */
  function segmentsOf(ops) {
    const segs = [];
    let acc = null;
    for (let i = 0; i < ops.length; i++) {
      const om = opMatrix(ops[i].type, ops[i].value);
      if (!om) return null;
      acc = mul(acc || ident(), om);
      if (leavesRange(ops[i].type, ops[i].value)) { segs.push(acc); acc = null; }
    }
    if (acc) segs.push(acc);
    // more cuts than the shader holds: the last ones merge — one clamp for the tail, the old arithmetic there
    while (segs.length > MAX_SEG) { const b = segs.pop(); segs[segs.length - 1] = mul(segs[segs.length - 1], b); }
    return segs;
  }

  /* ops = [{type, value}, …] in stack order. Returns null for anything it cannot express, and the
     caller must then behave exactly as it did before — a partial answer would be worse than none. */
  FM.glColor = {
    supports: function (type) { return !!opMatrix(type, 1); },
    /* srcCanvas → a CANVAS carrying the filtered picture, ready for drawImage. Never an ImageData:
       the readback is what makes a GPU path slower than the thing it replaces. */
    apply: function (srcCanvas, W, H, ops) {
      if (FM._noGL) { _stats.cpu++; _stats.reason = 'disabled by FM._noGL'; return null; }
      if (!srcCanvas || !ops || !ops.length || !(W > 0) || !(H > 0)) { _stats.cpu++; return null; }
      for (let i = 0; i < ops.length; i++) {
        if (!opMatrix(ops[i].type, ops[i].value)) { _stats.cpu++; _stats.reason = 'unsupported op: ' + ops[i].type; return null; }
      }
      const segs = segmentsOf(ops);
      if (!segs || !segs.length) { _stats.cpu++; return null; }
      const g = gl();
      if (!g) { _stats.cpu++; return null; }
      try {
        if (g.isContextLost && g.isContextLost()) { reset(); _stats.cpu++; _stats.reason = 'context lost'; return null; }
        const p = compile(g);
        if (_cv.width !== W || _cv.height !== H) { _cv.width = W; _cv.height = H; }
        g.useProgram(p);
        g.bindBuffer(g.ARRAY_BUFFER, _quad);
        const loc = g.getAttribLocation(p, 'p');
        g.enableVertexAttribArray(loc);
        g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
        g.activeTexture(g.TEXTURE0);
        g.bindTexture(g.TEXTURE_2D, _tex);
        g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, srcCanvas);
        g.uniform1i(_u.src, 0);
        // each segment as three rows: (the 3x3's row r, its offset r) — see FS
        const RW = new Float32Array(12 * MAX_SEG);
        for (let s = 0; s < segs.length; s++) {
          const M = segs[s].m, o = segs[s].o;
          RW.set([M[0], M[1], M[2], o[0], M[3], M[4], M[5], o[1], M[6], M[7], M[8], o[2]], s * 12);
        }
        g.uniform4fv(_u.rows, RW);
        g.uniform1i(_u.nseg, segs.length);
        g.viewport(0, 0, W, H);
        g.drawArrays(g.TRIANGLES, 0, 3);
        _stats.gpu++;
        return _cv;
      } catch (e) { _stats.cpu++; _stats.reason = String(e && e.message || e); return null; }
    },
    /* ═══ BLUR — the eighth of the nine, and the one he uses (queue 661) ══════════════════════════
     * A Gaussian is NOT a colour matrix: it reads neighbouring pixels, so it needs two passes and a
     * place to put the first one. That is the whole reason it was left out of the matrix path rather
     * than bolted onto it.
     * SEPARABLE: a 2-D Gaussian is the same as a horizontal pass followed by a vertical one, which
     * turns an N×N kernel into 2N taps. At radius 20 that is 41 taps instead of 1,681.
     * ⚠️ THE RADIUS→SIGMA CONSTANT IS MEASURED, NOT LOOKED UP. The specs disagree with each other about
     * whether `blur(Npx)` means a standard deviation of N or of N/2, and the only answer that matters is
     * the one that matches what `ctx.filter` actually draws on this machine. The suite compares the two
     * and would fail on a wrong constant, so the number below is the one that agreed. */
    /* `opts.premul` (#986 C24): blur the PREMULTIPLIED picture, which is what ctx.filter's blur does. The default
       (off) blurs the straight colour, so a transparent neighbour pulls the colour toward black — invisible on the
       opaque layers the CSS-effect fallback was measured on, but a soft mask or a glow on transparency (Halation's
       highlight wash, Liquid Glass's frost edge, a feathered matte) comes out as a dark fringe that the real filter
       never draws. Off, every byte is what it was. */
    blur: function (srcCanvas, W, H, radiusPx, opts) {
      const premul = !!(opts && opts.premul);
      if (FM._noGL) { _stats.cpu++; return null; }
      if (!srcCanvas || !(W > 0) || !(H > 0) || !(radiusPx > 0.05)) { _stats.cpu++; return null; }
      const g = gl();
      if (!g) { _stats.cpu++; return null; }
      try {
        if (g.isContextLost && g.isContextLost()) { reset(); _stats.cpu++; return null; }
        const p = compileBlur(g);
        if (_cv.width !== W || _cv.height !== H) { _cv.width = W; _cv.height = H; }
        // A ping-pong target for the horizontal pass. Allocated once and resized with the canvas.
        if (!_fbTex) {
          _fbTex = g.createTexture();
          g.bindTexture(g.TEXTURE_2D, _fbTex);
          g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
          g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
          g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
          g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
          _fb = g.createFramebuffer();
        }
        if (_fbW !== W || _fbH !== H) {
          g.bindTexture(g.TEXTURE_2D, _fbTex);
          g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, W, H, 0, g.RGBA, g.UNSIGNED_BYTE, null);
          _fbW = W; _fbH = H;
        }
        const sigma = Math.max(0.2, radiusPx * BLUR_SIGMA);
        const taps = Math.min(64, Math.max(1, Math.ceil(sigma * 3)));
        g.useProgram(p);
        g.bindBuffer(g.ARRAY_BUFFER, _quad);
        const loc = g.getAttribLocation(p, 'p');
        g.enableVertexAttribArray(loc);
        g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
        g.uniform1i(_ub.src, 0);
        g.uniform1f(_ub.sigma, sigma);
        g.uniform1i(_ub.taps, taps);
        g.viewport(0, 0, W, H);

        // pass 1 — horizontal, source canvas → framebuffer texture
        g.bindFramebuffer(g.FRAMEBUFFER, _fb);
        g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, _fbTex, 0);
        g.activeTexture(g.TEXTURE0);
        g.bindTexture(g.TEXTURE_2D, _tex);
        if (premul) g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        try { g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, srcCanvas); }
        finally { if (premul) g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }   // the colour path relies on it staying off
        g.uniform2f(_ub.step, 1 / W, 0);
        g.uniform1f(_ub.flip, 1);      // the canvas upload is top-down; the framebuffer is not
        g.uniform1f(_ub.unpremul, 0);  // pass 1 stays premultiplied in the framebuffer
        g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
        g.drawArrays(g.TRIANGLES, 0, 3);

        // pass 2 — vertical, framebuffer texture → the visible canvas
        g.bindFramebuffer(g.FRAMEBUFFER, null);
        g.bindTexture(g.TEXTURE_2D, _fbTex);
        g.uniform2f(_ub.step, 0, 1 / H);
        g.uniform1f(_ub.flip, 0);      // …and pass 2 reads a framebuffer, which is already bottom-up
        g.uniform1f(_ub.unpremul, premul ? 1 : 0);
        g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
        g.drawArrays(g.TRIANGLES, 0, 3);

        g.bindTexture(g.TEXTURE_2D, _tex);
        _stats.gpu++;
        return _cv;
      } catch (e) { _stats.cpu++; _stats.reason = String(e && e.message || e); return null; }
    },
    stats: function () { return Object.assign({}, _stats); },
    available: function () { return !FM._noGL && !!gl(); },
    _reset: function () { reset(); _dead = false; _stats.gpu = 0; _stats.cpu = 0; _stats.compiled = 0; _stats.reason = ''; }
  };
})();

/* ═══ MOTION BLUR (FOOTAGE), ON THE GRAPHICS CHIP (#1425) ═══════════════════════════════════════════════════════════════════════════
 * His words: it "just completely demolishes any hopes and dreams I may have of wanting the app to not be Lagi", and no effect may be "a
 * compromised effects that isn't as good as it could be". js/compositor.js finds out how each point of the picture moved (footFlow,
 * footPoints); this lays the blur, at the picture's own size, each point along its own way.
 * EACH POINT is what passed over it while the shutter was open: its own surface, along its own way (`self`), and whatever else flew over
 * it (`over`: looked for along `near`, the longest way that can reach this place; a point there counts when its own movement carries it
 * this far, and only when it is not the same surface, which `self` has already). What lies in front is not smeared into what goes by
 * behind it, nor the other way round. So a ball that flies past a wall leaves a soft trail over the wall and the wall stays as it was,
 * point for point, and someone the camera follows stands sharp before a ground that streams past.
 * The picture goes in and comes out with its alpha multiplied in, as a canvas keeps it: nothing is converted on the way. */
(function () {
  'use strict';
  const FM = window.FM = window.FM || {}, MOST = 48;
  const VS = 'attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
  const FS = [
    'precision highp float;',
    'varying vec2 uv;',
    'uniform sampler2D src, own, near;',
    'uniform vec2 size, few, far;',   // the picture, px · the small one, points · the longest movement, px here
    'uniform vec4 tone;',   // what the small picture's fourth byte holds, from red, green, blue and alpha
    'uniform float keep, gap;',  // keep: how much of the sharp picture stays; gap: px between two looks
    'uniform vec2 open;',   // half of how long the shutter is open, and half of how long it takes to open and to shut, as parts of that movement (Softness)
    'bool in01(vec2 a) { return a.x >= 0.0 && a.y >= 0.0 && a.x <= 1.0 && a.y <= 1.0; }',
    'vec3 px(vec4 t) { return (t.xyz * 255.0 - 128.0) / 127.0 * vec3(far, 1.0); }',
    'vec3 owns(vec2 q) { return px(texture2D(own, q / size)); }',
    'float other(vec3 v, vec3 w) { return clamp(length(v.xy - w.xy) / (0.5 * max(length(v.xy), length(w.xy)) + 0.5), 0.0, 1.0); }',   // another surface?
    /* the point's own movement, of the nine small points around it: those as light as it is count most, so that a sharp outline is cut where the picture has it and not in steps of the small one */
    'vec3 mine(vec2 m, vec4 c) {',
    '  vec2 g = m * few, b = floor(g) + 0.5; float l = dot(c, tone), s = 0.0; vec4 r = vec4(0.0);',
    '  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {',
    '    vec2 d = b + vec2(float(x), float(y)); vec4 t = texture2D(own, d / few);',
    '    float w = (1.6 - abs(d.x - g.x)) * (1.6 - abs(d.y - g.y)) * exp(-24.0 * abs(t.a - l)); r += t * w; s += w;',
    '  }',
    '  return px(r / s);',
    '}',
    'void main() {',
    '  vec2 m = vec2(uv.x, 1.0 - uv.y), p = m * size;',
    '  vec4 c = texture2D(src, m);',
    '  vec3 a = owns(p); vec2 b = px(texture2D(near, m)).xy;',
    '  float la = length(a.xy), lb = length(b);',
    '  if (la < 0.7 && lb < 0.7) { gl_FragColor = c; return; }',
    '  a = mine(m, c); la = length(a.xy);',
    '  float n = clamp(ceil(max(la, lb) / gap), 4.0, ' + MOST + '.0);',
    '  float j = (fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715)))) - 0.5) * min(1.0, max(la, lb) / n / 3.0);',   // long steps: a little to and fro from point to point, or one sees them one by one
    '  vec4 self = vec4(0.0), over = vec4(0.0);',
    '  float ns = 0.0, no = 0.0, full = open.x + open.y;',
    '  for (int i = 0; i < ' + MOST + '; i++) {',
    '    if (float(i) >= n) break;',
    '    float f = ((float(i) + 0.5 + j) / n * 2.0 - 1.0) * full, lit = clamp((full - abs(f)) / max(2.0 * open.y, 0.001), 0.0, 1.0);',   // how far the shutter is open then
    '    vec2 q = p + a.xy * f, r = p + b * f, rq = r / size;',
    '    if (in01(q / size)) { vec3 v = owns(q); float g = lit * (1.0 - other(v, a) * clamp((v.z - a.z) * 4.0 - 0.4, 0.0, 1.0)); self += texture2D(src, q / size) * g; ns += g; }',   // not what stands in front of it
    '    if (lb >= 0.7 && in01(rq)) {',
    '      vec3 v = owns(r); float l = length(v.xy), w = l < 0.7 ? 0.0 : clamp((full * l - abs(f) * lb + 1.0) / max(2.0 * open.y * l, 1.0), 0.0, 1.0) * other(v, a) * clamp((v.z - a.z) * 4.0 + 1.4, 0.0, 1.0);',   // it comes this far · it is another surface · it does not lie behind
    '      over += texture2D(src, rq) * w; no += 1.0;',
    '    }',
    '  }',
    '  if (ns > 0.01) self /= ns; else self = c;',
    '  if (no > 0.0) over *= full / (open.x * no);',
    '  over /= max(over.a, 1.0);',
    '  gl_FragColor = mix(self * (1.0 - over.a) + over, c, keep);',   // where it is see-through it covers nothing
    '}',
  ].join('\n');
  let _cv = null, _g = null, _u = null, _t = null, _most = 0, _tries = 0, _good = 0;
  const _stats = { gpu: 0, cpu: 0, reason: '' };
  function reset() { _g = _cv = _u = _t = null; }
  function chip() {
    if (_g && _g.isContextLost()) { reset(); _tries++; _good = 0; } if (_g) return _g;   // lost (the device slept, another page took it): a new one, at once
    if (_tries > 5) return null;   // none to be had, or lost over and over
    try {
      _cv = document.createElement('canvas');
      const o = { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false }, g = _cv.getContext('webgl2', o) || _cv.getContext('webgl', o);
      if (!g) throw new Error('no WebGL context');
      const p = g.createProgram();
      [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]].forEach(k => { const s = g.createShader(k[0]); g.shaderSource(s, k[1]); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error('flow shader: ' + g.getShaderInfoLog(s)); g.attachShader(p, s); });
      g.bindAttribLocation(p, 0, 'p'); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('flow link: ' + g.getProgramInfoLog(p));
      g.useProgram(p); _u = {}; ['src', 'own', 'near', 'size', 'few', 'far', 'tone', 'keep', 'gap', 'open'].forEach(k => { _u[k] = g.getUniformLocation(p, k); });
      g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
      _t = [0, 1, 2].map(i => {
        const t = g.createTexture(); g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
        return t;
      });
      g.uniform1i(_u.src, 0); g.uniform1i(_u.own, 1); g.uniform1i(_u.near, 2); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); _most = g.getParameter(g.MAX_TEXTURE_SIZE) || 2048;
      return _g = g;
    } catch (e) { _tries++; _stats.reason = String(e && e.message || e); reset(); return null; }
  }
  FM.glFlow = {
    /* The picture `cv` (W × H) with its blur, on a canvas of this module's own, or null (then the caller draws it itself). o: Q = what footPoints gives, of the whole picture · x, y = the
       longest movement there in px here, as long as the shutter is open · keep · gap · open */
    draw: function (cv, W, H, o) {
      const g = FM._noGL ? null : chip(); if (!g) { _stats.cpu++; return null; }
      try {
        if (!(W > 0 && H > 0) || Math.max(W, H) > _most) { _stats.cpu++; return null; }
        if (_cv.width !== W || _cv.height !== H) { _cv.width = W; _cv.height = H; }
        if (g.drawingBufferWidth !== W || g.drawingBufferHeight !== H) { _stats.cpu++; return null; }   // more than the chip has room for
        const tex = (i, w, h, d) => { g.activeTexture(g.TEXTURE0 + i); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, d); };
        g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); tex(1, o.Q.w, o.Q.h, o.Q.own); tex(2, o.Q.gw, o.Q.gh, o.Q.near);
        g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); g.activeTexture(g.TEXTURE0); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, cv);
        g.uniform2f(_u.size, W, H); g.uniform2f(_u.few, o.Q.w, o.Q.h); g.uniform2f(_u.far, o.x, o.y); g.uniform4f(_u.tone, o.Q.tone[0], o.Q.tone[1], o.Q.tone[2], o.Q.tone[3]); g.uniform1f(_u.keep, o.keep); g.uniform1f(_u.gap, o.gap); g.uniform2f(_u.open, o.open[0], o.open[1]);
        g.viewport(0, 0, W, H); g.drawArrays(g.TRIANGLES, 0, 3); if (g.isContextLost()) { _stats.cpu++; return null; }
        if (_tries && ++_good > 100) _tries = _good = 0;   // a hundred pictures: that was sleep, not a chip that fails
        _stats.gpu++; return _cv;
      } catch (e) { _stats.cpu++; _stats.reason = String(e && e.message || e); return null; }
    },
    release: function () { if (_cv && _cv.width > 1) { _cv.width = 1; _cv.height = 1; if (_g && !_g.isContextLost()) { _g.activeTexture(_g.TEXTURE0); _g.texImage2D(_g.TEXTURE_2D, 0, _g.RGBA, 1, 1, 0, _g.RGBA, _g.UNSIGNED_BYTE, null); } } },   // its two pictures go back with every other plate (FM.releaseScratch)
    pixels: () => _cv && _cv.width > 1 ? _cv.width * _cv.height : 0,
    stats: () => Object.assign({}, _stats),
    available: () => !FM._noGL && !!chip(),
    _reset: () => { reset(); _tries = _good = 0; _stats.gpu = _stats.cpu = 0; _stats.reason = ''; },
  };
})();

/* ═══ A SOLID, A CURLED PAGE, A TURNED CARD, ON THE GRAPHICS CHIP (#1425) ════════════════════════════════════════════════════════════
 * js/compositor.js renderMesh knows where every triangle lies, in which order they are laid and how light each one is; this lays them all in
 * one go. Cut out one by one on the canvas (which is still there for a device without a chip), a page curl took over 1300 drawings for a single
 * picture, and three times that on an iPhone, whose canvas cannot shade.
 * A corner is twelve numbers: x, y on the picture, u, v in the texture, how light (-1000: the plain colour in place of the texture); for each of
 * the triangle's three sides how far inside it is, so that a side that is seen ends as softly as a canvas ends it (9 more: a side it shares); and
 * for each side how light the one beyond it is (in the last half pixel before a shared side the light goes half the way there), or -2000: another
 * picture is laid over that side, softly, and this one goes on beneath it for as much as shows through; and how far away it is, so that a picture
 * on a face that is turned away keeps its true perspective.
 * bend, for a page that rolls: a corner's light is then how far round the roll it lies, and the light is worked out from that at every point.
 * The texture goes in and the picture comes out with its alpha multiplied in, as a canvas keeps it. */
(function () {
  'use strict';
  const FM = window.FM = window.FM || {};
  const VS = 'attribute vec4 a, b, c; uniform vec2 size; varying vec3 t, n; varying vec4 e; void main(){ t = vec3(a.zw, b.x); n = c.xyz; e = vec4(b.yzw, 1.0) * c.w; gl_Position = vec4(a.x / size.x * 2.0 - 1.0, 1.0 - a.y / size.y * 2.0, 0.0, 1.0) * c.w; }';
  const FS = ['precision highp float;', 'varying vec3 t, n; varying vec4 e; uniform sampler2D src; uniform vec4 plain, bend; uniform float near;',
    'void main() {',
    '  vec3 d = e.xyz / e.w, c = clamp(d, 0.0, 1.0), b = step(n, vec3(-1500.0)), q = clamp(9.5 - d, 0.0, 1.0);',   // d: how far inside, in px of the picture; b: the sides another picture lies over; q: how much of the point that one covers
    '  float k = clamp(c.x + c.y + c.z - 2.0, 0.0, 1.0), l = t.z + 0.5 * dot((n - t.z) * (1.0 - b), clamp(19.0 - 2.0 * d, 0.0, 1.0)), z = clamp(t.z, 0.0, 3.14159265);',
    '  if (bend.x >= 0.0) l = bend.x + bend.y * abs(bend.z * sin(z) + bend.w * cos(z));',
    '  vec4 p = texture2D(src, t.xy, near); p = t.z < -500.0 ? plain : vec4(p.rgb * l, p.a);',   // near: made much smaller, a texture is read a little sharper than its size asks for
    '  c = mix(vec3(1.0), (1.0 - q) / (1.00001 - q * p.a), b);',   // so much of it that the two together are as see-through as either
    '  gl_FragColor = p * (k * c.x * c.y * c.z);',
    '}'].join('\n');
  let _cv = null, _g = null, _u = null, _t = null, _two = false, _fine = null, _side = 1, _most = 0, _tries = 0, _good = 0;
  const _stats = { gpu: 0, cpu: 0, reason: '' };
  function reset() { _g = _cv = _u = _t = _fine = null; }
  function chip() {
    if (_g && _g.isContextLost()) { reset(); _tries++; _good = 0; } if (_g) return _g;   // lost (the device slept, another page took it): a new one, at once
    if (_tries > 5) return null;   // none to be had, or lost over and over
    try {
      _cv = document.createElement('canvas');
      const o = { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false };
      let g = _cv.getContext('webgl2', o); _two = !!g; if (!g) g = _cv.getContext('webgl', o);
      if (!g) throw new Error('no WebGL context');
      const p = g.createProgram();
      [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]].forEach(k => { const s = g.createShader(k[0]); g.shaderSource(s, k[1]); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error('mesh shader: ' + g.getShaderInfoLog(s)); g.attachShader(p, s); });
      ['a', 'b', 'c'].forEach((k, i) => g.bindAttribLocation(p, i, k)); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('mesh link: ' + g.getProgramInfoLog(p));
      g.useProgram(p); _u = {}; ['size', 'src', 'plain', 'near', 'bend'].forEach(k => { _u[k] = g.getUniformLocation(p, k); });
      g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); for (let i = 0; i < 3; i++) { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, 4, g.FLOAT, false, 48, i * 16); }
      g.activeTexture(g.TEXTURE0); g.uniform1i(_u.src, 0); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.clearColor(0, 0, 0, 0);
      _most = g.getParameter(g.MAX_TEXTURE_SIZE) || 2048; _fine = _two ? g.getExtension('EXT_texture_filter_anisotropic') : null; _side = _fine ? Math.min(8, g.getParameter(_fine.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1) : 1; _t = [];
      return _g = g;
    } catch (e) { _tries++; _stats.reason = String(e && e.message || e); reset(); return null; }
  }
  function lay(g, i, cv) {   // a texture of its own for each picture of one mesh, with smaller ones of itself where the chip makes them: a face seen from the side squeezes it to a tenth
    let t = _t[i];
    if (!t) {
      t = _t[i] = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, _two ? g.LINEAR_MIPMAP_LINEAR : g.LINEAR); if (_fine) g.texParameterf(g.TEXTURE_2D, _fine.TEXTURE_MAX_ANISOTROPY_EXT, _side);
    } else g.bindTexture(g.TEXTURE_2D, t);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, cv); if (_two) g.generateMipmap(g.TEXTURE_2D);
  }
  const room = v => Math.ceil(v / 64) * 64;
  FM.glMesh = {
    /* w × h px of picture. F: the corners, n of them; runs: [which of texs, first corner, how many] in the order they are laid; plain: [r, g, b, a], 0…1; bend: four numbers, the first under 0 when nothing rolls. The canvas it gives back holds the picture in its upper left
       corner, until the next one; null: the caller draws it itself. */
    draw: function (w, h, F, n, runs, texs, plain, bend) {
      const g = FM._noGL ? null : chip(); if (!g) { _stats.cpu++; return null; }
      try {
        if (!(w > 0 && h > 0) || Math.max(w, h) > _most || texs.some(t => !(t.width > 0 && t.height > 0) || Math.max(t.width, t.height) > _most)) { _stats.cpu++; return null; }
        const vast = _cv.width * _cv.height > 4 * w * h + 65536; if (vast || _cv.width < w || _cv.height < h) { const a = vast ? room(w) : Math.max(_cv.width, room(w)), b = vast ? room(h) : Math.max(_cv.height, room(h)); _cv.width = a; _cv.height = b; }   // what turns is wide in one frame and high in the next: room for both
        if (g.drawingBufferWidth !== _cv.width || g.drawingBufferHeight !== _cv.height) { _stats.cpu++; return null; }   // more than the chip has room for
        g.viewport(0, _cv.height - h, w, h); g.clear(g.COLOR_BUFFER_BIT);
        g.uniform2f(_u.size, w, h); g.uniform4f(_u.plain, plain[0] * plain[3], plain[1] * plain[3], plain[2] * plain[3], plain[3]); g.uniform4f(_u.bend, bend[0], bend[1], bend[2], bend[3]); g.uniform1f(_u.near, _two ? -0.5 : 0);
        texs.forEach((t, i) => lay(g, i, t));
        g.bufferData(g.ARRAY_BUFFER, F.subarray(0, n * 12), g.STREAM_DRAW);
        let on = -1; runs.forEach(r => { if (r[0] !== on) g.bindTexture(g.TEXTURE_2D, _t[on = r[0]]); g.drawArrays(g.TRIANGLES, r[1], r[2]); });
        if (g.isContextLost()) { _stats.cpu++; return null; }
        if (_tries && ++_good > 100) _tries = _good = 0;   // a hundred pictures: that was sleep, not a chip that fails
        _stats.gpu++; return _cv;
      } catch (e) { _stats.cpu++; _stats.reason = String(e && e.message || e); return null; }
    },
    release: function () { if (_cv && _cv.width > 1) { _cv.width = _cv.height = 1; if (_g && !_g.isContextLost()) { _t.forEach(t => _g.deleteTexture(t)); _t.length = 0; } } },   // its pictures go back with every other plate (FM.releaseScratch)
    pixels: () => _cv && _cv.width > 1 ? _cv.width * _cv.height : 0,
    stats: () => Object.assign({}, _stats),
    available: () => !FM._noGL && !!chip(),
    _reset: () => { reset(); _tries = _good = 0; _stats.gpu = _stats.cpu = 0; _stats.reason = ''; },
  };
})();
