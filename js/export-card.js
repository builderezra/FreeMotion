/* export-card.js — the Export card, option A: “What you’ll get” (queue 985).
 *
 * His words, 29 Sep: "the export menus settings are honestly a bit daunting for someone who doesnt know how it works. I
 * dont want to lose any function but i want it to actually make sense at first glance. [another app] does a really good job of
 * this but dont fully copy". Three designs were drawn inside the real app (tools/design/985/); A was decided on 11 Oct
 * (#1130). It opens on the answer — a picture, the length and about how big the file will be — then five buttons for what
 * to make, four plain rows that open in place with Recommended on the default, and the exact controls in More options.
 * tools/design/985/mapping.md gives each of the old dialog's 34 settings its place here.
 *
 * ⚠️ THIS FILE IS A VIEW, AND ONLY A VIEW. The export reads exactly the controls it always read — #exp-format, #exp-res,
 * #exp-cw/#exp-ch, #exp-fps, #exp-fps-num, #exp-quality, #exp-range, #exp-transparent and the layer picker (js/app.js,
 * runExport). This card WRITES those controls (the value, then the change event their own listeners already wait for)
 * and READS them back to draw itself; it keeps no setting of its own. So for the same values the export is today's, and
 * nothing that is remembered changed shape: fm.exportPrefs is still {v, format, quality}, written by app.js on Export.
 * The selects sit hidden in .xa-model (index.html); the size and fps boxes, the layer picker, the silent-export warning,
 * Close and Export are the real elements, placed where A draws them.
 *
 * EVERY NUMBER IS THE EXPORTER'S OWN. "About N MB" is runExport's sum — min(80 Mb/s, width × height × fps × quality) —
 * plus 160 kb/s of AAC when the project has sound to lose, over the length of the Part; the sizes are what run(), runGif(),
 * runFrames() and snapshotPNG() make of those settings. GIF and PNG frames cannot be predicted honestly, so they say so.
 * The user's own words (the project's name, a layer's name) only ever reach the page as textContent.
 */
(function () {
  'use strict';
  const FM = window.FM = window.FM || {};
  const $ = function (id) { return document.getElementById(id); };
  const val = function (id) { const e = $(id); return e ? e.value : ''; };

  const NAME = { video: 'Video', gif: 'GIF', picture: 'Picture', sound: 'Sound', frames: 'Frames' };
  const FMT = { video: 'mp4', gif: 'gif', picture: 'frame', frames: 'frames' };   // sound: 'audio' (WAV) or 'audiom4a'
  function kindOf(fmt) {
    return fmt === 'gif' ? 'gif' : fmt === 'frame' ? 'picture' : fmt === 'frames' ? 'frames'
      : (fmt === 'audio' || fmt === 'audiom4a') ? 'sound' : 'video';
  }
  /* Which rows each kind shows. A row that cannot change the file is not on the card — queue 216's rule ("a control that
     cannot affect the output is worse than no control"), which the old dialog already followed for audio. A picture is
     one frame, so it has no smoothness, quality or part; a GIF and PNG frames have no bitrate, so no quality. */
  const ROWS = {
    video: { size: 1, fps: 1, quality: 1, part: 1 },
    gif: { size: 1, fps: 1, alpha: 1, part: 1 },
    picture: { size: 1 },
    sound: { sound: 1, part: 1 },
    frames: { size: 1, fps: 1, alpha: 1, part: 1 }
  };
  const LISTS = ['size', 'fps', 'quality', 'sound', 'part'];
  const MORE_SUB = {
    video: 'One layer · see-through · exact size & fps',
    gif: 'One layer · exact size & fps',
    picture: 'One layer · technical details',
    sound: 'One layer · technical details',
    frames: 'One layer · exact size & fps'
  };
  const RUNG_HINT = { 2160: 'sharp on big screens', 1440: 'sharp on big screens', 1080: 'sharp on any phone',
    720: 'still sharp on a phone', 480: 'a bit soft', 360: 'tiny, for quick previews' };
  // the three qualities are the bitrate factors the exporter has always used (High 0.18, Medium 0.1, Low 0.05)
  const QNAME = { '0.18': 'Best', '0.1': 'Balanced', '0.05': 'Smallest' };
  const QHINT = { '0.18': 'the sharpest picture', '0.1': 'a little softer, a smaller file', '0.05': 'softer again, the smallest file' };
  const PART = { whole: 'Whole video', loop: 'Between your marks', clip: 'Selected clip' };

  // view state only — nothing here is saved, and every open starts it again (the sound type lives for the session, so
  // Sound comes back as the file type he last picked, exactly as the remembered format already does)
  const ui = { list: null, more: false, sound: 'wav' };

  /* ---------- the facts, read off the controls the export reads ---------- */
  // runExport's own clamp for a typed size (js/app.js): the card shows the size the export will be handed
  function clampDim(v, fallback) { const n = Math.round(parseFloat(v)); return (isFinite(n) && n >= 16) ? Math.min(7680, n) : fallback; }
  function spanLen(range) {
    const P = FM.scene.project;
    const s = FM.exportSpan ? FM.exportSpan(range) : { from: null, to: null };
    if (!s || s.stop) return 0;
    const a = s.from == null ? 0 : s.from, b = s.to == null ? (P.duration || 0) : s.to;
    return Math.max(0, b - a);
  }
  function facts() {
    const P = FM.scene.project;
    const fmt = val('exp-format') || 'mp4', res = val('exp-res') || '1', custom = res === 'custom';
    const f = {
      P: P, fmt: fmt, kind: kindOf(fmt), res: res, custom: custom,
      scale: custom ? 1 : (parseFloat(res) || 1),
      outW: custom ? clampDim(val('exp-cw'), P.width) : 0,
      outH: custom ? clampDim(val('exp-ch'), P.height) : 0,
      fpsSel: val('exp-fps') || 'project',
      fps: FM._exportFps ? FM._exportFps() : (P.fps || 30),
      q: parseFloat(val('exp-quality')) || 0.1,
      range: val('exp-range') || 'whole'
    };
    f.len = spanLen(f.range);
    return f;
  }
  /* The size of the file each path makes from these settings — the same arithmetic as js/exporter.js run() (even sides),
     runGif() (the longest side capped at 640), runFrames(), and app.js snapshotPNG() (a rung of the project; Exact size
     does not reach a picture — runExport's 'frame' branch takes the scale only). */
  function dimsFor(f, kind, scale, outW, outH) {
    const P = f.P;
    if (kind === 'picture') {
      let sc = scale;
      if (P.width * P.height * sc * sc > 64e6) sc = Math.sqrt(64e6 / (P.width * P.height));
      return [Math.max(1, Math.round(P.width * sc)), Math.max(1, Math.round(P.height * sc))];
    }
    const own = outW > 0 && outH > 0;
    const bw = own ? outW : P.width * scale, bh = own ? outH : P.height * scale;
    if (kind === 'video') return [Math.max(2, Math.round(bw / 2) * 2), Math.max(2, Math.round(bh / 2) * 2)];
    let w = Math.max(1, Math.round(bw)), h = Math.max(1, Math.round(bh));
    if (kind === 'gif') {
      const L = Math.max(w, h);
      if (L > 640) { const k = 640 / L; w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k)); }
    }
    return [w, h];
  }
  function dims(f) { return dimsFor(f, f.kind, f.scale, f.outW, f.outH); }
  const GIF_FPS = 50;   // runGif plays no faster
  function rateOf(f) { return f.kind === 'gif' ? Math.min(GIF_FPS, f.fps) : f.fps; }
  /* #1380 (4), his words: "GIF tab: 1080x1920 chip shows picked while header says 360x640; 60 fps ticked but header says 50". WHAT EACH CHOICE
     MAKES, worked out once for both places that offer it: the phone's lists (sizeItems, fpsItems) and the computer's chips (choices, in the second
     part of this file). Several of a project's sizes, and every rate over 50, come out as the very same GIF, so there they are one choice, named by
     what it makes and picked whichever of them is set. Every other kind has one for each option, as it had. `value` is what a tap on it writes;
     `keep`: the one set is another that makes the same GIF, so a tap writes nothing and Video still has the size or the rate he gave it. */
  function sizeSteps(f) {
    const sel = $('exp-res'), out = [];
    if (!sel) return out;
    [].forEach.call(sel.options, function (o) {
      if (o.value === 'custom') return;
      const s = parseFloat(o.value) || 1, d = dimsFor(f, f.kind, s, 0, 0), p = /^(\d+)p\b/.exec(o.textContent || '');
      const on = f.res === o.value || (f.kind === 'picture' && f.custom && s === 1);
      const same = f.kind === 'gif' ? out.filter(function (t) { return t.w === d[0] && t.h === d[1]; })[0] : null;
      if (same) { if (on) same.on = same.keep = true; return; }
      const less = f.kind === 'gif' && (d[0] < Math.round(f.P.width * s) || d[1] < Math.round(f.P.height * s));   // the GIF's 640 px took some of it
      out.push({ value: o.value, scale: s, own: s === 1, p: p ? p[1] : '', label: less ? d[0] + '×' + d[1] : p ? p[1] + 'p' : o.textContent,
        w: d[0], h: d[1], less: less, on: on });
    });
    return out;
  }
  function fpsSteps(f) {
    const sel = $('exp-fps'), pf = f.P.fps || 30, gif = f.kind === 'gif', out = [];
    if (!sel) return out;
    [].forEach.call(sel.options, function (o) {
      if (o.value === 'custom') return;
      const own = o.value === 'project', n = own ? pf : (parseFloat(o.value) || 30), makes = gif ? Math.min(GIF_FPS, n) : n, on = f.fpsSel === o.value;
      const same = gif && !own ? out.filter(function (t) { return !t.own && t.n === makes; })[0] : null;
      if (same) { if (on) same.on = same.keep = true; return; }
      out.push({ value: o.value, own: own, n: makes, less: makes < n, on: on });
    });
    return out;
  }
  // runExport: bitrate = min(80e6, round(bpW × bpH × fps × quality)), bpW being the typed width or the project's × scale
  function mp4Bytes(f, scale, outW, outH, fps, q, len) {
    const P = f.P;
    const bpW = outW || (P.width * scale), bpH = outH || (P.height * scale);
    const br = Math.min(80e6, Math.round(bpW * bpH * fps * q));
    const snd = (FM.projectHasAudio && FM.projectHasAudio()) ? 160e3 : 0;   // the AAC track run() adds when there is sound
    return (br + snd) * len / 8;
  }
  // the mix is 48 kHz stereo (exporter.buildAudioMix), written as 16-bit WAV or as AAC at 160 kb/s in an .m4a
  function soundBytes(m4a, len) { return m4a ? 160e3 * len / 8 : 44 + 48000 * 2 * 2 * len; }
  function mb(bytes) {
    const n = bytes / 1e6;
    if (!(n > 0)) return '0 KB';
    if (n < 1) return Math.max(1, Math.round(n * 1000)) + ' KB';
    return (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10) + ' MB';
  }
  function clock(s) {
    if (!(s > 0)) return '0:00';
    if (s < 1) return (Math.round(s * 10) / 10) + ' s';
    s = Math.round(s);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function fpsTxt(n) { return String(Math.round(n * 100) / 100); }
  /* bughunt6 #12: A PNG SEQUENCE HOLDS AT MOST 900 FRAMES (js/exporter.js FRAMES_MAX; runFrames refuses more before it
     renders anything). The card counted the frames ("1200 PNGs in a ZIP") and offered Export anyway, and the refusal came
     after the tap. Counted here exactly as runFrames counts them, so the card says it is over and greys Export first. */
  function framesMax() { return (FM.exporter && FM.exporter.FRAMES_MAX) || 900; }
  function frameCount(f) { return Math.max(1, Math.round(f.len * f.fps)); }
  function framesOver(f) { return f.kind === 'frames' && frameCount(f) > framesMax(); }
  function hasMarks() { return !!(FM.hasLoopRegion && FM.hasLoopRegion()); }
  function soloLayer() {
    const id = FM._exportSoloId ? FM._exportSoloId() : null;
    return id && FM.layerById ? FM.layerById(FM.scene, id) : null;
  }

  /* ---------- tiny DOM helpers: text only, never markup ---------- */
  function span(cls, text) { const e = document.createElement('span'); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // parts: a string (plain text), [string] (bold), or a node
  function txt(node, parts) {
    node.textContent = '';
    parts.forEach(function (p) {
      if (p == null || p === '') return;
      if (Array.isArray(p)) { const b = document.createElement('b'); b.textContent = p[0]; node.appendChild(b); }
      else if (typeof p === 'string') node.appendChild(document.createTextNode(p));
      else node.appendChild(p);
    });
  }
  // a run that must not break across lines ("1080×1920", "about 34 MB") — the row wraps between runs instead of cutting one
  function nw(parts) { const e = span('xa-nw'); txt(e, [].concat(parts)); return e; }
  function nwb(s) { const e = document.createElement('b'); e.className = 'xa-nw'; e.textContent = s; return e; }
  function star() {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'currentColor'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'm12 3.2 2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z');
    s.appendChild(p);
    return s;
  }
  function card() { return document.querySelector('#export-dialog .xa-card'); }
  function grp(k) { return $('xa-g-' + k); }
  function rowBtn(k) { const g = grp(k); return g && g.querySelector('.xa-row'); }
  function rowV(k) { const b = rowBtn(k); return b && b.querySelector('.v'); }
  function listEl(k) { const g = grp(k); return g && g.querySelector('.xa-list'); }

  /* ---------- writing the controls the export reads ---------- */
  function setModel(id, v) {
    const e = $(id);
    if (!e) return;
    ui.list = null;
    e.value = v;
    e.dispatchEvent(new Event('change', { bubbles: true }));   // their own listeners: syncExportFormat, the Custom rows
    settle();   // #1380 (3): the exact boxes say what this kind makes, before one of them is given the keyboard
    sync();
  }
  /* ---------- #1380 (3): THE EXACT BOXES SAY WHAT WILL BE MADE ----------
     His words: "Export number boxes don't snap: Exact size 0x99999 stays while header says 1080x7680; fps -5 stays while real is 1". A box is his
     while he types in it (the lines above it already say what will come out). When he leaves it, or presses Enter, it takes the number the file will
     have: the export's own clamp, a video's even sides, a GIF's 640 px and 50 fps. What he asked for is kept beside it, so a size or a rate that a GIF
     had to lower is his again the moment he picks Video.
       - The two size boxes are one answer. Going from one to the other settles each side by itself, and the GIF's limit, which is on the longest side of
         the two, only when he has left both: 1000 and then 1000 is a 640 square, not 410×640.
       - Nothing is drawn again here. The press that takes him out of a box is on its way to the Export button or to a choice, and one that is drawn again
         under a press never gets its click. */
  let asked = { size: null, fps: null }, inSize = false;
  function putBox(e, n) { const s = String(n); if (e.value !== s) e.value = s; }
  function settleSize(whole) {
    const f = facts(), w = $('exp-cw'), h = $('exp-ch'), a = asked.size;
    if (!w || !h || !f.custom || !ROWS[f.kind].size || f.kind === 'picture') return;
    const still = !!a && w.value === a.sw && h.value === a.sh;   // the boxes hold what was last put there: what he asked for stands
    const aw = still ? a.w : f.outW, ah = still ? a.h : f.outH, kind = f.kind === 'gif' && !whole ? 'frames' : f.kind;
    let d = dimsFor(f, kind, 1, aw, ah);
    // a side the GIF's limit takes under 16 px: the export reads a number that small as the project's own, so the boxes keep what he asked for
    const back = dimsFor(f, kind, 1, clampDim(d[0], f.P.width), clampDim(d[1], f.P.height));
    if (back[0] !== d[0] || back[1] !== d[1]) d = [aw, ah];
    putBox(w, d[0]); putBox(h, d[1]);
    asked.size = { w: aw, h: ah, sw: w.value, sh: h.value };
  }
  function settleFps() {
    const f = facts(), e = $('exp-fps-num'), a = asked.fps;
    if (!e || f.fpsSel !== 'custom' || !ROWS[f.kind].fps) return;
    const n = a && e.value === a.s ? a.n : f.fps;
    putBox(e, fpsTxt(f.kind === 'gif' ? Math.min(GIF_FPS, n) : n));
    asked.fps = { n: n, s: e.value };
  }
  function settle() {
    if (!FM.scene || !FM.scene.project || !$('exp-format')) return;
    settleSize(true); settleFps();
  }
  // straight into a box, inside the same tap, so a phone keyboard comes up with it
  function focusBox(id) {
    const e = $(id);
    if (!e || !e.getClientRects().length) return;
    try { e.focus({ preventScroll: true }); } catch (x) { e.focus(); }
    try { e.select(); } catch (x) {}
    try { e.scrollIntoView({ block: 'nearest' }); } catch (x) {}
  }
  function pickKind(k) {
    const fmt = k === 'sound' ? (ui.sound === 'm4a' ? 'audiom4a' : 'audio') : FMT[k];
    if (!fmt) return;
    setModel('exp-format', fmt);
  }
  function toggleAlpha() {
    const t = $('exp-transparent');
    if (!t || t.disabled) return;
    t.checked = !t.checked;
    t.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
  }
  // Exact… picked again while it is already the choice: the list folds away like any other pick (review, 16 Oct — it
  // used to stay open over the boxes), then on to the boxes
  function pickExactSize() {
    if (val('exp-res') !== 'custom') setModel('exp-res', 'custom');
    else { ui.list = null; sync(); }
    focusBox('exp-cw');
  }
  function pickExactFps() {
    if (val('exp-fps') !== 'custom') setModel('exp-fps', 'custom');
    else { ui.list = null; sync(); }
    focusBox('exp-fps-num');
  }

  /* ---------- the lists, built only while one is open ---------- */
  function pickStep(id, st) { if (st.keep) { ui.list = null; sync(); } else setModel(id, st.value); }
  function sizeItems(f) {
    if (!$('exp-res')) return [];
    const out = sizeSteps(f).map(function (st) {
      return {
        value: st.value,
        title: st.own ? (st.less ? 'Biggest a GIF allows' : 'Same as project') : st.label,
        hint: st.w + '×' + st.h + (st.less ? '' : ' · ' + (st.own ? 'full detail' : (RUNG_HINT[st.p] || 'smaller'))),
        rec: st.own,
        on: st.on,
        right: f.kind === 'video' ? 'about ' + mb(mp4Bytes(f, st.scale, 0, 0, f.fps, f.q, f.len)) : '',
        pick: function () { pickStep('exp-res', st); }
      };
    });
    if (f.kind !== 'picture') {
      out.push({ value: 'custom', title: 'Exact size…', hint: 'any width × height, fitted in, never cropped', on: f.custom,
        right: f.custom ? dims(f).join('×') : '', pick: pickExactSize });
    }
    return out;
  }
  function fpsHint(n) { return n <= 15 ? 'choppy, a small file' : n < 30 ? 'film-like' : n < 50 ? 'standard' : n <= 60 ? 'smooth' : 'very smooth, a big file'; }
  function fpsItems(f) {
    if (!$('exp-fps')) return [];
    const out = fpsSteps(f).map(function (st) {
      return {
        value: st.value,
        title: st.own ? (st.less ? 'The most a GIF plays' : 'Same as project') : fpsTxt(st.n) + ' fps',
        hint: st.own ? fpsTxt(st.n) + ' fps' : fpsHint(st.n),
        rec: st.own,
        on: st.on,
        right: f.kind === 'video' ? 'about ' + mb(mp4Bytes(f, f.scale, f.outW, f.outH, st.n, f.q, f.len)) : '',
        pick: function () { pickStep('exp-fps', st); }
      };
    });
    out.push({ value: 'custom', title: 'Exact fps…', hint: 'any rate from 1 to ' + (f.kind === 'gif' ? GIF_FPS : 120), on: f.fpsSel === 'custom',
      right: f.fpsSel === 'custom' ? fpsTxt(rateOf(f)) + ' fps' : '', pick: pickExactFps });
    return out;
  }
  function qualityItems(f) {
    const out = [], sel = $('exp-quality');
    if (!sel) return out;
    [].forEach.call(sel.options, function (o) {
      out.push({ value: o.value, title: QNAME[o.value] || o.textContent, hint: QHINT[o.value] || '', rec: o.value === '0.18',
        on: val('exp-quality') === o.value,
        right: 'about ' + mb(mp4Bytes(f, f.scale, f.outW, f.outH, f.fps, parseFloat(o.value) || 0.1, f.len)),
        pick: function () { setModel('exp-quality', o.value); } });
    });
    return out;
  }
  function soundItems(f) {
    return [
      { value: 'audio', title: 'WAV', hint: 'always works', rec: true, on: f.fmt === 'audio', right: 'about ' + mb(soundBytes(false, f.len)),
        pick: function () { ui.sound = 'wav'; setModel('exp-format', 'audio'); } },
      { value: 'audiom4a', title: 'M4A', hint: 'about 10× smaller. If this browser cannot make it, you get the WAV', on: f.fmt === 'audiom4a',
        right: 'about ' + mb(soundBytes(true, f.len)), pick: function () { ui.sound = 'm4a'; setModel('exp-format', 'audiom4a'); } }
    ];
  }
  function partItems(f) {
    const out = [], sel = $('exp-range');
    if (!sel) return out;
    [].forEach.call(sel.options, function (o) {
      const v = o.value;
      let dis = !!o.disabled, hint = '';
      // greyed BEFORE he can pick it, with how to set it, instead of the "No region marked" toast after Export (mapping 34)
      if (v === 'loop' && !hasMarks()) { dis = true; hint = 'mark them with [ and ] or the ⋯ menu'; }
      if (v === 'clip' && dis) hint = 'select a clip first';
      out.push({ value: v, title: PART[v] || o.textContent, hint: hint, rec: v === 'whole', dis: dis, on: f.range === v,
        right: dis ? '' : clock(spanLen(v)), pick: function () { setModel('exp-range', v); } });
    });
    return out;
  }
  const ITEMS = { size: sizeItems, fps: fpsItems, quality: qualityItems, sound: soundItems, part: partItems };
  function optNode(it, k) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'xa-opt' + (it.on ? ' on' : '');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', it.on ? 'true' : 'false');
    b.dataset.value = it.value;   // the value this choice writes into the control the export reads
    if (it.dis) b.disabled = true;
    const t = span('t'), t1 = span('t1'), t2 = span('t2');
    t1.appendChild(span('nm', it.title));
    if (it.right) t1.appendChild(span('n', it.right));
    t.appendChild(t1);
    if (it.rec) { const r = span('xa-rec'); r.appendChild(star()); r.appendChild(document.createTextNode('Recommended')); t2.appendChild(r); }
    if (it.hint) t2.appendChild(span('h', it.hint));
    if (t2.childNodes.length) t.appendChild(t2);
    b.appendChild(span('xa-rad'));
    b.appendChild(t);
    /* A pick folds its list away, and this button with it — so a choice made from the keyboard used to drop focus to the
       page (review, 16 Oct): the next Tab started from the top of the editor behind the card. It goes back to the row the
       list belongs to, unless the pick put it somewhere on purpose (Exact size… goes to its width box). */
    b.addEventListener('click', function () {
      if (b.disabled) return;
      const had = document.activeElement === b;
      it.pick();
      const a = document.activeElement, r = rowBtn(k);
      if (had && r && (!a || a === document.body || !a.isConnected)) {
        try { r.focus({ preventScroll: true }); } catch (x) { r.focus(); }
      }
    });
    return b;
  }
  function fillList(k, f) {
    const L = listEl(k);
    if (!L) return;
    L.textContent = '';
    ITEMS[k](f).forEach(function (it) { L.appendChild(optNode(it, k)); });
    if (k === 'part') L.appendChild(span('xa-lnote', 'Stays picked until you close FreeMotion'));
  }

  /* ---------- drawing the card ---------- */
  function sizeWords(f) {
    const d = dims(f), wh = d[0] + '×' + d[1];
    if (f.kind === 'gif') {
      const raw = dimsFor(f, 'frames', f.scale, f.outW, f.outH);   // the same settings before the GIF's 640 cap
      if (raw[0] !== d[0] || raw[1] !== d[1]) return ['Biggest a GIF allows', wh];
    }
    if (f.custom && f.kind !== 'picture') return ['Exact size', wh];
    if (f.scale === 1) return ['Same as project', wh];
    const o = [].find.call(($('exp-res') || { options: [] }).options, function (x) { return x.value === f.res; });
    const p = o && /^(\d+p)\b/.exec(o.textContent || '');
    return [p ? p[1] : 'Smaller', wh];
  }
  function fpsWords(f) {
    const n = rateOf(f), tail = n < f.fps ? 'the most a GIF plays' : f.fpsSel === 'project' ? 'same as project' : f.fpsSel === 'custom' ? 'exact' : '';
    return [fpsTxt(n) + ' fps', tail];
  }
  function summary(f) {
    const d = dims(f), wh = d[0] + '×' + d[1], m4a = f.fmt === 'audiom4a';
    $('xa-big').textContent = NAME[f.kind] + ' · ' + (f.kind === 'picture' ? 'at ' + clock(FM.time || 0) : clock(f.len));
    const small = $('xa-small');
    if (f.kind === 'video') txt(small, [nwb(wh), ' · ', nw(fpsTxt(f.fps) + ' fps'), ' · ', nw(['about ', [mb(mp4Bytes(f, f.scale, f.outW, f.outH, f.fps, f.q, f.len))]])]);
    else if (f.kind === 'gif') txt(small, [nwb(wh), ' · ', nw(fpsTxt(rateOf(f)) + ' fps'), ' · loops · ', nw('size shown when done')]);
    else if (f.kind === 'picture') txt(small, [nwb(wh), ' · PNG · ', nw('the frame under the playhead')]);
    else if (f.kind === 'sound') txt(small, [nwb(m4a ? 'M4A' : 'WAV'), ' · ', nw(m4a ? 'AAC 160 kb/s' : '48 kHz stereo'), ' · ', nw(['about ', [mb(soundBytes(m4a, f.len))]])]);
    else txt(small, [nwb(wh), ' · ', nw(fpsTxt(f.fps) + ' fps'), ' · ', framesOver(f) ? nw(frameCount(f) + ' frames, over the ' + framesMax() + '-frame limit') : nw(frameCount(f) + ' PNGs in a ZIP')]);
    // one layer is never silent: it says so in amber, under the summary (mapping 18)
    const L = soloLayer();
    $('xa-only').classList.toggle('hidden', !L);
    $('xa-only-t').textContent = L ? 'Only the “' + (L.name || L.type || 'Layer') + '” layer' : '';
    $('xa-thumb').classList.toggle('snd', f.kind === 'sound');
  }
  function note(f) {
    const n = $('xa-note');
    let t = '';
    if (f.kind === 'gif') {
      const d = dims(f), raw = dimsFor(f, 'frames', f.scale, f.outW, f.outH);
      t = 'A GIF is at most 640 px on its longest side, 50 fps and 256 colours' + ((raw[0] !== d[0] || raw[1] !== d[1]) ? ', so this one comes out ' + d[0] + '×' + d[1] + '.' : '.');
    } else if (f.kind === 'sound') t = 'Just the soundtrack, no picture.';
    else if (f.kind === 'picture') t = 'The frame under the playhead, as a PNG. Slide to the moment you want first.';
    else if (f.kind === 'frames') t = framesOver(f) ? 'A ZIP of PNGs holds at most ' + framesMax() + ' frames, and this is ' + frameCount(f) + '. Shorten the Part or lower the Smoothness to export it.' : 'Every frame as its own PNG, all in one ZIP.';
    n.textContent = t;
    n.classList.toggle('hidden', !t);
  }
  function rows(f) {
    const show = ROWS[f.kind];
    ['size', 'fps', 'quality', 'alpha', 'sound', 'part'].forEach(function (k) { const g = grp(k); if (g) g.classList.toggle('hidden', !show[k]); });
    if (ui.list && !show[ui.list]) ui.list = null;
    const sz = sizeWords(f);
    txt(rowV('size'), [[sz[0]], ' · ', nw(sz[1])]);
    const fw = fpsWords(f);
    txt(rowV('fps'), [nwb(fw[0]), fw[1] ? ' · ' : '', fw[1] ? nw(fw[1]) : '']);
    const qv = val('exp-quality');
    txt(rowV('quality'), [[QNAME[qv] || 'Custom'], ' · ', nw('about ' + mb(mp4Bytes(f, f.scale, f.outW, f.outH, f.fps, f.q, f.len)))]);
    const t = $('exp-transparent'), alphaOn = !!(t && t.checked);
    const ar = $('xa-alpha-row');
    if (ar) { ar.setAttribute('aria-checked', alphaOn ? 'true' : 'false'); txt(ar.querySelector('.v'), [[alphaOn ? 'On' : 'Off']]); }
    const m4a = f.fmt === 'audiom4a';
    txt(rowV('sound'), [[m4a ? 'M4A' : 'WAV'], ' · ', nw(m4a ? 'about 10× smaller' : 'always works')]);
    if (f.range === 'loop' && !hasMarks()) txt(rowV('part'), [['Between your marks'], ' · ', nw('not set, so the whole video · ' + clock(f.len))]);
    else if (f.range === 'clip' && !(f.len > 0)) txt(rowV('part'), [['Selected clip'], ' · ', nw('nothing selected')]);
    else txt(rowV('part'), [[PART[f.range] || 'Whole video'], ' · ', nw(clock(f.len))]);
    // the exact boxes sit under the row they belong to, and only once Exact is picked (they are the real #exp-cw, #exp-ch
    // and #exp-fps-num, so what is typed is what runExport reads)
    const cf = $('exp-custom-field'), cfps = $('exp-custom-fps');
    if (cf) cf.classList.toggle('hidden', !(f.custom && show.size && f.kind !== 'picture'));
    if (cfps) cfps.classList.toggle('hidden', !(f.fpsSel === 'custom' && show.fps));
    LISTS.forEach(function (k) {
      const b = rowBtn(k), L = listEl(k), open = ui.list === k;
      if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (!L) return;
      L.classList.toggle('hidden', !open);
      if (open) fillList(k, f); else L.textContent = '';
    });
  }
  function more(f) {
    const btn = $('xa-more'), body = $('xa-morebody'), sub = $('xa-more-s');
    btn.setAttribute('aria-expanded', ui.more ? 'true' : 'false');
    body.classList.toggle('hidden', !ui.more);
    sub.textContent = ui.more ? '' : MORE_SUB[f.kind];
    sub.classList.toggle('hidden', ui.more);
    const show = ROWS[f.kind];
    const sizeOk = !!show.size && f.kind !== 'picture', fpsOk = !!show.fps;
    const alphaOk = f.fmt === 'gif' || f.fmt === 'frames';
    const t = $('exp-transparent'), alphaOn = !!(t && t.checked && alphaOk);
    /* #1380 (4), his words: "\"See-through background\" appears twice". A GIF and PNG frames have it as a row of the card itself, so it is not here as well
       (the line under More options never named it for them); Video and Picture have it here alone, greyed, with why */
    $('xa-m-alpha').classList.toggle('hidden', f.kind === 'sound' || !!show.alpha);
    const sw = $('xa-alpha-sw');
    sw.disabled = !alphaOk;
    sw.setAttribute('aria-checked', alphaOn ? 'true' : 'false');
    // the reason it is greyed names the kind he picked: "a video can't hold it" under Picture was not true of a PNG (review)
    $('xa-m-alpha-s').textContent = alphaOk ? 'Clear wherever nothing is drawn' : 'GIF and Frames only' + (f.kind === 'video' ? ': a video can’t hold it' : '');
    $('xa-m-size').classList.toggle('hidden', !sizeOk);
    $('xa-m-fps').classList.toggle('hidden', !fpsOk);
    const sb = $('xa-m-size-b'), fb = $('xa-m-fps-b');
    sb.textContent = f.custom && sizeOk ? dims(f).join(' × ') : 'Set…';
    sb.classList.toggle('on', f.custom && sizeOk);
    fb.textContent = f.fpsSel === 'custom' && fpsOk ? fpsTxt(rateOf(f)) + ' fps' : 'Set…';
    fb.classList.toggle('on', f.fpsSel === 'custom' && fpsOk);
    const fs = $('xa-m-fps').querySelector('.s');
    if (fs) fs.textContent = 'Any rate from 1 to ' + (f.kind === 'gif' ? GIF_FPS : 120);
    const n = (soloLayer() ? 1 : 0) + (f.custom && sizeOk ? 1 : 0) + (f.fpsSel === 'custom' && fpsOk ? 1 : 0);   // what is set IN here (See-through is the card's own row wherever it can be on)
    const on1 = $('xa-on1');
    on1.textContent = n ? n + ' on' : '';
    on1.classList.toggle('hidden', !n);
    tech(f);
  }
  // runExport's file names (the project's name, cleaned the same way) and the fixed choices no control sets (mapping 33)
  function fileBase(fallback) { return FM.storage._safeFileName(FM.scene.project.name, fallback); }   // #1221: the rule the files themselves are named by
  function tech(f) {
    const m4a = f.fmt === 'audiom4a';
    let what, file;
    if (f.kind === 'video') { what = 'H.264 video and AAC sound at 160 kb/s 48 kHz, a key frame every 2 s, an even width and height, at most 80 Mb/s'; file = fileBase('freemotion-export') + '.mp4'; }
    else if (f.kind === 'gif') { what = '256 colours a frame, at most 640 px on the longest side and 50 fps, plays on a loop'; file = fileBase('freemotion-export') + '.gif'; }
    else if (f.kind === 'picture') {
      const t = FM.frameExportTime ? FM.frameExportTime(FM.time || 0) : (FM.time || 0);
      what = 'a PNG of the frame under the playhead'; file = fileBase('frame') + '-' + (+t || 0).toFixed(2) + 's.png';
    }
    else if (f.kind === 'sound') { what = m4a ? 'AAC at 160 kb/s 48 kHz in an .m4a. If this browser cannot make AAC you get the WAV' : '16-bit WAV, 48 kHz stereo'; file = fileBase('project') + (m4a ? '.m4a' : '.wav'); }
    else { what = 'one PNG for every frame, in a ZIP, at most 900 frames'; file = fileBase('freemotion-export') + '_frames.zip'; }
    txt($('xa-tech'), [['Technical details'], ': ' + what + ', file named “' + file + '”.']);
  }
  function goLabel(f) {
    const go = $('exp-go');
    if (!go) return;
    const m4a = f.fmt === 'audiom4a';
    let k = 'Export video', s = '';
    if (f.kind === 'video') s = 'about ' + mb(mp4Bytes(f, f.scale, f.outW, f.outH, f.fps, f.q, f.len));
    else if (f.kind === 'gif') k = 'Export GIF';
    else if (f.kind === 'picture') k = 'Save picture';
    else if (f.kind === 'sound') { k = 'Export sound'; s = 'about ' + mb(soundBytes(m4a, f.len)); }
    else k = 'Export frames';
    go.disabled = framesOver(f);   // bughunt6 #12: nothing to tap that can only be refused (every other kind re-enables it here)
    go.textContent = '';
    go.appendChild(span('xa-go-k', k));
    if (s) go.appendChild(span('xa-go-s', ' · ' + s));   // the space keeps its name "Export video · about 34 MB" when read aloud
  }

  function sync() {
    const c = card();
    if (!c || !FM.scene || !FM.scene.project || !$('exp-format')) return;
    const f = facts();
    if (f.fmt === 'audiom4a') ui.sound = 'm4a'; else if (f.fmt === 'audio') ui.sound = 'wav';
    c.querySelectorAll('.xa-kind').forEach(function (b) {
      const on = b.dataset.kind === f.kind;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    summary(f); note(f); rows(f); more(f); goLabel(f);
  }
  // a control changed underneath the card (a test, a typed box, a listener) — redraw once, after every listener has run
  let queued = false, queuedPick = false;
  function later(pick) {   // pick: one of the lists was changed, not a number typed, so the exact boxes settle too (#1380)
    queuedPick = queuedPick || pick === true;
    if (queued) return;
    queued = true;
    Promise.resolve().then(function () { const s = queuedPick; queued = queuedPick = false; if (s) settle(); sync(); });
  }

  /* The picture: the frame he is looking at, as the FILE will hold it. Drawn once per open — the card is modal, so the
     playhead cannot move under it. Sized to fit the PC's 150×222 box at 2×; CSS fits it into the phone's smaller one.
     ⚠️ RENDERED, NOT COPIED OFF #preview (review, 16 Oct). The preview canvas also carries what is never exported: the View
     menu's isolate (on PC the Export button stays up with a clip isolated, and the file holds every layer — compositor),
     the guides and the onion skin drawn over the frame (app.js render()), and when zoomed in only the visible slice
     (__fmCrop), which a copy stretched to the project's shape. So it renders the scene at this size the way
     FM.snapshotPNG does — the isolate and the crop tool's whole-frame view held aside for the one render — at the time
     the preview shows (FM._endInstantTime). The copy is kept only as the fallback if a render throws. */
  function drawThumb() {
    const c = $('xa-pic'), src = $('preview'), P = FM.scene && FM.scene.project;
    if (!c || !P || !(P.width > 0) || !(P.height > 0)) return;
    const k = Math.min(300 / P.width, 444 / P.height);
    c.width = Math.max(1, Math.round(P.width * k));
    c.height = Math.max(1, Math.round(P.height * k));
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, c.width, c.height);
    if (FM.renderScene) {
      const isoWas = FM.isolate;
      const held = (FM.scene.layers || []).filter(function (l) { return l && l._cropEditing; });
      /* bughunt8 #7: …and the effects sheet's previewed stack (FM._fxPreview) and the held ◐ (FM._fxCompare), which the file never
         holds either (the compositor drops them under FM._exporting); held aside for this render and put back in the finally. */
      const pvWas = FM._fxPreview, cmpWas = FM._fxCompare;
      FM.isolate = null;
      FM._fxPreview = null; FM._fxCompare = null;
      held.forEach(function (l) { l._cropEditing = false; });
      try {
        const t = FM._endInstantTime ? FM._endInstantTime(FM.scene, FM.time || 0) : (FM.time || 0);
        FM.renderScene(g, FM.scene, t);
        return;
      } catch (e) {
        try { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, c.width, c.height); } catch (x) {}
      } finally {
        FM.isolate = isoWas;
        FM._fxPreview = pvWas; FM._fxCompare = cmpWas;
        held.forEach(function (l) { l._cropEditing = true; });
      }
    }
    try { if (src && src.width > 0 && src.height > 0 && !src.__fmCrop) g.drawImage(src, 0, 0, c.width, c.height); } catch (e) {}
  }

  function opened() {
    ui.list = null; ui.more = false;
    asked = { size: null, fps: null };   // the boxes start from this project on every open (js/app.js)
    drawThumb();
    sync();
    const c = card();
    if (c) c.scrollTop = 0;
  }
  function closed() {
    ui.list = null; ui.more = false;
    LISTS.forEach(function (k) { const L = listEl(k); if (L) { L.textContent = ''; L.classList.add('hidden'); } });
    const body = $('xa-morebody'); if (body) body.classList.add('hidden');
  }

  let wired = false;
  function wire() {
    const c = card();
    if (!c || wired) return;
    wired = true;
    c.querySelectorAll('.xa-kind').forEach(function (b) { b.addEventListener('click', function () { pickKind(b.dataset.kind); }); });
    c.querySelectorAll('.xa-row[data-list]').forEach(function (b) {
      b.addEventListener('click', function () { ui.list = ui.list === b.dataset.list ? null : b.dataset.list; sync(); });
    });
    $('xa-alpha-row').addEventListener('click', toggleAlpha);
    $('xa-alpha-sw').addEventListener('click', toggleAlpha);
    $('xa-more').addEventListener('click', function () { ui.more = !ui.more; sync(); });
    $('xa-m-size-b').addEventListener('click', pickExactSize);
    $('xa-m-fps-b').addEventListener('click', pickExactFps);
    ['exp-format', 'exp-res', 'exp-fps', 'exp-quality', 'exp-range', 'exp-transparent'].forEach(function (id) { const e = $(id); if (e) e.addEventListener('change', function () { later(true); }); });
    ['exp-cw', 'exp-ch', 'exp-fps-num'].forEach(function (id) { const e = $(id); if (e) e.addEventListener('input', function () { later(); }); });
    /* #1380 (3): a box settles when he leaves it or presses Enter (the two size boxes together, see settleSize). A change says he is done with one number
       and comes before the blur that says where he went, so while the pair has the keyboard it settles that side alone. */
    [['exp-cw', 'exp-ch'], ['exp-ch', 'exp-cw']].forEach(function (ids) {
      const e = $(ids[0]), other = $(ids[1]);
      if (!e || !other) return;
      e.addEventListener('focus', function () { inSize = true; });
      e.addEventListener('change', function () { settleSize(!inSize); });
      e.addEventListener('blur', function (ev) { inSize = ev.relatedTarget === other; settleSize(!inSize); });
      e.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') settleSize(true); });
    });
    const rate = $('exp-fps-num');
    if (rate) {
      rate.addEventListener('change', settleFps);
      rate.addEventListener('blur', settleFps);
      rate.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') settleFps(); });
    }
    /* A tap on the dim around the card closes it, as ✕, Escape and the Export button already do (mapping 22). Only a tap
       that STARTED on the dim: a drag that begins in a box and ends outside the card is not a request to leave.
       …and only the TOPMOST thing (review, 16 Oct). With the layer list open over the card, or the phone keyboard up for
       an exact size, a tap on the dim is how he puts THAT away — it used to close the card as well, and the next open
       starts size, fps and layer again from the project. Those taps only close the list or the keyboard; the next one
       closes the card. A press that starts on the dim and lets go on the card (a mouse drag) does not close it either. */
    const dlg = $('export-dialog');
    let downOut = false;
    dlg.addEventListener('pointerdown', function (e) {
      const a = document.activeElement;
      const listOpen = !!(FM.contextMenu && FM.contextMenu.isOpen && FM.contextMenu.isOpen());
      // a box on screen with focus — a hidden one (focus left behind by the last open) has no keyboard to put away
      const typing = !!(a && a.tagName === 'INPUT' && dlg.contains(a) && a.getClientRects().length > 0);
      downOut = e.target === dlg && !listOpen && !typing;
    });
    dlg.addEventListener('pointerup', function (e) { if (e.target !== dlg) downOut = false; });
    dlg.addEventListener('click', function (e) {
      const go = e.target === dlg && downOut;
      downOut = false;
      if (go) { const x = $('exp-cancel'); if (x) x.click(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();

  FM.exportCard = { sync: sync, opened: opened, closed: closed,
    sizes: function () { return sizeSteps(facts()); }, rates: function () { return fpsSteps(facts()); } };   // what each choice makes, for the computer's chips (below)
})();

/* ===== #1255 MXD2, MXP2 AND THE FINISHED CARD, IN THE FULL EDITOR UNDER THE NEW LOOK (1255-PICKS.md rows 281 to 283; #1284) =====
 * His words, 23 Nov about 21:26: "why does it say you'll get? ... I don't think it needs to say what to make either. And more options
 * can just be more options." and "Export progress overlay could probably be a bit cleaner looking." He took the recommended boards:
 * MXD2 (menus2/MXD2-dark-phone, MXD-REC-{light-phone,dark-desk,light-desk}) and MXP2 (menus2/MXP2-dark-phone,
 * MXP-REC-{light-phone,dark-desk,light-desk}). The drawing is CSS (tools/look/layout/export.css); this part adds only what those
 * boards draw and the markup does not hold.
 * BY THE EDITOR'S MODE (the logger's X1, round 2). Each surface decides when it opens, with the question the shape page and the text
 * composer ask (FM._fullLook, js/inspector.js: the new look on, in the Full editor), and marks itself data-n-full; the stylesheet
 * draws only a marked surface, and everything below acts only on one. So the other editor's one-tap Export, which shares the
 * progress and the finished card, keeps today's drawing until its own window. With the look off nothing here is on the screen: each
 * piece is made hidden (the GIF's letters with the SVG display attribute) and only the look's stylesheet shows it.
 *   - the sheet's one result line ("0:19 · about 24 MB"): the length and the size the card above already wrote into #xa-big and
 *     #xa-small, said once (the Export key drops its own copy), and on a computer the word Export before it;
 *   - on a computer every choice inline, as the desk board draws it: Size, Sound file and Part as chips, Smoothness and Quality as a
 *     segmented row. A chip writes the same control the row's list writes (its value, then the change event the card and js/app.js
 *     already listen for), so the export reads exactly what it read before. Smoothness shows the project's own rate as one of its
 *     numbers and writes Same as project for it, as the board's 30 does;
 *   - the GIF kind's word as every export board draws it: stroked letters in the icon's own stroke (#1284's note);
 *   - rule 14 (X5, the logger's round 3: state, results and errors stay; judgements about an option go; rule 16, no dashes): in a
 *     row's open list a choice's small line keeps only what it makes (its pixels, its rate), and a greyed choice says its state
 *     (Nothing selected); the facts the lines under the kinds used to give are in the one result line (a GIF's real size and rate,
 *     how many frames go in the ZIP, Sound only with its format); the Part tile keeps its state in short (Whole video · 0:19,
 *     Nothing selected); See-through says what it makes, or greyed, Only for GIF and Frames; Exact fps has its range as the box's
 *     placeholder; and the finished card says a WAV made in M4A's place as a result (Saved as WAV: this browser can’t make M4A);
 *   - ONE MOVE ON THE SHEET'S CLOCK (X2): the sheet rises in 280 ms on a phone (the panel docks in 240 on a computer) and the
 *     picture's re-fit rides it: the stage's new size is committed in the step, its pan and zoom kept, and each part of the picture
 *     is drawn from its old box to its new by one transform over the sheet's own time and ease (the s70 hug's family), so nothing is
 *     laid out per frame. The close button, Escape and a tap outside start the same move backwards: the sheet falls while the editor
 *     has its size back, the picture riding, and the dialog closes at the end. Less motion asked for: no move, the step at once;
 *   - the progress: your frame (the picture the card drew when it opened, copied; nothing is rendered while the export runs), the
 *     percent the bar already carries (aria-valuenow), the exporter's own stage words without their percent, and Esc, which presses
 *     Cancel.
 * THE INTERFACE ONLY: nothing here reads or writes the exporter, the encoder, the frames or the sound, and the editor's layout holds
 * (the stylesheet) from the sheet through the export it starts, so nothing under the progress is laid out while the file is made.
 * Text only ever as textContent. */
(function () {
  'use strict';
  const FM = window.FM = window.FM || {};
  const $ = function (id) { return document.getElementById(id); };
  const NS = 'http://www.w3.org/2000/svg';
  // the Full editor under the new look: the shape page's own question (js/inspector.js), asked, never copied
  function fullLook() { return !!(FM._fullLook && FM._fullLook()); }
  function shown(el) { return !!el && !el.classList.contains('hidden'); }
  function marked(el) { return !!el && el.hasAttribute('data-n-full'); }
  function mark(el) { const on = fullLook(); if (el) el.toggleAttribute('data-n-full', on); return on; }
  function card() { return document.querySelector('#export-dialog .xa-card'); }
  function kindNow() { const k = document.querySelector('#export-dialog .xa-kind.on'); return (k && k.dataset.kind) || 'video'; }
  function made(tag, cls) { const e = document.createElement(tag); e.className = cls; e.hidden = true; return e; }
  const DESK = window.matchMedia ? window.matchMedia('(min-width: 701px)') : null;
  function calm() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  /* ---------- the sheet's head: the result, said once ---------- */
  /* The board: "the result said once, plainly". The ONE line carries the facts of what will be made, each from the card's own numbers
     in #xa-big and #xa-small (the lines under the kinds that used to say them are gone, rule 14): a video, its length and about how
     big; a GIF, its length, its real size and rate (the card has applied the GIF's 640 px and 50 fps already); a picture, its size, PNG
     and the time it is taken at; sound, Sound only, the file's format and its length; frames, the length and how many PNGs go in the
     one ZIP (or the card's own words when there are more than a ZIP holds). The length (a picture's size) in bold. */
  function framesWords(run) { const m = /^(\d+) PNGs in a ZIP$/.exec(run || ''); return m ? m[1] + ' frames as PNGs in one ZIP' : (run || ''); }
  function resultLine() {
    const c = card(), x = $('exp-cancel');
    if (!c || !x || x.parentNode !== c) return;
    let res = c.querySelector(':scope > .xa-res');
    if (!res) {
      const ttl = made('div', 'xa-ttl');
      ttl.textContent = 'Export';
      ttl.setAttribute('aria-hidden', 'true');   // the dialog is already named Export (#export-dialog-title)
      res = made('div', 'xa-res');
      c.insertBefore(res, x.nextSibling);
      c.insertBefore(ttl, res);
    }
    const big = $('xa-big'), small = $('xa-small'), k = kindNow();
    const at = big ? big.textContent.split(' · ').slice(1).join(' · ') : '';         // the length, or "at 0:04" for a picture
    const runs = small ? Array.prototype.map.call(small.children, function (e) { return e.textContent; }) : [];
    const last = runs.length ? runs[runs.length - 1] : '';
    let parts;
    if (k === 'gif') parts = [[at], runs[0], runs[1]];
    else if (k === 'picture') parts = [[runs[0]], 'PNG', at];
    else if (k === 'sound') parts = ['Sound only', runs[0], [at]];
    else if (k === 'frames') parts = [[at], framesWords(last)];
    else parts = [[at], last];
    res.textContent = '';
    /* one inner span holds the whole line, so the flex row has a single item and the spaces round each dot are kept (the logger's
       review, 7 Dec: each <b> as its own flex item trimmed them, "0:04· 12 MB") */
    const line = document.createElement('span');
    parts.filter(function (p) { return Array.isArray(p) ? !!p[0] : !!p; }).forEach(function (p, i) {
      if (i) line.appendChild(document.createTextNode(' · '));
      if (Array.isArray(p)) { const b = document.createElement('b'); b.textContent = p[0]; line.appendChild(b); }
      else line.appendChild(document.createTextNode(p));
    });
    res.appendChild(line);
  }

  /* ---------- the GIF kind's word, stroked as the boards draw it ---------- */
  function gifLetters() {
    const svg = document.querySelector('#export-dialog .xa-kind[data-kind="gif"] > svg');
    if (!svg || svg.querySelector('.xa-gif-stroke')) return;
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('class', 'xa-gif-word xa-gif-stroke');
    p.setAttribute('d', 'M10 9.3H8a1.8 1.8 0 0 0-1.8 1.8v1.8A1.8 1.8 0 0 0 8 14.7h.3a1.7 1.7 0 0 0 1.7-1.7v-.9H8.4M12.6 9.3v5.4M15.3 14.7V9.3h3.1M15.3 12h2.5');
    p.setAttribute('fill', 'none');
    p.setAttribute('display', 'none');
    svg.appendChild(p);
  }

  /* ---------- rule 14: what a choice makes stays, the advice goes ---------- */
  /* A choice's small line is runs joined by ' · '. A run stays only when it says what the choice makes: its pixels (1080×1920) or its
     rate (30 fps). Why a choice is greyed stays as a state, in the state's own words (Nothing selected). The Recommended mark and the
     size or length at the right are never touched. Rewritten on every redraw, as the card fills its open list afresh each time. */
  const MAKES = [/^\d+×\d+$/, /^\d+(?:\.\d+)? fps$/];
  const STATE = { 'select a clip first': 'Nothing selected' }, SAID = ['Nothing selected'];
  function hints() {
    document.querySelectorAll('#export-dialog .xa-list .xa-opt .t2 > .h').forEach(function (h) {
      const was = (h.textContent || '').trim();
      if (STATE[was]) { h.textContent = STATE[was]; return; }
      if (SAID.indexOf(was) >= 0) return;
      const keep = was.split(' · ').map(function (r) { return r.trim(); }).filter(function (r) { return MAKES.some(function (rx) { return rx.test(r); }); });
      if (keep.length) h.textContent = keep.join(' · ');
      else h.remove();
    });
  }
  /* More options: See-through's line says what it makes (Clear wherever nothing is drawn), or, greyed, the state in plain words */
  const ALPHA_OFF = 'Only for GIF and Frames';
  function moreWords() {
    const s = $('xa-m-alpha-s'), sw = $('xa-alpha-sw');
    if (s && sw && sw.disabled && s.textContent !== ALPHA_OFF) s.textContent = ALPHA_OFF;
  }
  /* The Part tile keeps its state, in its short form (the board's tile is one value; rule 14 keeps state): Whole video, Your marks,
     Selected clip, No marks set, Nothing selected. Written from the card's own row (its name and its length), as elements, so the
     stylesheet can show the name alone on a phone's tile (the logger on d42a4ca81, A: the head's result line carries the length) and
     the length on a computer's row. Only the tile says Your marks: the list and the computer's chips keep Between your marks. */
  const NO_MARKS = /^not set, so the whole video · /;
  const TILE = { 'Between your marks': 'Your marks' };
  function partTile() {
    const v = document.querySelector('#xa-g-part > .xa-row .v');
    const b = v && v.querySelector(':scope > b');
    if (!b) return;
    const s = v.querySelector(':scope > span.xa-nw');
    let name = b.textContent, len = s ? s.textContent : '';
    if (name === 'Selected clip' && len === 'nothing selected') { name = 'Nothing selected'; len = ''; }
    else if (name === 'Between your marks' && NO_MARKS.test(len)) { name = 'No marks set'; len = len.replace(NO_MARKS, ''); }
    else if (TILE[name]) name = TILE[name];
    v.textContent = '';
    const nb = document.createElement('b');
    nb.textContent = name;
    v.appendChild(nb);
    if (!len) return;
    const sep = document.createElement('span');
    sep.className = 'xa-sep';
    sep.textContent = ' · ';
    v.appendChild(sep);
    const ns = document.createElement('span');
    ns.className = 'xa-nw';
    ns.textContent = len;
    v.appendChild(ns);
  }
  /* Exact fps: no line under it; the box clamps 1 to 120 (a GIF's, 1 to 50) and says so as its placeholder (only a placeholder this code put on is taken off) */
  function placeholder(on) {
    const b = $('exp-fps-num');
    if (!b) return;
    if (on) { if (!b.hasAttribute('placeholder') || b.dataset.xaPh) { b.setAttribute('placeholder', kindNow() === 'gif' ? '1 to 50' : '1 to 120'); b.dataset.xaPh = '1'; } }
    else if (b.dataset.xaPh) { b.removeAttribute('placeholder'); delete b.dataset.xaPh; }
  }
  /* The finished card says, as a result, a sound that came out WAV when M4A was asked for (what the export already reported, read off
     the card's own line, never asked of the exporter), and the facts line keeps no dash (rule 16) */
  const FELL = [[', as this browser cannot encode M4A', 'Saved as WAV: this browser can’t make M4A'], [', as the M4A encode failed', 'Saved as WAV: the M4A could not be made']];
  /* …and the facts line breaks only at its dots, each fact whole (the logger on d42a4ca81, D: 30 fps · no / soundtrack broke inside a
     fact): the spaces inside a fact, and the one before each dot, become no-break spaces. A fact longer than WHOLE (why a sound was
     dropped, the clips thinned to fit memory) keeps its own spaces, so it can never run off the card's edge as one unbroken run. */
  const WHOLE = 32;
  function wholeFacts(t) {
    return t.split(' · ').map(function (f) { return f.length <= WHOLE ? f.replace(/ /g, ' ') : f; }).join(' · ');
  }
  function readyWords() {
    const meta = $('xr-meta');
    if (!meta || !meta.parentNode) return;
    let t = meta.textContent || '', saved = '';
    FELL.forEach(function (f) { if (t.indexOf(f[0]) >= 0) { t = t.replace(f[0], ''); saved = f[1]; } });
    t = t.replace(/\s+[—–]\s+/g, ': ');
    t = wholeFacts(t);
    if (t !== meta.textContent) {
      meta.textContent = t;
      if (FM._fullLook && FM._fullLook() && FM.drawSignIn) FM.drawSignIn(meta, '✓', 'check', 'fm-ic-sign xr-tick');   // #1255 EM2: the words set again take the drawn tick with them (js/app.js put it on)
    }
    let res = meta.parentNode.querySelector(':scope > .xr-res');
    if (!res) { res = made('div', 'xr-res'); meta.parentNode.insertBefore(res, meta.nextSibling); }
    res.textContent = saved;
  }

  /* ---------- on a computer, every choice inline ---------- */
  const QNAME = { '0.18': 'Best', '0.1': 'Balanced', '0.05': 'Smallest' };
  const PART = { whole: 'Whole video', loop: 'Between your marks', clip: 'Selected clip' };
  const SEG = { fps: 1, quality: 1 };
  function rate(n) { return String(Math.round(n * 100) / 100); }
  function options(id) { const s = $(id); return s ? Array.prototype.slice.call(s.options) : []; }
  function valueOf(id) { const s = $(id); return s ? s.value : ''; }
  function write(id, v) {
    const e = $(id);
    if (!e || e.value === v) return;
    e.value = v;
    e.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function focusSoon(id) {
    Promise.resolve().then(function () {
      const e = $(id);
      if (!e || !e.getClientRects().length) return;
      try { e.focus({ preventScroll: true }); } catch (x) { e.focus(); }
      try { e.select(); } catch (x) {}
    });
  }
  function choices(k) {
    const P = FM.scene && FM.scene.project, kind = kindNow(), out = [];
    if (!P) return out;
    if (k === 'size') {
      // #1380 (4): what each makes, from the card's own list (sizeSteps): the project's own size by its pixels, so a GIF's says 360×640
      const cur = valueOf('exp-res');
      FM.exportCard.sizes().forEach(function (s) {
        out.push({ t: s.own ? s.w + '×' + s.h : s.label, on: s.on, go: function () { if (!s.keep) write('exp-res', s.value); } });
      });
      if (kind !== 'picture') out.push({ t: 'Exact size…', on: cur === 'custom', go: function () { write('exp-res', 'custom'); focusSoon('exp-cw'); } });
    } else if (k === 'fps') {
      // …and the project's own rate is one of the numbers, as the rate it plays at (a GIF's 60 is the 50), and writes Same as project
      const cur = valueOf('exp-fps'), steps = FM.exportCard.rates();
      const proj = steps.filter(function (s) { return s.own; })[0], rungs = steps.filter(function (s) { return !s.own; });
      const own = proj && rungs.filter(function (s) { return Math.abs(s.n - proj.n) < 0.005; })[0];
      if (proj && !own) rungs.push(proj);
      rungs.sort(function (a, b) { return a.n - b.n; });
      rungs.forEach(function (s) {
        const mine = s === proj || s === own;
        out.push({ t: rate(s.n), on: s.on || (mine && proj.on), go: function () { if (!s.keep) write('exp-fps', mine ? 'project' : s.value); } });
      });
      out.push({ t: 'Exact…', on: cur === 'custom', go: function () { write('exp-fps', 'custom'); focusSoon('exp-fps-num'); } });
    } else if (k === 'quality') {
      const cur = valueOf('exp-quality');
      options('exp-quality').forEach(function (o) { out.push({ t: QNAME[o.value] || o.textContent, on: cur === o.value, go: function () { write('exp-quality', o.value); } }); });
    } else if (k === 'sound') {
      const cur = valueOf('exp-format');
      out.push({ t: 'WAV', on: cur === 'audio', go: function () { write('exp-format', 'audio'); } });
      out.push({ t: 'M4A', on: cur === 'audiom4a', go: function () { write('exp-format', 'audiom4a'); } });
    } else if (k === 'part') {
      const cur = valueOf('exp-range'), marks = !!(FM.hasLoopRegion && FM.hasLoopRegion());
      options('exp-range').forEach(function (o) {
        out.push({ t: PART[o.value] || o.textContent, on: cur === o.value, dis: !!o.disabled || (o.value === 'loop' && !marks), go: function () { write('exp-range', o.value); } });
      });
    }
    return out;
  }
  function inline() {
    ['size', 'fps', 'quality', 'sound', 'part'].forEach(function (k) {
      const g = $('xa-g-' + k), row = g && g.querySelector(':scope > .xa-row');
      if (!row) return;
      let box = g.querySelector(':scope > .xa-inl');
      if (!box) {
        box = made('div', 'xa-inl ' + (SEG[k] ? 'xa-seg' : 'xa-chips'));
        box.setAttribute('role', 'radiogroup');
        const name = row.querySelector('.k');
        box.setAttribute('aria-label', name ? name.textContent : k);
        g.insertBefore(box, row.nextSibling);
      }
      // a chip that had the keyboard keeps it through the redraw a pick sets off (unless the pick moved it on, to a box)
      const a = document.activeElement, at = (a && a.parentNode === box) ? Array.prototype.indexOf.call(box.children, a) : -1;
      box.textContent = '';
      choices(k).forEach(function (it) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'xa-ch' + (it.on ? ' on' : '');
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', it.on ? 'true' : 'false');
        b.textContent = it.t;
        if (it.dis) b.disabled = true;
        b.addEventListener('click', function () { if (!b.disabled) it.go(); });
        box.appendChild(b);
      });
      if (at >= 0 && box.children[at]) { try { box.children[at].focus({ preventScroll: true }); } catch (x) {} }
    });
  }
  /* On a computer a row is only the name and value over its inline choices (the stylesheet lets no pointer through to it), so it
     leaves the Tab order there; on a phone, in the other editor or with the look off, it is today's button again. Only a tabindex
     this code put on is ever taken off. */
  function rowsTab() {
    const inert = fullLook() && marked($('export-dialog')) && !!(DESK && DESK.matches);
    document.querySelectorAll('#export-dialog .xa-row[data-list]').forEach(function (b) {
      if (inert) { if (!b.hasAttribute('tabindex')) { b.setAttribute('tabindex', '-1'); b.dataset.xaTab = '1'; } }
      else if (b.dataset.xaTab) { b.removeAttribute('tabindex'); delete b.dataset.xaTab; }
    });
  }
  // after every redraw of the card (it rewrites #xa-small on each), once its own sync is done
  function onCard() {
    const dlg = $('export-dialog');
    if (!shown(dlg) || !marked(dlg) || !fullLook()) return;
    resultLine();
    gifLetters();
    inline();
    hints();
    moreWords();
    partTile();
    placeholder(true);
    rowsTab();
  }

  /* ---------- X2: one move on the sheet's clock ---------- */
  const EASE = 'cubic-bezier(.22, .8, .3, 1)';   // the sheet's rise and the panel's dock (tools/look/layout/export.css)
  function moveMs() { return DESK && DESK.matches ? 240 : 280; }
  function picBox() { const pv = $('preview'); return pv ? pv.getBoundingClientRect() : null; }
  // the stage's new size committed now, its pan and zoom put back (the s70 hug's re-fit)
  function refit() {
    const vp = FM.viewport, keep = vp ? { x: vp.x, y: vp.y, scale: vp.scale } : null;
    try { if (FM.resizeCanvas) FM.resizeCanvas(); } catch (e) {}
    if (vp && keep && (vp.x !== keep.x || vp.y !== keep.y || vp.scale !== keep.scale)) { vp.x = keep.x; vp.y = keep.y; vp.scale = keep.scale; try { vp.apply(); } catch (e) {} }
    try { if (FM.canvasEdit && FM.canvasEdit.stageResized) FM.canvasEdit.stageResized(); } catch (e) {}
  }
  /* each part of the picture (#canvas-wrap's children with no transform of their own) drawn from its old box R0 to its new by one
     transform over the sheet's time and ease; the wrap's own transform (the pan and zoom) is never touched. Returns the new box. */
  let rides = [];
  function rideStop() { const a = rides; rides = []; a.forEach(function (x) { try { x.cancel(); } catch (e) {} }); }
  function ride(r0) {
    rideStop();
    const cw = $('canvas-wrap'), pv = $('preview');
    if (!cw || !pv) return null;
    const r1 = pv.getBoundingClientRect();
    if (!r0 || !pv.animate || document.hidden || calm() || !(r1.width > 0 && r0.width > 0)) return r1;
    const s = r0.width / r1.width, vs = (FM.viewport && FM.viewport.scale) || 1;
    const tx = (r0.left - r1.left) / vs, ty = (r0.top - r1.top) / vs;
    if (Math.abs(s - 1) < 0.002 && Math.abs(tx) < 0.5 && Math.abs(ty) < 0.5) return r1;
    const px = pv.offsetLeft, py = pv.offsetTop, ms = moveMs();
    Array.prototype.forEach.call(cw.children, function (ch) {
      if (!ch.animate || getComputedStyle(ch).transform !== 'none') return;
      const o = (px - ch.offsetLeft) + 'px ' + (py - ch.offsetTop) + 'px';
      const a = ch.animate([{ transformOrigin: o, transform: 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')' }, { transformOrigin: o, transform: 'none' }], { duration: ms, easing: EASE });
      a.id = 'xs-ride';
      rides.push(a);
      a.finished.then(function () { rides = rides.filter(function (y) { return y !== a; }); }, function () {});
    });
    return r1;
  }
  /* the fall: the close button, Escape or a tap outside, while the sheet is up in the Full editor under the look. The grid (or the
     width) is let go at once and the picture rides back while the sheet goes down; the dialog closes when the move is over, through
     its own close button, so everything today's close does still happens, in today's order. */
  let falling = 0, letGo = false, fell = false, openBox = null;
  function closing(dlg) { return shown(dlg) && marked(dlg) && fullLook() && !calm(); }
  function fall() {
    const dlg = $('export-dialog'), x = $('exp-cancel');
    if (!dlg || !x || falling) return;
    const r0 = picBox();
    dlg.setAttribute('data-n-fall', '');
    refit();
    ride(r0);
    falling = setTimeout(function () {
      falling = 0;
      if (shown(dlg)) { fell = true; letGo = true; try { x.click(); } finally { letGo = false; } }
      dlg.removeAttribute('data-n-fall');
    }, moveMs());
  }

  /* ---------- MXP2: the progress ---------- */
  let lastClose = 0, lastProj = null, lastKind = '';
  function prog() {
    const ov = $('export-overlay'), c = ov && ov.querySelector('.export-card'), bar = $('export-bar'), st = $('export-status-visual');
    if (!c || !bar || !st) return null;
    let pic = c.querySelector(':scope > .xp-pic');
    if (!pic) {
      pic = made('div', 'xp-pic');
      pic.setAttribute('aria-hidden', 'true');
      pic.appendChild(document.createElement('canvas'));
      c.insertBefore(pic, c.firstChild);
      const pct = made('div', 'xp-pct'), stat = made('div', 'xp-stat'), esc = made('span', 'xp-esc');
      pct.setAttribute('aria-hidden', 'true');   // the bar says its value, and #export-status speaks the progress
      stat.setAttribute('aria-hidden', 'true');
      esc.setAttribute('aria-hidden', 'true');
      esc.textContent = 'Esc';
      const title = c.querySelector(':scope > .export-title'), track = c.querySelector(':scope > .progress');
      c.insertBefore(pct, title ? title.nextSibling : null);
      c.insertBefore(stat, track ? track.nextSibling : null);
      c.appendChild(esc);
    }
    return { pic: pic, pct: c.querySelector(':scope > .xp-pct'), stat: c.querySelector(':scope > .xp-stat'), bar: bar, st: st };
  }
  function progOn() { const ov = $('export-overlay'); return marked(ov) && fullLook(); }
  function percent() {
    const p = progOn() && prog();
    if (!p) return;
    const v = parseInt(p.bar.getAttribute('aria-valuenow'), 10);
    p.pct.textContent = (isFinite(v) ? Math.max(0, Math.min(100, v)) : 0) + '%';
  }
  function stage() {
    const p = progOn() && prog();
    if (!p) return;
    p.stat.textContent = (p.st.textContent || '').replace(/\s*\d+\s*%\s*$/, '').trim();
    p.stat.classList.toggle('xp-warn', p.st.classList.contains('export-status-warn'));
  }
  // your frame: the card's own picture of this project, drawn when it opened, if that was this export's card
  function picture() {
    const p = progOn() && prog();
    if (!p) return;
    const src = $('xa-pic'), cv = p.pic.firstChild;
    const fresh = !!(src && src.width > 2 && src.height > 2 && lastKind !== 'sound' && FM.scene && FM.scene.project === lastProj && Date.now() - lastClose < 30000);
    p.pic.classList.toggle('on', fresh);
    if (!fresh || !cv) return;
    cv.width = src.width; cv.height = src.height;
    const g = cv.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, cv.width, cv.height);
    try { g.drawImage(src, 0, 0); } catch (e) { p.pic.classList.remove('on'); }
  }
  /* #1293: the exporter's real counts, as MXP2 draws them under the bar: Frame 262 of 570 at the left and 0:09 of 0:19 at the right.
     Read off FM.exporter.progress() (a fresh copy on each call, null before the first frame; nothing here writes to the exporter)
     whenever the bar moves, which the exporter's own progress call does once a frame, and written only when the words change. An
     export with no frames shows its time only; before the first frame the row is empty (xp-none), and the stylesheet holds its
     line so nothing moves when the counts first come. */
  function mss(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function counts() {
    const p = progOn() && prog();
    if (!p) return;
    const c = p.stat.parentNode;
    let row = c.querySelector(':scope > .xp-cnt');
    if (!row) {
      row = made('div', 'xp-cnt');
      row.setAttribute('aria-hidden', 'true');   // the bar says its value, and #export-status speaks the progress
      row.appendChild(document.createElement('span'));
      row.appendChild(document.createElement('span'));
      c.insertBefore(row, p.stat);
    }
    let n = null;
    try { n = FM.exporter && FM.exporter.progress ? FM.exporter.progress() : null; } catch (e) { n = null; }
    const fr = n && n.frames > 0 ? 'Frame ' + n.frame + ' of ' + n.frames : '';
    const tm = n && n.length > 0 ? mss(n.time) + ' of ' + mss(n.length) : '';
    if (row.children[0].textContent !== fr) row.children[0].textContent = fr;
    if (row.children[1].textContent !== tm) row.children[1].textContent = tm;
    row.classList.toggle('xp-none', !fr && !tm);
  }
  /* THE COLON ROUND (the logger's ruling on exp1, 8 Dec about 15:00): under the look, in the Full editor's progress only, each warning
     in the note breaks after its colon, Exporting with NO SOUND: on a line of its own and 3 audio clips could not be read under it, on
     a phone and on a computer, and a reason that still wraps is balanced within itself. The note was one pre-line block balanced as a
     whole, which broke a phrase (1 audio / clip, every / audio clip, its / audio track, this / browser on a phone; 3 / audio clips on a
     computer). The exporter writes the note's words (js/exporter.js, unchanged); once they are written, each line is put back as
     pieces holding the same letters, so the note's text, which the exporter reads back to keep each line by its key, is exactly what
     it wrote: a span per line, and in a line with a colon its headline up to and including the colon, the space, and its reason (the
     stylesheet breaks after the headline). A line with no colon (1 clip had no usable audio. The rest are in the file; the resume
     sentence) stays one piece. Only on a marked progress: with the look off, in the other editor and anywhere else the note stays the
     exporter's one text node. Text only as textContent. */
  function sayPieces() {
    const n = $('export-note');
    if (!n || n.firstElementChild || !/\S/.test(n.textContent) || !progOn()) return;
    const text = n.textContent;
    n.textContent = '';
    text.split('\n').forEach(function (l, i) {
      if (i) n.appendChild(document.createTextNode('\n'));
      if (!l) return;
      const line = document.createElement('span'), at = l.indexOf(': ');
      line.className = 'xp-say';
      if (at > 0) {
        const head = document.createElement('span'), why = document.createElement('span');
        head.className = 'xp-say-head'; why.className = 'xp-say-why';
        head.textContent = l.slice(0, at + 1); why.textContent = l.slice(at + 2);
        line.appendChild(head); line.appendChild(document.createTextNode(' ')); line.appendChild(why);
      } else line.textContent = l;
      n.appendChild(line);
    });
  }

  function init() {
    if (!window.MutationObserver) return;
    const small = $('xa-small'), dlg = $('export-dialog'), ov = $('export-overlay'), rd = $('export-ready'), bar = $('export-bar'), st = $('export-status-visual');
    /* the sheet first, so it is marked (and has risen) before the card's own redraw is read */
    if (dlg) {
      let was = shown(dlg);
      new MutationObserver(function () {
        const now = shown(dlg);
        if (now && !was) {
          const r0 = picBox();
          if (mark(dlg)) { refit(); openBox = ride(r0) || picBox(); onCard(); }
          else placeholder(false);
        } else if (was && !now) {
          if (falling) { clearTimeout(falling); falling = 0; }
          dlg.removeAttribute('data-n-fall');
          const after = fell; fell = false;
          if (marked(dlg)) {
            lastClose = Date.now(); lastProj = FM.scene && FM.scene.project; lastKind = kindNow();
            /* closed by its own Export: with a progress coming up the layout holds under it (the stylesheet), so nothing moves now;
               with none (a picture, a sound), the picture rides back from where the sheet had it, after this task's own work */
            if (!after && !shown(ov) && openBox) { const r0 = openBox; requestAnimationFrame(function () { if (!shown(dlg)) { refit(); ride(r0); } }); }
          }
          openBox = null;
          /* a closed sheet keeps no mark, so the next open measures the picture where it stands before the sheet takes its room (the
             run phase: a mark left from the last open let the stylesheet move the picture before this observer measured it, and
             every open after the first made no move) */
          dlg.removeAttribute('data-n-full');
        }
        was = now;
      }).observe(dlg, { attributes: true, attributeFilter: ['class'] });
    }
    if (small) new MutationObserver(onCard).observe(small, { childList: true, subtree: true, characterData: true });
    if (ov) {
      let up = shown(ov);
      new MutationObserver(function () {
        const now = shown(ov);
        if (now && !up && mark(ov)) { picture(); percent(); stage(); }
        /* the progress went away (done, cancelled or failed): the stage grew back under it, so fit the picture to it again (the
           logger's review, 7 Dec: else it stays soft, or pinned small when zoomed, until the next play, scrub or resize) */
        if (!now && up && marked(ov)) requestAnimationFrame(refit);
        up = now;
      }).observe(ov, { attributes: true, attributeFilter: ['class'] });
    }
    if (rd) {
      let up = shown(rd);
      new MutationObserver(function () { const now = shown(rd); if (now && !up && mark(rd)) readyWords(); up = now; }).observe(rd, { attributes: true, attributeFilter: ['class'] });
    }
    if (bar) new MutationObserver(percent).observe(bar, { attributes: true, attributeFilter: ['aria-valuenow'] });
    // #1293: the counts, each time the bar moves, and afresh when the progress comes up (after the observer above has marked it)
    if (bar) new MutationObserver(counts).observe(bar, { attributes: true, attributeFilter: ['aria-valuenow'] });
    if (ov) new MutationObserver(function () { if (shown(ov)) counts(); }).observe(ov, { attributes: true, attributeFilter: ['class'] });
    if (st) new MutationObserver(stage).observe(st, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    // the colon round: the note's lines put in pieces each time the exporter (or anything) writes it
    const note = $('export-note');
    if (note) new MutationObserver(sayPieces).observe(note, { childList: true, subtree: true, characterData: true });
    // the look switched on or off while the sheet is up: it is marked again, and the rows go back in the Tab order when it is not
    new MutationObserver(function () { if (shown(dlg)) mark(dlg); rowsTab(); if (!fullLook()) placeholder(false); onCard(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });
    if (DESK) { const again = function () { rowsTab(); }; if (DESK.addEventListener) DESK.addEventListener('change', again); else if (DESK.addListener) DESK.addListener(again); }
    // the fall starts from the sheet's own close button (a tap outside presses it too)
    document.addEventListener('click', function (e) {
      if (letGo) return;
      const t = e.target;
      if (!t || !t.closest || !t.closest('#exp-cancel') || !closing($('export-dialog'))) return;
      e.preventDefault();
      e.stopPropagation();
      fall();
    }, true);
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // MXP2: Esc presses Cancel while the progress is up
      const o = $('export-overlay');
      if (shown(o)) {
        const x = $('export-cancel');
        if (progOn() && x) { e.preventDefault(); e.stopPropagation(); x.click(); }
        return;
      }
      // the sheet: Escape falls as the close button does, unless a menu or a notepad card over it answers first
      const d = $('export-dialog');
      if (!closing(d)) return;
      if (FM.contextMenu && FM.contextMenu.isOpen && FM.contextMenu.isOpen()) return;
      if (document.querySelector('.np-scrim:not(.np-closing)')) return;
      e.preventDefault();
      fall();
    }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
